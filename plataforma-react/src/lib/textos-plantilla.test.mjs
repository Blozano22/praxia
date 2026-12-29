import test from 'node:test'
import assert from 'node:assert/strict'
import { CLAVE, PREFIJO, sinTextos, leerTexto, ponerTexto, textosDePlantilla, cadenas, pareceTexto } from './textos-plantilla.js'

test('cambiar, leer y volver al original deja el contenido como estaba', () => {
  const c = { titulo: 'T' }, r = PREFIJO + '# de # consultadas'
  assert.equal(leerTexto(c, r), '# de # consultadas')
  ponerTexto(c, r, '  Llevas # \n de #  ')
  assert.deepEqual(c[CLAVE], { '# de # consultadas': 'Llevas # de #' })
  assert.equal(leerTexto(c, r), 'Llevas # de #')
  assert.deepEqual(sinTextos(c), { titulo: 'T' })
  ponerTexto(c, r, '# de # consultadas')
  assert.equal(JSON.stringify(c), '{"titulo":"T"}')
})
test('un letrero se puede dejar vacío y no se confunde con nombres internos', () => {
  const c = {}
  assert.equal(leerTexto(c, PREFIJO + 'constructor'), 'constructor')
  ponerTexto(c, PREFIJO + 'Siguiente', '')
  assert.equal(leerTexto(c, PREFIJO + 'Siguiente'), '')
})
test('de la plantilla salen sus letreros, no el contenido de ejemplo ni los comentarios', () => {
  const h = `<html><head><style>.a{content:'Estilo raro'}</style></head><body><p>Secciones le&iacute;das</p><script>var d = /*CONTENIDO*/{"x":"Texto del guion"}/*FIN-CONTENIDO*/;
  // 'Comentario oculto'
  var re = /['"]/g; f('Respuesta correcta'); g(n + ' de ' + t); console.log('Mensaje interno'); e.innerHTML = '<b>\\u00a1Muy bien!</b>'; k === 'Enter'; h('Paso 3')</script></body></html>`
  const r = textosDePlantilla(h)
  assert.ok(r.fuente.includes('Secciones leídas') && !r.fuente.includes('Texto del guion') && !r.fuente.includes('Estilo raro'))
  assert.deepEqual(r.sueltos, ['Respuesta correcta', '¡Muy bien!', 'Paso #'])
})
test('nombres de clases y teclas no parecen textos', () => {
  for (const x of ['aria-label', 'camelCase', 'Escape', 'btn', 'Content-Type']) assert.equal(pareceTexto(x), false, x)
  assert.deepEqual(cadenas("a('b') // 'c'\n/* 'd' */ `e`"), ['b', 'e'])
})
