// Trazabilidad de los cursos (sql/068, src/trazabilidad): lo anterior se reconstruye una sola vez sin inventar nada, cada paso nuevo queda con su persona, y «Seguimiento» solo lo ven administración, coordinación y el auditor de calidad.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import EmbeddedPostgres from 'embedded-postgres'
import { conMatrices } from './_envio.js'
import pg from 'pg'

const aqui = path.dirname(fileURLToPath(import.meta.url))
const PUERTO_PG = 57467
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ova-pg-traza-'))
const servidorPg = new EmbeddedPostgres({ databaseDir: dir, user: 'postgres', password: 'duenio', port: PUERTO_PG, persistent: false })
const CLAVE = 'ClaveSegura123', DIA = 86400000
let servidor, base, pool, dueno, fases, registro, n8n
const ids = {}, pide = {}
const T = '/trazabilidad', A = '/auditoria-unidades'
const espera = async (promesa, estado) => { const r = await promesa; assert.equal(r.estado, estado, JSON.stringify(r.datos)); return r.datos }
const doc = (u, aprobado = false) => ({ unidad: u, nombre: 'Unidad ' + u, url: 'https://docs.google.com/document/d/unidad' + u + 'abcdefgh', aprobado, visto: aprobado, temas: [] })
const guion = (u, t, aprobado = false) => ({ nombre: 'Guion ' + t, nombre_tema: 'Tema ' + t, tema: t, url: 'https://docs.google.com/document/d/guion' + u + t + 'abcdefgh', aprobado, info: {} })
const curso = (id, mas = {}) => ({ id, programa: 'Derecho', curso: 'Curso ' + id, creado: Date.now(), syllabusUrl: 'https://docs.google.com/document/d/syllabusX1234', carpetaUrl: 'https://drive.google.com/drive/folders/carpeta1',
  syllabus: { estado: 'listo', mensaje: '', documentos: [] }, recursos: [], guiones: [], info: { nivel: 'Profesional' }, guionesUnidad: {}, ...mas })

before(async () => {
  await servidorPg.initialise()
  await servidorPg.start()
  await servidorPg.createDatabase('ova')
  dueno = new pg.Client({ connectionString: `postgres://postgres:duenio@localhost:${PUERTO_PG}/ova` })
  await dueno.connect()
  await dueno.query("CREATE ROLE ova_app LOGIN PASSWORD 'appclave' NOSUPERUSER NOBYPASSRLS")
  const sql = path.join(aqui, '..', 'sql'), correr = (f) => dueno.query(fs.readFileSync(path.join(sql, f), 'utf8'))
  const todas = fs.readdirSync(sql).filter((x) => /^\d{3}_.*\.sql$/.test(x)).sort()
  for (const f of todas.filter((x) => x < '068')) await correr(f)
  // Un curso de antes de la 068: con lo que se guardaba entonces.
  const crear = async (n, roles) => { ids[n] = (await dueno.query('INSERT INTO usuarios (nombre, correo, clave_hash) VALUES ($1, $2, $3) RETURNING id', [n, n + '@u.co', 'pendiente'])).rows[0].id; await dueno.query('INSERT INTO usuario_roles (usuario_id, rol_id) SELECT $1, id FROM roles WHERE nombre = ANY($2)', [ids[n], roles]) }
  for (const [n, r] of [['ana', ['docente']], ['dina', ['disenador']], ['dario', ['disenador']], ['aura', ['auditor_unidades']], ['gala', ['auditor_general']], ['coco', ['coordinador']], ['admin', ['admin']]]) await crear(n, r)
  const hace = (d) => new Date(Date.now() - d * DIA).toISOString()
  const viejo = curso('viejo', { syllabus: { documentos: [doc(1, true)] }, guionesUnidad: { 1: { fecha: Date.now() - 38 * DIA, archivos: [guion(1, 1, true)] } } })
  await dueno.query('INSERT INTO proyectos (propietario_id, id, programa, curso, datos, creado) VALUES ($1, $2, $3, $4, $5, $6)', [ids.ana, 'viejo', 'Derecho', 'Curso viejo', JSON.stringify(viejo), hace(40)])
  await dueno.query("INSERT INTO curso_diseno (propietario_id, proyecto_id, estado, enviado_por, enviado_en, asignado_en) VALUES ($1, 'viejo', 'asignado', $1, $2, $3)", [ids.ana, hace(30), hace(28)])
  await dueno.query("INSERT INTO curso_disenadores (propietario_id, proyecto_id, disenador_id, asignado_en) VALUES ($1, 'viejo', $2, $3)", [ids.ana, ids.dina, hace(28)])
  await dueno.query("INSERT INTO pipeline_recursos (propietario_id, proyecto_id, id, unidad, tema, codigo, titulo, generador, estado, contenido, aprobado_en, actualizado_en) VALUES ($1, 'viejo', 'V1', 1, 1, 'U1-T1-R1', 'Mapa', 'H5P', 'GENERADO', '{}', $2, $2)", [ids.ana, hace(20)])
  const act = (quien, accion, entidad, id, d) => dueno.query('INSERT INTO auditoria (usuario_id, accion, entidad, entidad_id, creado) VALUES ($1, $2, $3, $4, $5)', [ids[quien], accion, entidad, id, hace(d)])
  const corto = (n) => ids[n].slice(0, 8)
  await act('coco', 'diseno.asignar', 'curso_diseno', 'viejo +' + corto('dina') + ',' + corto('dario'), 28)
  await act('coco', 'diseno.asignar', 'curso_diseno', 'viejo -' + corto('dario'), 27)
  await act('dina', 'matrices.regenerar', 'proyecto', 'viejo', 26)
  for (let i = 0; i < 3; i++) await act('dina', 'recurso.contenido_editar', 'proyecto', 'viejo', 21)
  await dueno.query("INSERT INTO auditoria (usuario_id, accion, entidad, entidad_id, creado) VALUES ($1, 'recurso.aprobar_publicar', 'proyecto', 'viejo', $2::timestamptz + interval '3 seconds')", [ids.dina, hace(20)])
  await act('ana', 'login', 'usuario', ids.ana, 5) // nada que ver con un curso
  // Lo que solo estaba en el registro de actividad (075) y un pedido de videos de antes de guardar cuáles eran.
  for (const a of ['videos.generar', 'videos.cancelar', 'videos.eliminar', 'h5p.cola_quitar']) await act('dina', a, 'proyecto', 'viejo', 19)
  for (let i = 0; i < 2; i++) await act('dina', 'recurso.h5p_descargar', 'proyecto', 'viejo', 1)
  await dueno.query("INSERT INTO pipeline_recursos (propietario_id, proyecto_id, id, unidad, tema, codigo, titulo, formato, generador, estado, actualizado_en) VALUES ($1, 'viejo', 'V2', 1, 1, 'U1-T1-R2', 'Charla', 'Podcast', 'Videos', 'PENDIENTE', now())", [ids.ana])
  await dueno.query("INSERT INTO videos_trabajos (propietario_id, proyecto_id, recurso_id, codigo, titulo, pedido_por, estado, pedido_en) VALUES ($1, 'viejo', 'V2', 'U1-T1-R2', 'Charla', $2, 'subido', $3)", [ids.ana, ids.dina, hace(19)])
  await dueno.query("INSERT INTO auditoria_temas (propietario_id, proyecto_id, unidad, tema, enviada_por, enviada_en) VALUES ($1, 'viejo', 1, 1, $2, $3)", [ids.ana, ids.dina, hace(10)])
  await dueno.query("INSERT INTO pipeline_eventos (evento_id, tipo, etapa, propietario_id, proyecto_id, fecha_evento, resultado, carga) VALUES ('e1', 'matrices_fin', 'matrices', $1, 'viejo', $2, 'aplicado', $3)", [ids.ana, hace(25), JSON.stringify({ resultados: [{ unidad: 1, resultado: 'creada', filas: 4 }, { unidad: 2, resultado: 'error', filas: null }] })])
  // Como en producción: quien migra es dueño de las tablas pero no superusuario, y «configuracion» es de otro usuario.
  await dueno.query(`CREATE ROLE migrador NOLOGIN NOSUPERUSER NOBYPASSRLS; GRANT USAGE, CREATE ON SCHEMA public TO migrador;
    DO $$ DECLARE x record; BEGIN FOR x IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> 'configuracion' LOOP EXECUTE format('ALTER TABLE %I OWNER TO migrador', x.tablename); END LOOP; END $$`)
  await dueno.query('SET ROLE migrador'); await correr('068_trazabilidad.sql'); await correr('075_trazabilidad_completa.sql'); await dueno.query('RESET ROLE')
  for (const f of todas.filter((x) => x >= '068')) await correr(f)
  const n = (await dueno.query('SELECT count(*)::int AS n FROM curso_eventos')).rows[0].n
  await correr('068_trazabilidad.sql'); await correr('065_auditor_general.sql'); await correr('068_trazabilidad.sql'); await correr('075_trazabilidad_completa.sql')
  assert.equal((await dueno.query('SELECT count(*)::int AS n FROM curso_eventos')).rows[0].n, n) // idempotente: no se repite nada

  process.env.DATABASE_URL = `postgres://ova_app:appclave@localhost:${PUERTO_PG}/ova`
  process.env.JWT_SECRET = crypto.randomBytes(48).toString('hex')
  process.env.PRUEBAS_PLANTILLAS = '0'
  process.env.LIMITE_LOGIN = '1000'
  process.env.LIMITE_EDITAR_RECURSO = '500'
  n8n = http.createServer((req, res) => { req.resume(); res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"ok":true}') }).listen(0)
  process.env.N8N_PUBLICAR_URL = 'http://127.0.0.1:' + n8n.address().port + '/webhook/publicar'
  const { crearApp } = await import('../src/app.js')
  fases = await import('../src/trazabilidad/fases.js')
  registro = await import('../src/trazabilidad/registro.js')
  pool = (await import('../src/db.js')).pool
  const clave = await (await import('../src/seguridad.js')).hashClave(CLAVE)
  await dueno.query('UPDATE usuarios SET clave_hash = $1', [clave])
  servidor = crearApp().listen(0)
  base = 'http://127.0.0.1:' + servidor.address().port
  for (const n of Object.keys(ids)) pide[n] = await entrar(n + '@u.co')
})

after(async () => {
  servidor && servidor.close()
  n8n && n8n.close()
  dueno && (await dueno.end())
  pool && (await pool.end())
  await servidorPg.stop()
  fs.rmSync(dir, { recursive: true, force: true })
})

async function entrar(correo) {
  const r = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-ova': '1' }, body: JSON.stringify({ correo, clave: CLAVE }) })
  const cookie = (r.headers.get('set-cookie') || '').split(';')[0]
  return async (metodo, ruta, cuerpo) => {
    const x = await fetch(base + '/api' + ruta, { method: metodo, headers: { cookie, 'x-ova': '1', 'content-type': 'application/json' }, body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo) })
    return { estado: x.status, datos: await x.json().catch(() => null) }
  }
}
const ver = async (id, n = 'coco') => espera(pide[n]('GET', T + '/' + ids.ana + '/' + id), 200)
// El registro se escribe después de responder: se espera a que llegue.
async function verCon(id, tipo, cuantos = 1) {
  for (let i = 0; i < 60; i++) { const d = await ver(id); if (d.historial.filter((e) => e.tipo === tipo).length >= cuantos) return d; await new Promise((ok) => setTimeout(ok, 50)) }
  assert.fail('No quedó registrado ' + tipo + ' en ' + id)
}
const paso = (d, tipo) => d.historial.find((e) => e.tipo === tipo)
const fase = (d, k) => d.fases.find((x) => x.clave === k)
const dias = (a, b) => Math.round((new Date(b) - new Date(a)) / DIA)

test('lo anterior a la migración se reconstruye con lo que estaba guardado, y lo que no se sabe queda vacío', async () => {
  const d = await ver('viejo')
  const h = d.historial.map((e) => [e.tipo, e.actor, (e.datos || {}).persona || e.codigo || null])
  assert.deepEqual(h.map(String).sort(), [
    ['temas_enviados', 'dina', null], ['recurso_aprobado', 'dina', 'U1-T1-R1'], ['recurso_editado', 'dina', null], ['matrices_listas', null, null], ['matrices_pedidas', 'dina', null],
    ['disenador_quitado', 'coco', 'dario'], ['disenador_asignado', 'coco', 'dario'], ['disenador_asignado', 'coco', 'dina'], ['enviado_diseno', 'ana', null], ['guiones_generados', 'ana', null], ['curso_creado', 'ana', null],
    ['videos_pedidos', 'dina', 'U1-T1-R2'], ['video_cancelado', 'dina', null], ['video_eliminado', 'dina', null], ['cola_quitada', 'dina', null], ['recurso_descargado', 'dina', null]
  ].map(String).sort())
  assert.equal(paso(d, 'recurso_descargado').datos.veces, 2)
  assert.notEqual((await espera(pide.coco('GET', T), 200)).cursos[0].ultimo.tipo, 'recurso_descargado') // descargar no mueve el curso
  const v = d.unidades[0].temas[0]
  assert.deepEqual([v.videos, v.lista.map((r) => [r.codigo, r.video && [r.video.estado, r.video.por, Boolean(r.video.en)]])], [{ total: 1, listos: 1 }, [['U1-T1-R1', null], ['U1-T1-R2', ['listo', 'dina', true]]]])
  assert.ok(d.historial.every((e) => e.datos.reconstruido))
  assert.equal(paso(d, 'recurso_editado').datos.veces, 3)
  assert.deepEqual([paso(d, 'matrices_listas').datos.unidades, paso(d, 'matrices_listas').datos.errores], [[1], [2]])
  const u = d.unidades[0]
  assert.deepEqual([u.documento, u.temas[0].guion], [{ estado: 'aprobado' }, { estado: 'aprobado' }]) // aprobados, sin fecha ni persona: no se guardaba
  assert.deepEqual([u.temas[0].recursos.aprobados, u.temas[0].recursos.por, u.temas[0].pedagogica.estado, u.temas[0].pedagogica.por], [1, 'dina', 'revision', 'dina'])
  assert.deepEqual(d.fases.map((f) => [f.clave, f.estado]), [['unidades', 'hecha'], ['guiones', 'hecha'], ['diseno', 'hecha'], ['pedagogica', 'en_curso'], ['calidad', 'pendiente']])
  assert.equal(fase(d, 'unidades').aprox, true) // el fin se toma del paso siguiente
  assert.deepEqual([dias(d.creado_en, fase(d, 'unidades').hasta), dias(fase(d, 'diseno').desde, fase(d, 'diseno').espera_hasta), dias(fase(d, 'diseno').desde, fase(d, 'diseno').hasta)], [2, 2, 20])
  assert.deepEqual(d.tiene.map((x) => [x.rol, x.motivo]), [['coordinacion', 'asignar_auditor']]) // lo enviaron y no hay auditor asignado
  assert.ok(d.desde)
})

test('«Seguimiento» lo ven administración, coordinación y el auditor de calidad; nadie más', async () => {
  for (const n of ['admin', 'coco', 'gala']) { assert.equal((await espera(pide[n]('GET', T), 200)).cursos.length, 1); await ver('viejo', n) }
  for (const n of ['ana', 'dina', 'aura']) { await espera(pide[n]('GET', T), 403); await espera(pide[n]('GET', T + '/' + ids.ana + '/viejo'), 403) }
  await espera(pide.coco('GET', T + '/no-uuid/viejo'), 400)
  await espera(pide.coco('GET', T + '/' + ids.ana + '/nada'), 404)
  // El auditor de calidad sigue sin poder abrir el contenido de un curso que no le ha llegado.
  await espera(pide.gala('GET', '/seguimiento/cursos/' + ids.ana + '/viejo'), 403)
})

test('un curso nuevo deja registrado cada paso con su persona: unidades, guiones, diseño, las dos auditorías y la aprobación', async () => {
  const guardar = async (cambios) => { const { _v, _avance, ...c } = await espera(pide.ana('GET', '/proyectos/c1'), 200); await espera(pide.ana('PUT', '/proyectos/c1', { ...c, ...cambios, _v }), 200) }
  await espera(pide.ana('PUT', '/proyectos/c1', curso('c1')), 200)
  let d = await verCon('c1', 'curso_creado')
  assert.deepEqual([d.tiene.map((x) => [x.rol, x.personas[0].nombre]), d.fases.map((f) => f.estado)], [[['docente', 'ana']], ['en_curso', 'pendiente', 'pendiente', 'pendiente', 'pendiente']])
  await guardar({ syllabus: { documentos: [doc(1), doc(2)] } })
  await verCon('c1', 'unidades_creadas')
  await guardar({ syllabus: { documentos: [doc(1, true), doc(2, true)] } })
  await verCon('c1', 'unidades_aprobadas')
  await guardar({ guionesUnidad: { 1: { fecha: Date.now(), trabajo: 't1', archivos: [guion(1, 1), guion(1, 2)] } } })
  await guardar({ guionesUnidad: { 1: { fecha: Date.now(), trabajo: 't1', archivos: [guion(1, 1, true), guion(1, 2, true)] }, 2: { fecha: Date.now(), trabajo: 't2', archivos: [guion(2, 1, true)] } } })
  d = await verCon('c1', 'guiones_aprobados', 2)
  assert.deepEqual(d.unidades[0].documento.por, 'ana'); assert.ok(d.unidades[0].documento.en)
  assert.deepEqual([d.unidades[0].temas.map((t) => [t.tema, t.nombre, t.guion.estado, t.guion.por])], [[[1, 'Tema 1', 'aprobado', 'ana'], [2, 'Tema 2', 'aprobado', 'ana']]])
  assert.deepEqual(d.tiene.map((x) => [x.rol, x.motivo]), [['docente', 'enviar']]) // todo listo: solo falta enviarlo
  await espera(conMatrices(pool, 'ana@u.co', 'c1', () => pide.ana('POST', '/proyectos/c1/enviar-diseno', {})), 200)
  d = await verCon('c1', 'enviado_diseno')
  assert.deepEqual([d.tiene.map((x) => [x.rol, x.motivo]), fase(d, 'diseno').sin_asignar], [[['coordinacion', 'asignar_disenador']], true])
  await espera(pide.coco('POST', '/diseno/asignar', { propietarioId: ids.ana, proyectoId: 'c1', disenadorIds: [ids.dina] }), 200)
  await espera(pide.coco('POST', A + '/asignar', { propietarioId: ids.ana, proyectoId: 'c1', auditorIds: [ids.aura] }), 200)
  d = await verCon('c1', 'auditor_asignado')
  assert.deepEqual([d.personas.disenadores.map((x) => [x.nombre, x.asignado_por]), d.personas.auditores.map((x) => [x.nombre, x.asignado_por]), paso(d, 'disenador_asignado').datos.persona], [[['dina', 'coco']], [['aura', 'coco']], 'dina'])

  const rec = (id, unidad, tema) => pool.query(`INSERT INTO pipeline_recursos (propietario_id, proyecto_id, id, unidad, tema, codigo, titulo, generador, estado, plantilla, contenido, enlace_guion, aprobado_en, actualizado_en)
    VALUES ($1, 'c1', $2, $3, $4, $2, 'Rec ' || $2, 'H5P', 'GENERADO', 'pub-x', '{"a":"b"}'::jsonb, 'https://docs.google.com/document/d/guion12345', now() - interval '1 minute', now())`, [ids.ana, id, unidad, tema])
  for (const [id, u, t] of [['U1-T1-R1', 1, 1], ['U1-T2-R1', 1, 2], ['U2-T1-R1', 2, 1]]) await rec(id, u, t)
  const q = '?propietario=' + ids.ana, dis = (r) => A + '/proyectos/c1' + r + q
  // editar dos veces seguidas el mismo recurso es una sola línea
  for (const v of ['x', 'y']) await espera(pide.dina('PUT', '/proyectos/c1/pipeline/recursos/U2-T1-R1/contenido' + q, { contenido: { a: v } }), 200)
  await verCon('c1', 'recurso_editado')
  await new Promise((ok) => setTimeout(ok, 150))
  d = await ver('c1')
  assert.deepEqual(d.historial.filter((e) => e.tipo === 'recurso_editado').map((e) => [e.codigo, e.unidad, e.temas, e.datos.veces, e.datos.partes]), [['U2-T1-R1', 2, [1], 2, ['recurso']]])
  // cambiar la imagen también queda, con quien lo hizo
  await espera(pide.dina('PUT', '/proyectos/c1/pipeline/recursos/imagen' + q, { recursoId: 'U2-T1-R1', imagenUrl: 'https://ejemplo.co/a.jpg' }), 200)
  for (let i = 0; i < 40 && !paso(d, 'recurso_editado').datos.partes.includes('imagen'); i++) { await new Promise((ok) => setTimeout(ok, 50)); d = await ver('c1') }
  assert.deepEqual([paso(d, 'recurso_editado').actor, paso(d, 'recurso_editado').datos.partes, paso(d, 'recurso_editado').datos.veces], ['dina', ['imagen', 'recurso'], 3])
  await pool.query("UPDATE pipeline_recursos SET aprobado_en = now(), actualizado_en = now() WHERE id = 'U2-T1-R1'")
  // correcciones con la docente: el mensaje va dentro del paso, no aparte
  const { id: corr } = await espera(pide.dina('POST', '/diseno/correcciones', { propietario: ids.ana, proyecto: 'c1', recursoId: 'U2-T1-R1', mensaje: 'Falta la tabla' }), 201)
  d = await ver('c1')
  assert.deepEqual([paso(d, 'correccion_pedida').texto, d.historial.some((e) => e.tipo === 'correccion_mensaje'), d.tiene.map((x) => [x.rol, x.motivo])], ['Falta la tabla', false, [['disenador', null], ['docente', 'correcciones']]])
  await espera(pide.ana('POST', '/diseno/correcciones/' + corr + '/mensajes', { texto: 'La agrego hoy' }), 200)
  await pool.query("UPDATE correccion_mensajes SET creado_en = creado_en - interval '1 minute'"); await pool.query("UPDATE curso_eventos SET creado_en = creado_en - interval '1 minute' WHERE tipo = 'correccion_pedida'")
  await espera(pide.ana('POST', '/diseno/correcciones/' + corr + '/corregida', {}), 200)
  await espera(pide.dina('POST', '/diseno/correcciones/' + corr + '/cerrar', {}), 200)
  d = await ver('c1')
  assert.deepEqual(d.conversaciones.map((c) => [c.fase, c.tipo, c.codigo, c.unidad, c.estado, c.mensajes.map((m) => m.texto)]), [['diseno', 'correccion', 'U2-T1-R1', 2, 'cerrada', ['Falta la tabla', 'La agrego hoy']]])
  assert.deepEqual(d.historial.filter((e) => /^correccion_/.test(e.tipo)).map((e) => [e.tipo, e.actor]), [['correccion_cerrada', 'dina'], ['correccion_corregida', 'ana'], ['correccion_mensaje', 'ana'], ['correccion_pedida', 'dina']])

  // auditoría pedagógica: el Tema 1 va primero; el resto sigue en diseño
  await espera(pide.dina('POST', dis('/unidades/1/enviar'), { temas: [1], texto: 'Va el primero' }), 200)
  d = await ver('c1')
  assert.deepEqual([paso(d, 'temas_enviados').texto, d.fases.map((f) => [f.estado, f.hechos, f.total]).slice(2), d.tiene.map((x) => x.rol)], ['Va el primero', [['en_curso', 1, 3], ['en_curso', 0, 3], ['pendiente', 0, 3]], ['disenador', 'auditor']])
  const cur = A + '/cursos/' + ids.ana + '/c1', gen = A + '/general/' + ids.ana + '/c1'
  const huella = async (b, n, id) => (await espera(pide[n]('GET', b), 200)).unidades.flatMap((u) => u.recursos).find((r) => r.id === id).auditoria.huella
  const aprobar = async (b, n, id) => espera(pide[n]('POST', b + '/recursos/' + id + '/aprobar', { huella: await huella(b, n, id) }), 200)
  await espera(pide.aura('POST', cur + '/recursos/U1-T1-R1/corregir', { mensaje: 'Ortografía', parte: 'recurso' }), 200)
  d = await ver('c1')
  assert.deepEqual([d.unidades[0].temas[0].pedagogica.estado, d.unidades[0].temas[0].lista[0].pedagogica, paso(d, 'aud_correccion').datos.parte, paso(d, 'aud_correccion').texto], ['correccion', { estado: 'correccion', correcciones: 1 }, 'recurso', 'Ortografía'])
  await espera(pide.dina('POST', dis('/recursos/U1-T1-R1/corregida'), { mensaje: 'Listo' }), 200)
  await aprobar(cur, 'aura', 'U1-T1-R1')
  await espera(pide.aura('POST', cur + '/unidades/1/enviar', { temas: [1] }), 200)
  d = await ver('c1')
  const t1 = d.unidades[0].temas[0]
  assert.deepEqual([t1.pedagogica.estado, t1.pedagogica.por, t1.lista[0].pedagogica.por, t1.calidad.estado, fase(d, 'pedagogica').estado, d.tiene.map((x) => [x.rol, x.personas.map((y) => y.nombre)])],
    ['aprobado', 'aura', 'aura', 'revision', 'espera', [['disenador', ['dina']], ['calidad', ['gala']]]])
  // el auditor corrige un texto: queda a su nombre y en su fase, y el recurso sigue contando como aprobado en diseño
  await espera(pide.dina('POST', dis('/unidades/2/enviar'), { temas: [1] }), 200)
  await espera(pide.aura('PUT', '/proyectos/c1/pipeline/recursos/U2-T1-R1/contenido' + q + '&auditor=1', { contenido: { a: 'z' } }), 200)
  for (let i = 0; i < 40 && d.historial.filter((e) => e.tipo === 'recurso_editado').length < 2; i++) { await new Promise((ok) => setTimeout(ok, 50)); d = await ver('c1') }
  assert.deepEqual(d.historial.filter((e) => e.tipo === 'recurso_editado').map((e) => [e.actor, e.nivel]), [['aura', 1], ['dina', null]])
  assert.deepEqual([d.unidades[1].temas[0].recursos.aprobados, d.unidades[1].temas[0].lista[0].sin_aprobar], [1, false])
  await aprobar(cur, 'aura', 'U2-T1-R1')
  await pool.query("UPDATE pipeline_recursos SET estado = 'GENERADO', actualizado_en = clock_timestamp() WHERE id = 'U2-T1-R1'") // el aviso de n8n
  d = await ver('c1')
  assert.deepEqual([d.historial.find((e) => e.tipo === 'auditoria_aprobado').datos, d.historial.filter((e) => e.tipo === 'auditoria_aprobado' && e.datos.publicado).length], [{ publicado: true }, 1])
  await espera(pide.aura('POST', cur + '/unidades/2/enviar', { temas: [1] }), 200)
  // lo demás, hasta aprobar el curso
  await espera(pide.dina('POST', dis('/unidades/1/enviar'), { temas: [2] }), 200)
  assert.equal(fase(await ver('c1'), 'diseno').estado, 'hecha')
  for (const [u, t, id] of [[1, 2, 'U1-T2-R1']]) { await aprobar(cur, 'aura', id); await espera(pide.aura('POST', cur + '/unidades/' + u + '/enviar', { temas: [t] }), 200) }
  await espera(pide.gala('POST', A + '/general/asignar', { propietarioId: ids.ana, proyectoId: 'c1', agregar: [ids.gala] }), 200)
  for (const id of ['U1-T1-R1', 'U1-T2-R1', 'U2-T1-R1']) await aprobar(gen, 'gala', id)
  for (const u of [1, 2]) await espera(pide.gala('POST', gen + '/unidades/' + u + '/aprobar'), 200)
  d = await ver('c1')
  assert.deepEqual([fase(d, 'calidad').estado, fase(d, 'calidad').listo, d.tiene.map((x) => [x.rol, x.motivo])], ['en_curso', true, [['calidad', 'aprobar_curso']]])
  await espera(pide.gala('POST', gen + '/aprobar'), 200)
  d = await ver('c1')
  assert.deepEqual([d.aprobado.por, d.fases.map((f) => f.estado), d.tiene, d.personas.calidad.map((x) => x.nombre)], ['gala', Array(5).fill('hecha'), [], ['gala']])
  assert.deepEqual(d.unidades.map((u) => [u.aprobada, u.temas.map((t) => [t.calidad.estado, t.calidad.por, t.lista.map((r) => [r.pedagogica.estado, r.pedagogica.por, r.calidad.por])])]),
    [[true, [['aprobado', 'gala', [['aprobado', 'aura', 'gala']]], ['aprobado', 'gala', [['aprobado', 'aura', 'gala']]]]], [true, [['aprobado', 'gala', [['aprobado', 'aura', 'gala']]]]]])
  assert.ok(d.historial.every((e, i, l) => !i || new Date(l[i - 1].creado_en) >= new Date(e.creado_en)))
  assert.deepEqual(d.conversaciones.map((c) => [c.fase, c.tipo, c.estado]), [['pedagogica', 'recurso', 'aprobado'], ['pedagogica', 'chat', null], ['diseno', 'correccion', 'cerrada']])

  // calidad ve los pasos del pedagógico (quién y cuándo), no lo que conversó con el diseñador; coordinación lo ve todo
  const g = await ver('c1', 'gala'), pide1 = (x) => x.historial.filter((e) => e.tipo === 'aud_correccion' && e.nivel === 1)
  assert.deepEqual([d.reservadas, g.reservadas, g.conversaciones.map((x) => x.fase)], [[], ['pedagogica'], ['diseno']])
  assert.deepEqual([pide1(d).map((e) => [e.actor, e.texto]), pide1(g).map((e) => [e.actor, e.texto])], [[['aura', 'Ortografía']], [['aura', '']]])
  assert.ok(!/Ortografía|Va el primero/.test(JSON.stringify(g)))
  assert.deepEqual([g.unidades, g.fases.map((f) => f.estado), g.personas], [d.unidades, d.fases.map((f) => f.estado), d.personas])

  const { cursos } = await espera(pide.gala('GET', T), 200), c = cursos.find((x) => x.id === 'c1')
  assert.deepEqual([c.curso, c.programa, c.aprobado.por, c.ultimo.tipo, c.ultimo.actor, c.personas.docente.nombre, c.cifras.temas], ['Curso c1', 'Derecho', 'gala', 'curso_aprobado', 'gala', 'ana', 3])
  assert.equal(c.historial, undefined) // la lista va ligera
  // mientras nadie de calidad lo tome, van todos los que pueden tomarlo: «asignado» los distingue
  assert.deepEqual([c, cursos.find((x) => x.id === 'viejo')].map((x) => x.personas.calidad.map((p) => [p.nombre, p.asignado])), [[['gala', true]], [['gala', false]]])
})

test('los videos de un curso: quién los generó, quién los aprobó y en qué van; y quién generó cada recurso', async () => {
  const p = [ids.ana, 'c1'], { trazar } = registro
  const video = (id, codigo) => dueno.query("INSERT INTO pipeline_recursos (propietario_id, proyecto_id, id, unidad, tema, codigo, titulo, formato, generador, estado, actualizado_en) VALUES ($1, $2, $3, 1, 2, $4, 'Video', 'Podcast', 'Videos', 'PENDIENTE', now())", [...p, id, codigo])
  const pedir = (id, codigo, quien, estado) => dueno.query('INSERT INTO videos_trabajos (propietario_id, proyecto_id, recurso_id, codigo, pedido_por, estado) VALUES ($1, $2, $3, $4, $5, $6)', [...p, id, codigo, ids[quien], estado])
  for (const n of [5, 6, 7, 8]) await video('v' + n, 'U1-T2-R' + n)
  await trazar(...p, 'videos_pedidos', ids.dina, { datos: { cuantos: 3, codigos: ['U1-T2-R5', 'U1-T2-R6', 'U1-T2-R7'] } })
  await pedir('v5', 'U1-T2-R5', 'dina', 'subido'); await pedir('v6', 'U1-T2-R6', 'dario', 'procesando') // R7 ya no tiene pedido: se eliminó
  await trazar(...p, 'video_listo', null, { recursoId: 'v5', codigo: 'U1-T2-R5' }); await trazar(...p, 'video_aprobado', ids.dina, { recursoId: 'v5', codigo: 'U1-T2-R5' })
  await trazar(...p, 'video_eliminado', ids.dina, { recursoId: 'v7', codigo: 'U1-T2-R7' })
  await trazar(...p, 'recursos_pedidos', ids.dina, { datos: { unidades: [1] } })
  try {
    const d = await ver('c1'), t = d.unidades[0].temas[1], de = (c) => t.lista.find((r) => r.codigo === c)
    assert.deepEqual([t.videos, ['U1-T2-R5', 'U1-T2-R6', 'U1-T2-R7', 'U1-T2-R8'].map((c) => [de(c).video.estado, de(c).video.por || null])], [{ total: 4, listos: 1 }, [['listo', 'dina'], ['en_curso', 'dario'], ['eliminado', 'dina'], ['sin', null]]])
    assert.deepEqual([de('U1-T2-R5').video.aprobado.por, Boolean(de('U1-T2-R5').video.listo_en), de('U1-T2-R7').video.eliminado.por], ['dina', true, 'dina'])
    assert.deepEqual([de('U1-T2-R1').video, de('U1-T2-R1').generado.por], [null, 'dina'])
    assert.ok(d.personas.otros.diseno.some((x) => x.nombre === 'dario')) // generó un video sin estar asignado: también sale
    // dos personas pidieron la unidad completa: no se adivina de quién es cada recurso, pero los dos pedidos están
    await trazar(...p, 'recursos_pedidos', ids.dario, { datos: { unidades: [1] } })
    const e = await ver('c1')
    assert.deepEqual([e.unidades[0].temas[1].lista.find((r) => r.codigo === 'U1-T2-R1').generado, e.historial.filter((x) => x.tipo === 'recursos_pedidos').map((x) => x.actor)], [null, ['dario', 'dina']])
  } finally { // no cuenta en las pruebas que siguen
    await dueno.query("DELETE FROM videos_trabajos WHERE proyecto_id = 'c1'"); await dueno.query("DELETE FROM pipeline_recursos WHERE proyecto_id = 'c1' AND id LIKE 'v_'")
    await dueno.query("DELETE FROM curso_eventos WHERE proyecto_id = 'c1' AND (tipo LIKE 'video%' OR tipo = 'recursos_pedidos')")
  }
})

test('un mensaje que su autor elimina deja de verse también aquí', async () => {
  const cur = A + '/cursos/' + ids.ana + '/c1'
  await espera(pide.aura('POST', cur + '/unidades/1/chat', { texto: 'Me equivoqué de curso' }), 200)
  let d = await ver('c1')
  const m = d.conversaciones.find((c) => c.tipo === 'chat').mensajes.at(-1)
  assert.deepEqual([m.texto, d.historial[0].tipo, d.historial[0].texto], ['Me equivoqué de curso', 'aud_chat', 'Me equivoqué de curso'])
  await espera(pide.aura('DELETE', cur + '/unidades/1/chat/' + m.id), 200)
  d = await ver('c1')
  assert.ok(!JSON.stringify(d).includes('Me equivoqué'))
  assert.deepEqual([d.historial[0].tipo, d.historial[0].actor, d.historial[0].datos.era], ['mensaje_eliminado', 'aura', 'chat']) // queda que lo eliminó, no lo que decía
})

test('si falta la migración, guardar un curso funciona igual', async () => {
  await dueno.query('ALTER TABLE curso_eventos RENAME TO curso_eventos_x')
  try {
    await espera(pide.ana('PUT', '/proyectos/c2', curso('c2')), 200)
    assert.deepEqual((await ver('c2')).historial, [])
    assert.equal((await espera(pide.coco('GET', T), 200)).cursos.length, 3)
  } finally { await dueno.query('ALTER TABLE curso_eventos_x RENAME TO curso_eventos') }
})

test('quitar a una persona de un curso o eliminar su cuenta no borra nada de lo que hizo', async () => {
  const total = async () => (await dueno.query("SELECT (SELECT count(*) FROM curso_eventos)::int AS pasos, (SELECT count(*) FROM auditoria_mensajes)::int + (SELECT count(*) FROM auditoria_chat)::int + (SELECT count(*) FROM correccion_mensajes)::int AS mensajes, (SELECT count(*) FROM proyectos)::int AS cursos")).rows[0]
  const lineas = (d, tipos = /_quitado$/) => d.historial.filter((e) => !tipos.test(e.tipo)).map((e) => [e.tipo, e.actor, e.actor_id, e.codigo || null, e.texto || null].join('|')).sort()
  const antes = await ver('c1'), n0 = await total()
  // quitar a la diseñadora: sigue en el historial y pasa a «también participaron»
  await espera(pide.coco('POST', '/diseno/asignar', { propietarioId: ids.ana, proyectoId: 'c1', disenadorIds: [ids.dario] }), 200)
  let d = await verCon('c1', 'disenador_quitado')
  assert.deepEqual([d.personas.disenadores.map((x) => x.nombre), d.personas.otros.diseno.map((x) => [x.nombre, x.asignado, x.quitado_por, Boolean(x.desde && x.hasta), x.eliminado || false])], [['dario'], [['dina', true, 'coco', true, false]]])
  assert.deepEqual((await ver('viejo')).personas.otros.diseno.map((x) => [x.nombre, x.quitado_por]), [['dario', 'coco']]) // también lo anterior a la 068
  // eliminar al auditor y a la docente dueña del curso
  await espera(pide.admin('DELETE', '/usuarios/' + ids.aura), 200)
  await verCon('c1', 'auditor_quitado')
  await espera(pide.admin('DELETE', '/usuarios/' + ids.ana), 200)
  await espera(pide.admin('DELETE', '/usuarios/' + ids.admin), 400) // nadie se elimina a sí mismo
  d = await ver('c1')
  const n1 = await total()
  assert.deepEqual([n1.cursos, n1.mensajes, n1.pasos >= n0.pasos], [n0.cursos, n0.mensajes, true])
  assert.deepEqual(lineas(d).filter((x) => !x.startsWith('disenador_asignado|coco|' + ids.coco)), lineas(antes).filter((x) => !x.startsWith('disenador_asignado|coco|' + ids.coco))) // los mismos pasos, con su nombre
  assert.deepEqual(d.conversaciones.map((c) => c.mensajes.map((m) => m.autor)), antes.conversaciones.map((c) => c.mensajes.map((m) => m.autor)))
  assert.deepEqual([d.personas.docente, d.personas.auditores, d.personas.otros.pedagogica.map((x) => [x.nombre, x.quitado_por, x.eliminado])], [{ id: ids.ana, nombre: 'ana', correo: null, eliminado: true }, [], [['aura', 'admin', true]]])
  assert.deepEqual([d.unidades[0].documento.por, d.unidades[0].temas[0].pedagogica.por, paso(d, 'auditor_quitado').datos.eliminado], ['ana', 'aura', true])
  // la cuenta queda cerrada de verdad y su correo, libre
  assert.equal((await pide.ana('GET', '/proyectos')).estado, 401)
  assert.equal((await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-ova': '1' }, body: JSON.stringify({ correo: 'ana@u.co', clave: CLAVE }) })).status, 401)
  const lista = await espera(pide.admin('GET', '/usuarios'), 200)
  assert.ok(!lista.some((u) => [ids.ana, ids.aura].includes(u.id)) && !JSON.stringify(lista).includes('eliminado.invalid'))
  for (const [ruta, cuerpo] of [['activo', { activo: true }], ['roles', { roles: ['admin'] }], ['clave', { clave: CLAVE }], ['datos', { nombre: 'Otra', correo: 'otra@u.co' }]]) await espera(pide.admin('PATCH', '/usuarios/' + ids.ana + '/' + ruta, cuerpo), 404)
  await espera(pide.admin('DELETE', '/usuarios/' + ids.ana), 404)
  await espera(pide.admin('POST', '/usuarios', { nombre: 'Ana nueva', correo: 'ana@u.co', clave: CLAVE, roles: ['docente'] }), 201)
})

test('pasosDelCurso: solo lo que de verdad cambió', () => {
  const { pasosDelCurso } = registro
  const c = (docs, gu = {}) => curso('x', { syllabus: { documentos: docs }, guionesUnidad: gu })
  assert.deepEqual(pasosDelCurso(c([doc(1)]), c([doc(1)])), [])
  assert.deepEqual(pasosDelCurso(null, c([doc(1, true)])).map((p) => [p.tipo, p.datos.montado]), [['curso_creado', true], ['unidades_creadas', undefined], ['unidades_aprobadas', true]])
  assert.deepEqual(pasosDelCurso(c([doc(1, true), doc(2)]), c([doc(1), doc(2, true)])).map((p) => [p.tipo, p.datos.unidades]), [['unidades_aprobadas', [2]], ['unidades_reabiertas', [1]]])
  const g = (trabajo, ...l) => ({ 1: { trabajo, archivos: l } })
  // se vuelven a generar conservando lo aprobado: es otra generación, no otra aprobación
  assert.deepEqual(pasosDelCurso(c([], g('a', guion(1, 1, true))), c([], g('b', { ...guion(1, 1, true), url: 'https://docs.google.com/document/d/otro' }))).map((p) => [p.tipo, p.datos.otra_vez]), [['guiones_generados', true]])
  assert.deepEqual(pasosDelCurso(c([], g('a', guion(1, 1, true), guion(1, 2))), c([], g('a', guion(1, 1), { ...guion(1, 2), url: 'https://docs.google.com/document/d/otro' }))).map((p) => [p.tipo, p.temas]), [['guion_cambiado', [2]], ['guiones_reabiertos', [1]]])
  // el mismo documento leído otra vez con otro contenido, y los datos del curso
  const con = (guionLeido) => ({ ...guion(1, 1), guion: guionLeido })
  assert.deepEqual(pasosDelCurso(c([], g('a', con({ a: 1, b: 2 }))), c([], g('a', con({ b: 2, a: 1 })))), [])
  assert.deepEqual(pasosDelCurso(c([], g('a', con({ a: 1 }))), c([], g('a', con({ a: 2 })))).map((p) => [p.tipo, p.temas]), [['guion_actualizado', [1]]])
  assert.deepEqual(pasosDelCurso(c([]), { ...c([]), curso: 'Otro nombre', carpetaUrl: 'https://drive.google.com/drive/folders/otra' }).map((p) => [p.tipo, p.datos.campos]), [['curso_cambiado', ['nombre', 'carpeta']]])
  assert.deepEqual(pasosDelCurso({}, { id: 'x', guionesUnidad: { 1: null, a: { archivos: [guion(1, 1)] } }, syllabus: null }), []) // datos raros: no se cae
})

test('fasesDe: una fase nunca termina antes de empezar ni pasa del momento actual', () => {
  const base0 = { creado_en: '2026-12-01T00:00:00Z', unidades: 2, unidades_ok: 2, unidades_con_guion: 0, unidades_guion_ok: 0, temas: 0, con_auditor: 0, con_general: 0, aprobados: 0, cambiados: 0, disenadores: [], auditores: [] }
  const ahora = new Date('2026-12-10T00:00:00Z')
  const f = fases.fasesDe(base0, {}, ahora)
  assert.deepEqual(f.map((x) => [x.clave, x.estado]), [['unidades', 'hecha'], ['guiones', 'en_curso'], ['diseno', 'pendiente'], ['pedagogica', 'pendiente'], ['calidad', 'pendiente']])
  for (const x of fases.fasesDe({ ...base0, enviado_en: '2026-12-20T00:00:00Z', temas: 1, con_auditor: 1, primera_enviada: '2026-12-30T00:00:00Z', ultima_enviada: '2026-12-05T00:00:00Z' }, {}, ahora)) {
    if (x.desde) assert.ok(new Date(x.desde) <= ahora, x.clave); if (x.hasta) assert.ok(new Date(x.hasta) >= new Date(x.desde), x.clave)
  }
  // sumar o cambiar diseñadores renueva asignado_en: la espera se cuenta hasta la primera asignación, aunque esa persona ya no esté
  const espera = (mas, h) => fases.fasesDe({ ...base0, enviado_en: '2026-12-02T00:00:00Z', asignado_en: '2026-12-09T00:00:00Z', disenadores: [{ id: 1, nombre: 'D', desde: '2026-12-05T00:00:00Z' }], ...mas }, h, ahora)[2].espera_hasta.slice(0, 10)
  assert.deepEqual([espera({}, {}), espera({}, { disenador_asignado: { min: '2026-12-03T00:00:00Z', max: '2026-12-09T00:00:00Z' } })], ['2026-12-05', '2026-12-03'])
  // un tema aprobado que cambió lo tiene otra vez el diseñador
  const t = fases.fasesDe({ ...base0, enviado_en: '2026-12-02T00:00:00Z', temas: 2, aprobados: 1, cambiados: 1, disenadores: [{ id: 1, nombre: 'D' }] }, {}, ahora)
  assert.deepEqual(fases.quienLoTiene({ cambiados: 1, con_general: 0 }, t, { docente: {}, disenadores: [{ id: 1, nombre: 'D' }], auditores: [], calidad: [] }).map((x) => [x.rol, x.motivo]), [['disenador', 'correcciones']])
})
