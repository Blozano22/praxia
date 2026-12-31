import test from 'node:test'
import assert from 'node:assert/strict'
import { generarGuia, normalizar, promptGuia, seccionEvaluaciones } from '../src/guia/agente.js'
import { armarGuia } from '../src/guia/html.js'

const HAIKU = {
  asignatura: 'Fundamentos de Administración', programa: 'Tecnología en Gestión del Servicio de Policía', nivel: 'Tecnológico', creditos: '2',
  objetivo_general: 'Formar profesionales.', competencias: ['Analiza y aplica planes.'], justificacion: 'La asignatura <fortalece> la gestión.',
  resultados: ['Identifica elementos.', 'Diseña estrategias.'],
  unidades: [
    { n: 1, nombre: 'Fundamentos administrativos', temas: [{ n: 1, nombre: 'Administración pública', subtemas: [{ nombre: '1. Concepto', horas_ad: '1', horas_ei: '3' }, { nombre: 'Valor público', horas_ad: 2, horas_ei: 2 }] }] },
    { n: 2, nombre: 'Administración estratégica', temas: [{ n: 1, nombre: 'Diagnóstico', subtemas: [{ nombre: 'Entorno', horas_ad: '1', horas_ei: '3' }] }] }
  ],
  metodologia: [{ nombre: 'Aprendizaje Basado en Problemas (ABP)', descripcion: 'Los estudiantes analizan.' }],
  evaluacion: [
    { unidad: 1, actividades: [{ actividad: 'Evaluación Formativa 1', porcentaje: 15 }, { actividad: 'Evaluación Formativa 2', porcentaje: '10%' }, { actividad: 'Evaluación Sumativa', porcentaje: 15 }, { actividad: 'Actividad de Autoaprendizaje', porcentaje: 5 }] },
    { unidad: 2, actividades: [{ actividad: 'Evaluación Formativa 1', porcentaje: 10 }, { actividad: 'Evaluación Formativa 2', porcentaje: 10 }, { actividad: 'Evaluación Sumativa', porcentaje: 30 }, { actividad: 'Actividad de Autoaprendizaje', porcentaje: 5 }] }
  ]
}

test('seccionEvaluaciones corta desde la línea EVALUACIONES', () => {
  assert.equal(seccionEvaluaciones('Tema 1: x\nEVALUACIONES\nFormativa\n15%'), 'EVALUACIONES\nFormativa\n15%')
  assert.equal(seccionEvaluaciones('sin tabla de evaluaciones aquí'), '')
})

test('promptGuia lleva el syllabus, cada unidad y avisa la unidad sin tabla', () => {
  const p = promptGuia({ syllabus: 'TEXTO SYLLABUS', evaluaciones: [{ n: 1, texto: 'EVALUACIONES\nFormativa' }, { n: 2, texto: '' }] })
  assert.match(p, /TEXTO SYLLABUS/); assert.match(p, /UNIDAD 1 ===\nEVALUACIONES/); assert.match(p, /UNIDAD 2 ===\n\(el documento/)
  assert.match(p, /No resumas, no redactes, no inventes/)
})

test('normalizar: totales por script, quita numeración de subtemas y avisa sumas que no dan 100', () => {
  const { datos, avisos } = normalizar(HAIKU)
  assert.deepEqual(datos.evaluacion.map((e) => e.total), [45, 55])
  assert.equal(datos.unidades[0].temas[0].subtemas[0].nombre, 'Concepto')
  assert.deepEqual(avisos, [])
  const mal = normalizar({ ...HAIKU, evaluacion: [HAIKU.evaluacion[0]] })
  assert.deepEqual(mal.avisos, ['Unidad 2: no se encontró su tabla de evaluaciones', 'Las evaluaciones suman 45% en total, no 100%'])
})

test('generarGuia llama a OpenAI una vez y arma el HTML con las 5 secciones, escapado', async () => {
  let pedidos = 0
  const fetchFn = async (url, op) => {
    pedidos++
    assert.equal(url, 'https://api.openai.com/v1/chat/completions')
    assert.ok(!JSON.parse(op.body).tools, 'el lector solo lee: sin búsqueda web')
    return { ok: true, json: async () => ({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(HAIKU) } }] }) }
  }
  const { datos } = await generarGuia({ curso: 'X', syllabus: 's', evaluaciones: [] }, { fetchFn })
  assert.equal(pedidos, 1)
  const h = armarGuia(datos)
  for (const id of ['datos', 'proposito', 'contenidos', 'metodologia', 'evaluacion']) assert.match(h, new RegExp(`<section class="block" id="${id}">`))
  assert.match(h, /<title>Fundamentos de Administración · Recurso Moodle<\/title>/)
  assert.match(h, /La asignatura &lt;fortalece&gt; la gestión/)
  assert.match(h, /<th scope="col">Unidad 2<\/th>/); assert.match(h, /<td>Total por unidad<\/td><td><div class="barcell"><b>45%<\/b>/)
  assert.match(h, /id="unit2" role="tabpanel" aria-labelledby="tab2" hidden/)
  assert.ok(!/\{\{[A-Z]+\}\}/.test(h), 'no quedan marcas de la plantilla')
  assert.ok(!/Última modificación/.test(h), 'sin fecha de modificación')
  assert.match(h, /<div id="diepo-guide">/); assert.match(h, /class="fs-btn"/)
  assert.equal(h.match(/<details class="section-acc" open>/g).length, 5)
  assert.ok(!/Fundamentos administrativos para|Policía Nacional|15:34/.test(h), 'sin contenido del ejemplo')
})

test('OpenAI sin JSON o cortado: error claro', async () => {
  const resp = (d) => async () => ({ ok: true, json: async () => d })
  await assert.rejects(generarGuia({ syllabus: 's', evaluaciones: [] }, { fetchFn: resp({ choices: [{ finish_reason: 'stop', message: { content: 'no sé' } }] }) }), /no devolvió JSON/)
  await assert.rejects(generarGuia({ syllabus: 's', evaluaciones: [] }, { fetchFn: resp({ choices: [{ finish_reason: 'length', message: { content: '' } }] }) }), /cortó la respuesta/)
})

test('armarGuia: 8 unidades, datos vacíos como «—» y marcas en los datos sin reprocesar', () => {
  const unidades = Array.from({ length: 8 }, (_, k) => ({ n: k + 1, nombre: 'U' + k, temas: k ? [{ n: 1, nombre: 'T', subtemas: [] }] : [] }))
  const h = armarGuia({ asignatura: '{{PANELES}} $&', competencias: [], resultados: [], metodologia: [], unidades, evaluacion: unidades.map((u) => ({ unidad: u.n, actividades: [], total: 0 })) })
  assert.match(h, /<td>\{\{PANELES\}\} \$&amp;<\/td>/)
  assert.match(h, /id="unit8" role="tabpanel"/); assert.match(h, /<th scope="col" style="width:6.75%">Unidad 8<\/th>/)
  assert.match(h, /Tema 0 de 0/); assert.match(h, /<p>—<\/p>/)
})

test('armarGuia: colores de la línea gráfica según el nivel del curso', () => {
  const d = { nivel: 'Educación continua', competencias: [], resultados: [], metodologia: [], unidades: [], evaluacion: [] }
  const h = armarGuia(d)
  assert.match(h, /--navy:#013C56;--teal:#278393;/)
  assert.match(h, /--grad:linear-gradient\(90deg,#013C56,#18587C,#278393,#1AA1A8\)/)
  assert.match(armarGuia({ ...d, nivel: 'Doctorado' }), /--navy:#151B3B;--teal:#14A4C9;/)
  assert.match(armarGuia({ ...d, nivel: '' }), /--navy:#142749;--teal:#00665F;/)
  assert.ok(!/#00665F|#142749|rgba\(0,102,95/.test(h), 'no quedan colores de Tecnología en otro nivel')
})
