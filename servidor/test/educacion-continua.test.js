// Quinta formación «Educación continua» (educacion-continua, EDC): la migración 076 marca las categorías que ya existen sin quitarle nada a nadie,
// se puede repetir, y desde la pantalla se marca, se suben sus variantes y se reparten a un curso de esa formación. Migra un dueño que NO es superusuario, como en producción.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import EmbeddedPostgres from 'embedded-postgres'
import pg from 'pg'

const aqui = path.dirname(fileURLToPath(import.meta.url))
const PUERTO_PG = 57411
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ova-pg-edc-'))
const servidorPg = new EmbeddedPostgres({ databaseDir: dir, user: 'postgres', password: 'duenio', port: PUERTO_PG, persistent: false })
const CLAVE = 'ClaveSegura123'
const SECRETO = 'secreto-de-prueba-educacion-continua'
const TRABAJO = '99999999-9999-4999-8999-999999999999'
const ARCHIVOS = fs.readdirSync(path.join(aqui, '..', 'sql')).filter((f) => f.endsWith('.sql')).sort()
const N076 = '076_formacion_educacion_continua.sql'
const EDC = 'educacion-continua'
let dueno, pool, servidor, base, dani
const migrar = async (lista) => { for (const f of lista) await dueno.query(fs.readFileSync(path.join(aqui, '..', 'sql', f), 'utf8')) }
const deCategoria = async (id) => (await dueno.query('SELECT formacion, prioridad FROM plantilla_categoria_formacion WHERE categoria = $1 ORDER BY formacion', [id])).rows.map((x) => x.formacion)
const HTML = (ficha = '') => '<!doctype html><html lang="es"><head><meta charset="utf-8"><!-- ' + ficha + ' --><title>{{TITULO}}</title><style>/*CSS*/</style></head><body><div id="app"></div><script>const D=/*CONTENIDO*/;</script></body></html>'

before(async () => {
  await servidorPg.initialise(); await servidorPg.start(); await servidorPg.createDatabase('ova')
  const raiz = new pg.Client({ connectionString: `postgres://postgres:duenio@localhost:${PUERTO_PG}/ova` })
  await raiz.connect()
  await raiz.query("CREATE ROLE dueno_app LOGIN PASSWORD 'dueno' NOSUPERUSER NOBYPASSRLS")
  await raiz.query("CREATE ROLE ova_app LOGIN PASSWORD 'appclave' NOSUPERUSER NOBYPASSRLS")
  await raiz.query('ALTER DATABASE ova OWNER TO dueno_app'); await raiz.query('ALTER SCHEMA public OWNER TO dueno_app')
  await raiz.end()
  dueno = new pg.Client({ connectionString: `postgres://dueno_app:dueno@localhost:${PUERTO_PG}/ova` })
  await dueno.connect()
  await migrar(ARCHIVOS.filter((f) => f < N076))
  await migrar(['001_esquema.sql']) // en una base nueva las formaciones del catálogo se llenan en la segunda pasada
  // Lo que ya hay en producción antes de esta migración
  const cat = async (id, formaciones, tipo = 'recurso') => {
    await dueno.query('INSERT INTO plantilla_categorias (id, nombre, tipo) VALUES ($1, $1, $2)', [id, tipo])
    for (const f of formaciones) await dueno.query('INSERT INTO plantilla_categoria_formacion (categoria, formacion) VALUES ($1, $2)', [id, f])
  }
  const variante = async (nombre, categoria) => {
    await dueno.query("INSERT INTO plantilla_subidas (nombre, html_crudo, html, subida_nombre) VALUES ($1, 'x', 'x', 'prueba')", [nombre])
    await dueno.query('INSERT INTO plantilla_categoria (plantilla, categoria) VALUES ($1, $2)', [nombre, categoria])
    await dueno.query("INSERT INTO plantilla_historial (plantilla, estado, observacion, usuario_nombre) VALUES ($1, 'aprobada', 'ok', 'Dani')", ['pub-' + nombre])
  }
  await cat('POS-01', ['especializacion']); await variante('pos-01-v01', 'POS-01')
  await cat('ACT-G-01', ['tecnologico', 'profesional', 'especializacion', 'doctorado'], 'actividad')
  await cat('ACT-E-03-TEC', ['tecnologico'], 'actividad'); await cat('ACT-E-TEC-04', ['tecnologico'], 'actividad')
  await cat('LIB-01', []); await variante('lib-01-v01', 'LIB-01')
  await variante('g-01-v01', 'G-01') // compartida y sin formación: no se sabe de cuál es
  await migrar([N076])

  process.env.DATABASE_URL = `postgres://ova_app:appclave@localhost:${PUERTO_PG}/ova`
  process.env.JWT_SECRET = crypto.randomBytes(48).toString('hex')
  process.env.PRUEBAS_PLANTILLAS = '0'
  process.env.N8N_EVENTOS_SECRETO = SECRETO
  const { crearApp } = await import('../src/app.js')
  const db = await import('../src/db.js')
  const { hashClave } = await import('../src/seguridad.js')
  const { Q } = await import('../src/consultas.js')
  const { registrarOrigen } = await import('../src/pipeline/eventos.js')
  pool = db.pool
  const id = (await pool.query(Q.usuarioCrear, ['Dani', 'dani@u.co', await hashClave(CLAVE), ['admin', 'disenador']])).rows[0].id
  await dueno.query("SELECT set_config('app.usuario_id', $1, false)", [id])
  await dueno.query("INSERT INTO proyectos (propietario_id, id, programa, curso, datos) VALUES ($1, 'curso-edc', 'Diplomado', 'Curso', '{}')", [id])
  await registrarOrigen({ trabajoId: TRABAJO, propietarioId: id, proyectoId: 'curso-edc', etapa: 'preparacion' })
  servidor = crearApp().listen(0)
  base = 'http://127.0.0.1:' + servidor.address().port
  const r = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-ova': '1' }, body: JSON.stringify({ correo: 'dani@u.co', clave: CLAVE }) })
  const h = { cookie: (r.headers.get('set-cookie') || '').split(';')[0], 'x-ova': '1', 'content-type': 'application/json' }
  dani = (m, ruta, cuerpo) => fetch(base + '/api' + ruta, { method: m, headers: h, body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo) })
})
after(async () => {
  servidor && servidor.close()
  pool && (await pool.end())
  dueno && (await dueno.end())
  await servidorPg.stop()
  fs.rmSync(dir, { recursive: true, force: true })
})

const pedir = async (recursos, formacion) => {
  const cuerpo = JSON.stringify({ trabajo_id: TRABAJO, formacion, recursos })
  const fecha = String(Math.floor(Date.now() / 1000))
  const r = await fetch(base + '/api/n8n/asignaciones/pedir', { method: 'POST', headers: { 'content-type': 'application/json', 'x-praxia-fecha': fecha, 'x-praxia-firma': crypto.createHmac('sha256', SECRETO).update(fecha + '.' + cuerpo).digest('hex') }, body: cuerpo })
  const d = await r.json()
  assert.equal(r.status, 200, JSON.stringify(d))
  return d.resultados
}

test('las categorías que ya existían quedan marcadas; no las que llevan otra formación en el código ni las que no tienen ninguna', async () => {
  for (const id of ['G-01', 'G-06', 'G-12', 'POS-01', 'ACT-G-01']) assert.ok((await deCategoria(id)).includes(EDC), id)
  assert.equal((await deCategoria('G-01')).length, 5)
  for (const id of ['ACT-E-03-TEC', 'ACT-E-TEC-04']) assert.deepEqual(await deCategoria(id), ['tecnologico'])
  assert.deepEqual(await deCategoria('LIB-01'), []) // sin marcar vale para todas: no se cierra
})

test('la variante sin formación de una categoría de una sola formación se sigue repartiendo a esa formación', async () => {
  const f = async (n) => (await dueno.query('SELECT formacion FROM plantilla_subidas WHERE nombre = $1', [n])).rows[0].formacion
  assert.equal(await f('pos-01-v01'), 'especializacion')
  assert.equal(await f('g-01-v01'), null); assert.equal(await f('lib-01-v01'), null)
  const [r] = await pedir([{ codigo: 'U1-T1-R1', categoria: 'POS-01' }], 'especializacion')
  assert.equal(r.plantilla, 'pos-01-v01')
  const [s] = await pedir([{ codigo: 'U1-T1-R2', categoria: 'POS-01' }], EDC) // y a Educación continua no se le da una de otra formación
  assert.equal(s.motivo, 'sin_variantes_de_la_formacion')
})

test('se sube una variante de Educación continua con su nombre y se reparte a un curso de esa formación', async () => {
  const sube = async (cuerpo) => { const r = await dani('POST', '/plantillas/subidas', cuerpo); return { estado: r.status, ...(await r.json()) } }
  assert.equal((await sube({ html: HTML(), categoria: 'G-01', formacion: EDC })).nombre, 'g-01-edc-v01')
  assert.equal((await sube({ html: HTML('Formación: Educación continua'), categoria: 'G-01' })).nombre, 'g-01-edc-v02') // la ficha también la dice
  assert.equal((await sube({ html: HTML('Formación: educacion-continua'), categoria: 'ACT-G-01', calificable: false })).nombre, 'act-g-01-edc-p-v1')
  await dueno.query("INSERT INTO plantilla_historial (plantilla, estado, observacion, usuario_nombre) VALUES ('pub-g-01-edc-v01', 'aprobada', 'ok', 'Dani')")
  const [r] = await pedir([{ codigo: 'U1-T1-R3', categoria: 'G-01' }], EDC)
  assert.equal(r.plantilla, 'g-01-edc-v01'); assert.equal(r.formacion, EDC)
  // al eliminar todas las suyas su numeración vuelve a empezar
  assert.equal((await dani('DELETE', '/plantillas/subidas/act-g-01-edc-p-v1')).status, 200)
  assert.equal((await sube({ html: HTML(), categoria: 'ACT-G-01', formacion: EDC, calificable: false })).nombre, 'act-g-01-edc-p-v1')
})

test('desde la pantalla se pueden marcar las cinco y crear ACT-E-03-EDC, que solo es de Educación continua', async () => {
  const cinco = ['tecnologico', 'profesional', 'especializacion', 'doctorado', EDC].map((formacion) => ({ formacion, prioridad: 'P' }))
  assert.equal((await dani('PUT', '/plantillas/categorias/G-02/formaciones', { formaciones: cinco })).status, 200)
  assert.equal((await dani('POST', '/plantillas/categorias', { id: 'G-90', nombre: 'Nueva', formaciones: cinco })).status, 201)
  const j = await (await dani('GET', '/plantillas/categorias')).json()
  assert.deepEqual(j.formaciones['G-02'].map((x) => x.formacion), cinco.map((x) => x.formacion)) // sale de última
  assert.equal((await dani('POST', '/plantillas/categorias', { id: 'ACT-E-03-EDC', nombre: 'Específica', tipo: 'actividad' })).status, 201)
  assert.deepEqual(await deCategoria('ACT-E-03-EDC'), [EDC])
  assert.equal((await dani('PUT', '/plantillas/categorias/ACT-E-03-EDC/formaciones', { formaciones: [{ formacion: 'tecnologico' }] })).status, 400)
  assert.equal((await dani('PUT', '/plantillas/categorias/ACT-E-03-TEC/formaciones', { formaciones: [{ formacion: EDC }] })).status, 400)
})

test('volver a migrar todo no falla ni vuelve a marcar lo que se desmarcó', async () => {
  assert.equal((await dani('PUT', '/plantillas/categorias/G-05/formaciones', { formaciones: [{ formacion: 'tecnologico' }] })).status, 200)
  await migrar(ARCHIVOS)
  assert.deepEqual(await deCategoria('G-05'), ['tecnologico'])
  assert.ok((await deCategoria('G-01')).includes(EDC))
})

test('la formación del curso se reconoce por su texto', async () => {
  const { formacionDeCurso } = await import('../src/pipeline/preparacion.js')
  const de = (nivel) => formacionDeCurso({ info: { nivel } })
  assert.equal(de('Educación continua'), EDC); assert.equal(de('EDUCACION CONTINUA'), EDC)
  assert.deepEqual(['Tecnológico', 'Profesional', 'Especialización', 'Doctorado', 'Otra'].map(de), ['tecnologico', 'profesional', 'especializacion', 'doctorado', null])
})
