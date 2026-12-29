// Rutas de la «Presentación de tema» dentro del curso: permisos, cabecera x-ova, nivel sugerido y ZIP.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import EmbeddedPostgres from 'embedded-postgres'
import { conMatrices } from './_envio.js'
import pg from 'pg'
import JSZip from 'jszip'

const aqui = path.dirname(fileURLToPath(import.meta.url))
const PUERTO_PG = 57310
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ova-pg-tema-'))
const servidorPg = new EmbeddedPostgres({ databaseDir: dir, user: 'postgres', password: 'duenio', port: PUERTO_PG, persistent: false, initdbFlags: ['--encoding=UTF8', '--locale=C'] })
const CLAVE = 'ClaveSegura123'
const temas = fs.readFileSync(path.join(aqui, 'fixtures', 'temas-fundamentos-administracion.txt'), 'utf8')
const URL_DOC = 'https://docs.google.com/document/d/temas1234567890abcdefghij/edit'
const fetchReal = globalThis.fetch
let servidor, base, pool
const ids = {}

before(async () => {
  await servidorPg.initialise()
  await servidorPg.start()
  await servidorPg.createDatabase('ova')
  const dueno = new pg.Client({ connectionString: `postgres://postgres:duenio@localhost:${PUERTO_PG}/ova` })
  await dueno.connect()
  await dueno.query("CREATE ROLE ova_app LOGIN PASSWORD 'appclave' NOSUPERUSER NOBYPASSRLS")
  for (const f of ['001_esquema.sql', '002_bibliografia.sql', '005_asignacion_variantes.sql', '007_pipeline_plantilla.sql', '008_pipeline_contenido.sql', '009_pipeline_contenido_editado.sql', '010_pipeline_aprobacion.sql', '011_plantilla_archivo.sql', '012_banco_iconos.sql', '013_asignacion_por_unidad.sql', '014_tipo_bibliografia.sql', '015_imagen_consumo_recurso.sql', '017_partes_recurso.sql', '018_estado_previo.sql', '019_actividad_tipos.sql', '020_alerta_actividad.sql', '021_matriz_actualizada.sql', '024_curso_diseno.sql', '025_asignar_diseno.sql', '026_correcciones.sql', '027_cola_regenerar.sql', '028_cola_partes.sql', '029_permiso_h5p.sql', '030_plantilla_reemplazada.sql', '031_disenador_sin_categorias.sql', '032_bibliografia_ver_todas.sql', '035_plantilla_pendiente.sql', '036_plantillas_rendimiento.sql', '037_entregable.sql', '039_regenerando_partes.sql', '040_formato_archivo.sql', '041_imagenes_publicadas.sql', '042_entregable_formato_archivo.sql', '045_curso_disenadores.sql', '045_plantilla_borradores.sql', '046_imagen_editada.sql', '046_plantilla_versiones.sql', '052_voz_indicacion.sql', '053_borrador_recurso.sql', '054_actividad_cambiada.sql', '055_actividad_separada.sql', '058_resultados.sql', '059_plantilla_versiones_permisos.sql']) await dueno.query(fs.readFileSync(path.join(aqui, '..', 'sql', f), 'utf8'))
  await dueno.end()
  process.env.DATABASE_URL = `postgres://ova_app:appclave@localhost:${PUERTO_PG}/ova`
  process.env.JWT_SECRET = crypto.randomBytes(48).toString('hex')
  process.env.LIMITE_LOGIN = '1000'
  // el documento «Temas» no se pide a Google de verdad
  globalThis.fetch = (url, o) => (String(url).startsWith('https://docs.google.com/')
    ? Promise.resolve(new Response(temas, { status: 200, headers: { 'content-type': 'text/plain' } }))
    : fetchReal(url, o))
  const { crearApp } = await import('../src/app.js')
  const db = await import('../src/db.js')
  const { hashClave } = await import('../src/seguridad.js')
  const { Q } = await import('../src/consultas.js')
  pool = db.pool
  for (const [n, c, rol] of [['Ana', 'ana@u.co', 'docente'], ['Beto', 'beto@u.co', 'docente'], ['Dina', 'dina@u.co', 'disenador'], ['Sara', 'sara@u.co', 'coordinador']]) ids[n.toLowerCase()] = (await pool.query(Q.usuarioCrear, [n, c, await hashClave(CLAVE), [rol]])).rows[0].id
  servidor = crearApp().listen(0)
  base = 'http://127.0.0.1:' + servidor.address().port
})

after(async () => {
  globalThis.fetch = fetchReal
  servidor && servidor.close()
  pool && (await pool.end())
  await servidorPg.stop()
  fs.rmSync(dir, { recursive: true, force: true })
})

async function entrar(correo, ova = true) {
  const r = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-ova': '1' }, body: JSON.stringify({ correo, clave: CLAVE }) })
  const cookie = (r.headers.get('set-cookie') || '').split(';')[0]
  return (metodo, ruta, cuerpo) => fetch(base + '/api' + ruta, { method: metodo, headers: { cookie, ...(ova ? { 'x-ova': '1' } : {}), 'content-type': 'application/json' }, body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo) })
}
const curso = { id: 'c1', programa: 'P', curso: 'Curso c1', creado: Date.now(), syllabusUrl: URL_DOC,
  syllabus: { estado: 'listo', mensaje: '', documentos: [{ unidad: 1, nombre: 'U1', url: 'https://docs.google.com/document/d/g1abcdefghij', aprobado: true, visto: true, temas: [] }] },
  recursos: [], guiones: [], info: { nivel: 'Especialización' },
  guionesUnidad: { 1: { fecha: 1, archivos: [{ nombre: 'Guion tema 1', tema: 1, url: 'https://docs.google.com/document/d/u1g1abcdefghij', aprobado: true, info: {} }] } } }
const ruta = (accion, propietario = '') => '/presentaciones-moodle/curso/c1/' + accion + (propietario ? '?propietario=' + propietario : '')
const completo = { subtemas: [{ reverso: 'R1' }, { reverso: 'R2' }, { reverso: 'R3' }], estrategia: 'Mediante ABC.', pasos: ['Encontrarás a.', 'Luego b.', 'Finalmente c.'] }

test('el dueño analiza: temas de la estructura nueva y nivel sugerido por el curso', async () => {
  const ana = await entrar('ana@u.co')
  assert.equal((await ana('PUT', '/proyectos/c1', curso)).status, 200)
  const r = await ana('POST', ruta('analizar'), { url: URL_DOC }); assert.equal(r.status, 200)
  const d = await r.json()
  assert.equal(d.curso, 'Fundamentos de Administración')
  assert.equal(d.nivel, 'especializacion')
  assert.equal(d.temas.length, 8)
  assert.equal(d.temas[0].estado, 'incompleto')
  assert.equal(d.temas[0].subtemas.length, 3)
})

test('vista previa con datos incompletos; el ZIP sin temas completos responde 409', async () => {
  const ana = await entrar('ana@u.co')
  const r = await ana('POST', ruta('vista-previa'), { url: URL_DOC, nivel: 'tecnologico', clave: 'U1-T1' }); assert.equal(r.status, 200)
  const d = await r.json()
  assert.equal(d.estado, 'incompleto'); assert.ok(d.html.includes('[FALTA: ')); assert.deepEqual(d.avisos, [])
  const z = await ana('POST', ruta('zip'), { url: URL_DOC, nivel: 'tecnologico' })
  assert.equal(z.status, 409); assert.ok((await z.json()).error)
  assert.equal((await ana('POST', ruta('vista-previa'), { url: URL_DOC, nivel: 'educacion-continua', clave: 'U1-T1' })).status, 400)
  assert.equal((await ana('POST', ruta('vista-previa'), { url: URL_DOC, nivel: 'tecnologico', clave: 'U9-T9' })).status, 404)
})

test('el ZIP trae los temas completados a mano', async () => {
  const ana = await entrar('ana@u.co')
  const r = await ana('POST', ruta('zip'), { url: URL_DOC, nivel: 'doctorado', cambios: { 'U1-T2': completo } })
  assert.equal(r.status, 200)
  assert.equal(r.headers.get('content-type'), 'application/zip')
  const zip = await JSZip.loadAsync(Buffer.from(await r.arrayBuffer()))
  assert.deepEqual(Object.keys(zip.files).filter((n) => !zip.files[n].dir), ['Unidad-1/Tema-2/HTML/U1_T2-Presentacion.html'])
})

test('permisos: otro docente no entra; sin x-ova no; sin sesión no; curso inexistente 404', async () => {
  const beto = await entrar('beto@u.co')
  assert.equal((await beto('POST', ruta('analizar', ids.ana), { url: URL_DOC })).status, 403)
  assert.equal((await beto('POST', ruta('analizar'), { url: URL_DOC })).status, 404) // «c1» no es un curso suyo
  const sinCabecera = await entrar('ana@u.co', false)
  assert.equal((await sinCabecera('POST', ruta('analizar'), { url: URL_DOC })).status, 400)
  assert.equal((await fetch(base + '/api' + ruta('analizar'), { method: 'POST', headers: { 'x-ova': '1', 'content-type': 'application/json' }, body: '{}' })).status, 401)
  const sara = await entrar('sara@u.co') // seguimiento: pipelineCurso no le permite POST en cursos ajenos
  assert.equal((await sara('POST', ruta('analizar', ids.ana), { url: URL_DOC })).status, 403)
})

test('el diseñador asignado usa las rutas del curso ajeno', async () => {
  const ana = await entrar('ana@u.co'); const dina = await entrar('dina@u.co')
  assert.equal((await dina('POST', ruta('analizar', ids.ana), { url: URL_DOC })).status, 403)
  assert.equal((await conMatrices(pool, 'ana@u.co', 'c1', () => ana('POST', '/proyectos/c1/enviar-diseno', {}))).status, 200)
  await pool.query("UPDATE curso_diseno SET estado = 'asignado' WHERE proyecto_id = 'c1'")
  await pool.query("INSERT INTO curso_disenadores (propietario_id, proyecto_id, disenador_id) VALUES ($1, 'c1', $2)", [ids.ana, ids.dina])
  assert.equal((await dina('POST', ruta('analizar', ids.ana), { url: URL_DOC })).status, 200)
})

test('las rutas de siempre siguen pidiendo «presentaciones.crear»', async () => {
  const ana = await entrar('ana@u.co')
  assert.equal((await ana('POST', '/presentaciones-moodle/analizar', { url: URL_DOC })).status, 403)
})
