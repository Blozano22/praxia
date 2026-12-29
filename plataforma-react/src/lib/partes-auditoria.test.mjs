import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PARTES, RAPIDOS, conArticulo, falta, nombres, partesDe, partesPedidas, porPartes, siguienteParte, sinAprobar, yaEnviado } from './partes-auditoria.js'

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

test('cada parte se aprueba por separado', () => {
  const r = { tieneActividad: true, tieneBibliografia: true, auditoria: { nivel: 1, estado: 'correccion', partes: { recurso: 'aprobada', actividad: 'correccion', bibliografia: 'sin' } } }
  assert.deepEqual(porPartes(r, 1).map((x) => x.p + ': ' + x.texto), ['recurso: Aprobado', 'actividad: Corrección pedida', 'bibliografia: Por revisar'])
  for (const [x, vista] of [[r, 2], [{ ...r, auditoria: { ...r.auditoria, partes: undefined } }, 1], [{ auditoria: { nivel: 1, partes: { recurso: 'sin' } } }, 1], [{}, 1], [null, 1]]) assert.deepEqual(porPartes(x, vista), [])
  const { partes } = r.auditoria
  assert.deepEqual(sinAprobar(partes), ['actividad', 'bibliografia'])
  assert.deepEqual([siguienteParte(partes, 'recurso'), siguienteParte(partes, 'bibliografia')], ['bibliografia', '']) // la que espera al diseñador no le toca
  assert.equal(siguienteParte({ recurso: 'cambio', actividad: 'aprobada', bibliografia: 'aprobada' }, 'bibliografia'), 'recurso')
  assert.deepEqual([siguienteParte(undefined, 'recurso'), sinAprobar(undefined)], ['', []])
  assert.deepEqual([falta(['actividad']), falta(['actividad', 'bibliografia'])], ['Falta la actividad.', 'Faltan la actividad y la bibliografía.'])
})

test('cada parte tiene mensajes rápidos, sin repetir', () => {
  for (const p of Object.keys(PARTES)) { assert.ok(RAPIDOS[p].length >= 4); assert.equal(new Set(RAPIDOS[p]).size, RAPIDOS[p].length) }
})

test('lo que el pedagógico ya envió a calidad queda aprobado solo para él', () => {
  assert.equal(yaEnviado({ nivel: 2, estado: 'correccion' }, 1), true)
  assert.equal(yaEnviado({ nivel: 1 }, 1), false)
  assert.equal(yaEnviado({ nivel: 2 }, 2), false)
  assert.equal(yaEnviado({ nivel: 2 }, false), false) // el diseñador
  assert.equal(yaEnviado(null, 1), false)
})
