// Correcciones sobre capturas (migración 074): lo que el auditor marca y comenta sobre capturas de un recurso. Las rutas y el envío a diseño están en auditoria-unidades.js.
// Se guarda solo, mientras trabaja. Nada de lo que no ha enviado le llega al diseñador (paraDiseno), y cada uno solo cambia lo suyo: el auditor, sus marcas; el diseñador, qué corrigió y sus respuestas.
// Las reglas de las capturas son las mismas de la pantalla: plataforma-react/src/lib/revision-visual.js.
import { z } from 'zod'
import { conTransaccion, sinUsuario } from './db.js'
import { Q } from './consultas.js'
import { trazar } from './trazabilidad/registro.js'
import { cuantos, paraDiseno, todos } from '../../plataforma-react/src/lib/revision-visual.js'

const falla = (codigo, error, mas = {}) => ({ codigo, cuerpo: { error, ...mas } })
const VACIA = { version: 0, capturas: [] }
const MAX_IMAGENES = 60, MAX_PESO = 6 * 1024 * 1024
const NO_ENVIADO = 'Ese recurso no es de un tema enviado a auditoría.'
const YA_PASO = 'Este tema ya está con el auditor de calidad: aquí solo puede consultarlo.'

// ---- lo que se acepta de la pantalla
const Id = z.string().regex(/^[A-Za-z0-9_-]{1,40}$/), Num = z.number().finite().min(-50000).max(50000), Uuid = z.string().uuid()
const comun = { id: Id, color: z.string().regex(/^#[0-9a-f]{6}$/i), g: z.number().finite().min(0).max(500).optional() }
const Forma = z.union([
  z.object({ ...comun, tipo: z.enum(['lapiz', 'marcador']), pts: z.array(z.tuple([Num, Num])).min(1).max(5000) }),
  z.object({ ...comun, tipo: z.enum(['linea', 'flecha']), x1: Num, y1: Num, x2: Num, y2: Num }),
  z.object({ ...comun, tipo: z.enum(['rect', 'elipse']), x: Num, y: Num, w: Num, h: Num }),
  z.object({ ...comun, tipo: z.literal('texto'), x: Num, y: Num, tam: z.number().finite().min(1).max(2000), texto: z.string().max(1000) })
])
const Respuesta = z.object({ id: Id, texto: z.string().trim().min(1).max(1000) })
const ESTADOS = ['nuevo', 'pendiente', 'hecho', 'cerrado', 'reabierto']
const Comentario = z.object({ id: Id, n: z.number().int().min(1).max(9999), x: Num.nullable(), y: Num.nullable(), texto: z.string().trim().min(1).max(1000), estado: z.enum(ESTADOS), en: z.number().finite(), hilo: z.array(Respuesta).max(100) })
const Captura = z.object({ id: Id, img: Uuid, w: z.number().int().min(1).max(6000), h: z.number().int().min(1).max(6000), parte: z.enum(['recurso', 'actividad', 'bibliografia']), en: z.number().finite(), formas: z.array(Forma).max(400), comentarios: z.array(Comentario).max(100) })
export const DelAuditor = z.object({ version: z.number().int().min(0), capturas: z.array(Captura).max(40) }).strict()
export const DelDisenador = z.object({ comentarios: z.array(z.object({ id: Id, estado: z.enum(ESTADOS), hilo: z.array(Respuesta).max(100) })).max(1000) }).strict()
export const Imagen = z.object({ src: z.string().max(Math.ceil(MAX_PESO * 4 / 3) + 64).regex(/^data:image\/jpeg;base64,/) }).strict()

// ---- reglas (sin base de datos)
// ¿Las tiene el diseñador? Con la corrección pedida y algo enviado sin cerrar: mientras tanto el auditor las ve, pero no las cambia.
export const enDiseno = (estado, capturas) => estado === 'correccion' && cuantos(capturas, 'pendiente', 'hecho') > 0
const respuestas = (antes, ahora, autor) => { const ya = new Set(antes.map((h) => h.id)); return [...antes, ...ahora.filter((h) => !ya.has(h.id)).map((h) => ({ id: h.id, autor, texto: h.texto, en: Date.now() }))] }
// Lo que manda el auditor sobre lo guardado: lo ya enviado no se borra ni se reescribe, y nada queda como enviado sin pasar por el envío. null si falta algo ya enviado.
export function delAuditor(guardadas, recibidas) {
  const antes = new Map(todos(guardadas).map((x) => [x.id, x])), llegan = new Set(todos(recibidas).map((x) => x.id))
  if ([...antes.values()].some((x) => x.estado !== 'nuevo' && !llegan.has(x.id))) return null
  return recibidas.map((c) => ({ ...c, comentarios: c.comentarios.map((x) => {
    const s = antes.get(x.id)
    if (!s || s.estado === 'nuevo') return { ...x, estado: 'nuevo', autor: 'Auditor', hilo: [] }
    const { captura: _, ...suyo } = s
    return { ...suyo, x: x.x, y: x.y, estado: x.estado === 'nuevo' || (x.estado === 'pendiente' && s.estado !== 'pendiente') ? s.estado : x.estado, hilo: respuestas(s.hilo, x.hilo, 'Auditor') }
  }) }))
}
// Lo que manda el diseñador: solo marca como corregido (o no) lo que le enviaron y responde.
export function delDisenador(guardadas, comentarios) {
  const m = new Map(comentarios.map((x) => [x.id, x]))
  return guardadas.map((c) => ({ ...c, comentarios: c.comentarios.map((s) => {
    const x = m.get(s.id)
    return !x || !['pendiente', 'hecho'].includes(s.estado) ? s : { ...s, estado: ['pendiente', 'hecho'].includes(x.estado) ? x.estado : s.estado, hilo: respuestas(s.hilo, x.hilo, 'Diseñador') }
  }) }))
}

// ---- base de datos. p: [dueño, curso, recurso, nivel]
const deTema = async (p, c) => { const q = c ? (...x) => c.query(...x) : sinUsuario; const t = (await q(Q.audTemaDeRecurso, p.slice(0, 3))).rows[0]; return t && { ...t, nivel: t.estado === 'con_auditor' ? 1 : 2 } }
// A qué pertenecen las capturas. Por defecto, a un recurso de un tema enviado; los videos traen el suyo (videos/auditoria.js).
//   de(p, c) → { nivel, … } o nada · bloquear(c, p, t) · estado(c, p, t) → el de la revisión · tieneDiseno(estado, capturas) · cerrado(t): ya no las cambia nadie
const DE_RECURSO = {
  de: (p, c) => deTema(p, c),
  bloquear: (c, p, t) => c.query(Q.audTemaBloquear, [p[0], p[1], t.unidad, t.tema]),
  estado: async (c, p) => ((await c.query(Q.audRecursoBloquear, p.slice(0, 3))).rows[0] || {}).estado,
  tieneDiseno: (estado, capturas) => enDiseno(estado, capturas),
  cerrado: () => false,
  noEsta: NO_ENVIADO,
  yaPaso: YA_PASO
}
const veto = (t, nivel, en = DE_RECURSO) => (!t || t.nivel < nivel ? falla(404, en.noEsta) : null)
// Bloquea la fila (la crea si no estaba) y la devuelve.
export async function bloquear(c, p) { await c.query(Q.capCrear, p); return (await c.query(Q.capBloquear, p)).rows[0] }
export const poner = async (c, p, usuarioId, capturas) => (await c.query(Q.capGuardar, [...p, JSON.stringify(capturas), usuarioId])).rows[0].version

export async function leerCapturas(p, rol, en = DE_RECURSO) {
  const no = veto(await en.de(p), p[3], en)
  if (no) return no
  const f = (await sinUsuario(Q.capLeer, p)).rows[0] || VACIA
  return { codigo: 200, cuerpo: { version: f.version, capturas: rol === 'auditor' ? f.capturas : paraDiseno(f.capturas) } }
}

// ¿Cambió algo de lo ya enviado (estado o respuestas)? Lo que el auditor todavía no envía es solo suyo y no se registra.
const atendio = (antes, ahora) => { const m = new Map(todos(antes).filter((x) => x.estado !== 'nuevo').map((x) => [x.id, x])); return todos(ahora).some((x) => { const a = m.get(x.id); return a && (a.estado !== x.estado || a.hilo.length !== x.hilo.length) }) }
export async function guardarCapturas(usuario, p, rol, cuerpo, en = DE_RECURSO) {
  let cambio = false
  const r = await conTransaccion(async (c) => {
    let t = await en.de(p, c)
    if (t) { await en.bloquear(c, p, t); t = await en.de(p, c) } // no se cruza con un envío ni con una aprobación
    const no = veto(t, p[3], en)
    if (no) return no
    if (t.nivel !== p[3] || en.cerrado(t)) return falla(409, en.yaPaso)
    const f = await bloquear(c, p), turno = en.tieneDiseno(await en.estado(c, p, t), f.capturas)
    if (rol === 'disenador') {
      if (!turno) return falla(409, 'Estas correcciones ya no las tiene usted: las está revisando el auditor.')
      const l = delDisenador(f.capturas, cuerpo.comentarios)
      cambio = atendio(f.capturas, l)
      return { codigo: 200, cuerpo: { version: await poner(c, p, usuario.id, l) } }
    }
    if (turno) return falla(409, 'El diseñador ya está corrigiendo estas capturas: podrá cambiarlas cuando se las devuelva.')
    if (f.version !== cuerpo.version) return falla(409, 'Otra persona cambió estas capturas.', { version: f.version, capturas: f.capturas })
    const l = delAuditor(f.capturas, cuerpo.capturas)
    if (!l) return falla(409, 'Una corrección que ya se envió a diseño no se puede eliminar.')
    cambio = atendio(f.capturas, l)
    const imgs = [...new Set(l.map((x) => x.img))]
    if ((await c.query(Q.capImagenesHay, [...p, imgs])).rows[0].n !== imgs.length) return falla(400, 'Falta la imagen de una captura: quítela y vuelva a pegarla.')
    await c.query(Q.capImagenesSobran, [...p, imgs]) // las que quitó hace más de un día
    return { codigo: 200, cuerpo: { version: await poner(c, p, usuario.id, l) } }
  })
  if (r.codigo === 200 && cambio && en === DE_RECURSO) await trazar(p[0], p[1], rol === 'disenador' ? 'capturas_atendidas' : 'capturas_revisadas', usuario.id, { nivel: p[3], recursoId: p[2], unir: 2 })
  return r
}

export async function subirImagen(usuario, p, src, en = DE_RECURSO) {
  const t = await en.de(p), no = veto(t, p[3], en)
  if (no) return no
  if (t.nivel !== p[3] || en.cerrado(t)) return falla(409, en.yaPaso)
  const datos = Buffer.from(src.slice(src.indexOf(',') + 1), 'base64')
  if (datos.length > MAX_PESO) return falla(413, 'Esa captura pesa demasiado.')
  if (datos[0] !== 0xff || datos[1] !== 0xd8 || datos[2] !== 0xff) return falla(400, 'Eso no es una imagen.')
  const id = (await sinUsuario(Q.capImagenCrear, [...p, datos, usuario.id, MAX_IMAGENES])).rows[0]
  return id ? { codigo: 200, cuerpo: { id: id.id } } : falla(409, 'Este recurso ya tiene muchas capturas. Quite las que no use.')
}
// La imagen (Buffer) o null. El diseñador solo ve las de lo que ya le enviaron.
export async function leerImagen(p, rol, id, en = DE_RECURSO) {
  if (veto(await en.de(p), p[3], en)) return null
  if (rol !== 'auditor') { const f = (await sinUsuario(Q.capLeer, p)).rows[0]; if (!f || !paraDiseno(f.capturas).some((x) => x.img === id)) return null }
  const r = (await sinUsuario(Q.capImagenLeer, [...p, id])).rows[0]
  return r ? r.imagen : null
}

// Al aprobar una parte se cierra lo que se había pedido de ella en las capturas: el diseñador ya no tiene que atenderlo. Lo que el auditor no ha enviado sigue ahí.
let hayTabla = false
export async function cerrarCapturas(c, p, usuarioId, partes) {
  hayTabla = hayTabla || Boolean((await c.query(Q.capActiva)).rows[0].hay) // sin la migración 074 se aprueba igual
  if (!hayTabla) return
  const f = (await c.query(Q.capBloquear, p)).rows[0]
  if (!f || !f.capturas.some((x) => partes.includes(x.parte) && cuantos([x], 'pendiente', 'hecho'))) return
  await poner(c, p, usuarioId, f.capturas.map((x) => (partes.includes(x.parte) ? { ...x, comentarios: x.comentarios.map((y) => (['pendiente', 'hecho'].includes(y.estado) ? { ...y, estado: 'cerrado' } : y)) } : x)))
}
