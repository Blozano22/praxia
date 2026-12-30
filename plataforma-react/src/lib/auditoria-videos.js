// Auditoría de los videos: en qué va cada uno, en palabras. Sin React: se prueba en auditoria-videos.test.mjs.
export const AUDITOR = { 1: 'el auditor pedagógico', 2: 'el auditor de calidad' }

// a: la auditoría de un borrador (null: todavía no se manda) → [clase del chip, texto]. vista: para un auditor, su nivel; el pedagógico no tiene por qué saber en qué va con calidad.
export function chipVideo(a, vista = 0) {
  if (!a) return ['sin', 'Falta mandarlo a auditoría']
  if (vista && a.nivel > vista) return ['aprobado', 'Lo aprobó']
  if (a.estado === 'aprobado') return ['aprobado', vista ? 'Lo aprobó' : 'Aprobado: falta generarlo']
  if (a.estado === 'voz') return a.vozError ? ['correccion', 'No se pudo grabar la voz'] : ['general', 'Grabando la voz']
  if (a.estado === 'correccion') return ['correccion', vista ? 'Lo están corrigiendo' : 'Por corregir']
  return ['corregido', a.nivel === 2 ? 'Con el auditor de calidad' : 'Con el auditor pedagógico']
}
// Lo que más se le corrige a la voz: solo calidad la oye.
export const RAPIDOS_VOZ = ['Pronuncia mal una palabra', 'La voz se traba', 'La voz va muy rápido', 'Falta una pausa']
// Notas del auditor que tiene el video: las que no ha enviado y las que ya le corrigieron y falta revisar.
export const cuentaNotas = (notas) => ({ nuevas: notas.filter((x) => ['nuevo', 'reabierto'].includes(x.estado)).length, porRevisar: notas.filter((x) => ['hecho', 'pendiente'].includes(x.estado)).length })

// Un curso en la lista de quien hace los videos: qué le toca hacer → { grupo, texto }. Primero lo que lo espera a él.
export const GRUPOS_CURSO = [['corregir', 'Por corregir'], ['generar', 'Aprobados por generar'], ['auditar', 'En auditoría'], ['hacer', 'Por hacer'], ['listo', 'Listos']]
export function grupoCurso({ videos: v }) {
  if (v.correccion || v.error) return 'corregir'
  if (v.aprobados) return 'generar'
  if (v.sin || v.borrador) return 'hacer'
  return v.auditoria || v.marcha ? 'auditar' : 'listo'
}
const PRIMERO = ['corregir', 'generar', 'hacer', 'auditar', 'listo']
export const ordenarCursos = (l) => [...l].sort((a, b) => PRIMERO.indexOf(grupoCurso(a)) - PRIMERO.indexOf(grupoCurso(b)) || String(a.curso || a.proyecto_id).localeCompare(String(b.curso || b.proyecto_id), 'es', { numeric: true }))
// Lo que hay en un curso, en etiquetas: [clase, texto].
export function etiquetasCurso({ videos: v }) {
  const n = (k, uno, varios) => v[k] + ' ' + (v[k] === 1 ? uno : varios)
  return [
    v.correccion && ['correccion', n('correccion', 'por corregir', 'por corregir')], v.error && ['correccion', n('error', 'con error', 'con error')], v.aprobados && ['aprobado', n('aprobados', 'aprobado por generar', 'aprobados por generar')],
    v.borrador && ['sin', n('borrador', 'por mandar a auditoría', 'por mandar a auditoría')], v.auditoria && ['corregido', n('auditoria', 'en auditoría', 'en auditoría')], v.marcha && ['general', n('marcha', 'en proceso', 'en proceso')], v.sin && ['sin', n('sin', 'sin generar', 'sin generar')]
  ].filter(Boolean)
}
