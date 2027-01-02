import { test } from 'node:test'
import assert from 'node:assert/strict'
import { textosCambiados, DISTRIBUCION, leerDistribucion, pasaFiltro, porRevisar, filtroVigente, coincide, temaDe, vecinos, esMasNueva, conImagenesDe } from './editor-estado.js'

test('textosCambiados: rutas anidadas y solo textos distintos', () => {
  const antes = { titulo: 'A', items: [{ titulo: 'uno', n: 1 }, { titulo: 'dos' }] }
  const ahora = { titulo: 'A', items: [{ titulo: 'uno', n: 2 }, { titulo: 'DOS' }] }
  assert.deepEqual(textosCambiados(antes, ahora), [{ ruta: 'items[1].titulo', antes: 'dos', ahora: 'DOS' }])
  assert.deepEqual(textosCambiados(antes, antes), [])
})

test('textosCambiados: lo que solo está en un lado sale con el otro vacío', () => {
  assert.deepEqual(textosCambiados({ l: ['a'] }, { l: ['a', 'b'] }), [{ ruta: 'l[1]', antes: '', ahora: 'b' }])
  assert.deepEqual(textosCambiados({ o: { t: 'x' } }, {}), [{ ruta: 'o.t', antes: 'x', ahora: '' }])
})

test('leerDistribucion: inválido o ausente deja lo de siempre', () => {
  for (const t of [null, undefined, '', 'no es json', '5', '"x"', 'null']) assert.deepEqual(leerDistribucion(t), DISTRIBUCION)
  assert.notEqual(leerDistribucion(null).flota, DISTRIBUCION.flota)
})

test('leerDistribucion: valida campo por campo', () => {
  const d = leerDistribucion(JSON.stringify({ modo: 'flotante', orient: 'x', invertido: true, frac: 0.9, flota: { x: -1, y: 5, w: 200, h: 300, min: 'si' } }))
  assert.deepEqual(d, { modo: 'flotante', orient: 'h', invertido: true, frac: 0.7, flota: { x: 40, y: 5, w: 360, h: 300, min: false } })
  assert.equal(leerDistribucion('{"frac":0.2}').frac, 0.2)
})

test('pasaFiltro y coincide', () => {
  assert.equal(pasaFiltro({ estado: 'PENDIENTE' }, 'todos'), true)
  assert.equal(pasaFiltro({ estado: 'PENDIENTE' }, 'con'), false)
  assert.equal(pasaFiltro({ estado: 'PENDIENTE', enCola: true }, 'con'), true)
  assert.equal(pasaFiltro({ estado: 'GENERADO' }, 'revisar'), false)
  const de = (estado, cambio) => ['devueltos', 'auditoria', 'aprobados'].filter((f) => pasaFiltro({ estado: 'GENERADO', auditoria: { estado, cambio } }, f))
  assert.deepEqual([de('correccion'), de('corregido'), de('sin_revisar'), de('aprobado'), de('aprobado', true)], [['devueltos'], ['auditoria'], ['auditoria'], ['aprobados'], ['auditoria']])
  assert.equal(pasaFiltro({ estado: 'GENERADO' }, 'auditoria'), false)
  assert.equal(pasaFiltro({ estado: 'PENDIENTE', actividadVideo: true }, 'con'), true)
  assert.equal(pasaFiltro({ estado: 'PENDIENTE', actividadVideo: true }, 'revisar'), false)
  // en un curso que pasa sin plantillas salen los que se generan, con plantilla elegida o sin ella
  assert.deepEqual([true, false].map((sinPlantilla) => pasaFiltro({ estado: 'PENDIENTE', sinPlantilla }, 'con')), [true, true])
  assert.equal(pasaFiltro({ estado: 'PENDIENTE', sinPlantilla: true }, 'revisar'), false)
  const r = { codigo: 'U1-T2-R3', titulo: 'Introducción a la Gestión' }
  assert.equal(coincide(r, ''), true)
  assert.equal(coincide(r, 'gestion INTRODUCCION'), true)
  assert.equal(coincide(r, 't2-r3'), true)
  assert.equal(coincide(r, 'gestion finanzas'), false)
  assert.equal(coincide(r, 'video'), false)
  assert.equal(coincide({ ...r, actividadVideo: true }, 'video gestión'), true)
})

test('lo que falta publicar sale en «Por revisar», no con el auditor ni entre los aprobados', () => {
  const en = (r) => ['revisar', 'devueltos', 'auditoria', 'aprobados'].filter((f) => pasaFiltro({ estado: 'GENERADO', cambiosSinAprobar: true, ...r }, f))
  assert.deepEqual(en({}), ['revisar'])
  for (const estado of ['sin_revisar', 'corregido', 'aprobado']) assert.deepEqual(en({ auditoria: { estado } }), ['revisar'])
  assert.deepEqual(en({ auditoria: { estado: 'correccion' } }), ['devueltos'])
  assert.deepEqual(en({ auditoria: { estado: 'corregido', editado: true } }), ['auditoria']) // lo cambió el auditor
  assert.deepEqual([{ estado: 'POR_REVISAR' }, { estado: 'GENERADO' }, { estado: 'GENERADO', cambiosSinAprobar: true }, { estado: 'ERROR' }].map(porRevisar), [true, false, true, false])
})

test('filtroVigente: los de la auditoría dejan de valer cuando el auditor devuelve el curso', () => {
  const enviado = [{ estado: 'GENERADO', auditoria: { estado: 'correccion' } }, { estado: 'GENERADO' }], devuelto = [{ estado: 'GENERADO' }, { estado: 'POR_REVISAR' }]
  for (const f of ['devueltos', 'auditoria', 'aprobados']) assert.deepEqual([filtroVigente(enviado, f), filtroVigente(devuelto, f)], [f, 'todos'])
  for (const f of ['todos', 'con', 'revisar']) assert.deepEqual([filtroVigente(enviado, f), filtroVigente(devuelto, f)], [f, f])
})

test('temaDe', () => {
  assert.equal(temaDe({ codigo: 'U1-T4-R6' }), 4)
  assert.equal(temaDe({ tema: '2', codigo: 'U1-T4-R6' }), 2)
  assert.equal(temaDe({ codigo: 'U1-PRES' }), 0)
})

test('vecinos: orden numérico, solo los que se abren y pasan el filtro', () => {
  const r = (id, estado, conContenido = true, unidad = 1) => ({ id, codigo: id, estado, conContenido, unidad, titulo: id })
  const lista = [r('U1-T1-R10', 'GENERADO'), r('U1-T1-R2', 'POR_REVISAR'), r('U1-T1-R1', 'GENERADO'), r('U1-T1-R3', 'PENDIENTE', false), r('U1-T1-R4', 'ERROR', false), r('U2-T1-R1', 'GENERADO', true, 2)]
  const ids = (v) => [v.anterior && v.anterior.id, v.siguiente && v.siguiente.id]
  assert.deepEqual(ids(vecinos(lista, 'U1-T1-R2', 'todos', '')), ['U1-T1-R1', 'U1-T1-R4'])
  assert.deepEqual(ids(vecinos(lista, 'U1-T1-R10', 'todos', '')), ['U1-T1-R4', 'U2-T1-R1'])
  assert.deepEqual(ids(vecinos(lista, 'U1-T1-R1', 'revisar', '')), [null, 'U1-T1-R2'])
  assert.deepEqual(ids(vecinos(lista, 'U1-T1-R1', 'todos', 'r10')), [null, 'U1-T1-R10'])
  assert.deepEqual(ids(vecinos(lista, 'no-esta', 'todos', '')), [null, null])
  const conVideo = lista.map((x) => (x.id === 'U1-T1-R3' ? { ...x, actividadVideo: true } : x)) // la actividad de un video se abre aunque no se haya generado
  assert.deepEqual(ids(vecinos(conVideo, 'U1-T1-R2', 'con', '')), ['U1-T1-R1', 'U1-T1-R3'])
})

test('esMasNueva', () => {
  assert.equal(esMasNueva('2026-12-02T00:00:00Z', '2026-12-01T00:00:00Z'), true)
  assert.equal(esMasNueva('2026-12-01T00:00:00Z', '2026-12-02T00:00:00Z'), false)
  assert.equal(esMasNueva('2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'), false)
  assert.equal(esMasNueva('', '2026-12-01T00:00:00Z'), false)
  assert.equal(esMasNueva('2026-12-01T00:00:00Z', null), false)
  assert.equal(esMasNueva('ayer', '2026-12-01T00:00:00Z'), false)
})

const img = (n) => 'https://x.test/' + n + '.png'

test('conImagenesDe: la no tocada toma la nueva y los textos son los míos', () => {
  const base = { titulo: 'a', imagen_url: img('v') }, mio = { titulo: 'mío', imagen_url: img('v') }, nuevo = { titulo: 'n', imagen_url: img('n') }
  assert.deepEqual(conImagenesDe(mio, base, nuevo), { titulo: 'mío', imagen_url: img('n') })
})

test('conImagenesDe: la elegida por la persona se queda', () => {
  assert.equal(conImagenesDe({ src: img('mia') }, { src: img('v') }, { src: img('n') }).src, img('mia'))
})

test('conImagenesDe: un elemento movido toma la imagen nueva de su elemento', () => {
  const l = (...n) => ({ items: n.map((x) => ({ imagen: img(x) })) })
  assert.deepEqual(conImagenesDe(l('b', 'a'), l('a', 'b'), l('a2', 'b2')), l('b2', 'a2'))
  assert.deepEqual(conImagenesDe(l('b'), l('a', 'b'), l('a2', 'b2')), l('b2'))
})

test('conImagenesDe: el encuadre no cuenta al comparar', () => {
  assert.equal(conImagenesDe({ url: img('v') + '#enfoque=10,20' }, { url: img('v') }, { url: img('n') }).url, img('n'))
  assert.equal(conImagenesDe({ url: img('v') }, { url: img('v') + '#enfoque=1,2' }, { url: img('n') + '#enfoque=3,4' }).url, img('n') + '#enfoque=3,4')
})

test('conImagenesDe: nueva vacía deja vacío; ruta que ya no existe se queda', () => {
  assert.equal(conImagenesDe({ imagen_url: img('v') }, { imagen_url: img('v') }, { imagen_url: '' }).imagen_url, '')
  assert.equal(conImagenesDe({ imagen_url: img('v') }, { imagen_url: img('v') }, {}).imagen_url, img('v'))
})

test('conImagenesDe: no muta los argumentos', () => {
  const args = [{ a: [{ image: img('v') }] }, { a: [{ image: img('v') }] }, { a: [{ image: img('n') }] }]
  const antes = JSON.stringify(args)
  conImagenesDe(...args)
  assert.equal(JSON.stringify(args), antes)
})

const lista = (...n) => ({ items: n.map(([titulo, u]) => ({ titulo, imagen_url: u })) })

test('conImagenesDe: vacía en ambos toma el enlace nuevo, aunque la persona cambiara un texto', () => {
  assert.deepEqual(conImagenesDe({ titulo: 'mío', imagen_url: '' }, { titulo: 'a', imagen_url: '' }, { titulo: 'a', imagen_url: img('n') }), { titulo: 'mío', imagen_url: img('n') })
  assert.equal(conImagenesDe({ imagen_url: null }, { imagen_url: null }, { imagen_url: img('n') }).imagen_url, img('n'))
  assert.deepEqual(conImagenesDe(lista(['uno', ''], ['mío', '']), lista(['uno', ''], ['dos', '']), lista(['uno', img('1')], ['dos', img('2')])), lista(['uno', img('1')], ['mío', img('2')]))
})

test('conImagenesDe: vaciada por la persona queda vacía y la puesta por ella se queda', () => {
  assert.equal(conImagenesDe({ imagen_url: '' }, { imagen_url: img('v') }, { imagen_url: img('n') }).imagen_url, '')
  assert.equal(conImagenesDe({ imagen_url: img('mia') }, { imagen_url: '' }, { imagen_url: img('n') }).imagen_url, img('mia'))
})

test('conImagenesDe: al quitar o agregar elementos cada uno conserva su imagen', () => {
  const base = lista(['a', ''], ['b', ''], ['c', '']), nuevo = lista(['a', img('a')], ['b', img('b')], ['c', img('c')])
  assert.deepEqual(conImagenesDe(lista(['b', ''], ['c', '']), base, nuevo), lista(['b', img('b')], ['c', img('c')]))
  assert.deepEqual(conImagenesDe(lista(['a', ''], ['Texto nuevo', ''], ['b', ''], ['c', '']), base, nuevo), lista(['a', img('a')], ['Texto nuevo', ''], ['b', img('b')], ['c', img('c')]))
})

test('conImagenesDe: una descripción en «imagen» no se copia', () => {
  assert.equal(conImagenesDe({ imagen: '' }, { imagen: '' }, { imagen: 'Un aula con estudiantes' }).imagen, '')
})
