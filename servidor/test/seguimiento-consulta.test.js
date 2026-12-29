// Seguimiento: la coordinación (proyectos.ver_todos) ve todos los cursos (docente, diseñador, estado de diseño) y abre cada uno en consulta, pero no puede escribir en cursos ajenos.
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

const aqui = path.dirname(fileURLToPath(import.meta.url))
const PUERTO_PG = 56900
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ova-pg-seg-'))
const servidorPg = new EmbeddedPostgres({ databaseDir: dir, user: 'postgres', password: 'duenio', port: PUERTO_PG, persistent: false })
const CLAVE = 'ClaveSegura123'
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
  await dueno.query(fs.readFileSync(path.join(aqui, '..', 'sql', '044_quitar_supervision.sql'), 'utf8')) // sin rol que quitar: no debe fallar
  await dueno.end()
  process.env.DATABASE_URL = `postgres://ova_app:appclave@localhost:${PUERTO_PG}/ova`
  process.env.JWT_SECRET = crypto.randomBytes(48).toString('hex')
  process.env.LIMITE_LOGIN = '1000'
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
  servidor && servidor.close()
  pool && (await pool.end())
  await servidorPg.stop()
  fs.rmSync(dir, { recursive: true, force: true })
})

async function entrar(correo) {
  const r = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-ova': '1' }, body: JSON.stringify({ correo, clave: CLAVE }) })
  const cookie = (r.headers.get('set-cookie') || '').split(';')[0]
  return (metodo, ruta, cuerpo) => fetch(base + '/api' + ruta, { method: metodo, headers: { cookie, 'x-ova': '1', 'content-type': 'application/json' }, body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo) })
}
const curso = (id, nivel = 'Profesional') => ({
  id, programa: 'P ' + id, curso: 'Curso ' + id, creado: Date.now(), syllabusUrl: 'https://docs.google.com/document/d/syllabusX1234',
  syllabus: { estado: 'listo', mensaje: '', documentos: [{ unidad: 1, nombre: 'U1', url: 'https://docs.google.com/document/d/g1abcdefghij', aprobado: true, visto: true, temas: [] }] },
  recursos: [], guiones: [], info: { nivel },
  guionesUnidad: { 1: { fecha: 1, archivos: [{ nombre: 'Guion tema 1', tema: 1, url: 'https://docs.google.com/document/d/u1g1abcdefghij', aprobado: true, info: {} }] } }
})
const q = () => '?propietario=' + ids.ana

test('preparación: Ana tiene c1 asignado a Dina; Beto tiene c2 con él', async () => {
  const ana = await entrar('ana@u.co'); const beto = await entrar('beto@u.co')
  assert.equal((await ana('PUT', '/proyectos/c1', curso('c1'))).status, 200)
  assert.equal((await conMatrices(pool, 'ana@u.co', 'c1', () => ana('POST', '/proyectos/c1/enviar-diseno', {}))).status, 200)
  await pool.query("UPDATE curso_diseno SET estado = 'asignado' WHERE proyecto_id = 'c1'")
  await pool.query("INSERT INTO curso_disenadores (propietario_id, proyecto_id, disenador_id) VALUES ($1, 'c1', $2)", [ids.ana, ids.dina])
  assert.equal((await beto('PUT', '/proyectos/c2', curso('c2', 'Tecnológico'))).status, 200)
})

test('el seguimiento lista los cursos de dos docentes con su diseñador, estado de diseño y correcciones', async () => {
  const sara = await entrar('sara@u.co')
  const r = await sara('GET', '/seguimiento'); assert.equal(r.status, 200)
  const l = await r.json()
  assert.equal(l.length, 2)
  const c1 = l.find((x) => x.id === 'c1'); const c2 = l.find((x) => x.id === 'c2')
  assert.equal(c1.responsable, 'Ana'); assert.equal(c1.propietario_id, ids.ana); assert.equal(c1.disenador, 'Dina'); assert.deepEqual(c1.disenador_ids, [ids.dina]); assert.deepEqual(c1.disenadores.map((d) => d.nombre), ['Dina']); assert.equal(c1.estado_diseno, 'asignado'); assert.equal(c1.unidades_aprobadas, 1); assert.equal(c1.guiones_generados, 1); assert.equal(c1.correcciones_abiertas, 0)
  assert.equal(c2.responsable, 'Beto'); assert.equal(c2.disenador, null); assert.deepEqual(c2.disenador_ids, []); assert.deepEqual(c2.disenadores, []); assert.equal(c2.estado_diseno, null); assert.equal(c2.correcciones_abiertas, 0)
})

test('la coordinación abre un curso ajeno con sus datos; inexistente: 404; uuid no válido: 400', async () => {
  const sara = await entrar('sara@u.co')
  const r = await sara('GET', '/seguimiento/cursos/' + ids.ana + '/c1'); assert.equal(r.status, 200)
  const c = await r.json()
  assert.equal(c.datos.curso, 'Curso c1'); assert.equal(c.docente, 'Ana'); assert.equal(c.disenador, 'Dina'); assert.equal(c.estado_diseno, 'asignado')
  assert.equal((await sara('GET', '/seguimiento/cursos/' + ids.ana + '/nada')).status, 404)
  assert.equal((await sara('GET', '/seguimiento/cursos/no-uuid/c1')).status, 400)
})

test('la coordinación lee el pipeline, las correcciones y los datos del curso ajeno', async () => {
  const sara = await entrar('sara@u.co')
  assert.equal((await sara('GET', '/proyectos/c1/pipeline' + q())).status, 200)
  assert.equal((await sara('GET', '/proyectos/c1/pipeline/recursos/x/contenido' + q())).status, 404) // llega a la ruta: no hay recurso, pero no es 403
  assert.equal((await sara('GET', '/diseno/correcciones' + q() + '&proyecto=c1')).status, 200)
})

test('la coordinación no puede escribir en el pipeline ajeno', async () => {
  const sara = await entrar('sara@u.co')
  for (const [m, r, c] of [
    ['PUT', '/proyectos/c1/pipeline/recursos/x/contenido' + q(), { contenido: { a: 'b' } }],
    ['POST', '/proyectos/c1/pipeline/recursos/x/aprobar' + q(), {}],
    ['POST', '/proyectos/c1/pipeline/recursos/x/h5p' + q(), {}],
    ['PUT', '/proyectos/c1/pipeline/recursos/imagen' + q(), { recursoId: 'x', imagenUrl: '' }],
    ['POST', '/proyectos/c1/pipeline/matrices' + q(), { unidades: [1] }],
    ['POST', '/proyectos/c1/pipeline/h5p' + q(), { unidades: [1] }],
    ['POST', '/proyectos/c1/pipeline/republicar' + q(), {}],
    ['POST', '/evaluaciones/proyectos/c1/unidades/1' + q(), {}] // usa pipelineCurso(…, false) pero es POST: la defensa por método lo frena
  ]) assert.equal((await sara(m, r, c)).status, 403, m + ' ' + r)
  // los cursos propios siguen su ruta normal: las rutas /proyectos/:id solo tocan los del usuario, nunca los de Ana (no aceptan propietario)
  assert.equal((await sara('POST', '/diseno/correcciones', { propietario: ids.ana, proyecto: 'c1', recursoId: 'x', mensaje: 'hola' })).status, 403)
  assert.equal((await sara('DELETE', '/proyectos/c1')).status, 404) // c1 de Sara no existe: no borra el de Ana
  // proyectos tiene RLS: se cuenta con ver_todos para ver los de todas las personas
  const { conUsuario } = await import('../src/db.js')
  const n = await conUsuario({ id: ids.ana, permisos: new Set(['proyectos.ver_todos']) }, async (c) => (await c.query('SELECT count(*)::int AS n FROM proyectos')).rows[0].n)
  assert.equal(n, 2)
})

test('un docente o un diseñador recibe 403 en el seguimiento', async () => {
  for (const c of ['ana@u.co', 'dina@u.co']) {
    const u = await entrar(c)
    assert.equal((await u('GET', '/seguimiento')).status, 403)
    assert.equal((await u('GET', '/seguimiento/cursos/' + ids.ana + '/c1')).status, 403)
  }
})

test('la coordinación sigue pudiendo crear y editar sus propios cursos', async () => {
  const sara = await entrar('sara@u.co')
  assert.equal((await sara('PUT', '/proyectos/propio', curso('propio'))).status, 200)
  const l = await (await sara('GET', '/seguimiento')).json()
  assert.equal(l.length, 3)
  assert.equal(l.find((x) => x.id === 'c1').responsable, 'Ana') // el de Ana no cambió
})
