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
const exploraciones = []
const LISTADO = {
  ok: true, nombre: 'Derecho Penal - Especialización',
  entradas: [{ id: 'sylabcdefghijklmnopqrstu', nombre: 'Syllabus Derecho Penal', tipo: 'doc' }, { id: 'und2abcdefghijklmnopqrst', nombre: 'Unidad 2 - Garantías', tipo: 'doc' }, { id: 'carpU2abcdefgh', nombre: 'Guiones U2', tipo: 'carpeta' }, { id: 'carpEvalabcdef', nombre: 'Evaluaciones - Guiones U1 - Syllabus', tipo: 'carpeta' }],
  carpetas: [
    { id: 'carpU2abcdefgh', nombre: 'Guiones U2', legible: true, entradas: [{ id: 'g2t2abcdefghijklmnopqrst', nombre: 'Guion_U2_T2', tipo: 'doc' }, { id: 'g2t1abcdefghijklmnopqrst', nombre: 'Guion_U2_T1', tipo: 'doc' }, { id: 'wordabcdefghij', nombre: 'viejo.docx', tipo: 'docx' }] },
    { id: 'carpEvalabcdef', nombre: 'Evaluaciones - Guiones U1 - Syllabus', legible: true, entradas: [{ id: 'bancoabcdefghijklmnopqrs', nombre: 'Banco de preguntas · U1', tipo: 'doc' }] }
  ]
}
let respuestaN8n = { estado: 200, cuerpo: { estado: 'recibido' } }

before(async () => {
  await servidorPg.initialise()
  await servidorPg.start()
  await servidorPg.createDatabase('ova')
  const dueno = new pg.Client({ connectionString: `postgres://postgres:duenio@localhost:${PUERTO_PG}/ova` })
  await dueno.connect()
  await dueno.query("CREATE ROLE ova_app LOGIN PASSWORD 'appclave' NOSUPERUSER NOBYPASSRLS")
  for (const f of ['001_esquema.sql', '002_bibliografia.sql', '024_curso_diseno.sql', '025_asignar_diseno.sql', '022_rubricas.sql', '026_correcciones.sql', '033_evaluaciones.sql', '034_evaluaciones_pedidos.sql', '045_curso_disenadores.sql']) await dueno.query(fs.readFileSync(path.join(aqui, '..', 'sql', f), 'utf8'))
  await dueno.end()
  n8n = http.createServer((req, res) => {
    const partes = []
    req.on('data', (c) => partes.push(c))
    req.on('end', async () => {
      const cuerpo = JSON.parse(Buffer.concat(partes).toString('utf8') || '{}')
      if (req.url.startsWith('/webhook/explorar-carpeta-curso')) {
        // Simula «Explorar carpeta de curso»: confirma con Praxia (la ruta de verificar_url, contra el servidor de prueba) y solo entonces lista.
        exploraciones.push(cuerpo)
        const ruta = String(cuerpo.verificar_url || '').replace(/^https:\/\/[^/]+(\/praxia)?/, '')
        const v = await fetch(base + ruta, { headers: { 'x-praxia-token': cuerpo.token } })
        const conf = v.ok ? await v.json() : {}
        const ok = conf.carpeta_id === cuerpo.carpeta_id
        res.writeHead(ok ? 200 : 401, { 'content-type': 'application/json' })
        return res.end(JSON.stringify(ok ? LISTADO : { ok: false, error: 'no_autorizado' }))
      }
      recibidas.push(cuerpo)
      res.writeHead(respuestaN8n.estado, { 'content-type': 'application/json' })
      res.end(JSON.stringify(respuestaN8n.cuerpo))
    })
  }).listen(0)
  process.env.DATABASE_URL = `postgres://ova_app:appclave@localhost:${PUERTO_PG}/ova`
  process.env.JWT_SECRET = crypto.randomBytes(48).toString('hex')
  process.env.N8N_EVALUACIONES_URL = 'http://127.0.0.1:' + n8n.address().port + '/webhook/banco-evaluaciones'
  process.env.N8N_EXPLORAR_URL = 'http://127.0.0.1:' + n8n.address().port + '/webhook/explorar-carpeta-curso'
  const { crearApp } = await import('../src/app.js')
  const db = await import('../src/db.js')
  const { hashClave } = await import('../src/seguridad.js')
  const { Q } = await import('../src/consultas.js')
  pool = db.pool
  for (const [nombre, correo, rol] of [['Ana', 'ana@u.co', 'docente'], ['Beto', 'beto@u.co', 'docente'], ['Rubi', 'rubi@u.co', 'generador_rubricas']]) await pool.query(Q.usuarioCrear, [nombre, correo, await hashClave(CLAVE), [rol]])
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

const CARPETA_GUIONES = 'https://drive.google.com/drive/folders/carpetaGuionesCompa1'
const PEDIDO = { curso: 'Derecho Penal', unidad: 2, syllabus_url: DOC('sylcompa'), guiones_url: CARPETA_GUIONES, evaluaciones: ['F1', 'F2', 'S'] }

test('pedidos sueltos: un docente pide las evaluaciones de la unidad de un compañero con el syllabus y la carpeta de los guiones', async () => {
  const beto = await entrar('beto@u.co')
  const r = await beto('POST', '/evaluaciones/pedidos', PEDIDO)
  assert.equal(r.status, 202)
  const { trabajo_id: trabajo } = await r.json()
  const p = recibidas.at(-1)
  assert.equal(p.trabajo_id, trabajo)
  assert.equal(p.origen, 'pedido')
  assert.equal(p.unidad, 2)
  assert.equal(p.carpeta_guiones, CARPETA_GUIONES)
  assert.equal(p.carpeta, CARPETA_GUIONES)
  assert.equal(p.carpeta_salida, '')
  assert.equal(p.syllabus_url, DOC('sylcompa'))
  assert.deepEqual(p.guiones, [])
  assert.match(p.aviso_url, /\/api\/evaluaciones-aviso\/[0-9a-f-]{36}$/)

  let l = await (await beto('GET', '/evaluaciones/pedidos')).json()
  assert.equal(l.pedidos.length, 1)
  assert.equal(l.pedidos[0].estado, 'generando')
  assert.equal(l.pedidos[0].curso, 'Derecho Penal')
  // Ana no ve los pedidos de Beto
  const ana = await entrar('ana@u.co')
  assert.equal((await (await ana('GET', '/evaluaciones/pedidos')).json()).pedidos.length, 0)

  // el aviso de n8n con el token del pedido guarda los enlaces; con otro token, 401
  assert.equal((await avisar(trabajo, 'a'.repeat(64), { estado: 'listo', documentos: DOCS })).status, 401)
  assert.equal((await avisar(trabajo, p.aviso_token, { estado: 'listo', documentos: DOCS, carpeta_url: CARPETA })).status, 200)
  l = await (await beto('GET', '/evaluaciones/pedidos')).json()
  assert.equal(l.pedidos[0].estado, 'listo')
  assert.equal(l.pedidos[0].documentos.length, 2)
  assert.equal(l.pedidos[0].carpeta_url, CARPETA)
})

test('pedidos sueltos: se validan los enlaces, el tope de pedidos en curso y el permiso', async () => {
  const ana = await entrar('ana@u.co')
  const antes = recibidas.length
  let r = await ana('POST', '/evaluaciones/pedidos', { ...PEDIDO, guiones_url: DOC('noescarpeta') })
  assert.equal(r.status, 400)
  assert.match((await r.json()).error, /carpeta de los guiones/)
  assert.equal((await ana('POST', '/evaluaciones/pedidos', { ...PEDIDO, syllabus_url: 'https://malo.example/x' })).status, 400)
  assert.equal((await ana('POST', '/evaluaciones/pedidos', { ...PEDIDO, extra: 1 })).status, 400)
  assert.equal(recibidas.length, antes)
  // con carpeta de destino opcional, llega a n8n como carpeta_salida
  r = await ana('POST', '/evaluaciones/pedidos', { ...PEDIDO, salida_url: CARPETA, estructura_url: DOC('undcompa') })
  assert.equal(r.status, 202)
  assert.equal(recibidas.at(-1).carpeta_salida, CARPETA)
  assert.equal(recibidas.at(-1).estructura_url, DOC('undcompa'))
  for (let i = 0; i < 2; i++) assert.equal((await ana('POST', '/evaluaciones/pedidos', PEDIDO)).status, 202)
  assert.equal((await ana('POST', '/evaluaciones/pedidos', PEDIDO)).status, 429) // máximo 3 en curso
  // un rol sin cursos propios (generador de rúbricas) no usa esta pantalla
  const rubi = await entrar('rubi@u.co')
  assert.equal((await rubi('GET', '/evaluaciones/pedidos')).status, 403)
  assert.equal((await rubi('POST', '/evaluaciones/pedidos', PEDIDO)).status, 403)
})

test('carpeta del curso: n8n lista solo tras confirmar con Praxia; se ven el syllabus y las carpetas de guiones con sus documentos', async () => {
  const ana = await entrar('ana@u.co')
  const r = await ana('POST', '/evaluaciones/explorar', { carpeta_url: 'https://drive.google.com/drive/folders/raizCursoabcdef' })
  assert.equal(r.status, 200)
  const d = await r.json()
  assert.equal(d.fuente, 'n8n')
  assert.equal(d.carpeta.nombre, 'Derecho Penal - Especialización')
  assert.deepEqual(d.syllabus.map((x) => x.nombre), ['Syllabus Derecho Penal'])
  assert.equal(d.unidades['2'].nombre, 'Unidad 2 - Garantías')
  assert.equal(d.carpetas.length, 1) // la carpeta de evaluaciones ya generadas no se ofrece
  assert.equal(d.carpetas[0].unidad, 2)
  assert.deepEqual(d.carpetas[0].documentos.map((x) => x.tema), [1, 2])
  assert.equal(d.carpetas[0].otros, 1)
  const e = exploraciones.at(-1)
  assert.equal(e.carpeta_id, 'raizCursoabcdef')
  // el token ya se usó: una segunda confirmación con el mismo token se rechaza
  const id = e.verificar_url.split('/').pop()
  assert.equal((await fetch(base + '/api/evaluaciones-explorar/' + id, { headers: { 'x-praxia-token': e.token } })).status, 401)
  assert.equal((await fetch(base + '/api/evaluaciones-explorar/' + id)).status, 401)
  // un enlace que no es carpeta: 400 sin llamar a n8n
  const n = exploraciones.length
  assert.equal((await ana('POST', '/evaluaciones/explorar', { carpeta_url: DOC('x') })).status, 400)
  assert.equal(exploraciones.length, n)
})

test('carpeta del curso: el pedido lleva a n8n solo los guiones elegidos', async () => {
  const beto = await entrar('beto@u.co')
  const guiones = [{ url: DOC('g2t2'), nombre: 'Guion_U2_T2', tema: 2 }]
  const r = await beto('POST', '/evaluaciones/pedidos', { ...PEDIDO, guiones_url: 'https://drive.google.com/drive/folders/carpU2abcdefgh', guiones })
  assert.equal(r.status, 202)
  assert.deepEqual(recibidas.at(-1).guiones, guiones)
  assert.equal((await beto('POST', '/evaluaciones/pedidos', { ...PEDIDO, guiones: [{ url: 'https://malo.example/x' }] })).status, 400)
})
