import test from 'node:test'
import assert from 'node:assert/strict'
import { modoPlantilla, camposVacios, pidePrincipal, camposQueFaltan, conCampos, contenidosDePrueba, conHueco, MARCA_DIBUJO, llevaFoto } from './imagenes-h5p.js'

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
  // caso real G-11: declara la imagen de ejemplo y tiene la función, pero no dibuja ninguna
  const declara = `<html><body><script>var IMAGEN_EJEMPLO = '${EJ}'; function imagenEjemplo(d) { return { src: IMAGEN_EJEMPLO, alt: d }; } document.body.innerHTML = '<p>Texto</p>';</script></body></html>`
  assert.equal(pidePrincipal(declara, { titulo: 'T' }), false)
  // actividades: manda la identidad y el campo «imagen» del contenido
  const act = (imagen) => `<html><script id="identidad" type="application/json">{"imagen":${imagen}}</script>` + principal.slice(6)
  assert.equal(pidePrincipal(act(true), { titulo: 'T', imagen: '' }), true)
  assert.equal(pidePrincipal(act(true), { titulo: 'T' }), false)
  assert.equal(pidePrincipal(act(false), { titulo: 'T', imagen: '' }), false)
})

// Caso real U2-T3-R4 (ACT-G-05 TEC P-V2): dice «imagen: false» pero dibuja una imagen de referencia; el editor decía que no faltaba nada.
test('actividad que declara «sin imagen» y dibuja una: cuenta la que dibuja', () => {
  const act = (extra) => `<html><script id="identidad" type="application/json">{"imagen":false}</script><body><script>var IMAGEN_EJEMPLO = '${EJ}';
function urlImagen(u) { return /^https:/.test(u || '') ? u : IMAGEN_EJEMPLO; }
function imagenEjemplo(d, o) { return urlImagen(o.src); }
function ponerImagenActividad() { imagenEjemplo('x', { src: '' }); }
ponerImagenActividad();${extra}</script></body></html>`
  assert.equal(pidePrincipal(act(''), { titulo: 'T', imagen: '' }), false)
  assert.equal(pidePrincipal(act("var ref = imagenEjemplo('Referencia', { src: datos.imagen_url });"), { titulo: 'T', imagen: '' }), true)
  assert.equal(pidePrincipal(act("if (IDENT.imagen && datos.imagen) { var f = imagenEjemplo(datos.imagen, {}); }"), { titulo: 'T', imagen: '' }), false) // la condiciona a su declaración
  assert.equal(pidePrincipal(act("(function () { var desc = datos.imagen; if (!desc) return; var f = imagenEjemplo(desc, {}); })();"), { titulo: 'T', imagen: '' }), false) // sin descripción no dibuja nada
  const nodos = act("var f = imagenEjemplo('Caso', { src: datos.escenario.imagen_url });")
  assert.deepEqual(camposVacios(nodos, { titulo: 'T', escenario: { imagen: 'El caso', imagen_url: '' } }), [{ ruta: 'escenario.imagen_url', texto: 'El caso' }])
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

// Caso real U2-T1-R4 (ACT-G-02 TEC P-V2): el contenido no traía los campos de foto; Praxia mostraba la principal y el .h5p, «Imagen pendiente».
const g02 = `<html><body><script>var IMAGEN_EJEMPLO = '${EJ}';
function urlImagen(u) { return /^https:/.test(u || '') ? u : IMAGEN_EJEMPLO; }
function imagenEjemplo(d, o) { document.body.innerHTML += '<img src="' + urlImagen(o.src) + '">'; }
var esc = datos.escenario, n0 = datos.nodos[0]; imagenEjemplo(esc.imagen, { src: esc.imagen_url }); imagenEjemplo(n0.imagen, { src: n0.imagen_url });
</script></body></html>`
const esquemaG02 = ['titulo', 'imagen_url', 'escenario.titulo', 'escenario.imagen', 'escenario.imagen_url', 'nodos[].id', 'nodos[].imagen_url', 'entrega.imagen', 'entrega.imagen_url', 'cierre.imagen_url', 'enlace_url'].map((ruta) => ({ ruta, tipo: 'texto' }))
const viejo = { titulo: 'T', escenario: { titulo: 'E' }, nodos: [{ id: '1' }, { id: '2' }], entrega: { titulo: 'F' } }

test('campos de foto que faltan: los del esquema, solo donde ya hay objeto o elemento; la principal y otros enlaces no cuentan', () => {
  assert.deepEqual(camposQueFaltan(g02, viejo, esquemaG02), [
    { ruta: 'escenario.imagen_url', desc: 'escenario.imagen' }, { ruta: 'nodos[0].imagen_url', desc: null }, { ruta: 'nodos[1].imagen_url', desc: null }, { ruta: 'entrega.imagen_url', desc: 'entrega.imagen' }])
  assert.deepEqual(camposQueFaltan(g02, viejo, null), []) // sin esquema publicado: como antes
  assert.deepEqual(camposQueFaltan(principal, { titulo: 'T' }, [{ ruta: 'foto_url', tipo: 'texto' }]), []) // la plantilla no lee ese campo
  assert.deepEqual(camposQueFaltan(propia, contenido, [{ ruta: 'items[].imagen_url', tipo: 'texto' }]), []) // no falta ninguno
})

test('solo se agregan los que hoy dejan un hueco y la plantilla dibuja; así la vista los trata como el .h5p', () => {
  const faltan = camposQueFaltan(g02, viejo, esquemaG02)
  assert.deepEqual(conHueco(faltan, { ejemplo: 2, marcas: [] }, { ejemplo: 0, marcas: [0, 1] }).map((c) => c.ruta), ['escenario.imagen_url', 'nodos[0].imagen_url'])
  assert.deepEqual(conHueco(faltan, { ejemplo: 0, marcas: [] }, { ejemplo: 0, marcas: [0] }), []) // hoy no se ve ningún hueco
  assert.deepEqual(conHueco(faltan, { ejemplo: 1, marcas: [] }, { ejemplo: 1, marcas: [0] }), []) // el hueco es de otra figura (mixta)
  assert.deepEqual(conHueco(faltan, null, { ejemplo: 0, marcas: [0] }), [])
  assert.equal(modoPlantilla(g02, viejo).propias, false)
  const listo = conCampos(viejo, faltan.slice(0, 2))
  assert.equal(viejo.escenario.imagen_url, undefined) // no toca el original
  assert.equal(modoPlantilla(g02, listo).propias, true)
  assert.deepEqual(camposVacios(g02, listo).map((c) => c.ruta), ['escenario.imagen_url', 'nodos[0].imagen_url'])
})

test('contenidos de prueba: marca en cada campo que falta y otra en los que ya estaban vacíos', () => {
  const a = { ...viejo, nodos: [{ id: '1', imagen_url: '' }] }, faltan = camposQueFaltan(g02, a, esquemaG02)
  const { antes, despues } = contenidosDePrueba(g02, a, faltan)
  assert.equal(antes.nodos[0].imagen_url, MARCA_DIBUJO + 'vacio.png'); assert.equal(antes.escenario.imagen_url, undefined)
  assert.equal(despues.escenario.imagen_url, MARCA_DIBUJO + 'c0.png'); assert.equal(despues.escenario.imagen, 'Imagen')
})

// Caso real U1-PRES (G-13 ESP): la plantilla lleva 3 fotos y el menú decía «(8)».
test('no cuentan los espacios de foto que la plantilla no lleva', () => {
  const il = () => ({ descripcion: 'x', imagen_url: '' }), rutas = ['pantallas[0].ilustracion.imagen_url', 'pantallas[1].ilustracion.imagen_url', 'pantallas[2].ilustracion.imagen_url',
    'pantallas[2].temas[0].ilustracion.imagen_url', 'pantallas[2].temas[1].ilustracion.imagen_url', 'pantallas[3].ilustracion.imagen_url']
  const ejemplo = { titulo: 'T', pantallas: [{ id: 'a', ilustracion: il() }, { id: 'b', ilustracion: il() }, { id: 'c', temas: [{ titulo: '1' }, { titulo: '2' }] }, { id: 'd', ilustracion: il() }] }
  const viejo = { titulo: 'T', pantallas: [{ ilustracion: il() }, { ilustracion: il() }, { ilustracion: il(), temas: [{ ilustracion: il() }, { ilustracion: il() }] }, { ilustracion: il() }] }
  assert.deepEqual(rutas.filter((r) => llevaFoto(r, ejemplo, viejo)), [rutas[0], rutas[1], rutas[5]])
  assert.equal(rutas.filter((r) => llevaFoto(r, null, viejo)).length, 6) // sin ejemplo: como siempre
  // lista con otro número de elementos que el ejemplo: no se sabe qué posición es cuál, se cuentan todas las que el ejemplo tiene en alguno
  const largo = { pantallas: [...viejo.pantallas, { ilustracion: il() }] }
  assert.equal(llevaFoto(rutas[2], ejemplo, largo), true)
  // lista pareja (todos los elementos con foto): un elemento nuevo o vacío siempre cuenta
  const items = { items: [{ imagen_url: 'https://x.com/a.jpg' }, { imagen_url: '' }] }
  assert.equal(llevaFoto('items[1].imagen_url', items, { items: [{ imagen_url: '' }, { imagen_url: '' }] }), true)
  assert.equal(llevaFoto('items[4].imagen_url', items, { items: Array(5).fill({ imagen_url: '' }) }), true)
})
