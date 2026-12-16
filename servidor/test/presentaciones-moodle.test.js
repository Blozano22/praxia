import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import JSZip from 'jszip'
import { parsearTemas, aplicarCambios } from '../src/presentaciones-moodle/parser.js'
import { iconoPara } from '../src/presentaciones-moodle/iconos.js'
import { NIVELES, nombreBase, armarHtml, armarMoodle, armarZip } from '../src/presentaciones-moodle/generador.js'

const aqui = path.dirname(fileURLToPath(import.meta.url))
const texto = fs.readFileSync(path.join(aqui, 'fixtures', 'temas-fundamentos-administracion.txt'), 'utf8')
const doc = parsearTemas(texto)

test('interpreta completo el export real de Temas', () => {
  assert.equal(doc.curso, 'Fundamentos de Administración')
  assert.equal(doc.temas.length, 8)
  assert.deepEqual(doc.temas.map((t) => t.clave), ['U1-T1', 'U1-T2', 'U1-T3', 'U1-T4', 'U2-T1', 'U2-T2', 'U2-T3', 'U2-T4'])
  assert.deepEqual(doc.temas.map((t) => t.titulo), [
    'Administración y gestión del servicio público', 'Proceso administrativo aplicado al servicio',
    'Organización institucional y enfoques administrativos', 'Recursos para la prestación del servicio de Policía',
    'Diagnóstico estratégico y gestión del cambio', 'Actores clave y su impacto en la administración estratégica',
    'Diseño y desarrollo de estrategias organizacionales', 'Seguridad y administración en contextos institucionales'
  ])
  assert.ok(doc.temas.every((t) => t.subtemas.length === 3))
  assert.ok(doc.temas.every((t) => t.estado === 'completo'))
  assert.deepEqual(doc.temas[1].avisos, ['Texto posiblemente cortado en «Aprendizaje interactivo»'])
})

test('conserva exactamente los textos del primer tema', () => {
  const t = doc.temas[0]
  assert.equal(t.intro, 'Identifique los fundamentos de la administración pública, su relación con la función administrativa y su aplicación en la prestación del servicio de Policía para generar valor a la ciudadanía.')
  assert.deepEqual(t.tarjetas, [
    { frente: 'Fundamentos de la administración pública.', resultado: 'Resultado 1', texto: 'Identifica en los manuales, guías, procesos y procedimientos de la Policía Nacional elementos para la gestión de los recursos humanos, económicos, logísticos y físicos dispuestos durante la prestación del servicio de Policía.' },
    { frente: 'Función administrativa y valor público.', resultado: 'Resultado 2', texto: 'Diseña estrategias para la ejecución de planes, proyectos y programas definidos en los procedimientos para el servicio de Policía.' }
  ])
  assert.equal(t.estrategias, 'Aprenderá mediante boletines técnicos, infografías interactivas, acordeones, lecturas diagramadas, fichas técnicas, presentaciones multimedia y actividades de autoaprendizaje basadas en casos documentados o simulados.')
  assert.deepEqual(t.info, [
    { titulo: 'Exploración conceptual', texto: 'Consulte los boletines técnicos y las lecturas para comprender los fundamentos, la finalidad y las características de la administración pública.' },
    { titulo: 'Aprendizaje interactivo', texto: 'Interactúe con las infografías, los acordeones, las fichas técnicas y las presentaciones multimedia para reconocer la aplicación de la administración pública en el servicio policial.' }
  ])
  assert.deepEqual(t.subtemas, ['Concepto, finalidad y características de la administración pública.', 'Relación entre función administrativa, servicio público y valor para la ciudadanía.', 'Aplicación de la administración en la prestación del servicio de Policía.'])
})

test('marca campos ausentes y descarta navegación completa', () => {
  const r = parsearTemas('01. Presentación\nCurso\nTema 1\nTítulo\nIntroducción\n¿Qué aprenderá?\nSiguiente →\n← Anterior | Guía del tema | Volver al inicio ↻')
  assert.equal(r.temas[0].estado, 'incompleto')
  assert.ok(r.temas[0].faltan.includes('Introducción'))
  assert.ok(!JSON.stringify(r).includes('Siguiente →'))
  assert.ok(!JSON.stringify(r).includes('Guía del tema'))
})

test('genera HTML escapado, completo y con controles únicos', () => {
  const t = structuredClone(doc.temas[0])
  t.titulo = `<script>&"'`
  const html = armarHtml(t, 'profesional')
  assert.ok(html.includes('&lt;script&gt;&amp;&quot;&#39;'))
  assert.ok(!html.includes('{{'))
  for (const id of ['t1', 't2']) {
    assert.equal((html.match(new RegExp(`id="${id}"`, 'g')) || []).length, 1)
    assert.equal((html.match(new RegExp(`for="${id}"`, 'g')) || []).length, 1)
  }
  assert.equal(nombreBase(t), 'U1_T1')
  assert.equal(NIVELES.length, 5)
})

test('muestra faltantes solo en vista previa y valida el nivel', () => {
  const t = parsearTemas('01. Presentación\nCurso\nTema 1\nTítulo').temas[0]
  assert.throws(() => armarHtml(t, 'profesional'), /Introducción/)
  assert.ok(armarHtml(t, 'profesional', { vistaPrevia: true }).includes('[FALTA: Introducción]'))
  assert.throws(() => armarHtml(doc.temas[0], 'otro'), { message: 'Nivel no válido' })
})

test('arma el envoltorio Moodle con Base64 UTF-8 y validaciones del port', () => {
  const html = armarHtml(doc.temas[0], 'tecnologico')
  const salida = armarMoodle(html)
  const b64 = /const datos="([A-Za-z0-9+/=]+)"/.exec(salida)[1]
  assert.equal(Buffer.from(b64, 'base64').toString('utf8'), html)
  assert.ok(salida.includes("sandbox','allow-scripts"))
  assert.ok(salida.includes('e.source!==marco.contentWindow'))
  assert.ok(salida.includes('diepo-pieza-v1'))
  assert.throws(() => armarMoodle('<title>x</title><p>diepo-altura-v1 fonts.googleapis.com</p>'))
})

test('crea los dos archivos de cada tema completo en el ZIP', async () => {
  const buffer = await armarZip(doc.temas, 'educacion-continua')
  const zip = await JSZip.loadAsync(buffer)
  const nombres = Object.keys(zip.files).filter((n) => !zip.files[n].dir)
  assert.equal(nombres.length, 16)
  assert.ok(nombres.includes('U1_T1.html'))
  assert.ok(nombres.includes('U2_T4_Moodle.txt'))
})

test('elige iconos válidos de forma determinista', () => {
  const a = iconoPara('Gestión de riesgos y seguridad', 't1')
  assert.equal(a, iconoPara('Gestión de riesgos y seguridad', 't1'))
  assert.match(a, /^<(?:path|circle|rect)\b/)
  assert.ok(!/fill=/i.test(a))
})

test('un texto del documento con «{{…}}» no se toma como marca de la plantilla', () => {
  const { temas } = doc
  const t = { ...temas[0], intro: 'Ojo {{SUBTEMAS}} y {{TEXTURA}}' }
  const html = armarHtml(t, 'tecnologico')
  assert.ok(html.includes('<p class="lead">Ojo {{SUBTEMAS}} y {{TEXTURA}}</p>'))
})

test('el título del iframe sale en ASCII como json.dumps de generar.py', () => {
  const txt = armarMoodle(armarHtml(doc.temas[0], 'tecnologico'))
  assert.ok(txt.includes('marco.title="Tema 1: Administraci\\u00f3n y gesti\\u00f3n del servicio p\\u00fablico";'))
})

test('aplicarCambios: completar el párrafo cortado quita el aviso; vaciar un campo lo vuelve faltante; el original no cambia', () => {
  const t = doc.temas.find((x) => x.clave === 'U1-T2')
  const antes = JSON.stringify(t)
  const ok = aplicarCambios(t, { info: [{}, { texto: t.info[1].texto + ' reconocer su aplicación en el servicio.' }] })
  assert.deepEqual(ok.avisos, [])
  assert.equal(ok.estado, 'completo')
  assert.ok(ok.info[1].texto.endsWith('en el servicio.'))
  const mal = aplicarCambios(t, { intro: '   ', subtemas: ['  Uno ', '', 'Dos'] })
  assert.equal(mal.estado, 'incompleto')
  assert.deepEqual(mal.faltan, ['Introducción'])
  assert.deepEqual(mal.subtemas, ['Uno', 'Dos'])
  assert.equal(JSON.stringify(t), antes)
  assert.ok(armarHtml(ok, 'tecnologico').includes('reconocer su aplicación en el servicio.'))
})

test('descargarDocumento con fresco ignora la caché y la renueva', async () => {
  const { descargarDocumento } = await import('../src/matriz-aula/documento-unidad.js')
  const cache = new Map()
  let n = 0
  const fetchFn = async () => new Response('version ' + (++n), { status: 200, headers: { 'content-type': 'text/plain' } })
  const url = 'https://docs.google.com/document/d/abcdefghijklmnopqrstuvwxyz123/edit'
  assert.equal((await descargarDocumento(url, { fetchFn, cache })).texto, 'version 1')
  assert.equal((await descargarDocumento(url, { fetchFn, cache })).texto, 'version 1')
  assert.equal((await descargarDocumento(url, { fetchFn, cache, fresco: true })).texto, 'version 2')
  assert.equal((await descargarDocumento(url, { fetchFn, cache })).texto, 'version 2')
})
