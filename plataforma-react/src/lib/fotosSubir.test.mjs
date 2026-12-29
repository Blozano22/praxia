import { test } from 'node:test'
import assert from 'node:assert/strict'
import { alternarCarpeta, avisoRechazadas, contarFiltros, eleccionInicial, filtrarFotos, leerSoltado, revisarArchivos, sumarEtiquetas } from './fotosSubir.js'

const f = (name, size = 10, type = '') => ({ name, size, type, lastModified: 1 })

test('se aceptan fotos (también HEIC sin tipo) y lo demás se explica', () => {
  const r = revisarArchivos([f('a.JPG'), f('b.heic'), f('pegada', 5, 'image/png'), f('.DS_Store'), f('Thumbs.db'), f('v.mp4', 9, 'video/mp4'), f('c.cr2'), f('d.png', 0), f('e.png', 26 * 1024 * 1024), f('a.JPG')], 50)
  assert.deepEqual(r.aceptadas.map((x) => x.name), ['a.JPG', 'b.heic', 'pegada'])
  assert.deepEqual(r.rechazadas.map((x) => x.nombre), ['v.mp4', 'c.cr2', 'd.png', 'e.png'])
  assert.match(avisoRechazadas(r.rechazadas), /^No se añadieron «v\.mp4» .* y 1 más\.$/)
  const c = revisarArchivos([f('1.jpg'), f('2.jpg'), f('3.jpg')], 1)
  assert.equal(c.aceptadas.length, 1); assert.match(avisoRechazadas(c.rechazadas), /^Quedaron 2 fotos por fuera/)
  assert.equal(avisoRechazadas([]), '')
})

test('una carpeta soltada se recorre completa, aunque el navegador la entregue por grupos', async () => {
  const archivo = (n) => ({ isFile: true, file: (ok) => ok(f(n)) })
  const carpeta = (...grupos) => ({ isDirectory: true, createReader: () => { const g = [...grupos, []]; return { readEntries: (ok) => ok(g.shift()) } } })
  const items = [archivo('1.jpg'), carpeta([archivo('2.jpg')], [archivo('3.jpg'), carpeta([archivo('4.jpg')])])].map((e) => ({ kind: 'file', webkitGetAsEntry: () => e }))
  assert.deepEqual((await leerSoltado({ items })).map((x) => x.name), ['1.jpg', '2.jpg', '3.jpg', '4.jpg'])
  assert.deepEqual((await leerSoltado({ files: [f('x.jpg')] })).map((x) => x.name), ['x.jpg'])
})

test('Drive: vienen marcadas las nuevas hasta el cupo, y una carpeta se marca o desmarca entera', () => {
  const a = { fotos: [{ id: '1' }, { id: '2', ya: true }, { id: '3' }] }, b = { fotos: [{ id: '4' }, { id: '5' }] }
  assert.deepEqual([...eleccionInicial([a, b], 3)], ['1', '3', '4'])
  assert.deepEqual([...alternarCarpeta(new Set(['1']), a.fotos, 50)], ['1', '3'])
  assert.deepEqual([...alternarCarpeta(new Set(['1', '3', '4']), a.fotos, 50)], ['4'])
  assert.deepEqual([...alternarCarpeta(new Set(['9']), b.fotos, 2)], ['9', '4'])
})

test('buscar sin tildes y con las palabras en cualquier orden; las quitadas solo en su filtro', () => {
  const l = [{ id: 'IMG-0001', descripcion: 'Formación en el patio', etiquetas: ['uniforme'], uniformados: true }, { id: 'IMG-0002', descripcion: 'Aula vacía', etiquetas: [], mia: true }, { id: 'IMG-0003', descripcion: 'Patio', oculta: true, mia: true }]
  const ids = (k, q) => filtrarFotos(l, k, q).map((x) => x.id)
  assert.deepEqual(ids('todas', 'patio FORMACION'), ['IMG-0001']); assert.deepEqual(ids('todas', ''), ['IMG-0001', 'IMG-0002'])
  assert.deepEqual(ids('quitadas', ''), ['IMG-0003']); assert.deepEqual(ids('mias', ''), ['IMG-0002'])
  assert.deepEqual(contarFiltros(l), { todas: 2, con: 1, sin: 1, mias: 1, quitadas: 1 })
})

test('etiquetas: varias a la vez, sin repetir y máximo 14', () => {
  assert.deepEqual(sumarEtiquetas(['aula'], ' Aula, Patio  grande;; mesa'), ['aula', 'patio grande', 'mesa'])
  assert.equal(sumarEtiquetas([], Array.from({ length: 20 }, (_, i) => 'e' + i).join(',')).length, 14)
})
