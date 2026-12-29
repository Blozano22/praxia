// Cerrar sesión (sql/069): termina solo la de ese equipo; cambiar la clave o desactivar a la persona las termina todas.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import EmbeddedPostgres from 'embedded-postgres'
import pg from 'pg'
import jwt from 'jsonwebtoken'

const aqui = path.dirname(fileURLToPath(import.meta.url))
const PUERTO_PG = 56469
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ova-pg-ses-'))
const servidorPg = new EmbeddedPostgres({ databaseDir: dir, user: 'postgres', password: 'duenio', port: PUERTO_PG, persistent: false })
const CLAVE = 'ClaveSegura123'
let servidor, base, pool, dueno
const ids = {}

before(async () => {
  await servidorPg.initialise()
  await servidorPg.start()
  await servidorPg.createDatabase('ova')
  dueno = new pg.Client({ connectionString: `postgres://postgres:duenio@localhost:${PUERTO_PG}/ova` })
  await dueno.connect()
  await dueno.query("CREATE ROLE ova_app LOGIN PASSWORD 'appclave' NOSUPERUSER NOBYPASSRLS")
  const sql = path.join(aqui, '..', 'sql')
  for (const f of fs.readdirSync(sql).filter((x) => /^\d{3}_.*\.sql$/.test(x)).sort()) await dueno.query(fs.readFileSync(path.join(sql, f), 'utf8'))
  await dueno.query(fs.readFileSync(path.join(sql, '069_sesiones_cerradas.sql'), 'utf8')) // idempotente
  Object.assign(process.env, { DATABASE_URL: `postgres://ova_app:appclave@localhost:${PUERTO_PG}/ova`, JWT_SECRET: crypto.randomBytes(48).toString('hex'), PRUEBAS_PLANTILLAS: '0', LIMITE_LOGIN: '1000' })
  const { crearApp } = await import('../src/app.js')
  const { hashClave } = await import('../src/seguridad.js')
  const { Q } = await import('../src/consultas.js')
  pool = (await import('../src/db.js')).pool
  const clave = await hashClave(CLAVE)
  for (const [n, roles] of [['ana', ['docente']], ['admin', ['admin']]]) ids[n] = (await pool.query(Q.usuarioCrear, [n, n + '@u.co', clave, roles])).rows[0].id
  servidor = crearApp().listen(0)
  base = 'http://127.0.0.1:' + servidor.address().port
})

after(async () => {
  servidor && servidor.close()
  dueno && (await dueno.end())
  pool && (await pool.end())
  await servidorPg.stop()
  fs.rmSync(dir, { recursive: true, force: true })
})

const entrar = async (n) => {
  const r = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-ova': '1' }, body: JSON.stringify({ correo: n + '@u.co', clave: CLAVE }) })
  assert.equal(r.status, 200)
  return r.headers.get('set-cookie').split(';')[0]
}
const pedir = async (cookie, metodo, ruta, cuerpo) => (await fetch(base + '/api' + ruta, { method: metodo, headers: { cookie, 'x-ova': '1', 'content-type': 'application/json' }, body: cuerpo && JSON.stringify(cuerpo) })).status
const viva = (cookie) => pedir(cookie, 'GET', '/auth/yo')
const token = (mas) => 'ova_sesion=' + jwt.sign({ sub: ids.ana, v: 1, ...mas }, process.env.JWT_SECRET, { algorithm: 'HS256', expiresIn: 3600 })

test('cerrar sesión en un equipo no la cierra en los demás, y la cerrada ya no sirve', async () => {
  const [pc1, pc2] = [await entrar('ana'), await entrar('ana')]
  assert.equal(await pedir(pc1, 'POST', '/auth/logout'), 200)
  assert.deepEqual([await viva(pc1), await viva(pc2)], [401, 200])
  assert.deepEqual([await pedir(pc1, 'POST', '/auth/logout'), await viva(await entrar('ana'))], [401, 200]) // y se puede volver a entrar
})

test('la cerrada tampoco sirve si se había renovado, y las sesiones de antes del cambio funcionan igual', async () => {
  const v = (await pool.query('SELECT version_token AS v FROM usuarios WHERE id = $1', [ids.ana])).rows[0].v, ini = Math.floor(Date.now() / 1000) - 1000
  const vieja = token({ v, ini, sid: 'una' }) // le queda poco: se renueva al usarla
  const r = await fetch(base + '/api/auth/yo', { headers: { cookie: vieja } }), renovada = r.headers.get('set-cookie').split(';')[0]
  assert.equal(r.status, 200)
  assert.equal(await pedir(renovada, 'POST', '/auth/logout'), 200)
  assert.deepEqual([await viva(vieja), await viva(renovada)], [401, 401])
  const [a, b] = [token({ v, ini }), token({ v, ini: ini - 5 })] // sin identificador
  assert.deepEqual([await viva(a), await viva(b)], [200, 200])
  assert.equal(await pedir(a, 'POST', '/auth/logout'), 200)
  assert.deepEqual([await viva(a), await viva(b)], [401, 200])
})

test('desactivar a la persona sí termina todas sus sesiones', async () => {
  const [pc1, pc2] = [await entrar('ana'), await entrar('ana')]
  const { Q } = await import('../src/consultas.js')
  await pool.query(Q.usuarioCambiarActivo, [ids.ana, false]); await pool.query(Q.usuarioCambiarActivo, [ids.ana, true])
  assert.deepEqual([await viva(pc1), await viva(pc2)], [401, 401])
})

test('sin la migración se puede entrar y salir', async () => {
  await dueno.query('DROP TABLE sesiones_cerradas')
  const [pc1, pc2] = [await entrar('ana'), await entrar('ana')]
  assert.equal(await pedir(pc1, 'POST', '/auth/logout'), 200)
  assert.equal(await viva(pc2), 200)
})
