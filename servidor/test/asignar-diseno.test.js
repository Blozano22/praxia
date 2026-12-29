// Fase 2 del diseño: la coordinación asigna cursos enviados a diseño a diseñadores (carga, reasignar, rápido, gancho de Drive).
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import http from 'node:http'
import { fileURLToPath } from 'node:url'
import EmbeddedPostgres from 'embedded-postgres'
import { conMatrices } from './_envio.js'
import pg from 'pg'

const aqui = path.dirname(fileURLToPath(import.meta.url))
const PUERTO_PG = 55600
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ova-pg-asd-'))
const servidorPg = new EmbeddedPostgres({ databaseDir: dir, user: 'postgres', password: 'duenio', port: PUERTO_PG, persistent: false })
const CLAVE = 'ClaveSegura123'
let servidor, base, pool, falso, urlFalso
const recibidos = []
let respuestaFalsa = 200

before(async () => {
  await servidorPg.initialise()
  await servidorPg.start()
  await servidorPg.createDatabase('ova')
  const duenio = new pg.Client({ connectionString: `postgres://postgres:duenio@localhost:${PUERTO_PG}/ova` })
  await duenio.connect()
  await duenio.query("CREATE ROLE ova_app LOGIN PASSWORD 'appclave' NOSUPERUSER NOBYPASSRLS")
  for (const f of ['001_esquema.sql', '002_bibliografia.sql', '005_asignacion_variantes.sql', '007_pipeline_plantilla.sql', '008_pipeline_contenido.sql', '009_pipeline_contenido_editado.sql', '010_pipeline_aprobacion.sql', '011_plantilla_archivo.sql', '012_banco_iconos.sql', '013_asignacion_por_unidad.sql', '014_tipo_bibliografia.sql', '015_imagen_consumo_recurso.sql', '017_partes_recurso.sql', '018_estado_previo.sql', '019_actividad_tipos.sql', '020_alerta_actividad.sql', '021_matriz_actualizada.sql', '024_curso_diseno.sql', '025_asignar_diseno.sql', '026_correcciones.sql', '027_cola_regenerar.sql', '028_cola_partes.sql', '029_permiso_h5p.sql', '030_plantilla_reemplazada.sql', '031_disenador_sin_categorias.sql', '035_plantilla_pendiente.sql', '036_plantillas_rendimiento.sql', '037_entregable.sql', '039_regenerando_partes.sql', '040_formato_archivo.sql', '041_imagenes_publicadas.sql', '042_entregable_formato_archivo.sql', '045_curso_disenadores.sql', '045_plantilla_borradores.sql', '046_imagen_editada.sql', '046_plantilla_versiones.sql', '052_voz_indicacion.sql', '053_borrador_recurso.sql', '054_actividad_cambiada.sql', '055_actividad_separada.sql', '056_curso_sin_disenador.sql', '058_resultados.sql', '059_plantilla_versiones_permisos.sql']) await duenio.query(fs.readFileSync(path.join(aqui, '..', 'sql', f), 'utf8'))
  await duenio.query(fs.readFileSync(path.join(aqui, '..', 'sql', '025_asignar_diseno.sql'), 'utf8')) // idempotente
  await duenio.query(fs.readFileSync(path.join(aqui, '..', 'sql', '045_curso_disenadores.sql'), 'utf8')) // idempotente
  await duenio.end()
  process.env.DATABASE_URL = `postgres://ova_app:appclave@localhost:${PUERTO_PG}/ova`
  process.env.JWT_SECRET = crypto.randomBytes(48).toString('hex')
  process.env.LIMITE_LOGIN = '1000'
  const { crearApp } = await import('../src/app.js')
  const db = await import('../src/db.js')
  const { hashClave } = await import('../src/seguridad.js')
  const { Q } = await import('../src/consultas.js')
  pool = db.pool
  const crear = async (n, c, roles) => pool.query(Q.usuarioCrear, [n, c, await hashClave(CLAVE), roles])
  await crear('Ana', 'ana@u.co', ['docente'])
  await crear('Coord', 'coord@u.co', ['coordinador'])
  await crear('Admin', 'admin@u.co', ['docente', 'admin'])
  await crear('Dina', 'dina@u.co', ['disenador'])
  await crear('Darío', 'dario@u.co', ['disenador'])
  falso = http.createServer((req, res) => {
    const partes = []
    req.on('data', (c) => partes.push(c))
    req.on('end', () => { recibidos.push(JSON.parse(Buffer.concat(partes).toString('utf8'))); res.statusCode = respuestaFalsa; res.end('{}') })
  }).listen(0)
  urlFalso = 'http://127.0.0.1:' + falso.address().port + '/compartir'
  servidor = crearApp().listen(0)
  base = 'http://127.0.0.1:' + servidor.address().port
})

after(async () => {
  servidor && servidor.close()
  falso && falso.close()
  pool && (await pool.end())
  await servidorPg.stop()
  fs.rmSync(dir, { recursive: true, force: true })
})

async function entrar(correo) {
  const r = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-ova': '1' }, body: JSON.stringify({ correo, clave: CLAVE }) })
  const cookie = (r.headers.get('set-cookie') || '').split(';')[0]
  return (metodo, ruta, cuerpo) => fetch(base + '/api' + ruta, {
    method: metodo,
    headers: { cookie, 'x-ova': '1', ...(cuerpo !== undefined ? { 'content-type': 'application/json' } : {}) },
    body: cuerpo !== undefined ? JSON.stringify(cuerpo) : undefined
  })
}
const doc = (u) => ({ unidad: u, nombre: 'U' + u, url: 'https://docs.google.com/document/d/abc' + u, aprobado: true })
const proyecto = (id) => ({ id, programa: 'Licenciatura', curso: 'Curso ' + id, creado: 1, info: { nivel: 'Profesional' }, carpetaUrl: 'https://drive.google.com/drive/folders/CARPETA' + id,
  syllabus: { estado: 'listo', documentos: [doc(1)] }, guionesUnidad: { 1: { fecha: 1, archivos: [{ nombre: 'g.docx', aprobado: true }] } } })
const idUsuario = async (correo) => (await pool.query('SELECT id FROM usuarios WHERE correo = $1', [correo])).rows[0].id
const filaBd = async (id) => (await pool.query('SELECT * FROM curso_diseno WHERE proyecto_id = $1', [id])).rows[0]
// diseñadores del curso en la BD: { nombre: drive_compartido }
const disBd = async (id) => Object.fromEntries((await pool.query('SELECT u.nombre, x.drive_compartido FROM curso_disenadores x JOIN usuarios u ON u.id = x.disenador_id WHERE x.proyecto_id = $1 ORDER BY u.nombre', [id])).rows.map((r) => [r.nombre, r.drive_compartido]))
let ana, coord, admin, dina, dario, anaId

async function enviar(id) {
  assert.equal((await ana('PUT', '/proyectos/' + id, proyecto(id))).status, 200)
  assert.equal((await conMatrices(pool, 'ana@u.co', id, () => ana('POST', '/proyectos/' + id + '/enviar-diseno', {}))).status, 200)
}

test('la bandeja y los diseñadores solo los ve quien tiene diseno.asignar', async () => {
  ana = await entrar('ana@u.co'); coord = await entrar('coord@u.co'); admin = await entrar('admin@u.co'); dina = await entrar('dina@u.co'); dario = await entrar('dario@u.co')
  anaId = await idUsuario('ana@u.co')
  await enviar('c1'); await enviar('c2'); await enviar('c3'); await enviar('c4')
  for (const ruta of ['/diseno/bandeja', '/diseno/disenadores']) {
    assert.equal((await ana('GET', ruta)).status, 403)
    assert.equal((await dina('GET', ruta)).status, 403)
    assert.equal((await coord('GET', ruta)).status, 200)
    assert.equal((await admin('GET', ruta)).status, 200)
  }
  assert.equal((await ana('POST', '/diseno/asignar-rapido', { propietarioId: anaId, proyectoId: 'c1' })).status, 403)
  const b = await (await coord('GET', '/diseno/bandeja')).json()
  assert.equal(b.length, 4)
  assert.equal(b[0].curso, 'Curso c1'); assert.equal(b[0].docente, 'Ana'); assert.equal(b[0].docente_correo, 'ana@u.co'); assert.equal(b[0].estado, 'en_diseno'); assert.equal(b[0].disenador, null)
  // avance (columna «Avance»): sin matrices ni recursos todavía
  assert.deepEqual(b[0].avance, { unidades: 1, matrices: { total: 0, listas: 0, generando: 0, error: 0 }, h5p: { total: 0, generados: 0, en_proceso: 0, error: 0, aprobados: 0 }, correcciones: 0 })
  await pool.query("INSERT INTO pipeline_matrices (propietario_id, proyecto_id, unidad, estado, actualizado_en) VALUES ($1, 'c1', 1, 'creada', now())", [anaId])
  await pool.query("INSERT INTO pipeline_recursos (propietario_id, proyecto_id, id, unidad, generador, estado, actualizado_en, aprobado_en) VALUES ($1, 'c1', 'r1', 1, 'H5P', 'GENERADO', now(), now()), ($1, 'c1', 'r2', 1, 'H5P', 'PENDIENTE', now(), null), ($1, 'c1', 'r3', 1, 'H5P', 'POR_REVISAR', now(), null), ($1, 'c1', 'v1', 1, 'Videos', 'PENDIENTE', now(), null)", [anaId])
  const av = (await (await coord('GET', '/diseno/bandeja')).json()).find((x) => x.proyecto_id === 'c1').avance
  assert.deepEqual(av.matrices, { total: 1, listas: 1, generando: 0, error: 0 }); assert.deepEqual(av.h5p, { total: 3, generados: 2, en_proceso: 0, error: 0, aprobados: 1 }) // los videos no cuentan; «por revisar» ya está generado
  await pool.query("DELETE FROM pipeline_recursos WHERE proyecto_id = 'c1'"); await pool.query("DELETE FROM pipeline_matrices WHERE proyecto_id = 'c1'")
  const bAdmin = await (await admin('GET', '/diseno/bandeja')).json()
  assert.equal(bAdmin[0].curso, 'Curso c1') // la administración también ve el nombre del curso
})

test('diseñadores con su carga (solo activos con el rol)', async () => {
  const l = await (await coord('GET', '/diseno/disenadores')).json()
  assert.deepEqual(l.map((d) => [d.nombre, d.carga]), [['Darío', 0], ['Dina', 0]])
})

test('asignar a quien no es diseñador o un curso no enviado falla', async () => {
  const dinaId = await idUsuario('dina@u.co')
  const r = await coord('POST', '/diseno/asignar', { propietarioId: anaId, proyectoId: 'c1', disenadorIds: [anaId] })
  assert.equal(r.status, 400); assert.match((await r.json()).error, /no es un diseñador activo/)
  assert.equal((await coord('POST', '/diseno/asignar', { propietarioId: anaId, proyectoId: 'c1', disenadorIds: [dinaId, anaId] })).status, 400)
  assert.equal((await coord('POST', '/diseno/asignar', { propietarioId: anaId, proyectoId: 'c1', disenadorIds: ['no-uuid'] })).status, 400)
  const vacio = await coord('POST', '/diseno/asignar', { propietarioId: anaId, proyectoId: 'c1', disenadorIds: [] })
  assert.equal(vacio.status, 200); assert.equal((await vacio.json()).estado, 'en_diseno') // sin diseñadores antes ni ahora: no cambia nada
  assert.equal((await coord('POST', '/diseno/asignar', { propietarioId: anaId, proyectoId: 'c1', disenadorIds: [dinaId, dinaId] })).status, 400) // repetidos
  assert.equal((await coord('POST', '/diseno/asignar', { propietarioId: anaId, proyectoId: 'c1', disenadorId: dinaId })).status, 400) // el contrato viejo ya no existe
  assert.equal((await coord('POST', '/diseno/asignar', { propietarioId: anaId, proyectoId: 'no-enviado', disenadorIds: [dinaId] })).status, 409)
  assert.deepEqual(await disBd('c1'), {})
  assert.equal((await coord('POST', '/diseno/asignar-rapido', { propietarioId: anaId, proyectoId: 'no-enviado' })).status, 409)
})

test('asignar sin dirección de Drive: queda asignado, auditado y sin_configurar; reasignar conserva el estado', async () => {
  const dinaId = await idUsuario('dina@u.co'); const darioId = await idUsuario('dario@u.co')
  let r = await coord('POST', '/diseno/asignar', { propietarioId: anaId, proyectoId: 'c1', disenadorIds: [dinaId] })
  assert.equal(r.status, 200)
  let d = await r.json()
  assert.equal(d.estado, 'asignado'); assert.equal(d.reasignado, false); assert.match(d.carpeta, /folders\/CARPETAc1/)
  assert.deepEqual(d.disenadores, [{ id: dinaId, nombre: 'Dina', drive_compartido: 'sin_configurar' }])
  assert.deepEqual(d.agregados, ['Dina']); assert.deepEqual(d.quitados, []); assert.deepEqual(d.drive_quitar_a_mano, [])
  let f = await filaBd('c1')
  assert.equal(f.estado, 'asignado'); assert.ok(f.asignado_en)
  assert.deepEqual(await disBd('c1'), { Dina: 'sin_configurar' })
  let aud = (await pool.query("SELECT entidad_id FROM auditoria WHERE accion = 'diseno.asignar'")).rows
  assert.equal(aud.length, 1)
  assert.equal(aud[0].entidad_id, 'c1 +' + dinaId.slice(0, 8))
  // mismo conjunto: 200, sin cambios, sin auditoría ni nuevo asignado_en
  r = await coord('POST', '/diseno/asignar', { propietarioId: anaId, proyectoId: 'c1', disenadorIds: [dinaId] })
  assert.equal(r.status, 200); d = await r.json()
  assert.deepEqual(d.agregados, []); assert.deepEqual(d.quitados, []); assert.equal(d.reasignado, true)
  assert.equal((await filaBd('c1')).asignado_en.getTime(), f.asignado_en.getTime())
  assert.equal((await pool.query("SELECT 1 FROM auditoria WHERE accion = 'diseno.asignar'")).rows.length, 1)
  // en revisión del docente: reemplazar al diseñador conserva el estado
  await pool.query("UPDATE curso_diseno SET estado = 'en_revision_docente' WHERE proyecto_id = 'c1'")
  r = await coord('POST', '/diseno/asignar', { propietarioId: anaId, proyectoId: 'c1', disenadorIds: [darioId] })
  d = await r.json()
  assert.equal(d.estado, 'en_revision_docente'); assert.equal(d.reasignado, true)
  assert.deepEqual(d.agregados, ['Darío']); assert.deepEqual(d.quitados, ['Dina']); assert.deepEqual(d.drive_quitar_a_mano, []) // el reemplazo se empareja
  f = await filaBd('c1')
  assert.equal(f.estado, 'en_revision_docente')
  assert.deepEqual(Object.keys(await disBd('c1')), ['Darío'])
  const l = await (await coord('GET', '/diseno/disenadores')).json()
  assert.deepEqual(l.map((x) => [x.nombre, x.carga]), [['Darío', 1], ['Dina', 0]])
  const mios = await (await dario('GET', '/diseno/mios')).json()
  assert.equal(mios.length, 1); assert.equal(mios[0].curso, 'Curso c1'); assert.equal(typeof mios[0].avance.h5p.total, 'number'); assert.equal(mios[0].docente, 'Ana'); assert.equal(mios[0].estado, 'en_revision_docente')
  assert.equal((await (await dina('GET', '/diseno/mios')).json()).length, 0)
  assert.equal((await ana('GET', '/diseno/mios')).status, 403)
})

test('asignación rápida: el de menos carga y, en empate, quien tiene la asignación más antigua', async () => {
  // Darío tiene 1 (c1), Dina 0 → Dina
  let d = await (await coord('POST', '/diseno/asignar-rapido', { propietarioId: anaId, proyectoId: 'c2' })).json()
  assert.deepEqual(d.disenadores.map((x) => x.nombre), ['Dina']); assert.equal(d.estado, 'asignado')
  // con diseñador ya asignado, el rápido no lo cambia
  const ya = await coord('POST', '/diseno/asignar-rapido', { propietarioId: anaId, proyectoId: 'c2' })
  assert.equal(ya.status, 409); assert.match((await ya.json()).error, /ya tiene diseñador/)
  assert.deepEqual(Object.keys(await disBd('c2')), ['Dina'])
  // 1 y 1: gana la asignación más antigua (Darío, c1 asignado antes que c2)
  d = await (await coord('POST', '/diseno/asignar-rapido', { propietarioId: anaId, proyectoId: 'c3' })).json()
  assert.deepEqual(d.disenadores.map((x) => x.nombre), ['Darío'])
})

test('dos diseñadores en un curso: la carga cuenta para ambos, /mios lo lista a los dos y quitar a uno sin reemplazo lo avisa', async () => {
  const dinaId = await idUsuario('dina@u.co'); const darioId = await idUsuario('dario@u.co')
  // c2 (Dina) pasa a Dina + Darío: Darío suma uno más (c1, c3 y c2)
  let r = await coord('POST', '/diseno/asignar', { propietarioId: anaId, proyectoId: 'c2', disenadorIds: [dinaId, darioId] })
  assert.equal(r.status, 200); let d = await r.json()
  assert.deepEqual(d.agregados, ['Darío']); assert.deepEqual(d.quitados, []); assert.deepEqual(d.disenadores.map((x) => x.nombre).sort(), ['Darío', 'Dina'])
  const b = (await (await coord('GET', '/diseno/bandeja')).json()).find((x) => x.proyecto_id === 'c2')
  assert.deepEqual(b.disenador_ids.sort(), [dinaId, darioId].sort()); assert.equal(b.disenadores.length, 2); assert.equal(b.disenador.split(', ').sort().join(), 'Darío,Dina')
  assert.equal(b.disenador_correo.split(', ').sort().join(), 'dario@u.co,dina@u.co'); assert.equal(b.disenador_id, undefined)
  const carga = Object.fromEntries((await (await coord('GET', '/diseno/disenadores')).json()).map((x) => [x.nombre, x.carga]))
  assert.deepEqual(carga, { 'Darío': 3, Dina: 1 })
  for (const fn of [dina, dario]) assert.ok((await (await fn('GET', '/diseno/mios')).json()).some((c) => c.proyecto_id === 'c2'))
  // quitar a Dina sin nadie que la reemplace: queda para quitarla a mano en Drive
  r = await coord('POST', '/diseno/asignar', { propietarioId: anaId, proyectoId: 'c2', disenadorIds: [darioId] })
  d = await r.json()
  assert.deepEqual(d.quitados, ['Dina']); assert.deepEqual(d.drive_quitar_a_mano, [{ nombre: 'Dina', correo: 'dina@u.co' }])
  assert.equal((await dina('GET', '/diseno/cursos/' + anaId + '/c2')).status, 403)
  assert.equal((await dario('GET', '/diseno/cursos/' + anaId + '/c2')).status, 200)
  assert.equal((await (await dina('GET', '/diseno/mios')).json()).some((c) => c.proyecto_id === 'c2'), false)
  // vuelve Dina para dejar la carga como estaba
  await coord('POST', '/diseno/asignar', { propietarioId: anaId, proyectoId: 'c2', disenadorIds: [dinaId] })
})

test('asignar todos los pendientes recalcula la carga uno a uno', async () => {
  const r = await (await coord('POST', '/diseno/asignar-rapido-todos', {})).json()
  assert.equal(r.asignados, 1); assert.equal(r.hechos[0].proyecto_id, 'c4')
  const r2 = await (await coord('POST', '/diseno/asignar-rapido-todos', {})).json()
  assert.equal(r2.asignados, 0)
})

test('con dirección de Drive: manda correo y carpeta; error o caída no rompen la asignación', async () => {
  await pool.query("INSERT INTO configuracion (clave, valor) VALUES ('n8n.compartir_carpeta', $1)", [urlFalso])
  const dinaId = await idUsuario('dina@u.co')
  const darioId = await idUsuario('dario@u.co')
  // reemplazo A por B: B recibe la carpeta y el correo de A como anterior_correo
  let d = await (await coord('POST', '/diseno/asignar', { propietarioId: anaId, proyectoId: 'c3', disenadorIds: [dinaId] })).json() // c3 estaba con Darío
  assert.deepEqual(d.disenadores, [{ id: dinaId, nombre: 'Dina', drive_compartido: 'ok' }])
  assert.equal(recibidos.length, 1)
  assert.deepEqual(recibidos[0], { proyecto_id: 'c3', carpeta_raiz: 'https://drive.google.com/drive/folders/CARPETAc3', correo_disenador: 'dina@u.co', rol: 'writer', anterior_correo: 'dario@u.co' })
  assert.deepEqual(await disBd('c3'), { Dina: 'ok' })
  // mismo conjunto: no toca Drive
  await coord('POST', '/diseno/asignar', { propietarioId: anaId, proyectoId: 'c3', disenadorIds: [dinaId] })
  assert.equal(recibidos.length, 1)
  // agregar a un segundo (sin quitar a nadie): solo se comparte con el agregado, sin anterior_correo; su error no afecta a Dina
  respuestaFalsa = 500
  d = await (await coord('POST', '/diseno/asignar', { propietarioId: anaId, proyectoId: 'c3', disenadorIds: [dinaId, darioId] })).json()
  assert.equal(recibidos.length, 2)
  assert.deepEqual(recibidos[1], { proyecto_id: 'c3', carpeta_raiz: 'https://drive.google.com/drive/folders/CARPETAc3', correo_disenador: 'dario@u.co', rol: 'writer' })
  assert.deepEqual(await disBd('c3'), { 'Darío': 'error: HTTP 500', Dina: 'ok' })
  assert.equal(d.disenadores.find((x) => x.nombre === 'Darío').drive_compartido, 'error: HTTP 500')
  respuestaFalsa = 200
  // quitar a uno sin nadie que lo reemplace: sin llamada a Drive, y se avisa
  await pool.query("UPDATE configuracion SET valor = 'http://127.0.0.1:1/x' WHERE clave = 'n8n.compartir_carpeta'")
  let r = await coord('POST', '/diseno/asignar', { propietarioId: anaId, proyectoId: 'c3', disenadorIds: [darioId] })
  assert.equal(r.status, 200)
  d = await r.json()
  assert.deepEqual(d.drive_quitar_a_mano, [{ nombre: 'Dina', correo: 'dina@u.co' }])
  assert.equal(recibidos.length, 2)
  // caída de n8n al agregar: no rompe la asignación
  r = await coord('POST', '/diseno/asignar', { propietarioId: anaId, proyectoId: 'c3', disenadorIds: [darioId, dinaId] })
  assert.equal(r.status, 200)
  assert.match((await r.json()).disenadores.find((x) => x.nombre === 'Dina').drive_compartido, /^error: /)
  assert.deepEqual(Object.keys(await disBd('c3')).sort(), ['Darío', 'Dina'])
})

test('reejecutar la migración 045 no resucita a un diseñador quitado', async () => {
  const dinaId = await idUsuario('dina@u.co'); const darioId = await idUsuario('dario@u.co')
  const duenio = new pg.Client({ connectionString: `postgres://postgres:duenio@localhost:${PUERTO_PG}/ova` })
  await duenio.connect()
  try {
    const sql = fs.readFileSync(path.join(aqui, '..', 'sql', '045_curso_disenadores.sql'), 'utf8')
    // estado heredado: el curso c4 trae a Dario en la columna vieja → la migración lo copia y la vacía
    await duenio.query("UPDATE curso_diseno SET disenador_id = $1 WHERE proyecto_id = 'c4'", [darioId])
    await duenio.query(sql)
    assert.equal((await duenio.query("SELECT disenador_id FROM curso_diseno WHERE proyecto_id = 'c4'")).rows[0].disenador_id, null)
    assert.deepEqual(Object.keys(await disBd('c4')).sort(), ['Darío', 'Dina'])
    // la coordinación lo quita y se vuelve a migrar: no regresa
    assert.equal((await coord('POST', '/diseno/asignar', { propietarioId: anaId, proyectoId: 'c4', disenadorIds: [dinaId] })).status, 200)
    await duenio.query(sql)
    assert.deepEqual(Object.keys(await disBd('c4')), ['Dina'])
  } finally { await duenio.end() }
})

test('quitar a todos los diseñadores: el curso queda sin diseñador y vuelve a pendiente de asignar', async () => {
  const dinaId = await idUsuario('dina@u.co')
  // c4 quedó con Dina (prueba anterior)
  assert.deepEqual(Object.keys(await disBd('c4')), ['Dina'])
  const r = await coord('POST', '/diseno/asignar', { propietarioId: anaId, proyectoId: 'c4', disenadorIds: [] })
  assert.equal(r.status, 200)
  const d = await r.json()
  assert.equal(d.estado, 'en_diseno'); assert.deepEqual(d.disenadores, []); assert.deepEqual(d.quitados, ['Dina'])
  assert.deepEqual(d.drive_quitar_a_mano.map((x) => x.nombre), ['Dina']) // Drive no se le quita solo: queda para hacerlo a mano
  assert.deepEqual(await disBd('c4'), {})
  const f = await filaBd('c4'); assert.equal(f.estado, 'en_diseno'); assert.equal(f.asignado_en, null)
  // se puede volver a asignar
  const r2 = await coord('POST', '/diseno/asignar', { propietarioId: anaId, proyectoId: 'c4', disenadorIds: [dinaId] })
  assert.equal((await r2.json()).estado, 'asignado')
})

test('en masa: agregar, quitar, dejar sin diseñador y asignación rápida sobre varios cursos; lo que no aplica no se toca', async () => {
  const dinaId = await idUsuario('dina@u.co'); const darioId = await idUsuario('dario@u.co')
  const cursos = ['c2', 'c4'].map((proyectoId) => ({ propietarioId: anaId, proyectoId }))
  const masivo = async (cuerpo, quien = coord) => quien('POST', '/diseno/asignar-masivo', cuerpo)
  for (const id of ['c2', 'c4']) assert.equal((await coord('POST', '/diseno/asignar', { propietarioId: anaId, proyectoId: id, disenadorIds: [dinaId] })).status, 200)
  // permisos y validación
  assert.equal((await masivo({ cursos, accion: 'vaciar' }, ana)).status, 403)
  assert.equal((await masivo({ cursos, accion: 'agregar' })).status, 400) // sin diseñadores
  assert.equal((await masivo({ cursos: [], accion: 'vaciar' })).status, 400)
  assert.equal((await masivo({ cursos, accion: 'borrar' })).status, 400)
  // agregar a Darío: los dos cursos quedan con Dina y Darío; repetirlo no cambia nada
  let d = await (await masivo({ cursos, accion: 'agregar', disenadorIds: [darioId] })).json()
  assert.equal(d.cambiados, 2); assert.deepEqual(d.fallos, [])
  for (const id of ['c2', 'c4']) assert.deepEqual(Object.keys(await disBd(id)), ['Darío', 'Dina'])
  d = await (await masivo({ cursos, accion: 'agregar', disenadorIds: [darioId] })).json()
  assert.equal(d.cambiados, 0); assert.deepEqual(d.sin_cambio, ['c2', 'c4'])
  // quitar a Dina: queda Darío; como nadie la reemplaza, se avisa para quitarle Drive a mano en cada curso
  d = await (await masivo({ cursos, accion: 'quitar', disenadorIds: [dinaId] })).json()
  assert.equal(d.cambiados, 2)
  for (const id of ['c2', 'c4']) assert.deepEqual(Object.keys(await disBd(id)), ['Darío'])
  assert.deepEqual(d.drive_quitar_a_mano.map((x) => x.proyecto_id + ':' + x.nombre), ['c2:Dina', 'c4:Dina'])
  // dejar sin diseñador: vuelven a «en_diseno» (pendientes de asignar)
  d = await (await masivo({ cursos, accion: 'vaciar' })).json()
  assert.equal(d.cambiados, 2); assert.ok(d.hechos.every((h) => h.estado === 'en_diseno' && h.disenadores.length === 0))
  for (const id of ['c2', 'c4']) { assert.deepEqual(await disBd(id), {}); assert.equal((await filaBd(id)).estado, 'en_diseno') }
  // rápida: uno de menor carga por curso; un curso no enviado falla solo él
  d = await (await masivo({ cursos: [...cursos, { propietarioId: anaId, proyectoId: 'no-enviado' }], accion: 'rapido' })).json()
  assert.equal(d.cambiados, 2); assert.equal(d.fallos.length, 1); assert.equal(d.fallos[0].proyecto_id, 'no-enviado')
  for (const id of ['c2', 'c4']) assert.equal(Object.keys(await disBd(id)).length, 1)
  // rápida sobre cursos que ya tienen diseñador: no los toca
  d = await (await masivo({ cursos, accion: 'rapido' })).json()
  assert.equal(d.cambiados, 0); assert.deepEqual(d.sin_cambio, ['c2', 'c4'])
})

test('un curso «asignado» que se queda sin diseñadores (p. ej. se elimina el usuario del diseñador) vuelve a «en_diseno»; la migración repara los que ya están así', async () => {
  const { Q } = await import('../src/consultas.js')
  const { hashClave } = await import('../src/seguridad.js')
  await pool.query(Q.usuarioCrear, ['Temporal', 'temporal@u.co', await hashClave(CLAVE), ['disenador']])
  const tempId = await idUsuario('temporal@u.co'); const dinaId = await idUsuario('dina@u.co')
  assert.equal((await (await coord('POST', '/diseno/asignar', { propietarioId: anaId, proyectoId: 'c2', disenadorIds: [tempId] })).json()).estado, 'asignado')
  // reemplazar (borra y vuelve a insertar en la misma transacción) lo deja «asignado»
  assert.equal((await (await coord('POST', '/diseno/asignar', { propietarioId: anaId, proyectoId: 'c2', disenadorIds: [dinaId] })).json()).estado, 'asignado')
  assert.equal((await coord('POST', '/diseno/asignar', { propietarioId: anaId, proyectoId: 'c2', disenadorIds: [tempId] })).status, 200)
  const duenio = new pg.Client({ connectionString: `postgres://postgres:duenio@localhost:${PUERTO_PG}/ova` })
  await duenio.connect()
  try {
    await duenio.query('DELETE FROM usuarios WHERE id = $1', [tempId]) // cascada: curso_disenadores pierde su única fila
    let f = await filaBd('c2'); assert.equal(f.estado, 'en_diseno'); assert.equal(f.asignado_en, null)
    assert.ok((await (await coord('GET', '/diseno/bandeja')).json()).some((x) => x.proyecto_id === 'c2' && x.estado === 'en_diseno' && x.disenadores.length === 0))
    // datos viejos: «asignado» sin diseñadores; la migración los repara
    await duenio.query("UPDATE curso_diseno SET estado = 'asignado', asignado_en = now() WHERE proyecto_id = 'c2'")
    await duenio.query(fs.readFileSync(path.join(aqui, '..', 'sql', '056_curso_sin_disenador.sql'), 'utf8'))
    f = await filaBd('c2'); assert.equal(f.estado, 'en_diseno'); assert.equal(f.asignado_en, null)
  } finally { await duenio.end() }
})
