import test from 'node:test'
import assert from 'node:assert/strict'
import { pidePolicias } from './sin-policias.js'

test('detecta que se piden policías', () => {
  for (const t of ['Un policía atiende a una mujer', 'Dos POLICIAS en la calle', 'Personal uniformado en fila', 'Una patrulla estacionada', 'Agentes de tránsito en un retén', 'Estación de Policía al amanecer', 'Sin armas, con un policía']) assert.equal(pidePolicias(t), true, t)
})
test('no se confunde con otras palabras ni con «sin policías»', () => {
  for (const t of ['', null, 'Políticas públicas en un tablero', 'Un microscopio y una copia', 'Agentes químicos en frascos', 'Niños con uniforme escolar', 'Una plaza, sin policías ni patrullas', 'Una plaza sin ningún policía']) assert.equal(pidePolicias(t), false, String(t))
})
