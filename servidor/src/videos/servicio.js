// Cliente del servicio de videos DIEPO (repo RogerOFG/MicroVideos---DIEPO, FastAPI) y las reglas para pedirle UN video de un guion.
// Contrato (acordado con la sesión «DIEPO - Videos», dic-2026):
//   POST /plantillas/revisar   (multipart: url)                       → qué videos trae el guion: { archivo, codigo, …, videos?: [{ codigo, … }] }
//   POST /lotes/archivos       (multipart: carpeta, enlaces, revision, editables, excluir, destino, referencia, clave_idempotencia, solicitado_por)
//                                                                       → 202 con el lote (igual que GET /lotes/{id}); repetir la clave devuelve el mismo lote
//   GET  /lotes/{id}           → { plantillas: [{ trabajo, estado, progreso, paso, mensaje, error, revision?: { token }, archivos_drive: [...] }] }
//   POST /lotes/{id}/cancelar · POST /videos/{trabajo}/regenerar (estado «error») · POST /videos/{trabajo}/drive (estado «error_drive»)
// Autenticación: cabecera X-API-Key = SERVICIO_VIDEOS_CLAVE (en el servicio, SERVICIO_CLAVE). La clave nunca sale al navegador.
import { config } from '../config.js'
import { sinUsuario } from '../db.js'
import { Q } from '../consultas.js'

export const ESTADOS_FINALES = new Set(['subido', 'error', 'error_drive', 'cancelado', 'rechazada', 'borrada', 'fallo_envio'])
export const COSTO_ESTIMADO_USD = 0.9 // por video (medido: académico de 4:39 ≈ US$0,91; podcast de 6:32 ≈ US$0,67)

export const configurado = () => Boolean(config.servicioVideosClave && config.servicioVideosUrl)
// Interruptor de la administración en «Conexión n8n» (tabla configuracion): «1» = encendido. Sin valor guardado, APAGADO.
export const CLAVE_VIDEOS_ACTIVO = 'videos.activo'
export async function activo() {
  try { const f = (await sinUsuario(Q.configLeer, [[CLAVE_VIDEOS_ACTIVO]])).rows[0]; return !!(f && f.valor === '1') } catch { return false }
}

// ¿Este recurso de la matriz es un video (lo genera el servicio de videos, no H5P)?
// Los de unidad sin tema (U1-VI: bienvenida, intro o cierre de la asignatura) no son del servicio de videos (su lector los salta): no se listan.
export function esVideo(r) {
  if (!r) return false
  const gen = String(r.generador || '').trim().toUpperCase()
  if (gen === 'H5P') return false
  if (!destinoDe(r).tema) return false
  if (/VIDEO/.test(gen)) return true
  return /(video|podcast|micro[\s-]?learning|micro[\s-]?video)/i.test(String(r.formato || ''))
}

// Formatos que por ahora no se generan (el servicio de videos también los rechaza). Para volver a permitir el microlearning: devolver '' aquí.
export const enPausa = (r) => (/micro/i.test(String((r && r.formato) || '')) || /\bG-06\b/i.test(String((r && r.codigo) || ''))
  ? 'Los microlearning están en pausa: falta el HTML de este recurso.' : '')

// Primer «token» de un código: «U1-T1-R3 · G-05-C» → «U1-T1-R3».
export const codigoBase = (c) => String(c || '').trim().split(/[\s·|]+/)[0].toUpperCase()

// Unidad, tema y número de recurso para la carpeta y el nombre del archivo (Audiovisuales/Unidad N/U1-T2-R3 - …). null en lo que falte.
export function destinoDe(r) {
  const c = codigoBase(r.codigo)
  const num = (v) => { const n = Number(v); return Number.isInteger(n) && n >= 1 && n <= 999 ? n : null }
  const unidad = num(r.unidad) || num((/^U(\d+)/i.exec(c) || [])[1])
  const tema = num(r.tema) || num((/-T(\d+)/i.exec(c) || [])[1])
  const recurso = num((/-R(\d+)/i.exec(c) || [])[1])
  return { unidad, tema, recurso }
}

// Qué posición (desde 0) ocupa el video de este recurso dentro del guion, según la respuesta de /plantillas/revisar.
// { posicion, total, archivo } o { error }.
export function ubicarVideo(revision, codigo) {
  if (!revision || typeof revision !== 'object') return { error: 'El servicio de videos no pudo leer el guion.' }
  const archivo = String(revision.archivo || '')
  const lista = Array.isArray(revision.videos) && revision.videos.length ? revision.videos : [revision]
  const buscado = codigoBase(codigo)
  const i = lista.findIndex((v) => codigoBase(v && v.codigo) === buscado && buscado)
  if (i >= 0) return { posicion: i, total: lista.length, archivo, video: lista[i] }
  // Guion de un solo video sin «Código del recurso» (formato LOCUCIÓN/VISUAL): es ese.
  if (lista.length === 1 && !codigoBase(lista[0].codigo)) return { posicion: 0, total: 1, archivo, video: lista[0] }
  const hay = lista.map((v) => codigoBase(v && v.codigo)).filter(Boolean)
  return { error: 'El guion no trae el video ' + buscado + (hay.length ? ' (trae: ' + hay.join(', ') + ').' : ' (no se encontró ningún video con código).') }
}

// Cuerpo multipart del pedido de UN video del guion (los demás videos del mismo guion se excluyen).
export function formularioLote({ carpeta, guionUrl, archivo, posicion, total, destino, referencia, clave, solicitadoPor, opciones = {} }) {
  const f = new FormData()
  f.set('carpeta', carpeta)
  f.set('enlaces', guionUrl)
  f.set('revision', opciones.revision === false ? 'false' : 'true') // por defecto, el flujo del servicio tal cual: revisión previa del editor
  f.set('formato_video', opciones.formato_video || 'webm')
  if (opciones.editables) f.set('editables', 'true') // paquete para editar el video (clips por escena, voz, música, subtítulos): el servicio lo guarda junto al video
  if (opciones.voz) f.set('voz', opciones.voz)
  const otros = []
  for (let i = 0; i < total; i++) if (i !== posicion) otros.push(i)
  if (otros.length) f.set('excluir', JSON.stringify({ [archivo]: otros }))
  f.set('destino', JSON.stringify({ [archivo]: { [String(posicion)]: destino } }))
  f.set('referencia', String(referencia || '').slice(0, 300))
  f.set('clave_idempotencia', String(clave || '').slice(0, 200))
  if (solicitadoPor) f.set('solicitado_por', String(solicitadoPor).slice(0, 200))
  return f
}

// Opciones de generación que se aceptan de la página (formato, voz, revisión previa, espacio para el avatar).
export const FORMATOS_VIDEO = ['mp4', 'webm'] // WebM es el recomendado y el de por defecto; «ambos» ya no se ofrece
export const opcionesDe = (o) => ({
  formato_video: FORMATOS_VIDEO.includes(o && o.formato_video) ? o.formato_video : 'webm',
  voz: o && typeof o.voz === 'string' && o.voz && !['aleatoria', 'automatica'].includes(o.voz) ? o.voz.slice(0, 100) : '',
  revision: !(o && o.revision === false),
  espacio_avatar: !!(o && o.espacio_avatar),
  editables: !!(o && o.editables === true),
})

// Detalle vivo de un pedido para la página (reloj, línea de estado, avisos); no se guarda en la base: se pide al servicio.
export function detalleDe(lote, p) {
  return {
    inicio: p.inicio || null, corre_desde: p.corre_desde || null, ahora: lote.ahora || null, fin: p.fin || null,
    eventos: Array.isArray(p.eventos) ? p.eventos.slice(-8).map((e) => ({ t: Number(e.t) || 0, m: String(e.m || '').slice(0, 200) })) : [],
    avisos: Array.isArray(p.avisos) ? p.avisos.slice(0, 8).map((a) => String(a).slice(0, 300)) : [],
    aprobado: !!p.aprobado, nivel: p.nivel || null, formato_video: p.formato_video || null, origen: p.origen || null,
    tiempo_s: Number.isFinite(Number(p.tiempo_s)) ? Number(p.tiempo_s) : null,
    videos: Array.isArray(p.videos) ? p.videos.slice(0, 20).map((v) => ({ n: v.n, nombre: v.nombre, duracion_s: v.duracion_s })) : [],
  }
}

// Lo que Praxia guarda de la plantilla (el video) de un lote.
export function estadoDeLote(lote) {
  const p = lote && Array.isArray(lote.plantillas) ? (lote.plantillas.find((x) => x && x.trabajo) || lote.plantillas[0]) : null
  if (!p) return { estado: 'error', error: 'El servicio de videos no devolvió el video del pedido.' }
  const archivos = Array.isArray(p.archivos_drive) ? p.archivos_drive.map((a) => ({
    tipo: a.tipo || '', nombre: a.nombre || '', enlace: a.enlace || '', videoUrl: a.video_url || '', paginaUrl: a.pagina_url || '', carpeta: a.carpeta || '',
  })) : []
  // Paquete de edición (si se pidió): va junto a los archivos como una entrada más, de tipo «editables» (el enlace público de Spaces).
  // El servicio entrega primero el video y arma el paquete después: `editables_estado` dice si todavía se prepara («preparando»), ya
  // está («subido») o falló («error»). La entrada lleva `estado`: «preparando» (sin enlace aún), «listo» (con enlace) o «error».
  const estadoEd = ['preparando', 'subido', 'error'].includes(p.editables_estado) ? p.editables_estado : ''
  const sinEnlace = { tipo: 'editables', nombre: '', enlace: '', editablesUrl: '', mb: null }
  if (estadoEd === 'preparando') archivos.push({ ...sinEnlace, estado: 'preparando' })
  else if (Array.isArray(p.editables) && p.editables.length) {
    for (const e of p.editables.slice(0, 5)) archivos.push({ tipo: 'editables', estado: 'listo', nombre: String(e.video || '').slice(0, 200), enlace: '', editablesUrl: String(e.url || ''), mb: Number.isFinite(Number(e.mb)) ? Number(e.mb) : null })
  } else if (estadoEd === 'error') archivos.push({ ...sinEnlace, estado: 'error', error: String(p.editables_error || '').slice(0, 300) })
  return {
    loteId: lote.id || null, trabajoId: p.trabajo || null, estado: String(p.estado || 'en_cola'),
    progreso: Number.isFinite(Number(p.progreso)) ? Math.round(Number(p.progreso)) : null,
    paso: p.paso ? String(p.paso).slice(0, 200) : null, mensaje: p.mensaje ? String(p.mensaje).slice(0, 500) : null,
    error: p.error ? String(p.error).slice(0, 600) : null,
    revisionToken: p.estado === 'en_revision' && p.revision && p.revision.token ? String(p.revision.token) : null,
    titulo: p.titulo || null, archivos, detalle: detalleDe(lote, p),
  }
}

// Mensaje legible de un error del servicio (FastAPI: { detail: "…" | { codigo, mensaje } | [...] }).
function mensajeError(status, cuerpo) {
  if (status === 401 || status === 403) { console.error('[videos] el servicio rechazó SERVICIO_VIDEOS_CLAVE'); return 'El servicio de videos no aceptó el acceso de esta plataforma: avise a la administración de la plataforma.' }
  const d = cuerpo && cuerpo.detail
  if (typeof d === 'string') return d.slice(0, 600)
  if (d && typeof d === 'object' && !Array.isArray(d) && d.mensaje) return String(d.mensaje).slice(0, 600)
  if (Array.isArray(d)) return 'El servicio de videos rechazó el pedido (datos no válidos).'
  return 'El servicio de videos respondió ' + status + '.'
}

export async function llamar(metodo, ruta, cuerpo, { tiempoMs = 60000, fetchImpl = fetch, json } = {}) {
  if (!configurado()) { console.error('[videos] falta SERVICIO_VIDEOS_CLAVE'); throw Object.assign(new Error('La generación de videos no está activa en este servidor: avise a la administración de la plataforma.'), { status: 503 }) }
  let r
  try {
    r = await fetchImpl(config.servicioVideosUrl + ruta, { method: metodo, headers: { 'x-api-key': config.servicioVideosClave, accept: 'application/json', ...(json !== undefined ? { 'content-type': 'application/json' } : {}) }, body: json !== undefined ? JSON.stringify(json) : cuerpo, signal: AbortSignal.timeout(tiempoMs), redirect: 'error' })
  } catch (e) {
    throw Object.assign(new Error('No se pudo conectar con el servicio de videos' + (e && e.name === 'TimeoutError' ? ' (tardó demasiado).' : '.')), { status: 502 })
  }
  let datos = null
  try { datos = await r.json() } catch { datos = null }
  if (!r.ok) throw Object.assign(new Error(mensajeError(r.status, datos)), { status: r.status === 401 || r.status === 403 ? 502 : r.status >= 500 ? 502 : 422 })
  return datos
}

export const urlRevision = (trabajoId, token) => (trabajoId && token ? config.servicioVideosUrl + '/revisar?r=' + encodeURIComponent(trabajoId) + '.' + encodeURIComponent(token) : '')
