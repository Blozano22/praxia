// Notificaciones de la auditoría de unidades (migraciones 063 y 065): API bajo /api/notificaciones. Cada persona solo ve y marca las suyas.
//   GET / (las últimas 40 y cuántas hay sin leer) · POST /leidas { ids } o { todas: true } · GET /vivo (aviso al instante, server-sent events)
//   GET y PUT /silencios: los cursos que la persona silenció (migración 073)
// Por /vivo solo viaja «hay algo nuevo» (nueva) o «cambió un mensaje» (cambio); el contenido se pide por GET /, que vuelve a comprobar la sesión. Las conexiones viven en la memoria de este proceso.
import { Router } from 'express'
import { z } from 'zod'
import { sinUsuario } from './db.js'
import { Q } from './consultas.js'
import { exigirSesion } from './seguridad.js'
import { leerProyectos } from './asignar-diseno.js'
import { claveCurso, soloPedagogicos } from './auditoria-dobles.js'

const LATIDO_MS = 25 * 1000 // menos que el minuto que espera nginx
const DURA_MS = 10 * 60 * 1000 // el navegador vuelve a conectarse solo: así se revisa la sesión
const MAX_CONEXIONES = 6 // por persona
const sinTabla = (e) => Boolean(e && e.code === '42P01') // migración 063 pendiente
const abiertas = new Map() // id de la persona → conexiones

const avisarA = (usuarioId, evento = 'nueva') => { for (const res of abiertas.get(usuarioId) || []) res.write('event: ' + evento + '\ndata: 1\n\n') }

// Con qué papel la recibe: el mismo con el que se silencia el curso.
const papelDe = (para, nivel) => (para === 'disenador' ? 'disenador' : nivel === 2 ? 'calidad' : 'pedagogico')
const callados = async (ids, propietarioId, proyectoId, papel) => {
  try { return (await sinUsuario(Q.notifCallados, [ids, propietarioId, String(proyectoId), papel])).rows.map((x) => x.usuario_id) } catch (e) { if (sinTabla(e)) return []; throw e }
}

// Guarda la notificación para cada persona (menos quien la provoca) y les avisa. Nunca falla: la acción que la origina ya quedó hecha.
// Los mensajes seguidos de una misma persona se juntan en una sola notificación mientras no se lea.
// nivel: de cuál revisión es (1 = auditor pedagógico, 2 = auditor de calidad). temas: los que se enviaron o se aprobaron.
export async function notificar({ usuarios, autorId, para, nivel = 1, tipo, propietarioId, proyectoId, unidad = null, temas = null, recursoId = null, codigo = null, texto = '' }) {
  try {
    const todos = [...new Set(usuarios)].filter((id) => id && id !== autorId)
    if (!todos.length) return
    // Quien silenció el curso no recibe nada; «cambio» solo refresca las pantallas que tenga abiertas. Que le asignaron un curso sí se avisa siempre.
    const sin = tipo === 'asignado' ? [] : await callados(todos, propietarioId, proyectoId, papelDe(para, nivel))
    sin.forEach((id) => avisarA(id, 'cambio'))
    const quienes = todos.filter((id) => !sin.includes(id))
    if (!quienes.length) return
    const datos = [para, tipo, propietarioId, String(proyectoId), unidad, recursoId, autorId, String(texto || '').slice(0, 280), nivel]
    const juntas = ['chat', 'comentario'].includes(tipo) ? (await sinUsuario(Q.notifJuntar, [quienes, ...datos])).rows.map((x) => x.usuario_id) : []
    const faltan = quienes.filter((id) => !juntas.includes(id))
    if (faltan.length) await sinUsuario(Q.notifCrear, [faltan, ...datos, codigo, temas])
    quienes.forEach((id) => avisarA(id))
  } catch (e) { if (!sinTabla(e)) console.error('[notificaciones]', e && e.message) }
}

// Un mensaje se editó (nuevo = su texto) o se eliminó (nuevo = null): se corrige lo que citaban las notificaciones y las pantallas abiertas se actualizan. Tampoco falla nunca.
export async function corregirNotificaciones({ usuarios, autorId, tipo, propietarioId, proyectoId, unidad, recursoId = null, desde, antes, nuevo }) {
  const corto = (t) => String(t || '').slice(0, 280)
  try {
    const p = [propietarioId, String(proyectoId), unidad, recursoId, autorId, desde, corto(antes), tipo]
    if (nuevo === null) await sinUsuario(Q.notifQuitar, p)
    await sinUsuario(Q.notifCambiar, [...p, corto(nuevo), nuevo === null ? 1 : 0])
  } catch (e) { if (!sinTabla(e)) console.error('[notificaciones]', e && e.message) }
  for (const id of new Set(usuarios)) if (id !== autorId) avisarA(id, 'cambio')
}

export const limpiarNotificaciones = async () => { try { await sinUsuario(Q.notifLimpiar, []) } catch (e) { if (!sinTabla(e)) throw e } }

export const rutasNotificaciones = Router()
rutasNotificaciones.use(exigirSesion)

rutasNotificaciones.get('/', async (req, res, next) => {
  try {
    const dosRoles = ['unidades.auditar', 'unidades.auditar_general'].every((x) => req.usuario.permisos.has(x))
    const p = [req.usuario.id, dosRoles ? (await soloPedagogicos(null, null, req.usuario.id)).map((x) => claveCurso(x.propietario_id, x.proyecto_id)) : []]
    const [lista, n] = await Promise.all([leerProyectos(req.usuario, Q.notifListar, p), sinUsuario(Q.notifSinLeer, p)])
    res.json({ lista, sinLeer: n.rows[0].n })
  } catch (e) { sinTabla(e) ? res.json({ lista: [], sinLeer: 0 }) : next(e) }
})

rutasNotificaciones.get('/silencios', async (req, res, next) => {
  try { res.json({ activo: true, lista: (await sinUsuario(Q.notifSilencios, [req.usuario.id])).rows }) } catch (e) { sinTabla(e) ? res.json({ activo: false, lista: [] }) : next(e) }
})
const Silencio = z.object({ propietarioId: z.string().uuid(), proyectoId: z.string().min(1).max(200), papel: z.enum(['disenador', 'pedagogico', 'calidad']), silenciar: z.boolean() }).strict()
rutasNotificaciones.put('/silencios', async (req, res, next) => {
  try {
    const r = Silencio.safeParse(req.body)
    if (!r.success) return res.status(400).json({ error: 'Datos no válidos' })
    const { propietarioId, proyectoId, papel, silenciar } = r.data, p = [req.usuario.id, propietarioId, proyectoId]
    if (silenciar) {
      if (!(await sinUsuario(Q.notifSilenciar, [...p, papel])).rowCount) return res.status(404).json({ error: 'Ese curso no está entre los suyos.' })
      // Las que tenía sin leer de ese curso dejan de contar en la campana; siguen en la lista.
      await sinUsuario(Q.notifLeerCurso, [...p, papel === 'disenador' ? 'disenador' : 'auditor', papel === 'disenador' ? null : papel === 'calidad' ? 2 : 1])
      avisarA(req.usuario.id)
    } else await sinUsuario(Q.notifReactivar, [...p, papel])
    res.json({ ok: true })
  } catch (e) { sinTabla(e) ? res.status(503).json({ error: 'Esto todavía no está activo: falta actualizar la base de datos.' }) : next(e) }
})

const Leidas = z.union([z.object({ todas: z.literal(true) }).strict(), z.object({ ids: z.array(z.string().uuid()).min(1).max(100) }).strict()])
rutasNotificaciones.post('/leidas', async (req, res, next) => {
  try {
    const r = Leidas.safeParse(req.body)
    if (!r.success) return res.status(400).json({ error: 'Datos no válidos' })
    await sinUsuario(Q.notifLeer, [req.usuario.id, r.data.ids || null])
    avisarA(req.usuario.id) // las demás pestañas abiertas
    res.json({ ok: true })
  } catch (e) { sinTabla(e) ? res.json({ ok: true }) : next(e) }
})

rutasNotificaciones.get('/vivo', (req, res) => {
  const id = req.usuario.id
  const mias = abiertas.get(id) || new Set()
  abiertas.set(id, mias)
  if (mias.size >= MAX_CONEXIONES) mias.values().next().value.end()
  mias.add(res)
  res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', 'X-Accel-Buffering': 'no' })
  res.write('retry: 3000\nevent: lista\ndata: 1\n\n')
  const latido = setInterval(() => res.write(': sigue\n\n'), LATIDO_MS)
  const fin = setTimeout(() => res.end(), DURA_MS)
  latido.unref(); fin.unref()
  res.on('close', () => { clearInterval(latido); clearTimeout(fin); mias.delete(res); if (!mias.size && abiertas.get(id) === mias) abiertas.delete(id) })
})
