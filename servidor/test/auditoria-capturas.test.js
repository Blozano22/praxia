// Correcciones sobre capturas (sql/074): el auditor marca, se guarda solo y las manda todas juntas; el diseñador corrige y las devuelve.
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
const PUERTO_PG = 56473
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ova-pg-audc-'))
const servidorPg = new EmbeddedPostgres({ databaseDir: dir, user: 'postgres', password: 'duenio', port: PUERTO_PG, persistent: false })
const CLAVE = 'ClaveSegura123'
let servidor, base, pool, dueno, n8n, codigoN8n = 200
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
  await dueno.query(fs.readFileSync(path.join(sql, '074_capturas_de_auditoria.sql'), 'utf8')) // idempotente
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
const rec = async (id, nivel = 1) => (await espera(pide[nivel === 2 ? 'gala' : 'aura']('GET', raiz(nivel)), 200)).unidades.flatMap((u) => u.recursos).find((r) => r.id === id).auditoria
const aprobar = (id, nivel, huella) => pide[nivel === 2 ? 'gala' : 'aura']('POST', raiz(nivel) + '/recursos/' + id + '/aprobar', { huella })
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

const JPG = 'data:image/jpeg;base64,' + Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]).toString('base64'), R1 = '/recursos/U1-T1-R1'
const delDis = (r, resto = '') => A + '/proyectos/c1/recursos/' + r + '/capturas' + resto + '?propietario=' + ids.ana + '&nivel=1'
const com = (id, n, x = {}) => ({ id, n, x: 5, y: 6, texto: 'Cambio ' + n, estado: 'nuevo', en: 1, hilo: [], ...x })
const cap = (id, img, parte, comentarios, x = {}) => ({ id, img, w: 100, h: 50, parte, en: 1, formas: [{ id: 'f1', tipo: 'rect', color: '#e11d48', g: 5, x: 1, y: 1, w: 9, h: 9 }], comentarios, ...x })
const ver = async (q, ruta) => espera(pide[q]('GET', ruta), 200)
const AU = () => raiz(1) + R1 + '/capturas'
let img

test('solo el auditor del curso sube y guarda; se rechaza lo que no es una captura', async () => {
  assert.deepEqual(await ver('aura', AU()), { version: 0, capturas: [] })
  for (const n of ['otro', 'ana', 'dina', 'coco', 'gala']) { await espera(pide[n]('GET', AU()), 403); await espera(pide[n]('POST', AU() + '/imagenes', { src: JPG }), 403); await espera(pide[n]('PUT', AU(), { version: 0, capturas: [] }), 403) }
  await espera(pide.aura('POST', AU() + '/imagenes', { src: 'data:image/jpeg;base64,' + Buffer.from('<html>').toString('base64') }), 400)
  await espera(pide.aura('POST', AU() + '/imagenes', { src: 'data:image/svg+xml;base64,AAAA' }), 400)
  img = (await espera(pide.aura('POST', AU() + '/imagenes', { src: JPG }), 200)).id
  for (const x of [{ formas: [{ id: 'f', tipo: 'rect', color: '#e11d48' }] }, { formas: [{ id: 'f', tipo: 'linea', color: 'url(x)', x1: 0, y1: 0, x2: 1, y2: 1 }] }, { img: 'x' }, { parte: 'otra' }]) await espera(pide.aura('PUT', AU(), { version: 0, capturas: [cap('c1', img, 'recurso', [], x)] }), 400)
  await espera(pide.aura('PUT', AU(), { version: 0, capturas: [cap('c1', crypto.randomUUID(), 'recurso', [])] }), 400) // una imagen que no es de aquí
  assert.equal((await espera(pide.aura('PUT', AU(), { version: 0, capturas: [cap('c1', img, 'recurso', [com('n1', 1, { estado: 'pendiente' })]), cap('c2', img, 'actividad', [com('n2', 2)])] }), 200)).version, 1)
  const g = await ver('aura', AU())
  assert.deepEqual([g.version, g.capturas[0].comentarios[0].estado, g.capturas[0].comentarios[0].autor, g.capturas[0].formas[0].w], [1, 'nuevo', 'Auditor', 9]) // nadie se salta el envío
})

test('lo que no se ha enviado no le llega al diseñador, ni la imagen', async () => {
  assert.equal((await rec('U1-T1-R1')).sinEnviar, 2) // al auditor sí se le recuerda
  assert.deepEqual((await ver('dina', delDis('U1-T1-R1'))).capturas, [])
  await espera(pide.dina('GET', delDis('U1-T1-R1', '/imagenes/' + img)), 404)
  await espera(pide.dina('PUT', delDis('U1-T1-R1'), { comentarios: [] }), 409)
  assert.equal((await pide.aura('GET', AU() + '/imagenes/' + img)).estado, 200)
  await espera(pide.otro('GET', AU() + '/imagenes/' + img), 403)
})

test('si otra persona cambió antes, no se pisa: responde con lo que hay', async () => {
  const r = await espera(pide.dario('PUT', AU(), { version: 0, capturas: [] }), 409)
  assert.deepEqual([r.version, r.capturas.length], [1, 2])
})

test('se envían juntas: una corrección por parte, un solo aviso, y el auditor ya no las cambia', async () => {
  await espera(pide.aura('POST', AU() + '/enviar', { version: 0 }), 409)
  await espera(pide.aura('POST', AU() + '/enviar', { version: 1 }), 200)
  const a = await rec('U1-T1-R1')
  assert.deepEqual([a.estado, a.partes.recurso, a.partes.actividad, a.mensajes.length, a.ronda.length], ['correccion', 'correccion', 'correccion', 2, 2])
  assert.equal(a.sinEnviar, 0)
  assert.match(a.mensajes.find((m) => m.parte === 'actividad').texto, /2\. Cambio 2/)
  const avisos = (await pide.dina('GET', '/notificaciones')).datos.lista.filter((n) => n.tipo === 'correccion')
  assert.equal(avisos.length, 1)
  const g = await ver('aura', AU())
  await espera(pide.aura('PUT', AU(), { version: g.version, capturas: g.capturas }), 409)
  await espera(pide.aura('POST', AU() + '/enviar', { version: g.version }), 409)
  assert.equal((await rec('U1-T1-R1')).mensajes.length, 2)
})

test('el diseñador marca y responde, y no puede cambiar nada más', async () => {
  const d = await ver('dina', delDis('U1-T1-R1'))
  assert.equal(d.capturas.length, 2)
  assert.equal((await pide.dina('GET', delDis('U1-T1-R1', '/imagenes/' + img))).estado, 200)
  await espera(pide.dina('PUT', delDis('U1-T1-R1'), { comentarios: [{ id: 'n1', estado: 'hecho', hilo: [{ id: 'h1', texto: 'Listo' }] }, { id: 'n2', estado: 'cerrado', hilo: [] }] }), 200)
  const c = (await ver('aura', AU())).capturas.flatMap((x) => x.comentarios)
  assert.deepEqual(c.map((x) => [x.estado, x.texto, x.hilo.length]), [['hecho', 'Cambio 1', 1], ['pendiente', 'Cambio 2', 0]])
  assert.equal(c[0].hilo[0].autor, 'Diseñador')
  await espera(pide.dina('PUT', delDis('U1-T1-R1'), { comentarios: [{ id: 'n2', estado: 'hecho', hilo: [] }] }), 200)
  await espera(pide.dina('POST', A + '/proyectos/c1/recursos/U1-T1-R1/corregida?propietario=' + ids.ana, { mensaje: 'Hecho' }), 200)
  await espera(pide.dina('PUT', delDis('U1-T1-R1'), { comentarios: [] }), 409) // ya las tiene el auditor
})

test('el auditor revisa: lo enviado no se borra ni se reescribe, y lo que devuelve sale en otra vuelta', async () => {
  const g = await ver('aura', AU())
  assert.match((await espera(pide.aura('PUT', AU(), { version: g.version, capturas: [g.capturas[0]] }), 409)).error, /no se puede eliminar/)
  const l = g.capturas.map((c) => ({ ...c, comentarios: c.comentarios.map((x) => (x.id === 'n1' ? { ...x, texto: 'OTRO', estado: 'cerrado' } : { ...x, estado: 'reabierto', hilo: [...x.hilo, { id: 'h2', texto: 'Falta la coma' }] })) }))
  const v = (await espera(pide.aura('PUT', AU(), { version: g.version, capturas: l }), 200)).version
  assert.equal((await ver('aura', AU())).capturas[0].comentarios[0].texto, 'Cambio 1')
  assert.deepEqual((await ver('dina', delDis('U1-T1-R1'))).capturas[1].comentarios.map((x) => [x.estado, x.hilo.length]), [['hecho', 0]]) // aún no enviado
  await espera(pide.aura('POST', AU() + '/enviar', { version: v }), 200)
  const a = await rec('U1-T1-R1')
  assert.deepEqual(a.ronda.map((i) => a.mensajes.find((m) => m.id === i)).map((m) => [m.parte, /2\. Falta la coma/.test(m.texto)]), [['actividad', true]])
})

test('al aprobar una parte se cierra lo pedido de ella; sin la migración se aprueba igual', async () => {
  await espera(pide.aura('POST', raiz(1) + R1 + '/aprobar', { huella: (await rec('U1-T1-R1')).huella, parte: 'actividad' }), 200)
  assert.deepEqual((await ver('aura', AU())).capturas.flatMap((x) => x.comentarios).map((x) => x.estado), ['cerrado', 'cerrado'])
  await espera(aprobar('U1-T1-R1', 1, (await rec('U1-T1-R1')).huella), 200)
  await dueno.query('ALTER TABLE auditoria_capturas RENAME TO guardada_capturas')
  await espera(pide.aura('GET', AU()), 503)
  await dueno.query('ALTER TABLE guardada_capturas RENAME TO auditoria_capturas')
})

test('una captura de una parte que el recurso no tiene no se envía ni queda como enviada', async () => {
  const b = raiz(1) + '/recursos/U1-T1-R2/capturas', i = (await espera(pide.aura('POST', b + '/imagenes', { src: JPG }), 200)).id
  const v = (await espera(pide.aura('PUT', b, { version: 0, capturas: [cap('c1', i, 'bibliografia', [com('n1', 1)])] }), 200)).version
  await espera(pide.aura('POST', b + '/enviar', { version: v }), 400)
  assert.deepEqual([(await ver('aura', b)).capturas[0].comentarios[0].estado, (await rec('U1-T1-R2')).estado], ['nuevo', 'sin_revisar'])
  await espera(aprobar('U1-T1-R2', 1, (await rec('U1-T1-R2')).huella), 200)
})

test('al pasar a calidad, cada auditor tiene las suyas y el pedagógico solo consulta', async () => {
  await espera(pide.gala('GET', raiz(2) + R1 + '/capturas'), 403)
  await espera(pide.aura('POST', raiz(1) + '/unidades/1/enviar', { temas: [1] }), 200)
  await espera(pide.gala('GET', raiz(2) + R1 + '/capturas'), 403) // aún no se lo asigna
  await espera(pide.gala('POST', A + '/general/asignar', { propietarioId: ids.ana, proyectoId: 'c1', agregar: [ids.gala] }), 200)
  assert.deepEqual(await ver('gala', raiz(2) + R1 + '/capturas'), { version: 0, capturas: [] })
  await espera(pide.gala('GET', raiz(2) + R1 + '/capturas/imagenes/' + img), 404)
  const g = await ver('aura', AU())
  assert.equal(g.capturas.length, 2)
  await espera(pide.aura('PUT', AU(), { version: g.version, capturas: g.capturas }), 409)
})
