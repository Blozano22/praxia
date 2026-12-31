// Rol «Reporte de cursos» (migración 081) contra la API real, con PostgreSQL embebido.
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
const PUERTO_PG = 54689
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ova-pg-rc-'))
const servidorPg = new EmbeddedPostgres({ databaseDir: dir, user: 'postgres', password: 'duenio', port: PUERTO_PG, persistent: false, initdbFlags: ['--encoding=UTF8', '--locale=C'] })
const CLAVE = 'ClaveSegura123'
let pool, dueno, app, base
const cookies = {}

before(async () => {
  await servidorPg.initialise(); await servidorPg.start(); await servidorPg.createDatabase('ova')
  dueno = new pg.Client({ connectionString: `postgres://postgres:duenio@localhost:${PUERTO_PG}/ova` })
  await dueno.connect()
  await dueno.query("CREATE ROLE ova_app LOGIN PASSWORD 'appclave' NOSUPERUSER NOBYPASSRLS")
  const sql = path.join(aqui, '..', 'sql')
  for (const f of fs.readdirSync(sql).filter((x) => x.endsWith('.sql')).sort()) await dueno.query(fs.readFileSync(path.join(sql, f), 'utf8'))
  process.env.DATABASE_URL = `postgres://ova_app:appclave@localhost:${PUERTO_PG}/ova`
  process.env.JWT_SECRET = crypto.randomBytes(48).toString('hex')
  process.env.LIMITE_LOGIN = '1000'
  const db = await import('../src/db.js')
  const { hashClave } = await import('../src/seguridad.js')
  const { Q } = await import('../src/consultas.js')
  pool = db.pool
  const ids = {}
  for (const [n, r] of [['ana', ['docente']], ['rita', ['reporte_cursos']]]) ids[n] = (await pool.query(Q.usuarioCrear, [n, n + '@u.co', await hashClave(CLAVE), r])).rows[0].id
  await dueno.query('INSERT INTO proyectos (propietario_id, id, datos, programa, curso) VALUES ($1, $2, $3, $4, $5)', [ids.ana, 'c1', JSON.stringify({ id: 'c1', curso: 'Curso de Ana', carpetaUrl: 'https://drive.google.com/drive/folders/abc' }), 'Programa', 'Curso de Ana'])
  const { crearApp } = await import('../src/app.js')
  app = crearApp().listen(0)
  base = 'http://127.0.0.1:' + app.address().port + '/api'
  for (const n of Object.keys(ids)) {
    const r = await fetch(base + '/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-ova': '1' }, body: JSON.stringify({ correo: n + '@u.co', clave: CLAVE }) })
    cookies[n] = (r.headers.get('set-cookie') || '').split(';')[0]
  }
})

after(async () => {
  if (app) { app.closeAllConnections(); app.close() }
  pool && (await pool.end())
  dueno && (await dueno.end())
  await servidorPg.stop()
  fs.rmSync(dir, { recursive: true, force: true })
})

const pedir = (quien, ruta, cuerpo) => fetch(base + ruta, { method: cuerpo ? 'POST' : 'GET', headers: { cookie: cookies[quien], 'content-type': 'application/json', 'x-ova': '1' }, body: cuerpo && JSON.stringify(cuerpo) })

test('reporte_cursos: solo su permiso; ve los cursos de todos en el reporte y nada más', async () => {
  const yo = await (await pedir('rita', '/auth/yo')).json()
  assert.deepEqual(yo.permisos, ['reportes.cursos'])
  const { items } = await (await pedir('rita', '/reporte-cursos/cursos')).json()
  assert.deepEqual(items.map((i) => [i.nombre, i.carpeta]), [['Curso de Ana', 'https://drive.google.com/drive/folders/abc']])
  const fila = await pedir('rita', '/reporte-cursos/cursos/' + items[0].clave)
  assert.equal(fila.status, 200)
  assert.equal((await fila.json()).unidades, 0)
  const libro = await pedir('rita', '/reporte-cursos/excel', { filas: [{ curso: 'Curso de Ana' }] })
  assert.equal(libro.status, 200)
  assert.match(libro.headers.get('content-type'), /spreadsheetml/)
  for (const ruta of ['/proyectos', '/usuarios', '/matriz-aula/syllabus']) assert.equal((await pedir('rita', ruta)).status, 403, ruta)
})

test('sin el permiso, el reporte está cerrado', async () => {
  assert.equal((await pedir('ana', '/reporte-cursos/cursos')).status, 403)
  assert.equal((await pedir('ana', '/reporte-cursos/excel', { filas: [{ curso: 'x' }] })).status, 403)
})
