// Versiones del agente de los diseñadores (src/agente/versiones.js y paquete.js): quién publica, qué se acepta en el .zip y cómo se descarga con un código.
import { gunzipSync } from 'node:zlib'
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import EmbeddedPostgres from 'embedded-postgres'
import pg from 'pg'
import JSZip from 'jszip'

const aqui = path.dirname(fileURLToPath(import.meta.url))
const PUERTO_PG = 59487
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ova-pg-version-'))
const servidorPg = new EmbeddedPostgres({ databaseDir: dir, user: 'postgres', password: 'duenio', port: PUERTO_PG, persistent: false })
const CLAVE = 'ClaveSegura123'
let servidor, base, pool, dueno
const ids = {}, pide = {}

before(async () => {
  await servidorPg.initialise()
  await servidorPg.start()
  await servidorPg.createDatabase('ova')
  dueno = new pg.Client({ connectionString: `postgres://postgres:duenio@localhost:${PUERTO_PG}/ova` })
  await dueno.connect()
  await dueno.query("CREATE ROLE ova_app LOGIN PASSWORD 'appclave' NOSUPERUSER NOBYPASSRLS")
  const sql = path.join(aqui, '..', 'sql')
  for (const f of fs.readdirSync(sql).filter((x) => /^\d{3}_.*\.sql$/.test(x)).sort()) await dueno.query(fs.readFileSync(path.join(sql, f), 'utf8'))
  await dueno.query(fs.readFileSync(path.join(sql, '080_versiones_del_agente.sql'), 'utf8')) // se puede repetir
  process.env.DATABASE_URL = `postgres://ova_app:appclave@localhost:${PUERTO_PG}/ova`
  process.env.JWT_SECRET = crypto.randomBytes(48).toString('hex')
  process.env.LIMITE_LOGIN = '1000'
  const { crearApp } = await import('../src/app.js')
  const { hashClave } = await import('../src/seguridad.js')
  pool = (await import('../src/db.js')).pool
  const clave = await hashClave(CLAVE)
  for (const [n, rol] of [['dina', 'disenador'], ['dario', 'disenador'], ['cora', 'admin'], ['cande', 'coordinador'], ['doce', 'docente']]) {
    ids[n] = (await dueno.query('INSERT INTO usuarios (nombre, correo, clave_hash) VALUES ($1,$2,$3) RETURNING id', [n, n + '@u.co', clave])).rows[0].id
    await dueno.query('INSERT INTO usuario_roles (usuario_id, rol_id) SELECT $1, id FROM roles WHERE nombre = $2', [ids[n], rol])
  }
  servidor = crearApp().listen(0)
  base = 'http://127.0.0.1:' + servidor.address().port
  for (const n of Object.keys(ids)) pide[n] = await entrar(n + '@u.co')
})

after(async () => {
  servidor && servidor.close()
  dueno && (await dueno.end())
  pool && (await pool.end())
  await servidorPg.stop()
  fs.rmSync(dir, { recursive: true, force: true })
})

async function entrar(correo) {
  const r = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-ova': '1' }, body: JSON.stringify({ correo, clave: CLAVE }) })
  const cookie = (r.headers.get('set-cookie') || '').split(';')[0]
  return async (metodo, ruta, cuerpo) => {
    const x = await fetch(base + '/api/agente' + ruta, { method: metodo, headers: { cookie, 'x-ova': '1', 'content-type': 'application/json' }, body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo) })
    return { estado: x.status, datos: await x.json().catch(() => null) }
  }
}
const espera = async (promesa, estado = 200) => { const r = await promesa; assert.equal(r.estado, estado, JSON.stringify(r.datos)); return r.datos }
const leccion = (texto, mas = {}) => ({ texto, caso: 'Curso de prueba U1-T1-R1', tema: 'diseno', fuente: 'auditor', ...mas })
const guarda = async (n, ...ls) => (await espera(pide[n]('POST', '/lecciones', { lecciones: ls }))).resultados
const lee = async (n = 'dario', q = '') => (await espera(pide[n]('GET', '/lecciones' + q)))

const BASE = { '.claude/skills/revisar-diepo/SKILL.md': 'revisar', '.claude/skills/crear-plantilla/SKILL.md': 'crear', '.claude/skills/auditoria-recursos-diepo/scripts/aprender.js': '1', 'herramientas/actualizar.mjs': '1', 'README.md': 'léeme' }
const zip = async (mas = {}, raiz = 'AGENTE-DIEPO-main/', sin = []) => { const z = new JSZip(); for (const [r, t] of Object.entries({ ...BASE, ...mas })) if (!sin.includes(r)) z.file(raiz + r, t, { createFolders: false }); return z.generateAsync({ type: 'nodebuffer' }) }
const cookies = {}
const sube = async (n, cuerpo, { notas, revisar } = {}) => {
  if (!cookies[n]) cookies[n] = (await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-ova': '1' }, body: JSON.stringify({ correo: n + '@u.co', clave: CLAVE }) })).headers.get('set-cookie').split(';')[0]
  const r = await fetch(base + '/api/agente/version/archivo' + (revisar ? '?revisar=1' : ''), { method: 'POST', headers: { cookie: cookies[n], 'x-ova': '1', 'content-type': 'application/octet-stream', ...(notas ? { 'x-notas': encodeURIComponent(notas) } : {}) }, body: cuerpo })
  return { estado: r.status, datos: await r.json() }
}
const baja = async (codigo) => { const r = await fetch(base + '/api/agente/paquete/' + codigo); return r.ok ? JSON.parse(gunzipSync(Buffer.from(await r.arrayBuffer())).toString()) : r.status }

test('sin versiones publicadas', async () => {
  assert.equal((await espera(pide.dina('GET', '/version'))).numero, 0)
  await espera(pide.dina('POST', '/version/codigo', {}), 404)
  await espera(pide.doce('GET', '/version'), 403)
})

test('solo publica la coordinación o la administración', async () => {
  const z = await zip()
  await espera(sube('dina', z, { notas: 'Un diseñador no publica' }), 403)
  await espera(sube('doce', z, { notas: 'Un docente tampoco' }), 403)
  await espera(pide.dina('GET', '/versiones'), 403)
  assert.equal((await fetch(base + '/api/agente/version/archivo', { method: 'POST', headers: { 'content-type': 'application/octet-stream', 'x-ova': '1' }, body: z })).status, 401)
  assert.equal((await fetch(base + '/api/agente/version/archivo', { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: z })).status, 400, 'sin x-ova')
  assert.deepEqual((await espera(sube('cande', z, { revisar: true }))).cambios, { nuevos: 5, cambian: 0, salen: 0, total: 5 })
  assert.equal((await espera(pide.dina('GET', '/version'))).numero, 0, 'revisar no publica')
  await espera(sube('cande', z), 400)
  assert.equal((await espera(sube('cande', z, { notas: 'Primera versión' }), 201)).numero, 1)
  await espera(sube('cora', z, { notas: 'La misma otra vez' }), 409)
  const v = await espera(pide.dina('GET', '/version'))
  assert.deepEqual([v.numero, v.notas, v.por, v.archivos], [1, 'Primera versión', 'cande', 5])
})

test('se descarga con el código, sin sesión, y el código se gasta', async () => {
  const { codigo, numero } = await espera(pide.dina('POST', '/version/codigo', {}))
  assert.match(codigo, /^[a-z0-9]{12}$/)
  const p = await baja(codigo)
  assert.equal(p.numero, numero)
  assert.equal(Buffer.from(p.archivos['README.md'], 'base64').toString(), 'léeme')
  await baja(codigo); await baja(codigo)
  assert.equal(await baja(codigo), 404)
  assert.equal(await baja('aaaaaaaaaaaa'), 404)
})

test('reparte solo lo del agente: lo personal y la configuración de Claude no pasan', async () => {
  const extra = { 'avance.md': 'bitácora', 'CLAUDE.md': 'x', '.claude/settings.json': '{}', '.claude/settings.local.json': '{}', '.claude/hooks/x.js': 'x', '.mcp.json': '{}', '.env': 'x', 'entrada/a.html': 'x', 'revisiones/b.py': 'x', 'arreglos/c.js': 'x', 'herramientas/__pycache__/d.pyc': 'x', 'otro.js': 'x' }
  assert.equal((await espera(sube('cora', await zip({ ...extra, 'README.md': 'nuevo' }), { notas: 'Solo cambia el léeme' }), 201)).cambios.cambian, 1)
  const p = await baja((await espera(pide.dina('POST', '/version/codigo', {}))).codigo)
  assert.deepEqual(Object.keys(p.archivos).sort(), Object.keys(BASE).sort())
  assert.equal((await espera(sube('cora', await zip({ 'guia.md': 'x' }, ''), { revisar: true }))).cambios.nuevos, 1, 'también sin la carpeta de GitHub')
})

test('un .zip que no sirve se rechaza con su motivo', async () => {
  const mal = [
    [Buffer.from('no soy un zip'), /no es un .zip/], [await zip({}, 'X/', ['herramientas/actualizar.mjs']), /le falta/],
    [await zip({ 'herramientas/x.exe': 'MZ' }), /programas/], [await zip({ 'herramientas/llave.js': 'const k = "sk-' + 'a'.repeat(40) + '"' }), /clave/],
    [await zip({ 'herramientas/../../fuera.js': 'x' }), /no se puede instalar|le falta/], [await zip({ 'herramientas/con.txt': 'x' }), /no se puede instalar/],
    [await zip({ 'herramientas/A.js': 'x', 'herramientas/a.js': 'y' }), /no se puede instalar/], [await zip({ 'herramientas/a\\..\\..\\b.js': 'x' }), /no se puede instalar|no es un/]
  ]
  for (const [z, motivo] of mal) { const r = await sube('cora', z, { notas: 'No debería entrar' }); assert.equal(r.estado, 422, String(motivo) + JSON.stringify(r.datos)); assert.match(r.datos.error, motivo) }
  assert.equal((await espera(pide.cora('GET', '/version'))).numero, 2)
})

test('un .zip a medias no se publica', async () => {
  const muchos = Object.fromEntries(Array.from({ length: 12 }, (_, i) => ['herramientas/h' + i + '.js', 'x']))
  await dueno.query('BEGIN')
  await dueno.query('UPDATE agente_versiones SET manifiesto = manifiesto || $1 WHERE numero = 2', [muchos])
  await dueno.query('COMMIT')
  assert.match((await espera(sube('cora', await zip({ 'README.md': 'z' }), { revisar: true }), 422)).error, /más de la mitad/)
  assert.match((await espera(sube('cora', await zip({ 'README.md': 'z' }), { notas: 'Zip incompleto' }), 422)).error, /más de la mitad/)
  await espera(sube('cora', await zip({ ...muchos, 'README.md': 'z' }), { revisar: true }))
  await dueno.query("UPDATE agente_versiones SET manifiesto = (SELECT jsonb_object_agg(key, value) FROM jsonb_each(manifiesto) WHERE key NOT LIKE 'herramientas/h%') WHERE numero = 2")
})

test('guarda los archivos de las tres últimas y el registro de todas; dos a la vez no chocan', async () => {
  const zs = await Promise.all([3, 4, 5].map((k) => zip({ 'README.md': 'v' + k })))
  const ns = (await Promise.all(zs.map((z, i) => espera(sube('cora', z, { notas: 'Versión de prueba ' + i }), 201)))).map((r) => r.numero)
  assert.deepEqual(ns.sort(), [3, 4, 5])
  assert.deepEqual((await dueno.query('SELECT numero FROM agente_versiones WHERE paquete IS NOT NULL ORDER BY 1')).rows.map((x) => x.numero), [3, 4, 5])
  assert.equal((await espera(pide.cande('GET', '/versiones'))).versiones.length, 5)
  await assert.rejects(pool.query('DELETE FROM agente_versiones'), /permission denied|permiso denegado/)
})

test('sin la migración, avisa', async () => {
  await dueno.query('ALTER TABLE agente_versiones RENAME TO zz')
  await espera(pide.dina('GET', '/version'), 503)
  await dueno.query('ALTER TABLE zz RENAME TO agente_versiones')
})
