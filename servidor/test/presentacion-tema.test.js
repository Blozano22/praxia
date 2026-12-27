// Generador de la «Presentación de tema» de estructura nueva (2 pantallas, 3 tarjetas).
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import JSZip from 'jszip'
import { parsearTemas } from '../src/presentaciones-moodle/parser.js'
import { NIVELES_TEMA, armarTema, avisosTema, armarHtmlTema, armarZipTemas } from '../src/presentaciones-moodle/generador-tema.js'

const aqui = path.dirname(fileURLToPath(import.meta.url))
const doc = parsearTemas(fs.readFileSync(path.join(aqui, 'fixtures', 'temas-fundamentos-administracion.txt'), 'utf8'))
const cambios = { subtemas: [{ reverso: 'R1' }, { reverso: 'R2' }, { reverso: 'R3' }], estrategia: 'Mediante ABC.', pasos: ['Encontrarás a.', 'Luego b.', 'Finalmente c.'] }
const listo = (i = 0, extra = {}) => armarTema(doc.temas[i], { ...cambios, ...extra })
const veces = (s, re) => (s.match(re) || []).length

test('los 8 temas salen del documento; lo que no tiene fuente queda vacío y en faltan', () => {
  const temas = doc.temas.map((t) => armarTema(t))
  assert.equal(temas.length, 8)
  const t = temas[0]
  assert.equal(t.clave, 'U1-T1')
  assert.equal(t.subtemas[0].titulo, 'Concepto, finalidad y características de la administración pública')
  assert.deepEqual([t.subtemas[0].reverso, t.estrategia, t.pasos, t.aplicacion], ['', '', ['', '', ''], ''])
  assert.equal(t.estado, 'incompleto')
  assert.deepEqual(t.faltan, ['Subtema 1 (reverso)', 'Subtema 2 (reverso)', 'Subtema 3 (reverso)', 'Estrategia de aprendizaje', 'Paso 1 («Encontrarás…»)', 'Paso 2 («Luego…»)', 'Paso 3 («Finalmente…»)'])
  assert.ok(doc.temas.every((_, i) => listo(i).estado === 'listo'))
})

test('fragmento de 2 pantallas y 3 tarjetas, con los colores de cada nivel y sin marcas ni recursos externos', () => {
  assert.deepEqual(Object.keys(NIVELES_TEMA), ['tecnologico', 'profesional', 'especializacion', 'doctorado'])
  for (const [id, n] of Object.entries(NIVELES_TEMA)) {
    const html = armarHtmlTema(listo(), id)
    assert.ok(html.startsWith('<!--') && !/<!doctype|<html|<head|<body/i.test(html.replace(/<!--[\s\S]*?-->/g, '')))
    assert.ok(!html.includes('{{'))
    assert.equal(veces(html, /<section class="mp-slide/g), 2)
    assert.equal(veces(html, /<button class="mp-flip-card"/g), 3)
    assert.equal(veces(html, /<span class="mp-topic-number">/g), 3)
    assert.ok(html.includes(`--mp-navy: ${n.navy};`) && html.includes(`--mp-teal: ${n.teal};`) && html.includes(`--mp-accent: ${n.acento};`) && html.includes(`linear-gradient(110deg, ${n.fondo})`))
    assert.ok(!/base64|https?:\/\/(?!www\.w3\.org)|@import|fonts\.googleapis/i.test(html.replace(/<!--[\s\S]*?-->/g, '')))
    assert.equal(html.includes('rgba(203,255,1'), id === 'tecnologico')
    assert.equal(html.includes('rgba(21,27,59,.34)'), id === 'especializacion')
  }
  assert.throws(() => armarHtmlTema(listo(), 'educacion-continua'), { message: 'Nivel no válido' })
})

test('la línea de aplicación y sus estilos solo salen si el tema la trae', () => {
  const sin = armarHtmlTema(listo(), 'tecnologico')
  assert.ok(!sin.includes('mp-apply'))
  const con = armarHtmlTema(listo(0, { aplicacion: 'usar en el servicio.' }), 'tecnologico')
  assert.ok(con.includes('<strong>Aplicación al servicio:</strong> usar en el servicio.</p>'))
  assert.ok(con.includes('.mp-presentation .mp-apply {'))
})

test('escapa lo escrito y no reinterpreta marcas', () => {
  const html = armarHtmlTema(listo(0, { titulo: '<script>&"\'', intro: 'Ojo {{PASOS}} $& $1' }), 'doctorado')
  assert.ok(html.includes('<h1>&lt;script&gt;&amp;&quot;&#39;</h1>'))
  assert.ok(html.includes('Ojo {{PASOS}} $&amp; $1</p>'))
})

test('incompleto: sin vista previa falla; la vista previa es un documento que marca lo que falta', () => {
  const t = armarTema(doc.temas[0])
  assert.throws(() => armarHtmlTema(t, 'profesional'), /reverso/)
  const html = armarHtmlTema(t, 'profesional', { vistaPrevia: true })
  assert.ok(html.startsWith('<!doctype html>'))
  assert.ok(html.includes('[FALTA: Subtema 1 (reverso)]') && html.includes('[FALTA: Estrategia de aprendizaje]'))
})

test('un número de subtemas distinto de 3 queda incompleto; avisa si un paso no arranca como debe', () => {
  const origen = { ...doc.temas[0], subtemas: ['a', 'b', 'c', 'd'] }
  assert.equal(armarTema(origen, cambios).estado, 'incompleto')
  assert.equal(armarTema(origen, { ...cambios, subtemas: ['x', 'y', 'z'].map((titulo) => ({ titulo, reverso: 'r' })) }).estado, 'listo')
  assert.ok(armarTema({ ...origen, subtemas: ['a', 'b'] }, cambios).faltan.includes('Subtema 3 (título)'))
  assert.deepEqual(avisosTema(listo()), [])
  assert.deepEqual(avisosTema(listo(0, { pasos: ['Otro', 'Luego b', 'Finalmente c'] })), ['El paso 1 debería empezar por «Encontrarás».'])
})

test('formato nuevo del documento: 8 temas listos sin escribir nada', () => {
  const texto = fs.readFileSync(path.join(aqui, 'fixtures', 'temas-formato-nuevo.txt'), 'utf8')
  const nuevo = parsearTemas(texto)
  const temas = nuevo.temas.map((t) => armarTema(t))
  assert.equal(nuevo.curso, 'Fundamentos de Administración')
  assert.deepEqual(temas.map((t) => t.clave), ['U1-T1', 'U1-T2', 'U1-T3', 'U1-T4', 'U2-T1', 'U2-T2', 'U2-T3', 'U2-T4'])
  assert.deepEqual(temas.flatMap((t) => [...t.faltan, ...avisosTema(t)]), [])
  assert.ok(temas.every((t) => t.estado === 'listo' && t.subtemas.length === 3 && t.pasos.length === 3 && t.pasos.every(Boolean)))
  assert.deepEqual(temas.filter((t) => t.aplicacion).map((t) => t.clave), ['U2-T2', 'U2-T3', 'U2-T4'])
  // nada se pierde ni se reescribe: estrategia, reversos y los 3 pasos unidos están tal cual en el documento
  const plano = texto.replace(/\s+/g, ' ')
  for (const t of temas) for (const x of [t.intro, t.estrategia, t.pasos.join(' '), ...t.subtemas.flatMap((s) => [s.titulo, s.reverso])]) assert.ok(plano.includes(x), x)
  assert.ok(temas[0].subtemas[0].reverso.startsWith('Reconocerás qué caracteriza'))
  // sin el encabezado «Unidad 2.» la numeración reiniciada sigue separando las unidades
  assert.deepEqual(parsearTemas(texto.replace(/^Unidad 2\..*$/m, '')).temas.map((t) => t.clave), temas.map((t) => t.clave))
})

test('el ZIP lleva solo los temas completos, en sus carpetas', async () => {
  const temas = [listo(0), armarTema(doc.temas[1]), listo(4)]
  const zip = await JSZip.loadAsync(await armarZipTemas(temas, 'especializacion'))
  assert.deepEqual(Object.keys(zip.files).filter((n) => !zip.files[n].dir), ['Unidad-1/Tema-1/HTML/U1_T1-Presentacion.html', 'Unidad-2/Tema-1/HTML/U2_T1-Presentacion.html'])
  await assert.rejects(armarZipTemas([armarTema(doc.temas[0])], 'tecnologico'), /No hay temas completos/)
})
