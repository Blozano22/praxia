import test from 'node:test'
import assert from 'node:assert/strict'
import JSZip from 'jszip'
import { cita, fusionar, extraerJson, generarSustento, promptBusqueda } from '../src/sustento/agente.js'
import { armarDocx } from '../src/sustento/docx.js'

test('cita APA corta: uno, dos y tres o más autores; autor corporativo', () => {
  assert.equal(cita('Wilson, W. (1887). The study of administration. Political Science Quarterly, 2(2), 197–222.'), 'Wilson, 1887')
  assert.equal(cita('Jensen, M. C., & Meckling, W. H. (1976). Theory of the firm.'), 'Jensen y Meckling, 1976')
  assert.equal(cita('Lawrence, P. R., y Lorsch, J. W. (1967). Organization and environment.'), 'Lawrence y Lorsch, 1967')
  assert.equal(cita('Buzan, B., Wæver, O., & de Wilde, J. (1998). Security.'), 'Buzan et al., 1998')
  assert.equal(cita('von Bertalanffy, L. (1968). General system theory.'), 'von Bertalanffy, 1968')
  assert.equal(cita('COSO. (2017). Enterprise risk management.'), 'COSO, 2017')
})

test('extraerJson tolera texto alrededor y bloques de código', () => {
  assert.deepEqual(extraerJson('Aquí va:\n```json\n[{"a":1}]\n```'), [{ a: 1 }])
  assert.deepEqual(extraerJson('x {"b":2} y', '{'), { b: 2 })
  assert.equal(extraerJson('sin json'), null)
})

const tema = { n: 1, nombre: 'Administración pública', subtemas: [{ n: 1, nombre: 'Concepto' }, { n: 2, nombre: 'Valor público' }] }

test('fusionar une la misma obra de las dos búsquedas, prefiere el DOI y descarta lo inválido', () => {
  const f = fusionar(tema, [
    { origen: 'haiku', subtema: 2, teoria: 'Creación de valor público', autores: 'Mark Moore', referencia_apa: 'Moore, M. H. (1995). Creating public value. Harvard University Press.', enlace: 'https://es.wikipedia.org/wiki/Valor_publico', verificada_en_web: true, idea: 'corta' },
    { origen: 'openai', subtema: 2, teoria: 'Valor público (public value)', autores: 'Mark H. Moore', referencia_apa: 'Moore, M. H. (1995). Creating public value: Strategic management in government. Harvard University Press. https://doi.org/10.4159/x', enlace: 'https://doi.org/10.4159/x', verificada_en_web: true, idea: 'una idea más larga y completa' },
    { origen: 'openai', subtema: 1, teoria: 'Burocracia', referencia_apa: 'Weber, M. (1922). Economía y sociedad.', enlace: 'https://es.wikipedia.org/wiki/Burocracia', verificada_en_web: true },
    { origen: 'haiku', subtema: 9, teoria: 'Fuera de rango', referencia_apa: 'X, Y. (2000). Z.' },
    { origen: 'haiku', subtema: 1, teoria: '' }
  ])
  assert.equal(f.length, 2)
  const moore = f.find((x) => x.subtema === 2)
  assert.equal(moore.fuente, 'ambas'); assert.equal(moore.enlace, 'https://doi.org/10.4159/x'); assert.equal(moore.verificada, true)
  assert.equal(moore.pts, 3); assert.equal(moore.idea, 'una idea más larga y completa')
  const weber = f.find((x) => x.subtema === 1)
  assert.equal(weber.verificada, false, 'Wikipedia no cuenta como verificada'); assert.equal(weber.pts, 0)
})

test('promptBusqueda lleva tema, subtemas numerados y las reglas de no inventar', () => {
  const p = promptBusqueda({ curso: 'Fundamentos', unidad: { n: 1, nombre: 'U1', presentacion: '' }, tema })
  assert.match(p, /TEMA 1: Administración pública/); assert.match(p, /1\. Concepto\n2\. Valor público/); assert.match(p, /no inventes DOI/); assert.match(p, /URL real de la página donde la viste/)
})

// fetch falso: Anthropic devuelve una pausa y luego el JSON; OpenAI responde búsqueda y juez.
function fetchFalso(registro) {
  const resp = (d) => ({ ok: true, status: 200, json: async () => d })
  const ficha = (sub, ref, teoria) => ({ subtema: sub, teoria, autores: '', referencia_apa: ref, enlace: 'https://doi.org/10.1/' + sub, verificada_en_web: true, idea: 'i' })
  let pausas = 0
  return async (url, init) => {
    const b = JSON.parse(init.body); registro.push({ url, b })
    if (url.includes('anthropic')) {
      if (!pausas++) return resp({ stop_reason: 'pause_turn', content: [{ type: 'server_tool_use', id: 's1', name: 'web_search', input: {} }], container: { id: 'c1' } })
      return resp({ stop_reason: 'end_turn', content: [{ type: 'web_search_tool_result', content: [] }, { type: 'text', text: JSON.stringify([ficha(1, 'Wilson, W. (1887). The study.', 'Dicotomía'), ficha(2, 'Moore, M. H. (1995). Creating public value.', 'Valor público')]) }] })
    }
    if (url.endsWith('/responses')) return resp({ output: [{ type: 'web_search_call' }, { type: 'message', content: [{ type: 'output_text', text: JSON.stringify([ficha(1, 'Weber, M. (1978). Economy and society.', 'Burocracia'), ficha(2, 'Moore, M. H. (1995). Creating public value.', 'Valor público')]) }] }] })
    // juez: elige Weber en el subtema 1 (id 1.1.x: hay que buscarlo) y un id inexistente en el 2
    const ent = JSON.parse(b.messages[1].content)
    const weber = ent.temas[0].subtemas[0].candidatas.find((c) => c.teoria === 'Burocracia')
    return resp({ choices: [{ message: { content: JSON.stringify({ enfoque: 'Enfoque burocrático y de valor público.', eleccion: [{ tema: 1, subtema: 1, id: weber.id }, { tema: 1, subtema: 2, id: 'inventado' }] }) } }] })
  }
}

test('generarSustento: búsquedas en paralelo, reanuda pause_turn, respeta al juez y cae al mayor puntaje si elige mal', async () => {
  const registro = []; const pasos = []
  const guardadas = []
  const r = await generarSustento({ curso: 'Fundamentos', unidades: [{ n: 1, nombre: 'Administración', presentacion: '', temas: [tema] }] }, { fetchFn: fetchFalso(registro), progreso: (p) => pasos.push(p), alUnidad: async (u) => guardadas.push(u.n) })
  assert.deepEqual(guardadas, [1]) // cada unidad se entrega apenas está lista
  const u = r.unidades[0]
  assert.equal(u.enfoque, 'Enfoque burocrático y de valor público.')
  assert.equal(u.temas[0].subtemas[0].cita, 'Weber, 1978')
  assert.equal(u.temas[0].subtemas[1].cita, 'Moore, 1995', 'id inválido → candidata de mayor puntaje (las dos búsquedas)')
  assert.equal(u.temas[0].subtemas[1].fuente, 'ambas')
  assert.deepEqual(u.referencias.map(cita), ['Moore, 1995', 'Weber, 1978'])
  const ant = registro.filter((x) => x.url.includes('anthropic'))
  assert.equal(ant.length, 2); assert.equal(ant[1].b.container, 'c1'); assert.equal(ant[1].b.messages.length, 2)
  assert.equal(ant[0].b.tools[0].type, 'web_search_20260318'); assert.equal(ant[0].b.model, 'claude-haiku-5-5')
  assert.deepEqual(pasos.at(-1), { paso: 'Unidad 1 lista', hecho: 2, total: 2 })
  assert.deepEqual(r.avisos, [])
})

test('si una búsqueda falla sigue con la otra y lo avisa; si fallan las dos, error', async () => {
  const base = fetchFalso([])
  const sinOpenAI = async (url, init) => (url.endsWith('/responses') ? { ok: false, status: 429, json: async () => ({ error: { message: 'cuota' } }) } : base(url, init))
  const r = await generarSustento({ curso: 'C', unidades: [{ n: 1, nombre: 'U', temas: [tema] }] }, { fetchFn: sinOpenAI })
  assert.match(r.avisos[0], /OpenAI no respondió \(api\.openai\.com 429: cuota\)/)
  assert.equal(r.unidades[0].temas[0].subtemas[1].cita, 'Moore, 1995')
  const nada = async () => ({ ok: false, status: 500, json: async () => ({}) })
  await assert.rejects(generarSustento({ curso: 'C', unidades: [{ n: 1, nombre: 'U', temas: [tema] }] }, { fetchFn: nada }), /Ninguna búsqueda respondió/)
})

test('armarDocx produce un Word con el formato corto', async () => {
  const buf = await armarDocx({ curso: 'Fundamentos & Co', unidades: [{ n: 1, nombre: 'Administración', enfoque: 'Enfoque clásico', temas: [{ n: 1, nombre: 'Tema <uno>', subtemas: [{ n: 1, nombre: 'S', teoria: 'Burocracia', cita: 'Weber, 1978' }, { n: 2, nombre: 'S2' }] }], referencias: ['Weber, M. (1978). Economy and society.'] }] })
  const z = await JSZip.loadAsync(buf)
  const xml = await z.file('word/document.xml').async('string')
  for (const t of ['Sustento epistemológico - Unidad 1: Administración', 'Enfoque clásico', 'Tema 1.1 Tema &lt;uno&gt;', 'se sustenta en Burocracia (Weber, 1978).', 'sin teoría hallada', 'Referencias base (APA 7):', 'Fundamentos &amp; Co']) assert.ok(xml.includes(t), t)
  assert.ok(z.file('[Content_Types].xml') && z.file('_rels/.rels'))
})

test('armarHtml: acordeón por tema, escapa el contenido y marca lo no verificado', async () => {
  const { armarHtml } = await import('../src/sustento/html.js')
  const h = armarHtml({ curso: 'Curso <X>', avisos: ['U1-T1: aviso'], unidad: { n: 1, nombre: 'U & 1', enfoque: 'Enfoque', referencias: ['Taylor (1911).'], temas: [
    { n: 1, nombre: 'Tema A', subtemas: [{ n: 1, nombre: 'S1', teoria: 'Teoría <b>', cita: 'Taylor, 1911', verificada: true, enlace: 'javascript:alert(1)' }, { n: 2, nombre: 'S2' }] },
    { n: 2, nombre: 'Tema B', subtemas: [{ n: 1, nombre: 'S3', teoria: 'T3', cita: 'Fayol, 1916', verificada: false, enlace: 'https://doi.org/x' }] }] } })
  assert.equal((h.match(/<details/g) || []).length, 3) // 2 temas + referencias (cerradas)
  assert.ok(h.includes('<details class="refs">'))
  assert.ok(h.includes('<details class="tema" open>'))
  assert.ok(h.includes('class="herr"') && h.includes('data-estado="ok"') && h.includes('data-copiar=')) // barra, filtros y copiar
  assert.ok(h.includes('Curso &lt;X&gt;') && h.includes('U &amp; 1') && h.includes('Teoría &lt;b&gt;'))
  assert.ok(!h.includes('javascript:alert'))
  assert.ok(h.includes('scholar.google.com/scholar?q=') && h.includes('Buscar fuente')) // sin enlace propio: búsqueda de la obra
  assert.ok(h.includes('Sin verificar') && h.includes('Sin teoría hallada') && h.includes('href="https://doi.org/x"'))
  assert.ok(h.includes('1.2.1') && h.includes('U1-T1: aviso'))
})

test('nivel de formación: se reconoce del documento y fija la paleta del HTML', async () => {
  const { armarHtml, nivelDe } = await import('../src/sustento/html.js')
  assert.equal(nivelDe('Tecnológico'), 'tecnologico'); assert.equal(nivelDe('ESPECIALIZACIÓN'), 'especializacion')
  assert.equal(nivelDe('Educación continua'), 'educacion-continua'); assert.equal(nivelDe('Doctorado'), 'doctorado'); assert.equal(nivelDe(''), '')
  const u = { n: 1, nombre: 'U', enfoque: '', referencias: [], temas: [] }
  assert.ok(armarHtml({ curso: 'C', unidad: u, nivel: 'especializacion' }).includes('--base:#08A6CB;--brand:#06758F'))
  assert.ok(armarHtml({ curso: 'C', unidad: u, nivel: 'x' }).includes('--base:#1C45B4')) // desconocido → Profesional
})
