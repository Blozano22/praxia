// Voz de ElevenLabs para la «indicación» de las actividades: detección por variante, texto normalizado, generación solo al publicar
// (una vez, se reutiliza, se regenera solo si se pide), fallos que no bloquean y voz_url inyectado en COPIAS del contenido.
// El servicio de plantillas se simula con un servidor HTTP local (POST /voz); n8n también (orden de publicar).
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
const MIGRACIONES = ['001_esquema.sql', '002_bibliografia.sql', '005_asignacion_variantes.sql', '007_pipeline_plantilla.sql', '008_pipeline_contenido.sql', '009_pipeline_contenido_editado.sql', '010_pipeline_aprobacion.sql', '011_plantilla_archivo.sql', '012_banco_iconos.sql', '013_asignacion_por_unidad.sql', '014_tipo_bibliografia.sql', '015_imagen_consumo_recurso.sql', '017_partes_recurso.sql', '018_estado_previo.sql', '019_actividad_tipos.sql', '020_alerta_actividad.sql', '021_matriz_actualizada.sql', '024_curso_diseno.sql', '025_asignar_diseno.sql', '026_correcciones.sql', '027_cola_regenerar.sql', '028_cola_partes.sql', '029_permiso_h5p.sql', '030_plantilla_reemplazada.sql', '031_disenador_sin_categorias.sql', '037_entregable.sql', '038_reparar_plantilla_entregable.sql', '039_regenerando_partes.sql', '040_formato_archivo.sql', '041_imagenes_publicadas.sql', '042_entregable_formato_archivo.sql', '045_curso_disenadores.sql', '046_imagen_editada.sql', '052_voz_indicacion.sql']

let servidor, base, pool, servicio, n8nPublicar, voz, Q, sinUsuario
const llamadasVoz = []
const ordenesPublicar = []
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
  // «Servicio de plantillas» simulado: solo POST /voz. Sin voz_id elige 'voz-A'; con voz_id devuelve la misma.
  servicio = http.createServer((req, res) => {
    let cuerpo = ''
    req.on('data', (d) => { cuerpo += d })
    req.on('end', () => {
      if (req.url !== '/voz' || req.headers['x-api-key'] !== 'clave-del-servicio') { res.writeHead(401, { 'content-type': 'application/json' }); return res.end('{"error":"clave"}') }
      const b = JSON.parse(cuerpo)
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
  const html = (cuerpo) => '<html><body>' + cuerpo + '</body></html>'
  for (const [nombre, h] of [
    ['act-test-con-voz', html("<script>const a = new Audio('voz.mp3'); a.play()</script>")],
    ['act-test-sintesis', html('<script>speechSynthesis.speak(new SpeechSynthesisUtterance("hola"))</script>')],
    ['act-test-sin-voz', html('<p>sin audio</p>')],
    ['act-test-manual', html('<p>sin audio, marcada a mano</p>')]
  ]) await pool.query('INSERT INTO plantilla_subidas (nombre, html_crudo, html) VALUES ($1, $2, $2)', [nombre, h])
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

test('detección: audio propio .mp3 o speechSynthesis cuentan; un mp3 de internet o data: no; la marca manual manda', async () => {
  assert.equal(voz.htmlTieneVoz("new Audio('indicacion.mp3')"), true)
  assert.equal(voz.htmlTieneVoz('new Audio( "audio/x.mp3" )'), true)
  assert.equal(voz.htmlTieneVoz('window.speechSynthesis.speak(u)'), true)
  assert.equal(voz.htmlTieneVoz("new Audio('https://cdn.co/x.mp3')"), false)
  assert.equal(voz.htmlTieneVoz("new Audio('data:audio/mp3;base64,AAA')"), false)
  assert.equal(voz.htmlTieneVoz('<p>nada</p>'), false)
  voz.limpiarCacheVoz()
  const nombres = ['act-test-con-voz', 'act-test-sintesis', 'act-test-sin-voz', 'act-test-manual', 'no-existe']
  let m = await voz.plantillasConVoz(nombres)
  assert.deepEqual([...m], [['act-test-con-voz', true], ['act-test-sintesis', true], ['act-test-sin-voz', false], ['act-test-manual', false], ['no-existe', false]])
  await pool.query("INSERT INTO plantilla_voz (plantilla, con_voz) VALUES ('act-test-manual', true), ('act-test-sintesis', false)")
  m = await voz.plantillasConVoz(nombres)
  assert.equal(m.get('act-test-manual'), true) // marcada a mano
  assert.equal(m.get('act-test-sintesis'), false) // la marca «sin voz» gana sobre la detección
  await pool.query("DELETE FROM plantilla_voz")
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

test('prepararVoces: genera una vez, reutiliza, respeta «regenerar», conserva la voz y no bloquea si el servicio falla', async () => {
  voz.limpiarCacheVoz()
  await insertar('v1', act('<p>Lee   &amp; responde</p>'))
  const curso = { programa: 'Prog', curso: 'Cur' }
  const preparar = async (regenerar) => { const fila = await leer('v1'); const urls = await voz.prepararVoces({ fila, curso, usuarioId: ana, proyectoId: 'curso-a', regenerar }); return { fila, urls } }
  llamadasVoz.length = 0
  // sin voz todavía: una llamada, con el texto normalizado y la ruta del curso
  let r = await preparar(false)
  assert.equal(llamadasVoz.length, 1)
  assert.equal(llamadasVoz[0].texto, 'Lee & responde')
  assert.equal('voz_id' in llamadasVoz[0], false)
  assert.deepEqual(llamadasVoz[0].almacenamiento, { ruta: 'Prog/Cur/Audios/Unidad 1', nombre: 'U1-T1-R1-actividad' })
  assert.deepEqual(Object.keys(r.urls), ['actividad'])
  const url1 = r.urls.actividad
  let guardada = (await leer('v1')).voz.actividad
  assert.equal(guardada.url, url1); assert.equal(guardada.voz_id, 'voz-A'); assert.equal(guardada.texto_huella, voz.huellaTexto('Lee & responde')); assert.ok(guardada.generado_en)
  // mismo texto: no vuelve a llamar
  r = await preparar(true)
  assert.equal(llamadasVoz.length, 1); assert.equal(r.urls.actividad, url1)
  // el texto cambió y regenerar=false: no llama y conserva la voz anterior (pero queda marcada como desactualizada)
  await pool.query('UPDATE pipeline_recursos SET actividad = $1::jsonb WHERE id = $2', [JSON.stringify(act('Texto nuevo de la indicación')), 'v1'])
  r = await preparar(false)
  assert.equal(llamadasVoz.length, 1); assert.equal(r.urls.actividad, url1)
  let e = await voz.estadoVozFila(await leer('v1'))
  assert.equal(e.partes.actividad.cambio, true); assert.equal(e.resumen.cambio, true); assert.equal(e.partes.actividad.generada, true)
  // regenerar=true: llama de nuevo con la MISMA voz
  r = await preparar(true)
  assert.equal(llamadasVoz.length, 2); assert.equal(llamadasVoz[1].voz_id, 'voz-A'); assert.notEqual(r.urls.actividad, url1)
  e = await voz.estadoVozFila(await leer('v1'))
  assert.equal(e.resumen.cambio, false); assert.equal(e.resumen.pendiente, false); assert.equal(e.resumen.error, false)
  const url2 = r.urls.actividad
  // el servicio falla: no lanza, anota el error y sigue con la voz anterior
  await pool.query('UPDATE pipeline_recursos SET actividad = $1::jsonb WHERE id = $2', [JSON.stringify(act('Otro texto más')), 'v1'])
  servicioFalla = true
  try { r = await preparar(true) } finally { servicioFalla = false }
  assert.equal(llamadasVoz.length, 3); assert.equal(r.urls.actividad, url2)
  guardada = (await leer('v1')).voz.actividad
  assert.equal(guardada.url, url2); assert.ok(guardada.error && guardada.error.length <= 300); assert.ok(guardada.error_en)
  e = await voz.estadoVozFila(await leer('v1'))
  assert.equal(e.resumen.error, true)
})

test('prepararVoces: una plantilla sin voz o sin texto no llama al servicio; sin servicio nunca lanza', async () => {
  await insertar('v-sin', act('Texto', 'act-test-sin-voz'), { codigo: 'U1-T1-R2' })
  await insertar('v-vacio', act('<p> ¶ </p>'), { codigo: 'U1-T1-R3' })
  llamadasVoz.length = 0
  for (const id of ['v-sin', 'v-vacio']) assert.deepEqual(await voz.prepararVoces({ fila: await leer(id), curso: {}, usuarioId: ana, proyectoId: 'curso-a', regenerar: false }), {})
  assert.equal(llamadasVoz.length, 0)
  // sin datos de programa/curso la ruta cae en Praxia/<proyecto>
  await insertar('v-ruta', act('Texto de ruta'), { codigo: 'U1-T1-R4' })
  await voz.prepararVoces({ fila: await leer('v-ruta'), curso: {}, usuarioId: ana, proyectoId: 'curso-a', regenerar: false })
  assert.equal(llamadasVoz[0].almacenamiento.ruta, 'Praxia/curso-a/Audios/Unidad 1')
})

test('cuerpoServicioH5p pone voz_url solo en copias del contenido y quita un voz_url viejo', async () => {
  const { cuerpoServicioH5p } = await import('../src/pipeline/lanzar.js')
  const f = {
    plantilla: 'g-11-doc-v01', contenido: { titulo: 'R', voz_url: 'https://viejo.co/x.mp3' },
    actividad: { plantilla: 'act-test-con-voz', contenido: { indicacion: 'Hola' } },
    bibliografia: { plantilla: 'bib-x', contenido: { items: [] } },
    voz: { actividad: { url: 'https://s3.prueba.co/a.mp3' }, recurso: null }
  }
  const c = cuerpoServicioH5p(f)
  assert.equal(c.actividad.contenido.voz_url, 'https://s3.prueba.co/a.mp3')
  assert.equal('voz_url' in c.contenido, false) // sin voz del recurso: se quita el viejo
  assert.equal('voz_url' in c.bibliografia.contenido, false)
  assert.equal('voz_url' in f.actividad.contenido, false) // el original no se toca
  assert.equal(f.contenido.voz_url, 'https://viejo.co/x.mp3')
  assert.equal('voz_url' in cuerpoServicioH5p({ ...f, voz: null }).actividad.contenido, false)
})

test('lista del curso, estado, marca manual y publicar: voz_url viaja a n8n y no se guarda en el contenido', async () => {
  voz.limpiarCacheVoz()
  const entrar = async () => { const r = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-ova': '1' }, body: JSON.stringify({ correo: 'ana@u.co', clave: CLAVE }) }); return { cookie: (r.headers.get('set-cookie') || '').split(';')[0], 'x-ova': '1', 'content-type': 'application/json' } }
  const h = await entrar()
  assert.equal((await fetch(base + '/api/proyectos/curso-a', { method: 'PUT', headers: h, body: JSON.stringify({ id: 'curso-a', programa: 'Programa X', curso: 'Curso A', creado: Date.now(), carpetaUrl: 'https://drive.google.com/drive/folders/carpetaAna', recursos: [], guiones: [], info: {} }) })).status, 200)
  await insertar('v2', act('Indicación de la actividad dos'), { codigo: 'U1-T1-R5', estado: 'POR_REVISAR' })
  await insertar('v3', act('Con plantilla sin voz', 'act-test-manual'), { codigo: 'U1-T1-R6', estado: 'POR_REVISAR' })
  const lista = async () => (await (await fetch(base + '/api/proyectos/curso-a/pipeline', { headers: h })).json()).recursos
  let rs = await lista()
  assert.deepEqual(rs.find((x) => x.id === 'v2').voz, { aplica: true, pendiente: true, cambio: false, error: false })
  assert.equal('voz' in rs.find((x) => x.id === 'v3'), false) // plantilla sin voz: no trae el resumen
  assert.deepEqual(rs.find((x) => x.id === 'v1').voz, { aplica: true, pendiente: false, cambio: true, error: true }) // el último intento falló y el texto cambió desde la voz que quedó
  // estado del recurso
  let r = await (await fetch(base + '/api/proyectos/curso-a/pipeline/recursos/v2/voz', { headers: h })).json()
  assert.equal(r.partes.actividad.aplica, true); assert.equal(r.partes.actividad.detectada_auto, true); assert.equal(r.partes.actividad.manual, null); assert.equal(r.partes.actividad.plantilla, 'act-test-con-voz')
  // marcar a mano la variante «act-test-manual» y quitarla
  const marcar = (id, con_voz) => fetch(base + '/api/proyectos/curso-a/pipeline/recursos/' + id + '/voz/marcar', { method: 'POST', headers: h, body: JSON.stringify({ parte: 'actividad', con_voz }) })
  r = await (await marcar('v3', true)).json()
  assert.equal(r.partes.actividad.aplica, true); assert.equal(r.partes.actividad.manual, true); assert.equal(r.resumen.pendiente, true)
  assert.equal((await pool.query("SELECT con_voz FROM plantilla_voz WHERE plantilla = 'act-test-manual'")).rows[0].con_voz, true)
  r = await (await marcar('v3', false)).json()
  assert.equal(r.partes.actividad.aplica, false); assert.equal(r.partes.actividad.manual, null)
  assert.equal((await pool.query("SELECT 1 FROM plantilla_voz WHERE plantilla = 'act-test-manual'")).rowCount, 0)
  assert.equal((await fetch(base + '/api/proyectos/curso-a/pipeline/recursos/v3/voz/marcar', { method: 'POST', headers: h, body: JSON.stringify({ parte: 'otra', con_voz: true }) })).status, 400)
  // publicar v2 sin cuerpo: se genera la voz que falta y n8n recibe voz_url en la actividad; el contenido guardado no cambia
  llamadasVoz.length = 0; ordenesPublicar.length = 0
  const ok = await fetch(base + '/api/proyectos/curso-a/pipeline/recursos/v2/aprobar', { method: 'POST', headers: h })
  assert.equal(ok.status, 202)
  assert.equal(llamadasVoz.length, 1)
  assert.equal(llamadasVoz[0].almacenamiento.ruta, 'Programa X/Curso A/Audios/Unidad 1')
  const url = (await leer('v2')).voz.actividad.url
  assert.equal(ordenesPublicar.length, 1)
  assert.equal(ordenesPublicar[0].actividad.contenido.voz_url, url)
  assert.equal('voz_url' in (await leer('v2')).actividad.contenido, false)
  rs = await lista()
  assert.deepEqual(rs.find((x) => x.id === 'v2').voz, { aplica: true, pendiente: false, cambio: false, error: false })
  // publicar con un servicio caído: igual se publica
  await pool.query("UPDATE pipeline_recursos SET aprobado_en = NULL WHERE id = 'v3'")
  await pool.query("UPDATE pipeline_recursos SET actividad = $1::jsonb, aprobado_en = NULL WHERE id = 'v2'", [JSON.stringify(act('Indicación cambiada de la actividad dos'))])
  servicioFalla = true; ordenesPublicar.length = 0
  try { assert.equal((await fetch(base + '/api/proyectos/curso-a/pipeline/recursos/v2/aprobar', { method: 'POST', headers: h, body: JSON.stringify({ regenerar_voz: true }) })).status, 202) } finally { servicioFalla = false }
  assert.equal(ordenesPublicar[0].actividad.contenido.voz_url, url)
  assert.equal((await fetch(base + '/api/proyectos/curso-a/pipeline/recursos/v2/aprobar', { method: 'POST', headers: h, body: JSON.stringify({ regenerar_voz: 'si' }) })).status, 400)
})
