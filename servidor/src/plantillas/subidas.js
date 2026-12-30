// Plantillas HTML subidas desde la pantalla «Plantillas HTML → Categorías para n8n».
// Se arman y se validan con las MISMAS reglas que las plantillas del build (plataforma-react/scripts/armar-plantillas.mjs): estilos y código
// comunes incrustados, tema DIEPO, y exactamente una marca {{TITULO}} y una /*CONTENIDO*/. Se guardan armadas (listas para que n8n las descargue).
// Como las sube una persona y se sirven desde el mismo dominio que la plataforma, se entregan AISLADAS (CSP sandbox sin allow-same-origin): sus scripts
// funcionan, pero no pueden leer la sesión ni llamar a la API de Praxia en nombre de quien las abra.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { aplicarTema, incrustar, MARCA_CONTENIDO, MARCA_TITULO, MARCAS_INTERNAS, temaBase } from '../../../plataforma-react/src/lib/armado.js'

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..') // raíz del repositorio
const leer = (rel) => fs.readFileSync(path.join(raiz, 'src', rel), 'utf8')
const cuenta = (texto, marca) => texto.split(marca).length - 1

export const MAX_HTML = 1536 * 1024 // 1,5 MB de HTML sin armar
export const NOMBRES_RESERVADOS = ['plantillas', 'index']

// Contenido de ejemplo opcional dentro de la propia plantilla: /*CONTENIDO*/ { …JSON… } /*FIN-CONTENIDO*/.
// Al subirla se separa: n8n recibe la plantilla con la marca sola (sin el ejemplo) y la vista previa usa el HTML con el ejemplo puesto.
export const MARCA_FIN = '/*FIN-CONTENIDO*/'
const RE_EJEMPLO = /\/\*CONTENIDO\*\/([\s\S]*?)\/\*FIN-CONTENIDO\*\//

// El contenido de ejemplo (objeto) de una plantilla guardada; null si no trae o no es válido.
export function ejemploDe(crudo) {
  const m = RE_EJEMPLO.exec(String(crudo || ''))
  try { const d = m && JSON.parse(m[1]); return d && typeof d === 'object' && !Array.isArray(d) ? d : null } catch { return null }
}

// Devuelve { ok: true, html, ejemplo } con la plantilla armada (y, si traía contenido de ejemplo, el HTML de la vista previa; si no, null),
// o { ok: false, error } con el motivo en español.
export function armarSubida(crudo) {
  if (typeof crudo !== 'string' || !crudo.trim()) return { ok: false, error: 'El archivo está vacío.' }
  if (Buffer.byteLength(crudo, 'utf8') > MAX_HTML) return { ok: false, error: 'El archivo pesa más de ' + (MAX_HTML / 1024 / 1024) + ' MB.' }
  if (!/<html[\s>]/i.test(crudo)) return { ok: false, error: 'No parece una página HTML completa (falta la etiqueta <html>).' }
  let css, lib
  try {
    css = leer('base.css') + '\n' + leer('plataforma/tec.css')
    lib = leer('lib.js') + '\n' + leer('plataforma/lib-extra.js')
  } catch { return { ok: false, error: 'El servidor no encontró los estilos comunes para armar la plantilla.' } }
  const armar = (t) => aplicarTema(incrustar(t, css, lib), temaBase(), false)

  let plantilla = crudo
  let ejemplo = null
  let esquema = null
  const m = RE_EJEMPLO.exec(crudo)
  if (m) {
    const cuerpo = m[1].trim()
    let datos
    try { datos = JSON.parse(cuerpo) } catch (e) { return { ok: false, error: 'El contenido de ejemplo (entre /*CONTENIDO*/ y ' + MARCA_FIN + ') no es un JSON válido: ' + e.message } }
    if (!datos || typeof datos !== 'object' || Array.isArray(datos)) return { ok: false, error: 'El contenido de ejemplo debe ser un objeto JSON ({ … }).' }
    esquema = esquemaDe(datos)
    plantilla = crudo.replace(RE_EJEMPLO, () => MARCA_CONTENIDO) // n8n recibe la plantilla sin el ejemplo
    const titulo = typeof datos.titulo === 'string' && datos.titulo.trim() ? datos.titulo.trim() : 'Ejemplo'
    ejemplo = armar(crudo.replace(RE_EJEMPLO, () => cuerpo.replace(/<\//g, '<\\/')))
      .replace(MARCA_TITULO, () => titulo.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c])))
  }
  const html = armar(plantilla)
  for (const marca of [MARCA_TITULO, MARCA_CONTENIDO]) {
    const n = cuenta(html, marca)
    if (n !== 1) return { ok: false, error: 'Debe tener exactamente una marca ' + marca + ' y tiene ' + n + '. Es donde n8n pone el título y el contenido del recurso.' }
  }
  if (html.includes(MARCA_FIN)) return { ok: false, error: 'Hay una marca ' + MARCA_FIN + ' sin su /*CONTENIDO*/ de apertura delante (o repetida). El contenido de ejemplo va entre las dos.' }
  for (const marca of MARCAS_INTERNAS) {
    if (html.includes(marca)) return { ok: false, error: 'Quedó sin reemplazar ' + marca + ': esa marca la arma el sistema y no puede repetirse.' }
  }
  return { ok: true, html, ejemplo, esquema: ejemplo ? esquema : null, ficha: leerFicha(crudo) }
}

// Lo que la ficha (comentario HTML al inicio) dice de la plantilla: «Categoría Praxia: G-12» (o «ACT-G-01»), «Formación: especializacion» y, en las actividades, «Tipo de actividad: calificable» o «práctica» (también vale «Uso: Calificable» o «Práctica»).
const ALIAS_FORMACION = { tecnologico: 'tecnologico', tecnologia: 'tecnologico', profesional: 'profesional', licenciatura: 'profesional', especializacion: 'especializacion', doctorado: 'doctorado', educacion: 'educacion-continua' } // «Educación continua» y «educacion-continua» se leen por su primera palabra
export function leerFicha(crudo) {
  const comentarios = [...String(crudo).matchAll(/<!--([\s\S]*?)-->/g)].map((m) => m[1]).join(String.fromCharCode(10))
  const c = /Categor[ií]a\s+Praxia\s*:\s*([A-Za-z]{1,4}(?:-[A-Za-z]{1,4}){0,2}-\d{2,3}(?:-(?:TEC|PRO|ESP|DOC|EDC)(?![A-Za-z]))?)/i.exec(comentarios)
  // El tipo de la actividad puede venir como «Tipo de actividad: calificable» o, como lo escriben las skills de actividades, «Uso: Calificable | Práctica».
  const t = /(?:Tipo\s+de\s+actividad|Uso)\s*:\s*(calificable|pr[aá]ctica)/i.exec(comentarios) // solo cuenta en las categorías de actividad
  const f = /Formaci[oó]n\s*:\s*([A-Za-zÁÉÍÓÚáéíóúñÑ]+)/i.exec(comentarios)
  const forma = f ? ALIAS_FORMACION[f[1].normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()] : null
  return { categoria: c ? c[1].toUpperCase() : null, formacion: forma || null, calificable: t ? /^calificable$/i.test(t[1]) : null }
}

// Campos del contenido de ejemplo: lista ordenada de rutas con su tipo («bloques[].titulo:texto»). Dos variantes de la misma categoría deben tener la misma.
// «nivel» y «meta.nivel» no cuentan: la formación es opcional en cualquier plantilla.
const IGNORAR_CAMPOS = new Set(['nivel', 'meta.nivel'])
export function esquemaDe(datos) {
  const out = new Set()
  const visitar = (v, ruta) => {
    if (v === null || v === undefined) return
    if (Array.isArray(v)) { out.add(ruta + ':[]'); for (const x of v) visitar(x, ruta + '[]'); return }
    if (typeof v === 'object') { if (ruta) out.add(ruta + ':{}'); for (const k of Object.keys(v)) visitar(v[k], ruta ? ruta + '.' + k : k); return }
    out.add(ruta + ':' + (typeof v === 'number' ? 'numero' : typeof v === 'boolean' ? 'booleano' : 'texto'))
  }
  visitar(datos, '')
  return [...out].filter((p) => !IGNORAR_CAMPOS.has(p.split(':')[0])).sort()
}
// El esquema guardado («bloques[].titulo:texto») en forma legible por máquina para n8n: [{ ruta: 'bloques[].titulo', tipo: 'texto' }].
// tipo: texto | numero | booleano | lista (la ruta es un arreglo; sus elementos llevan «[]» en la ruta) | objeto.
const TIPO_ESQUEMA = { '[]': 'lista', '{}': 'objeto' }
export function esquemaEstructurado(esquema) {
  if (!Array.isArray(esquema)) return null
  return esquema.filter((p) => typeof p === 'string' && p.includes(':')).map((p) => {
    const i = p.lastIndexOf(':')
    const t = p.slice(i + 1)
    return { ruta: p.slice(0, i), tipo: TIPO_ESQUEMA[t] || t }
  })
}
export function compararEsquemas(referencia, nuevo) {
  const r = new Set(referencia), n = new Set(nuevo)
  const faltan = referencia.filter((p) => !n.has(p)), sobran = nuevo.filter((p) => !r.has(p))
  return { coincide: !faltan.length && !sobran.length, faltan, sobran }
}

// De lo que «sobra» en un contenido frente a lo guardado, lo que NO se acepta. Sí se aceptan los campos de imagen que la plantilla tiene en su esquema y el contenido
// guardado no traía (generado con una versión anterior): el editor los agrega vacíos para poder ponerles foto. Vale el campo «…_url» y su descripción al lado.
const RE_CAMPO_IMAGEN = /(?:^|\.)[A-Za-z0-9_]*(?:img|imagen|foto|figura)[A-Za-z0-9_]*_url:texto$/i
export function sobranSinImagenes(sobran, esquemaPlantilla) {
  const e = new Set(Array.isArray(esquemaPlantilla) ? esquemaPlantilla : [])
  const esImagen = (x) => e.has(x) && RE_CAMPO_IMAGEN.test(x)
  return sobran.filter((x) => !esImagen(x) && !(e.has(x) && /:texto$/.test(x) && esImagen(x.replace(/:texto$/, '_url:texto'))))
}

// Entre variantes de una categoría, los espacios de foto SÍ pueden cambiar (una lleva foto en la portada y otra no): el campo «…_url» y su descripción al lado no cuentan.
// Antes se rechazaban, y para ponerle una foto a un diseño había que escribirla fija en el código: salía igual en todos los cursos y no se podía cambiar desde el editor.
// «fotos» dice cuáles difieren (rutas sin tipo), para avisar.
export function compararVariantes(referencia, nuevo) {
  const c = compararEsquemas(referencia, nuevo)
  const faltan = sobranSinImagenes(c.faltan, referencia), sobran = sobranSinImagenes(c.sobran, nuevo)
  const fotos = (todas, resto) => todas.filter((x) => RE_CAMPO_IMAGEN.test(x) && !resto.includes(x)).map((x) => x.slice(0, x.lastIndexOf(':')))
  return { coincide: !faltan.length && !sobran.length, faltan, sobran, fotos: { faltan: fotos(c.faltan, faltan), sobran: fotos(c.sobran, sobran) } }
}

// Fotos de un curso escritas en el código de la plantilla (fuera del contenido de ejemplo y de los comentarios): las del banco y las de la carpeta de un curso.
// También cuenta la dirección a medias («…/Banco-Imagenes-DIEPO/IMG-» + número). IMAGEN_EJEMPLO no cuenta: ahí el sistema pone la imagen principal del recurso.
// Se busca la marca y desde ahí se retrocede hasta el comienzo de la dirección. Con la búsqueda empezando por «cualquier texto» cada imagen incrustada (base64) la hacía repetir
// desde cada letra: 5 segundos por plantilla con todo Praxia detenido (30-dic-2026).
const RE_FOTO_CURSO = /(?:Banco(?:-|%20| )Imagenes(?:-|%20| )DIEPO|digitaloceanspaces\.com\/(?:[^\s"'`(),;<>]*\/)?Cursos)\/[^\s"'`(),;<>]*/gi
const RE_CORTE = /[\s"'`(),;<>]/
export function fotosFijas(crudo) {
  const t = String(crudo || '').replace(RE_EJEMPLO, '').replace(/<!--[\s\S]*?-->/g, '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\\\//g, '/')
    .replace(/(?:var|let|const)\s+IMAGEN_EJEMPLO\s*=\s*(?:'[^'\n]*'|"[^"\n]*")/g, '')
  const fotos = new Set()
  let fin = 0
  for (const m of t.matchAll(RE_FOTO_CURSO)) {
    let i = m.index
    while (i > fin && !RE_CORTE.test(t[i - 1])) i--
    fin = m.index + m[0].length
    fotos.add(t.slice(i, fin))
  }
  return [...fotos]
}

// Cabeceras con las que se entrega una plantilla subida: aislada del resto de la plataforma.
export const CABECERAS_AISLADAS = {
  'Content-Type': 'text/html; charset=utf-8',
  'Content-Security-Policy': 'sandbox allow-scripts allow-popups allow-forms allow-modals',
  'X-Content-Type-Options': 'nosniff'
}
