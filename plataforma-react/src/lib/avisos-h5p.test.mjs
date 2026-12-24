import test from 'node:test'
import assert from 'node:assert/strict'
import { pendientesPorTope, omitidasDe, soloDesactualizados, motivoAlerta, detalleFaltantes } from './avisos-h5p.js'

const plan = { omitidas: Array.from({ length: 18 }, () => ({ motivo: 'supera_maximo' })) }

test('pendientesPorTope: el resumen final manda sobre el plan del primer lote', () => {
  assert.equal(pendientesPorTope({ estado: 'terminada', plan, resumen: { pendientes_restantes: 0 } }), 0)
  assert.equal(pendientesPorTope({ estado: 'terminada', plan, resumen: { pendientes_restantes: 5 } }), 5)
  assert.equal(pendientesPorTope({ estado: 'terminada', plan, resumen: {} }), 18)
  assert.equal(pendientesPorTope({ estado: 'en_curso', plan }), 0)
})
test('soloDesactualizados: lo que ya cubre «Completar» no sale en otra tarjeta', () => {
  const desactualizados = { total: 2, codigos: ['U1-T1-R2', 'U1-VI'], costoEstimadoUsd: 1 }
  assert.equal(soloDesactualizados({ desactualizados, completar: [{ codigo: 'U1-T1-R2' }, { codigo: 'U1-VI' }] }), null)
  const x = soloDesactualizados({ desactualizados, completar: [{ codigo: 'U1-T1-R2' }] })
  assert.deepEqual([x.total, x.codigos, x.costoEstimadoUsd], [1, ['U1-VI'], undefined])
  assert.equal(soloDesactualizados({ desactualizados, completar: [] }).costoEstimadoUsd, 1)
  assert.equal(soloDesactualizados(null), null)
})
test('motivoAlerta: en palabras claras también con alertas viejas', () => {
  assert.equal(motivoAlerta('ALERTA actividad no generada: se creó, pero no se entregó: al abrir casi no se ve texto; regenere el recurso'), 'se creó, pero no se entregó: al abrir casi no se ve texto')
  assert.ok(!/render|roto/.test(motivoAlerta('ALERTA actividad no generada: render: render vacío/roto: texto visible | guion: x; regenere el recurso')))
  assert.equal(motivoAlerta(null), '')
})
test('detalleFaltantes: qué falta y el motivo solo si falta la actividad', () => {
  const r = [{ codigo: 'A', alertaActividad: 'ALERTA actividad no generada: sin tipo; regenere el recurso' }, { codigo: 'B', alertaActividad: 'vieja' }]
  assert.deepEqual(detalleFaltantes([{ codigo: 'A', falta: ['actividad', 'bibliografia'] }, { codigo: 'B', falta: ['bibliografia'] }], r), [
    { codigo: 'A', falta: 'Falta la actividad y la bibliografía', motivo: 'Actividad: sin tipo' }, { codigo: 'B', falta: 'Falta la bibliografía', motivo: '' }])
  assert.deepEqual(detalleFaltantes([{ codigo: 'V', falta: ['actividad'], video: true }], []), [{ codigo: 'V', falta: 'Falta la actividad de este video', motivo: '' }])
})
test('omitidasDe: lo del tope no cuenta como omitido si ya no queda nada pendiente', () => {
  const p = { omitidas: [...plan.omitidas, { motivo: 'sin_guion' }] }
  assert.equal(omitidasDe({ estado: 'terminada', plan: p, resumen: { pendientes_restantes: 0 } }).length, 1)
  assert.equal(omitidasDe({ estado: 'terminada', plan: p, resumen: { pendientes_restantes: 3 } }).length, 19)
  assert.equal(omitidasDe({ estado: 'en_curso', plan: p, resumen: { pendientes_restantes: 0 } }).length, 19)
  assert.deepEqual(omitidasDe({ estado: 'terminada' }), [])
})
