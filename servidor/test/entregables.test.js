import { test } from 'node:test'
import assert from 'node:assert/strict'
import { categoriaActividad, esEntregable, nombreArchivo } from '../src/pipeline/entregables.js'

test('categoría de la matriz desde el nombre de la plantilla de actividad', () => {
  assert.equal(categoriaActividad('act-g-08-tec-c-v1'), 'ACT-G-08')
  assert.equal(categoriaActividad('act-g-01-c-v2'), 'ACT-G-01')
  assert.equal(categoriaActividad('act-e-01-pro-c-v1'), 'ACT-E-01-PRO')
  assert.equal(categoriaActividad('ACT-E-04-ESP-P-V3'), 'ACT-E-04-ESP')
  assert.equal(categoriaActividad('g-08-c-v1'), null)
  assert.equal(categoriaActividad(null), null)
})

test('entregable según la columna «Actividad / Entregable» de la matriz', () => {
  assert.equal(esEntregable('act-g-08-tec-c-v1'), true) // Tarea
  assert.equal(esEntregable('act-g-11-doc-c-v1'), true) // Foro estructurado
  assert.equal(esEntregable('act-g-01-tec-c-v1'), false) // Emparejamiento
  assert.equal(esEntregable('act-e-01-pro-c-v1'), true) // Elaboración de guía de sensibilización
  assert.equal(esEntregable('act-e-08-pro-c-v1'), false) // Juego de roles
  assert.equal(esEntregable('act-e-01-tec-c-v1'), false) // Análisis de incidente
  assert.equal(esEntregable(''), false)
})

test('nombre de archivo ordenable: el entregable queda junto a su recurso', () => {
  assert.equal(nombreArchivo({ codigo: 'U1-T1-R1', titulo: 'Fundamentos y características' }), 'U1-T1-R1-Fundamentos_y_caracteristicas')
  assert.equal(nombreArchivo({ codigo: 'U1-T1-R1', titulo: 'Fundamentos y características' }, true), 'U1-T1-R1-Fundamentos_y_caracteristicas-ENTREGABLE')
  assert.equal(nombreArchivo({ id: 'x1' }), 'x1')
})
