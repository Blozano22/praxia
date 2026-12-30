import { test } from 'node:test'
import assert from 'node:assert/strict'
import zlib from 'node:zlib'
import { crc32, crearZip } from './zip.js'
import { carpetaUnidad, rutaEnZip } from './descarga-unida.js'

test('crc32 conocido', () => { assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926) })
test('cada archivo sale igual y en su carpeta, y el índice apunta a cada uno', async () => {
  const archivos = [{ ruta: 'Unidad 1/Tema 1/U1-T1-R1-Año.html', texto: '<p>ñ</p>'.repeat(500) }, { ruta: 'Unidad 1/Tema 2/ó.html', texto: '' }]
  const b = Buffer.from(await (await crearZip(archivos)).arrayBuffer()), fin = b.length - 22
  assert.equal(b.readUInt32LE(fin), 0x06054b50); assert.equal(b.readUInt16LE(fin + 10), 2)
  let i = b.readUInt32LE(fin + 16)
  for (const a of archivos) {
    assert.equal(b.readUInt32LE(i), 0x02014b50)
    const crc = b.readUInt32LE(i + 16), pesa = b.readUInt32LE(i + 20), n = b.readUInt16LE(i + 28), l = b.readUInt32LE(i + 42)
    assert.equal(b.subarray(i + 46, i + 46 + n).toString(), a.ruta)
    assert.equal(b.readUInt32LE(l), 0x04034b50); assert.equal(b.subarray(l + 30, l + 30 + n).toString(), a.ruta)
    const datos = zlib.inflateRawSync(b.subarray(l + 30 + n, l + 30 + n + pesa))
    assert.equal(datos.toString(), a.texto); assert.equal(crc, crc32(datos))
    i += 46 + n
  }
  assert.equal(i, fin)
})
test('carpetas: la unidad, y dentro sus temas y la presentación', () => {
  const c = carpetaUnidad('Seminario: Investigación I / 2026', 1)
  assert.equal(c, 'Seminario Investigacion I 2026 - Unidad 1')
  assert.equal(rutaEnZip(c, { codigo: 'U1-T2-R1', titulo: 'Qué es', tema: 2 }), c + '/Tema 2/U1-T2-R1-Que_es.html')
  assert.equal(rutaEnZip(c, { codigo: 'U1-PRES', titulo: '', tema: null }), c + '/Presentacion/U1-PRES.html')
  assert.equal(carpetaUnidad('', 3), 'Unidad 3')
})
