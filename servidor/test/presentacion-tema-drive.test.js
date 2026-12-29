// «Presentación de tema» → carpeta de Drive del curso, con n8n simulado (PostgreSQL embebido).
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
import JSZip from 'jszip'

const aqui = path.dirname(fileURLToPath(import.meta.url))
const PUERTO_PG = 45637
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ova-pg-temad-'))
const servidorPg = new EmbeddedPostgres({ databaseDir: dir, user: 'postgres', password: 'duenio', port: PUERTO_PG, persistent: false, initdbFlags: ['--encoding=UTF8', '--locale=C'] })
const CLAVE = 'ClaveSegura123'
const temas = fs.readFileSync(path.join(aqui, 'fixtures', 'temas-fundamentos-administracion.txt'), 'utf8')
const URL_DOC = 'https://docs.google.com/document/d/temas1234567890abcdefghij/edit'
const fetchReal = globalThis.fetch
let servidor, base, pool, n8n
const recibidos = []
let responder = (n) => ({ estado: 200, cuerpo: { ok: true, url: 'https://drive.google.com/file/d/archivo' + n + '/view' } })
const ids = {}

before(async () => {
  await servidorPg.initialise()
  await servidorPg.start()
  await servidorPg.createDatabase('ova')
  const dueno = new pg.Client({ connectionString: `postgres://postgres:duenio@localhost:${PUERTO_PG}/ova` })
  await dueno.connect()
  await dueno.query("CREATE ROLE ova_app LOGIN PASSWORD 'appclave' NOSUPERUSER NOBYPASSRLS")
  for (const f of fs.readdirSync(path.join(aqui, '..', 'sql')).filter((x) => x.endsWith('.sql')).sort()) await dueno.query(fs.readFileSync(path.join(aqui, '..', 'sql', f), 'utf8'))
  await dueno.end()
  n8n = http.createServer((req, res) => {
    let t = ''
    req.on('data', (d) => { t += d })
    req.on('end', () => {
      recibidos.push(JSON.parse(t))
      const r = responder(recibidos.length)
      res.writeHead(r.estado, { 'content-type': 'application/json' }).end(JSON.stringify(r.cuerpo))
    })
  }).listen(0)
  process.env.DATABASE_URL = `postgres://ova_app:appclave@localhost:${PUERTO_PG}/ova`
  process.env.JWT_SECRET = crypto.randomBytes(48).toString('hex')
  process.env.LIMITE_LOGIN = '1000'
  // el documento «Temas» no se pide a Google de verdad
  globalThis.fetch = (url, o) => (String(url).startsWith('https://docs.google.com/')
    ? Promise.resolve(new Response(temas, { status: 200, headers: { 'content-type': 'text/plain' } }))
    : fetchReal(url, o))
  const { crearApp } = await import('../src/app.js')
  const db = await import('../src/db.js')
  const { hashClave } = await import('../src/seguridad.js')
  const { Q } = await import('../src/consultas.js')
  pool = db.pool
  for (const [n, c, rol] of [['Ana', 'ana@u.co', 'docente'], ['Beto', 'beto@u.co', 'docente'], ['Dina', 'dina@u.co', 'disenador'], ['Sara', 'sara@u.co', 'coordinador']]) ids[n.toLowerCase()] = (await pool.query(Q.usuarioCrear, [n, c, await hashClave(CLAVE), [rol]])).rows[0].id
  servidor = crearApp().listen(0)
  base = 'http://127.0.0.1:' + servidor.address().port
})

after(async () => {
  globalThis.fetch = fetchReal
  servidor && servidor.close()
  n8n && n8n.close()
  pool && (await pool.end())
  await servidorPg.stop()
  fs.rmSync(dir, { recursive: true, force: true })
})

async function entrar(correo, ova = true) {
  const r = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-ova': '1' }, body: JSON.stringify({ correo, clave: CLAVE }) })
  const cookie = (r.headers.get('set-cookie') || '').split(';')[0]
  return (metodo, ruta, cuerpo) => fetch(base + '/api' + ruta, { method: metodo, headers: { cookie, ...(ova ? { 'x-ova': '1' } : {}), 'content-type': 'application/json' }, body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo) })
}
const curso = { id: 'c1', programa: 'P', curso: 'Curso c1', creado: Date.now(), syllabusUrl: URL_DOC,
  syllabus: { estado: 'listo', mensaje: '', documentos: [{ unidad: 1, nombre: 'U1', url: 'https://docs.google.com/document/d/g1abcdefghij', aprobado: true, visto: true, temas: [] }] },
  recursos: [], guiones: [], info: { nivel: 'Especialización' },
  guionesUnidad: { 1: { fecha: 1, archivos: [{ nombre: 'Guion tema 1', tema: 1, url: 'https://docs.google.com/document/d/u1g1abcdefghij', aprobado: true, info: {} }] } } }
const ruta = (accion, propietario = '') => '/presentaciones-moodle/curso/c1/' + accion + (propietario ? '?propietario=' + propietario : '')
const completo = { subtemas: [{ reverso: 'R1' }, { reverso: 'R2' }, { reverso: 'R3' }], estrategia: 'Mediante ABC.', pasos: ['Encontrarás a.', 'Luego b.', 'Finalmente c.'] }

const CARPETA = 'https://drive.google.com/drive/folders/abcdefghij123456'
const pedido = { url: URL_DOC, nivel: 'tecnologico', cambios: { 'U1-T1': completo, 'U1-T2': { ...completo, titulo: 'Otro: a/b "c"' } } }
const enviar = async (quien, propietario) => {
  const r = await quien('POST', ruta('drive', propietario), pedido)
  assert.equal(r.status, 200)
  return r.json()
}

test('Drive: sin configurar, sin carpeta, guardado, permisos, parcial y corte en el primero', async () => {
  const ana = await entrar('ana@u.co')
  assert.equal((await ana('PUT', '/proyectos/c1', curso)).status, 200)
  assert.equal((await enviar(ana)).estado, 'sin_configurar')
  const admin = new pg.Client({ connectionString: `postgres://postgres:duenio@localhost:${PUERTO_PG}/ova` })
  await admin.connect()
  try {
    await admin.query("INSERT INTO configuracion (clave, valor) VALUES ('n8n.guardar_drive', $1)", ['http://127.0.0.1:' + n8n.address().port + '/webhook/x'])
    assert.equal((await enviar(ana)).estado, 'sin_carpeta')
    assert.equal(recibidos.length, 0)
    assert.equal((await ana('PUT', '/proyectos/c1', { ...curso, carpetaUrl: CARPETA })).status, 200)

    const ok = await enviar(ana)
    assert.deepEqual(ok, { estado: 'guardado', url: 'https://drive.google.com/file/d/archivo2/view', guardados: 2, total: 2, fallidos: [] })
    assert.equal(recibidos[1].nombre, 'U1-T2 - Otro a b c.html')
    assert.equal(recibidos[0].subcarpeta, 'Presentación de tema')
    assert.equal(recibidos[0].carpeta_raiz, CARPETA)
    const zip = await JSZip.loadAsync(await (await ana('POST', ruta('zip'), pedido)).arrayBuffer())
    assert.equal(await zip.file('Unidad-1/Tema-1/HTML/U1_T1-Presentacion.html').async('string'), recibidos[0].contenido)

    const sara = await entrar('sara@u.co')
    assert.equal((await sara('POST', ruta('drive', ids.ana), pedido)).status, 403) // coordinación no entra a la ruta, igual que al ZIP
    assert.equal(recibidos.length, 2)

    recibidos.length = 0
    responder = (n) => (n === 2 ? { estado: 500, cuerpo: {} } : { estado: 200, cuerpo: { ok: true, url: 'https://drive.google.com/file/d/x/view' } })
    const parcial = await enviar(ana)
    assert.equal(parcial.estado, 'parcial'); assert.equal(parcial.guardados, 1); assert.deepEqual(parcial.fallidos, ['U1-T2 - Otro a b c.html'])

    recibidos.length = 0
    responder = () => ({ estado: 500, cuerpo: {} })
    const mal = await enviar(ana)
    assert.equal(mal.estado, 'error'); assert.equal(mal.guardados, 0); assert.equal(mal.fallidos.length, 2)
    assert.equal(recibidos.length, 1)
  } finally { await admin.end() }
})

// El nodo «Validar y convertir» del flujo, ejecutado tal cual.
test('flujo de n8n: subcarpeta solo de la lista y nombres .html sin barras', async () => {
  const flujo = JSON.parse(fs.readFileSync(path.join(aqui, '..', '..', 'n8n', 'guardar-en-drive.json'), 'utf8'))
  const codigo = flujo.nodes.find((n) => n.name === 'Validar y convertir').parameters.jsCode
  const Fn = Object.getPrototypeOf(async () => {}).constructor
  const validar = async (mas) => (await new Fn('$input', codigo).call({ helpers: { prepareBinaryData: async () => ({}) } },
    { first: () => ({ json: { body: { carpeta_raiz: CARPETA, nombre: 'U1-T1 - Ética.html', tipo_mime: 'text/html', contenido: 'x', ...mas } } }) }))[0].json.subcarpeta
  assert.equal(await validar({}), 'Guía de la asignatura')
  assert.equal(await validar({ subcarpeta: 'Presentación de tema' }), 'Presentación de tema')
  for (const mas of [{ subcarpeta: 'Otra' }, { subcarpeta: '' }, { nombre: 'a/b.html' }, { nombre: 'a\\b.html' }, { nombre: 'a.txt' }]) await assert.rejects(validar(mas))
})
