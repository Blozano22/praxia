// Cursos que pasan SIN PLANTILLAS (sql/084). Una formación que todavía no tiene diseños no puede repartir variantes, y sin ellas no se armaban las matrices.
// Con la excepción puesta (solo la administración, y solo en las formaciones de abajo):
//   - la preparación se salta (preparacion.js) y las matrices salen sin «Plantilla usada» (lanzar.js);
//   - cada recurso queda «Sin plantilla», con su guion; al elegirle un diseño de la formación (variantes.js) se genera solo ese;
//   - al quitarla el curso vuelve al paso de siempre, y lo que siga sin diseño queda pendiente para que la preparación lo reparta.
import { z } from 'zod'
import { conTransaccion, sinUsuario } from '../db.js'
import { Q } from '../consultas.js'

const FORMACIONES = { 'educacion-continua': 'Educación continua' }
export const puedeIrSinPlantillas = (formacion) => Object.hasOwn(FORMACIONES, formacion || '')
export const EsquemaSinPlantillas = z.object({ activo: z.boolean() }).strict()
// Lo que se le dice a quien prepara un curso así sin la excepción (n8n no acepta su formación): volver a intentarlo no sirve. '' en las demás formaciones.
export const comoSeguir = (formacion) => (puedeIrSinPlantillas(formacion) ? 'Todavía no hay plantillas de ' + FORMACIONES[formacion] + ' para los recursos de este curso. La administración puede dejar que pase sin ellas: en «Seguimiento», al abrir el curso.' : '')

// La excepción del curso, { formacion, nombre }, o null.
export async function excepcionDe(propietarioId, proyectoId) {
  try {
    const f = (await sinUsuario(Q.sinPlantillasLeer, [propietarioId, String(proyectoId)])).rows[0]
    return f ? { formacion: f.formacion, nombre: FORMACIONES[f.formacion] || f.formacion } : null
  } catch (e) { if (e && e.code === '42P01') return null; throw e } // migración 084 pendiente
}

export const esperanDiseno = async (propietarioId, proyectoId) => (await sinUsuario(Q.sinPlantillasEsperan, [propietarioId, String(proyectoId)])).rows[0].esperan

// Devuelven si cambió algo. El candado es el mismo con el que se reparten y se cambian las variantes.
const cambiar = (propietarioId, proyectoId, hacer) => conTransaccion(async (c) => {
  await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['asign:' + propietarioId + ':' + proyectoId])
  return hacer(c)
})
export const ponerExcepcion = ({ propietarioId, proyectoId, formacion, personaId }) => cambiar(propietarioId, proyectoId, async (c) => {
  if (!(await c.query(Q.sinPlantillasPoner, [propietarioId, proyectoId, formacion, personaId])).rowCount) return false
  await c.query(Q.sinPlantillasSoltar, [propietarioId, proyectoId, formacion]) // las variantes de otra formación (se montó con el nivel equivocado) no son de su línea gráfica
  return true
})
export const quitarExcepcion = ({ propietarioId, proyectoId }) => cambiar(propietarioId, proyectoId, async (c) => {
  const f = (await c.query(Q.sinPlantillasQuitar, [propietarioId, proyectoId])).rows[0]
  if (f) await c.query(Q.sinPlantillasPendientes, [propietarioId, proyectoId, f.formacion])
  return Boolean(f)
})

// Código → plantilla de lo que ya tiene diseño elegido. La actividad de U1-T1-R2 es U1-T1-A2.
const elegidasDe = async (propietarioId, proyectoId) =>
  new Map((await sinUsuario(Q.asignConsultar, [propietarioId, proyectoId, null, null])).rows.filter((f) => f.estado === 'asignada').map((f) => [f.codigo, f.plantilla]))
const actividadDe = (codigo) => { const n = /^(.+-T\d+)-R(\d+)$/.exec(codigo || ''); return n ? n[1] + '-A' + n[2] : '' }

// La lista del curso (ya con las filas de video vistas como su actividad) con lo que falta elegirle a cada recurso. De un video solo se hace su actividad: su diseño es el de ella.
export async function conDisenos(propietarioId, proyectoId, recursos) {
  const elegidas = await elegidasDe(propietarioId, proyectoId)
  return recursos.map((r) => {
    const deVideo = Boolean(r.actividadVideo), actividadElegida = elegidas.get(actividadDe(r.codigo)) || null
    const plantillaElegida = deVideo ? actividadElegida : elegidas.get(r.codigo) || null
    const seGenera = deVideo || String(r.generador || '').toUpperCase() === 'H5P'
    const sinPlantillaActividad = seGenera && !deVideo && Boolean(r.conActividad) && !r.tieneActividad && !actividadElegida
    return { ...r, plantillaElegida, actividadElegida, sinPlantilla: seGenera && r.estado === 'PENDIENTE' && !plantillaElegida, sinPlantillaActividad, ...(sinPlantillaActividad ? { alertaActividad: null } : {}) } // que falte la actividad no es una alerta: espera su plantilla
  })
}

// Lo que le falta al curso ({ codigo, falta }) sin las actividades a las que todavía no se les elige diseño: esas esperan, y pedirlas solo daría un error.
export async function sinActividadesPorElegir(propietarioId, proyectoId, faltan) {
  const elegidas = await elegidasDe(propietarioId, proyectoId)
  return faltan.map((x) => ({ ...x, falta: x.falta.filter((p) => p !== 'actividad' || elegidas.has(actividadDe(x.codigo))) })).filter((x) => x.falta.length)
}
