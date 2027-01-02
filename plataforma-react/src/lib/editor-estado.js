// Piezas puras del editor de recursos (sin React): se prueban con node --test (editor-estado.test.mjs).
import { porPublicar } from './estado-diseno.js'
import { pasaSinPlantillas } from './sin-plantillas.js'

const esContenedor = (v) => v !== null && typeof v === 'object'

// Textos que difieren entre dos contenidos: [{ ruta, antes, ahora }]. Lo que solo está en un lado sale con el otro en ''.
export function textosCambiados(antes, ahora) {
  const salida = []
  const ver = (a, b, ruta) => {
    if (esContenedor(a) || esContenedor(b)) {
      const arreglo = Array.isArray(a) || Array.isArray(b)
      const claves = new Set([...(esContenedor(a) ? Object.keys(a) : []), ...(esContenedor(b) ? Object.keys(b) : [])])
      claves.forEach((k) => ver(esContenedor(a) ? a[k] : undefined, esContenedor(b) ? b[k] : undefined, arreglo ? ruta + '[' + k + ']' : ruta ? ruta + '.' + k : k))
    }
    const x = typeof a === 'string' ? a : '', y = typeof b === 'string' ? b : ''
    if (x !== y) salida.push({ ruta, antes: x, ahora: y })
  }
  ver(antes, ahora, '')
  return salida
}

export const DISTRIBUCION = { modo: 'dividida', orient: 'h', invertido: false, frac: 0.7, flota: { x: 40, y: 20, w: 360, h: 420, min: false } }

// Distribución guardada en el navegador: se valida campo por campo y lo que no sirva queda por defecto. Nunca lanza.
export function leerDistribucion(texto) {
  let g = null
  try { g = JSON.parse(texto) } catch { /* texto inválido */ }
  if (!esContenedor(g)) g = {}
  const f = esContenedor(g.flota) ? g.flota : {}
  const uno = (v, lista, def) => (lista.includes(v) ? v : def)
  const numero = (v, min, max, def) => (Number.isFinite(v) && v >= min && v <= max ? v : def)
  const si = (v, def) => (typeof v === 'boolean' ? v : def)
  const d = DISTRIBUCION
  return {
    modo: uno(g.modo, ['dividida', 'flotante', 'recurso'], d.modo),
    orient: uno(g.orient, ['h', 'v'], d.orient),
    invertido: si(g.invertido, d.invertido),
    frac: numero(g.frac, 0.2, 0.85, d.frac),
    flota: { x: numero(f.x, 0, Infinity, d.flota.x), y: numero(f.y, 0, Infinity, d.flota.y), w: numero(f.w, 280, Infinity, d.flota.w), h: numero(f.h, 200, Infinity, d.flota.h), min: si(f.min, d.flota.min) },
  }
}

// Lo que espera al diseñador: lo generado sin aprobar y lo que cambió después de publicarlo (o no terminó de publicarse).
export const porRevisar = (r) => r.estado === 'POR_REVISAR' || porPublicar(r)

// La actividad de un video sale siempre (aún sin generar): ahí se ve en qué va su video y desde ahí se pide. En un curso que pasa sin plantillas salen todos los que se
// generan (lib/sin-plantillas.js): se abren para leer su guion y elegirles la suya.
export function pasaFiltro(r, filtro) {
  if (filtro === 'todos') return true
  if (filtro === 'revisar') return porRevisar(r)
  if (filtro === 'devueltos') return !!r.auditoria && r.auditoria.estado === 'correccion'
  if ((filtro === 'auditoria' || filtro === 'aprobados') && porPublicar(r)) return false // le toca al diseñador: sale en «Por revisar»
  if (filtro === 'auditoria') return !!r.auditoria && (r.auditoria.estado === 'aprobado' ? !!r.auditoria.cambio : r.auditoria.estado !== 'correccion') // con el auditor, también lo ya corregido y lo que cambió después
  if (filtro === 'aprobados') return !!r.auditoria && r.auditoria.estado === 'aprobado' && !r.auditoria.cambio
  return r.estado !== 'PENDIENTE' || !!r.enCola || !!r.actividadVideo || pasaSinPlantillas(r)
}

const plano = (t) => String(t || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
export function coincide(r, busqueda) {
  const donde = plano((r.codigo || '') + ' ' + (r.titulo || '') + (r.actividadVideo ? ' actividad de video' : ''))
  return plano(busqueda).split(/\s+/).filter(Boolean).every((p) => donde.includes(p))
}

// Tema de un recurso: el que avisó n8n o, si falta, el del código («U1-T4-R6» → 4). 0 = sin tema.
export const temaDe = (r) => { if (r.tema != null && Number.isFinite(Number(r.tema))) return Number(r.tema); const m = /-T(\d+)-/i.exec(r.codigo || ''); return m ? Number(m[1]) : 0 }

// Los filtros de la auditoría solo existen mientras haya algo enviado: si el auditor devuelve el curso con uno puesto, se ven todos.
export const filtroVigente = (recursos, filtro) => (['devueltos', 'auditoria', 'aprobados'].includes(filtro) && !recursos.some((r) => r.auditoria) ? 'todos' : filtro)

// Recurso anterior y siguiente (por unidad, tema y código) entre los que se pueden abrir y pasan el filtro y la búsqueda; el actual siempre cuenta.
export function vecinos(recursos, id, filtro, busqueda) {
  const orden = (a, b) => (a.unidad || 0) - (b.unidad || 0) || temaDe(a) - temaDe(b) || String(a.codigo || a.id).localeCompare(String(b.codigo || b.id), undefined, { numeric: true })
  const lista = recursos.filter((r) => r.id === id || ((r.conContenido || r.estado === 'ERROR' || r.actividadVideo || pasaSinPlantillas(r)) && pasaFiltro(r, filtro) && coincide(r, busqueda))).sort(orden)
  const i = lista.findIndex((r) => r.id === id)
  return { anterior: i > 0 ? lista[i - 1] : null, siguiente: i >= 0 && i < lista.length - 1 ? lista[i + 1] : null }
}

// Fechas ISO: true solo si «a» es posterior a «b».
export function esMasNueva(a, b) {
  const x = a ? Date.parse(a) : NaN, y = b ? Date.parse(b) : NaN
  return x > y
}

const RE_CLAVE_IMAGEN = /(url|src|imagen|image)$/i // la misma de servidor/src/pipeline/imagenes-publicadas.js
const sinEncuadre = (v) => (typeof v === 'string' ? v.split('#')[0] : v)
const enRuta = (obj, ruta) => ruta.reduce((a, k) => (esContenedor(a) ? a[k] : undefined), obj)
const esEnlace = (v) => typeof v === 'string' && /^https:\/\//i.test(v)
const vacia = (v) => v == null || (typeof v === 'string' && !v.trim())
const sinImagenes = (o) => JSON.stringify(o, (k, v) => (RE_CLAVE_IMAGEN.test(k) ? undefined : v))
// Campos con clave de imagen: cb(valor, ruta). Un objeto bajo esa clave se recorre.
function cadaImagen(v, cb, ruta = []) {
  if (!esContenedor(v)) return
  for (const [k, x] of Object.entries(v)) {
    if (esContenedor(x)) cadaImagen(x, cb, [...ruta, k])
    else if (RE_CLAVE_IMAGEN.test(k)) cb(x, [...ruta, k])
  }
}
// Ruta en «base» del objeto de «mio» que está en «ruta»: la misma si es igual salvo imágenes; si no, la de uno igual (se movió);
// si no hay (cambió un texto suyo), la misma, solo cuando ninguna lista del camino cambió de largo.
function rutaEnBase(mio, base, ruta) {
  const yo = sinImagenes(enRuta(mio, ruta))
  if (sinImagenes(enRuta(base, ruta)) === yo) return ruta
  const buscar = (v, r) => {
    if (!esContenedor(v)) return null
    if (sinImagenes(v) === yo) return r
    for (const [k, x] of Object.entries(v)) { const hallada = buscar(x, [...r, k]); if (hallada) return hallada }
    return null
  }
  const otra = buscar(base, [])
  if (otra) return otra
  const mismoLargo = ruta.every((_, i) => { const l = enRuta(mio, ruta.slice(0, i)); return !Array.isArray(l) || l.length === enRuta(base, ruta.slice(0, i))?.length })
  return mismoLargo && esContenedor(enRuta(base, ruta)) ? ruta : null
}

// Al guardar sobre una versión nueva: copia de «mio» donde las imágenes que la persona no cambió respecto de «base» son las de «nuevo»
// (el servidor borra las reemplazadas al regenerar). Un elemento movido dentro de una lista toma la imagen nueva de donde estaba,
// y un campo que ella no llenó ni vació (vacío en «mio» y en «base») recibe el enlace que «nuevo» traiga.
export function conImagenesDe(mio, base, nuevo) {
  const salida = JSON.parse(JSON.stringify(mio))
  const poner = (ruta, v) => { enRuta(salida, ruta.slice(0, -1))[ruta.at(-1)] = v }
  const estaba = new Map() // imagen en «base» → su ruta
  cadaImagen(base, (x, ruta) => { const u = sinEncuadre(x); if (esEnlace(x) && !estaba.has(u)) estaba.set(u, ruta) })
  cadaImagen(mio, (x, ruta) => {
    if (vacia(x)) {
      const padre = rutaEnBase(mio, base, ruta.slice(0, -1))
      if (!padre) return
      const origen = [...padre, ruta.at(-1)], v = enRuta(nuevo, origen)
      if (vacia(enRuta(base, origen)) && esEnlace(v)) poner(ruta, v)
      return
    }
    if (!esEnlace(x)) return
    const u = sinEncuadre(x)
    const origen = sinEncuadre(enRuta(base, ruta)) === u ? ruta : estaba.get(u)
    if (!origen) return // la eligió la persona
    const v = enRuta(nuevo, origen)
    if (typeof v === 'string') poner(ruta, v)
  })
  return salida
}
