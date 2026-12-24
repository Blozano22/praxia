// Al publicar, el HTML de presentaciones y entregables también se guarda en el S3 (src/pipeline/html-s3.js). El servicio de plantillas y n8n se simulan.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import http from 'node:http'
import { fileURLToPath } from 'node:url'
import EmbeddedPostgres from 'embedded-postgres'
import pg from 'pg'

const aqui = path.dirname(fileURLToPath(import.meta.url))
const PUERTO_PG = 54431
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ova-pg-html-s3-'))
const servidorPg = new EmbeddedPostgres({ databaseDir: dir, user: 'postgres', password: 'duenio', port: PUERTO_PG, persistent: false })
const MIGRACIONES = ['001_esquema.sql', '002_bibliografia.sql', '005_asignacion_variantes.sql', '007_pipeline_plantilla.sql', '008_pipeline_contenido.sql', '009_pipeline_contenido_editado.sql', '010_pipeline_aprobacion.sql', '011_plantilla_archivo.sql', '012_banco_iconos.sql', '013_asignacion_por_unidad.sql', '014_tipo_bibliografia.sql', '015_imagen_consumo_recurso.sql', '017_partes_recurso.sql', '018_estado_previo.sql', '019_actividad_tipos.sql', '020_alerta_actividad.sql', '021_matriz_actualizada.sql', '024_curso_diseno.sql', '025_asignar_diseno.sql', '026_correcciones.sql', '027_cola_regenerar.sql', '028_cola_partes.sql', '029_permiso_h5p.sql', '030_plantilla_reemplazada.sql', '031_disenador_sin_categorias.sql', '035_plantilla_pendiente.sql', '036_plantillas_rendimiento.sql', '037_entregable.sql', '038_reparar_plantilla_entregable.sql', '039_regenerando_partes.sql', '040_formato_archivo.sql', '041_imagenes_publicadas.sql', '042_entregable_formato_archivo.sql', '045_curso_disenadores.sql', '045_plantilla_borradores.sql', '046_imagen_editada.sql', '046_plantilla_versiones.sql', '052_voz_indicacion.sql', '053_borrador_recurso.sql', '054_actividad_cambiada.sql', '055_actividad_separada.sql', '058_resultados.sql', '059_plantilla_versiones_permisos.sql']
const S3 = 'https://s3.prueba.co/'
let servicio, n8n, pool, Q, lanzarPublicar, html, ana, usuario
let falla = '', n8nCodigo = 202
const guardados = [], ordenes = []
const servir = async (fn) => { const s = http.createServer((q, r) => { let c = ''; q.on('data', (d) => { c += d }); q.on('end', () => fn(q, r, c ? JSON.parse(c) : {})) }); await new Promise((r) => s.listen(0, '127.0.0.1', r)); return s }
const url = (s) => 'http://127.0.0.1:' + s.address().port

before(async () => {
  await servidorPg.initialise(); await servidorPg.start(); await servidorPg.createDatabase('ova')
  const dueno = new pg.Client({ connectionString: `postgres://postgres:duenio@localhost:${PUERTO_PG}/ova` })
  await dueno.connect()
  await dueno.query("CREATE ROLE ova_app LOGIN PASSWORD 'appclave' NOSUPERUSER NOBYPASSRLS")
  for (const f of [...new Set([...MIGRACIONES, '055_actividad_separada.sql', '060_carpetas_s3.sql'])]) await dueno.query(fs.readFileSync(path.join(aqui, '..', 'sql', f), 'utf8'))
  await dueno.end()
  servicio = await servir((q, r, b) => {
    if (q.url !== '/moodle') { r.writeHead(404, { 'content-type': 'application/json' }); return r.end('{}') }
    guardados.push(b)
    if (falla === 'vieja') { r.writeHead(200, { 'content-type': 'text/html' }); return r.end('<p>archivo</p>') }
    if (falla) { r.writeHead(502, { 'content-type': 'application/json' }); return r.end(JSON.stringify({ ok: false, error: falla })) }
    r.writeHead(200, { 'content-type': 'application/json' }); r.end(JSON.stringify({ ok: true, url: S3 + b.guardar.ruta + '/' + b.guardar.nombre + '.html' }))
  })
  n8n = await servir((q, r, b) => { ordenes.push(b); r.writeHead(n8nCodigo, { 'content-type': 'application/json' }); r.end('{"ok":true}') })
  Object.assign(process.env, { DATABASE_URL: `postgres://ova_app:appclave@localhost:${PUERTO_PG}/ova`, JWT_SECRET: crypto.randomBytes(48).toString('hex'), N8N_EVENTOS_SECRETO: 'secreto-de-prueba-0123456789abcdef0123456789',
    SERVICIO_PLANTILLAS_URL: url(servicio), SERVICIO_PLANTILLAS_CLAVE: 'clave-del-servicio', N8N_PUBLICAR_URL: url(n8n) + '/webhook/publicar' })
  const db = await import('../src/db.js')
  Q = (await import('../src/consultas.js')).Q
  lanzarPublicar = (await import('../src/pipeline/lanzar.js')).lanzarPublicar
  html = await import('../src/pipeline/html-s3.js')
  pool = db.pool
  ana = (await pool.query(Q.usuarioCrear, ['Ana', 'ana@u.co', 'x', ['docente', 'admin']])).rows[0].id
  usuario = { id: ana, permisos: new Set(['proyectos.ver_propios']), roles: [] }
  await db.conUsuario(usuario, (c) => c.query("INSERT INTO proyectos (propietario_id, id, curso, programa, datos) VALUES ($1, 'curso-a', 'Curso de prueba', 'Programa de prueba', $2::jsonb)", [ana, JSON.stringify({ curso: 'Curso de prueba', programa: 'Programa de prueba', carpetaUrl: 'https://drive.google.com/drive/folders/abcdefghijk', info: {} })]))
})
after(async () => { servicio && servicio.close(); n8n && n8n.close(); pool && (await pool.end()); await servidorPg.stop(); fs.rmSync(dir, { recursive: true, force: true }) })

const insertar = (id, codigo, titulo, actividad = null, separada = null) => pool.query(
  "INSERT INTO pipeline_recursos (propietario_id, proyecto_id, id, unidad, codigo, titulo, estado, plantilla, contenido, actividad, actividad_separada, actualizado_en) VALUES ($1, 'curso-a', $2, 1, $3, $4, 'POR_REVISAR', 'g-13-tec-v01', '{\"titulo\":\"Año\"}'::jsonb, $5::jsonb, $6, now() - interval '1 hour')", [ana, id, codigo, titulo, actividad && JSON.stringify(actividad), separada])
const estado = async (id) => (await html.htmlS3Curso(ana, 'curso-a')).get(id)
const hasta = async (fn) => { for (let i = 0; i < 60; i++) { const v = await fn(); if (v) return v; await new Promise((r) => setTimeout(r, 50)) } throw new Error('no llegó') }
const publicar = (id) => lanzarPublicar({ usuario, proyectoId: 'curso-a', recursoId: id })
const otraVez = (id, titulo) => pool.query("UPDATE pipeline_recursos SET aprobado_en = NULL, estado = 'GENERADO', titulo = $2 WHERE id = $1", [id, titulo])
const BASE = 'Cursos/Programa-de-prueba/Curso-de-prueba/Unidad-1'

test('sin la migración 061 se publica igual y la lista no falla', async () => {
  await insertar('p0', 'U1-PRES', 'Previa')
  assert.equal((await publicar('p0')).codigo, 202)
  assert.equal((await html.htmlS3Curso(ana, 'curso-a')).size, 0)
  await hasta(() => guardados.length)
  await pool.query("DELETE FROM pipeline_recursos WHERE id = 'p0'")
  const d = new pg.Client({ connectionString: `postgres://postgres:duenio@localhost:${PUERTO_PG}/ova` }); await d.connect()
  const sql = fs.readFileSync(path.join(aqui, '..', 'sql', '061_html_s3.sql'), 'utf8'); await d.query(sql); await d.query(sql); await d.end()
})

test('presentación: va a Unidad-1/HTML con el contenido aprobado; al republicar conserva la dirección aunque cambie el título', async () => {
  guardados.length = 0; ordenes.length = 0
  await insertar('p1', 'U1-PRES', 'Gestión pública')
  assert.equal((await publicar('p1')).codigo, 202)
  const e = await hasta(() => estado('p1'))
  assert.equal(e.recurso.url, S3 + BASE + '/HTML/U1-PRES-Gestion_publica.html')
  assert.deepEqual(guardados[0].guardar, { ruta: BASE + '/HTML', nombre: 'U1-PRES-Gestion_publica' })
  assert.deepEqual(guardados[0].contenido, ordenes[0].contenido); assert.equal(guardados[0].plantilla, ordenes[0].plantilla) // lo mismo que a Drive
  await otraVez('p1', 'Otro título'); await publicar('p1'); await hasta(() => guardados.length === 2)
  assert.equal(guardados[1].guardar.nombre, 'U1-PRES-Gestion_publica')
})

test('si el S3 falla, Drive sigue, queda el motivo y se conserva la dirección anterior; al volver a publicar se limpia', async () => {
  for (const [f, re] of [['S3 respondió 503', /503/], ['vieja', /versión nueva/]]) {
    falla = f; await otraVez('p1', 'x'); assert.equal((await publicar('p1')).codigo, 202)
    const e = await hasta(async () => { const x = await estado('p1'); return re.test(x.recurso.error || '') && x })
    assert.match(e.recurso.url, /Gestion_publica\.html$/)
  }
  falla = ''; await otraVez('p1', 'x'); await publicar('p1')
  await hasta(async () => !(await estado('p1')).recurso.error)
})

test('entregable: solo la actividad, en Unidad-1/Tema-2/HTML; con la actividad unida no se guarda nada', async () => {
  guardados.length = 0
  const act = { plantilla: 'act-e-03-tec-c-v1', contenido: { titulo: 'Actividad' }, imagen_url: 'https://s3.prueba.co/a.jpg' }
  await insertar('r1', 'U1-T2-R1', 'Recurso', act, true); await insertar('r2', 'U1-T2-R2', 'Recurso', act, false)
  await publicar('r2'); await publicar('r1')
  const e = await hasta(() => estado('r1'))
  assert.equal(e.entregable.url, S3 + BASE + '/Tema-2/HTML/U1-T2-R1.1-ENTREGABLE.html'); assert.equal(e.recurso, undefined)
  assert.equal(guardados.length, 1); assert.equal(guardados[0].plantilla, act.plantilla); assert.equal(guardados[0].imagen_url, act.imagen_url)
  assert.equal(await estado('r2'), undefined)
})

test('si la orden de publicar no sale, no se toca el S3', async () => {
  guardados.length = 0; n8nCodigo = 500
  await insertar('p2', 'U2-PRES', 'Dos'); assert.notEqual((await publicar('p2')).codigo, 202)
  await new Promise((r) => setTimeout(r, 300)); assert.equal(guardados.length, 0); n8nCodigo = 202
})
