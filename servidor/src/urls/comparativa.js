// El archivo comparativo «url_vieja → url_nueva» (.csv con ; , o tabulador, y .xlsx). Lo dudoso no se aplica: se marca y se explica.
import * as cheerio from 'cheerio'
import JSZip from 'jszip'
import { clave, desenvolver } from './normalizar.js'

export const MAX_FILAS = 5000
export class ErrorArchivo extends Error {}

// Las plantillas de Praxia aparecen en los guiones pero no son bibliografía: nunca se cambian.
const PLANTILLA = /^https?:\/\/proyectos\.americana\.edu\.co(\/|$)/

const nombreColumna = (s) => String(s || '').normalize('NFD').toLowerCase().replace(/[^a-z]/g, '')

export function filasDeCsv(texto) {
  const t = String(texto).replace(/^\ufeff/, '')
  const primera = t.split(/\r?\n/, 1)[0]
  const sep = [';', '\t', ','].map((s) => [s, primera.split(s).length]).sort((a, b) => b[1] - a[1])[0][0]
  const filas = []
  let fila = [], campo = '', comillas = false
  for (let i = 0; i < t.length; i++) {
    const c = t[i]
    if (comillas) {
      if (c === '"' && t[i + 1] === '"') { campo += '"'; i++ } else if (c === '"') comillas = false
      else campo += c
    } else if (c === '"' && campo === '') comillas = true
    else if (c === sep) { fila.push(campo); campo = '' } else if (c === '\n') { fila.push(campo); filas.push(fila); fila = []; campo = '' } else if (c !== '\r') campo += c
  }
  if (campo !== '' || fila.length) { fila.push(campo); filas.push(fila) }
  return filas
}

const columnaDe = (ref) => [...ref.replace(/\d+$/, '')].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1

// Encabezados admitidos: url_vieja/url_nueva, o los del informe de bibliografía de DIEPO («Enlace» y «DIEPO S3»).
const COLUMNAS = [['urlvieja', 'urlnueva'], ['enlace', 'diepos']]
const columnasDe = (cabecera) => {
  const c = (cabecera || []).map(nombreColumna)
  for (const [v, n] of COLUMNAS) if (c.includes(v) && c.includes(n)) return { iv: c.indexOf(v), inu: c.indexOf(n), ancho: c.length }
  return null
}

// Devuelve las filas de la primera hoja que tenga las columnas; si ninguna las tiene, las de la primera.
export async function filasDeXlsx(datos) {
  const zip = await JSZip.loadAsync(datos)
  const xml = async (ruta) => { const f = zip.file(ruta); return f ? cheerio.load(await f.async('string'), { xmlMode: true }) : null }
  const libro = await xml('xl/workbook.xml')
  const rels = await xml('xl/_rels/workbook.xml.rels')
  if (!libro || !rels) throw new ErrorArchivo('El archivo no es un libro de Excel válido.')
  const comunes = await xml('xl/sharedStrings.xml')
  const textos = comunes ? comunes('si').toArray().map((si) => comunes(si).find('t').filter((_, t) => !comunes(t).closest('rPh').length).text()) : []
  const leerHoja = (hoja) => hoja('row').toArray().map((r) => {
    const fila = []
    hoja(r).children('c').each((i, c) => {
      const tipo = hoja(c).attr('t')
      const v = hoja(c).children('v').text()
      const valor = tipo === 's' ? textos[Number(v)] || '' : tipo === 'inlineStr' ? hoja(c).find('is t').text() : v
      const ref = hoja(c).attr('r')
      fila[ref ? columnaDe(ref) : i] = valor
    })
    return Array.from(fila, (x) => x ?? '')
  })
  let primera = null
  for (const s of libro('sheet').toArray()) {
    const rid = libro(s).attr('r:id')
    const destino = String(rels('Relationship').filter((_, r) => rels(r).attr('Id') === rid).attr('Target') || '')
    const hoja = await xml(destino.startsWith('/') ? destino.slice(1) : 'xl/' + destino)
    if (!hoja) continue
    const filas = leerHoja(hoja)
    if (columnasDe(filas[0])) return filas
    primera ||= filas
  }
  if (!primera) throw new ErrorArchivo('No se encontró la primera hoja del libro.')
  return primera
}

// Nombre de syllabus comparable: sin la fecha que le pega el informe, sin tildes ni signos.
const FECHA = /\s*\d{1,2}\/\d{1,2}\/\d{4}.*$/s
export const claveSyllabus = (s) => String(s || '').replace(FECHA, '').normalize('NFD').toLowerCase().replace(/[^a-z0-9]/g, '')

// El informe llama a muchos syllabus por el título de su documento («7. Syllabus - X Ok. (1) - Google Docs») y Praxia por el nombre del curso
// («7. Syllabus - X»). Se comparan de lo más exacto a lo más suelto: completo, sin lo que pone Google, y sin la copia, el «Ok.» ni la numeración.
const DE_GOOGLE = [/\s*-\s*Google Docs$/i, /\s*\.docx?$/i]
const DE_COPIA = [...DE_GOOGLE, /\s*\(\d{1,2}\)$/, /\s*\bok\b[.\s]*$/i, /[\s_]+\d{6,8}$/]
const INICIO = /^(?:(?:copia de|copy of)\s+)*[\s_]*(?:\d{1,2}[.)][\s_-]*)?(?:syllabus(?:\s+actualizado)?)?/i
const sinFinal = (s, sobra) => {
  let t = String(s).replace(FECHA, '').trim(), antes
  do { antes = t; for (const r of sobra) t = t.replace(r, '').trim() } while (t !== antes)
  return t
}
const PASOS = [claveSyllabus, (s) => claveSyllabus(sinFinal(s, DE_GOOGLE)), (s) => claveSyllabus(sinFinal(s, DE_COPIA).replace(INICIO, ''))]

// nombres: Map clave → nombre en el archivo. → { clave, nombre, parecidos }. Solo vale si hay UNO; con dos o más no se adivina: van en «parecidos».
export function syllabusEnArchivo(nombres, curso) {
  const buscado = String(curso || '').replace(/\s*\(versión \d+\)$/i, '') // lo añade Praxia a los cursos repetidos
  for (const paso of PASOS) {
    const k = paso(buscado)
    const iguales = k ? [...nombres].filter(([, n]) => paso(n) === k) : []
    if (iguales.length === 1) return { clave: iguales[0][0], nombre: iguales[0][1], parecidos: [] }
    if (iguales.length) return { clave: '', nombre: '', parecidos: iguales.map(([, n]) => n) }
  }
  return { clave: '', nombre: '', parecidos: [] }
}

// → { filas: [{ n, vieja, nueva, syllabus? }], sinNueva, vacias, nombres }. n = fila del archivo. «Syllabus» viene en celdas combinadas: vale hasta el siguiente.
export async function leerArchivo(nombre, datos) {
  let crudas
  if (/\.xlsx$/i.test(nombre)) {
    try { crudas = await filasDeXlsx(datos) } catch (e) { throw e instanceof ErrorArchivo ? e : new ErrorArchivo('No se pudo abrir el Excel.') }
  } else if (/\.csv$/i.test(nombre)) {
    let texto
    try { texto = new TextDecoder('utf-8', { fatal: true }).decode(datos) } catch { texto = new TextDecoder('windows-1252').decode(datos) } // CSV guardado por Excel
    crudas = filasDeCsv(texto)
  } else throw new ErrorArchivo('Suba un archivo .csv o .xlsx.')

  const columnas = columnasDe(crudas[0])
  if (!columnas) throw new ErrorArchivo('La primera fila debe tener las columnas url_vieja y url_nueva (o «Enlace» y «DIEPO S3»).')
  const { iv, inu, ancho } = columnas
  const cabecera = (crudas[0] || []).map(nombreColumna)
  const is = cabecera.findIndex((c) => c === 'syllabuslectura' || c === 'syllabus')
  const filas = [], vacias = [], nombres = new Map()
  let sinNueva = 0, syllabus = ''
  crudas.slice(1).forEach((f, i) => {
    const k = is >= 0 ? claveSyllabus(f[is]) : ''
    if (k) { syllabus = k; if (!nombres.has(k)) nombres.set(k, String(f[is]).replace(FECHA, '').replace(/\s+/g, ' ').trim()) }
    const vieja = String(f[iv] || '').trim(), nueva = String(f[inu] || '').trim()
    if (!vieja && !nueva) return
    if (!nueva) { sinNueva++; vacias.push(syllabus); return } // celda vacía al frente: no se toca
    // Más campos que columnas: casi siempre una dirección con coma sin comillas, que llegaría cortada.
    const sobra = f.slice(ancho).some((x) => String(x || '').trim() !== '')
    filas.push({ n: i + 2, vieja, nueva, ...(is >= 0 ? { syllabus } : {}), ...(sobra ? { cortada: true } : {}) })
  })
  if (filas.length > MAX_FILAS) throw new ErrorArchivo('El archivo tiene más de ' + MAX_FILAS + ' filas.')
  return { filas, sinNueva, vacias, nombres }
}

// Marca cada fila: 'lista' | 'invalida' | 'igual' | 'conflicto'. Las filas repetidas e idénticas quedan una sola vez.
export function analizar(filas) {
  const vistas = new Set()
  const salida = []
  for (const f of filas) {
    const vieja = String(f.vieja || '').trim(), nueva = desenvolver(f.nueva)
    const kv = clave(vieja), kn = clave(nueva)
    const x = { n: f.n, vieja, nueva, claveVieja: kv, claveNueva: kn, estado: 'lista', detalle: '' }
    const mal = (estado, detalle) => Object.assign(x, { estado, detalle })
    if (f.cortada) mal('invalida', 'La fila tiene más campos que columnas (¿una dirección con coma sin comillas?).')
    else if (!kv || vieja.length > 2000) mal('invalida', 'La URL vieja no es una dirección http(s).')
    else if (!kn || /[\s<>"«»“”]/.test(nueva) || nueva.length > 2000) mal('invalida', 'La URL nueva no es una dirección http(s) válida (sin espacios: use %20).')
    else if (PLANTILLA.test(kv)) mal('invalida', 'Es una plantilla de Praxia: no se toca.')
    else if (kv === kn) mal('igual', 'La URL nueva es la misma.')
    const marca = kv + '\n' + (kn || nueva)
    if (x.estado === 'lista' && vistas.has(marca)) continue
    vistas.add(marca)
    salida.push(x)
  }
  const nuevas = new Map()
  for (const x of salida.filter((y) => y.estado === 'lista')) nuevas.set(x.claveVieja, (nuevas.get(x.claveVieja) || new Set()).add(x.nueva))
  const viejas = new Set(nuevas.keys())
  const destinos = new Set(salida.filter((y) => y.estado === 'lista').map((y) => y.claveNueva))
  for (const x of salida.filter((y) => y.estado === 'lista')) {
    if (nuevas.get(x.claveVieja).size > 1) Object.assign(x, { estado: 'conflicto', detalle: 'La misma URL vieja tiene dos URL nuevas distintas.' })
    else if (viejas.has(x.claveNueva) || destinos.has(x.claveVieja)) Object.assign(x, { estado: 'conflicto', detalle: 'Cambios encadenados: una URL nueva de este archivo es también URL vieja de otra fila.' })
  }
  return salida
}

// Una URL vieja con varias URL nuevas es un conflicto, salvo que sean copias del MISMO archivo (mismo nombre, ETag y tamaño):
// entonces se usa la primera. Si algo no se puede comprobar, sigue en conflicto.
export async function unirCopias(filas, comprobar) {
  const analizadas = analizar(filas)
  const grupos = new Map()
  for (const x of analizadas) if (x.estado === 'conflicto') grupos.set(x.claveVieja, [...(grupos.get(x.claveVieja) || []), x])
  const nombre = (u) => u.split(/[?#]/)[0].split('/').pop()
  const sobran = new Set(), notas = new Map()
  for (const [k, g] of grupos) {
    if (g.length < 2 || new Set(g.map((x) => nombre(x.claveNueva))).size !== 1) continue
    const r = await Promise.all(g.map((x) => comprobar(x.nueva)))
    if (!r.every((y) => y.ok && y.huella) || new Set(r.map((y) => y.huella)).size !== 1) continue
    g.slice(1).forEach((x) => sobran.add(x))
    notas.set(k, g.length + ' copias idénticas en el archivo: se usa la primera.')
  }
  if (!sobran.size) return analizadas
  return analizar(analizadas.filter((x) => !sobran.has(x))).map((x) => (x.estado === 'lista' && notas.has(x.claveVieja) ? { ...x, detalle: notas.get(x.claveVieja) } : x))
}
