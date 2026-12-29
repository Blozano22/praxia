// Estado de «diseño» del curso (tabla curso_diseno; sin fila = con el docente) y el bloqueo que implica.
//  en_diseno / asignado      → el docente no puede guardar el curso, lanzar guiones ni usar el pipeline (solo lectura).
//  en_revision_docente o con alguna corrección abierta → puede guardar el curso y regenerar guiones, pero NO matrices, H5P ni el resto del pipeline.
// Los administradores no se bloquean (soporte).
import { conUsuario, sinUsuario } from './db.js'
import { Q } from './consultas.js'
import { estadoAprobacion, formacionDeCurso } from './pipeline/preparacion.js'

export const MENSAJE_BLOQUEO = 'El curso está en diseño: solo lectura.'
export const MENSAJE_PIPELINE = 'Las matrices y los H5P los genera el diseñador asignado: envíe el curso a diseño.'

export async function estadoDiseno(propietarioId, proyectoId) {
  return (await sinUsuario(Q.disenoObtener, [propietarioId, String(proyectoId)])).rows[0] || null
}

const esAdmin = (u) => Boolean(u && (u.roles || []).includes('admin'))

// ¿Debe bloquearse? tipo 'curso' (guardar, guiones) o 'pipeline' (matrices, H5P, recursos). Devuelve el mensaje o null.
export function motivoBloqueo(fila, tipo) {
  if (!fila) return null
  if (fila.estado === 'en_revision_docente') return tipo === 'pipeline' ? MENSAJE_PIPELINE : null
  return MENSAJE_BLOQUEO
}

// Responde 409 si corresponde; true si la ruta puede continuar. Úsese donde ya se conoce el id del curso.
export async function exigirEditable(req, res, proyectoId, tipo = 'curso') {
  if (esAdmin(req.usuario)) return true
  const fila = await estadoDiseno(req.usuario.id, proyectoId)
  let m = motivoBloqueo(fila, tipo)
  // el docente puede editar sus guiones mientras tenga una corrección abierta aunque el curso siga «asignado»
  if (m && tipo === 'curso' && fila && fila.estado === 'asignado' && (await sinUsuario(Q.corrAbiertas, [req.usuario.id, String(proyectoId)])).rows[0].n > 0) m = null
  if (!m) return true
  res.status(409).json({ error: m, bloqueado: true })
  return false
}

// Middleware para rutas con :id del curso.
export const bloqueoDiseno = (tipo = 'curso') => async (req, res, next) => {
  try { if (await exigirEditable(req, res, req.params.id, tipo)) next() } catch (e) { next(e) }
}

// ¿La persona dueña del curso es también su diseñadora? Necesita el rol y tener el curso asignado (`fila` = estadoDiseno de su propio curso).
export const disenaSuCurso = (u, fila) => Boolean(fila && (u.roles || []).includes('disenador') && (fila.disenador_ids || []).includes(u.id) && ['asignado', 'en_revision_docente'].includes(fila.estado))

// Fase 3: el diseñador asignado actúa en nombre del dueño del curso. La petición trae `propietario` (query o cabecera x-propietario).
// Devuelve { error: {codigo, cuerpo} } o { propietarioId, usuario (efectivo, con id del dueño), delegado, estado }.
const RE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export async function cursoPipeline(req, proyectoId, escritura) {
  const pedido = String((req.query && req.query.propietario) || req.get('x-propietario') || '').trim()
  const u = req.usuario
  if (!pedido || pedido.toLowerCase() === u.id) {
    // El docente que además es el diseñador asignado de su propio curso actúa como cualquier diseñador (con o sin `propietario`).
    const propia = (u.roles || []).includes('disenador') && !esAdmin(u) ? await estadoDiseno(u.id, proyectoId) : null
    if (disenaSuCurso(u, propia)) return { propietarioId: u.id, usuario: { id: u.id, permisos: new Set(['proyectos.ver_propios']), roles: [] }, delegado: true, estado: propia.estado }
    return { propietarioId: u.id, usuario: u, delegado: false }
  }
  if (!RE_UUID.test(pedido)) return { error: { codigo: 400, cuerpo: { error: 'Propietario no válido.' } } }
  const dueno = pedido.toLowerCase()
  const efectivo = { id: dueno, permisos: new Set(['proyectos.ver_propios']), roles: [] }
  if (esAdmin(u)) return { propietarioId: dueno, usuario: efectivo, delegado: true }
  const f = await estadoDiseno(dueno, proyectoId)
  // Seguimiento (coordinación, proyectos.ver_todos): puede LEER el curso ajeno, nunca escribir (salvo que además sea el diseñador asignado, que se evalúa abajo).
  const sigue = Boolean(u.permisos && u.permisos.has('proyectos.ver_todos'))
  const asignado = Boolean(f && (f.disenador_ids || []).includes(u.id))
  if (sigue && !asignado) {
    if (escritura || !['GET', 'HEAD'].includes(req.method)) return { error: { codigo: 403, cuerpo: { error: 'El seguimiento es solo de consulta' } } }
    return { propietarioId: dueno, usuario: efectivo, delegado: true, estado: f ? f.estado : null, soloLectura: true }
  }
  if (!asignado) return { error: { codigo: 403, cuerpo: { error: 'No tiene permiso para esto' } } }
  if (escritura && !['asignado', 'en_revision_docente'].includes(f.estado)) return { error: { codigo: 409, cuerpo: { error: 'El curso está en revisión del docente', bloqueado: true } } }
  return { propietarioId: dueno, usuario: efectivo, delegado: true, estado: f.estado }
}

// ¿Puede el docente dueño generar matrices? Solo mientras el curso está con él: sin enviar a diseño o devuelto para su revisión.
// Con el curso en manos del diseñador (en_diseno / asignado) no: sus H5P dependen de esas matrices.
export const MENSAJE_MATRICES_DISENO = 'El curso está con el diseñador: las matrices las genera él mientras lo tenga asignado.'
export const docentePuedeMatrices = (fila) => !fila || fila.estado === 'en_revision_docente'

// Middleware: deja en req.pipe el curso efectivo. Sin `propietario`: permiso normal del docente + bloqueo de la fase 1 (en escritura).
// Con `propietario`: la autorización es la asignación (o ser admin); no se exigen permisos proyectos.*.
// opciones.matrices: ruta de matrices, que el docente dueño también puede usar (ver docentePuedeMatrices).
export const pipelineCurso = (permiso, escritura = true, opciones = {}) => async (req, res, next) => {
  try {
    const id = req.params.id
    const r = await cursoPipeline(req, id, escritura)
    if (r.error) return res.status(r.error.codigo).json(r.error.cuerpo)
    if (!r.delegado) {
      if (!req.usuario.permisos.has(permiso)) return res.status(403).json({ error: 'No tiene permiso para esto' })
      if (escritura && !esAdmin(req.usuario)) {
        if (!opciones.matrices) return res.status(409).json({ error: MENSAJE_PIPELINE, bloqueado: true })   // los H5P los genera el diseñador
        if (!docentePuedeMatrices(await estadoDiseno(req.usuario.id, id))) return res.status(409).json({ error: MENSAJE_MATRICES_DISENO, bloqueado: true })
      }
    }
    req.pipe = r
    next()
  } catch (e) { next(e) }
}

const MATRIZ_LISTA = ['creada', 'omitida', 'reemplazada', 'actualizada']
// Matrices del curso (filas de pipeLeerMatrices) que necesita revisarEnvio.
export const matricesDelCurso = async (propietarioId, proyectoId) => (await sinUsuario(Q.pipeLeerMatrices, [propietarioId, String(proyectoId)])).rows

// ¿Está el curso listo para enviarlo? Formación elegida, todas las unidades aprobadas, todos los guiones de todas ellas aprobados (al menos uno por unidad)
// y la matriz de recursos de cada unidad generada.
export function revisarEnvio(datos, matrices = []) {
  const a = estadoAprobacion(datos)
  const faltan = []
  // La que se elige en el paso «Syllabus» (info.nivel), igual que la pantalla.
  const sinFormacion = !formacionDeCurso({ info: { nivel: ((datos && datos.info) || {}).nivel } })
  if (sinFormacion) faltan.push('Falta elegir la formación del curso en el paso «Syllabus».')
  if (!a.hay) faltan.push('El curso no tiene unidades.')
  if (a.pendientes.length) faltan.push('Unidades sin aprobar: ' + a.pendientes.join(', ') + '.')
  const gu = (datos && datos.guionesUnidad && typeof datos.guionesUnidad === 'object') ? datos.guionesUnidad : {}
  const sinGuion = []; const sinAprobar = []
  for (const d of a.unidades) {
    const n = Number(d.unidad)
    const arch = Array.isArray((gu[n] || {}).archivos) ? gu[n].archivos : []
    if (!arch.length) { sinGuion.push(n); continue }
    const nom = arch.filter((x) => !x || x.aprobado !== true).length
    if (nom) sinAprobar.push(n)
  }
  if (sinGuion.length) faltan.push('Unidades sin guiones generados: ' + sinGuion.join(', ') + '.')
  if (sinAprobar.length) faltan.push('Unidades con guiones sin aprobar: ' + sinAprobar.join(', ') + '.')
  const lista = Array.isArray(matrices) ? matrices : []
  const matricesListas = lista.filter((m) => MATRIZ_LISTA.includes(m.estado)).map((m) => Number(m.unidad))
  const matricesGenerando = lista.filter((m) => m.estado === 'generando' && !m.sinRespuesta).map((m) => Number(m.unidad))
  const sinMatriz = a.unidades.map((d) => Number(d.unidad)).filter((n) => !matricesListas.includes(n))
  const generando = sinMatriz.filter((n) => matricesGenerando.includes(n)); const sinGenerar = sinMatriz.filter((n) => !matricesGenerando.includes(n))
  if (sinGenerar.length) faltan.push('Unidades sin matriz de recursos: ' + sinGenerar.join(', ') + '.')
  if (generando.length) faltan.push('Unidades con la matriz generándose: ' + generando.join(', ') + '.')
  return { listo: faltan.length === 0, faltan, sinFormacion, unidadesSinAprobar: a.pendientes, unidadesSinGuion: sinGuion, unidadesGuionesSinAprobar: sinAprobar, unidadesSinMatriz: sinMatriz, matricesListas, matricesGenerando }
}

export async function enviarADiseno(usuario, proyectoId) {
  const datos = ((await conUsuario(usuario, (c) => c.query(Q.pipeProyectoDatos, [usuario.id, proyectoId]))).rows[0] || {}).datos
  if (!datos) return { codigo: 404, cuerpo: { error: 'No encontrado' } }
  if (await estadoDiseno(usuario.id, proyectoId)) return { codigo: 409, cuerpo: { error: 'El curso ya fue enviado a diseño.', yaEnviado: true } }
  const r = revisarEnvio(datos, await matricesDelCurso(usuario.id, proyectoId))
  if (!r.listo) return { codigo: 409, cuerpo: { error: 'Aún no se puede enviar a diseño. ' + r.faltan.join(' '), faltan: r.faltan, ...r } }
  const f = (await sinUsuario(Q.disenoCrear, [usuario.id, proyectoId, usuario.id])).rows[0]
  if (!f) return { codigo: 409, cuerpo: { error: 'El curso ya fue enviado a diseño.', yaEnviado: true } }
  return { codigo: 200, cuerpo: { ok: true, estado: f.estado, enviado_en: f.enviado_en } }
}
