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
let editablesLote = null // null: no se pidieron; 'preparando' | 'subido' | 'error': lo que informa el servicio del paquete de edición
const ED_URL = 'https://diepo.sfo3.digitaloceanspaces.com/P/C/Videos/Unidad%201/1/Editables/x-0123456789.zip'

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
      if (req.url.startsWith('/revision/')) { estadoLote = 'procesando'; return json(200, { ok: true }) }
      if (req.url === '/plantillas/revisar') {
        return json(200, { archivo: 'Guion T1.docx', codigo: 'U1-T1-R3 · G-05-C', videos: [
          { archivo: 'Guion T1.docx', titulo: 'Académico', formato: 'academico', codigo: 'U1-T1-R3 · G-05-C' },
          { archivo: 'Guion T1.docx', titulo: 'Podcast', formato: 'podcast', codigo: 'U1-T1-R6 · G-07-A' }] })
      }
      const lote = () => ({ id: 'lote-abc', referencia: 'x', plantillas: [{ trabajo: 'trab-1', estado: estadoLote, progreso: estadoLote === 'subido' ? 100 : 40, paso: 'render', mensaje: 'Va bien',
        revision: estadoLote === 'en_revision' ? { token: 'tok123', estado: 'pendiente' } : undefined,
        ...(editablesLote ? { editables_estado: editablesLote, editables: editablesLote === 'subido' ? [{ n: 1, video: 'Podcast', url: ED_URL, mb: 41.5 }] : [], editables_error: editablesLote === 'error' ? 'se reinició el servicio' : null } : {}),
        archivos_drive: estadoLote === 'subido' ? [{ n: 1, tipo: 'html', nombre: 'U1-T1-R6 - Podcast.html', enlace: 'https://drive.google.com/file/d/htmlid/view', video_url: 'https://diepo.sfo3.digitaloceanspaces.com/v.mp4', pagina_url: 'https://diepo.sfo3.digitaloceanspaces.com/v.html', carpeta: 'Audiovisuales/Unidad 1', id: 'htmlid' }] : [] }] })
      if (req.url === '/lotes/archivos') return json(202, lote())
      if (req.url === '/lotes/lote-abc') return json(200, lote())
      if (req.url === '/lotes/lote-abc/cancelar') { estadoLote = 'cancelado'; return json(200, { ok: true }) }
      if (req.method === 'DELETE' && req.url === '/lotes/lote-abc?publicado=true') return json(200, { ok: true })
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
  for (const [nombre, correo, roles] of [['Admi', 'admi@u.co', ['admin', 'coordinador']], ['Doce', 'doce@u.co', ['docente']], ['Dise', 'dise@u.co', ['disenador']]]) await pool.query(Q.usuarioCrear, [nombre, correo, await hashClave(CLAVE), roles])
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
  assert.equal(lote.campos.editables, undefined, 'sin pedirlos, no se piden los editables')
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
  assert.deepEqual(t.archivos, [{ tipo: 'html', nombre: 'U1-T1-R6 - Podcast.html', enlace: 'https://drive.google.com/file/d/htmlid/view', videoUrl: 'https://diepo.sfo3.digitaloceanspaces.com/v.mp4', paginaUrl: 'https://diepo.sfo3.digitaloceanspaces.com/v.html', carpeta: 'Audiovisuales/Unidad 1' }])
  // La clave del servicio nunca llega al navegador
  assert.ok(!JSON.stringify(l).includes(CLAVE_VIDEOS))

  // Editables: el servicio entrega primero el video y arma el paquete después. El pedido ya está «subido» (final), pero se le sigue
  // preguntando mientras el paquete esté «preparando»; al estar listo aparece su enlace y se deja de preguntar.
  const consultas = () => pedidos.filter((p) => p.ruta === 'GET /lotes/lote-abc').length
  const fuerza = () => dueno.query("UPDATE videos_trabajos SET consultado_en = now() - interval '1 minute'")
  const trabajo = async () => (await (await admi('GET', '/videos/proyectos/c1')).json()).videos.find((v) => v.id === 'r-pod').trabajo
  // (el servicio deja el video «listo» y el paquete «preparando» en la misma escritura: la primera consulta que ve el video entregado ya trae ambos)
  await dueno.query("UPDATE videos_trabajos SET estado = 'procesando', archivos = '[]'::jsonb")
  editablesLote = 'preparando'
  await fuerza()
  t = await trabajo()
  assert.equal(t.estado, 'subido')
  assert.equal(t.final, true, 'el video ya está entregado')
  assert.deepEqual(t.archivos.map((a) => [a.tipo, a.estado]), [['html', undefined], ['editables', 'preparando']], 'el paquete figura «preparando», sin enlace')
  assert.equal(t.archivos[1].editablesUrl, '')
  await fuerza() // sigue preparándose: se vuelve a preguntar aunque el pedido ya sea final
  const antes = consultas()
  t = await trabajo()
  assert.equal(consultas(), antes + 1, 'mientras prepara, un pedido final se sigue consultando')
  assert.equal(t.archivos[1].estado, 'preparando')
  editablesLote = 'subido'
  await fuerza()
  t = await trabajo()
  assert.deepEqual(t.archivos[1], { tipo: 'editables', estado: 'listo', nombre: 'Podcast', enlace: '', editablesUrl: ED_URL, mb: 41.5, paginaUrl: '' }, 'listo: con su enlace de descarga')
  await fuerza()
  const despues = consultas()
  await trabajo()
  assert.equal(consultas(), despues, 'con el paquete listo el pedido final ya no se consulta más')
  // Si el servicio informa que no pudo prepararlo, queda el motivo y deja de preguntarse
  editablesLote = 'error'
  await dueno.query("UPDATE videos_trabajos SET archivos = jsonb_set(archivos, '{1}', '{\"tipo\":\"editables\",\"estado\":\"preparando\",\"nombre\":\"\",\"enlace\":\"\",\"editablesUrl\":\"\",\"mb\":null}'::jsonb), consultado_en = now() - interval '1 minute'")
  t = await trabajo()
  assert.deepEqual(t.archivos[1], { tipo: 'editables', estado: 'error', nombre: '', enlace: '', editablesUrl: '', mb: null, error: 'se reinició el servicio', paginaUrl: '' })
  editablesLote = null
})

test('opciones de generación: «automática» (o la antigua «aleatoria») no fija voz y el servicio elige según el guion; una voz concreta se conserva', async () => {
  const { opcionesDe } = await import('../src/videos/servicio.js')
  assert.equal(opcionesDe({ voz: 'automatica' }).voz, '')
  assert.equal(opcionesDe({ voz: 'aleatoria' }).voz, '')
  assert.equal(opcionesDe({}).voz, '')
  assert.equal(opcionesDe({ voz: 'kDDJE8DyJPTwV8EYSghu' }).voz, 'kDDJE8DyJPTwV8EYSghu')
  // Formato: WebM por defecto (recomendado); solo MP4 o WebM, lo demás (incluida la antigua «ambos») cae en WebM
  const { formularioLote } = await import('../src/videos/servicio.js')
  assert.equal(opcionesDe({}).formato_video, 'webm')
  assert.equal(opcionesDe({ formato_video: 'mp4' }).formato_video, 'mp4')
  assert.equal(opcionesDe({ formato_video: 'webm' }).formato_video, 'webm')
  assert.equal(opcionesDe({ formato_video: 'ambos' }).formato_video, 'webm')
  const base = { carpeta: 'c', guionUrl: 'g', archivo: 'a.docx', posicion: 0, total: 1, destino: {} }
  assert.equal(formularioLote({ ...base }).get('formato_video'), 'webm')
})

test('consulta al servicio: un pedido recién hecho que figura «en cola» se consulta seguido (casi seguro ya empezó); el resto, cada 8 s', async () => {
  const { consultaCadaMs } = await import('../src/videos/rutas.js')
  const ahora = Date.now(), hace = (s) => new Date(ahora - s * 1000).toISOString()
  assert.equal(consultaCadaMs({ estado: 'en_cola', pedidoEn: hace(3) }, ahora), 1500)
  assert.equal(consultaCadaMs({ estado: 'enviando', pedidoEn: hace(3) }, ahora), 1500)
  assert.equal(consultaCadaMs({ estado: 'en_cola', pedidoEn: hace(300) }, ahora), 8000, 'si lleva rato en cola de verdad, no se le pregunta cada segundo')
  assert.equal(consultaCadaMs({ estado: 'procesando', pedidoEn: hace(3) }, ahora), 8000)
  assert.equal(consultaCadaMs({ estado: 'en_revision', pedidoEn: hace(3) }, ahora), 8000)
})

test('editables: se piden solo si se marcan, y su enlace se entrega solo si es del Space de la DIEPO', async () => {
  const { opcionesDe, formularioLote, estadoDeLote } = await import('../src/videos/servicio.js')
  const { archivosPublicos } = await import('../src/videos/rutas.js')
  assert.equal(opcionesDe({}).editables, false)
  assert.equal(opcionesDe({ editables: true }).editables, true)
  assert.equal(opcionesDe({ editables: 'true' }).editables, false, 'solo el booleano verdadero')
  const base = { carpeta: 'c', guionUrl: 'g', archivo: 'a.docx', posicion: 0, total: 1, destino: {} }
  assert.equal(formularioLote({ ...base, opciones: opcionesDe({ editables: true }) }).get('editables'), 'true')
  assert.equal(formularioLote({ ...base, opciones: opcionesDe({}) }).has('editables'), false)
  const ed = { n: 1, video: 'Riesgo - Podcast', url: 'https://diepo.sfo3.digitaloceanspaces.com/P/C/Videos/Unidad%201/2/Editables/x-0123456789.zip', mb: 41.5 }
  const s = estadoDeLote({ id: 'l1', plantillas: [{ trabajo: 't1', estado: 'subido', archivos_drive: [{ tipo: 'html', nombre: 'a.html', enlace: 'https://drive/x' }], editables: [ed] }] })
  assert.deepEqual(s.archivos.map((a) => a.tipo), ['html', 'editables'], 'el paquete va como una entrada más de los archivos del pedido')
  assert.deepEqual(s.archivos[1], { tipo: 'editables', estado: 'listo', nombre: 'Riesgo - Podcast', enlace: '', editablesUrl: ed.url, mb: 41.5 })
  // Mientras el servicio arma el paquete (después de entregar el video): entrada «preparando», sin enlace; y si falla, «error» con el motivo
  const prep = estadoDeLote({ id: 'l1', plantillas: [{ trabajo: 't1', estado: 'subido', archivos_drive: [], editables: [], editables_estado: 'preparando' }] })
  assert.deepEqual(prep.archivos, [{ tipo: 'editables', estado: 'preparando', nombre: '', enlace: '', editablesUrl: '', mb: null }])
  const fallo = estadoDeLote({ id: 'l1', plantillas: [{ trabajo: 't1', estado: 'subido', archivos_drive: [], editables: [], editables_estado: 'error', editables_error: 'x'.repeat(500) }] })
  assert.equal(fallo.archivos[0].estado, 'error')
  assert.equal(fallo.archivos[0].error.length, 300, 'el motivo se recorta')
  assert.equal(estadoDeLote({ id: 'l1', plantillas: [{ trabajo: 't1', estado: 'subido', archivos_drive: [], editables: [], editables_estado: 'raro' }] }).archivos.length, 0, 'un estado desconocido no muestra nada')
  const { editablesPreparando, anotarDesde } = await import('../src/videos/rutas.js')
  const ahora = Date.now()
  const iso = (msAtras) => new Date(ahora - msAtras).toISOString()
  assert.equal(editablesPreparando({ pedidoEn: iso(60000), archivos: prep.archivos }, ahora), true)
  assert.equal(editablesPreparando({ pedidoEn: iso(60000), archivos: s.archivos }, ahora), false, 'con el paquete listo no hay nada que esperar')
  const horas = (h) => iso(h * 3600 * 1000)
  const recien = anotarDesde(prep.archivos, null, ahora)
  assert.equal(editablesPreparando({ pedidoEn: horas(9), archivos: recien }, ahora), true, 'un video que pasó horas en revisión no da por perdido un paquete que recién empieza')
  assert.equal(editablesPreparando({ pedidoEn: horas(9), archivos: anotarDesde(prep.archivos, [{ tipo: 'editables', estado: 'preparando', desde: horas(4) }], ahora) }, ahora), false, 'a las 3 horas de empezar a prepararse se deja de esperar, aunque se siga consultando')
  assert.equal(editablesPreparando({ pedidoEn: horas(4), archivos: prep.archivos }, ahora), true, 'los guardados sin «desde» se vuelven a consultar')
  assert.equal(editablesPreparando({ pedidoEn: horas(25), archivos: prep.archivos }, ahora), false)
  assert.deepEqual(anotarDesde(s.archivos, prep.archivos, ahora), s.archivos, 'el paquete listo no se toca')
  assert.equal(editablesPreparando({ pedidoEn: iso(60000), archivos: null }, ahora), false)
  assert.equal(estadoDeLote({ id: 'l1', plantillas: [{ trabajo: 't1', estado: 'subido', archivos_drive: [], editables: null }] }).archivos.length, 0, 'sin editables (no se pidieron), nada que mostrar')
  const publico = archivosPublicos([s.archivos[1], { tipo: 'editables', editablesUrl: 'https://evil.example/x.zip' }, { tipo: 'html', nombre: 'a.html' }])
  assert.equal(publico[0].editablesUrl, ed.url)
  assert.equal(publico[1].editablesUrl, '', 'un enlace que no es del Space no se entrega')
  assert.equal('editablesUrl' in publico[2], false, 'los demás archivos quedan como estaban')
})

test('página del video: solo se entrega si es del Space de la DIEPO (o su CDN) por https', async () => {
  const { soloPagina } = await import('../src/videos/rutas.js')
  assert.equal(soloPagina('https://diepo.sfo3.digitaloceanspaces.com/a/b.html'), 'https://diepo.sfo3.digitaloceanspaces.com/a/b.html')
  assert.equal(soloPagina('https://diepo.sfo3.cdn.digitaloceanspaces.com/a.html'), 'https://diepo.sfo3.cdn.digitaloceanspaces.com/a.html')
  for (const mala of ['https://evil.example/p.html', 'http://diepo.sfo3.digitaloceanspaces.com/a.html', 'https://diepo.sfo3.digitaloceanspaces.com.evil.example/a.html', 'javascript:alert(1)', 'data:text/html,x', '', null, undefined]) {
    assert.equal(soloPagina(mala), '', String(mala))
  }
})
test('página de videos: carpeta del curso, voces, historial; sin guiones sueltos ni costo; opciones de generación; aprobar', async () => {
  const admi = await entrar('admi@u.co')
  const yo = (await dueno.query("SELECT id FROM usuarios WHERE correo = 'admi@u.co'")).rows[0].id
  const docx = Buffer.concat([Buffer.from('PK'), Buffer.from([3, 4]), Buffer.from('contenido de prueba')]).toString('base64')

  // El curso trae su nombre, la carpeta, las voces del servicio y el historial de pedidos
  let l = await (await admi('GET', '/videos/proyectos/c1')).json()
  assert.equal(l.carpeta, CARPETA)
  assert.equal(l.curso, '')
  assert.deepEqual(l.voces, [{ id: 'v1', nombre: 'Voz Uno', genero: 'F', muestra: false }])
  // Muestras de voz: una voz sin muestra o con id raro no baja nada
  assert.equal((await admi('GET', '/videos/voces/ABCDEFGHIJKLMNOPQRST/muestra')).status, 404)
  assert.equal((await admi('GET', '/videos/voces/no-valida/muestra')).status, 400)
  assert.ok(Array.isArray(l.pedidos) && l.pedidos.length >= 1)

  assert.equal(l.costoUsd, undefined, 'no se muestra costo')
  // Ya no hay guiones sueltos ni carpeta elegida: solo los guiones del curso en la carpeta del curso
  for (const ruta of ['/videos/proyectos/c1/pedido', '/videos/proyectos/c1/guiones/revisar', '/videos/proyectos/c1/carpeta/revisar']) {
    assert.equal((await admi('POST', ruta, { guiones: [{ nombre: 'a.docx', base64: docx }], nombre: 'a.docx', base64: docx, url: 'https://drive.google.com/drive/folders/otra123456' })).status, 404, ruta)
  }
  // Un video del curso con opciones propias
  await recurso(yo, 'r-op', 'U1-T1-R3', 'Video académico', 'Videos', 1)
  const antes = pedidos.length
  assert.equal((await admi('POST', '/videos/proyectos/c1/generar', { recursos: ['r-op'], formato_video: 'mp4', voz: 'v1', revision: false, editables: true })).status, 202)
  for (let i = 0; i < 60 && !pedidos.slice(antes).some((p) => p.ruta === 'POST /lotes/archivos'); i++) await esperar(50)
  const pedido = pedidos.slice(antes).find((p) => p.ruta === 'POST /lotes/archivos')
  assert.equal(pedido.campos.formato_video, 'mp4'); assert.equal(pedido.campos.voz, 'v1'); assert.equal(pedido.campos.revision, 'false')
  assert.equal(pedido.campos.editables, 'true', 'el interruptor «Incluir editables» llega al servicio')
  assert.equal((await admi('POST', '/videos/proyectos/c1/generar', { recursos: ['r-op'], editables: 'si' })).status, 400, 'editables es verdadero o falso')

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
  const fila = (await dueno.query(`INSERT INTO videos_trabajos (propietario_id, proyecto_id, recurso_id, codigo, titulo, estado, lote_id, trabajo_id, revision_token)
    VALUES ($1, 'c3', 'r-x', 'U1-T1-R6', 'Podcast', 'en_revision', 'lote-abc', 'trab-1', 'tok123') RETURNING id`, [id])).rows[0].id
  for (const [m, ruta, cuerpo] of [['POST', '/videos/proyectos/c3/generar', { recursos: ['r-x'] }], ['POST', '/videos/proyectos/c3/trabajos/' + fila + '/aprobar']]) {
    assert.ok([403, 409].includes((await doce(m, ruta, cuerpo)).status), ruta)
  }
})
test('galería: solo los videos generados, con quién los pidió (nombre) y cuándo; sin datos internos; un docente no la ve', async () => {
  const admi = await entrar('admi@u.co')
  const doce = await entrar('doce@u.co')
  const yo = (await dueno.query("SELECT id FROM usuarios WHERE correo = 'admi@u.co'")).rows[0].id
  const arch = [{ tipo: 'html', nombre: 'U1-T1-R6 - Podcast.html', enlace: 'https://drive.google.com/file/d/g1/view', videoUrl: 'https://diepo.sfo3.digitaloceanspaces.com/g1.mp4', paginaUrl: 'https://diepo.sfo3.digitaloceanspaces.com/g1.html' }]
  const ins = (rec, estado, archivos, token) => dueno.query(`INSERT INTO videos_trabajos (propietario_id, proyecto_id, recurso_id, codigo, titulo, estado, lote_id, trabajo_id, revision_token, archivos, pedido_por)
    VALUES ($1, 'c1', $2, 'U1-T1-R6', 'Podcast listo', $3, 'lote-g', 'trab-g', $4, $5::jsonb, $1)`, [yo, rec, estado, token, JSON.stringify(archivos)])
  await dueno.query("DELETE FROM videos_trabajos WHERE proyecto_id = 'c1'")
  await ins('r-pod', 'subido', arch, 'secreto-token')
  await ins('r-aca', 'subido', [{ tipo: 'html', nombre: 'x.html', enlace: 'javascript:alert(1)', videoUrl: 'http://inseguro/v.mp4', paginaUrl: 'https://evil.example/p.html' }], null)
  await ins('r-op', 'error', arch, null)
  await ins('r-ap', 'en_revision', [], 'otro-token')

  const r = await admi('GET', '/videos/proyectos/c1/galeria')
  assert.equal(r.status, 200)
  const { items } = await r.json()
  assert.equal(items.length, 2, 'solo los generados (ni el error ni el que espera revisión)')
  const pod = items.find((x) => x.enlace.includes('/g1/'))
  assert.equal(pod.pedidoPor, 'Admi', 'quién lo pidió: el nombre, no el correo')
  assert.equal(pod.formato, 'Podcast'); assert.equal(pod.tipo, 'html')
  assert.equal(pod.videoUrl, 'https://diepo.sfo3.digitaloceanspaces.com/g1.mp4')
  assert.equal(pod.paginaUrl, 'https://diepo.sfo3.digitaloceanspaces.com/g1.html', 'la página con el video sale para abrirla')
  assert.ok(pod.pedidoEn && pod.terminadoEn)
  const malo = items.find((x) => x !== pod)
  assert.equal(malo.enlace, '', 'un enlace que no es https no sale'); assert.equal(malo.videoUrl, ''); assert.equal(malo.paginaUrl, '')
  const texto = JSON.stringify(items)
  for (const prohibido of ['secreto-token', 'otro-token', 'trab-g', 'lote-g', 'revisionToken', 'trabajoId', 'loteId', 'admi@u.co', CLAVE_VIDEOS]) assert.ok(!texto.includes(prohibido), prohibido + ' no sale al navegador')
  // Un docente no la ve: ni en un curso ajeno ni en el suyo
  assert.equal((await doce('GET', '/videos/proyectos/c1/galeria?propietario=' + yo)).status, 403, 'curso ajeno')
  assert.equal((await doce('GET', '/videos/proyectos/c3/galeria')).status, 403, 'su propio curso')
  assert.equal((await fetch(base + '/api/videos/proyectos/c1/galeria')).status, 401, 'sin sesión')
})

test('galería general: todos los cursos para administración; el diseñador solo los asignados; el docente no la ve', async () => {
  const admi = await entrar('admi@u.co'), doce = await entrar('doce@u.co'), dise = await entrar('dise@u.co')
  const id = async (c) => (await dueno.query('SELECT id FROM usuarios WHERE correo = $1', [c])).rows[0].id
  const [idAdmi, idDoce, idDise] = [await id('admi@u.co'), await id('doce@u.co'), await id('dise@u.co')]
  for (const [prop, p] of [[idAdmi, 'c1'], [idDoce, 'c3']]) if (!(await dueno.query('SELECT 1 FROM proyectos WHERE propietario_id = $1 AND id = $2', [prop, p])).rowCount) await proyecto(prop, p)
  await dueno.query("DELETE FROM videos_trabajos WHERE proyecto_id IN ('c1', 'c3')")
  const arch = JSON.stringify([{ tipo: 'html', nombre: 'a.html', enlace: 'https://drive.google.com/file/d/g/view', videoUrl: 'https://diepo.sfo3.digitaloceanspaces.com/g.mp4' }])
  for (const [prop, p, rec] of [[idAdmi, 'c1', 'r-1'], [idDoce, 'c3', 'r-2']]) {
    await dueno.query(`INSERT INTO videos_trabajos (propietario_id, proyecto_id, recurso_id, codigo, titulo, estado, archivos, pedido_por) VALUES ($1, $2, $3, 'U1-T1-R1', 'Video ' || $2, 'subido', $4::jsonb, $5)`, [prop, p, rec, arch, idAdmi])
  }
  // Un video regenerado deja dos pedidos «subido» del mismo recurso: en la galería sale solo el más nuevo
  await dueno.query("INSERT INTO videos_trabajos (propietario_id, proyecto_id, recurso_id, codigo, titulo, estado, archivos, pedido_por, actualizado_en) VALUES ($1, 'c1', 'r-1', 'U1-T1-R1', 'Video viejo', 'subido', $2::jsonb, $1, now() - interval '1 day')",[idAdmi, arch])
  const lista = async (quien) => { const r = await quien('GET', '/videos/galeria'); assert.equal(r.status, 200); return (await r.json()).items }
  const todos = await lista(admi)
  assert.equal(todos.length, 2, 'administración ve los de todos los cursos')
  const uno = todos.find((x) => x.proyectoId === 'c3')
  assert.ok(!todos.some((x) => x.titulo === 'Video viejo'), 'el regenerado reemplaza al anterior')
  assert.equal(uno.curso, 'Curso'); assert.equal(uno.programa, 'P'); assert.equal(uno.docente, 'Doce'); assert.equal(uno.pedidoPor, 'Admi')
  assert.equal((await lista(dise)).length, 0, 'un diseñador sin cursos asignados no ve ninguno')
  await dueno.query("INSERT INTO curso_diseno (propietario_id, proyecto_id, estado, disenador_id) VALUES ($1, 'c3', 'asignado', $2) ON CONFLICT (propietario_id, proyecto_id) DO UPDATE SET disenador_id = $2, estado = 'asignado'", [idDoce, idDise])
  await dueno.query("INSERT INTO curso_disenadores (propietario_id, proyecto_id, disenador_id) VALUES ($1, 'c3', $2) ON CONFLICT DO NOTHING", [idDoce, idDise])
  const suyos = await lista(dise)
  assert.deepEqual(suyos.map((x) => x.proyectoId), ['c3'], 'el diseñador ve solo el curso que tiene asignado')
  assert.equal((await doce('GET', '/videos/galeria')).status, 403, 'un docente no la ve')
  assert.equal((await fetch(base + '/api/videos/galeria')).status, 401, 'sin sesión')
  const texto = JSON.stringify(todos)
  for (const prohibido of ['revisionToken', 'trabajoId', 'loteId', 'admi@u.co', CLAVE_VIDEOS]) assert.ok(!texto.includes(prohibido), prohibido + ' no sale al navegador')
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
  await recurso(yo, 'r-otro', 'U1-T1-R9', 'Video académico', 'Videos')
  const antes = pedidos.length
  assert.equal((await admi('POST', '/videos/proyectos/c1/generar', { recursos: ['r-otro'] })).status, 202)
  for (let i = 0; i < 50; i++) { const f = (await dueno.query("SELECT estado FROM videos_trabajos WHERE recurso_id = 'r-otro'")).rows[0]; if (f && f.estado !== 'enviando') break; await esperar(50) }
  const f = (await dueno.query("SELECT estado, error FROM videos_trabajos WHERE recurso_id = 'r-otro'")).rows[0]
  assert.equal(f.estado, 'fallo_envio')
  assert.match(f.error, /no trae el video U1-T1-R9 \(trae: U1-T1-R3, U1-T1-R6\)/)
  assert.ok(!pedidos.slice(antes).some((p) => p.ruta === 'POST /lotes/archivos'), 'no se creó lote')
})

test('videos: el microlearning está en pausa: se ve en la lista con el motivo y no se puede pedir', async () => {
  const admi = await entrar('admi@u.co')
  const yo = (await dueno.query("SELECT id FROM usuarios WHERE correo = 'admi@u.co'")).rows[0].id
  await recurso(yo, 'r-micro', 'U1-T1-R10', 'Video de micro-learning', 'Videos')
  const v = (await (await admi('GET', '/videos/proyectos/c1')).json()).videos
  assert.match(v.find((x) => x.id === 'r-micro').noSePuede, /en pausa/)
  assert.ok(v.filter((x) => x.id !== 'r-micro').every((x) => !/en pausa/.test(x.noSePuede)), 'los demás formatos no cambian')
  const antes = pedidos.length
  const r = await (await admi('POST', '/videos/proyectos/c1/generar', { recursos: ['r-micro'], repetir: true })).json()
  assert.equal(r.pedidos[0].ok, false)
  assert.match(r.pedidos[0].error, /en pausa/)
  assert.equal(pedidos.length, antes, 'no se le pide nada al servicio')
  assert.equal((await dueno.query("SELECT count(*)::int n FROM videos_trabajos WHERE recurso_id = 'r-micro'")).rows[0].n, 0)
})
