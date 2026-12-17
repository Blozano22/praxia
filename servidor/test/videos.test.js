// «Videos del curso»: Praxia pide al servicio de videos DIEPO UN video de un guion (los demás del mismo guion se excluyen), con destino
// Audiovisuales/Unidad N, revisión previa, clave de idempotencia y referencia; luego consulta el lote y guarda estado y enlaces.
// El servicio de videos se simula con un servidor HTTP local.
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
const PUERTO_PG = 59447
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ova-pg-videos-'))
const servidorPg = new EmbeddedPostgres({ databaseDir: dir, user: 'postgres', password: 'duenio', port: PUERTO_PG, persistent: false, initdbFlags: ['--encoding=UTF8', '--locale=C'] })
const CLAVE = 'ClaveSegura123'
const CLAVE_VIDEOS = 'clave-videos-de-prueba'
const CARPETA = 'https://drive.google.com/drive/folders/carpetaCursoVideos1'
const GUION = 'https://docs.google.com/document/d/guionT1abcdefghijklmnopq/edit'

let servidor, base, pool, videos, dueno
const pedidos = [] // lo que recibió el servicio de videos: { ruta, clave, campos }
let estadoLote = 'en_revision'

before(async () => {
  await servidorPg.initialise()
  await servidorPg.start()
  await servidorPg.createDatabase('ova')
  dueno = new pg.Client({ connectionString: `postgres://postgres:duenio@localhost:${PUERTO_PG}/ova` })
  await dueno.connect()
  await dueno.query("CREATE ROLE ova_app LOGIN PASSWORD 'appclave' NOSUPERUSER NOBYPASSRLS")
  for (const f of ['001_esquema.sql', '002_bibliografia.sql', '024_curso_diseno.sql', '025_asignar_diseno.sql', '026_correcciones.sql', '045_curso_disenadores.sql', '048_videos_trabajos.sql']) await dueno.query(fs.readFileSync(path.join(aqui, '..', 'sql', f), 'utf8'))
  await dueno.query(fs.readFileSync(path.join(aqui, '..', 'sql', '048_videos_trabajos.sql'), 'utf8')) // idempotente
  videos = http.createServer((req, res) => {
    const partes = []
    req.on('data', (c) => partes.push(c))
    req.on('end', async () => {
      const cuerpo = Buffer.concat(partes)
      let campos = {}
      if (cuerpo.length && /multipart/.test(req.headers['content-type'] || '')) {
        const fd = await new Request('http://x', { method: 'POST', headers: { 'content-type': req.headers['content-type'] }, body: cuerpo }).formData()
        campos = Object.fromEntries(fd.entries())
      }
      pedidos.push({ ruta: req.method + ' ' + req.url, clave: req.headers['x-api-key'], campos, texto: /json/.test(req.headers['content-type'] || '') ? cuerpo.toString() : '' })
      const json = (s, o) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)) }
      if (req.headers['x-api-key'] !== CLAVE_VIDEOS) return json(401, { detail: 'Falta la cabecera X-API-Key o no es válida' })
      if (req.url === '/salud') return json(200, { ok: true, voces: [{ id: 'v1', nombre: 'Voz Uno', genero: 'F' }] })
      if (req.url.startsWith('/drive/carpeta')) return json(200, { ok: true, carpeta: { id: 'x', nombre: 'Carpeta de prueba', unidad: null }, cuenta: 'c@x' })
      if (req.url.startsWith('/revision/')) { estadoLote = 'procesando'; return json(200, { ok: true }) }
      if (req.url === '/lotes/archivos' && /manual/.test(campos.referencia || '')) {
        return json(202, { id: 'lote-man', ahora: new Date().toISOString(), plantillas: [
          { url: 'Archivo: suelto.docx', trabajo: 'trab-man', estado: 'en_cola', titulo: 'Guion suelto', origen: 'suelto.docx', inicio: new Date().toISOString(), eventos: [{ t: 3, m: 'Leyendo el guion' }], avisos: [] },
          { url: 'Archivo: roto.docx', trabajo: null, estado: 'rechazada', error: 'No pude leer el guion: sin momentos' }] })
      }
      if (req.url === '/plantillas/revisar') {
        return json(200, { archivo: 'Guion T1.docx', codigo: 'U1-T1-R3 · G-05-C', videos: [
          { archivo: 'Guion T1.docx', titulo: 'Académico', formato: 'academico', codigo: 'U1-T1-R3 · G-05-C' },
          { archivo: 'Guion T1.docx', titulo: 'Podcast', formato: 'podcast', codigo: 'U1-T1-R6 · G-07-A' }] })
      }
      const lote = () => ({ id: 'lote-abc', referencia: 'x', plantillas: [{ trabajo: 'trab-1', estado: estadoLote, progreso: estadoLote === 'subido' ? 100 : 40, paso: 'render', mensaje: 'Va bien',
        revision: estadoLote === 'en_revision' ? { token: 'tok123', estado: 'pendiente' } : undefined,
        archivos_drive: estadoLote === 'subido' ? [{ n: 1, tipo: 'html', nombre: 'U1-T1-R6 - Podcast.html', enlace: 'https://drive.google.com/file/d/htmlid/view', video_url: 'https://diepo.sfo3.digitaloceanspaces.com/v.mp4', carpeta: 'Audiovisuales/Unidad 1', id: 'htmlid' }] : [] }] })
      if (req.url === '/lotes/archivos') return json(202, lote())
      if (req.url === '/lotes/lote-abc') return json(200, lote())
      if (req.url === '/lotes/lote-abc/cancelar') { estadoLote = 'cancelado'; return json(200, { ok: true }) }
      json(404, { detail: 'No existe' })
    })
  }).listen(0)
  process.env.DATABASE_URL = `postgres://ova_app:appclave@localhost:${PUERTO_PG}/ova`
  process.env.JWT_SECRET = crypto.randomBytes(48).toString('hex')
  process.env.SERVICIO_VIDEOS_URL = 'http://127.0.0.1:' + videos.address().port
  process.env.SERVICIO_VIDEOS_CLAVE = CLAVE_VIDEOS
  const { crearApp } = await import('../src/app.js')
  const db = await import('../src/db.js')
  const { hashClave } = await import('../src/seguridad.js')
  const { Q } = await import('../src/consultas.js')
  pool = db.pool
  for (const [nombre, correo, roles] of [['Admi', 'admi@u.co', ['admin', 'coordinador']], ['Doce', 'doce@u.co', ['docente']]]) await pool.query(Q.usuarioCrear, [nombre, correo, await hashClave(CLAVE), roles])
  servidor = crearApp().listen(0)
  base = 'http://127.0.0.1:' + servidor.address().port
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
  const h = { cookie, 'x-ova': '1', 'content-type': 'application/json' }
  return (metodo, ruta, cuerpo) => fetch(base + '/api' + ruta, { method: metodo, headers: h, body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo) })
}
const esperar = (ms) => new Promise((r) => setTimeout(r, ms))
const proyecto = (prop, id) => dueno.query("INSERT INTO proyectos (propietario_id, id, programa, curso, datos) VALUES ($1, $2, 'P', 'Curso', $3)", [prop, id, JSON.stringify({ id, carpetaUrl: CARPETA })])
async function recurso(propietario, id, codigo, formato, generador, tema = 1) {
  await dueno.query(`INSERT INTO pipeline_recursos (propietario_id, proyecto_id, id, unidad, tema, codigo, formato, titulo, generador, estado, enlace_guion, actualizado_en)
    VALUES ($1, 'c1', $2, 1, $3, $4, $5, $6, $7, 'PENDIENTE', $8, now())`, [propietario, id, tema, codigo, formato, formato + ' ' + codigo, generador, GUION])
}

test('videos: apagada por defecto (no se listan ni se piden); el administrador la enciende en «Conexión n8n»', async () => {
  const admi = await entrar('admi@u.co')
  const yo = (await dueno.query("SELECT id FROM usuarios WHERE correo = 'admi@u.co'")).rows[0].id
  await proyecto(yo, 'c1')
  await recurso(yo, 'r-pod', 'U1-T1-R6', 'Podcast', 'Videos')
  let l = await (await admi('GET', '/videos/proyectos/c1')).json()
  assert.equal(l.activo, false)
  assert.deepEqual(l.videos, [])
  assert.equal((await admi('POST', '/videos/proyectos/c1/generar', { recursos: ['r-pod'] })).status, 409)
  assert.equal((await (await admi('GET', '/config/n8n')).json()).videos_activo, false)
  assert.equal((await admi('PUT', '/config/n8n', { videos_activo: true })).status, 200)
  assert.equal((await (await admi('GET', '/config/n8n')).json()).videos_activo, true)
  l = await (await admi('GET', '/videos/proyectos/c1')).json()
  assert.equal(l.activo, true)
  assert.deepEqual(l.videos.map((v) => v.id), ['r-pod'])
})

test('videos: lista solo los videos, pide UNO del guion con destino, revisión, idempotencia y referencia, y guarda estado y enlaces', async () => {
  const admi = await entrar('admi@u.co')
  const yo = (await dueno.query("SELECT id FROM usuarios WHERE correo = 'admi@u.co'")).rows[0].id
  await recurso(yo, 'r-h5p', 'U1-T1-R1', 'Línea de tiempo', 'H5P')
  await recurso(yo, 'r-aca', 'U1-T1-R3', 'Video académico', 'Videos')
  await recurso(yo, 'r-bienv', 'U1-VI', 'Video', 'Videos', null) // bienvenida de la asignatura: no la genera el servicio de videos

  let l = await (await admi('GET', '/videos/proyectos/c1')).json()
  assert.equal(l.configurado, true)
  assert.deepEqual(l.videos.map((v) => v.id).sort(), ['r-aca', 'r-pod'], 'ni el recurso H5P ni la bienvenida de unidad (U1-VI) se listan')
  assert.equal(l.videos.find((v) => v.id === 'r-pod').trabajo, null)

  const r = await admi('POST', '/videos/proyectos/c1/generar', { recursos: ['r-pod', 'r-h5p'] })
  assert.equal(r.status, 202)
  const { pedidos: res } = await r.json()
  assert.deepEqual(res, [{ recursoId: 'r-pod', ok: true }, { recursoId: 'r-h5p', ok: false, error: 'No es un video de este curso.' }])
  for (let i = 0; i < 50 && !pedidos.some((p) => p.ruta === 'POST /lotes/archivos'); i++) await esperar(50)
  const lote = pedidos.find((p) => p.ruta === 'POST /lotes/archivos')
  assert.ok(lote, 'se creó el lote')
  assert.equal(lote.clave, CLAVE_VIDEOS)
  assert.equal(lote.campos.carpeta, CARPETA)
  assert.equal(lote.campos.enlaces, GUION)
  assert.equal(lote.campos.revision, 'true')
  assert.deepEqual(JSON.parse(lote.campos.excluir), { 'Guion T1.docx': [0] }, 'el académico (posición 0) se excluye: solo el podcast')
  assert.deepEqual(JSON.parse(lote.campos.destino), { 'Guion T1.docx': { 1: { unidad: 1, tema: 1, recurso: 6 } } })
  assert.match(lote.campos.clave_idempotencia, /^praxia-[0-9a-f-]{36}$/)
  assert.deepEqual(JSON.parse(lote.campos.referencia), { praxia: 'c1', recurso: 'r-pod', codigo: 'U1-T1-R6' })
  await esperar(100)

  // En revisión: el enlace de la página de revisión del servicio
  l = await (await admi('GET', '/videos/proyectos/c1')).json()
  let t = l.videos.find((v) => v.id === 'r-pod').trabajo
  assert.equal(t.estado, 'en_revision')
  assert.equal(t.revisionUrl, process.env.SERVICIO_VIDEOS_URL + '/revisar?r=trab-1.tok123')
  // No se puede pedir otra vez mientras está en curso
  assert.equal((await (await admi('POST', '/videos/proyectos/c1/generar', { recursos: ['r-pod'] })).json()).pedidos[0].ok, false)

  // Terminado: se guardan los enlaces (Drive + video en Spaces). La consulta al servicio se espacia ~8 s: se fuerza la fecha.
  estadoLote = 'subido'
  await dueno.query("UPDATE videos_trabajos SET consultado_en = now() - interval '1 minute'")
  l = await (await admi('GET', '/videos/proyectos/c1')).json()
  t = l.videos.find((v) => v.id === 'r-pod').trabajo
  assert.equal(t.estado, 'subido')
  assert.equal(t.final, true)
  assert.equal(t.revisionUrl, '')
  assert.deepEqual(t.archivos, [{ tipo: 'html', nombre: 'U1-T1-R6 - Podcast.html', enlace: 'https://drive.google.com/file/d/htmlid/view', videoUrl: 'https://diepo.sfo3.digitaloceanspaces.com/v.mp4', carpeta: 'Audiovisuales/Unidad 1' }])
  // La clave del servicio nunca llega al navegador
  assert.ok(!JSON.stringify(l).includes(CLAVE_VIDEOS))
})

test('página de videos: carpeta, voces, historial con detalle; guiones sueltos; opciones de generación; aprobar', async () => {
  const admi = await entrar('admi@u.co')
  const yo = (await dueno.query("SELECT id FROM usuarios WHERE correo = 'admi@u.co'")).rows[0].id
  const docx = Buffer.concat([Buffer.from('PK'), Buffer.from([3, 4]), Buffer.from('contenido de prueba')]).toString('base64')

  // El curso trae su nombre, la carpeta, las voces del servicio y el historial de pedidos
  let l = await (await admi('GET', '/videos/proyectos/c1')).json()
  assert.equal(l.carpeta, CARPETA)
  assert.equal(l.curso, '')
  assert.deepEqual(l.voces, [{ id: 'v1', nombre: 'Voz Uno', genero: 'F' }])
  assert.ok(Array.isArray(l.pedidos) && l.pedidos.length >= 1)

  // Guion suelto: se lee con el servicio (archivo .docx o enlace); lo que no es .docx se rechaza antes de molestarlo
  let r = await admi('POST', '/videos/proyectos/c1/guiones/revisar', { nombre: 'suelto.docx', base64: docx })
  assert.equal(r.status, 200)
  assert.equal((await r.json()).archivo, 'Guion T1.docx')
  const revisado = pedidos.filter((p) => p.ruta === 'POST /plantillas/revisar').pop()
  assert.equal(revisado.campos.archivo.name, 'suelto.docx')
  r = await admi('POST', '/videos/proyectos/c1/guiones/revisar', { nombre: 'x.docx', base64: Buffer.from('no es un zip').toString('base64') })
  assert.equal(r.status, 422)
  assert.equal((await admi('POST', '/videos/proyectos/c1/guiones/revisar', { nombre: 'x.docx' })).status, 400, 'ni archivo ni enlace')
  assert.equal((await admi('POST', '/videos/proyectos/c1/carpeta/revisar', { url: 'https://drive.google.com/drive/folders/otra123456' })).status, 200)

  // Pedido de guiones sueltos con las opciones de la página
  r = await admi('POST', '/videos/proyectos/c1/pedido', { guiones: [{ nombre: 'suelto.docx', base64: docx }, { nombre: 'roto.docx', base64: docx }], formato_video: 'webm', voz: 'v1', revision: false, excluir: { 'Guion T1.docx': [0] } })
  assert.equal(r.status, 202)
  const lote = pedidos.filter((p) => p.ruta === 'POST /lotes/archivos').pop()
  assert.equal(lote.campos.carpeta, CARPETA, 'sin carpeta propia usa la del curso')
  assert.equal(lote.campos.formato_video, 'webm'); assert.equal(lote.campos.voz, 'v1'); assert.equal(lote.campos.revision, 'false')
  assert.deepEqual(JSON.parse(lote.campos.excluir), { 'Guion T1.docx': [0] })
  assert.deepEqual(JSON.parse(lote.campos.referencia), { praxia: 'c1', manual: true })
  assert.match(lote.campos.clave_idempotencia, /^praxia-manual-/)
  const filas = (await dueno.query("SELECT recurso_id, estado, error, trabajo_id FROM videos_trabajos WHERE recurso_id LIKE 'manual-%' ORDER BY estado")).rows
  assert.equal(filas.length, 2)
  assert.ok(filas.some((f) => f.estado === 'en_cola' && f.trabajo_id === 'trab-man'))
  assert.ok(filas.some((f) => f.estado === 'rechazada' && /sin momentos/.test(f.error)))
  l = await (await admi('GET', '/videos/proyectos/c1')).json()
  const suelto = l.pedidos.find((p) => p.trabajoId === undefined && p.manual && p.estado === 'en_cola')
  assert.ok(suelto, 'el guion suelto sale en el historial')
  assert.equal(suelto.manual, true)
  assert.equal(l.videos.some((v) => String(v.id).startsWith('manual-')), false, 'no se mezcla con los videos del curso')
  assert.equal((await admi('POST', '/videos/proyectos/c1/pedido', { guiones: [{ url: GUION }], carpeta: '' })).status, 202)

  // Un video del curso con opciones propias
  await recurso(yo, 'r-op', 'U1-T1-R3', 'Video académico', 'Videos', 1)
  const antes = pedidos.length
  assert.equal((await admi('POST', '/videos/proyectos/c1/generar', { recursos: ['r-op'], formato_video: 'ambos', voz: 'v1', revision: false })).status, 202)
  for (let i = 0; i < 60 && !pedidos.slice(antes).some((p) => p.ruta === 'POST /lotes/archivos'); i++) await esperar(50)
  const pedido = pedidos.slice(antes).find((p) => p.ruta === 'POST /lotes/archivos')
  assert.equal(pedido.campos.formato_video, 'ambos'); assert.equal(pedido.campos.voz, 'v1'); assert.equal(pedido.campos.revision, 'false')

  // Aprobar desde Praxia: solo si el video espera aprobación; el token del servicio no sale al navegador
  const fila = (await dueno.query(`INSERT INTO videos_trabajos (propietario_id, proyecto_id, recurso_id, codigo, titulo, estado, lote_id, trabajo_id, revision_token)
    VALUES ($1, 'c1', 'r-ap', 'U1-T1-R6', 'Podcast', 'en_revision', 'lote-abc', 'trab-1', 'tok123') RETURNING id`, [yo])).rows[0].id
  const rev = await admi('POST', '/videos/proyectos/c1/trabajos/' + fila + '/aprobar')
  assert.equal(rev.status, 200)
  const ap = pedidos.filter((p) => p.ruta === 'POST /revision/trab-1/tok123/aprobar').pop()
  assert.ok(ap, 'se aprobó en el servicio')
  assert.deepEqual(JSON.parse(ap.texto), { ediciones: [] })
  assert.equal((await admi('POST', '/videos/proyectos/c1/trabajos/' + fila + '/aprobar')).status, 409, 'ya no espera aprobación')
  assert.ok(!JSON.stringify(await (await admi('GET', '/videos/proyectos/c1')).json()).includes(CLAVE_VIDEOS), 'la clave del servicio no sale al navegador')
})

test('página de videos: quien no es administrador ni diseñador asignado no pide ni aprueba', async () => {
  const doce = await entrar('doce@u.co')
  const id = (await dueno.query("SELECT id FROM usuarios WHERE correo = 'doce@u.co'")).rows[0].id
  await proyecto(id, 'c3')
  const docx = Buffer.from('PK\x03\x04x').toString('base64')
  for (const [m, ruta, cuerpo] of [['POST', '/videos/proyectos/c3/pedido', { guiones: [{ nombre: 'a.docx', base64: docx }] }], ['POST', '/videos/proyectos/c3/guiones/revisar', { nombre: 'a.docx', base64: docx }],
    ['POST', '/videos/proyectos/c3/carpeta/revisar', { url: 'https://drive.google.com/drive/folders/otra123456' }]]) {
    assert.ok([403, 409].includes((await doce(m, ruta, cuerpo)).status), ruta)
  }
})

test('videos: sin permiso de escritura (docente dueño no admin) no se pide nada', async () => {
  const doce = await entrar('doce@u.co')
  await proyecto((await dueno.query("SELECT id FROM usuarios WHERE correo = 'doce@u.co'")).rows[0].id, 'c2')
  const r = await doce('POST', '/videos/proyectos/c2/generar', { recursos: ['x'] })
  assert.ok([403, 409].includes(r.status))
})

test('videos: código del guion que no trae el video → el pedido queda en «fallo_envio» con el motivo', async () => {
  const admi = await entrar('admi@u.co')
  const yo = (await dueno.query("SELECT id FROM usuarios WHERE correo = 'admi@u.co'")).rows[0].id
  await recurso(yo, 'r-otro', 'U1-T1-R9', 'Microlearning', 'Videos')
  const antes = pedidos.length
  assert.equal((await admi('POST', '/videos/proyectos/c1/generar', { recursos: ['r-otro'] })).status, 202)
  for (let i = 0; i < 50; i++) { const f = (await dueno.query("SELECT estado FROM videos_trabajos WHERE recurso_id = 'r-otro'")).rows[0]; if (f && f.estado !== 'enviando') break; await esperar(50) }
  const f = (await dueno.query("SELECT estado, error FROM videos_trabajos WHERE recurso_id = 'r-otro'")).rows[0]
  assert.equal(f.estado, 'fallo_envio')
  assert.match(f.error, /no trae el video U1-T1-R9 \(trae: U1-T1-R3, U1-T1-R6\)/)
  assert.ok(!pedidos.slice(antes).some((p) => p.ruta === 'POST /lotes/archivos'), 'no se creó lote')
})
