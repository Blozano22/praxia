// «Guía de la asignatura»: OpenAI LEE los documentos (sin web) y devuelve los datos de la guía en JSON.
// Casi todo sale del SYLLABUS (datos generales, presentación, contenidos con horas, metodología); de los documentos de unidad
// («estructura») solo se le pasa la tabla de EVALUACIONES. Nada se inventa: lo que no esté en los documentos queda vacío.
import { config } from '../config.js'
import { extraerJson } from '../sustento/agente.js'

const MAX_SYLLABUS = 150000
const MAX_EVAL = 20000

// Texto del documento de unidad desde la línea «EVALUACIONES» hasta el final ('' si no la tiene).
export function seccionEvaluaciones(texto) {
  const m = /^[ \t]*evaluaciones?[ \t]*$/im.exec(String(texto || ''))
  return m ? texto.slice(m.index, m.index + MAX_EVAL) : ''
}

export function promptGuia({ syllabus, evaluaciones }) {
  return `Eres el lector de documentos académicos. Lee el SYLLABUS y las tablas de EVALUACIONES de cada unidad y extrae los datos de la guía de la asignatura.
Devuelve SOLO un objeto JSON (sin texto extra ni bloque de código) con esta forma:
{"asignatura":"","programa":"","nivel":"","creditos":"","docente":"",
 "objetivo_general":"","competencias":["..."],"justificacion":"","resultados":["..."],
 "unidades":[{"n":1,"nombre":"","temas":[{"n":1,"nombre":"","subtemas":[{"nombre":"","horas_ad":"","horas_ei":""}]}]}],
 "metodologia":[{"nombre":"","descripcion":""}],
 "evaluacion":[{"unidad":1,"actividades":[{"actividad":"","porcentaje":0}]}]}
Reglas:
- Copia el texto TAL COMO está en el documento (puedes quitar viñetas y saltos de línea). No resumas, no redactes, no inventes. Si un dato no aparece, deja "" o [].
- objetivo_general: el «Objetivo general» de la asignatura; si el syllabus no lo trae, copia el «Objetivo del programa».
- creditos: el número de créditos seguido de TODAS las horas que dé el syllabus, con esta forma: «N (Horas: T; Trabajo Directo: D; Horas de Trabajo Independiente: I)». Sin horas en el syllabus, solo el número. horas_ad = horas de acompañamiento docente; horas_ei = horas de estudio independiente del subtema (solo el número).
- competencias: las competencias del programa (o de la asignatura si no hay del programa). resultados: los resultados de aprendizaje de la asignatura, uno por elemento.
- metodologia: SOLO las «Metodología Activa de Aprendizaje» (ABC, ABP, ABPr…), una vez cada una aunque se repita por unidad. nombre = el nombre con su sigla, sin el rótulo «Metodología Activa de Aprendizaje:» (p. ej. «Aprendizaje Basado en Problemas (ABP)»); descripcion = su texto. NO incluyas recursos ni estrategias didácticas (lecturas, multimedia, audiovisuales, organización visual…).
- Si una tabla dice que un porcentaje es compartido entre varias unidades, repártelo en partes iguales entre ellas.
- Los subtemas van sin su numeración.
- evaluacion: SOLO de las tablas de EVALUACIONES de cada unidad (no del syllabus). Una actividad por fila de la tabla, en su orden, con el porcentaje como número.
  Nombra las actividades así: «Evaluación Formativa 1», «Evaluación Formativa 2»… (numeradas en orden dentro de la unidad), «Evaluación Sumativa» (numerada si hay varias) y «Actividad de Autoaprendizaje».

=== SYLLABUS ===
${String(syllabus).slice(0, MAX_SYLLABUS)}

${evaluaciones.map((e) => `=== EVALUACIONES · UNIDAD ${e.n} ===\n${e.texto || '(el documento de esta unidad no se pudo leer o no tiene tabla de evaluaciones)'}`).join('\n\n')}`
}

// OpenAI sin herramientas (sin web): un solo pedido que responde en JSON.
export async function leerConOpenAI(prompt, { fetchFn = fetch } = {}) {
  const r = await fetchFn('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + config.openaiApiKey },
    body: JSON.stringify({ model: config.openaiModelo, temperature: 0, max_completion_tokens: 16000, response_format: { type: 'json_object' }, messages: [{ role: 'user', content: prompt }] }),
    signal: AbortSignal.timeout(240000)
  })
  const d = await r.json().catch(() => null)
  if (!r.ok) throw new Error(`OpenAI ${r.status}: ${(d && d.error && d.error.message) || 'sin detalle'}`)
  const c = (d.choices && d.choices[0]) || {}
  if (c.finish_reason === 'length') throw new Error('OpenAI cortó la respuesta (syllabus demasiado largo)')
  const json = extraerJson((c.message && c.message.content) || '', '{')
  if (!json) throw new Error('OpenAI no devolvió JSON')
  return json
}

const txt = (x) => String(x ?? '').trim()
const lista = (x) => (Array.isArray(x) ? x : [])
const num = (x) => { const n = Number(String(x ?? '').replace(',', '.').replace('%', '')); return Number.isFinite(n) ? n : null }

// JSON del lector → datos limpios de la guía + avisos (sumas, unidades sin evaluación). Los totales los calcula el script, no el modelo.
export function normalizar(j, { curso = '' } = {}) {
  const avisos = []
  const unidades = lista(j.unidades).map((u, k) => ({
    n: Number(u.n) || k + 1, nombre: txt(u.nombre),
    temas: lista(u.temas).map((t, q) => ({ n: Number(t.n) || q + 1, nombre: txt(t.nombre),
      subtemas: lista(t.subtemas).map((s) => ({ nombre: txt(s.nombre).replace(/^\d{1,3}\s*[.)]\s*/, ''), horas_ad: txt(s.horas_ad), horas_ei: txt(s.horas_ei) })).filter((s) => s.nombre) })).filter((t) => t.nombre)
  })).filter((u) => u.nombre)
  const evaluacion = unidades.map((u) => {
    const e = lista(j.evaluacion).find((x) => Number(x.unidad) === u.n)
    const actividades = lista(e && e.actividades).map((a) => ({ actividad: txt(a.actividad), porcentaje: num(a.porcentaje) })).filter((a) => a.actividad)
    if (!actividades.length) avisos.push(`Unidad ${u.n}: no se encontró su tabla de evaluaciones`)
    return { unidad: u.n, actividades, total: actividades.reduce((s, a) => s + (a.porcentaje || 0), 0) }
  })
  const total = evaluacion.reduce((s, e) => s + e.total, 0)
  if (evaluacion.some((e) => e.actividades.length) && Math.abs(total - 100) > 0.01) avisos.push(`Las evaluaciones suman ${total}% en total, no 100%`)
  if (!unidades.length) avisos.push('No se reconocieron unidades en el syllabus')
  return {
    datos: {
      asignatura: txt(j.asignatura) || curso, programa: txt(j.programa), nivel: txt(j.nivel), creditos: txt(j.creditos), docente: txt(j.docente),
      objetivo_general: txt(j.objetivo_general), competencias: lista(j.competencias).map(txt).filter(Boolean), justificacion: txt(j.justificacion),
      resultados: lista(j.resultados).map(txt).filter(Boolean),
      unidades, metodologia: lista(j.metodologia).map((m) => ({ nombre: txt(m.nombre), descripcion: txt(m.descripcion) })).filter((m, k, xs) => (m.nombre || m.descripcion) && xs.findIndex((o) => o.nombre === m.nombre) === k),
      evaluacion
    },
    avisos
  }
}

// syllabus: texto del syllabus; evaluaciones: [{ n, texto }] (sección EVALUACIONES de cada documento de unidad).
export async function generarGuia({ curso, syllabus, evaluaciones }, { fetchFn = fetch } = {}) {
  return normalizar(await leerConOpenAI(promptGuia({ syllabus, evaluaciones }), { fetchFn }), { curso })
}
