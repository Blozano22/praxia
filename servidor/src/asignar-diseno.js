// Fase 2 del diseño: la coordinación asigna los cursos enviados a diseño (tabla curso_diseno) a diseñadores y comparte con ellos la carpeta de Drive.
// Praxia no tiene credenciales de Drive: si «Conexión n8n» tiene la dirección «compartir carpeta» (clave n8n.compartir_carpeta), se le pide a n8n que comparta.
import { conTransaccion, conUsuario, sinUsuario } from './db.js'
import { Q } from './consultas.js'
import { publicar } from './guiones/rutas.js'
import { trazar } from './trazabilidad/registro.js'

export const CLAVE_COMPARTIR = 'n8n.compartir_carpeta'

// Los datos del curso (nombre, carpeta) pertenecen a otra persona: se leen con la misma política de filas que usa el seguimiento (ver_todos),
// solo para estas consultas ya acotadas a curso_diseno.
const comoLector = (usuario) => ({ id: usuario.id, permisos: new Set([...usuario.permisos, 'proyectos.ver_todos']) })
export const leerProyectos = (usuario, consulta, valores = []) => conUsuario(comoLector(usuario), async (c) => (await c.query(consulta, valores)).rows)

export const bandeja = (usuario) => leerProyectos(usuario, Q.disenoBandeja)
export const misCursos = (usuario) => leerProyectos(usuario, Q.disenoMios, [usuario.id])
// Fase 3: el curso (con datos) para la pantalla del diseñador; solo lectura. null si no está asignado a esa persona (y no es admin).
export async function cursoParaDisenador(usuario, propietarioId, proyectoId) {
  const f = (await sinUsuario(Q.disenoObtener, [propietarioId, String(proyectoId)])).rows[0]
  const admin = (usuario.roles || []).includes('admin')
  if (!f || (!admin && !f.disenador_ids.includes(usuario.id))) return null
  const p = (await leerProyectos(usuario, Q.disenoCursoDatos, [propietarioId, String(proyectoId)]))[0]
  return p ? { ...p, estado: f.estado } : null
}
export const disenadores = async () => (await sinUsuario(Q.disenoDisenadores, [])).rows

// Menor carga; empate: la asignación más antigua (o ninguna); luego por nombre.
export function elegirDisenador(lista) {
  const t = (d) => (d.ultima_asignacion ? new Date(d.ultima_asignacion).getTime() : -Infinity)
  return [...lista].sort((a, b) => a.carga - b.carga || (t(a) < t(b) ? -1 : t(a) > t(b) ? 1 : 0) || a.nombre.localeCompare(b.nombre))[0] || null
}

// Comparte la carpeta con UN diseñador (`dest`) y guarda el resultado en su fila de curso_disenadores.
async function compartirCarpeta(usuario, propietarioId, proyectoId, dest, anterior) {
  const correo = dest.correo
  const resultado = async (v) => { await sinUsuario(Q.disenoDriveGuardar, [propietarioId, proyectoId, dest.id, v]).catch(() => {}); return v }
  const url = ((await sinUsuario(Q.configLeer, [[CLAVE_COMPARTIR]])).rows[0] || {}).valor || ''
  if (!url) return resultado('sin_configurar')
  try {
    const carpeta = ((await leerProyectos(usuario, Q.pipeCarpetaDeProyecto, [propietarioId, proyectoId]))[0] || {}).carpeta || ''
    const r = await publicar(url, { proyecto_id: proyectoId, carpeta_raiz: carpeta, correo_disenador: correo, rol: 'writer', ...(anterior ? { anterior_correo: anterior } : {}) }, 0.15)
    if (r.estado >= 200 && r.estado < 300) return resultado('ok')
    return resultado('error: HTTP ' + r.estado)
  } catch (e) {
    return resultado(('error: ' + ((e && (e.code || e.message)) || 'desconocido')).slice(0, 200))
  }
}

// { codigo, cuerpo }. Deja al curso con EXACTAMENTE los diseñadores de `disenadorIds` (ya sin repetidos).
// Con `rapido` se elige el de menor carga, y solo si el curso aún no tiene diseñadores.
export async function asignar(usuario, { propietarioId, proyectoId, disenadorIds = [], rapido = false }, auditar) {
  let destinos = []
  if (rapido) {
    const dest = elegirDisenador(await disenadores())
    if (!dest) return { codigo: 409, cuerpo: { error: 'No hay diseñadores activos.' } }
    destinos = [dest]
  } else {
    const ids = [...new Set(disenadorIds)]
    // Sin ninguno: el curso queda sin diseñador (si estaba «asignado» vuelve a «en_diseno», pendiente de asignar).
    // Quien ya está asignado puede conservarse aunque hoy esté inactivo (si no, no se podría guardar ningún otro cambio del curso); lo nuevo sí debe ser diseñador activo.
    const ya = (await sinUsuario(Q.disenoActuales, [propietarioId, proyectoId])).rows
    for (const id of ids) {
      const d = (await sinUsuario(Q.disenoEsDisenador, [id])).rows[0] || ya.find((a) => a.id === id)
      if (!d) return { codigo: 400, cuerpo: { error: 'La persona elegida no es un diseñador activo.' } }
      destinos.push(d)
    }
  }
  const r = await conTransaccion(async (c) => {
    const antes = (await c.query(Q.disenoFilaBloquear, [propietarioId, proyectoId])).rows[0]
    if (!antes) return { sinCurso: true }
    const actuales = (await c.query(Q.disenoActuales, [propietarioId, proyectoId])).rows
    if (rapido && actuales.length) return { yaTiene: true }
    const nuevos = new Set(destinos.map((d) => d.id))
    const previos = new Set(actuales.map((a) => a.id))
    const quitados = actuales.filter((a) => !nuevos.has(a.id))
    const agregados = destinos.filter((d) => !previos.has(d.id))
    if (quitados.length) await c.query(Q.disenoQuitar, [propietarioId, proyectoId, quitados.map((q) => q.id)])
    if (agregados.length) await c.query(Q.disenoAgregar, [propietarioId, proyectoId, agregados.map((a) => a.id)])
    const cambio = quitados.length > 0 || agregados.length > 0
    const despues = (await c.query(Q.disenoAsignar, [propietarioId, proyectoId, cambio, destinos.length > 0])).rows[0]
    return { antes, despues, actuales, quitados, agregados, cambio }
  })
  if (r.sinCurso) return { codigo: 409, cuerpo: { error: 'El curso no fue enviado a diseño.' } }
  if (r.yaTiene) return { codigo: 409, cuerpo: { error: 'El curso ya tiene diseñador: use «Guardar» para cambiarlos.' } }
  const corto = (id) => String(id).slice(0, 8)
  if (auditar && r.cambio) {
    const detalle = String(proyectoId).slice(0, 30) + (r.agregados.length ? ' +' + r.agregados.map((a) => corto(a.id)).join(',') : '') + (r.quitados.length ? ' -' + r.quitados.map((q) => corto(q.id)).join(',') : '')
    await auditar('diseno.asignar', 'curso_diseno', detalle.slice(0, 120))
  }
  for (const [tipo, gente] of [['disenador_quitado', r.quitados], ['disenador_asignado', r.agregados]]) for (const x of gente) await trazar(propietarioId, proyectoId, tipo, usuario.id, { datos: { persona_id: x.id, persona: x.nombre } })
  // Drive: una llamada por diseñador agregado; el i-ésimo agregado lleva el correo del i-ésimo quitado (reemplazo). Los quitados que sobran
  // NO pierden el acceso solos: se devuelven para que la coordinación lo quite a mano.
  for (let i = 0; i < r.agregados.length; i++) {
    await compartirCarpeta(usuario, propietarioId, proyectoId, r.agregados[i], r.quitados[i] ? r.quitados[i].correo : null)
  }
  const drive_quitar_a_mano = r.quitados.slice(r.agregados.length).map((q) => ({ nombre: q.nombre, correo: q.correo }))
  const actuales = (await sinUsuario(Q.disenoActuales, [propietarioId, proyectoId])).rows
  const carpeta = ((await leerProyectos(usuario, Q.pipeCarpetaDeProyecto, [propietarioId, proyectoId]))[0] || {}).carpeta || null
  return { codigo: 200, cuerpo: { ok: true, reasignado: r.actuales.length > 0, estado: r.despues.estado,
    disenadores: actuales.map((a) => ({ id: a.id, nombre: a.nombre, drive_compartido: a.drive_compartido })),
    agregados: r.agregados.map((a) => a.nombre), quitados: r.quitados.map((q) => q.nombre), drive_quitar_a_mano, carpeta } }
}

// En masa sobre los cursos elegidos (uno a uno, con la misma lógica de `asignar`; un fallo no detiene a los demás):
//   agregar: suma `disenadorIds` a los que ya tenga cada curso · quitar: quita `disenadorIds` (si no queda nadie, vuelve a «en_diseno»)
//   vaciar: deja cada curso sin diseñador · rapido: el de menor carga, solo a los cursos que aún no tienen diseñador.
export async function asignarMasivo(usuario, { cursos, accion, disenadorIds = [] }, auditar) {
  const hechos = []; const fallos = []; const sinCambio = []; const driveQuitar = []
  for (const cur of cursos) {
    const { propietarioId, proyectoId } = cur
    let r
    if (accion === 'rapido') {
      const ya = (await sinUsuario(Q.disenoActuales, [propietarioId, proyectoId])).rows
      if (ya.length) { sinCambio.push(proyectoId); continue }
      r = await asignar(usuario, { propietarioId, proyectoId, rapido: true }, auditar)
      if (r.codigo === 409 && /No hay diseñadores/.test(r.cuerpo.error)) { fallos.push({ proyecto_id: proyectoId, error: r.cuerpo.error }); break }
    } else {
      const actuales = (await sinUsuario(Q.disenoActuales, [propietarioId, proyectoId])).rows.map((a) => a.id)
      const nuevos = accion === 'vaciar' ? [] : accion === 'quitar' ? actuales.filter((id) => !disenadorIds.includes(id)) : [...new Set([...actuales, ...disenadorIds])]
      if (nuevos.length === actuales.length && nuevos.every((id) => actuales.includes(id))) { sinCambio.push(proyectoId); continue }
      r = await asignar(usuario, { propietarioId, proyectoId, disenadorIds: nuevos }, auditar)
    }
    if (r.codigo !== 200) { fallos.push({ proyecto_id: proyectoId, error: r.cuerpo.error }); continue }
    hechos.push({ proyecto_id: proyectoId, estado: r.cuerpo.estado, disenadores: r.cuerpo.disenadores.map((d) => d.nombre) })
    for (const q of r.cuerpo.drive_quitar_a_mano) driveQuitar.push({ proyecto_id: proyectoId, ...q })
  }
  return { ok: true, cambiados: hechos.length, hechos, sin_cambio: sinCambio, fallos, drive_quitar_a_mano: driveQuitar }
}

export async function asignarTodos(usuario, auditar) {
  const pend = (await sinUsuario(Q.disenoPendientes, [])).rows
  const hechos = []; const fallos = []
  for (const f of pend) {
    const r = await asignar(usuario, { propietarioId: f.propietario_id, proyectoId: f.proyecto_id, rapido: true }, auditar)
    const curso = r.codigo === 200 ? ((await leerProyectos(usuario, Q.disenoCursoNombre, [f.propietario_id, f.proyecto_id]))[0] || {}).curso || null : null
    if (r.codigo === 200) hechos.push({ proyecto_id: f.proyecto_id, curso, disenadores: r.cuerpo.disenadores.map((d) => d.nombre), disenador: r.cuerpo.disenadores[0].nombre, drive_compartido: r.cuerpo.disenadores[0].drive_compartido, carpeta: r.cuerpo.carpeta })
    else { fallos.push({ proyecto_id: f.proyecto_id, error: r.cuerpo.error }); if (r.codigo === 409 && /diseñadores/.test(r.cuerpo.error)) break }
  }
  return { ok: true, asignados: hechos.length, hechos, fallos }
}
