// Pantalla «Generar evaluaciones», modo «carpeta del curso»: el docente pega solo la carpeta del curso y Praxia le muestra el syllabus y las carpetas de
// guiones para que elija qué guiones evaluar. Praxia no tiene acceso propio a Drive: pide la lista al flujo de n8n «DIEPO - Explorar carpeta de curso»,
// que la lee con la cuenta de automatización SOLO después de confirmar el pedido con Praxia (GET /api/evaluaciones-explorar/:id con el token de un solo
// uso que Praxia le pasó; Praxia guarda solo su hash y lo compara en tiempo constante). Si n8n no responde, se intenta leer la carpeta como pública.
// Solo se manejan nombres, IDs y tipos: el contenido de los documentos lo lee después el flujo de evaluaciones.
import crypto from 'node:crypto'
import { listarCarpetaPublica } from '../piloto/google.js'

export const CLAVE_EXPLORAR = 'n8n.evaluaciones_explorar'
export const WEBHOOK_EXPLORAR_DEFECTO = 'https://n8n.americana.edu.co/webhook/explorar-carpeta-curso'
const VIGENCIA_MS = 3 * 60 * 1000
const TIEMPO_N8N_MS = 90 * 1000
const MAX_CARPETAS = 40
const RE_ID = /^[A-Za-z0-9_-]{10,100}$/

const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
const urlDoc = (id) => 'https://docs.google.com/document/d/' + id + '/edit'
const urlCarpeta = (id) => 'https://drive.google.com/drive/folders/' + id
const sha = (t) => crypto.createHash('sha256').update(String(t)).digest('hex')

// ID de carpeta (y resourcekey, si la hay) a partir del enlace pegado.
export function idDeCarpeta(url) {
  const m = /^https:\/\/drive\.google\.com\/drive\/(?:u\/\d+\/)?folders\/([A-Za-z0-9_-]{10,100})/.exec(String(url || '').trim())
  if (!m) return null
  const rk = /[?&]resourcekey=([A-Za-z0-9_-]{1,64})/.exec(String(url))
  return { id: m[1], resourcekey: rk ? rk[1] : '' }
}

// ---- Clasificación (pura) ------------------------------------------------------------------------------------------------------
// listado = { nombre, entradas: [{ id, nombre, tipo }], carpetas: [{ id, nombre, entradas: [...], legible }] }
// → { carpeta, syllabus: [doc], unidades: { [n]: doc }, carpetas: [{ id, nombre, url, unidad, documentos: [{ id, nombre, url, tema }], otros }] }
const RE_SYLLABUS = /syllabus|silabo|syllabo/
const unidadDeCarpeta = (nombre) => { const m = /^guion(?:es)? ?u(?:nidad)? ?0?(\d{1,3})\b/.exec(norm(nombre)); return m ? Number(m[1]) : null }
const unidadDeDoc = (nombre) => { const m = /^(?:estructura[^0-9]*)?unidad ?0?(\d{1,3})\b/.exec(norm(nombre)); return m ? Number(m[1]) : null }
const temaDeGuion = (nombre) => { const m = /u ?0?\d{1,3} ?t ?0?(\d{1,3})\b/.exec(norm(nombre).replace(/ /g, ' ')); return m ? Number(m[1]) : null }
const limpias = (lista) => (Array.isArray(lista) ? lista : []).filter((e) => e && RE_ID.test(String(e.id))).map((e) => ({ id: String(e.id), nombre: String(e.nombre || '').slice(0, 300), tipo: ['carpeta', 'doc', 'docx', 'hoja', 'otro'].includes(e.tipo) ? e.tipo : 'otro' }))
const docDe = (e) => ({ id: e.id, nombre: e.nombre, url: urlDoc(e.id) })

export function clasificarCarpetaCurso(listado, carpetaId) {
  const raiz = limpias(listado && listado.entradas)
  const subs = (Array.isArray(listado && listado.carpetas) ? listado.carpetas : []).filter((c) => c && RE_ID.test(String(c.id))).slice(0, MAX_CARPETAS)
  const docsRaiz = raiz.filter((e) => e.tipo === 'doc')
  let syllabus = docsRaiz.filter((e) => RE_SYLLABUS.test(norm(e.nombre))).map(docDe)
  const unidades = {}
  for (const e of docsRaiz) { const n = unidadDeDoc(e.nombre); if (n && !unidades[n]) unidades[n] = docDe(e) }
  const carpetas = []
  for (const c of subs) {
    const ents = limpias(c.entradas)
    const docs = ents.filter((e) => e.tipo === 'doc')
    if (!syllabus.length) syllabus = docs.filter((e) => RE_SYLLABUS.test(norm(e.nombre))).map(docDe)
    const guiones = docs.filter((e) => !RE_SYLLABUS.test(norm(e.nombre)) && !/^(banco de preguntas|informe de produccion)/.test(norm(e.nombre)))
    if (/^evaluaciones( |$)/.test(norm(c.nombre))) continue // carpetas de bancos ya generados
    if (!guiones.length && !ents.some((e) => e.tipo === 'docx')) continue
    const unidad = unidadDeCarpeta(c.nombre)
    carpetas.push({
      id: String(c.id), nombre: String(c.nombre || '').slice(0, 300), url: urlCarpeta(c.id), unidad, legible: c.legible !== false,
      documentos: guiones.map((e, k) => ({ ...docDe(e), tema: temaDeGuion(e.nombre) || k + 1 })).sort((a, b) => a.tema - b.tema || a.nombre.localeCompare(b.nombre, 'es', { numeric: true })),
      otros: ents.filter((e) => e.tipo === 'docx').length // archivos Word: el flujo necesita Google Docs
    })
  }
  carpetas.sort((a, b) => (a.unidad == null) - (b.unidad == null) || (a.unidad || 0) - (b.unidad || 0) || a.nombre.localeCompare(b.nombre, 'es', { numeric: true }))
  return { carpeta: { id: carpetaId, nombre: String((listado && listado.nombre) || '').slice(0, 300), url: urlCarpeta(carpetaId) }, syllabus, unidades, carpetas }
}

// ---- Pedidos de exploración en memoria (un solo proceso): id → { hash, carpetaId, vence } -------------------------------------
const pendientes = new Map()
const limpiar = () => { const t = Date.now(); for (const [k, v] of pendientes) if (v.vence < t) pendientes.delete(k) }
export function nuevaExploracion(carpetaId) {
  limpiar()
  const id = crypto.randomUUID()
  const token = crypto.randomBytes(32).toString('hex')
  pendientes.set(id, { hash: sha(token), carpetaId, vence: Date.now() + VIGENCIA_MS })
  return { id, token }
}
// Lo llama n8n: devuelve la carpeta del pedido si el token es el correcto. Un solo uso.
export function confirmarExploracion(id, token) {
  limpiar()
  const p = pendientes.get(String(id))
  if (!p || !/^[0-9a-f]{64}$/.test(String(token))) return null
  const a = Buffer.from(sha(token), 'hex'); const b = Buffer.from(p.hash, 'hex')
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null
  pendientes.delete(String(id))
  return p.carpetaId
}
export const olvidarExploracion = (id) => pendientes.delete(String(id))

// ---- Lectura: n8n primero; si no responde, la carpeta como pública --------------------------------------------------------------
export class ErrorExplorar extends Error { constructor (codigo) { super(codigo); this.codigo = codigo } }

export async function listarConN8n({ url, carpetaId, base, llamar = fetch }) {
  const { id, token } = nuevaExploracion(carpetaId)
  try {
    const resp = await llamar(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ exploracion_id: id, carpeta_id: carpetaId, token, verificar_url: base + '/api/evaluaciones-explorar/' + id }), signal: AbortSignal.timeout(TIEMPO_N8N_MS), redirect: 'error' })
    let j = null
    try { j = await resp.json() } catch { j = null }
    if (j && j.ok === false && j.error === 'sin_acceso') throw new ErrorExplorar('sin_acceso')
    if (!resp.ok || !j || j.ok !== true || !Array.isArray(j.entradas)) throw new ErrorExplorar('n8n_no_responde')
    return j
  } finally { olvidarExploracion(id) }
}

export async function listarPublica({ carpetaId, resourcekey, listar = listarCarpetaPublica }) {
  const raiz = await listar(carpetaId, resourcekey)
  const subs = raiz.entradas.filter((e) => e.tipo === 'carpeta').slice(0, MAX_CARPETAS)
  const carpetas = []
  for (const c of subs) {
    try { carpetas.push({ id: c.id, nombre: c.nombre, entradas: (await listar(c.id)).entradas, legible: true }) } catch { carpetas.push({ id: c.id, nombre: c.nombre, entradas: [], legible: false }) }
  }
  return { nombre: raiz.nombre, entradas: raiz.entradas, carpetas }
}
