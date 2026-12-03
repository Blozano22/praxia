// Actividades «entregables»: se descargan (y luego se publicarán) como un H5P aparte; el recurso queda con recurso + bibliografía.
// Fuente: matriz «Matriz_IDs_recursos», hoja ACTIVIDADES_AUTOAPRENDIZAJE, columna «Actividad / Entregable» (copiada el 2026-12-03).
// Si cambia la matriz, actualizar esta lista.
export const CATEGORIAS_ENTREGABLES = new Set([
  'ACT-G-02', 'ACT-G-07', 'ACT-G-08', 'ACT-G-10', 'ACT-G-11',
  'ACT-E-09-TEC', 'ACT-E-10-TEC',
  'ACT-E-01-PRO', 'ACT-E-02-PRO', 'ACT-E-03-PRO', 'ACT-E-04-PRO', 'ACT-E-05-PRO', 'ACT-E-06-PRO', 'ACT-E-07-PRO',
  'ACT-E-09-PRO', 'ACT-E-10-PRO', 'ACT-E-11-PRO', 'ACT-E-12-PRO',
  'ACT-E-04-ESP', 'ACT-E-05-ESP', 'ACT-E-06-ESP', 'ACT-E-07-ESP', 'ACT-E-08-ESP', 'ACT-E-09-ESP', 'ACT-E-10-ESP',
  'ACT-E-11-ESP', 'ACT-E-12-ESP', 'ACT-E-13-ESP',
  'ACT-E-01-DOC', 'ACT-E-02-DOC', 'ACT-E-03-DOC', 'ACT-E-04-DOC', 'ACT-E-05-DOC', 'ACT-E-06-DOC', 'ACT-E-07-DOC',
  'ACT-E-08-DOC', 'ACT-E-09-DOC', 'ACT-E-10-DOC', 'ACT-E-11-DOC', 'ACT-E-12-DOC', 'ACT-E-13-DOC'
])

const FORMACION = { tec: 'TEC', pro: 'PRO', pre: 'PRO', esp: 'ESP', doc: 'DOC' }

// Categoría de la matriz a partir del nombre de la plantilla de actividad:
//   act-g-08-tec-c-v1 → ACT-G-08 (las generales no distinguen formación) · act-e-01-pro-c-v1 → ACT-E-01-PRO
export function categoriaActividad(plantilla) {
  const m = /^act-([ge])-(\d{2})(?:-([a-z]{3}))?(?:-|$)/.exec(String(plantilla || '').toLowerCase().trim())
  if (!m) return null
  if (m[1] === 'g') return 'ACT-G-' + m[2]
  const f = FORMACION[m[3]]
  return f ? 'ACT-E-' + m[2] + '-' + f : null
}

export function esEntregable(plantillaActividad) {
  const c = categoriaActividad(plantillaActividad)
  return !!c && CATEGORIAS_ENTREGABLES.has(c)
}

// Nombre de archivo ordenable (igual que en Drive): U1-T1-R1-Titulo_del_recurso y su entregable U1-T1-R1.1-ENTREGABLE (queda debajo al ordenar).
const slug = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60)
export function nombreArchivo({ codigo, id, titulo }, entregable = false) {
  const cod = String(codigo || id || 'recurso').replace(/[^A-Za-z0-9_-]+/g, '_').slice(0, 40) || 'recurso'
  return entregable ? cod + '.1-ENTREGABLE' : [cod, slug(titulo)].filter(Boolean).join('-')
}
