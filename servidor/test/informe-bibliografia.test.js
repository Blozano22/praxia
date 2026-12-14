// Informe de bibliografía: todas las lecturas (como «Lecturas por syllabus»), una fila por enlace de sus referencias, nombre combinado y Excel bien escapado. Sin base de datos.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { armarInforme, libroExcel } from '../src/bibliografia/informe.js'

const P = 'p-1'
const proyectos = [{ propietario_id: P, id: 'c1', programa: 'Derecho', curso: 'Ética & Ley', syllabus_url: 'https://docs.google.com/document/d/AAA' }]
const lecturas = [
  { id: 't1', propietario_id: P, proyecto_id: 'c1', vinculada_app: true, syllabus_doc: 'AAA', syllabus_titulo: 'Ética', estado: 'listo', creado: '2026-12-01T15:00:00Z', responsable: 'Ana' },
  { id: 't2', propietario_id: P, proyecto_id: null, vinculada_app: null, syllabus_doc: 'BBB', syllabus_titulo: 'Doc Penal', estado: 'listo', creado: '2026-12-03T15:00:00Z', responsable: 'Lili' },
  { id: 't9', propietario_id: P, proyecto_id: null, vinculada_app: null, syllabus_doc: null, syllabus_titulo: null, estado: 'error', creado: '2026-11-05T15:00:00Z', responsable: 'Lili' },
  { id: 't1', propietario_id: P, proyecto_id: 'c9', vinculada_app: false, syllabus_doc: 'AAA', syllabus_titulo: 'Ética', estado: 'listo', creado: '2026-12-01T15:00:00Z', responsable: 'Ana' }   // la misma lectura sirviendo a otro syllabus
]
const fuentes = [
  { trabajo_id: 't1', orden: 0, unidad: 1, categoria: 'basica', tipo: 'libro', estado: 'resuelta', referencia_apa: 'Pérez, A. (2020). <Título>.', url: null, url_final: null, doi: '10.1/x' },
  { trabajo_id: 't1', orden: 1, unidad: 2, categoria: 'complementaria', tipo: 'web', estado: 'sin_acceso', entrada_cruda: 'Web X', url: 'https://x.org', url_final: 'https://x.org/leido', doi: null },
  { trabajo_id: 't1', orden: 2, unidad: 2, categoria: 'basica', tipo: 'web', estado: 'resuelta', referencia_apa: 'Otra', url: 'https://x.org', url_final: null, doi: null },
  { trabajo_id: 't2', orden: 0, unidad: 1, categoria: 'basica', tipo: 'web', estado: 'resuelta', referencia_apa: 'Z', url: 'https://z.org', url_final: 'https://validate.perfdrive.com/abc', doi: null },
  { trabajo_id: 't9', orden: 0, unidad: 1, categoria: 'basica', tipo: 'web', estado: 'error', referencia_apa: 'Huérfana', url: 'https://h.org', url_final: null, doi: null }
]

test('informe: una fila por lectura (todas, como en pantalla), de la más reciente a la más antigua, sin duplicar', () => {
  const { resumen } = armarInforme(proyectos, lecturas, fuentes)
  assert.equal(resumen.length, 3)
  assert.deepEqual(resumen.map(r => r.nombre), ['Doc Penal', 'Ética & Ley', 'Sin syllabus vinculado'])
  const e = resumen[1]
  assert.deepEqual([e.total, e.basicas, e.complementarias, e.leidas, e.sin_acceso, e.lectura, e.responsable], [3, 2, 1, 2, 1, 'Terminada', 'Ana'])
})

test('informe: el nombre sigue la regla de la pantalla: curso, si no título del documento, si no «Sin syllabus vinculado»', () => {
  const { resumen } = armarInforme(proyectos, lecturas, fuentes)
  assert.deepEqual(resumen.map(r => r.syllabus.split('\n')[0]), ['Doc Penal', 'Ética & Ley', 'Sin syllabus vinculado'])
  assert.ok(resumen.every(r => /\n\d{2}\/\d{2}\/\d{4}/.test(r.syllabus)), 'la fecha acompaña al nombre para distinguir lecturas')
})

test('informe: solo el enlace realmente leído, numerado 1, 2, 3… seguido en toda la hoja', () => {
  const { enlaces, referencias } = armarInforme(proyectos, lecturas, fuentes)
  const e = enlaces.filter(x => x.nombre === 'Ética & Ley')
  assert.deepEqual(e.map(x => [x.n, x.tipo_enlace, x.enlace]), [[1, 'Realmente leído', 'https://x.org/leido']])
  assert.equal(referencias.find(r => r.nombre === 'Ética & Ley' && r.n === 2).enlace, 'https://x.org/leido')
  assert.equal(enlaces.filter(x => x.nombre === 'Doc Penal').length, 0)
})

test('informe: Excel con cuatro hojas, nombre combinado una vez por lectura y caracteres escapados', () => {
  const inf = armarInforme(proyectos, lecturas, fuentes)
  const x = libroExcel(inf)
  assert.deepEqual([...x.matchAll(/ss:Name="([^"]+)"/g)].map(m => m[1]), ['Syllabus', 'Enlaces por syllabus', 'Lecturas', 'Referencias'])
  const hojaE = x.slice(x.indexOf('Enlaces por syllabus'), x.indexOf('ss:Name="Lecturas"'))
  assert.equal((hojaE.match(/Ética &amp; Ley/g) || []).length, 1)
  assert.ok(!hojaE.includes('<AutoFilter'))
  assert.match(x, /&lt;Título&gt;/)
  assert.ok(!x.includes('<Título>'))
})

test('informe: soloConGuiones deja solo syllabus con nombre y guiones generados', () => {
  const pr = [{ ...proyectos[0], guiones: 3 }]
  const todo = armarInforme(pr, lecturas, fuentes)
  const f = armarInforme(pr, lecturas, fuentes, { soloConGuiones: true })
  assert.ok(f.resumen.length < todo.resumen.length)
  assert.deepEqual(f.resumen.map(r => r.nombre), ['Ética & Ley'])
  assert.ok(f.enlaces.every(e => e.nombre === 'Ética & Ley') && f.referencias.every(e => e.nombre === 'Ética & Ley'))
  assert.deepEqual(f.syllabus.map(s => s.syllabus), ['Ética & Ley'])
})

test('informe: resaltar marca en amarillo un syllabus, y lo añade con 0 lecturas si no tiene lectura', () => {
  const r = armarInforme(proyectos, lecturas, fuentes, { resaltar: ['Ética & Ley', 'Sin lectura'] })
  assert.equal(r.syllabus.find(s => s.syllabus === 'Ética & Ley').resaltar, true)
  assert.deepEqual(r.syllabus.find(s => s.syllabus === 'Sin lectura'), { syllabus: 'Sin lectura', lecturas: 0, referencias: 0, resaltar: true })
  assert.match(libroExcel(r), /ss:StyleID="y"/)
})

test('informe: una lectura suelta se asigna al curso con guiones que cita sus enlaces', () => {
  const pr = [{ propietario_id: 'u1', id: 'pN', curso: 'Curso Nuevo', programa: '', guiones: 4, responsable: 'Ana', syllabus_url: '' }]
  const ls = [{ id: 'L1', propietario_id: 'u1', proyecto_id: null, vinculada_app: false, syllabus_doc: null, syllabus_titulo: null, estado: 'listo', creado: '2026-12-02T10:00:00Z', responsable: 'Ana' }]
  const fu = [{ trabajo_id: 'L1', orden: 0, url: 'https://a.org', url_final: 'https://a.org/x.pdf', estado: 'resuelta', entrada_cruda: 'A' }]
  const sin = armarInforme(pr, ls, fu, { soloConGuiones: true })
  assert.equal(sin.syllabus.length, 0)
  const con = armarInforme(pr, ls, fu, { soloConGuiones: true, coincidencias: [{ trabajo_id: 'L1', propietario_id: 'u1', proyecto_id: 'pN', aciertos: 3, con_url: 4 }] })
  assert.deepEqual(con.syllabus.map(s => s.syllabus), ['Curso Nuevo'])
  assert.equal(con.enlaces.length, 1)
})

test('informe: con soloConGuiones las lecturas de un syllabus se unen y no se repite ninguna URL', () => {
  const pr = [{ propietario_id: 'u1', id: 'pM', curso: 'Curso M', programa: '', guiones: 2, responsable: 'Ana', syllabus_url: '' }]
  const mk = (id, creado) => ({ id, propietario_id: 'u1', proyecto_id: 'pM', vinculada_app: true, syllabus_doc: null, syllabus_titulo: null, estado: 'listo', creado, responsable: 'Ana' })
  const ls = [mk('A', '2026-12-02T10:00:00Z'), mk('B', '2026-12-01T10:00:00Z')]
  const f = (t, o, u, fin, e) => ({ trabajo_id: t, orden: o, estado: e, entrada_cruda: 'Ref ' + o, referencia_apa: 'Ref ' + o, url: u, url_final: fin })
  const fu = [f('A', 0, 'https://a', 'https://a/leido', 'resuelta'), f('A', 1, 'https://b', null, 'sin_acceso'),
              f('B', 0, 'https://a', 'https://a/leido', 'resuelta'), f('B', 1, 'https://b', 'https://b/pdf', 'resuelta')]
  const r = armarInforme(pr, ls, fu, { soloConGuiones: true })
  assert.deepEqual(r.enlaces.map(e => [e.n, e.enlace]), [[1, 'https://a/leido'], [2, 'https://b/pdf']])
  assert.equal(r.referencias.length, 2)
  assert.equal(r.resumen.length, 1)
  assert.equal(r.resumen[0].leidas, 2)
})
