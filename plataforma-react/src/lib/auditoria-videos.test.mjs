import test from 'node:test'
import assert from 'node:assert/strict'
import { chipVideo, cuentaNotas, etiquetasCurso, grupoCurso, ordenarCursos } from './auditoria-videos.js'

const v = (x) => ({ total: 4, sin: 0, marcha: 0, borrador: 0, auditoria: 0, correccion: 0, aprobados: 0, listos: 0, error: 0, ...x })

test('en qué va un video: para quien lo hace y para cada auditor', () => {
  assert.equal(chipVideo(null)[1], 'Falta mandarlo a auditoría')
  assert.equal(chipVideo({ estado: 'con_auditor', nivel: 1 })[1], 'Con el auditor pedagógico')
  assert.equal(chipVideo({ estado: 'con_auditor', nivel: 2 })[1], 'Con el auditor de calidad')
  assert.deepEqual(chipVideo({ estado: 'correccion', nivel: 2 }), ['correccion', 'Por corregir'])
  assert.equal(chipVideo({ estado: 'aprobado', nivel: 2 })[1], 'Aprobado: falta generarlo')
  assert.equal(chipVideo({ estado: 'correccion', nivel: 2 }, 1)[1], 'Lo aprobó', 'al pedagógico no se le dice en qué va con calidad')
  assert.equal(chipVideo({ estado: 'correccion', nivel: 1 }, 1)[1], 'Lo están corrigiendo')
  assert.equal(chipVideo({ estado: 'voz', nivel: 2 })[1], 'Grabando la voz')
  assert.deepEqual(chipVideo({ estado: 'voz', nivel: 2, vozError: 'x' }), ['correccion', 'No se pudo grabar la voz'])
  assert.equal(chipVideo({ estado: 'voz', nivel: 2 }, 1)[1], 'Lo aprobó')
})
test('notas sin enviar y por revisar', () => {
  assert.deepEqual(cuentaNotas(['nuevo', 'reabierto', 'hecho', 'cerrado', 'pendiente'].map((estado) => ({ estado }))), { nuevas: 2, porRevisar: 2 })
})
test('cursos con videos: primero lo que espera a quien los hace', () => {
  const l = [['a', { listos: 4 }], ['b', { auditoria: 1, listos: 3 }], ['c', { sin: 4 }], ['d', { aprobados: 1, sin: 3 }], ['e', { correccion: 1, aprobados: 1 }]].map(([curso, x]) => ({ curso, videos: v(x) }))
  assert.deepEqual(ordenarCursos(l).map((x) => x.curso), ['e', 'd', 'c', 'b', 'a'])
  assert.equal(grupoCurso({ videos: v({ error: 1 }) }), 'corregir')
  assert.deepEqual(etiquetasCurso({ videos: v({ aprobados: 2, sin: 1 }) }).map((x) => x[1]), ['2 aprobados por generar', '1 sin generar'])
})
