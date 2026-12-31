// Devolver un curso a diseño sin pedir correcciones (auditoria-unidades.js, devolverCurso): a los diseñadores les queda como si no lo hubieran enviado y les llega el aviso.
// Lo más importante: no se toca nada de lo que hicieron. Se compara la base completa, tabla por tabla, antes y después de devolverlo.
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
const PUERTO_PG = 56481
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ova-pg-devo-'))
const servidorPg = new EmbeddedPostgres({ databaseDir: dir, user: 'postgres', password: 'duenio', port: PUERTO_PG, persistent: false })
const CLAVE = 'ClaveSegura123', MOTIVO = 'Falta la bibliografía de la Unidad 2'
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
  process.env.DATABASE_URL = `postgres://ova_app:appclave@localhost:${PUERTO_PG}/ova`
  process.env.JWT_SECRET = crypto.randomBytes(48).toString('hex')
  process.env.PRUEBAS_PLANTILLAS = '0'
  process.env.LIMITE_LOGIN = '1000'
  process.env.LIMITE_EDITAR_RECURSO = '500'
  const { crearApp } = await import('../src/app.js')
  const { hashClave } = await import('../src/seguridad.js')
  const { Q } = await import('../src/consultas.js')
  pool = (await import('../src/db.js')).pool
  const clave = await hashClave(CLAVE)
  for (const [n, roles] of [['ana', ['docente']], ['dina', ['disenador']], ['dario', ['disenador']], ['aura', ['auditor_unidades']], ['eva', ['auditor_unidades']], ['otro', ['auditor_unidades']], ['gala', ['auditor_general']], ['coco', ['coordinador']], ['admin', ['admin']]]) ids[n] = (await pool.query(Q.usuarioCrear, [n, n + '@u.co', clave, roles])).rows[0].id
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
const A = '/auditoria-unidades', cur = () => A + '/cursos/' + ids.ana + '/c1', gen = () => A + '/general/' + ids.ana + '/c1'
const dis = (ruta) => A + '/proyectos/c1' + ruta + '?propietario=' + ids.ana
const contenido = (r) => '/proyectos/c1/pipeline/recursos/' + r + '/contenido?propietario=' + ids.ana
const enviar = (unidad, temas, n = 'dina', estado = 200) => espera(pide[n]('POST', dis('/unidades/' + unidad + '/enviar'), { temas }), estado)
const delAuditor = async (n = 'aura') => new Map((await espera(pide[n]('GET', n === 'gala' ? gen() : cur()), 200)).unidades.flatMap((u) => u.recursos).map((r) => [r.id, r.auditoria]))
const verPipe = async (n = 'dina') => espera(pide[n]('GET', '/proyectos/c1/pipeline?propietario=' + ids.ana), 200)
const aprobar = async (id, n = 'aura') => espera(pide[n]('POST', (n === 'gala' ? gen() : cur()) + '/recursos/' + id + '/aprobar', { huella: (await delAuditor(n)).get(id).huella }), 200)
const deCampana = async (n) => (await espera(pide[n]('GET', '/notificaciones'), 200)).lista.filter((x) => /devuelto/.test(x.tipo) && x.proyecto_id === 'c1')
const cambia = (id, que) => pool.query('UPDATE pipeline_recursos SET ' + que + " WHERE propietario_id = $1 AND proyecto_id = 'c1' AND id = $2", [ids.ana, id])
const publica = (id) => cambia(id, "estado = 'GENERADO', aprobado_en = now() + interval '1 second', actualizado_en = now() + interval '2 seconds'")
// Todas las tablas de la base, fila por fila. difieren: las que no quedaron idénticas.
const foto = async () => {
  const { rows } = await dueno.query("SELECT tablename AS t FROM pg_tables WHERE schemaname = 'public' ORDER BY 1"), m = new Map()
  for (const { t } of rows) m.set(t, (await dueno.query('SELECT to_jsonb(x)::text AS f FROM "' + t + '" x ORDER BY 1')).rows.map((r) => r.f).join('\n'))
  return m
}
const difieren = (a, b) => [...a.keys()].filter((t) => a.get(t) !== b.get(t))
const JPG = 'data:image/jpeg;base64,' + Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]).toString('base64')

test('preparación: dos unidades con el auditor, unos recursos aprobados y otros por corregir', async () => {
  const curso = { id: 'c1', programa: 'P', curso: 'Curso c1', creado: Date.now(), syllabusUrl: 'https://docs.google.com/document/d/syllabusX1234', carpetaUrl: 'https://drive.google.com/drive/folders/carpeta1',
    syllabus: { estado: 'listo', mensaje: '', documentos: [1, 2].map((u) => ({ unidad: u, nombre: 'Nombre ' + u, url: 'https://docs.google.com/document/d/g' + u + 'abcdefghij', aprobado: true, visto: true, temas: [] })) },
    recursos: [], guiones: [], info: { nivel: 'Profesional' },
    guionesUnidad: Object.fromEntries([1, 2].map((u) => [u, { fecha: 1, archivos: [{ nombre: 'G', tema: 1, url: 'https://docs.google.com/document/d/u' + u + 'g1abcdefghij', aprobado: true, info: {} }] }])) }
  await espera(pide.ana('PUT', '/proyectos/c1', curso), 200)
  await espera(conMatrices(pool, 'ana@u.co', 'c1', () => pide.ana('POST', '/proyectos/c1/enviar-diseno', {})), 200)
  await espera(pide.coco('POST', '/diseno/asignar', { propietarioId: ids.ana, proyectoId: 'c1', disenadorIds: [ids.dina, ids.dario] }), 200)
  await espera(pide.coco('POST', A + '/asignar', { propietarioId: ids.ana, proyectoId: 'c1', auditorIds: [ids.aura, ids.eva] }), 200)
  for (const [id, unidad, tema] of [['U1-PRES', 1, null], ['U1-T1-R1', 1, 1], ['U1-T1-R2', 1, 1], ['U1-T2-R1', 1, 2], ['U1-T2-R2', 1, 2], ['U1-T3-R1', 1, 3], ['U2-T1-R1', 2, 1], ['U2-T1-R2', 2, 1], ['U2-T2-R1', 2, 2], ['U2-T2-R2', 2, 2]])
    await pool.query(`INSERT INTO pipeline_recursos (propietario_id, proyecto_id, id, unidad, tema, codigo, titulo, generador, estado, plantilla, contenido, actividad, bibliografia, imagen_url, enlace_recurso, enlace_guion, aprobado_en, actualizado_en)
      VALUES ($1, 'c1', $2, $3, $4, $2, 'Rec ' || $2, 'H5P', 'GENERADO', 'pub-x', $5::jsonb, $6::jsonb, $7::jsonb, 'https://x.co/' || $2 || '.jpg', 'https://drive.google.com/file/d/' || $2 || '/view', 'https://docs.google.com/document/d/guion12345', now(), now() + interval '10 milliseconds')`,
    [ids.ana, id, unidad, tema, JSON.stringify({ titulo: id, lista: ['a', 'b'] }), JSON.stringify({ plantilla: 'act-g-01-v01', contenido: { pregunta: '¿Qué es?' } }), JSON.stringify({ plantilla: 'bib-00-pro-v01', contenido: { fuentes: ['Uno'] } })])
  await enviar(1, [1, 2, 3]); await enviar(2, [1]); await enviar(2, [2], 'admin')
  for (const id of ['U1-PRES', 'U1-T1-R1', 'U1-T1-R2']) await aprobar(id)
  await espera(pide.aura('POST', cur() + '/recursos/U1-T2-R1/corregir', { mensaje: 'La foto está cortada', parte: 'recurso' }), 200)
  await espera(pide.aura('POST', cur() + '/recursos/U1-T2-R2/comentar', { mensaje: 'Muy bien' }), 200)
  await espera(pide.aura('POST', cur() + '/unidades/1/chat', { texto: 'Vamos con la Unidad 1' }), 200)
  const cap = cur() + '/recursos/U1-T1-R1/capturas', img = (await espera(pide.aura('POST', cap + '/imagenes', { src: JPG }), 200)).id
  await espera(pide.aura('PUT', cap, { version: 0, capturas: [{ id: 'c1', img, w: 100, h: 50, parte: 'recurso', en: 1, formas: [], comentarios: [{ id: 'n1', n: 1, x: 5, y: 6, texto: 'Sin enviar', estado: 'nuevo', en: 1, hilo: [] }] }] }), 200)
})

// Lo que pasa hoy: el curso sigue con el auditor y los diseñadores ya lo están cambiando. Un recurso de cada clase.
test('los diseñadores ya lo modificaron: publicado con cambios, editado sin publicar, generándose, en cola, por revisar y con error', async () => {
  await cambia('U1-T1-R2', `contenido = '{"titulo":"Nuevo y publicado"}'::jsonb, contenido_editado_en = now()`); await publica('U1-T1-R2')
  await cambia('U1-T2-R2', `contenido = '{"titulo":"Editado sin publicar"}'::jsonb, contenido_editado_en = now(), imagen_url = 'https://x.co/otra.jpg', imagen_editada_en = now()`)
  await cambia('U1-T3-R1', "estado = 'EN_PROCESO', estado_previo = 'GENERADO', actualizado_en = now()")
  await dueno.query("INSERT INTO regenerar_cola (propietario_id, proyecto_id, codigo) VALUES ($1, 'c1', 'U2-T1-R1')", [ids.ana])
  await cambia('U2-T1-R2', `contenido = '{"titulo":"Texto del auditor"}'::jsonb, contenido_editado_en = now(), auditor_editado_en = now()`)
  await cambia('U2-T2-R1', `estado = 'POR_REVISAR', contenido = '{"titulo":"Generado otra vez"}'::jsonb, plantilla = 'pub-y', actualizado_en = now()`)
  await cambia('U2-T2-R2', "estado = 'ERROR', actualizado_en = now()")
  const r = Object.fromEntries((await verPipe()).recursos.map((x) => [x.id, x.auditoria && x.auditoria.motivo]))
  assert.deepEqual(r, { 'U1-PRES': null, 'U1-T1-R1': null, 'U1-T1-R2': null, 'U1-T2-R1': null, 'U1-T2-R2': 'tiene cambios sin publicar', 'U1-T3-R1': 'se está generando', 'U2-T1-R1': 'se está generando', 'U2-T1-R2': null, 'U2-T2-R1': 'falta aprobarlo', 'U2-T2-R2': 'quedó con error' })
})

test('solo lo devuelve el auditor pedagógico que tiene el curso', async () => {
  for (const n of ['ana', 'dina', 'dario', 'otro', 'gala', 'coco']) await espera(pide[n]('POST', cur() + '/devolver', {}), 403)
  await espera(pide.gala('POST', gen() + '/devolver', {}), 404) // el de calidad no tiene esta opción
  for (const x of [{ motivo: 'x'.repeat(281) }, { motivo: 3 }, { otra: 1 }]) await espera(pide.aura('POST', cur() + '/devolver', x), 400)
  assert.equal((await delAuditor()).size, 10) // nada cambió
})

test('al devolverlo no se toca nada de lo que hicieron: en toda la base solo cambia quién tiene los temas', async () => {
  await espera(pide.dario('PUT', '/notificaciones/silencios', { propietarioId: ids.ana, proyectoId: 'c1', papel: 'disenador', silenciar: true }), 200)
  const antes = await foto()
  assert.deepEqual(await espera(pide.aura('POST', cur() + '/devolver', { motivo: '  ' + MOTIVO + ' ' }), 200), { ok: true, temas: 5, disenadores: 3 })
  const despues = await foto()
  assert.deepEqual(difieren(antes, despues), ['auditoria', 'auditoria_recursos', 'auditoria_temas', 'curso_eventos', 'notificaciones']) // el registro de actividad, a quién le toca cada tema, Seguimiento y el aviso
  assert.equal(despues.get('auditoria_temas'), '')
  const r = (await dueno.query('SELECT recurso_id, estado FROM auditoria_recursos ORDER BY 1')).rows.map((x) => [x.recurso_id, x.estado])
  assert.deepEqual(r, [['U1-PRES', 'aprobado'], ['U1-T1-R1', 'aprobado'], ['U1-T1-R2', 'aprobado']]) // lo aprobado se conserva y nada queda «por corregir»
  await espera(pide.aura('POST', cur() + '/devolver', {}), 409) // ya no hay nada que devolver
})

test('a los diseñadores les queda como si no lo hubieran enviado, con sus cambios como estaban', async () => {
  const p = await verPipe()
  assert.deepEqual(p.auditoria.unidades.map((u) => u.temas.map((t) => [t.tema, t.estado])), [[[1, null], [2, null], [3, null]], [[1, null], [2, null]]])
  assert.ok(p.recursos.every((x) => x.auditoria === undefined))
  assert.deepEqual(p.auditoria.unidades.flatMap((u) => u.temas.map((t) => t.faltan.map((x) => x.codigo))), [[], ['U1-T2-R2'], ['U1-T3-R1'], ['U2-T1-R1'], ['U2-T2-R1', 'U2-T2-R2']]) // lo mismo que le faltaría a un curso que nunca se envió
  assert.deepEqual((await espera(pide.dina('GET', contenido('U1-T2-R2')), 200)).contenido, { titulo: 'Editado sin publicar' })
  for (const n of ['dina', 'dario']) {
    const [f] = await espera(pide[n]('GET', '/diseno/mios'), 200)
    assert.deepEqual([f.correcciones_auditor, f.auditoria.temas, f.auditoria.con_auditor, f.auditoria.con_general, f.auditoria.aprobados, f.auditoria.devueltos, f.auditoria.corregidos, f.auditoria.modificando], [0, 5, 0, 0, 0, 0, 0, 0])
  }
  await espera(pide.dina('GET', dis('/unidades/1/chat')), 404) // sin temas enviados no hay chat
  await espera(pide.dina('POST', dis('/recursos/U1-T2-R1/corregida'), {}), 409)
})

test('el aviso les llega a los diseñadores del curso y a quien de administración envió temas; a nadie más, ni a quien lo silenció', async () => {
  for (const n of ['dina', 'admin']) {
    const l = await deCampana(n)
    assert.deepEqual(l.map((x) => [x.tipo, x.para, x.nivel, x.unidad, x.recurso_id, x.autor, x.curso, x.texto, x.leida]), [['curso_devuelto', 'disenador', 1, null, null, 'aura', 'Curso c1', MOTIVO, false]], n)
  }
  for (const n of ['ana', 'dario', 'aura', 'eva', 'gala', 'coco']) assert.deepEqual(await deCampana(n), [], n)
  assert.equal((await dueno.query("SELECT count(*)::int AS n FROM notificaciones WHERE tipo LIKE '%devuelto%'")).rows[0].n, 2)
  await espera(pide.dario('PUT', '/notificaciones/silencios', { propietarioId: ids.ana, proyectoId: 'c1', papel: 'disenador', silenciar: false }), 200)
})

test('sale de la lista de los auditores y ya no abren sus recursos, hasta que se lo envíen otra vez', async () => {
  for (const n of ['aura', 'eva']) { assert.deepEqual(await espera(pide[n]('GET', A + '/mias'), 200), []); assert.equal((await delAuditor(n)).size, 0) }
  await espera(pide.aura('GET', contenido('U1-T1-R1')), 403)
  await espera(pide.aura('POST', cur() + '/recursos/U1-T1-R1/comentar', { mensaje: 'x' }), 404)
})

test('Seguimiento guarda quién lo devolvió, qué temas y por qué; el auditor de calidad no lee el motivo', async () => {
  const d = await espera(pide.coco('GET', '/trazabilidad/' + ids.ana + '/c1'), 200), e = d.historial.find((x) => x.tipo === 'curso_devuelto')
  assert.deepEqual([e.actor, e.nivel, e.texto, e.datos], ['aura', 1, MOTIVO, { temas: [{ unidad: 1, temas: [1, 2, 3] }, { unidad: 2, temas: [1, 2] }] }])
  assert.deepEqual(d.tiene.map((x) => [x.rol, x.personas.map((y) => y.nombre)]), [['disenador', ['dario', 'dina']]]) // otra vez lo tiene diseño
  assert.equal(d.historial.filter((x) => x.tipo === 'temas_enviados').length, 3) // lo de antes no se pierde
  assert.equal(d.cifras.correcciones.pedagogica, 0)
  const lista = await espera(pide.coco('GET', '/trazabilidad'), 200)
  assert.equal(lista.cursos[0].ultimo.tipo, 'curso_devuelto')
  assert.ok(!JSON.stringify(lista).includes(MOTIVO))
  const g = await espera(pide.gala('GET', '/trazabilidad/' + ids.ana + '/c1'), 200)
  assert.equal(g.historial.find((x) => x.tipo === 'curso_devuelto').actor, 'aura')
  assert.ok(!JSON.stringify(g).includes(MOTIVO))
})

test('al enviarlo otra vez, el auditor conserva lo aprobado y lo conversado, y revisa solo lo que cambió o faltaba', async () => {
  assert.match((await espera(pide.dina('POST', dis('/unidades/1/enviar'), { temas: [2] }), 409)).error, /U1-T2-R2 tiene cambios sin publicar/)
  await publica('U1-T2-R2')
  await enviar(1, [1, 2])
  const r = await delAuditor()
  assert.deepEqual([...r].map(([id, a]) => [id, a.estado, a.cambio, a.listo, a.sinEnviar]).sort(), [['U1-PRES', 'aprobado', false, true, 0], ['U1-T1-R1', 'aprobado', false, true, 1], ['U1-T1-R2', 'aprobado', true, true, 0], ['U1-T2-R1', 'sin_revisar', false, true, 0], ['U1-T2-R2', 'sin_revisar', false, true, 0]])
  assert.deepEqual([r.get('U1-T2-R1').partes, r.get('U1-T2-R1').mensajes.map((m) => [m.tipo, m.texto]), r.get('U1-T2-R1').ronda.length], [{ recurso: 'sin', actividad: 'sin', bibliografia: 'sin' }, [['correccion', 'La foto está cortada']], 0]) // nadie dijo que lo corrigió: le sale por revisar, con lo que había pedido
  assert.deepEqual(r.get('U1-T1-R2').partes, { recurso: 'cambio', actividad: 'aprobada', bibliografia: 'aprobada' }) // solo cambió el recurso: lo demás sigue aprobado
  assert.deepEqual((await espera(pide.aura('GET', contenido('U1-T2-R2')), 200)).contenido, { titulo: 'Editado sin publicar' }) // el trabajo del diseñador, ya publicado
  assert.deepEqual((await espera(pide.aura('GET', cur() + '/unidades/1/chat'), 200)).mensajes.map((m) => m.texto), ['Vamos con la Unidad 1'])
  assert.equal((await espera(pide.aura('GET', cur() + '/recursos/U1-T1-R1/capturas'), 200)).capturas[0].comentarios[0].texto, 'Sin enviar')
  assert.deepEqual((await espera(pide.aura('GET', A + '/mias'), 200)).map((x) => [x.con_auditor, x.corregidos, x.correcciones]), [[2, 0, 0]])
  assert.equal((await espera(pide.dina('GET', '/diseno/mios'), 200))[0].correcciones_auditor, 0) // no le vuelve «por corregir» apenas lo envía
})

test('con temas ya en calidad, solo se devuelven los que tiene el pedagógico y la segunda revisión sigue igual', async () => {
  await aprobar('U1-T1-R2')
  await espera(pide.aura('POST', cur() + '/unidades/1/enviar', { temas: [1] }), 200)
  await espera(pide.gala('POST', A + '/general/asignar', { propietarioId: ids.ana, proyectoId: 'c1', agregar: [ids.gala], quitar: [] }), 200)
  await espera(pide.gala('POST', gen() + '/recursos/U1-T1-R1/corregir', { mensaje: 'Lo pide calidad' }), 200)
  const [antes, vista] = [await foto(), await espera(pide.gala('GET', gen()), 200)]
  assert.equal((await espera(pide.eva('POST', cur() + '/devolver', {}), 200)).temas, 1)
  assert.deepEqual(difieren(antes, await foto()), ['auditoria', 'auditoria_temas', 'curso_eventos', 'notificaciones'])
  const { porLlegar: _, ...u } = (await espera(pide.gala('GET', gen()), 200)).unidades[0], { porLlegar: __, ...v } = vista.unidades[0]
  assert.deepEqual(u, v) // calidad no nota nada
  const p = await verPipe()
  assert.deepEqual(p.auditoria.unidades[0].temas.map((t) => [t.tema, t.estado]), [[1, 'con_general'], [2, null], [3, null]])
  assert.equal(p.recursos.find((x) => x.id === 'U1-T1-R1').auditoria.estado, 'correccion') // lo que pidió calidad sigue pedido
  assert.deepEqual((await deCampana('dina')).map((x) => [x.tipo, x.autor, x.texto]), [['temas_devueltos', 'eva', ''], ['curso_devuelto', 'aura', MOTIVO]])
  assert.equal((await deCampana('dario')).length, 1) // ya no lo tiene silenciado
  assert.deepEqual((await espera(pide.aura('GET', A + '/mias'), 200)).map((x) => [x.con_auditor, x.con_general]), [[0, 1]])
  const s = await espera(pide.coco('GET', '/trazabilidad/' + ids.ana + '/c1'), 200)
  assert.deepEqual(s.historial.find((x) => x.tipo === 'curso_devuelto').datos, { temas: [{ unidad: 1, temas: [2] }], parcial: true })
  // Quien solo lo devolvió tampoco desaparece del curso si después se lo quitan.
  await espera(pide.coco('POST', A + '/asignar', { propietarioId: ids.ana, proyectoId: 'c1', auditorIds: [ids.aura] }), 200)
  assert.ok((await espera(pide.coco('GET', '/trazabilidad/' + ids.ana + '/c1'), 200)).personas.otros.pedagogica.some((x) => x.nombre === 'eva'))
})

test('dos clics seguidos lo devuelven una sola vez, y si justo alguien lo corrige no queda a medias', async () => {
  for (let i = 0; i < 6; i++) {
    await enviar(1, [2])
    await espera(pide.aura('POST', cur() + '/recursos/U1-T2-R1/corregir', { mensaje: 'Vuelta ' + i }), 200)
    const antes = (await dueno.query("SELECT count(*)::int AS n FROM curso_eventos WHERE tipo = 'curso_devuelto'")).rows[0].n
    const [a, b, c] = await Promise.all([pide.aura('POST', cur() + '/devolver', {}), pide.aura('POST', cur() + '/devolver', {}), pide.dina('POST', dis('/recursos/U1-T2-R1/corregida'), { mensaje: 'Listo ' + i })])
    assert.deepEqual([a.estado, b.estado].sort(), [200, 409])
    assert.ok([200, 404, 409].includes(c.estado), String(c.estado))
    assert.equal((await dueno.query("SELECT count(*)::int AS n FROM curso_eventos WHERE tipo = 'curso_devuelto'")).rows[0].n, antes + 1)
    assert.deepEqual((await dueno.query("SELECT count(*)::int AS n FROM auditoria_temas WHERE unidad = 1 AND tema = 2")).rows[0].n, 0)
    assert.deepEqual((await dueno.query("SELECT estado FROM auditoria_recursos WHERE recurso_id = 'U1-T2-R1'")).rows.map((x) => x.estado), c.estado === 200 ? ['corregido'] : []) // «Corregido» solo si el diseñador alcanzó a decirlo
  }
})

test('un texto que corrigió el auditor y no alcanzó a aprobar tampoco se pierde: vuelve con el recurso, para aprobarlo', async () => {
  await dueno.query("DELETE FROM regenerar_cola WHERE proyecto_id = 'c1'")
  const leido = async (n) => (await espera(pide[n]('GET', contenido('U2-T1-R2')), 200)).contenido
  assert.deepEqual(await leido('dina'), { titulo: 'Texto del auditor' })
  await enviar(2, [1])
  const a = (await delAuditor()).get('U2-T1-R2')
  assert.deepEqual([a.estado, a.editado, a.listo], ['sin_revisar', true, true])
  assert.deepEqual(await leido('aura'), { titulo: 'Texto del auditor' })
})
