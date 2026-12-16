// Catálogo de recursos y actividades (servidor/recursos/matriz-aula/catalogo-recursos.json, generado una vez desde «Matriz_IDs_recursos.xlsx»).
// Empareja por nombre sin mayúsculas, tildes ni plural; no se lee ningún xlsx en ejecución.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const RUTA_CATALOGO = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'recursos', 'matriz-aula', 'catalogo-recursos.json')
export const CATALOGO = JSON.parse(fs.readFileSync(RUTA_CATALOGO, 'utf8'))

// Singular/plural y tildes no cuentan al emparejar «Boletín técnico especializado» con «Boletines técnicos especializados».
const raiz = (w) => { if (w.length <= 3) return w; if (/[nrldz]es$/.test(w)) return w.slice(0, -2); return /[^s]s$/.test(w) ? w.slice(0, -1) : w }
export const palabras = (s) => (typeof s === 'string' || typeof s === 'number' ? String(s) : '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).map(raiz)

// Nombres con que el guion y la plantilla llaman a los tres recursos audiovisuales del cuadro «videos y audio».
const ALIAS = { 'G-05': ['Video académico'], 'G-06': ['Microlearning', 'Video de microlearning'], 'G-07': [] }
export const VIDEO_AUDIO = { 'G-06': 'Microlearning', 'G-05': 'Video académico', 'G-07': 'Podcast' } // id del catálogo → nombre del cuadro
export const TIPOS_VIDEO_AUDIO = Object.values(VIDEO_AUDIO)

// 1.º coincidencia exacta de todas las palabras (o de las letras juntas: «micro-learning» = «microlearning»); 2.º el nombre del guion es el comienzo del nombre del catálogo y solo uno lo cumple.
function indice(items, extra = {}) {
  const lineas = items.flatMap((it) => [...it.nombres, ...(extra[it.id] || [])].map((n) => ({ it, p: palabras(n) })))
  return (nombre) => {
    const k = palabras(nombre)
    if (!k.length) return null
    const junto = k.join('')
    const igual = lineas.find((l) => l.p.join('') === junto)
    if (igual) return igual.it
    const pref = [...new Set(lineas.filter((l) => l.p.length > k.length && k.every((w, i) => w === l.p[i])).map((l) => l.it))]
    return pref.length === 1 ? pref[0] : null
  }
}
// Actividad del catálogo cuyo nombre abre el texto («Estudio de caso: …», «Esquema gráfico sobre …»). Gana el nombre más largo; si ese largo lo cumplen actividades distintas, es ambiguo (null).
const lineasAct = CATALOGO.actividades.flatMap((it) => it.nombres.map((n) => ({ it, p: palabras(n) }))).filter((l) => l.p.length).sort((a, b) => b.p.length - a.p.length)
export function actividadEnTexto(texto) {
  const k = palabras(texto)
  const ok = lineasAct.filter((l) => l.p.length <= k.length && l.p.every((w, i) => w === k[i]))
  if (!ok.length) return null
  const largo = ok[0].p.length
  const ids = [...new Set(ok.filter((l) => l.p.length === largo).map((l) => l.it))]
  return ids.length === 1 ? ids[0] : null
}
export const recursoDeCatalogo = indice(CATALOGO.recursos, ALIAS)
const actividadPorNombre = indice(CATALOGO.actividades)
export const actividadDeCatalogo = (nombre) => actividadPorNombre(nombre)

// Prefijos de título de actividad («Caso práctico sobre…») → nombre exacto de una actividad del catálogo (tabla editable prefijos-actividad.json).
// El tipo (Actividad/Entregable) sale del catálogo; al cargar se valida que cada actividad exista.
export const RUTA_PREFIJOS = path.join(path.dirname(RUTA_CATALOGO), 'prefijos-actividad.json')
const limpio = (s) => (typeof s === 'string' ? s : '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()
export function cargarPrefijos(lista, catalogo = CATALOGO) {
  if (!Array.isArray(lista)) throw new Error('prefijos-actividad.json: debe ser una lista de {prefijo, actividad}.')
  return lista.map((x, i) => {
    const prefijo = limpio(x && x.prefijo); const nombre = x && x.actividad
    if (!prefijo) throw new Error(`prefijos-actividad.json: el elemento ${i + 1} no tiene «prefijo».`)
    const it = catalogo.actividades.find((a) => a.nombres.some((n) => limpio(n) === limpio(nombre)))
    if (!it) throw new Error(`prefijos-actividad.json: la actividad «${nombre}» (prefijo «${x.prefijo}») no existe en la hoja de actividades del catálogo.`)
    return { prefijo, it }
  }).sort((a, b) => b.prefijo.length - a.prefijo.length)
}
const PREFIJOS = cargarPrefijos(JSON.parse(fs.readFileSync(RUTA_PREFIJOS, 'utf8')))
// Actividad del catálogo según el COMIENZO del título (tras símbolos o espacios iniciales); el prefijo termina en límite de palabra. null si ninguno.
export function actividadPorPrefijo(titulo, prefijos = PREFIJOS) {
  const t = limpio(titulo).replace(/^[^a-z0-9]+/, '')
  const p = prefijos.find((x) => t.startsWith(x.prefijo) && !/[a-z0-9]/.test(t[x.prefijo.length] || ''))
  return p ? p.it : null
}

// Qué es un recurso del catálogo: Video (G-05, G-06), Audio (G-07), HTML (los demás de producción HTML).
export const configuracionDeCatalogo = (r) => (r.id === 'G-07' ? 'Audio' : r.id === 'G-05' || r.id === 'G-06' || r.produccion !== 'HTML' ? 'Video' : 'HTML')
