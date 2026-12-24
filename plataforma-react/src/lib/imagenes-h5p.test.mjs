import test from 'node:test'
import assert from 'node:assert/strict'
import { modoPlantilla, camposVacios, pidePrincipal } from './imagenes-h5p.js'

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

test('la principal solo se pide si la plantilla la usa o si al contenido le faltan campos que la plantilla dibuja', () => {
  assert.equal(pidePrincipal(propia, contenido), false) // caso real PRE-01: el menú decía «(1)» y no había nada que generar
  assert.equal(pidePrincipal(principal, { titulo: 'T' }), true)
  assert.equal(pidePrincipal(propia.replace("(datos.items ||", "pinta('p', urlImagen(datos.imagen_proposito_url)); (datos.items ||"), contenido), true)
  assert.equal(pidePrincipal('<html></html>', contenido), false)
})

test('campos vacíos: solo los que están sin URL, con su descripción', () => {
  assert.deepEqual(camposVacios(propia, contenido), [{ ruta: 'items[0].imagen_url', texto: 'Tres bloques conceptuales' }])
  assert.deepEqual(camposVacios(principal, { titulo: 'T' }), [])
})

// La ficha (comentario HTML) nombra imagen_url en todas las variantes del recurso, pero solo es de imágenes propias la que la dibuja.
test('la ficha no cuenta como código: sin dibujo no hay imágenes propias', () => {
  const ficha = '<!--\nFICHA DE LA PLANTILLA\n- imagen · imagen_url: URL https de esa imagen (opcional; vacío = imagen de ejemplo)\n-->'
  const sinDibujo = `<html><head>${ficha}</head><body><script>var IMAGEN_EJEMPLO = '${EJ}';
var datos = JSON.parse('{}'); (datos.items || []).forEach(function (it) { document.body.innerHTML += '<h2>' + it.titulo + '</h2>'; });</script></body></html>`
  assert.equal(modoPlantilla(sinDibujo, contenido).propias, false)
  assert.deepEqual(camposVacios(sinDibujo, contenido), [])
  assert.equal(modoPlantilla(propia.replace('<html>', '<html><head>' + ficha + '</head>'), contenido).propias, true)
})

test('modoPlantilla usa la caché: misma plantilla y misma forma, el mismo objeto', () => {
  const otraURL = { titulo: 'Otro', items: [{ titulo: 'Tres', imagen: 'Mapa', imagen_url: 'https://x.com/tres.jpg' }] }
  const a = modoPlantilla(propia, contenido)
  assert.equal(modoPlantilla(propia, contenido), a)
  assert.equal(modoPlantilla(propia, otraURL), a)
  assert.notEqual(modoPlantilla(propia, { titulo: 'T', texto: 'x' }), a)
})
