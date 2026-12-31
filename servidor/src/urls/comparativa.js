// El archivo comparativo «url_vieja → url_nueva» (.csv con ; , o tabulador, y .xlsx). Lo dudoso no se aplica: se marca y se explica.
import * as cheerio from 'cheerio'
import JSZip from 'jszip'
import { clave, desenvolver } from './normalizar.js'

export const MAX_FILAS = 5000
export class ErrorArchivo extends Error {}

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

export async function filasDeXlsx(datos) {
  const zip = await JSZip.loadAsync(datos)
  const xml = async (ruta) => { const f = zip.file(ruta); return f ? cheerio.load(await f.async('string'), { xmlMode: true }) : null }
  const libro = await xml('xl/workbook.xml')
  const rels = await xml('xl/_rels/workbook.xml.rels')
  if (!libro || !rels) throw new ErrorArchivo('El archivo no es un libro de Excel válido.')
  const rid = libro('sheet').first().attr('r:id')
  const destino = String(rels('Relationship').filter((_, r) => rels(r).attr('Id') === rid).attr('Target') || '')
  const hoja = await xml(destino.startsWith('/') ? destino.slice(1) : 'xl/' + destino)
  if (!hoja) throw new ErrorArchivo('No se encontró la primera hoja del libro.')
  const comunes = await xml('xl/sharedStrings.xml')
  const textos = comunes ? comunes('si').toArray().map((si) => comunes(si).find('t').filter((_, t) => !comunes(t).closest('rPh').length).text()) : []
  return hoja('row').toArray().map((r) => {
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
}

// → { filas: [{ n, vieja, nueva }], sinNueva }. n = fila del archivo.
export async function leerArchivo(nombre, datos) {
  let crudas
  if (/\.xlsx$/i.test(nombre)) {
    try { crudas = await filasDeXlsx(datos) } catch (e) { throw e instanceof ErrorArchivo ? e : new ErrorArchivo('No se pudo abrir el Excel.') }
  } else if (/\.csv$/i.test(nombre)) {
    let texto
    try { texto = new TextDecoder('utf-8', { fatal: true }).decode(datos) } catch { texto = new TextDecoder('windows-1252').decode(datos) } // CSV guardado por Excel
    crudas = filasDeCsv(texto)
  } else throw new ErrorArchivo('Suba un archivo .csv o .xlsx.')

  const cabecera = (crudas[0] || []).map(nombreColumna)
  const iv = cabecera.indexOf('urlvieja'), inu = cabecera.indexOf('urlnueva')
  if (iv < 0 || inu < 0) throw new ErrorArchivo('La primera fila debe tener las columnas url_vieja y url_nueva.')
  const filas = []
  let sinNueva = 0
  crudas.slice(1).forEach((f, i) => {
    const vieja = String(f[iv] || '').trim(), nueva = String(f[inu] || '').trim()
    if (!vieja && !nueva) return
    if (!nueva) { sinNueva++; return }
    // Más campos que columnas: casi siempre una dirección con coma sin comillas, que llegaría cortada.
    const sobra = f.slice(cabecera.length).some((x) => String(x || '').trim() !== '')
    filas.push({ n: i + 2, vieja, nueva, ...(sobra ? { cortada: true } : {}) })
  })
  if (filas.length > MAX_FILAS) throw new ErrorArchivo('El archivo tiene más de ' + MAX_FILAS + ' filas.')
  return { filas, sinNueva }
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
