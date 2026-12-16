// «Sustento epistemológico»: agente de teorías por estructura del syllabus (versión servidor de agentes-teorias/).
// Por cada tema, Claude Haiku (búsqueda web de Anthropic) y OpenAI (búsqueda web de la Responses API) buscan EN PARALELO teorías
// por subtema; un script las fusiona y puntúa (sin IA); OpenAI, sin web, elige UNA por subtema y redacta el enfoque de la unidad.
// Nada se inventa: el juez solo puede elegir entre candidatas que vio alguna búsqueda, y la cita sale de la referencia APA.
import { config } from '../config.js'

const SEC = /wikipedia|openstax|pressbooks|studylib|encyclop|scilit|bibbase|proquest|books\.google|researchgate|scribd|monografias|slideshare/i
const RANGO_ENL = [[/doi\.org/i, 0], [/jstor|wiley|springer|sciencedirect|tandfonline|oup\.com|cambridge|routledge|hbr\.org|aom\.org|journals\.|sagepub|emerald|scielo|redalyc|dialnet/i, 1], [/./, 2]]

export const norm = (s) => String(s ?? '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim()
const tokens = (t) => new Set(norm(t).split(' ').filter((w) => w.length > 4))
const calidadEnlace = (e) => (!e ? 9 : SEC.test(e) ? 5 : RANGO_ENL.find(([re]) => re.test(e))[1])
const anioDe = (ref) => (/\((\d{4})/.exec(ref || '') || [])[1] || ''

// Primer apellido de la referencia APA (o de «autores»): clave para reconocer la misma obra en las dos búsquedas.
export function apellido(x) {
  const m = /^\s*([^,(]+)/.exec(x.referencia_apa || x.autores || '')
  const p = norm(m ? m[1] : x.autores).split(' ')
  return p[p.length - 1] || ''
}

// «Jensen, M. C., & Meckling, W. H. (1976). …» → «Jensen y Meckling, 1976» (APA 7: 3 o más autores → «et al.»).
export function cita(ref) {
  const m = /^(.+?)\s\((\d{4})/.exec(ref || '')
  if (!m) return String(ref || '').split('.')[0]
  const [, autores, anio] = m
  let ap = [...autores.matchAll(/([^\s,&][^,&]*?),\s(?:[A-Z]\.\s?(?:[A-Z]\.\s?)*)/g)].map((x) => x[1].trim().replace(/^y\s+/, ''))
  if (!ap.length) ap = [autores.replace(/\.$/, '').trim()]
  const nombre = ap.length === 1 ? ap[0] : ap.length === 2 ? `${ap[0]} y ${ap[1]}` : `${ap[0]} et al.`
  return `${nombre}, ${anio}`
}

// ---------- prompts ----------
export function promptBusqueda({ curso, unidad, tema }) {
  const subs = tema.subtemas.map((s) => `${s.n}. ${s.nombre}`).join('\n')
  return `Busca en la web teorías, modelos o enfoques ACADÉMICOS que sustenten epistemológicamente cada SUBTEMA de este tema del curso «${curso}».
Unidad ${unidad.n}: ${unidad.nombre}${unidad.presentacion ? `\nPresentación de la unidad: ${unidad.presentacion.slice(0, 600)}` : ''}
TEMA ${tema.n}: ${tema.nombre}
SUBTEMAS:
${subs}

Devuelve SOLO un arreglo JSON (sin texto extra ni bloque de código). Un objeto por teoría:
{"subtema": <número del subtema>, "teoria": "nombre de la teoría o modelo", "autores": "...", "anio_obra": "AAAA", "idea": "una frase: qué explica y por qué sustenta el subtema", "referencia_apa": "referencia APA 7 de la obra primaria o fuente académica", "enlace": "URL real que viste", "verificada_en_web": true|false}
Reglas: 2 a 4 teorías por subtema que lo expliquen directamente (no teorías generales del campo); cita solo obras que viste en la búsqueda; si no pudiste confirmar una en una fuente primaria, verificada_en_web=false, pero pon en enlace la URL real de la página donde la viste (aunque sea secundaria); deja enlace vacío solo si no viste ninguna página; no inventes DOI, páginas ni citas; prefiere la obra primaria a Wikipedia o a resúmenes.`
}

const PROMPT_JUEZ = `Eres el curador académico de un curso universitario. Recibes, por tema y subtema de UNA unidad, teorías candidatas halladas en búsquedas web (cada una con un id).
Tarea:
1) Para CADA subtema elige UNA candidata (por su id): la que mejor explique ese subtema concreto. Prefiere las verificadas y las halladas por las dos búsquedas (fuente «ambas»), pero la pertinencia manda. No repitas la misma obra en dos subtemas de la unidad salvo que no haya alternativa pertinente.
2) Escribe el «enfoque epistemológico» de la unidad: UNA frase (máx. 45 palabras) que nombre los enfoques o escuelas a los que pertenecen las teorías elegidas. Solo puedes nombrar enfoques coherentes con las teorías elegidas.
Responde SOLO un objeto JSON: {"enfoque":"...","eleccion":[{"tema":<n>,"subtema":<n>,"id":"<id>"}]}`

// ---------- llamadas a los modelos (fetchFn inyectable para pruebas) ----------
// Texto JSON del modelo → arreglo u objeto; tolera texto alrededor o bloque de código.
export function extraerJson(texto, abre = '[') {
  const cierra = abre === '[' ? ']' : '}'
  const t = String(texto || '')
  const i = t.indexOf(abre); const j = t.lastIndexOf(cierra)
  if (i < 0 || j < i) return null
  try { return JSON.parse(t.slice(i, j + 1)) } catch { return null }
}

async function pedir(fetchFn, url, headers, cuerpo, ms) {
  const r = await fetchFn(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(cuerpo), signal: AbortSignal.timeout(ms) })
  const d = await r.json().catch(() => null)
  if (!r.ok) throw new Error(`${new URL(url).hostname} ${r.status}: ${(d && d.error && (d.error.message || d.error.type)) || 'sin detalle'}`)
  return d
}

// Claude Haiku con la herramienta de búsqueda web del servidor de Anthropic. Reanuda pause_turn (máx. 4 veces).
export async function buscarHaiku(prompt, { fetchFn = fetch } = {}) {
  const headers = { 'x-api-key': config.anthropicApiKey, 'anthropic-version': '2023-06-01' }
  const cuerpo = {
    model: config.anthropicModeloHaiku, max_tokens: 16000, output_config: { effort: 'low' },
    tools: [{ type: 'web_search_20260318', name: 'web_search', max_uses: 8 }],
    messages: [{ role: 'user', content: prompt }]
  }
  let d = await pedir(fetchFn, 'https://api.anthropic.com/v1/messages', headers, cuerpo, 300000)
  for (let k = 0; k < 4 && d.stop_reason === 'pause_turn'; k++) {
    cuerpo.messages.push({ role: 'assistant', content: d.content })
    if (d.container && d.container.id) cuerpo.container = d.container.id
    d = await pedir(fetchFn, 'https://api.anthropic.com/v1/messages', headers, cuerpo, 300000)
  }
  if (d.stop_reason === 'refusal') throw new Error('Haiku rechazó la búsqueda')
  // Solo el texto que viene después del último resultado de búsqueda es la respuesta final.
  const bloques = d.content || []
  const ultimo = bloques.map((b) => b.type).lastIndexOf('web_search_tool_result')
  return extraerJson(bloques.slice(ultimo + 1).filter((b) => b.type === 'text').map((b) => b.text).join('')) || []
}

// OpenAI Responses API con su herramienta de búsqueda web.
export async function buscarOpenAI(prompt, { fetchFn = fetch } = {}) {
  const d = await pedir(fetchFn, 'https://api.openai.com/v1/responses', { authorization: 'Bearer ' + config.openaiApiKey },
    { model: config.openaiModelo, tools: [{ type: 'web_search' }], input: prompt }, 300000)
  const texto = (d.output || []).filter((o) => o.type === 'message').flatMap((o) => o.content || []).filter((c) => c.type === 'output_text').map((c) => c.text).join('')
  return extraerJson(texto) || []
}

// OpenAI sin web: elige una candidata por subtema y redacta el enfoque.
export async function juzgarOpenAI(entrada, { fetchFn = fetch } = {}) {
  const d = await pedir(fetchFn, 'https://api.openai.com/v1/chat/completions', { authorization: 'Bearer ' + config.openaiApiKey }, {
    model: config.openaiModelo, response_format: { type: 'json_object' },
    messages: [{ role: 'system', content: PROMPT_JUEZ }, { role: 'user', content: JSON.stringify(entrada) }]
  }, 180000)
  return extraerJson(d.choices && d.choices[0] && d.choices[0].message && d.choices[0].message.content, '{') || {}
}

// ---------- fusión por script (sin IA) ----------
// candidatas: [{ origen: 'haiku'|'openai', ...ficha }] de UN tema → por subtema, fichas fusionadas con puntaje.
export function fusionar(tema, candidatas) {
  const validos = new Set(tema.subtemas.map((s) => s.n))
  const grupos = []
  for (const x of candidatas) {
    const n = Number(x.subtema)
    if (!validos.has(n) || !x.teoria || !x.referencia_apa) continue
    const k = apellido(x); const tk = tokens(x.teoria)
    const g = grupos.find((g) => g.n === n && g.k === k && (g.anio === anioDe(x.referencia_apa) || [...tk].some((w) => g.tk.has(w))))
    if (g) { g.m.push(x); tk.forEach((w) => g.tk.add(w)) } else grupos.push({ n, k, anio: anioDe(x.referencia_apa), tk, m: [x] })
  }
  return grupos.map((g) => {
    const origenes = new Set(g.m.map((x) => x.origen))
    const mejor = [...g.m].sort((a, b) => calidadEnlace(a.enlace) - calidadEnlace(b.enlace) || /10\.\d{4}/.test(b.referencia_apa) - /10\.\d{4}/.test(a.referencia_apa))[0]
    const enlace = String(mejor.enlace || '')
    const verificada = !!enlace && calidadEnlace(enlace) < 5 && g.m.some((x) => x.verificada_en_web === true)
    const idea = g.m.map((x) => String(x.idea || '')).sort((a, b) => b.length - a.length)[0]
    return {
      subtema: g.n, teoria: String(mejor.teoria), autores: String(mejor.autores || ''), referencia_apa: String(mejor.referencia_apa), enlace,
      idea: idea.slice(0, 300), verificada, fuente: origenes.size === 2 ? 'ambas' : [...origenes][0],
      pts: (origenes.size === 2 ? 2 : 0) + (verificada ? 1 : 0)
    }
  })
}

// Pool sencillo: corre las tareas con como máximo `n` a la vez y conserva el orden.
async function enParalelo(tareas, n) {
  const out = new Array(tareas.length); let i = 0
  await Promise.all(Array.from({ length: Math.min(n, tareas.length) }, async () => { while (i < tareas.length) { const k = i++; out[k] = await tareas[k]() } }))
  return out
}

// ---------- agente completo ----------
// unidades: [{ n, nombre, presentacion, temas: [{ n, nombre, subtemas: [{ n, nombre }] }] }]
// → { curso, unidades: [{ n, nombre, enfoque, temas: [{ n, nombre, subtemas: [{ n, nombre, teoria, cita, referencia, enlace, verificada, fuente } | sin teoría] }], referencias }], avisos }
export async function generarSustento({ curso, unidades }, { fetchFn = fetch, progreso = () => {}, alUnidad = async () => {}, paralelo = 3 } = {}) {
  const avisos = []
  const temas = unidades.flatMap((u) => u.temas.map((t) => ({ u, t })))
  let hechos = 0
  progreso({ paso: 'Buscando teorías (Claude Haiku y OpenAI)', hecho: 0, total: temas.length + unidades.length })
  const porTema = await enParalelo(temas.map(({ u, t }) => async () => {
    const prompt = promptBusqueda({ curso, unidad: u, tema: t })
    const [h, o] = await Promise.allSettled([buscarHaiku(prompt, { fetchFn }), buscarOpenAI(prompt, { fetchFn })])
    for (const [r, quien] of [[h, 'Claude Haiku'], [o, 'OpenAI']]) if (r.status === 'rejected') avisos.push(`U${u.n}-T${t.n}: ${quien} no respondió (${r.reason && r.reason.message})`)
    if (h.status === 'rejected' && o.status === 'rejected') throw new Error(`Ninguna búsqueda respondió en U${u.n}-T${t.n}: ${o.reason && o.reason.message}`)
    const cand = [...(h.value || []).map((x) => ({ ...x, origen: 'haiku' })), ...(o.value || []).map((x) => ({ ...x, origen: 'openai' }))]
    progreso({ paso: 'Buscando teorías (Claude Haiku y OpenAI)', hecho: ++hechos, total: temas.length + unidades.length })
    return fusionar(t, cand)
  }), paralelo)
  const fusion = new Map(temas.map(({ u, t }, k) => [`${u.n}-${t.n}`, porTema[k]]))

  const salida = []
  for (const u of unidades) {
    progreso({ paso: `Eligiendo teorías de la unidad ${u.n} (OpenAI)`, hecho: hechos, total: temas.length + unidades.length })
    const ids = new Map()
    const entrada = { unidad: u.nombre, temas: u.temas.map((t) => ({ tema: t.n, nombre: t.nombre, subtemas: t.subtemas.map((s) => ({ subtema: s.n, nombre: s.nombre,
      candidatas: fusion.get(`${u.n}-${t.n}`).filter((x) => x.subtema === s.n).sort((a, b) => b.pts - a.pts).map((x, q) => {
        const id = `${t.n}.${s.n}.${q + 1}`; ids.set(id, x)
        return { id, teoria: x.teoria, autores: x.autores, anio: anioDe(x.referencia_apa), idea: x.idea, fuente: x.fuente, verificada: x.verificada }
      }) })) })) }
    let juicio = {}
    try { juicio = await juzgarOpenAI(entrada, { fetchFn }) } catch (e) { avisos.push(`Unidad ${u.n}: el juez no respondió (${e.message}); se usó el mayor puntaje`) }
    const elegidas = new Map((Array.isArray(juicio.eleccion) ? juicio.eleccion : []).map((e) => [`${Number(e.tema)}.${Number(e.subtema)}`, ids.get(String(e.id))]))
    const usadas = new Set(); const refs = new Map()
    const temasU = u.temas.map((t) => ({ n: t.n, nombre: t.nombre, subtemas: t.subtemas.map((s) => {
      const opciones = fusion.get(`${u.n}-${t.n}`).filter((x) => x.subtema === s.n).sort((a, b) => b.pts - a.pts)
      let x = elegidas.get(`${t.n}.${s.n}`)
      if (!x || x.subtema !== s.n) x = opciones.find((o) => !usadas.has(cita(o.referencia_apa))) || opciones[0] // el juez no eligió una válida
      if (!x) { avisos.push(`U${u.n}-T${t.n}, subtema ${s.n}: ninguna búsqueda halló teorías`); return { n: s.n, nombre: s.nombre } }
      const c = cita(x.referencia_apa); usadas.add(c); if (!refs.has(c)) refs.set(c, x.referencia_apa)
      return { n: s.n, nombre: s.nombre, teoria: x.teoria, cita: c, referencia: x.referencia_apa, enlace: x.enlace, verificada: x.verificada, fuente: x.fuente }
    }) }))
    const enfoque = typeof juicio.enfoque === 'string' ? juicio.enfoque.trim().slice(0, 500) : ''
    const lista = { n: u.n, nombre: u.nombre, enfoque, temas: temasU, referencias: [...refs.values()].sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' })) }
    salida.push(lista)
    await alUnidad(lista, avisos.filter((a) => a.startsWith(`U${u.n}-`) || a.startsWith(`Unidad ${u.n}:`))) // se guarda ya: si el trabajo se corta después, esta unidad no se pierde
    progreso({ paso: `Unidad ${u.n} lista`, hecho: ++hechos, total: temas.length + unidades.length })
  }
  return { curso, unidades: salida, avisos }
}
