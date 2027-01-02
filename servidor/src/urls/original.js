// «Comparar»: trae el documento que abre el enlace de hoy, para verlo al lado del que está en el S3, y dice si son el mismo archivo.
// Solo lectura: no guarda nada. Una página de otro sitio nunca se muestra tal cual: se enseña su texto o el PDF que ella misma ofrece.
import { createHash } from 'node:crypto'
import { descargar } from '../bibliografia/red.js'
import { leerHtml } from '../bibliografia/extraer.js'

const MB = 1024 * 1024
const MAX_PAGINA = 400 * 1024 // de una página web se lee el comienzo: analizar 1 MB deja a Praxia sin responder cerca de un segundo
const MAX_TEXTO = 9000
const TIEMPO = 20000 // por descarga
const TOPE = 45000 // todo junto, también la espera del turno: nginx corta a los 60 s
const A_LA_VEZ = 3 // documentos que se bajan al mismo tiempo (hasta 40 MB cada uno)
const PARTE = 8 * MB // los archivos grandes del S3 se subieron en partes de este tamaño
// Páginas con las que un sitio frena a los programas: no son el documento.
const FRENO = /captcha|just a moment|cf-chl|perfdrive|botmanager|incapsula|no eres un robot|not a robot|verificando su navegador|checking your browser/i

let ocupados = 0
const fila = []
async function porTurno(hacer) {
  if (ocupados < A_LA_VEZ) ocupados++
  else await new Promise((ok) => fila.push(ok)) // el que termina le cede su puesto
  try { return await hacer() } finally { const sigue = fila.shift(); if (sigue) sigue(); else ocupados-- }
}

const esPdf = (d) => d.subarray(0, 1024).includes('%PDF-')
const nombreDe = (url) => { try { return new URL(url).pathname } catch { return '' } }

// Qué es un archivo según lo que dice el sitio: 'pdf' se ve en pantalla; 'word' y 'otro' se abren aparte.
export function claseDe(tipo, url) {
  const t = String(tipo || '').toLowerCase()
  if (/application\/pdf/.test(t)) return 'pdf'
  if (/msword|wordprocessingml|rtf/.test(t) || /\.(docx?|rtf)$/i.test(nombreDe(url))) return 'word'
  return /html/.test(t) ? 'pagina' : 'otro'
}

function enTexto(datos, tipo) {
  const juego = (/charset=["']?([\w-]+)/i.exec(tipo) || /<meta[^>]+charset=["']?([\w-]+)/i.exec(datos.subarray(0, 4096).toString('latin1')) || [])[1]
  try { return new TextDecoder(juego || 'utf-8').decode(datos) } catch { return datos.toString('utf8') }
}

const lento = (e) => !!e && (e.name === 'TimeoutError' || e.name === 'AbortError')
const porQue = (e) => {
  const codigo = (e && e.cause && e.cause.code) || ''
  if (/interna|no permitido|http o https|usuario ni clave|no válida/i.test(e && e.message)) return 'Esa dirección no se puede abrir desde Praxia.'
  return codigo === 'ENOTFOUND' || codigo === 'EAI_AGAIN' || /ENOTFOUND/.test(e && e.message) ? 'Ese sitio ya no existe.' : 'El sitio no respondió.'
}

// → { clase, datos? (PDF), aparte? (Word u otro archivo: solo para comparar), titulo?, texto?, dePagina?, detalle? }
//   clase: 'pdf' · 'pagina' (solo su texto) · 'word' · 'otro' · 'grande' · 'bloqueado' (solo se deja abrir en el navegador) · 'no_abre'
//          'tarde': no alcanzó el tiempo, sea por el sitio o por esperar turno. No dice nada del enlace: se puede volver a intentar.
async function traer(url, bajar) {
  const pedir = (u) => bajar(u, { tiempoMs: TIEMPO, aceptar: 'application/pdf,text/html;q=0.9,*/*;q=0.8' })
  let r
  try { r = await pedir(url) } catch (e) { return /demasiado grande/i.test(e && e.message) ? { clase: 'grande' } : lento(e) ? { clase: 'tarde' } : { clase: 'no_abre', detalle: porQue(e) } }
  const bien = r.estado >= 200 && r.estado < 300
  if (bien && esPdf(r.datos)) return { clase: 'pdf', datos: r.datos }
  const esPagina = /html|[/+]xml\s*(?:;|$)/.test(r.tipo) || /^\s*</.test(r.datos.subarray(0, 200).toString('latin1')) // un Word también dice «xml» («…openxmlformats…») y no lo es
  const html = esPagina ? enTexto(r.datos.subarray(0, MAX_PAGINA), r.tipo) : ''
  let pagina = { paginas: [], meta: { pdf: [] } }
  try { if (html) pagina = leerHtml(html, r.url) } catch { /* página mal hecha: queda sin texto */ }
  const texto = pagina.paginas.map((p) => p.texto).join('\n').trim()
  const titulo = String(pagina.meta.titulo || '').replace(/\s+/g, ' ').trim().slice(0, 200).replace(/\p{Cs}/gu, '') // sin medio emoji: no cabría en la cabecera
  if ([401, 403, 429].includes(r.estado) || FRENO.test(titulo) || (texto.length < 600 && FRENO.test(html))) return { clase: 'bloqueado' }
  if (!bien) return { clase: 'no_abre', detalle: 'El sitio respondió con el código ' + r.estado + '.' }
  if (!html) return { clase: claseDe(r.tipo, r.url) === 'word' ? 'word' : 'otro', aparte: r.datos }
  // El PDF que la página declara como suyo (revistas y repositorios). Un PDF cualquiera enlazado en el menú no cuenta.
  const suyo = /citation_pdf_url/i.test(html) ? pagina.meta.pdf[0] : pagina.meta.pdf.find((u) => /\/(?:catalog|article|issue)\/download\//i.test(u))
  if (suyo) {
    try {
      const p = await pedir(suyo)
      if (p.estado >= 200 && p.estado < 300 && esPdf(p.datos)) return { clase: 'pdf', datos: p.datos, dePagina: true, titulo }
    } catch { /* se enseña el texto de la página */ }
  }
  return { clase: 'pagina', titulo, texto: texto.slice(0, MAX_TEXTO), cortado: texto.length > MAX_TEXTO || r.datos.length > MAX_PAGINA }
}

export async function traerDocumento(url, deps = {}) {
  let reloj, tarde = null
  const tope = new Promise((ok) => { reloj = setTimeout(() => { tarde = { clase: 'tarde' }; ok(tarde) }, deps.tope || TOPE) })
  try { return await Promise.race([porTurno(() => tarde || Promise.race([traer(url, deps.descargar || descargar), tope])), tope]) } finally { clearTimeout(reloj) }
}

const md5 = (b) => createHash('md5').update(b).digest()

// huella = «ETag|tamaño» de la copia del S3 (comprobarUrl). Su ETag es el MD5 del archivo o, si se subió por partes, el de los MD5 de las partes:
// así se sabe si son idénticos sin bajar la copia. true | false | null (no se puede saber).
export function mismoArchivo(datos, huella) {
  const [marca = '', largo = ''] = String(huella || '').split('|')
  if (!marca) return null
  if (largo && Number(largo) !== datos.length) return false
  const etag = marca.replace(/^W\/|"/g, '')
  if (/^[0-9a-f]{32}$/.test(etag)) return md5(datos).toString('hex') === etag
  const partes = Number((/^[0-9a-f]{32}-(\d+)$/.exec(etag) || [])[1] || 0)
  if (!partes || Math.ceil(datos.length / PARTE) !== partes) return null
  const trozos = Array.from({ length: partes }, (_, i) => md5(datos.subarray(i * PARTE, (i + 1) * PARTE)))
  return md5(Buffer.concat(trozos)).toString('hex') + '-' + partes === etag ? true : null
}
