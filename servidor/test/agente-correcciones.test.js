// Las correcciones del auditor para el Claude del diseñador (src/agente/correcciones.js): quién las recibe, qué traen y que nunca sale lo que no se ha enviado.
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
const PUERTO_PG = 59491
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ova-pg-corr-'))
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

const JPG = 'data:image/jpeg;base64,' + Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]).toString('base64')
const com = (id, n, x = {}) => ({ id, n, x: 5, y: 60, texto: 'Cambio ' + n, estado: 'nuevo', en: 1, hilo: [], ...x })
const forma = (tipo, x) => ({ id: 'f' + tipo, tipo, color: '#e11d48', g: 5, ...x })
const FORMAS = [forma('rect', { x: 1, y: 1, w: 9, h: 9 }), forma('elipse', { x: 1, y: 1, w: 9, h: 9 }), forma('flecha', { x1: 0, y1: 0, x2: 50, y2: 50 }), forma('linea', { x1: 0, y1: 0, x2: 5, y2: 5 }), forma('lapiz', { pts: [[1, 1], [2, 5], [9, 9]] }), forma('marcador', { pts: [[1, 1], [2, 5], [9, 9]] }), forma('texto', { x: 3, y: 3, tam: 12, texto: 'Falta <b>&"esto' })]
const cap = (id, img, parte, comentarios) => ({ id, img, w: 1000, h: 500, parte, en: 1, formas: FORMAS, comentarios })
const directo = async (ruta) => { const r = await fetch(base + '/api/agente/correcciones/' + ruta); return { estado: r.status, tipo: r.headers.get('content-type'), datos: /json/.test(r.headers.get('content-type')) ? await r.json() : Buffer.from(await r.arrayBuffer()) } } // sin sesión: como lo pide la herramienta del agente
const pideCodigo = (n, curso = 'c1') => pide[n]('POST', '/agente/correcciones/codigo/' + curso + (n === 'ana' ? '' : '?propietario=' + ids.ana), {})
const R = () => raiz(1) + '/recursos/U1-T1-R1'
let codigo, img, sinEnviar

test('el código lo pide quien diseña el curso; nadie más', async () => {
  for (const n of ['otro', 'aura', 'gala', 'coco']) await espera(pideCodigo(n), 403)
  await espera(pideCodigo('ana'), 409) // el docente dueño: el curso está con diseño
  assert.equal((await fetch(base + '/api/agente/correcciones/codigo/c1?propietario=' + ids.ana, { method: 'POST', headers: { 'x-ova': '1' } })).status, 401)
  codigo = (await espera(pideCodigo('dina'), 200)).codigo
  assert.match(codigo, /^[a-z0-9]{12}$/)
  assert.equal((await directo('zzzzzzzzzzzz')).estado, 404)
})

test('lo que el auditor no ha enviado no sale', async () => {
  img = (await espera(pide.aura('POST', R() + '/capturas/imagenes', { src: JPG }), 200)).id
  sinEnviar = (await espera(pide.aura('POST', R() + '/capturas/imagenes', { src: JPG }), 200)).id
  await espera(pide.aura('PUT', R() + '/capturas', { version: 0, capturas: [cap('c1', img, 'recurso', [com('n1', 1), com('n2', 2, { x: null, y: null })])] }), 200)
  assert.deepEqual((await directo(codigo)).datos.recursos, [])
  const d = await directo(codigo + '/U1-T1-R1')
  assert.deepEqual([d.estado, d.datos.sinCorrecciones, d.datos.capturas], [200, true, undefined])
  assert.equal((await directo(codigo + '/U1-T1-R1/imagen/' + img)).estado, 404)
})

test('al enviarlas llegan todas: textos, marcas dibujadas e imagen', async () => {
  await espera(pide.aura('POST', R() + '/capturas/enviar', { version: 1 }), 200)
  await espera(pide.aura('POST', R() + '/corregir', { mensaje: 'Cambie el ícono', parte: 'actividad' }), 200)
  await espera(pide.aura('POST', R() + '/comentar', { mensaje: 'Es el del paso 3' }), 200)
  await espera(pide.aura('POST', raiz(1) + '/unidades/1/chat', { texto: 'Ojo con las tildes', enlace: 'https://x.co/a' }), 200)
  assert.deepEqual((await directo(codigo)).datos.recursos.map((x) => [x.recurso, x.auditor, x.correcciones]), [['U1-T1-R1', 'Auditor pedagógico', 2]])
  const d = (await directo(codigo + '/u1-t1-r1')).datos
  assert.deepEqual(d.correcciones.map((x) => x.parte).sort(), ['Actividad', 'Recurso'])
  assert.deepEqual([d.partes.Recurso, d.partes.Actividad], ['correccion', 'correccion'])
  assert.deepEqual([d.comentarios, d.notasUnidad.map((x) => [x.texto, x.enlace])], [[{ de: 'Auditor', texto: 'Es el del paso 3' }], [['Ojo con las tildes', 'https://x.co/a']]])
  const [c] = d.capturas
  assert.deepEqual(c.correcciones.map((x) => [x.numero, x.texto, Number.isFinite(x.x) && Number.isFinite(x.y)]), [[1, 'Cambio 1', true], [2, 'Cambio 2', true]])
  for (const t of ['<rect', '<ellipse', '<line', '<path', 'multiply', '<circle', 'Falta &#60;b&#62;&#38;&#34;esto']) assert.ok(c.marcas.includes(t), t)
  assert.ok(!/NaN|undefined|<b>/.test(c.marcas), c.marcas)
  const i = await directo(codigo + '/U1-T1-R1/imagen/' + c.imagen)
  assert.deepEqual([i.estado, i.tipo, i.datos.length], [200, 'image/jpeg', 7])
  assert.equal((await directo(codigo + '/U1-T1-R1/imagen/' + sinEnviar)).estado, 404)
  assert.equal((await directo(codigo + '/U1-T1-R2/imagen/' + img)).estado, 404) // la de otro recurso
  assert.equal((await directo(codigo + '/U9-T1-R1')).estado, 404)
})

test('sin la migración de las capturas llegan los textos', async () => {
  await dueno.query('ALTER TABLE auditoria_capturas RENAME TO guardada_capturas')
  const d = await directo(codigo + '/U1-T1-R1')
  await dueno.query('ALTER TABLE guardada_capturas RENAME TO auditoria_capturas')
  assert.deepEqual([d.estado, d.datos.capturas, d.datos.correcciones.length], [200, [], 2])
})

test('una vez devuelto al auditor ya no hay nada por atender', async () => {
  const v = await espera(pide.dina('GET', A + '/proyectos/c1/recursos/U1-T1-R1/capturas?nivel=1&propietario=' + ids.ana), 200)
  await espera(pide.dina('PUT', A + '/proyectos/c1/recursos/U1-T1-R1/capturas?nivel=1&propietario=' + ids.ana, { comentarios: v.capturas.flatMap((c) => c.comentarios).map((x) => ({ id: x.id, estado: 'hecho', hilo: [] })) }), 200)
  assert.equal((await directo(codigo + '/U1-T1-R1')).datos.capturas[0].correcciones[0].hecha, true)
  await espera(pide.dina('POST', A + '/proyectos/c1/recursos/U1-T1-R1/corregida?propietario=' + ids.ana, { mensaje: 'Hecho' }), 200)
  const d = (await directo(codigo + '/U1-T1-R1')).datos
  assert.deepEqual([d.sinCorrecciones, d.motivo], [true, 'ya se le devolvió al auditor'])
})

test('el guion del tema llega con sus tablas, y solo el de ese curso', async () => {
  const suelto = globalThis.fetch, pedidos = []
  let privado = false
  globalThis.fetch = async (u, o) => {
    if (new URL(u).hostname !== 'docs.google.com') return suelto(u, o)
    pedidos.push(String(u))
    if (privado) return new Response(null, { status: 302, headers: { location: 'https://accounts.google.com/x' } })
    return new Response('<body><h2>Resumen gráfico</h2><table><tr><td>Código del recurso</td><td>U1-T1-R1 · POS-14-A</td></tr><tr><td></td><td></td></tr><tr><td>Desarrollo</td><td><p>Uno.</p><p>Dos.</p></td></tr></table><p>Actividad de autoaprendizaje</p><table><tr><td>Elemento</td><td>Descripción</td></tr></table></body>', { headers: { 'content-type': 'text/html' } })
  }
  try {
    assert.equal((await directo(codigo + '/guion/U1-T1')).estado, 404) // sin enlace en Praxia
    await pool.query("UPDATE pipeline_recursos SET enlace_guion = 'https://docs.google.com/document/d/u1g1abcdefghij/edit' WHERE proyecto_id = 'c1'")
    const d = await directo(codigo + '/guion/u1-t1-r2')
    assert.equal(d.estado, 200, JSON.stringify(d.datos))
    assert.deepEqual([d.datos.unidad, d.datos.tema, d.datos.recursos, d.datos.guiones.length], [1, 1, ['U1-T1-R1', 'U1-T1-R2'], 1])
    assert.equal(d.datos.guiones[0].texto, '## Resumen gráfico\n\n| Código del recurso | U1-T1-R1 · POS-14-A |\n| Desarrollo | Uno.&#10;Dos. |\n\nActividad de autoaprendizaje\n\n| Elemento | Descripción |\n')
    assert.equal(pedidos.length, 1) // el mismo documento en los dos recursos se lee una vez
    assert.equal((await directo(codigo + '/guion/U1-T9')).estado, 404)
    assert.equal((await directo(codigo + '/guion/cualquiera')).estado, 400)
    assert.equal((await directo('zzzzzzzzzzzz/guion/U1-T1')).estado, 404)
    privado = true
    const p = await directo(codigo + '/guion/U1-T1')
    assert.deepEqual([p.estado, /no está compartido/.test(p.datos.error)], [409, true])
  } finally { globalThis.fetch = suelto }
})

test('si le quitan el curso o la cuenta, el código deja de servir', async () => {
  const de = (await espera(pideCodigo('dario'), 200)).codigo
  await espera(pide.coco('POST', '/diseno/asignar', { propietarioId: ids.ana, proyectoId: 'c1', disenadorIds: [ids.dina] }), 200)
  assert.equal((await directo(de)).estado, 403)
  assert.equal((await directo(codigo)).estado, 200)
  await dueno.query('UPDATE usuarios SET activo = false WHERE id = $1', [ids.dina])
  assert.equal((await directo(codigo)).estado, 404)
})
