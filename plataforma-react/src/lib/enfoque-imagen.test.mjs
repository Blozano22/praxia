import test from 'node:test'
import assert from 'node:assert/strict'
import { leerEnfoque, quitarEnfoque, ponerEnfoque, SCRIPT_ENFOQUE } from './enfoque-imagen.js'

const U = 'https://x.com/foto.jpg'
const drive = 'https://drive.google.com/thumbnail?id=AAA&sz=w1000'

test('leerEnfoque: con y sin fragmento', () => {
  assert.equal(leerEnfoque(U), null)
  assert.equal(leerEnfoque(''), null)
  assert.equal(leerEnfoque(null), null)
  assert.deepEqual(leerEnfoque(U + '#enfoque=50,30'), { x: 50, y: 30 })
  assert.deepEqual(leerEnfoque(U + '#enfoque=50,30#escena'), { x: 50, y: 30 })
  assert.deepEqual(leerEnfoque(U + '#escena&enfoque=7,93'), { x: 7, y: 93 })
  assert.deepEqual(leerEnfoque(drive + '#enfoque=0,100'), { x: 0, y: 100 })
  assert.equal(leerEnfoque(U + '?enfoque=10,10'), null) // solo cuenta en el fragmento
})
test('leerEnfoque limita a 0-100', () => {
  assert.deepEqual(leerEnfoque(U + '#enfoque=150,999'), { x: 100, y: 100 })
})
test('quitarEnfoque', () => {
  assert.equal(quitarEnfoque(U), U)
  assert.equal(quitarEnfoque(U + '#enfoque=50,30'), U)
  assert.equal(quitarEnfoque(U + '#enfoque=50,30#escena'), U + '#escena')
  assert.equal(quitarEnfoque(U + '#escena&enfoque=50,30'), U + '#escena')
  assert.equal(quitarEnfoque(drive + '#enfoque=1,2'), drive)
  assert.equal(quitarEnfoque(U + '#otra'), U + '#otra')
})
test('ponerEnfoque', () => {
  assert.equal(ponerEnfoque(U, 50, 30), U + '#enfoque=50,30')
  assert.equal(ponerEnfoque(U + '#enfoque=10,10', 20, 80), U + '#enfoque=20,80') // reemplaza, no duplica
  assert.equal(ponerEnfoque(U + '#escena', 20, 80), U + '#escena&enfoque=20,80')
  assert.equal(ponerEnfoque(drive, 0, 100), drive + '#enfoque=0,100')
  assert.equal(ponerEnfoque(U, 33.6, 12.2), U + '#enfoque=34,12')
  assert.equal(ponerEnfoque(U, -5, 140), U + '#enfoque=0,100')
})
test('50,50 es el centro: sin fragmento', () => {
  assert.equal(ponerEnfoque(U + '#enfoque=10,10', 50, 50), U)
  assert.equal(ponerEnfoque(U + '#escena&enfoque=10,10', 50, 50), U + '#escena')
  assert.equal(ponerEnfoque(U, 50, 50), U)
  assert.equal(ponerEnfoque(U, 49.6, 50.4), U) // redondea antes de comparar
})
test('ida y vuelta', () => {
  const v = ponerEnfoque(drive, 12, 88)
  assert.deepEqual(leerEnfoque(v), { x: 12, y: 88 })
  assert.equal(quitarEnfoque(v), drive)
})
test('SCRIPT_ENFOQUE es JavaScript válido', () => {
  assert.doesNotThrow(() => new Function(SCRIPT_ENFOQUE))
  assert.ok(SCRIPT_ENFOQUE.includes('imagen_caja'))
})
