// Auditoría de unidades (sql/062): el diseñador envía la unidad, el auditor asignado aprueba o manda a corregir cada recurso, y no puede hacer nada más.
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
const PUERTO_PG = 56462
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ova-pg-audu-'))
const servidorPg = new EmbeddedPostgres({ databaseDir: dir, user: 'postgres', password: 'duenio', port: PUERTO_PG, persistent: false })
const CLAVE = 'ClaveSegura123'
let servidor, base, pool, dueno
const ids = {}, pide = {}

before(async () => {
  await servidorPg.initialise()
  await servidorPg.start()
  await servidorPg.createDatabase('ova')
  dueno = new pg.Client({ connectionString: `postgres://postgres:duenio@localhost:${PUERTO_PG}/ova` })
  await dueno.connect()
  await dueno.query("CREATE ROLE ova_app LOGIN PASSWORD 'appclave' NOSUPERUSER NOBYPASSRLS")
  const sql = path.join(aqui, '..', 'sql')
  for (const f of fs.readdirSync(sql).filter((x) => /^\d{3}_.*\.sql$/.test(x)).sort()) await dueno.query(fs.readFileSync(path.join(sql, f), 'utf8'))
  for (const f of ['062_auditoria_unidades.sql', '063_notificaciones_y_chat_unidad.sql', '064_mensajes_editados.sql']) await dueno.query(fs.readFileSync(path.join(sql, f), 'utf8')) // idempotentes
  process.env.DATABASE_URL = `postgres://ova_app:appclave@localhost:${PUERTO_PG}/ova`
  process.env.JWT_SECRET = crypto.randomBytes(48).toString('hex')
  process.env.PRUEBAS_PLANTILLAS = '0'
  process.env.LIMITE_LOGIN = '1000'
  process.env.LIMITE_EDITAR_RECURSO = '500'
  const { crearApp } = await import('../src/app.js')
  const db = await import('../src/db.js')
  const { hashClave } = await import('../src/seguridad.js')
  const { Q } = await import('../src/consultas.js')
  pool = db.pool
  const clave = await hashClave(CLAVE)
  for (const [n, roles] of [['ana', ['docente']], ['eva', ['docente', 'auditor_unidades']], ['dina', ['disenador']], ['dario', ['disenador', 'auditor_unidades']], ['aura', ['auditor_unidades']], ['otro', ['auditor_unidades']], ['coco', ['coordinador']], ['admin', ['admin']]]) ids[n] = (await pool.query(Q.usuarioCrear, [n, n + '@u.co', clave, roles])).rows[0].id
  servidor = crearApp().listen(0)
  base = 'http://127.0.0.1:' + servidor.address().port
  for (const n of Object.keys(ids)) pide[n] = await entrar(n + '@u.co')
})

after(async () => {
  servidor && servidor.close()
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
const espera = async (promesa, estado) => { const r = await promesa; assert.equal(r.estado, estado, JSON.stringify(r.datos)); return r.datos }
const A = '/auditoria-unidades'
const cur = () => A + '/cursos/' + ids.ana + '/c1'
const dis = (ruta) => A + '/proyectos/c1' + ruta + '?propietario=' + ids.ana
const contenido = (r) => '/proyectos/c1/pipeline/recursos/' + r + '/contenido?propietario=' + ids.ana
const verCurso = async () => (await espera(pide.aura('GET', cur()), 200))
const huella = async (id) => (await verCurso()).unidades.flatMap((u) => u.recursos).find((r) => r.id === id).auditoria.huella
const recurso = (id, unidad, estado, generador = 'H5P') => pool.query(`INSERT INTO pipeline_recursos (propietario_id, proyecto_id, id, unidad, tema, codigo, titulo, generador, estado, plantilla, contenido, enlace_guion, aprobado_en, actualizado_en)
  VALUES ($1, 'c1', $2, $3, 1, $2, 'Rec ' || $2, $5, $4, 'pub-x', '{"a":"b"}'::jsonb, 'https://docs.google.com/document/d/guion12345', now() - interval '1 minute', now())`, [ids.ana, id, unidad, estado, generador])

test('preparación: curso c1 de Ana con Dina de diseñadora, dos unidades', async () => {
  const curso = { id: 'c1', programa: 'P', curso: 'Curso c1', creado: Date.now(), syllabusUrl: 'https://docs.google.com/document/d/syllabusX1234', carpetaUrl: 'https://drive.google.com/drive/folders/carpeta1',
    syllabus: { estado: 'listo', mensaje: '', documentos: [1, 2].map((u) => ({ unidad: u, nombre: 'Nombre ' + u, url: 'https://docs.google.com/document/d/g' + u + 'abcdefghij', aprobado: true, visto: true, temas: [] })) },
    recursos: [], guiones: [], info: { nivel: 'Profesional' },
    guionesUnidad: Object.fromEntries([1, 2].map((u) => [u, { fecha: 1, archivos: [{ nombre: 'G', tema: 1, url: 'https://docs.google.com/document/d/u' + u + 'g1abcdefghij', aprobado: true, info: {} }] }])) }
  await espera(pide.ana('PUT', '/proyectos/c1', curso), 200)
  await espera(pide.ana('POST', '/proyectos/c1/enviar-diseno', {}), 200)
  await espera(pide.coco('POST', '/diseno/asignar', { propietarioId: ids.ana, proyectoId: 'c1', disenadorIds: [ids.dina] }), 200)
  await recurso('U1-T1-R1', 1, 'GENERADO'); await recurso('U1-T1-R2', 1, 'POR_REVISAR'); await recurso('U1-T1-R3', 1, 'PENDIENTE', 'VIDEO')
  await recurso('U2-T1-R1', 2, 'GENERADO')
})

test('asignar auditores: solo coordinación o administración; también puede ser quien diseña el curso', async () => {
  const cuerpo = (l) => ({ propietarioId: ids.ana, proyectoId: 'c1', auditorIds: l })
  for (const n of ['ana', 'dina', 'aura']) { await espera(pide[n]('POST', A + '/asignar', cuerpo([ids.aura])), 403); await espera(pide[n]('GET', A + '/asignacion'), 403) }
  await espera(pide.coco('POST', A + '/asignar', cuerpo([ids.dina])), 400) // no es auditora
  await espera(pide.coco('POST', '/diseno/asignar', { propietarioId: ids.ana, proyectoId: 'c1', disenadorIds: [ids.dina, ids.dario] }), 200)
  await espera(pide.coco('POST', A + '/asignar', cuerpo([ids.aura, ids.dario])), 200)
  const a = await espera(pide.coco('GET', A + '/asignacion'), 200)
  assert.deepEqual(a.cursos[0].auditores.map((x) => x.nombre), ['aura', 'dario'])
  assert.deepEqual(a.auditores.map((x) => [x.nombre, x.carga]), [['aura', 1], ['dario', 1], ['eva', 0], ['otro', 0]])
  assert.equal(a.cursos[0].unidades, 2)
  // Dario diseña y audita el mismo curso: tiene las dos listas y, como diseñador, sigue abriendo los recursos que aún no se enviaron.
  assert.deepEqual((await espera(pide.dario('GET', cur()), 200)).unidades, [])
  assert.equal((await espera(pide.dario('GET', A + '/mias'), 200)).length, 1)
  assert.equal((await espera(pide.dario('GET', '/diseno/mios'), 200)).length, 1)
  await espera(pide.dario('GET', contenido('U1-T1-R2')), 200)
  await espera(pide.coco('POST', '/diseno/asignar', { propietarioId: ids.ana, proyectoId: 'c1', disenadorIds: [ids.dina] }), 200)
  await espera(pide.coco('POST', A + '/asignar', cuerpo([ids.aura])), 200)
  await espera(pide.dario('GET', cur()), 403)
})

test('el auditor no ve nada hasta que le envían la unidad, y solo se envía completa', async () => {
  assert.deepEqual((await verCurso()).unidades, [])
  await espera(pide.aura('GET', contenido('U1-T1-R1')), 403)
  const p = await espera(pide.dina('GET', '/proyectos/c1/pipeline?propietario=' + ids.ana), 200)
  assert.deepEqual(p.auditoria.auditores, ['aura'])
  // solo quien diseña (o administración) envía y responde; la docente y la coordinación solo miran
  assert.equal(p.auditoria.puede, true)
  assert.equal((await espera(pide.admin('GET', '/proyectos/c1/pipeline?propietario=' + ids.ana), 200)).auditoria.puede, true)
  assert.equal((await espera(pide.coco('GET', '/proyectos/c1/pipeline?propietario=' + ids.ana), 200)).auditoria.puede, false)
  assert.equal((await espera(pide.ana('GET', '/proyectos/c1/pipeline'), 200)).auditoria.puede, false)
  assert.deepEqual(p.auditoria.unidades[0].faltan, [{ codigo: 'U1-T1-R2', motivo: 'falta aprobarlo' }]) // el video no cuenta
  assert.equal(p.auditoria.unidades[0].total, 2)
  assert.match((await espera(pide.dina('POST', dis('/unidades/1/enviar'), {}), 409)).error, /U1-T1-R2 falta aprobarlo/)
  await espera(pide.dina('POST', dis('/unidades/9/enviar'), {}), 404)
  await pool.query("UPDATE pipeline_recursos SET estado = 'GENERADO' WHERE id = 'U1-T1-R2'")
  for (const n of ['aura', 'dario', 'coco']) await espera(pide[n]('POST', dis('/unidades/1/enviar'), {}), 403)
  await espera(pide.ana('POST', A + '/proyectos/c1/unidades/1/enviar', {}), 409) // la docente no diseña
  await espera(pide.dina('POST', dis('/unidades/1/enviar'), {}), 200)
  await espera(pide.dina('POST', dis('/unidades/1/enviar'), {}), 409)
})

test('el auditor ve solo la unidad enviada, con su guion y sin Drive, y no puede editar, aprobar en Drive ni leer el resto del curso', async () => {
  const c = await verCurso()
  assert.deepEqual(c.unidades.map((u) => [u.unidad, u.nombre, u.estado, u.enviada_por, u.recursos.length]), [[1, 'Nombre 1', 'en_auditoria', 'dina', 2]])
  assert.equal(c.unidades[0].recursos[0].enlaceGuion, 'https://docs.google.com/document/d/guion12345'); assert.equal(c.unidades[0].recursos[0].enlaceRecurso, undefined)
  assert.deepEqual((await espera(pide.aura('GET', contenido('U1-T1-R1')), 200)).contenido, { a: 'b' })
  await espera(pide.aura('GET', contenido('U2-T1-R1')), 403)   // unidad sin enviar
  await espera(pide.otro('GET', contenido('U1-T1-R1')), 403)   // auditor de otro curso
  await espera(pide.otro('GET', cur()), 403)
  const q = '?propietario=' + ids.ana
  await espera(pide.aura('PUT', contenido('U1-T1-R1'), { contenido: { a: 'x' } }), 403)
  await espera(pide.aura('POST', '/proyectos/c1/pipeline/recursos/U1-T1-R1/aprobar' + q, {}), 403)
  await espera(pide.aura('POST', '/proyectos/c1/pipeline/recursos/U1-T1-R1/h5p' + q, {}), 403)
  await espera(pide.aura('POST', '/proyectos/c1/pipeline/h5p' + q, { regenerar: ['U1-T1-R1'] }), 403)
  await espera(pide.aura('PUT', '/proyectos/c1/pipeline/recursos/imagen' + q, { recursoId: 'U1-T1-R1', imagenUrl: '' }), 403)
  for (const r of ['/proyectos/c1/pipeline' + q, '/proyectos', '/diseno/cursos/' + ids.ana + '/c1', '/diseno/mios', '/diseno/bandeja', '/usuarios', '/seguimiento/cursos/' + ids.ana + '/c1']) await espera(pide.aura('GET', r), 403)
  const mias = await espera(pide.aura('GET', A + '/mias'), 200)
  assert.deepEqual(mias.map((x) => [x.curso, x.docente, x.disenador, x.en_auditoria, x.aprobadas]), [['Curso c1', 'ana', 'dina', 1, 0]])
  assert.deepEqual(await espera(pide.otro('GET', A + '/mias'), 200), [])
  for (const n of ['ana', 'dina', 'coco']) await espera(pide[n]('GET', A + '/mias'), 403)
})

test('pedir corrección: exige comentario, el diseñador la ve, corrige y la devuelve', async () => {
  const r1 = cur() + '/recursos/U1-T1-R1'
  await espera(pide.aura('POST', r1 + '/corregir', { mensaje: '  ' }), 400)
  await espera(pide.dina('POST', r1 + '/corregir', { mensaje: 'x' }), 403)
  await espera(pide.aura('POST', cur() + '/recursos/U2-T1-R1/corregir', { mensaje: 'x' }), 404)
  await espera(pide.aura('POST', r1 + '/corregir', { mensaje: 'La imagen está cortada' }), 200)
  await espera(pide.aura('POST', r1 + '/corregir', { mensaje: 'otra vez' }), 409)
  assert.equal((await espera(pide.dina('GET', '/diseno/mios'), 200))[0].correcciones_auditor, 1)
  const p = await espera(pide.dina('GET', '/proyectos/c1/pipeline?propietario=' + ids.ana), 200)
  const a = p.recursos.find((x) => x.id === 'U1-T1-R1').auditoria
  assert.deepEqual([a.estado, a.mensajes.map((m) => [m.rol, m.tipo, m.autor, m.texto])], ['correccion', [['auditor', 'correccion', 'aura', 'La imagen está cortada']]])
  assert.equal(p.recursos.find((x) => x.id === 'U2-T1-R1').auditoria, undefined)
  // mientras lo arregla (editado sin aprobar) no se puede devolver, ni el auditor lo ve a medias
  await pool.query("UPDATE pipeline_recursos SET contenido = '{\"a\":\"nuevo\"}'::jsonb, contenido_editado_en = now() WHERE id = 'U1-T1-R1'")
  assert.match((await espera(pide.dina('POST', dis('/recursos/U1-T1-R1/corregida'), {}), 409)).error, /cambios sin aprobar/)
  await espera(pide.aura('GET', contenido('U1-T1-R1')), 409)
  await pool.query("UPDATE pipeline_recursos SET aprobado_en = now() + interval '1 second', actualizado_en = now() + interval '2 seconds' WHERE id = 'U1-T1-R1'")
  await espera(pide.aura('POST', A + '/proyectos/c1/recursos/U1-T1-R1/corregida?propietario=' + ids.ana, {}), 403)
  await espera(pide.dina('POST', dis('/recursos/U1-T1-R1/corregida'), { mensaje: 'Listo' }), 200)
  await espera(pide.dina('POST', dis('/recursos/U1-T1-R1/corregida'), {}), 409)
  await espera(pide.dina('POST', dis('/recursos/U1-T1-R1/comentar'), { mensaje: 'Cambié la foto' }), 200)
  const v = (await verCurso()).unidades[0].recursos[0].auditoria
  assert.deepEqual([v.estado, v.mensajes.map((m) => m.tipo)], ['corregido', ['correccion', 'corregido', 'comentario']])
  assert.equal((await espera(pide.dina('GET', '/diseno/mios'), 200))[0].correcciones_auditor, 0)
})

test('aprobar: recurso por recurso, con la versión que se vio, y luego la unidad', async () => {
  const vieja = await huella('U1-T1-R1')
  await espera(pide.aura('POST', cur() + '/unidades/1/aprobar', {}), 409)
  await espera(pide.aura('POST', cur() + '/unidades/2/aprobar', {}), 404)
  assert.equal((await espera(pide.aura('POST', cur() + '/recursos/U1-T1-R1/aprobar', { huella: 'otra' }), 409)).cambio, true)
  await espera(pide.dina('POST', cur() + '/recursos/U1-T1-R1/aprobar', { huella: vieja }), 403)
  await espera(pide.aura('POST', cur() + '/recursos/U1-T1-R1/aprobar', { huella: vieja }), 200)
  await espera(pide.aura('POST', cur() + '/recursos/U1-T1-R2/aprobar', { huella: await huella('U1-T1-R2') }), 200)
  await espera(pide.aura('POST', cur() + '/unidades/1/aprobar', {}), 200)
  await espera(pide.aura('POST', cur() + '/unidades/1/aprobar', {}), 409)
  await espera(pide.dina('POST', dis('/unidades/1/enviar'), {}), 409) // aprobada y sin cambios
  // volver a publicar sin tocar el contenido no cuenta como cambio
  await pool.query("UPDATE pipeline_recursos SET aprobado_en = now() + interval '3 seconds', actualizado_en = now() + interval '4 seconds' WHERE id = 'U1-T1-R2'")
  assert.equal((await verCurso()).unidades[0].cambios, 0)
})

test('si un recurso cambia después de aprobado, se nota y la unidad se puede volver a enviar', async () => {
  await pool.query("UPDATE pipeline_recursos SET contenido = '{\"a\":\"otro\"}'::jsonb WHERE id = 'U1-T1-R2'")
  const u = (await verCurso()).unidades[0]
  assert.deepEqual([u.estado, u.cambios, u.aprobados, u.recursos[1].auditoria.cambio], ['aprobada', 1, 1, true])
  await espera(pide.dina('POST', dis('/unidades/1/enviar'), {}), 200)
  await espera(pide.aura('POST', cur() + '/unidades/1/aprobar', {}), 409)
  await espera(pide.aura('POST', cur() + '/recursos/U1-T1-R2/aprobar', { huella: await huella('U1-T1-R2') }), 200)
  await espera(pide.aura('POST', cur() + '/unidades/1/aprobar', {}), 200)
  // una corrección sobre una unidad aprobada la devuelve a auditoría
  await espera(pide.aura('POST', cur() + '/recursos/U1-T1-R2/corregir', { mensaje: 'Me faltó esto' }), 200)
  assert.equal((await verCurso()).unidades[0].estado, 'en_auditoria')
})

test('la docente dueña puede auditar su propio curso, y quien lo diseña y audita hace los dos papeles', async () => {
  const q = '?propietario=' + ids.eva, suyo = A + '/cursos/' + ids.eva + '/c2'
  await espera(pide.eva('PUT', '/proyectos/c2', { id: 'c2', programa: 'P', curso: 'Curso c2', creado: Date.now(), syllabusUrl: 'https://docs.google.com/document/d/syllabusX1234', carpetaUrl: 'https://drive.google.com/drive/folders/carpeta1',
    syllabus: { estado: 'listo', mensaje: '', documentos: [{ unidad: 1, nombre: 'Uno', url: 'https://docs.google.com/document/d/g1abcdefghij', aprobado: true, visto: true, temas: [] }] }, recursos: [], guiones: [], info: { nivel: 'Profesional' },
    guionesUnidad: { 1: { fecha: 1, archivos: [{ nombre: 'G', tema: 1, url: 'https://docs.google.com/document/d/u1g1abcdefghij', aprobado: true, info: {} }] } } }), 200)
  await espera(pide.eva('POST', '/proyectos/c2/enviar-diseno', {}), 200)
  await espera(pide.coco('POST', '/diseno/asignar', { propietarioId: ids.eva, proyectoId: 'c2', disenadorIds: [ids.dario] }), 200)
  await pool.query("INSERT INTO pipeline_recursos (propietario_id, proyecto_id, id, unidad, tema, codigo, titulo, generador, estado, plantilla, contenido, aprobado_en, actualizado_en) VALUES ($1, 'c2', 'R1', 1, 1, 'R1', 'Uno', 'H5P', 'GENERADO', 'pub-x', '{\"a\":1}'::jsonb, now() - interval '1 minute', now())", [ids.eva])
  await espera(pide.coco('POST', A + '/asignar', { propietarioId: ids.eva, proyectoId: 'c2', auditorIds: [ids.eva, ids.dario] }), 200)
  await espera(pide.dario('POST', A + '/proyectos/c2/unidades/1/enviar' + q, {}), 200)
  await espera(pide.dario('POST', suyo + '/recursos/R1/corregir', { mensaje: 'Me falta algo' }), 200)
  await espera(pide.dario('POST', A + '/proyectos/c2/recursos/R1/corregida' + q, {}), 200)
  await espera(pide.eva('GET', '/proyectos/c2/pipeline/recursos/R1/contenido' + q), 200)
  const h = (await espera(pide.eva('GET', suyo), 200)).unidades[0].recursos[0].auditoria.huella
  await espera(pide.eva('POST', suyo + '/recursos/R1/aprobar', { huella: h }), 200)
  await espera(pide.eva('POST', suyo + '/unidades/1/aprobar', {}), 200)
})

test('chat de la unidad: los dos escriben, el enlace es opcional y nadie más entra', async () => {
  const deAura = cur() + '/unidades/1/chat', deDina = dis('/unidades/1/chat')
  await espera(pide.dina('POST', deDina, { texto: ' Revisé todo ' }), 200)
  await espera(pide.aura('POST', deAura, { texto: 'Aquí van', enlace: 'https://docs.google.com/document/d/x' }), 200)
  await espera(pide.aura('POST', deAura, { enlace: 'https://docs.google.com/document/d/y' }), 200)
  await espera(pide.aura('POST', deAura, { texto: '  ' }), 400)
  for (const enlace of ['javascript:alert(1)', 'sin enlace']) await espera(pide.aura('POST', deAura, { texto: 'x', enlace }), 400)
  assert.deepEqual((await espera(pide.dina('GET', deDina), 200)).mensajes.map((m) => [m.rol, m.autor, m.texto, m.enlace]), [
    ['disenador', 'dina', 'Revisé todo', null], ['auditor', 'aura', 'Aquí van', 'https://docs.google.com/document/d/x'], ['auditor', 'aura', '', 'https://docs.google.com/document/d/y']])
  assert.equal((await verCurso()).unidades[0].chat, 3)
  await espera(pide.aura('GET', cur() + '/unidades/2/chat'), 404) // sin enviar
  for (const n of ['otro', 'dina']) await espera(pide[n]('GET', deAura), 403)
  await espera(pide.aura('GET', deDina), 403)
  await espera(pide.dina('POST', dis('/unidades/2/enviar'), { texto: 'Lista', enlace: 'https://a.co/b' }), 200) // la nota del envío queda en el chat
  assert.deepEqual((await espera(pide.aura('GET', cur() + '/unidades/2/chat'), 200)).mensajes.map((m) => [m.texto, m.enlace]), [['Lista', 'https://a.co/b']])
})

test('notificaciones: cada acción avisa a la otra parte, solo a ella, y se marcan leídas', async () => {
  const de = async (n) => espera(pide[n]('GET', '/notificaciones'), 200)
  const dina = await de('dina'), aura = await de('aura')
  assert.equal(dina.lista[0].tipo, 'chat'); assert.equal(dina.lista[0].veces, 2) // dos mensajes seguidos, una sola notificación
  assert.deepEqual([dina.lista[0].curso, dina.lista[0].autor, dina.lista[0].unidad, dina.lista[0].para], ['Curso c1', 'aura', 1, 'disenador'])
  for (const t of ['correccion', 'unidad_aprobada']) assert.ok(dina.lista.some((x) => x.tipo === t), t)
  for (const t of ['asignado', 'unidad_enviada', 'unidad_reenviada', 'corregido', 'comentario', 'chat']) assert.ok(aura.lista.some((x) => x.tipo === t), t)
  assert.ok(!aura.lista.some((x) => x.autor === 'aura'))
  assert.equal(aura.lista[0].texto, 'Lista'); assert.equal(aura.sinLeer, aura.lista.length)
  assert.deepEqual((await de('otro')).lista, [])
  await espera(pide.dina('POST', '/notificaciones/leidas', { ids: [aura.lista[0].id] }), 200) // ajena: no la toca
  assert.equal((await de('aura')).sinLeer, aura.sinLeer)
  await espera(pide.aura('POST', '/notificaciones/leidas', { ids: [aura.lista[0].id] }), 200)
  assert.equal((await de('aura')).sinLeer, aura.sinLeer - 1)
  await espera(pide.aura('POST', '/notificaciones/leidas', { todas: true }), 200)
  assert.equal((await de('aura')).sinLeer, 0)
  await espera(pide.aura('POST', '/notificaciones/leidas', {}), 400)
})

test('el aviso llega al instante a quien está conectado', async () => {
  assert.equal((await fetch(base + '/api/notificaciones/vivo')).status, 401)
  const corte = new AbortController()
  const login = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-ova': '1' }, body: JSON.stringify({ correo: 'aura@u.co', clave: CLAVE }) })
  const r = await fetch(base + '/api/notificaciones/vivo', { headers: { cookie: login.headers.get('set-cookie').split(';')[0] }, signal: corte.signal })
  assert.match(r.headers.get('content-type'), /event-stream/)
  const lector = r.body.getReader(), leer = async () => new TextDecoder().decode((await lector.read()).value)
  assert.match(await leer(), /event: lista/)
  await espera(pide.dina('POST', dis('/unidades/1/chat'), { texto: 'hola' }), 200)
  assert.match(await leer(), /event: nueva/)
  corte.abort()
})

test('cada uno edita y elimina solo lo suyo; retirar una corrección devuelve el recurso a como estaba', async () => {
  const r1 = cur() + '/recursos/U2-T1-R1', d1 = (m) => dis('/recursos/U2-T1-R1/mensajes/' + m)
  const aud = async () => (await verCurso()).unidades.find((u) => u.unidad === 2).recursos[0].auditoria
  const de = async (n) => (await espera(pide[n]('GET', '/notificaciones'), 200)).lista
  // comentario: se edita (queda la marca y la notificación cita lo nuevo) y se elimina
  await espera(pide.aura('POST', r1 + '/comentar', { mensaje: 'Pruba' }), 200)
  let m = (await aud()).mensajes[0]
  assert.equal(m.autor_id, ids.aura); assert.equal(m.editado_en, null)
  await espera(pide.dina('PATCH', d1(m.id), { mensaje: 'ajeno' }), 404)
  await espera(pide.dina('DELETE', d1(m.id)), 404)
  await espera(pide.otro('DELETE', r1 + '/mensajes/' + m.id), 403)
  await espera(pide.aura('PATCH', r1 + '/mensajes/' + m.id, { mensaje: ' ' }), 400)
  await espera(pide.aura('PATCH', cur() + '/recursos/U1-T1-R1/mensajes/' + m.id, { mensaje: 'x' }), 404) // de otro recurso
  await espera(pide.aura('PATCH', r1 + '/mensajes/' + m.id, { mensaje: 'Prueba' }), 200)
  m = (await aud()).mensajes[0]
  assert.equal(m.texto, 'Prueba'); assert.ok(m.editado_en)
  assert.equal((await de('dina'))[0].texto, 'Prueba')
  await espera(pide.aura('DELETE', r1 + '/mensajes/' + m.id), 200)
  assert.deepEqual((await aud()).mensajes, [])
  assert.ok(!(await de('dina')).some((x) => x.recurso_id === 'U2-T1-R1'))
  // corrección por error: al eliminarla se retira
  await espera(pide.aura('POST', r1 + '/corregir', { mensaje: 'Por error' }), 200)
  await espera(pide.aura('DELETE', r1 + '/mensajes/' + (await aud()).mensajes[0].id), 200)
  assert.deepEqual([(await aud()).estado, (await aud()).mensajes.length], ['sin_revisar', 0])
  // con respuesta ya no se elimina; el «corregido» sí, y vuelve a quedar pendiente
  await espera(pide.aura('POST', r1 + '/corregir', { mensaje: 'Falta la fuente' }), 200)
  await espera(pide.dina('POST', dis('/recursos/U2-T1-R1/corregida'), {}), 200)
  let [c, h] = (await aud()).mensajes
  await espera(pide.aura('DELETE', r1 + '/mensajes/' + c.id), 409)
  await espera(pide.aura('PATCH', r1 + '/mensajes/' + c.id, { mensaje: 'Falta la fuente APA' }), 200)
  await espera(pide.dina('DELETE', d1(h.id)), 200)
  assert.equal((await aud()).estado, 'correccion')
  await espera(pide.dina('POST', dis('/recursos/U2-T1-R1/corregida'), {}), 200)
  await espera(pide.aura('POST', r1 + '/corregir', { mensaje: 'Otra' }), 200) // segunda vuelta: al retirarla queda como corregido
  await espera(pide.aura('DELETE', r1 + '/mensajes/' + (await aud()).mensajes[2].id), 200)
  assert.equal((await aud()).estado, 'corregido')
  // chat de la unidad
  const deAura = cur() + '/unidades/2/chat', deDina = dis('/unidades/2/chat')
  const x = (await espera(pide.aura('POST', deAura, { texto: 'Aquí', enlace: 'https://a.co/mal' }), 200)).mensaje
  await espera(pide.dina('DELETE', A + '/proyectos/c1/unidades/2/chat/' + x.id + '?propietario=' + ids.ana), 404)
  await espera(pide.aura('PATCH', deAura + '/' + x.id, {}), 400)
  await espera(pide.aura('PATCH', deAura + '/' + x.id, { texto: 'Aquí está', enlace: 'https://a.co/bien' }), 200)
  const y = (await espera(pide.dina('GET', deDina), 200)).mensajes.at(-1)
  assert.deepEqual([y.texto, y.enlace, Boolean(y.editado_en)], ['Aquí está', 'https://a.co/bien', true])
  await espera(pide.aura('DELETE', deAura + '/' + x.id), 200)
  await espera(pide.aura('DELETE', deAura + '/' + x.id), 404)
  assert.ok(!(await espera(pide.dina('GET', deDina), 200)).mensajes.some((z) => z.id === x.id))
  assert.ok(!(await de('dina')).some((z) => z.tipo === 'chat' && z.unidad === 2))
  // sin la 064: se lee y se elimina, pero editar avisa que falta
  await dueno.query('ALTER TABLE auditoria_mensajes DROP COLUMN editado_en')
  await espera(pide.aura('PATCH', r1 + '/mensajes/' + c.id, { mensaje: 'x' }), 503)
  assert.equal((await aud()).mensajes.length, 2)
})

test('quitar al auditor le quita el acceso; sin la migración el resto de Praxia sigue funcionando', async () => {
  await espera(pide.admin('POST', A + '/asignar', { propietarioId: ids.ana, proyectoId: 'c1', auditorIds: [] }), 200)
  await espera(pide.aura('GET', cur()), 403)
  await espera(pide.aura('GET', contenido('U1-T1-R1')), 403)
  // solo con la 063 pendiente la auditoría sigue; el chat avisa que falta
  await dueno.query('DROP TABLE auditoria_chat, notificaciones')
  assert.ok((await espera(pide.dina('GET', '/proyectos/c1/pipeline?propietario=' + ids.ana), 200)).auditoria)
  await espera(pide.dina('GET', dis('/unidades/1/chat')), 503)
  assert.deepEqual(await espera(pide.dina('GET', '/notificaciones'), 200), { lista: [], sinLeer: 0 })
  await dueno.query('DROP TABLE curso_auditores, auditoria_unidades, auditoria_recursos, auditoria_mensajes')
  assert.equal((await espera(pide.dina('GET', '/proyectos/c1/pipeline?propietario=' + ids.ana), 200)).auditoria, null)
  assert.equal((await espera(pide.dina('GET', '/diseno/mios'), 200)).length, 1)
  await espera(pide.dina('GET', contenido('U1-T1-R1')), 200)
  await espera(pide.dina('POST', dis('/unidades/2/enviar'), {}), 503)
})
