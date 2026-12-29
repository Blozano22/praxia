// Quien tiene los dos roles de auditor no hace las dos revisiones del mismo curso: si es su auditor pedagógico, en ese curso no es de calidad
// (no recibe sus avisos, no abre la segunda revisión ni lee su conversación). En los demás cursos sigue siendo de calidad como siempre.
// Dos excepciones: que se le haya asignado también la revisión de calidad de ese curso (sql/071), o que no haya nadie más que pueda hacerla.
import { sinUsuario } from './db.js'
import { Q } from './consultas.js'

const sinMigrar = (e) => Boolean(e && (e.code === '42P01' || e.code === '42703'))
export const claveCurso = (propietarioId, proyectoId) => propietarioId + '/' + proyectoId

// Las personas que en cada curso solo cuentan como pedagógicas: [{ propietario_id, proyecto_id, usuario_id }]. Con null no se filtra por ese dato.
export async function soloPedagogicos(propietarioId = null, proyectoId = null, usuarioId = null) {
  try { return (await sinUsuario(Q.audSoloPedagogicos, [propietarioId, proyectoId === null ? null : String(proyectoId), usuarioId])).rows } catch (e) { if (sinMigrar(e)) return []; throw e }
}

// Los auditores de calidad que cuentan para un curso, de la lista de todos ([{ id, nombre }]).
export const deCalidad = (generales, dobles, propietarioId, proyectoId) => {
  const fuera = new Set(dobles.filter((x) => x.propietario_id === propietarioId && x.proyecto_id === String(proyectoId)).map((x) => x.usuario_id))
  return generales.filter((x) => !fuera.has(x.id))
}
