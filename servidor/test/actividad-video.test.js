// La actividad de un video en el editor de recursos (src/pipeline/actividad-video.js): la fila de la matriz es del video, pero aquí se genera, se revisa y se publica SU ACTIVIDAD.
// n8n y el servicio de plantillas se simulan con servidores HTTP locales; los resultados llegan por avisos firmados, como en producción.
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
const PUERTO_PG = 59451
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ova-pg-actvideo-'))
const servidorPg = new EmbeddedPostgres({ databaseDir: dir, user: 'postgres', password: 'duenio', port: PUERTO_PG, persistent: false })
const CLAVE = 'ClaveSegura123'
const SECRETO = 'secreto-de-prueba-0123456789abcdef0123456789'
const CARPETA = 'https://drive.google.com/drive/folders/carpetaVideos1'
const S3 = 'https://s3.prueba.co/'
const MIGRACIONES = ['001_esquema.sql', '002_bibliografia.sql', '005_asignacion_variantes.sql', '007_pipeline_plantilla.sql', '008_pipeline_contenido.sql', '009_pipeline_contenido_editado.sql', '010_pipeline_aprobacion.sql', '011_plantilla_archivo.sql', '012_banco_iconos.sql', '013_asignacion_por_unidad.sql', '014_tipo_bibliografia.sql', '015_imagen_consumo_recurso.sql', '017_partes_recurso.sql', '018_estado_previo.sql', '019_actividad_tipos.sql', '020_alerta_actividad.sql', '021_matriz_actualizada.sql', '024_curso_diseno.sql', '025_asignar_diseno.sql', '026_correcciones.sql', '027_cola_regenerar.sql', '028_cola_partes.sql', '029_permiso_h5p.sql', '030_plantilla_reemplazada.sql', '031_disenador_sin_categorias.sql', '035_plantilla_pendiente.sql', '036_plantillas_rendimiento.sql', '037_entregable.sql', '039_regenerando_partes.sql', '040_formato_archivo.sql', '041_imagenes_publicadas.sql', '042_entregable_formato_archivo.sql', '045_curso_disenadores.sql', '045_plantilla_borradores.sql', '046_imagen_editada.sql', '046_plantilla_versiones.sql', '052_voz_indicacion.sql', '053_borrador_recurso.sql', '054_actividad_cambiada.sql', '055_actividad_separada.sql', '058_resultados.sql', '059_plantilla_versiones_permisos.sql', '060_carpetas_s3.sql', '061_html_s3.sql']
const sql = (f) => fs.readFileSync(path.join(aqui, '..', 'sql', f), 'utf8')

let servidor, base, pool, n8n, servicio, ana, pedir, mod
let n8nEstado = 200
const ordenes = [] // lo que recibió n8n: { url, ...cuerpo }
const piezas = [] // lo que recibió el servicio de plantillas

const servir = async (fn) => { const s = http.createServer((q, r) => { let c = ''; q.on('data', (d) => { c += d }); q.on('end', () => fn(q, r, c ? JSON.parse(c) : {})) }); await new Promise((r) => s.listen(0, '127.0.0.1', r)); return s }
const url = (s) => 'http://127.0.0.1:' + s.address().port
const comoDueno = async (texto) => { const d = new pg.Client({ connectionString: `postgres://postgres:duenio@localhost:${PUERTO_PG}/ova` }); await d.connect(); try { await d.query(texto) } finally { await d.end() } }

before(async () => {
  await servidorPg.initialise(); await servidorPg.start(); await servidorPg.createDatabase('ova')
  await comoDueno("CREATE ROLE ova_app LOGIN PASSWORD 'appclave' NOSUPERUSER NOBYPASSRLS")
  for (const f of MIGRACIONES) await comoDueno(sql(f))
  n8n = await servir((q, r, b) => { ordenes.push({ url: q.url, ...b }); r.writeHead(n8nEstado, { 'content-type': 'application/json' }); r.end('{"ok":true}') })
  servicio = await servir((q, r, b) => {
    piezas.push({ url: q.url, ...b })
    if (q.url === '/moodle' && b.guardar) { r.writeHead(200, { 'content-type': 'application/json' }); return r.end(JSON.stringify({ ok: true, url: S3 + b.guardar.ruta + '/' + b.guardar.nombre + '.html' })) }
    if (q.url === '/h5p') { r.writeHead(200, { 'content-type': 'application/zip' }); return r.end('PK-paquete') }
    r.writeHead(q.url === '/html' || q.url === '/moodle' ? 200 : 404, { 'content-type': 'text/html' }); r.end('<p>pieza</p>')
  })
  Object.assign(process.env, { DATABASE_URL: `postgres://ova_app:appclave@localhost:${PUERTO_PG}/ova`, JWT_SECRET: crypto.randomBytes(48).toString('hex'), N8N_EVENTOS_SECRETO: SECRETO, PRUEBAS_PLANTILLAS: '0', LIMITE_LANZAR_PIPELINE: '500',
    N8N_H5P_URL: url(n8n) + '/webhook/h5p', N8N_PUBLICAR_URL: url(n8n) + '/webhook/publicar', N8N_MATRICES_URL: url(n8n) + '/webhook/matrices', SERVICIO_PLANTILLAS_URL: url(servicio), SERVICIO_PLANTILLAS_CLAVE: 'clave-del-servicio' })
  const { crearApp } = await import('../src/app.js')
  const { hashClave } = await import('../src/seguridad.js')
  const { Q } = await import('../src/consultas.js')
  mod = await import('../src/pipeline/actividad-video.js')
  pool = (await import('../src/db.js')).pool
  ana = (await pool.query(Q.usuarioCrear, ['Ana', 'ana@u.co', await hashClave(CLAVE), ['docente', 'admin']])).rows[0].id
  servidor = crearApp().listen(0)
  base = 'http://127.0.0.1:' + servidor.address().port
  const r = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-ova': '1' }, body: JSON.stringify({ correo: 'ana@u.co', clave: CLAVE }) })
  const h = { cookie: (r.headers.get('set-cookie') || '').split(';')[0], 'x-ova': '1', 'content-type': 'application/json' }
  pedir = (metodo, ruta, cuerpo) => fetch(base + '/api/proyectos/' + ruta, { method: metodo, headers: h, body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo) })
})
after(async () => { for (const s of [servidor, n8n, servicio]) s && s.close(); pool && (await pool.end()); await servidorPg.stop(); fs.rmSync(dir, { recursive: true, force: true }) })

// ---- el curso y los avisos de n8n
let reloj = Date.now() - 200 * 1000, aviso = 0
const avisar = async (id, cuerpo) => { // cada aviso es un segundo más nuevo que el anterior
  reloj += 1000; aviso++
  const c = JSON.stringify({ evento_id: 'aviso-' + aviso + '-prueba', proyecto_id: id, trabajo_id: trabajos[id], etapa: 'h5p', ejecucion_id: 'ej-' + id, secuencia: 1, fecha_evento: new Date(Math.max(reloj, Date.now())).toISOString(), ...cuerpo })
  const fecha = String(Math.floor(Date.now() / 1000))
  const r = await fetch(base + '/api/n8n/eventos', { method: 'POST', headers: { 'content-type': 'application/json', 'x-praxia-fecha': fecha, 'x-praxia-firma': crypto.createHmac('sha256', SECRETO).update(fecha + '.' + c).digest('hex') }, body: c })
  assert.equal(r.status, 200, await r.text())
}
const trabajos = {}
const fila = (n, formato, generador, mas = {}) => ({ id: 'G-' + n, codigo: 'U2-T1-R' + n, tema: 1, formato, titulo: 'Recurso ' + n, generador, estado: 'PENDIENTE', con_actividad: true, ...mas })
const FILAS = [
  fila(1, 'Infografía interactiva', 'H5P', { plantilla: 'g-11-tec-v01' }),
  // el «Estado», las observaciones y el enlace de una fila de video los escribe el equipo en la hoja: hablan del video
  fila(3, 'Video académico', 'Videos', { titulo: 'Planeación del Estado', estado: 'GENERADO', observaciones: 'Video en Drive', enlace_recurso: 'https://drive.google.com/file/d/videoDeLaHoja/view' }),
  fila(6, 'Podcast educativo', 'Videos', { con_actividad: false }),
  fila(7, 'Microlearning', 'Videos', { estado: 'EN_PROCESO' })
]
const matriz = (id, resultado = 'creada', filas = FILAS) => avisar(id, { evento: 'matrices_fin', etapa: 'matrices', ejecucion_id: 'mat-' + aviso, resultados: [{ unidad: 2, resultado, matriz: { id: 'M' + id, url: 'https://docs.google.com/spreadsheets/d/m1abcdefgh/edit', nombre: 'M' }, filas }] })
async function crearCurso(id, filas) {
  assert.equal((await pedir('PUT', id, { id, programa: 'Programa', curso: 'Curso ' + id, creado: Date.now(), carpetaUrl: CARPETA, recursos: [], guiones: [], info: {} })).status, 200)
  trabajos[id] = crypto.randomUUID()
  await pool.query("INSERT INTO pipeline_origen (trabajo_id, propietario_id, proyecto_id, carpeta_raiz, etapa, creado) VALUES ($1, $2, $3, $4, 'h5p', now() - interval '1 hour')", [trabajos[id], ana, id, CARPETA])
  await pool.query("INSERT INTO asignacion_variantes (propietario_id, proyecto_id, codigo, unidad, categoria, formacion, plantilla, estado) VALUES ($1, $2, 'U2-T1-A3', 2, 'E-03', 'profesional', 'act-e-03-tec-c-v1', 'asignada') ON CONFLICT DO NOTHING", [ana, id])
  await matriz(id, 'creada', filas)
}
const lista = async (id) => (await (await pedir('GET', id + '/pipeline')).json())
const ver = async (id, codigo) => (await lista(id)).recursos.find((x) => x.codigo === codigo)
// los avisos de una corrida llevan el trabajo de la orden que la pidió
const inicio = (id, a_generar, omitidas = []) => (trabajos[id] = (ordenes.filter((o) => o.proyecto_id === id && /h5p$/.test(o.url)).at(-1) || {}).trabajo_id || trabajos[id]) && avisar(id, { evento: 'h5p_inicio', plan: { a_generar: a_generar.map((c) => ({ id: c, codigo: c })), omitidas: omitidas.map(([c, motivo]) => ({ id: c, codigo: c, motivo })) } })
const fin = (id) => avisar(id, { evento: 'h5p_fin', resumen: {} })
const recurso = (id, codigo, cuerpo) => avisar(id, { evento: 'h5p_recurso', unidad: 2, id: codigo, codigo, ...cuerpo })
// Lo que manda n8n al terminar la actividad de un video: la plantilla de la fila es la de la actividad y el contenido del recurso va vacío.
const actividad = (titulo, mas = {}) => ({ plantilla: 'act-e-03-tec-c-v1', contenido: { titulo, indicacion: 'Lea y responda', casos: [{ imagen_url: S3 + 'caso1.jpg' }] }, ...mas })
const lista_ = (id, codigo, titulo, mas = {}) => recurso(id, codigo, { estado: 'POR_REVISAR', plantilla: 'act-e-03-tec-c-v1', contenido: {}, actividad: actividad(titulo), partes_regeneradas: ['actividad'], consumo: { costo_estimado_usd: 0.02 }, ...mas })
const hasta = async (fn) => { for (let i = 0; i < 80; i++) { const v = await fn(); if (v) return v; await new Promise((r) => setTimeout(r, 50)) } throw new Error('no llegó') }
const enCola = async (id) => (await pool.query('SELECT codigo, partes FROM regenerar_cola WHERE proyecto_id = $1 ORDER BY codigo', [id])).rows
const generar = async (id, cuerpo) => { const r = await pedir('POST', id + '/pipeline/h5p', cuerpo); return { codigo: r.status, ...(await r.json()) } }

test('la lista del curso: el video con actividad sale como «actividad de un video», pendiente aunque la hoja diga otra cosa, con el estado de su video', async () => {
  await crearCurso('c-lista')
  const g = await lista('c-lista') // todavía sin la tabla de videos (migración 048 pendiente)
  const v = g.recursos.find((x) => x.codigo === 'U2-T1-R3')
  assert.equal(v.actividadVideo, true); assert.equal(v.estado, 'PENDIENTE'); assert.equal(v.observaciones, null); assert.equal(v.enlaceRecurso, null)
  assert.equal(v.conContenido, false); assert.deepEqual(v.video, { estado: 'sin', progreso: null, en: null })
  assert.equal(v.actividadAsignada, 'act-e-03-tec-c-v1'); assert.equal(v.titulo, 'Planeación del Estado')
  assert.equal(g.recursos.find((x) => x.codigo === 'U2-T1-R6').actividadVideo, undefined) // ese video no lleva actividad
  assert.equal(g.recursos.find((x) => x.codigo === 'U2-T1-R1').actividadVideo, undefined)
  const micro = g.recursos.find((x) => x.codigo === 'U2-T1-R7')
  assert.equal(micro.estado, 'PENDIENTE'); assert.equal(micro.video.pausa, true) // el video está en pausa; su actividad se puede generar

  await comoDueno(sql('048_videos_trabajos.sql'))
  const pedido = (estado, progreso, hace) => pool.query("INSERT INTO videos_trabajos (propietario_id, proyecto_id, recurso_id, codigo, estado, progreso, pedido_en) VALUES ($1, 'c-lista', 'U2-T1-R3', 'U2-T1-R3', $2, $3, now() - $4::interval)", [ana, estado, progreso, hace])
  await pedido('error', null, '2 hours'); await pedido('procesando', 40, '1 minute')
  const x = await ver('c-lista', 'U2-T1-R3')
  assert.equal(x.video.estado, 'procesando'); assert.equal(x.video.progreso, 40); assert.ok(x.video.en)
  assert.equal(x.estado, 'PENDIENTE') // el estado del video no es el de la actividad
})

test('una fila guardada antes de este cambio (con el estado de la hoja) también sale pendiente y sin la observación del video', async () => {
  await crearCurso('c-vieja')
  await pool.query("UPDATE pipeline_recursos SET estado = 'EN_PROCESO', observaciones = 'GENERANDO', enlace_recurso = 'https://drive.google.com/file/d/x/view' WHERE proyecto_id = 'c-vieja' AND codigo = 'U2-T1-R3'")
  const v = await ver('c-vieja', 'U2-T1-R3')
  assert.equal(v.estado, 'PENDIENTE'); assert.equal(v.observaciones, null); assert.equal(v.enlaceRecurso, null)
  assert.equal((await generar('c-vieja', { regenerar: ['U2-T1-R3'] })).codigo, 202)
})

test('generar la actividad de un video: la orden pide solo la actividad con su plantilla; vuelve por revisar y el editor abre solo ella', async () => {
  await crearCurso('c-uno'); ordenes.length = 0
  assert.equal((await generar('c-uno', { regenerar: ['U2-T1-R6'] })).codigo, 409) // ese video no lleva actividad
  assert.equal((await pedir('GET', 'c-uno/pipeline/recursos/U2-T1-R3/contenido')).status, 404)
  assert.equal((await generar('c-uno', { regenerar: ['U2-T1-R3'] })).codigo, 202)
  assert.deepEqual(ordenes.at(-1).regenerar, [{ codigo: 'U2-T1-R3', partes: ['actividad'], solo_actividad: true, actividad_plantilla: 'act-e-03-tec-c-v1',
    actual: { contenido: {}, actividad: null, bibliografia: null, imagen_url: null, imagen_url_actividad: null } }])
  let v = await ver('c-uno', 'U2-T1-R3')
  assert.equal(v.estado, 'EN_PROCESO'); assert.deepEqual(v.regenerandoPartes, ['actividad'])
  assert.equal((await generar('c-uno', { regenerar: ['U2-T1-R3'] })).codigo, 409) // ya se está generando

  await inicio('c-uno', ['U2-T1-R3'])
  await recurso('c-uno', 'U2-T1-R3', { estado: 'EN_PROCESO', plantilla: 'act-e-03-tec-c-v1' })
  assert.equal((await ver('c-uno', 'U2-T1-R3')).estado, 'EN_PROCESO')
  await lista_('c-uno', 'U2-T1-R3', 'Primera'); await fin('c-uno')
  v = await ver('c-uno', 'U2-T1-R3')
  assert.equal(v.estado, 'POR_REVISAR'); assert.equal(v.conContenido, true); assert.equal(v.plantilla, null); assert.equal(v.actividadPlantilla, 'act-e-03-tec-c-v1')
  assert.doesNotMatch(v.observaciones || '', /Regenerado/) // es la primera vez
  const c = await (await pedir('GET', 'c-uno/pipeline/recursos/U2-T1-R3/contenido')).json()
  assert.equal(c.actividadVideo, true); assert.equal(c.contenido, null); assert.equal(c.plantilla, null); assert.equal(c.enlaceRecurso, null); assert.equal(c.actividad.contenido.titulo, 'Primera')

  // volver a generarla manda la vigente; pedir «las imágenes» sin decir cuáles no se acepta (se buscarían en un recurso que no existe)
  assert.equal((await generar('c-uno', { regenerar: [{ codigo: 'U2-T1-R3', partes: ['imagenes'] }] })).codigo, 400)
  assert.equal((await generar('c-uno', { regenerar: [{ codigo: 'U2-T1-R3', partes: ['imagenes'], imagenes: ['actividad:casos[9].imagen_url'] }] })).codigo, 400)
  assert.equal((await generar('c-uno', { regenerar: [{ codigo: 'U2-T1-R3', partes: ['imagenes'], imagenes: ['actividad:casos[0].imagen_url'] }] })).codigo, 202)
  const o = ordenes.at(-1).regenerar[0]
  assert.deepEqual(o.partes, ['imagenes']); assert.deepEqual(o.imagenes, ['actividad:casos[0].imagen_url']); assert.equal(o.solo_actividad, true); assert.equal(o.actual.actividad.contenido.titulo, 'Primera')
  await inicio('c-uno', ['U2-T1-R3']); await lista_('c-uno', 'U2-T1-R3', 'Segunda', { partes_regeneradas: ['imagenes'] }); await fin('c-uno')
  assert.match((await ver('c-uno', 'U2-T1-R3')).observaciones, /Regenerado: imágenes/)
})

test('si el guion no trae la actividad (o falla), queda «con error» y con el motivo, sin perder la que hubiera', async () => {
  await crearCurso('c-falla')
  await generar('c-falla', { regenerar: ['U2-T1-R3', 'U2-T1-R7'] })
  assert.equal(ordenes.at(-1).regenerar[1].actividad_plantilla, undefined) // sin plantilla asignada: n8n usa la de la hoja
  await inicio('c-falla', ['U2-T1-R3', 'U2-T1-R7'])
  await recurso('c-falla', 'U2-T1-R3', { estado: 'POR_REVISAR', plantilla: 'act-e-03-tec-c-v1', contenido: {}, alerta_actividad: 'ALERTA actividad no generada: el guion no la describe; regenere el recurso' })
  await recurso('c-falla', 'U2-T1-R7', { estado: 'ERROR', observaciones: 'Error al generar: tiempo agotado' })
  await fin('c-falla')
  const v = await ver('c-falla', 'U2-T1-R3')
  assert.equal(v.estado, 'ERROR'); assert.equal(v.observaciones, 'No se generó la actividad: el guion no la describe.'); assert.equal(v.alertaActividad, null); assert.equal(v.conContenido, false)
  const w = await ver('c-falla', 'U2-T1-R7')
  assert.equal(w.estado, 'ERROR'); assert.equal(w.observaciones, 'Error al generar: tiempo agotado')
  // con actividad previa: el error no la borra
  await generar('c-falla', { regenerar: ['U2-T1-R3'] }); await inicio('c-falla', ['U2-T1-R3']); await lista_('c-falla', 'U2-T1-R3', 'Buena'); await fin('c-falla')
  await generar('c-falla', { regenerar: ['U2-T1-R3'] }); await inicio('c-falla', ['U2-T1-R3']); await recurso('c-falla', 'U2-T1-R3', { estado: 'ERROR', observaciones: 'Error al generar: x' }); await fin('c-falla')
  const z = await ver('c-falla', 'U2-T1-R3')
  assert.equal(z.estado, 'ERROR'); assert.equal(z.conContenido, true)
})

test('mientras n8n no sepa hacer las de los videos, la actividad vuelve a «pendiente» con su nota; una corrida normal no toca una actividad ya hecha', async () => {
  await crearCurso('c-omite')
  await generar('c-omite', { regenerar: ['U2-T1-R3'] })
  await inicio('c-omite', [], [['U2-T1-R3', 'generador_no_h5p']]); await fin('c-omite')
  const v = await ver('c-omite', 'U2-T1-R3')
  assert.equal(v.estado, 'PENDIENTE'); assert.match(v.observaciones, /^No se generó la actividad: el generador de recursos todavía no hace las de los videos/)
  await generar('c-omite', { regenerar: ['U2-T1-R3'] }); await inicio('c-omite', ['U2-T1-R3']); await lista_('c-omite', 'U2-T1-R3', 'Hecha'); await fin('c-omite')
  const antes = await ver('c-omite', 'U2-T1-R3')
  await inicio('c-omite', ['U2-T1-R1'], [['U2-T1-R3', 'generador_no_h5p'], ['U2-T1-R6', 'generador_no_h5p']])
  const despues = await ver('c-omite', 'U2-T1-R3')
  assert.equal(despues.estado, 'POR_REVISAR'); assert.equal(despues.actualizadoEn, antes.actualizadoEn)
  assert.equal((await ver('c-omite', 'U2-T1-R6')).omision, 'generador_no_h5p') // un video sin actividad sigue como siempre
  await fin('c-omite')
})

test('regenerar más de lo que n8n hace por lote: lo que «supera el máximo» sigue en proceso (n8n sigue solo), no vuelve a la cola, y al final solo se devuelve lo que no se hizo', async () => {
  const H = [1, 2, 4].map((n) => fila(n, 'Infografía', 'H5P', { plantilla: 'g-11-tec-v01' }))
  await crearCurso('c-lotes', H)
  await pool.query("UPDATE pipeline_recursos SET estado = 'POR_REVISAR', contenido = '{\"a\":1}'::jsonb WHERE proyecto_id = 'c-lotes'")
  assert.equal((await generar('c-lotes', { regenerar: H.map((f) => f.codigo) })).codigo, 202)
  const salidas = ordenes.length
  await inicio('c-lotes', ['U2-T1-R1'], [['U2-T1-R2', 'supera_maximo'], ['U2-T1-R4', 'supera_maximo']])
  assert.equal((await ver('c-lotes', 'U2-T1-R2')).estado, 'EN_PROCESO'); assert.deepEqual(await enCola('c-lotes'), [])
  await recurso('c-lotes', 'U2-T1-R1', { estado: 'POR_REVISAR', plantilla: 'g-11-tec-v01', contenido: { a: 2 } })
  await recurso('c-lotes', 'U2-T1-R2', { estado: 'POR_REVISAR', plantilla: 'g-11-tec-v01', contenido: { a: 2 } }) // el segundo lote
  await fin('c-lotes')
  assert.equal((await ver('c-lotes', 'U2-T1-R2')).observaciones, null)
  const r4 = await ver('c-lotes', 'U2-T1-R4')
  assert.equal(r4.estado, 'POR_REVISAR'); assert.match(r4.observaciones, /terminó sin procesarlo/)
  await new Promise((r) => setTimeout(r, 300)); assert.equal(ordenes.length, salidas) // nada se pidió dos veces
})

test('«Generar» incluye las actividades de los videos: esperan a que terminen los H5P y, si no queda ninguno, salen de una vez', async () => {
  await crearCurso('c-generar'); ordenes.length = 0
  const r = await generar('c-generar', { unidades: [2] })
  assert.equal(r.codigo, 202); assert.equal(r.actividadesVideo, 2)
  assert.equal(ordenes.length, 1); assert.equal(ordenes[0].regenerar, undefined)
  assert.deepEqual(await enCola('c-generar'), [{ codigo: 'U2-T1-R3', partes: ['actividad'] }, { codigo: 'U2-T1-R7', partes: ['actividad'] }])
  assert.equal((await ver('c-generar', 'U2-T1-R3')).enColaRegenerar, true)
  await inicio('c-generar', ['U2-T1-R1'], [['U2-T1-R3', 'generador_no_h5p']])
  await recurso('c-generar', 'U2-T1-R1', { estado: 'POR_REVISAR', plantilla: 'g-11-tec-v01', contenido: { a: 1 } })
  await fin('c-generar')
  await hasta(() => ordenes.length === 2)
  assert.deepEqual(ordenes[1].regenerar.map((x) => [x.codigo, x.solo_actividad]), [['U2-T1-R3', true], ['U2-T1-R7', true]])
  await hasta(async () => (await enCola('c-generar')).length === 0)
  await inicio('c-generar', ['U2-T1-R3', 'U2-T1-R7']); await lista_('c-generar', 'U2-T1-R3', 'A'); await recurso('c-generar', 'U2-T1-R7', { estado: 'ERROR', observaciones: 'Error al generar: x' }); await fin('c-generar')
  // ya no queda ningún H5P: con «reintentar errores» sale directo la actividad que falló; sin eso, la corrida normal de siempre
  await pool.query("UPDATE pipeline_ejecuciones SET estado = 'terminada' WHERE proyecto_id = 'c-generar'"); await pool.query("UPDATE pipeline_origen SET creado = now() - interval '1 hour' WHERE proyecto_id = 'c-generar'")
  const s = await generar('c-generar', { unidades: [2], reintentarErrores: true })
  assert.equal(s.codigo, 202); assert.deepEqual(ordenes.at(-1).regenerar.map((x) => x.codigo), ['U2-T1-R7'])
})

test('«Completar» también pide las actividades de los videos que faltan', async () => {
  await crearCurso('c-completar')
  assert.deepEqual((await lista('c-completar')).completar.filter((x) => x.video), [{ codigo: 'U2-T1-R3', falta: ['actividad'], video: true }, { codigo: 'U2-T1-R7', falta: ['actividad'], video: true }])
  assert.equal((await pedir('POST', 'c-completar/pipeline/completar')).status, 202)
  assert.deepEqual(ordenes.at(-1).regenerar.map((x) => [x.codigo, x.partes, x.solo_actividad]), [['U2-T1-R3', ['actividad'], true], ['U2-T1-R7', ['actividad'], true]])
  assert.deepEqual((await (await pedir('GET', 'c-completar/pipeline/completar')).json()).recursos, []) // en proceso: ya no faltan
})

test('aprobar y publicar: la que no es entregable sale como .h5p (nunca como HTML ni en el S3), con su rótulo, y el resultado queda en la fila', async () => {
  await crearCurso('c-publica')
  assert.equal((await pedir('POST', 'c-publica/pipeline/recursos/U2-T1-R3/aprobar', {})).status, 409) // todavía no hay actividad
  await generar('c-publica', { regenerar: ['U2-T1-R3'] }); await inicio('c-publica', ['U2-T1-R3']); await lista_('c-publica', 'U2-T1-R3', 'Para publicar'); await fin('c-publica')
  ordenes.length = 0; piezas.length = 0
  n8nEstado = 500
  assert.notEqual((await pedir('POST', 'c-publica/pipeline/recursos/U2-T1-R3/aprobar', {})).status, 202)
  assert.equal((await ver('c-publica', 'U2-T1-R3')).aprobadoEn, null) // si n8n no la recibe, no queda aprobada
  n8nEstado = 200; ordenes.length = 0
  const r = await pedir('POST', 'c-publica/pipeline/recursos/U2-T1-R3/aprobar', {})
  assert.equal(r.status, 202)
  assert.equal(ordenes.length, 1)
  const o = ordenes[0]
  assert.equal(o.url, '/webhook/publicar'); assert.equal(o.parte, 'entregable'); assert.equal(o.plantilla, 'act-e-03-tec-c-v1'); assert.equal(o.contenido.titulo, 'Para publicar')
  assert.equal(o.rotulo, 'ACTIVIDAD'); assert.equal(o.enlace_recurso, null); assert.equal(o.reemplazar, false) // con ese rótulo n8n arma un .h5p
  let v = await ver('c-publica', 'U2-T1-R3')
  assert.equal(v.publicando, true); assert.equal(v.entregableEstado, 'EN_PROCESO')

  const ENLACE = 'https://drive.google.com/file/d/actividadPublicada/view'
  await avisar('c-publica', { evento: 'h5p_recurso', ejecucion_id: 'publicar-1', unidad: 2, id: 'U2-T1-R3', codigo: 'U2-T1-R3', parte: 'entregable', estado: 'GENERADO', enlace_recurso: ENLACE, observaciones: 'Entregable U2-T1-R3.1-ACTIVIDAD.h5p publicado tras revisión: ' + ENLACE }) // n8n solo dice el formato cuando es HTML
  v = await ver('c-publica', 'U2-T1-R3')
  assert.equal(v.estado, 'GENERADO'); assert.equal(v.publicando, false); assert.equal(v.enlaceEntregable, ENLACE); assert.equal(v.entregableFormatoArchivo, 'h5p'); assert.equal(v.entregableEstado, 'GENERADO')
  assert.equal(v.enlaceRecurso, null); assert.match(v.observaciones, /^U2-T1-R3\.1-ACTIVIDAD\.h5p publicado/); assert.equal(v.cambiosSinAprobar, false)
  assert.equal(v.htmlS3, undefined); assert.deepEqual(piezas.filter((x) => x.url === '/moodle'), []) // nada en HTML
  const guardadas = (await pool.query("SELECT imagenes_publicadas AS i, plantilla, contenido FROM pipeline_recursos WHERE proyecto_id = 'c-publica' AND codigo = 'U2-T1-R3'")).rows[0]
  assert.deepEqual(guardadas.i, [S3 + 'caso1.jpg']); assert.equal(guardadas.plantilla, null); assert.equal(guardadas.contenido, null)

  // editarla la deja con cambios sin aprobar; al publicar de nuevo reemplaza el mismo archivo
  const c = await (await pedir('GET', 'c-publica/pipeline/recursos/U2-T1-R3/contenido')).json()
  assert.equal((await pedir('PUT', 'c-publica/pipeline/recursos/U2-T1-R3/contenido', { parte: 'actividad', contenido: { ...c.actividad.contenido, titulo: 'Corregida' }, version: c.actividadEditadoEn || '' })).status, 200)
  assert.equal((await ver('c-publica', 'U2-T1-R3')).cambiosSinAprobar, true)
  await pool.query("UPDATE pipeline_recursos SET aprobado_en = now() - interval '1 day' WHERE proyecto_id = 'c-publica'")
  assert.equal((await pedir('POST', 'c-publica/pipeline/recursos/U2-T1-R3/aprobar', {})).status, 202)
  assert.equal(ordenes.at(-1).enlace_recurso, ENLACE); assert.equal(ordenes.at(-1).reemplazar, true); assert.equal(ordenes.at(-1).enlace_es_html, undefined); assert.equal(ordenes.at(-1).contenido.titulo, 'Corregida')
  await avisar('c-publica', { evento: 'h5p_recurso', ejecucion_id: 'publicar-2', unidad: 2, id: 'U2-T1-R3', codigo: 'U2-T1-R3', plantilla: 'act-e-03-tec-c-v1', estado: 'ERROR', observaciones: 'Error al publicar: no se encontró la fila' })
  v = await ver('c-publica', 'U2-T1-R3')
  assert.equal(v.estado, 'ERROR'); assert.equal(v.entregableEstado, 'ERROR'); assert.equal(v.enlaceEntregable, ENLACE); assert.equal(v.plantilla, null)
})

test('la actividad ENTREGABLE de un video sí es un HTML: en Drive, en el S3 y al descargarla', async () => {
  const ENT = 'act-g-08-tec-c-v1' // ACT-G-08 está marcada «Entregable» en la matriz (aquí, en la lista de respaldo)
  await crearCurso('c-entregable')
  await generar('c-entregable', { regenerar: ['U2-T1-R3'] }); await inicio('c-entregable', ['U2-T1-R3'])
  await lista_('c-entregable', 'U2-T1-R3', 'Para entregar', { plantilla: ENT, actividad: actividad('Para entregar', { plantilla: ENT }) }); await fin('c-entregable')
  assert.equal((await ver('c-entregable', 'U2-T1-R3')).actividadEntregable, true)
  ordenes.length = 0; piezas.length = 0
  assert.equal((await pedir('POST', 'c-entregable/pipeline/recursos/U2-T1-R3/aprobar', {})).status, 202)
  assert.equal(ordenes.at(-1).rotulo, 'ENTREGABLE'); assert.equal(ordenes.at(-1).plantilla, ENT)
  const htmlS3 = await hasta(async () => (await ver('c-entregable', 'U2-T1-R3')).htmlS3)
  assert.match(htmlS3.entregable.url, /\/Unidad-2\/Tema-1\/HTML\/U2-T1-R3\.1-ENTREGABLE\.html$/); assert.equal(htmlS3.recurso, undefined)
  const ENLACE = 'https://drive.google.com/file/d/entregablePublicado/view'
  await avisar('c-entregable', { evento: 'h5p_recurso', ejecucion_id: 'publicar-ent', unidad: 2, id: 'U2-T1-R3', codigo: 'U2-T1-R3', parte: 'entregable', formato: 'html', estado: 'GENERADO', enlace_recurso: ENLACE, observaciones: 'Entregable HTML U2-T1-R3.1-ENTREGABLE.html publicado tras revisión: ' + ENLACE })
  const v = await ver('c-entregable', 'U2-T1-R3')
  assert.equal(v.estado, 'GENERADO'); assert.equal(v.entregableFormatoArchivo, 'html'); assert.equal(v.enlaceEntregable, ENLACE); assert.match(v.observaciones, /^HTML U2-T1-R3\.1-ENTREGABLE/)
  piezas.length = 0
  const d = await pedir('POST', 'c-entregable/pipeline/recursos/U2-T1-R3/h5p', {})
  assert.equal(d.status, 200); assert.match(d.headers.get('content-disposition'), /U2-T1-R3\.1-ENTREGABLE\.html/); assert.match(d.headers.get('content-type'), /text\/html/); assert.equal(piezas[0].url, '/html'); assert.equal(piezas[0].plantilla, ENT)
  assert.equal((await pedir('POST', 'c-entregable/pipeline/recursos/U2-T1-R3/h5p?formato=moodle', {})).status, 200)
})

test('una actividad no entregable que ya salió como HTML: no muestra ese HTML y, al volver a publicarla, el mismo archivo pasa a ser un .h5p', async () => {
  await crearCurso('c-antes')
  await generar('c-antes', { regenerar: ['U2-T1-R3'] }); await inicio('c-antes', ['U2-T1-R3']); await lista_('c-antes', 'U2-T1-R3', 'De antes'); await fin('c-antes')
  const VIEJO = 'https://drive.google.com/file/d/quedoComoHtml/view'
  await pool.query(`UPDATE pipeline_recursos SET estado = 'GENERADO', aprobado_en = now() - interval '1 hour', actividad_cambiada_en = NULL, enlace_entregable = $1, entregable_estado = 'GENERADO', entregable_formato_archivo = 'html',
    html_s3 = $2 WHERE proyecto_id = 'c-antes' AND codigo = 'U2-T1-R3'`, [VIEJO, JSON.stringify({ entregable: { url: S3 + 'Cursos/x/Unidad-2/Tema-1/HTML/U2-T1-R3.1-ACTIVIDAD.html', en: new Date().toISOString() } })])
  let v = await ver('c-antes', 'U2-T1-R3')
  assert.equal(v.entregableFormatoArchivo, 'html'); assert.equal(v.htmlS3, undefined)
  ordenes.length = 0; piezas.length = 0
  assert.equal((await pedir('POST', 'c-antes/pipeline/recursos/U2-T1-R3/aprobar', {})).status, 202)
  const o = ordenes.at(-1)
  assert.equal(o.rotulo, 'ACTIVIDAD'); assert.equal(o.reemplazar, true); assert.equal(o.enlace_recurso, VIEJO)
  await avisar('c-antes', { evento: 'h5p_recurso', ejecucion_id: 'publicar-otra', unidad: 2, id: 'U2-T1-R3', codigo: 'U2-T1-R3', parte: 'entregable', estado: 'GENERADO', enlace_recurso: VIEJO, observaciones: 'Entregable U2-T1-R3.1-ACTIVIDAD.h5p publicado tras revisión: ' + VIEJO })
  v = await ver('c-antes', 'U2-T1-R3')
  assert.equal(v.estado, 'GENERADO'); assert.equal(v.entregableFormatoArchivo, 'h5p'); assert.equal(v.enlaceEntregable, VIEJO); assert.equal(v.htmlS3, undefined)
  assert.deepEqual(piezas.filter((x) => x.url === '/moodle'), [])
})

test('volver a publicar el curso, descargar, dividir y una matriz que no cambió: todo cuenta la actividad, nunca el video', async () => {
  await crearCurso('c-resto')
  await generar('c-resto', { regenerar: ['U2-T1-R3'] }); await inicio('c-resto', ['U2-T1-R3']); await lista_('c-resto', 'U2-T1-R3', 'X'); await fin('c-resto')
  await matriz('c-resto', 'omitida_ya_existe') // la hoja no sabe nada de la actividad: no la devuelve a pendiente
  let v = await ver('c-resto', 'U2-T1-R3')
  assert.equal(v.estado, 'POR_REVISAR'); assert.equal(v.conContenido, true)
  assert.equal((await pedir('POST', 'c-resto/pipeline/recursos/U2-T1-R3/unir', {})).status, 409)
  piezas.length = 0
  const d = await pedir('POST', 'c-resto/pipeline/recursos/U2-T1-R3/h5p', {})
  assert.equal(d.status, 200); assert.match(d.headers.get('content-disposition'), /U2-T1-R3\.1-ACTIVIDAD\.h5p/); assert.equal(d.headers.get('content-type'), 'application/zip'); assert.equal(await d.text(), 'PK-paquete')
  assert.equal(piezas[0].url, '/h5p'); assert.equal(piezas[0].plantilla, 'act-e-03-tec-c-v1'); assert.equal(piezas[0].contenido.titulo, 'X'); assert.equal(piezas[0].actividad, undefined) // el paquete es solo la actividad
  assert.equal((await pedir('POST', 'c-resto/pipeline/recursos/U2-T1-R3/h5p?formato=moodle', {})).status, 409)
  await pool.query("UPDATE pipeline_recursos SET estado = 'GENERADO', aprobado_en = now() - interval '1 hour', actividad_cambiada_en = NULL, enlace_recurso = 'https://drive.google.com/file/d/video/view' WHERE proyecto_id = 'c-resto' AND codigo = 'U2-T1-R3'")
  assert.equal((await (await pedir('POST', 'c-resto/pipeline/republicar', {})).json()).enviados ?? 0, 0) // el enlace del video no cuenta: su actividad no está publicada
  await matriz('c-resto', 'reemplazada') // una matriz nueva sí la deja pendiente, como a los demás
  v = await ver('c-resto', 'U2-T1-R3')
  assert.equal(v.estado, 'PENDIENTE'); assert.equal(v.conContenido, true)
})

test('reglas sueltas del módulo', () => {
  const { conActividadDeVideo, conHtmlS3, estadoActividad, itemDeVideo, ordenDeVideo, porGenerarDeVideo, notaOmitida, rotuloActividad } = mod
  const f = { codigo: 'U2-T1-R3', unidad: 2, tema: 1, formato: 'Video académico', generador: 'Videos' }
  assert.equal(conActividadDeVideo(f), false); assert.equal(conActividadDeVideo({ ...f, conActividad: true }), true); assert.equal(conActividadDeVideo({ ...f, actividadAsignada: 'act-x' }), true)
  assert.equal(conActividadDeVideo({ codigo: 'U1-VI', unidad: 1, formato: 'Video', generador: 'Videos', conActividad: true }), false) // el de bienvenida no es de un tema
  assert.equal(conActividadDeVideo({ ...f, generador: 'H5P', conActividad: true }), false)
  assert.equal(estadoActividad({ estado: 'EN_PROCESO' }), 'PENDIENTE'); assert.equal(estadoActividad({ estado: 'EN_PROCESO', estadoPrevio: 'PENDIENTE' }), 'EN_PROCESO'); assert.equal(estadoActividad({ estado: 'GENERADO' }), 'PENDIENTE'); assert.equal(estadoActividad({ estado: 'GENERADO', tieneActividad: true }), 'GENERADO')
  assert.equal(porGenerarDeVideo({ estado: 'ERROR' }), false); assert.equal(porGenerarDeVideo({ estado: 'ERROR' }, true), true)
  assert.deepEqual(itemDeVideo({ codigo: 'a', partes: null }), { codigo: 'a', partes: ['actividad'], imagenes: null })
  assert.deepEqual(itemDeVideo({ codigo: 'a', partes: ['bibliografia', 'recurso'] }), { codigo: 'a', partes: ['actividad'], imagenes: null })
  assert.deepEqual(itemDeVideo({ codigo: 'a', partes: ['imagenes'], imagenes: ['IMAGEN_EJEMPLO', 'actividad:casos[0].imagen_url'] }), { codigo: 'a', partes: ['imagenes'], imagenes: ['actividad:IMAGEN_EJEMPLO', 'actividad:casos[0].imagen_url'] })
  assert.equal(itemDeVideo({ codigo: 'a', partes: ['imagenes'], imagenes: null }).imagenes, null)
  const vieja = { plantilla: 'act-vieja', contenido: { a: 1 }, imagen_url: 'https://x.co/a.jpg' }
  assert.equal(ordenDeVideo({ codigo: 'a', partes: ['actividad'] }, 'act-nueva', vieja).actividad_plantilla, 'act-nueva')
  assert.equal(ordenDeVideo({ codigo: 'a', partes: ['imagenes'], imagenes: ['actividad:x'] }, 'act-nueva', vieja).actividad_plantilla, 'act-vieja')
  assert.equal(ordenDeVideo({ codigo: 'a', partes: ['actividad'] }, null, null).actividad_plantilla, undefined)
  assert.match(notaOmitida('sin_plantilla'), /Actualizar actividades asignadas/); assert.match(notaOmitida('otra_cosa'), /otra cosa/)
  assert.equal(rotuloActividad('act-inexistente'), 'ACTIVIDAD'); assert.equal(rotuloActividad('act-g-08-tec-c-v1'), 'ENTREGABLE')
  assert.equal(conHtmlS3({ codigo: 'U1-PRES' }), true); assert.equal(conHtmlS3({ actividadVideo: true, actividadEntregable: true }), true); assert.equal(conHtmlS3({ actividadVideo: true, actividadEntregable: false }), false)
})
