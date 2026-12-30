import { test } from 'node:test'
import assert from 'node:assert/strict'
import { nombreDescarga, unirPartes } from './descarga-unida.js'

const paginas = (h) => JSON.parse(/id="paginas">([\s\S]*?)<\/script>/.exec(h)[1])

test('las partes van completas y en orden en un solo archivo, sin que su código lo cierre antes de tiempo', () => {
  const partes = [['recurso', 'Recurso'], ['actividad', 'Actividad'], ['bibliografia', 'Bibliografía']].map(([clave, nombre]) => ({ clave, nombre, html: `<html><script>var a = "</script><!-- ${clave} $& \u2028"</script></html>` }))
  const h = unirPartes({ codigo: 'U1-T1-R1', titulo: 'Ideas <b> & más', partes })
  assert.deepEqual(paginas(h), partes.map((p) => p.html))
  assert.deepEqual([...h.matchAll(/role="tab" id="t-(\w+)"/g)].map((m) => m[1]), ['recurso', 'actividad', 'bibliografia'])
  assert.ok(h.includes('<title>U1-T1-R1 · Ideas &lt;b&gt; &amp; más</title>'))
  assert.equal(h.match(/<\/script>/g).length, 2)
})
test('con una sola parte no hay pestañas', () => {
  const h = unirPartes({ codigo: 'U1-PRES', titulo: '', partes: [{ clave: 'recurso', nombre: 'Recurso', html: '<p>x</p>' }] })
  assert.ok(!h.includes('role="tab"')); assert.deepEqual(paginas(h), ['<p>x</p>'])
})
test('el archivo se llama como en Drive', () => {
  assert.equal(nombreDescarga({ codigo: 'U1-T1-R1', titulo: '¿Qué es la investigación?' }), 'U1-T1-R1-Que_es_la_investigacion.html')
  assert.equal(nombreDescarga({ id: 'a/b', titulo: '' }), 'a_b.html')
})
