import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cargarEntregables, categoriaActividad, CATEGORIAS_ENTREGABLES, entregablesDeCsv, esEntregable, nombreArchivo, reiniciarEntregables } from '../src/pipeline/entregables.js'

test('categoría de la matriz desde el nombre de la plantilla de actividad', () => {
  assert.equal(categoriaActividad('act-g-08-tec-c-v1'), 'ACT-G-08')
  assert.equal(categoriaActividad('act-g-01-c-v2'), 'ACT-G-01')
  assert.equal(categoriaActividad('act-e-01-pro-c-v1'), 'ACT-E-01-PRO')
  assert.equal(categoriaActividad('ACT-E-04-ESP-P-V3'), 'ACT-E-04-ESP')
  assert.equal(categoriaActividad('g-08-c-v1'), null)
  assert.equal(categoriaActividad(null), null)
})

test('entregable según la columna «Actividad / Entregable» de la matriz', () => {
  assert.equal(esEntregable('act-g-08-tec-c-v1'), true) // Tarea
  assert.equal(esEntregable('act-g-11-doc-c-v1'), true) // Foro estructurado
  assert.equal(esEntregable('act-g-01-tec-c-v1'), false) // Emparejamiento
  assert.equal(esEntregable('act-e-01-pro-c-v1'), true) // Elaboración de guía de sensibilización
  assert.equal(esEntregable('act-e-08-pro-c-v1'), false) // Juego de roles
  assert.equal(esEntregable('act-e-01-tec-c-v1'), false) // Análisis de incidente
  assert.equal(esEntregable(''), false)
})

test('nombre de archivo ordenable: el entregable queda junto a su recurso', () => {
  assert.equal(nombreArchivo({ codigo: 'U1-T1-R1', titulo: 'Fundamentos y características' }), 'U1-T1-R1-Fundamentos_y_caracteristicas')
  assert.equal(nombreArchivo({ codigo: 'U1-T1-R1', titulo: 'Fundamentos y características' }, true), 'U1-T1-R1.1-ENTREGABLE')
  assert.equal(nombreArchivo({ id: 'x1' }), 'x1')
})

const CSV = '"CATÁLOGO, con coma y ""comillas""",,,\nID de la actividad,Ámbito,Nombre de la actividad,Actividad / Entregable,Nombre en TEC\n' +
  ['ACT-G-01,General,Emparejamiento,Actividad,"Unir, pares"', 'ACT-G-05,General,Mapa,Entregable,', 'ACT-G-08,General,Tarea,Entregable,', 'ACT-E-03-TEC,Específica,Caso,Actividad,', 'ACT-E-09-DOC,Específica,Ensayo, Entregable ,', 'otra fila,,,,'].join('\r\n')

test('la hoja de la matriz: solo las filas marcadas «Entregable», buscando las columnas por su nombre', () => {
  assert.deepEqual([...entregablesDeCsv(CSV)].sort(), ['ACT-E-09-DOC', 'ACT-G-05', 'ACT-G-08'])
  assert.throws(() => entregablesDeCsv('<html>Iniciar sesión</html>'), /no trae las columnas/) // hoja privada: Google responde con su página de acceso
  assert.throws(() => entregablesDeCsv('ID de la actividad,Actividad / Entregable\nACT-G-01,Entregable'), /muy pocas/)
})

test('lectura en vivo: usa la hoja; si falla, la última copia buena o la lista de respaldo (nunca falla la pantalla)', async () => {
  reiniciarEntregables()
  const ok = async () => ({ ok: true, status: 200, text: async () => CSV })
  const caida = async () => { throw new Error('sin red') }
  // sin dirección (pruebas): la lista de respaldo
  assert.equal((await cargarEntregables({ url: '' })).origen, 'respaldo')
  // falla sin copia previa: respaldo y el motivo
  let m = await cargarEntregables({ url: 'http://hoja', fetchFn: caida, forzar: true })
  assert.equal(m.origen, 'respaldo'); assert.equal(m.conjunto, CATEGORIAS_ENTREGABLES); assert.match(m.error, /sin red/)
  // lee la hoja: esEntregable usa lo leído (ACT-G-05 no está en el respaldo)
  m = await cargarEntregables({ url: 'http://hoja', fetchFn: ok, forzar: true })
  assert.equal(m.origen, 'hoja'); assert.equal(esEntregable('act-g-05-tec-c-v1'), true); assert.equal(esEntregable('act-g-02-tec-c-v1'), false)
  // dentro de los 5 minutos no vuelve a leer
  let llamadas = 0
  m = await cargarEntregables({ url: 'http://hoja', fetchFn: async () => { llamadas++; return ok() } })
  assert.equal(llamadas, 0); assert.equal(m.origen, 'hoja')
  // la hoja deja de responder: sigue con la última copia buena
  m = await cargarEntregables({ url: 'http://hoja', fetchFn: async () => ({ ok: false, status: 500, text: async () => '' }), forzar: true })
  assert.equal(m.origen, 'copia'); assert.equal(m.conjunto.has('ACT-G-05'), true); assert.match(m.error, /500/)
  reiniciarEntregables()
})