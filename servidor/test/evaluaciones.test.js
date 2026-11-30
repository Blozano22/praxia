// Etapa «Evaluaciones»: Praxia envía a n8n las direcciones del syllabus, del documento de la unidad y de sus guiones; n8n responde enseguida
// y al terminar avisa con los enlaces de los bancos, autenticado con el token de un solo uso del pedido. n8n se simula con un servidor HTTP local.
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
const PUERTO_PG = 59433
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ova-pg-eval-'))
const servidorPg = new EmbeddedPostgres({ databaseDir: dir, user: 'postgres', password: 'duenio', port: PUERTO_PG, persistent: false, initdbFlags: ['--encoding=UTF8', '--locale=C'] })
const CLAVE = 'ClaveSegura123'
const CARPETA = 'https://drive.google.com/drive/folders/carpetaEvaluaciones1'
const DOC = (x) => 'https://docs.google.com/document/d/' + x + 'abcdefghijklmnopqrst/edit'

let servidor, base, pool, n8n
const recibidas = []
let respuestaN8n = { estado: 200, cuerpo: { estado: 'recibido' } }

before(async () => {
  await servidorPg.initialise()
  await servidorPg.start()
  await servidorPg.createDatabase('ova')
  const dueno = new pg.Client({ connectionString: `postgres://postgres:duenio@localhost:${PUERTO_PG}/ova` })
  await dueno.connect()
  await dueno.query("CREATE ROLE ova_app LOGIN PASSWORD 'appclave' NOSUPERUSER NOBYPASSRLS")
  for (const f of ['001_esquema.sql', '002_bibliografia.sql', '024_curso_diseno.sql', '025_asignar_diseno.sql', '026_correcciones.sql', '033_evaluaciones.sql']) await dueno.query(fs.readFileSync(path.join(aqui, '..', 'sql', f), 'utf8'))
  await dueno.end()
  n8n = http.createServer((req, res) => {
    const partes = []
    req.on('data', (c) => partes.push(c))
    req.on('end', () => {
      recibidas.push(JSON.parse(Buffer.concat(partes).toString('utf8') || '{}'))
      res.writeHead(respuestaN8n.estado, { 'content-type': 'application/json' })
      res.end(JSON.stringify(respuestaN8n.cuerpo))
    })
  }).listen(0)
  process.env.DATABASE_URL = `postgres://ova_app:appclave@localhost:${PUERTO_PG}/ova`
  process.env.JWT_SECRET = crypto.randomBytes(48).toString('hex')
  process.env.N8N_EVALUACIONES_URL = 'http://127.0.0.1:' + n8n.address().port + '/webhook/banco-evaluaciones'
  const { crearApp } = await import('../src/app.js')
  const db = await import('../src/db.js')
  const { hashClave } = await import('../src/seguridad.js')
  const { Q } = await import('../src/consultas.js')
  pool = db.pool
  for (const [nombre, correo] of [['Ana', 'ana@u.co'], ['Beto', 'beto@u.co']]) await pool.query(Q.usuarioCrear, [nombre, correo, await hashClave(CLAVE), ['docente']])
  servidor = crearApp().listen(0)
  base = 'http://127.0.0.1:' + servidor.address().port
})

after(async () => {
  servidor && servidor.close()
  n8n && n8n.close()
  pool && (await pool.end())
  await servidorPg.stop()
  fs.rmSync(dir, { recursive: true, force: true })
})

async function entrar(correo) {
  const r = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-ova': '1' }, body: JSON.stringify({ correo, clave: CLAVE }) })
  const cookie = (r.headers.get('set-cookie') || '').split(';')[0]
  const h = { cookie, 'x-ova': '1', 'content-type': 'application/json' }
  return (metodo, ruta, cuerpo) => fetch(base + '/api' + ruta, { method: metodo, headers: h, body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo) })
}
const curso = (id, extra = {}) => ({
  id, programa: 'P', curso: 'Derecho Penal', creado: Date.now(), syllabusUrl: DOC('syl'), carpetaUrl: CARPETA,
  syllabus: { estado: 'listo', mensaje: '', documentos: [1, 2].map((u) => ({ unidad: u, nombre: 'Unidad ' + u, url: DOC('und' + u), aprobado: true, visto: true, temas: [] })) },
  recursos: [], guiones: [], info: {},
  guionesUnidad: { 1: { fecha: 1, archivos: [{ nombre: 'Guion_U1_T1', tema: 1, url: DOC('g1'), aprobado: true }, { nombre: 'Guion_U1_T2', tema: 2, url: DOC('g2'), aprobado: true }, { nombre: 'Sin enlace', tema: 3, url: '' }] } },
  ...extra
})
const avisar = (trabajo, token, cuerpo) => fetch(base + '/api/evaluaciones-aviso/' + trabajo, { method: 'POST', headers: { 'content-type': 'application/json', 'x-praxia-token': token }, body: JSON.stringify(cuerpo) })
const DOCS = [
  { tipo: 'banco', ev: 'F1', nombre: 'Banco de preguntas · U1 · Formativa 1 - X', url: 'https://docs.google.com/document/d/f1abcdefghijklmnopqrstu/edit' },
  { tipo: 'informe', ev: '', nombre: 'Informe de producción · U1', url: 'https://docs.google.com/document/d/infabcdefghijklmnopqrstu/edit' }
]

test('evaluaciones: el pedido lleva a n8n solo las direcciones del curso y un token; el aviso con ese token guarda los enlaces', async () => {
  const ana = await entrar('ana@u.co')
  assert.equal((await ana('PUT', '/proyectos/c1', curso('c1'))).status, 200)
  const r = await ana('POST', '/evaluaciones/proyectos/c1/unidades/1', { evaluaciones: ['F1', 'S'] })
  assert.equal(r.status, 202)
  const { trabajo_id: trabajo } = await r.json()
  const p = recibidas.at(-1)
  assert.equal(p.trabajo_id, trabajo)
  assert.equal(p.unidad, 1)
  assert.deepEqual(p.evaluaciones, ['F1', 'S'])
  assert.equal(p.syllabus_url, DOC('syl'))
  assert.equal(p.estructura_url, DOC('und1'))
  assert.equal(p.carpeta, CARPETA)
  assert.deepEqual(p.guiones.map((g) => g.tema), [1, 2]) // el guion sin enlace no se envía
  assert.match(p.aviso_token, /^[0-9a-f]{64}$/)
  assert.match(p.aviso_url, /\/api\/evaluaciones-aviso\/[0-9a-f-]{36}$/)

  // Mientras se genera, un segundo pedido de la misma unidad se rechaza.
  assert.equal((await ana('POST', '/evaluaciones/proyectos/c1/unidades/1', {})).status, 409)
  let lista = await (await ana('GET', '/evaluaciones/proyectos/c1')).json()
  assert.equal(lista.unidades[0].estado, 'generando')

  // Token equivocado o sin token: 401, sin cambiar nada.
  assert.equal((await avisar(trabajo, 'f'.repeat(64), { estado: 'listo', documentos: DOCS })).status, 401)
  assert.equal((await avisar(trabajo, 'corto', { estado: 'listo', documentos: DOCS })).status, 401)
  // Un enlace que no es de Google se rechaza con 400.
  assert.equal((await avisar(trabajo, p.aviso_token, { estado: 'listo', documentos: [{ ...DOCS[0], url: 'https://malo.example/x' }] })).status, 400)

  assert.equal((await avisar(trabajo, p.aviso_token, { estado: 'listo', documentos: DOCS, carpeta_url: CARPETA })).status, 200)
  lista = await (await ana('GET', '/evaluaciones/proyectos/c1')).json()
  assert.equal(lista.unidades[0].estado, 'listo')
  assert.equal(lista.unidades[0].documentos.length, 2)
  assert.equal(lista.unidades[0].carpeta_url, CARPETA)
  // El token es de un solo uso: repetir el aviso no cambia nada.
  const otra = await avisar(trabajo, p.aviso_token, { estado: 'error', error: 'x' })
  assert.equal(otra.status, 200)
  assert.equal((await otra.json()).repetido, true)
  assert.equal((await (await ana('GET', '/evaluaciones/proyectos/c1')).json()).unidades[0].estado, 'listo')
})

test('evaluaciones: otra persona no ve ni lanza las del curso ajeno, y los avisos no requieren sesión pero sí token', async () => {
  const beto = await entrar('beto@u.co')
  const v = await (await beto('GET', '/evaluaciones/proyectos/c1')).json()
  assert.deepEqual(v.unidades, []) // lee solo lo propio (su propio curso c1 no existe)
  assert.equal((await beto('POST', '/evaluaciones/proyectos/c1/unidades/1', {})).status, 404)
  // sin sesión no se lee; un POST sin la cabecera x-ova se rechaza aunque traiga la cookie
  assert.equal((await fetch(base + '/api/evaluaciones/proyectos/c1')).status, 401)
  const ana = await entrar('ana@u.co')
  const cookie = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-ova': '1' }, body: JSON.stringify({ correo: 'ana@u.co', clave: CLAVE }) }).then((r) => (r.headers.get('set-cookie') || '').split(';')[0])
  assert.equal((await fetch(base + '/api/evaluaciones/proyectos/c1/unidades/2', { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: '{}' })).status, 400)
  assert.ok(ana)
})

test('evaluaciones: sin carpeta de destino no se envía nada a n8n; si n8n falla el pedido queda en error', async () => {
  const ana = await entrar('ana@u.co')
  assert.equal((await ana('PUT', '/proyectos/c2', curso('c2', { carpetaUrl: '' }))).status, 200)
  const antes = recibidas.length
  assert.equal((await ana('POST', '/evaluaciones/proyectos/c2/unidades/1', {})).status, 400)
  assert.equal(recibidas.length, antes)
  assert.equal((await ana('PUT', '/proyectos/c3', curso('c3'))).status, 200)
  respuestaN8n = { estado: 500, cuerpo: { message: 'caído' } }
  assert.equal((await ana('POST', '/evaluaciones/proyectos/c3/unidades/1', {})).status, 502)
  respuestaN8n = { estado: 200, cuerpo: { estado: 'recibido' } }
  const l = await (await ana('GET', '/evaluaciones/proyectos/c3')).json()
  assert.equal(l.unidades[0].estado, 'error')
  // con el error se puede volver a pedir
  assert.equal((await ana('POST', '/evaluaciones/proyectos/c3/unidades/1', {})).status, 202)
})
