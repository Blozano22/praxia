// «Auditoría de unidades» (migraciones 062 y 065): API bajo /api/auditoria-unidades (montada en app.js con exigirCabecera). Todo se envía POR TEMA y pasa por dos revisiones:
//   diseñador → auditor pedagógico (nivel 1, el asignado al curso) → auditor de calidad (nivel 2: en la lista ve todos los cursos con temas que ya aprobó el primero, pero solo abre y revisa los que tiene asignados).
//   Cada auditor aprueba o manda a corregir recurso por recurso, y dentro de cada uno parte por parte (recurso, actividad y bibliografía, migración 072): con todas aprobadas queda aprobado el recurso; el diseñador le responde al que tiene el tema en ese momento. El de calidad aprueba después la unidad y al final el curso.
//   Coordinación (diseno.asignar):   GET /asignacion · POST /asignar
//   Auditor pedagógico (unidades.auditar + curso asignado; puede ser también el docente o el diseñador del curso):
//     GET /mias · GET /cursos/:propietario/:id · POST …/recursos/:recurso/{aprobar|corregir|comentar} · POST …/unidades/:unidad/enviar { temas, texto?, enlace? } (al auditor de calidad) · POST …/devolver { motivo? } (el curso, a diseño, sin pedir correcciones)
//   Auditor de calidad (unidades.auditar_general): lo mismo bajo /general/…, con POST …/unidades/:unidad/aprobar y POST …/aprobar (el curso) en vez del envío.
//     Entre ellos se reparten los cursos (migración 071): GET /general/auditores · POST /general/asignar { propietarioId, proyectoId, agregar, quitar }. Sin asignárselo, el curso responde 403 con sinAsignar.
//   Diseñador (la misma autorización que el resto del pipeline, pipelineCurso):
//     POST /proyectos/:id/unidades/:unidad/enviar { temas, texto?, enlace? } · POST /proyectos/:id/recursos/:recurso/{corregida|comentar}
//   Correcciones sobre capturas (migración 074, auditoria-capturas.js): GET y PUT …/recursos/:recurso/capturas, POST y GET …/capturas/imagenes, y POST …/capturas/enviar (el auditor las manda todas juntas, con un solo aviso).
//   Todos: GET y POST …/unidades/:unidad/chat (uno por unidad y por auditor; el diseñador elige con ?nivel=), y PATCH y DELETE de lo que escribió cada uno.
// Las conversaciones de los dos auditores son separadas: ninguno ve la del otro, ni siquiera quien tiene los dos roles (auditoria-dobles.js). El contenido de un recurso lo leen por la ruta de siempre, con lecturaAuditor.
// Cada auditor puede además corregir TEXTOS del recurso que tiene en sus manos (escrituraAuditor, migración 067), y nada más. Al aprobarlo, ese cambio se publica como cuando aprueba el diseñador.
import { Router } from 'express'
import { z } from 'zod'
import { conTransaccion, sinUsuario } from './db.js'
import { Q } from './consultas.js'
import { exigirPermiso, exigirSesion } from './seguridad.js'
import { estadoDiseno, pipelineCurso } from './diseno.js'
import { conCorrecciones } from './correcciones.js'
import { leerProyectos } from './asignar-diseno.js'
import { corregirNotificaciones, notificar } from './notificaciones.js'
import { claveCurso, deCalidad, soloPedagogicos } from './auditoria-dobles.js'
import { trazar } from './trazabilidad/registro.js'
import { conActividadesDeVideo } from './pipeline/actividad-video.js'
import { actividadSeparada, cargarEntregables } from './pipeline/entregables.js'
import { formacionDeCurso } from './pipeline/preparacion.js'
import { lanzarPublicar } from './pipeline/lanzar.js'
import { DelAuditor, DelDisenador, Imagen, bloquear, cerrarCapturas, enDiseno, guardarCapturas, leerCapturas, leerImagen, poner, subirImagen } from './auditoria-capturas.js'
import { devolver, faltaParaDevolver, resumenPorParte } from '../../plataforma-react/src/lib/revision-visual.js'
import { faltaPublicar } from '../../plataforma-react/src/lib/estado-diseno.js'

export const PERMISO_AUDITAR = 'unidades.auditar'
export const PERMISO_GENERAL = 'unidades.auditar_general'
const falla = (codigo, error, mas = {}) => ({ codigo, cuerpo: { error, ...mas } })
const bien = (mas = {}) => ({ codigo: 200, cuerpo: { ok: true, ...mas } })
const sinMigrar = (e) => Boolean(e && (e.code === '42P01' || e.code === '42703')) // falta una tabla o una columna: migración pendiente

const SIN_ACTIVAR = 'Esto todavía no está activo: falta actualizar la base de datos.'
const NO_ENVIADO = 'Ese recurso no es de un tema enviado a auditoría.'
const YA_PASO = 'Este tema ya está con el auditor de calidad: aquí solo puede consultarlo.'

// El tema con el que va un recurso: la presentación de la unidad y lo que no tiene tema van con el 1 (la misma regla de consultas.js y sql/065).
const temaDe = (r) => Number(r.tema) || 1
const nivelDe = (estado) => (estado === 'con_auditor' ? 1 : 2) // quién tiene el tema; lo ya aprobado sigue siendo del de calidad
const listaTemas = (l) => (l.length === 1 ? 'el Tema ' + l[0] : 'los temas ' + l.slice(0, -1).join(', ') + ' y ' + l[l.length - 1])

// Avisa a la otra parte: para 'auditor' (los del curso o, en el nivel 2, los de calidad, menos quien hace la revisión pedagógica de este curso) o 'disenador' (los diseñadores y quien envió algo de la unidad).
const generalesDe = async (propietarioId, proyectoId) => {
  const [g, dobles] = await Promise.all([sinUsuario(Q.audGenerales, []), soloPedagogicos(propietarioId, proyectoId)])
  return deCalidad(g.rows, dobles, propietarioId, proyectoId)
}
// A cargo de la segunda revisión (sql/071): ids, o null si falta la migración.
const aCargo = async (p) => { try { return (await sinUsuario(Q.audCalidadAsignados, p)).rows.map((x) => x.id) } catch (e) { if (sinMigrar(e)) return null; throw e } }
// soloACargo: en el nivel 2, quienes tienen el curso asignado. Mientras nadie lo tenga, todos los de calidad.
export const personas = async (para, nivel, propietarioId, proyectoId, unidad, soloACargo = false) => {
  const p = [propietarioId, String(proyectoId)]
  if (para === 'auditor' && nivel === 2) {
    const todos = (await generalesDe(...p)).map((x) => x.id), suyos = soloACargo ? (await aCargo(p)) || [] : [], quedan = todos.filter((id) => suyos.includes(id))
    return quedan.length ? quedan : todos
  }
  const { rows } = para === 'disenador' ? await sinUsuario(Q.audDisenadores, [...p, unidad]) : await sinUsuario(Q.audActuales, p)
  return rows.map((x) => x.id)
}
async function avisar(para, nivel, usuario, propietarioId, proyectoId, unidad, tipo, mas = {}) {
  await notificar({ usuarios: await personas(para, nivel, propietarioId, proyectoId, unidad, true), autorId: usuario.id, para, nivel, tipo, propietarioId, proyectoId, unidad, ...mas })
}
// Un mensaje editado o eliminado: se corrige en las notificaciones y en las pantallas abiertas de los demás de esa conversación.
async function avisarCambio(usuario, propietarioId, proyectoId, unidad, tipo, m, nuevo, recursoId = null) {
  const [a, d] = await Promise.all(['auditor', 'disenador'].map((x) => personas(x, m.nivel, propietarioId, proyectoId, unidad)))
  await corregirNotificaciones({ usuarios: [...a, ...d], autorId: usuario.id, tipo, propietarioId, proyectoId, unidad, recursoId, desde: m.creado_en, antes: m.texto || m.enlace, nuevo })
}
// Partes de un recurso que se aprueban o se mandan a corregir por separado (sql/066 y 072); de un video solo se audita la actividad.
const PARTES = { recurso: 'Recurso', actividad: 'Actividad', bibliografia: 'Bibliografía' }
const tieneParte = (r, p) => (p === 'recurso' ? !r.actividadVideo : p === 'actividad' ? Boolean(r.actividadVideo || r.tieneActividad) : Boolean(r.tieneBibliografia))
const partesDe = (r) => Object.keys(PARTES).filter((p) => tieneParte(r, p))
const conParte = (parte, texto) => (parte && texto ? PARTES[parte] + ': ' + texto : texto) // como lo cita la notificación
// Las correcciones de la última vuelta (ids): las pedidas desde pedida_en o, si no se guardó, las últimas seguidas. mensajes: del más viejo al más nuevo.
export function rondaDe(mensajes, pedidaEn) {
  const pasos = mensajes.filter((m) => m.tipo !== 'comentario'), desde = pedidaEn ? new Date(pedidaEn).getTime() : 0
  let l = desde ? pasos.filter((m) => m.tipo === 'correccion' && new Date(m.creado_en).getTime() >= desde) : []
  if (!l.length) { const fin = pasos.findLastIndex((m) => m.tipo === 'correccion'); l = pasos.slice(pasos.slice(0, fin + 1).findLastIndex((m) => m.tipo !== 'correccion') + 1, fin + 1) }
  return l.map((m) => m.id)
}
// Las correcciones de la vuelta en curso que siguen abiertas: aprobar una parte retira lo que se había pedido de ella. aprobadas: Set de partes.
const abiertas = (mensajes, pedidaEn, aprobadas) => { const ids = new Set(rondaDe(mensajes, pedidaEn)); return mensajes.filter((m) => ids.has(m.id) && !aprobadas.has(m.parte)).map((m) => m.id) }
// En qué va cada parte → { recurso?, actividad?, bibliografia? } con 'aprobada', 'correccion', 'corregida', 'cambio' (cambió después de aprobarla) o 'sin' (por revisar).
// f: la fila del recurso; entera: aprobado completo y sin cambios; guardadas: Map parte → vigente; pedidas: los mensajes de la vuelta (sin parte = todas).
function estadoPartes(partes, f, entera, guardadas, pedidas) {
  const pidio = (p) => ['correccion', 'corregido'].includes(f && f.estado) && pedidas.some((m) => !m.parte || m.parte === p)
  return Object.fromEntries(partes.map((p) => [p, entera || guardadas.get(p) ? 'aprobada' : pidio(p) ? (f.estado === 'correccion' ? 'correccion' : 'corregida') : guardadas.has(p) || (f && f.estado === 'aprobado') ? 'cambio' : 'sin']))
}
const delRec = (r) => ({ recursoId: r.id, codigo: r.codigo || r.id })

// ---- estado de la auditoría de un curso
// Lo que se audita: los recursos H5P y las actividades de los videos ya generadas (el video en sí no pasa por aquí).
const seAudita = (r) => (r.actividadVideo ? Boolean(r.conContenido) : String(r.generador || '').toUpperCase() === 'H5P')
// Por qué el recurso no está listo para el auditor (null = listo): solo se le pasa lo aprobado y publicado por el diseñador, sin nada a medias.
const PUBLICANDO = 'se está publicando', CON_ALERTA = 'tiene una alerta de actividad: apruébelo con «Aprobar y publicar» y ahí mismo podrá devolverlo'
// Al aprobarlo por primera vez (o tras un error) el recurso conserva su estado hasta que llega el aviso de n8n: mientras tanto se está publicando.
const enPublicacion = (r) => Boolean(r.publicando && !r.publicandoSinRespuesta)
const enMarcha = (r) => enPublicacion(r) || Boolean(r.entregable && r.entregableEstado === 'EN_PROCESO' && !r.entregableSinRespuesta) // él o su entregable
// Ya estaba publicado, pero le falta publicarse otra vez (la misma regla con la que el diseñador lee «Falta publicar»).
const POR_PUBLICAR = { cambios: 'tiene cambios sin publicar', respuesta: 'se mandó a publicar y no hubo respuesta', entregable: 'su entregable no se publicó' }
export function motivoNoListo(r) {
  if (r.estado === 'EN_PROCESO' || r.enColaRegenerar) return 'se está generando'
  if (r.correccion) return 'tiene una corrección pendiente con el docente'
  if (['POR_REVISAR', 'ERROR'].includes(r.estado) && enPublicacion(r)) return PUBLICANDO
  if (r.estado === 'ERROR') return 'quedó con error'
  if (r.estado === 'POR_REVISAR') return 'falta aprobarlo'
  if (r.estado !== 'GENERADO') return 'falta generarlo'
  return enMarcha(r) ? PUBLICANDO : POR_PUBLICAR[faltaPublicar(r)] || null
}
// Al devolverlo corregido se publica solo lo que falte → { impide: por qué no se puede devolver todavía (null = sí), publica: hay algo guardado sin publicar }.
export function paraDevolver(r) {
  const enCurso = enMarcha(r), cambios = (r.estado === 'POR_REVISAR' && !enPublicacion(r)) || Boolean(r.cambiosSinAprobar)
  const x = { ...r, estado: r.estado === 'POR_REVISAR' ? 'GENERADO' : r.estado }, falta = Boolean(faltaPublicar(x))
  const publica = !enCurso && (cambios || falta)
  const motivo = falta ? null : motivoNoListo(x) // lo que falte publicar se publica al devolverlo: no lo impide
  return { impide: motivo && motivo !== PUBLICANDO ? motivo : enCurso && cambios ? 'se está publicando la versión anterior; espere a que termine' : publica && r.alertaActividad ? CON_ALERTA : null, publica }
}
const completo = (t) => t.faltan.length === 0 && t.aprobados === t.total // todos sus recursos aprobados por quien lo tiene

// recursos: la lista del curso ya completa (con correcciones y actividades de video). Devuelve { unidades, auditores, generales, curso, porRecurso, conPartes (ya está la migración 072) } o null sin la migración.
// También null si el curso no está en diseño: ahí no hay nada que enviar.
//   unidades: [{ unidad, total, aprobada, chat: { 1, 2 }, temas: [{ tema, presentacion, estado: null|'con_auditor'|'con_general'|'aprobado', total, aprobados, correcciones, corregidos, cambios, faltan: [{ codigo, motivo, publicar? }], … }] }]
//   porRecurso (solo los de temas enviados): { nivel, tema, estado, cambio, editado (textos que guardó el auditor y aún no se publican), listo, motivo, porPublicar (no está listo solo porque el diseñador no ha publicado lo último: «Falta publicar»), huella, partes (en qué va cada una, ver estadoPartes; falta sin la migración 072), mensajes, ronda, devolver (con una corrección pedida: paraDevolver) } (ronda: ids de las correcciones de la vuelta en curso que siguen abiertas, de quien tiene el tema) — los mensajes traen su nivel: quien los entregue a un auditor debe filtrarlos.
export async function estadoAuditoria(propietarioId, proyectoId, recursos) {
  if (!(await estadoDiseno(propietarioId, proyectoId))) return null
  const p = [propietarioId, String(proyectoId)]
  try {
    const [t, r, m, a, g, h, ch, cu] = await Promise.all([...[Q.audTemas, Q.audRecursos, Q.audMensajes, Q.audActuales].map((q) => sinUsuario(q, p)), generalesDe(...p), ...[Q.audHuellas, Q.audChatCuentas, Q.audCursoLeer].map((q) => sinUsuario(q, p))])
    const deAuditor = new Set((await sinUsuario(Q.audEdiciones, p).catch((x) => { if (sinMigrar(x)) return { rows: [] }; throw x })).rows.map((x) => x.id))
    const porPartes = await sinUsuario(Q.audPartes, [...p, null]).then((x) => x.rows, (x) => { if (sinMigrar(x)) return null; throw x })
    const guardadas = new Map()
    for (const x of porPartes || []) guardadas.set(x.recurso_id, (guardadas.get(x.recurso_id) || new Map()).set(x.parte, x.vigente))
    const enviados = new Map(t.rows.map(({ unidad, tema, ...x }) => [unidad + '/' + tema, x]))
    const filas = new Map(r.rows.map((x) => [x.recurso_id, x]))
    const huellas = new Map(h.rows.map((x) => [x.id, x.huella]))
    const mensajes = new Map(), charlas = new Map()
    for (const { recurso_id: id, ...x } of m.rows) mensajes.set(id, [...(mensajes.get(id) || []), x])
    for (const x of ch.rows) charlas.set(x.unidad, { ...charlas.get(x.unidad), [x.nivel]: x.n })
    const porRecurso = new Map(), unidades = new Map()
    for (const x of recursos.filter((y) => y.unidad != null && seAudita(y))) {
      const tema = temaDe(x), env = enviados.get(x.unidad + '/' + tema)
      const editado = Boolean(x.cambiosSinAprobar && deAuditor.has(x.id)), suyo = editado ? { ...x, cambiosSinAprobar: false } : x // lo que corrigió el auditor no le falta por publicar al diseñador
      const f = filas.get(x.id), motivo = motivoNoListo(suyo), porPublicar = Boolean(faltaPublicar(suyo)), huella = huellas.get(x.id) || null
      const nivel = env && nivelDe(env.estado), todos = mensajes.get(x.id) || []
      const e = env && { nivel, tema, estado: f ? f.estado : 'sin_revisar', cambio: Boolean(f && f.estado === 'aprobado' && f.huella !== huella), editado, listo: !motivo, motivo, porPublicar, huella, mensajes: todos, ...(f && f.estado === 'correccion' ? { devolver: paraDevolver(x) } : {}) }
      if (e) {
        const suyos = todos.filter((m) => m.nivel === nivel), ids = f && f.estado !== 'aprobado' ? rondaDe(suyos, f.pedida_en) : []
        if (porPartes) e.partes = estadoPartes(partesDe(x), f, e.estado === 'aprobado' && !e.cambio, guardadas.get(x.id) || new Map(), suyos.filter((m) => ids.includes(m.id)))
        e.ronda = ids.length ? abiertas(suyos, f.pedida_en, new Set(Object.keys(e.partes || {}).filter((k) => e.partes[k] === 'aprobada'))) : []
      }
      if (e) porRecurso.set(x.id, e)
      const u = unidades.get(x.unidad) || { unidad: x.unidad, total: 0, chat: { 1: 0, 2: 0, ...charlas.get(x.unidad) }, temas: new Map() }
      const g2 = u.temas.get(tema) || { tema, presentacion: false, estado: null, ...env, total: 0, aprobados: 0, correcciones: 0, corregidos: 0, cambios: 0, faltan: [] }
      u.total++; g2.total++
      if (!Number(x.tema)) g2.presentacion = true
      if (motivo) g2.faltan.push({ codigo: x.codigo || x.id, motivo, ...(porPublicar && !(f && f.estado === 'correccion') ? { publicar: true } : {}) })
      if (e) { if (e.cambio) g2.cambios++; else if (e.estado === 'aprobado') g2.aprobados++; if (e.estado === 'correccion') g2.correcciones++; if (e.estado === 'corregido') g2.corregidos++ }
      u.temas.set(tema, g2); unidades.set(x.unidad, u)
    }
    const lista = [...unidades.values()].sort((x, y) => x.unidad - y.unidad).map((u) => { const temas = [...u.temas.values()].sort((x, y) => x.tema - y.tema); return { ...u, temas, aprobada: temas.every((x) => x.estado === 'aprobado' && x.aprobados === x.total) } })
    // Si algo aprobado cambió después, la unidad y el curso dejan de verse aprobados hasta que el de calidad lo revise (volver a publicar sin cambios no cuenta).
    const curso = lista.every((u) => u.aprobada) ? cu.rows[0] || null : null
    return { unidades: lista, auditores: a.rows.map((x) => x.nombre), generales: g.map((x) => x.nombre), curso, porRecurso, conPartes: Boolean(porPartes) }
  } catch (e) { if (sinMigrar(e)) return null; throw e }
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
export { cargar as cargarAuditoria }
async function cargar(propietarioId, proyectoId) {
  const recursos = await recursosDelCurso(propietarioId, proyectoId)
  return { recursos, aud: await estadoAuditoria(propietarioId, proyectoId, recursos) }
}
// Hace `trabajo` con el tema bloqueado y solo si sigue en manos de `nivel` (null = de cualquiera): así un clic no se cruza con el envío de otra persona. trabajo(cliente, estado del tema).
const conTema = (p, unidad, tema, nivel, trabajo) => conTransaccion(async (c) => {
  const t = (await c.query(Q.audTemaBloquear, [...p, unidad, tema])).rows[0]
  if (!t) return falla(404, NO_ENVIADO)
  return nivel && nivelDe(t.estado) !== nivel ? falla(409, YA_PASO) : trabajo(c, t.estado)
})

// ---- quién puede auditar
const SIN_PERMISO = 'No tiene permiso para esto'
export const SIN_ASIGNAR = 'Este curso no está asignado a usted. Asígneselo para poder abrirlo y revisarlo.'
// null si puede; si no, el mensaje. Nivel 1: el curso asignado. Nivel 2: el curso asignado y con algo en la segunda revisión, menos aquel donde solo hace la pedagógica.
// paraAsignar: en el nivel 2, si puede repartirlo o asignárselo (no hace falta tenerlo). Sin la migración 071 no hay reparto y se abre como antes.
// ¿Tiene el curso algún video en la segunda revisión? (sql/077)
const conVideosEnCalidad = async (p) => { try { return (await sinUsuario(Q.vaudConGeneral, p)).rowCount > 0 } catch (e) { if (sinMigrar(e)) return false; throw e } }
export async function vetoAuditor(usuario, propietarioId, proyectoId, nivel, paraAsignar = false) {
  if (!usuario.permisos.has(nivel === 2 ? PERMISO_GENERAL : PERMISO_AUDITAR)) return SIN_PERMISO
  const p = [propietarioId, String(proyectoId)]
  try {
    if (nivel !== 2) return (await sinUsuario(Q.audActuales, p)).rows.some((x) => x.id === usuario.id) ? null : SIN_PERMISO
    if (!((await sinUsuario(Q.audConGeneral, p)).rowCount || (await conVideosEnCalidad(p))) || (await soloPedagogicos(...p, usuario.id)).length) return SIN_PERMISO
    const suyos = paraAsignar ? null : await aCargo(p)
    return !suyos || suyos.includes(usuario.id) ? null : SIN_ASIGNAR
  } catch (e) { if (sinMigrar(e)) return SIN_PERMISO; throw e }
}
// ¿Ya puede leer el curso por otro lado (docente dueño, diseñador asignado, coordinación o administración)? Entonces no se le aplican los límites del auditor.
async function leeSinAuditar(usuario, propietarioId, proyectoId) {
  if (propietarioId === usuario.id || usuario.roles.includes('admin') || usuario.permisos.has('proyectos.ver_todos')) return true
  const curso = await estadoDiseno(propietarioId, proyectoId)
  return Boolean(curso && curso.disenador_ids.includes(usuario.id))
}

// Para las rutas que LEEN un recurso (rutas.js): deja pasar al auditor si el recurso es de un tema que le enviaron y está listo; los demás siguen por `siguiente` (pipelineCurso).
// El auditor pedagógico sigue viendo lo que ya pasó al de calidad; el de calidad solo lo que le llegó.
const RE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const lecturaAuditor = (siguiente) => async (req, res, next) => {
  try {
    const dueno = String(req.query.propietario || '').toLowerCase()
    if (![PERMISO_AUDITAR, PERMISO_GENERAL].some((x) => req.usuario.permisos.has(x)) || !RE_UUID.test(dueno)) return siguiente(req, res, next)
    const vetos = await Promise.all([1, 2].map((n) => vetoAuditor(req.usuario, dueno, req.params.id, n)))
    const niveles = [1, 2].filter((n) => !vetos[n - 1])
    if (!niveles.length || (await leeSinAuditar(req.usuario, dueno, req.params.id))) return siguiente(req, res, next)
    const { aud } = await cargar(dueno, req.params.id)
    const a = aud && aud.porRecurso.get(req.params.recurso)
    if (!a || !niveles.some((n) => n <= a.nivel)) return res.status(403).json({ error: NO_ENVIADO })
    if (!a.listo) return res.status(409).json({ error: 'El diseñador está trabajando en este recurso: ' + a.motivo + '.' })
    req.pipe = { propietarioId: dueno, usuario: comoDueno(dueno), delegado: true, soloLectura: true }
    next()
  } catch (e) { next(e) }
}

// Para guardar el contenido de un recurso (rutas.js). Con ?auditor=1|2 guarda ese auditor: solo lo que tiene en sus manos y está listo. Sin él, la autorización de siempre.
export const escrituraAuditor = (siguiente) => async (req, res, next) => {
  try {
    const nivel = Number(req.query.auditor), dueno = String(req.query.propietario || '').toLowerCase()
    if (![1, 2].includes(nivel)) return siguiente(req, res, next)
    const veto = RE_UUID.test(dueno) ? await vetoAuditor(req.usuario, dueno, req.params.id, nivel) : SIN_PERMISO
    if (veto) return res.status(403).json({ error: veto })
    const { aud } = await cargar(dueno, req.params.id)
    const a = aud && aud.porRecurso.get(req.params.recurso)
    const no = alcance(a, nivel) || (a.listo ? null : falla(409, 'Ahora no se puede guardar: ' + a.motivo + '.'))
    if (no) return res.status(no.codigo).json(no.cuerpo)
    req.pipe = { propietarioId: dueno, usuario: comoDueno(dueno), delegado: true, auditor: nivel }
    next()
  } catch (e) { next(e) }
}
const comoDueno = (id) => ({ id, permisos: new Set(['proyectos.ver_propios']), roles: [] })
// ¿Entre los dos contenidos solo cambian textos? Mismos campos y misma cantidad de elementos; ni imágenes, ni enlaces, ni valores internos de la plantilla (las claves de editor-campos.js).
const RE_NO_TEXTO = /^(variante|plantilla|nombre_plantilla|altura|nivel)$|(^|_)(url|src|imagen|image|href|link|enlace|color|colores|fondo|icono|id|codigo)$|(Url|Src|Href|Color)$/i
const RE_ENLACE = /^\s*(?:[a-z][a-z0-9+.-]*:\/\/|\/\/|data:|mailto:)/i
export function soloCambianTextos(antes, despues, clave = '') {
  if (antes === despues) return true
  if (Array.isArray(antes)) return Array.isArray(despues) && antes.length === despues.length && antes.every((x, i) => soloCambianTextos(x, despues[i], clave))
  if (antes && typeof antes === 'object') {
    const k = Object.keys(antes)
    return Boolean(despues) && typeof despues === 'object' && !Array.isArray(despues) && Object.keys(despues).length === k.length && k.every((x) => Object.hasOwn(despues, x) && soloCambianTextos(antes[x], despues[x], x))
  }
  return typeof antes === 'string' && typeof despues === 'string' && !RE_NO_TEXTO.test(clave) && !RE_ENLACE.test(antes) && !RE_ENLACE.test(despues)
}

// ---- envíos
const queFalta = (l) => l.slice(0, 6).map((x) => x.codigo + ' ' + x.motivo).join('; ') + (l.length > 6 ? ' y ' + (l.length - 6) + ' más' : '')
const ponerNota = async (c, p, unidad, usuario, rol, nivel, temas, nota) => { if (nota.texto || nota.enlace) await c.query(Q.audChatCrear, [...p, unidad, usuario.id, rol, nota.texto || '', nota.enlace || null, nivel, temas]) }

// El diseñador envía temas de una unidad: los nuevos van al auditor pedagógico; los que el de calidad ya aprobó y cambiaron después vuelven directo al de calidad.
// nota: { texto, enlace } opcionales; queda en el chat de la unidad con quien los recibe.
export async function enviarTemas(usuario, propietarioId, proyectoId, unidad, temas, nota = {}) {
  if (!(await estadoDiseno(propietarioId, proyectoId))) return falla(409, 'El curso no fue enviado a diseño.')
  const { aud } = await cargar(propietarioId, proyectoId)
  if (!aud) return falla(503, SIN_ACTIVAR)
  const u = aud.unidades.find((x) => x.unidad === unidad)
  if (!u) return falla(404, 'Esa unidad no tiene recursos H5P.')
  const destino = { 1: [], 2: [] }
  for (const n of temas) {
    const t = u.temas.find((x) => x.tema === n), el = 'El Tema ' + n + ' de la Unidad ' + unidad
    if (!t) return falla(404, el + ' no tiene recursos H5P.')
    if (t.estado === 'con_auditor') return falla(409, el + ' ya está con el auditor.')
    if (t.estado === 'con_general') return falla(409, el + ' ya está con el auditor de calidad.')
    if (t.estado === 'aprobado' && t.aprobados === t.total) return falla(409, el + ' ya está aprobado y no ha cambiado.')
    if (t.faltan.length) return falla(409, el + ' aún no se puede enviar: ' + queFalta(t.faltan) + '.', { faltan: t.faltan })
    destino[t.estado ? 2 : 1].push(n)
  }
  const p = [propietarioId, String(proyectoId)]
  const enviados = await conTransaccion(async (c) => {
    const van = { 1: [], 2: [] }
    if (destino[1].length) van[1] = (await c.query(Q.audTemasEnviar, [...p, unidad, destino[1], usuario.id])).rows.map((x) => x.tema)
    if (destino[2].length) van[2] = (await c.query(Q.audTemasReenviar, [...p, unidad, destino[2], usuario.id])).rows.map((x) => x.tema)
    await c.query(Q.audCursoReabrir, p) // llega algo por revisar: el curso deja de estar aprobado
    for (const n of [1, 2]) if (van[n].length) await ponerNota(c, p, unidad, usuario, 'disenador', n, van[n], nota)
    return van
  })
  for (const n of [1, 2]) if (enviados[n].length) await trazar(propietarioId, proyectoId, n === 1 ? 'temas_enviados' : 'temas_reenviados', usuario.id, { nivel: n, unidad, temas: enviados[n] })
  for (const n of [1, 2]) if (enviados[n].length) await avisar('auditor', n, usuario, propietarioId, proyectoId, unidad, n === 1 ? 'temas_enviados' : 'temas_reenviados', { temas: enviados[n], texto: nota.texto || nota.enlace })
  return enviados[1].length + enviados[2].length ? bien({ enviados }) : falla(409, 'Otra persona ya lo envió.')
}

// El auditor pedagógico pasa al auditor de calidad los temas que ya aprobó completos. La segunda revisión empieza de cero, con su propia conversación; la nota la leen el de calidad y el diseñador.
export async function enviarAlGeneral(usuario, propietarioId, proyectoId, unidad, temas, nota = {}) {
  const { aud } = await cargar(propietarioId, proyectoId)
  const u = aud && aud.unidades.find((x) => x.unidad === unidad)
  for (const n of temas) {
    const t = u && u.temas.find((x) => x.tema === n && x.estado)
    if (!t) return falla(404, 'El Tema ' + n + ' de la Unidad ' + unidad + ' no se ha enviado a auditoría.')
    if (t.estado !== 'con_auditor') return falla(409, 'El Tema ' + n + ' ya está con el auditor de calidad.')
    if (!completo(t)) return falla(409, 'Para enviar el Tema ' + n + ', apruebe primero todos sus recursos (' + t.aprobados + ' de ' + t.total + ').')
  }
  const p = [propietarioId, String(proyectoId)]
  const van = await conTransaccion(async (c) => {
    const x = (await c.query(Q.audTemasAlGeneral, [...p, unidad, temas, usuario.id])).rows.map((y) => y.tema)
    if (x.length) { await c.query(Q.audTemasLimpiar, [...p, unidad, x]); if (aud.conPartes) await c.query(Q.audPartesLimpiar, [...p, unidad, x]); await ponerNota(c, p, unidad, usuario, 'auditor', 2, x, nota) }
    return x
  })
  if (!van.length) return falla(409, 'Otra persona ya lo envió.')
  await trazar(propietarioId, proyectoId, 'temas_a_calidad', usuario.id, { nivel: 2, unidad, temas: van })
  await avisar('auditor', 2, usuario, propietarioId, proyectoId, unidad, 'temas_enviados', { temas: van, texto: nota.texto || nota.enlace })
  await avisar('disenador', 1, usuario, propietarioId, proyectoId, unidad, 'temas_aprobados', { temas: van })
  return bien({ enviados: van })
}

// El auditor pedagógico devuelve el curso a diseño sin pedir correcciones: los temas que tiene quedan como si no se los hubieran enviado. Los que ya pasaron al de calidad siguen allá.
// Solo cambia quién tiene los temas: los recursos no se tocan, estén como estén (con cambios sin publicar, generándose…), y se conserva lo aprobado, lo conversado y lo marcado en las capturas. Cuando los envíen otra vez, revisa lo que falte o haya cambiado.
// motivo (opcional): lo leen los diseñadores en la notificación y queda en Seguimiento.
export async function devolverCurso(usuario, propietarioId, proyectoId, motivo = '') {
  const p = [propietarioId, String(proyectoId)], gente = await personas('disenador', 1, ...p, null) // antes de devolverlo, mientras se sabe quién envió los temas
  const { van, quedan } = await conTransaccion(async (c) => {
    const l = (await c.query(Q.audTemasDevolver, p)).rows
    if (l.length) await c.query(Q.audRecursosDevolver, [...p, l.map((x) => x.unidad), l.map((x) => x.tema)])
    return { van: l, quedan: (await c.query(Q.audConGeneral, p)).rowCount > 0 }
  })
  if (!van.length) return falla(409, 'Este curso ya no tiene temas con usted: no hay nada que devolver.')
  const temas = [...new Set(van.map((x) => x.unidad))].sort((a, b) => a - b).map((n) => ({ unidad: n, temas: van.filter((x) => x.unidad === n).map((x) => x.tema).sort((a, b) => a - b) }))
  await trazar(propietarioId, proyectoId, 'curso_devuelto', usuario.id, { nivel: 1, datos: { temas, ...(quedan ? { parcial: true } : {}), ...(motivo ? { motivo } : {}) } })
  await notificar({ usuarios: gente, autorId: usuario.id, para: 'disenador', nivel: 1, tipo: quedan ? 'temas_devueltos' : 'curso_devuelto', propietarioId, proyectoId, texto: motivo })
  return bien({ temas: van.length, disenadores: gente.filter((id) => id !== usuario.id).length })
}

// ---- diseñador: devuelve el recurso corregido a quien lo pidió, que es quien tiene el tema.
// Si tiene algo sin publicar, se aprueba y se publica en el mismo paso: así el auditor revisa siempre lo último. No puede abrirlo hasta que termine de publicarse.
export async function marcarCorregida(usuario, propietarioId, proyectoId, recursoId, mensaje) {
  const { recursos, aud } = await cargar(propietarioId, proyectoId)
  const a = aud && aud.porRecurso.get(recursoId)
  if (!a || a.estado !== 'correccion') return falla(409, 'Este recurso no tiene una corrección pedida por el auditor.')
  const { impide, publica } = a.devolver
  if (impide) return falla(409, 'Todavía no se puede devolver al auditor: ' + impide + '.')
  const rec = recursos.find((x) => x.id === recursoId), p = [propietarioId, String(proyectoId)]
  if (publica) {
    const x = await lanzarPublicar({ usuario: comoDueno(propietarioId), proyectoId: p[1], recursoId, regenerarVoz: true })
    if (x.codigo !== 202) return falla(x.codigo, 'No se devolvió al auditor porque no se pudo publicar. ' + x.cuerpo.error, x.cuerpo.espere ? { espere: x.cuerpo.espere } : {})
    await trazar(propietarioId, proyectoId, 'recurso_aprobado', usuario.id, { recursoId })
  }
  const r = await conTema(p, rec.unidad, a.tema, a.nivel, async (c) => {
    if (!(await c.query(Q.audRecursoCorregido, [...p, recursoId])).rowCount) return falla(409, 'Este recurso no tiene una corrección pedida por el auditor.')
    // Sin mensaje también queda en la conversación, para que se vea cuándo se devolvió.
    await c.query(Q.audMensajeCrear, [...p, recursoId, usuario.id, 'disenador', 'corregido', mensaje || 'Listo para revisar de nuevo.', a.nivel])
    return bien({ estado: 'corregido', publicado: publica })
  })
  if (r.codigo === 200) await avisar('auditor', a.nivel, usuario, propietarioId, proyectoId, rec.unidad, 'corregido', { ...delRec(rec), texto: mensaje })
  return r
}

// ---- auditores y diseñador
// Los de un auditor: { rol: 'auditor', nivel }. El diseñador ({ rol: 'disenador' }) le escribe a quien tiene el tema.
const alcance = (a, nivel) => (!a || (nivel && a.nivel < nivel) ? falla(404, NO_ENVIADO) : nivel && a.nivel > nivel ? falla(409, YA_PASO) : null)
export async function comentar(usuario, propietarioId, proyectoId, recursoId, { rol, nivel = null }, mensaje) {
  if (!mensaje) return falla(400, 'Escriba el mensaje.')
  const { recursos, aud } = await cargar(propietarioId, proyectoId)
  const a = aud && aud.porRecurso.get(recursoId), no = alcance(a, nivel)
  if (no) return no
  await sinUsuario(Q.audMensajeCrear, [propietarioId, String(proyectoId), recursoId, usuario.id, rol, 'comentario', mensaje, a.nivel])
  const rec = recursos.find((x) => x.id === recursoId)
  await avisar(rol === 'auditor' ? 'disenador' : 'auditor', a.nivel, usuario, propietarioId, proyectoId, rec.unidad, 'comentario', { ...delRec(rec), texto: mensaje })
  return bien()
}

// El HTML con todas las partes lo arma el navegador del auditor: aquí solo queda anotado en Seguimiento.
async function descargado(usuario, propietarioId, proyectoId, recursoId, nivel, partes) {
  const { aud } = await cargar(propietarioId, proyectoId), a = aud && aud.porRecurso.get(recursoId)
  if (!a || a.nivel < nivel) return falla(404, NO_ENVIADO)
  await trazar(propietarioId, proyectoId, 'recurso_descargado', usuario.id, { nivel, recursoId, datos: { partes }, unir: 2 })
  return bien()
}

async function unidadDescargada(usuario, propietarioId, proyectoId, unidad, nivel, cuantos) {
  const { recursos, aud } = await cargar(propietarioId, proyectoId)
  if (!recursos.some((r) => r.unidad === unidad && aud && (aud.porRecurso.get(r.id) || {}).nivel >= nivel)) return falla(404, 'Esa unidad todavía no tiene temas enviados.')
  await trazar(propietarioId, proyectoId, 'recurso_descargado', usuario.id, { nivel, unidad, datos: { unidad, cuantos } })
  return bien()
}

// Chat general de la unidad con cada auditor: existe desde que se le envía el primer tema. El enlace (p. ej. un documento con las correcciones) es opcional.
const hayChat = async (propietarioId, proyectoId, unidad, nivel) => (await sinUsuario(Q.audUnidadEnviada, [propietarioId, String(proyectoId), unidad, nivel])).rowCount > 0
const SIN_CHAT = 'Esa unidad todavía no tiene temas enviados.'
export async function leerChat(propietarioId, proyectoId, unidad, nivel) {
  if (!(await hayChat(propietarioId, proyectoId, unidad, nivel))) return falla(404, SIN_CHAT)
  return { codigo: 200, cuerpo: { mensajes: (await sinUsuario(Q.audChatLeer, [propietarioId, String(proyectoId), unidad, nivel])).rows } }
}
export async function escribirChat(usuario, propietarioId, proyectoId, unidad, rol, nivel, { texto = '', enlace = '' }) {
  if (!texto && !enlace) return falla(400, 'Escriba el mensaje o ponga un enlace.')
  if (!(await hayChat(propietarioId, proyectoId, unidad, nivel))) return falla(404, SIN_CHAT)
  const m = (await sinUsuario(Q.audChatCrear, [propietarioId, String(proyectoId), unidad, usuario.id, rol, texto, enlace || null, nivel, null])).rows[0]
  await avisar(rol === 'auditor' ? 'disenador' : 'auditor', nivel, usuario, propietarioId, proyectoId, unidad, 'chat', { texto: texto || enlace })
  return bien({ mensaje: { ...m, autor: usuario.nombre } })
}

// ---- editar y eliminar lo que uno mismo escribió. nivel: el del auditor que lo pide; null si es el diseñador (escribe en los dos).
const NO_ES_SUYO = 'Ese mensaje ya no está o no lo escribió usted.'
const mio = (m, nivel) => Boolean(m && (!nivel || m.nivel === nivel))
export async function editarMensaje(usuario, propietarioId, proyectoId, recursoId, nivel, mensajeId, texto) {
  if (!texto) return falla(400, 'Escriba el mensaje.')
  const p = [propietarioId, String(proyectoId), recursoId]
  const m = (await sinUsuario(Q.audMensajeMio, [...p, mensajeId, usuario.id])).rows[0]
  if (!mio(m, nivel) || !(await sinUsuario(Q.audMensajeEditar, [m.id, usuario.id, texto])).rowCount) return falla(404, NO_ES_SUYO)
  const t = (await sinUsuario(Q.audTemaDeRecurso, p)).rows[0]
  await avisarCambio(usuario, propietarioId, proyectoId, t ? t.unidad : null, m.tipo, { ...m, texto: conParte(m.parte, m.texto) }, conParte(m.parte, texto), recursoId)
  return bien()
}
// Las partes de un recurso aprobadas y sin cambios. p: [dueño, curso, recurso].
const aprobadasDe = (p, c = null) => (c ? c.query(Q.audPartes, p) : sinUsuario(Q.audPartes, p)).then((x) => new Set(x.rows.filter((y) => y.vigente).map((y) => y.parte)), (e) => { if (!c && sinMigrar(e)) return new Set(); throw e })
// Eliminar una corrección pedida la retira; eliminar un «ya lo corregí» vuelve a dejarla pendiente. Solo si es de la última vuelta: si la otra parte ya actuó o el tema pasó al auditor de calidad, el historial no se deshace.
export async function eliminarMensaje(usuario, propietarioId, proyectoId, recursoId, nivel, mensajeId) {
  const p = [propietarioId, String(proyectoId), recursoId]
  let m, unidad = null
  const r = await conTransaccion(async (c) => {
    const t = (await c.query(Q.audTemaDeRecurso, p)).rows[0]
    if (t) { unidad = t.unidad; await c.query(Q.audTemaBloquear, [p[0], p[1], t.unidad, t.tema]) }
    const fila = (await c.query(Q.audRecursoBloquear, p)).rows[0]
    m = (await c.query(Q.audMensajeMio, [...p, mensajeId, usuario.id])).rows[0]
    if (!mio(m, nivel)) return falla(404, NO_ES_SUYO)
    if (m.tipo !== 'comentario') {
      const pasos = (await c.query(Q.audPasos, [...p, m.nivel])).rows, ronda = rondaDe(pasos, fila && fila.pedida_en), ok = await aprobadasDe(p)
      const antes = pasos.filter((x) => !ronda.includes(x.id)) // lo de las vueltas anteriores
      if (!t || nivelDe(t.estado) !== m.nivel || !fila || fila.estado !== m.tipo || (m.tipo === 'correccion' ? !ronda.includes(m.id) : pasos[pasos.length - 1].id !== m.id)) return falla(409, 'No se puede eliminar porque la revisión ya siguió adelante. Puede editar el texto.')
      if (m.tipo === 'corregido') await c.query(Q.audRecursoGuardar, [...p, 'correccion', null])
      else if (abiertas(pasos, fila.pedida_en, ok).some((x) => x !== m.id)) { /* quedan otras correcciones pedidas: sigue pendiente */ }
      else if (antes.length && antes[antes.length - 1].tipo === 'corregido' && abiertas(antes, null, ok).length) await c.query(Q.audRecursoGuardar, [...p, 'corregido', null])
      else await c.query(Q.audRecursoQuitar, p)
    }
    await c.query(Q.audMensajeBorrar, [m.id, usuario.id])
    return bien()
  })
  if (r.codigo === 200) {
    await avisarCambio(usuario, propietarioId, proyectoId, unidad, m.tipo, { ...m, texto: conParte(m.parte, m.texto) }, null, recursoId)
    await trazar(propietarioId, proyectoId, 'mensaje_eliminado', usuario.id, { nivel: m.nivel, recursoId, datos: { era: m.tipo } })
  }
  return r
}
export async function editarChat(usuario, propietarioId, proyectoId, unidad, nivel, mensajeId, { texto = '', enlace = '' }) {
  if (!texto && !enlace) return falla(400, 'Escriba el mensaje o ponga un enlace.')
  const m = (await sinUsuario(Q.audChatMio, [propietarioId, String(proyectoId), unidad, mensajeId, usuario.id])).rows[0]
  if (!mio(m, nivel) || !(await sinUsuario(Q.audChatEditar, [m.id, usuario.id, texto, enlace || null])).rowCount) return falla(404, NO_ES_SUYO)
  await avisarCambio(usuario, propietarioId, proyectoId, unidad, 'chat', m, texto || enlace)
  return bien()
}
export async function eliminarChat(usuario, propietarioId, proyectoId, unidad, nivel, mensajeId) {
  const m = (await sinUsuario(Q.audChatMio, [propietarioId, String(proyectoId), unidad, mensajeId, usuario.id])).rows[0]
  if (!mio(m, nivel) || !(await sinUsuario(Q.audChatBorrar, [m.id, usuario.id])).rowCount) return falla(404, NO_ES_SUYO)
  await avisarCambio(usuario, propietarioId, proyectoId, unidad, 'chat', m, null)
  await trazar(propietarioId, proyectoId, 'mensaje_eliminado', usuario.id, { nivel: m.nivel, unidad, datos: { era: 'chat' } })
  return bien()
}

// ---- auditores
// parte: qué se manda a corregir (recurso, actividad o bibliografía). Se pueden pedir varias mientras el diseñador no haya empezado.
const noTiene = (parte) => falla(400, 'Este recurso no tiene ' + (parte === 'recurso' ? 'esa parte' : PARTES[parte].toLowerCase()) + '.')
export async function pedirCorreccion(usuario, propietarioId, proyectoId, recursoId, nivel, mensaje, parte = null) {
  if (!mensaje) return falla(400, 'Escriba qué debe corregir el diseñador.')
  const { recursos, aud } = await cargar(propietarioId, proyectoId)
  const a = aud && aud.porRecurso.get(recursoId), no = alcance(a, nivel)
  if (no) return no
  if (a.estado === 'correccion' && a.mensajes.some((m) => a.ronda.includes(m.id) && m.parte === parte && m.texto === mensaje)) return falla(409, 'Ya se pidió esa misma corrección.')
  if (!a.listo) return falla(409, 'El diseñador está trabajando en este recurso: ' + a.motivo + '.')
  const rec = recursos.find((x) => x.id === recursoId)
  if (parte && !tieneParte(rec, parte)) return noTiene(parte)
  return pedir(usuario, propietarioId, proyectoId, rec, nivel, aud, a, async () => [{ parte, mensaje }])
}
// Pide una o varias correcciones de una vez, con un solo aviso. leer(cliente) → [{ parte, mensaje }], o la falla que lo impide; va dentro de la misma operación.
async function pedir(usuario, propietarioId, proyectoId, rec, nivel, aud, a, leer) {
  const p = [propietarioId, String(proyectoId)], recursoId = rec.id
  let l
  const r = await conTema(p, rec.unidad, a.tema, nivel, async (c, estado) => {
    l = await leer(c)
    if (l.codigo) return l
    const partes = l.map((x) => x.parte)
    await c.query(Q.audRecursoPedir, [...p, recursoId])
    for (const x of l) await c.query(Q.audCorreccionCrear, [...p, recursoId, usuario.id, x.mensaje, x.parte, nivel])
    if (aud.conPartes) { // la parte que se manda a corregir deja de estar aprobada; las demás siguen (las de un recurso aprobado completo antes de la 072 se anotan ahora)
      const siguen = partes.every(Boolean) ? Object.keys(a.partes).filter((x) => !partes.includes(x) && a.partes[x] === 'aprobada') : []
      if (siguen.length) await c.query(Q.audPartesAprobar, [...p, recursoId, siguen, a.huella])
      for (const x of partes) await c.query(Q.audPartesQuitar, [...p, recursoId, x])
    }
    if (estado === 'aprobado') { await c.query(Q.audTemaReabrir, [...p, rec.unidad, a.tema]); await c.query(Q.audCursoReabrir, p) } // la unidad y el curso dejan de estar aprobados
    return bien({ estado: 'correccion' })
  })
  if (r.codigo === 200) await avisar('disenador', nivel, usuario, propietarioId, proyectoId, rec.unidad, 'correccion', { ...delRec(rec), texto: l.map((x) => conParte(x.parte, x.mensaje)).join('\n') })
  return r
}
// El auditor manda a diseño lo que marcó en las capturas: todo junto, con una corrección por parte en la conversación. version: la que tiene en pantalla.
export async function enviarCapturas(usuario, propietarioId, proyectoId, recursoId, nivel, version) {
  const { recursos, aud } = await cargar(propietarioId, proyectoId)
  const a = aud && aud.porRecurso.get(recursoId), no = alcance(a, nivel)
  if (no) return no
  if (!a.listo) return falla(409, 'El diseñador está trabajando en este recurso: ' + a.motivo + '.')
  const rec = recursos.find((x) => x.id === recursoId)
  return pedir(usuario, propietarioId, proyectoId, rec, nivel, aud, a, async (c) => {
    const p = [propietarioId, String(proyectoId), recursoId, nivel], f = await bloquear(c, p), fila = (await c.query(Q.audRecursoBloquear, p.slice(0, 3))).rows[0]
    if (enDiseno(fila && fila.estado, f.capturas)) return falla(409, 'Ya se enviaron a diseño.')
    if (f.version !== version) return falla(409, 'Las capturas cambiaron desde que las abrió: revíselas y envíelas otra vez.', { cambio: true })
    const falta = faltaParaDevolver(f.capturas)
    if (falta) return falla(409, falta)
    const l = resumenPorParte(f.capturas), mal = l.find((x) => !tieneParte(rec, x.parte))
    if (mal) return noTiene(mal.parte)
    await poner(c, p, usuario.id, devolver(f.capturas))
    return l
  })
}

// huella: la del contenido que el auditor tenía en pantalla. Si el recurso cambió entretanto, no se aprueba a ciegas.
// parte: aprueba solo esa. El recurso queda aprobado cuando no le falta ninguna; sin parte, se aprueban todas de una vez.
// Si él mismo corrigió textos, aprobar el recurso completo también los publica (el mismo «Aprobar y publicar» del diseñador; la voz se rehace solo si cambió la indicación).
export async function aprobarRecurso(usuario, propietarioId, proyectoId, recursoId, nivel, huella, parte = null) {
  const { recursos, aud } = await cargar(propietarioId, proyectoId)
  const a = aud && aud.porRecurso.get(recursoId), no = alcance(a, nivel)
  if (no) return no
  if (!a.listo) return falla(409, 'El diseñador está trabajando en este recurso: ' + a.motivo + '.')
  if (a.huella !== huella) return falla(409, 'El recurso cambió desde que lo abrió: revíselo de nuevo antes de aprobarlo.', { cambio: true })
  const rec = recursos.find((x) => x.id === recursoId), partes = partesDe(rec), p = [propietarioId, String(proyectoId)]
  if (parte && !partes.includes(parte)) return falla(400, 'Este recurso no tiene ' + (parte === 'recurso' ? 'esa parte' : PARTES[parte].toLowerCase()) + '.')
  if (parte && !aud.conPartes) return falla(503, SIN_ACTIVAR)
  const enTema = (trabajo) => conTema(p, rec.unidad, a.tema, nivel, trabajo)
  const faltan = parte ? partes.filter((x) => x !== parte && a.partes[x] !== 'aprobada') : []
  if (faltan.length) return aprobarParte(usuario, p, recursoId, nivel, a, parte, partes, enTema)
  let final = a.huella
  if (a.editado) {
    const sigue = await enTema(() => bien())
    if (sigue.codigo !== 200) return sigue
    const r = await lanzarPublicar({ usuario: comoDueno(propietarioId), proyectoId: p[1], recursoId, regenerarVoz: true })
    if (r.codigo !== 202) return r
    // Al publicar, las imágenes pueden pasar a la carpeta del curso (cambia su dirección): se aprueba el contenido como quedó, salvo que alguien lo haya editado en ese momento.
    const h = (await sinUsuario(Q.audHuella, [...p, recursoId])).rows[0]
    if (h && !h.cambios) final = h.huella
  }
  const fin = await enTema(async (c) => {
    await c.query(Q.audRecursoGuardar, [...p, recursoId, 'aprobado', final])
    if (aud.conPartes) await c.query(Q.audPartesAprobar, [...p, recursoId, partes, final])
    await cerrarCapturas(c, [...p, recursoId, nivel], usuario.id, partes)
    return bien({ estado: 'aprobado', publicado: a.editado })
  })
  if (fin.codigo === 200) await trazar(propietarioId, proyectoId, 'auditoria_aprobado', usuario.id, { nivel, recursoId, ...(a.editado ? { datos: { publicado: true } } : {}) })
  return fin
}

// Una parte, con otras por revisar. Sus textos corregidos se publican al aprobar la última.
async function aprobarParte(usuario, p, recursoId, nivel, a, parte, partes, enTema) {
  const r = await enTema(async (c) => {
    if (!(await c.query(Q.audPartesAprobar, [...p, recursoId, [parte], a.huella])).rowCount) return falla(409, 'El recurso cambió desde que lo abrió: revíselo de nuevo antes de aprobarlo.', { cambio: true })
    await cerrarCapturas(c, [...p, recursoId, nivel], usuario.id, [parte])
    const ok = await aprobadasDe([...p, recursoId], c), faltan = partes.filter((x) => !ok.has(x))
    // Otra persona aprobó el resto en este momento: ya está completo.
    if (!faltan.length && !a.editado) { await c.query(Q.audRecursoGuardar, [...p, recursoId, 'aprobado', a.huella]); return bien({ estado: 'aprobado', publicado: false }) }
    // Si ya no queda nada pedido, el recurso vuelve a estar por revisar (lo que falta).
    const fila = (await c.query(Q.audRecursoBloquear, [...p, recursoId])).rows[0]
    if (fila && (fila.estado === 'aprobado' || abiertas((await c.query(Q.audPasos, [...p, recursoId, nivel])).rows, fila.pedida_en, ok).length)) return bien({ estado: fila.estado, parte, faltan })
    if (fila) await c.query(Q.audRecursoQuitar, [...p, recursoId])
    return bien({ estado: 'sin_revisar', parte, faltan })
  })
  if (r.codigo === 200) await trazar(...p, r.cuerpo.parte ? 'auditoria_parte' : 'auditoria_aprobado', usuario.id, { nivel, recursoId, ...(r.cuerpo.parte ? { datos: { partes: [parte] } } : {}) })
  return r
}

// ---- auditor de calidad: cuando aprobó todos los recursos de una unidad, aprueba la unidad; con todas, el curso.
const porLlegar = (u) => u.temas.filter((t) => !t.estado || t.estado === 'con_auditor').map((t) => t.tema)
export async function aprobarUnidad(usuario, propietarioId, proyectoId, unidad) {
  const { aud } = await cargar(propietarioId, proyectoId)
  const u = aud && aud.unidades.find((x) => x.unidad === unidad && x.temas.some((t) => t.estado && t.estado !== 'con_auditor'))
  if (!u) return falla(404, 'Esa unidad no se le ha enviado.')
  if (u.aprobada) return falla(409, 'Esta unidad ya está aprobada.')
  const faltan = porLlegar(u)
  if (faltan.length) return falla(409, 'Para aprobar la Unidad ' + unidad + ' todavía ' + (faltan.length === 1 ? 'falta que le envíen ' : 'faltan que le envíen ') + listaTemas(faltan) + '.')
  if (!u.temas.every(completo)) return falla(409, 'Para aprobar la unidad, apruebe primero todos sus recursos (' + u.temas.reduce((s, t) => s + t.aprobados, 0) + ' de ' + u.total + ').')
  const van = (await sinUsuario(Q.audUnidadAprobar, [propietarioId, String(proyectoId), unidad, usuario.id])).rows.map((x) => x.tema).sort((x, y) => x - y)
  if (!van.length) return falla(409, 'Esta unidad ya está aprobada.')
  await trazar(propietarioId, proyectoId, 'unidad_calidad', usuario.id, { nivel: 2, unidad, temas: van })
  for (const para of ['disenador', 'auditor']) await avisar(para, para === 'auditor' ? 1 : 2, usuario, propietarioId, proyectoId, unidad, 'unidad_aprobada')
  return bien()
}
const documentosDe = (p) => { const l = ((p.datos && p.datos.syllabus) || {}).documentos; return (Array.isArray(l) ? l : []).filter((d) => d && Number.isInteger(Number(d.unidad))) }
// Las unidades del curso que aún no están aprobadas (o cambiaron después): las del documento del curso y las que tengan recursos.
const unidadesPorAprobar = (aud, docs) => [...new Set([...docs.map((d) => Number(d.unidad)), ...aud.unidades.map((u) => u.unidad)])].sort((a, b) => a - b)
  .filter((n) => { const u = aud.unidades.find((x) => x.unidad === n); return !u || !u.aprobada || !u.temas.every(completo) })
// La formación del curso para los auditores: { …fila, formacion: 'especializacion' | … | null } en vez de las columnas de Q con que se averigua. `agrupacion` solo va si el curso es por módulos.
const conFormacion = ({ info_nivel: nivel, info_nivel_formacion: otro, formacion_variantes: variantes, agrupacion, ...f }) => ({ ...f, ...(agrupacion ? { agrupacion } : {}), formacion: formacionDeCurso({ info: { nivel, nivel_de_formacion: otro } }) || variantes || null })
const leerCurso = async (usuario, propietarioId, proyectoId) => (await leerProyectos(usuario, Q.disenoCursoDatos, [propietarioId, String(proyectoId)]))[0]
export async function aprobarCurso(usuario, propietarioId, proyectoId) {
  const p = await leerCurso(usuario, propietarioId, proyectoId)
  const { aud } = await cargar(propietarioId, proyectoId)
  if (!p || !aud) return falla(404, 'No encontrado')
  if (aud.curso) return falla(409, 'Este curso ya está aprobado.')
  const faltan = unidadesPorAprobar(aud, documentosDe(p))
  if (faltan.length) return falla(409, 'Para aprobar el curso, apruebe primero todas sus unidades. ' + (faltan.length === 1 ? 'Falta la Unidad ' : 'Faltan las unidades ') + faltan.join(', ') + '.')
  if (!(await sinUsuario(Q.audCursoAprobar, [propietarioId, String(proyectoId), usuario.id])).rowCount) return falla(409, 'Este curso ya está aprobado.')
  await trazar(propietarioId, proyectoId, 'curso_aprobado', usuario.id, { nivel: 2 })
  for (const para of ['disenador', 'auditor']) await avisar(para, para === 'auditor' ? 1 : 2, usuario, propietarioId, proyectoId, null, 'curso_aprobado')
  return bien()
}

// Lo que recibe cada auditor: solo los temas que le enviaron, con el enlace al guion (lo compara al lado, solo lectura), sin los demás de Drive y sin la conversación del otro auditor.
// El pedagógico recibe además la carpeta del curso; el de calidad no. auditoria.sinEnviar: correcciones que marcó en las capturas y todavía no manda a diseño.
const CAMPOS = ['id', 'unidad', 'tema', 'codigo', 'formato', 'titulo', 'generador', 'estado', 'plantilla', 'conContenido', 'tieneActividad', 'actividadPlantilla', 'tieneBibliografia', 'entregable', 'actividadVideo', 'actividadEntregable', 'actualizadoEn', 'enlaceGuion', 'publicando', 'publicandoSinRespuesta', 'imagenUrl', 'video']
// Última actualización de un tema: la publicación más reciente de sus recursos (sin aprobar otra vez, cuándo cambió).
const ultimaDe = (recursos) => recursos.map((r) => r.aprobadoEn || r.actualizadoEn).filter(Boolean).reduce((a, b) => (!a || new Date(b) > new Date(a) ? b : a), null)
export async function cursoParaAuditor(usuario, propietarioId, proyectoId, nivel) {
  const p = await leerCurso(usuario, propietarioId, proyectoId)
  if (!p) return falla(404, 'No encontrado')
  const [{ recursos, aud }, [f], marcadas] = await Promise.all([cargar(propietarioId, proyectoId), leerProyectos(usuario, Q.audFormacion, [propietarioId, String(proyectoId)]),
    sinUsuario(Q.capSinEnviar, [propietarioId, String(proyectoId), nivel]).then((x) => new Map(x.rows.map((y) => [y.id, y.n])), (e) => { if (sinMigrar(e)) return new Map(); throw e })])
  const docs = documentosDe(p)
  const nombre = (n) => (docs.find((d) => Number(d.unidad) === n) || {}).nombre || ''
  const visible = (t) => Boolean(t.estado) && nivelDe(t.estado) >= nivel
  const carpeta = nivel === 1 && /^https:\/\//.test((p.datos && p.datos.carpetaUrl) || '') ? { carpeta: p.datos.carpetaUrl } : {}
  const unidades = ((aud && aud.unidades) || []).map((u) => ({ ...u, nombre: nombre(u.unidad), chat: u.chat[nivel], temas: u.temas.filter(visible), porLlegar: nivel === 2 ? porLlegar(u) : u.temas.filter((t) => !t.estado).map((t) => t.tema) })).filter((u) => u.temas.length)
  return { codigo: 200, cuerpo: { propietario_id: p.propietario_id, id: p.id, curso: p.curso, programa: p.programa, docente: p.docente, ...conFormacion(f || {}), ...carpeta, aprobado: (aud && aud.curso) || null, generales: (aud && aud.generales) || [],
    unidadesPorAprobar: aud ? unidadesPorAprobar(aud, docs) : [],
    unidades: unidades.map((u) => ({ ...u, temas: u.temas.map((t) => ({ ...t, actualizado: ultimaDe(recursos.filter((r) => r.unidad === u.unidad && (aud.porRecurso.get(r.id) || {}).tema === t.tema)) })),
      recursos: recursos.filter((r) => { const a = r.unidad === u.unidad && aud.porRecurso.get(r.id); return a && u.temas.some((t) => t.tema === a.tema) })
        .map((r) => { const a = aud.porRecurso.get(r.id); return { ...Object.fromEntries(CAMPOS.map((k) => [k, r[k]])), auditoria: { ...a, mensajes: a.mensajes.filter((m) => m.nivel === nivel), ronda: a.nivel === nivel ? a.ronda : [], sinEnviar: (a.nivel === nivel && marcadas.get(r.id)) || 0 } } }) })) } }
}

// ---- coordinación
export async function asignarAuditores(usuario, { propietarioId, proyectoId, auditorIds }) {
  if (!(await estadoDiseno(propietarioId, proyectoId))) return falla(409, 'El curso no fue enviado a diseño.')
  const antes = (await sinUsuario(Q.audActuales, [propietarioId, proyectoId])).rows, ya = antes.map((x) => x.id)
  const activos = new Set((await sinUsuario(Q.audAuditores, [])).rows.map((x) => x.id))
  for (const id of auditorIds) {
    if (!activos.has(id) && !ya.includes(id)) return falla(400, 'La persona elegida no es un auditor activo.')
  }
  await conTransaccion(async (c) => {
    await c.query(Q.audQuitar, [propietarioId, proyectoId, auditorIds])
    await c.query(Q.audAgregar, [propietarioId, proyectoId, auditorIds])
  })
  await notificar({ usuarios: auditorIds.filter((id) => !ya.includes(id)), autorId: usuario.id, para: 'auditor', tipo: 'asignado', propietarioId, proyectoId })
  const quedan = (await sinUsuario(Q.audActuales, [propietarioId, proyectoId])).rows
  for (const [tipo, gente] of [['auditor_quitado', antes.filter((x) => !auditorIds.includes(x.id))], ['auditor_asignado', quedan.filter((x) => !ya.includes(x.id))]])
    for (const x of gente) await trazar(propietarioId, proyectoId, tipo, usuario.id, { nivel: 1, datos: { persona_id: x.id, persona: x.nombre } })
  return bien({ auditores: quedan })
}

// ---- los auditores de calidad se reparten los cursos entre ellos. Se envía solo lo que cambia: si dos personas asignan a la vez, ninguna borra lo de la otra.
export async function asignarCalidad(usuario, { propietarioId, proyectoId, agregar, quitar }) {
  const p = [propietarioId, proyectoId], veto = await vetoAuditor(usuario, propietarioId, proyectoId, 2, true)
  if (veto) return falla(403, veto)
  const gente = new Map((await sinUsuario(Q.audCalidadGente, [])).rows.map((x) => [x.id, x.nombre]))
  if (agregar.some((id) => !gente.has(id))) return falla(400, 'La persona elegida no es un auditor de calidad activo.')
  const antes = new Map((await sinUsuario(Q.audCalidadAsignados, p)).rows.map((x) => [x.id, x.nombre]))
  const { fuera, nuevos } = await conTransaccion(async (c) => ({
    fuera: (await c.query(Q.audCalidadQuitar, [...p, quitar])).rows.map((x) => x.auditor_id),
    nuevos: (await c.query(Q.audCalidadAgregar, [...p, agregar])).rows.map((x) => x.auditor_id)
  }))
  await notificar({ usuarios: nuevos, autorId: usuario.id, para: 'auditor', nivel: 2, tipo: 'asignado', propietarioId, proyectoId })
  for (const [tipo, ids] of [['auditor_quitado', fuera], ['auditor_asignado', nuevos]])
    for (const id of ids) await trazar(propietarioId, proyectoId, tipo, usuario.id, { nivel: 2, datos: { persona_id: id, persona: gente.get(id) || antes.get(id) } })
  return bien({ auditores: (await sinUsuario(Q.audCalidadAsignados, p)).rows.map(({ id, nombre, correo }) => ({ id, nombre, correo })) })
}
// Los cursos de la segunda revisión, con quién se encarga de cada uno. Sin la migración 071 la lista sale igual, sin asignaciones.
async function cursosDeCalidad(usuario) {
  const [todos, dobles, asignados] = await Promise.all([leerProyectos(usuario, Q.audGeneralMias, []), soloPedagogicos(null, null, usuario.id), sinUsuario(Q.audCalidadAsignados, [null, null]).then((r) => r.rows, (e) => { if (sinMigrar(e)) return []; throw e })])
  const ajenos = new Set(dobles.map((x) => claveCurso(x.propietario_id, x.proyecto_id))), cursos = todos.filter((f) => !ajenos.has(claveCurso(f.propietario_id, f.proyecto_id)))
  return cursos.map((f) => ({ ...conFormacion(f), auditores: asignados.filter((x) => x.propietario_id === f.propietario_id && x.proyecto_id === f.proyecto_id).map(({ id, nombre, correo }) => ({ id, nombre, correo })) }))
}

// Cómo va la auditoría de los cursos de un diseñador: Map «dueño/curso» → cuentas (temas con cada auditor, aprobados, correcciones…). Vacío sin la migración.
export async function auditoriaDeDisenador(usuario) {
  try { return new Map((await leerProyectos(usuario, Q.audPorDisenador, [usuario.id])).map(({ propietario_id: p, proyecto_id: c, ...x }) => [p + '/' + c, x])) } catch (e) { if (sinMigrar(e)) return new Map(); throw e }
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
const Motivo = z.object({ motivo: z.string().max(280).transform((v) => v.trim()).optional() }).strict() // lo que cabe en la notificación
const Correccion = z.object({ mensaje: Texto, parte: z.enum(Object.keys(PARTES)).optional() }).strict()
const Enlace = z.string().trim().max(2000).refine((v) => { if (!v) return true; try { return ['http:', 'https:'].includes(new URL(v).protocol) } catch { return false } }).optional()
const Nota = z.object({ texto: Texto, enlace: Enlace }).strict()
const Envio = z.object({ temas: z.array(z.number().int().min(1).max(99)).min(1).max(40).refine((a) => new Set(a).size === a.length), texto: Texto, enlace: Enlace }).strict()

export const rutasAuditoriaUnidades = Router()
rutasAuditoriaUnidades.use(exigirSesion)
// Responde { codigo, cuerpo } y, si salió bien, lo deja en el registro de actividad.
const hacer = (accion, trabajo) => async (req, res, next) => {
  try {
    const r = await trabajo(req)
    if (r.codigo === 200 && accion) await sinUsuario(Q.auditoriaRegistrar, [req.usuario.id, accion, 'curso_diseno', String((req.paramsOk && req.paramsOk.id) || (req.bodyOk && req.bodyOk.proyectoId) || '').slice(0, 80), String(req.ip || '').slice(0, 64)]).catch(() => {})
    res.status(r.codigo).json(r.cuerpo)
  } catch (e) { sinMigrar(e) ? res.status(503).json({ error: SIN_ACTIVAR }) : next(e) }
}

rutasAuditoriaUnidades.get('/asignacion', exigirPermiso('diseno.asignar'), hacer(null, async (req) => {
  const [cursos, auditores] = await Promise.all([leerProyectos(req.usuario, Q.audAsignacion), sinUsuario(Q.audAuditores, [])])
  return { codigo: 200, cuerpo: { cursos, auditores: auditores.rows } }
}))
rutasAuditoriaUnidades.post('/asignar', exigirPermiso('diseno.asignar'),
  validar(z.object({ propietarioId: Uuid, proyectoId: Id, auditorIds: z.array(Uuid).max(10).refine((a) => new Set(a).size === a.length) }).strict(), 'body'),
  hacer('auditoria.asignar', (req) => asignarAuditores(req.usuario, req.bodyOk)))

rutasAuditoriaUnidades.get('/mias', exigirPermiso(PERMISO_AUDITAR), hacer(null, async (req) => ({ codigo: 200, cuerpo: (await leerProyectos(req.usuario, Q.audMias, [req.usuario.id])).map(conFormacion) })))
rutasAuditoriaUnidades.get('/general/mias', exigirPermiso(PERMISO_GENERAL), hacer(null, async (req) => ({ codigo: 200, cuerpo: await cursosDeCalidad(req.usuario) })))
rutasAuditoriaUnidades.get('/general/auditores', exigirPermiso(PERMISO_GENERAL), hacer(null, async (req) => ({ codigo: 200, cuerpo: { yo: req.usuario.id, auditores: (await sinUsuario(Q.audCalidadGente, [])).rows } })))
const Gente = z.array(Uuid).max(30).default([])
rutasAuditoriaUnidades.post('/general/asignar', exigirPermiso(PERMISO_GENERAL),
  validar(z.object({ propietarioId: Uuid, proyectoId: Id, agregar: Gente, quitar: Gente }).strict().refine((x) => x.agregar.length + x.quitar.length > 0 && !x.agregar.some((id) => x.quitar.includes(id))), 'body'),
  hacer('auditoria.asignar_calidad', (req) => asignarCalidad(req.usuario, req.bodyOk)))

// Conversaciones: las mismas rutas para los tres. quien(req) → { dueno, rol, nivel } (nivel null: el diseñador, que escribe en las dos).
function rutasDeConversacion(base, Curso, permiso, quien, nivelChat) {
  const en = (ruta, mas) => [base + ruta, validar(Curso.extend(mas), 'params'), permiso]
  const DeRecurso = { recurso: Recurso }, DeUnidad = { unidad: Unidad }, UnMensaje = { mensaje: Uuid }
  rutasAuditoriaUnidades.post(...en('/recursos/:recurso/comentar', DeRecurso), validar(Mensaje, 'body'),
    hacer('auditoria.comentar', (req) => comentar(req.usuario, quien(req).dueno, req.paramsOk.id, req.paramsOk.recurso, quien(req), req.bodyOk.mensaje)))
  rutasAuditoriaUnidades.patch(...en('/recursos/:recurso/mensajes/:mensaje', { ...DeRecurso, ...UnMensaje }), validar(Mensaje, 'body'),
    hacer('auditoria.mensaje_editar', (req) => editarMensaje(req.usuario, quien(req).dueno, req.paramsOk.id, req.paramsOk.recurso, quien(req).nivel, req.paramsOk.mensaje, req.bodyOk.mensaje)))
  rutasAuditoriaUnidades.delete(...en('/recursos/:recurso/mensajes/:mensaje', { ...DeRecurso, ...UnMensaje }),
    hacer('auditoria.mensaje_eliminar', (req) => eliminarMensaje(req.usuario, quien(req).dueno, req.paramsOk.id, req.paramsOk.recurso, quien(req).nivel, req.paramsOk.mensaje)))
  // Capturas: cada auditor, las suyas; el diseñador, las del que tiene el tema (o ?nivel=).
  const cap = (req) => [quien(req).dueno, req.paramsOk.id, req.paramsOk.recurso, nivelChat(req)]
  rutasAuditoriaUnidades.get(...en('/recursos/:recurso/capturas', DeRecurso), hacer(null, (req) => leerCapturas(cap(req), quien(req).rol)))
  rutasAuditoriaUnidades.put(...en('/recursos/:recurso/capturas', DeRecurso), (req, res, next) => validar(quien(req).rol === 'auditor' ? DelAuditor : DelDisenador, 'body')(req, res, next),
    hacer(null, (req) => guardarCapturas(req.usuario, cap(req), quien(req).rol, req.bodyOk)))
  rutasAuditoriaUnidades.get(...en('/recursos/:recurso/capturas/imagenes/:imagen', { ...DeRecurso, imagen: Uuid }), async (req, res, next) => {
    try {
      const img = await leerImagen(cap(req), quien(req).rol, req.paramsOk.imagen)
      if (!img) return res.status(404).json({ error: 'No encontrado' })
      res.set({ 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff' }).send(img)
    } catch (e) { next(e) }
  })
  rutasAuditoriaUnidades.get(...en('/unidades/:unidad/chat', DeUnidad), hacer(null, (req) => leerChat(quien(req).dueno, req.paramsOk.id, req.paramsOk.unidad, nivelChat(req))))
  rutasAuditoriaUnidades.post(...en('/unidades/:unidad/chat', DeUnidad), validar(Nota, 'body'),
    hacer('auditoria.chat', (req) => escribirChat(req.usuario, quien(req).dueno, req.paramsOk.id, req.paramsOk.unidad, quien(req).rol, nivelChat(req), req.bodyOk)))
  rutasAuditoriaUnidades.patch(...en('/unidades/:unidad/chat/:mensaje', { ...DeUnidad, ...UnMensaje }), validar(Nota, 'body'),
    hacer('auditoria.chat_editar', (req) => editarChat(req.usuario, quien(req).dueno, req.paramsOk.id, req.paramsOk.unidad, quien(req).nivel, req.paramsOk.mensaje, req.bodyOk)))
  rutasAuditoriaUnidades.delete(...en('/unidades/:unidad/chat/:mensaje', { ...DeUnidad, ...UnMensaje }),
    hacer('auditoria.chat_eliminar', (req) => eliminarChat(req.usuario, quien(req).dueno, req.paramsOk.id, req.paramsOk.unidad, quien(req).nivel, req.paramsOk.mensaje)))
}

const Curso = z.object({ propietario: Uuid, id: Id })
for (const [raiz, nivel] of [['/cursos', 1], ['/general', 2]]) {
  const base = raiz + '/:propietario/:id'
  const soloAuditor = async (req, res, next) => {
    try {
      const veto = await vetoAuditor(req.usuario, req.paramsOk.propietario, req.paramsOk.id, nivel)
      if (veto !== SIN_ASIGNAR) return veto ? res.status(403).json({ error: veto }) : next()
      // La pantalla ofrece asignárselo: qué curso es y quién lo tiene (lo mismo que ya ve en la lista).
      const p = [req.paramsOk.propietario, req.paramsOk.id], [curso, gente] = await Promise.all([leerCurso(req.usuario, ...p), sinUsuario(Q.audCalidadAsignados, p)])
      res.status(403).json({ error: veto, sinAsignar: true, yo: req.usuario.id, curso: (curso && curso.curso) || '', auditores: gente.rows.map((x) => x.nombre) })
    } catch (e) { next(e) }
  }
  const delRecurso = [validar(Curso.extend({ recurso: Recurso }), 'params'), soloAuditor], deUnidad = [validar(Curso.extend({ unidad: Unidad }), 'params'), soloAuditor]
  const p = (req) => [req.paramsOk.propietario, req.paramsOk.id]
  rutasAuditoriaUnidades.get(base, validar(Curso, 'params'), soloAuditor, hacer(null, (req) => cursoParaAuditor(req.usuario, ...p(req), nivel)))
  rutasAuditoriaUnidades.post(base + '/recursos/:recurso/aprobar', ...delRecurso, validar(z.object({ huella: z.string().max(64), parte: z.enum(Object.keys(PARTES)).optional() }).strict(), 'body'),
    hacer('auditoria.recurso_aprobar', (req) => aprobarRecurso(req.usuario, ...p(req), req.paramsOk.recurso, nivel, req.bodyOk.huella, req.bodyOk.parte)))
  rutasAuditoriaUnidades.post(base + '/recursos/:recurso/corregir', ...delRecurso, validar(Correccion, 'body'),
    hacer('auditoria.recurso_corregir', (req) => pedirCorreccion(req.usuario, ...p(req), req.paramsOk.recurso, nivel, req.bodyOk.mensaje, req.bodyOk.parte)))
  rutasAuditoriaUnidades.post(base + '/recursos/:recurso/descargado', ...delRecurso, validar(z.object({ partes: z.array(z.enum(Object.keys(PARTES))).min(1).max(3) }).strict(), 'body'),
    hacer('auditoria.recurso_descargar', (req) => descargado(req.usuario, ...p(req), req.paramsOk.recurso, nivel, req.bodyOk.partes)))
  rutasAuditoriaUnidades.post(base + '/unidades/:unidad/descargada', ...deUnidad, validar(z.object({ cuantos: z.number().int().min(1).max(500) }).strict(), 'body'),
    hacer('auditoria.unidad_descargar', (req) => unidadDescargada(req.usuario, ...p(req), req.paramsOk.unidad, nivel, req.bodyOk.cuantos)))
  rutasAuditoriaUnidades.post(base + '/recursos/:recurso/capturas/imagenes', ...delRecurso, validar(Imagen, 'body'), hacer(null, (req) => subirImagen(req.usuario, [...p(req), req.paramsOk.recurso, nivel], req.bodyOk.src)))
  rutasAuditoriaUnidades.post(base + '/recursos/:recurso/capturas/enviar', ...delRecurso, validar(z.object({ version: z.number().int().min(0) }).strict(), 'body'),
    hacer('auditoria.capturas_enviar', (req) => enviarCapturas(req.usuario, ...p(req), req.paramsOk.recurso, nivel, req.bodyOk.version)))
  if (nivel === 1) {
    rutasAuditoriaUnidades.post(base + '/unidades/:unidad/enviar', ...deUnidad, validar(Envio, 'body'),
      hacer('auditoria.temas_al_general', (req) => enviarAlGeneral(req.usuario, ...p(req), req.paramsOk.unidad, req.bodyOk.temas, req.bodyOk)))
    rutasAuditoriaUnidades.post(base + '/devolver', validar(Curso, 'params'), soloAuditor, validar(Motivo, 'body'), hacer('auditoria.curso_devolver', (req) => devolverCurso(req.usuario, ...p(req), req.bodyOk.motivo)))
  } else {
    rutasAuditoriaUnidades.post(base + '/unidades/:unidad/aprobar', ...deUnidad, hacer('auditoria.unidad_aprobar', (req) => aprobarUnidad(req.usuario, ...p(req), req.paramsOk.unidad)))
    rutasAuditoriaUnidades.post(base + '/aprobar', validar(Curso, 'params'), soloAuditor, hacer('auditoria.curso_aprobar', (req) => aprobarCurso(req.usuario, ...p(req))))
  }
  rutasDeConversacion(base, Curso, soloAuditor, (req) => ({ dueno: req.paramsOk.propietario, rol: 'auditor', nivel }), () => nivel)
}

// Del diseñador: `propietario` va en la dirección (?propietario=), como en el resto del pipeline.
const escribe = pipelineCurso('proyectos.crear')
rutasAuditoriaUnidades.post('/proyectos/:id/unidades/:unidad/enviar', validar(z.object({ id: Id, unidad: Unidad }), 'params'), validar(Envio, 'body'), escribe,
  hacer('auditoria.temas_enviar', (req) => enviarTemas(req.usuario, req.pipe.propietarioId, req.paramsOk.id, req.paramsOk.unidad, req.bodyOk.temas, req.bodyOk)))
rutasAuditoriaUnidades.post('/proyectos/:id/recursos/:recurso/corregida', validar(z.object({ id: Id, recurso: Recurso }), 'params'), validar(Mensaje, 'body'), escribe,
  hacer('auditoria.recurso_corregida', (req) => marcarCorregida(req.usuario, req.pipe.propietarioId, req.paramsOk.id, req.paramsOk.recurso, req.bodyOk.mensaje)))
rutasDeConversacion('/proyectos/:id', z.object({ id: Id }), escribe, (req) => ({ dueno: req.pipe.propietarioId, rol: 'disenador', nivel: null }), (req) => (req.query.nivel === '2' ? 2 : 1))
