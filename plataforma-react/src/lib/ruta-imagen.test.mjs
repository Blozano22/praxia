import test from 'node:test'
import assert from 'node:assert/strict'
import { rutaDeImagen, mismaUrl, rutaLegible, rutaConCorchetes } from './ruta-imagen.js'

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
// Miniaturas de Drive: misma ruta, la imagen la da ?id=… (antes se comparaban sin query y todas iban al primer campo de Drive).
const drive = (id) => 'https://drive.google.com/thumbnail?id=' + id + '&sz=w1000'
const claves = { items: [{ imagen_url: drive('AAA') }, { imagen_url: drive('BBB') }, { imagen_url: drive('CCC') }] }
test('Drive: cada miniatura va a su propio campo', () => {
  assert.equal(rutaDeImagen(claves, drive('BBB')), 'items.1.imagen_url')
  assert.equal(rutaDeImagen(claves, drive('CCC')), 'items.2.imagen_url')
  assert.equal(rutaDeImagen(claves, drive('ZZZ')), null) // p. ej. la imagen principal, que no está en el contenido
  assert.ok(!mismaUrl(drive('AAA'), drive('BBB')))
})
test('el #fragmento que agrega la plantilla no cuenta', () => {
  assert.equal(rutaDeImagen(claves, drive('CCC') + '#clave-3'), 'items.2.imagen_url')
  assert.ok(mismaUrl('https://x.com/a.png#escena', 'https://x.com/a.png'))
})
test('el #enfoque=X,Y guardado (y otro fragmento de la plantilla) no impide asociar el clic a su campo', () => {
  const e = { imagen_url: 'https://x.com/principal.png#enfoque=50,30', items: [{ imagen_url: drive('AAA') + '#enfoque=10,90' }] }
  assert.equal(rutaDeImagen(e, 'https://x.com/principal.png#enfoque=50,30'), 'imagen_url')
  assert.equal(rutaDeImagen(e, 'https://x.com/principal.png'), 'imagen_url')
  assert.equal(rutaDeImagen(e, drive('AAA') + '#enfoque=10,90#escena'), 'items.0.imagen_url')
  assert.ok(mismaUrl('https://x.com/a.png#enfoque=1,2', 'https://x.com/a.png'))
})
test('respaldo sin query: solo si hay un único campo así', () => {
  assert.equal(rutaDeImagen(claves, 'https://drive.google.com/thumbnail'), null)
})
test('título legible', () => {
  assert.equal(rutaLegible('pantallas.1.ilustracion.url'), 'pantallas · 1 · ilustracion · url')
})

test('rutaConCorchetes: la ruta de la imagen queda como la pide el servidor al regenerarla', () => {
  assert.equal(rutaConCorchetes('ideas.2.imagen_url'), 'ideas[2].imagen_url')
  assert.equal(rutaConCorchetes('a.0.b.12.c'), 'a[0].b[12].c')
  assert.equal(rutaConCorchetes('fotos.1.2'), 'fotos[1][2]')
  assert.equal(rutaConCorchetes('ideas[2].imagen_url'), 'ideas[2].imagen_url')
  assert.equal(rutaConCorchetes('caso.imagen_url'), 'caso.imagen_url')
})
