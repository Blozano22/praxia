import test from 'node:test'
import assert from 'node:assert/strict'
import { ajustar, cajaDe, camino, cuantos, devolver, faltaParaDevolver, faltaParaEntregar, mezclar, mover, numerar, paraDiseno, puedeAprobar, recto, resumenPorParte, seVe, siguienteNumero, sumarPunto, ubicar } from './revision-visual.js'

const cap = (id, ...estados) => ({ id, comentarios: estados.map((estado, i) => ({ id: id + i, estado, hilo: [] })) })

test('mover y medir: cada forma conserva su tamaño', () => {
  for (const f of [{ pts: [[0, 0], [10, 20]] }, { x1: 10, y1: 5, x2: 0, y2: 25 }, { tipo: 'rect', x: 1, y: 2, w: 10, h: 20 }, { tipo: 'texto', x: 1, y: 2, tam: 10, texto: 'a\nbb' }]) {
    const a = cajaDe(f), b = cajaDe(mover(f, 7, -3))
    assert.deepEqual([b.x - a.x, b.y - a.y, b.w, b.h], [7, -3, a.w, a.h])
  }
})
test('ajustar: la esquina opuesta no se mueve y nunca queda al revés', () => {
  const r = { tipo: 'rect', x: 10, y: 10, w: 20, h: 20 }
  assert.deepEqual(cajaDe(ajustar(r, 'se', 50, 40)), { x: 10, y: 10, w: 40, h: 30 })
  assert.deepEqual(cajaDe(ajustar(r, 'no', 0, 5)), { x: 0, y: 5, w: 30, h: 25 })
  const c = cajaDe(ajustar(r, 'no', 90, 90)); assert.deepEqual([c.w, c.h, c.x + c.w, c.y + c.h], [4, 4, 30, 30])
  const t = ajustar({ tipo: 'texto', x: 0, y: 0, tam: 10, texto: 'hola' }, 'se', cajaDe({ tipo: 'texto', x: 0, y: 0, tam: 10, texto: 'hola' }).w * 2, 5)
  assert.equal(Math.round(t.tam), 20)
  assert.ok(ajustar({ pts: [[0, 0], [10, 0]] }, 'se', 20, 0).pts.every((p) => p.every(Number.isFinite)))
})
test('con Mayús la línea va recta y la figura queda cuadrada', () => {
  assert.deepEqual(recto(0, 0, 100, 8).map(Math.round), [100, 0])
  assert.deepEqual(recto(0, 0, -30, 50, true), [-50, 50])
})
test('trazos: sin puntos repetidos y un clic suelto no deja nada', () => {
  assert.equal(sumarPunto([[0, 0]], [1, 0], 3).length, 1); assert.equal(sumarPunto([[0, 0]], [5, 0], 3).length, 2)
  assert.ok(!/NaN/.test(camino([[0, 0], [5, 5], [9, 1], [12, 4]])))
  assert.equal(seVe({ tipo: 'rect', w: 1, h: 1 }, 4), false); assert.equal(seVe({ tipo: 'texto', texto: ' ' }, 4), false); assert.equal(seVe({ x1: 0, y1: 0, x2: 30, y2: 0 }, 4), true)
})
test('todo comentario tiene su número sobre la imagen, también los de toda la captura', () => {
  const raya = { tipo: 'linea', g: 4, x1: 100, y1: 300, x2: 400, y2: 300 }, c = (...comentarios) => ({ w: 1000, h: 500, formas: [raya], comentarios }), todo = (id) => ({ id, x: null, y: null })
  const [junto] = ubicar(c(todo('a')), 1); assert.deepEqual([junto.x, junto.y], [406, 294])
  const varios = ubicar(c({ id: 'p', x: 7, y: 9 }, todo('a'), todo('b')), 0.5); assert.deepEqual(varios.map((x) => [x.x, x.y]), [[7, 9], [24, 88], [108, 88]])
  const orilla = ubicar({ ...c(todo('a')), formas: [{ ...raya, x2: 999, y1: 2, y2: 2 }] }, 1)[0]; assert.deepEqual([orilla.x, orilla.y], [966, 34])
  assert.ok(ubicar({ ...c(todo('a'), todo('b'), todo('d')), w: 100 }, 1).every((x) => x.x + 32 <= 100))
})
test('los números corren por toda la revisión', () => assert.deepEqual([...numerar([cap('a', 'nuevo', 'nuevo'), cap('b', 'nuevo')]).values()], [1, 2, 3]))
test('el auditor no puede devolver con capturas sin comentario ni con correcciones sin revisar', () => {
  assert.match(faltaParaDevolver([]), /al menos una/)
  assert.match(faltaParaDevolver([cap('a', 'nuevo'), cap('b')]), /captura 2/)
  assert.match(faltaParaDevolver([cap('a', 'nuevo', 'hecho')]), /Falta revisar 1/)
  assert.equal(faltaParaDevolver([cap('a', 'reabierto', 'cerrado')]), '')
})
test('diseño entrega con todo hecho; se aprueba con todo cerrado', () => {
  const d = devolver([cap('a', 'nuevo', 'reabierto', 'cerrado')])
  assert.equal(cuantos(d, 'pendiente'), 2); assert.match(faltaParaEntregar(d), /Faltan 2/); assert.equal(puedeAprobar(d), false)
  assert.equal(faltaParaEntregar([cap('a', 'hecho')]), ''); assert.equal(puedeAprobar([cap('a', 'cerrado')]), true); assert.equal(puedeAprobar([]), true)
})
test('el número de un comentario no cambia al agregar otro en una captura anterior', () => {
  const l = [{ id: 'a', comentarios: [{ id: 'x', n: 1 }, { id: 'z', n: 3 }] }, { id: 'b', comentarios: [{ id: 'y', n: 2 }] }]
  assert.equal(numerar(l).get('y'), 2); assert.equal(siguienteNumero(l), 4); assert.equal(siguienteNumero([]), 1)
})
test('diseño no ve lo que el auditor aún no envía, y el mensaje lleva cada corrección en su parte', () => {
  const l = [{ id: 'a', parte: 'recurso', comentarios: [{ id: '1', texto: 'uno', estado: 'pendiente', hilo: [] }, { id: '2', texto: 'dos', estado: 'reabierto', hilo: [{ texto: 'hecho' }, { texto: 'falta la coma' }] }] }, { id: 'b', parte: 'actividad', comentarios: [{ id: '3', texto: 'tres', estado: 'nuevo', hilo: [] }] }]
  const d = paraDiseno(l)
  assert.equal(d.length, 1); assert.deepEqual(d[0].comentarios.map((x) => x.estado), ['pendiente', 'hecho']); assert.equal(d[0].comentarios[1].hilo.length, 1)
  assert.deepEqual(resumenPorParte(l).map((x) => [x.parte, x.mensaje.split('\n').slice(1).join('|')]), [['recurso', '2. falta la coma'], ['actividad', '3. tres']])
})
test('dos personas a la vez: se conserva lo de las dos, sin números repetidos', () => {
  const c = (id, comentarios, formas = []) => ({ id, parte: 'recurso', formas, comentarios }), x = (id, n, texto = '') => ({ id, n, texto, estado: 'nuevo' })
  const base = [c('a', [x('1', 1)]), c('b', []), c('z', [])]
  const mias = [c('a', [x('1', 1, 'mío'), x('2', 2)], [{ id: 'f' }]), c('b', []), c('m', [])] // quité z, agregué m
  const suyas = [c('a', [x('1', 1), x('3', 2)], [{ id: 'g' }]), c('z', []), c('s', [])] // quitó b, agregó s
  const r = mezclar(base, mias, suyas)
  assert.deepEqual(r.map((y) => y.id), ['a', 's', 'm'])
  assert.deepEqual(r[0].comentarios.map((y) => [y.id, y.n, y.texto]), [['1', 1, 'mío'], ['3', 2, ''], ['2', 3, '']])
  assert.deepEqual(r[0].formas.map((y) => y.id), ['g', 'f'])
  assert.deepEqual(mezclar(base, base, suyas), suyas); assert.deepEqual(mezclar(base, mias, base).map((y) => y.id), ['a', 'b', 'm'])
})
