import test from 'node:test'
import assert from 'node:assert/strict'
import { rutaDeImagen, mismaUrl, rutaLegible } from './ruta-imagen.js'

const c = {
  imagen_url: 'https://x.com/principal.png',
  pantallas: [
    { titulo: 'a' },
    { titulo: 'b', ilustracion: { descripcion: 'Un gato', url: 'https://x.com/mi foto.png?v=2' } },
  ],
}

test('encuentra la ruta aunque el navegador codifique el espacio', () => {
  assert.equal(rutaDeImagen(c, 'https://x.com/mi%20foto.png?v=2'), 'pantallas.1.ilustracion.url')
  assert.equal(rutaDeImagen(c, 'https://x.com/mi%20foto.png'), 'pantallas.1.ilustracion.url')
})
test('encuentra la principal y no confunde textos', () => {
  assert.equal(rutaDeImagen(c, 'https://x.com/principal.png'), 'imagen_url')
  assert.equal(rutaDeImagen(c, 'https://x.com/otra.png'), null)
  assert.equal(rutaDeImagen(c, ''), null)
})
test('acentos codificados y &amp;', () => {
  assert.ok(mismaUrl('https://x.com/a/ñu.png', 'https://x.com/a/%C3%B1u.png'))
  assert.ok(mismaUrl('https://x.com/a?x=1&y=2', 'https://x.com/a?x=1&amp;y=2'))
})
test('título legible', () => {
  assert.equal(rutaLegible('pantallas.1.ilustracion.url'), 'pantallas · 1 · ilustracion · url')
})
