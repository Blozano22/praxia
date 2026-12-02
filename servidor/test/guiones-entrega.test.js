import { test } from 'node:test'
import assert from 'node:assert/strict'
import { textoEntregaDetenida } from '../src/guiones/entrega.js'

const cuerpo = (problemas) => JSON.stringify({ ok: false, error: 'entrega_detenida', mensaje: 'La entrega se detuvo: ' + problemas.length + ' guion(es) con problemas.', problemas })

test('formatea una línea por detalle', () => {
  const t = textoEntregaDetenida(cuerpo([{ guion: 'Guion_U1_T1', url: 'https://docs.google.com/x', detalles: ['U1-PRES: falta el enlace de la variante g-13-esp-v01 en el documento', 'otro'] }]))
  assert.equal(t, 'La entrega se detuvo: 1 guion(es) con problemas.\n• Guion_U1_T1: U1-PRES: falta el enlace de la variante g-13-esp-v01 en el documento\n• Guion_U1_T1: otro')
})

test('recorta con «y N más» y respeta el límite', () => {
  const detalles = Array.from({ length: 40 }, (_, i) => 'detalle número ' + i + ' con bastante texto para ocupar espacio')
  const t = textoEntregaDetenida(cuerpo([{ guion: 'G', detalles }]))
  assert.ok(t.length <= 580)
  assert.match(t, /\n… y \d+ más$/)
})

test('otras respuestas no se tocan', () => {
  assert.equal(textoEntregaDetenida('Workflow execution failed'), '')
  assert.equal(textoEntregaDetenida(JSON.stringify({ error: 'otro' })), '')
})
