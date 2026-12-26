// Videos ya hechos → carpeta del curso en el S3: elige bien, guarda las direcciones que devuelve el servicio, no pisa lo que cambió mientras tanto y se puede volver atrás.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import EmbeddedPostgres from 'embedded-postgres'
import pg from 'pg'

const aqui = path.dirname(fileURLToPath(import.meta.url))
const PUERTO = 59439
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ova-pg-videos-s3-'))
const servidorPg = new EmbeddedPostgres({ databaseDir: dir, user: 'postgres', password: 'duenio', port: PUERTO, persistent: false })
const DUENO = '11111111-1111-4111-8111-111111111111'
const B = 'https://diepo.sfo3.digitaloceanspaces.com/'
const RAIZ = 'Cursos/Doctorado-en-Seguridad-y-Convivencia/Seminario-de-Investigacion-II'
const V = B + 'Sin%20programa/Seminario/Videos/Unidad%201/2/'
let c, mod, servicio, url
let respuesta = null // (pedido) => [estado, cuerpo] | null
const pedidos = []
const id = (n) => '22222222-2222-4222-8222-' + String(n).padStart(12, '0')
const video = (n, extra = {}) => ({ tipo: 'html', nombre: 'v', enlace: 'https://drive.google.com/file/d/d' + n + '/view', videoUrl: V + n + '.mp4', paginaUrl: V + n + '.html', carpeta: 'x', ...extra })
const poner = (n, recurso, codigo, archivos, estado = 'subido', hace = '1 hour') => c.query(`INSERT INTO videos_trabajos (id, propietario_id, proyecto_id, recurso_id, codigo, estado, archivos, pedido_en, actualizado_en)
  VALUES ($1, $2, 'cA', $3, $4, $5, $6, now() - $7::interval, now() - $7::interval)`, [id(n), DUENO, recurso, codigo, estado, JSON.stringify(archivos), hace])
const leer = async (n) => (await c.query('SELECT archivos, actualizado_en::text AS fecha FROM videos_trabajos WHERE id = $1', [id(n)])).rows[0]

before(async () => {
  await servidorPg.initialise(); await servidorPg.start(); await servidorPg.createDatabase('ova')
  url = `postgres://postgres:duenio@localhost:${PUERTO}/ova`
  c = new pg.Client({ connectionString: url }); await c.connect()
  await c.query("CREATE ROLE ova_app LOGIN PASSWORD 'appclave' NOSUPERUSER NOBYPASSRLS")
  for (const f of fs.readdirSync(path.join(aqui, '..', 'sql')).filter((x) => x.endsWith('.sql')).sort()) await c.query(fs.readFileSync(path.join(aqui, '..', 'sql', f), 'utf8'))
  servicio = http.createServer((q, r) => { let t = ''; q.on('data', (d) => { t += d }); q.on('end', () => {
    const p = JSON.parse(t); pedidos.push({ ruta: q.url, clave: q.headers['x-api-key'], ...p })
    const [n, x] = (respuesta && respuesta(p)) || [200, { estado: p.simular ? 'pendiente' : 'ordenado', video_url: B + p.carpeta_s3 + '/Videos/v.mp4', video_webm_url: null, pagina_url: B + p.carpeta_s3 + '/Videos/v.html', editables_url: p.editables_url ? B + p.carpeta_s3 + '/Editables/e.zip' : null, drive: 'actualizada', mb: 12 }]
    r.writeHead(n, { 'content-type': 'application/json' }); r.end(JSON.stringify(x))
  }) })
  await new Promise((ok) => servicio.listen(0, '127.0.0.1', ok))
  Object.assign(process.env, { DATABASE_URL: url, JWT_SECRET: 'x'.repeat(64) })
  mod = await import('../src/orden-videos.js')
  await c.query("INSERT INTO usuarios (id, nombre, correo, clave_hash) VALUES ($1, 'Ana', 'ana@u.co', 'x')", [DUENO])
  await c.query("INSERT INTO proyectos (propietario_id, id, programa, curso, datos) VALUES ($1, 'cA', 'Sin programa', $2, $3)", [DUENO, '7. Syllabus - Seminario Investigacion II', JSON.stringify({ id: 'cA' })])
  await poner(1, 'r1', 'U1-T2-R3', [video(1), { tipo: 'editables', estado: 'listo', enlace: '', editablesUrl: V + '1.zip' }, { tipo: 'resumen', avisos: [] }])
  await poner(2, 'r2', 'U1-T2-R4', [video(2, { paginaUrl: '' })]) // de antes de que existiera la página
  await poner(3, 'r3', 'U1-T2-R5', [video(3), { tipo: 'editables', estado: 'preparando', enlace: '', editablesUrl: '' }])
  await poner(4, 'r4', 'U1-T2-R6', [video(4)], 'subido', '2 hours'); await poner(5, 'r4', 'U1-T2-R6', [], 'procesando') // se está regenerando
  await poner(6, 'r5', 'U1-T2-R7', [video(6, { videoUrl: B + 'Videos/piloto.mp4', paginaUrl: '' })]) // carpeta que no se toca
  await poner(7, 'r6', 'U1-T2-R8', [video(7, { videoUrl: B + RAIZ + '/Unidad-1/Tema-2/Videos/a.mp4', paginaUrl: B + RAIZ + '/Unidad-1/Tema-2/Videos/a.html' })])
})
after(async () => { servicio?.close(); await c?.end(); await servidorPg.stop(); fs.rmSync(dir, { recursive: true, force: true }) })

const correr = (...a) => new Promise((ok) => {
  const p = spawn(process.execPath, ['scripts/ordenar-s3.js', ...a], { cwd: path.join(aqui, '..'), env: { ...process.env, SERVICIO_VIDEOS_URL: 'http://127.0.0.1:' + servicio.address().port, SERVICIO_VIDEOS_CLAVE: 'kv', SERVICIO_PLANTILLAS_CLAVE: 'k' } })
  let t = ''; p.stdout.on('data', (d) => { t += d }); p.stderr.on('data', (d) => { t += d }); p.on('close', (codigo) => ok({ codigo, t }))
})

test('el informe pide solo los que tocan, con su carpeta y destino, y no cambia nada', async () => {
  const antes = JSON.stringify([await leer(1), await leer(2)])
  const r = await correr('--videos', '--curso', 'cA')
  assert.equal(r.codigo, 0, r.t)
  assert.deepEqual(pedidos.map((p) => [p.ruta, p.clave, p.simular, p.carpeta_s3, p.destino.recurso]), [['/publicados/ordenar', 'kv', true, RAIZ + '/Unidad-1/Tema-2', 3], ['/publicados/ordenar', 'kv', true, RAIZ + '/Unidad-1/Tema-2', 4]])
  assert.deepEqual([pedidos[0].pagina_url, pedidos[0].editables_url, pedidos[0].enlace_drive], [V + '1.html', V + '1.zip', 'https://drive.google.com/file/d/d1/view'])
  assert.deepEqual([pedidos[1].pagina_url, pedidos[1].video_url, pedidos[1].editables_url], [null, V + '2.mp4', null])
  assert.match(r.t, /por pasar: 2/); assert.match(r.t, /U1-T2-R5.*todavía se están preparando/); assert.match(r.t, /U1-T2-R7.*no se toca/)
  assert.equal(JSON.stringify([await leer(1), await leer(2)]), antes)
})

test('aplicar guarda las direcciones nuevas sin mover la fecha, repetir no pide nada y se vuelve atrás con el respaldo', async () => {
  const antes = [await leer(1), await leer(2)]
  const r = await correr('--videos', '--aplicar'), respaldo = (/Respaldo: (.*)/.exec(r.t) || [])[1]?.trim()
  try {
    assert.equal(r.codigo, 0, r.t)
    const n = [await leer(1), await leer(2)], K = B + RAIZ + '/Unidad-1/Tema-2/'
    assert.deepEqual(n[0].archivos, [{ ...antes[0].archivos[0], videoUrl: K + 'Videos/v.mp4', paginaUrl: K + 'Videos/v.html' }, { ...antes[0].archivos[1], editablesUrl: K + 'Editables/e.zip' }, antes[0].archivos[2]])
    assert.equal(n[1].archivos[0].paginaUrl, K + 'Videos/v.html') // ahora sí tiene página
    assert.deepEqual(n.map((x) => x.fecha), antes.map((x) => x.fecha))
    const k = pedidos.length; await correr('--videos', '--aplicar'); assert.equal(pedidos.length, k)
    assert.match((await correr('--deshacer', respaldo)).t, /2 videos/)
    assert.deepEqual([await leer(1), await leer(2)], antes)
  } finally { if (respaldo) fs.rmSync(respaldo, { force: true }) }
})

test('--bibliografia pide también los que ya están en su carpeta, con su guion, y guarda la página nueva', async () => {
  const G = 'https://docs.google.com/document/d/g/edit'
  await c.query(`INSERT INTO pipeline_recursos (propietario_id, proyecto_id, id, codigo, formato, titulo, estado, enlace_guion, actualizado_en)
    SELECT $1, 'cA', x.id, x.codigo, 'Podcast', 't', 'POR_REVISAR', $2, now() FROM (VALUES ('r1', 'U1-T2-R3'), ('r6', 'U1-T2-R8 · G-07')) x(id, codigo)`, [DUENO, G])
  const antes = [await leer(1), await leer(7)], K = B + RAIZ + '/Unidad-1/Tema-2/'
  const caso = { 3: { referencias: 0, estado: 'sin_bibliografia' }, 8: { referencias: 4, estado: 'pendiente', video_url: K + 'Videos/a.mp4', pagina_url: K + 'Videos/b.html', editables_url: null, drive: 'actualizada' } }
  respuesta = (p) => [200, { ...caso[p.destino.recurso], ...(!p.simular && p.destino.recurso === 8 ? { estado: p.pagina_url.endsWith('b.html') ? 'ya_estaba' : 'ordenado' } : {}) }]
  let k = pedidos.length, r = await correr('--bibliografia')
  assert.equal(r.codigo, 0, r.t)
  assert.deepEqual(pedidos.slice(k).map((p) => [p.ruta, p.simular, p.guion_url, p.codigo, p.pagina_url]), [['/publicados/bibliografia', true, G, 'U1-T2-R3', V + '1.html'], ['/publicados/bibliografia', true, G, 'U1-T2-R8', K + 'Videos/a.html']])
  assert.match(r.t, /por agregar: 1/); assert.match(r.t, /sin referencias en su guion: 1/); assert.match(r.t, /U1-T2-R8.*4 referencias/); assert.match(r.t, /U1-T2-R4.*no tiene guion/)
  assert.deepEqual([await leer(1), await leer(7)], antes)
  r = await correr('--bibliografia', '--aplicar')
  const respaldo = (/Respaldo: (.*)/.exec(r.t) || [])[1]?.trim()
  try {
    assert.match(r.t, /agregada: 1/)
    const n = await leer(7)
    assert.deepEqual([n.archivos[0].paginaUrl, n.archivos[0].videoUrl, n.archivos[0].enlace, n.fecha], [K + 'Videos/b.html', K + 'Videos/a.mp4', antes[1].archivos[0].enlace, antes[1].fecha])
    assert.deepEqual(await leer(1), antes[0])
    r = await correr('--bibliografia', '--aplicar'); assert.match(r.t, /agregada: 0/); assert.match(r.t, /ya la tenían: 1/)
    assert.match((await correr('--deshacer', respaldo)).t, /1 videos/); assert.deepEqual(await leer(7), antes[1])
  } finally { respuesta = null; if (respaldo) fs.rmSync(respaldo, { force: true }) }
})

test('si cambió mientras tanto no se pisa; una respuesta rara o un 409 dejan todo igual; sin la función en el servicio lo dice', async () => {
  const consulta = (t, v) => c.query(t, v), clave = [DUENO, 'cA'], K = B + RAIZ + '/Unidad-1/Tema-2/Videos/'
  const bien = { video_url: K + 'v.mp4', pagina_url: K + 'v.html', editables_url: B + RAIZ + '/Unidad-1/Tema-2/Editables/e.zip' }
  const ver = async (pedir) => (await mod.ordenarVideos({ consulta, clave, rutaCurso: RAIZ, pedir })).filter((x) => ['U1-T2-R3', 'U1-T2-R4'].includes(x.codigo)).map((x) => x.estado)
  const antes = JSON.stringify([await leer(1), await leer(2)])
  assert.deepEqual(await ver(async () => ({ ...bien, pagina_url: B + 'otra/v.html' })), ['error', 'error'])
  assert.deepEqual(await ver(async () => ({ ...bien, video_url: null })), ['error', 'error'])
  assert.equal(JSON.stringify([await leer(1), await leer(2)]), antes)
  assert.deepEqual(await ver(async (p) => { if (p.destino.recurso === 3) await c.query("UPDATE videos_trabajos SET archivos = '[]' WHERE id = $1", [id(1)]); else throw new Error('409'); return bien }), ['cambio', 'error'])
  assert.deepEqual((await leer(1)).archivos, [])
  respuesta = () => [404, { detail: 'Not Found' }]
  const r = await correr('--videos'); assert.equal(r.codigo, 1); assert.match(r.t, /todavía no tiene esta función/)
})
