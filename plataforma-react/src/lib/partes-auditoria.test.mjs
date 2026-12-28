import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PARTES, RAPIDOS, conArticulo, nombres, partesDe, partesPedidas } from './partes-auditoria.js'

test('partes que tiene cada recurso y cómo se nombran', () => {
  assert.deepEqual(partesDe({}), ['recurso'])
  assert.deepEqual(partesDe({ tieneActividad: true, tieneBibliografia: true }), ['recurso', 'actividad', 'bibliografia'])
  assert.deepEqual(partesDe({ actividadVideo: true }), ['actividad'])
  assert.equal(nombres(['recurso', 'actividad', 'bibliografia']), 'recurso, actividad y bibliografía')
  assert.equal(conArticulo(['recurso', 'bibliografia']), 'el recurso y la bibliografía')
})

test('partes pedidas: solo las de la vuelta actual', () => {
  const mensajes = [{ id: '1', parte: 'recurso' }, { id: '2', parte: 'bibliografia' }, { id: '3', parte: 'actividad' }, { id: '4', parte: 'actividad' }]
  assert.deepEqual(partesPedidas({ estado: 'correccion', mensajes, ronda: ['2', '3', '4'] }), ['actividad', 'bibliografia'])
  assert.deepEqual(partesPedidas({ estado: 'corregido', mensajes, ronda: ['1'] }), ['recurso'])
  assert.deepEqual(partesPedidas({ estado: 'aprobado', mensajes, ronda: ['1'] }), [])
  assert.deepEqual(partesPedidas({ estado: 'correccion', mensajes: [{ id: '1', parte: null }, ...mensajes.slice(1)], ronda: ['1', '2'] }), [])
  assert.deepEqual(partesPedidas(null), [])
})

test('cada parte tiene mensajes rápidos, sin repetir', () => {
  for (const p of Object.keys(PARTES)) { assert.ok(RAPIDOS[p].length >= 4); assert.equal(new Set(RAPIDOS[p]).size, RAPIDOS[p].length) }
})
