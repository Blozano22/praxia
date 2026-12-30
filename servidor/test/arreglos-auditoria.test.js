// Arreglos de la auditoría: volver a publicar sin lo no aprobado, lecturas directas, cursos livianos y guardado por cambios, seguimiento, compresión,
// videos ya listos, reemplazo de plantillas (conflicto, versiones, aprobación, uso), resultados guardados y asignación rápida.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import zlib from 'node:zlib'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import express from 'express'
import cookieParser from 'cookie-parser'
import EmbeddedPostgres from 'embedded-postgres'
import pg from 'pg'
import * as antes from './fixtures/consultas-antes.js'

const aqui = path.dirname(fileURLToPath(import.meta.url))
const PUERTO_PG = 54611
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ova-pg-arr-'))
const web = fs.mkdtempSync(path.join(os.tmpdir(), 'ova-web-arr-'))
const servidorPg = new EmbeddedPostgres({ databaseDir: dir, user: 'postgres', password: 'duenio', port: PUERTO_PG, persistent: false })
const CLAVE = 'ClaveSegura123'
let servidor, base, pool, dueno, n8n, Q, app2, base2
const ordenes = [] // lo que recibió n8n al publicar
let estadoN8n = 202 // para simular que n8n no recibe la orden
const ids = {}
let alGenerarGuia = null // para que la prueba decida cuándo termina la guía

before(async () => {
  fs.writeFileSync(path.join(web, 'index.html'), '<!doctype html><title>app</title>')
  await servidorPg.initialise(); await servidorPg.start(); await servidorPg.createDatabase('ova')
  dueno = new pg.Client({ connectionString: `postgres://postgres:duenio@localhost:${PUERTO_PG}/ova` })
  await dueno.connect()
  await dueno.query("CREATE ROLE ova_app LOGIN PASSWORD 'appclave' NOSUPERUSER NOBYPASSRLS")
  const carpeta = path.join(aqui, '..', 'sql')
  const todas = fs.readdirSync(carpeta).filter((x) => x.endsWith('.sql')).sort()
  for (const f of todas) await dueno.query(fs.readFileSync(path.join(carpeta, f), 'utf8'))
  for (const f of ['058_resultados.sql', '059_plantilla_versiones_permisos.sql']) await dueno.query(fs.readFileSync(path.join(carpeta, f), 'utf8')) // idempotentes
  n8n = http.createServer((req, res) => {
    let t = ''
    req.on('data', (d) => { t += d })
    req.on('end', () => { try { ordenes.push(JSON.parse(t)) } catch { /* los videos mandan formularios */ } res.writeHead(estadoN8n, { 'content-type': 'application/json' }).end('{}') })
  }).listen(0)
  const urlN8n = 'http://127.0.0.1:' + n8n.address().port
  process.env.DATABASE_URL = `postgres://ova_app:appclave@localhost:${PUERTO_PG}/ova`
  process.env.JWT_SECRET = crypto.randomBytes(48).toString('hex')
  process.env.CARPETA_WEB = web
  process.env.LIMITE_LOGIN = '1000'
  process.env.N8N_PUBLICAR_URL = urlN8n + '/webhook/publicar'
  process.env.SERVICIO_VIDEOS_URL = urlN8n + '/videos'
  process.env.SERVICIO_VIDEOS_CLAVE = 'clave-de-prueba'
  const { crearApp } = await import('../src/app.js')
  const db = await import('../src/db.js')
  const { hashClave, exigirSesion } = await import('../src/seguridad.js')
  ;({ Q } = await import('../src/consultas.js'))
  pool = db.pool
  for (const [n, c, r] of [['Admin', 'admin@u.co', ['admin', 'docente', 'disenador']], ['Ana', 'ana@u.co', ['docente', 'generador_rubricas']], ['Beto', 'beto@u.co', ['docente']], ['Coco', 'coco@u.co', ['coordinador']], ['Dani', 'dani@u.co', ['disenador']], ['Edi', 'edi@u.co', ['editor_html']]]) {
    ids[n] = (await pool.query(Q.usuarioCrear, [n, c, await hashClave(CLAVE), r])).rows[0].id
  }
  servidor = crearApp().listen(0)
  base = 'http://127.0.0.1:' + servidor.address().port
  const { crearRutasRubricas } = await import('../src/rubricas/rutas.js')
  const { crearRutasGuia } = await import('../src/guia/rutas.js')
  const { normalizar } = await import('../src/guia/agente.js')
  const { config } = await import('../src/config.js')
  config.anthropicApiKey = 'clave-falsa'
  const datosGuia = { asignatura: 'Administración', programa: 'P', nivel: 'Tecnológico', creditos: '2', objetivo_general: 'O', competencias: ['C'], justificacion: 'J', resultados: ['R'],
    unidades: [{ n: 1, nombre: 'U', temas: [{ n: 1, nombre: 'T', subtemas: [{ nombre: 'S', horas_ad: 1, horas_ei: 1 }] }] }], metodologia: [{ nombre: 'M', descripcion: 'D' }], evaluacion: [{ unidad: 1, actividades: [{ actividad: 'A', porcentaje: 100 }] }] }
  app2 = express()
  app2.use(cookieParser(), express.json())
  app2.use('/rubricas', crearRutasRubricas({ antes: [exigirSesion], direccion: async () => 'https://n8n.ejemplo/rubricas', llamar: async () => ({ ok: true, status: 200, text: async () => JSON.stringify({ url: 'https://drive.google.com/x', log: ['revisar la unidad 2'] }) }) }))
  app2.use('/guia', crearRutasGuia({ descargar: async () => ({ texto: 'EVALUACIONES\nA 100%' }), generar: async () => { if (alGenerarGuia) await alGenerarGuia(); return normalizar(datosGuia) } }))
  app2 = app2.listen(0)
  base2 = 'http://127.0.0.1:' + app2.address().port
})

after(async () => {
  for (const s of [servidor, app2, n8n]) if (s) { s.closeAllConnections(); s.close() }
  pool && (await pool.end())
  dueno && (await dueno.end())
  await servidorPg.stop()
  for (const d of [dir, web]) fs.rmSync(d, { recursive: true, force: true })
})

async function entrar(correo) {
  const r = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-ova': '1' }, body: JSON.stringify({ correo, clave: CLAVE }) })
  const cookie = (r.headers.get('set-cookie') || '').split(';')[0]
  const pedir = (metodo, ruta, cuerpo, mas = {}) => fetch(base + '/api' + ruta, { method: metodo, headers: { cookie, 'x-ova': '1', ...(cuerpo !== undefined ? { 'content-type': 'application/json' } : {}), ...mas }, body: cuerpo !== undefined ? JSON.stringify(cuerpo) : undefined })
  pedir.cookie = cookie
  return pedir
}
const ok = async (r, estado = 200) => { const t = await r.text(); assert.equal(r.status, estado, t.slice(0, 300)); return t ? JSON.parse(t) : null }
const dormir = (ms) => new Promise((r) => setTimeout(r, ms))
const sql = async (t, v) => (await dueno.query(t, v)).rows

const CARPETA = 'https://drive.google.com/drive/folders/abcdefghij123456'
const curso = (id, mas = {}) => ({ id, programa: 'Programa', curso: 'Curso ' + id, creado: 1, carpetaUrl: CARPETA,
  syllabus: { documentos: [{ unidad: 1, nombre: 'U1', url: 'https://docs.google.com/document/d/abc', aprobado: false }] },
  guionesUnidad: { 1: { archivos: [{ nombre: 'g1', url: 'https://docs.google.com/document/d/g1', aprobado: false, guion: { texto: 'largo '.repeat(2000) } }] } }, ...mas })
async function recurso(usuario, proyecto, id, mas = {}) {
  const f = { propietario_id: usuario, proyecto_id: proyecto, id, codigo: id, unidad: 1, tema: 1, titulo: 'T ' + id, generador: 'H5P', estado: 'GENERADO', plantilla: 'g-01-v01', actualizado_en: new Date(Date.now() - 3600000), secuencia: 1,
    contenido: JSON.stringify({ titulo: 'x', indicacion: 'Lea esto' }), ...mas }
  const k = Object.keys(f)
  await dueno.query('INSERT INTO pipeline_recursos (' + k.join(',') + ') VALUES (' + k.map((_, i) => '$' + (i + 1)).join(',') + ')', k.map((x) => f[x]))
}

test('cursos: lista ligera, curso por id, avance y guardado por cambios', async () => {
  const ana = await entrar('ana@u.co'), beto = await entrar('beto@u.co')
  await ok(await ana('PUT', '/proyectos/c1', curso('c1', { _avance: { total: 9 }, _otra: 1 })))
  await ok(await ana('PUT', '/proyectos/c2', { id: 'c2', programa: 'P', curso: 'Sin guiones' }))
  assert.deepEqual((await sql("SELECT datos FROM proyectos WHERE id = 'c1'"))[0].datos._avance, undefined, 'las claves de pantalla no se guardan')
  await recurso(ids.Ana, 'c1', 'U1-T1-R1')
  await recurso(ids.Ana, 'c1', 'U1-T1-R2', { estado: 'POR_REVISAR' })
  await recurso(ids.Ana, 'c1', 'U1-T1-R3', { estado: 'EN_PROCESO' })
  await recurso(ids.Ana, 'c1', 'U1-T1-R4', { estado: 'ERROR' })
  await recurso(ids.Ana, 'c1', 'U1-T1-R5', { generador: 'Manual' })
  const AVANCE = { total: 4, listos: 2, aprobados: 1, enProceso: 1, errores: 1 }

  const completa = await ok(await ana('GET', '/proyectos'))
  const c1 = completa.find((x) => x.id === 'c1')
  assert.ok(c1.guionesUnidad['1'].archivos[0].guion, 'sin «ligera» sigue completa')
  assert.equal(c1._parcial, undefined)
  const ligera = await ok(await ana('GET', '/proyectos?ligera=1'))
  const l1 = ligera.find((x) => x.id === 'c1'), l2 = ligera.find((x) => x.id === 'c2')
  assert.equal(l1._parcial, true); assert.equal(l1._v, 1); assert.deepEqual(l1._avance, AVANCE)
  assert.deepEqual(Object.keys(l1.guionesUnidad['1'].archivos[0]).sort(), ['aprobado', 'nombre', 'url'])
  assert.equal(l2._parcial, undefined); assert.equal(l2._avance.total, 0)

  const uno = await ok(await ana('GET', '/proyectos/c1'))
  assert.ok(uno.guionesUnidad['1'].archivos[0].guion); assert.equal(uno._v, 1); assert.deepEqual(uno._avance, AVANCE)
  assert.deepEqual(await ok(await beto('GET', '/proyectos/c1'), 404), { error: 'No encontrado', noExiste: true })

  const malo = await ok(await ana('PUT', '/proyectos/c1', l1), 400)
  assert.match(malo.error, /sin el contenido de sus guiones/)
  assert.ok((await ok(await ana('GET', '/proyectos/c1'))).guionesUnidad['1'].archivos[0].guion, 'no se perdió nada')

  const r = await ok(await ana('PATCH', '/proyectos/c1', { _v: 1, cambios: [{ ruta: ['guionesUnidad', '1', 'archivos', 0, 'aprobado'], valor: true }, { ruta: ['carpetaUrl'], quitar: true }, { ruta: ['_nota'], valor: 'x' }] }))
  assert.deepEqual(r, { ok: true, version: 2 })
  const tras = (await sql("SELECT datos FROM proyectos WHERE id = 'c1'"))[0].datos
  assert.equal(tras.guionesUnidad['1'].archivos[0].aprobado, true)
  assert.ok(tras.guionesUnidad['1'].archivos[0].guion, 'lo que no se tocó sigue')
  assert.equal(tras.carpetaUrl, undefined); assert.equal(tras._nota, undefined)
  assert.equal((await sql("SELECT count(*)::int n FROM enlaces WHERE proyecto_id = 'c1' AND tipo = 'carpeta'"))[0].n, 0, 'los enlaces se rehacen')

  const conflicto = await ok(await ana('PATCH', '/proyectos/c1', { _v: 1, cambios: [{ ruta: ['curso'], valor: 'viejo' }] }), 409)
  assert.equal(conflicto.conflicto, true); assert.equal(conflicto.version, 2); assert.equal(conflicto.actual._v, 2); assert.equal(conflicto.actual.curso, 'Curso c1')
  await ok(await ana('PATCH', '/proyectos/c1', { cambios: [] }), 400) // _v es obligatorio
  await ok(await ana('PATCH', '/proyectos/c1', { _v: 2, cambios: [{ ruta: ['id'], valor: 'otro' }] }), 400)
  await ok(await ana('PATCH', '/proyectos/c1', { _v: 2, cambios: [{ ruta: ['curso'], quitar: true }] }), 400)
  await ok(await ana('PATCH', '/proyectos/c1', { _v: 2, cambios: [{ ruta: ['no', 'existe'], valor: 1 }] }), 400)
  await ok(await ana('PATCH', '/proyectos/c1', { _v: 2, cambios: [{ ruta: ['__proto__', 'x'], valor: 1 }] }), 400)
  assert.deepEqual(await ok(await beto('PATCH', '/proyectos/c1', { _v: 2, cambios: [] }), 404), { error: 'No encontrado', noExiste: true })
  assert.equal((await sql("SELECT version FROM proyectos WHERE id = 'c1'"))[0].version, 2)

  const coco = await entrar('coco@u.co')
  const seg = await ok(await coco('GET', '/seguimiento'))
  const s1 = seg.find((x) => x.id === 'c1'), s2 = seg.find((x) => x.id === 'c2')
  assert.deepEqual([s1.recursos_total, s1.recursos_listos, s1.recursos_aprobados], [4, 2, 1])
  assert.deepEqual([s2.recursos_total, s2.recursos_listos, s2.recursos_aprobados], [0, 0, 0])
})

test('las consultas que leen las columnas directamente devuelven lo mismo que antes', async () => {
  await ok(await (await entrar('admin@u.co'))('PUT', '/proyectos/ig', curso('ig')))
  const A = ids.Admin
  await recurso(A, 'ig', 'U1-T1-R1', { contenido: null, actividad: null })
  await recurso(A, 'ig', 'U1-T1-R2', { contenido: 'null', regenerando_partes: ['recurso', 'actividad'], estado_previo: 'ERROR', revision_pendiente: 3 })
  await recurso(A, 'ig', 'U1-T1-R3', { actividad: JSON.stringify({ plantilla: 'act-g-01-v1', contenido: { indicacion: 'Haga' } }), bibliografia: '{}', voz: JSON.stringify({ recurso: { url: 'u' } }),
    actividad_separada: false, entregable_estado: 'EN_PROCESO', enlace_entregable: 'https://drive.google.com/e', entregable_observaciones: 'o', entregable_formato_archivo: 'html', entregable_actualizado_en: new Date(Date.now() - 7200000),
    formato_archivo: 'h5p', aprobado_en: new Date(), consumo: '{"costo_estimado_usd":1.5}', enlace_recurso: 'https://drive.google.com/r' })
  await dueno.query(`INSERT INTO plantilla_subidas (nombre, html_crudo, html, subida_nombre, esquema, formacion, calificable, archivada_en, archivada_por, reemplazada_nombre, reemplazada_en)
    VALUES ('zz-v01', 'a /*FIN-CONTENIDO*/', 'a', 'Edi', '["a:texto"]', 'doctorado', true, now(), 'Admin', 'Dani', now()), ('zz-v02', 'b', 'b', 'Edi', NULL, NULL, NULL, NULL, NULL, NULL, NULL)`)
  for (const [nombre, params] of [['pipeLeerRecursos', [A, 'ig']], ['pipeVozResumen', [A, 'ig']], ['subidasListar', []]]) {
    const vieja = (await pool.query(antes[nombre], params)).rows
    const nueva = (await pool.query(Q[nombre], params)).rows
    assert.ok(vieja.length >= 2 || nombre === 'pipeVozResumen', nombre + ' tiene filas')
    assert.deepStrictEqual(nueva.map(({ cambiosSinAprobar, conActividad, actividadAsignada, ...f }) => f), vieja, nombre)
  }
  await dueno.query(`INSERT INTO plantilla_subidas (nombre, html_crudo, html, subida_nombre, esquema, formacion, calificable) VALUES ('zz-v03', 'c /*FIN-CONTENIDO*/', 'c', 'Edi', '["b:texto"]', 'doctorado', false)`)
  await dueno.query("INSERT INTO plantilla_categoria (plantilla, categoria) VALUES ('zz-v01', 'G-10'), ('zz-v02', 'G-10'), ('zz-v03', 'G-10')")
  const { SQL: imagenes } = await import('../src/plantillas/imagenes.js')
  const casos5 = [['asignElegibles', ['G-10']], ['subidasMasivas', [null, null]], ['subidasMasivas', ['recurso', 'G-10']], ['subidasParaEliminar', [null, false]], ['subidasParaEliminar', ['G-10', true]],
    ['esquemaReferencia', ['G-10', '', 'doctorado', false]], ['esquemaReferenciaFuera', ['G-10', ['zz-v02'], null, null]],
    ['imagenes_meta', []], ['imagenes_una', ['zz-v03']], ['imagenes_bloquear', ['zz-v03']], ['imagenes_bloquearVarias', [['zz-v01', 'zz-v02', 'zz-v03']]]]
  for (const [nombre, params] of casos5) {
    const ahora = nombre.startsWith('imagenes_') ? imagenes[nombre.slice(9)] : Q[nombre]
    assert.notEqual(ahora, antes[nombre], nombre + ' cambió de texto')
    const vieja = (await dueno.query(antes[nombre], params)).rows
    assert.ok(vieja.length, nombre + ' tiene filas')
    assert.deepStrictEqual((await dueno.query(ahora, params)).rows, vieja, nombre)
  }
  await dueno.query("DELETE FROM plantilla_categoria WHERE plantilla LIKE 'zz-%'")
  await dueno.query("DELETE FROM plantilla_subidas WHERE nombre LIKE 'zz-%'")

  // seguimiento: cursos a los que les falta cada parte del JSON
  const casos = {
    s1: { syllabusUrl: 'https://docs.google.com/document/d/s', guiones: [1, 2], recursos: [1], syllabus: { documentos: [{ aprobado: true }, { aprobado: false }] } },
    s2: { syllabus: undefined },
    s3: { guionesUnidad: {} },
    s4: { syllabusUrl: undefined, syllabus: null, guiones: null, guionesUnidad: { 1: {}, 2: { archivos: [] } } }
  }
  for (const [id, mas] of Object.entries(casos)) await ok(await (await entrar('admin@u.co'))('PUT', '/proyectos/' + id, curso(id, mas)))
  const porId = (filas) => filas.map(({ recursos_total, recursos_listos, recursos_aprobados, ...f }) => f).sort((a, b) => a.id.localeCompare(b.id))
  const viejas = porId((await dueno.query(antes.seguimientoListar)).rows)
  assert.ok(Object.keys(casos).every((id) => viejas.some((f) => f.id === id)))
  assert.equal(viejas.find((f) => f.id === 's1').unidades_aprobadas, 1)
  assert.deepStrictEqual(porId((await dueno.query(Q.seguimientoListar)).rows), viejas, 'seguimientoListar')
  await dueno.query("DELETE FROM proyectos WHERE id IN ('s1', 's2', 's3', 's4')")
})

test('volver a publicar deja por fuera lo editado sin aprobar', async () => {
  const admin = await entrar('admin@u.co'), A = ids.Admin
  await ok(await admin('PUT', '/proyectos/rp', curso('rp')))
  const hace = (min) => new Date(Date.now() - min * 60000)
  const publicado = { enlace_recurso: 'https://drive.google.com/file/d/x', aprobado_en: hace(30) }
  await recurso(A, 'rp', 'U1-T1-R1', { ...publicado, contenido_editado_en: hace(40) }) // editado antes de aprobar: se publica
  await recurso(A, 'rp', 'U1-T1-R2', { ...publicado, contenido_editado_en: hace(10) })
  await recurso(A, 'rp', 'U1-T1-R3', { ...publicado, aprobado_en: null, bibliografia_editado_en: hace(10), bibliografia: '{}' })
  await recurso(A, 'rp', 'U1-T1-R4', { ...publicado, imagen_editada_en: hace(5) })
  await recurso(A, 'rp', 'U1-T1-R5', { ...publicado, actividad_editado_en: hace(10), actividad: '{"contenido":{}}' })
  await recurso(A, 'rp', 'U1-T1-R6', { ...publicado, aprobado_en: null }) // publicado antes de que existiera «aprobar»: nada editado
  await recurso(A, 'rp', 'U1-T1-R7', { ...publicado, actividad: '{"contenido":{}}', entregable_actualizado_en: hace(20) }) // la actividad cambió (al insertarla) después de aprobar
  const lista = await ok(await admin('GET', '/proyectos/rp/pipeline'))
  const marcados = lista.recursos.filter((x) => x.cambiosSinAprobar).map((x) => x.codigo).sort()
  assert.deepEqual(marcados, ['U1-T1-R2', 'U1-T1-R3', 'U1-T1-R4', 'U1-T1-R5', 'U1-T1-R7'])
  ordenes.length = 0
  const r = await ok(await admin('POST', '/proyectos/rp/pipeline/republicar', {}), 202)
  assert.equal(r.enviados, 2)
  assert.deepEqual(r.sinAprobar.sort(), marcados)
  for (let i = 0; i < 100 && ordenes.length < 1; i++) await dormir(100)
  // R6 espera su turno: si se edita mientras tanto, ya no se envía
  await dueno.query("UPDATE pipeline_recursos SET contenido_editado_en = now() WHERE proyecto_id = 'rp' AND id = 'U1-T1-R6'")
  await dormir(5500)
  assert.deepEqual(ordenes.map((o) => o.id), ['U1-T1-R1'])
  assert.equal((await sql("SELECT aprobado_en FROM pipeline_recursos WHERE proyecto_id = 'rp' AND id = 'U1-T1-R6'"))[0].aprobado_en, null)
})

test('si la orden no sale, el recurso conserva la aprobación que tenía', async () => {
  const admin = await entrar('admin@u.co'), A = ids.Admin
  await ok(await admin('PUT', '/proyectos/rv', curso('rv')))
  const hace = (min) => new Date(Date.now() - min * 60000)
  await recurso(A, 'rv', 'U1-T1-R1', { enlace_recurso: 'https://drive.google.com/file/d/x', aprobado_en: hace(30), contenido_editado_en: hace(1440) })
  await recurso(A, 'rv', 'U1-T1-R2', { estado: 'POR_REVISAR' })
  const aprobado = async (id) => (await sql("SELECT aprobado_en::text a FROM pipeline_recursos WHERE proyecto_id = 'rv' AND id = $1", [id]))[0].a
  await dueno.query("UPDATE pipeline_recursos SET aprobado_en = aprobado_en + interval '123 microseconds' WHERE proyecto_id = 'rv' AND id = 'U1-T1-R1'")
  const fecha = await aprobado('U1-T1-R1')
  const aprobar = (id) => admin('POST', '/proyectos/rv/pipeline/recursos/' + id + '/aprobar', {})

  estadoN8n = 500
  await ok(await aprobar('U1-T1-R1'), 502)
  assert.equal(await aprobado('U1-T1-R1'), fecha, 'la fecha exacta')
  await ok(await aprobar('U1-T1-R2'), 502)
  assert.equal(await aprobado('U1-T1-R2'), null, 'una primera aprobación vuelve a quedar sin fecha')
  estadoN8n = 202

  // algo lanza antes de que salga la orden
  await dueno.query('REVOKE INSERT, UPDATE ON pipeline_origen FROM ova_app')
  await ok(await aprobar('U1-T1-R1'), 500)
  await dueno.query('GRANT INSERT, UPDATE ON pipeline_origen TO ova_app')
  assert.equal(await aprobado('U1-T1-R1'), fecha)

  ordenes.length = 0
  const r = await ok(await admin('POST', '/proyectos/rv/pipeline/republicar', {}), 202)
  assert.equal(r.enviados, 1); assert.deepEqual(r.sinAprobar, [])
  for (let i = 0; i < 100 && !ordenes.length; i++) await dormir(100)
  assert.deepEqual(ordenes.map((o) => o.id), ['U1-T1-R1'])
})

test('volver a publicar no envía lo que cambió de estado o recibió una corrección mientras esperaba', async () => {
  const admin = await entrar('admin@u.co'), A = ids.Admin
  await ok(await admin('PUT', '/proyectos/cq', curso('cq')))
  for (const id of ['U1-T1-R1', 'U1-T1-R2', 'U1-T1-R3']) await recurso(A, 'cq', id, { enlace_recurso: 'https://drive.google.com/file/d/x' })
  ordenes.length = 0
  assert.equal((await ok(await admin('POST', '/proyectos/cq/pipeline/republicar', {}), 202)).enviados, 3)
  await dueno.query("UPDATE pipeline_recursos SET estado = 'POR_REVISAR' WHERE proyecto_id = 'cq' AND id = 'U1-T1-R2'")
  await dueno.query("INSERT INTO correcciones (propietario_id, proyecto_id, recurso_id, codigo) VALUES ($1, 'cq', 'U1-T1-R3', 'U1-T1-R3')", [A])
  await dormir(10000)
  assert.deepEqual(ordenes.map((o) => o.id), ['U1-T1-R1'])
  assert.deepEqual((await sql("SELECT id FROM pipeline_recursos WHERE proyecto_id = 'cq' AND aprobado_en IS NOT NULL")).map((x) => x.id), ['U1-T1-R1'])
})

test('las respuestas JSON grandes van comprimidas y el 304 sigue funcionando', async () => {
  const ana = await entrar('ana@u.co')
  const crudo = (ruta, mas = {}, metodo = 'GET') => new Promise((listo, mal) => {
    http.request(base + '/api' + ruta, { method: metodo, headers: { cookie: ana.cookie, 'x-ova': '1', ...mas } }, (res) => { const t = []; res.on('data', (d) => t.push(d)); res.on('end', () => listo({ estado: res.statusCode, h: res.headers, cuerpo: Buffer.concat(t) })) }).on('error', mal).end()
  })
  const sin = await crudo('/proyectos')
  assert.equal(sin.h['content-encoding'], undefined); assert.equal(sin.h.vary, 'Accept-Encoding')
  const con = await crudo('/proyectos', { 'accept-encoding': 'gzip' })
  assert.equal(con.h['content-encoding'], 'gzip')
  assert.equal(Number(con.h['content-length']), con.cuerpo.length)
  assert.deepEqual(zlib.gunzipSync(con.cuerpo), sin.cuerpo)
  assert.ok(con.cuerpo.length * 5 < sin.cuerpo.length, con.cuerpo.length + ' de ' + sin.cuerpo.length)
  const igual = await crudo('/proyectos', { 'accept-encoding': 'gzip', 'if-none-match': con.h.etag })
  assert.equal(igual.estado, 304); assert.equal(igual.cuerpo.length, 0)
  assert.equal((await crudo('/proyectos', { 'accept-encoding': 'gzip' }, 'HEAD')).h['content-encoding'], undefined)
  assert.equal((await crudo('/auth/yo', { 'accept-encoding': 'gzip' })).h['content-encoding'], undefined, 'lo pequeño no se comprime')
})

test('videos: uno que ya está listo solo se repite si se pide', async () => {
  const admin = await entrar('admin@u.co'), A = ids.Admin
  await dueno.query("INSERT INTO configuracion (clave, valor) VALUES ('videos.activo', '1') ON CONFLICT (clave) DO UPDATE SET valor = '1'")
  await ok(await admin('PUT', '/proyectos/vd', curso('vd')))
  for (const id of ['U1-T1-R1', 'U1-T1-R2']) await recurso(A, 'vd', id, { generador: 'Video', formato: 'Video', enlace_guion: 'https://docs.google.com/document/d/g' })
  await dueno.query("INSERT INTO videos_trabajos (propietario_id, proyecto_id, recurso_id, estado) VALUES ($1, 'vd', 'U1-T1-R1', 'subido'), ($1, 'vd', 'U1-T1-R2', 'error')", [A])
  const r = await ok(await admin('POST', '/videos/proyectos/vd/generar', { recursos: ['U1-T1-R1', 'U1-T1-R2'] }), 202)
  assert.deepEqual(r.pedidos, [{ recursoId: 'U1-T1-R1', ok: false, error: 'Este video ya está listo.', yaListo: true }, { recursoId: 'U1-T1-R2', ok: true }])
  const s = await ok(await admin('POST', '/videos/proyectos/vd/generar', { recursos: ['U1-T1-R1'], repetir: true }), 202)
  assert.deepEqual(s.pedidos, [{ recursoId: 'U1-T1-R1', ok: true }])
  await dormir(500)
})

const HTML = (datos) => '<!doctype html><html lang="es"><head><meta charset="utf-8"><!-- Formación: tecnologico --><title>{{TITULO}}</title><style>/*CSS*/</style></head><body><div id="app"></div><script>const D=/*CONTENIDO*/' + JSON.stringify(datos) + '/*FIN-CONTENIDO*/;</script></body></html>'
const V = (n) => HTML({ titulo: 'T' + n, datos: [{ texto: 'a' }] })

test('plantillas: conflicto, versiones, aprobación, uso y taller', async () => {
  const dani = await entrar('dani@u.co'), edi = await entrar('edi@u.co'), admin = await entrar('admin@u.co')
  const nueva = async (u) => (await ok(await u('POST', '/plantillas/subidas', { html: V(0), categoria: 'G-10' }), 201)).nombre
  const p1 = await nueva(edi), p2 = await nueva(edi)
  const info = async (n) => (await ok(await admin('GET', '/plantillas/categorias'))).subidas[n]
  const estado = async (n) => (await (await fetch(base + '/plantillas-html/plantillas.json')).json()).plantillas.find((x) => x.nombre === n).estado
  const aprobar = async (n) => ok(await dani('POST', '/plantillas/revisiones', { plantilla: 'pub-' + n, estado: 'aprobada', observacion: '', confirmadoCambio: true }), 201)
  const asignables = async (n) => {
    const { elegibles } = await import('../src/pipeline/asignaciones.js')
    return elegibles((await pool.query(Q.asignElegibles, ['G-10'])).rows, 'tecnologico', ['tecnologico'], true, false).lista.map((v) => v.nombre).includes(n)
  }
  const vista = (await info(p1)).actualizado
  await aprobar(p1)
  assert.equal(await asignables(p1), true)

  await dormir(20)
  assert.deepEqual(await ok(await edi('PUT', '/plantillas/subidas/' + p1, { html: V(1), vista })), { ok: true, porRevisar: true, avisos: [], uso: { cursos: 0, recursos: 0 } })
  assert.equal(await estado(p1), 'en_revision'); assert.equal(await asignables(p1), false, 'deja de asignarse')
  const historial = await ok(await admin('GET', '/plantillas/revisiones'))
  assert.ok(historial.some((h) => h.plantilla === 'pub-' + p1 && h.estado === 'corregida' && h.observacion === 'Se reemplazó el archivo: hay que revisarlo de nuevo.'))

  // otra persona con la pantalla vieja
  const c = await ok(await admin('PUT', '/plantillas/subidas/' + p1, { html: V(2), vista }), 409)
  assert.equal(c.conflicto, true); assert.equal(c.por, 'Edi'); assert.ok(c.en && c.error)
  await aprobar(p1)
  await ok(await edi('PUT', '/plantillas/subidas/' + p1, { html: V(2), mantenerAprobada: true }), 403)
  assert.deepEqual(await ok(await admin('PUT', '/plantillas/subidas/' + p1, { html: V(2), vista, forzar: true, mantenerAprobada: true })), { ok: true, porRevisar: false, avisos: [], uso: { cursos: 0, recursos: 0 } })
  assert.equal(await estado(p1), 'aprobada')

  // versiones
  let v = await ok(await edi('GET', '/plantillas/subidas/' + p1 + '/versiones'))
  assert.deepEqual(v.map((x) => x.por), ['Admin', 'Edi'])
  assert.ok(v.every((x) => Number.isInteger(x.id) && x.en))
  assert.deepEqual(await ok(await admin('POST', `/plantillas/subidas/${p1}/versiones/${v[1].id}/restaurar`, {})), { ok: true, porRevisar: true })
  const crudo = async (n) => (await sql('SELECT html_crudo FROM plantilla_subidas WHERE nombre = $1', [n]))[0].html_crudo
  assert.equal(await crudo(p1), V(0)); assert.equal(await estado(p1), 'en_revision')
  await ok(await admin('POST', `/plantillas/subidas/${p2}/versiones/${v[0].id}/restaurar`, {}), 404)
  for (let i = 0; i < 12; i++) await ok(await edi('PUT', '/plantillas/subidas/' + p1, { html: V(10 + i) }))
  v = await ok(await edi('GET', '/plantillas/subidas/' + p1 + '/versiones'))
  assert.equal(v.length, 10, 'quedan las 10 últimas')

  // en masa: todo o nada
  const antesP2 = await crudo(p2)
  const m = await ok(await admin('POST', '/plantillas/subidas/reemplazo-masivo', { archivos: [{ nombre: p1, html: V(30), vista }, { nombre: p2, html: V(30), vista: (await info(p2)).actualizado }] }), 409)
  assert.equal(m.conflicto, true); assert.deepEqual(m.conflictos.map((x) => x.nombre), [p1]); assert.ok(m.error.includes(p1) && m.por === 'Edi')
  assert.equal(await crudo(p2), antesP2)
  await aprobar(p1); await aprobar(p2)
  const hecho = await ok(await admin('POST', '/plantillas/subidas/reemplazo-masivo', { archivos: [{ nombre: p1, html: V(31), vista }, { nombre: p2, html: V(31) }], forzar: true }))
  assert.deepEqual(hecho.porRevisar.sort(), [p1, p2].sort())
  assert.equal(await estado(p2), 'en_revision')
  assert.equal((await ok(await admin('GET', '/plantillas/subidas/' + p2 + '/versiones'))).length, 1)
  await aprobar(p2)
  assert.deepEqual((await ok(await admin('POST', '/plantillas/subidas/reemplazo-masivo', { archivos: [{ nombre: p2, html: V(32) }], mantenerAprobadas: true }))).porRevisar, [])
  assert.equal(await estado(p2), 'aprobada')

  // uso
  await dueno.query("INSERT INTO asignacion_variantes (propietario_id, proyecto_id, codigo, categoria, formacion, plantilla, estado) VALUES ($1, 'c1', 'U1-T1-R1', 'G-10', 'tecnologico', $2, 'asignada'), ($1, 'c2', 'U1-T1-R9', 'G-10', 'tecnologico', $2, 'asignada')", [ids.Ana, p2])
  await dueno.query("UPDATE pipeline_recursos SET plantilla = $1 WHERE proyecto_id = 'c1' AND id IN ('U1-T1-R1', 'U1-T1-R2')", [p2])
  assert.deepEqual(await ok(await edi('GET', '/plantillas/subidas/' + p2 + '/uso')), { cursos: 2, recursos: 3 })

  // también cuenta la actividad y la bibliografía, sin repetir el recurso
  await dueno.query("INSERT INTO asignacion_variantes (propietario_id, proyecto_id, codigo, categoria, formacion, plantilla, estado, repetida) VALUES ($1, 'c1', 'U1-T1-A3', 'G-10', 'tecnologico', $2, 'asignada', true)", [ids.Ana, p2])
  await dueno.query("UPDATE pipeline_recursos SET actividad = jsonb_build_object('plantilla', $1::text) WHERE proyecto_id = 'c1' AND id IN ('U1-T1-R1', 'U1-T1-R3')", [p2])
  await dueno.query("UPDATE pipeline_recursos SET bibliografia = jsonb_build_object('plantilla', $1::text) WHERE proyecto_id = 'c1' AND id = 'U1-T1-R4'", [p2])
  assert.deepEqual(await ok(await edi('GET', '/plantillas/subidas/' + p2 + '/uso')), { cursos: 2, recursos: 5 })

  // taller: el borrador quedó viejo porque otra persona reemplazó la plantilla
  const b = await ok(await admin('POST', '/taller-plantillas', { nombre: 'b', base: p2 }), 201)
  await dueno.query(`UPDATE plantilla_borradores SET historial = '[{"rol":"claude","texto":"x","aplicado":1}]' WHERE id = $1`, [b.id])
  await dormir(20)
  await ok(await edi('PUT', '/plantillas/subidas/' + p2, { html: V(40) }))
  const t = await ok(await admin('POST', `/taller-plantillas/${b.id}/aplicar`, {}), 409)
  assert.equal(t.conflicto, true); assert.equal(t.por, 'Edi')
  await ok(await admin('POST', `/taller-plantillas/${b.id}/aplicar`, { forzar: true }))
  await ok(await admin('POST', `/taller-plantillas/${b.id}/aplicar`, {})) // su propia aplicación no es conflicto

  // al mover, las versiones se van con la plantilla; otra que reciba el nombre no las hereda
  const cuantas = (await ok(await admin('GET', '/plantillas/subidas/' + p2 + '/versiones'))).length
  const movida = (await ok(await admin('POST', `/plantillas/subidas/${p2}/mover`, { categoria: 'G-11' }))).nombre
  assert.equal((await ok(await admin('GET', `/plantillas/subidas/${movida}/versiones`))).length, cuantas)
  assert.equal((await ok(await admin('GET', `/plantillas/subidas/${p2}/versiones`))).length, 0)

  // mover mientras otra persona reemplaza: espera, y la versión que ese reemplazo guardó se va con la plantilla
  const otro = new pg.Client({ connectionString: `postgres://postgres:duenio@localhost:${PUERTO_PG}/ova` })
  await otro.connect()
  await otro.query('BEGIN')
  await otro.query('SELECT 1 FROM plantilla_subidas WHERE nombre = $1 FOR UPDATE', [movida])
  const moviendo = admin('POST', `/plantillas/subidas/${movida}/mover`, { categoria: 'G-10' })
  await dormir(1500)
  await otro.query(Q.versionGuardar, [movida, V(50), ids.Edi, 'Edi', null])
  await otro.query('COMMIT'); await otro.end()
  const final = (await ok(await moviendo)).nombre
  assert.equal((await sql('SELECT count(*)::int n FROM plantilla_versiones WHERE nombre = $1', [movida]))[0].n, 0)
  assert.equal((await ok(await admin('GET', `/plantillas/subidas/${final}/versiones`))).length, Math.min(cuantas + 1, 11))
})

test('uso total de un grupo de plantillas: coincide con la suma hecha a mano', async () => {
  const admin = await entrar('admin@u.co'), edi = await entrar('edi@u.co'), A = ids.Admin
  const nueva = async () => (await ok(await edi('POST', '/plantillas/subidas', { html: V(0), categoria: 'G-12' }), 201)).nombre
  const t1 = await nueva(), t2 = await nueva(), t3 = await nueva()
  await dueno.query('UPDATE plantilla_subidas SET archivada_en = now() WHERE nombre = $1', [t3])
  for (const c of ['g1', 'g2']) await ok(await admin('PUT', '/proyectos/' + c, curso(c)))
  await recurso(A, 'g1', 'U1-T1-R1', { plantilla: t1, bibliografia: JSON.stringify({ plantilla: t2 }) })
  await recurso(A, 'g1', 'U1-T1-R2', { plantilla: 'otra', actividad: JSON.stringify({ plantilla: t1 }), bibliografia: JSON.stringify({ plantilla: t2 }) })
  await recurso(A, 'g2', 'U1-T1-R1', { plantilla: t2 })
  for (const [codigo, p] of [['U1-T1-R1', t1], ['U1-T1-A2', t1]]) await dueno.query("INSERT INTO asignacion_variantes (propietario_id, proyecto_id, codigo, categoria, formacion, plantilla, estado, repetida) VALUES ($1, 'g1', $2, 'G-12', 'tecnologico', $3, 'asignada', true)", [A, codigo, p])
  // a mano: g1 R1 y R2, g2 R1
  const pedir = async (q) => ok(await admin('GET', '/plantillas/subidas-uso' + q))
  assert.deepEqual(await pedir('?categoria=G-12'), { plantillas: 3, enUso: 2, cursos: 2, recursos: 3 })
  assert.deepEqual(await pedir('?categoria=G-12&solo=activas'), { plantillas: 2, enUso: 2, cursos: 2, recursos: 3 })
  assert.deepEqual(await pedir('?categoria=G-12&solo=archivadas'), { plantillas: 1, enUso: 0, cursos: 0, recursos: 0 })
  assert.ok((await pedir('')).plantillas >= 3)
  await ok(await admin('GET', '/plantillas/subidas-uso?solo=otra'), 400)
  await ok(await edi('GET', '/plantillas/subidas-uso'), 403)
})

test('rúbrica y guía quedan guardadas, cada persona ve solo las suyas', async () => {
  const ana = await entrar('ana@u.co'), beto = await entrar('beto@u.co')
  const otro = (cookie) => (metodo, ruta, cuerpo, mas = {}) => fetch(base2 + ruta, { method: metodo, headers: { cookie, 'content-type': 'application/json' }, body: cuerpo ? JSON.stringify(cuerpo) : undefined, ...mas })
  const a2 = otro(ana.cookie)
  assert.deepEqual(await ok(await a2('GET', '/rubricas/mias')), { enCurso: null })
  const doc = 'https://docs.google.com/document/d/' + 'a'.repeat(30)
  await ok(await a2('POST', '/rubricas', { unidades: [doc], carpeta_url: CARPETA }), 202)
  for (let i = 0; i < 50 && !(await ok(await ana('GET', '/resultados?tipo=rubrica'))).length; i++) await dormir(50)
  const [r] = await ok(await ana('GET', '/resultados?tipo=rubrica'))
  assert.equal(r.titulo, 'Rúbrica de 1 unidad'); assert.ok(r.creadoEn)
  assert.deepEqual(r.datos, { url: 'https://drive.google.com/x', unidades: [doc], carpeta: CARPETA, log: ['revisar la unidad 2'], avisos: 1 })

  // la guía se guarda aunque la persona cierre la página
  const coco = await entrar('coco@u.co'), c2 = otro(coco.cookie)
  let seguir
  const corte = new AbortController()
  const pidio = new Promise((pedido) => { alGenerarGuia = () => new Promise((s) => { seguir = s; pedido() }) })
  const peticion = c2('POST', '/guia/generar', { syllabus: doc, urls: [doc] }, { signal: corte.signal }).catch(() => null)
  await Promise.race([pidio, peticion.then(async (r) => assert.fail('la guía respondió antes de generar: ' + (r && r.status + ' ' + await r.text())))])
  assert.ok((await ok(await c2('GET', '/rubricas/mias'))).enCurso === null)
  corte.abort(); await peticion; seguir(); alGenerarGuia = null
  for (let i = 0; i < 50 && !(await ok(await coco('GET', '/resultados?tipo=guia'))).length; i++) await dormir(50)
  const [g] = await ok(await coco('GET', '/resultados?tipo=guia'))
  assert.equal(g.titulo, 'Administración'); assert.equal(g.datos.html, undefined); assert.ok(g.datos.datos)
  assert.match((await ok(await coco('GET', '/resultados/' + g.id))).datos.html, /<html/)

  assert.deepEqual(await ok(await beto('GET', '/resultados?tipo=guia')), [])
  await ok(await beto('GET', '/resultados/' + g.id), 404)
  await ok(await beto('DELETE', '/resultados/' + g.id), 404)
  await ok(await coco('GET', '/resultados?tipo=otro'), 400)
  await ok(await coco('DELETE', '/resultados/' + g.id))
  await ok(await coco('GET', '/resultados/' + g.id), 404)

  const { guardarResultado } = await import('../src/resultados/guardar.js')
  for (let i = 0; i < 33; i++) await guardarResultado(ids.Beto, 'rubrica', 'r' + i, {})
  assert.equal((await sql("SELECT count(*)::int n FROM resultados WHERE propietario_id = $1", [ids.Beto]))[0].n, 30)
  await dueno.query('ALTER TABLE resultados RENAME TO resultados_no')
  await guardarResultado(ids.Beto, 'rubrica', 'sin tabla', {}) // no lanza
  assert.deepEqual(await ok(await ana('GET', '/resultados?tipo=rubrica')), [])
  await dueno.query('ALTER TABLE resultados_no RENAME TO resultados')
})

test('asignación rápida de todos: dice el curso y los diseñadores; los mensajes van de usted', async () => {
  const admin = await entrar('admin@u.co'), ana = await entrar('ana@u.co')
  await ok(await ana('PUT', '/proyectos/dz', curso('dz')))
  await dueno.query("INSERT INTO curso_diseno (propietario_id, proyecto_id, estado, enviado_por) VALUES ($1, 'dz', 'en_diseno', $1)", [ids.Ana])
  const r = await ok(await admin('POST', '/diseno/asignar-rapido-todos', {}))
  assert.equal(r.hechos.length, 1)
  assert.equal(r.hechos[0].curso, 'Curso dz')
  assert.equal(r.hechos[0].disenadores.length, 1)
  assert.equal(r.hechos[0].disenadores[0], r.hechos[0].disenador)
  assert.equal((await ok(await ana('GET', '/usuarios'), 403)).error, 'No tiene permiso para esto')
  assert.equal((await ok(await fetch(base + '/api/auth/yo', { headers: { 'x-ova': '1' } }), 401)).error, 'Inicie sesión')
})
