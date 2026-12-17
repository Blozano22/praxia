// «Videos del curso»: Praxia pide al servicio de videos DIEPO los videos (podcast, académico, microlearning) que vienen en los guiones.
// API bajo /api/videos (montada en app.js con exigirCabecera). Leer: quien ve el curso. Pedir/cancelar/reintentar: el diseñador asignado y los
// administradores (pipelineCurso con escritura, igual que los recursos H5P).
//   GET  /api/videos/proyectos/:id                               → { configurado, costoUsd, videos: [{ recurso…, trabajo }] } (actualiza los activos)
//   POST /api/videos/proyectos/:id/generar          { recursos }  → { pedidos: [{ recursoId, ok, error? }] } (el envío sigue en segundo plano)
//   POST /api/videos/proyectos/:id/trabajos/:t/cancelar
//   POST /api/videos/proyectos/:id/trabajos/:t/reintentar         (error → regenerar; error_drive → reintentar la subida)
import { Router } from 'express'
import { z } from 'zod'
import { conUsuario, sinUsuario } from '../db.js'
import { Q } from '../consultas.js'
import { pipelineCurso } from '../diseno.js'
import { exigirSesion } from '../seguridad.js'
import { auditar } from '../rutas.js'
import { COSTO_ESTIMADO_USD, ESTADOS_FINALES, activo, configurado, destinoDe, esVideo, estadoDeLote, formularioLote, llamar, ubicarVideo, urlRevision } from './servicio.js'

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
const ENVIO_VENCE_MS = 15 * 60 * 1000 // un pedido «enviando» que no avanzó (p. ej. se reinició Praxia a mitad): se da por fallido

const actualizar = (id, proyecto, s) => sinUsuario(Q.videosActualizar, [id, proyecto, s.estado, s.loteId ?? null, s.trabajoId ?? null, s.progreso ?? null, s.paso ?? null,
  s.mensaje ?? null, s.error ?? null, s.revisionToken ?? null, s.archivos ? JSON.stringify(s.archivos) : null])

// Pregunta al servicio por los pedidos activos que no se consultaron hace poco (como mucho 10 por vez).
async function refrescar(propietario, proyecto, ultimos) {
  const ahora = Date.now()
  const activos = ultimos.filter((t) => !ESTADOS_FINALES.has(t.estado) && t.loteId && (!t.consultadoEn || ahora - new Date(t.consultadoEn).getTime() > CONSULTA_CADA_MS)).slice(0, 10)
  await Promise.all(activos.map(async (t) => {
    try {
      const s = estadoDeLote(await llamar('GET', '/lotes/' + encodeURIComponent(t.loteId), undefined, { tiempoMs: 10000 }))
      await actualizar(t.id, proyecto, s)
      Object.assign(t, s, { consultadoEn: new Date().toISOString() })
    } catch { await sinUsuario(Q.videosMarcarConsulta, [t.id]).catch(() => {}) }
  }))
  for (const t of ultimos) {
    if (t.estado === 'enviando' && ahora - new Date(t.pedidoEn).getTime() > ENVIO_VENCE_MS) {
      const s = { estado: 'fallo_envio', error: 'El pedido no llegó a enviarse al servicio de videos. Vuelva a generarlo.' }
      await actualizar(t.id, proyecto, s).catch(() => {})
      Object.assign(t, s)
    }
  }
}

const publico = (t) => (t ? {
  id: t.id, estado: t.estado, progreso: t.progreso, paso: t.paso, mensaje: t.mensaje, error: t.error, pedidoEn: t.pedidoEn, actualizadoEn: t.actualizadoEn,
  revisionUrl: t.estado === 'en_revision' ? urlRevision(t.trabajoId, t.revisionToken) : '', archivos: Array.isArray(t.archivos) ? t.archivos : [],
  final: ESTADOS_FINALES.has(t.estado),
} : null)

rutasVideos.get('/proyectos/:id', exigirSesion, pipelineCurso('proyectos.ver_propios', false), validar(ParamsCurso, 'params'), async (req, res, next) => {
  try {
    // Apagada en «Conexión n8n»: la sección no se muestra (sin consultar al servicio).
    if (!(await activo())) return res.set('Cache-Control', 'no-store').json({ activo: false, configurado: configurado(), costoUsd: COSTO_ESTIMADO_USD, videos: [] })
    const p = [req.pipe.propietarioId, req.paramsOk.id]
    const recursos = (await sinUsuario(Q.videosRecursos, p)).rows.filter(esVideo)
    let ultimos = []
    try { ultimos = (await sinUsuario(Q.videosUltimos, p)).rows } catch { /* sin la tabla (migración 048 pendiente) */ }
    if (configurado()) await refrescar(req.pipe.propietarioId, req.paramsOk.id, ultimos)
    const porRecurso = new Map(ultimos.map((t) => [t.recursoId, t]))
    res.set('Cache-Control', 'no-store').json({
      activo: true, configurado: configurado(), costoUsd: COSTO_ESTIMADO_USD,
      videos: recursos.map((r) => {
        const d = destinoDe(r)
        const falta = !r.enlaceGuion ? 'El recurso no tiene el enlace a su guion.' : !(d.unidad && d.tema && d.recurso) ? 'El código ' + (r.codigo || '') + ' no dice la unidad, el tema y el número de recurso (U1-T2-R3).' : ''
        return { id: r.id, codigo: r.codigo, titulo: r.titulo, formato: r.formato, unidad: r.unidad, tema: r.tema, enlaceGuion: r.enlaceGuion, noSePuede: falta, trabajo: publico(porRecurso.get(r.id)) }
      }),
    })
  } catch (err) { next(err) }
})

// Envía UN pedido al servicio: revisa el guion (para saber qué posición ocupa el video), y crea el lote con ese solo video.
async function enviar({ fila, recurso, carpeta, proyecto, propietario, solicitadoPor, revisiones }) {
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
      referencia: JSON.stringify({ praxia: proyecto, recurso: recurso.id, codigo: recurso.codigo }), clave: 'praxia-' + fila, solicitadoPor,
    })
    const lote = await llamar('POST', '/lotes/archivos', formulario, { tiempoMs: 180000 })
    return actualizar(fila, proyecto, estadoDeLote(lote))
  } catch (e) {
    return actualizar(fila, proyecto, { estado: 'fallo_envio', error: String((e && e.message) || 'No se pudo enviar el pedido al servicio de videos.').slice(0, 600) }).catch(() => {})
  }
}

rutasVideos.post('/proyectos/:id/generar', exigirSesion, pipelineCurso('proyectos.crear'), validar(ParamsCurso, 'params'),
  validar(z.object({ recursos: z.array(z.string().min(1).max(100)).min(1).max(MAX_POR_PEDIDO) }), 'body'), async (req, res, next) => {
    try {
      if (!(await activo())) return res.status(409).json({ error: 'La generación de videos está apagada (se enciende en «Conexión n8n»).' })
      if (!(await activo())) return res.status(409).json({ error: 'La generación de videos está apagada (se enciende en «Conexión n8n»).' })
      if (!configurado()) return res.status(503).json({ error: 'La generación de videos no está configurada en este servidor (falta SERVICIO_VIDEOS_CLAVE).' })
      const propietario = req.pipe.propietarioId, proyecto = req.paramsOk.id, p = [propietario, proyecto]
      // proyectos tiene RLS: la autorización ya la dio pipelineCurso (dueño o diseñador asignado); se lee como en asignar-diseno.js (ver_todos solo para esta consulta).
      const lector = { id: req.usuario.id, permisos: new Set([...req.usuario.permisos, 'proyectos.ver_todos']) }
      const carpeta = ((await conUsuario(lector, (c) => c.query(Q.pipeCarpetaDeProyecto, p))).rows[0] || {}).carpeta
      if (!carpeta) return res.status(400).json({ error: 'El curso no tiene la carpeta de Drive registrada: allí se crea «Audiovisuales».' })
      const recursos = new Map((await sinUsuario(Q.videosRecursos, p)).rows.filter(esVideo).map((r) => [r.id, r]))
      const activos = new Set((await sinUsuario(Q.videosUltimos, p)).rows.filter((t) => !ESTADOS_FINALES.has(t.estado)).map((t) => t.recursoId))
      const solicitadoPor = 'Praxia · ' + (req.usuario.correo || req.usuario.nombre || req.usuario.id)
      const revisiones = new Map() // un guion con varios videos se lee una sola vez por pedido
      const pedidos = []
      const envios = []
      for (const id of [...new Set(req.bodyOk.recursos)]) {
        const r = recursos.get(id)
        if (!r) { pedidos.push({ recursoId: id, ok: false, error: 'No es un video de este curso.' }); continue }
        if (activos.has(id)) { pedidos.push({ recursoId: id, ok: false, error: 'Ya hay un pedido en curso para este video.' }); continue }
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
        const hilo = async () => { for (let e = cola.shift(); e; e = cola.shift()) await enviar({ ...e, carpeta, proyecto, propietario, solicitadoPor, revisiones }) }
        await Promise.all([hilo(), hilo()])
      })().catch(() => {})
    } catch (err) { next(err) }
  })

rutasVideos.post('/proyectos/:id/trabajos/:t/:accion(cancelar|reintentar)', exigirSesion, pipelineCurso('proyectos.crear'), validar(ParamsTrabajo, 'params'), async (req, res, next) => {
  try {
    if (!(await activo())) return res.status(409).json({ error: 'La generación de videos está apagada (se enciende en «Conexión n8n»).' })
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
