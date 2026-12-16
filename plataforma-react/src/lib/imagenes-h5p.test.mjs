import test from 'node:test'
import assert from 'node:assert/strict'
import { modoPlantilla, camposVacios } from './imagenes-h5p.js'

const EJ = "https://drive.google.com/thumbnail?id=EJEMPLO"
// Plantilla con imagen propia por elemento (items[].imagen_url) y respaldo a la de ejemplo.
const propia = `<html><body><script>var IMAGEN_EJEMPLO = '${EJ}';
function urlImagen(u) { return /^https:/.test(u || '') ? u : IMAGEN_EJEMPLO; }
var datos = JSON.parse('{}'); (datos.items || []).forEach(function (it) { pinta(it.titulo, urlImagen(it.imagen_url)); });
function pinta(t, u) { document.body.innerHTML += '<figure><img src="' + u + '"></figure>'; }
</script></body></html>`
// Plantilla de una sola imagen (usa la principal directamente).
const principal = `<html><body><script>var IMAGEN_EJEMPLO = '${EJ}';
document.body.innerHTML = '<img src="' + IMAGEN_EJEMPLO + '">';</script></body></html>`

const contenido = { titulo: 'T', items: [
  { titulo: 'Uno', imagen: 'Tres bloques conceptuales', imagen_url: '' },
  { titulo: 'Dos', imagen: 'Oficina', imagen_url: 'https://x.com/dos.jpg' },
] }

test('plantilla con imágenes propias: la principal no rellena los campos', () => {
  const m = modoPlantilla(propia, contenido)
  assert.equal(m.propias, true)
  assert.equal(m.mixta, false)
})

test('plantilla de una sola imagen: no es de imágenes propias', () => {
  assert.equal(modoPlantilla(principal, { titulo: 'T', texto: 'x' }).propias, false)
})

test('campos vacíos: solo los que están sin URL, con su descripción', () => {
  assert.deepEqual(camposVacios(propia, contenido), [{ ruta: 'items[0].imagen_url', texto: 'Tres bloques conceptuales' }])
  assert.deepEqual(camposVacios(principal, { titulo: 'T' }), [])
})
