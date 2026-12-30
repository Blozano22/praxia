// Auditoría de unidades (sql/062 y 065): se envía por tema y pasa por dos revisiones, el auditor asignado al curso y el auditor de calidad. Ninguno puede hacer nada más que revisar.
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
  for (const f of ['062_auditoria_unidades.sql', '063_notificaciones_y_chat_unidad.sql', '064_mensajes_editados.sql', '065_auditor_general.sql', '066_partes_de_la_correccion.sql', '071_auditores_calidad.sql', '072_aprobar_por_partes.sql', '073_silenciar_curso.sql']) await dueno.query(fs.readFileSync(path.join(sql, f), 'utf8')) // idempotentes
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
  for (const [n, roles] of [['ana', ['docente']], ['eva', ['docente', 'auditor_unidades']], ['dina', ['disenador']], ['dario', ['disenador', 'auditor_unidades']], ['aura', ['auditor_unidades']], ['otro', ['auditor_unidades']], ['gala', ['auditor_general']], ['coco', ['coordinador']], ['admin', ['admin']]]) ids[n] = (await pool.query(Q.usuarioCrear, [n, n + '@u.co', clave, roles])).rows[0].id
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
const cur = () => A + '/cursos/' + ids.ana + '/c1' // auditor pedagógico
const gen = () => A + '/general/' + ids.ana + '/c1' // auditor de calidad
const dis = (ruta) => A + '/proyectos/c1' + ruta + '?propietario=' + ids.ana
const contenido = (r) => '/proyectos/c1/pipeline/recursos/' + r + '/contenido?propietario=' + ids.ana
const verCurso = async (n = 'aura') => (await espera(pide[n]('GET', n === 'gala' ? gen() : cur()), 200))
const verPipe = async () => espera(pide.dina('GET', '/proyectos/c1/pipeline?propietario=' + ids.ana), 200)
const rec = async (id, n = 'aura') => (await verCurso(n)).unidades.flatMap((u) => u.recursos).find((r) => r.id === id).auditoria
const aprobar = async (id, n = 'aura') => espera(pide[n]('POST', (n === 'gala' ? gen() : cur()) + '/recursos/' + id + '/aprobar', { huella: (await rec(id, n)).huella }), 200)
const estados = (u) => u.temas.map((t) => [t.tema, t.estado])
const recurso = (id, unidad, tema, estado, generador = 'H5P') => pool.query(`INSERT INTO pipeline_recursos (propietario_id, proyecto_id, id, unidad, tema, codigo, titulo, generador, estado, plantilla, contenido, enlace_guion, aprobado_en, actualizado_en)
  VALUES ($1, 'c1', $2, $3, $6, $2, 'Rec ' || $2, $5, $4, 'pub-x', '{"a":"b"}'::jsonb, 'https://docs.google.com/document/d/guion12345', now() - interval '1 minute', now())`, [ids.ana, id, unidad, estado, generador, tema])

test('preparación: curso c1 de Ana con Dina de diseñadora, dos unidades y la primera con presentación y dos temas', async () => {
  const curso = { id: 'c1', programa: 'P', curso: 'Curso c1', creado: Date.now(), syllabusUrl: 'https://docs.google.com/document/d/syllabusX1234', carpetaUrl: 'https://drive.google.com/drive/folders/carpeta1',
    syllabus: { estado: 'listo', mensaje: '', documentos: [1, 2].map((u) => ({ unidad: u, nombre: 'Nombre ' + u, url: 'https://docs.google.com/document/d/g' + u + 'abcdefghij', aprobado: true, visto: true, temas: [] })) },
    recursos: [], guiones: [], info: { nivel: 'Profesional' },
    guionesUnidad: Object.fromEntries([1, 2].map((u) => [u, { fecha: 1, archivos: [{ nombre: 'G', tema: 1, url: 'https://docs.google.com/document/d/u' + u + 'g1abcdefghij', aprobado: true, info: {} }] }])) }
  await espera(pide.ana('PUT', '/proyectos/c1', curso), 200)
  await espera(conMatrices(pool, 'ana@u.co', 'c1', () => pide.ana('POST', '/proyectos/c1/enviar-diseno', {})), 200)
  await espera(pide.coco('POST', '/diseno/asignar', { propietarioId: ids.ana, proyectoId: 'c1', disenadorIds: [ids.dina] }), 200)
  await recurso('U1-PRES', 1, null, 'GENERADO'); await recurso('U1-T1-R1', 1, 1, 'GENERADO'); await recurso('U1-T1-R3', 1, 1, 'PENDIENTE', 'VIDEO'); await recurso('U1-T2-R1', 1, 2, 'POR_REVISAR')
  await recurso('U2-T1-R1', 2, 1, 'GENERADO')
})

test('asignar auditores: solo coordinación o administración; también puede ser quien diseña el curso', async () => {
  const cuerpo = (l) => ({ propietarioId: ids.ana, proyectoId: 'c1', auditorIds: l })
  for (const n of ['ana', 'dina', 'aura', 'gala']) { await espera(pide[n]('POST', A + '/asignar', cuerpo([ids.aura])), 403); await espera(pide[n]('GET', A + '/asignacion'), 403) }
  for (const n of ['dina', 'gala']) await espera(pide.coco('POST', A + '/asignar', cuerpo([ids[n]])), 400) // ni la diseñadora ni la auditora de calidad son auditoras pedagógicas
  await espera(pide.coco('POST', '/diseno/asignar', { propietarioId: ids.ana, proyectoId: 'c1', disenadorIds: [ids.dina, ids.dario] }), 200)
  await espera(pide.coco('POST', A + '/asignar', cuerpo([ids.aura, ids.dario])), 200)
  const a = await espera(pide.coco('GET', A + '/asignacion'), 200)
  assert.deepEqual(a.cursos[0].auditores.map((x) => x.nombre), ['aura', 'dario'])
  assert.deepEqual(a.auditores.map((x) => [x.nombre, x.carga]), [['aura', 1], ['dario', 1], ['eva', 0], ['otro', 0]])
  assert.deepEqual([a.cursos[0].unidades, a.cursos[0].temas, a.cursos[0].con_auditor, a.cursos[0].curso_aprobado], [2, 3, 0, false]) // el video no suma un tema aparte
  // Dario diseña y audita el mismo curso: tiene las dos listas y, como diseñador, sigue abriendo los recursos que aún no se enviaron.
  assert.deepEqual((await espera(pide.dario('GET', cur()), 200)).unidades, [])
  for (const n of ['dario', 'aura']) assert.deepEqual(await espera(pide[n]('GET', A + '/mias'), 200), []) // asignado, pero sin temas enviados: todavía no aparece
  assert.equal((await espera(pide.dario('GET', '/diseno/mios'), 200)).length, 1)
  await espera(pide.dario('GET', contenido('U1-T2-R1')), 200)
  await espera(pide.coco('POST', '/diseno/asignar', { propietarioId: ids.ana, proyectoId: 'c1', disenadorIds: [ids.dina] }), 200)
  await espera(pide.coco('POST', A + '/asignar', cuerpo([ids.aura])), 200)
  await espera(pide.dario('GET', cur()), 403)
})

test('se envía por tema, cuando ese tema está completo; la presentación va con el Tema 1', async () => {
  assert.deepEqual((await verCurso()).unidades, [])
  await espera(pide.aura('GET', contenido('U1-T1-R1')), 403)
  const p = await verPipe()
  assert.deepEqual([p.auditoria.auditores, p.auditoria.generales, p.auditoria.curso, p.auditoria.puede], [['aura'], ['gala'], null, true])
  // solo quien diseña (o administración) envía y responde; la docente y la coordinación solo miran
  assert.equal((await espera(pide.admin('GET', '/proyectos/c1/pipeline?propietario=' + ids.ana), 200)).auditoria.puede, true)
  assert.equal((await espera(pide.coco('GET', '/proyectos/c1/pipeline?propietario=' + ids.ana), 200)).auditoria.puede, false)
  assert.equal((await espera(pide.ana('GET', '/proyectos/c1/pipeline'), 200)).auditoria.puede, false)
  const [t1, t2] = p.auditoria.unidades[0].temas
  assert.deepEqual([t1.tema, t1.presentacion, t1.total, t1.faltan, t2.tema, t2.presentacion, t2.total], [1, true, 2, [], 2, false, 1]) // el video no cuenta
  assert.deepEqual(t2.faltan, [{ codigo: 'U1-T2-R1', motivo: 'falta aprobarlo' }])
  assert.match((await espera(pide.dina('POST', dis('/unidades/1/enviar'), { temas: [1, 2] }), 409)).error, /U1-T2-R1 falta aprobarlo/) // o van todos o ninguno
  for (const temas of [undefined, [], ['1'], [0], [1, 1]]) await espera(pide.dina('POST', dis('/unidades/1/enviar'), { temas }), 400)
  await espera(pide.dina('POST', dis('/unidades/1/enviar'), { temas: [5] }), 404)
  await espera(pide.dina('POST', dis('/unidades/9/enviar'), { temas: [1] }), 404)
  for (const n of ['aura', 'dario', 'coco', 'gala']) await espera(pide[n]('POST', dis('/unidades/1/enviar'), { temas: [1] }), 403)
  await espera(pide.ana('POST', A + '/proyectos/c1/unidades/1/enviar', { temas: [1] }), 409) // la docente no diseña
  assert.deepEqual((await espera(pide.dina('POST', dis('/unidades/1/enviar'), { temas: [1], texto: 'Primero este' }), 200)).enviados, { 1: [1], 2: [] })
  await espera(pide.dina('POST', dis('/unidades/1/enviar'), { temas: [1] }), 409)
  const u = (await verPipe()).auditoria.unidades[0]
  assert.deepEqual([estados(u), u.chat, u.aprobada], [[[1, 'con_auditor'], [2, null]], { 1: 1, 2: 0 }, false])
  assert.deepEqual((await espera(pide.dina('GET', dis('/unidades/1/chat')), 200)).mensajes.map((m) => [m.texto, m.temas]), [['Primero este', [1]]])
})

test('el auditor ve solo el tema enviado, con su guion y sin Drive, y no puede editar, aprobar en Drive ni leer el resto del curso', async () => {
  const c = await verCurso()
  assert.deepEqual(c.unidades.map((u) => [u.unidad, u.nombre, estados(u), u.temas[0].enviada_por, u.porLlegar, u.recursos.map((r) => r.id)]), [[1, 'Nombre 1', [[1, 'con_auditor']], 'dina', [2], ['U1-T1-R1', 'U1-PRES']]])
  assert.equal(c.unidades[0].recursos[0].enlaceGuion, 'https://docs.google.com/document/d/guion12345'); assert.equal(c.unidades[0].recursos[0].enlaceRecurso, undefined)
  assert.deepEqual((await espera(pide.aura('GET', contenido('U1-T1-R1')), 200)).contenido, { a: 'b' })
  for (const r of ['U1-T2-R1', 'U2-T1-R1']) await espera(pide.aura('GET', contenido(r)), 403) // sin enviar
  await espera(pide.otro('GET', contenido('U1-T1-R1')), 403)   // auditor de otro curso
  await espera(pide.otro('GET', cur()), 403)
  const q = '?propietario=' + ids.ana
  for (const n of ['aura', 'gala']) {
    await espera(pide[n]('PUT', contenido('U1-T1-R1'), { contenido: { a: 'x' } }), 403)
    await espera(pide[n]('POST', '/proyectos/c1/pipeline/recursos/U1-T1-R1/aprobar' + q, {}), 403)
    await espera(pide[n]('POST', '/proyectos/c1/pipeline/recursos/U1-T1-R1/h5p' + q, {}), 403)
    await espera(pide[n]('POST', '/proyectos/c1/pipeline/h5p' + q, { regenerar: ['U1-T1-R1'] }), 403)
    await espera(pide[n]('PUT', '/proyectos/c1/pipeline/recursos/imagen' + q, { recursoId: 'U1-T1-R1', imagenUrl: '' }), 403)
    for (const r of ['/proyectos/c1/pipeline' + q, '/proyectos', '/diseno/cursos/' + ids.ana + '/c1', '/diseno/mios', '/diseno/bandeja', '/usuarios', '/seguimiento/cursos/' + ids.ana + '/c1']) await espera(pide[n]('GET', r), 403)
  }
  const mias = await espera(pide.aura('GET', A + '/mias'), 200)
  assert.deepEqual(mias.map((x) => [x.curso, x.docente, x.disenador, x.temas, x.con_auditor, x.con_general, x.aprobados]), [['Curso c1', 'ana', 'dina', 3, 1, 0, 0]])
  assert.deepEqual(await espera(pide.otro('GET', A + '/mias'), 200), [])
  for (const n of ['ana', 'dina', 'coco', 'gala']) await espera(pide[n]('GET', A + '/mias'), 403)
})

test('el auditor de calidad no ve nada hasta que el primer auditor le envía un tema', async () => {
  assert.deepEqual(await espera(pide.gala('GET', A + '/general/mias'), 200), [])
  await espera(pide.gala('GET', gen()), 403)
  await espera(pide.gala('GET', contenido('U1-T1-R1')), 403)
  await espera(pide.gala('GET', cur()), 403)
  for (const n of ['ana', 'dina', 'aura', 'coco']) { await espera(pide[n]('GET', A + '/general/mias'), 403); await espera(pide[n]('GET', gen()), 403) }
})

test('pedir corrección: exige comentario, el diseñador la ve, corrige y la devuelve', async () => {
  const r1 = cur() + '/recursos/U1-T1-R1'
  await espera(pide.aura('POST', r1 + '/corregir', { mensaje: '  ' }), 400)
  await espera(pide.dina('POST', r1 + '/corregir', { mensaje: 'x' }), 403)
  await espera(pide.aura('POST', cur() + '/recursos/U1-T2-R1/corregir', { mensaje: 'x' }), 404)
  await espera(pide.aura('POST', r1 + '/corregir', { mensaje: 'La imagen está cortada' }), 200)
  await espera(pide.aura('POST', r1 + '/corregir', { mensaje: 'La imagen está cortada' }), 409) // la misma no se repite
  const mio = (await espera(pide.dina('GET', '/diseno/mios'), 200))[0]
  assert.deepEqual([mio.correcciones_auditor, mio.auditoria.con_auditor, mio.auditoria.con_general, mio.auditoria.aprobados, mio.auditoria.correcciones, mio.auditoria.devueltos, mio.auditoria.curso_aprobado], [1, 1, 0, 0, 1, 1, false])
  assert.deepEqual((await espera(pide.aura('GET', A + '/mias'), 200)).map((x) => [x.correcciones, x.general_correcciones]), [[1, 0]])
  const p = await verPipe()
  const a = p.recursos.find((x) => x.id === 'U1-T1-R1').auditoria
  assert.deepEqual([a.estado, a.nivel, a.mensajes.map((m) => [m.rol, m.nivel, m.tipo, m.autor, m.texto])], ['correccion', 1, [['auditor', 1, 'correccion', 'aura', 'La imagen está cortada']]])
  assert.equal(p.recursos.find((x) => x.id === 'U1-T2-R1').auditoria, undefined)
  // mientras lo arregla (editado sin aprobar) el auditor no lo ve a medias; devolverlo lo publica, y si no se puede publicar no se devuelve (auditoria-textos.test.js)
  await pool.query("UPDATE pipeline_recursos SET contenido = '{\"a\":\"nuevo\"}'::jsonb, contenido_editado_en = now() WHERE id = 'U1-T1-R1'")
  assert.match((await espera(pide.dina('POST', dis('/recursos/U1-T1-R1/corregida'), {}), 503)).error, /No se devolvió al auditor/)
  assert.equal((await rec('U1-T1-R1')).estado, 'correccion')
  await espera(pide.aura('GET', contenido('U1-T1-R1')), 409)
  await pool.query("UPDATE pipeline_recursos SET aprobado_en = now() + interval '1 second', actualizado_en = now() + interval '2 seconds' WHERE id = 'U1-T1-R1'")
  await espera(pide.aura('POST', A + '/proyectos/c1/recursos/U1-T1-R1/corregida?propietario=' + ids.ana, {}), 403)
  await espera(pide.dina('POST', dis('/recursos/U1-T1-R1/corregida'), { mensaje: 'Listo' }), 200)
  await espera(pide.dina('POST', dis('/recursos/U1-T1-R1/corregida'), {}), 409)
  await espera(pide.dina('POST', dis('/recursos/U1-T1-R1/comentar'), { mensaje: 'Cambié la foto' }), 200)
  const v = await rec('U1-T1-R1')
  assert.deepEqual([v.estado, v.mensajes.map((m) => m.tipo)], ['corregido', ['correccion', 'corregido', 'comentario']])
  assert.equal((await espera(pide.dina('GET', '/diseno/mios'), 200))[0].correcciones_auditor, 0)
})

test('con todo el tema aprobado, el auditor se lo envía al auditor de calidad y desde ahí solo mira', async () => {
  const enviar = cur() + '/unidades/1/enviar'
  assert.equal((await espera(pide.aura('POST', cur() + '/recursos/U1-T1-R1/aprobar', { huella: 'otra' }), 409)).cambio, true)
  await espera(pide.dina('POST', cur() + '/recursos/U1-T1-R1/aprobar', { huella: 'x' }), 403)
  await aprobar('U1-T1-R1')
  assert.match((await espera(pide.aura('POST', enviar, { temas: [1] }), 409)).error, /1 de 2/) // falta la presentación, que va con el Tema 1
  await espera(pide.aura('POST', enviar, { temas: [2] }), 404) // aún no se lo han enviado
  await aprobar('U1-PRES')
  for (const n of ['dina', 'gala', 'otro']) await espera(pide[n]('POST', enviar, { temas: [1] }), 403)
  await espera(pide.aura('POST', cur() + '/unidades/1/aprobar', {}), 404) // la unidad la aprueba el de calidad
  await espera(pide.aura('POST', enviar, { temas: [1], texto: 'Ojo con la foto', enlace: 'https://a.co/b' }), 200)
  await espera(pide.aura('POST', enviar, { temas: [1] }), 409)
  // sigue viéndolo, pero ya no pide ni aprueba ni comenta
  const c = await verCurso()
  assert.deepEqual([estados(c.unidades[0]), c.unidades[0].recursos.map((r) => [r.auditoria.nivel, r.auditoria.estado])], [[[1, 'con_general']], [[2, 'sin_revisar'], [2, 'sin_revisar']]])
  await espera(pide.aura('GET', contenido('U1-T1-R1')), 200)
  for (const [x, cuerpo] of [['corregir', { mensaje: 'x' }], ['comentar', { mensaje: 'x' }], ['aprobar', { huella: c.unidades[0].recursos[0].auditoria.huella }]]) assert.match((await espera(pide.aura('POST', cur() + '/recursos/U1-T1-R1/' + x, cuerpo), 409)).error, /auditor de calidad/)
  const paso = c.unidades[0].recursos[0].auditoria.mensajes
  await espera(pide.dina('DELETE', dis('/recursos/U1-T1-R1/mensajes/' + paso[1].id)), 409) // el «corregido» de la primera revisión ya no se deshace
  await espera(pide.dina('POST', dis('/unidades/1/enviar'), { temas: [1] }), 409)
})

test('el auditor de calidad ve en su lista cualquier curso con temas enviados, solo lo abre al asignárselo, empieza de cero y con su propia conversación', async () => {
  assert.deepEqual((await espera(pide.gala('GET', A + '/general/mias'), 200)).map((x) => [x.curso, x.disenador, x.con_auditor, x.con_general]), [['Curso c1', 'dina', 0, 1]])
  // lo ve en la lista, pero no lo abre ni hace nada en él hasta asignárselo
  const no = await espera(pide.gala('GET', gen()), 403)
  assert.deepEqual([no.sinAsignar, no.yo, no.curso, no.auditores], [true, ids.gala, 'Curso c1', []])
  for (const [m, r, x] of [['POST', '/recursos/U1-T1-R1/corregir', { mensaje: 'x' }], ['POST', '/recursos/U1-T1-R1/comentar', { mensaje: 'x' }], ['POST', '/recursos/U1-T1-R1/aprobar', { huella: 'x' }], ['GET', '/recursos/U1-T1-R1/capturas'], ['GET', '/unidades/1/chat'], ['POST', '/unidades/1/chat', { texto: 'x' }], ['POST', '/unidades/1/aprobar'], ['POST', '/aprobar']]) assert.equal((await espera(pide.gala(m, gen() + r, x), 403)).sinAsignar, true, r)
  await espera(pide.gala('GET', contenido('U1-T1-R1')), 403)
  await espera(pide.gala('PUT', contenido('U1-T1-R1') + '&auditor=2', { contenido: { a: 'c' } }), 403)
  await espera(pide.gala('POST', A + '/general/asignar', { propietarioId: ids.ana, proyectoId: 'c1', agregar: [ids.gala] }), 200)
  const c = await verCurso('gala')
  assert.deepEqual([estados(c.unidades[0]), c.unidades[0].temas[0].general_por, c.unidades[0].porLlegar, c.unidadesPorAprobar], [[[1, 'con_general']], 'aura', [2], [1, 2]])
  assert.deepEqual(c.unidades[0].recursos.map((r) => [r.id, r.auditoria.estado, r.auditoria.mensajes]), [['U1-T1-R1', 'sin_revisar', []], ['U1-PRES', 'sin_revisar', []]]) // no ve lo de la primera revisión
  await espera(pide.gala('GET', contenido('U1-T1-R1')), 200)
  await espera(pide.gala('GET', contenido('U1-T2-R1')), 403)
  // la nota del primer auditor llega a su chat; el primer auditor no lee ese chat ni el de calidad el otro
  assert.deepEqual((await espera(pide.gala('GET', gen() + '/unidades/1/chat'), 200)).mensajes.map((m) => [m.autor, m.texto, m.enlace, m.temas]), [['aura', 'Ojo con la foto', 'https://a.co/b', [1]]])
  assert.deepEqual((await espera(pide.aura('GET', cur() + '/unidades/1/chat'), 200)).mensajes.map((m) => m.texto), ['Primero este'])
  await espera(pide.aura('GET', gen() + '/unidades/1/chat'), 403); await espera(pide.gala('GET', cur() + '/unidades/1/chat'), 403)
  // pide un cambio: le llega al diseñador, que se lo devuelve a ella y no al primer auditor
  await espera(pide.gala('POST', gen() + '/recursos/U1-T1-R1/corregir', { mensaje: 'Falta la fuente' }), 200)
  assert.deepEqual((await rec('U1-T1-R1')).mensajes.map((m) => m.nivel), [1, 1, 1])
  assert.equal((await rec('U1-T1-R1')).estado, 'correccion') // el primer auditor sí ve cómo va
  const a = (await verPipe()).recursos.find((x) => x.id === 'U1-T1-R1').auditoria
  assert.deepEqual([a.nivel, a.estado, a.mensajes.map((m) => m.nivel)], [2, 'correccion', [1, 1, 1, 2]]) // el diseñador ve las dos
  assert.equal((await espera(pide.dina('GET', '/diseno/mios'), 200))[0].correcciones_auditor, 1)
  await espera(pide.dina('POST', dis('/recursos/U1-T1-R1/corregida'), { mensaje: 'Puesta' }), 200)
  assert.deepEqual([(await rec('U1-T1-R1', 'gala')).estado, (await rec('U1-T1-R1', 'gala')).mensajes.map((m) => m.texto)], ['corregido', ['Falta la fuente', 'Puesta']])
  const de = async (n) => (await espera(pide[n]('GET', '/notificaciones'), 200)).lista
  assert.deepEqual((await de('gala')).map((x) => [x.tipo, x.nivel, x.para]), [['corregido', 2, 'auditor'], ['temas_enviados', 2, 'auditor']])
  assert.ok(!(await de('aura')).some((x) => x.nivel === 2))
  assert.deepEqual((await de('dina')).slice(0, 2).map((x) => [x.tipo, x.nivel, x.temas]), [['correccion', 2, null], ['temas_aprobados', 1, [1]]])
})

test('los dos auditores ven la formación del curso: la de su ficha o, si no la guarda, la de las variantes asignadas', async () => {
  const lee = async () => [(await espera(pide.aura('GET', A + '/mias'), 200))[0], (await espera(pide.gala('GET', A + '/general/mias'), 200))[0], await verCurso('aura'), await verCurso('gala')]
  const todas = async () => { const l = await lee(); for (const x of l) assert.deepEqual(Object.keys(x).filter((k) => /^info|variantes|datos/.test(k)), []); return [...new Set(l.map((x) => x.formacion))] }
  const ficha = (info) => dueno.query("UPDATE proyectos SET datos = jsonb_set(datos, '{info}', $2::jsonb) WHERE propietario_id = $1 AND id = 'c1'", [ids.ana, JSON.stringify(info)])
  assert.deepEqual(await todas(), ['profesional'])
  await ficha({}); assert.deepEqual(await todas(), [null])
  for (const [n, x] of [['U1-T1-R1', 'especializacion'], ['U1-T1-R2', 'especializacion'], ['U1-T1-R3', 'doctorado']]) await dueno.query("INSERT INTO asignacion_variantes (propietario_id, proyecto_id, codigo, unidad, categoria, formacion, estado, motivo) VALUES ($1, 'c1', $2, 1, 'G-01', $3, 'pendiente', 'x')", [ids.ana, n, x])
  assert.deepEqual(await todas(), ['especializacion'])
  await ficha({ nivel_de_formacion: 'Educación continua' }); assert.deepEqual(await todas(), ['educacion-continua'])
  await dueno.query("DELETE FROM asignacion_variantes WHERE propietario_id = $1 AND proyecto_id = 'c1'", [ids.ana])
  await ficha({ nivel: 'Profesional' })
})

test('aprobar la unidad: solo con todos sus temas enviados y aprobados', async () => {
  const unidad = gen() + '/unidades/1/aprobar'
  await aprobar('U1-PRES', 'gala'); await aprobar('U1-T1-R1', 'gala')
  assert.match((await espera(pide.gala('POST', unidad, {}), 409)).error, /falta que le envíen el Tema 2/)
  await espera(pide.gala('POST', gen() + '/unidades/2/aprobar', {}), 404)
  await pool.query("UPDATE pipeline_recursos SET estado = 'GENERADO' WHERE id = 'U1-T2-R1'")
  await espera(pide.dina('POST', dis('/unidades/1/enviar'), { temas: [2] }), 200)
  await espera(pide.gala('POST', unidad, {}), 409) // está con el primer auditor
  await aprobar('U1-T2-R1'); await espera(pide.aura('POST', cur() + '/unidades/1/enviar', { temas: [2] }), 200)
  assert.match((await espera(pide.gala('POST', unidad, {}), 409)).error, /2 de 3/)
  await aprobar('U1-T2-R1', 'gala')
  for (const n of ['aura', 'dina', 'admin']) await espera(pide[n]('POST', unidad, {}), 403)
  await espera(pide.gala('POST', unidad, {}), 200)
  await espera(pide.gala('POST', unidad, {}), 409)
  const u = (await verPipe()).auditoria.unidades[0]
  assert.deepEqual([estados(u), u.aprobada], [[[1, 'aprobado'], [2, 'aprobado']], true])
  await espera(pide.dina('POST', dis('/unidades/1/enviar'), { temas: [1] }), 409) // aprobado y sin cambios
  // volver a publicar sin tocar el contenido no cuenta como cambio
  await pool.query("UPDATE pipeline_recursos SET aprobado_en = now() + interval '3 seconds', actualizado_en = now() + interval '4 seconds' WHERE id = 'U1-T1-R1'")
  assert.equal((await verCurso('gala')).unidades[0].temas[0].cambios, 0)
})

test('aprobar el curso: con todas las unidades; un cambio o una corrección posterior lo vuelve a abrir, directo con el auditor de calidad', async () => {
  const curso = gen() + '/aprobar'
  assert.match((await espera(pide.gala('POST', curso, {}), 409)).error, /Falta la Unidad 2/)
  const segunda = async () => { await espera(pide.dina('POST', dis('/unidades/2/enviar'), { temas: [1] }), 200); await aprobar('U2-T1-R1'); await espera(pide.aura('POST', cur() + '/unidades/2/enviar', { temas: [1] }), 200); await aprobar('U2-T1-R1', 'gala'); await espera(pide.gala('POST', gen() + '/unidades/2/aprobar', {}), 200) }
  await segunda()
  await espera(pide.aura('POST', curso, {}), 403)
  await espera(pide.gala('POST', curso, {}), 200)
  await espera(pide.gala('POST', curso, {}), 409)
  assert.equal((await verCurso()).aprobado.aprobado_por, 'gala'); assert.equal((await verPipe()).auditoria.curso.aprobado_por, 'gala')
  assert.deepEqual((await espera(pide.coco('GET', A + '/asignacion'), 200)).cursos.map((x) => [x.aprobados, x.unidades_aprobadas, x.curso_aprobado]), [[3, 2, true]])
  // cambia un recurso ya aprobado: la unidad y el curso dejan de verse aprobados en todas partes; si el de calidad lo aprueba de nuevo, vuelven
  const marcas = async () => { const { unidades: [u], curso } = (await verPipe()).auditoria, [f] = (await espera(pide.coco('GET', A + '/asignacion'), 200)).cursos; return [u.aprobada, Boolean(curso), Boolean((await verCurso('gala')).aprobado), f.aprobados, f.cambiados, f.unidades_aprobadas, f.curso_aprobado] }
  assert.deepEqual(await marcas(), [true, true, true, 3, 0, 2, true])
  await pool.query("UPDATE pipeline_recursos SET contenido = '{\"a\":\"casi\"}'::jsonb WHERE id = 'U1-T1-R1'")
  assert.deepEqual(await marcas(), [false, false, false, 2, 1, 1, false])
  await pool.query("UPDATE auditoria_temas SET estado = 'con_auditor' WHERE NOT (unidad = 1 AND tema = 1)") // aunque sea el único tema del de calidad, el curso sigue en su lista
  assert.deepEqual((await espera(pide.gala('GET', A + '/general/mias'), 200)).map((x) => [x.con_general, x.aprobados, x.cambiados]), [[0, 0, 1]])
  await pool.query("UPDATE auditoria_temas SET estado = 'aprobado' WHERE NOT (unidad = 1 AND tema = 1)")
  assert.match((await espera(pide.gala('POST', curso, {}), 409)).error, /Falta la Unidad 1/)
  await aprobar('U1-T1-R1', 'gala')
  assert.deepEqual(await marcas(), [true, true, true, 3, 0, 2, true])
  // si el diseñador lo cambia y lo envía de nuevo, el tema va al de calidad, sin pasar por el primero
  await pool.query("UPDATE pipeline_recursos SET contenido = '{\"a\":\"otro\"}'::jsonb WHERE id = 'U1-T1-R1'")
  const t = (await verCurso('gala')).unidades[0].temas[0]
  assert.deepEqual([t.estado, t.cambios, t.aprobados], ['aprobado', 1, 1])
  assert.deepEqual((await espera(pide.dina('POST', dis('/unidades/1/enviar'), { temas: [1], texto: 'Cambié el texto' }), 200)).enviados, { 1: [], 2: [1] })
  assert.equal((await verPipe()).auditoria.curso, null)
  assert.equal((await espera(pide.gala('GET', '/notificaciones'), 200)).lista[0].tipo, 'temas_reenviados')
  await espera(pide.gala('POST', gen() + '/unidades/1/aprobar', {}), 409)
  await aprobar('U1-T1-R1', 'gala'); await espera(pide.gala('POST', gen() + '/unidades/1/aprobar', {}), 200); await espera(pide.gala('POST', curso, {}), 200)
  // una corrección sobre lo ya aprobado vuelve a abrir el tema, la unidad y el curso
  await espera(pide.gala('POST', gen() + '/recursos/U1-T1-R1/corregir', { mensaje: 'Me faltó esto' }), 200)
  const u = (await verPipe()).auditoria
  assert.deepEqual([estados(u.unidades[0]), u.curso], [[[1, 'con_general'], [2, 'aprobado']], null])
  for (const t of ['unidad_aprobada', 'curso_aprobado']) for (const n of ['dina', 'aura']) assert.ok((await espera(pide[n]('GET', '/notificaciones'), 200)).lista.some((x) => x.tipo === t), n + ' ' + t)
})

test('la docente dueña puede auditar su propio curso, y quien lo diseña y audita hace los dos papeles', async () => {
  const q = '?propietario=' + ids.eva, suyo = A + '/cursos/' + ids.eva + '/c2'
  await espera(pide.eva('PUT', '/proyectos/c2', { id: 'c2', programa: 'P', curso: 'Curso c2', creado: Date.now(), syllabusUrl: 'https://docs.google.com/document/d/syllabusX1234', carpetaUrl: 'https://drive.google.com/drive/folders/carpeta1',
    syllabus: { estado: 'listo', mensaje: '', documentos: [{ unidad: 1, nombre: 'Uno', url: 'https://docs.google.com/document/d/g1abcdefghij', aprobado: true, visto: true, temas: [] }] }, recursos: [], guiones: [], info: { nivel: 'Profesional' },
    guionesUnidad: { 1: { fecha: 1, archivos: [{ nombre: 'G', tema: 1, url: 'https://docs.google.com/document/d/u1g1abcdefghij', aprobado: true, info: {} }] } } }), 200)
  await espera(conMatrices(pool, 'eva@u.co', 'c2', () => pide.eva('POST', '/proyectos/c2/enviar-diseno', {})), 200)
  await espera(pide.coco('POST', '/diseno/asignar', { propietarioId: ids.eva, proyectoId: 'c2', disenadorIds: [ids.dario] }), 200)
  await pool.query("INSERT INTO pipeline_recursos (propietario_id, proyecto_id, id, unidad, tema, codigo, titulo, generador, estado, plantilla, contenido, aprobado_en, actualizado_en) VALUES ($1, 'c2', 'R1', 1, 1, 'R1', 'Uno', 'H5P', 'GENERADO', 'pub-x', '{\"a\":1}'::jsonb, now() - interval '1 minute', now())", [ids.eva])
  await espera(pide.coco('POST', A + '/asignar', { propietarioId: ids.eva, proyectoId: 'c2', auditorIds: [ids.eva, ids.dario] }), 200)
  await espera(pide.dario('POST', A + '/proyectos/c2/unidades/1/enviar' + q, { temas: [1] }), 200)
  await espera(pide.dario('POST', suyo + '/recursos/R1/corregir', { mensaje: 'Me falta algo' }), 200)
  await espera(pide.dario('POST', A + '/proyectos/c2/recursos/R1/corregida' + q, {}), 200)
  await espera(pide.eva('GET', '/proyectos/c2/pipeline/recursos/R1/contenido' + q), 200)
  const h = (await espera(pide.eva('GET', suyo), 200)).unidades[0].recursos[0].auditoria.huella
  await espera(pide.eva('POST', suyo + '/recursos/R1/aprobar', { huella: h }), 200)
  await espera(pide.eva('POST', suyo + '/unidades/1/enviar', { temas: [1] }), 200)
  assert.deepEqual((await espera(pide.gala('GET', A + '/general/mias'), 200)).map((x) => x.curso).sort(), ['Curso c1', 'Curso c2']) // sin que nadie se los asigne
})

test('los auditores de calidad se reparten los cursos entre ellos: todos los ven en la lista y solo los abre quien los tiene', async () => {
  const { hashClave } = await import('../src/seguridad.js'), { Q } = await import('../src/consultas.js')
  ids.gina = (await pool.query(Q.usuarioCrear, ['gina', 'gina@u.co', await hashClave(CLAVE), ['auditor_general']])).rows[0].id
  pide.gina = await entrar('gina@u.co')
  const c1 = { propietarioId: ids.ana, proyectoId: 'c1' }, ruta = A + '/general/asignar'
  const mias = async (n) => Object.fromEntries((await espera(pide[n]('GET', A + '/general/mias'), 200)).map((x) => [x.curso, x.auditores.map((y) => y.nombre)]))
  const avisos = async (n) => (await espera(pide[n]('GET', '/notificaciones'), 200)).lista.filter((x) => x.tipo === 'asignado' && x.nivel === 2).map((x) => x.autor)
  // Un tema que llega (y se deja todo como estaba): a quién se le avisa.
  const llegaTema = async () => {
    const tablas = ['auditoria_temas', 'auditoria_recursos', 'auditoria_cursos'], antes = (await dueno.query('SELECT array_agg(id) AS l FROM notificaciones')).rows[0].l
    const rec = (await dueno.query("SELECT id, contenido FROM pipeline_recursos WHERE proyecto_id = 'c1' AND unidad = 1 AND tema = 2")).rows
    for (const t of tablas) await dueno.query('CREATE TEMP TABLE copia_' + t + ' AS SELECT * FROM ' + t)
    await dueno.query(`UPDATE pipeline_recursos SET contenido = '{"a":"llega"}'::jsonb WHERE id = ANY($1)`, [rec.map((x) => x.id)])
    assert.deepEqual((await espera(pide.dina('POST', dis('/unidades/1/enviar'), { temas: [2] }), 200)).enviados, { 1: [], 2: [2] })
    const { rows } = await dueno.query("DELETE FROM notificaciones WHERE id <> ALL($1) RETURNING usuario_id, tipo, para, nivel", [antes])
    for (const t of tablas) await dueno.query('DELETE FROM ' + t)
    for (const t of tablas) { await dueno.query('INSERT INTO ' + t + ' SELECT * FROM copia_' + t); await dueno.query('DROP TABLE copia_' + t) }
    for (const x of rec) await dueno.query('UPDATE pipeline_recursos SET contenido = $2 WHERE id = $1', [x.id, x.contenido && JSON.stringify(x.contenido)])
    return rows.filter((x) => x.para === 'auditor' && x.nivel === 2 && x.tipo === 'temas_reenviados').map((x) => Object.keys(ids).find((k) => ids[k] === x.usuario_id)).sort()
  }
  // llega a todos, sin nadie a cargo
  await espera(pide.gala('POST', ruta, { ...c1, quitar: [ids.gala] }), 200)
  assert.deepEqual(await llegaTema(), ['gala', 'gina'])
  for (const n of ['gala', 'gina']) assert.deepEqual(await mias(n), { 'Curso c1': [], 'Curso c2': [] })
  // solo calidad reparte, y solo entre calidad
  for (const n of ['ana', 'dina', 'aura', 'coco']) { await espera(pide[n]('POST', ruta, { ...c1, agregar: [ids[n]] }), 403); await espera(pide[n]('GET', A + '/general/auditores'), 403) }
  for (const mal of [{ agregar: [ids.aura] }, {}, { agregar: [ids.gala], quitar: [ids.gala] }, { agregar: ['x'] }]) await espera(pide.gala('POST', ruta, { ...c1, ...mal }), 400)
  await espera(pide.gala('POST', ruta, { propietarioId: ids.ana, proyectoId: 'no-existe', agregar: [ids.gala] }), 403)
  // se lo asigna ella misma (sin avisarse) y otra persona se suma a la vez: ninguna borra a la otra
  await espera(pide.gala('POST', ruta, { ...c1, agregar: [ids.gala] }), 200)
  assert.deepEqual((await espera(pide.gina('POST', ruta, { ...c1, agregar: [ids.gina] }), 200)).auditores.map((x) => x.nombre), ['gala', 'gina'])
  assert.deepEqual([await avisos('gala'), await avisos('gina')], [[], []])
  // una se lo pasa a la otra: le avisa solo a ella
  await espera(pide.gina('POST', ruta, { ...c1, quitar: [ids.gina] }), 200)
  await espera(pide.gala('POST', ruta, { ...c1, agregar: [ids.gina], quitar: [ids.gala] }), 200)
  for (const n of ['gala', 'gina']) assert.deepEqual(await mias(n), { 'Curso c1': ['gina'], 'Curso c2': [] })
  assert.deepEqual([await avisos('gala'), await avisos('gina')], [[], ['gala']])
  const g = await espera(pide.gala('GET', A + '/general/auditores'), 200)
  assert.deepEqual([g.yo, g.auditores.map((x) => [x.nombre, x.carga])], [ids.gala, [['gala', 0], ['gina', 1]]])
  // descargar todo en un HTML: lo arma el navegador y aquí queda anotado, cada auditor en su revisión
  for (const [n, raiz] of [['aura', cur()], ['gina', gen()]]) await espera(pide[n]('POST', raiz + '/recursos/U1-T1-R1/descargado', { partes: ['recurso', 'actividad'] }), 200)
  assert.deepEqual((await dueno.query("SELECT nivel, datos -> 'partes' AS partes FROM curso_eventos WHERE tipo = 'recurso_descargado' ORDER BY nivel")).rows, [1, 2].map((nivel) => ({ nivel, partes: ['recurso', 'actividad'] })))
  for (const [n, ruta, cuerpo, codigo] of [['gala', cur(), ['recurso'], 403], ['aura', gen(), ['recurso'], 403], ['dina', cur(), ['recurso'], 403], ['aura', cur(), [], 400], ['aura', cur(), ['h5p'], 400]]) await espera(pide[n]('POST', ruta + '/recursos/U1-T1-R1/descargado', { partes: cuerpo }), codigo)
  await espera(pide.aura('POST', cur() + '/recursos/NO-EXISTE/descargado', { partes: ['recurso'] }), 404)
  // y la unidad completa, en una sola línea
  for (const [n, raiz] of [['aura', cur()], ['gina', gen()]]) await espera(pide[n]('POST', raiz + '/unidades/1/descargada', { cuantos: 3 }), 200)
  assert.deepEqual((await dueno.query("SELECT nivel, unidad, datos FROM curso_eventos WHERE tipo = 'recurso_descargado' AND recurso_id IS NULL ORDER BY nivel")).rows, [1, 2].map((nivel) => ({ nivel, unidad: 1, datos: { unidad: 1, cuantos: 3 } })))
  for (const [n, ruta, cuerpo, codigo] of [['dina', cur(), { cuantos: 1 }, 403], ['aura', gen(), { cuantos: 1 }, 403], ['aura', cur(), {}, 400]]) await espera(pide[n]('POST', ruta + '/unidades/1/descargada', cuerpo), codigo)
  await espera(pide.aura('POST', cur() + '/unidades/99/descargada', { cuantos: 1 }), 404)
  assert.equal((await espera(pide.aura('GET', cur()), 200)).carpeta, 'https://drive.google.com/drive/folders/carpeta1') // la carpeta del curso, solo para el pedagógico
  assert.deepEqual(await llegaTema(), ['gina']) // ya tiene a alguien: los temas que llegan se le avisan solo a ella
  // quien ya no lo tiene deja de poder abrirlo, aunque lo haya revisado, y no recibe lo que se conversa; quien lo tiene, sí
  assert.deepEqual((await espera(pide.gala('GET', gen()), 403)).auditores, ['gina'])
  assert.ok(!JSON.stringify(await espera(pide.gina('GET', gen()), 200)).includes('carpeta1'))
  const chats = async (n) => (await espera(pide[n]('GET', '/notificaciones'), 200)).lista.filter((x) => x.tipo === 'chat' && x.nivel === 2 && x.para === 'auditor').length
  const antes = [await chats('gala'), await chats('gina')]
  await espera(pide.dina('POST', dis('/unidades/1/chat').replace('?', '?nivel=2&'), { texto: 'Para quien lo tiene' }), 200)
  assert.deepEqual([await chats('gala'), await chats('gina')], [antes[0], antes[1] + 1])
  await dueno.query("DELETE FROM auditoria_chat WHERE texto = 'Para quien lo tiene'"); await dueno.query("DELETE FROM notificaciones WHERE texto = 'Para quien lo tiene'") // no cuenta en las pruebas que siguen
  assert.deepEqual([(await espera(pide.gala('GET', '/trazabilidad/' + ids.ana + '/c1'), 200)).reservadas, (await espera(pide.gina('GET', '/trazabilidad/' + ids.ana + '/c1'), 200)).reservadas], [['pedagogica'], ['pedagogica']]) // Seguimiento lo muestra todo, lo tenga asignado o no
  // en Seguimiento: quién está a cargo y el historial
  const s = await espera(pide.admin('GET', '/trazabilidad/' + ids.ana + '/c1'), 200)
  assert.deepEqual(s.personas.calidad.map((x) => [x.nombre, Boolean(x.asignado), x.asignado_por || null, Boolean(x.reviso)]), [['gina', true, 'gala', false], ['gala', false, null, true]])
  assert.deepEqual(s.historial.filter((e) => /^auditor_(asignado|quitado)$/.test(e.tipo) && e.nivel === 2).map((e) => [e.tipo, e.actor, e.datos.persona]).slice(0, 2).sort(), [['auditor_asignado', 'gala', 'gina'], ['auditor_quitado', 'gala', 'gala']])
  // al eliminar la cuenta el curso queda sin nadie, pero lo que pasó se conserva
  await espera(pide.admin('DELETE', '/usuarios/' + ids.gina), 200)
  assert.deepEqual(await mias('gala'), { 'Curso c1': [], 'Curso c2': [] })
  const h = (await espera(pide.admin('GET', '/trazabilidad/' + ids.ana + '/c1'), 200)).historial.find((e) => e.tipo === 'auditor_quitado' && e.datos.eliminado)
  assert.deepEqual([h.nivel, h.datos.persona], [2, 'gina'])
  // sin la migración, la lista sigue saliendo como antes
  await dueno.query('ALTER TABLE curso_auditores_calidad RENAME TO x_calidad')
  assert.deepEqual(await mias('gala'), { 'Curso c1': [], 'Curso c2': [] })
  await espera(pide.gala('GET', A + '/general/auditores'), 503)
  await espera(pide.gala('GET', gen()), 200) // sin reparto se abre como antes
  await espera(pide.admin('GET', '/trazabilidad/' + ids.ana + '/c1'), 200)
  await dueno.query('ALTER TABLE x_calidad RENAME TO curso_auditores_calidad')
  await espera(pide.gala('GET', gen()), 403)
  await espera(pide.gala('POST', ruta, { ...c1, agregar: [ids.gala] }), 200)
  delete pide.gina; delete ids.gina
})

test('chat de la unidad: uno por auditor, el enlace es opcional y nadie más entra', async () => {
  const deAura = cur() + '/unidades/1/chat', deGala = gen() + '/unidades/1/chat', deDina = dis('/unidades/1/chat'), deDina2 = deDina + '&nivel=2'
  await espera(pide.dina('POST', deDina, { texto: ' Revisé todo ' }), 200)
  await espera(pide.aura('POST', deAura, { texto: 'Aquí van', enlace: 'https://docs.google.com/document/d/x' }), 200)
  await espera(pide.aura('POST', deAura, { enlace: 'https://docs.google.com/document/d/y' }), 200)
  await espera(pide.aura('POST', deAura, { texto: '  ' }), 400)
  for (const enlace of ['javascript:alert(1)', 'sin enlace']) await espera(pide.aura('POST', deAura, { texto: 'x', enlace }), 400)
  assert.deepEqual((await espera(pide.dina('GET', deDina), 200)).mensajes.slice(1).map((m) => [m.rol, m.autor, m.texto, m.enlace]), [
    ['disenador', 'dina', 'Revisé todo', null], ['auditor', 'aura', 'Aquí van', 'https://docs.google.com/document/d/x'], ['auditor', 'aura', '', 'https://docs.google.com/document/d/y']])
  await espera(pide.dina('POST', deDina2, { texto: 'Para la general' }), 200)
  await espera(pide.gala('POST', deGala, { texto: 'Recibido' }), 200)
  assert.deepEqual((await espera(pide.gala('GET', deGala), 200)).mensajes.slice(-2).map((m) => m.texto), ['Para la general', 'Recibido'])
  assert.ok(!(await espera(pide.aura('GET', deAura), 200)).mensajes.some((m) => m.nivel !== 1))
  assert.equal((await verCurso()).unidades[0].chat, 4); assert.equal((await verCurso('gala')).unidades[0].chat, 4)
  await espera(pide.aura('GET', cur() + '/unidades/7/chat'), 404)
  for (const n of ['otro', 'dina', 'gala']) await espera(pide[n]('GET', deAura), 403)
  for (const n of ['aura', 'gala']) await espera(pide[n]('GET', deDina), 403)
})

test('notificaciones: cada acción avisa a la otra parte, solo a ella, y se marcan leídas', async () => {
  const de = async (n) => espera(pide[n]('GET', '/notificaciones'), 200)
  const dina = await de('dina'), aura = await de('aura')
  const chat = dina.lista.find((x) => x.tipo === 'chat' && x.nivel === 1)
  assert.equal(chat.veces, 2) // dos mensajes seguidos, una sola notificación
  assert.deepEqual([chat.curso, chat.autor, chat.unidad, chat.para], ['Curso c1', 'aura', 1, 'disenador'])
  assert.deepEqual([dina.lista[0].tipo, dina.lista[0].nivel, dina.lista[0].autor], ['chat', 2, 'gala']) // la del otro chat, aparte
  for (const t of ['asignado', 'temas_enviados', 'corregido', 'comentario', 'chat']) assert.ok(aura.lista.some((x) => x.tipo === t), t)
  assert.ok(!aura.lista.some((x) => x.autor === 'aura'))
  assert.equal(aura.lista[0].texto, 'Revisé todo'); assert.equal(aura.sinLeer, aura.lista.length)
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
  const login = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-ova': '1' }, body: JSON.stringify({ correo: 'gala@u.co', clave: CLAVE }) })
  const r = await fetch(base + '/api/notificaciones/vivo', { headers: { cookie: login.headers.get('set-cookie').split(';')[0] }, signal: corte.signal })
  assert.match(r.headers.get('content-type'), /event-stream/)
  const lector = r.body.getReader(), leer = async () => new TextDecoder().decode((await lector.read()).value)
  assert.match(await leer(), /event: lista/)
  await espera(pide.dina('POST', dis('/unidades/1/chat') + '&nivel=2', { texto: 'hola' }), 200)
  assert.match(await leer(), /event: nueva/)
  corte.abort()
})

test('la corrección dice qué parte es, se pueden pedir varias y cada una se retira aparte, con los dos auditores', async () => {
  await recurso('U3-T1-R1', 3, 1, 'GENERADO')
  await pool.query("UPDATE pipeline_recursos SET actividad = '{\"p\":1}'::jsonb, aprobado_en = now() + interval '1 second', actualizado_en = now() + interval '2 seconds' WHERE id = 'U3-T1-R1'")
  await espera(pide.dina('POST', dis('/unidades/3/enviar'), { temas: [1] }), 200)
  const partes = (a) => a.mensajes.filter((m) => a.ronda.includes(m.id)).map((m) => m.parte)
  const pipe = async () => (await verPipe()).recursos.find((r) => r.id === 'U3-T1-R1').auditoria
  for (const [n, raiz, nivel] of [['aura', cur(), 1], ['gala', gen(), 2]]) {
    const r1 = raiz + '/recursos/U3-T1-R1', pedir = (mensaje, parte) => pide[n]('POST', r1 + '/corregir', { mensaje, parte }), aud = () => rec('U3-T1-R1', n)
    assert.deepEqual([(await aud()).ronda, (await aud()).mensajes], [[], []]) // el de calidad no recibe lo de la primera revisión
    assert.match((await espera(pedir('x', 'bibliografia'), 400)).error, /no tiene bibliografía/)
    await espera(pedir('x', 'otra'), 400)
    await espera(pedir('Faltan preguntas', 'actividad'), 200)
    const nota = (await espera(pide.dina('GET', '/notificaciones'), 200)).lista[0]
    assert.deepEqual([nota.texto, nota.nivel], ['Actividad: Faltan preguntas', nivel])
    await espera(pedir('Faltan preguntas', 'actividad'), 409)
    await espera(pedir('No sigue el guion', 'recurso'), 200)
    let a = await aud()
    assert.deepEqual([a.estado, partes(a), partes(await pipe())], ['correccion', ['actividad', 'recurso'], ['actividad', 'recurso']])
    // editar la cita en la notificación y retirar una deja la otra pedida
    const [p1, p2] = a.ronda
    await espera(pide[n]('PATCH', r1 + '/mensajes/' + p1, { mensaje: 'Faltan dos' }), 200)
    assert.ok((await espera(pide.dina('GET', '/notificaciones'), 200)).lista.some((x) => x.texto === 'Actividad: Faltan dos'))
    await espera(pide[n]('DELETE', r1 + '/mensajes/' + p1), 200)
    a = await aud()
    assert.deepEqual([a.estado, partes(a)], ['correccion', ['recurso']])
    assert.ok(!(await espera(pide.dina('GET', '/notificaciones'), 200)).lista.some((x) => x.texto === 'Actividad: Faltan dos'))
    // el diseñador las devuelve juntas; al aprobar con algo pedido, la siguiente vuelta empieza de cero
    await espera(pide.dina('POST', dis('/recursos/U3-T1-R1/corregida'), {}), 200)
    a = await aud()
    assert.deepEqual([a.estado, partes(a)], ['corregido', ['recurso']])
    await espera(pide[n]('DELETE', r1 + '/mensajes/' + p2), 409)
    await espera(pedir('Botón no funciona', 'recurso'), 200)
    await aprobar('U3-T1-R1', n)
    assert.deepEqual((await aud()).ronda, [])
    await espera(pedir('Faltan preguntas', 'actividad'), 200)
    assert.deepEqual(partes(await aud()), ['actividad'])
    if (nivel === 1) { await aprobar('U3-T1-R1'); await espera(pide.aura('POST', cur() + '/unidades/3/enviar', { temas: [1] }), 200) }
  }
  const de1 = await rec('U3-T1-R1') // el primer auditor ve que va en corrección, sin nada de la otra conversación
  assert.deepEqual([de1.estado, de1.nivel, de1.ronda, de1.mensajes.every((m) => m.nivel === 1)], ['correccion', 2, [], true])
  // sin la 066: se lee, y pedir avisa que falta
  await dueno.query('BEGIN; ALTER TABLE auditoria_mensajes DROP COLUMN parte; ALTER TABLE auditoria_recursos DROP COLUMN pedida_en; COMMIT')
  assert.equal((await rec('U3-T1-R1', 'gala')).estado, 'correccion')
  await espera(pide.gala('POST', gen() + '/recursos/U3-T1-R1/corregir', { mensaje: 'y', parte: 'recurso' }), 503)
  await dueno.query(fs.readFileSync(path.join(aqui, '..', 'sql', '066_partes_de_la_correccion.sql'), 'utf8'))
})

test('se aprueba parte por parte: cada una por su lado, y el recurso queda aprobado con la última', async () => {
  const id = 'U4-T1-R1'
  await recurso(id, 4, 1, 'GENERADO')
  await pool.query("UPDATE pipeline_recursos SET actividad = '{\"p\":1}'::jsonb, bibliografia = '{\"b\":1}'::jsonb, aprobado_en = now() + interval '1 minute', actualizado_en = now() + interval '2 minutes' WHERE id = $1", [id])
  await espera(pide.dina('POST', dis('/unidades/4/enviar'), { temas: [1] }), 200)
  const tema = async (n) => (await verCurso(n)).unidades.find((u) => u.unidad === 4).temas[0]
  const cambia = (col, v) => pool.query('UPDATE pipeline_recursos SET ' + col + ' = $2::jsonb WHERE id = $1', [id, v])
  for (const [n, raiz] of [['aura', cur()], ['gala', gen()]]) {
    const r1 = raiz + '/recursos/' + id, aud = () => rec(id, n)
    const parte = async (p, estado = 200) => espera(pide[n]('POST', r1 + '/aprobar', { huella: (await aud()).huella, parte: p }), estado)
    const pedir = (mensaje, p) => espera(pide[n]('POST', r1 + '/corregir', { mensaje, parte: p }), 200)
    const van = async () => { const a = await aud(); return [a.estado, a.partes.recurso, a.partes.actividad, a.partes.bibliografia] }
    assert.deepEqual(await van(), ['sin_revisar', 'sin', 'sin', 'sin']) // el de calidad empieza de cero
    await parte('otra', 400)
    await espera(pide[n]('POST', r1 + '/aprobar', { huella: 'vieja', parte: 'recurso' }), 409)
    assert.deepEqual((await parte('recurso')).faltan, ['actividad', 'bibliografia'])
    assert.deepEqual(await van(), ['sin_revisar', 'aprobada', 'sin', 'sin'])
    assert.equal((await tema(n)).aprobados, 0) // el tema no cuenta un recurso a medias
    // pedir corregir la actividad no toca lo aprobado; aprobar otra parte deja la corrección pedida
    await pedir('Faltan preguntas', 'actividad')
    assert.deepEqual(await van(), ['correccion', 'aprobada', 'correccion', 'sin'])
    assert.deepEqual((await parte('bibliografia')).faltan, ['actividad'])
    assert.deepEqual(await van(), ['correccion', 'aprobada', 'correccion', 'aprobada'])
    // el diseñador cambia la actividad y la devuelve: lo demás sigue aprobado
    await cambia('actividad', JSON.stringify({ p: n }))
    await espera(pide.dina('POST', dis('/recursos/' + id + '/corregida'), {}), 200)
    assert.deepEqual(await van(), ['corregido', 'aprobada', 'corregida', 'aprobada'])
    assert.equal((await parte('actividad')).estado, 'aprobado')
    assert.deepEqual(await van(), ['aprobado', 'aprobada', 'aprobada', 'aprobada'])
    assert.equal((await tema(n)).aprobados, 1)
    // si después cambia la bibliografía, solo esa vuelve a revisarse
    await cambia('bibliografia', JSON.stringify({ b: n }))
    assert.deepEqual([...(await van()), (await aud()).cambio], ['aprobado', 'aprobada', 'aprobada', 'cambio', true])
    assert.equal((await parte('bibliografia')).estado, 'aprobado')
    // pedir algo de un recurso aprobado, y retirarlo: solo esa parte queda por revisar
    await pedir('Ortografía', 'recurso')
    assert.deepEqual(await van(), ['correccion', 'correccion', 'aprobada', 'aprobada'])
    await espera(pide[n]('DELETE', r1 + '/mensajes/' + (await aud()).ronda[0]), 200)
    assert.deepEqual(await van(), ['sin_revisar', 'sin', 'aprobada', 'aprobada'])
    // dos partes pedidas: aprobar una retira solo lo suyo y, aprobada la otra, no queda nada pedido
    await pedir('Ortografía', 'recurso'); await pedir('No funciona', 'actividad')
    await parte('recurso')
    assert.deepEqual([await van(), (await aud()).ronda.length], [['correccion', 'aprobada', 'correccion', 'aprobada'], 1])
    assert.equal((await parte('actividad')).estado, 'aprobado')
    // sin decir la parte se aprueba todo, como antes
    await pedir('Ortografía', 'recurso')
    await aprobar(id, n)
    assert.deepEqual(await van(), ['aprobado', 'aprobada', 'aprobada', 'aprobada'])
    if (n === 'aura') await espera(pide.aura('POST', cur() + '/unidades/4/enviar', { temas: [1] }), 200)
  }
  const hizo = (await dueno.query("SELECT nivel, datos -> 'partes' ->> 0 AS parte FROM curso_eventos WHERE tipo = 'auditoria_parte' AND recurso_id = $1 ORDER BY id", [id])).rows
  assert.deepEqual(hizo.map((x) => x.nivel + ' ' + x.parte), ['1 recurso', '1 bibliografia', '1 recurso', '2 recurso', '2 bibliografia', '2 recurso'])
  // sin la 072: se lee como antes, se aprueba completo y por partes avisa que falta
  await dueno.query('ALTER TABLE auditoria_partes RENAME TO guardada_partes')
  const a = await rec(id, 'gala')
  assert.deepEqual([a.estado, a.partes], ['aprobado', undefined])
  await espera(pide.gala('POST', gen() + '/recursos/' + id + '/aprobar', { huella: a.huella, parte: 'recurso' }), 503)
  await espera(pide.gala('POST', gen() + '/recursos/' + id + '/corregir', { mensaje: 'x', parte: 'recurso' }), 200)
  await aprobar(id, 'gala')
  await dueno.query('ALTER TABLE guardada_partes RENAME TO auditoria_partes')
})

test('cada uno edita y elimina solo lo suyo; retirar una corrección devuelve el recurso a como estaba', async () => {
  await recurso('U2-T2-R1', 2, 2, 'GENERADO') // un tema nuevo, todavía con el primer auditor
  await espera(pide.dina('POST', dis('/unidades/2/enviar'), { temas: [2] }), 200)
  const r1 = cur() + '/recursos/U2-T2-R1', d1 = (m) => dis('/recursos/U2-T2-R1/mensajes/' + m)
  const aud = () => rec('U2-T2-R1')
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
  assert.ok(!(await de('dina')).some((x) => x.recurso_id === 'U2-T2-R1'))
  // corrección por error: al eliminarla se retira
  await espera(pide.aura('POST', r1 + '/corregir', { mensaje: 'Por error' }), 200)
  await espera(pide.aura('DELETE', r1 + '/mensajes/' + (await aud()).mensajes[0].id), 200)
  assert.deepEqual([(await aud()).estado, (await aud()).mensajes.length], ['sin_revisar', 0])
  // con respuesta ya no se elimina; el «corregido» sí, y vuelve a quedar pendiente
  await espera(pide.aura('POST', r1 + '/corregir', { mensaje: 'Falta la fuente' }), 200)
  await espera(pide.dina('POST', dis('/recursos/U2-T2-R1/corregida'), {}), 200)
  let [c, h] = (await aud()).mensajes
  await espera(pide.aura('DELETE', r1 + '/mensajes/' + c.id), 409)
  await espera(pide.aura('PATCH', r1 + '/mensajes/' + c.id, { mensaje: 'Falta la fuente APA' }), 200)
  await espera(pide.dina('DELETE', d1(h.id)), 200)
  assert.equal((await aud()).estado, 'correccion')
  await espera(pide.dina('POST', dis('/recursos/U2-T2-R1/corregida'), {}), 200)
  await espera(pide.aura('POST', r1 + '/corregir', { mensaje: 'Otra' }), 200) // segunda vuelta: al retirarla queda como corregido
  await espera(pide.aura('DELETE', r1 + '/mensajes/' + (await aud()).mensajes[2].id), 200)
  assert.equal((await aud()).estado, 'corregido')
  // la general, en lo suyo: la corrección que pidió al final de la prueba del curso
  const g = (await rec('U1-T1-R1', 'gala')).mensajes.at(-1)
  assert.equal(g.tipo, 'correccion')
  await espera(pide.gala('DELETE', gen() + '/recursos/U1-T1-R1/mensajes/' + g.id), 200)
  assert.equal((await rec('U1-T1-R1', 'gala')).estado, 'corregido')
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
})

test('con el tema en calidad, al pedagógico no le llegan sus correcciones; silenciar un curso corta todo lo suyo y nada de los demás', async () => {
  const de = async (n) => espera(pide[n]('GET', '/notificaciones'), 200), cuantas = async (n) => (await dueno.query('SELECT count(*)::int AS n FROM notificaciones WHERE usuario_id = $1', [ids[n]])).rows[0].n
  const S = '/notificaciones/silencios', callar = (n, papel, silenciar, estado = 200, proyectoId = 'c1') => espera(pide[n]('PUT', S, { propietarioId: ids.ana, proyectoId, papel, silenciar }), estado)
  const corregir = (n) => espera(pide.gala('POST', gen() + '/recursos/U1-T1-R1/corregir', { mensaje: 'Cambio ' + n }), 200), devolver = (n) => espera(pide.dina('POST', dis('/recursos/U1-T1-R1/corregida'), { mensaje: 'Hecho ' + n }), 200)
  // el Tema 1 está con calidad: la ida y vuelta es solo entre calidad y el diseñador
  let aura = await cuantas('aura'), dina = await cuantas('dina'), gala = await cuantas('gala')
  await corregir(1); await devolver(1)
  assert.deepEqual([await cuantas('aura'), await cuantas('dina'), await cuantas('gala')], [aura, dina + 1, gala + 1])
  // solo lo propio y con el papel que tiene
  await callar('otro', 'pedagogico', true, 404); await callar('aura', 'disenador', true, 404); await callar('aura', 'calidad', true, 404); await callar('dina', 'disenador', true, 404, 'nada')
  await espera(pide.dina('PUT', S, { propietarioId: ids.ana, proyectoId: 'c1', papel: 'otro', silenciar: true }), 400)
  // el diseñador lo silencia: lo que tenía sin leer deja de contar y no le llega nada más; a calidad sí
  assert.ok((await de('dina')).sinLeer > 0)
  await callar('dina', 'disenador', true); await callar('dina', 'disenador', true) // dos veces no falla
  assert.equal((await de('dina')).lista.filter((x) => x.proyecto_id === 'c1' && !x.leida).length, 0)
  assert.deepEqual(await espera(pide.dina('GET', S), 200), { activo: true, lista: [{ propietario_id: ids.ana, proyecto_id: 'c1', papel: 'disenador' }] })
  assert.deepEqual((await espera(pide.gala('GET', S), 200)).lista, [])
  dina = await cuantas('dina'); gala = await cuantas('gala')
  await corregir(2); await espera(pide.gala('POST', gen() + '/unidades/1/chat', { texto: 'Hola' }), 200); await devolver(2)
  assert.deepEqual([await cuantas('dina'), await cuantas('gala')], [dina, gala + 1])
  assert.equal((await rec('U1-T1-R1', 'gala')).mensajes.at(-2).texto, 'Cambio 2') // en el curso está todo
  // los auditores también: cada uno lo suyo
  await callar('gala', 'calidad', true); await callar('aura', 'pedagogico', true)
  aura = await cuantas('aura'); gala = await cuantas('gala')
  await corregir(3); await devolver(3); await espera(pide.dina('POST', dis('/unidades/1/chat'), { texto: 'Pregunta' }), 200)
  assert.deepEqual([await cuantas('aura'), await cuantas('gala')], [aura, gala])
  // que le asignen de nuevo el curso sí se avisa
  await espera(pide.admin('POST', A + '/asignar', { propietarioId: ids.ana, proyectoId: 'c1', auditorIds: [] }), 200)
  await espera(pide.admin('POST', A + '/asignar', { propietarioId: ids.ana, proyectoId: 'c1', auditorIds: [ids.aura] }), 200)
  assert.equal(await cuantas('aura'), aura + 1)
  // al reactivar vuelven las nuevas, no las que se perdió
  for (const [n, papel] of [['dina', 'disenador'], ['gala', 'calidad'], ['aura', 'pedagogico']]) await callar(n, papel, false)
  dina = await cuantas('dina'); await corregir(4)
  assert.equal(await cuantas('dina'), dina + 1)
  await devolver(4)
  // sin la migración todo avisa como antes
  await dueno.query('ALTER TABLE notificaciones_silencio RENAME TO guardada_silencio')
  assert.deepEqual(await espera(pide.dina('GET', S), 200), { activo: false, lista: [] })
  await callar('dina', 'disenador', true, 503)
  dina = await cuantas('dina'); await corregir(5)
  assert.equal(await cuantas('dina'), dina + 1)
  await devolver(5)
  await dueno.query('ALTER TABLE guardada_silencio RENAME TO notificaciones_silencio')
})

test('quien tiene los dos roles de auditor no recibe, ni ve, ni responde lo de calidad en el curso donde es pedagógico', async () => {
  const { hashClave } = await import('../src/seguridad.js'), { Q } = await import('../src/consultas.js'), { soloPedagogicos } = await import('../src/auditoria-dobles.js')
  ids.dora = (await pool.query(Q.usuarioCrear, ['dora', 'dora@u.co', await hashClave(CLAVE), ['auditor_unidades', 'auditor_general']])).rows[0].id
  pide.dora = await entrar('dora@u.co')
  const corregir = (n) => espera(pide.gala('POST', gen() + '/recursos/U1-T1-R1/corregir', { mensaje: 'Doble ' + n }), 200), devolver = (n) => espera(pide.dina('POST', dis('/recursos/U1-T1-R1/corregida'), { mensaje: 'Hecho ' + n }), 200)
  const deCalidad = async () => { const d = await espera(pide.dora('GET', '/notificaciones'), 200); return [d.lista.filter((x) => x.para === 'auditor' && x.nivel === 2 && x.proyecto_id === 'c1').length, d.sinLeer] }
  const guardadas = async () => (await dueno.query("SELECT count(*)::int AS n FROM notificaciones WHERE usuario_id = $1 AND nivel = 2", [ids.dora])).rows[0].n
  const cursos = async () => (await espera(pide.dora('GET', A + '/general/mias'), 200)).map((x) => x.proyecto_id).sort()
  const pedagogicos = (l) => espera(pide.coco('POST', A + '/asignar', { propietarioId: ids.ana, proyectoId: 'c1', auditorIds: l }), 200)
  const reparto = (x) => espera(pide.gala('POST', A + '/general/asignar', { propietarioId: ids.ana, proyectoId: 'c1', ...x }), 200)
  // mientras no sea pedagógica del curso, es de calidad como cualquiera: con el curso asignado recibe lo suyo
  await reparto({ agregar: [ids.dora] }); await corregir('a'); await devolver('a')
  assert.deepEqual([await deCalidad(), await cursos()], [[2, 2], ['c1', 'c2']]) // que se lo asignaron y la corrección devuelta
  await reparto({ quitar: [ids.dora] })
  // pedagógica de c1: allí deja de ser de calidad, también con lo que ya le había llegado; en c2 sigue igual
  await pedagogicos([ids.aura, ids.dora])
  assert.deepEqual([await deCalidad(), await cursos()], [[0, 1], ['c2']]) // lo único sin leer es que le asignaron el curso
  const n = await guardadas()
  await corregir('b'); await espera(pide.gala('POST', gen() + '/unidades/1/chat', { texto: 'Entre calidad y diseño' }), 200)
  await espera(pide.dina('POST', dis('/unidades/1/chat').replace('?', '?nivel=2&'), { texto: 'Lo reviso' }), 200); await devolver('b')
  assert.equal(await guardadas(), n)
  await espera(pide.dora('GET', gen()), 403)
  for (const [m, r, c] of [['GET', '/unidades/1/chat'], ['POST', '/unidades/1/chat', { texto: 'x' }], ['POST', '/recursos/U1-T1-R1/comentar', { mensaje: 'x' }], ['POST', '/recursos/U1-T1-R1/corregir', { mensaje: 'x' }]]) await espera(pide.dora(m, gen() + r, c), 403)
  const suyo = JSON.stringify([await verCurso('dora'), await espera(pide.dora('GET', cur() + '/unidades/1/chat'), 200)])
  assert.ok(!/Doble|Entre calidad/.test(suyo))
  await espera(pide.dora('POST', cur() + '/recursos/U1-T1-R1/comentar', { mensaje: 'x' }), 409) // ya pasó a calidad
  assert.deepEqual((await verCurso('dora')).generales, ['gala']) // a quién le llega lo que envíe
  // en Seguimiento lee solo su conversación
  const s = await espera(pide.dora('GET', '/trazabilidad/' + ids.ana + '/c1'), 200)
  assert.deepEqual([s.reservadas, s.conversaciones.some((c) => c.fase === 'calidad'), s.conversaciones.some((c) => c.fase === 'pedagogica'), /Doble|Entre calidad/.test(JSON.stringify(s))], [['calidad'], false, true, false])
  // si le asignan también la segunda revisión, o si nadie más puede hacerla, sí la hace
  await reparto({ agregar: [ids.dora] }); await espera(pide.dora('GET', gen()), 200)
  await reparto({ quitar: [ids.dora] }); await espera(pide.dora('GET', gen()), 403)
  await dueno.query('UPDATE usuarios SET activo = false WHERE id = $1', [ids.gala])
  assert.deepEqual(await soloPedagogicos(ids.ana, 'c1'), [])
  await dueno.query('UPDATE usuarios SET activo = true WHERE id = $1', [ids.gala])
  await pedagogicos([ids.aura])
  await espera(pide.admin('DELETE', '/usuarios/' + ids.dora), 200)
  delete pide.dora; delete ids.dora
})

test('a quien le quitan el curso como diseñador se le ocultan esos avisos y no le llegan más; si se lo devuelven, reaparecen', async () => {
  const de = async (n) => { const d = await espera(pide[n]('GET', '/notificaciones'), 200); return [d.lista.filter((x) => x.para === 'disenador' && x.proyecto_id === 'c1').length, d.sinLeer] }
  const guardadas = async (n) => (await dueno.query("SELECT count(*)::int AS n FROM notificaciones WHERE usuario_id = $1 AND para = 'disenador'", [ids[n]])).rows[0].n
  const disenan = (l) => espera(pide.coco('POST', '/diseno/asignar', { propietarioId: ids.ana, proyectoId: 'c1', disenadorIds: l.map((n) => ids[n]) }), 200)
  const corregir = (t) => espera(pide.gala('POST', gen() + '/recursos/U1-T1-R1/corregir', { mensaje: t }), 200)
  await disenan(['dina', 'dario'])
  await corregir('Oculta 1')
  const antes = await de('dina'), n = await guardadas('dina'), otro = await guardadas('dario')
  assert.ok(antes[0] > 0 && antes[1] > 0)
  assert.ok((await dueno.query('SELECT 1 FROM auditoria_temas WHERE enviada_por = $1', [ids.dina])).rowCount > 0) // Dina había enviado temas
  await disenan(['dario'])
  assert.deepEqual(await de('dina'), [0, 0])
  await corregir('Oculta 2')
  assert.deepEqual([await guardadas('dina'), await guardadas('dario')], [n, otro + 1])
  await disenan(['dina'])
  assert.deepEqual(await de('dina'), antes) // nada se borró
  await espera(pide.dina('POST', dis('/recursos/U1-T1-R1/corregida'), {}), 200)
})

test('la migración conserva lo que ya se había enviado por unidad, repartido por temas, y no repite al volver a correrla', async () => {
  const sql = fs.readFileSync(path.join(aqui, '..', 'sql', '065_auditor_general.sql'), 'utf8')
  await dueno.query('DROP TABLE auditoria_temas')
  await dueno.query("INSERT INTO auditoria_unidades (propietario_id, proyecto_id, unidad, estado, enviada_por, aprobada_por, aprobada_en) VALUES ($1, 'c1', 1, 'aprobada', $2, $3, now())", [ids.ana, ids.dina, ids.aura])
  await dueno.query(sql)
  await dueno.query("UPDATE auditoria_recursos a SET estado = 'aprobado', huella = md5(concat_ws('|', r.plantilla, r.contenido::text, r.actividad::text, r.bibliografia::text, r.imagen_url)) FROM pipeline_recursos r WHERE r.id = a.recurso_id AND a.recurso_id IN ('U1-T1-R1', 'U1-PRES')")
  const u = (await verCurso()).unidades
  assert.deepEqual(u.map((x) => [x.unidad, estados(x), x.temas[0].enviada_por, x.temas[0].aprobados]), [[1, [[1, 'con_auditor'], [2, 'con_auditor']], 'dina', 2]])
  await espera(pide.aura('POST', cur() + '/unidades/1/enviar', { temas: [1] }), 200) // lo ya aprobado solo espera el botón
  await dueno.query('DELETE FROM auditoria_temas WHERE tema = 2')
  await dueno.query(sql)
  assert.deepEqual((await dueno.query('SELECT tema, estado FROM auditoria_temas')).rows, [{ tema: 1, estado: 'con_general' }])
})

test('quitar al auditor le quita el acceso; sin la migración el resto de Praxia sigue funcionando', async () => {
  await espera(pide.admin('POST', A + '/asignar', { propietarioId: ids.ana, proyectoId: 'c1', auditorIds: [] }), 200)
  await espera(pide.aura('GET', cur()), 403)
  await espera(pide.aura('GET', contenido('U1-T1-R1')), 403)
  await dueno.query('DROP TABLE auditoria_temas')
  assert.equal((await verPipe()).auditoria, null)
  assert.deepEqual((await espera(pide.dina('GET', '/diseno/mios'), 200)).map((x) => [x.correcciones_auditor, x.auditoria]), [[0, null]])
  await espera(pide.dina('GET', contenido('U1-T1-R1')), 200)
  for (const [n, met, ruta, cuerpo] of [['dina', 'POST', dis('/unidades/2/enviar'), { temas: [1] }], ['dina', 'GET', dis('/unidades/1/chat')], ['otro', 'GET', A + '/mias'], ['gala', 'GET', A + '/general/mias'], ['coco', 'GET', A + '/asignacion']]) await espera(pide[n](met, ruta, cuerpo), 503)
  await espera(pide.gala('GET', gen()), 403); await espera(pide.gala('GET', contenido('U1-T1-R1')), 403)
  await dueno.query('DROP TABLE auditoria_chat, notificaciones')
  assert.deepEqual(await espera(pide.dina('GET', '/notificaciones'), 200), { lista: [], sinLeer: 0 })
  assert.equal((await verPipe()).auditoria, null)
})
