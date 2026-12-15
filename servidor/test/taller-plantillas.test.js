// Taller de plantillas: las ediciones de Claude se aplican todo o nada y solo si el fragmento aparece una vez.
import { test } from 'node:test'
import assert from 'node:assert/strict'

process.env.DATABASE_URL ||= 'postgres://x:x@localhost:5432/x'
process.env.JWT_SECRET ||= 'x'.repeat(48)
const { aplicarEdiciones } = await import('../src/plantillas/taller.js')

test('aplica una edición única', () => {
  assert.equal(aplicarEdiciones('<a>1</a><b>2</b>', [{ buscar: '<b>2</b>', reemplazar: '<b>3</b>' }]).html, '<a>1</a><b>3</b>')
})
test('rechaza un fragmento que no está o se repite, sin aplicar nada', () => {
  assert.match(aplicarEdiciones('x x', [{ buscar: 'x', reemplazar: 'y' }]).error, /2 sitios/)
  assert.match(aplicarEdiciones('abc', [{ buscar: 'z', reemplazar: 'y' }]).error, /no encontró/)
  assert.ok(aplicarEdiciones('abc', [{ buscar: 'a', reemplazar: 'A' }, { buscar: 'z', reemplazar: 'y' }]).error)
})
test('el reemplazo no interpreta $&', () => {
  assert.equal(aplicarEdiciones('a', [{ buscar: 'a', reemplazar: '$&$&' }]).html, '$&$&')
})
