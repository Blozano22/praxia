// Fase 2: lanzar la generación de matrices desde Praxia. n8n se simula con un servidor HTTP local que confirma (ack) la orden;
// el resultado llega después por avisos firmados, como en producción.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import EmbeddedPostgres from 'embedded-postgres'
import pg from 'pg'

const aqui = path.dirname(fileURLToPath(import.meta.url))
const PUERTO_PG = 59421
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ova-pg-compl-'))
const servidorPg = new EmbeddedPostgres({ databaseDir: dir, user: 'postgres', password: 'duenio', port: PUERTO_PG, persistent: false })
const CLAVE = 'ClaveSegura123'
const SECRETO = 'secreto-de-prueba-0123456789abcdef0123456789'
const CARPETA = 'https://drive.google.com/drive/folders/carpetaMatrices1'

let servidor, base, pool, n8n, config
const recibidas = []
const urlsRecibidas = [] // ruta de cada orden recibida (paralela a «recibidas»)
let respuestaN8n = { estado: 200, cuerpo: { ok: true } }
const ids = {}

before(async () => {
  await servidorPg.initialise()
  await servidorPg.start()
  await servidorPg.createDatabase('ova')
  const dueno = new pg.Client({ connectionString: `postgres://postgres:duenio@localhost:${PUERTO_PG}/ova` })
  await dueno.connect()
  await dueno.query("CREATE ROLE ova_app LOGIN PASSWORD 'appclave' NOSUPERUSER NOBYPASSRLS")
  for (const f of ['001_esquema.sql', '002_bibliografia.sql', '005_asignacion_variantes.sql', '007_pipeline_plantilla.sql', '008_pipeline_contenido.sql', '009_pipeline_contenido_editado.sql', '010_pipeline_aprobacion.sql', '011_plantilla_archivo.sql', '012_banco_iconos.sql', '013_asignacion_por_unidad.sql', '014_tipo_bibliografia.sql', '015_imagen_consumo_recurso.sql', '017_partes_recurso.sql', '018_estado_previo.sql', '019_actividad_tipos.sql', '020_alerta_actividad.sql', '021_matriz_actualizada.sql', '024_curso_diseno.sql', '025_asignar_diseno.sql', '026_correcciones.sql', '027_cola_regenerar.sql', '028_cola_partes.sql', '029_permiso_h5p.sql', '030_plantilla_reemplazada.sql', '031_disenador_sin_categorias.sql', '035_plantilla_pendiente.sql', '036_plantillas_rendimiento.sql', '037_entregable.sql', '039_regenerando_partes.sql', '040_formato_archivo.sql', '041_imagenes_publicadas.sql', '042_entregable_formato_archivo.sql', '045_curso_disenadores.sql', '045_plantilla_borradores.sql', '046_imagen_editada.sql', '046_plantilla_versiones.sql', '052_voz_indicacion.sql', '053_borrador_recurso.sql', '054_actividad_cambiada.sql', '055_actividad_separada.sql', '058_resultados.sql', '059_plantilla_versiones_permisos.sql']) await dueno.query(fs.readFileSync(path.join(aqui, '..', 'sql', f), 'utf8'))
  globalThis.__d = dueno
  n8n = http.createServer((req, res) => {
    const partes = []
    req.on('data', (c) => partes.push(c))
    req.on('end', () => {
      recibidas.push(JSON.parse(Buffer.concat(partes).toString('utf8') || '{}')); urlsRecibidas.push(req.url)
      res.writeHead(respuestaN8n.estado, { 'content-type': 'application/json' })
      res.end(JSON.stringify(respuestaN8n.cuerpo))
    })
  }).listen(0)
  process.env.DATABASE_URL = `postgres://ova_app:appclave@localhost:${PUERTO_PG}/ova`
  process.env.JWT_SECRET = crypto.randomBytes(48).toString('hex')
  process.env.PRUEBAS_PLANTILLAS = '0' // por defecto el modo de pruebas de plantillas está encendido; estas pruebas parten de apagado
  process.env.N8N_EVENTOS_SECRETO = SECRETO
  process.env.LIMITE_LANZAR_PIPELINE = '500'
  process.env.N8N_MATRICES_URL = 'http://127.0.0.1:' + n8n.address().port + '/webhook/matrices'
  process.env.N8N_PREPARACION_URL = 'http://127.0.0.1:' + n8n.address().port + '/webhook/preparacion'
  process.env.N8N_H5P_URL = 'http://127.0.0.1:' + n8n.address().port + '/webhook/h5p'
  const { crearApp } = await import('../src/app.js')
  const db = await import('../src/db.js')
  config = (await import('../src/config.js')).config
  const { hashClave } = await import('../src/seguridad.js')
  const { Q } = await import('../src/consultas.js')
  pool = db.pool
  for (const [nombre, correo, rol] of [['Ana', 'ana@u.co', 'docente,admin'], ['Beto', 'beto@u.co', 'docente'], ['Admin', 'admin@u.co', 'admin']]) ids[nombre.toLowerCase()] = (await pool.query(Q.usuarioCrear, [nombre, correo, await hashClave(CLAVE), rol.split(',')])).rows[0].id
  servidor = crearApp().listen(0)
  base = 'http://127.0.0.1:' + servidor.address().port
})

after(async () => {
  servidor && servidor.close()
  n8n && n8n.close()
  pool && (await pool.end())
  await globalThis.__d.end()
  await servidorPg.stop()
  fs.rmSync(dir, { recursive: true, force: true })
})

async function entrar(correo) {
  const r = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-ova': '1' }, body: JSON.stringify({ correo, clave: CLAVE }) })
  const cookie = (r.headers.get('set-cookie') || '').split(';')[0]
  const h = { cookie, 'x-ova': '1', 'content-type': 'application/json' }
  return (metodo, ruta, cuerpo) => fetch(base + '/api' + ruta, { method: metodo, headers: h, body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo) })
}
const curso = (id, aprobadas = [1, 2]) => ({
  id, programa: 'P', curso: 'Curso ' + id, creado: Date.now(), syllabusUrl: 'https://docs.google.com/document/d/syllabusX1234', carpetaUrl: CARPETA,
  syllabus: { estado: 'listo', mensaje: '', documentos: [1, 2, 3].map((u) => ({ unidad: u, nombre: 'U' + u, url: 'https://docs.google.com/document/d/g' + u + 'abcdefghij', aprobado: aprobadas.includes(u), visto: true, temas: [] })) },
  recursos: [], guiones: [], info: { nivel: 'Profesional' },
  guionesUnidad: Object.fromEntries([1, 2].map((u) => [u, { fecha: 1, archivos: [
    { nombre: 'Guion tema 2', tema: 2, url: 'https://docs.google.com/document/d/u' + u + 'g2abcdefghij', info: { nivel: 'Tecnológico' }, guion: { largo: 'x'.repeat(50) } },
    { nombre: 'Guion tema 1', tema: 1, url: 'https://docs.google.com/document/d/u' + u + 'g1abcdefghij', info: {} },
    { nombre: 'Sin enlace', tema: 3, url: '' }
  ] }]))
})
const firmado = async (obj) => {
  const cuerpo = JSON.stringify(obj)
  const fecha = String(Math.floor(Date.now() / 1000))
  const firma = crypto.createHmac('sha256', SECRETO).update(fecha + '.' + cuerpo).digest('hex')
  return fetch(base + '/api/n8n/eventos', { method: 'POST', headers: { 'content-type': 'application/json', 'x-praxia-fecha': fecha, 'x-praxia-firma': firma }, body: cuerpo })
}

const f = (s) => new Date(Date.now() - 600 * 1000 + s * 1000).toISOString()
let sec = 0
// Prepara un curso con matriz lista y N recursos GENERADOS con plantilla; devuelve el trabajo de la corrida inicial.
async function prepararCurso(ana, id, n) {
  assert.equal((await ana('PUT', '/proyectos/' + id, curso(id))).status, 200)
  const tm = (await (await ana('POST', '/proyectos/' + id + '/pipeline/matrices', { unidades: [1] })).json()).trabajo_id
  assert.equal((await firmado({ evento_id: id + '-m-fin', evento: 'matrices_fin', etapa: 'matrices', proyecto_id: id, ejecucion_id: 'ej-' + id + '-m', trabajo_id: tm, origen_trabajo_id: tm, secuencia: 1, fecha_evento: f(1),
    resultados: [{ unidad: 1, formacion: 'Tecnológico', resultado: 'creada', matriz: { id: 'M' + id, url: 'https://docs.google.com/spreadsheets/d/m1abcdefgh/edit', nombre: 'M' }, filas: [] }] })).status, 200)
  const t = (await (await ana('POST', '/proyectos/' + id + '/pipeline/h5p', {})).json()).trabajo_id
  for (let i = 1; i <= n; i++) {
    sec++
    assert.equal((await firmado({ evento_id: id + '-r-' + i, evento: 'h5p_recurso', etapa: 'h5p', trabajo_id: t, proyecto_id: id, ejecucion_id: 'ej-' + id, secuencia: sec, fecha_evento: f(sec), unidad: 1, id: 'r' + i, codigo: 'U1-T1-R' + i,
      estado: 'GENERADO', plantilla: 'quiz', enlace_recurso: 'https://drive.google.com/file/d/arch' + i + 'abcdef/view', contenido: { v: i } })).status, 200)
  }
  return t
}
const fin = (id, t, n, eje) => firmado({ evento_id: id + '-fin-' + n, evento: 'h5p_fin', etapa: 'h5p', trabajo_id: t, proyecto_id: id, ejecucion_id: eje || 'ej-' + id, secuencia: 900 + n, fecha_evento: new Date(Date.now() - 100000 + n * 1000).toISOString(), resumen: {} })
const esperar = async (cond) => { for (let i = 0; i < 100; i++) { if (await cond()) return true; await new Promise((r) => setTimeout(r, 50)) } return false }
const colaDe = async (id) => (await pool.query('SELECT codigo FROM regenerar_cola WHERE proyecto_id = $1 ORDER BY codigo', [id])).rows.map((x) => x.codigo)

const insertar = (id, codigo, unidad, extra = {}) => globalThis.__d.query(
  `INSERT INTO pipeline_recursos (propietario_id, proyecto_id, id, unidad, tema, codigo, generador, estado, plantilla, contenido, actividad, bibliografia, actualizado_en)
   VALUES ($1,$2,$3,$4,1,$3,'H5P',$5,'quiz','{"a":1}',$6,$7, now() - interval '1 hour')`,
  [ids.ana, id, codigo, unidad, extra.estado || 'GENERADO', extra.act ? '{"x":1}' : null, extra.bib ? '{"y":1}' : null])

test('completar: lista por recurso lo que falta (PRES/VI sin bibliografia ni actividad; EN_PROCESO fuera) y el POST manda a n8n solo esas partes', async () => {
  const ana = await entrar('ana@u.co')
  const t = await prepararCurso(ana, 'curso-compl', 0)
  assert.equal((await fin('curso-compl', t, 1)).status, 200)
  await insertar('curso-compl', 'U1-T1-R1', 1)                          // sin actividad asignada, sin bib -> bibliografia
  await insertar('curso-compl', 'U1-T1-R2', 1)                          // con actividad asignada y sin bib -> ambas
  await insertar('curso-compl', 'U1-T1-R3', 1, { bib: true })            // asignada, con bib -> actividad
  await insertar('curso-compl', 'U1-T1-R4', 1, { bib: true })            // sin asignacion, con bib -> nada
  await insertar('curso-compl', 'U1-T1-R5', 1, { act: true, bib: true }) // completo
  await insertar('curso-compl', 'U1-PRES', 1)                            // presentacion: nada
  await insertar('curso-compl', 'U1-VI', 1)                              // video: nada
  await insertar('curso-compl', 'U1-T1-R6', 1, { estado: 'EN_PROCESO' }) // en proceso: fuera
  for (const n of [2, 3]) await globalThis.__d.query("INSERT INTO asignacion_variantes (propietario_id, proyecto_id, codigo, unidad, categoria, formacion, plantilla, estado, asignada_en) VALUES ($1,'curso-compl',$2,1,'G-12','tecnologico','g-12-tec-v0' || $3::text,'asignada', now())", [ids.ana, 'U1-T1-A' + n, String(n)])
  const g = await (await ana('GET', '/proyectos/curso-compl/pipeline/completar')).json()
  assert.deepEqual(g.recursos, [{ codigo: 'U1-T1-R1', falta: ['bibliografia'] }, { codigo: 'U1-T1-R2', falta: ['actividad', 'bibliografia'] }, { codigo: 'U1-T1-R3', falta: ['actividad'] }])
  assert.deepEqual((await (await ana('GET', '/proyectos/curso-compl/pipeline')).json()).completar, g.recursos)
  const antes = recibidas.length
  const p = await ana('POST', '/proyectos/curso-compl/pipeline/completar')
  assert.equal(p.status, 202)
  assert.equal(recibidas.length, antes + 1)
  const orden = recibidas[recibidas.length - 1].regenerar
  assert.deepEqual(orden.map((x) => [x.codigo, x.partes]), [['U1-T1-R1', ['bibliografia']], ['U1-T1-R2', ['actividad', 'bibliografia']], ['U1-T1-R3', ['actividad']]])
  assert.ok(orden.every((x) => x.actual && !x.imagenes))
})

test('completar: sin nada que completar 409; con corrida en curso queda en cola con sus partes; sin permiso no pasa', async () => {
  const ana = await entrar('ana@u.co')
  assert.equal((await ana('POST', '/proyectos/curso-compl/pipeline/completar')).status, 409) // los de arriba ya estan EN_PROCESO
  await prepararCurso(ana, 'curso-compl2', 0)
  await insertar('curso-compl2', 'U1-T1-R1', 1)
  const antes = recibidas.length
  const r = await ana('POST', '/proyectos/curso-compl2/pipeline/completar') // la corrida inicial sigue en curso
  assert.equal(r.status, 202)
  assert.equal((await r.json()).encolado, true)
  assert.equal(recibidas.length, antes)
  const c = (await pool.query('SELECT codigo, partes FROM regenerar_cola WHERE proyecto_id = $1', ['curso-compl2'])).rows
  assert.deepEqual(c.map((x) => [x.codigo, x.partes]), [['U1-T1-R1', ['bibliografia']]])
  const beto = await entrar('beto@u.co')
  assert.notEqual((await beto('POST', '/proyectos/curso-compl2/pipeline/completar')).status, 202)
})
