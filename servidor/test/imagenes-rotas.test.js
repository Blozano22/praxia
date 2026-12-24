// Imágenes cuyo enlace ya no abre: se reconocen sin confundir una falla pasajera con una imagen perdida.
import test from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { imagenesDe, imagenesRotas } from '../src/imagenes-rotas.js'

const D = (id) => 'https://drive.google.com/thumbnail?id=' + id + '&sz=w1600', S = (n) => 'https://diepo.sfo3.digitaloceanspaces.com/' + n
const resp = (status, tipo) => new Response('x', { status, headers: { 'content-type': tipo } })

test('imagenesDe: principal, campos anidados y actividad; ni enlaces de lectura ni textos', () => {
  const f = { imagenUrl: D('p'), contenido: { enlace: 'https://www.policia.gov.co/x', pdf: S('syllabus/a.pdf'), componentes: [{ imagen: 'Un mapa', imagen_url: D('a') }, { imagen_url: S('Banco%20Imagenes%20DIEPO/IMG-1.jpg#enfoque=5,5') }] }, actividad: { imagen_url: D('q'), contenido: { datos: [{ imagen_url: D('b') }] } } }
  assert.deepEqual(imagenesDe(f).map((x) => x.ruta), ['IMAGEN_EJEMPLO', 'componentes[0].imagen_url', 'componentes[1].imagen_url', 'actividad:IMAGEN_EJEMPLO', 'actividad:datos[0].imagen_url'])
  assert.deepEqual(imagenesDe({ imagenUrl: null, contenido: null, actividad: null }), [])
})

test('imagenesRotas: página de inicio de sesión, 403 y 404 son rotas; 429, 500 y sin red no; se recuerda y no se pide lo ajeno', async () => {
  const pedidas = []
  const buscar = async (u) => {
    pedidas.push(u)
    if (u === D('sesion')) return resp(200, 'text/html; charset=utf-8')
    if (u === S('no.jpg')) return resp(403, 'application/xml')
    if (u === D('borrada')) return resp(404, 'text/html')
    if (u === D('muchas')) return resp(429, 'text/html')
    if (u === D('caido')) return resp(500, 'text/html')
    if (u === D('sinred')) throw new Error('red')
    return resp(200, 'image/jpeg')
  }
  const urls = [D('sesion'), S('no.jpg') + '#enfoque=1,2', D('borrada'), D('muchas'), D('caido'), D('sinred'), S('si.jpg'), 'https://otro.sitio/x.jpg', 'http://127.0.0.1/x.jpg', '', null]
  assert.deepEqual([...(await imagenesRotas(urls, { buscar }))], [D('sesion'), S('no.jpg') + '#enfoque=1,2', D('borrada')])
  assert.ok(!pedidas.some((u) => /otro\.sitio|127\.0/.test(u)))
  const n = pedidas.length
  assert.equal((await imagenesRotas(urls, { buscar })).size, 3); assert.equal(pedidas.length, n)
  assert.equal((await imagenesRotas([D('sesion')], { buscar: async () => resp(200, 'image/png'), ahora: () => Date.now() + 2 * 60 * 1000 })).size, 0) // si vuelve a abrir, deja de contar
})

// Con base de datos: lo que ve el editor y el informe de todos los cursos.
test('el editor sabe cuáles no abren (solo quien ve el curso) y el informe las lista por curso sin cambiar nada', async (t) => {
  const { default: EmbeddedPostgres } = await import('embedded-postgres'); const { default: pg } = await import('pg')
  const aqui = path.dirname(fileURLToPath(import.meta.url)), PUERTO = 59441, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ova-pg-rotas-'))
  const spg = new EmbeddedPostgres({ databaseDir: dir, user: 'postgres', password: 'duenio', port: PUERTO, persistent: false })
  await spg.initialise(); await spg.start(); await spg.createDatabase('ova')
  const c = new pg.Client({ connectionString: `postgres://postgres:duenio@localhost:${PUERTO}/ova` }); await c.connect()
  const real = globalThis.fetch; let app, db
  t.after(async () => { globalThis.fetch = real; app?.close(); await db?.pool.end(); await c.end(); await spg.stop(); fs.rmSync(dir, { recursive: true, force: true }) })
  await c.query("CREATE ROLE ova_app LOGIN PASSWORD 'appclave' NOSUPERUSER NOBYPASSRLS")
  for (const f of fs.readdirSync(path.join(aqui, '..', 'sql')).filter((x) => x.endsWith('.sql')).sort()) await c.query(fs.readFileSync(path.join(aqui, '..', 'sql', f), 'utf8'))
  Object.assign(process.env, { DATABASE_URL: `postgres://ova_app:appclave@localhost:${PUERTO}/ova`, JWT_SECRET: crypto.randomBytes(48).toString('hex') })
  const { crearApp } = await import('../src/app.js'); db = await import('../src/db.js')
  const { hashClave } = await import('../src/seguridad.js'); const { Q } = await import('../src/consultas.js')
  app = crearApp().listen(0); const base = 'http://127.0.0.1:' + app.address().port + '/api', H = { 'content-type': 'application/json', 'x-ova': '1' }
  const entrar = async (n) => {
    const id = (await db.pool.query(Q.usuarioCrear, [n, n + '@u.co', await hashClave('ClaveSegura123'), ['docente']])).rows[0].id
    const r = await real(base + '/auth/login', { method: 'POST', headers: H, body: JSON.stringify({ correo: n + '@u.co', clave: 'ClaveSegura123' }) })
    return { id, h: { ...H, cookie: (r.headers.get('set-cookie') || '').split(';')[0] } }
  }
  const ana = await entrar('ana'), beto = await entrar('beto')
  assert.equal((await real(base + '/proyectos/curso-a', { method: 'PUT', headers: ana.h, body: JSON.stringify({ id: 'curso-a', programa: 'P', curso: 'Curso A', creado: 1, recursos: [], guiones: [], info: {} }) })).status, 200)
  const poner = (id, codigo, img, contenido) => c.query("INSERT INTO pipeline_recursos (propietario_id, proyecto_id, id, codigo, unidad, estado, plantilla, imagen_url, contenido, actualizado_en) VALUES ($1, 'curso-a', $2, $3, 1, 'POR_REVISAR', 'pre-01-v01', $4, $5, now())", [ana.id, id, codigo, img, JSON.stringify(contenido)])
  await poner('r1', 'U1-T1-R5', null, { componentes: [{ imagen_url: D('mala1') }, { imagen_url: D('mala2') }, { imagen_url: S('bien.jpg') }] })
  await poner('r2', 'U1-PRES', D('mala3'), { items: [{ imagen_url: S('bien.jpg') }] })
  await poner('r3', 'U1-T1-R6', S('bien.jpg'), { t: 'x' })
  const foto = async () => JSON.stringify((await c.query('SELECT to_jsonb(r) f FROM pipeline_recursos r ORDER BY id')).rows), antes = await foto()
  globalThis.fetch = async (u, o) => (/^https:/.test(String(u)) ? resp(200, String(u).includes('mala') ? 'text/html' : 'image/jpeg') : real(u, o))
  const ruta = base + '/proyectos/curso-a/pipeline/recursos/r1/imagenes-rotas'
  const r = await real(ruta, { headers: ana.h }); assert.equal(r.status, 200)
  assert.deepEqual((await r.json()).rotas, [D('mala1'), D('mala2')])
  assert.equal((await real(ruta, { headers: H })).status, 401); assert.ok([403, 404].includes((await real(ruta, { headers: beto.h })).status))
  assert.equal((await real(ruta.replace('/r1/', '/nada/'), { headers: ana.h })).status, 404)
  const previo = 'data:text/javascript,' + encodeURIComponent("globalThis.fetch = async (u) => new Response('x', { status: 200, headers: { 'content-type': String(u).includes('mala') ? 'text/html' : 'image/jpeg' } })")
  const { stdout } = await promisify(execFile)(process.execPath, ['--import', previo, path.join(aqui, '..', 'scripts', 'imagenes-rotas.js')], { env: process.env })
  assert.match(stdout, /- Curso A \[curso-a\]/); assert.match(stdout, /U1-T1-R5 \(POR_REVISAR\): 2 imágenes que no abren/); assert.match(stdout, /U1-PRES \(POR_REVISAR\): solo la imagen principal/)
  assert.match(stdout, /con imágenes que no abren: 1 \(2 imágenes\) · solo la principal: 1/); assert.doesNotMatch(stdout, /U1-T1-R6/)
  assert.equal(await foto(), antes)
})
