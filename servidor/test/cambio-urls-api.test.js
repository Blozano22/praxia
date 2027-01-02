// «Cambio de URLs» (migración 082) contra la API real con PostgreSQL embebido. Google y n8n simulados: n8n corre el código del flujo
// sobre un documento simulado, así se prueba el recorrido completo (inventario, archivo, aplicar, verificar y deshacer) sin tocar nada real.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import EmbeddedPostgres from 'embedded-postgres'
import pg from 'pg'
import { aplicarSolicitudes, calcularEnFlujo, documentoDe, htmlDe } from './fixtures/urls-docs.js'

const aqui = path.dirname(fileURLToPath(import.meta.url))
const PUERTO_PG = 54690
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ova-pg-urls-'))
const servidorPg = new EmbeddedPostgres({ databaseDir: dir, user: 'postgres', password: 'duenio', port: PUERTO_PG, persistent: false, initdbFlags: ['--encoding=UTF8', '--locale=C'] })
const CLAVE = 'ClaveSegura123'
const DOC = 'documento-guion-0001', AJENO = 'documento-ajeno-0002'
const VIEJA = 'https://viejo.co/libro.pdf', NUEVA = 'https://bucket.s3.co/libro.pdf'
let pool, dueno, app, base, deps, ids = {}, curso
const cookies = {}

// «Google»: el documento simulado en memoria.
let parrafos, modo = 'ok'
const recibidos = []
const inicial = () => aplicarSolicitudes(documentoDe({ body: [[['Autor (2020). Libro. '], [VIEJA, VIEJA]], [['Sin relación: https://otra.co/x']]] }), [])
const comoApi = () => documentoDe({ body: parrafos.map((p) => p.caracteres.slice(0, -1).map((c) => [c.c, c.url])) })

before(async () => {
  await servidorPg.initialise(); await servidorPg.start(); await servidorPg.createDatabase('ova')
  dueno = new pg.Client({ connectionString: `postgres://postgres:duenio@localhost:${PUERTO_PG}/ova` })
  await dueno.connect()
  await dueno.query("CREATE ROLE ova_app LOGIN PASSWORD 'appclave' NOSUPERUSER NOBYPASSRLS")
  const sql = path.join(aqui, '..', 'sql')
  for (const f of fs.readdirSync(sql).filter((x) => x.endsWith('.sql')).sort()) await dueno.query(fs.readFileSync(path.join(sql, f), 'utf8'))
  await dueno.query(fs.readFileSync(path.join(sql, '082_cambio_urls.sql'), 'utf8')) // idempotente
  process.env.DATABASE_URL = `postgres://ova_app:appclave@localhost:${PUERTO_PG}/ova`
  process.env.JWT_SECRET = crypto.randomBytes(48).toString('hex')
  process.env.LIMITE_LOGIN = '1000'
  const db = await import('../src/db.js')
  const { hashClave } = await import('../src/seguridad.js')
  const { Q } = await import('../src/consultas.js')
  pool = db.pool
  for (const [n, r] of [['ada', ['admin']], ['ana', ['docente']], ['coco', ['coordinador']]]) ids[n] = (await pool.query(Q.usuarioCrear, [n, n + '@u.co', await hashClave(CLAVE), r])).rows[0].id
  await dueno.query('INSERT INTO proyectos (propietario_id, id, datos, programa, curso) VALUES ($1, $2, $3, $4, $5)', [ids.ana, 'c1', JSON.stringify({ id: 'c1', curso: 'Curso de Ana' }), 'P', 'Curso de Ana'])
  await dueno.query('INSERT INTO pipeline_recursos (propietario_id, proyecto_id, id, unidad, estado, enlace_guion, actualizado_en, secuencia) VALUES ($1, $2, $3, $4, $5, $6, now(), 0)', [ids.ana, 'c1', 'r1', 1, 'GENERADO', `https://docs.google.com/document/d/${DOC}/edit`])
  curso = ids.ana + '~c1'
  const rutas = await import('../src/urls/rutas.js')
  deps = rutas.deps
  deps.leerDoc = async (id) => { assert.equal(id, DOC); return htmlDe(parrafos) }
  deps.comprobar = async (u) => (u.includes('caida') ? { ok: false, detalle: 'El enlace nuevo no responde.' } : { ok: true, detalle: '' })
  deps.publicar = async (destino, cuerpo) => {
    recibidos.push({ destino, cuerpo })
    if (modo === 'caido') throw new Error('sin conexión')
    if (modo === 'ok') { const r = calcularEnFlujo(comoApi(), cuerpo.cambios); parrafos = aplicarSolicitudes(comoApi(), r.solicitudes) }
    return { estado: 200, texto: '{"ok":true}' }
  }
  const { crearApp } = await import('../src/app.js')
  app = crearApp().listen(0)
  base = 'http://127.0.0.1:' + app.address().port + '/api'
  for (const n of Object.keys(ids)) {
    const r = await fetch(base + '/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-ova': '1' }, body: JSON.stringify({ correo: n + '@u.co', clave: CLAVE }) })
    cookies[n] = (r.headers.get('set-cookie') || '').split(';')[0]
  }
  parrafos = inicial()
})

after(async () => {
  if (app) { app.closeAllConnections(); app.close() }
  pool && (await pool.end())
  dueno && (await dueno.end())
  await servidorPg.stop()
  fs.rmSync(dir, { recursive: true, force: true })
})

const pedir = (quien, ruta, cuerpo, metodo) => fetch(base + ruta, { method: metodo || (cuerpo ? 'POST' : 'GET'), headers: { cookie: cookies[quien], 'content-type': 'application/json', 'x-ova': '1' }, body: cuerpo && JSON.stringify(cuerpo) })
const json = async (...a) => (await pedir(...a)).json()
const aplicar = (extra = {}) => pedir('ada', '/cambio-urls/aplicar', { clave: curso, documentoId: DOC, cambios: [{ vieja: VIEJA, nueva: NUEVA }], confirmar: true, ...extra })

test('solo administración', async () => {
  for (const q of ['ana', 'coco']) for (const r of ['/cambio-urls/syllabus', '/cambio-urls/historial', `/cambio-urls/syllabus/${curso}/urls`]) assert.equal((await pedir(q, r)).status, 403, q + r)
  for (const r of ['aplicar', 'comparar', 'comparativa', 'deshacer', 'excel']) assert.equal((await pedir('coco', '/cambio-urls/' + r, {})).status, 403, r)
})

test('inventario, archivo y vista previa; sin webhook no se aplica', async () => {
  const s = await json('ada', '/cambio-urls/syllabus')
  assert.deepEqual([s.items.map((i) => i.nombre), s.n8n], [['Curso de Ana'], false])
  const u = await json('ada', `/cambio-urls/syllabus/${curso}/urls`)
  assert.deepEqual(u.urls.map((x) => [x.url, x.apariciones[0].bibliografia]), [[VIEJA, true], ['https://otra.co/x', false]])
  const c = await json('ada', '/cambio-urls/comparativa', { nombre: 'c.csv', contenido: Buffer.from(`url_vieja,url_nueva\n${VIEJA},${NUEVA}\nhttps://otra.co/x,https://caida.co/y\n`).toString('base64') })
  assert.deepEqual(c.filas.map((f) => f.estado), ['lista', 'sin_respuesta'])
  const r = await aplicar()
  assert.equal(r.status, 409)
  assert.match((await r.json()).error, /Conexión n8n/)
  assert.equal(recibidos.length, 0)
})

test('con un syllabus elegido se usan solo sus filas, aunque el archivo lo llame por el título del documento, y se dice cuál se usó', async () => {
  const csv = (curso) => Buffer.from(`Syllabus (lectura);Enlace;DIEPO S3\n${curso};${VIEJA};${NUEVA}\n;https://a.co/z;\nOtro curso - Google Docs;${VIEJA};https://bucket.s3.co/otro.pdf\n`).toString('base64')
  const con = async (curso) => json('ada', '/cambio-urls/comparativa', { nombre: 'c.csv', contenido: csv(curso), syllabus: 'Curso de Ana' })
  const c = await con('Curso de Ana - Google Docs')
  assert.deepEqual([c.filas.map((f) => [f.estado, f.nueva]), c.sinNueva, c.porSyllabus, c.syllabus, c.parecidos], [[['lista', NUEVA]], 1, true, 'Curso de Ana - Google Docs', []])
  const n = await con('Curso de Beto')
  assert.deepEqual([n.filas, n.sinNueva, n.porSyllabus, n.syllabus, n.parecidos], [[], 0, true, '', []])
  assert.deepEqual([n.nombres, c.nombres], [['Curso de Beto', 'Otro curso - Google Docs'], undefined]) // solo cuando el curso no está: para ver cuáles trae
})

test('la matriz también se lee desde una hoja de Google, con el nombre que tiene allá', async () => {
  const { armarReporte } = await import('../src/matriz-aula/reporte.js'), { ErrorArchivo } = await import('../src/urls/comparativa.js'), { COLUMNAS_URLS } = await import('../src/urls/rutas.js')
  const libro = await armarReporte([{ url_vieja: VIEJA, url_nueva: NUEVA }], { columnas: COLUMNAS_URLS, hoja: 'URL' })
  const pedidos = []
  deps.leerHoja = async (e) => { pedidos.push(e); if (/privada/.test(e)) throw new ErrorArchivo('No se pudo abrir la hoja.'); return { nombre: 'Matriz DIEPO', datos: libro } }
  const c = await json('ada', '/cambio-urls/comparativa', { enlace: 'https://docs.google.com/spreadsheets/d/x/edit' })
  assert.deepEqual([c.nombre, c.filas.map((f) => [f.estado, f.nueva])], ['Matriz DIEPO', [['lista', NUEVA]]])
  const r = await pedir('ada', '/cambio-urls/comparativa', { enlace: 'https://docs.google.com/spreadsheets/d/privada/edit' })
  assert.deepEqual([r.status, (await r.json()).error], [422, 'No se pudo abrir la hoja.'])
  assert.equal((await pedir('ada', '/cambio-urls/comparativa', { enlace: 'x', nombre: 'c.csv', contenido: '' })).status, 400) // una cosa o la otra
  assert.equal(pedidos.length, 2)
})

test('comparar: el PDF de hoy va en el cuerpo y lo comprobado en la cabecera; sin PDF, o si solo se pregunta, todo en JSON', async () => {
  const pdf = Buffer.from('%PDF-1.4 hoy'), marca = '"' + crypto.createHash('md5').update(pdf).digest('hex') + '"|' + pdf.length
  const antes = deps.comprobar
  deps.traer = async (u) => (u === VIEJA ? { clase: 'pdf', datos: pdf, dePagina: true, titulo: 'Título con ñ y «comillas»' } : { clase: 'pagina', titulo: 'Página', texto: 'Solo texto', cortado: false })
  deps.comprobar = async (u) => (u.includes('caida') ? { ok: false, detalle: 'El enlace nuevo no responde.' } : { ok: true, detalle: '', huella: marca, tipo: 'application/pdf' })
  try {
    const r = await pedir('ada', '/cambio-urls/comparar', { vieja: VIEJA, nueva: NUEVA })
    assert.deepEqual([r.status, r.headers.get('content-type'), r.headers.get('cache-control'), r.headers.get('x-content-type-options')], [200, 'application/pdf', 'no-store', 'nosniff'])
    assert.deepEqual(JSON.parse(decodeURIComponent(r.headers.get('x-praxia-ficha'))), { hoy: { clase: 'pdf', dePagina: true, titulo: 'Título con ñ y «comillas»' }, nuevo: { clase: 'pdf' }, iguales: true })
    assert.ok(Buffer.from(await r.arrayBuffer()).equals(pdf))
    const solo = await pedir('ada', '/cambio-urls/comparar', { vieja: VIEJA, nueva: NUEVA, ver: false })
    assert.match(solo.headers.get('content-type'), /json/)
    assert.equal((await solo.json()).iguales, true)
    assert.deepEqual(await json('ada', '/cambio-urls/comparar', { vieja: 'https://otra.co/x', nueva: 'https://caida.co/y' }), { hoy: { clase: 'pagina', titulo: 'Página', texto: 'Solo texto', cortado: false }, nuevo: { clase: 'no_abre', detalle: 'El enlace nuevo no responde.' }, iguales: null })
    deps.traer = async () => ({ clase: 'word', aparte: pdf }) // un Word no se manda, pero se dice si es el mismo
    assert.deepEqual(await json('ada', '/cambio-urls/comparar', { vieja: VIEJA, nueva: NUEVA }), { hoy: { clase: 'word' }, nuevo: { clase: 'pdf' }, iguales: true })
    for (const malo of [{}, { vieja: 'ftp://a', nueva: NUEVA }, { vieja: VIEJA, nueva: 'javascript:alert(1)' }, { vieja: VIEJA, nueva: NUEVA, otra: 1 }]) assert.equal((await pedir('ada', '/cambio-urls/comparar', malo)).status, 400)
  } finally { deps.comprobar = antes }
})

test('aplicar: exige confirmación, no confía en el documento que manda el navegador, verifica y registra', async () => {
  assert.equal((await pedir('ada', '/config/n8n', { reemplazar_urls: 'https://n8n.invalid/webhook/x' }, 'PUT')).status, 200)
  assert.equal((await aplicar({ confirmar: false })).status, 400)
  assert.equal((await aplicar({ documentoId: AJENO })).status, 404)
  // la URL que no responde nunca se envía
  const r = await (await aplicar({ cambios: [{ vieja: VIEJA, nueva: NUEVA }, { vieja: 'https://otra.co/x', nueva: 'https://caida.co/y' }] })).json()
  assert.deepEqual(r.cambios.map((c) => c.resultado), ['aplicado', 'omitido'])
  assert.deepEqual(recibidos.at(-1).cuerpo, { documentoId: DOC, cambios: [{ vieja: VIEJA, nueva: NUEVA }] })
  assert.ok(htmlDe(parrafos).includes('>' + NUEVA + '</a>') && !htmlDe(parrafos).includes('viejo.co'))
  const [h] = (await json('ada', '/cambio-urls/historial')).items
  assert.deepEqual([h.vieja, h.nueva, h.resultado, h.quien, h.puedeDeshacer, h.curso, h.proyecto], [VIEJA, NUEVA, 'aplicado', 'ada', true, 'Curso de Ana', curso])
  const fila = (await dueno.query('SELECT count(*)::int AS n FROM bib_fuentes')).rows[0]
  assert.equal(fila.n, 0)
})

test('deshacer devuelve la URL anterior y no se puede repetir', async () => {
  const [h] = (await json('ada', '/cambio-urls/historial')).items
  assert.equal((await json('ada', '/cambio-urls/deshacer', { id: h.id, confirmar: true })).resultado, 'aplicado')
  assert.equal(htmlDe(parrafos), htmlDe(inicial()))
  assert.equal((await pedir('ada', '/cambio-urls/deshacer', { id: h.id, confirmar: true })).status, 409)
})

test('si n8n falla o no cambia nada, se dice; el registro no se puede borrar', async () => {
  for (const m of ['nada', 'caido']) {
    modo = m
    const r = await (await aplicar()).json()
    assert.equal(r.cambios[0].resultado, 'sin_cambios', m)
    assert.match(r.cambios[0].detalle, m === 'caido' ? /^n8n no respondió\. Por ahora el guion sigue igual: espere/ : /^El guion sigue igual\.$/)
  }
  modo = 'ok'
  await assert.rejects(() => pool.query('DELETE FROM cambios_url'), /permission denied/)
})

test('dos URL viejas hacia la misma nueva quedan aplicadas, pero no se deshacen a ciegas', async () => {
  parrafos = aplicarSolicitudes(documentoDe({ body: [[[VIEJA, VIEJA]], [['https://otra.co/x']]] }), [])
  const r = await (await aplicar({ cambios: [{ vieja: VIEJA, nueva: NUEVA }, { vieja: 'https://otra.co/x', nueva: NUEVA }] })).json()
  assert.deepEqual(r.cambios.map((c) => c.resultado), ['aplicado', 'aplicado'])
  const h = (await json('ada', '/cambio-urls/historial')).items.slice(0, 2)
  assert.deepEqual(h.map((x) => x.puedeDeshacer), [false, false])
})

test('Excel de las URL', async () => {
  const r = await pedir('ada', '/cambio-urls/excel', { filas: [{ url_vieja: VIEJA, url_nueva: '' }] })
  assert.equal(r.status, 200)
  assert.match(r.headers.get('content-type'), /spreadsheetml/)
})
