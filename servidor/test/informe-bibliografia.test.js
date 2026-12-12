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

test('informe: cada enlace en su fila, con su tipo y sin repetirse dentro de la lectura', () => {
  const { enlaces, referencias } = armarInforme(proyectos, lecturas, fuentes)
  const e = enlaces.filter(x => x.nombre === 'Ética & Ley')
  assert.deepEqual(e.map(x => [x.n, x.tipo_enlace, x.enlace]), [[1, 'DOI', 'https://doi.org/10.1/x'], [2, 'Escrito en el syllabus', 'https://x.org'], [2, 'Realmente leído', 'https://x.org/leido']])
  assert.equal(referencias.find(r => r.nombre === 'Ética & Ley' && r.n === 2).enlace, 'https://x.org/leido')
  assert.deepEqual(enlaces.filter(x => x.nombre === 'Doc Penal').map(x => x.tipo_enlace), ['Escrito en el syllabus', 'Página de bloqueo del sitio (no es la fuente)'])
})

test('informe: Excel con cuatro hojas, nombre combinado una vez por lectura y caracteres escapados', () => {
  const inf = armarInforme(proyectos, lecturas, fuentes)
  const x = libroExcel(inf)
  assert.deepEqual([...x.matchAll(/ss:Name="([^"]+)"/g)].map(m => m[1]), ['Syllabus', 'Enlaces por syllabus', 'Lecturas', 'Referencias'])
  const hojaE = x.slice(x.indexOf('Enlaces por syllabus'), x.indexOf('ss:Name="Lecturas"'))
  assert.match(hojaE, /ss:MergeDown="2"/)
  assert.equal((hojaE.match(/Ética &amp; Ley/g) || []).length, 1)
  assert.match(hojaE, /<Cell ss:Index="2"/)
  assert.ok(!hojaE.includes('<AutoFilter'))
  assert.match(x, /&lt;Título&gt;/)
  assert.ok(!x.includes('<Título>'))
})
