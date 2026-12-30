// Auditoría de los videos (migraciones 077 y 078): el borrador de un video con revisión previa pasa por el auditor pedagógico (nivel 1) y después por el de calidad (nivel 2).
// Sin las dos aprobaciones no se genera, ni siquiera la administración (lo comprueba POST …/aprobar en rutas.js con `aprobado`).
//   enviar → con_auditor(1) → aprobado por él → voz → con_auditor(2) → aprobado. Cualquiera de los dos puede devolverlo (correccion); corregido, vuelve a quien lo devolvió.
// «voz»: el servicio graba la voz con su música, para que calidad la oiga; al terminar pasa solo a calidad (vozTerminada). Corregido lo de calidad, se graba solo lo que cambió. Si
// no se puede grabar (voz_error) lo tiene quien hace el video, que la vuelve a pedir con «enviar». El video se arma después con esa misma voz.
// Mientras no esté en corrección, el servicio de videos tiene el borrador bloqueado: quien lo hizo lo ve, pero no lo cambia. Los auditores lo ven con un enlace de solo ver.
// API bajo /api/videos:
//   Auditores: GET /auditoria/:nivel/mias · GET /auditoria/:nivel/:t · POST …/notas · PATCH y DELETE …/notas/:nota · POST …/corregir · POST …/aprobar · GET y PUT …/capturas · POST y GET …/capturas/imagenes
//   Quien hace videos: GET /proyectos/:id/trabajos/:t/auditoria · POST …/enviar · PATCH …/notas/:nota · GET y PUT …/capturas · GET …/capturas/imagenes/:imagen (?nivel=)
import crypto from 'node:crypto'
import { z } from 'zod'
import { conTransaccion, sinUsuario } from '../db.js'
import { Q } from '../consultas.js'
import { exigirSesion } from '../seguridad.js'
import { leerProyectos } from '../asignar-diseno.js'
import { SIN_ASIGNAR, personas, vetoAuditor } from '../auditoria-unidades.js'
import { claveCurso, soloPedagogicos } from '../auditoria-dobles.js'
import { DelAuditor, DelDisenador, Imagen, bloquear, guardarCapturas, leerCapturas, leerImagen, poner, subirImagen } from '../auditoria-capturas.js'
import { notificar } from '../notificaciones.js'
import { sinMigrar, trazar } from '../trazabilidad/registro.js'
import { cuantos, devolver } from '../../../plataforma-react/src/lib/revision-visual.js'
import { llamar, urlRevision } from './servicio.js'

const falla = (codigo, error, mas = {}) => ({ codigo, cuerpo: { error, ...mas } })
const bien = (mas = {}) => ({ codigo: 200, cuerpo: { ok: true, ...mas } })
const SIN_ACTIVAR = 'La auditoría de videos todavía no está activa: falta actualizar la base de datos.'
const NO_ESTA = 'Ese video no está en auditoría.'
const OTRO_TURNO = 'Este video ya no está en sus manos: aquí solo puede consultarlo.'
const QUIEN = { 1: 'el auditor pedagógico', 2: 'el auditor de calidad' }

// El enlace con que un auditor ve el borrador en el servicio: sale de la llave de edición, que nunca se le entrega (la misma regla de token_ver en el servicio).
export const tokenVer = (token) => 'ver' + crypto.createHash('sha256').update('ver:' + token).digest('hex').slice(0, 32)
export const urlVer = (trabajoId, token) => (trabajoId && token ? urlRevision(trabajoId, tokenVer(token)) : '')

// ---- lectura
const con = (c) => (c ? (q, p) => c.query(q, p) : sinUsuario)
const leerVideo = async (id, c = null) => (await con(c)(Q.vaudVideo, [id])).rows[0] || null
const enRevision = (v) => Boolean(v && v.estado === 'en_revision' && v.trabajo && v.token)
const leerNotas = async (id, c = null) => (await con(c)(Q.vaudNotas, [id])).rows
const cuentan = (l, ...estados) => l.filter((x) => estados.includes(x.estado)).length
// Lo que ve quien corrige: nada de lo que el auditor todavía no ha enviado (la regla de paraDiseno en las capturas).
export const notasParaDiseno = (notas) => notas.filter((x) => x.estado !== 'nuevo').map((x) => (x.estado === 'reabierto' ? { ...x, estado: 'hecho', hilo: x.hilo.slice(0, -1) } : x))
const aprobaciones = (v) => [1, 2].filter((k) => v['aprobado' + k + '_en']).map((k) => ({ nivel: k, por: v['aprobado' + k], en: v['aprobado' + k + '_en'] }))

// En qué va la auditoría de los videos de un curso: Map pedido → { estado, nivel, enviadoEn, aprobaciones, pendientes }. Vacío sin la migración.
export async function auditoriasDelCurso(propietarioId, proyectoId) {
  try {
    const { rows } = await sinUsuario(Q.vaudCurso, [propietarioId, proyectoId])
    return new Map(rows.map((x) => [x.id, { estado: x.aud, nivel: x.nivel, enviadoEn: x.enviado_en, aprobaciones: aprobaciones(x), vozError: x.voz_error || '' }]))
  } catch (e) { if (sinMigrar(e)) return new Map(); throw e }
}
// ¿Tiene las dos aprobaciones ese borrador? Sin la migración no las tiene: nada se genera sin ellas.
export async function aprobado(id) {
  try { const v = await leerVideo(id); return enRevision(v) && v.aud === 'aprobado' && Boolean(v.aprobado1_en && v.aprobado2_en) } catch (e) { if (sinMigrar(e)) return false; throw e }
}

// ---- capturas: las mismas de los recursos (auditoria-capturas.js), guardadas con «video:<pedido>» en lugar del recurso
const PREFIJO = 'video:'
const claveCap = (v, nivel) => [v.propietario_id, v.proyecto_id, PREFIJO + v.id, nivel]
const pedidoDe = (p) => p[2].slice(PREFIJO.length)
const CAPTURAS = {
  de: async (p, c) => { const v = await leerVideo(pedidoDe(p), c); return enRevision(v) && v.aud ? { nivel: v.nivel, aud: v.aud } : null },
  bloquear: (c, p) => c.query(Q.vaudBloquear, [pedidoDe(p)]),
  estado: async (c, p, t) => t.aud,
  tieneDiseno: (estado) => estado === 'correccion',
  cerrado: (t) => ['aprobado', 'voz'].includes(t.aud), // ya aprobado, o mientras se graba la voz, no las cambia nadie
  noEsta: NO_ESTA,
  yaPaso: OTRO_TURNO
}
const capturasDe = async (v, nivel, c) => (await c.query(Q.capLeer, claveCap(v, nivel))).rows[0]

// ---- avisos y registro
const avisar = async (para, nivel, usuario, v, tipo, texto = '') => notificar({
  usuarios: para === 'auditor' ? await personas('auditor', nivel, v.propietario_id, v.proyecto_id, null, true) : [v.pedido_por],
  autorId: usuario.id, para, nivel, tipo, propietarioId: v.propietario_id, proyectoId: v.proyecto_id, unidad: v.unidad, recursoId: PREFIJO + v.id, codigo: v.codigo, texto
})
const registrar = (usuario, v, tipo, nivel, datos = {}) => trazar(v.propietario_id, v.proyecto_id, tipo, usuario.id, { nivel, recursoId: v.recurso_id, codigo: v.codigo, datos })

// Bloquea el pedido, vuelve a leerlo y hace `trabajo` con él: así dos personas no lo mueven a la vez.
const conVideo = (id, trabajo) => conTransaccion(async (c) => {
  await c.query(Q.vaudBloquear, [id])
  const v = await leerVideo(id, c)
  return enRevision(v) ? trabajo(c, v) : falla(409, 'Ese video no está esperando revisión.')
})
// En el servicio: con bloqueado, el borrador se ve pero no se cambia ni se aprueba (y su plazo vuelve a empezar). Va dentro de la operación: si el servicio dice que no, aquí tampoco cambia nada.
async function candado(v, bloqueado) {
  try {
    await llamar('POST', '/revision/' + encodeURIComponent(v.trabajo) + '/' + encodeURIComponent(v.token) + '/bloquear', undefined, { tiempoMs: 15000, json: { bloqueado } })
    return null
  } catch (e) { if (!e || !e.status) throw e; return falla(e.status, e.message) }
}

// Pide la voz del borrador (que queda bloqueado) y lo deja en «voz». vuelve: calidad ya lo había revisado. Devuelve lo que falló, o null.
async function pedirVoz(c, v, usuario, vuelve) {
  try {
    const { version } = await llamar('POST', '/revision/' + encodeURIComponent(v.trabajo) + '/' + encodeURIComponent(v.token) + '/voz', undefined, { tiempoMs: 15000, json: {} })
    await c.query(Q.vaudVoz, [v.id, String(version), vuelve, usuario.id])
    return null
  } catch (e) { if (!e || !e.status) throw e; return falla(e.status, e.message) }
}
// El servicio dice cómo va la voz de un pedido (rutas.js lo consulta): { estado: grabando | lista | error, version, error }. Al estar lista le llega a calidad.
export async function vozTerminada(id, voz) {
  if (!['lista', 'error'].includes(voz.estado)) return
  try {
    const espera = (v) => v && v.aud === 'voz' && !v.voz_error && v.voz_version === voz.version
    if (!espera(await leerVideo(id))) return
    let v = null
    await conVideo(id, async (c, x) => {
      if (!espera(x)) return bien()
      v = x
      await (voz.estado === 'lista' ? c.query(Q.vaudEstado, [id, 'con_auditor']) : c.query(Q.vaudVozFallo, [id, String(voz.error || 'No se pudo grabar la voz.').slice(0, 600)]))
      return bien()
    })
    if (!v) return
    if (voz.estado === 'lista') await avisar('auditor', 2, { id: v.voz_por }, v, v.voz_vuelve ? 'video_corregido' : 'video_enviado')
    else await avisar('disenador', 2, { id: null }, v, 'video_sin_voz', String(voz.error || ''))
  } catch (e) { if (!sinMigrar(e)) throw e }
}

// ---- quien hace los videos
// Lo manda a auditoría: la primera vez, al pedagógico; corregido, a quien lo devolvió (a calidad, con la voz de lo que cambió). Si la voz falló, la vuelve a pedir.
export async function enviar(usuario, id) {
  let v, nivel = 1, vuelve = false
  const r = await conVideo(id, async (c, x) => {
    v = x
    if (v.aud === 'con_auditor') return falla(409, 'Este video ya está con ' + QUIEN[v.nivel] + '.')
    if (v.aud === 'aprobado') return falla(409, 'Este video ya tiene las dos aprobaciones: puede generarlo.')
    if (!v.en_diseno) return falla(409, 'El curso no se ha enviado a diseño: sin eso no tiene auditores.')
    if (v.aud === 'voz') {
      if (!v.voz_error) return falla(409, 'Se está grabando la voz de este video. Al terminar le llega solo al auditor de calidad.')
      return (await pedirVoz(c, v, usuario, v.voz_vuelve)) || bien({ estado: 'voz', nivel: 2, otraVez: true })
    }
    vuelve = v.aud === 'correccion'
    if (vuelve) {
      nivel = v.nivel
      const cap = await capturasDe(v, nivel, c)
      const faltan = cuentan((await leerNotas(id, c)).filter((y) => y.nivel === nivel), 'pendiente') + (cap ? cuantos(cap.capturas, 'pendiente') : 0)
      if (faltan) return falla(409, faltan === 1 ? 'Falta 1 corrección por marcar como hecha.' : 'Faltan ' + faltan + ' correcciones por marcar como hechas.')
    } else if (!(await personas('auditor', 1, v.propietario_id, v.proyecto_id, null)).length) return falla(409, 'El curso no tiene auditor pedagógico: pida a coordinación que lo asigne.')
    const no = vuelve && nivel === 2 ? await pedirVoz(c, v, usuario, true) : await candado(v, true)
    if (no) return no
    if (vuelve && nivel === 2) return bien({ estado: 'voz', nivel })
    if (vuelve) await c.query(Q.vaudEstado, [id, 'con_auditor'])
    else { // si había algo de un borrador anterior, empieza de cero
      await c.query(Q.vaudQuitar, [id])
      await c.query(Q.vaudQuitarCapturas, claveCap(v, 1).slice(0, 3))
      await c.query(Q.vaudCrear, [id, v.propietario_id, v.proyecto_id, v.token, usuario.id])
    }
    return bien({ estado: 'con_auditor', nivel })
  })
  if (r.codigo !== 200 || r.cuerpo.otraVez) return r
  await registrar(usuario, v, vuelve ? 'video_corregido' : 'video_a_auditoria', nivel)
  if (r.cuerpo.estado !== 'voz') await avisar('auditor', nivel, usuario, v, vuelve ? 'video_corregido' : 'video_enviado') // a calidad se le avisa con la voz lista
  return r
}
export async function detalleDiseno(v) {
  if (!enRevision(v) || !v.aud) return { codigo: 200, cuerpo: { estado: null, notas: [] } }
  return { codigo: 200, cuerpo: { estado: v.aud, nivel: v.nivel, enviadoEn: v.enviado_en, aprobaciones: aprobaciones(v), vozError: v.voz_error || '', notas: notasParaDiseno(await leerNotas(v.id)) } }
}
const ahora = () => new Date().toISOString()
export const atenderNota = (id, nota, { estado, respuesta }) => conVideo(id, async (c, v) => {
  if (v.aud !== 'correccion') return falla(409, 'Estas correcciones ya no las tiene usted: las está revisando el auditor.')
  const x = (await leerNotas(id, c)).find((y) => y.id === nota && y.nivel === v.nivel)
  if (!x || !['pendiente', 'hecho'].includes(x.estado)) return falla(404, 'Esa corrección ya no está pendiente.')
  await c.query(Q.vaudNotaCambiar, [nota, x.texto, estado, JSON.stringify(respuesta ? [...x.hilo, { autor: 'Diseñador', texto: respuesta, en: ahora() }] : x.hilo)])
  return bien()
})

// ---- auditores
export async function misVideos(usuario, nivel) {
  const filas = nivel === 1 ? await leerProyectos(usuario, Q.vaudMios, [usuario.id]) : await leerProyectos(usuario, Q.vaudCalidad)
  const ajenos = new Set(nivel === 1 ? [] : (await soloPedagogicos(null, null, usuario.id)).map((x) => claveCurso(x.propietario_id, x.proyecto_id)))
  return filas.filter((f) => !ajenos.has(claveCurso(f.propietario_id, f.proyecto_id)))
    .map((f) => ({ ...f, mio: nivel === 1 || f.auditores.some((x) => x.id === usuario.id), turno: f.estado === 'con_auditor' && f.nivel === nivel }))
}
// → { v } o { no }. El pedagógico sigue viendo lo que ya aprobó; el de calidad, solo lo que le llegó.
async function delAuditor(usuario, id, nivel) {
  const v = await leerVideo(id)
  if (!enRevision(v) || !v.aud || v.nivel < nivel || (nivel === 2 && v.aud === 'voz' && !v.voz_vuelve)) return { no: falla(404, NO_ESTA) }
  const veto = await vetoAuditor(usuario, v.propietario_id, v.proyecto_id, nivel)
  return veto ? { no: falla(403, veto, veto === SIN_ASIGNAR ? { sinAsignar: true } : {}) } : { v }
}
export async function detalleAuditor(usuario, v, nivel) {
  const curso = (await leerProyectos(usuario, Q.disenoCursoDatos, [v.propietario_id, v.proyecto_id]))[0] || {}
  return { codigo: 200, cuerpo: {
    id: v.id, propietario_id: v.propietario_id, proyecto_id: v.proyecto_id, curso: curso.curso || '', programa: curso.programa || '', codigo: v.codigo, titulo: v.titulo, formato: v.formato,
    estado: v.aud, nivel: v.nivel, turno: v.aud === 'con_auditor' && v.nivel === nivel, enviadoEn: v.enviado_en, aprobaciones: aprobaciones(v), url: urlVer(v.trabajo, v.token), guion: v.guion || '',
    notas: (await leerNotas(v.id)).filter((x) => x.nivel === nivel)
  } }
}
const conTurno = (id, nivel, trabajo) => conVideo(id, async (c, v) => (v.aud === 'con_auditor' && v.nivel === nivel ? trabajo(c, v) : falla(409, OTRO_TURNO)))
const MAX_NOTAS = 200
export const crearNota = (usuario, id, nivel, { n = null, i = null, titulo = '', texto }) => conTurno(id, nivel, async (c) => {
  if ((await leerNotas(id, c)).length >= MAX_NOTAS) return falla(409, 'Este video ya tiene muchas notas.')
  return bien({ nota: (await c.query(Q.vaudNotaCrear, [id, nivel, n, i, titulo, texto, usuario.id])).rows[0] })
})
// El texto se cambia mientras no se envía. Lo ya corregido se da por bueno (cerrado), se devuelve con el motivo (reabierto) o vuelve a quedar por revisar (hecho).
export const cambiarNota = (id, nivel, nota, { texto, estado, motivo }) => conTurno(id, nivel, async (c) => {
  const x = (await leerNotas(id, c)).find((y) => y.id === nota && y.nivel === nivel)
  if (!x) return falla(404, 'Esa nota ya no está.')
  if (x.estado === 'nuevo') {
    if (!texto || estado) return falla(409, 'Esa nota todavía no se ha enviado.')
    await c.query(Q.vaudNotaCambiar, [nota, texto, 'nuevo', JSON.stringify(x.hilo)])
    return bien()
  }
  if (!estado) return falla(409, 'Esa nota ya se envió: no se puede cambiar.')
  if (estado === 'reabierto' && !motivo) return falla(400, 'Escriba qué falta por corregir.')
  const base = x.estado === 'reabierto' ? x.hilo.slice(0, -1) : x.hilo // lo que escribió al devolverla y no alcanzó a enviar
  await c.query(Q.vaudNotaCambiar, [nota, x.texto, estado, JSON.stringify(estado === 'reabierto' ? [...base, { autor: 'Auditor', texto: motivo, en: ahora() }] : base)])
  return bien()
})
export const borrarNota = (id, nivel, nota) => conTurno(id, nivel, async (c) => ((await c.query(Q.vaudNotaBorrar, [nota, id, nivel])).rowCount ? bien() : falla(409, 'Una nota que ya se envió no se puede eliminar.')))

// Devuelve el video a quien lo pidió, con todas sus notas y capturas juntas y un solo aviso.
export async function pedirCorreccion(usuario, id, nivel) {
  let v, cuantas = 0, texto = ''
  const r = await conTurno(id, nivel, async (c, x) => {
    v = x
    const p = claveCap(v, nivel), notas = (await leerNotas(id, c)).filter((y) => y.nivel === nivel), cap = await capturasDe(v, nivel, c), capturas = cap ? cap.capturas : []
    const sola = capturas.findIndex((y) => !y.comentarios.length)
    if (sola >= 0) return falla(409, 'La captura ' + (sola + 1) + ' no tiene comentarios: diga qué hay que cambiar o quítela.')
    const porRevisar = cuentan(notas, 'hecho', 'pendiente') + cuantos(capturas, 'hecho', 'pendiente')
    if (porRevisar) return falla(409, porRevisar === 1 ? 'Falta revisar 1 corrección que ya hicieron.' : 'Falta revisar ' + porRevisar + ' correcciones que ya hicieron.')
    const van = notas.filter((y) => ['nuevo', 'reabierto'].includes(y.estado))
    cuantas = van.length + cuantos(capturas, 'nuevo', 'reabierto')
    if (!cuantas) return falla(409, 'Agregue al menos una nota o una captura con lo que hay que corregir.')
    texto = van.map((y) => (y.estado === 'reabierto' ? y.hilo[y.hilo.length - 1].texto : y.texto)).join(' · ') || 'Marcado en las capturas.'
    await c.query(Q.vaudNotasEnviar, [id, nivel])
    if (cap) { await bloquear(c, p); await poner(c, p, usuario.id, devolver(capturas)) }
    await c.query(Q.vaudEstado, [id, 'correccion'])
    const no = await candado(v, false)
    if (no) throw Object.assign(new Error('servicio'), { respuesta: no }) // deshace lo anterior
    return bien({ estado: 'correccion' })
  }).catch((e) => { if (e && e.respuesta) return e.respuesta; throw e })
  if (r.codigo !== 200) return r
  await registrar(usuario, v, 'video_correccion', nivel, { cuantas })
  await avisar('disenador', nivel, usuario, v, 'video_correccion', texto)
  return r
}
export async function aprobar(usuario, id, nivel) {
  let v
  const r = await conTurno(id, nivel, async (c, x) => {
    v = x
    const p = claveCap(v, nivel), notas = (await leerNotas(id, c)).filter((y) => y.nivel === nivel), cap = await capturasDe(v, nivel, c)
    const sinEnviar = cuentan(notas, 'nuevo', 'reabierto') + (cap ? cuantos(cap.capturas, 'nuevo', 'reabierto') : 0)
    if (sinEnviar) return falla(409, (sinEnviar === 1 ? 'Tiene 1 corrección sin enviar: envíela o quítela' : 'Tiene ' + sinEnviar + ' correcciones sin enviar: envíelas o quítelas') + ' antes de aprobar.')
    const no = nivel === 1 ? await pedirVoz(c, v, usuario, false) : await candado(v, true) // sigue bloqueado: se genera lo mismo que se aprobó
    if (no) return no
    await c.query(Q.vaudNotasCerrar, [id, nivel])
    if (cap && cuantos(cap.capturas, 'pendiente', 'hecho')) {
      await bloquear(c, p)
      await poner(c, p, usuario.id, cap.capturas.map((y) => ({ ...y, comentarios: y.comentarios.map((k) => (['pendiente', 'hecho'].includes(k.estado) ? { ...k, estado: 'cerrado' } : k)) })))
    }
    await c.query(nivel === 1 ? Q.vaudAprobar1 : Q.vaudAprobar2, [id, usuario.id])
    return bien({ estado: nivel === 1 ? 'voz' : 'aprobado', nivel: 2 })
  })
  if (r.codigo !== 200) return r
  await registrar(usuario, v, 'video_auditado', nivel)
  await avisar('disenador', nivel, usuario, v, 'video_auditado')
  return r
}

// Al eliminar un video se va también lo suyo en auditoría (notas y capturas de pedidos que ya no existen).
export async function limpiarAuditoria(propietarioId, proyectoId) {
  for (const q of [Q.vaudLimpiar, Q.vaudLimpiarCapturas, Q.vaudLimpiarImagenes]) await sinUsuario(q, [propietarioId, proyectoId]).catch((e) => { if (!sinMigrar(e)) throw e })
}

// ---- rutas
const Uuid = z.string().uuid().transform((v) => v.toLowerCase())
const Texto = (max) => z.string().trim().min(1).max(max)
const Indice = z.number().int().min(0).max(500).nullable().optional()
const NotaNueva = z.object({ n: Indice, i: Indice, titulo: z.string().max(200).optional(), texto: Texto(2000) }).strict().refine((x) => (x.n == null) === (x.i == null))
const NotaCambio = z.object({ texto: Texto(2000).optional(), estado: z.enum(['hecho', 'cerrado', 'reabierto']).optional(), motivo: Texto(1000).optional() }).strict()
const NotaAtendida = z.object({ estado: z.enum(['pendiente', 'hecho']), respuesta: Texto(1000).optional() }).strict()
const revisado = (esquema, valor) => { const r = esquema.safeParse(valor); if (!r.success) throw Object.assign(new Error('Datos no válidos'), { invalido: true }); return r.data }

// escribe: el middleware de quien puede generar videos (rutas.js). apuntar(req, accion, curso): registro de actividad.
export function montarAuditoria(rutas, { escribe, apuntar }) {
  const responder = (accion, trabajo) => async (req, res, next) => {
    try {
      const r = await trabajo(req, res)
      if (!r) return // ya respondió (una imagen)
      if (r.codigo === 200 && accion) apuntar(req, accion, req.params.id || (req.video && req.video.proyecto_id) || '')
      res.status(r.codigo).set('Cache-Control', 'no-store').json(r.cuerpo)
    } catch (e) {
      if (e && e.invalido) return res.status(400).json({ error: e.message })
      if (sinMigrar(e)) return res.status(503).json({ error: SIN_ACTIVAR })
      next(e)
    }
  }
  const imagen = async (res, p, rol, id) => {
    const img = await leerImagen(p, rol, revisado(Uuid, id), CAPTURAS)
    if (!img) return falla(404, 'No encontrado')
    res.set({ 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff' }).send(img)
    return null
  }

  // Auditores
  rutas.get('/auditoria/:nivel(1|2)/mias', exigirSesion, responder(null, async (req) => {
    const nivel = Number(req.params.nivel)
    if (!req.usuario.permisos.has(nivel === 1 ? 'unidades.auditar' : 'unidades.auditar_general')) return falla(403, 'No tiene permiso para esto')
    return { codigo: 200, cuerpo: { yo: req.usuario.id, videos: await misVideos(req.usuario, nivel) } }
  }))
  const auditor = (accion, trabajo) => [exigirSesion, responder(accion, async (req, res) => {
    const nivel = Number(req.params.nivel), { v, no } = await delAuditor(req.usuario, revisado(Uuid, req.params.t), nivel)
    if (no) return no
    req.video = v
    return trabajo(req, v, nivel, res)
  })]
  const nota = (req) => revisado(Uuid, req.params.nota)
  const A = '/auditoria/:nivel(1|2)/:t'
  rutas.get(A, ...auditor(null, (req, v, nivel) => detalleAuditor(req.usuario, v, nivel)))
  rutas.post(A + '/notas', ...auditor(null, (req, v, nivel) => crearNota(req.usuario, v.id, nivel, revisado(NotaNueva, req.body))))
  rutas.patch(A + '/notas/:nota', ...auditor(null, (req, v, nivel) => cambiarNota(v.id, nivel, nota(req), revisado(NotaCambio, req.body))))
  rutas.delete(A + '/notas/:nota', ...auditor(null, (req, v, nivel) => borrarNota(v.id, nivel, nota(req))))
  rutas.post(A + '/corregir', ...auditor('videos.auditoria_corregir', (req, v, nivel) => pedirCorreccion(req.usuario, v.id, nivel)))
  rutas.post(A + '/aprobar', ...auditor('videos.auditoria_aprobar', (req, v, nivel) => aprobar(req.usuario, v.id, nivel)))
  rutas.get(A + '/capturas', ...auditor(null, (req, v, nivel) => leerCapturas(claveCap(v, nivel), 'auditor', CAPTURAS)))
  rutas.put(A + '/capturas', ...auditor(null, (req, v, nivel) => guardarCapturas(req.usuario, claveCap(v, nivel), 'auditor', revisado(DelAuditor, req.body), CAPTURAS)))
  rutas.post(A + '/capturas/imagenes', ...auditor(null, (req, v, nivel) => subirImagen(req.usuario, claveCap(v, nivel), revisado(Imagen, req.body).src, CAPTURAS)))
  rutas.get(A + '/capturas/imagenes/:imagen', ...auditor(null, (req, v, nivel, res) => imagen(res, claveCap(v, nivel), 'auditor', req.params.imagen)))

  // Quien hace los videos
  const diseno = (accion, trabajo) => [exigirSesion, escribe, responder(accion, async (req, res) => {
    const v = await leerVideo(revisado(Uuid, req.params.t))
    if (!v || v.propietario_id !== req.pipe.propietarioId || v.proyecto_id !== req.params.id) return falla(404, 'No existe ese pedido de video.')
    return trabajo(req, v, req.query.nivel === '2' ? 2 : 1, res)
  })]
  const D = '/proyectos/:id/trabajos/:t/auditoria'
  rutas.get(D, ...diseno(null, (req, v) => detalleDiseno(v)))
  rutas.post(D + '/enviar', ...diseno('videos.auditoria_enviar', (req, v) => enviar(req.usuario, v.id)))
  rutas.patch(D + '/notas/:nota', ...diseno(null, (req, v) => atenderNota(v.id, nota(req), revisado(NotaAtendida, req.body))))
  rutas.get(D + '/capturas', ...diseno(null, (req, v, nivel) => leerCapturas(claveCap(v, nivel), 'disenador', CAPTURAS)))
  rutas.put(D + '/capturas', ...diseno(null, (req, v, nivel) => guardarCapturas(req.usuario, claveCap(v, nivel), 'disenador', revisado(DelDisenador, req.body), CAPTURAS)))
  rutas.get(D + '/capturas/imagenes/:imagen', ...diseno(null, (req, v, nivel, res) => imagen(res, claveCap(v, nivel), 'disenador', req.params.imagen)))
}
