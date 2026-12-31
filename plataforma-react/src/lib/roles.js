// Roles de la plataforma, de mayor a menor rango. Cuando una persona tiene varios, en pantalla se muestra el de mayor rango.
export const ORDEN_ROLES = ['admin', 'coordinador', 'docente', 'disenador', 'videos', 'editor_html', 'editor_imagenes', 'generador_rubricas', 'auditor_guiones', 'auditor_general', 'auditor_unidades', 'presentador_tema', 'reporte_cursos']
// Los mismos roles por grupos, para elegirlos en «Usuarios». Un rol nuevo debe ir también aquí.
export const GRUPOS_ROLES = [
  { id: 'gestion', nombre: 'Gestión', detalle: 'Cuentas y seguimiento', roles: ['admin', 'coordinador', 'reporte_cursos'] },
  { id: 'revision', nombre: 'Revisión', detalle: 'Comprueban la calidad', roles: ['auditor_guiones', 'auditor_unidades', 'auditor_general'] },
  { id: 'contenido', nombre: 'Contenido', detalle: 'Preparan el curso', roles: ['docente', 'generador_rubricas', 'presentador_tema'] },
  { id: 'diseno', nombre: 'Diseño', detalle: 'Recursos y plantillas', roles: ['disenador', 'videos', 'editor_html', 'editor_imagenes'] }
]
export const NOMBRE_ROL = { admin: 'Administrador', coordinador: 'Coordinador', docente: 'Docente', disenador: 'Diseñador', videos: 'Videos', editor_html: 'Editor HTML', editor_imagenes: 'Editor de imágenes', generador_rubricas: 'Generador de rúbricas', presentador_tema: 'Presentación de tema', auditor_guiones: 'Auditor de guiones', auditor_unidades: 'Auditor pedagógico', auditor_general: 'Auditor de calidad', reporte_cursos: 'Reporte de cursos' }

// Roles de la persona ordenados por rango (los desconocidos van al final).
export const ordenarRoles = (roles = []) => [...roles].sort((a, b) => {
  const ia = ORDEN_ROLES.indexOf(a), ib = ORDEN_ROLES.indexOf(b)
  return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib)
})

// { principal, otros, todos }: el rol de mayor rango, cuántos más tiene y la lista completa con nombres (para el aviso al pasar el cursor).
export function resumenRoles(roles = []) {
  const ord = ordenarRoles(roles)
  return { principal: ord[0] || 'docente', otros: Math.max(0, ord.length - 1), todos: ord.map((r) => NOMBRE_ROL[r] || r).join(' · ') }
}
