import test from 'node:test'
import assert from 'node:assert/strict'
// banco-fotos.js carga seguridad.js → config.js, que exige variables: valores de prueba si faltan.
process.env.DATABASE_URL ||= 'postgres://prueba@127.0.0.1:1/prueba'
process.env.JWT_SECRET ||= 'x'.repeat(40)
process.env.N8N_EVENTOS_SECRETO ||= 'x'.repeat(40)
const { obtenerCatalogo, reducirCatalogo, vaciarCacheCatalogo } = await import('../src/banco-fotos.js')

const CRUDO = [
  { id: 'IMG-0001', url: 'https://x/IMG-0001.jpg', descripcion: 'Un aula', etiquetas: ['aula', ' escuela '], otro: 1 },
  { id: 2, url: 'https://x/IMG-0002.jpg', etiquetas: 'mar, playa' },
  { id: 'sin-url' },
  null
]

test('reducirCatalogo deja solo id, url, descripcion y etiquetas', () => {
  const r = reducirCatalogo(CRUDO)
  assert.deepEqual(r, [
    { id: 'IMG-0001', url: 'https://x/IMG-0001.jpg', descripcion: 'Un aula', etiquetas: ['aula', 'escuela'] },
    { id: '2', url: 'https://x/IMG-0002.jpg', descripcion: '', etiquetas: ['mar', 'playa'] }
  ])
  assert.equal(reducirCatalogo({ fotos: CRUDO }).length, 2)
  assert.deepEqual(reducirCatalogo('x'), [])
})

test('obtenerCatalogo usa la carpeta limpia del banco y, si aún no existe, la de antes', async () => {
  const pedidas = []
  const servir = (limpia) => async (u) => { pedidas.push(u); return { ok: limpia || u.includes('%20'), status: 403, json: async () => CRUDO } }
  vaciarCacheCatalogo(); await obtenerCatalogo({ descargar: servir(true) })
  vaciarCacheCatalogo(); await obtenerCatalogo({ descargar: servir(false) })
  assert.deepEqual(pedidas.map((u) => u.split('/')[3]), ['Banco-Imagenes-DIEPO', 'Banco-Imagenes-DIEPO', 'Banco%20Imagenes%20DIEPO'])
})

test('obtenerCatalogo guarda en memoria una hora y falla si la descarga falla', async () => {
  vaciarCacheCatalogo()
  let llamadas = 0
  let t = 1000
  const ok = async () => { llamadas++; return { ok: true, json: async () => CRUDO } }
  await obtenerCatalogo({ descargar: ok, ahora: () => t })
  await obtenerCatalogo({ descargar: ok, ahora: () => t + 59 * 60 * 1000 })
  assert.equal(llamadas, 1)
  await obtenerCatalogo({ descargar: ok, ahora: () => t + 61 * 60 * 1000 })
  assert.equal(llamadas, 2)
  vaciarCacheCatalogo()
  await assert.rejects(obtenerCatalogo({ descargar: async () => ({ ok: false, status: 500 }) }))
})
