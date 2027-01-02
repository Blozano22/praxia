// «Videos del curso»: Praxia pide al servicio de videos DIEPO los videos (podcast, académico, microlearning) que vienen en los guiones.
// API bajo /api/videos (montada en app.js con exigirCabecera). Leer: quien ve el curso. Pedir/cancelar/reintentar: el rol «Videos» (permiso
// videos.generar, en todos los cursos enviados a diseño) y los administradores. Los diseñadores del curso solo los ven.
// Solo los videos de los guiones del curso, en la carpeta de Drive del curso (Praxia ya sabe ambas cosas: no se suben guiones ni se elige carpeta).
//   GET  /api/videos/proyectos/:id                               → { activo, configurado, curso, carpeta, voces, pedidos, videos: [{ recurso…, trabajo }] } (actualiza los activos)
//   GET  /api/videos/galeria                                     → los de todos los cursos, con curso, programa y docente (cualquier persona con sesión)
//   GET  /api/videos/proyectos/:id/galeria                       → { items: [{ codigo, titulo, formato, tipo, enlace, videoUrl, pedidoPor, pedidoEn, terminadoEn }] } (solo los generados)
//   POST /api/videos/proyectos/:id/generar         { recursos }  → { pedidos: [{ recursoId, ok, error? }] } (el envío sigue en segundo plano)
//   POST /api/videos/proyectos/:id/trabajos/:t/cancelar
//   POST /api/videos/proyectos/:id/trabajos/:t/reintentar         (error → regenerar; error_drive → reintentar la subida)
//   POST /api/videos/proyectos/:id/trabajos/:t/editables          (rehace solo el paquete de edición de un video ya listo)
//   POST /api/videos/proyectos/:id/trabajos/:t/aprobar            (genera el video de un borrador que ya tiene las dos aprobaciones de auditoría)
//   GET  /api/videos/cursos                                       → los cursos con videos, para el rol «Videos»
//   …/auditoria…                                                  (auditoria.js)
import { Router } from 'express'
import { z } from 'zod'
import { conUsuario, sinUsuario } from '../db.js'
import { Q } from '../consultas.js'
import { estadoDiseno, pipelineCurso } from '../diseno.js'
import { exigirSesion } from '../seguridad.js'
import { auditar } from '../rutas.js'
import { trazar } from '../trazabilidad/registro.js'
import { carpetaCurso, carpetaRecurso } from '../carpetas-s3.js'
import { leerProyectos } from '../asignar-diseno.js'
import { aprobado, auditoriasDelCurso, limpiarAuditoria, montarAuditoria, urlVer, vozTerminada } from './auditoria.js'
import { ENVIO, ESTADOS_FINALES, activo, conPaciencia, configurado, destinoDe, enPausa, esVideo, estadoDeLote, formularioLote, llamar, opcionesDe, resumenGuardado, seReintenta,
  soloArchivos, tienePreparando, ubicarVideo, unir, urlRevision } from './servicio.js'

export const rutasVideos = Router()

const validar = (esquema, origen) => (req, res, next) => {
  const r = esquema.safeParse(req[origen])
  if (!r.success) return res.status(400).json({ error: 'Datos no válidos' })
  req[origen + 'Ok'] = r.data
  next()
}
// Quién hace videos: la administración y el rol «Videos» (sql/077), que entra a cualquier curso enviado a diseño sin que se lo asignen. Los demás los ven con los permisos de siempre.
export const haceVideos = (u) => (u.roles || []).includes('admin') || u.permisos.has('videos.generar')
const RE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const cursoDeVideos = (escritura) => async (req, res, next) => {
  try {
    const u = req.usuario, normal = pipelineCurso(escritura ? 'proyectos.crear' : 'proyectos.ver_propios', escritura)
    if ((u.roles || []).includes('admin')) return normal(req, res, next)
    const dueno = String((req.query && req.query.propietario) || req.get('x-propietario') || u.id).trim().toLowerCase()
    if (haceVideos(u) && RE_UUID.test(dueno) && (await estadoDiseno(dueno, req.params.id))) {
      req.pipe = { propietarioId: dueno, usuario: { id: dueno, permisos: new Set(['proyectos.ver_propios']), roles: [] }, delegado: true }
      return next()
    }
    return escritura ? res.status(403).json({ error: 'Los videos los genera el equipo de videos.' }) : normal(req, res, next)
  } catch (e) { next(e) }
}
const IdProyecto = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/)
const ParamsCurso = z.object({ id: IdProyecto })
const ParamsTrabajo = z.object({ id: IdProyecto, t: z.string().uuid() })
const MAX_POR_PEDIDO = 200 // «marcar los pendientes» de un curso completo
const POR_VEZ = 10 // pedidos que se consultan a la vez al abrir la página
const CONSULTA_CADA_MS = 8000
// Un pedido recién hecho que figura «en cola» (o «enviando») casi seguro ya empezó: el servicio lo toma al instante si hay turno.
// Se le pregunta seguido durante el primer minuto y medio para no mostrarlo en cola ~10 s de más; después, al ritmo normal.
const CONSULTA_PRONTA_MS = 1500
const PRONTA_HASTA_MS = 90000
export const consultaCadaMs = (t, ahora = Date.now()) => ((t.estado === 'en_cola' || t.estado === 'enviando') && ahora - new Date(t.pedidoEn).getTime() < PRONTA_HASTA_MS ? CONSULTA_PRONTA_MS : CONSULTA_CADA_MS)
// Los pedidos que este servidor está enviando ahora no vencen: con muchos videos los últimos esperan su turno un buen rato, y darlos por fallidos haría
// que se pidieran (y pagaran) dos veces. Uno «enviando» que ya nadie envía (Praxia se reinició a mitad, o el servicio estaba caído) se retoma; si no se
// puede, falla a los 15 minutos.
const ENVIO_VENCE_MIN = 15, RETOMAR_HORAS = 12
const ENVIO_PERDIDO = 'El pedido no llegó a enviarse al servicio de videos. Vuelva a generarlo.'
const ENVIANDO = new Set()
// El servicio entrega primero el video y arma el paquete de edición después, cuando no hay videos generándose: con muchos en fila pueden ser horas.
// El pedido ya está «subido» (final), pero mientras el servicio diga «preparando» se le sigue preguntando y se muestra así, tarde lo que tarde. Solo si
// lleva un día sin confirmarlo (el servicio no responde) se muestra como no generado, y aun así se le sigue preguntando por si vuelve.
const SIN_CONFIRMAR_MS = 24 * 3600 * 1000
const SEGUIR_EDITABLES_MS = 30 * 24 * 3600 * 1000 // el servicio olvida los pedidos a los 30 días
export const editablesPreparando = (t, ahora = Date.now()) => tienePreparando(t.archivos) && ahora - new Date(t.actualizadoEn || t.pedidoEn).getTime() < SIN_CONFIRMAR_MS
// Igual con un video hecho que no se pudo subir, mientras el servicio diga que lo vuelve a intentar solo (dura unas horas).
const sigueEnMarcha = (t, ahora) => !ESTADOS_FINALES.has(t.estado) || ((tienePreparando(t.archivos) || seReintenta(t.archivos)) && ahora - new Date(t.pedidoEn).getTime() < SEGUIR_EDITABLES_MS)

const DETALLES = new Map() // trabajoId → detalle vivo del servicio (se olvida al terminar)

// Cómo terminó cada video también queda en Seguimiento, una sola vez: cuando el pedido pasa a ese estado.
const TERMINO = { subido: 'video_listo', error: 'video_fallo', error_drive: 'video_fallo', fallo_envio: 'video_fallo', rechazada: 'video_rechazado' }
const trazarFin = (f, proyecto, estado, motivo) => trazar(f.propietario_id, proyecto, TERMINO[estado], null, { recursoId: f.recurso_id, codigo: f.codigo, datos: motivo && TERMINO[estado] === 'video_fallo' ? { motivo: String(motivo).slice(0, 300) } : {} })
async function actualizar(id, proyecto, s) {
  const r = await sinUsuario(Q.videosActualizar, [id, proyecto, s.estado, s.loteId ?? null, s.trabajoId ?? null, s.progreso ?? null, s.paso ?? null,
    s.mensaje ?? null, s.error ?? null, s.revisionToken ?? null, s.archivos ? JSON.stringify(s.archivos) : null])
  const f = r.rows[0]
  if (f && f.antes !== s.estado && TERMINO[s.estado]) await trazarFin(f, proyecto, s.estado, s.error)
  return r
}

// Pregunta al servicio por UN pedido y guarda lo que diga, sin perder lo ya entregado (unir). Devuelve si el servicio respondió.
async function consultar(t, proyecto) {
  try {
    let s
    try {
      const lote = await llamar('GET', '/lotes/' + encodeURIComponent(t.loteId), undefined, { tiempoMs: 10000 })
      if (!Array.isArray(lote.plantillas) || !lote.plantillas.length) throw new Error('no es un lote') // otra cosa respondió: no se toca el pedido
      s = estadoDeLote(lote)
    } catch (e) {
      if (!e || !e.noExiste) throw e
      s = { estado: 'borrada', mensaje: 'Ya no está en el servicio de videos.' } // lo quitaron allí: si no, se quedaría «Generando» para siempre
    }
    const { voz, ...leido } = s
    s = unir(t, leido)
    await actualizar(t.id, proyecto, s)
    if (voz) await vozTerminada(t.id, voz)
    const { titulo, ...resto } = s
    const ahora = new Date().toISOString()
    Object.assign(t, resto, titulo ? { titulo } : {}, { consultadoEn: ahora, actualizadoEn: ahora })
    if (t.trabajoId) { if (ESTADOS_FINALES.has(t.estado) || !s.detalle) DETALLES.delete(t.trabajoId); else DETALLES.set(t.trabajoId, s.detalle) }
    return true
  } catch { await sinUsuario(Q.videosMarcarConsulta, [t.id]).catch(() => {}); return false }
}

// Los pedidos en marcha del curso que no se consultaron hace poco. Primero el que más lleva sin consultar: con más de 10 en marcha, a todos les toca.
async function refrescar(proyecto, filas) {
  const ahora = Date.now()
  const visto = (t) => (t.consultadoEn ? new Date(t.consultadoEn).getTime() : 0)
  const porVer = filas.filter((t) => t.loteId && sigueEnMarcha(t, ahora) && ahora - visto(t) > consultaCadaMs(t, ahora)).sort((a, b) => visto(a) - visto(b)).slice(0, POR_VEZ)
  await Promise.all(porVer.map((t) => consultar(t, proyecto)))
}

// Seguimiento de fondo (index.js lo llama cada minuto): guarda el avance de los videos de TODOS los cursos aunque nadie tenga la página abierta. Sin esto,
// un video que terminaba con la página cerrada solo se guardaba al volver a abrirla, y si para entonces el servicio ya lo había borrado se perdían sus enlaces.
const SEGUIR_CADA_S = 45, SEGUIR_MAXIMO = 200, SEGUIR_A_LA_VEZ = 5
let siguiendo = false
export async function seguirPedidos() {
  if (siguiendo || !configurado()) return 0
  siguiendo = true
  try {
    await retomarEnvios()
    const cola = (await sinUsuario(Q.videosPendientes, [[...ESTADOS_FINALES], SEGUIR_CADA_S, SEGUIR_MAXIMO])).rows
    let hechos = 0, fallas = 0
    const hilo = async () => { for (let t = cola.shift(); t && fallas < SEGUIR_A_LA_VEZ; t = cola.shift()) { if (await consultar(t, t.proyectoId)) hechos++; else fallas++ } } // el servicio no responde: se sigue al minuto
    await Promise.all(Array.from({ length: SEGUIR_A_LA_VEZ }, hilo))
    return hechos
  } catch (e) {
    if (e && e.code === '42P01') return 0 // sin la tabla (migración 048 pendiente)
    throw e
  } finally { siguiendo = false }
}

// La página del video (HTML) se muestra incrustada: solo se entrega si está en el Space de la DIEPO (o su CDN), por https; http solo hacia la propia máquina (demo).
const HOSTS_PAGINA = new Set(['diepo.sfo3.digitaloceanspaces.com', 'diepo.sfo3.cdn.digitaloceanspaces.com'])
export const soloPagina = (u) => { try { const x = new URL(u); return (x.protocol === 'https:' && HOSTS_PAGINA.has(x.hostname)) || (x.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(x.hostname)) ? x.href : '' } catch { return '' } }
// El paquete de edición (tipo «editables», editablesUrl) también solo se entrega si está en el Space de la DIEPO.
export const archivosPublicos = (l) => soloArchivos(l)
  .map((a) => ({ ...a, paginaUrl: soloPagina(a.paginaUrl || a.pagina_url), ...(a.editablesUrl !== undefined ? { editablesUrl: soloPagina(a.editablesUrl) } : {}) }))
// Un paquete «preparando» que el servicio lleva un día sin confirmar se muestra como error (ver SIN_CONFIRMAR_MS)
const conEditablesVencidos = (t, archivos) => (!tienePreparando(archivos) || editablesPreparando(t) ? archivos
  : archivos.map((a) => (a.tipo === 'editables' && a.estado === 'preparando' ? { ...a, estado: 'error', error: 'el servicio de videos lleva más de un día sin responder' } : a)))

// ver: { edita, auditorias }. Quien no hace videos ve el borrador con el enlace de solo ver.
const publico = (t, { edita = false, auditorias = new Map() } = {}) => (t ? {
  id: t.id, estado: t.estado, progreso: t.progreso, paso: t.paso, mensaje: t.mensaje, error: t.error, pedidoEn: t.pedidoEn, actualizadoEn: t.actualizadoEn,
  revisionUrl: t.estado === 'en_revision' ? (edita ? urlRevision : urlVer)(t.trabajoId, t.revisionToken) : '', auditoria: (t.estado === 'en_revision' && auditorias.get(t.id)) || null, archivos: conEditablesVencidos(t, archivosPublicos(t.archivos)),
  final: ESTADOS_FINALES.has(t.estado), recursoId: t.recursoId, codigo: t.codigo, titulo: t.titulo, manual: String(t.recursoId || '').startsWith('manual-'),
  detalle: t.detalle || (t.trabajoId && DETALLES.get(t.trabajoId)) || resumenGuardado(t.archivos) || null,
} : null)

// Voces del servicio (catálogo de /salud), recordadas 10 minutos.
let vocesCache = { en: 0, lista: [] }
const muestrasUrl = new Map() // id de voz → dirección de la muestra que ElevenLabs ya tiene (solo de https en sus sitios)
const muestrasMp3 = new Map() // id de voz → { en, buf }: el MP3 ya descargado
const HOSTS_MUESTRA = /(^|\.)(elevenlabs\.io|elevenlabsusercontent\.com|googleapis\.com)$/
const muestraSegura = (u) => { try { const x = new URL(u); return x.protocol === 'https:' && HOSTS_MUESTRA.test(x.hostname) ? x.href : '' } catch { return '' } }
async function voces() {
  if (Date.now() - vocesCache.en < 600000) return vocesCache.lista
  try {
    const s = await llamar('GET', '/salud', undefined, { tiempoMs: 8000 })
    const lista = (Array.isArray(s && s.voces) ? s.voces : []).slice(0, 40)
    muestrasUrl.clear()
    for (const v of lista) { const u = muestraSegura(v.muestra); if (u) muestrasUrl.set(String(v.id), u) }
    vocesCache = { en: Date.now(), lista: lista.map((v) => ({ id: String(v.id), nombre: String(v.nombre || v.id), genero: v.genero || '', muestra: muestrasUrl.has(String(v.id)) })) }
  } catch { vocesCache.en = Date.now() - 540000 } // reintenta en un minuto
  return vocesCache.lista
}

// Muestra de una voz para oírla antes de elegirla: el MP3 que ya tiene ElevenLabs (no genera audio ni gasta créditos). Se descarga una vez y se sirve desde aquí.
rutasVideos.get('/voces/:id/muestra', exigirSesion, async (req, res, next) => {
  try {
    const id = String(req.params.id || '')
    if (!/^[A-Za-z0-9]{20}$/.test(id)) return res.status(400).json({ error: 'Voz no válida' })
    await voces()
    const url = muestrasUrl.get(id)
    if (!url) return res.status(404).json({ error: 'Esa voz no tiene muestra' })
    let m = muestrasMp3.get(id)
    if (!m || Date.now() - m.en > 6 * 3600000) {
      const r = await fetch(url, { signal: AbortSignal.timeout(15000) })
      if (!r.ok) return res.status(502).json({ error: 'No se pudo traer la muestra' })
      const buf = Buffer.from(await r.arrayBuffer())
      if (buf.length < 500 || buf.length > 5 * 1024 * 1024) return res.status(502).json({ error: 'No se pudo traer la muestra' })
      m = { en: Date.now(), buf }
      muestrasMp3.set(id, m)
    }
    res.set({ 'Content-Type': 'audio/mpeg', 'Cache-Control': 'private, max-age=3600', 'Content-Length': String(m.buf.length) }).send(m.buf)
  } catch (err) { next(err) }
})

// Datos del curso que necesita la página (nombre y carpeta de Drive). proyectos tiene RLS: se lee como en asignar-diseno.js.
async function datosCurso(req, proyecto) {
  const lector = { id: req.usuario.id, permisos: new Set([...req.usuario.permisos, 'proyectos.ver_todos']) }
  const fila = ((await conUsuario(lector, (c) => c.query(Q.pipeProyectoDatos, [req.pipe.propietarioId, proyecto]))).rows[0] || {}).datos || {}
  return { curso: String(fila.curso || ''), carpeta: String(fila.carpetaUrl || ''), ...(fila.agrupacion ? { agrupacion: String(fila.agrupacion) } : {}) }
}

rutasVideos.get('/proyectos/:id', exigirSesion, cursoDeVideos(false), validar(ParamsCurso, 'params'), async (req, res, next) => {
  try {
    // Apagada en «Conexión n8n»: la sección no se muestra (sin consultar al servicio).
    if (!(await activo())) return res.set('Cache-Control', 'no-store').json({ activo: false, configurado: configurado(), videos: [], pedidos: [], voces: [] })
    const p = [req.pipe.propietarioId, req.paramsOk.id]
    const recursos = (await sinUsuario(Q.videosRecursos, p)).rows.filter(esVideo)
    // El último pedido de cada video, además del historial reciente: con más de 60 pedidos en el curso, un video ya hecho salía «Sin generar».
    let historial = []
    try {
      const filas = [...(await sinUsuario(Q.videosHistorial, p)).rows, ...(await sinUsuario(Q.videosUltimos, p)).rows]
      historial = [...new Map(filas.map((t) => [t.id, t])).values()].sort((a, b) => new Date(b.pedidoEn) - new Date(a.pedidoEn))
    } catch { /* sin la tabla (migración 048 pendiente) */ }
    if (configurado()) await refrescar(req.paramsOk.id, historial)
    const porRecurso = new Map()
    for (const t of historial) if (!porRecurso.has(t.recursoId)) porRecurso.set(t.recursoId, t) // el más nuevo de cada recurso
    const curso = await datosCurso(req, req.paramsOk.id).catch(() => ({ curso: '', carpeta: '' }))
    const puede = haceVideos(req.usuario), ver = { edita: puede, auditorias: await auditoriasDelCurso(...p) }
    res.set('Cache-Control', 'no-store').json({
      activo: true, configurado: configurado(), puede, ...curso, voces: configurado() ? await voces() : [],
      pedidos: historial.map((t) => publico(t, ver)),
      videos: recursos.map((r) => {
        const d = destinoDe(r)
        const t = porRecurso.get(r.id)
        const pausa = t && t.estado === 'subido' ? '' : enPausa(r) // uno ya generado se sigue viendo normal
        const falta = pausa ? pausa : !r.enlaceGuion ? 'El recurso no tiene el enlace a su guion.' : !(d.unidad && d.tema && d.recurso) ? 'El código ' + (r.codigo || '') + ' no dice la unidad, el tema y el número de recurso (U1-T2-R3).' : ''
        return { id: r.id, codigo: r.codigo, titulo: r.titulo, formato: r.formato, unidad: r.unidad, tema: r.tema, enlaceGuion: r.enlaceGuion, noSePuede: falta, trabajo: publico(t, ver) }
      }),
    })
  } catch (err) { next(err) }
})

// Galería: los videos ya generados del curso, para quien ve el curso (coordinadores, diseñadores, administradores). Solo enlaces https.
const soloHttps = (u) => (typeof u === 'string' && /^(https:\/\/|http:\/\/(localhost|127\.0\.0\.1)[:/])/i.test(u) ? u : '') // http solo hacia la propia máquina (demo local)
const itemGaleria = (f) => {
  const a = soloArchivos(f.archivos)
  const principal = a.find((x) => x.tipo === 'html') || a.find((x) => x.enlace) || null // la página que se generó; si no, el mp4/zip
  // Praxia guarda los archivos como los arma servicio.js (videoUrl, paginaUrl); se aceptan también con guion bajo, como los manda el servicio.
  const conVideo = a.find((x) => x.videoUrl || x.video_url)
  const conPagina = a.find((x) => x.paginaUrl || x.pagina_url)
  return {
    id: f.id, codigo: f.codigo || '', titulo: f.titulo || '', formato: f.formato || '', unidad: f.unidad ?? null, tema: f.tema ?? null,
    tipo: principal ? String(principal.tipo || '') : '', nombreArchivo: principal ? String(principal.nombre || '') : '',
    enlace: soloHttps(principal && principal.enlace), videoUrl: soloHttps(conVideo && (conVideo.videoUrl || conVideo.video_url)), paginaUrl: soloPagina(conPagina && (conPagina.paginaUrl || conPagina.pagina_url)),
    pedidoPor: f.pedidoPor || '', pedidoEn: f.pedidoEn, terminadoEn: (resumenGuardado(f.archivos) || {}).fin || f.terminadoEn, // la fila se sigue actualizando después (editables)
  }
}
const masNuevoPrimero = (a, b) => new Date(b.terminadoEn) - new Date(a.terminadoEn)
// La de UN curso: solo el equipo (administración, coordinación y diseño); el docente usa la general. pipelineCurso ya limita el curso: el administrador
// ve todos, la coordinación (proyectos.ver_todos) los lee, y el diseñador solo los que tiene asignados.
const soloEquipo = (req, res, next) => (['admin', 'coordinador', 'disenador', 'videos'].some((r) => (req.usuario.roles || []).includes(r)) ? next() : res.status(403).json({ error: 'No tiene permiso para esto' }))
// Galería general: los videos generados de TODOS los cursos, para cualquier persona con sesión en Praxia (solo ver; pedirlos sigue siendo de quien puede en cada curso).
rutasVideos.get('/galeria', exigirSesion, async (req, res, next) => {
  try {
    if (!(await activo())) return res.set('Cache-Control', 'no-store').json({ items: [] })
    let filas = []
    // proyectos tiene filas por persona (RLS): se lee con ver_todos porque la galería es de todos.
    const lector = { id: req.usuario.id, permisos: new Set(['proyectos.ver_todos']) }
    try { filas = (await conUsuario(lector, (c) => c.query(Q.videosGaleriaGeneral))).rows } catch { /* sin la tabla (migración 048 pendiente) */ }
    res.set('Cache-Control', 'no-store').json({ items: filas.map((f) => ({ ...itemGaleria(f), proyectoId: f.proyectoId, curso: f.curso || '', programa: f.programa || '', docente: f.docente || '' })).sort(masNuevoPrimero) })
  } catch (err) { next(err) }
})

rutasVideos.get('/proyectos/:id/galeria', exigirSesion, soloEquipo, cursoDeVideos(false), validar(ParamsCurso, 'params'), async (req, res, next) => {
  try {
    if (!(await activo())) return res.set('Cache-Control', 'no-store').json({ items: [] })
    let filas = []
    try { filas = (await sinUsuario(Q.videosGaleria, [req.pipe.propietarioId, req.paramsOk.id])).rows } catch { /* sin la tabla (migración 048 pendiente) */ }
    res.set('Cache-Control', 'no-store').json({ items: filas.map(itemGaleria).sort(masNuevoPrimero) })
  } catch (err) { next(err) }
})

// Envía UN pedido al servicio: revisa el guion (para saber qué posición ocupa el video), y crea el lote con ese solo video.
async function enviar({ fila, proyecto, envio }, revisiones) {
  const { recurso, carpeta, solicitadoPor, opciones } = envio
  const sigue = async () => (await sinUsuario(Q.videosSigueEnviando, [fila])).rowCount > 0 // si no, lo cancelaron mientras esperaba su turno
  const fallo = async (error) => (await sigue()) && actualizar(fila, proyecto, { estado: 'fallo_envio', error, archivos: [] })
  try {
    if (!(await sigue())) return
    let rev = revisiones.get(recurso.enlaceGuion)
    if (!rev) {
      rev = conPaciencia(() => { const f = new FormData(); f.set('url', recurso.enlaceGuion); return llamar('POST', '/plantillas/revisar', f, { tiempoMs: 120000 }) })
      revisiones.set(recurso.enlaceGuion, rev)
    }
    const u = ubicarVideo(await rev, recurso.codigo)
    if (u.error) return await fallo(u.error)
    const formulario = formularioLote({
      carpeta, guionUrl: recurso.enlaceGuion, archivo: u.archivo, posicion: u.posicion, total: u.total, destino: destinoDe(recurso),
      referencia: JSON.stringify({ praxia: proyecto, recurso: recurso.id, codigo: recurso.codigo }), clave: 'praxia-' + fila, solicitadoPor, opciones, carpetaS3: envio.carpetaS3,
    })
    if (u.video && u.video.en_pausa) return await fallo(String(u.video.en_pausa)) // la matriz decía otro formato
    if (!(await sigue())) return
    const lote = await conPaciencia(() => llamar('POST', '/lotes/archivos', formulario, { tiempoMs: 180000 })) // repetirlo no crea otro: va con la clave de idempotencia
    if (!(await sigue())) await llamar('POST', '/lotes/' + encodeURIComponent(lote.id) + '/cancelar', undefined, { tiempoMs: 20000 }).catch(() => {}) // lo cancelaron mientras se creaba
    return await actualizar(fila, proyecto, estadoDeLote(lote))
  } catch (e) {
    // Con el servicio caído el pedido no se pierde: queda esperando y se vuelve a enviar solo (retomarEnvios).
    if (e && e.caido) return (await sigue()) && actualizar(fila, proyecto, { estado: 'enviando', mensaje: 'El servicio de videos no responde: el pedido queda guardado y se envía solo cuando vuelva.' })
    return await fallo(String((e && e.message) || 'No se pudo enviar el pedido al servicio de videos.').slice(0, 600)).catch(() => {})
  } finally { ENVIANDO.delete(fila) }
}

// El envío (leer el guion y crear el lote) tarda segundos por video: va en segundo plano, de a dos a la vez. Un guion con varios videos se lee una vez.
function enviarTodos(envios) {
  const cola = envios.slice(), revisiones = new Map()
  for (const e of envios) ENVIANDO.add(e.fila)
  const hilo = async () => { for (let e = cola.shift(); e; e = cola.shift()) await enviar(e, revisiones).catch(() => {}) } // si la base falla, los demás siguen
  hilo(); hilo()
}

// Lo que quedó «enviando» (de antes de un reinicio, o porque el servicio estaba caído) se envía con los mismos datos y la misma clave: si el servicio
// alcanzó a crear ese pedido, devuelve el que ya existe, así que no se genera (ni se paga) dos veces.
async function retomarEnvios() {
  if (await activo()) {
    const filas = (await sinUsuario(Q.videosPorRetomar, [[...ENVIANDO], RETOMAR_HORAS])).rows
    enviarTodos(filas.map((f) => ({ fila: f.id, proyecto: f.proyectoId, envio: f.archivos.find((a) => a.tipo === ENVIO) })))
  }
  for (const f of (await sinUsuario(Q.videosEnvioPerdido, [[...ENVIANDO], ENVIO_PERDIDO, ENVIO_VENCE_MIN])).rows) await trazarFin(f, f.proyecto_id, 'fallo_envio', ENVIO_PERDIDO)
}

// Dos personas (o dos pestañas) que piden videos del mismo curso a la vez van una detrás de otra: la segunda ya ve lo que pidió la primera. Si no, los
// videos marcados por ambas se generarían, y se pagarían, dos veces.
const TURNOS = new Map()
async function enTurno(clave, hacer) {
  const antes = TURNOS.get(clave) || Promise.resolve()
  let soltar
  const mio = new Promise((r) => { soltar = r })
  TURNOS.set(clave, mio)
  await antes
  try { return await hacer() } finally { soltar(); if (TURNOS.get(clave) === mio) TURNOS.delete(clave) }
}

rutasVideos.post('/proyectos/:id/generar', exigirSesion, cursoDeVideos(true), validar(ParamsCurso, 'params'),
  validar(z.object({ recursos: z.array(z.string().min(1).max(100)).min(1).max(MAX_POR_PEDIDO), formato_video: z.string().max(10).optional(), voz: z.string().max(100).optional(), revision: z.boolean().optional(), editables: z.boolean().optional(), repetir: z.boolean().optional() }), 'body'), async (req, res, next) => {
    try {
      if (!(await activo())) return res.status(409).json({ error: 'La generación de videos está apagada: avise a la administración de la plataforma (se enciende en «Conexión n8n»).' })
      if (!configurado()) { console.error('[videos] falta SERVICIO_VIDEOS_CLAVE'); return res.status(503).json({ error: 'La generación de videos no está activa en este servidor: avise a la administración de la plataforma.' }) }
      const propietario = req.pipe.propietarioId, proyecto = req.paramsOk.id, p = [propietario, proyecto]
      // proyectos tiene RLS: la autorización ya la dio pipelineCurso (dueño o diseñador asignado); se lee como en asignar-diseno.js (ver_todos solo para esta consulta).
      const lector = { id: req.usuario.id, permisos: new Set([...req.usuario.permisos, 'proyectos.ver_todos']) }
      const carpeta = ((await conUsuario(lector, (c) => c.query(Q.pipeCarpetaDeProyecto, p))).rows[0] || {}).carpeta
      if (!carpeta) return res.status(400).json({ error: 'El curso no tiene la carpeta de Drive registrada: allí se crea «Audiovisuales».' })
      const s3 = await carpetaCurso(sinUsuario, propietario, proyecto, (await conUsuario(lector, (c) => c.query(Q.pipeProyectoDatos, p))).rows[0]?.datos)
      const recursos = new Map((await sinUsuario(Q.videosRecursos, p)).rows.filter(esVideo).map((r) => [r.id, r]))
      const solicitadoPor = 'Praxia · ' + (req.usuario.correo || req.usuario.nombre || req.usuario.id)
      const opciones = opcionesDe(req.bodyOk)
      const pedidos = []
      const envios = []
      await enTurno(propietario + '|' + proyecto, async () => {
        const ultimos = new Map((await sinUsuario(Q.videosUltimos, p)).rows.map((t) => [t.recursoId, t])) // el último pedido de cada recurso
        for (const id of [...new Set(req.bodyOk.recursos)]) {
          const r = recursos.get(id), t = ultimos.get(id)
          const no = (error, mas) => pedidos.push({ recursoId: id, ok: false, error, ...mas })
          if (!r) { no('No es un video de este curso.'); continue }
          if (enPausa(r)) { no(enPausa(r)); continue }
          if (t && !ESTADOS_FINALES.has(t.estado)) { no('Ya hay un pedido en curso para este video.'); continue }
          // Volver a generar uno que ya está listo cuesta dinero: solo si se pide a propósito.
          if (t && t.estado === 'subido' && !req.bodyOk.repetir) { no('Este video ya está listo.', { yaListo: true }); continue }
          if (t && t.estado === 'error_drive' && seReintenta(t.archivos)) { no('El video ya está hecho y su subida se vuelve a intentar sola: no hace falta generarlo otra vez.'); continue }
          const d = destinoDe(r)
          if (!r.enlaceGuion) { no('El recurso no tiene el enlace a su guion.'); continue }
          if (!(d.unidad && d.tema && d.recurso)) { no('El código ' + (r.codigo || '') + ' no dice la unidad, el tema y el número de recurso.'); continue }
          const envio = { tipo: ENVIO, carpeta, carpetaS3: carpetaRecurso(s3.ruta, r.codigo, r.unidad), solicitadoPor, opciones, recurso: { id, codigo: r.codigo, unidad: r.unidad, tema: r.tema, enlaceGuion: r.enlaceGuion } }
          try {
            const fila = (await sinUsuario(Q.videosCrear, [propietario, proyecto, id, r.codigo || null, r.titulo || null, req.usuario.id, JSON.stringify([envio])])).rows[0].id
            ENVIANDO.add(fila)
            envios.push({ fila, proyecto, envio })
            pedidos.push({ recursoId: id, ok: true })
          } catch (e) { console.error('[videos] no se pudo guardar el pedido', e && e.message); no('No se pudo guardar el pedido: inténtelo de nuevo.') } // los demás siguen
        }
      })
      enviarTodos(envios)
      if (envios.length) {
        auditar(req.usuario.id, 'videos.generar', 'proyecto', proyecto, req)
        const codigos = envios.map((x) => x.envio.recurso.codigo).filter(Boolean)
        trazar(propietario, proyecto, 'videos_pedidos', req.usuario.id, { ...(codigos.length === 1 ? { codigo: codigos[0] } : {}), datos: { cuantos: envios.length, codigos: codigos.slice(0, 60), ...(opciones.revision ? {} : { sin_revision: true }) } })
      }
      res.status(202).json({ pedidos })
    } catch (err) { next(err) }
  })

// Pide al servicio una acción sobre un video y deja el pedido al día. Si la respuesta no llega (subir puede tardar minutos) o el servicio dice que no, se
// mira cómo quedó antes de dar el error: pudo hacerlo igual, o ya lo había resuelto solo. `mientras` es lo que se guarda si aceptó pero no alcanzó a
// decir cómo iba: sin eso el pedido seguiría en error, nadie volvería a preguntar por él y el video terminado no llegaría. `hecho` dice cuándo un fallo
// se da por resuelto (por defecto, cuando el pedido cambió).
async function accionar(t, proyecto, pedir, mientras, hecho) {
  const huella = () => JSON.stringify([t.estado, seReintenta(t.archivos), soloArchivos(t.archivos).filter((a) => a.tipo === 'editables').map((a) => [a.estado, a.editablesUrl])])
  const antes = huella()
  try { await pedir() } catch (e) {
    if (e && e.noExiste) throw e
    if (!t.loteId || !(await consultar(t, proyecto)) || !(hecho ? hecho() : huella() !== antes)) throw e
    return
  }
  if (t.loteId && !(await consultar(t, proyecto)) && mientras) await actualizar(t.id, proyecto, { ...t, ...mientras })
}
const EN_FILA = { estado: 'en_cola', progreso: 0, paso: null, mensaje: null, error: null }
const SUBIENDO = { estado: 'procesando', progreso: 99, paso: 'drive', mensaje: 'Subiendo el video', error: null }

rutasVideos.post('/proyectos/:id/trabajos/:t/:accion(cancelar|reintentar|editables)', exigirSesion, cursoDeVideos(true), validar(ParamsTrabajo, 'params'), async (req, res, next) => {
  try {
    if (!(await activo())) return res.status(409).json({ error: 'La generación de videos está apagada: avise a la administración de la plataforma (se enciende en «Conexión n8n»).' })
    const t = (await sinUsuario(Q.videosUno, [req.pipe.propietarioId, req.paramsOk.id, req.paramsOk.t])).rows[0]
    if (!t) return res.status(404).json({ error: 'No existe ese pedido de video.' })
    const accion = req.params.accion, soloSubir = t.estado === 'error_drive'
    const pedir = (ruta, tiempoMs = 30000) => () => llamar('POST', ruta, undefined, { tiempoMs })
    if (accion === 'cancelar' && t.estado === 'enviando') { // todavía no sale hacia el servicio: se quita de la tanda
      if (!(await sinUsuario(Q.videosCancelarEnvio, [t.id, req.paramsOk.id])).rowCount) return res.status(409).json({ error: 'Ese pedido se acaba de enviar: cancélelo otra vez.' })
    } else if (accion === 'cancelar') {
      if (ESTADOS_FINALES.has(t.estado) || !t.loteId) return res.status(409).json({ error: 'Ese video ya no está en curso.' })
      await accionar(t, req.paramsOk.id, pedir('/lotes/' + encodeURIComponent(t.loteId) + '/cancelar', 20000), null, () => ESTADOS_FINALES.has(t.estado)) // que haya avanzado no es que se cancelara
    } else if (accion === 'editables') {
      if (!t.trabajoId || !['subido', 'error_drive'].includes(t.estado)) return res.status(409).json({ error: 'Los editables se generan cuando el video ya está listo.' })
      const preparando = { archivos: [...(t.archivos || []).filter((a) => a.tipo !== 'editables'), { tipo: 'editables', nombre: '', enlace: '', editablesUrl: '', mb: null, estado: 'preparando' }] }
      try { await accionar(t, req.paramsOk.id, pedir('/videos/' + encodeURIComponent(t.trabajoId) + '/editables'), preparando) } catch (e) {
        if (!e.noExiste) throw e
        return res.status(409).json({ error: 'Los archivos de este video ya no están en el servicio de videos: para tener sus editables hay que regenerar el video.' })
      }
    } else {
      if (!t.trabajoId || !['error', 'error_drive'].includes(t.estado)) return res.status(409).json({ error: 'Solo se reintenta un video con error; para los demás, vuelva a generarlo.' })
      const conError = t.estado === 'error'
      await accionar(t, req.paramsOk.id, pedir('/videos/' + encodeURIComponent(t.trabajoId) + (conError ? '/regenerar' : '/drive')), conError ? EN_FILA : SUBIENDO)
    }
    auditar(req.usuario.id, 'videos.' + accion, 'proyecto', req.paramsOk.id, req)
    trazar(req.pipe.propietarioId, req.paramsOk.id, { cancelar: 'video_cancelado', editables: 'video_editables', reintentar: 'video_reintentado' }[accion], req.usuario.id, { recursoId: t.recursoId, codigo: t.codigo, datos: accion === 'reintentar' && soloSubir ? { subir: true } : {} })
    res.json({ ok: true })
  } catch (err) {
    if (err && err.status) return res.status(err.status).json({ error: err.message })
    next(err)
  }
})

// Eliminar un video ya generado: el servicio borra de Spaces el video y su página (la de Drive se queda y, al regenerar, se actualiza en el mismo
// archivo), y en Praxia el recurso vuelve a «Sin generar». Solo si ya terminó; uno en curso se cancela primero.
rutasVideos.post('/proyectos/:id/trabajos/:t/eliminar', exigirSesion, cursoDeVideos(true), validar(ParamsTrabajo, 'params'), async (req, res, next) => {
  try {
    if (!(await activo())) return res.status(409).json({ error: 'La generación de videos está apagada: avise a la administración de la plataforma (se enciende en «Conexión n8n»).' })
    const t = (await sinUsuario(Q.videosUno, [req.pipe.propietarioId, req.paramsOk.id, req.paramsOk.t])).rows[0]
    if (!t) return res.status(404).json({ error: 'No existe ese pedido de video.' })
    if (!ESTADOS_FINALES.has(t.estado)) return res.status(409).json({ error: 'Ese video sigue en curso: cancélelo primero.' })
    if (t.loteId) {
      try { await llamar('DELETE', '/lotes/' + encodeURIComponent(t.loteId) + '?publicado=true', undefined, { tiempoMs: 60000 }) } catch (e) {
        if (!(e && e.noExiste)) throw e // ya no estaba en el servicio: se quita igual de Praxia
      }
    }
    await sinUsuario(Q.videosEliminarTerminados, [req.pipe.propietarioId, req.paramsOk.id, t.recursoId, [...ESTADOS_FINALES]])
    await limpiarAuditoria(req.pipe.propietarioId, req.paramsOk.id).catch((e) => console.error('[videos] auditoría sin limpiar', e && e.message))
    auditar(req.usuario.id, 'videos.eliminar', 'proyecto', req.paramsOk.id, req)
    trazar(req.pipe.propietarioId, req.paramsOk.id, 'video_eliminado', req.usuario.id, { recursoId: t.recursoId, codigo: t.codigo })
    res.json({ ok: true })
  } catch (err) {
    if (err && err.status) return res.status(err.status).json({ error: err.message })
    next(err)
  }
})

// Rol «Videos»: todos los cursos enviados a diseño que tienen videos, con cuántos van en cada paso.
const PASO = { subido: 'listos', error: 'error', error_drive: 'error', fallo_envio: 'error', rechazada: 'error', cancelado: 'sin', borrada: 'sin' }
const pasoDe = (r) => (!r.estado ? 'sin' : r.estado !== 'en_revision' ? PASO[r.estado] || 'marcha' : !r.aud ? 'borrador' : r.aud === 'voz' ? (r.vozError ? 'correccion' : 'marcha') : r.aud === 'con_auditor' ? 'auditoria' : r.aud === 'correccion' ? 'correccion' : 'aprobados')
rutasVideos.get('/cursos', exigirSesion, async (req, res, next) => {
  try {
    if (!haceVideos(req.usuario)) return res.status(403).json({ error: 'No tiene permiso para esto' })
    const filas = await leerProyectos(req.usuario, Q.videosCursos)
    res.set('Cache-Control', 'no-store').json(filas.map(({ recursos, ...f }) => {
      const cuentas = { total: 0, sin: 0, marcha: 0, borrador: 0, auditoria: 0, correccion: 0, aprobados: 0, listos: 0, error: 0 }
      for (const r of recursos.filter(esVideo)) { cuentas.total++; cuentas[pasoDe(r)]++ }
      return { ...f, videos: cuentas }
    }).filter((f) => f.videos.total))
  } catch (err) { next(err) }
})

montarAuditoria(rutasVideos, { escribe: cursoDeVideos(true), apuntar: (req, accion, curso) => auditar(req.usuario.id, accion, 'proyecto', curso, req) })

const errorServicio = (res, next) => (err) => (err && err.status ? res.status(err.status).json({ error: err.message }) : next(err))

rutasVideos.post('/proyectos/:id/trabajos/:t/aprobar', exigirSesion, cursoDeVideos(true), validar(ParamsTrabajo, 'params'), async (req, res, next) => {
  try {
    if (!(await activo())) return res.status(409).json({ error: 'La generación de videos está apagada: avise a la administración de la plataforma (se enciende en «Conexión n8n»).' })
    const t = (await sinUsuario(Q.videosUno, [req.pipe.propietarioId, req.paramsOk.id, req.paramsOk.t])).rows[0]
    if (!t || t.estado !== 'en_revision' || !t.trabajoId || !t.revisionToken) return res.status(409).json({ error: 'Ese video no está esperando aprobación.' })
    if (!(await aprobado(t.id))) return res.status(409).json({ error: 'Este video no se puede generar todavía: necesita la aprobación del auditor pedagógico y la del auditor de calidad.' })
    await accionar(t, req.paramsOk.id, () => llamar('POST', '/revision/' + encodeURIComponent(t.trabajoId) + '/' + encodeURIComponent(t.revisionToken) + '/aprobar', undefined, { tiempoMs: 30000, json: { ediciones: [] } }))
    auditar(req.usuario.id, 'videos.aprobar', 'proyecto', req.paramsOk.id, req)
    trazar(req.pipe.propietarioId, req.paramsOk.id, 'video_aprobado', req.usuario.id, { recursoId: t.recursoId, codigo: t.codigo, datos: { auditado: true } })
    res.json({ ok: true })
  } catch (err) { errorServicio(res, next)(err) }
})
