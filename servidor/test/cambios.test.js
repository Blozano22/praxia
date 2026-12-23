// Guardado por cambios del curso: aplicar() del servidor y su pareja de la pantalla (plataforma-react/src/lib/cambios.js) deben entender lo mismo.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { aplicar, ErrorCambios, MAX_CAMBIOS } from '../src/cambios.js'
import * as pantalla from '../../plataforma-react/src/lib/cambios.js'

const base = () => ({ id: 'c1', curso: 'Didáctica', guionesUnidad: { 2: { archivos: [{ nombre: 'g1', aprobado: false, guion: { a: 1 } }] } }, lista: [1, 2] })

test('pone y quita siguiendo la ruta, sin tocar lo que recibe', () => {
  const original = base()
  const r = aplicar(original, [
    { ruta: ['guionesUnidad', '2', 'archivos', 0, 'aprobado'], valor: true },
    { ruta: ['guionesUnidad', '2', 'archivos', '0', 'guion'], quitar: true },
    { ruta: ['nueva'], valor: null },
    { ruta: ['lista', 1], valor: 9 }
  ])
  assert.deepEqual(r.guionesUnidad['2'].archivos[0], { nombre: 'g1', aprobado: true })
  assert.equal(r.nueva, null)
  assert.deepEqual(r.lista, [1, 9])
  assert.deepEqual(original, base())
})

test('rechaza (400) rutas vacías, caminos que no existen, claves peligrosas y demasiados cambios', () => {
  const malos = [
    [{ ruta: [], valor: 1 }],
    [{ valor: 1 }],
    [{ ruta: ['no', 'hay'], valor: 1 }],
    [{ ruta: ['lista', 2], valor: 1 }], // en un arreglo el índice debe existir
    [{ ruta: ['lista', -1], valor: 1 }],
    [{ ruta: ['lista', 'x'], valor: 1 }],
    [{ ruta: ['lista', 0], quitar: true }], // quitar solo borra claves de objeto
    [{ ruta: ['noExiste'], quitar: true }],
    [{ ruta: ['curso', 'x'], valor: 1 }],
    [{ ruta: ['toString', 'x'], valor: 1 }],
    [{ ruta: ['curso'] }],
    [{ ruta: ['__proto__', 'x'], valor: 1 }],
    [{ ruta: ['guionesUnidad', 'constructor'], valor: 1 }],
    [{ ruta: ['prototype'], valor: 1 }],
    Array.from({ length: MAX_CAMBIOS + 1 }, () => ({ ruta: ['curso'], valor: 'x' })),
    'no es una lista'
  ]
  for (const c of malos) assert.throws(() => aplicar(base(), c), (e) => e instanceof ErrorCambios && e.estado === 400, JSON.stringify(c).slice(0, 80))
  assert.equal({}.x, undefined)
  assert.equal(aplicar(base(), Array.from({ length: MAX_CAMBIOS }, () => ({ ruta: ['curso'], valor: 'x' }))).curso, 'x')
})

// Generador con semilla: si algo falla se puede repetir.
function azarDe(semilla) {
  let s = semilla
  return (n) => { s = (s * 1103515245 + 12345) % 2147483648; return Math.floor((s / 2147483648) * n) }
}
const CLAVES = ['a', 'b', 'c', '0', '2', 'archivos', 'guion', 'nombre', 'url', 'aprobado', 'con espacio', 'ñ.punto']
function valor(az, hondo) {
  switch (az(hondo > 3 ? 4 : 6)) {
    case 0: return az(100)
    case 1: return 't' + az(20)
    case 2: return az(2) === 0
    case 3: return null
    case 4: return Array.from({ length: az(4) }, () => valor(az, hondo + 1))
    default: return Object.fromEntries(Array.from({ length: az(5) }, () => [CLAVES[az(CLAVES.length)], valor(az, hondo + 1)]))
  }
}
function mutar(az, v, hondo) {
  if (az(5) === 0) return valor(az, hondo)
  if (Array.isArray(v)) {
    const r = v.map((x) => (az(3) === 0 ? mutar(az, x, hondo + 1) : x))
    if (az(5) === 0) r.push(valor(az, hondo + 1))
    if (az(6) === 0) r.splice(az(r.length || 1), 1)
    return r
  }
  if (v && typeof v === 'object') {
    const r = {}
    for (const [k, x] of Object.entries(v)) if (az(7)) r[k] = az(2) === 0 ? mutar(az, x, hondo + 1) : x
    if (az(3) === 0) r[CLAVES[az(CLAVES.length)]] = valor(az, hondo + 1)
    return r
  }
  return az(3) === 0 ? valor(az, hondo) : v
}

test('300 casos al azar: aplicar(base, diferencias(base, nuevo)) deja exactamente «nuevo» en el servidor y en la pantalla', () => {
  const az = azarDe(20261222)
  let conCambios = 0
  for (let i = 0; i < 300; i++) {
    const raiz = () => ({ id: 'c1', programa: 'P', curso: 'C', datos: valor(az, 0), otro: valor(az, 0), tercero: valor(az, 0) })
    const antes = raiz()
    const nuevo = az(10) === 0 ? raiz() : { ...mutar(az, { datos: antes.datos, otro: antes.otro, tercero: antes.tercero }, 0), id: 'c1', programa: 'P', curso: 'C' }
    const limpio = JSON.parse(JSON.stringify(nuevo))
    const cambios = JSON.parse(JSON.stringify(pantalla.diferencias(antes, limpio))) // viajan como JSON
    if (cambios.length) conCambios++
    assert.deepStrictEqual(aplicar(antes, cambios), limpio, 'servidor, caso ' + i)
    assert.deepStrictEqual(pantalla.aplicar(antes, cambios), limpio, 'pantalla, caso ' + i)
  }
  assert.ok(conCambios > 200, 'los casos cambian algo: ' + conCambios)
})

test('pantalla: dos unidades distintas no chocan en un curso sin guionesUnidad ni temas', () => {
  const base = { curso: 'A' }
  const uno = { curso: 'A', guionesUnidad: { 1: { archivos: [1] } }, temas: {} }
  const dos = { curso: 'A', guionesUnidad: { 2: { archivos: [2] } } }
  assert.equal(pantalla.chocan(pantalla.tocado(base, uno), pantalla.tocado(base, dos)), false)
  assert.deepEqual(pantalla.tocado(base, { ...base, guionesUnidad: {}, temas: {} }), [])
  const unido = pantalla.loMio(base, uno, dos)
  assert.deepEqual(Object.keys(unido.guionesUnidad), ['1', '2'])
  assert.equal('temas' in unido, false) // no se inventan claves que el servidor no tiene
})

test('pantalla: lo que se envía tras comparar sigue siendo válido para un servidor sin esas claves', () => {
  const servidor = { curso: 'A' } // lo que hay de verdad
  const mio = pantalla.aplicar(servidor, pantalla.tocado({ curso: 'A' }, { curso: 'A', guionesUnidad: { 1: { x: 1 } } }))
  assert.deepEqual(aplicar(servidor, pantalla.diferencias(servidor, mio)), mio)
})
