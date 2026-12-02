import { test } from 'node:test'
import assert from 'node:assert/strict'
import { textoEntregaDetenida } from '../src/guiones/entrega.js'

const cuerpo = (problemas) => JSON.stringify({ ok: false, error: 'entrega_detenida', mensaje: 'La entrega se detuvo: ' + problemas.length + ' guion(es) con problemas.', problemas })

// Detalle real del flujo (ejecución 438877), recortado por n8n a 600 caracteres.
const REAL = '9 campo(s) obligatorio(s) vacío(s): Fila con etiqueta y sin contenido: Recurso U2-T3-R2, tabla «codigo del recurso», fila 10 «Texto en pantalla». · Fila con etiqueta y sin contenido: Recurso U2-T3-R2, tabla «codigo del recurso», fila 16 «Texto en pantalla». · Fila con etiqueta y sin contenido: Recurso U2-T3-R2, tabla «codigo del recurso», fila 22 «Texto en pantalla». · Fila con etiqueta y sin contenido: Recurso U2-T3-R2, tabla «codigo del recurso», fila 29 «Texto en pantalla». · Fila con etiqueta y sin contenido: Recurso U2-T3-R2, tabla «codigo del recurso», fila 35 «Texto en pantalla». · Fila…'

test('campos vacíos: se agrupan por recurso y campo, con el consejo al final', () => {
  const t = textoEntregaDetenida(cuerpo([{ guion: 'Guion_U2_T3', url: 'https://docs.google.com/x', detalles: [REAL] }]))
  assert.equal(t, 'La entrega se detuvo: el guion Guion_U2_T3 tiene problemas.\n' +
    '• U2-T3-R2: «Texto en pantalla» quedó vacío en 5 filas (fila 10, 16, 22, 29…) y 4 campo(s) más\n' +
    'El modelo dejó campos obligatorios sin escribir. Dale «Reintentar»: suele salir bien en otro intento. Si se repite, avísanos.')
})

test('presentación sin su parte y detalles sueltos', () => {
  const t = textoEntregaDetenida(cuerpo([{ guion: 'Guion_U1_T1', detalles: ['U1-PRES: falta el enlace de la variante g-13-esp-v01 en el documento'] }]))
  assert.match(t, /^La entrega se detuvo: el guion Guion_U1_T1 tiene problemas\.\n• U1-PRES: el guion no trae esta parte \(debía usar la plantilla g-13-esp-v01\)\nRevisa que el documento/)
  const o = textoEntregaDetenida(cuerpo([{ guion: 'G', detalles: ['algo raro'] }, { guion: 'H', detalles: ['U1-T1-R1: otra cosa'] }]))
  assert.match(o, /^La entrega se detuvo: 2 guiones tienen problemas\.\n• G: algo raro\n• U1-T1-R1: otra cosa\nRevisa lo indicado/)
})

test('respeta el límite y no deja «… y N más» suelto', () => {
  const detalles = Array.from({ length: 40 }, (_, i) => 'U1-T1-R' + i + ': detalle con bastante texto para ocupar espacio en la lista')
  const t = textoEntregaDetenida(cuerpo([{ guion: 'G', detalles }]))
  assert.ok(t.length <= 580)
  assert.match(t, /\n• y \d+ problema\(s\) más en el mismo guion\nRevisa lo indicado/)
})

test('otras respuestas no se tocan', () => {
  assert.equal(textoEntregaDetenida('Workflow execution failed'), '')
  assert.equal(textoEntregaDetenida(JSON.stringify({ error: 'otro' })), '')
})
