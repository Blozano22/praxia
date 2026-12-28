// Notificaciones de la auditoría de unidades (migraciones 063 y 065): API bajo /api/notificaciones. Cada persona solo ve y marca las suyas.
//   GET / (las últimas 40 y cuántas hay sin leer) · POST /leidas { ids } o { todas: true } · GET /vivo (aviso al instante, server-sent events)
// Por /vivo solo viaja «hay algo nuevo» (nueva) o «cambió un mensaje» (cambio); el contenido se pide por GET /, que vuelve a comprobar la sesión. Las conexiones viven en la memoria de este proceso.
import { Router } from 'express'
import { z } from 'zod'
import { sinUsuario } from './db.js'
import { Q } from './consultas.js'
import { exigirSesion } from './seguridad.js'
import { leerProyectos } from './asignar-diseno.js'

const LATIDO_MS = 25 * 1000 // menos que el minuto que espera nginx
const DURA_MS = 10 * 60 * 1000 // el navegador vuelve a conectarse solo: así se revisa la sesión
const MAX_CONEXIONES = 6 // por persona
const sinTabla = (e) => Boolean(e && e.code === '42P01') // migración 063 pendiente
const abiertas = new Map() // id de la persona → conexiones

const avisarA = (usuarioId, evento = 'nueva') => { for (const res of abiertas.get(usuarioId) || []) res.write('event: ' + evento + '\ndata: 1\n\n') }

// Guarda la notificación para cada persona (menos quien la provoca) y les avisa. Nunca falla: la acción que la origina ya quedó hecha.
// Los mensajes seguidos de una misma persona se juntan en una sola notificación mientras no se lea.
// nivel: de cuál revisión es (1 = auditor pedagógico, 2 = auditor de calidad). temas: los que se enviaron o se aprobaron.
export async function notificar({ usuarios, autorId, para, nivel = 1, tipo, propietarioId, proyectoId, unidad = null, temas = null, recursoId = null, codigo = null, texto = '' }) {
  try {
    const quienes = [...new Set(usuarios)].filter((id) => id && id !== autorId)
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
    const [lista, n] = await Promise.all([leerProyectos(req.usuario, Q.notifListar, [req.usuario.id]), sinUsuario(Q.notifSinLeer, [req.usuario.id])])
    res.json({ lista, sinLeer: n.rows[0].n })
  } catch (e) { sinTabla(e) ? res.json({ lista: [], sinLeer: 0 }) : next(e) }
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
