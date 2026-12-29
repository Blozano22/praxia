// «Galería → Imágenes» (sql/070): subir fotos al banco, revisarlas, guardarlas, corregirlas y quitarlas. El servicio de plantillas y el S3 son de mentira.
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
const PUERTO_PG = 56470
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ova-pg-fotos-'))
const servidorPg = new EmbeddedPostgres({ databaseDir: dir, user: 'postgres', password: 'duenio', port: PUERTO_PG, persistent: false })
const CLAVE = 'ClaveSegura123'
const SERVICIO = 'https://servicio.prueba'
let servidor, base, pool, dueno, subir
const ids = {}, sesion = {}

// ---- servicio de plantillas y catálogo de mentira
const catalogo = { imagenes: [{ id: 'IMG-0001', url: 'https://s3/IMG-0001.jpg', descripcion: 'Vieja', etiquetas: ['v'], ancho: 10, alto: 5, uniformados: true }, { id: 'IMG-0002', url: 'https://s3/IMG-0002.jpg', descripcion: 'Quitada', etiquetas: [], oculta: true }] }
const mundo = { partes: new Map(), envios: new Map(), pedidos: [], analizar: null, caido: false }
const json = (d, status = 200) => new Response(JSON.stringify(d), { status, headers: { 'content-type': 'application/json' } })
const huella = (b) => crypto.createHash('sha256').update(b).digest('hex').slice(0, 16)
const terminar = (id, datos, nombre) => {
  const h = huella(datos), previa = catalogo.imagenes.find((i) => i.huella === h)
  mundo.envios.set(id, mundo.analizar ? mundo.analizar(id, nombre) : { estado: 'lista', resultado: previa ? { huella: h, repetida: { id: previa.id, url: previa.url, oculta: false } } : { huella: h, archivo_original: nombre, url: 'https://s3/Por-revisar/' + id + '.jpg', ancho: 1600, alto: 1200, bytes: 9, descripcion: 'Descripción de ' + nombre, etiquetas: ['a'], escena: 'algo', personas: 2, uniformados: false, calidad: 'buena' } })
}
async function falso(url, o = {}) {
  const u = new URL(url), cuerpo = o.body
  if (u.pathname.endsWith('/catalogo.json')) return json(catalogo)
  if (mundo.caido) throw new TypeError('sin red')
  assert.equal(o.headers['x-api-key'], 'clave-de-prueba-larga')
  mundo.pedidos.push(o.method + ' ' + u.pathname)
  let m
  if ((m = /^\/banco\/fotos\/([^/]+)\/partes\/(\d+)$/.exec(u.pathname))) {
    assert.ok(cuerpo.length <= 1024 * 1024)
    const p = mundo.partes.get(m[1]) || []; p[Number(m[2]) - 1] = Buffer.from(cuerpo); mundo.partes.set(m[1], p)
    if (p.filter(Boolean).length === Number(u.searchParams.get('de'))) terminar(m[1], Buffer.concat(p), decodeURIComponent(o.headers['x-nombre']))
    return json({ ok: true }, 202)
  }
  if ((m = /^\/banco\/fotos\/([^/]+)$/.exec(u.pathname))) {
    if (o.method === 'GET') return json({ ok: true, ...(mundo.envios.get(m[1]) || { estado: 'desconocido' }) })
    const d = JSON.parse(cuerpo); terminar(m[1], Buffer.from(d.drive), d.nombre); return json({ ok: true }, 202)
  }
  const d = JSON.parse(cuerpo)
  if (u.pathname === '/banco/guardar') return json({ ok: true, resultado: d.fotos.map((f) => {
    if (/falla/.test(f.archivo_original)) return { envio: f.envio, error: 'No se pudo pasar la foto al banco.' }
    const foto = { ...f, id: 'IMG-' + String(catalogo.imagenes.length + 1).padStart(4, '0'), url: 'https://s3/n.jpg' }; catalogo.imagenes.push(foto); return { envio: f.envio, id: foto.id, url: foto.url }
  }) })
  if (u.pathname === '/banco/cambiar') { const f = catalogo.imagenes.find((x) => x.id === d.id); if (!f) return json({ ok: false, error: 'Esa foto no está en el banco.' }, 422); Object.assign(f, d); return json({ ok: true, foto: f }) }
  return json({ ok: true })
}

before(async () => {
  await servidorPg.initialise(); await servidorPg.start(); await servidorPg.createDatabase('ova')
  dueno = new pg.Client({ connectionString: `postgres://postgres:duenio@localhost:${PUERTO_PG}/ova` })
  await dueno.connect()
  await dueno.query("CREATE ROLE ova_app LOGIN PASSWORD 'appclave' NOSUPERUSER NOBYPASSRLS")
  const sql = path.join(aqui, '..', 'sql')
  for (const f of fs.readdirSync(sql).filter((x) => /^\d{3}_.*\.sql$/.test(x)).sort()) await dueno.query(fs.readFileSync(path.join(sql, f), 'utf8'))
  await dueno.query(fs.readFileSync(path.join(sql, '070_banco_fotos.sql'), 'utf8')) // idempotente
  Object.assign(process.env, { DATABASE_URL: `postgres://ova_app:appclave@localhost:${PUERTO_PG}/ova`, JWT_SECRET: crypto.randomBytes(48).toString('hex'), PRUEBAS_PLANTILLAS: '0', LIMITE_LOGIN: '1000', SERVICIO_PLANTILLAS_URL: SERVICIO, SERVICIO_PLANTILLAS_CLAVE: 'clave-de-prueba-larga' })
  const real = globalThis.fetch
  globalThis.fetch = (u, o) => (String(u).startsWith(SERVICIO) || String(u).includes('digitaloceanspaces') ? falso(String(u), o) : real(u, o))
  const { crearApp } = await import('../src/app.js')
  const { hashClave } = await import('../src/seguridad.js')
  const { Q } = await import('../src/consultas.js')
  subir = await import('../src/banco-fotos-subir.js')
  Object.assign(subir.tiempos, { sondeo: 10, reintento: 5 })
  pool = (await import('../src/db.js')).pool
  const clave = await hashClave(CLAVE)
  for (const [n, roles] of [['dina', ['disenador']], ['dario', ['disenador']], ['ana', ['docente']], ['coco', ['coordinador']], ['admin', ['admin']]]) ids[n] = (await pool.query(Q.usuarioCrear, [n, n + '@u.co', clave, roles])).rows[0].id
  servidor = crearApp().listen(0); base = 'http://127.0.0.1:' + servidor.address().port + '/api'
  for (const n of Object.keys(ids)) {
    const r = await fetch(base + '/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-ova': '1' }, body: JSON.stringify({ correo: n + '@u.co', clave: CLAVE }) })
    sesion[n] = r.headers.get('set-cookie').split(';')[0]
  }
})
after(async () => {
  servidor && servidor.close(); dueno && (await dueno.end()); pool && (await pool.end()); await servidorPg.stop()
  fs.rmSync(dir, { recursive: true, force: true })
})

const pedir = async (quien, metodo, ruta, cuerpo) => { const r = await fetch(base + '/banco-fotos' + ruta, { method: metodo, headers: { cookie: sesion[quien], 'x-ova': '1', ...(cuerpo ? { 'content-type': 'application/json' } : {}) }, body: cuerpo && JSON.stringify(cuerpo) }); return { estado: r.status, d: await r.json().catch(() => null) } }
const archivo = async (quien, nombre, datos = nombre, id = crypto.randomUUID(), mas = {}) => { const r = await fetch(base + '/banco-fotos/subidas/' + id + '/archivo', { method: 'POST', headers: { cookie: sesion[quien], 'x-ova': '1', 'content-type': 'application/octet-stream', 'x-nombre': encodeURIComponent(nombre), ...mas }, body: datos }); return { id, estado: r.status, d: await r.json().catch(() => null) } }
const subidas = async (quien) => (await pedir(quien, 'GET', '/subidas')).d.items
const listas = async (quien) => { for (let i = 0; i < 200; i++) { const l = await subidas(quien); if (!l.some((x) => x.estado === 'analizando')) return l; await new Promise((r) => setTimeout(r, 15)) } throw new Error('no terminó') }

test('solo diseñadores y administración añaden; ver, cualquiera con sesión, y las quitadas solo quien puede reponerlas', async () => {
  for (const n of ['ana', 'coco']) { assert.equal((await archivo(n, 'x.jpg')).estado, 403); assert.equal((await pedir(n, 'GET', '/subidas')).estado, 403); assert.equal((await pedir(n, 'POST', '/fotos/IMG-0001/quitar')).estado, 403) }
  const g = (await pedir('ana', 'GET', '/galeria')).d
  assert.deepEqual([g.puedeSubir, g.administra, g.items.map((x) => x.id)], [false, false, ['IMG-0001']])
  const a = (await pedir('admin', 'GET', '/galeria')).d
  assert.deepEqual([a.puedeSubir, a.administra, a.items.map((x) => x.id)], [true, true, ['IMG-0002', 'IMG-0001']])
  assert.equal((await fetch(base + '/banco-fotos/galeria')).status, 401)
  assert.equal((await archivo('dina', 'x.jpg', 'x', undefined, { 'x-ova': '0' })).estado, 400)
})

test('un archivo grande va por partes, queda por revisar, se corrige y se guarda con su autor', async () => {
  const datos = Buffer.alloc(2.5 * 1024 * 1024, 7)
  const { id, estado } = await archivo('dina', 'Formación niños.jpg', datos)
  assert.equal(estado, 202)
  assert.equal((await archivo('dina', 'Formación niños.jpg', datos, id)).estado, 202) // repetir el mismo envío no duplica
  const [f, ...mas] = await listas('dina')
  assert.equal(mas.length, 0); assert.equal(f.estado, 'lista'); assert.equal(f.descripcion, 'Descripción de Formación niños.jpg')
  assert.equal(mundo.partes.get(id).length, 3); assert.ok(Buffer.concat(mundo.partes.get(id)).equals(datos))
  assert.deepEqual(await subidas('dario'), []) // cada quien ve las suyas
  assert.equal((await pedir('dario', 'POST', '/subidas/' + id + '/editar', { descripcion: 'de otro' })).estado, 404)
  assert.match((await pedir('dina', 'POST', '/subidas/' + id + '/editar', { descripcion: ' ' })).d.error, /no puede quedar vacía/)
  const e = await pedir('dina', 'POST', '/subidas/' + id + '/editar', { descripcion: 'Niños en formación', etiquetas: ['niños', 'patio'], uniformados: true })
  assert.deepEqual([e.d.descripcion, e.d.etiquetas, e.d.uniformados], ['Niños en formación', ['niños', 'patio'], true])
  assert.equal((await pedir('dario', 'POST', '/subidas/guardar', { ids: [id] })).estado, 409)
  assert.deepEqual((await pedir('dina', 'POST', '/subidas/guardar', { ids: [id] })).d, { guardadas: 1, repetidas: 0, fallidas: 0 })
  assert.equal(catalogo.imagenes[2].descripcion, 'Niños en formación'); assert.equal(catalogo.imagenes[2].escena, '') // la escena era de la descripción anterior
  assert.ok(!JSON.stringify(catalogo).includes('dina')) // el catálogo es público: sin nombres de personas
  assert.deepEqual(await subidas('dina'), [])
  const mia = (await pedir('dina', 'GET', '/galeria')).d.items[0], ajena = (await pedir('dario', 'GET', '/galeria')).d.items[0]
  assert.deepEqual([mia.id, mia.mia, mia.puede, mia.subidaPor], ['IMG-0003', true, true, 'dina']); assert.deepEqual([ajena.mia, ajena.puede], [false, false])
})

test('repetidas: la que ya está en el banco y la misma dos veces en la tanda', async () => {
  await archivo('dario', 'otra.jpg', Buffer.alloc(2.5 * 1024 * 1024, 7)) // la de antes: el banco de prueba guarda su huella
  await archivo('dario', 'a.jpg', 'igual'); await listas('dario'); await archivo('dario', 'b.jpg', 'igual')
  const l = await listas('dario')
  assert.deepEqual(l.map((x) => x.estado), ['repetida', 'lista', 'repetida'])
  assert.equal(l[0].repetida.id, 'IMG-0003'); assert.deepEqual([l[2].repetida.tanda, l[2].repetida.nombre], [true, 'a.jpg'])
  assert.equal((await pedir('dario', 'POST', '/subidas/descartar', { ids: l.map((x) => x.id) })).d.quitadas, 3)
  assert.deepEqual(await subidas('dario'), []); assert.ok(mundo.pedidos.includes('POST /banco/descartar'))
  assert.equal((await dueno.query("SELECT count(*)::int n FROM banco_fotos WHERE usuario_nombre = 'dario' AND estado = 'descartada'")).rows[0].n, 3) // queda el rastro
})

test('Drive: se analizan las elegidas, las ya guardadas se reconocen y la que falló se reintenta', async () => {
  const foto = (n) => ({ id: 'drive-foto-' + n + '-xxxxx', nombre: n + '.HEIC' })
  mundo.analizar = (id, nombre) => ({ estado: 'error', error: 'Drive no respondió a tiempo.' })
  await pedir('dario', 'POST', '/drive/subir', { fotos: [foto('1'), foto('1')] })
  let l = await listas('dario'); assert.equal(l.length, 1); assert.equal(l[0].error, 'Drive no respondió a tiempo.')
  mundo.analizar = null
  assert.equal((await pedir('dario', 'POST', '/subidas/' + l[0].id + '/reintentar')).estado, 202)
  l = await listas('dario'); assert.equal(l[0].estado, 'lista')
  await pedir('dario', 'POST', '/subidas/guardar', { ids: [l[0].id] })
  assert.deepEqual((await dueno.query("SELECT drive_id FROM banco_fotos WHERE estado = 'guardada' AND drive_id IS NOT NULL")).rows, [{ drive_id: foto('1').id }])
  assert.equal((await pedir('dario', 'POST', '/drive/subir', { fotos: Array.from({ length: 51 }, (_, i) => foto(i)) })).estado, 400)
  assert.match((await pedir('dario', 'POST', '/drive/explorar', { url: 'https://drive.google.com/file/d/abcdefghijklm/view' })).d.error, /un solo archivo/)
  assert.match((await pedir('dario', 'POST', '/drive/explorar', { url: 'http://127.0.0.1/drive/folders/abcdefghijklm' })).d.error, /carpeta de Google Drive/)
})

test('explorarDrive recorre subcarpetas sin repetirlas, cuenta lo que no es foto y sigue si una no abre', async () => {
  const c = (id, nombre) => ({ id, nombre, tipo: 'carpeta' }), o = (id, nombre) => ({ id, nombre, tipo: 'otro' })
  const arbol = { raiz: { nombre: 'Fotos - Google Drive', entradas: [o('1', 'a.JPG'), o('2', 'b.cr2'), c('h1', 'Aulas'), c('h2', 'Privada')] }, h1: { nombre: '', entradas: [o('3', 'c.heic'), c('n1', 'Tarde'), c('raiz', 'bucle')] }, n1: { nombre: '', entradas: [o('4', 'd.webp'), o('5', 'video.mp4')] } }
  const r = await subir.explorarDrive({ id: 'raiz', clave: '' }, async (id) => { if (!arbol[id]) throw new Error('privada'); return arbol[id] })
  assert.deepEqual(r, { nombre: 'Fotos', carpetas: [{ ruta: '', fotos: [{ id: '1', nombre: 'a.JPG' }] }, { ruta: 'Aulas', fotos: [{ id: '3', nombre: 'c.heic' }] }, { ruta: 'Aulas / Tarde', fotos: [{ id: '4', nombre: 'd.webp' }] }], total: 3, otros: 2, recortado: false, sinAbrir: 1 })
  assert.deepEqual(subir.leerEnlaceCarpeta('https://drive.google.com/drive/u/0/folders/abcdefghijkl?resourcekey=0-x&usp=sharing'), { id: 'abcdefghijkl', clave: '0-x' })
  for (const u of ['', 'hola', 'https://drive.google.com.mal.co/drive/folders/abcdefghijkl', 'https://drive.google.com/drive/my-drive']) assert.equal(subir.leerEnlaceCarpeta(u), null)
})

test('cada diseñador cambia solo las suyas; la administración, cualquiera; quitar es ocultar', async () => {
  assert.equal((await pedir('dario', 'POST', '/fotos/IMG-0003/corregir', { descripcion: 'No es mía' })).estado, 403)
  assert.equal((await pedir('dina', 'POST', '/fotos/IMG-0001/quitar')).estado, 403) // una de las de siempre, sin dueño
  assert.equal((await pedir('dina', 'POST', '/fotos/IMG-0003/corregir', { descripcion: 'Patio con niños' })).d.descripcion, 'Patio con niños')
  assert.equal((await pedir('admin', 'POST', '/fotos/IMG-0001/quitar')).d.oculta, true)
  assert.ok(!(await pedir('ana', 'GET', '/galeria')).d.items.some((x) => x.id === 'IMG-0001'))
  assert.ok(!(await pedir('ana', 'GET', '/catalogo')).d.some((x) => x.id === 'IMG-0001')) // tampoco se ofrece en el editor
  assert.equal((await pedir('admin', 'POST', '/fotos/IMG-0001/reponer')).d.oculta, false)
  const q = await dueno.query("SELECT accion, entidad_id FROM auditoria WHERE entidad = 'banco_foto' ORDER BY id")
  assert.deepEqual(q.rows.map((x) => x.accion.split('.')[1] + ' ' + x.entidad_id), ['guardar IMG-0003', 'guardar IMG-0004', 'corregir IMG-0003', 'quitar IMG-0001', 'reponer IMG-0001'])
})

test('una que falla al guardar sigue por revisar; servicio caído se explica; al reiniciar no quedan pegadas', async () => {
  await archivo('dina', 'falla.jpg'); await archivo('dina', 'bien.jpg')
  const l = await listas('dina')
  mundo.caido = true
  const c = await pedir('dina', 'POST', '/subidas/guardar', { ids: l.map((x) => x.id) }); assert.equal(c.estado, 502); assert.match(c.d.error, /no responde/)
  mundo.caido = false
  assert.deepEqual((await pedir('dina', 'POST', '/subidas/guardar', { ids: l.map((x) => x.id) })).d, { guardadas: 1, repetidas: 0, fallidas: 1 })
  const [f] = await subidas('dina'); assert.deepEqual([f.estado, f.error], ['lista', 'No se pudo pasar la foto al banco.'])
  await pedir('dina', 'POST', '/subidas/descartar', { ids: [f.id] })
  const [perdida, deDrive] = [crypto.randomUUID(), crypto.randomUUID()]
  await dueno.query("INSERT INTO banco_fotos (id, usuario_id, usuario_nombre, origen, nombre, drive_id) VALUES ($1, $3, 'dina', 'archivo', 'p.jpg', NULL), ($2, $3, 'dina', 'drive', 'q.jpg', 'drive-pendiente-1')", [perdida, deDrive, ids.dina])
  await subir.recuperarFotos()
  const r = await listas('dina'); assert.deepEqual(r.map((x) => [x.nombre, x.estado]).sort(), [['p.jpg', 'error'], ['q.jpg', 'lista']]); assert.match(r.find((x) => x.nombre === 'p.jpg').error, /Vuelva a subir/)
  assert.equal((await pedir('dina', 'POST', '/subidas/' + perdida + '/reintentar')).estado, 409)
})

test('hasta 50 por revisar; si la cuenta se elimina, las fotos conservan quién las subió', async () => {
  await dueno.query("INSERT INTO banco_fotos (id, usuario_id, usuario_nombre, origen, nombre, estado) SELECT gen_random_uuid(), $1, 'dario', 'archivo', 'r', 'lista' FROM generate_series(1, 50)", [ids.dario])
  assert.match((await archivo('dario', 'una-mas.jpg')).d.error, /máximo es 50/)
  assert.equal((await pedir('admin', 'DELETE', '/../usuarios/' + ids.dina)).estado, 200)
  assert.equal((await pedir('ana', 'GET', '/galeria')).d.items.find((x) => x.id === 'IMG-0003').subidaPor, 'dina')
})
