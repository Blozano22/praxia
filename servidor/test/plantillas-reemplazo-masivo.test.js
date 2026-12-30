// Reemplazo en masa de variantes de una categoría: todas a la vez o ninguna; los campos se comparan entre las nuevas y contra las que no se reemplazan.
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
const PUERTO_PG = 54500
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ova-pg-rm-'))
const web = fs.mkdtempSync(path.join(os.tmpdir(), 'ova-web-rm-'))
const servidorPg = new EmbeddedPostgres({ databaseDir: dir, user: 'postgres', password: 'duenio', port: PUERTO_PG, persistent: false })
const CLAVE = 'ClaveSegura123'
// Lo que escribe el build (sin categorías): 3 acordeones, una línea de tiempo, una de crucigrama y una nueva sin categoría.
const NOMBRES = ['acordeon', 'acordeon-2', 'acordeon-3', 'crucigrama', 'lineatiempo', 'nueva-plantilla']

let servidor, base, pool
let poolCerrado = false
before(async () => {
  fs.mkdirSync(path.join(web, 'plantillas-html'))
  fs.writeFileSync(path.join(web, 'index.html'), '<!doctype html><title>app</title>')
  for (const n of NOMBRES) fs.writeFileSync(path.join(web, 'plantillas-html', n + '.html'), '<html><title>{{TITULO}}</title>/*CONTENIDO*/</html>')
  fs.writeFileSync(path.join(web, 'plantillas-html', 'plantillas.json'), JSON.stringify({ marcas: { titulo: '{{TITULO}}', contenido: '/*CONTENIDO*/' }, total: NOMBRES.length, plantillas: NOMBRES.map((n) => ({ nombre: n, archivo: n + '.html' })) }))
  await servidorPg.initialise(); await servidorPg.start(); await servidorPg.createDatabase('ova')
  const dueno = new pg.Client({ connectionString: `postgres://postgres:duenio@localhost:${PUERTO_PG}/ova` })
  await dueno.connect()
  await dueno.query("CREATE ROLE ova_app LOGIN PASSWORD 'appclave' NOSUPERUSER NOBYPASSRLS")
  const sql = (f) => fs.readFileSync(path.join(aqui, '..', 'sql', f), 'utf8')
  for (const f of ['001_esquema.sql', '002_bibliografia.sql', '005_asignacion_variantes.sql', '007_pipeline_plantilla.sql', '008_pipeline_contenido.sql', '009_pipeline_contenido_editado.sql', '010_pipeline_aprobacion.sql', '011_plantilla_archivo.sql', '012_banco_iconos.sql', '013_asignacion_por_unidad.sql', '014_tipo_bibliografia.sql', '015_imagen_consumo_recurso.sql', '017_partes_recurso.sql', '018_estado_previo.sql', '019_actividad_tipos.sql', '020_alerta_actividad.sql', '021_matriz_actualizada.sql', '024_curso_diseno.sql', '025_asignar_diseno.sql', '026_correcciones.sql', '027_cola_regenerar.sql', '028_cola_partes.sql', '029_permiso_h5p.sql', '030_plantilla_reemplazada.sql', '031_disenador_sin_categorias.sql', '035_plantilla_pendiente.sql', '036_plantillas_rendimiento.sql', '037_entregable.sql', '039_regenerando_partes.sql', '040_formato_archivo.sql', '041_imagenes_publicadas.sql', '042_entregable_formato_archivo.sql', '045_curso_disenadores.sql', '045_plantilla_borradores.sql', '046_imagen_editada.sql', '046_plantilla_versiones.sql', '052_voz_indicacion.sql', '053_borrador_recurso.sql', '054_actividad_cambiada.sql', '055_actividad_separada.sql', '058_resultados.sql', '059_plantilla_versiones_permisos.sql']) await dueno.query(sql(f))
  await dueno.query(sql('001_esquema.sql')) // volver a migrar no debe repetir ni pisar el punto de partida
  await dueno.end()
  process.env.DATABASE_URL = `postgres://ova_app:appclave@localhost:${PUERTO_PG}/ova`
  process.env.JWT_SECRET = crypto.randomBytes(48).toString('hex')
  process.env.SERVICIO_PLANTILLAS_CLAVE = 'clave-del-banco' // el banco de íconos la usa por defecto con el servicio de H5P
  process.env.CARPETA_WEB = web
  process.env.PLANTILLAS_INDICE_SOLO_SUBIDAS = '0' // estas pruebas parten de un índice con las plantillas del build; la prueba de «solo subidas» lo cambia a propósito
  const { crearApp } = await import('../src/app.js')
  const db = await import('../src/db.js')
  const { hashClave } = await import('../src/seguridad.js')
  const { Q } = await import('../src/consultas.js')
  pool = db.pool
  for (const [n, c, r] of [['Admin', 'admin@u.co', ['admin', 'disenador']], ['Dani', 'dani@u.co', 'disenador'], ['Ana', 'ana@u.co', 'docente'], ['Edi', 'edi@u.co', 'editor_html'], ['Edu', 'edu@u.co', 'editor_html']]) await pool.query(Q.usuarioCrear, [n, c, await hashClave(CLAVE), [r].flat()])
  servidor = crearApp().listen(0)
  base = 'http://127.0.0.1:' + servidor.address().port
})
after(async () => {
  servidor && servidor.close()
  if (pool && !poolCerrado) await pool.end()
  await servidorPg.stop()
  for (const d of [dir, web]) fs.rmSync(d, { recursive: true, force: true })
})

async function entrar(correo) {
  const r = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-ova': '1' }, body: JSON.stringify({ correo, clave: CLAVE }) })
  const h = { cookie: (r.headers.get('set-cookie') || '').split(';')[0], 'x-ova': '1', 'content-type': 'application/json' }
  return (m, ruta, cuerpo) => fetch(base + '/api' + ruta, { method: m, headers: h, body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo) })
}
const indice = async () => (await fetch(base + '/plantillas-html/plantillas.json')).json()

const html = (datos) => '<!doctype html><html lang="es"><head><meta charset="utf-8"><!-- Formación: tecnologico --><title>{{TITULO}}</title><style>/*CSS*/</style></head><body><div id="app"></div><script>const D=/*CONTENIDO*/' + JSON.stringify(datos) + '/*FIN-CONTENIDO*/;</script></body></html>'
const BASE = { titulo: 'T', datos: [{ texto: 'a' }] }
const NUEVO = { titulo: 'T', resumen: 'r', imagen_url: 'x', datos: [{ texto: 'a', imagen_url: 'x' }] }
const esquemaDe = async (n) => (await pool.query('SELECT esquema FROM plantilla_subidas WHERE nombre = $1', [n])).rows[0].esquema

test('reemplazo en masa: de punta a punta, validaciones, atomicidad y permisos', async () => {
  const dani = await entrar('dani@u.co'), ana = await entrar('ana@u.co'), edi = await entrar('edi@u.co'), edu = await entrar('edu@u.co')
  const subir = async (u, cat) => (await (await u('POST', '/plantillas/subidas', { html: html(BASE), categoria: cat })).json()).nombre
  const v1 = await subir(dani, 'G-10'), v2 = await subir(dani, 'G-10'), v3 = await subir(dani, 'G-10')
  const sin = [v1, v2, v3].map((n) => n)
  assert.ok(v1 && v2 && v3 && v1 !== v2)
  const viejo = await esquemaDe(v1)
  const masivo = (u, archivos, soloVerificar) => u('POST', '/plantillas/subidas/reemplazo-masivo', { archivos, soloVerificar })
  // una sola de las tres con campos nuevos: no coincide con las que no se reemplazan
  let r = await masivo(dani, [{ nombre: v1, html: html(NUEVO) }])
  assert.equal(r.status, 409)
  let j = await r.json(); assert.equal(j.resultados[0].ok, false); assert.ok(j.resultados[0].sobran.some((p) => p.startsWith('resumen')))
  assert.ok(!j.resultados[0].sobran.some((p) => p.includes('imagen_url'))) // los espacios de foto no cuentan
  assert.deepEqual(await esquemaDe(v1), viejo)
  // las nuevas entre sí con campos distintos
  r = await masivo(dani, [{ nombre: v1, html: html(NUEVO) }, { nombre: v2, html: html(BASE) }, { nombre: v3, html: html(NUEVO) }])
  assert.equal(r.status, 409)
  assert.deepEqual(await esquemaDe(v1), viejo); assert.deepEqual(await esquemaDe(v3), viejo) // atomicidad: ninguna cambió
  // nombres: inexistente y duplicado
  assert.equal((await masivo(dani, [{ nombre: 'no-existe', html: html(NUEVO) }])).status, 409)
  assert.equal((await masivo(dani, [{ nombre: v1, html: html(NUEVO) }, { nombre: v1, html: html(NUEVO) }])).status, 400)
  assert.equal((await masivo(dani, [])).status, 400)
  assert.equal((await masivo(dani, [{ nombre: 'acordeon', html: html(NUEVO) }])).status, 409) // del sistema
  assert.equal((await masivo(dani, [{ nombre: v1, html: '<html>sin marcas</html>' }])).status, 409)
  // permisos
  assert.equal((await masivo(ana, [{ nombre: v1, html: html(NUEVO) }])).status, 403)
  assert.equal((await masivo(edi, [{ nombre: v1, html: html(NUEVO) }])).status, 403) // no son suyas
  // verificar no guarda
  const todas = [v1, v2, v3].map((nombre) => ({ nombre, html: html(NUEVO) }))
  r = await masivo(dani, todas, true); assert.equal(r.status, 200); assert.equal((await r.json()).verificado, true)
  assert.deepEqual(await esquemaDe(v1), viejo)
  // reemplazar todas: pasa y las tres quedan con el esquema nuevo
  r = await masivo(dani, todas); assert.equal(r.status, 200)
  j = await r.json(); assert.deepEqual(j.resultados.map((x) => x.ok), [true, true, true])
  for (const n of sin) { const e = await esquemaDe(n); assert.ok(e.includes('imagen_url:texto') && e.includes('datos[].imagen_url:texto')) }
  const aud = await pool.query("SELECT count(*)::int AS n FROM auditoria WHERE accion = 'plantilla_reemplazo_masivo'").catch(() => null)
  if (aud) assert.equal(aud.rows[0].n, 1)
  // un editor reemplaza en masa solo lo suyo
  const e1 = await subir(edi, 'G-09'), e2 = await subir(edi, 'G-09'), d1 = await subir(edu, 'G-11')
  assert.ok(e1 && e2 && d1)
  assert.equal((await masivo(edi, [e1, e2, d1].map((nombre) => ({ nombre, html: html(NUEVO) })))).status, 403) // d1 es de otra persona: nada se guarda
  assert.equal((await masivo(edi, [e1, e2].map((nombre) => ({ nombre, html: html(NUEVO) })))).status, 200)
})

test('reemplazar no cambia el autor: el admin reemplaza (suelto y en masa) y queda registrado quién', async () => {
  const edi = await entrar('edi@u.co'), admin = await entrar('admin@u.co')
  const subir = async () => (await (await edi('POST', '/plantillas/subidas', { html: html(BASE), categoria: 'G-12' })).json()).nombre
  const a = await subir(), b = await subir()
  const fila = async (n) => (await pool.query('SELECT subida_por, subida_nombre, reemplazada_nombre, reemplazada_en FROM plantilla_subidas WHERE nombre = $1', [n])).rows[0]
  const antes = await fila(a)
  assert.equal(antes.subida_nombre, 'Edi'); assert.equal(antes.reemplazada_en, null)
  assert.equal((await admin('POST', '/plantillas/subidas/reemplazo-masivo', { archivos: [a, b].map((nombre) => ({ nombre, html: html(NUEVO) })) })).status, 200)
  assert.equal((await admin('PUT', '/plantillas/subidas/' + a, { html: html(NUEVO) })).status, 200)
  for (const n of [a, b]) {
    const f = await fila(n)
    assert.equal(f.subida_nombre, 'Edi'); assert.equal(f.reemplazada_nombre, 'Admin'); assert.ok(f.reemplazada_en)
  }
  assert.equal((await fila(a)).subida_por, antes.subida_por)
  // sigue siendo suya: puede editarla
  assert.equal((await edi('PUT', '/plantillas/subidas/' + a, { html: html(NUEVO) })).status, 200)
})

test('reemplazar nunca cambia la formación: en masa con 3 formaciones y archivo de otra formación rechazado', async () => {
  const dani = await entrar('dani@u.co')
  const subir = async (formacion) => { const r = await dani('POST', '/plantillas/subidas', { html: html(NUEVO), categoria: 'G-10', formacion }); const j = await r.json(); assert.ok(r.status < 300, JSON.stringify(j)); return j.nombre }
  const formas = ['tecnologico', 'especializacion', 'profesional']
  const nombres = []
  for (const f of formas) nombres.push(await subir(f))
  const formacionDe = async (n) => (await pool.query('SELECT formacion FROM plantilla_subidas WHERE nombre = $1', [n])).rows[0].formacion
  assert.deepEqual(await Promise.all(nombres.map(formacionDe)), formas)
  // la ficha de los archivos dice «tecnologico» (como el filtro de pantalla): no debe pisar la formación de ninguna variante
  const masivo = (archivos, soloVerificar) => dani('POST', '/plantillas/subidas/reemplazo-masivo', { archivos, soloVerificar })
  const codigo = { tecnologico: 'tec', especializacion: 'esp', profesional: 'pro' }
  const buenos = nombres.map((nombre, i) => ({ nombre, html: html(NUEVO), archivo: 'g-10-' + codigo[formas[i]] + '-v01.html' }))
  assert.equal((await masivo(buenos)).status, 200)
  assert.deepEqual(await Promise.all(nombres.map(formacionDe)), formas)
  // el reemplazo individual tampoco la cambia, aunque se pida otra
  assert.equal((await dani('PUT', '/plantillas/subidas/' + nombres[2], { html: html(NUEVO), formacion: 'tecnologico' })).status, 200)
  assert.equal(await formacionDe(nombres[2]), 'profesional')
  // archivo con código de otra formación que la variante destino: rechazado y no se guarda nada
  const malos = [buenos[0], { ...buenos[1], archivo: 'g-10-pro-v01.html' }, buenos[2]]
  const r = await masivo(malos, true)
  assert.equal(r.status, 409)
  const j = await r.json()
  assert.deepEqual(j.resultados.map((x) => x.ok), [true, false, true])
  assert.match(j.resultados[1].error, /formación profesional/)
  assert.equal((await masivo(malos)).status, 409)
  assert.deepEqual(await Promise.all(nombres.map(formacionDe)), formas)
})

test('una variante puede tener fotos que las demás no tienen; las fotos fijas en el código no se aceptan', async () => {
  const dani = await entrar('dani@u.co')
  const FOTO = 'https://diepo.sfo3.digitaloceanspaces.com/Banco-Imagenes-DIEPO/IMG-0428.jpg'
  const conFoto = { ...BASE, imagen: 'Una foto', imagen_url: FOTO }
  const fija = (datos) => html(datos).replace('<div id="app">', '<div id="app"><img src="' + FOTO + '">')
  const subir = (h) => dani('POST', '/plantillas/subidas', { html: h, categoria: 'G-07' })
  const v1 = (await (await subir(html(BASE))).json()).nombre
  let r = await subir(html(conFoto)); assert.equal(r.status, 201, 'un campo de foto de más no impide subirla')
  const v2 = (await r.json()).nombre
  // foto fija: ni al subir, ni en la vista previa, ni al reemplazar, y nada se guarda
  r = await subir(fija(BASE)); assert.equal(r.status, 400)
  let j = await r.json(); assert.match(j.error, /fotos fijas/); assert.deepEqual(j.fotosFijas, [FOTO])
  assert.equal((await dani('POST', '/plantillas/subidas/previa', { html: fija(BASE), categoria: 'G-07' })).status, 400)
  assert.equal((await dani('PUT', '/plantillas/subidas/' + v1, { html: fija(BASE) })).status, 400)
  r = await dani('POST', '/plantillas/subidas/reemplazo-masivo', { archivos: [{ nombre: v1, html: fija(BASE) }] })
  assert.equal(r.status, 409); assert.match((await r.json()).resultados[0].error, /fotos fijas/)
  // la que ya las traía se puede corregir: solo se avisa
  await pool.query('UPDATE plantilla_subidas SET html_crudo = $2 WHERE nombre = $1', [v1, fija(BASE)])
  r = await dani('PUT', '/plantillas/subidas/' + v1, { html: fija(BASE) }); assert.equal(r.status, 200)
  j = await r.json(); assert.match(j.avisos[0], /fotos fijas/); assert.deepEqual(j.uso, { cursos: 0, recursos: 0 })
  // quitar un espacio de foto que la variante tenía: se avisa
  r = await dani('POST', '/plantillas/subidas/previa', { html: html(BASE), categoria: 'G-07', reemplaza: v2 })
  j = await r.json(); assert.equal(j.esquema.coincide, true); assert.match(j.avisos[0], /imagen_url/)
  // el índice que lee n8n no la da por distinta
  const cat = (await indice()).categorias.find((c) => c.id === 'G-07')
  assert.deepEqual(cat.variantes.map((v) => v.esquema_ok), [true, true])
})

test('fotosFijas: una imagen incrustada grande no detiene el servidor', async () => {
  const { fotosFijas } = await import('../src/plantillas/subidas.js')
  const base64 = 'iVBORw0KGgoAAAANSUhEUgAA'.repeat(20000) // 480 KB seguidos
  const foto = 'https://diepo.sfo3.cdn.digitaloceanspaces.com/Cursos/A/f.jpg'
  const inicio = performance.now()
  assert.deepEqual(fotosFijas('<img src="data:image/png;base64,' + base64 + '"><img src="' + foto + '">'), [foto])
  assert.ok(performance.now() - inicio < 1000, 'tardó ' + Math.round(performance.now() - inicio) + ' ms')
})

test('fotosFijas: qué cuenta y qué no', async () => {
  const { fotosFijas } = await import('../src/plantillas/subidas.js')
  const B = 'https://diepo.sfo3.digitaloceanspaces.com/Banco-Imagenes-DIEPO/'
  assert.equal(fotosFijas("var B = '" + B + "IMG-'; x.src = B + n").length, 1)
  assert.equal(fotosFijas('a{background:url(https://diepo.sfo3.cdn.digitaloceanspaces.com/Cursos/A/f.jpg)}').length, 1)
  assert.equal(fotosFijas('{"f":"https:\\/\\/diepo.sfo3.digitaloceanspaces.com\\/Cursos\\/A\\/f.jpg"}').length, 1)
  assert.deepEqual(fotosFijas("const IMAGEN_EJEMPLO = '" + B + "IMG-1.jpg'; /* " + B + "IMG-2.jpg */ <!-- " + B + "IMG-3.jpg --> /*CONTENIDO*/{\"a\":\"" + B + "IMG-4.jpg\"}/*FIN-CONTENIDO*/ https://diepo.sfo3.digitaloceanspaces.com/logos/a.png"), [])
})
