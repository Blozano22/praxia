// Turnos para publicar (src/pipeline/turno-publicar.js), con un reloj simulado.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { crearTurnos } from '../src/pipeline/turno-publicar.js'

const reloj = (extra = {}) => {
  let t = 1000
  const dormidas = []
  const turno = crearTurnos({ pausa: 4000, maximo: 12000, ahora: () => t, dormir: async (ms) => { dormidas.push(ms) }, ...extra })
  return { turno, dormidas, pasa: (ms) => { t += ms } }
}

test('la primera sale ya y las siguientes, separadas por la pausa', async () => {
  const { turno, dormidas } = reloj()
  for (let i = 0; i < 4; i++) assert.equal(await turno(), null)
  assert.deepEqual(dormidas, [4000, 8000, 12000])
})

test('con la fila llena dice cuánto falta y no ocupa un puesto', async () => {
  const { turno, dormidas, pasa } = reloj()
  for (let i = 0; i < 4; i++) await turno()
  assert.equal(await turno(), 5) // faltan 16 s y el tope son 12 s: 4 s, más 1 de margen
  assert.equal(await turno(), 5)
  pasa(5000)
  assert.equal(await turno(), null)
  assert.equal(dormidas.at(-1), 11000)
})

test('en segundo plano espera lo que haga falta', async () => {
  const { turno, dormidas } = reloj()
  for (let i = 0; i < 6; i++) assert.equal(await turno({ sinLimite: true }), null)
  assert.equal(dormidas.at(-1), 20000)
})

test('pasada la pausa, no se espera', async () => {
  const { turno, dormidas, pasa } = reloj()
  await turno(); pasa(4000); await turno()
  assert.deepEqual(dormidas, [])
})
