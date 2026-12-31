// Los auditores corrigen textos (sql/067): solo textos, solo lo que tienen en sus manos, y al aprobar se publica como cuando aprueba el diseñador.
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
const PUERTO_PG = 56467
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ova-pg-audt-'))
const servidorPg = new EmbeddedPostgres({ databaseDir: dir, user: 'postgres', password: 'duenio', port: PUERTO_PG, persistent: false })
const CLAVE = 'ClaveSegura123'
let servidor, base, pool, dueno, n8n, codigoN8n = 200, soloCambianTextos, paraDevolver
const ids = {}, pide = {}, ordenes = []

before(async () => {
  await servidorPg.initialise()
  await servidorPg.start()
  await servidorPg.createDatabase('ova')
  dueno = new pg.Client({ connectionString: `postgres://postgres:duenio@localhost:${PUERTO_PG}/ova` })
  await dueno.connect()
  await dueno.query("CREATE ROLE ova_app LOGIN PASSWORD 'appclave' NOSUPERUSER NOBYPASSRLS")
  const sql = path.join(aqui, '..', 'sql')
  for (const f of fs.readdirSync(sql).filter((x) => /^\d{3}_.*\.sql$/.test(x)).sort()) await dueno.query(fs.readFileSync(path.join(sql, f), 'utf8'))
  await dueno.query(fs.readFileSync(path.join(sql, '067_textos_del_auditor.sql'), 'utf8')) // idempotente
  n8n = http.createServer((req, res) => {
    const partes = []
    req.on('data', (c) => partes.push(c))
    req.on('end', () => { ordenes.push(JSON.parse(Buffer.concat(partes).toString('utf8') || '{}')); res.writeHead(codigoN8n, { 'content-type': 'application/json' }); res.end('{"ok":true}') })
  }).listen(0)
  Object.assign(process.env, { DATABASE_URL: `postgres://ova_app:appclave@localhost:${PUERTO_PG}/ova`, JWT_SECRET: crypto.randomBytes(48).toString('hex'), PRUEBAS_PLANTILLAS: '0', LIMITE_LOGIN: '1000', LIMITE_EDITAR_RECURSO: '500',
    N8N_PUBLICAR_URL: 'http://127.0.0.1:' + n8n.address().port + '/webhook/publicar' })
  const { crearApp } = await import('../src/app.js')
  const { hashClave } = await import('../src/seguridad.js')
  const { Q } = await import('../src/consultas.js')
  ;({ soloCambianTextos, paraDevolver } = await import('../src/auditoria-unidades.js'))
  pool = (await import('../src/db.js')).pool
  const clave = await hashClave(CLAVE)
  for (const [n, roles] of [['ana', ['docente']], ['dina', ['disenador']], ['dario', ['disenador', 'auditor_unidades']], ['aura', ['auditor_unidades']], ['otro', ['auditor_unidades']], ['gala', ['auditor_general']], ['coco', ['coordinador']]]) ids[n] = (await pool.query(Q.usuarioCrear, [n, n + '@u.co', clave, roles])).rows[0].id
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
const espera = async (promesa, estado) => { const r = await promesa; assert.equal(r.estado, estado, JSON.stringify(r.datos)); return r.datos }
const A = '/auditoria-unidades'
const raiz = (nivel) => A + (nivel === 2 ? '/general/' : '/cursos/') + ids.ana + '/c1'
const contenido = (r, auditor) => '/proyectos/c1/pipeline/recursos/' + r + '/contenido?propietario=' + ids.ana + (auditor ? '&auditor=' + auditor : '')
const rec = async (id, nivel = 1) => (await espera(pide[nivel === 2 ? 'gala' : 'aura']('GET', raiz(nivel)), 200)).unidades.flatMap((u) => u.recursos).find((r) => r.id === id).auditoria
const fila = async (id) => (await pool.query('SELECT * FROM pipeline_recursos WHERE id = $1', [id])).rows[0]
const aprobar = (id, nivel, huella) => pide[nivel === 2 ? 'gala' : 'aura']('POST', raiz(nivel) + '/recursos/' + id + '/aprobar', { huella })
const publicado = (id) => pool.query("UPDATE pipeline_recursos SET estado = 'GENERADO', actualizado_en = clock_timestamp() WHERE id = $1", [id]) // el aviso de n8n
const C = { titulo: 'Uno', lista: ['a', 'b'], foto_url: 'https://x.co/1.jpg', icono: 'casa' }

test('preparación: un tema con el auditor de unidades', async () => {
  const curso = { id: 'c1', programa: 'P', curso: 'Curso c1', creado: Date.now(), syllabusUrl: 'https://docs.google.com/document/d/syllabusX1234', carpetaUrl: 'https://drive.google.com/drive/folders/carpeta1',
    syllabus: { estado: 'listo', mensaje: '', documentos: [{ unidad: 1, nombre: 'Uno', url: 'https://docs.google.com/document/d/g1abcdefghij', aprobado: true, visto: true, temas: [] }] }, recursos: [], guiones: [], info: { nivel: 'Profesional' },
    guionesUnidad: { 1: { fecha: 1, archivos: [{ nombre: 'G', tema: 1, url: 'https://docs.google.com/document/d/u1g1abcdefghij', aprobado: true, info: {} }] } } }
  await espera(pide.ana('PUT', '/proyectos/c1', curso), 200)
  await espera(conMatrices(pool, 'ana@u.co', 'c1', () => pide.ana('POST', '/proyectos/c1/enviar-diseno', {})), 200)
  await espera(pide.coco('POST', '/diseno/asignar', { propietarioId: ids.ana, proyectoId: 'c1', disenadorIds: [ids.dina, ids.dario] }), 200)
  await espera(pide.coco('POST', A + '/asignar', { propietarioId: ids.ana, proyectoId: 'c1', auditorIds: [ids.aura, ids.dario] }), 200)
  for (const [id, enlace] of [['U1-T1-R1', 'https://drive.google.com/file/d/archivo1/view'], ['U1-T1-R2', null]]) {
    await pool.query(`INSERT INTO pipeline_recursos (propietario_id, proyecto_id, id, unidad, tema, codigo, titulo, generador, estado, plantilla, contenido, actividad, enlace_recurso, aprobado_en, actualizado_en)
      VALUES ($1, 'c1', $2, 1, 1, $2, 'Rec', 'H5P', 'GENERADO', 'g-08-tec-v01', $3::jsonb, $4::jsonb, $5, now(), now() + interval '10 milliseconds')`, [ids.ana, id, JSON.stringify(C), JSON.stringify({ plantilla: 'act-g-01-v01', contenido: { pregunta: '¿Qué es?' } }), enlace])
  }
  await espera(pide.dina('POST', A + '/proyectos/c1/unidades/1/enviar?propietario=' + ids.ana, { temas: [1] }), 200)
})

test('qué cuenta como cambio de texto', () => {
  const con = (x) => soloCambianTextos(C, { ...C, ...x })
  assert.ok(con({}) && con({ titulo: 'Dos' }) && con({ titulo: '' }) && con({ lista: ['a', 'c'] }))
  for (const x of [{ lista: ['a'] }, { lista: ['a', 'b', 'c'] }, { foto_url: '' }, { foto_url: 'https://x.co/2.jpg' }, { icono: 'sol' }, { titulo: 'https://x.co' }, { titulo: 3 }, { titulo: null }, { otro: 'x' }, { lista: { 0: 'a', 1: 'b' } }]) assert.equal(con(x), false, JSON.stringify(x))
  assert.equal(soloCambianTextos(C, { titulo: 'Uno' }), false)
})

test('el auditor guarda textos y nada más; el recurso sigue en sus manos y el diseñador lo ve sin aprobar', async () => {
  const id = 'U1-T1-R1', nuevo = { ...C, titulo: 'Uno corregido' }
  await espera(pide.aura('PUT', contenido(id), { contenido: nuevo }), 403) // sin decir que audita, la autorización de siempre
  await espera(pide.aura('PUT', contenido(id, 2), { contenido: nuevo }), 403)
  for (const n of ['otro', 'ana', 'dina', 'coco', 'gala']) await espera(pide[n]('PUT', contenido(id, 1), { contenido: nuevo }), 403)
  await espera(pide.gala('PUT', contenido(id, 2), { contenido: nuevo }), 403) // todavía no le ha llegado
  for (const x of [{ foto_url: 'https://x.co/2.jpg' }, { lista: ['a'] }, { icono: 'sol' }]) assert.match((await espera(pide.aura('PUT', contenido(id, 1), { contenido: { ...C, ...x } }), 400)).error, /solo puede cambiar textos/)
  assert.equal((await fila(id)).contenido_editado_en, null)
  const r = await espera(pide.aura('PUT', contenido(id, 1), { contenido: nuevo, editadoEn: '' }), 200)
  assert.equal((await espera(pide.aura('PUT', contenido(id, 1), { contenido: C, editadoEn: '' }), 409)).version, true) // el control de versión es el mismo
  const a = await rec(id)
  assert.deepEqual([a.listo, a.editado, a.estado, a.huella], [true, true, 'sin_revisar', r.huella])
  assert.equal((await espera(pide.aura('GET', contenido(id)), 200)).contenido.titulo, 'Uno corregido')
  const p = await espera(pide.dina('GET', '/proyectos/c1/pipeline?propietario=' + ids.ana), 200)
  assert.equal(p.recursos.find((x) => x.id === id).cambiosSinAprobar, true)
  assert.equal(ordenes.length, 0) // guardar no publica
  // lo demás sigue cerrado
  const q = '?propietario=' + ids.ana + '&auditor=1'
  for (const [met, ruta, cuerpo] of [['POST', '/recursos/' + id + '/aprobar', {}], ['POST', '/h5p', { regenerar: [id] }], ['PUT', '/recursos/imagen', { recursoId: id, imagenUrl: '' }], ['POST', '/recursos/' + id + '/dividir', {}]]) await espera(pide.aura(met, '/proyectos/c1/pipeline' + ruta + q, cuerpo), 403)
})

test('al aprobar se publica con sus textos y sigue aprobado cuando termina; si no se puede publicar, no queda aprobado', async () => {
  const id = 'U1-T1-R1', { huella } = await rec(id)
  codigoN8n = 500
  await aprobar(id, 1, huella).then((r) => assert.ok(r.estado >= 400, String(r.estado)))
  assert.deepEqual([(await rec(id)).estado, (await rec(id)).editado], ['sin_revisar', true])
  codigoN8n = 200; ordenes.length = 0
  await espera(aprobar(id, 1, 'otra'), 409)
  assert.equal((await espera(aprobar(id, 1, huella), 200)).publicado, true)
  const o = ordenes.find((x) => x.parte !== 'entregable')
  assert.deepEqual([o.id, o.contenido.titulo, o.reemplazar, o.enlace_recurso], [id, 'Uno corregido', true, 'https://drive.google.com/file/d/archivo1/view'])
  const a = await rec(id)
  assert.deepEqual([a.estado, a.cambio, a.editado, a.listo, a.motivo], ['aprobado', false, false, false, 'se está publicando'])
  await espera(pide.aura('PUT', contenido(id, 1), { contenido: C }), 409) // mientras se publica no se edita
  await publicado(id)
  const b = await rec(id)
  assert.deepEqual([b.estado, b.cambio, b.listo], ['aprobado', false, true])
  // sin cambios suyos, aprobar no publica nada
  ordenes.length = 0
  assert.equal((await espera(aprobar('U1-T1-R2', 1, (await rec('U1-T1-R2')).huella), 200)).publicado, false)
  assert.equal(ordenes.length, 0)
})

test('si después lo edita el diseñador, vuelve a ser cosa suya', async () => {
  const id = 'U1-T1-R2'
  await espera(pide.aura('PUT', contenido(id, 1), { contenido: { pregunta: '¿Qué es esto?' }, parte: 'actividad' }), 200) // también la actividad, y aunque ya estuviera aprobado
  assert.deepEqual([(await rec(id)).editado, (await rec(id)).listo, (await rec(id)).cambio], [true, true, true])
  await espera(pide.dina('PUT', contenido(id), { contenido: { ...C, titulo: 'De Dina' } }), 200)
  const a = await rec(id)
  assert.deepEqual([a.editado, a.listo, a.motivo], [false, false, 'tiene cambios sin publicar'])
  await espera(pide.aura('PUT', contenido(id, 1), { contenido: C }), 409)
  await espera(pide.dina('POST', '/proyectos/c1/pipeline/recursos/' + id + '/aprobar?propietario=' + ids.ana, {}), 202)
  await publicado(id)
  await espera(aprobar(id, 1, (await rec(id)).huella), 200)
})

test('quien diseña y audita el curso edita como auditor desde su pantalla de auditoría', async () => {
  const id = 'U1-T1-R2'
  // Los letreros de la plantilla también se cambian, pero no se cuela nada raro por ahí.
  for (const x of [[], {}, 'x', { a: 1 }, { a: 'b\nc' }, { a: 'x'.repeat(601) }]) assert.match((await espera(pide.dario('PUT', contenido(id, 1), { contenido: { ...C, textos_plantilla: x } }), 400)).error, /textos de la plantilla/)
  assert.match((await espera(pide.dario('PUT', contenido(id, 1), { contenido: { ...C, otra_cosa: 'x', textos_plantilla: { Siguiente: 'Sigue' } } }), 400)).error, /solo puede cambiar textos/)
  await espera(pide.dario('PUT', contenido(id, 1), { contenido: { ...C, textos_plantilla: { Siguiente: 'Sigue' } } }), 200)
  await espera(pide.dario('PUT', contenido(id, 1), { contenido: { ...C, titulo: 'De Dario' } }), 200) // y se pueden quitar
  assert.deepEqual([(await rec(id)).editado, (await rec(id)).listo], [true, true])
  await espera(aprobar(id, 1, (await rec(id)).huella), 200)
  await publicado(id)
})

test('el auditor general hace lo mismo cuando el tema es suyo, y el primero ya no', async () => {
  const id = 'U1-T1-R1'
  await espera(pide.aura('POST', raiz(1) + '/unidades/1/enviar', { temas: [1] }), 200)
  await espera(pide.aura('PUT', contenido(id, 1), { contenido: C }), 409)
  await espera(pide.gala('PUT', contenido(id, 2), { contenido: { ...C, titulo: 'De Gala' } }), 403) // sin asignárselo no puede
  await espera(pide.gala('POST', A + '/general/asignar', { propietarioId: ids.ana, proyectoId: 'c1', agregar: [ids.gala] }), 200)
  const r = await espera(pide.gala('PUT', contenido(id, 2), { contenido: { ...C, titulo: 'De Gala' } }), 200)
  ordenes.length = 0
  await espera(aprobar(id, 2, r.huella), 200)
  assert.equal(ordenes.find((x) => x.parte !== 'entregable').contenido.titulo, 'De Gala')
  await publicado(id)
  await espera(aprobar('U1-T1-R2', 2, (await rec('U1-T1-R2', 2)).huella), 200)
  await espera(pide.gala('POST', raiz(2) + '/unidades/1/aprobar', {}), 200)
  await espera(pide.gala('POST', raiz(2) + '/aprobar', {}), 200)
  // corrige algo ya aprobado: el curso deja de verse aprobado y, al aprobarlo de nuevo, vuelve
  const g = await espera(pide.gala('PUT', contenido(id, 2), { contenido: { ...C, titulo: 'Último' } }), 200)
  const ver = async () => Boolean((await espera(pide.gala('GET', raiz(2)), 200)).aprobado)
  assert.equal(await ver(), false)
  await espera(aprobar(id, 2, g.huella), 200); await publicado(id)
  assert.equal(await ver(), true)
})

test('mientras el diseñador regenera un recurso, los auditores lo siguen viendo y se avisa que lo está modificando', async () => {
  const id = 'U1-T1-R1', antes = await fila(id)
  const cuentas = async () => [(await espera(pide.aura('GET', A + '/mias'), 200))[0].modificando, (await espera(pide.gala('GET', A + '/general/mias'), 200))[0].general_modificando]
  const vistos = async (n) => (await espera(pide[n === 2 ? 'gala' : 'aura']('GET', raiz(n)), 200)).unidades.flatMap((u) => u.recursos).map((r) => r.id).sort()
  const todos = ['U1-T1-R1', 'U1-T1-R2']
  assert.deepEqual(await cuentas(), [0, 0])
  for (const estado of ['EN_PROCESO', 'POR_REVISAR', 'ERROR', 'PENDIENTE']) {
    await pool.query('UPDATE pipeline_recursos SET estado = $2 WHERE id = $1', [id, estado])
    assert.deepEqual([await vistos(1), await vistos(2), await cuentas(), (await rec(id, 2)).listo], [todos, todos, [1, 1], false], estado)
  }
  await pool.query("UPDATE pipeline_recursos SET estado = 'GENERADO', actualizado_en = clock_timestamp() WHERE id = $1", [id])
  assert.deepEqual(await cuentas(), [0, 0])
  await pool.query('INSERT INTO regenerar_cola (propietario_id, proyecto_id, codigo) VALUES ($1, $2, $3)', [ids.ana, 'c1', id]) // en cola también
  assert.deepEqual([await cuentas(), (await rec(id, 2)).listo], [[1, 1], false])
  await pool.query('DELETE FROM regenerar_cola')
  // editado por el diseñador: cuenta; por el auditor: no
  await pool.query("UPDATE pipeline_recursos SET contenido_editado_en = clock_timestamp() + interval '1 second' WHERE id = $1", [id])
  assert.deepEqual(await cuentas(), [1, 1])
  await pool.query('UPDATE pipeline_recursos SET auditor_editado_en = contenido_editado_en WHERE id = $1', [id])
  assert.deepEqual(await cuentas(), [0, 0])
  await pool.query('UPDATE pipeline_recursos SET contenido_editado_en = $2, auditor_editado_en = $3, actualizado_en = $4 WHERE id = $1', [id, antes.contenido_editado_en, antes.auditor_editado_en, antes.actualizado_en])
})

test('al devolverlo corregido se publica solo lo que falte; si no se puede, no se devuelve', async () => {
  const id = 'U1-T1-R1', dis = (x) => A + '/proyectos/c1/recursos/' + id + '/' + x + '?propietario=' + ids.ana, veces = async () => (await pool.query("SELECT count(*)::int AS n FROM curso_eventos WHERE recurso_id = $1 AND tipo = 'recurso_aprobado' AND actor_id = $2", [id, ids.dina])).rows[0].n
  const n = (await rec(id)).nivel, pedir = (mensaje) => espera(pide[n === 2 ? 'gala' : 'aura']('POST', raiz(n) + '/recursos/' + id + '/corregir', { mensaje }), 200)
  await pool.query("UPDATE pipeline_recursos SET estado = 'GENERADO', aprobado_en = clock_timestamp(), actualizado_en = clock_timestamp() + interval '5 milliseconds', alerta_actividad = NULL, entregable_estado = NULL WHERE id = $1", [id])
  await pedir('Cambie el título')
  await espera(pide.dina('PUT', contenido(id), { contenido: { ...C, titulo: 'Título de Dina' } }), 200)
  assert.deepEqual((await rec(id, n)).devolver, { impide: null, publica: true })
  codigoN8n = 500; ordenes.length = 0
  await pide.dina('POST', dis('corregida'), {}).then((r) => { assert.ok(r.estado >= 400); assert.match(r.datos.error, /No se devolvió al auditor/) })
  assert.equal((await rec(id, n)).estado, 'correccion')
  codigoN8n = 200; ordenes.length = 0
  const antes = await veces()
  assert.deepEqual(await espera(pide.dina('POST', dis('corregida'), {}), 200), { ok: true, estado: 'corregido', publicado: true })
  assert.equal(ordenes.find((x) => x.parte !== 'entregable').contenido.titulo, 'Título de Dina')
  let a = await rec(id, n)
  assert.deepEqual([a.estado, a.listo, a.motivo, a.devolver], ['corregido', false, 'se está publicando', undefined])
  assert.equal(await veces(), antes + 1) // queda en el historial con quien lo publicó
  await publicado(id)
  assert.equal((await rec(id, n)).listo, true)
  // otra vuelta: ya publicado (o publicándose) solo se devuelve; con una alerta de actividad hay que aprobarlo a mano
  await pedir('Otra cosa')
  await espera(pide.dina('PUT', contenido(id), { contenido: { ...C, titulo: 'Otro' } }), 200)
  await pool.query("UPDATE pipeline_recursos SET alerta_actividad = 'La actividad no salió' WHERE id = $1", [id])
  assert.match((await espera(pide.dina('POST', dis('corregida'), {}), 409)).error, /alerta de actividad/)
  assert.deepEqual([{ publicando: true }, { publicando: true, cambiosSinAprobar: true }, { estado: 'POR_REVISAR' }, { publicando: true, publicandoSinRespuesta: true }, { estado: 'ERROR' }, { entregable: true, entregableEstado: 'ERROR' }, { correccion: true }, { estado: 'POR_REVISAR', publicando: true }, { estado: 'ERROR', publicando: true }].map((x) => { const y = paraDevolver({ estado: 'GENERADO', ...x }); return [Boolean(y.impide), y.publica] }), [[false, false], [true, false], [false, true], [false, true], [true, false], [false, true], [true, false], [false, false], [false, false]])
  await espera(pide.dina('POST', '/proyectos/c1/pipeline/recursos/' + id + '/aprobar?propietario=' + ids.ana, {}), 202)
  ordenes.length = 0
  assert.equal((await espera(pide.dina('POST', dis('corregida'), {}), 200)).publicado, false)
  assert.equal(ordenes.length, 0)
  a = await rec(id, n)
  assert.equal(a.estado, 'corregido')
  await publicado(id)
  // estaba por revisar (p. ej. se regeneró): se aprueba y se devuelve enseguida, aunque conserve ese estado mientras se publica
  await pedir('La última')
  await pool.query("UPDATE pipeline_recursos SET estado = 'POR_REVISAR', alerta_actividad = NULL WHERE id = $1", [id])
  await espera(pide.dina('POST', '/proyectos/c1/pipeline/recursos/' + id + '/aprobar?propietario=' + ids.ana, {}), 202)
  assert.equal((await espera(pide.dina('POST', dis('corregida'), {}), 200)).publicado, false)
  a = await rec(id, n)
  assert.deepEqual([a.estado, a.listo, a.motivo], ['corregido', false, 'se está publicando'])
  await publicado(id)
  await espera(aprobar(id, n, (await rec(id, n)).huella), 200)
})

test('por partes: los textos del auditor se publican al aprobar la última, y lo que corrige después de aprobarlo vuelve a revisarse', async () => {
  const id = 'U2-T1-R9', nuevo = { ...C, titulo: 'Con la tilde' }
  await pool.query(`INSERT INTO pipeline_recursos (propietario_id, proyecto_id, id, unidad, tema, codigo, titulo, generador, estado, plantilla, contenido, actividad, aprobado_en, actualizado_en)
    VALUES ($1, 'c1', $2, 2, 1, $2, 'Rec', 'H5P', 'GENERADO', 'g-08-tec-v01', $3::jsonb, $4::jsonb, now(), now() + interval '10 milliseconds')`, [ids.ana, id, JSON.stringify(C), JSON.stringify({ plantilla: 'act-g-01-v01', contenido: { pregunta: '¿Qué es?' } })])
  await espera(pide.dina('POST', A + '/proyectos/c1/unidades/2/enviar?propietario=' + ids.ana, { temas: [1] }), 200)
  const parte = async (p) => espera(pide.aura('POST', raiz(1) + '/recursos/' + id + '/aprobar', { huella: (await rec(id)).huella, parte: p }), 200)
  const van = async () => { const a = await rec(id); return [a.estado, a.editado, a.partes.recurso, a.partes.actividad] }
  ordenes.length = 0
  await parte('recurso')
  await espera(pide.aura('PUT', contenido(id, 1), { contenido: nuevo }), 200)
  assert.deepEqual(await van(), ['sin_revisar', true, 'cambio', 'sin'])
  assert.deepEqual((await parte('recurso')).faltan, ['actividad'])
  assert.deepEqual([await van(), ordenes.length], [['sin_revisar', true, 'aprobada', 'sin'], 0])
  assert.equal((await parte('actividad')).publicado, true)
  assert.equal(ordenes.find((x) => x.parte !== 'entregable').contenido.titulo, 'Con la tilde')
  await publicado(id)
  assert.deepEqual([await van(), (await rec(id)).cambio], [['aprobado', false, 'aprobada', 'aprobada'], false])
})

test('sin la migración 067, la auditoría sigue y solo falla el guardado del auditor', async () => {
  await dueno.query('ALTER TABLE pipeline_recursos DROP COLUMN auditor_editado_en')
  assert.equal((await rec('U1-T1-R1', 2)).estado, 'aprobado')
  assert.equal((await espera(pide.aura('GET', A + '/mias'), 200))[0].modificando, 0)
  await espera(pide.gala('PUT', contenido('U1-T1-R1', 2), { contenido: { ...C, titulo: 'X' } }), 503)
})
