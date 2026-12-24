// La carpeta de cada curso en el S3 la decide SOLO Praxia: Cursos/<Programa>/<Curso>/Unidad-N/Tema-M/{Imagenes|Audios|Videos|Editables}.
// Antes cada proceso la armaba por su cuenta y, si el curso no traía programa, quedaba suelto en la raíz con el nombre del documento («7. Syllabus - …»).
// El programa y el nombre bien escrito salen del plan de estudio (lib/planEstudio.js). La carpeta se guarda (sql/060) para que no cambie si después renombran el curso
// y para que dos cursos que se llaman igual no se mezclen («Curso», «Curso-2»).
import { PLAN } from '../../plataforma-react/src/lib/planEstudio.js'

export const SIN_PROGRAMA = 'Sin-programa'
const MAX = 80 // el flujo H5P corta el programa y el curso a 80 caracteres

// Solo letras sin tilde, números, guion, guion bajo y punto (misma regla que claveSegura del servicio de plantillas); si es largo se corta en una palabra.
export function nombreCarpeta(v) {
  const s = String(v ?? '').normalize('NFD').replace(/\p{M}+/gu, '').replace(/[^A-Za-z0-9_-]+/g, '-').replace(/-{2,}/g, '-').replace(/^[-_]+|[-_]+$/g, '')
  return s.length <= MAX ? s : s.slice(0, MAX + 1).replace(/[-_][^-_]*$/, '').slice(0, MAX)
}

// «7. Syllabus - Metodologia de la Investigacion Cientifica I Ok. (1)» → «Metodologia de la Investigacion Cientifica I»
export function sinAdornos(titulo) {
  let s = String(titulo ?? '').normalize('NFC').trim(), antes
  do {
    antes = s
    s = s.replace(/\s*[-–]\s*(Google Docs|Documentos de Google)\s*$/i, '').replace(/^copia de\s+/i, '').replace(/^\d{1,3}\s*[.)-]\s*/, '').replace(/^s[iy]l+abus\b[\s:_.–-]*/i, '')
      .replace(/\.(docx?|pdf)$/i, '').replace(/\s*\(\d+\)\s*$/, '').replace(/[\s_-]+\d{6,8}$/, '').replace(/[\s_-]+ok\.?$/i, '').replace(/[\s._–-]+$/, '').trim()
  } while (s !== antes)
  return s
}

const VACIAS = new Set(['de', 'del', 'la', 'las', 'el', 'los', 'en', 'y', 'e', 'a', 'al', 'para', 'por', 'con'])
const palabras = (t) => String(t ?? '').normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').split(' ').filter((p) => p && !VACIAS.has(p))
const dentro = (a, b) => a.length > 0 && a.every((p) => b.includes(p))
const parecidos = (a, b) => dentro(a, b) || dentro(b, a)
const relleno = (v) => typeof v !== 'string' || !v.trim() || /^\s*sin (programa|nombre)\s*$/i.test(v)

// { programa, curso } listos para la ruta. `programa` queda en SIN_PROGRAMA si ni el curso ni el plan lo dicen.
export function programaYCurso(datos) {
  const d = datos || {}, info = d.info || {}
  const dicho = [info.programa, d.programa].find((v) => !relleno(v)) || ''
  const titulo = sinAdornos([info.nombre_de_la_asignatura, d.curso].find((v) => !relleno(v)) || '')
  const a = palabras(titulo), p = palabras(dicho)
  let filas = PLAN.filter((f) => { const b = palabras(f.curso); return a.join(' ') === b.join(' ') || (Math.min(a.length, b.length) > 1 && parecidos(a, b)) })
  const iguales = filas.filter((f) => palabras(f.curso).join(' ') === a.join(' '))
  if (iguales.length) filas = iguales
  if (p.length) filas = filas.filter((f) => parecidos(p, palabras(f.programa)))
  const fila = filas.length === 1 ? filas[0] : null
  // El curso no está en el plan (o hay varios): al menos el programa se escribe como en el plan, para no abrir dos carpetas del mismo.
  const delPlan = p.length ? [...new Set(PLAN.map((f) => f.programa))].filter((x) => parecidos(p, palabras(x))) : []
  return { programa: nombreCarpeta(fila ? fila.programa : delPlan.length === 1 ? delPlan[0] : dicho) || SIN_PROGRAMA, curso: nombreCarpeta(fila ? fila.curso : titulo) }
}

// Carpeta del curso: { programa, curso, ruta }. consulta(sql, valores) => Promise<{ rows }>. La primera vez la guarda; después devuelve siempre la misma,
// salvo que se hubiera guardado sin programa y ahora sí se sepa cuál es.
export async function carpetaCurso(consulta, propietarioId, proyectoId, datos) {
  const calculada = programaYCurso(datos)
  if (!calculada.curso) calculada.curso = nombreCarpeta(proyectoId) || 'Sin-nombre'
  const con = (x) => ({ programa: x.programa, curso: x.curso, ruta: `Cursos/${x.programa}/${x.curso}` })
  try {
    const guardada = (await consulta('SELECT programa, curso FROM carpetas_s3 WHERE propietario_id = $1 AND proyecto_id = $2', [propietarioId, proyectoId])).rows[0]
    if (guardada && (guardada.programa !== SIN_PROGRAMA || calculada.programa === SIN_PROGRAMA)) return con(guardada)
    for (let n = 1; n <= 50; n++) {
      const x = { programa: calculada.programa, curso: n === 1 ? calculada.curso : calculada.curso.slice(0, MAX - 3) + '-' + n }
      // Si otro curso ya usa ese nombre no devuelve fila y se prueba con el siguiente número.
      const r = (await consulta(`INSERT INTO carpetas_s3 (propietario_id, proyecto_id, programa, curso) SELECT $1, $2, $3, $4
         WHERE NOT EXISTS (SELECT 1 FROM carpetas_s3 WHERE programa = $3 AND curso = $4 AND NOT (propietario_id = $1 AND proyecto_id = $2))
        ON CONFLICT (propietario_id, proyecto_id) DO UPDATE SET programa = excluded.programa, curso = excluded.curso RETURNING programa, curso`, [propietarioId, proyectoId, x.programa, x.curso]).catch((e) => {
        if (e && e.code === '23505') return { rows: [] } // otro curso la tomó en este mismo instante
        throw e
      })).rows[0]
      if (r) return con(r)
    }
  } catch (e) {
    if (!e || !['42P01', '23503'].includes(e.code)) throw e // sin la tabla (migración 060 pendiente) o sin el curso: sirve la calculada
  }
  return con(calculada)
}

// Carpeta de un recurso dentro de la del curso: U1-T2-R3 → …/Unidad-1/Tema-2 (la presentación U1-PRES queda en …/Unidad-1). Igual que rutaOrdenada del servicio de plantillas.
export function carpetaRecurso(rutaCurso, codigo, unidad = null) {
  const c = String(codigo || ''), u = Number((/^U(\d+)/i.exec(c) || [])[1] || unidad) || 0, t = Number((/-T(\d+)/i.exec(c) || [])[1]) || 0
  return [rutaCurso, u ? 'Unidad-' + u : '', u && t ? 'Tema-' + t : ''].filter(Boolean).join('/')
}
