// Categorías de las plantillas HTML (para n8n): cada categoría (ID del catálogo + nombre) reúne variantes; el índice público sale agrupado
// sin romper lo que n8n ya lee, y si la base de datos falla se entrega el archivo del build tal cual.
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
const PUERTO_PG = 54339
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ova-pg-cat-'))
const web = fs.mkdtempSync(path.join(os.tmpdir(), 'ova-web-cat-'))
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
  for (const [n, c, r] of [['Admin', 'admin@u.co', ['admin', 'disenador']], ['Dani', 'dani@u.co', ['admin', 'disenador']], ['Dora', 'dora@u.co', 'disenador'], ['Ana', 'ana@u.co', 'docente'], ['Edi', 'edi@u.co', 'editor_html'], ['Edu', 'edu@u.co', 'editor_html']]) await pool.query(Q.usuarioCrear, [n, c, await hashClave(CLAVE), [r].flat()])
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

test('punto de partida: el catálogo ya está creado, las plantillas de nombre inequívoco ya tienen categoría y migrar de nuevo no lo repite', async () => {
  const dani = await entrar('dani@u.co')
  const j = await (await dani('GET', '/plantillas/categorias')).json()
  assert.equal(j.categorias.length, 13); assert.deepEqual(j.categorias.find((c) => c.id === 'G-09'), { id: 'G-09', nombre: 'Acordeón', tipo: 'recurso' })
  assert.equal(j.asignaciones.acordeon, 'G-09'); assert.equal(j.asignaciones['lineatiempo-3'], 'G-12')
  assert.equal(j.asignaciones.crucigrama, undefined) // sin ID en el catálogo: queda sin categoría
  assert.deepEqual(j.plantillas, NOMBRES) // las que publicó el build
})

test('quién puede: ver, cualquiera que vea las plantillas; cambiar, quien las revisa (diseñador y administrador), y sin sesión nada', async () => {
  assert.equal((await fetch(base + '/api/plantillas/categorias', { headers: { 'x-ova': '1' } })).status, 401)
  const ana = await entrar('ana@u.co')
  assert.equal((await ana('GET', '/plantillas/categorias')).status, 403) // el docente no ve las plantillas HTML
  assert.equal((await ana('POST', '/plantillas/categorias', { id: 'G-20', nombre: 'Nueva' })).status, 403)
  assert.equal((await ana('PUT', '/plantillas/asignacion/crucigrama', { categoria: 'G-09' })).status, 403)
  assert.equal((await ana('DELETE', '/plantillas/categorias/G-09')).status, 403)
})

test('crear, renombrar, asignar, quitar y borrar una categoría; todo se valida', async () => {
  const dani = await entrar('dani@u.co')
  const admin = await entrar('admin@u.co')
  assert.equal((await dani('POST', '/plantillas/categorias', { id: 'g-20', nombre: 'x' })).status, 400) // el ID es del catálogo: letras mayúsculas, guion y números
  assert.equal((await dani('POST', '/plantillas/categorias', { id: 'G-20', nombre: '   ' })).status, 400)
  assert.equal((await dani('POST', '/plantillas/categorias', { id: 'G-20', nombre: 'Crucigrama', extra: 1 })).status, 400)
  assert.equal((await dani('POST', '/plantillas/categorias', { id: 'G-20', nombre: 'Crucigrama' })).status, 201)
  assert.equal((await admin('POST', '/plantillas/categorias', { id: 'G-20', nombre: 'Otra' })).status, 409) // ya existe
  assert.equal((await dani('PUT', '/plantillas/categorias/G-20', { nombre: 'Crucigrama interactivo' })).status, 200)
  assert.equal((await dani('PUT', '/plantillas/categorias/G-99', { nombre: 'No existe' })).status, 404)
  assert.equal((await dani('PUT', '/plantillas/asignacion/crucigrama', { categoria: 'G-20' })).status, 200)
  assert.equal((await dani('PUT', '/plantillas/asignacion/crucigrama', { categoria: 'G-77' })).status, 404) // categoría inexistente
  assert.equal((await dani('PUT', '/plantillas/asignacion/Mala Plantilla', { categoria: 'G-20' })).status, 400)
  assert.equal((await dani('PUT', '/plantillas/asignacion/nueva-plantilla', { categoria: 'G-09' })).status, 200) // una variante nueva de acordeón
  const j = await (await admin('GET', '/plantillas/categorias')).json()
  assert.equal(j.categorias.find((c) => c.id === 'G-20').nombre, 'Crucigrama interactivo'); assert.equal(j.asignaciones.crucigrama, 'G-20')
  assert.equal((await dani('PUT', '/plantillas/asignacion/nueva-plantilla', { categoria: null })).status, 200) // quitarla
  assert.equal((await (await admin('GET', '/plantillas/categorias')).json()).asignaciones['nueva-plantilla'], undefined)
  const aud = (await pool.query("SELECT accion FROM auditoria WHERE accion LIKE 'plantilla_categoria%'")).rows.map((x) => x.accion)
  assert.ok(aud.includes('plantilla_categoria_crear') && aud.includes('plantilla_categoria_asignar'))
})

test('el índice público sale agrupado por categoría, sin sesión, y conserva lo que n8n ya leía', async () => {
  const j = await indice()
  // lo de siempre
  assert.equal(j.total, NOMBRES.length); assert.equal(j.marcas.contenido, '/*CONTENIDO*/'); assert.deepEqual(j.plantillas.map((p) => p.nombre), NOMBRES)
  assert.ok(j.plantillas.every((p) => p.archivo === p.nombre + '.html'))
  // lo nuevo
  assert.equal(j.plantillas.find((p) => p.nombre === 'acordeon-2').id_catalogo, 'G-09')
  const acordeon = j.categorias.find((c) => c.id === 'G-09')
  assert.deepEqual(acordeon.variantes.map((v) => v.nombre), ['acordeon', 'acordeon-2', 'acordeon-3'])
  assert.equal(acordeon.nombre, 'Acordeón')
  assert.deepEqual(j.categorias.find((c) => c.id === 'G-20').variantes.map(({ nombre, archivo }) => ({ nombre, archivo })), [{ nombre: 'crucigrama', archivo: 'crucigrama.html' }])
  assert.deepEqual(j.sin_categoria.map((p) => p.nombre), ['nueva-plantilla']) // la que se dejó sin categoría
  assert.equal(j.categorias.find((c) => c.id === 'G-01').variantes.length, 0) // categoría sin variantes todavía
})

// Las categorías del catálogo sirven a varias formaciones, y en ellas cada variante debe decir a cuál pertenece: por defecto la ficha dice «Tecnológico».
const PLANTILLA = (extra = '') => '<!doctype html><html lang="es"><head><meta charset="utf-8"><!-- Formación: tecnologico --><title>{{TITULO}}</title><style>/*CSS*/</style></head><body><div id="app"></div><script>const D=/*CONTENIDO*/;</script>' + extra + '</body></html>'

test('subir una plantilla desde la pantalla: se arma como las del build, queda en el índice con su categoría y se entrega aislada', async () => {
  const dani = await entrar('dani@u.co')
  const r = await dani('POST', '/plantillas/subidas', { nombre: 'tarjetas-repaso', html: PLANTILLA(), categoria: 'G-10' })
  assert.equal(r.status, 201)
  const j = await (await dani('GET', '/plantillas/categorias')).json()
  assert.ok(j.plantillas.includes('tarjetas-repaso')); assert.equal(j.asignaciones['tarjetas-repaso'], 'G-10'); assert.ok(j.subidas['tarjetas-repaso'])
  // la descarga n8n: sin sesión, armada (estilos incrustados, marcas intactas) y con el aislamiento
  const h = await fetch(base + '/plantillas-html/tarjetas-repaso.html')
  assert.equal(h.status, 200)
  assert.match(h.headers.get('content-type'), /text\/html/)
  assert.match(h.headers.get('content-security-policy'), /sandbox/); assert.doesNotMatch(h.headers.get('content-security-policy'), /allow-same-origin/)
  assert.equal(h.headers.get('access-control-allow-origin'), '*')
  const html = await h.text()
  assert.ok(html.includes('{{TITULO}}') && html.includes('/*CONTENIDO*/')); assert.equal(html.includes('/*CSS*/'), false)
  // el índice público la suma y la agrupa
  const ix = await indice()
  const p = ix.plantillas.find((x) => x.nombre === 'tarjetas-repaso')
  assert.deepEqual([p.archivo, p.id_catalogo, p.subida], ['tarjetas-repaso.html', 'G-10', true])
  assert.deepEqual(ix.categorias.find((c) => c.id === 'G-10').variantes.map(({ nombre, archivo }) => ({ nombre, archivo })), [{ nombre: 'tarjetas-repaso', archivo: 'tarjetas-repaso.html' }])
  assert.equal(ix.total, NOMBRES.length + 1)
})

test('una plantilla subida que no cumple las reglas del build se rechaza con el motivo; no pisa las del sistema; solo la sube quien revisa', async () => {
  const dani = await entrar('dani@u.co')
  const ana = await entrar('ana@u.co')
  const subir = (cuerpo) => dani('POST', '/plantillas/subidas', cuerpo)
  const motivo = async (r) => (await r.json()).error
  assert.match(await motivo(await subir({ nombre: 'sin-html', html: 'solo texto {{TITULO}} /*CONTENIDO*/' })), /<html>/)
  assert.match(await motivo(await subir({ nombre: 'sin-titulo', html: '<html><body>/*CONTENIDO*/</body></html>' })), /\{\{TITULO\}\} y tiene 0/)
  assert.match(await motivo(await subir({ nombre: 'sin-contenido', html: '<html><title>{{TITULO}}</title></html>' })), /CONTENIDO\*\/ y tiene 0/)
  assert.match(await motivo(await subir({ nombre: 'doble-titulo', html: PLANTILLA('<h1>{{TITULO}}</h1>') })), /\{\{TITULO\}\} y tiene 2/)
  assert.match(await motivo(await subir({ nombre: 'marca-interna', html: PLANTILLA('<i>/*TEMA*/</i><i>/*TEMA*/</i>') })), /sin reemplazar \/\*TEMA\*\//)
  assert.equal((await subir({ nombre: 'enorme', html: PLANTILLA('x'.repeat(1700 * 1024)) })).status, 400) // más de 1,5 MB
  assert.equal((await subir({ nombre: 'Mal Nombre', html: PLANTILLA() })).status, 400)
  assert.equal((await subir({ nombre: 'ok-pero', html: PLANTILLA(), categoria: 'G-77' })).status, 404) // categoría inexistente
  assert.equal((await subir({ nombre: 'acordeon', html: PLANTILLA() })).status, 409) // es una del sistema
  assert.equal((await subir({ nombre: 'plantillas', html: PLANTILLA() })).status, 409) // reservado
  assert.equal((await subir({ nombre: 'tarjetas-repaso', html: PLANTILLA() })).status, 409) // ya subida: se usa Reemplazar
  assert.equal((await ana('POST', '/plantillas/subidas', { nombre: 'de-ana', html: PLANTILLA() })).status, 403)
  assert.equal((await fetch(base + '/api/plantillas/subidas', { method: 'POST', headers: { 'x-ova': '1', 'content-type': 'application/json' }, body: '{}' })).status, 401)
  assert.equal((await fetch(base + '/plantillas-html/sin-html.html')).status, 404) // lo rechazado no quedó publicado
})

test('reemplazar y eliminar una plantilla subida; las del sistema no se tocan desde aquí', async () => {
  const dani = await entrar('dani@u.co')
  assert.equal((await dani('PUT', '/plantillas/subidas/tarjetas-repaso', { html: PLANTILLA('<p id="v2">segunda versión</p>') })).status, 200)
  assert.match(await (await fetch(base + '/plantillas-html/tarjetas-repaso.html')).text(), /segunda versión/)
  assert.equal((await dani('PUT', '/plantillas/subidas/tarjetas-repaso', { html: '<html>sin marcas</html>' })).status, 400)
  assert.match(await (await fetch(base + '/plantillas-html/tarjetas-repaso.html')).text(), /segunda versión/) // el intento malo no cambió nada
  assert.equal((await dani('PUT', '/plantillas/subidas/acordeon', { html: PLANTILLA() })).status, 404)
  assert.equal((await dani('DELETE', '/plantillas/subidas/acordeon')).status, 404)
  assert.equal((await dani('DELETE', '/plantillas/subidas/tarjetas-repaso')).status, 200)
  assert.equal((await fetch(base + '/plantillas-html/tarjetas-repaso.html')).status, 404)
  const j = await (await dani('GET', '/plantillas/categorias')).json()
  assert.equal(j.plantillas.includes('tarjetas-repaso'), false); assert.equal(j.asignaciones['tarjetas-repaso'], undefined)
  assert.equal((await indice()).plantillas.some((p) => p.nombre === 'tarjetas-repaso'), false)
})

test('cada categoría es de un tipo: «recurso» o «actividad» de autoaprendizaje; se elige al crearla, se puede cambiar y sale en el índice', async () => {
  const dani = await entrar('dani@u.co')
  // sin decir el tipo, es un recurso
  assert.equal((await dani('POST', '/plantillas/categorias', { id: 'G-30', nombre: 'Otro recurso' })).status, 201)
  assert.equal((await dani('POST', '/plantillas/categorias', { id: 'ACT-01', nombre: 'Crucigrama', tipo: 'actividad' })).status, 201)
  assert.equal((await dani('POST', '/plantillas/categorias', { id: 'ACT-02', nombre: 'Mala', tipo: 'juego' })).status, 400) // solo los tres tipos
  assert.equal((await dani('POST', '/plantillas/categorias', { id: 'BIB-01', nombre: 'Bibliografía', tipo: 'bibliografia' })).status, 201)
  let j = await (await dani('GET', '/plantillas/categorias')).json()
  assert.equal(j.categorias.find((c) => c.id === 'G-30').tipo, 'recurso'); assert.equal(j.categorias.find((c) => c.id === 'ACT-01').tipo, 'actividad')
  assert.equal((await dani('PUT', '/plantillas/asignacion/crucigrama', { categoria: 'ACT-01' })).status, 200)
  // cambiar solo el tipo conserva el nombre; cambiar solo el nombre conserva el tipo; una petición vacía se rechaza
  assert.equal((await dani('PUT', '/plantillas/categorias/G-30', { tipo: 'actividad' })).status, 200)
  assert.equal((await dani('PUT', '/plantillas/categorias/G-30', { nombre: 'Otra actividad' })).status, 200)
  assert.equal((await dani('PUT', '/plantillas/categorias/G-30', {})).status, 400)
  j = await (await dani('GET', '/plantillas/categorias')).json()
  assert.deepEqual(j.categorias.find((c) => c.id === 'G-30'), { id: 'G-30', nombre: 'Otra actividad', tipo: 'actividad' })
  // el índice público lo trae por categoría y por plantilla
  const ix = await indice()
  assert.equal(ix.categorias.find((c) => c.id === 'ACT-01').tipo, 'actividad'); assert.equal(ix.categorias.find((c) => c.id === 'BIB-01').tipo, 'bibliografia')
  assert.deepEqual([ix.plantillas.find((p) => p.nombre === 'crucigrama').tipo, ix.plantillas.find((p) => p.nombre === 'acordeon').tipo, ix.plantillas.find((p) => p.nombre === 'nueva-plantilla').tipo], ['actividad', 'recurso', null])
  assert.equal((await dani('DELETE', '/plantillas/categorias/ACT-01')).status, 200)
  assert.equal((await dani('DELETE', '/plantillas/categorias/G-30')).status, 200)
})

test('quitar de n8n una plantilla del sistema (y volver a mostrarla) sin tocar el código; las subidas se eliminan, no se ocultan', async () => {
  const dani = await entrar('dani@u.co')
  const ana = await entrar('ana@u.co')
  assert.equal((await fetch(base + '/plantillas-html/acordeon-3.html')).status, 200)
  assert.equal((await ana('PUT', '/plantillas/ocultas/acordeon-3', { oculta: true })).status, 403)
  assert.equal((await dani('PUT', '/plantillas/ocultas/no-existe', { oculta: true })).status, 404)
  assert.equal((await dani('PUT', '/plantillas/ocultas/acordeon-3', { oculta: 'si' })).status, 400)
  assert.equal((await dani('PUT', '/plantillas/ocultas/acordeon-3', { oculta: true })).status, 200)
  // ya no se ofrece a n8n: ni en el índice (plantillas, categoría ni total) ni en la descarga
  let ix = await indice()
  assert.equal(ix.plantillas.some((p) => p.nombre === 'acordeon-3'), false); assert.equal(ix.total, NOMBRES.length - 1)
  assert.deepEqual(ix.categorias.find((c) => c.id === 'G-09').variantes.map((v) => v.nombre), ['acordeon', 'acordeon-2'])
  assert.equal((await fetch(base + '/plantillas-html/acordeon-3.html')).status, 404)
  assert.equal((await fetch(base + '/plantillas-html/acordeon-2.html')).status, 200) // las demás siguen
  // la pantalla la sigue viendo (para poder volver a mostrarla)
  const j = await (await dani('GET', '/plantillas/categorias')).json()
  assert.deepEqual(j.ocultas, ['acordeon-3']); assert.ok(j.plantillas.includes('acordeon-3'))
  // a una subida no se le aplica: se elimina
  assert.equal((await dani('POST', '/plantillas/subidas', { nombre: 'subida-x', html: PLANTILLA() })).status, 201)
  assert.equal((await dani('PUT', '/plantillas/ocultas/subida-x', { oculta: true })).status, 404)
  assert.equal((await dani('DELETE', '/plantillas/subidas/subida-x')).status, 200)
  // volver a mostrarla
  assert.equal((await dani('PUT', '/plantillas/ocultas/acordeon-3', { oculta: false })).status, 200)
  ix = await indice()
  assert.equal(ix.plantillas.some((p) => p.nombre === 'acordeon-3'), true); assert.equal(ix.total, NOMBRES.length)
  assert.equal((await fetch(base + '/plantillas-html/acordeon-3.html')).status, 200)
  assert.deepEqual((await (await dani('GET', '/plantillas/categorias')).json()).ocultas, [])
})

test('eliminar una plantilla del sistema: sale de la pantalla y de n8n, sin vuelta atrás desde la pantalla', async () => {
  const dani = await entrar('dani@u.co')
  const ana = await entrar('ana@u.co')
  assert.equal((await ana('DELETE', '/plantillas/sistema/acordeon-3')).status, 403)
  assert.equal((await dani('DELETE', '/plantillas/sistema/no-existe')).status, 404)
  assert.equal((await dani('DELETE', '/plantillas/sistema/acordeon-3')).status, 200)
  const j = await (await dani('GET', '/plantillas/categorias')).json()
  assert.equal(j.plantillas.includes('acordeon-3'), false); assert.equal(j.ocultas.includes('acordeon-3'), false)
  assert.equal((await indice()).plantillas.some((p) => p.nombre === 'acordeon-3'), false)
  assert.equal((await fetch(base + '/plantillas-html/acordeon-3.html')).status, 404)
  // «mostrar» no la trae de vuelta
  assert.equal((await dani('PUT', '/plantillas/ocultas/acordeon-3', { oculta: false })).status, 200)
  assert.equal((await fetch(base + '/plantillas-html/acordeon-3.html')).status, 404)
})

test('una plantilla puede traer su contenido de ejemplo entre /*CONTENIDO*/ y /*FIN-CONTENIDO*/: n8n recibe la marca sola y la vista previa usa el ejemplo', async () => {
  const dani = await entrar('dani@u.co')
  const con = (cuerpo) => '<!doctype html><html lang="es"><head><meta charset="utf-8"><title>{{TITULO}}</title></head><body><script type="application/json" id="contenido">/*CONTENIDO*/' + cuerpo + '/*FIN-CONTENIDO*/</script></body></html>'
  assert.equal((await dani('POST', '/plantillas/subidas', { nombre: 'con-ejemplo', html: con('{ "titulo": "Mi ejemplo", "texto": "uno </script> dos" }') })).status, 201)
  const servida = await (await fetch(base + '/plantillas-html/con-ejemplo.html')).text()
  assert.ok(servida.includes('/*CONTENIDO*/</script>') && !servida.includes('Mi ejemplo') && !servida.includes('FIN-CONTENIDO'))
  const ej = (await (await dani('GET', '/plantillas/subidas/con-ejemplo/ejemplo')).json()).html
  assert.ok(ej.includes('Mi ejemplo') && !ej.includes('{{TITULO}}') && !ej.includes('/*CONTENIDO*/') && !ej.includes('uno </script>'))
  // enlace público para VER la plantilla con su ejemplo (sin sesión, aislado); el de n8n sigue siendo el esqueleto
  const ver = await fetch(base + '/plantillas-html/ver/con-ejemplo')
  assert.equal(ver.status, 200)
  assert.match(ver.headers.get('content-security-policy'), /sandbox/); assert.doesNotMatch(ver.headers.get('content-security-policy'), /allow-same-origin/)
  const vh = await ver.text()
  assert.ok(vh.includes('Mi ejemplo') && !vh.includes('{{TITULO}}') && !vh.includes('/*CONTENIDO*/'))
  assert.equal((await fetch(base + '/plantillas-html/ver/con-ejemplo.html')).status, 200)
  assert.equal((await fetch(base + '/plantillas-html/ver/no-existe')).status, 404)
  const lista = (await (await dani('GET', '/plantillas/categorias')).json()).subidas
  assert.equal(lista['con-ejemplo'].ejemplo, true)
  assert.equal((await dani('POST', '/plantillas/subidas', { nombre: 'ej-malo', html: con('{ no es json }') })).status, 400)
  assert.equal((await dani('POST', '/plantillas/subidas', { nombre: 'ej-lista', html: con('[1,2]') })).status, 400)
  // sin ejemplo: la vista previa no tiene HTML propio
  assert.equal((await dani('POST', '/plantillas/subidas', { nombre: 'sin-ejemplo', html: PLANTILLA() })).status, 201)
  assert.equal((await (await dani('GET', '/plantillas/subidas/sin-ejemplo/ejemplo')).json()).html, null)
  assert.equal((await fetch(base + '/plantillas-html/ver/sin-ejemplo')).status, 404) // sin ejemplo no hay nada que mostrar
  assert.equal((await (await dani('GET', '/plantillas/categorias')).json()).subidas['sin-ejemplo'].ejemplo, false)
  assert.equal((await dani('GET', '/plantillas/subidas/no-hay/ejemplo')).status, 404)
  // descarga: el archivo original, byte a byte
  const orig = con('{ "titulo": "Mi ejemplo", "texto": "uno </script> dos" }')
  const dl = await dani('GET', '/plantillas/subidas/con-ejemplo/original')
  assert.equal(dl.status, 200)
  assert.equal(await dl.text(), orig)
  assert.match(dl.headers.get('content-disposition'), /attachment; filename="con-ejemplo\.html"/)
  assert.equal(dl.headers.get('x-content-type-options'), 'nosniff')
  assert.equal(dl.headers.get('cache-control'), 'no-store')
  assert.equal((await dani('GET', '/plantillas/subidas/no-hay/original')).status, 404)
  assert.equal((await fetch(base + '/api/plantillas/subidas/con-ejemplo/original', { headers: { 'x-ova': '1' } })).status, (await fetch(base + '/api/plantillas/subidas/con-ejemplo/ejemplo', { headers: { 'x-ova': '1' } })).status)
  for (const n of ['con-ejemplo', 'sin-ejemplo']) assert.equal((await dani('DELETE', '/plantillas/subidas/' + n)).status, 200)
})

test('el nombre de una plantilla subida sale del ID de la categoría y del orden de subida (g-09-tec-v01, g-09-tec-v02… en una categoría compartida cada formación numera las suyas) y el número no se reutiliza', async () => {
  const dani = await entrar('dani@u.co')
  const ana = await entrar('ana@u.co')
  const sube = (cuerpo) => dani('POST', '/plantillas/subidas', { html: PLANTILLA(), ...cuerpo })
  const r1 = await sube({ categoria: 'G-09' })
  assert.equal(r1.status, 201); assert.equal((await r1.json()).nombre, 'g-09-tec-v01')
  assert.equal((await (await sube({ categoria: 'G-09' })).json()).nombre, 'g-09-tec-v02')
  assert.equal((await (await sube({ categoria: 'G-01' })).json()).nombre, 'g-01-tec-v01') // cada categoría lleva su propia cuenta
  // se entrega con ese nombre y queda en su categoría
  assert.equal((await fetch(base + '/plantillas-html/g-09-tec-v01.html')).status, 200)
  const j = await (await dani('GET', '/plantillas/categorias')).json()
  assert.equal(j.asignaciones['g-09-tec-v01'], 'G-09')
  // al eliminar no se reutiliza el número
  assert.equal((await dani('DELETE', '/plantillas/subidas/g-09-tec-v02')).status, 200)
  assert.equal((await (await sube({ categoria: 'G-09' })).json()).nombre, 'g-09-tec-v03')
  // sin categoría ni nombre no hay de dónde sacar el nombre; sin permiso, tampoco
  assert.equal((await sube({})).status, 400)
  assert.equal((await ana('POST', '/plantillas/subidas', { html: PLANTILLA(), categoria: 'G-09' })).status, 403)
  // quien manda el nombre a mano lo conserva, y si ya existe el nombre automático se pasa al siguiente
  assert.equal((await sube({ nombre: 'g-09-tec-v04', categoria: 'G-09' })).status, 201)
  assert.equal((await (await sube({ categoria: 'G-09' })).json()).nombre, 'g-09-tec-v05')
  for (const n of ['g-09-tec-v01', 'g-09-tec-v03', 'g-09-tec-v04', 'g-09-tec-v05', 'g-01-tec-v01']) assert.equal((await dani('DELETE', '/plantillas/subidas/' + n)).status, 200)
})

test('rol «editor_html»: ve la galería y sube variantes con vista previa, pero no ve las categorías para n8n ni aprueba, rechaza o manda a revisión', async () => {
  const edi = await entrar('edi@u.co')
  const ana = await entrar('ana@u.co')
  const dani = await entrar('dani@u.co')
  const html = PLANTILLA()
  // permisos: ve las plantillas y sube; no tiene los de revisar, corregir ni el de ver «Categorías para n8n»
  const yo = await (await edi('GET', '/auth/yo')).json()
  assert.ok(yo.roles.includes('editor_html'))
  assert.ok(yo.permisos.includes('plantillas.ver') && yo.permisos.includes('plantillas.subir'))
  for (const p of ['plantillas.revisar', 'plantillas.corregir', 'plantillas.categorias']) assert.equal(yo.permisos.includes(p), false, p)
  const yoDani = await (await dani('GET', '/auth/yo')).json()
  assert.ok(yoDani.permisos.includes('plantillas.categorias')); assert.equal((await (await ana('GET', '/auth/yo')).json()).permisos.includes('plantillas.categorias'), false) // el docente no ve nada de las plantillas
  // ve la galería (categorías, revisiones) en solo lectura
  assert.equal((await edi('GET', '/plantillas/categorias')).status, 200)
  assert.equal((await edi('GET', '/plantillas/revisiones')).status, 200)
  // vista previa antes de subir: valida y devuelve el nombre que le tocaría, sin guardar nada
  const previa = await edi('POST', '/plantillas/subidas/previa', { html, categoria: 'G-09' })
  assert.equal(previa.status, 200)
  const pj = await previa.json()
  assert.equal(pj.ok, true); assert.equal(pj.conEjemplo, false); assert.match(pj.nombre, /^g-09-tec-v\d\d$/); assert.ok(pj.html.includes('<html'))
  assert.equal((await fetch(base + '/plantillas-html/' + pj.nombre + '.html')).status, 404) // la previa no guarda
  const conEj = '<!doctype html><html lang="es"><head><meta charset="utf-8"><title>{{TITULO}}</title></head><body><script type="application/json" id="contenido">/*CONTENIDO*/{"titulo":"Con ejemplo"}/*FIN-CONTENIDO*/</script></body></html>'
  const pj2 = await (await edi('POST', '/plantillas/subidas/previa', { html: conEj })).json()
  assert.equal(pj2.conEjemplo, true); assert.ok(pj2.html.includes('Con ejemplo')); assert.equal(pj2.nombre, null)
  assert.equal((await edi('POST', '/plantillas/subidas/previa', { html: '<html><body>sin marcas</body></html>' })).status, 400)
  assert.equal((await edi('POST', '/plantillas/subidas/previa', { html, categoria: 'Z-99' })).status, 404)
  assert.equal((await ana('POST', '/plantillas/subidas/previa', { html, categoria: 'G-09' })).status, 403)
  // sube: queda con el nombre automático y en la categoría elegida
  const sube = await edi('POST', '/plantillas/subidas', { html, categoria: 'G-09' })
  assert.equal(sube.status, 201); const nombre = (await sube.json()).nombre
  assert.equal(nombre, pj.nombre) // el nombre que anunció la vista previa es el que se le da
  assert.equal((await fetch(base + '/plantillas-html/' + nombre + '.html')).status, 200)
  // lo demás sigue siendo de quien revisa: categorías, asignación, ocultar y eliminar las del sistema (lo propio se cambia, ver la prueba siguiente)
  assert.equal((await edi('POST', '/plantillas/categorias', { id: 'G-77', nombre: 'Nueva' })).status, 403)
  assert.equal((await edi('PUT', '/plantillas/asignacion/acordeon', { categoria: 'G-09' })).status, 403)
  assert.equal((await edi('PUT', '/plantillas/ocultas/acordeon-3', { oculta: true })).status, 403)
  assert.equal((await edi('DELETE', '/plantillas/sistema/acordeon-3')).status, 403)
  // no puede aprobar, rechazar, mandar a revisión ni marcar como corregida
  for (const estado of ['aprobada', 'rechazada', 'revision', 'corregida']) assert.equal((await edi('POST', '/plantillas/revisiones', { plantilla: 'acordeon', estado, observacion: 'x' })).status, 403, estado)
  assert.equal((await dani('DELETE', '/plantillas/subidas/' + nombre)).status, 200)
})

test('formaciones por categoría: salen del catálogo, aparecen en el índice y se editan solo quien revisa', async () => {
  const dani = await entrar('dani@u.co')
  const ana = await entrar('ana@u.co')
  // punto de partida: el catálogo de IDs ya trae para qué formaciones sirve cada categoría
  const j = await (await dani('GET', '/plantillas/categorias')).json()
  assert.deepEqual(j.formaciones['G-01'].map((x) => x.formacion), ['tecnologico', 'profesional', 'especializacion', 'doctorado'])
  assert.deepEqual(j.formaciones['G-01'].map((x) => x.prioridad), ['P', 'P', 'C', 'C'])
  assert.deepEqual(j.formaciones['G-06'].map((x) => x.formacion), ['tecnologico', 'profesional', 'especializacion']) // micro-learning no va en doctorado
  // el índice público lo trae por categoría, sin romper lo que ya leía n8n
  const ix = await indice()
  assert.deepEqual(ix.categorias.find((c) => c.id === 'G-09').formaciones, [{ formacion: 'tecnologico', prioridad: 'P' }, { formacion: 'profesional', prioridad: 'P' }, { formacion: 'especializacion', prioridad: 'C' }, { formacion: 'doctorado', prioridad: 'C' }])
  assert.ok(Array.isArray(ix.categorias.find((c) => c.id === 'G-09').variantes))
  // editar: solo quien revisa; se valida
  assert.equal((await ana('PUT', '/plantillas/categorias/G-09/formaciones', { formaciones: [] })).status, 403)
  assert.equal((await dani('PUT', '/plantillas/categorias/Z-99/formaciones', { formaciones: [] })).status, 404)
  assert.equal((await dani('PUT', '/plantillas/categorias/G-09/formaciones', { formaciones: [{ formacion: 'bachillerato', prioridad: 'P' }] })).status, 400)
  assert.equal((await dani('PUT', '/plantillas/categorias/G-09/formaciones', { formaciones: [{ formacion: 'doctorado' }, { formacion: 'doctorado' }] })).status, 400)
  assert.equal((await dani('PUT', '/plantillas/categorias/G-09/formaciones', { formaciones: [{ formacion: 'doctorado', prioridad: 'C' }, { formacion: 'tecnologico' }] })).status, 200)
  const k = await (await dani('GET', '/plantillas/categorias')).json()
  assert.deepEqual(k.formaciones['G-09'], [{ formacion: 'tecnologico', prioridad: 'P' }, { formacion: 'doctorado', prioridad: 'C' }])
  // volver a migrar no pisa lo editado
  assert.deepEqual((await indice()).categorias.find((c) => c.id === 'G-09').formaciones.map((x) => x.formacion), ['tecnologico', 'doctorado'])
  // una categoría sin formaciones sale con la lista vacía
  assert.equal((await dani('PUT', '/plantillas/categorias/G-09/formaciones', { formaciones: [] })).status, 200)
  assert.deepEqual((await indice()).categorias.find((c) => c.id === 'G-09').formaciones, [])
  // se restablece para no afectar otras pruebas
  assert.equal((await dani('PUT', '/plantillas/categorias/G-09/formaciones', { formaciones: [{ formacion: 'tecnologico' }, { formacion: 'profesional' }, { formacion: 'especializacion', prioridad: 'C' }, { formacion: 'doctorado', prioridad: 'C' }] })).status, 200)
})

test('subir varios archivos seguidos a la misma categoría: cada uno con su nombre en orden, y uno que falla no frena a los demás', async () => {
  const dani = await entrar('dani@u.co')
  const bueno = PLANTILLA()
  const archivos = [bueno, '<html><body>sin marcas</body></html>', bueno, bueno]
  const nombres = []
  const errores = []
  // la pantalla sube uno tras otro (revisión y subida de cada uno); 40 peticiones en un minuto no deben toparse con el tope
  for (const html of archivos) {
    const previa = await dani('POST', '/plantillas/subidas/previa', { html, categoria: 'G-10' })
    if (previa.status !== 200) { errores.push(previa.status); continue }
    const r = await dani('POST', '/plantillas/subidas', { html, categoria: 'G-10' })
    assert.equal(r.status, 201); nombres.push((await r.json()).nombre)
  }
  assert.deepEqual(errores, [400])
  assert.equal(nombres.length, 3)
  const nums = nombres.map((n) => Number(/-v(\d+)$/.exec(n)[1]))
  assert.deepEqual(nums, [nums[0], nums[0] + 1, nums[0] + 2]) // en el orden en que se subieron, sin huecos
  assert.ok(nombres.every((n) => n.startsWith('g-10-tec-v')))
  for (let i = 0; i < 40; i++) assert.equal((await dani('POST', '/plantillas/subidas/previa', { html: bueno, categoria: 'G-10' })).status, 200, 'revisión ' + i)
  for (const n of nombres) assert.equal((await dani('DELETE', '/plantillas/subidas/' + n)).status, 200)
})

test('cada editor puede reemplazar, mover y eliminar solo las plantillas que subió; quien revisa, cualquiera', async () => {
  const edi = await entrar('edi@u.co')
  const edu = await entrar('edu@u.co')
  const dani = await entrar('dani@u.co')
  const ana = await entrar('ana@u.co')
  const html = PLANTILLA()
  const suya = (await (await edi('POST', '/plantillas/subidas', { html, categoria: 'G-09' })).json()).nombre
  const deEdu = (await (await edu('POST', '/plantillas/subidas', { html, categoria: 'G-09' })).json()).nombre
  // la lista le dice cuáles son suyas
  const lista = (await (await edi('GET', '/plantillas/categorias')).json()).subidas
  assert.equal(lista[suya].propia, true); assert.equal(lista[deEdu].propia, false)
  // lo ajeno no se toca: ni reemplazar, ni mover, ni eliminar
  assert.equal((await edi('PUT', '/plantillas/subidas/' + deEdu, { html })).status, 403)
  assert.equal((await edi('POST', '/plantillas/subidas/' + deEdu + '/mover', { categoria: 'G-10' })).status, 403)
  assert.equal((await edi('DELETE', '/plantillas/subidas/' + deEdu)).status, 403)
  assert.equal((await ana('DELETE', '/plantillas/subidas/' + suya)).status, 403)
  assert.equal((await edi('DELETE', '/plantillas/subidas/no-existe')).status, 404)
  // lo propio sí: reemplazar
  assert.equal((await edi('PUT', '/plantillas/subidas/' + suya, { html })).status, 200)
  // mover: cambia de categoría y de nombre (el nombre lleva el ID de la categoría) y arrastra su historial
  assert.equal((await edi('POST', '/plantillas/subidas/' + suya + '/mover', { categoria: 'G-09' })).status, 400) // ya está ahí
  assert.equal((await edi('POST', '/plantillas/subidas/' + suya + '/mover', { categoria: 'Z-99' })).status, 404)
  await pool.query("INSERT INTO plantilla_historial (plantilla, estado, observacion, usuario_nombre, rol) VALUES ($1, 'revision', 'cambios', 'Dani', 'disenador')", ['pub-' + suya])
  const mv = await edi('POST', '/plantillas/subidas/' + suya + '/mover', { categoria: 'G-10' })
  assert.equal(mv.status, 200)
  const nuevo = (await mv.json()).nombre
  assert.match(nuevo, /^g-10-tec-v\d\d$/)
  assert.equal((await fetch(base + '/plantillas-html/' + suya + '.html')).status, 404) // el nombre viejo ya no existe
  assert.equal((await fetch(base + '/plantillas-html/' + nuevo + '.html')).status, 200)
  const j = await (await edi('GET', '/plantillas/categorias')).json()
  assert.equal(j.asignaciones[nuevo], 'G-10'); assert.equal(j.asignaciones[suya], undefined)
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM plantilla_historial WHERE plantilla = $1", ['pub-' + nuevo])).rows[0].n, 1)
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM plantilla_historial WHERE plantilla = $1", ['pub-' + suya])).rows[0].n, 0)
  // eliminar lo propio
  assert.equal((await edi('DELETE', '/plantillas/subidas/' + nuevo)).status, 200)
  assert.equal((await fetch(base + '/plantillas-html/' + nuevo + '.html')).status, 404)
  // quien revisa cambia cualquiera
  assert.equal((await dani('POST', '/plantillas/subidas/' + deEdu + '/mover', { categoria: 'G-10' })).status, 200)
  const movida = (await (await dani('GET', '/plantillas/categorias')).json()).asignaciones
  const enG10 = Object.keys(movida).find((n) => movida[n] === 'G-10' && n.startsWith('g-10-tec-v'))
  assert.ok(enG10)
  assert.equal((await dani('DELETE', '/plantillas/subidas/' + enG10)).status, 200)
})

test('las variantes de una categoría usan los mismos campos de contenido; el índice dice el estado de cada una y si sus campos coinciden', async () => {
  const dani = await entrar('dani@u.co')
  const edi = await entrar('edi@u.co')
  const con = (campos) => '<!doctype html><html lang="es"><head><meta charset="utf-8"><!-- Formación: tecnologico --><title>{{TITULO}}</title></head><body><script type="application/json" id="contenido">/*CONTENIDO*/' + JSON.stringify(campos) + '/*FIN-CONTENIDO*/</script></body></html>'
  const A = { titulo: 'A', bloques: [{ titulo: 'x', texto: 'y' }], nivel: 'tecnologia' }
  const A2 = { titulo: 'Otro', bloques: [{ titulo: 'm', texto: 'n' }, { titulo: 'o', texto: 'p' }] } // mismos campos (cambian los valores y la cantidad; «nivel» no cuenta)
  const B = { titulo: 'B', pasos: [{ nombre: 'x' }] } // campos distintos
  const sube = (campos, extra = {}, quien = edi) => quien('POST', '/plantillas/subidas', { html: con(campos), categoria: 'G-11', ...extra })
  // la primera de la categoría fija los campos; la segunda con los mismos entra
  const r1 = await sube(A); assert.equal(r1.status, 201); const n1 = (await r1.json()).nombre
  const r2 = await sube(A2); assert.equal(r2.status, 201); const n2 = (await r2.json()).nombre
  // una con campos distintos se rechaza, con el detalle, y no se guarda
  const r3 = await sube(B)
  assert.equal(r3.status, 409)
  const d3 = await r3.json()
  assert.equal(d3.requiereConfirmacion, 'esquema'); assert.ok(d3.faltan.length && d3.sobran.length); assert.equal(d3.referencia, n1); assert.match(d3.error, /mismos campos/)
  // nadie puede forzarla (ni quien revisa): el campo ya no existe
  assert.equal((await sube(B, { esquemaDistinto: true })).status, 400)
  assert.equal((await sube(B, {}, dani)).status, 409)
  // una variante que quedó con campos distintos (subida antes de esta regla) se marca en el índice: se simula cambiando sus campos guardados
  const r4 = await sube(A2); assert.equal(r4.status, 201); const n4 = (await r4.json()).nombre
  await pool.query('UPDATE plantilla_subidas SET esquema = $2::jsonb WHERE nombre = $1', [n4, JSON.stringify(['pasos:[]'])])
  // la vista previa avisa antes de subir
  const pv = await (await edi('POST', '/plantillas/subidas/previa', { html: con(B), categoria: 'G-11' })).json()
  assert.equal(pv.esquema.coincide, false); assert.equal(pv.esquema.referencia, n1)
  assert.equal((await (await edi('POST', '/plantillas/subidas/previa', { html: con(A2), categoria: 'G-11' })).json()).esquema.coincide, true)
  assert.equal((await (await edi('POST', '/plantillas/subidas/previa', { html: con(A2) })).json()).esquema, null) // sin categoría no hay con qué comparar
  // reemplazar y mover también respetan los campos
  assert.equal((await edi('PUT', '/plantillas/subidas/' + n2, { html: con(B) })).status, 409)
  assert.equal((await edi('PUT', '/plantillas/subidas/' + n2, { html: con(A) })).status, 200)
  assert.equal((await edi('POST', '/plantillas/subidas/' + n2 + '/mover', { categoria: 'G-10' })).status, 200) // G-10 no tiene variantes con ejemplo: entra sin problema
  // el índice: estado por variante (sin historial = en_revision) y si los campos coinciden con los de su categoría
  const ix = await indice()
  const v = ix.categorias.find((c) => c.id === 'G-11').variantes
  const e1 = v.find((x) => x.nombre === n1); const e4 = v.find((x) => x.nombre === n4)
  assert.equal(e1.estado, 'en_revision'); assert.equal(e1.fecha_estado, null); assert.equal(e1.esquema_ok, true); assert.equal(e4.esquema_ok, false)
  assert.equal(e1.archivo, n1 + '.html') // el nombre del índice es el de la dirección pública
  // El esquema de campos en JSON (índice y ruta propia): [{ruta, tipo}]
  assert.ok(Array.isArray(e1.esquema) && e1.esquema.length > 0 && e1.esquema.every((c) => typeof c.ruta === 'string' && ['texto', 'numero', 'booleano', 'lista', 'objeto'].includes(c.tipo)))
  const esq = await fetch(base + '/plantillas-html/' + n1 + '.schema.json')
  assert.equal(esq.status, 200)
  const esqJ = await esq.json()
  assert.equal(esqJ.nombre, n1); assert.deepEqual(esqJ.esquema, e1.esquema)
  // ?ejemplo=1 (lo pide el editor) agrega el contenido de ejemplo; sin él, la respuesta que lee n8n no cambia
  assert.equal('ejemplo' in esqJ, false)
  const conEj = await (await fetch(base + '/plantillas-html/' + n1 + '.schema.json?ejemplo=1')).json()
  assert.deepEqual(conEj.esquema, esqJ.esquema); assert.ok(conEj.ejemplo && typeof conEj.ejemplo === 'object' && Object.keys(conEj.ejemplo).length > 0)
  assert.equal((await fetch(base + '/plantillas-html/no-existe-xyz.schema.json')).status, 404)
  assert.equal((await fetch(base + '/plantillas-html/' + n1 + '.html')).status, 200)
  await pool.query("INSERT INTO plantilla_historial (plantilla, estado, observacion, usuario_nombre, rol) VALUES ($1, 'aprobada', 'ok', 'Dani', 'disenador'), ($2, 'rechazada', 'no', 'Dani', 'disenador'), ($3, 'corregida', 'ya', 'Dani', 'disenador')", ['pub-' + n1, 'pub-' + n4, 'pub-' + n1 + 'x'])
  const v2 = (await indice()).categorias.find((c) => c.id === 'G-11').variantes
  assert.equal(v2.find((x) => x.nombre === n1).estado, 'aprobada'); assert.match(v2.find((x) => x.nombre === n1).fecha_estado, /^\d{4}-\d\d-\d\dT/)
  assert.equal(v2.find((x) => x.nombre === n4).estado, 'rechazada')
  for (const n of [n1, n4]) assert.equal((await dani('DELETE', '/plantillas/subidas/' + n)).status, 200)
  const mov = Object.keys((await (await dani('GET', '/plantillas/categorias')).json()).asignaciones).find((n) => n.startsWith('g-10-tec-v'))
  // la única variante de una categoría se puede reemplazar por otra estructura: la vista previa no la cuenta como referencia de sí misma
  assert.ok(mov)
  const solo = await edi('POST', '/plantillas/subidas/previa', { html: con(B), categoria: 'G-10' })
  assert.equal((await solo.json()).esquema.coincide, false) // como variante nueva sí chocaría con la que ya hay
  const alReemplazar = await (await edi('POST', '/plantillas/subidas/previa', { html: con(B), categoria: 'G-10', reemplaza: mov })).json()
  assert.equal(alReemplazar.esquema, null) // reemplazándola no hay con qué comparar
  assert.equal((await edi('PUT', '/plantillas/subidas/' + mov, { html: con(B) })).status, 200)
  if (mov) assert.equal((await dani('DELETE', '/plantillas/subidas/' + mov)).status, 200)
})

test('el índice público lista solo las plantillas subidas desde Praxia (Praxia es la única fuente), sin las del sistema', async () => {
  const dani = await entrar('dani@u.co')
  const sube = await dani('POST', '/plantillas/subidas', { html: PLANTILLA(), categoria: 'G-12' })
  assert.equal(sube.status, 201); const nombre = (await sube.json()).nombre
  delete process.env.PLANTILLAS_INDICE_SOLO_SUBIDAS // comportamiento por defecto
  try {
    const ix = await indice()
    assert.deepEqual(ix.plantillas.map((p) => p.nombre), [nombre])
    assert.equal(ix.total, 1)
    assert.deepEqual(ix.categorias.find((c) => c.id === 'G-12').variantes.map((v) => v.nombre), [nombre])
    assert.deepEqual(ix.categorias.find((c) => c.id === 'G-09').variantes, []) // las del sistema ya no salen
    assert.deepEqual(ix.sin_categoria, [])
    assert.ok(ix.marcas && ix.marcas.titulo === '{{TITULO}}') // lo demás del índice sigue igual
    assert.equal((await fetch(base + '/plantillas-html/' + nombre + '.html')).status, 200)
  } finally { process.env.PLANTILLAS_INDICE_SOLO_SUBIDAS = '0' }
  assert.equal((await dani('DELETE', '/plantillas/subidas/' + nombre)).status, 200)
})

test('la ficha de la plantilla puede decir su categoría y su formación: Praxia la preselecciona, avisa si no coincide y guarda la formación de la variante', async () => {
  const edi = await entrar('edi@u.co')
  const ficha = (cat, form) => ['<!--', '  FICHA', '  Categoría Praxia: ' + cat, '  Formación: ' + form, '-->'].join('\n')
  const con = (f) => '<!doctype html><html lang="es"><head><meta charset="utf-8">' + f + '<title>{{TITULO}}</title></head><body><script type="application/json" id="contenido">/*CONTENIDO*/{"titulo":"X","items":[{"a":"b"}]}/*FIN-CONTENIDO*/</script></body></html>'
  // la vista previa, sin categoría elegida, usa la de la ficha (nombre y comparación) y devuelve lo que leyó
  const pv = await (await edi('POST', '/plantillas/subidas/previa', { html: con(ficha('G-03', 'Especialización')) })).json()
  assert.deepEqual(pv.ficha, { categoria: 'G-03', formacion: 'especializacion', calificable: null }); assert.equal(pv.categoriaUsada, 'G-03'); assert.match(pv.nombre, /^g-03-esp-v\d\d$/); assert.deepEqual(pv.avisos, [])
  // si elegiste otra categoría, avisa; y si la formación de la ficha no es de esa categoría (G-06 no es de doctorado), también
  const pv2 = await (await edi('POST', '/plantillas/subidas/previa', { html: con(ficha('G-03', 'tecnologico')), categoria: 'G-09' })).json()
  assert.ok(pv2.avisos.some((a) => /G-03/.test(a) && /G-09/.test(a)))
  const pv3 = await (await edi('POST', '/plantillas/subidas/previa', { html: con(ficha('G-06', 'doctorado')), categoria: 'G-06' })).json()
  assert.ok(pv3.avisos.some((a) => /doctorado/.test(a)))
  // sin categoría en la petición, sube a la de la ficha y guarda la formación; sin ficha ni categoría se rechaza; con una categoría que no existe, 404
  const r = await edi('POST', '/plantillas/subidas', { html: con(ficha('G-03', 'Licenciatura')) })
  assert.equal(r.status, 201); const n = (await r.json()).nombre
  assert.match(n, /^g-03-pre-v\d\d$/)
  const lista = await (await edi('GET', '/plantillas/categorias')).json()
  assert.equal(lista.asignaciones[n], 'G-03'); assert.equal(lista.subidas[n].formacion, 'profesional') // «licenciatura» es profesional
  assert.equal((await edi('POST', '/plantillas/subidas', { html: con('') })).status, 400)
  assert.equal((await edi('POST', '/plantillas/subidas', { html: con(ficha('Z-99', 'doctorado')) })).status, 404)
  // el índice trae la formación de cada variante (null si la ficha no la dice)
  delete process.env.PLANTILLAS_INDICE_SOLO_SUBIDAS
  try {
    const v = (await indice()).categorias.find((c) => c.id === 'G-03').variantes.find((x) => x.nombre === n)
    assert.equal(v.formacion, 'profesional')
  } finally { process.env.PLANTILLAS_INDICE_SOLO_SUBIDAS = '0' }
  // una categoría compartida (G-03 sirve a varias formaciones) exige la formación: sin ficha ni elección se rechaza, con el motivo; elegida en la pantalla, se guarda
  const sinF = await edi('POST', '/plantillas/subidas', { html: con('<!-- sin ficha -->'), categoria: 'G-03' })
  assert.equal(sinF.status, 400); const dsf = await sinF.json(); assert.equal(dsf.requiereFormacion, true); assert.ok(dsf.formaciones.length >= 2)
  const pvs = await (await edi('POST', '/plantillas/subidas/previa', { html: con('<!-- sin ficha -->'), categoria: 'G-03' })).json()
  assert.equal(pvs.requiereFormacion, true); assert.equal(pvs.formacionUsada, null)
  const elegida = await edi('POST', '/plantillas/subidas', { html: con('<!-- sin ficha -->'), categoria: 'G-03', formacion: 'doctorado' })
  assert.equal(elegida.status, 201); const sin = (await elegida.json()).nombre
  assert.equal((await (await edi('GET', '/plantillas/categorias')).json()).subidas[sin].formacion, 'doctorado')
  // la elegida en la pantalla manda sobre la de la ficha (y avisa en la vista previa); una formación que la categoría no sirve se rechaza (G-06 no es de doctorado)
  const pvc = await (await edi('POST', '/plantillas/subidas/previa', { html: con(ficha('G-03', 'tecnologico')), categoria: 'G-03', formacion: 'doctorado' })).json()
  assert.equal(pvc.formacionUsada, 'doctorado'); assert.ok(pvc.avisos.some((a) => /tecnologico/.test(a) && /doctorado/.test(a)))
  assert.equal((await edi('POST', '/plantillas/subidas', { html: con(''), categoria: 'G-06', formacion: 'doctorado' })).status, 400)
  const dani = await entrar('dani@u.co')
  for (const x of [n, sin]) assert.equal((await dani('DELETE', '/plantillas/subidas/' + x)).status, 200)
})

test('en una categoría compartida cada formación tiene sus propios campos: se compara solo con la misma formación; en las de una formación, con toda la categoría', async () => {
  const dani = await entrar('dani@u.co')
  const edi = await entrar('edi@u.co')
  const con = (campos, form) => '<!doctype html><html lang="es"><head><meta charset="utf-8">' + (form ? '<!-- Formación: ' + form + ' -->' : '') + '<title>{{TITULO}}</title></head><body><script type="application/json" id="contenido">/*CONTENIDO*/' + JSON.stringify(campos) + '/*FIN-CONTENIDO*/</script></body></html>'
  const A = { titulo: 'A', bloques: [{ titulo: 'x', texto: 'y' }] }
  const B = { titulo: 'B', pasos: [{ nombre: 'x' }] }
  const creadas = []
  const sube = async (campos, form, extra = {}) => { const r = await edi('POST', '/plantillas/subidas', { html: con(campos, form), categoria: 'G-04', ...extra }); if (r.status === 201) creadas.push((await r.json()).nombre); return r }
  // tecnologico fija A; especializacion puede fijar B sin chocar con la de tecnologico
  assert.equal((await sube(A, 'tecnologico')).status, 201)
  assert.equal((await sube(B, 'especializacion')).status, 201)
  // dentro de la misma formación sí se exige lo mismo
  const mal = await sube(B, 'tecnologico'); assert.equal(mal.status, 409); assert.equal((await mal.json()).requiereConfirmacion, 'esquema')
  assert.equal((await sube(A, 'especializacion')).status, 409)
  assert.equal((await sube({ ...A, titulo: 'otro' }, 'tecnologico')).status, 201)
  // la formación elegida en la pantalla manda sobre la de la ficha
  assert.equal((await sube(B, 'tecnologico', { formacion: 'especializacion' })).status, 201)
  // la vista previa compara con la formación que se vaya a usar
  const pv = await (await edi('POST', '/plantillas/subidas/previa', { html: con(B, 'tecnologico'), categoria: 'G-04', formacion: 'especializacion' })).json()
  assert.equal(pv.esquema.coincide, true)
  // sin formación elegida, la vista previa trae la comparación de cada formación (así la pantalla cambia de formación sin pedir otra revisión)
  const pvt = await (await edi('POST', '/plantillas/subidas/previa', { html: con(B), categoria: 'G-04' })).json()
  assert.equal(pvt.requiereFormacion, true); assert.equal(pvt.esquema, null)
  assert.equal(pvt.esquemas.tecnologico.coincide, false); assert.equal(pvt.esquemas.especializacion.coincide, true); assert.equal(pvt.esquemas.doctorado, null)
  // cada formación numera sus propias variantes: la primera de Tecnológico y la primera de Especialización son V01 de la suya
  assert.deepEqual(creadas, ['g-04-tec-v01', 'g-04-esp-v01', 'g-04-tec-v02', 'g-04-esp-v02'])
  assert.deepEqual([pvt.nombres.tecnologico, pvt.nombres.especializacion, pvt.nombres.doctorado], ['g-04-tec-v03', 'g-04-esp-v03', 'g-04-doc-v01'])
  // el índice: cada variante coincide con la referencia de su propia formación
  const ix = await indice()
  const vs = ix.categorias.find((c) => c.id === 'G-04').variantes.filter((v) => creadas.includes(v.nombre))
  assert.equal(vs.length, 4); assert.ok(vs.every((v) => v.esquema_ok === true))
  assert.deepEqual(vs.map((v) => v.formacion).sort(), ['especializacion', 'especializacion', 'tecnologico', 'tecnologico'])
  // reemplazar también compara dentro de la formación
  assert.equal((await edi('PUT', '/plantillas/subidas/' + creadas[0], { html: con(B, 'tecnologico') })).status, 409)
  assert.equal((await edi('PUT', '/plantillas/subidas/' + creadas[1], { html: con(B, 'especializacion') })).status, 200)
  // una variante sin formación en una categoría compartida (como las subidas antes de este cambio) no sirve de referencia a nadie y pide formación al reemplazarla
  await pool.query('UPDATE plantilla_subidas SET formacion = NULL WHERE nombre = $1', [creadas[1]])
  assert.equal((await edi('PUT', '/plantillas/subidas/' + creadas[1], { html: con(B) })).status, 200) // ahora la formación sale del código del nombre (-esp-), no se pide
  assert.equal((await edi('PUT', '/plantillas/subidas/' + creadas[1], { html: con(B), formacion: 'especializacion' })).status, 200) // la de especialización más antigua con campos es la otra B: coincide
  // una categoría de una sola formación se compara con toda la categoría, venga la formación que venga
  assert.equal((await dani('PUT', '/plantillas/categorias/G-04/formaciones', { formaciones: [{ formacion: 'tecnologico' }] })).status, 200)
  const solo = await sube(B, 'tecnologico'); assert.equal(solo.status, 409)
  assert.equal((await dani('PUT', '/plantillas/categorias/G-04/formaciones', { formaciones: [{ formacion: 'tecnologico', prioridad: 'P' }, { formacion: 'profesional', prioridad: 'P' }, { formacion: 'especializacion', prioridad: 'C' }, { formacion: 'doctorado', prioridad: 'C' }] })).status, 200)
  for (const n of creadas) assert.equal((await dani('DELETE', '/plantillas/subidas/' + n)).status, 200)
})

test('archivar plantillas subidas: salen de las categorías, del índice y del reparto sin borrarse, se siguen entregando, no frenan las nuevas y se pueden restaurar', async () => {
  const dani = await entrar('dani@u.co')
  const ana = await entrar('ana@u.co')
  const con = (campos) => '<!doctype html><html lang="es"><head><meta charset="utf-8"><title>{{TITULO}}</title></head><body><script type="application/json" id="contenido">/*CONTENIDO*/' + JSON.stringify(campos) + '/*FIN-CONTENIDO*/</script></body></html>'
  const VIEJO = { titulo: 'v', bloques: [{ texto: 'a' }] }
  const NUEVO = { titulo: 'n', pasos: [{ nombre: 'x' }] } // otra estructura: con las viejas activas en la categoría se rechazaría
  assert.equal((await dani('POST', '/plantillas/categorias', { id: 'G-61', nombre: 'Prueba de archivo' })).status, 201)
  const sube = (campos) => dani('POST', '/plantillas/subidas', { html: con(campos), categoria: 'G-61' })
  const r1 = await sube(VIEJO); assert.equal(r1.status, 201); const n1 = (await r1.json()).nombre
  const r2 = await sube(VIEJO); assert.equal(r2.status, 201); const n2 = (await r2.json()).nombre
  assert.equal((await sube(NUEVO)).status, 409) // con las viejas activas, la estructura distinta se rechaza
  const enCat = async () => { const ix = await indice(); return ix.categorias.find((c) => c.id === 'G-61').variantes.map((v) => v.nombre) }
  assert.deepEqual((await enCat()).sort(), [n1, n2].sort())
  // solo quien revisa archiva
  assert.equal((await ana('PUT', '/plantillas/subidas/' + n1 + '/archivo', { archivada: true })).status, 403)
  assert.equal((await ana('POST', '/plantillas/subidas/archivar-todas', {})).status, 403)
  assert.equal((await dani('PUT', '/plantillas/subidas/no-existe-xyz/archivo', { archivada: true })).status, 404)
  // archivar una: sale del índice y de la pantalla de categorías, pero no se borra
  assert.equal((await dani('PUT', '/plantillas/subidas/' + n1 + '/archivo', { archivada: true })).status, 200)
  assert.equal((await dani('PUT', '/plantillas/subidas/' + n1 + '/archivo', { archivada: true })).status, 404) // ya estaba archivada
  assert.deepEqual(await enCat(), [n2])
  let cats = await (await dani('GET', '/plantillas/categorias')).json()
  assert.equal(cats.plantillas.includes(n1), false); assert.equal(cats.plantillas.includes(n2), true)
  assert.deepEqual(cats.archivadas.map((x) => [x.nombre, x.categoria]), [[n1, 'G-61']])
  assert.equal((await fetch(base + '/plantillas-html/' + n1 + '.html')).status, 200) // se sigue entregando: los recursos ya generados la necesitan
  // restaurar la devuelve
  assert.equal((await dani('PUT', '/plantillas/subidas/' + n1 + '/archivo', { archivada: false })).status, 200)
  assert.equal((await dani('PUT', '/plantillas/subidas/' + n1 + '/archivo', { archivada: false })).status, 404)
  assert.deepEqual((await enCat()).sort(), [n1, n2].sort())
  // archivar todas las de una categoría (y no las de otra): la categoría queda limpia y entra otra estructura; la numeración sigue, no repite nombres
  const g12antes = (await (await dani('GET', '/plantillas/categorias')).json()).plantillas.filter((n) => n.startsWith('g-12'))
  const todas = await dani('POST', '/plantillas/subidas/archivar-todas', { categoria: 'G-61' })
  assert.equal(todas.status, 200); assert.equal((await todas.json()).archivadas, 2)
  assert.deepEqual(await enCat(), [])
  cats = await (await dani('GET', '/plantillas/categorias')).json()
  assert.deepEqual(cats.plantillas.filter((n) => n.startsWith('g-12')), g12antes) // las de otras categorías no se tocaron
  const r3 = await sube(NUEVO); assert.equal(r3.status, 201); const n3 = (await r3.json()).nombre
  assert.ok(![n1, n2].includes(n3)); assert.deepEqual(await enCat(), [n3])
  const num = (n) => Number(/v(\d+)$/.exec(n)[1])
  assert.ok(num(n3) > num(n2), 'la numeración sigue la de las archivadas: ' + n2 + ' → ' + n3)
  // ya no hay nada activo en la categoría para archivar con «todas» salvo la nueva
  assert.equal((await (await dani('POST', '/plantillas/subidas/archivar-todas', { categoria: 'G-61' })).json()).archivadas, 1)
  for (const n of [n1, n2, n3]) assert.equal((await dani('DELETE', '/plantillas/subidas/' + n)).status, 200) // las archivadas también se pueden eliminar
  assert.equal((await dani('DELETE', '/plantillas/categorias/G-61')).status, 200)
})

test('eliminar en bloque las plantillas subidas: exige confirmar, solo la administración (no quien revisa), respeta la categoría y el alcance, y la numeración vuelve a empezar', async () => {
  const dani = await entrar('dani@u.co')
  const ana = await entrar('ana@u.co')
  const admin = await entrar('admin@u.co')
  const con = (campos) => '<!doctype html><html lang="es"><head><meta charset="utf-8"><title>{{TITULO}}</title></head><body><script type="application/json" id="contenido">/*CONTENIDO*/' + JSON.stringify(campos) + '/*FIN-CONTENIDO*/</script></body></html>'
  const C1 = { titulo: 'v', bloques: [{ texto: 'a' }] }
  assert.equal((await dani('POST', '/plantillas/categorias', { id: 'G-62', nombre: 'Prueba eliminar A' })).status, 201)
  assert.equal((await dani('POST', '/plantillas/categorias', { id: 'G-63', nombre: 'Prueba eliminar B' })).status, 201)
  const sube = async (cat) => { const r = await dani('POST', '/plantillas/subidas', { html: con(C1), categoria: cat }); assert.equal(r.status, 201); return (await r.json()).nombre }
  const a1 = await sube('G-62'), a2 = await sube('G-62'), a3 = await sube('G-62'), b1 = await sube('G-63')
  assert.equal(a1, 'g-62-v01')
  const nombres = async () => (await (await dani('GET', '/plantillas/categorias')).json())
  // sin confirmar, sin permiso o con datos de más: no se borra nada
  assert.equal((await admin('POST', '/plantillas/subidas/eliminar-todas', {})).status, 400)
  assert.equal((await admin('POST', '/plantillas/subidas/eliminar-todas', { confirmar: false })).status, 400)
  assert.equal((await admin('POST', '/plantillas/subidas/eliminar-todas', { confirmar: true, extra: 1 })).status, 400)
  assert.equal((await ana('POST', '/plantillas/subidas/eliminar-todas', { confirmar: true })).status, 403)
  assert.equal((await (await entrar('dora@u.co'))('POST', '/plantillas/subidas/eliminar-todas', { confirmar: true })).status, 403) // quien revisa plantillas tampoco: solo la administración
  assert.equal((await fetch(base + '/plantillas-html/' + a1 + '.html')).status, 200)
  // solo las archivadas de una categoría: archivo a2 y elimino solo esas
  assert.equal((await dani('PUT', '/plantillas/subidas/' + a2 + '/archivo', { archivada: true })).status, 200)
  const solo = await admin('POST', '/plantillas/subidas/eliminar-todas', { confirmar: true, solo: 'archivadas', categoria: 'G-62' })
  assert.equal(solo.status, 200); assert.equal((await solo.json()).eliminadas, 1)
  assert.equal((await fetch(base + '/plantillas-html/' + a2 + '.html')).status, 404)
  assert.equal((await fetch(base + '/plantillas-html/' + a1 + '.html')).status, 200) // las activas siguen
  // toda una categoría: la otra no se toca y la numeración de la vaciada vuelve a v01
  const cat = await admin('POST', '/plantillas/subidas/eliminar-todas', { confirmar: true, categoria: 'G-62' })
  assert.equal(cat.status, 200); assert.equal((await cat.json()).eliminadas, 2)
  let d = await nombres()
  assert.equal(d.plantillas.some((n) => n.startsWith('g-62-')), false); assert.equal(d.plantillas.includes(b1), true)
  assert.equal((await fetch(base + '/plantillas-html/' + a3 + '.html')).status, 404)
  assert.equal(await sube('G-62'), 'g-62-v01') // la categoría quedó vacía: empieza de nuevo
  // todas (activas y archivadas)
  assert.equal((await dani('PUT', '/plantillas/subidas/' + b1 + '/archivo', { archivada: true })).status, 200)
  const todas = await admin('POST', '/plantillas/subidas/eliminar-todas', { confirmar: true })
  assert.equal(todas.status, 200); assert.ok((await todas.json()).eliminadas >= 2)
  d = await nombres()
  assert.deepEqual(d.plantillas.filter((n) => d.subidas && d.subidas[n]), []); assert.deepEqual(d.archivadas, [])
  assert.equal((await admin('POST', '/plantillas/subidas/eliminar-todas', { confirmar: true })).status, 200) // sin nada que borrar no es un error
  for (const id of ['G-62', 'G-63']) assert.equal((await dani('DELETE', '/plantillas/categorias/' + id)).status, 200)
})

test('banco de íconos: paquete validado ícono por ícono, edición, archivo y API del servicio con clave', async () => {
  const dani = await entrar('dani@u.co')
  const ana = await entrar('ana@u.co')
  const edi = await entrar('edi@u.co')
  const dib = (n) => '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 24 24"><path d="M' + n + ' 2h10v10H' + n + 'z"/></svg>'
  const meta = (id, n, extra = {}) => ({ id, svg: dib(n), tipo: 'recurso', nombre_es: 'Cuadro ' + n, nombre_en: 'Square ' + n, etiquetas_es: ['cuadro', 'forma', 'figura'], etiquetas_en: ['square', 'shape', 'figure'],
    descripcion: 'Un cuadro simple para las pruebas del banco.', prompt: 'cuadrado simple', estilo: 'plano', tonos: 1, ...extra })
  const clave = { 'x-api-key': 'clave-del-banco' }
  const servicio = (ruta, cab = clave) => fetch(base + '/api/banco-iconos' + ruta, { headers: cab })

  // paquete: los válidos entran y los malos se devuelven con su motivo
  const paquete = { version: 1, conjunto: 'serie-prueba', iconos: [
    meta('ico-a', 1),
    meta('ico-b', 2, { tipo: 'actividad', tonos: 2, svg: '<svg viewBox="0 0 24 24"><path d="M2 2h5v5z" stroke="var(--ico-2)" fill="none"/><path d="M9 9h5v5z"/></svg>' }),
    meta('ico-rojo', 3, { svg: '<svg viewBox="0 0 24 24"><path d="M2 2h5v5z" fill="#ff0000"/></svg>' }),
    meta('ico-repetido', 1),                                   // el mismo dibujo que ico-a
    meta('ico-pocas', 4, { etiquetas_es: ['solo', 'dos'] }),
    meta('Ico_Mal', 5)
  ] }
  assert.equal((await ana('POST', '/iconos/paquete', paquete)).status, 403)                                  // una docente no sube íconos
  assert.equal((await dani('POST', '/iconos/paquete', { version: 2, iconos: [] })).status, 400)
  const r = await dani('POST', '/iconos/paquete', paquete)
  assert.equal(r.status, 200)
  const j = await r.json()
  assert.deepEqual([j.total, j.creados, j.actualizados], [6, 2, 0])
  assert.deepEqual(j.rechazados.map((x) => x.id).sort(), ['Ico_Mal', 'ico-pocas', 'ico-repetido', 'ico-rojo'])
  assert.match(j.rechazados.find((x) => x.id === 'ico-rojo').motivo, /color fijo/)
  assert.match(j.rechazados.find((x) => x.id === 'ico-repetido').motivo, /mismo dibujo que «ico-a»/)
  assert.match(j.rechazados.find((x) => x.id === 'ico-pocas').motivo, /etiquetas/)
  // subir otra vez el mismo paquete actualiza (no duplica)
  const otra = await (await dani('POST', '/iconos/paquete', { version: 1, iconos: [meta('ico-a', 1, { nombre_es: 'Cuadro uno' })] })).json()
  assert.deepEqual([otra.creados, otra.actualizados, otra.rechazados.length], [0, 1, 0])

  // uno a mano: lo puede subir quien sube variantes (editor HTML); si el id ya existe, 409
  assert.equal((await edi('POST', '/iconos', meta('ico-manual', 6))).status, 201)
  assert.equal((await edi('POST', '/iconos', meta('ico-manual', 7))).status, 409)
  assert.equal((await edi('POST', '/iconos', meta('ico-malo', 8, { svg: '<svg viewBox="0 0 24 24"><script>1</script><path d="M0 0h1v1z"/></svg>' }))).status, 400)

  // lista de la pantalla: el SVG sale normalizado (sin width/height, con currentColor) y se filtra por tipo y texto
  const lista = await (await dani('GET', '/iconos?tipo=recurso&q=Cuadro')).json()
  const a = lista.iconos.find((x) => x.id === 'ico-a')
  assert.ok(a); assert.equal(a.nombre_es, 'Cuadro uno'); assert.doesNotMatch(a.svg, /width="64"/); assert.match(a.svg, /fill="currentColor"/); assert.equal(a.archivado, false)
  assert.equal(lista.iconos.some((x) => x.id === 'ico-b'), false)                                           // ese es de actividad
  assert.equal((await (await dani('GET', '/iconos?tipo=actividad')).json()).iconos.some((x) => x.id === 'ico-b'), true)
  assert.equal((await dani('GET', '/iconos?tipo=otro')).status, 400)

  // editar: datos y svg; un svg malo o repetido se rechaza
  assert.equal((await dani('PUT', '/iconos/ico-a', { descripcion: 'Descripción corregida del cuadro.' })).status, 200)
  assert.equal((await dani('PUT', '/iconos/ico-a', { svg: '<svg viewBox="0 0 24 24"><path d="M0 0h1v1z" fill="red"/></svg>' })).status, 400)
  assert.equal((await dani('PUT', '/iconos/ico-a', { svg: dib(6) })).status, 400)                              // repite el dibujo de ico-manual
  assert.equal((await dani('PUT', '/iconos/no-existe', { descripcion: 'Una descripción cualquiera.' })).status, 404)
  assert.equal((await ana('PUT', '/iconos/ico-a', { descripcion: 'Una descripción cualquiera.' })).status, 403)

  // API del servicio: exige la clave; lista activos por tipo con versión y ETag; un ícono por id; búsqueda
  assert.equal((await servicio('/lista', {})).status, 401)
  assert.equal((await servicio('/lista', { 'x-api-key': 'otra' })).status, 401)
  const l1 = await servicio('/lista?tipo=recurso')
  assert.equal(l1.status, 200)
  const lj = await l1.json()
  assert.ok(lj.version && lj.total >= 2); assert.ok(lj.iconos.every((x) => x.tipo === 'recurso' && x.svg.startsWith('<svg')))
  const etag = l1.headers.get('etag')
  assert.equal((await servicio('/lista?tipo=recurso', { ...clave, 'if-none-match': etag })).status, 304)
  assert.equal((await servicio('/lista?tipo=mal')).status, 400)
  assert.equal((await servicio('/ico-a')).status, 200)
  assert.equal((await servicio('/no-existe')).status, 404)
  const bus = await (await servicio('/buscar?q=cuadro uno&tipo=recurso&limite=3')).json()
  assert.equal(bus.iconos[0].id, 'ico-a'); assert.ok(bus.iconos[0].puntaje > 0); assert.ok(bus.iconos.length <= 3)
  assert.equal((await (await servicio('/buscar?q=zzzzqq&tipo=recurso')).json()).total, 0)

  // archivar: sale de la lista del servicio (cambia la versión) pero se sigue pudiendo pedir por id; restaurar lo devuelve
  assert.equal((await dani('PUT', '/iconos/ico-a/archivo', { archivado: true })).status, 200)
  assert.equal((await dani('PUT', '/iconos/ico-a/archivo', { archivado: true })).status, 404)
  assert.equal((await ana('PUT', '/iconos/ico-a/archivo', { archivado: false })).status, 403)
  const l2 = await servicio('/lista?tipo=recurso')
  assert.notEqual(l2.headers.get('etag'), etag)
  assert.equal((await l2.json()).iconos.some((x) => x.id === 'ico-a'), false)
  const arch = await (await servicio('/ico-a')).json()
  assert.equal(arch.archivado, true)
  assert.equal((await (await dani('GET', '/iconos?estado=archivados')).json()).iconos.some((x) => x.id === 'ico-a'), true)
  assert.equal((await (await dani('GET', '/iconos')).json()).iconos.some((x) => x.id === 'ico-a'), false)
  assert.equal((await dani('PUT', '/iconos/ico-a/archivo', { archivado: false })).status, 200)
  assert.equal((await (await servicio('/lista?tipo=recurso')).json()).iconos.some((x) => x.id === 'ico-a'), true)
})

test('banco de íconos (auditoría): lo hostil no se guarda, vaciar datos funciona, la búsqueda ignora tildes y re-subir un archivado avisa', async () => {
  const dani = await entrar('dani@u.co')
  const dib = (n) => '<svg viewBox="0 0 24 24"><path d="M' + n + ' 20h2v2H' + n + 'z"/></svg>'
  const meta = (id, n, extra = {}) => ({ id, svg: dib(n), tipo: 'recurso', nombre_es: 'Auditoría ' + n, nombre_en: 'Audit ' + n, etiquetas_es: ['análisis', 'revisión', 'calidad'], etiquetas_en: ['analysis', 'review', 'quality'],
    descripcion: 'Un ícono de prueba para la auditoría del banco.', prompt: 'ícono de prueba', estilo: 'plano', tonos: 1, categoria: 'pruebas', subcategoria: 'auditoria', conjunto: 'serie-auditoria', ...extra })
  const clave = { 'x-api-key': 'clave-del-banco' }
  const servicio = (ruta) => fetch(base + '/api/banco-iconos' + ruta, { headers: clave })

  // un paquete con ataques: se rechazan todos, con motivo, y nada de eso llega a la base; el bueno entra
  const ataques = [
    ['atq-comilla', `<svg viewBox="0 0 24 24"><path d="M0 0h5v5z" x='1" onmouseover="alert(1)'/></svg>`],
    ['atq-script', `<svg viewBox="0 0 24 24"><script>alert(1)</script><path d="M0 0h5v5z"/></svg>`],
    ['atq-evento', `<svg viewBox="0 0 24 24" onload="alert(1)"><path d="M0 0h5v5z"/></svg>`],
    ['atq-href', `<svg viewBox="0 0 24 24"><path d="M0 0h5v5z" href="javascript:alert(1)"/></svg>`],
    ['atq-color', `<svg viewBox="0 0 24 24"><path d="M0 0h5v5z" fill="#00ff00"/></svg>`]
  ]
  const paquete = { version: 1, iconos: [meta('aud-bueno', 1), ...ataques.map(([id, svg], i) => meta(id, 10 + i, { svg })), 'no soy un objeto', null, 42] }
  const r = await dani('POST', '/iconos/paquete', paquete)
  assert.equal(r.status, 200)
  const j = await r.json()
  assert.equal(j.creados, 1)
  assert.equal(j.rechazados.length, 5 + 3)                                  // los 5 ataques y los 3 elementos que no son íconos
  assert.deepEqual(j.rechazados.filter((x) => x.id.startsWith('atq-')).map((x) => x.id).sort(), ataques.map((a) => a[0]).sort())
  const todos = await (await dani('GET', '/iconos?q=atq-')).json()
  assert.equal(todos.total, 0)
  const guardado = await (await servicio('/aud-bueno')).json()
  assert.doesNotMatch(guardado.svg, /\son\w+\s*=|javascript:|href=|style=|<script/i)
  assert.match(guardado.svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 24 24"/)
  // un paquete de más de 400, o sin la versión, o que no es un objeto, se rechaza completo
  assert.equal((await dani('POST', '/iconos/paquete', { version: 1, iconos: Array.from({ length: 401 }, (_, i) => ({ id: 'x' + i })) })).status, 400)
  assert.equal((await dani('POST', '/iconos/paquete', { iconos: [meta('sin-version', 30)] })).status, 400)
  assert.equal((await dani('POST', '/iconos/paquete', [])).status, 400)

  // vaciar categoría, subcategoría y conjunto desde la edición (antes se ignoraba y se conservaba el valor anterior)
  assert.equal((await dani('PUT', '/iconos/aud-bueno', { categoria: '', subcategoria: '   ', conjunto: '' })).status, 200)
  const vacio = await (await servicio('/aud-bueno')).json()
  assert.equal(vacio.categoria, null); assert.equal(vacio.subcategoria, null); assert.equal(vacio.conjunto, null)

  // búsqueda sin tildes, en cualquiera de los dos idiomas
  assert.equal((await (await servicio('/buscar?q=analisis&tipo=recurso')).json()).iconos.some((x) => x.id === 'aud-bueno'), true)
  assert.equal((await (await servicio('/buscar?q=REVISION calidad')).json()).iconos[0].id, 'aud-bueno')
  assert.equal((await (await servicio('/buscar?q=quality')).json()).iconos.some((x) => x.id === 'aud-bueno'), true)
  assert.equal((await dani('GET', '/iconos?q=an%C3%A1lisis')).status, 200)
  assert.equal((await (await dani('GET', '/iconos?q=100%25')).json()).total, 0)                     // un % del usuario no actúa como comodín

  // volver a subir un ícono archivado lo actualiza pero sigue archivado: el paquete lo avisa
  assert.equal((await dani('PUT', '/iconos/aud-bueno/archivo', { archivado: true })).status, 200)
  const otra = await (await dani('POST', '/iconos/paquete', { version: 1, iconos: [meta('aud-bueno', 1, { nombre_es: 'Auditoría corregida' })] })).json()
  assert.deepEqual([otra.actualizados, otra.siguenArchivados], [1, ['aud-bueno']])
  assert.equal((await (await servicio('/lista?tipo=recurso')).json()).iconos.some((x) => x.id === 'aud-bueno'), false)

  // el mismo id con OTRO dibujo (dos personas suben un «lápiz» distinto): NO se reemplaza, se guardan los dos; el nuevo recibe un id libre y el paquete lo avisa
  const mismo = await (await dani('POST', '/iconos/paquete', { version: 1, iconos: [meta('aud-bueno', 1)] })).json()
  assert.deepEqual([mismo.renombrados, mismo.actualizados], [[], 1])                       // el mismo dibujo con el mismo id solo actualiza
  const otroDibujo = await (await dani('POST', '/iconos/paquete', { version: 1, iconos: [meta('aud-bueno', 7)] })).json()
  assert.deepEqual([otroDibujo.creados, otroDibujo.actualizados, otroDibujo.renombrados], [1, 0, [{ id: 'aud-bueno', como: 'aud-bueno-2' }]])
  const orig = await (await servicio('/aud-bueno')).json(); const nuevo2 = await (await servicio('/aud-bueno-2')).json()
  assert.notEqual(orig.svg, nuevo2.svg)                                                      // el original sigue intacto
  assert.match(nuevo2.svg, /<svg/); assert.equal(nuevo2.tipo, 'recurso')
  // un tercero con el mismo id y otro dibujo más: aud-bueno-3; y subir otra vez el mismo archivo no duplica nada
  const tercero = await (await dani('POST', '/iconos/paquete', { version: 1, iconos: [meta('aud-bueno', 9)] })).json()
  assert.deepEqual(tercero.renombrados, [{ id: 'aud-bueno', como: 'aud-bueno-3' }])
  const total = (await (await dani('GET', '/iconos?estado=todos&q=Auditor')).json()).total
  const repetido = await (await dani('POST', '/iconos/paquete', { version: 1, iconos: [meta('aud-bueno', 7), meta('aud-bueno', 9)] })).json()
  assert.deepEqual([repetido.creados, repetido.actualizados, repetido.rechazados.length], [0, 2, 0])
  assert.equal((await (await dani('GET', '/iconos?estado=todos&q=Auditor')).json()).total, total)
  // los degradados de dos íconos con el mismo id de origen no chocan en la página: cada svg prefija con SU id final
  const g1 = await dani('POST', '/iconos/paquete', { version: 1, iconos: [meta('degr', 3, { svg: '<svg viewBox="0 0 24 24"><defs><linearGradient id="g"><stop offset="0" stop-color="currentColor"/></linearGradient></defs><path d="M2 2h5v5z" fill="url(#g)"/></svg>' }),
    meta('degr', 4, { svg: '<svg viewBox="0 0 24 24"><defs><linearGradient id="g"><stop offset="0" stop-color="currentColor" stop-opacity=".5"/></linearGradient></defs><path d="M9 9h5v5z" fill="url(#g)"/></svg>' })] })
  assert.deepEqual((await g1.json()).renombrados, [{ id: 'degr', como: 'degr-2' }])
  assert.match((await (await servicio('/degr')).json()).svg, /id="degr-g"/); assert.match((await (await servicio('/degr-2')).json()).svg, /id="degr-2-g"/)
})

test('«Categorías para n8n»: el diseñador solo (sin ser administrador) no puede cambiarlas ni tiene el permiso; el administrador sí', async () => {
  const dora = await entrar('dora@u.co'); const admin = await entrar('admin@u.co')
  assert.equal((await (await dora('GET', '/auth/yo')).json()).permisos.includes('plantillas.categorias'), false)
  assert.equal((await dora('POST', '/plantillas/categorias', { id: 'G-77', nombre: 'No' })).status, 403)
  assert.equal((await dora('DELETE', '/plantillas/categorias/G-09')).status, 403)
  assert.equal((await admin('POST', '/plantillas/categorias', { id: 'G-77', nombre: 'Sí' })).status, 201)
  assert.equal((await admin('DELETE', '/plantillas/categorias/G-77')).status, 200)
})

test('borrar una categoría deja sus plantillas sin categoría; si falla la base de datos se entrega el archivo del build tal cual', async () => {
  const dani = await entrar('dani@u.co')
  assert.equal((await dani('DELETE', '/plantillas/categorias/G-20')).status, 200)
  assert.equal((await dani('DELETE', '/plantillas/categorias/G-20')).status, 404)
  let j = await indice()
  assert.equal(j.categorias.some((c) => c.id === 'G-20'), false)
  assert.equal(j.plantillas.find((p) => p.nombre === 'crucigrama').id_catalogo, null)
  assert.ok(j.sin_categoria.some((p) => p.nombre === 'crucigrama'))
  // la base de datos deja de responder: n8n sigue recibiendo las plantillas
  await pool.end(); poolCerrado = true
  const r = await fetch(base + '/plantillas-html/plantillas.json')
  assert.equal(r.status, 200)
  j = await r.json()
  assert.equal(j.total, NOMBRES.length); assert.equal(j.categorias, undefined)
})

