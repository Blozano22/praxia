// «Guía de la asignatura» → carpeta de Drive del curso, con n8n simulado (PostgreSQL embebido).
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import express from 'express'
import cookieParser from 'cookie-parser'
import EmbeddedPostgres from 'embedded-postgres'
import pg from 'pg'

const aqui = path.dirname(fileURLToPath(import.meta.url))
const PUERTO_PG = 54637
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ova-pg-gd-'))
const servidorPg = new EmbeddedPostgres({ databaseDir: dir, user: 'postgres', password: 'duenio', port: PUERTO_PG, persistent: false, initdbFlags: ['--encoding=UTF8', '--locale=C'] })
const CLAVE = 'ClaveSegura123'
const CARPETA = 'https://drive.google.com/drive/folders/abcdefghij123456'
const URL_OK = 'https://drive.google.com/file/d/archivo123/view'
let pool, dueno, n8n, app, base, urlN8n, Q, drive
let respuesta = { estado: 200, cuerpo: { ok: true, url: URL_OK } }
const recibidos = []
const ids = {}
const cookies = {}

before(async () => {
  await servidorPg.initialise(); await servidorPg.start(); await servidorPg.createDatabase('ova')
  dueno = new pg.Client({ connectionString: `postgres://postgres:duenio@localhost:${PUERTO_PG}/ova` })
  await dueno.connect()
  await dueno.query("CREATE ROLE ova_app LOGIN PASSWORD 'appclave' NOSUPERUSER NOBYPASSRLS")
  const carpeta = path.join(aqui, '..', 'sql')
  for (const f of fs.readdirSync(carpeta).filter((x) => x.endsWith('.sql')).sort()) await dueno.query(fs.readFileSync(path.join(carpeta, f), 'utf8'))
  n8n = http.createServer((req, res) => {
    let t = ''
    req.on('data', (d) => { t += d })
    req.on('end', () => {
      recibidos.push(JSON.parse(t))
      if (respuesta.muda) return
      res.writeHead(respuesta.estado, { 'content-type': 'application/json' }).end(JSON.stringify(respuesta.cuerpo))
    })
  }).listen(0)
  urlN8n = 'http://127.0.0.1:' + n8n.address().port + '/webhook/x'
  process.env.DATABASE_URL = `postgres://ova_app:appclave@localhost:${PUERTO_PG}/ova`
  process.env.JWT_SECRET = crypto.randomBytes(48).toString('hex')
  process.env.LIMITE_LOGIN = '1000'
  const db = await import('../src/db.js')
  const { hashClave } = await import('../src/seguridad.js')
  ;({ Q } = await import('../src/consultas.js'))
  pool = db.pool
  for (const [n, r] of [['Admin', ['admin']], ['Ana', ['docente', 'disenador']], ['Coco', ['coordinador']], ['Dani', ['disenador', 'coordinador']]]) {
    ids[n] = (await pool.query(Q.usuarioCrear, [n, n.toLowerCase() + '@u.co', await hashClave(CLAVE), r])).rows[0].id
  }
  await dueno.query('INSERT INTO rol_permisos (rol_id, permiso_id) SELECT id, 21 FROM roles WHERE nombre = $1 ON CONFLICT DO NOTHING', ['docente'])
  const { crearApp } = await import('../src/app.js')
  const principal = crearApp().listen(0)
  for (const n of Object.keys(ids)) {
    const r = await fetch('http://127.0.0.1:' + principal.address().port + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-ova': '1' }, body: JSON.stringify({ correo: n.toLowerCase() + '@u.co', clave: CLAVE }) })
    cookies[n] = (r.headers.get('set-cookie') || '').split(';')[0]
  }
  principal.closeAllConnections(); principal.close()
  const { config } = await import('../src/config.js')
  config.anthropicApiKey = 'clave-falsa'
  drive = await import('../src/guia/drive.js')
  const { crearRutasGuia } = await import('../src/guia/rutas.js')
  const e = express()
  e.use(cookieParser(), express.json())
  e.use('/guia', crearRutasGuia({
    descargar: async () => ({ texto: 'EVALUACIONES\nA 100%' }),
    generar: async () => ({ datos: { asignatura: 'Nombre según Haiku', unidades: [], evaluacion: [], competencias: [], resultados: [], metodologia: [] }, avisos: [] }),
    aDrive: (p) => drive.guardarEnDrive(p, { minutos: 0.02 })
  }))
  app = e.listen(0)
  base = 'http://127.0.0.1:' + app.address().port
  for (const [id, mas] of [['c1', { carpetaUrl: CARPETA }], ['sin', {}]]) {
    await dueno.query('INSERT INTO proyectos (propietario_id, id, datos, programa, curso) VALUES ($1, $2, $3, $4, $5)', [ids.Ana, id, JSON.stringify({ id, curso: 'Ética: deber / "ser"', ...mas, syllabusUrl: 'https://docs.google.com/document/d/abcdefghij123456', syllabus: { documentos: [{ unidad: 1, url: 'https://docs.google.com/document/d/u1' }] } }), 'P', 'C'])
  }
})

after(async () => {
  for (const s of [app, n8n]) if (s) { s.closeAllConnections(); s.close() }
  pool && (await pool.end())
  dueno && (await dueno.end())
  await servidorPg.stop()
  fs.rmSync(dir, { recursive: true, force: true })
})

const configurar = (url) => url
  ? dueno.query("INSERT INTO configuracion (clave, valor) VALUES ('n8n.guardar_drive', $1) ON CONFLICT (clave) DO UPDATE SET valor = $1", [url])
  : dueno.query("DELETE FROM configuracion WHERE clave = 'n8n.guardar_drive'")
async function generar(quien, cuerpo) {
  const r = await fetch(base + '/guia/generar', { method: 'POST', headers: { cookie: cookies[quien], 'content-type': 'application/json' }, body: JSON.stringify(cuerpo) })
  const t = await r.text()
  assert.equal(r.status, 200, t.slice(0, 300))
  const j = JSON.parse(t)
  assert.ok(j.html, 'la guía siempre llega')
  return j
}
const auditadas = async () => (await dueno.query("SELECT count(*)::int AS n FROM auditoria WHERE accion = 'guia_guardar_drive'")).rows[0].n
const propio = () => ({ proyecto: 'c1' })
const ajeno = () => ({ proyecto: ids.Ana + '~c1' })

test('sin dirección configurada: no llama a n8n', async () => {
  assert.deepEqual((await generar('Ana', propio())).drive, { estado: 'sin_configurar' })
  assert.equal(recibidos.length, 0)
})

test('guardado: envía el HTML original a la carpeta del curso, con nombre estable, y lo audita', async () => {
  await configurar(urlN8n)
  const g = await generar('Ana', propio())
  assert.deepEqual(g.drive, { estado: 'guardado', url: URL_OK })
  assert.deepEqual(recibidos.at(-1), { proyecto_id: 'c1', carpeta_raiz: CARPETA, nombre: 'Guia de la asignatura - Ética deber ser.html', tipo_mime: 'text/html', contenido: g.html })
  assert.equal(await auditadas(), 1)
})

test('sin carpeta y curso de fuera de Praxia: no se sube', async () => {
  const antes = recibidos.length
  assert.deepEqual((await generar('Ana', { proyecto: 'sin' })).drive, { estado: 'sin_carpeta' })
  const doc = 'https://docs.google.com/document/d/abcdefghij123456'
  assert.deepEqual((await generar('Ana', { syllabus: doc, urls: [doc] })).drive, { estado: 'sin_carpeta' })
  assert.equal(recibidos.length, antes)
})

test('permisos: coordinación ajena no; diseñador asignado y administración sí, con el dueño correcto', async () => {
  const antes = recibidos.length
  assert.deepEqual((await generar('Coco', ajeno())).drive, { estado: 'sin_permiso' })
  assert.deepEqual((await generar('Dani', ajeno())).drive, { estado: 'sin_permiso' })
  assert.equal(recibidos.length, antes)
  await dueno.query("INSERT INTO curso_diseno (propietario_id, proyecto_id, estado, enviado_por) VALUES ($1, 'c1', 'en_diseno', $1)", [ids.Ana])
  await dueno.query("INSERT INTO curso_disenadores (propietario_id, proyecto_id, disenador_id) VALUES ($1, 'c1', $2)", [ids.Ana, ids.Dani])
  assert.equal((await generar('Dani', ajeno())).drive.estado, 'guardado')
  assert.equal((await generar('Admin', ajeno())).drive.estado, 'guardado')
  assert.equal(recibidos.at(-1).carpeta_raiz, CARPETA)
})

test('n8n con error, mudo o caído: la generación no falla', async () => {
  const antes = await auditadas()
  respuesta = { estado: 500, cuerpo: { ok: false } }
  assert.deepEqual((await generar('Ana', propio())).drive, { estado: 'error', detalle: 'n8n respondió con HTTP 500' })
  respuesta = { estado: 200, cuerpo: {} }
  assert.equal((await generar('Ana', propio())).drive.estado, 'error')
  respuesta = { muda: true }
  assert.equal((await generar('Ana', propio())).drive.estado, 'error')
  await configurar('http://127.0.0.1:1/x')
  assert.equal((await generar('Ana', propio())).drive.estado, 'error')
  assert.equal(await auditadas(), antes)
})

test('url no válida: no se entrega el enlace', async () => {
  await configurar(urlN8n)
  for (const url of ['http://drive.google.com/x', 'https://drive.google.com.malo.co/x', 'javascript:alert(1)', undefined]) {
    respuesta = { estado: 200, cuerpo: { ok: true, url } }
    assert.deepEqual((await generar('Ana', propio())).drive, { estado: 'error', detalle: 'n8n no devolvió un enlace de Drive válido' })
  }
  assert.ok(drive.urlDeDrive('https://docs.google.com/document/d/x'))
})
