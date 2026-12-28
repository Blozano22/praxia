// «Auditoría de unidades» (migración 062): API bajo /api/auditoria-unidades (montada en app.js con exigirCabecera).
//   El diseñador envía una unidad terminada → el auditor asignado al curso aprueba o manda a corregir cada recurso H5P → con todos aprobados, aprueba la unidad.
//   Coordinación (diseno.asignar):   GET /asignacion · POST /asignar
//   Auditor (unidades.auditar + curso asignado; puede ser también el docente o el diseñador del curso):
//     GET /mias · GET /cursos/:propietario/:id · POST …/recursos/:recurso/{aprobar|corregir|comentar} · POST …/unidades/:unidad/aprobar
//   Diseñador (la misma autorización que el resto del pipeline, pipelineCurso):
//     POST /proyectos/:id/unidades/:unidad/enviar · POST /proyectos/:id/recursos/:recurso/{corregida|comentar}
//   Los dos: GET y POST …/unidades/:unidad/chat (chat general de la unidad, con enlace opcional; migración 063). Cada acción avisa a la otra parte (notificaciones.js).
//   Los dos: PATCH y DELETE …/recursos/:recurso/mensajes/:mensaje y …/unidades/:unidad/chat/:mensaje, solo de lo que escribió cada uno (migración 064).
// El auditor solo ve recursos de unidades enviadas y ya publicados por el diseñador; el contenido lo lee por la ruta de siempre, con lecturaAuditor.
import { Router } from 'express'
import { z } from 'zod'
import { conTransaccion, sinUsuario } from './db.js'
import { Q } from './consultas.js'
import { exigirPermiso, exigirSesion } from './seguridad.js'
import { estadoDiseno, pipelineCurso } from './diseno.js'
import { conCorrecciones } from './correcciones.js'
import { leerProyectos } from './asignar-diseno.js'
import { corregirNotificaciones, notificar } from './notificaciones.js'
import { conActividadesDeVideo } from './pipeline/actividad-video.js'
import { actividadSeparada, cargarEntregables } from './pipeline/entregables.js'

export const PERMISO_AUDITAR = 'unidades.auditar'
const falla = (codigo, error, mas = {}) => ({ codigo, cuerpo: { error, ...mas } })
const bien = (mas = {}) => ({ codigo: 200, cuerpo: { ok: true, ...mas } })
const sinTabla = (e) => Boolean(e && e.code === '42P01') // migración 062 pendiente

const SIN_ACTIVAR = 'Esto todavía no está activo: falta actualizar la base de datos.'

// Avisa a la otra parte: para 'auditor' (los auditores del curso) o 'disenador' (los diseñadores y quien envió la unidad).
async function avisar(para, usuario, propietarioId, proyectoId, unidad, tipo, mas = {}) {
  const p = [propietarioId, String(proyectoId)]
  const { rows } = para === 'auditor' ? await sinUsuario(Q.audActuales, p) : await sinUsuario(Q.audDisenadores, [...p, unidad])
  await notificar({ usuarios: rows.map((x) => x.id), autorId: usuario.id, para, tipo, propietarioId, proyectoId, unidad, ...mas })
}
// Un mensaje editado o eliminado: se corrige en las notificaciones y en las pantallas abiertas de los demás del curso.
async function avisarCambio(usuario, propietarioId, proyectoId, unidad, tipo, m, nuevo, recursoId = null) {
  const p = [propietarioId, String(proyectoId)]
  const [a, d] = await Promise.all([sinUsuario(Q.audActuales, p), sinUsuario(Q.audDisenadores, [...p, unidad])])
  await corregirNotificaciones({ usuarios: [...a.rows, ...d.rows].map((x) => x.id), autorId: usuario.id, tipo, propietarioId, proyectoId, unidad, recursoId, desde: m.creado_en, antes: m.texto || m.enlace, nuevo })
}
const delRec = (r) => ({ recursoId: r.id, codigo: r.codigo || r.id })

// ---- estado de la auditoría de un curso
// Lo que se audita: los recursos H5P y las actividades de los videos ya generadas (el video en sí no pasa por aquí).
const seAudita = (r) => (r.actividadVideo ? Boolean(r.conContenido) : String(r.generador || '').toUpperCase() === 'H5P')
// Por qué el recurso no está listo para el auditor (null = listo): solo se le pasa lo aprobado y publicado por el diseñador, sin nada a medias.
export function motivoNoListo(r) {
  if (r.estado === 'EN_PROCESO' || r.enColaRegenerar) return 'se está generando'
  if (r.correccion) return 'tiene una corrección pendiente con el docente'
  if (r.estado === 'ERROR') return 'quedó con error'
  if (r.estado === 'POR_REVISAR') return 'falta aprobarlo'
  if (r.estado !== 'GENERADO') return 'falta generarlo'
  if (r.publicando || (r.entregable && r.entregableEstado === 'EN_PROCESO')) return 'se está publicando'
  if (r.cambiosSinAprobar) return 'tiene cambios sin aprobar'
  if (r.entregable && r.entregableEstado === 'ERROR') return 'su entregable no se publicó'
  return null
}

// recursos: la lista del curso ya completa (con correcciones y actividades de video). Devuelve { unidades, porRecurso } o null sin la migración.
// También null si el curso no está en diseño: ahí no hay nada que enviar.
export async function estadoAuditoria(propietarioId, proyectoId, recursos) {
  if (!(await estadoDiseno(propietarioId, proyectoId))) return null
  const p = [propietarioId, String(proyectoId)]
  try {
    const [u, r, m, a, h, ch] = await Promise.all([sinUsuario(Q.audUnidades, p), sinUsuario(Q.audRecursos, p), sinUsuario(Q.audMensajes, p), sinUsuario(Q.audActuales, p), sinUsuario(Q.audHuellas, p),
      sinUsuario(Q.audChatCuentas, p).catch((e) => { if (sinTabla(e)) return { rows: [] }; throw e })])
    const charlas = new Map(ch.rows.map((x) => [x.unidad, x.n]))
    const enviadas = new Map(u.rows.map((x) => [x.unidad, x]))
    const filas = new Map(r.rows.map((x) => [x.recurso_id, x]))
    const huellas = new Map(h.rows.map((x) => [x.id, x.huella]))
    const mensajes = new Map()
    for (const { recurso_id: id, ...x } of m.rows) mensajes.set(id, [...(mensajes.get(id) || []), x])
    const porRecurso = new Map()
    const unidades = new Map()
    for (const x of recursos.filter((y) => y.unidad != null && seAudita(y))) {
      const env = enviadas.get(x.unidad)
      const f = filas.get(x.id)
      const motivo = motivoNoListo(x)
      const huella = huellas.get(x.id) || null
      if (env) porRecurso.set(x.id, { estado: f ? f.estado : 'sin_revisar', cambio: Boolean(f && f.estado === 'aprobado' && f.huella !== huella), listo: !motivo, motivo, huella, mensajes: mensajes.get(x.id) || [] })
      const g = unidades.get(x.unidad) || { unidad: x.unidad, estado: env ? env.estado : null, enviada_en: env ? env.enviada_en : null, enviada_por: env ? env.enviada_por : null, aprobada_en: env ? env.aprobada_en : null,
        chat: charlas.get(x.unidad) || 0, total: 0, aprobados: 0, correcciones: 0, corregidos: 0, cambios: 0, faltan: [] }
      g.total++
      if (motivo) g.faltan.push({ codigo: x.codigo || x.id, motivo })
      const e = porRecurso.get(x.id)
      if (e) { if (e.cambio) g.cambios++; else if (e.estado === 'aprobado') g.aprobados++; if (e.estado === 'correccion') g.correcciones++; if (e.estado === 'corregido') g.corregidos++ }
      unidades.set(x.unidad, g)
    }
    return { unidades: [...unidades.values()].sort((x, y) => x.unidad - y.unidad), auditores: a.rows.map((x) => x.nombre), porRecurso }
  } catch (e) { if (sinTabla(e)) return null; throw e }
}

// La lista del curso con lo que hace falta para auditar (la misma que arma GET /pipeline, sin voz ni costos).
async function recursosDelCurso(propietarioId, proyectoId) {
  const p = [propietarioId, String(proyectoId)]
  const filas = (await sinUsuario(Q.pipeLeerRecursos, p)).rows
  let cola = new Set()
  try { cola = new Set((await sinUsuario(Q.colaListar, p)).rows.map((x) => x.codigo)) } catch { /* sin la tabla de la cola */ }
  await cargarEntregables()
  const lista = (await conCorrecciones(...p, filas)).map((x) => ({ ...x, ...(x.codigo && cola.has(x.codigo) ? { enColaRegenerar: true } : {}),
    entregable: Boolean(x.tieneActividad && actividadSeparada(x.separadaManual ?? null, x.actividadPlantilla)) }))
  return conActividadesDeVideo(...p, lista)
}
async function cargar(propietarioId, proyectoId) {
  const recursos = await recursosDelCurso(propietarioId, proyectoId)
  return { recursos, aud: await estadoAuditoria(propietarioId, proyectoId, recursos) }
}

// ---- quién puede auditar
// null si puede; si no, el mensaje.
async function vetoAuditor(usuario, propietarioId, proyectoId) {
  if (!usuario.permisos.has(PERMISO_AUDITAR)) return 'No tiene permiso para esto'
  let ids
  try { ids = (await sinUsuario(Q.audActuales, [propietarioId, String(proyectoId)])).rows.map((x) => x.id) } catch (e) { if (sinTabla(e)) return 'No tiene permiso para esto'; throw e }
  return ids.includes(usuario.id) ? null : 'No tiene permiso para esto'
}
// ¿Ya puede leer el curso por otro lado (docente dueño, diseñador asignado, coordinación o administración)? Entonces no se le aplican los límites del auditor.
async function leeSinAuditar(usuario, propietarioId, proyectoId) {
  if (propietarioId === usuario.id || usuario.roles.includes('admin') || usuario.permisos.has('proyectos.ver_todos')) return true
  const curso = await estadoDiseno(propietarioId, proyectoId)
  return Boolean(curso && curso.disenador_ids.includes(usuario.id))
}

// Para las rutas que LEEN un recurso (rutas.js): deja pasar al auditor asignado si el recurso es de una unidad enviada y está listo; los demás siguen por `siguiente` (pipelineCurso).
const RE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const lecturaAuditor = (siguiente) => async (req, res, next) => {
  try {
    const dueno = String(req.query.propietario || '').toLowerCase()
    if (!req.usuario.permisos.has(PERMISO_AUDITAR) || !RE_UUID.test(dueno) || (await vetoAuditor(req.usuario, dueno, req.params.id)) || (await leeSinAuditar(req.usuario, dueno, req.params.id))) return siguiente(req, res, next)
    const { aud } = await cargar(dueno, req.params.id)
    const a = aud && aud.porRecurso.get(req.params.recurso)
    if (!a) return res.status(403).json({ error: 'Ese recurso no es de una unidad enviada a auditoría.' })
    if (!a.listo) return res.status(409).json({ error: 'El diseñador está trabajando en este recurso: ' + a.motivo + '.' })
    req.pipe = { propietarioId: dueno, usuario: { id: dueno, permisos: new Set(['proyectos.ver_propios']), roles: [] }, delegado: true, soloLectura: true }
    next()
  } catch (e) { next(e) }
}

// ---- diseñador
// nota: { texto, enlace } opcionales; queda como mensaje en el chat de la unidad.
export async function enviarUnidad(usuario, propietarioId, proyectoId, unidad, nota = {}) {
  if (!(await estadoDiseno(propietarioId, proyectoId))) return falla(409, 'El curso no fue enviado a diseño.')
  const { aud } = await cargar(propietarioId, proyectoId)
  if (!aud) return falla(503, 'La auditoría todavía no está activa: falta actualizar la base de datos.')
  const u = aud.unidades.find((x) => x.unidad === unidad)
  if (!u) return falla(404, 'Esa unidad no tiene recursos H5P.')
  if (u.estado === 'en_auditoria') return falla(409, 'Esta unidad ya está con el auditor.')
  if (u.estado === 'aprobada' && u.aprobados === u.total) return falla(409, 'El auditor ya aprobó esta unidad y no ha cambiado.')
  if (u.faltan.length) return falla(409, 'Aún no se puede enviar la Unidad ' + unidad + ': ' + u.faltan.slice(0, 6).map((x) => x.codigo + ' ' + x.motivo).join('; ') + (u.faltan.length > 6 ? ' y ' + (u.faltan.length - 6) + ' más' : '') + '.', { faltan: u.faltan })
  const p = [propietarioId, String(proyectoId), unidad, usuario.id]
  const r = await conTransaccion(async (c) => {
    if (!(await c.query(Q.audUnidadEnviar, p)).rowCount) return falla(409, 'Esta unidad ya está con el auditor.')
    if (nota.texto || nota.enlace) await c.query(Q.audChatCrear, [...p, 'disenador', nota.texto || '', nota.enlace || null])
    return bien({ estado: 'en_auditoria', auditores: aud.auditores })
  })
  if (r.codigo === 200) await avisar('auditor', usuario, propietarioId, proyectoId, unidad, u.estado ? 'unidad_reenviada' : 'unidad_enviada', { texto: nota.texto || nota.enlace })
  return r
}

export async function marcarCorregida(usuario, propietarioId, proyectoId, recursoId, mensaje) {
  const { recursos, aud } = await cargar(propietarioId, proyectoId)
  const a = aud && aud.porRecurso.get(recursoId)
  if (!a || a.estado !== 'correccion') return falla(409, 'Este recurso no tiene una corrección pedida por el auditor.')
  if (!a.listo) return falla(409, 'Antes de devolverlo al auditor debe quedar aprobado y publicado: ' + a.motivo + '.')
  const r = await conTransaccion(async (c) => {
    if (!(await c.query(Q.audRecursoCorregido, [propietarioId, String(proyectoId), recursoId])).rowCount) return falla(409, 'Este recurso no tiene una corrección pedida por el auditor.')
    // Sin mensaje también queda en la conversación, para que se vea cuándo se devolvió.
    await c.query(Q.audMensajeCrear, [propietarioId, String(proyectoId), recursoId, usuario.id, 'disenador', 'corregido', mensaje || 'Listo para revisar de nuevo.'])
    return bien({ estado: 'corregido' })
  })
  const rec = recursos.find((x) => x.id === recursoId)
  if (r.codigo === 200) await avisar('auditor', usuario, propietarioId, proyectoId, rec.unidad, 'corregido', { ...delRec(rec), texto: mensaje })
  return r
}

// ---- auditor y diseñador
export async function comentar(usuario, propietarioId, proyectoId, recursoId, rol, mensaje) {
  if (!mensaje) return falla(400, 'Escriba el mensaje.')
  const { recursos, aud } = await cargar(propietarioId, proyectoId)
  if (!aud || !aud.porRecurso.has(recursoId)) return falla(404, 'Ese recurso no es de una unidad enviada a auditoría.')
  await sinUsuario(Q.audMensajeCrear, [propietarioId, String(proyectoId), recursoId, usuario.id, rol, 'comentario', mensaje])
  const rec = recursos.find((x) => x.id === recursoId)
  await avisar(rol === 'auditor' ? 'disenador' : 'auditor', usuario, propietarioId, proyectoId, rec.unidad, 'comentario', { ...delRec(rec), texto: mensaje })
  return bien()
}

// Chat general de la unidad: existe desde que se envía. El enlace (p. ej. un documento con las correcciones) es opcional.
const hayUnidad = async (propietarioId, proyectoId, unidad) => (await sinUsuario(Q.audUnidadEnviada, [propietarioId, String(proyectoId), unidad])).rowCount > 0
export async function leerChat(propietarioId, proyectoId, unidad) {
  try {
    if (!(await hayUnidad(propietarioId, proyectoId, unidad))) return falla(404, 'Esa unidad no se ha enviado a auditoría.')
    return { codigo: 200, cuerpo: { mensajes: (await sinUsuario(Q.audChatLeer, [propietarioId, String(proyectoId), unidad])).rows } }
  } catch (e) { if (sinTabla(e)) return falla(503, SIN_ACTIVAR); throw e }
}
export async function escribirChat(usuario, propietarioId, proyectoId, unidad, rol, { texto = '', enlace = '' }) {
  if (!texto && !enlace) return falla(400, 'Escriba el mensaje o ponga un enlace.')
  try {
    if (!(await hayUnidad(propietarioId, proyectoId, unidad))) return falla(404, 'Esa unidad no se ha enviado a auditoría.')
    const m = (await sinUsuario(Q.audChatCrear, [propietarioId, String(proyectoId), unidad, usuario.id, rol, texto, enlace || null])).rows[0]
    await avisar(rol === 'auditor' ? 'disenador' : 'auditor', usuario, propietarioId, proyectoId, unidad, 'chat', { texto: texto || enlace })
    return bien({ mensaje: { ...m, autor: usuario.nombre } })
  } catch (e) { if (sinTabla(e)) return falla(503, SIN_ACTIVAR); throw e }
}

// ---- editar y eliminar lo que uno mismo escribió
const NO_ES_SUYO = 'Ese mensaje ya no está o no lo escribió usted.'
const sinColumna = (e) => Boolean(e && e.code === '42703') // migración 064 pendiente
export async function editarMensaje(usuario, propietarioId, proyectoId, recursoId, mensajeId, texto) {
  if (!texto) return falla(400, 'Escriba el mensaje.')
  const m = (await sinUsuario(Q.audMensajeMio, [propietarioId, String(proyectoId), recursoId, mensajeId, usuario.id])).rows[0]
  if (!m) return falla(404, NO_ES_SUYO)
  try { if (!(await sinUsuario(Q.audMensajeEditar, [m.id, usuario.id, texto])).rowCount) return falla(404, NO_ES_SUYO) } catch (e) { if (sinColumna(e)) return falla(503, SIN_ACTIVAR); throw e }
  const unidad = await unidadDe(propietarioId, proyectoId, recursoId)
  await avisarCambio(usuario, propietarioId, proyectoId, unidad, m.tipo, m, texto, recursoId)
  return bien()
}
const unidadDe = async (propietarioId, proyectoId, recursoId) => ((await sinUsuario(Q.pipeLeerRecursos, [propietarioId, String(proyectoId)])).rows.find((x) => x.id === recursoId) || {}).unidad ?? null
// Eliminar una corrección pedida la retira; eliminar un «ya lo corregí» vuelve a dejarla pendiente. Solo si es el último paso: si la otra parte ya actuó, el historial no se deshace.
export async function eliminarMensaje(usuario, propietarioId, proyectoId, recursoId, mensajeId) {
  const p = [propietarioId, String(proyectoId), recursoId]
  let m
  const r = await conTransaccion(async (c) => {
    const fila = (await c.query(Q.audRecursoBloquear, p)).rows[0]
    m = (await c.query(Q.audMensajeMio, [...p, mensajeId, usuario.id])).rows[0]
    if (!m) return falla(404, NO_ES_SUYO)
    if (m.tipo !== 'comentario') {
      const [ultimo, anterior] = (await c.query(Q.audPasos, p)).rows
      if (!fila || fila.estado !== m.tipo || ultimo.id !== m.id) return falla(409, 'No se puede eliminar porque la revisión ya siguió adelante. Puede editar el texto.')
      if (m.tipo === 'corregido') await c.query(Q.audRecursoGuardar, [...p, 'correccion', null])
      else if (anterior && anterior.tipo === 'corregido') await c.query(Q.audRecursoGuardar, [...p, 'corregido', null])
      else await c.query(Q.audRecursoQuitar, p)
    }
    await c.query(Q.audMensajeBorrar, [m.id, usuario.id])
    return bien()
  })
  if (r.codigo === 200) await avisarCambio(usuario, propietarioId, proyectoId, await unidadDe(propietarioId, proyectoId, recursoId), m.tipo, m, null, recursoId)
  return r
}
export async function editarChat(usuario, propietarioId, proyectoId, unidad, mensajeId, { texto = '', enlace = '' }) {
  if (!texto && !enlace) return falla(400, 'Escriba el mensaje o ponga un enlace.')
  try {
    const m = (await sinUsuario(Q.audChatMio, [propietarioId, String(proyectoId), unidad, mensajeId, usuario.id])).rows[0]
    if (!m || !(await sinUsuario(Q.audChatEditar, [m.id, usuario.id, texto, enlace || null])).rowCount) return falla(404, NO_ES_SUYO)
    await avisarCambio(usuario, propietarioId, proyectoId, unidad, 'chat', m, texto || enlace)
    return bien()
  } catch (e) { if (sinTabla(e) || sinColumna(e)) return falla(503, SIN_ACTIVAR); throw e }
}
export async function eliminarChat(usuario, propietarioId, proyectoId, unidad, mensajeId) {
  try {
    const m = (await sinUsuario(Q.audChatMio, [propietarioId, String(proyectoId), unidad, mensajeId, usuario.id])).rows[0]
    if (!m || !(await sinUsuario(Q.audChatBorrar, [m.id, usuario.id])).rowCount) return falla(404, NO_ES_SUYO)
    await avisarCambio(usuario, propietarioId, proyectoId, unidad, 'chat', m, null)
    return bien()
  } catch (e) { if (sinTabla(e)) return falla(503, SIN_ACTIVAR); throw e }
}

// ---- auditor
export async function pedirCorreccion(usuario, propietarioId, proyectoId, recursoId, mensaje) {
  if (!mensaje) return falla(400, 'Escriba qué debe corregir el diseñador.')
  const { recursos, aud } = await cargar(propietarioId, proyectoId)
  const a = aud && aud.porRecurso.get(recursoId)
  if (!a) return falla(404, 'Ese recurso no es de una unidad enviada a auditoría.')
  if (a.estado === 'correccion') return falla(409, 'Ya pidió una corrección de este recurso: agregue un comentario.')
  if (!a.listo) return falla(409, 'El diseñador está trabajando en este recurso: ' + a.motivo + '.')
  const rec = recursos.find((x) => x.id === recursoId), unidad = rec.unidad
  await conTransaccion(async (c) => {
    await c.query(Q.audRecursoGuardar, [propietarioId, String(proyectoId), recursoId, 'correccion', null])
    await c.query(Q.audMensajeCrear, [propietarioId, String(proyectoId), recursoId, usuario.id, 'auditor', 'correccion', mensaje])
    await c.query(Q.audUnidadReabrir, [propietarioId, String(proyectoId), unidad]) // una unidad ya aprobada vuelve a auditoría
  })
  await avisar('disenador', usuario, propietarioId, proyectoId, unidad, 'correccion', { ...delRec(rec), texto: mensaje })
  return bien({ estado: 'correccion' })
}

// huella: la del contenido que el auditor tenía en pantalla. Si el recurso cambió entretanto, no se aprueba a ciegas.
export async function aprobarRecurso(propietarioId, proyectoId, recursoId, huella) {
  const { aud } = await cargar(propietarioId, proyectoId)
  const a = aud && aud.porRecurso.get(recursoId)
  if (!a) return falla(404, 'Ese recurso no es de una unidad enviada a auditoría.')
  if (!a.listo) return falla(409, 'El diseñador está trabajando en este recurso: ' + a.motivo + '.')
  if (a.huella !== huella) return falla(409, 'El recurso cambió desde que lo abrió: revíselo de nuevo antes de aprobarlo.', { cambio: true })
  await sinUsuario(Q.audRecursoGuardar, [propietarioId, String(proyectoId), recursoId, 'aprobado', a.huella])
  return bien({ estado: 'aprobado' })
}

export async function aprobarUnidad(usuario, propietarioId, proyectoId, unidad) {
  const { aud } = await cargar(propietarioId, proyectoId)
  const u = aud && aud.unidades.find((x) => x.unidad === unidad && x.estado)
  if (!u) return falla(404, 'Esa unidad no se ha enviado a auditoría.')
  if (u.estado === 'aprobada') return falla(409, 'Esta unidad ya está aprobada.')
  if (u.faltan.length || u.aprobados < u.total) return falla(409, 'Para aprobar la unidad, apruebe primero todos sus recursos (' + u.aprobados + ' de ' + u.total + ').')
  if (!(await sinUsuario(Q.audUnidadAprobar, [propietarioId, String(proyectoId), unidad, usuario.id])).rowCount) return falla(409, 'Esta unidad ya está aprobada.')
  await avisar('disenador', usuario, propietarioId, proyectoId, unidad, 'unidad_aprobada')
  return bien({ estado: 'aprobada' })
}

// Lo que recibe el auditor de cada recurso: con el enlace al guion (lo compara al lado, solo lectura) y sin los de Drive.
const CAMPOS = ['id', 'unidad', 'tema', 'codigo', 'formato', 'titulo', 'generador', 'estado', 'plantilla', 'conContenido', 'tieneActividad', 'actividadPlantilla', 'tieneBibliografia', 'entregable', 'actividadVideo', 'actividadEntregable', 'actualizadoEn', 'enlaceGuion']
export async function cursoParaAuditor(usuario, propietarioId, proyectoId) {
  const p = (await leerProyectos(usuario, Q.disenoCursoDatos, [propietarioId, String(proyectoId)]))[0]
  if (!p) return falla(404, 'No encontrado')
  const { recursos, aud } = await cargar(propietarioId, proyectoId)
  const docs = ((p.datos && p.datos.syllabus) || {}).documentos
  const nombre = (n) => ((Array.isArray(docs) ? docs : []).find((d) => d && Number(d.unidad) === n) || {}).nombre || ''
  const enviadas = ((aud && aud.unidades) || []).filter((u) => u.estado)
  return { codigo: 200, cuerpo: { propietario_id: p.propietario_id, id: p.id, curso: p.curso, programa: p.programa, docente: p.docente,
    unidades: enviadas.map((u) => ({ ...u, nombre: nombre(u.unidad),
      recursos: recursos.filter((r) => r.unidad === u.unidad && aud.porRecurso.has(r.id)).map((r) => ({ ...Object.fromEntries(CAMPOS.map((k) => [k, r[k]])), auditoria: aud.porRecurso.get(r.id) })) })) } }
}

// ---- coordinación
export async function asignarAuditores(usuario, { propietarioId, proyectoId, auditorIds }) {
  if (!(await estadoDiseno(propietarioId, proyectoId))) return falla(409, 'El curso no fue enviado a diseño.')
  const ya = (await sinUsuario(Q.audActuales, [propietarioId, proyectoId])).rows.map((x) => x.id)
  const activos = new Set((await sinUsuario(Q.audAuditores, [])).rows.map((x) => x.id))
  for (const id of auditorIds) {
    if (!activos.has(id) && !ya.includes(id)) return falla(400, 'La persona elegida no es un auditor activo.')
  }
  await conTransaccion(async (c) => {
    await c.query(Q.audQuitar, [propietarioId, proyectoId, auditorIds])
    await c.query(Q.audAgregar, [propietarioId, proyectoId, auditorIds])
  })
  await notificar({ usuarios: auditorIds.filter((id) => !ya.includes(id)), autorId: usuario.id, para: 'auditor', tipo: 'asignado', propietarioId, proyectoId })
  return bien({ auditores: (await sinUsuario(Q.audActuales, [propietarioId, proyectoId])).rows })
}

// Correcciones del auditor por atender en los cursos de un diseñador: Map «dueño/curso» → cuántas.
export async function correccionesDeDisenador(usuarioId) {
  try { return new Map((await sinUsuario(Q.audPorDisenador, [usuarioId])).rows.map((x) => [x.propietario_id + '/' + x.proyecto_id, x.n])) } catch (e) { if (sinTabla(e)) return new Map(); throw e }
}

// ---- rutas
const validar = (esquema, origen) => (req, res, next) => {
  const r = esquema.safeParse(req[origen])
  if (!r.success) return res.status(400).json({ error: 'Datos no válidos' })
  req[origen + 'Ok'] = r.data
  next()
}
const Id = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/)
const Uuid = z.string().uuid().transform((v) => v.toLowerCase())
const Recurso = z.string().min(1).max(100)
const Unidad = z.coerce.number().int().min(0).max(99)
const Texto = z.string().max(4000).transform((v) => v.trim()).optional()
const Mensaje = z.object({ mensaje: Texto }).strict()
const Enlace = z.string().trim().max(2000).refine((v) => { if (!v) return true; try { return ['http:', 'https:'].includes(new URL(v).protocol) } catch { return false } }).optional()
const Nota = z.object({ texto: Texto, enlace: Enlace }).strict()

export const rutasAuditoriaUnidades = Router()
rutasAuditoriaUnidades.use(exigirSesion)
// Responde { codigo, cuerpo } y, si salió bien, lo deja en el registro de actividad.
const hacer = (accion, trabajo) => async (req, res, next) => {
  try {
    const r = await trabajo(req)
    if (r.codigo === 200 && accion) await sinUsuario(Q.auditoriaRegistrar, [req.usuario.id, accion, 'curso_diseno', String((req.paramsOk && req.paramsOk.id) || (req.bodyOk && req.bodyOk.proyectoId) || '').slice(0, 80), String(req.ip || '').slice(0, 64)]).catch(() => {})
    res.status(r.codigo).json(r.cuerpo)
  } catch (e) { next(e) }
}

rutasAuditoriaUnidades.get('/asignacion', exigirPermiso('diseno.asignar'), hacer(null, async (req) => {
  const [cursos, auditores] = await Promise.all([leerProyectos(req.usuario, Q.audAsignacion), sinUsuario(Q.audAuditores, [])])
  return { codigo: 200, cuerpo: { cursos, auditores: auditores.rows } }
}))
rutasAuditoriaUnidades.post('/asignar', exigirPermiso('diseno.asignar'),
  validar(z.object({ propietarioId: Uuid, proyectoId: Id, auditorIds: z.array(Uuid).max(10).refine((a) => new Set(a).size === a.length) }).strict(), 'body'),
  hacer('auditoria.asignar', (req) => asignarAuditores(req.usuario, req.bodyOk)))

rutasAuditoriaUnidades.get('/mias', exigirPermiso(PERMISO_AUDITAR), hacer(null, async (req) => ({ codigo: 200, cuerpo: await leerProyectos(req.usuario, Q.audMias, [req.usuario.id]) })))

const soloAuditor = async (req, res, next) => {
  try {
    const veto = await vetoAuditor(req.usuario, req.paramsOk.propietario, req.paramsOk.id)
    return veto ? res.status(403).json({ error: veto }) : next()
  } catch (e) { next(e) }
}
const Curso = z.object({ propietario: Uuid, id: Id })
const delRecurso = [validar(Curso.extend({ recurso: Recurso }), 'params'), soloAuditor]
rutasAuditoriaUnidades.get('/cursos/:propietario/:id', validar(Curso, 'params'), soloAuditor, hacer(null, (req) => cursoParaAuditor(req.usuario, req.paramsOk.propietario, req.paramsOk.id)))
rutasAuditoriaUnidades.post('/cursos/:propietario/:id/recursos/:recurso/aprobar', ...delRecurso, validar(z.object({ huella: z.string().max(64) }).strict(), 'body'),
  hacer('auditoria.recurso_aprobar', (req) => aprobarRecurso(req.paramsOk.propietario, req.paramsOk.id, req.paramsOk.recurso, req.bodyOk.huella)))
rutasAuditoriaUnidades.post('/cursos/:propietario/:id/recursos/:recurso/corregir', ...delRecurso, validar(Mensaje, 'body'),
  hacer('auditoria.recurso_corregir', (req) => pedirCorreccion(req.usuario, req.paramsOk.propietario, req.paramsOk.id, req.paramsOk.recurso, req.bodyOk.mensaje)))
rutasAuditoriaUnidades.post('/cursos/:propietario/:id/recursos/:recurso/comentar', ...delRecurso, validar(Mensaje, 'body'),
  hacer('auditoria.comentar', (req) => comentar(req.usuario, req.paramsOk.propietario, req.paramsOk.id, req.paramsOk.recurso, 'auditor', req.bodyOk.mensaje)))
rutasAuditoriaUnidades.post('/cursos/:propietario/:id/unidades/:unidad/aprobar', validar(Curso.extend({ unidad: Unidad }), 'params'), soloAuditor,
  hacer('auditoria.unidad_aprobar', (req) => aprobarUnidad(req.usuario, req.paramsOk.propietario, req.paramsOk.id, req.paramsOk.unidad)))

const DeUnidad = Curso.extend({ unidad: Unidad })
rutasAuditoriaUnidades.get('/cursos/:propietario/:id/unidades/:unidad/chat', validar(DeUnidad, 'params'), soloAuditor, hacer(null, (req) => leerChat(req.paramsOk.propietario, req.paramsOk.id, req.paramsOk.unidad)))
rutasAuditoriaUnidades.post('/cursos/:propietario/:id/unidades/:unidad/chat', validar(DeUnidad, 'params'), soloAuditor, validar(Nota, 'body'),
  hacer('auditoria.chat', (req) => escribirChat(req.usuario, req.paramsOk.propietario, req.paramsOk.id, req.paramsOk.unidad, 'auditor', req.bodyOk)))
rutasAuditoriaUnidades.patch('/cursos/:propietario/:id/recursos/:recurso/mensajes/:mensaje', validar(Curso.extend({ recurso: Recurso, mensaje: Uuid }), 'params'), soloAuditor, validar(Mensaje, 'body'),
  hacer('auditoria.mensaje_editar', (req) => editarMensaje(req.usuario, req.paramsOk.propietario, req.paramsOk.id, req.paramsOk.recurso, req.paramsOk.mensaje, req.bodyOk.mensaje)))
rutasAuditoriaUnidades.delete('/cursos/:propietario/:id/recursos/:recurso/mensajes/:mensaje', validar(Curso.extend({ recurso: Recurso, mensaje: Uuid }), 'params'), soloAuditor,
  hacer('auditoria.mensaje_eliminar', (req) => eliminarMensaje(req.usuario, req.paramsOk.propietario, req.paramsOk.id, req.paramsOk.recurso, req.paramsOk.mensaje)))
rutasAuditoriaUnidades.patch('/cursos/:propietario/:id/unidades/:unidad/chat/:mensaje', validar(Curso.extend({ unidad: Unidad, mensaje: Uuid }), 'params'), soloAuditor, validar(Nota, 'body'),
  hacer('auditoria.chat_editar', (req) => editarChat(req.usuario, req.paramsOk.propietario, req.paramsOk.id, req.paramsOk.unidad, req.paramsOk.mensaje, req.bodyOk)))
rutasAuditoriaUnidades.delete('/cursos/:propietario/:id/unidades/:unidad/chat/:mensaje', validar(Curso.extend({ unidad: Unidad, mensaje: Uuid }), 'params'), soloAuditor,
  hacer('auditoria.chat_eliminar', (req) => eliminarChat(req.usuario, req.paramsOk.propietario, req.paramsOk.id, req.paramsOk.unidad, req.paramsOk.mensaje)))

// Del diseñador: `propietario` va en la dirección (?propietario=), como en el resto del pipeline.
const escribe = pipelineCurso('proyectos.crear')
rutasAuditoriaUnidades.post('/proyectos/:id/unidades/:unidad/enviar', validar(z.object({ id: Id, unidad: Unidad }), 'params'), validar(Nota, 'body'), escribe,
  hacer('auditoria.unidad_enviar', (req) => enviarUnidad(req.usuario, req.pipe.propietarioId, req.paramsOk.id, req.paramsOk.unidad, req.bodyOk)))
rutasAuditoriaUnidades.get('/proyectos/:id/unidades/:unidad/chat', validar(z.object({ id: Id, unidad: Unidad }), 'params'), escribe, hacer(null, (req) => leerChat(req.pipe.propietarioId, req.paramsOk.id, req.paramsOk.unidad)))
rutasAuditoriaUnidades.post('/proyectos/:id/unidades/:unidad/chat', validar(z.object({ id: Id, unidad: Unidad }), 'params'), validar(Nota, 'body'), escribe,
  hacer('auditoria.chat', (req) => escribirChat(req.usuario, req.pipe.propietarioId, req.paramsOk.id, req.paramsOk.unidad, 'disenador', req.bodyOk)))
rutasAuditoriaUnidades.patch('/proyectos/:id/recursos/:recurso/mensajes/:mensaje', validar(z.object({ id: Id }).extend({ recurso: Recurso, mensaje: Uuid }), 'params'), escribe, validar(Mensaje, 'body'),
  hacer('auditoria.mensaje_editar', (req) => editarMensaje(req.usuario, req.pipe.propietarioId, req.paramsOk.id, req.paramsOk.recurso, req.paramsOk.mensaje, req.bodyOk.mensaje)))
rutasAuditoriaUnidades.delete('/proyectos/:id/recursos/:recurso/mensajes/:mensaje', validar(z.object({ id: Id }).extend({ recurso: Recurso, mensaje: Uuid }), 'params'), escribe,
  hacer('auditoria.mensaje_eliminar', (req) => eliminarMensaje(req.usuario, req.pipe.propietarioId, req.paramsOk.id, req.paramsOk.recurso, req.paramsOk.mensaje)))
rutasAuditoriaUnidades.patch('/proyectos/:id/unidades/:unidad/chat/:mensaje', validar(z.object({ id: Id }).extend({ unidad: Unidad, mensaje: Uuid }), 'params'), escribe, validar(Nota, 'body'),
  hacer('auditoria.chat_editar', (req) => editarChat(req.usuario, req.pipe.propietarioId, req.paramsOk.id, req.paramsOk.unidad, req.paramsOk.mensaje, req.bodyOk)))
rutasAuditoriaUnidades.delete('/proyectos/:id/unidades/:unidad/chat/:mensaje', validar(z.object({ id: Id }).extend({ unidad: Unidad, mensaje: Uuid }), 'params'), escribe,
  hacer('auditoria.chat_eliminar', (req) => eliminarChat(req.usuario, req.pipe.propietarioId, req.paramsOk.id, req.paramsOk.unidad, req.paramsOk.mensaje)))
rutasAuditoriaUnidades.post('/proyectos/:id/recursos/:recurso/corregida', validar(z.object({ id: Id, recurso: Recurso }), 'params'), validar(Mensaje, 'body'), escribe,
  hacer('auditoria.recurso_corregida', (req) => marcarCorregida(req.usuario, req.pipe.propietarioId, req.paramsOk.id, req.paramsOk.recurso, req.bodyOk.mensaje)))
rutasAuditoriaUnidades.post('/proyectos/:id/recursos/:recurso/comentar', validar(z.object({ id: Id, recurso: Recurso }), 'params'), validar(Mensaje, 'body'), escribe,
  hacer('auditoria.comentar', (req) => comentar(req.usuario, req.pipe.propietarioId, req.paramsOk.id, req.paramsOk.recurso, 'disenador', req.bodyOk.mensaje)))
