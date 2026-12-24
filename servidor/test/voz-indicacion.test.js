// Voz de ElevenLabs para la «indicación» de las actividades: revisión por comportamiento de cada variante (servicio de plantillas en Chrome),
// texto normalizado, generación solo al publicar (una vez, se reutiliza, se regenera solo si se pide), fallos que no bloquean y voz_url/voz_ruta
// inyectados en COPIAS del contenido. El servicio de plantillas (POST /voz y /voz/revisar) y n8n se simulan con servidores HTTP locales.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import http from 'node:http'
import { fileURLToPath } from 'node:url'
import EmbeddedPostgres from 'embedded-postgres'
import pg from 'pg'

const aqui = path.dirname(fileURLToPath(import.meta.url))
const PUERTO_PG = 54397
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ova-pg-voz-'))
const servidorPg = new EmbeddedPostgres({ databaseDir: dir, user: 'postgres', password: 'duenio', port: PUERTO_PG, persistent: false })
const CLAVE = 'ClaveSegura123'
const MIGRACIONES = ['001_esquema.sql', '002_bibliografia.sql', '005_asignacion_variantes.sql', '007_pipeline_plantilla.sql', '008_pipeline_contenido.sql', '009_pipeline_contenido_editado.sql', '010_pipeline_aprobacion.sql', '011_plantilla_archivo.sql', '012_banco_iconos.sql', '013_asignacion_por_unidad.sql', '014_tipo_bibliografia.sql', '015_imagen_consumo_recurso.sql', '017_partes_recurso.sql', '018_estado_previo.sql', '019_actividad_tipos.sql', '020_alerta_actividad.sql', '021_matriz_actualizada.sql', '024_curso_diseno.sql', '025_asignar_diseno.sql', '026_correcciones.sql', '027_cola_regenerar.sql', '028_cola_partes.sql', '029_permiso_h5p.sql', '030_plantilla_reemplazada.sql', '031_disenador_sin_categorias.sql', '035_plantilla_pendiente.sql', '036_plantillas_rendimiento.sql', '037_entregable.sql', '038_reparar_plantilla_entregable.sql', '039_regenerando_partes.sql', '040_formato_archivo.sql', '041_imagenes_publicadas.sql', '042_entregable_formato_archivo.sql', '045_curso_disenadores.sql', '045_plantilla_borradores.sql', '046_imagen_editada.sql', '046_plantilla_versiones.sql', '052_voz_indicacion.sql', '053_borrador_recurso.sql', '054_actividad_cambiada.sql', '055_actividad_separada.sql', '058_resultados.sql', '059_plantilla_versiones_permisos.sql']

const html = (cuerpo) => '<html><body>' + cuerpo + '</body></html>'
const HTMLS = {
  'act-test-con-voz': html("<script>const a = new Audio('voz.mp3'); a.play()</script>"),
  'act-test-sintesis': html('<script>speechSynthesis.speak(new SpeechSynthesisUtterance("hola"))</script>'),
  'act-test-sin-voz': html('<p>sin audio</p>'),
  'act-test-manual': html('<p>sin audio en el texto, pero el botón existe</p>'),
  'act-test-falla': html('<script>speechSynthesis.cancel()</script>')
}
const REVISION_OK = { voz: true, conectable: true, tipo: 'mp3', ruta: 'AUDIOS/a.mp3', boton: 'Escuchar indicación', motivo: 'Reproduce un mp3 interno', huella: 'h', revisado_en: new Date().toISOString() }

let servidor, base, pool, servicio, n8nPublicar, voz, Q, sinUsuario
const llamadasVoz = []
const llamadasRevisar = []
const ordenesPublicar = []
const revisiones = {} // nombre → resultado que devuelve el servicio simulado (por omisión REVISION_OK)
let servicioFalla = false
let ana

before(async () => {
  await servidorPg.initialise()
  await servidorPg.start()
  await servidorPg.createDatabase('ova')
  const dueno = new pg.Client({ connectionString: `postgres://postgres:duenio@localhost:${PUERTO_PG}/ova` })
  await dueno.connect()
  await dueno.query("CREATE ROLE ova_app LOGIN PASSWORD 'appclave' NOSUPERUSER NOBYPASSRLS")
  for (const f of MIGRACIONES) await dueno.query(fs.readFileSync(path.join(aqui, '..', 'sql', f), 'utf8'))
  await dueno.end()
  process.env.DATABASE_URL = `postgres://ova_app:appclave@localhost:${PUERTO_PG}/ova`
  process.env.JWT_SECRET = crypto.randomBytes(48).toString('hex')
  process.env.N8N_EVENTOS_SECRETO = 'secreto-de-prueba-0123456789abcdef0123456789'
  // «Servicio de plantillas» simulado: POST /voz (sin voz_id elige 'voz-A'; con voz_id devuelve la misma) y POST /voz/revisar.
  servicio = http.createServer((req, res) => {
    let cuerpo = ''
    req.on('data', (d) => { cuerpo += d })
    req.on('end', () => {
      if (!['/voz', '/voz/revisar'].includes(req.url) || req.headers['x-api-key'] !== 'clave-del-servicio') { res.writeHead(401, { 'content-type': 'application/json' }); return res.end('{"error":"clave"}') }
      const b = JSON.parse(cuerpo)
      if (req.url === '/voz/revisar') {
        llamadasRevisar.push(b)
        res.writeHead(200, { 'content-type': 'application/json' })
        return res.end(JSON.stringify({ ok: true, resultados: Object.fromEntries(b.plantillas.map((n) => [n, revisiones[n] || REVISION_OK])) }))
      }
      llamadasVoz.push(b)
      if (servicioFalla) { res.writeHead(502, { 'content-type': 'application/json' }); return res.end('{"ok":false,"error":"ElevenLabs no respondió"}') }
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ ok: true, url: 'https://s3.prueba.co/' + encodeURIComponent(b.almacenamiento.ruta) + '/' + b.almacenamiento.nombre + '-' + llamadasVoz.length + '.mp3', voz_id: b.voz_id || 'voz-A', modelo: 'eleven_multilingual_v2', caracteres: b.texto.length, huella: 'abc' }))
    })
  })
  await new Promise((r) => servicio.listen(0, '127.0.0.1', r))
  process.env.SERVICIO_PLANTILLAS_URL = 'http://127.0.0.1:' + servicio.address().port
  process.env.SERVICIO_PLANTILLAS_CLAVE = 'clave-del-servicio'
  n8nPublicar = http.createServer((req, res) => {
    let cuerpo = ''
    req.on('data', (d) => { cuerpo += d })
    req.on('end', () => { ordenesPublicar.push(JSON.parse(cuerpo)); res.writeHead(202, { 'content-type': 'application/json' }); res.end('{"ok":true}') })
  })
  await new Promise((r) => n8nPublicar.listen(0, '127.0.0.1', r))
  process.env.N8N_PUBLICAR_URL = 'http://127.0.0.1:' + n8nPublicar.address().port + '/webhook/publicar'
  const { crearApp } = await import('../src/app.js')
  const db = await import('../src/db.js')
  const { hashClave } = await import('../src/seguridad.js')
  Q = (await import('../src/consultas.js')).Q
  voz = await import('../src/pipeline/voz.js')
  pool = db.pool
  sinUsuario = db.sinUsuario
  ana = (await pool.query(Q.usuarioCrear, ['Ana', 'ana@u.co', await hashClave(CLAVE), ['docente', 'admin']])).rows[0].id
  for (const [nombre, h] of Object.entries(HTMLS)) await pool.query('INSERT INTO plantilla_subidas (nombre, html_crudo, html) VALUES ($1, $2, $2)', [nombre, h])
  servidor = crearApp().listen(0)
  base = 'http://127.0.0.1:' + servidor.address().port
})

after(async () => {
  servidor && servidor.close()
  servicio && servicio.close()
  n8nPublicar && n8nPublicar.close()
  pool && (await pool.end())
  await servidorPg.stop()
  fs.rmSync(dir, { recursive: true, force: true })
})

const insertar = (id, actividad, extra = {}) => pool.query(
  "INSERT INTO pipeline_recursos (propietario_id, proyecto_id, id, unidad, codigo, estado, plantilla, contenido, actividad, actualizado_en) VALUES ($1, 'curso-a', $2, 1, $3, $4, 'g-11-doc-v01', $5::jsonb, $6::jsonb, now() - interval '1 hour')",
  [ana, id, extra.codigo || 'U1-T1-R1', extra.estado || 'GENERADO', JSON.stringify(extra.contenido || { titulo: 'Recurso' }), JSON.stringify(actividad)])
const leer = async (id) => (await sinUsuario(Q.pipeLeerContenido, [ana, 'curso-a', id])).rows[0]
const act = (indicacion, plantilla = 'act-test-con-voz') => ({ plantilla, contenido: { titulo: 'Actividad', indicacion } })
const guardarRevision = (nombre, r, htmlHuella) => pool.query(Q.vozRevisionGuardar, [nombre, r.voz, !!r.conectable, r.tipo || null, r.ruta || null, r.boton || null, r.motivo || null, htmlHuella ?? voz.huellaTexto(HTMLS[nombre]), r.error || null])
const preparar = async (id, regenerar = false, carpeta = 'Cursos/Prog/Cur') => { const fila = await leer(id); const urls = await voz.prepararVoces({ fila, carpeta, usuarioId: ana, proyectoId: 'curso-a', regenerar }); return { fila, urls } }

test('detección por texto: audio propio .mp3 o speechSynthesis cuentan; un mp3 de internet o data: no', () => {
  assert.equal(voz.htmlTieneVoz("new Audio('indicacion.mp3')"), true)
  assert.equal(voz.htmlTieneVoz('new Audio( "audio/x.mp3" )'), true)
  assert.equal(voz.htmlTieneVoz('window.speechSynthesis.speak(u)'), true)
  assert.equal(voz.htmlTieneVoz("new Audio('https://cdn.co/x.mp3')"), false)
  assert.equal(voz.htmlTieneVoz("new Audio('data:audio/mp3;base64,AAA')"), false)
  assert.equal(voz.htmlTieneVoz('<p>nada</p>'), false)
})

test('plantillasConVoz: sin revisión vale el texto del HTML; con revisión vigente manda (voz Y conectable); al cambiar el HTML la revisión vence', async () => {
  voz.limpiarCacheVoz()
  const nombres = ['act-test-con-voz', 'act-test-sintesis', 'act-test-sin-voz', 'act-test-manual', 'no-existe']
  llamadasRevisar.length = 0
  let m = await voz.plantillasConVoz(nombres)
  assert.deepEqual([...m], [['act-test-con-voz', true], ['act-test-sintesis', true], ['act-test-sin-voz', false], ['act-test-manual', false], ['no-existe', false]])
  assert.equal(llamadasRevisar.length, 0) // la lista y el estado nunca llaman al servicio
  await guardarRevision('act-test-sintesis', { voz: false, conectable: false })
  await guardarRevision('act-test-sin-voz', { ...REVISION_OK })
  await guardarRevision('act-test-manual', { ...REVISION_OK, conectable: false }) // tiene botón pero no se puede conectar
  await guardarRevision('act-test-falla', { voz: null, error: 'Chrome no abrió' }) // revisión fallida: no cuenta, vale el texto
  m = await voz.plantillasConVoz([...nombres, 'act-test-falla'])
  assert.equal(m.get('act-test-sintesis'), false) // la revisión dice que no lee la indicación
  assert.equal(m.get('act-test-sin-voz'), true) // la revisión dice que sí aunque el texto no lo parezca
  assert.equal(m.get('act-test-manual'), false) // voz sin conectable
  assert.equal(m.get('act-test-falla'), true)
  let info = await voz.infoVozPlantillas(['act-test-sin-voz', 'act-test-falla', 'act-test-con-voz'])
  assert.equal(info.get('act-test-sin-voz').revisada, true); assert.equal(info.get('act-test-falla').revisada, false); assert.equal(info.get('act-test-con-voz').revisada, false)
  // el HTML cambia: la revisión de «act-test-sin-voz» queda vencida y vuelve a valer el texto
  await pool.query("UPDATE plantilla_subidas SET html = '<html>otro cambio</html>' WHERE nombre = 'act-test-sin-voz'")
  voz.limpiarCacheVoz()
  info = await voz.infoVozPlantillas(['act-test-sin-voz'])
  assert.equal(info.get('act-test-sin-voz').revisada, false); assert.equal(info.get('act-test-sin-voz').conVoz, false)
  await pool.query('UPDATE plantilla_subidas SET html = $1 WHERE nombre = $2', [HTMLS['act-test-sin-voz'], 'act-test-sin-voz'])
  await pool.query('DELETE FROM plantilla_voz')
  voz.limpiarCacheVoz()
})

test('textoIndicacion: sin etiquetas, con entidades decodificadas, sin ¶ y con espacios colapsados', () => {
  assert.equal(voz.textoIndicacion({ indicacion: '<p>Lee&nbsp;el   texto</p>¶<br>y  &quot;responde&quot; &amp; entrega &lt;ya&gt; &#39;hoy&#39;' }), 'Lee el texto y "responde" & entrega <ya> \'hoy\'')
  assert.equal(voz.textoIndicacion({ indicacion: '  <b></b> ¶ ' }), '')
  assert.equal(voz.textoIndicacion({ otra: 'x' }), '')
  assert.equal(voz.textoIndicacion(null), '')
  assert.equal(voz.huellaTexto('hola').length, 16)
  assert.equal(voz.huellaTexto('hola'), voz.huellaTexto('hola'))
  assert.notEqual(voz.huellaTexto('hola'), voz.huellaTexto('hola.'))
})

test('prepararVoces: revisa primero, genera una vez, reutiliza, respeta «regenerar», conserva la voz y no bloquea si el servicio falla', async () => {
  voz.limpiarCacheVoz()
  await insertar('v1', act('<p>Lee   &amp; responde</p>'))
  llamadasVoz.length = 0; llamadasRevisar.length = 0
  // sin revisión: se revisa la plantilla ANTES de generar; una llamada de voz con el texto normalizado y la ruta del curso
  let r = await preparar('v1')
  assert.equal(llamadasRevisar.length, 1); assert.deepEqual(llamadasRevisar[0].plantillas, ['act-test-con-voz'])
  const guardadaRev = (await pool.query("SELECT * FROM plantilla_voz WHERE plantilla = 'act-test-con-voz'")).rows[0]
  assert.equal(guardadaRev.con_voz, true); assert.equal(guardadaRev.conectable, true); assert.equal(guardadaRev.ruta, 'AUDIOS/a.mp3'); assert.equal(guardadaRev.html_huella, voz.huellaTexto(HTMLS['act-test-con-voz']))
  assert.equal(llamadasVoz.length, 1)
  assert.equal(llamadasVoz[0].texto, 'Lee & responde')
  assert.equal('voz_id' in llamadasVoz[0], false)
  assert.deepEqual(llamadasVoz[0].almacenamiento, { ruta: 'Cursos/Prog/Cur/Unidad-1/Tema-1/Audios', nombre: 'U1-T1-R1-actividad' })
  assert.deepEqual(Object.keys(r.urls), ['actividad'])
  const url1 = r.urls.actividad
  let guardada = (await leer('v1')).voz.actividad
  assert.equal(guardada.url, url1); assert.equal(guardada.voz_id, 'voz-A'); assert.equal(guardada.texto_huella, voz.huellaTexto('Lee & responde')); assert.equal(guardada.ruta, 'AUDIOS/a.mp3'); assert.ok(guardada.generado_en)
  // mismo texto y revisión vigente: no revisa ni llama a la voz
  r = await preparar('v1', true)
  assert.equal(llamadasVoz.length, 1); assert.equal(llamadasRevisar.length, 1); assert.equal(r.urls.actividad, url1)
  // el texto cambió y regenerar=false: no llama y conserva la voz anterior (queda desactualizada)
  await pool.query('UPDATE pipeline_recursos SET actividad = $1::jsonb WHERE id = $2', [JSON.stringify(act('Texto nuevo de la indicación')), 'v1'])
  r = await preparar('v1')
  assert.equal(llamadasVoz.length, 1); assert.equal(r.urls.actividad, url1)
  let e = await voz.estadoVozFila(await leer('v1'))
  assert.equal(e.partes.actividad.cambio, true); assert.equal(e.resumen.cambio, true); assert.equal(e.partes.actividad.generada, true)
  // regenerar=true: llama de nuevo con la MISMA voz
  r = await preparar('v1', true)
  assert.equal(llamadasVoz.length, 2); assert.equal(llamadasVoz[1].voz_id, 'voz-A'); assert.notEqual(r.urls.actividad, url1)
  e = await voz.estadoVozFila(await leer('v1'))
  assert.equal(e.resumen.cambio, false); assert.equal(e.resumen.pendiente, false); assert.equal(e.resumen.error, false)
  const url2 = r.urls.actividad
  // la plantilla cambió de ruta de audio: se actualiza aunque se reutilice la voz
  await guardarRevision('act-test-con-voz', { ...REVISION_OK, ruta: 'AUDIOS/b.mp3' })
  r = await preparar('v1')
  assert.equal(llamadasVoz.length, 2); assert.equal((await leer('v1')).voz.actividad.ruta, 'AUDIOS/b.mp3'); assert.equal(r.urls.actividad, url2)
  await guardarRevision('act-test-con-voz', { ...REVISION_OK })
  // el servicio de voz falla: no lanza, anota el error y sigue con la voz anterior
  await pool.query('UPDATE pipeline_recursos SET actividad = $1::jsonb WHERE id = $2', [JSON.stringify(act('Otro texto más')), 'v1'])
  servicioFalla = true
  try { r = await preparar('v1', true) } finally { servicioFalla = false }
  assert.equal(llamadasVoz.length, 3); assert.equal(r.urls.actividad, url2)
  guardada = (await leer('v1')).voz.actividad
  assert.equal(guardada.url, url2); assert.ok(guardada.error && guardada.error.length <= 300); assert.ok(guardada.error_en)
  e = await voz.estadoVozFila(await leer('v1'))
  assert.equal(e.resumen.error, true)
})

test('prepararVoces: revisión dice «sin voz» → no genera ni hay error; revisión que falla → no genera y anota el error; sin texto o sin candidata no llama a nada', async () => {
  // plantilla que parece tener voz (speechSynthesis) pero la revisión dice que no
  revisiones['act-test-sintesis'] = { voz: false, conectable: false, tipo: null, ruta: null, boton: null, motivo: 'Ningún botón lee la indicación', huella: 'h', revisado_en: new Date().toISOString() }
  await insertar('v-nov', act('Texto cualquiera', 'act-test-sintesis'), { codigo: 'U1-T1-R2' })
  llamadasVoz.length = 0; llamadasRevisar.length = 0
  let r = await preparar('v-nov')
  assert.equal(llamadasRevisar.length, 1); assert.equal(llamadasVoz.length, 0); assert.deepEqual(r.urls, {})
  assert.equal((await leer('v-nov')).voz, null) // no es error: no queda nada anotado
  await preparar('v-nov') // la revisión «sin voz» ya es vigente: no se vuelve a revisar
  assert.equal(llamadasRevisar.length, 1)
  assert.equal((await voz.plantillasConVoz(['act-test-sintesis'])).get('act-test-sintesis'), false) // y la lista ya no la cuenta como probable
  // la revisión falla: nada de generar, error anotado, y se reintenta en la siguiente publicación
  revisiones['act-test-falla'] = { voz: null, error: 'Chrome no abrió la plantilla' }
  await insertar('v-falla', act('Texto de la falla', 'act-test-falla'), { codigo: 'U1-T1-R3' })
  r = await preparar('v-falla')
  assert.equal(llamadasRevisar.length, 2); assert.equal(llamadasVoz.length, 0); assert.deepEqual(r.urls, {})
  const v = (await leer('v-falla')).voz.actividad
  assert.match(v.error, /^No se pudo revisar si la plantilla tiene botón de voz: .*Chrome no abrió/); assert.ok(!v.url)
  assert.equal((await pool.query("SELECT con_voz, error FROM plantilla_voz WHERE plantilla = 'act-test-falla'")).rows[0].con_voz, null)
  await preparar('v-falla')
  assert.equal(llamadasRevisar.length, 3)
  // sin texto o con plantilla sin pinta de voz y sin revisión: ni se revisa ni se genera
  await insertar('v-vacio', act('<p> ¶ </p>'), { codigo: 'U1-T1-R4' })
  await insertar('v-plano', act('Texto', 'act-test-manual'), { codigo: 'U1-T1-R5' })
  await preparar('v-vacio'); await preparar('v-plano')
  assert.equal(llamadasRevisar.length, 3); assert.equal(llamadasVoz.length, 0)
  // sin datos de programa/curso la ruta cae en Praxia/<proyecto>
  await insertar('v-ruta', act('Texto de ruta'), { codigo: 'U1-T1-R6' })
  await preparar('v-ruta', false, '')
  assert.equal(llamadasVoz[0].almacenamiento.ruta, 'Cursos/Sin-programa/curso-a/Unidad-1/Tema-1/Audios')
  delete revisiones['act-test-sintesis']; delete revisiones['act-test-falla']
})

test('cuerpoServicioH5p pone voz_url y voz_ruta solo en copias del contenido y quita los viejos', async () => {
  const { cuerpoServicioH5p } = await import('../src/pipeline/lanzar.js')
  const f = {
    plantilla: 'g-11-doc-v01', contenido: { titulo: 'R', voz_url: 'https://viejo.co/x.mp3', voz_ruta: 'VIEJA/x.mp3' },
    actividad: { plantilla: 'act-test-con-voz', contenido: { indicacion: 'Hola' } },
    bibliografia: { plantilla: 'bib-x', contenido: { items: [] } },
    voz: { actividad: { url: 'https://s3.prueba.co/a.mp3', ruta: 'AUDIOS/a.mp3' }, recurso: null }
  }
  const c = cuerpoServicioH5p(f)
  assert.equal(c.actividad.contenido.voz_url, 'https://s3.prueba.co/a.mp3'); assert.equal(c.actividad.contenido.voz_ruta, 'AUDIOS/a.mp3')
  assert.equal('voz_url' in c.contenido, false); assert.equal('voz_ruta' in c.contenido, false) // sin voz del recurso: se quitan los viejos
  assert.equal('voz_url' in c.bibliografia.contenido, false)
  assert.equal('voz_url' in f.actividad.contenido, false) // el original no se toca
  assert.equal(f.contenido.voz_url, 'https://viejo.co/x.mp3')
  assert.equal('voz_url' in cuerpoServicioH5p({ ...f, voz: null }).actividad.contenido, false)
  // ruta no válida (tipo navegador = sin ruta, o con comillas): va solo voz_url
  for (const ruta of [null, '', 'a"b.mp3', ' x.mp3']) {
    const k = cuerpoServicioH5p({ ...f, voz: { actividad: { url: 'https://s3.prueba.co/a.mp3', ruta } } }).actividad.contenido
    assert.equal(k.voz_url, 'https://s3.prueba.co/a.mp3'); assert.equal('voz_ruta' in k, false)
  }
})

test('lista del curso, estado, revisión y publicar: voz_url y voz_ruta viajan a n8n y no se guardan en el contenido', async () => {
  voz.limpiarCacheVoz()
  const entrar = async () => { const r = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-ova': '1' }, body: JSON.stringify({ correo: 'ana@u.co', clave: CLAVE }) }); return { cookie: (r.headers.get('set-cookie') || '').split(';')[0], 'x-ova': '1', 'content-type': 'application/json' } }
  const h = await entrar()
  assert.equal((await fetch(base + '/api/proyectos/curso-a', { method: 'PUT', headers: h, body: JSON.stringify({ id: 'curso-a', programa: 'Programa X', curso: 'Curso A', creado: Date.now(), carpetaUrl: 'https://drive.google.com/drive/folders/carpetaAna', recursos: [], guiones: [], info: {} }) })).status, 200)
  await insertar('v2', act('Indicación de la actividad dos'), { codigo: 'U1-T1-R7', estado: 'POR_REVISAR' })
  await insertar('v3', act('Con plantilla sin voz visible', 'act-test-manual'), { codigo: 'U1-T1-R8', estado: 'POR_REVISAR' })
  const lista = async () => (await (await fetch(base + '/api/proyectos/curso-a/pipeline', { headers: h })).json()).recursos
  llamadasRevisar.length = 0
  let rs = await lista()
  assert.equal(llamadasRevisar.length, 0) // la lista no llama al servicio
  assert.deepEqual(rs.find((x) => x.id === 'v2').voz, { aplica: true, pendiente: true, cambio: false, error: false }) // revisión vigente de act-test-con-voz (de la prueba anterior)
  assert.equal('voz' in rs.find((x) => x.id === 'v3'), false) // sin revisión y sin pinta de voz
  assert.deepEqual(rs.find((x) => x.id === 'v1').voz, { aplica: true, pendiente: false, cambio: true, error: true }) // el último intento falló y el texto cambió
  // estado del recurso
  let r = await (await fetch(base + '/api/proyectos/curso-a/pipeline/recursos/v2/voz', { headers: h })).json()
  assert.equal(r.partes.actividad.aplica, true); assert.equal(r.partes.actividad.revisada, true); assert.equal(r.partes.actividad.conectable, true); assert.equal(r.partes.actividad.boton, 'Escuchar indicación'); assert.equal('manual' in r.partes.actividad, false)
  // «Revisar si tiene voz» (forzar): guarda la revisión y la lista la usa
  const revisar = (id, cuerpo) => fetch(base + '/api/proyectos/curso-a/pipeline/recursos/' + id + '/voz/revisar', { method: 'POST', headers: h, body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo) })
  const q = await revisar('v3', { parte: 'actividad' })
  assert.equal(q.status, 200); r = await q.json()
  assert.equal(llamadasRevisar.length, 1); assert.equal(llamadasRevisar[0].forzar, true)
  assert.equal(r.revision.actividad.voz, true); assert.equal(r.revision.actividad.conectable, true); assert.equal(r.revision.actividad.tipo, 'mp3'); assert.equal(r.revision.actividad.plantilla, 'act-test-manual')
  assert.equal(r.partes.actividad.aplica, true); assert.equal(r.partes.actividad.revisada, true)
  assert.equal((await pool.query("SELECT con_voz, ruta FROM plantilla_voz WHERE plantilla = 'act-test-manual'")).rows[0].ruta, 'AUDIOS/a.mp3')
  rs = await lista()
  assert.deepEqual(rs.find((x) => x.id === 'v3').voz, { aplica: true, pendiente: true, cambio: false, error: false })
  // sin botón de voz
  revisiones['act-test-manual'] = { voz: false, conectable: false, tipo: null, ruta: null, boton: null, motivo: 'No hay botón' }
  r = await (await revisar('v3')).json() // sin cuerpo
  assert.equal(r.revision.actividad.voz, false); assert.equal(r.partes.actividad.aplica, false)
  assert.equal('voz' in (await lista()).find((x) => x.id === 'v3'), false)
  // la revisión falla
  revisiones['act-test-manual'] = { voz: null, error: 'Chrome falló' }
  r = await (await revisar('v3')).json()
  assert.equal(r.revision.actividad.voz, null); assert.match(r.revision.actividad.error, /Chrome falló/)
  delete revisiones['act-test-manual']
  // parte no válida y ruta vieja de marcar
  assert.equal((await revisar('v3', { parte: 'otra' })).status, 400)
  assert.equal((await fetch(base + '/api/proyectos/curso-a/pipeline/recursos/v3/voz/marcar', { method: 'POST', headers: h, body: JSON.stringify({ parte: 'actividad', con_voz: true }) })).status, 404)
  // publicar v2 sin cuerpo: se genera la voz que falta (la revisión ya es vigente) y n8n recibe voz_url y voz_ruta; el contenido guardado no cambia
  llamadasVoz.length = 0; llamadasRevisar.length = 0; ordenesPublicar.length = 0
  const ok = await fetch(base + '/api/proyectos/curso-a/pipeline/recursos/v2/aprobar', { method: 'POST', headers: h })
  assert.equal(ok.status, 202)
  assert.equal(llamadasRevisar.length, 0); assert.equal(llamadasVoz.length, 1)
  assert.equal(llamadasVoz[0].almacenamiento.ruta, 'Cursos/Programa-X/Curso-A/Unidad-1/Tema-1/Audios')
  const url = (await leer('v2')).voz.actividad.url
  assert.equal(ordenesPublicar.length, 1)
  assert.equal(ordenesPublicar[0].actividad.contenido.voz_url, url); assert.equal(ordenesPublicar[0].actividad.contenido.voz_ruta, 'AUDIOS/a.mp3')
  const guardado = (await leer('v2')).actividad.contenido
  assert.equal('voz_url' in guardado, false); assert.equal('voz_ruta' in guardado, false)
  rs = await lista()
  assert.deepEqual(rs.find((x) => x.id === 'v2').voz, { aplica: true, pendiente: false, cambio: false, error: false })
  // publicar con la voz caída: igual se publica, con la voz anterior
  await pool.query("UPDATE pipeline_recursos SET actividad = $1::jsonb, aprobado_en = NULL WHERE id = 'v2'", [JSON.stringify(act('Indicación cambiada de la actividad dos'))])
  servicioFalla = true; ordenesPublicar.length = 0
  try { assert.equal((await fetch(base + '/api/proyectos/curso-a/pipeline/recursos/v2/aprobar', { method: 'POST', headers: h, body: JSON.stringify({ regenerar_voz: true }) })).status, 202) } finally { servicioFalla = false }
  assert.equal(ordenesPublicar[0].actividad.contenido.voz_url, url)
  assert.equal((await fetch(base + '/api/proyectos/curso-a/pipeline/recursos/v2/aprobar', { method: 'POST', headers: h, body: JSON.stringify({ regenerar_voz: 'si' }) })).status, 400)
})
