// «Videos del curso»: Praxia pide al servicio de videos DIEPO los videos (podcast, académico, microlearning) que vienen en los guiones.
// API bajo /api/videos (montada en app.js con exigirCabecera). Leer: quien ve el curso. Pedir/cancelar/reintentar: el diseñador asignado y los
// administradores (pipelineCurso con escritura, igual que los recursos H5P).
// Solo los videos de los guiones del curso, en la carpeta de Drive del curso (Praxia ya sabe ambas cosas: no se suben guiones ni se elige carpeta).
//   GET  /api/videos/proyectos/:id                               → { activo, configurado, curso, carpeta, voces, pedidos, videos: [{ recurso…, trabajo }] } (actualiza los activos)
//   GET  /api/videos/galeria                                     → los de todos los cursos visibles, con curso, programa y docente (administración, coordinación, diseño)
//   GET  /api/videos/proyectos/:id/galeria                       → { items: [{ codigo, titulo, formato, tipo, enlace, videoUrl, pedidoPor, pedidoEn, terminadoEn }] } (solo los generados)
//   POST /api/videos/proyectos/:id/generar         { recursos }  → { pedidos: [{ recursoId, ok, error? }] } (el envío sigue en segundo plano)
//   POST /api/videos/proyectos/:id/trabajos/:t/cancelar
//   POST /api/videos/proyectos/:id/trabajos/:t/reintentar         (error → regenerar; error_drive → reintentar la subida)
//   POST /api/videos/proyectos/:id/trabajos/:t/aprobar            (aprueba la revisión previa sin cambios)
import { Router } from 'express'
import { z } from 'zod'
import { conUsuario, sinUsuario } from '../db.js'
import { Q } from '../consultas.js'
import { pipelineCurso } from '../diseno.js'
import { exigirSesion } from '../seguridad.js'
import { auditar } from '../rutas.js'
import { ESTADOS_FINALES, activo, configurado, destinoDe, enPausa, esVideo, estadoDeLote, formularioLote, llamar, opcionesDe, ubicarVideo, urlRevision } from './servicio.js'

export const rutasVideos = Router()

const validar = (esquema, origen) => (req, res, next) => {
  const r = esquema.safeParse(req[origen])
  if (!r.success) return res.status(400).json({ error: 'Datos no válidos' })
  req[origen + 'Ok'] = r.data
  next()
}
const IdProyecto = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/)
const ParamsCurso = z.object({ id: IdProyecto })
const ParamsTrabajo = z.object({ id: IdProyecto, t: z.string().uuid() })
const MAX_POR_PEDIDO = 30
const CONSULTA_CADA_MS = 8000
// Un pedido recién hecho que figura «en cola» (o «enviando») casi seguro ya empezó: el servicio lo toma al instante si hay turno.
// Se le pregunta seguido durante el primer minuto y medio para no mostrarlo en cola ~10 s de más; después, al ritmo normal.
const CONSULTA_PRONTA_MS = 1500
const PRONTA_HASTA_MS = 90000
export const consultaCadaMs = (t, ahora = Date.now()) => ((t.estado === 'en_cola' || t.estado === 'enviando') && ahora - new Date(t.pedidoEn).getTime() < PRONTA_HASTA_MS ? CONSULTA_PRONTA_MS : CONSULTA_CADA_MS)
const ENVIO_VENCE_MS = 15 * 60 * 1000 // un pedido «enviando» que no avanzó (p. ej. se reinició Praxia a mitad): se da por fallido
// El servicio entrega primero el video y arma el paquete de edición después: el pedido ya está «subido» (final) pero su entrada de tipo
// «editables» sigue «preparando» hasta que el servicio la sube. Mientras tanto se le sigue preguntando. Si pasan 3 horas sin que llegue
// (el servicio se perdió ese paquete), se deja de esperar y se muestra como no generado. Las 3 horas cuentan desde que se empezó a preparar
// (`desde`), no desde el pedido: un video puede pasar horas en revisión o en cola. Los guardados sin `desde` se consultan durante un día.
const EDITABLES_VENCEN_MS = 3 * 3600 * 1000
const SIN_DESDE_VENCEN_MS = 24 * 3600 * 1000
export const editablesPreparando = (t, ahora = Date.now()) => Array.isArray(t.archivos) && t.archivos.some((a) => a && a.tipo === 'editables' && a.estado === 'preparando'
  && (a.desde ? ahora - new Date(a.desde).getTime() < EDITABLES_VENCEN_MS : ahora - new Date(t.pedidoEn).getTime() < SIN_DESDE_VENCEN_MS))
// Anota en la entrada «preparando» desde cuándo se prepara: lo que ya estaba guardado o, la primera vez que se ve, ahora.
export function anotarDesde(archivos, previos, ahora = Date.now()) {
  const antes = (Array.isArray(previos) ? previos : []).find((a) => a && a.tipo === 'editables' && a.estado === 'preparando')
  return (archivos || []).map((a) => (a.tipo === 'editables' && a.estado === 'preparando' ? { ...a, desde: (antes && antes.desde) || new Date(ahora).toISOString() } : a))
}

const DETALLES = new Map() // trabajoId → detalle vivo del servicio (se olvida al terminar)

const actualizar = (id, proyecto, s) => sinUsuario(Q.videosActualizar, [id, proyecto, s.estado, s.loteId ?? null, s.trabajoId ?? null, s.progreso ?? null, s.paso ?? null,
  s.mensaje ?? null, s.error ?? null, s.revisionToken ?? null, s.archivos ? JSON.stringify(s.archivos) : null])

// Pregunta al servicio por los pedidos activos que no se consultaron hace poco (como mucho 10 por vez).
async function refrescar(propietario, proyecto, ultimos) {
  const ahora = Date.now()
  const activos = ultimos.filter((t) => (!ESTADOS_FINALES.has(t.estado) || editablesPreparando(t, ahora)) && t.loteId && (!t.consultadoEn || ahora - new Date(t.consultadoEn).getTime() > consultaCadaMs(t, ahora))).slice(0, 10)
  await Promise.all(activos.map(async (t) => {
    try {
      const s = estadoDeLote(await llamar('GET', '/lotes/' + encodeURIComponent(t.loteId), undefined, { tiempoMs: 10000 }))
      if (s.archivos) s.archivos = anotarDesde(s.archivos, t.archivos)
      await actualizar(t.id, proyecto, s)
      if (s.detalle && s.trabajoId) DETALLES.set(s.trabajoId, s.detalle)
      Object.assign(t, s, { consultadoEn: new Date().toISOString() })
    } catch { await sinUsuario(Q.videosMarcarConsulta, [t.id]).catch(() => {}) }
  }))
  for (const t of ultimos) {
    if (ESTADOS_FINALES.has(t.estado) && t.trabajoId) DETALLES.delete(t.trabajoId)
    if (t.estado === 'enviando' && ahora - new Date(t.pedidoEn).getTime() > ENVIO_VENCE_MS) {
      const s = { estado: 'fallo_envio', error: 'El pedido no llegó a enviarse al servicio de videos. Vuelva a generarlo.' }
      await actualizar(t.id, proyecto, s).catch(() => {})
      Object.assign(t, s)
    }
  }
}

// La página del video (HTML) se muestra incrustada: solo se entrega si está en el Space de la DIEPO (o su CDN), por https; http solo hacia la propia máquina (demo).
const HOSTS_PAGINA = new Set(['diepo.sfo3.digitaloceanspaces.com', 'diepo.sfo3.cdn.digitaloceanspaces.com'])
export const soloPagina = (u) => { try { const x = new URL(u); return (x.protocol === 'https:' && HOSTS_PAGINA.has(x.hostname)) || (x.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(x.hostname)) ? x.href : '' } catch { return '' } }
// El paquete de edición (tipo «editables», editablesUrl) también solo se entrega si está en el Space de la DIEPO.
export const archivosPublicos = (l) => (Array.isArray(l) ? l : []).filter((a) => a && typeof a === 'object')
  .map((a) => ({ ...a, paginaUrl: soloPagina(a.paginaUrl || a.pagina_url), ...(a.editablesUrl !== undefined ? { editablesUrl: soloPagina(a.editablesUrl) } : {}) }))
// Un paquete «preparando» que lleva demasiado sin llegar se muestra como error (ver EDITABLES_VENCEN_MS)
const conEditablesVencidos = (t, archivos) => (editablesPreparando(t) ? archivos
  : archivos.map((a) => (a.tipo === 'editables' && a.estado === 'preparando' ? { ...a, estado: 'error', error: 'No llegó a generarse.' } : a)))

const publico = (t) => (t ? {
  id: t.id, estado: t.estado, progreso: t.progreso, paso: t.paso, mensaje: t.mensaje, error: t.error, pedidoEn: t.pedidoEn, actualizadoEn: t.actualizadoEn,
  revisionUrl: t.estado === 'en_revision' ? urlRevision(t.trabajoId, t.revisionToken) : '', archivos: conEditablesVencidos(t, archivosPublicos(t.archivos)),
  final: ESTADOS_FINALES.has(t.estado), recursoId: t.recursoId, codigo: t.codigo, titulo: t.titulo, manual: String(t.recursoId || '').startsWith('manual-'),
  detalle: t.detalle || (t.trabajoId && DETALLES.get(t.trabajoId)) || null,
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
  return { curso: String(fila.curso || ''), carpeta: String(fila.carpetaUrl || '') }
}

rutasVideos.get('/proyectos/:id', exigirSesion, pipelineCurso('proyectos.ver_propios', false), validar(ParamsCurso, 'params'), async (req, res, next) => {
  try {
    // Apagada en «Conexión n8n»: la sección no se muestra (sin consultar al servicio).
    if (!(await activo())) return res.set('Cache-Control', 'no-store').json({ activo: false, configurado: configurado(), videos: [], pedidos: [], voces: [] })
    const p = [req.pipe.propietarioId, req.paramsOk.id]
    const recursos = (await sinUsuario(Q.videosRecursos, p)).rows.filter(esVideo)
    let historial = []
    try { historial = (await sinUsuario(Q.videosHistorial, p)).rows } catch { /* sin la tabla (migración 048 pendiente) */ }
    if (configurado()) await refrescar(req.pipe.propietarioId, req.paramsOk.id, historial)
    const porRecurso = new Map()
    for (const t of historial) if (!porRecurso.has(t.recursoId)) porRecurso.set(t.recursoId, t) // el más nuevo de cada recurso
    const curso = await datosCurso(req, req.paramsOk.id).catch(() => ({ curso: '', carpeta: '' }))
    res.set('Cache-Control', 'no-store').json({
      activo: true, configurado: configurado(), curso: curso.curso, carpeta: curso.carpeta, voces: configurado() ? await voces() : [],
      pedidos: historial.map(publico),
      videos: recursos.map((r) => {
        const d = destinoDe(r)
        const t = porRecurso.get(r.id)
        const pausa = t && t.estado === 'subido' ? '' : enPausa(r) // uno ya generado se sigue viendo normal
        const falta = pausa ? pausa : !r.enlaceGuion ? 'El recurso no tiene el enlace a su guion.' : !(d.unidad && d.tema && d.recurso) ? 'El código ' + (r.codigo || '') + ' no dice la unidad, el tema y el número de recurso (U1-T2-R3).' : ''
        return { id: r.id, codigo: r.codigo, titulo: r.titulo, formato: r.formato, unidad: r.unidad, tema: r.tema, enlaceGuion: r.enlaceGuion, noSePuede: falta, trabajo: publico(t) }
      }),
    })
  } catch (err) { next(err) }
})

// Galería: los videos ya generados del curso, para quien ve el curso (coordinadores, diseñadores, administradores). Solo enlaces https.
const soloHttps = (u) => (typeof u === 'string' && /^(https:\/\/|http:\/\/(localhost|127\.0\.0\.1)[:/])/i.test(u) ? u : '') // http solo hacia la propia máquina (demo local)
const itemGaleria = (f) => {
  const a = (Array.isArray(f.archivos) ? f.archivos : []).filter((x) => x && typeof x === 'object')
  const principal = a.find((x) => x.tipo === 'html') || a.find((x) => x.enlace) || null // la página que se generó; si no, el mp4/zip
  // Praxia guarda los archivos como los arma servicio.js (videoUrl, paginaUrl); se aceptan también con guion bajo, como los manda el servicio.
  const conVideo = a.find((x) => x.videoUrl || x.video_url)
  const conPagina = a.find((x) => x.paginaUrl || x.pagina_url)
  return {
    id: f.id, codigo: f.codigo || '', titulo: f.titulo || '', formato: f.formato || '', unidad: f.unidad ?? null, tema: f.tema ?? null,
    tipo: principal ? String(principal.tipo || '') : '', nombreArchivo: principal ? String(principal.nombre || '') : '',
    enlace: soloHttps(principal && principal.enlace), videoUrl: soloHttps(conVideo && (conVideo.videoUrl || conVideo.video_url)), paginaUrl: soloPagina(conPagina && (conPagina.paginaUrl || conPagina.pagina_url)),
    pedidoPor: f.pedidoPor || '', pedidoEn: f.pedidoEn, terminadoEn: f.terminadoEn,
  }
}
// Solo el equipo (administración, coordinación y diseño); un docente no la ve ni en su propio curso. pipelineCurso ya limita el curso: el administrador
// ve todos, la coordinación (proyectos.ver_todos) los lee, y el diseñador solo los que tiene asignados.
const soloEquipo = (req, res, next) => (['admin', 'coordinador', 'disenador'].some((r) => (req.usuario.roles || []).includes(r)) ? next() : res.status(403).json({ error: 'No tiene permiso para esto' }))
// Galería general: los videos generados de TODOS los cursos que la persona puede ver (administración y coordinación, todos; el diseñador, solo los asignados).
rutasVideos.get('/galeria', exigirSesion, soloEquipo, async (req, res, next) => {
  try {
    if (!(await activo())) return res.set('Cache-Control', 'no-store').json({ items: [] })
    const todos = (req.usuario.roles || []).includes('admin') || Boolean(req.usuario.permisos && req.usuario.permisos.has('proyectos.ver_todos'))
    let filas = []
    // proyectos tiene filas por persona (RLS): se lee con ver_todos y es la consulta la que limita (todos, o solo los cursos asignados al diseñador).
    const lector = { id: req.usuario.id, permisos: new Set(['proyectos.ver_todos']) }
    try { filas = (await conUsuario(lector, (c) => c.query(Q.videosGaleriaGeneral, [todos, req.usuario.id]))).rows } catch { /* sin la tabla (migración 048 pendiente) */ }
    res.set('Cache-Control', 'no-store').json({ items: filas.map((f) => ({ ...itemGaleria(f), proyectoId: f.proyectoId, curso: f.curso || '', programa: f.programa || '', docente: f.docente || '' })) })
  } catch (err) { next(err) }
})

rutasVideos.get('/proyectos/:id/galeria', exigirSesion, soloEquipo, pipelineCurso('proyectos.ver_propios', false), validar(ParamsCurso, 'params'), async (req, res, next) => {
  try {
    if (!(await activo())) return res.set('Cache-Control', 'no-store').json({ items: [] })
    let filas = []
    try { filas = (await sinUsuario(Q.videosGaleria, [req.pipe.propietarioId, req.paramsOk.id])).rows } catch { /* sin la tabla (migración 048 pendiente) */ }
    res.set('Cache-Control', 'no-store').json({ items: filas.map(itemGaleria) })
  } catch (err) { next(err) }
})

// Envía UN pedido al servicio: revisa el guion (para saber qué posición ocupa el video), y crea el lote con ese solo video.
async function enviar({ fila, recurso, carpeta, proyecto, propietario, solicitadoPor, revisiones, opciones }) {
  try {
    let rev = revisiones.get(recurso.enlaceGuion)
    if (!rev) {
      const f = new FormData(); f.set('url', recurso.enlaceGuion)
      rev = llamar('POST', '/plantillas/revisar', f, { tiempoMs: 120000 })
      revisiones.set(recurso.enlaceGuion, rev)
    }
    const u = ubicarVideo(await rev, recurso.codigo)
    if (u.error) return actualizar(fila, proyecto, { estado: 'fallo_envio', error: u.error })
    const formulario = formularioLote({
      carpeta, guionUrl: recurso.enlaceGuion, archivo: u.archivo, posicion: u.posicion, total: u.total, destino: destinoDe(recurso),
      referencia: JSON.stringify({ praxia: proyecto, recurso: recurso.id, codigo: recurso.codigo }), clave: 'praxia-' + fila, solicitadoPor, opciones,
    })
    if (u.video && u.video.en_pausa) return actualizar(fila, proyecto, { estado: 'fallo_envio', error: String(u.video.en_pausa) }) // la matriz decía otro formato
    const lote = await llamar('POST', '/lotes/archivos', formulario, { tiempoMs: 180000 })
    return actualizar(fila, proyecto, estadoDeLote(lote))
  } catch (e) {
    return actualizar(fila, proyecto, { estado: 'fallo_envio', error: String((e && e.message) || 'No se pudo enviar el pedido al servicio de videos.').slice(0, 600) }).catch(() => {})
  }
}

rutasVideos.post('/proyectos/:id/generar', exigirSesion, pipelineCurso('proyectos.crear'), validar(ParamsCurso, 'params'),
  validar(z.object({ recursos: z.array(z.string().min(1).max(100)).min(1).max(MAX_POR_PEDIDO), formato_video: z.string().max(10).optional(), voz: z.string().max(100).optional(), revision: z.boolean().optional(), editables: z.boolean().optional(), repetir: z.boolean().optional() }), 'body'), async (req, res, next) => {
    try {
      if (!(await activo())) return res.status(409).json({ error: 'La generación de videos está apagada: avise a la administración de la plataforma (se enciende en «Conexión n8n»).' })
      if (!configurado()) { console.error('[videos] falta SERVICIO_VIDEOS_CLAVE'); return res.status(503).json({ error: 'La generación de videos no está activa en este servidor: avise a la administración de la plataforma.' }) }
      const propietario = req.pipe.propietarioId, proyecto = req.paramsOk.id, p = [propietario, proyecto]
      // proyectos tiene RLS: la autorización ya la dio pipelineCurso (dueño o diseñador asignado); se lee como en asignar-diseno.js (ver_todos solo para esta consulta).
      const lector = { id: req.usuario.id, permisos: new Set([...req.usuario.permisos, 'proyectos.ver_todos']) }
      const carpeta = ((await conUsuario(lector, (c) => c.query(Q.pipeCarpetaDeProyecto, p))).rows[0] || {}).carpeta
      if (!carpeta) return res.status(400).json({ error: 'El curso no tiene la carpeta de Drive registrada: allí se crea «Audiovisuales».' })
      const recursos = new Map((await sinUsuario(Q.videosRecursos, p)).rows.filter(esVideo).map((r) => [r.id, r]))
      const ultimos = (await sinUsuario(Q.videosUltimos, p)).rows // el último pedido de cada recurso
      const activos = new Set(ultimos.filter((t) => !ESTADOS_FINALES.has(t.estado)).map((t) => t.recursoId))
      const listos = new Set(ultimos.filter((t) => t.estado === 'subido').map((t) => t.recursoId))
      const solicitadoPor = 'Praxia · ' + (req.usuario.correo || req.usuario.nombre || req.usuario.id)
      const revisiones = new Map() // un guion con varios videos se lee una sola vez por pedido
      const opciones = opcionesDe(req.bodyOk)
      const pedidos = []
      const envios = []
      for (const id of [...new Set(req.bodyOk.recursos)]) {
        const r = recursos.get(id)
        if (!r) { pedidos.push({ recursoId: id, ok: false, error: 'No es un video de este curso.' }); continue }
        if (enPausa(r)) { pedidos.push({ recursoId: id, ok: false, error: enPausa(r) }); continue }
        if (activos.has(id)) { pedidos.push({ recursoId: id, ok: false, error: 'Ya hay un pedido en curso para este video.' }); continue }
        // Volver a generar uno que ya está listo cuesta dinero: solo si se pide a propósito.
        if (listos.has(id) && !req.bodyOk.repetir) { pedidos.push({ recursoId: id, ok: false, error: 'Este video ya está listo.', yaListo: true }); continue }
        const d = destinoDe(r)
        if (!r.enlaceGuion) { pedidos.push({ recursoId: id, ok: false, error: 'El recurso no tiene el enlace a su guion.' }); continue }
        if (!(d.unidad && d.tema && d.recurso)) { pedidos.push({ recursoId: id, ok: false, error: 'El código ' + (r.codigo || '') + ' no dice la unidad, el tema y el número de recurso.' }); continue }
        const fila = (await sinUsuario(Q.videosCrear, [propietario, proyecto, id, r.codigo || null, r.titulo || null, req.usuario.id])).rows[0].id
        pedidos.push({ recursoId: id, ok: true })
        envios.push({ fila, recurso: r })
      }
      if (envios.length) auditar(req.usuario.id, 'videos.generar', 'proyecto', proyecto, req)
      res.status(202).json({ pedidos })
      // El envío (leer el guion y crear el lote) tarda segundos por video: sigue después de responder, de a dos a la vez.
      ;(async () => {
        const cola = envios.slice()
        const hilo = async () => { for (let e = cola.shift(); e; e = cola.shift()) await enviar({ ...e, carpeta, proyecto, propietario, solicitadoPor, revisiones, opciones }) }
        await Promise.all([hilo(), hilo()])
      })().catch(() => {})
    } catch (err) { next(err) }
  })

rutasVideos.post('/proyectos/:id/trabajos/:t/:accion(cancelar|reintentar)', exigirSesion, pipelineCurso('proyectos.crear'), validar(ParamsTrabajo, 'params'), async (req, res, next) => {
  try {
    if (!(await activo())) return res.status(409).json({ error: 'La generación de videos está apagada: avise a la administración de la plataforma (se enciende en «Conexión n8n»).' })
    const t = (await sinUsuario(Q.videosUno, [req.pipe.propietarioId, req.paramsOk.id, req.paramsOk.t])).rows[0]
    if (!t) return res.status(404).json({ error: 'No existe ese pedido de video.' })
    const accion = req.params.accion
    if (accion === 'cancelar') {
      if (ESTADOS_FINALES.has(t.estado) || !t.loteId) return res.status(409).json({ error: 'Ese video ya no está en curso.' })
      await llamar('POST', '/lotes/' + encodeURIComponent(t.loteId) + '/cancelar', undefined, { tiempoMs: 20000 })
    } else {
      if (!t.trabajoId || !['error', 'error_drive'].includes(t.estado)) return res.status(409).json({ error: 'Solo se reintenta un video con error; para los demás, vuelva a generarlo.' })
      await llamar('POST', '/videos/' + encodeURIComponent(t.trabajoId) + (t.estado === 'error' ? '/regenerar' : '/drive'), undefined, { tiempoMs: 30000 })
    }
    if (t.loteId) {
      try { await actualizar(t.id, req.paramsOk.id, estadoDeLote(await llamar('GET', '/lotes/' + encodeURIComponent(t.loteId), undefined, { tiempoMs: 10000 }))) } catch { /* se verá en la próxima consulta */ }
    }
    auditar(req.usuario.id, 'videos.' + accion, 'proyecto', req.paramsOk.id, req)
    res.json({ ok: true })
  } catch (err) {
    if (err && err.status) return res.status(err.status).json({ error: err.message })
    next(err)
  }
})

// Eliminar un video ya generado: el servicio borra de Spaces el video y su página (la de Drive se queda y, al regenerar, se actualiza en el mismo
// archivo), y en Praxia el recurso vuelve a «Sin generar». Solo si ya terminó; uno en curso se cancela primero.
rutasVideos.post('/proyectos/:id/trabajos/:t/eliminar', exigirSesion, pipelineCurso('proyectos.crear'), validar(ParamsTrabajo, 'params'), async (req, res, next) => {
  try {
    if (!(await activo())) return res.status(409).json({ error: 'La generación de videos está apagada: avise a la administración de la plataforma (se enciende en «Conexión n8n»).' })
    const t = (await sinUsuario(Q.videosUno, [req.pipe.propietarioId, req.paramsOk.id, req.paramsOk.t])).rows[0]
    if (!t) return res.status(404).json({ error: 'No existe ese pedido de video.' })
    if (!ESTADOS_FINALES.has(t.estado)) return res.status(409).json({ error: 'Ese video sigue en curso: cancélelo primero.' })
    if (t.loteId) {
      try { await llamar('DELETE', '/lotes/' + encodeURIComponent(t.loteId) + '?publicado=true', undefined, { tiempoMs: 60000 }) } catch (e) {
        if (!(e && /no existe/i.test(e.message || ''))) throw e // ya no estaba en el servicio: se quita igual de Praxia
      }
    }
    await sinUsuario(Q.videosEliminarTerminados, [req.pipe.propietarioId, req.paramsOk.id, t.recursoId, [...ESTADOS_FINALES]])
    auditar(req.usuario.id, 'videos.eliminar', 'proyecto', req.paramsOk.id, req)
    res.json({ ok: true })
  } catch (err) {
    if (err && err.status) return res.status(err.status).json({ error: err.message })
    next(err)
  }
})

const errorServicio = (res, next) => (err) => (err && err.status ? res.status(err.status).json({ error: err.message }) : next(err))

rutasVideos.post('/proyectos/:id/trabajos/:t/aprobar', exigirSesion, pipelineCurso('proyectos.crear'), validar(ParamsTrabajo, 'params'), async (req, res, next) => {
  try {
    if (!(await activo())) return res.status(409).json({ error: 'La generación de videos está apagada: avise a la administración de la plataforma (se enciende en «Conexión n8n»).' })
    const t = (await sinUsuario(Q.videosUno, [req.pipe.propietarioId, req.paramsOk.id, req.paramsOk.t])).rows[0]
    const llave = t && (await sinUsuario(Q.videosHistorial, [req.pipe.propietarioId, req.paramsOk.id])).rows.find((x) => x.id === t.id)
    if (!t || !llave || t.estado !== 'en_revision' || !t.trabajoId || !llave.revisionToken) return res.status(409).json({ error: 'Ese video no está esperando aprobación.' })
    await llamar('POST', '/revision/' + encodeURIComponent(t.trabajoId) + '/' + encodeURIComponent(llave.revisionToken) + '/aprobar', undefined, { tiempoMs: 30000, json: { ediciones: [] } })
    try { await actualizar(t.id, req.paramsOk.id, estadoDeLote(await llamar('GET', '/lotes/' + encodeURIComponent(t.loteId), undefined, { tiempoMs: 10000 }))) } catch { /* se verá en la próxima consulta */ }
    auditar(req.usuario.id, 'videos.aprobar', 'proyecto', req.paramsOk.id, req)
    res.json({ ok: true })
  } catch (err) { errorServicio(res, next)(err) }
})
