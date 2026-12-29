import { test } from 'node:test'
import assert from 'node:assert/strict'
import { motivoEnvioDe } from './envio-diseno.js'

const base = { sinFormacion: false, unidades: [1, 2, 3], faltan: false, guionesOk: true, envio: { matricesListas: [1, 2, 3], matricesGenerando: [] } }
test('envío a diseño: dice lo primero que falta', () => {
  const m = (x) => motivoEnvioDe({ ...base, ...x })
  assert.equal(m({}), '')
  assert.match(m({ sinFormacion: true, guionesOk: false }), /formación/)
  assert.match(m({ unidades: [] }), /no tiene unidades/)
  assert.match(m({ faltan: true, guionesOk: false }), /Apruebe todas/)
  assert.match(m({ guionesOk: false, envio: null }), /guiones/)
  assert.equal(m({ envio: { matricesListas: [1], matricesGenerando: [] } }), 'Genere la matriz de las Unidades 2 y 3.')
  assert.equal(m({ envio: { matricesListas: [1, 2], matricesGenerando: [3] } }), 'Espere a que termine la matriz de la Unidad 3.')
  assert.equal(m({ envio: { matricesListas: [1], matricesGenerando: [3] } }), 'Genere la matriz de la Unidad 2.')
  assert.match(m({ envio: null }), /Genere la matriz/) // sin saberlo no se habilita
})
