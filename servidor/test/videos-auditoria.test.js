// Auditoría de los videos y rol «Videos» (sql/077 y 078): el borrador pasa por el auditor pedagógico, se graba la voz y después lo oye el de calidad; sin las dos aprobaciones no se genera.
// El servicio de videos se simula con un servidor HTTP local que guarda si el borrador está bloqueado.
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
const PUERTO_PG = 59471
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ova-pg-vaud-'))
const servidorPg = new EmbeddedPostgres({ databaseDir: dir, user: 'postgres', password: 'duenio', port: PUERTO_PG, persistent: false, initdbFlags: ['--encoding=UTF8', '--locale=C'] })
const CLAVE = 'ClaveSegura123', TOKEN = 'llave-de-edicion'
const GUION = 'https://docs.google.com/document/d/guionT1abcdefghijklmnopq/edit'
const ids = {}, pide = {}, ordenes = []
const lote = { estado: 'en_revision', token: TOKEN, bloqueado: false, falla: 0, voz: null }
let servidor, base, pool, dueno, videos, t, otro, grabaciones = 0, seguir

before(async () => {
  await servidorPg.initialise()
  await servidorPg.start()
  await servidorPg.createDatabase('ova')
  dueno = new pg.Client({ connectionString: `postgres://postgres:duenio@localhost:${PUERTO_PG}/ova` })
  await dueno.connect()
  await dueno.query("CREATE ROLE ova_app LOGIN PASSWORD 'appclave' NOSUPERUSER NOBYPASSRLS")
  const sql = path.join(aqui, '..', 'sql')
  for (const f of fs.readdirSync(sql).filter((x) => /^\d{3}_.*\.sql$/.test(x)).sort()) await dueno.query(fs.readFileSync(path.join(sql, f), 'utf8'))
  for (const f of ['077_auditoria_de_videos.sql', '078_voz_antes_de_calidad.sql']) await dueno.query(fs.readFileSync(path.join(sql, f), 'utf8')) // idempotentes
  videos = http.createServer((req, res) => {
    const partes = []
    req.on('data', (c) => partes.push(c))
    req.on('end', () => {
      const json = (s, o) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)) }
      const m = /^\/revision\/trab-1\/([^/]+)\/(bloquear|aprobar|voz)$/.exec(req.url)
      if (m) {
        ordenes.push(m[2])
        if (lote.falla) return json(lote.falla, { detail: 'Aún se está haciendo un dibujo: espera a que termine para enviarlo' })
        if (m[1] !== TOKEN) return json(404, { detail: 'Este borrador ya no está disponible' })
        if (m[2] === 'voz') { lote.bloqueado = true; lote.voz = { estado: 'grabando', version: 'v' + ++grabaciones, error: null }; return json(202, { ok: true, version: lote.voz.version }) }
        if (m[2] === 'bloquear') lote.bloqueado = JSON.parse(Buffer.concat(partes).toString()).bloqueado
        else lote.estado = 'en_cola'
        return json(200, { ok: true })
      }
      if (req.url === '/salud') return json(200, { ok: true, voces: [] })
      if (req.url === '/lotes/lote-1') return json(200, { id: 'lote-1', plantillas: [{ trabajo: 'trab-1', estado: lote.estado, progreso: 40, revision: lote.estado === 'en_revision' ? { token: lote.token, voz: lote.voz } : undefined }] })
      json(404, { detail: 'No existe' })
    })
  }).listen(0)
  Object.assign(process.env, { DATABASE_URL: `postgres://ova_app:appclave@localhost:${PUERTO_PG}/ova`, JWT_SECRET: crypto.randomBytes(48).toString('hex'), LIMITE_LOGIN: '1000',
    SERVICIO_VIDEOS_URL: 'http://127.0.0.1:' + videos.address().port, SERVICIO_VIDEOS_CLAVE: 'clave-de-prueba' })
  const { crearApp } = await import('../src/app.js')
  const { hashClave } = await import('../src/seguridad.js')
  const { Q } = await import('../src/consultas.js')
  pool = (await import('../src/db.js')).pool
  seguir = (await import('../src/videos/rutas.js')).seguirPedidos
  const clave = await hashClave(CLAVE)
  for (const [n, roles] of [['ana', ['docente']], ['admi', ['admin']], ['dina', ['disenador']], ['vera', ['videos']], ['vico', ['videos']], ['aura', ['auditor_unidades']], ['ajeno', ['auditor_unidades']], ['gala', ['auditor_general']], ['gema', ['auditor_general']], ['coco', ['coordinador']]]) ids[n] = (await pool.query(Q.usuarioCrear, [n, n + '@u.co', clave, roles])).rows[0].id
  servidor = crearApp().listen(0)
  base = 'http://127.0.0.1:' + servidor.address().port
  for (const n of Object.keys(ids)) pide[n] = await entrar(n + '@u.co')
  await dueno.query("INSERT INTO configuracion (clave, valor) VALUES ('videos.activo', '1') ON CONFLICT (clave) DO UPDATE SET valor = '1'")
  for (const c of ['c1', 'sin-enviar']) {
    await dueno.query("INSERT INTO proyectos (propietario_id, id, programa, curso, datos) VALUES ($1, $2, 'P', 'Curso ' || $2::text, '{}')", [ids.ana, c])
    await dueno.query(`INSERT INTO pipeline_recursos (propietario_id, proyecto_id, id, unidad, tema, codigo, formato, titulo, generador, estado, enlace_guion, actualizado_en)
      VALUES ($1, $2, 'r1', 1, 1, 'U1-T1-R6', 'Podcast', 'Podcast', 'Videos', 'PENDIENTE', $3, now()), ($1, $2, 'r2', 1, 1, 'U1-T1-R3', 'Video académico', 'Académico', 'Videos', 'PENDIENTE', $3, now()), ($1, $2, 'r3', 1, 1, 'U1-T1-R1', 'Línea de tiempo', 'Línea', 'H5P', 'PENDIENTE', NULL, now())`, [ids.ana, c, GUION])
  }
  await dueno.query("INSERT INTO curso_diseno (propietario_id, proyecto_id, estado, enviado_por) VALUES ($1, 'c1', 'asignado', $1)", [ids.ana])
  await dueno.query("INSERT INTO curso_disenadores (propietario_id, proyecto_id, disenador_id) VALUES ($1, 'c1', $2)", [ids.ana, ids.dina])
  t = await pedido('r1')
})

after(async () => {
  servidor && servidor.close()
  videos && videos.close()
  dueno && (await dueno.end())
  pool && (await pool.end())
  await servidorPg.stop()
  fs.rmSync(dir, { recursive: true, force: true })
})

async function entrar(correo) {
  const r = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-ova': '1' }, body: JSON.stringify({ correo, clave: CLAVE }) })
  const cookie = (r.headers.get('set-cookie') || '').split(';')[0]
  return async (metodo, ruta, cuerpo) => {
    const x = await fetch(base + '/api' + ruta, { method: metodo, headers: { cookie, 'x-ova': '1', 'content-type': 'application/json' }, body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo) })
    return { estado: x.status, datos: await x.json().catch(() => null) }
  }
}
const pedido = async (recurso, trabajo = 'trab-1', curso = 'c1') => (await dueno.query(`INSERT INTO videos_trabajos (propietario_id, proyecto_id, recurso_id, codigo, titulo, estado, lote_id, trabajo_id, revision_token, pedido_por, consultado_en)
  VALUES ($1, $2, $3, 'U1-T1-R6', 'Podcast', 'en_revision', $4, $5, $6, $7, now()) RETURNING id`, [ids.ana, curso, recurso, trabajo === 'trab-1' ? 'lote-1' : null, trabajo, TOKEN, ids.vera])).rows[0].id
const espera = async (promesa, estado) => { const r = await promesa; assert.equal(r.estado, estado, JSON.stringify(r.datos)); return r.datos }
const dis = (resto = '', id = t) => '/videos/proyectos/c1/trabajos/' + id + resto + (resto.includes('?') ? '&' : '?') + 'propietario=' + ids.ana
const aud = (nivel, resto = '', id = t) => '/videos/auditoria/' + nivel + '/' + id + resto
const generar = (q) => pide[q]('POST', dis('/aprobar'))
const avisos = async (q) => (await espera(pide[q]('GET', '/notificaciones'), 200)).lista.filter((x) => !/^asignado/.test(x.tipo)).map((x) => x.tipo + ':' + x.nivel)
// El servicio termina de grabar y Praxia se entera en su vuelta de cada minuto
const voz = async (estado, error = null) => { Object.assign(lote.voz, { estado, error }); await dueno.query('UPDATE videos_trabajos SET consultado_en = NULL WHERE id = $1', [t]); await seguir() }
const pasos = async () => (await dueno.query("SELECT tipo, nivel FROM curso_eventos WHERE tipo LIKE 'video\\_%' ORDER BY id")).rows.map((x) => x.tipo + ':' + x.nivel)

test('rol «Videos»: ve solos los cursos enviados a diseño que tienen videos y entra sin que se los asignen; nada más de esos cursos', async () => {
  const cursos = await espera(pide.vera('GET', '/videos/cursos'), 200)
  assert.deepEqual(cursos.map((c) => c.proyecto_id), ['c1'], 'el que no se ha enviado a diseño no sale')
  assert.deepEqual([cursos[0].videos.total, cursos[0].videos.borrador, cursos[0].videos.sin], [2, 1, 1])
  await espera(pide.dina('GET', '/videos/cursos'), 403)
  const p = await espera(pide.vera('GET', '/videos/proyectos/c1?propietario=' + ids.ana), 200)
  assert.equal(p.puede, true)
  assert.ok(p.videos.find((v) => v.id === 'r1').trabajo.revisionUrl.endsWith('.' + TOKEN), 'edita el borrador')
  await espera(pide.vera('GET', '/videos/proyectos/sin-enviar?propietario=' + ids.ana), 403)
  assert.notEqual((await pide.vera('GET', '/proyectos/c1/pipeline?propietario=' + ids.ana)).estado, 200, 'los H5P no')
})

test('solo el rol «Videos» y la administración generan: el diseñador del curso lo ve, con el enlace de solo ver', async () => {
  const p = await espera(pide.dina('GET', '/videos/proyectos/c1?propietario=' + ids.ana), 200)
  assert.equal(p.puede, false)
  const url = p.videos.find((v) => v.id === 'r1').trabajo.revisionUrl
  assert.match(url, /trab-1\.ver[0-9a-f]{32}$/)
  assert.ok(!JSON.stringify(p).includes(TOKEN), 'la llave de edición no le llega')
  assert.ok(!JSON.stringify(await espera(pide.coco('GET', '/videos/proyectos/c1?propietario=' + ids.ana), 200)).includes(TOKEN), 'tampoco a coordinación')
  await espera(pide.dina('POST', '/videos/proyectos/c1/generar?propietario=' + ids.ana, { recursos: ['r2'] }), 403)
  for (const r of ['/aprobar', '/cancelar', '/reintentar', '/editables', '/eliminar', '/auditoria/enviar']) await espera(pide.dina('POST', dis(r)), 403)
  await espera(pide.coco('POST', dis('/cancelar')), 403)
  await espera(pide.ana('POST', '/videos/proyectos/c1/generar', { recursos: ['r2'] }), 403)
})

test('sin auditoría no se genera, ni la administración; y sin auditor pedagógico no se puede enviar', async () => {
  for (const q of ['vera', 'admi']) assert.match((await espera(generar(q), 409)).error, /necesita la aprobación/)
  assert.ok(!ordenes.includes('aprobar'))
  assert.match((await espera(pide.vera('POST', dis('/auditoria/enviar')), 409)).error, /no tiene auditor pedagógico/)
  await espera(pide.coco('POST', '/auditoria-unidades/asignar', { propietarioId: ids.ana, proyectoId: 'c1', auditorIds: [ids.aura] }), 200)
})

test('enviar: si el servicio dice que no, aquí no cambia nada; al aceptar, el borrador queda bloqueado y se avisa al pedagógico', async () => {
  lote.falla = 409
  assert.match((await espera(pide.vera('POST', dis('/auditoria/enviar')), 422)).error, /haciendo un dibujo/)
  lote.falla = 0
  assert.equal((await espera(pide.vera('GET', dis('/auditoria')), 200)).estado, null)
  assert.equal((await dueno.query('SELECT count(*)::int n FROM videos_auditoria')).rows[0].n, 0)
  assert.equal((await espera(pide.vera('POST', dis('/auditoria/enviar')), 200)).estado, 'con_auditor')
  assert.equal(lote.bloqueado, true)
  assert.match((await espera(pide.vera('POST', dis('/auditoria/enviar')), 409)).error, /ya está con el auditor pedagógico/)
  assert.deepEqual(await avisos('aura'), ['video_enviado:1'])
  assert.deepEqual(await avisos('gala'), [], 'al de calidad todavía no')
  await espera(generar('vera'), 409)
  const v = (await espera(pide.vera('GET', '/videos/proyectos/c1?propietario=' + ids.ana), 200)).videos.find((x) => x.id === 'r1').trabajo
  assert.deepEqual([v.auditoria.estado, v.auditoria.nivel], ['con_auditor', 1])
})

test('el auditor ve el borrador con el enlace de solo ver; uno de otro curso y el de calidad (sin que le llegue) no', async () => {
  const l = await espera(pide.aura('GET', '/videos/auditoria/1/mias'), 200)
  assert.deepEqual(l.videos.map((x) => [x.id, x.turno, x.mio, x.curso]), [[t, true, true, 'Curso c1']])
  const d = await espera(pide.aura('GET', aud(1)), 200)
  assert.match(d.url, /trab-1\.ver[0-9a-f]{32}$/)
  assert.ok(!JSON.stringify([l, d]).includes(TOKEN))
  assert.equal(d.turno, true)
  assert.deepEqual((await espera(pide.ajeno('GET', '/videos/auditoria/1/mias'), 200)).videos, [])
  await espera(pide.ajeno('GET', aud(1)), 403)
  await espera(pide.gala('GET', aud(2)), 404)
  await espera(pide.gala('GET', aud(1)), 403)
  await espera(pide.vera('GET', '/videos/auditoria/1/mias'), 403)
  for (const r of ['/aprobar', '/corregir']) await espera(pide.vera('POST', aud(1, r)), 403)
})

let nota, general, imagen
const JPG = 'data:image/jpeg;base64,' + Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]).toString('base64')
const captura = (estado = 'nuevo') => ({ id: 'c1', img: imagen, w: 100, h: 50, parte: 'recurso', en: 1, formas: [], comentarios: [{ id: 'k1', n: 1, x: 5, y: 6, texto: 'Mover el título', estado, en: 1, hilo: [] }] })

test('notas por diapositiva, comentario general y capturas: hasta que se envían solo las ve el auditor; se mandan todas juntas con un aviso', async () => {
  assert.match((await espera(pide.aura('POST', aud(1, '/corregir')), 409)).error, /al menos una nota/)
  nota = (await espera(pide.aura('POST', aud(1, '/notas'), { n: 0, i: 2, titulo: 'Etapas', texto: 'La fecha está mal' }), 200)).nota
  general = (await espera(pide.aura('POST', aud(1, '/notas'), { texto: 'Revisar la ortografía' }), 200)).nota
  const sobra = (await espera(pide.aura('POST', aud(1, '/notas'), { texto: 'Esta sobra' }), 200)).nota
  await espera(pide.aura('PATCH', aud(1, '/notas/' + nota.id), { texto: 'La fecha es 1991' }), 200)
  await espera(pide.aura('DELETE', aud(1, '/notas/' + sobra.id)), 200)
  await espera(pide.aura('POST', aud(1, '/notas'), { n: 1, texto: 'sin diapositiva' }), 400)
  await espera(pide.aura('POST', aud(1, '/notas'), { texto: '   ' }), 400)
  imagen = (await espera(pide.aura('POST', aud(1, '/capturas/imagenes'), { src: JPG }), 200)).id
  await espera(pide.aura('PUT', aud(1, '/capturas'), { version: 0, capturas: [captura()] }), 200)
  assert.deepEqual((await espera(pide.vera('GET', dis('/auditoria')), 200)).notas, [], 'quien corrige aún no las ve')
  assert.deepEqual((await espera(pide.vera('GET', dis('/auditoria/capturas?nivel=1')), 200)).capturas, [])
  assert.match((await espera(pide.aura('POST', aud(1, '/aprobar')), 409)).error, /3 correcciones sin enviar/)
  await espera(pide.aura('POST', aud(1, '/corregir')), 200)
  assert.equal(lote.bloqueado, false, 'se desbloquea para corregirlo')
  assert.deepEqual(await avisos('vera'), ['video_correccion:1'])
  assert.deepEqual(await avisos('vico'), [], 'solo a quien lo generó')
  const d = await espera(pide.vera('GET', dis('/auditoria')), 200)
  assert.deepEqual([d.estado, d.notas.map((x) => [x.i, x.texto, x.estado])], ['correccion', [[null, 'Revisar la ortografía', 'pendiente'], [2, 'La fecha es 1991', 'pendiente']]])
  assert.equal((await espera(pide.vera('GET', dis('/auditoria/capturas?nivel=1')), 200)).capturas[0].comentarios[0].estado, 'pendiente')
  await espera(pide.aura('POST', aud(1, '/notas'), { texto: 'tarde' }), 409)
  await espera(pide.aura('PUT', aud(1, '/capturas'), { version: 2, capturas: [captura('pendiente')] }), 409)
  await espera(generar('vera'), 409)
})

test('corregido: hay que marcarlo todo, y vuelve al mismo auditor, que lo da por bueno o lo devuelve con el motivo', async () => {
  assert.match((await espera(pide.vera('POST', dis('/auditoria/enviar')), 409)).error, /Faltan 3/)
  for (const x of [nota, general]) await espera(pide.vera('PATCH', dis('/auditoria/notas/' + x.id), { estado: 'hecho', ...(x === nota ? { respuesta: 'Ya quedó 1991' } : {}) }), 200)
  await espera(pide.vera('PUT', dis('/auditoria/capturas?nivel=1'), { comentarios: [{ id: 'k1', estado: 'hecho', hilo: [] }] }), 200)
  await espera(pide.vera('POST', dis('/auditoria/enviar')), 200)
  assert.equal(lote.bloqueado, true)
  assert.deepEqual(await avisos('aura'), ['video_corregido:1', 'video_enviado:1'])
  assert.match((await espera(pide.aura('POST', aud(1, '/corregir')), 409)).error, /Falta revisar 3/)
  await espera(pide.aura('PATCH', aud(1, '/notas/' + general.id), { estado: 'cerrado' }), 200)
  await espera(pide.aura('PATCH', aud(1, '/notas/' + nota.id), { estado: 'reabierto' }), 400)
  await espera(pide.aura('PATCH', aud(1, '/notas/' + nota.id), { estado: 'reabierto', motivo: 'Sigue saliendo 1919' }), 200)
  const visto = (await espera(pide.vera('GET', dis('/auditoria')), 200)).notas.find((x) => x.id === nota.id)
  assert.deepEqual([visto.estado, visto.hilo.map((h) => h.texto)], ['hecho', ['Ya quedó 1991']], 'el motivo no se ve hasta que lo envía')
  const { version } = await espera(pide.aura('GET', aud(1, '/capturas')), 200)
  await espera(pide.aura('PUT', aud(1, '/capturas'), { version, capturas: [captura('cerrado')] }), 200)
  await espera(pide.aura('POST', aud(1, '/corregir')), 200)
  assert.deepEqual((await espera(pide.vera('GET', dis('/auditoria')), 200)).notas.find((x) => x.id === nota.id).hilo.map((h) => h.texto), ['Ya quedó 1991', 'Sigue saliendo 1919'])
  await espera(pide.vera('PATCH', dis('/auditoria/notas/' + nota.id), { estado: 'hecho' }), 200)
  await espera(pide.vera('POST', dis('/auditoria/enviar')), 200)
})

test('el auditor recibe el guion de ese video, y no el de otro', async () => {
  const suyo = (await dueno.query('SELECT r.enlace_guion AS g FROM videos_trabajos v JOIN pipeline_recursos r ON r.propietario_id = v.propietario_id AND r.proyecto_id = v.proyecto_id AND r.id = v.recurso_id WHERE v.id = $1', [t])).rows[0].g
  await dueno.query("UPDATE pipeline_recursos SET enlace_guion = 'https://docs.google.com/document/d/guionDeOtroVideoabcdefgh/edit' WHERE id <> (SELECT recurso_id FROM videos_trabajos WHERE id = $1)", [t])
  assert.match(suyo, /^https:\/\/docs\.google\.com\/document\/d\//)
  assert.equal((await espera(pide.aura('GET', aud(1)), 200)).guion, suyo)
})
test('al aprobar el pedagógico se graba la voz; a calidad le llega cuando está lista, y con una sola aprobación no se genera', async () => {
  lote.falla = 503
  assert.notEqual((await pide.aura('POST', aud(1, '/aprobar'))).estado, 200)
  assert.equal((await espera(pide.aura('GET', aud(1)), 200)).turno, true, 'si el servicio no puede, no queda aprobado')
  lote.falla = 0
  assert.equal((await espera(pide.aura('POST', aud(1, '/aprobar')), 200)).estado, 'voz')
  await espera(pide.aura('POST', aud(1, '/aprobar')), 409)
  assert.deepEqual([(await avisos('gala')).length, (await espera(pide.gala('GET', '/videos/auditoria/2/mias'), 200)).videos], [0, []], 'sin la voz todavía no le llega')
  await espera(pide.gala('GET', aud(2)), 404)
  assert.match((await espera(pide.vera('POST', dis('/auditoria/enviar')), 409)).error, /grabando la voz/)
  assert.equal((await espera(pide.vera('GET', '/videos/cursos'), 200))[0].videos.marcha, 1)
  await voz('grabando')
  assert.equal((await espera(pide.vera('GET', dis('/auditoria')), 200)).estado, 'voz')
  // No se pudo: lo sabe quien hace el video, que la vuelve a pedir
  await voz('error', 'ElevenLabs no responde')
  assert.equal((await avisos('vera'))[0], 'video_sin_voz:2')
  assert.match((await espera(pide.vera('GET', dis('/auditoria')), 200)).vozError, /no responde/)
  assert.equal((await espera(pide.vera('GET', '/videos/cursos'), 200))[0].videos.correccion, 1)
  await espera(pide.vera('POST', dis('/auditoria/enviar')), 200)
  assert.deepEqual([grabaciones, (await espera(pide.vera('GET', dis('/auditoria')), 200)).vozError], [2, ''])
  const vieja = lote.voz.version
  lote.voz.version = 'v1'
  await voz('lista')
  assert.equal((await espera(pide.vera('GET', dis('/auditoria')), 200)).estado, 'voz', 'la respuesta de otra grabación no cuenta')
  lote.voz.version = vieja
  await voz('lista')
  await voz('lista')
  assert.equal(lote.bloqueado, true)
  await espera(generar('admi'), 409)
  assert.deepEqual([await avisos('gala'), await avisos('gema')], [['video_enviado:2'], ['video_enviado:2']], 'sin nadie asignado, a todos los de calidad')
  assert.ok((await avisos('vera')).includes('video_auditado:1'))
  const [v] = (await espera(pide.gala('GET', '/videos/auditoria/2/mias'), 200)).videos
  assert.deepEqual([v.id, v.mio, v.auditores], [t, false, []])
  assert.equal((await espera(pide.gala('GET', aud(2)), 403)).sinAsignar, true)
  await espera(pide.gala('POST', '/auditoria-unidades/general/asignar', { propietarioId: ids.ana, proyectoId: 'c1', agregar: [ids.gala], quitar: [] }), 200)
  const d = await espera(pide.gala('GET', aud(2)), 200)
  assert.deepEqual([d.turno, d.notas], [true, []], 'no ve las notas del pedagógico')
  assert.equal((await espera(pide.aura('GET', aud(1)), 200)).turno, false, 'el pedagógico lo sigue viendo')
  await espera(pide.gema('POST', aud(2, '/aprobar')), 403)
})

test('si el de calidad pide cambios, corregido vuelve a él y no al pedagógico; con las dos aprobaciones se genera', async () => {
  const x = (await espera(pide.gala('POST', aud(2, '/notas'), { n: 0, i: 0, titulo: 'Portada', texto: 'Falta la tilde' }), 200)).nota
  await espera(pide.gala('POST', aud(2, '/corregir')), 200)
  await espera(pide.vera('PATCH', dis('/auditoria/notas/' + nota.id), { estado: 'pendiente' }), 404) // las del pedagógico ya están cerradas
  await espera(pide.vera('PATCH', dis('/auditoria/notas/' + x.id), { estado: 'hecho' }), 200)
  const llegaron = (await avisos('gala')).length
  assert.deepEqual(await espera(pide.vera('POST', dis('/auditoria/enviar')), 200), { ok: true, estado: 'voz', nivel: 2 })
  const [suyo] = (await espera(pide.gala('GET', '/videos/auditoria/2/mias'), 200)).videos
  assert.deepEqual([suyo.estado, suyo.turno, (await avisos('gala')).length], ['voz', false, llegaron], 'lo sigue viendo, pero no es su turno hasta que esté la voz')
  await espera(pide.gala('POST', aud(2, '/aprobar')), 409)
  await espera(pide.gala('PUT', aud(2, '/capturas'), { version: 0, capturas: [] }), 409)
  await espera(generar('admi'), 409)
  await voz('lista')
  assert.equal((await avisos('gala'))[0], 'video_corregido:2')
  const antes = (await avisos('aura')).length
  await espera(pide.gala('POST', aud(2, '/aprobar')), 200)
  assert.equal((await avisos('aura')).length, antes, 'al pedagógico no le vuelve')
  const v = await espera(pide.vera('GET', dis('/auditoria')), 200)
  assert.deepEqual([v.estado, v.aprobaciones.map((a) => [a.nivel, a.por])], ['aprobado', [[1, 'aura'], [2, 'gala']]])
  await espera(pide.vera('POST', dis('/auditoria/enviar')), 409)
  assert.ok(!ordenes.includes('aprobar'), 'el servicio no recibió la orden hasta ahora')
  await espera(generar('vera'), 200)
  assert.equal(ordenes.pop(), 'aprobar')
  assert.deepEqual((await espera(pide.gala('GET', '/videos/auditoria/2/mias'), 200)).videos, [], 'ya no está en auditoría')
  assert.deepEqual(await pasos(), ['video_a_auditoria:1', 'video_correccion:1', 'video_corregido:1', 'video_correccion:1', 'video_corregido:1', 'video_auditado:1', 'video_correccion:2', 'video_corregido:2', 'video_auditado:2', 'video_aprobado:null'])
})

test('lo aprobado de un borrador no vale para otro, y al eliminar el video se va lo suyo de la auditoría', async () => {
  await dueno.query("UPDATE videos_trabajos SET estado = 'en_revision', revision_token = 'otra-llave' WHERE id = $1", [t])
  await espera(generar('vera'), 409)
  assert.equal((await espera(pide.vera('GET', dis('/auditoria')), 200)).estado, null)
  otro = await pedido('r2', 'trab-2')
  await espera(pide.vera('POST', dis('/auditoria/enviar', otro)), 422) // el servicio no conoce ese borrador
  await dueno.query("UPDATE videos_trabajos SET estado = 'cancelado' WHERE id = $1", [t])
  await dueno.query('UPDATE videos_trabajos SET lote_id = NULL WHERE id = $1', [t])
  await espera(pide.vera('POST', dis('/eliminar')), 200)
  for (const tabla of ['videos_auditoria', 'videos_auditoria_notas', 'auditoria_capturas', 'auditoria_capturas_img']) assert.equal((await dueno.query('SELECT count(*)::int n FROM ' + tabla)).rows[0].n, 0, tabla)
})
