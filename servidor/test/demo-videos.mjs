// Demo local de «Videos del curso» (no es prueba automática): Postgres embebido + servicio de videos simulado + Praxia sirviendo el build.
// Uso: node test/demo-videos.mjs → http://127.0.0.1:3093 (admi@u.co / ClaveSegura123, curso «c1» en Matrices y H5P). Ctrl+C para terminar.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import EmbeddedPostgres from 'embedded-postgres'
import pg from 'pg'

const aqui = path.dirname(fileURLToPath(import.meta.url))
const PUERTO_PG = 59461, PUERTO = 3093
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ova-pg-demo-videos-'))
const servidorPg = new EmbeddedPostgres({ databaseDir: dir, user: 'postgres', password: 'duenio', port: PUERTO_PG, persistent: false, initdbFlags: ['--encoding=UTF8', '--locale=C'] })
await servidorPg.initialise(); await servidorPg.start(); await servidorPg.createDatabase('ova')
const dueno = new pg.Client({ connectionString: `postgres://postgres:duenio@localhost:${PUERTO_PG}/ova` })
await dueno.connect()
await dueno.query("CREATE ROLE ova_app LOGIN PASSWORD 'appclave' NOSUPERUSER NOBYPASSRLS")
for (const f of fs.readdirSync(path.join(aqui, '..', 'sql')).filter((x) => /^\d{3}_.*\.sql$/.test(x)).sort()) {
  try { await dueno.query(fs.readFileSync(path.join(aqui, '..', 'sql', f), 'utf8')) } catch (e) { console.log('migración', f, '→', e.message.slice(0, 100)) }
}
// Videos de muestra para la galería (tres clips cortos de colores, hechos con ffmpeg si está instalado). Se sirven con soporte de rangos para que se pueda mover el video.
const clips = fs.mkdtempSync(path.join(os.tmpdir(), 'demo-clips-'))
let hayClips = true
try {
  const { execFileSync } = await import('node:child_process')
  ;[0, 120, 240].forEach((matiz, i) => execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'testsrc2=s=640x360:d=6:r=24', '-f', 'lavfi', '-i', 'sine=frequency=' + (300 + i * 120) + ':duration=6', '-vf', `hue=h=${matiz},format=yuv420p`, '-movflags', '+faststart', '-shortest', path.join(clips, `${i + 1}.mp4`)], { stdio: 'ignore' }))
} catch { hayClips = false; console.log('Sin ffmpeg: la galería se verá con las portadas sin video.') }
// Servicio de videos simulado: cada consulta avanza el estado del lote.
const lotes = new Map()
const enFinal = new Map() // lote → cuántas consultas van con el video ya entregado (para simular el paquete «preparando»)
// Lotes que no avanzan solos, para ver cómo se muestran: g2 con sus editables armándose, g5 con los suyos fallidos (se pueden pedir otra vez), uno esperando
// en la fila y otro ya hecho cuya subida falló y el servicio repite solo
const fijos = {
  'lote-g2': { estado: 'subido', editables_estado: 'preparando', editables: [] },
  'lote-g5': { estado: 'subido', editables_estado: 'error', editables: [], editables_error: 'se cerró un navegador del render' },
  'lote-fila': { estado: 'en_cola', delante: 7, progreso: 0 },
  'lote-sube': { estado: 'error_drive', reintenta_subida: true, progreso: 100, error: 'No se pudo subir a Drive: el servicio no respondió', archivos_drive: [] },
}
const PASOS = ['en_cola', 'procesando', 'procesando', 'en_revision', 'en_revision', 'procesando', 'subido']
const FASE = ['', 'guion', 'dibujos', '', '', 'render', 'drive']
const videos = http.createServer((req, res) => {
  const json = (s, o) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)) }
  const pag = /^\/demo\/([123])\.html$/.exec(req.url) // página de ejemplo: el video y su transcripción, como la que publica el servicio
  if (pag) { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end('<!doctype html><meta charset=utf-8><body style="font-family:sans-serif;margin:0;background:#0b1730;color:#fff;padding:24px"><h2>Video de ejemplo ' + pag[1] + '</h2><video src="/demo/' + pag[1] + '.mp4" controls style="width:100%;max-width:820px;border-radius:12px"></video><h3>Transcripción</h3><p>Aquí va la transcripción del video, párrafo por párrafo, tal como la muestra la página real.</p>') }
  const clip = /^\/demo\/([123])\.mp4$/.exec(req.url)
  if (clip) {
    const f = path.join(clips, clip[1] + '.mp4'); const total = fs.statSync(f).size
    const r = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '')
    const ini = r && r[1] ? +r[1] : 0, fin = r && r[2] ? Math.min(+r[2], total - 1) : total - 1
    res.writeHead(r ? 206 : 200, { 'content-type': 'video/mp4', 'accept-ranges': 'bytes', 'content-length': fin - ini + 1, ...(r ? { 'content-range': `bytes ${ini}-${fin}/${total}` } : {}) })
    return fs.createReadStream(f, { start: ini, end: fin }).pipe(res)
  }
  const partes = []
  req.on('data', (c) => partes.push(c))
  req.on('end', () => {
    const cuerpo = Buffer.concat(partes).toString('latin1')
    if (req.url === '/salud') return json(200, { ok: true, voces: [{ id: 'v1', nombre: 'Marina', genero: 'F' }, { id: 'v2', nombre: 'Cedro', genero: 'M' }] })
    if (req.url.startsWith('/drive/carpeta')) return json(200, { ok: true, carpeta: { id: 'x', nombre: 'Curso demo · Audiovisuales', unidad: null }, cuenta: 'c@x' })
    if (req.url === '/plantillas/revisar') {
      const v = (titulo, formato, codigo, min) => ({ archivo: 'Guion T1.docx', titulo, formato, nivel: 'especializacion', escenas: 12, palabras: 940, preguntas: 0, minutos_estimados: min, objetivo: [5, 6], dentro: min >= 5 && min <= 6, palabras_objetivo: [750, 900], codigo })
      const base = v('Consecuencias sociales de la violencia', 'academico', 'U1-T1-R3 · G-05-C', 5.6)
      return json(200, { ...base, videos: [base, v('Problema aplicado sobre factores estructurales', 'podcast', 'U1-T1-R6 · G-07-A', 7.2), v('Conceptos clave en 3 minutos', 'microlearning', 'U1-T2-R2', 2)] })
    }
    if (req.url === '/lotes/archivos') {
      const id = 'lote-' + crypto.randomUUID().slice(0, 8); lotes.set(id, 0)
      const manual = cuerpo.includes('manual')
      return json(202, { id, plantillas: [{ trabajo: 'trab-' + id, estado: 'en_cola', titulo: manual ? 'Guion suelto de prueba' : undefined, origen: manual ? 'mi-guion.docx' : undefined }] })
    }
    if (req.url.startsWith('/revision/')) { const id = [...lotes.keys()].find((k) => lotes.get(k) >= 3 && lotes.get(k) <= 4); if (id) lotes.set(id, 5); return json(200, { ok: true }) }
    const fijo = /^\/lotes\/(lote-[\w-]+)$/.exec(req.url)
    if (fijo && fijos[fijo[1]]) return json(200, { id: fijo[1], ahora: new Date().toISOString(), plantillas: [{ trabajo: fijo[1].replace('lote', 'trab'), ...fijos[fijo[1]],
      archivos_drive: fijos[fijo[1]].estado === 'subido' ? [{ n: 1, tipo: 'html', nombre: 'Podcast.html', enlace: 'https://drive.google.com/', video_url: 'https://diepo.sfo3.digitaloceanspaces.com/Demo/v.mp4', pagina_url: 'https://diepo.sfo3.digitaloceanspaces.com/Demo/v.html' }] : [] }] })
    const otraVez = /^\/videos\/trab-([\w-]+)\/editables$/.exec(req.url)
    if (otraVez && fijos['lote-' + otraVez[1]]) { Object.assign(fijos['lote-' + otraVez[1]], { editables_estado: 'preparando', editables_error: null }); return json(202, { ok: true }) }
    const m = /^\/lotes\/(lote-[\w-]+)(\/cancelar)?$/.exec(req.url)
    if (m && lotes.has(m[1])) {
      if (m[2]) { lotes.set(m[1], -1); return json(200, { ok: true }) }
      const i = lotes.get(m[1]); if (i >= 0 && i !== 3) lotes.set(m[1], Math.min(i + 1, PASOS.length - 1)); else if (i === 3) lotes.set(m[1], 4)
      const estado = i < 0 ? 'cancelado' : PASOS[i]
      // Con «Incluir editables» el servicio entrega primero el video y arma el paquete después: las primeras consultas con el video ya
      // entregado dicen «preparando» (≈ 15 s a este ritmo); luego, el enlace del paquete.
      const finales = estado === 'subido' ? (enFinal.set(m[1], (enFinal.get(m[1]) || 0) + 1), enFinal.get(m[1])) : 0
      const editables = estado === 'subido' ? (finales <= 3 ? { editables_estado: 'preparando', editables: [] } : { editables_estado: 'subido', editables: [{ n: 1, video: 'Consecuencias sociales de la violencia', url: 'https://diepo.sfo3.digitaloceanspaces.com/Demo/Curso/Videos/Unidad%201/1/Editables/' + m[1] + '-0123456789.zip', mb: 41.5 }] }) : {}
      const ahora = new Date()
      return json(200, { id: m[1], ahora: ahora.toISOString(), plantillas: [{ trabajo: 'trab-' + m[1], estado, progreso: estado === 'procesando' ? 35 + i * 10 : estado === 'subido' ? 100 : 0, paso: FASE[i] || 'render',
        mensaje: estado === 'procesando' ? 'Renderizando escenas' : '', titulo: 'Consecuencias sociales de la violencia', nivel: 'especializacion', formato_video: 'academico', aprobado: false,
        inicio: new Date(ahora - 95000).toISOString(), corre_desde: new Date(ahora - 95000).toISOString(), tiempo_s: estado === 'subido' ? 214 : undefined,
        eventos: [{ t: 4, m: 'Claude escribe los textos' }, { t: 40, m: 'Voz lista' }], avisos: estado === 'subido' ? ['La escena 5 quedó sin foto de apoyo (sin crédito de imágenes).'] : [],
        revision: estado === 'en_revision' ? { token: 'tok' } : undefined, ...editables,
        archivos_drive: estado === 'subido' ? [{ n: 1, tipo: 'html', nombre: 'U1-T1-R6 - Podcast.html', enlace: 'https://drive.google.com/', video_url: 'https://example.com/v.mp4', carpeta: 'Audiovisuales/Unidad 1' }] : [] }] })
    }
    json(404, { detail: 'No existe' })
  })
}).listen(0)
process.env.DATABASE_URL = `postgres://ova_app:appclave@localhost:${PUERTO_PG}/ova`
process.env.JWT_SECRET = crypto.randomBytes(48).toString('hex')
process.env.SERVICIO_VIDEOS_URL = 'http://127.0.0.1:' + videos.address().port
process.env.SERVICIO_VIDEOS_CLAVE = 'demo'
process.env.CARPETA_WEB = path.join(aqui, '..', '..', 'plataforma-react', 'dist')
const { crearApp } = await import('../src/app.js')
const db = await import('../src/db.js')
const { hashClave } = await import('../src/seguridad.js')
const { Q } = await import('../src/consultas.js')
await db.pool.query(Q.usuarioCrear, ['Admi', 'admi@u.co', await hashClave('ClaveSegura123'), ['admin', 'coordinador']])
const yo = (await dueno.query("SELECT id FROM usuarios WHERE correo = 'admi@u.co'")).rows[0].id
await dueno.query("INSERT INTO proyectos (propietario_id, id, programa, curso, datos) VALUES ($1, 'c1', 'Especialización', 'Curso demo', $2)", [yo, JSON.stringify({ id: 'c1', programa: 'Especialización', curso: 'Curso demo', creado: Date.now(), carpetaUrl: 'https://drive.google.com/drive/folders/demo', recursos: [], guiones: [], info: {} })])
// Un diseñador asignado al curso (entra como dise@u.co): ve «Cursos asignados» y no «Dashboard»
await db.pool.query(Q.usuarioCrear, ['Owen', 'dise@u.co', await hashClave('ClaveSegura123'), ['disenador']])
const dis = (await dueno.query("SELECT id FROM usuarios WHERE correo = 'dise@u.co'")).rows[0].id
await dueno.query("INSERT INTO curso_diseno (propietario_id, proyecto_id, estado) VALUES ($1, 'c1', 'asignado')", [yo])
await dueno.query("INSERT INTO curso_disenadores (propietario_id, proyecto_id, disenador_id) VALUES ($1, 'c1', $2)", [yo, dis])
console.log('Diseñador: dise@u.co / ClaveSegura123; dueño del curso:', yo)
await dueno.query("INSERT INTO configuracion (clave, valor) VALUES ('videos.activo', '1') ON CONFLICT (clave) DO UPDATE SET valor = '1'") // interruptor de «Conexión n8n» encendido
const G = 'https://docs.google.com/document/d/guionDemoabcdefghijklmnop/edit'
for (const [id, u, t, cod, formato, gen, tit] of [['r1', 1, 1, 'U1-T1-R1', 'Línea de tiempo', 'H5P', 'Línea de tiempo'], ['r3', 1, 1, 'U1-T1-R3', 'Video académico', 'Videos', 'Consecuencias sociales de la violencia'], ['r6', 1, 1, 'U1-T1-R6', 'Podcast', 'Videos', 'Problema aplicado sobre factores estructurales'], ['r22', 1, 2, 'U1-T2-R2', 'Microlearning', 'Videos', 'Conceptos clave en 3 minutos'], ['r9', 2, 1, 'U2-T1-R9', 'Video académico', 'Videos', 'Sin guion enlazado']]) {
  await dueno.query(`INSERT INTO pipeline_recursos (propietario_id, proyecto_id, id, unidad, tema, codigo, formato, titulo, generador, estado, enlace_guion, actualizado_en) VALUES ($1, 'c1', $2, $3, $4, $5, $6, $7, $8, 'PENDIENTE', $9, now())`, [yo, id, u, t, cod, formato, tit, gen, id === 'r9' ? null : G])
}
// Videos ya generados (galería): unidad 3, con distintas personas, horas y formatos. Los de video llevan un clip de muestra; el microlearning solo el zip de Drive.
const urlClip = (n) => (hayClips ? `http://127.0.0.1:${videos.address().port}/demo/${n}.mp4` : '')
const HORA = (min) => `now() - interval '${min} minutes'`
for (const [id, tema, cod, formato, tit, quien, hace, clip] of [
  ['g1', 1, 'U3-T1-R2', 'Video académico', 'Teorías de la criminalidad', yo, 25, 1],
  ['g2', 1, 'U3-T1-R5', 'Podcast', 'Voces del territorio: seguridad y convivencia', dis, 130, 2],
  ['g3', 2, 'U3-T2-R1', 'Microlearning', 'Prevención situacional en 3 minutos', yo, 60 * 26, 0],
  ['g4', 2, 'U3-T2-R4', 'Video académico', 'Violencia de género: del diagnóstico a la ruta de atención', dis, 60 * 24 * 3, 3],
  ['g5', 3, 'U3-T3-R2', 'Podcast', 'Cuando el barrio conversa', yo, 60 * 24 * 6, 1],
  ['g6', 3, 'U3-T3-R6', 'Video académico', 'Justicia restaurativa', dis, 60 * 24 * 14, 2],
  ['fila', 3, 'U3-T3-R7', 'Podcast', 'Mediación comunitaria', yo, 2, 0],
  ['sube', 3, 'U3-T3-R8', 'Podcast', 'Justicia y comunidad', yo, 12, 0],
]) {
  await dueno.query(`INSERT INTO pipeline_recursos (propietario_id, proyecto_id, id, unidad, tema, codigo, formato, titulo, generador, estado, enlace_guion, actualizado_en) VALUES ($1, 'c1', $2, 3, $3, $4, $5, $6, 'Videos', 'PENDIENTE', $7, now())`, [yo, id, tema, cod, formato, tit, G])
  const url = clip ? urlClip(clip) : ''
  const arch = formato === 'Microlearning' ? [{ tipo: 'zip', nombre: cod + ' - ' + tit + '.zip', enlace: 'https://drive.google.com/file/d/' + id + '/view' }]
    : [{ tipo: 'html', nombre: cod + ' - ' + tit + '.html', enlace: 'https://drive.google.com/file/d/' + id + '/view', ...(url ? { videoUrl: url, paginaUrl: url.replace(/\.mp4$/, '.html') } : {}), carpeta: 'Audiovisuales/Unidad 3' },
      // g1 y g4 se pidieron con «Incluir editables»: el paquete va como una entrada más de los archivos
      ...(id === 'g2' ? [{ tipo: 'editables', estado: 'preparando', editablesUrl: '' }] : id === 'g5' ? [{ tipo: 'editables', estado: 'error', editablesUrl: '', error: 'se cerró un navegador del render' }] : []),
      ...(['g1', 'g4'].includes(id) ? [{ tipo: 'editables', nombre: tit + ' - editables', enlace: '', editablesUrl: 'https://diepo.sfo3.digitaloceanspaces.com/Demo/Curso/Videos/Unidad%203/' + tema + '/Editables/' + id + '-0123456789.zip', mb: 41.5 }] : [])]
  await dueno.query(`INSERT INTO videos_trabajos (propietario_id, proyecto_id, recurso_id, codigo, titulo, estado, lote_id, trabajo_id, archivos, pedido_por, pedido_en, actualizado_en) VALUES ($1, 'c1', $2, $3, $4, $7, 'lote-' || $2, 'trab-' || $2, $5::jsonb, $6, ${HORA(hace + 6)}, ${HORA(hace)})`, [yo, id, cod, tit, JSON.stringify(['fila', 'sube'].includes(id) ? [] : arch), quien, ['fila', 'sube'].includes(id) ? 'en_cola' : 'subido'])
}
crearApp().listen(PUERTO, () => console.log('Demo en http://127.0.0.1:' + PUERTO + ' (admi@u.co / ClaveSegura123)'))
const salir = async () => { try { await db.pool.end(); await dueno.end(); await servidorPg.stop() } finally { fs.rmSync(dir, { recursive: true, force: true }); fs.rmSync(clips, { recursive: true, force: true }); process.exit(0) } }
process.on('SIGINT', salir); process.on('SIGTERM', salir)
