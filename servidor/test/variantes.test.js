// Cambiar la variante de un recurso y «usar las variantes de los guiones» (src/pipeline/variantes.js + sql/035): opciones, cambio (ok, usada, otra categoría, no elegible,
// en proceso), la orden a n8n ({codigo, plantilla} completa, sin partes ni «actual»), la marca que se limpia con el aviso y el intercambio de dos recursos de una unidad
// (el lector de Google se inyecta).
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import EmbeddedPostgres from 'embedded-postgres'
import pg from 'pg'

const aqui = path.dirname(fileURLToPath(import.meta.url))
const PUERTO_PG = 54391
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ova-pg-variantes-'))
const servidorPg = new EmbeddedPostgres({ databaseDir: dir, user: 'postgres', password: 'duenio', port: PUERTO_PG, persistent: false })
const CLAVE = 'ClaveSegura123'
const SECRETO = 'secreto-de-prueba-0123456789abcdef0123456789'
const CARPETA = 'https://drive.google.com/drive/folders/carpetaVariantes1'

let servidor, base, pool, n8n, dueno, variantes
const recibidas = []
let n8nFalla = false // para simular que el envío a n8n no sale
const ids = {}

before(async () => {
  await servidorPg.initialise()
  await servidorPg.start()
  await servidorPg.createDatabase('ova')
  dueno = new pg.Client({ connectionString: `postgres://postgres:duenio@localhost:${PUERTO_PG}/ova` })
  await dueno.connect()
  await dueno.query("CREATE ROLE ova_app LOGIN PASSWORD 'appclave' NOSUPERUSER NOBYPASSRLS")
  for (const f of ['001_esquema.sql', '002_bibliografia.sql', '005_asignacion_variantes.sql', '007_pipeline_plantilla.sql', '008_pipeline_contenido.sql', '009_pipeline_contenido_editado.sql', '010_pipeline_aprobacion.sql', '011_plantilla_archivo.sql', '012_banco_iconos.sql', '013_asignacion_por_unidad.sql', '014_tipo_bibliografia.sql', '015_imagen_consumo_recurso.sql', '017_partes_recurso.sql', '018_estado_previo.sql', '019_actividad_tipos.sql', '020_alerta_actividad.sql', '021_matriz_actualizada.sql', '024_curso_diseno.sql', '025_asignar_diseno.sql', '026_correcciones.sql', '027_cola_regenerar.sql', '028_cola_partes.sql', '029_permiso_h5p.sql', '030_plantilla_reemplazada.sql', '031_disenador_sin_categorias.sql', '035_plantilla_pendiente.sql', '036_plantillas_rendimiento.sql', '037_entregable.sql', '039_regenerando_partes.sql', '040_formato_archivo.sql', '041_imagenes_publicadas.sql', '042_entregable_formato_archivo.sql', '045_curso_disenadores.sql', '045_plantilla_borradores.sql', '046_imagen_editada.sql', '046_plantilla_versiones.sql', '052_voz_indicacion.sql', '053_borrador_recurso.sql', '054_actividad_cambiada.sql', '055_actividad_separada.sql', '058_resultados.sql', '059_plantilla_versiones_permisos.sql']) await dueno.query(fs.readFileSync(path.join(aqui, '..', 'sql', f), 'utf8'))
  await dueno.query(fs.readFileSync(path.join(aqui, '..', 'sql', '035_plantilla_pendiente.sql'), 'utf8')) // volver a migrar no rompe nada
  n8n = http.createServer((req, res) => {
    const partes = []
    req.on('data', (c) => partes.push(c))
    req.on('end', () => {
      recibidas.push(JSON.parse(Buffer.concat(partes).toString('utf8') || '{}'))
      res.writeHead(n8nFalla ? 500 : 200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ ok: !n8nFalla }))
    })
  }).listen(0)
  process.env.DATABASE_URL = `postgres://ova_app:appclave@localhost:${PUERTO_PG}/ova`
  process.env.JWT_SECRET = crypto.randomBytes(48).toString('hex')
  process.env.PRUEBAS_PLANTILLAS = '0'
  process.env.N8N_EVENTOS_SECRETO = SECRETO
  process.env.LIMITE_LANZAR_PIPELINE = '500'
  process.env.N8N_MATRICES_URL = 'http://127.0.0.1:' + n8n.address().port + '/webhook/matrices'
  process.env.N8N_H5P_URL = 'http://127.0.0.1:' + n8n.address().port + '/webhook/h5p'
  const { crearApp } = await import('../src/app.js')
  const db = await import('../src/db.js')
  const { hashClave } = await import('../src/seguridad.js')
  const { Q } = await import('../src/consultas.js')
  variantes = await import('../src/pipeline/variantes.js')
  pool = db.pool
  for (const [nombre, correo, rol] of [['Ana', 'ana@u.co', 'docente,admin'], ['Beto', 'beto@u.co', 'docente'], ['Dani', 'dani@u.co', 'disenador']]) ids[nombre.toLowerCase()] = (await pool.query(Q.usuarioCrear, [nombre, correo, await hashClave(CLAVE), rol.split(',')])).rows[0].id
  servidor = crearApp().listen(0)
  base = 'http://127.0.0.1:' + servidor.address().port
  // catálogo: TST-01 (6 variantes, una sin aprobar) y TST-02
  for (const c of ['TST-01', 'TST-02', 'TST-03']) {
    await dueno.query('INSERT INTO plantilla_categorias (id, nombre) VALUES ($1, $1)', [c])
    await dueno.query("INSERT INTO plantilla_categoria_formacion (categoria, formacion) VALUES ($1, 'profesional')", [c])
  }
  const variante = async (nombre, cat, estado) => {
    await dueno.query("INSERT INTO plantilla_subidas (nombre, html_crudo, html, subida_nombre, formacion) VALUES ($1, 'x', 'x', 'prueba', 'profesional')", [nombre])
    await dueno.query('INSERT INTO plantilla_categoria (plantilla, categoria) VALUES ($1, $2)', [nombre, cat])
    await dueno.query("INSERT INTO plantilla_historial (plantilla, estado, observacion, usuario_nombre) VALUES ($1, $2, 'ok', 'Dani')", ['pub-' + nombre, estado])
  }
  for (const n of [1, 2, 3, 4, 6]) await variante('tst-01-v0' + n, 'TST-01', 'aprobada')
  await variante('tst-01-v05', 'TST-01', 'revision') // sin aprobar
  await variante('tst-02-v01', 'TST-02', 'aprobada')
  for (const n of [1, 2]) await variante('tst-03-v0' + n, 'TST-03', 'aprobada') // para eliminar una
})

after(async () => {
  servidor && servidor.close()
  n8n && n8n.close()
  pool && (await pool.end())
  dueno && (await dueno.end())
  await servidorPg.stop()
  fs.rmSync(dir, { recursive: true, force: true })
})

async function entrar(correo) {
  const r = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-ova': '1' }, body: JSON.stringify({ correo, clave: CLAVE }) })
  const h = { cookie: (r.headers.get('set-cookie') || '').split(';')[0], 'x-ova': '1', 'content-type': 'application/json' }
  return (metodo, ruta, cuerpo) => fetch(base + '/api' + ruta, { method: metodo, headers: h, body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo) })
}
const curso = (id) => ({
  id, programa: 'P', curso: 'Curso ' + id, creado: Date.now(), syllabusUrl: 'https://docs.google.com/document/d/syllabusX1234', carpetaUrl: CARPETA,
  syllabus: { estado: 'listo', mensaje: '', documentos: [1, 2].map((u) => ({ unidad: u, nombre: 'U' + u, url: 'https://docs.google.com/document/d/g' + u + 'abcdefghij', aprobado: true, visto: true, temas: [] })) },
  recursos: [], guiones: [], info: { nivel: 'Profesional' },
  guionesUnidad: { 1: { fecha: 1, archivos: [
    { nombre: 'Guion tema 2', tema: 2, url: 'https://docs.google.com/document/d/u1g2abcdefghij/edit' },
    { nombre: 'Guion tema 1', tema: 1, url: 'https://docs.google.com/document/d/u1g1abcdefghij/edit' },
    { nombre: 'Sin enlace', tema: 3, url: '' }
  ] } }
})
const firmado = async (obj) => {
  const cuerpo = JSON.stringify(obj)
  const fecha = String(Math.floor(Date.now() / 1000))
  const firma = crypto.createHmac('sha256', SECRETO).update(fecha + '.' + cuerpo).digest('hex')
  return fetch(base + '/api/n8n/eventos', { method: 'POST', headers: { 'content-type': 'application/json', 'x-praxia-fecha': fecha, 'x-praxia-firma': firma }, body: cuerpo })
}
const f = (s) => new Date(Date.now() - 600 * 1000 + s * 1000).toISOString()
let sec = 0
// Curso con matriz lista, N recursos GENERADOS (con una variante vigente, tst-01-v06) y la corrida inicial terminada; las asignaciones se dan aparte.
async function prepararCurso(ana, id, n) {
  assert.equal((await ana('PUT', '/proyectos/' + id, curso(id))).status, 200)
  const tm = (await (await ana('POST', '/proyectos/' + id + '/pipeline/matrices', { unidades: [1] })).json()).trabajo_id
  assert.equal((await firmado({ evento_id: id + '-m-fin', evento: 'matrices_fin', etapa: 'matrices', proyecto_id: id, ejecucion_id: 'ej-' + id + '-m', trabajo_id: tm, origen_trabajo_id: tm, secuencia: 1, fecha_evento: f(1),
    resultados: [{ unidad: 1, formacion: 'Profesional', resultado: 'creada', matriz: { id: 'M' + id, url: 'https://docs.google.com/spreadsheets/d/m1abcdefgh/edit', nombre: 'M' }, filas: [] }] })).status, 200)
  const t = (await (await ana('POST', '/proyectos/' + id + '/pipeline/h5p', {})).json()).trabajo_id
  for (let i = 1; i <= n; i++) {
    sec++
    assert.equal((await firmado({ evento_id: id + '-r-' + i, evento: 'h5p_recurso', etapa: 'h5p', trabajo_id: t, proyecto_id: id, ejecucion_id: 'ej-' + id, secuencia: sec, fecha_evento: f(sec), unidad: 1, id: 'r' + i, codigo: 'U1-T1-R' + i,
      estado: 'GENERADO', plantilla: 'tst-01-v06', enlace_recurso: 'https://drive.google.com/file/d/arch' + i + 'abcdef/view', contenido: { v: i } })).status, 200)
  }
  assert.equal((await fin(id, t, 1, 'ej-' + id)).status, 200)
  return t
}
const fin = (id, t, n, eje) => firmado({ evento_id: id + '-fin-' + n, evento: 'h5p_fin', etapa: 'h5p', trabajo_id: t, proyecto_id: id, ejecucion_id: eje, secuencia: 900 + n, fecha_evento: new Date(Date.now() - 100000 + n * 1000).toISOString(), resumen: {} })
const asignar = (id, codigo, unidad, categoria, plantilla) => dueno.query("INSERT INTO asignacion_variantes (propietario_id, proyecto_id, codigo, unidad, categoria, formacion, plantilla, estado) VALUES ($1, $2, $3, $4, $5, 'profesional', $6, 'asignada')", [ids.ana, id, codigo, unidad, categoria, plantilla])
const fila = async (id, codigo) => (await pool.query('SELECT plantilla, plantilla_anterior, estado, motivo, repetida FROM asignacion_variantes WHERE proyecto_id = $1 AND codigo = $2', [id, codigo])).rows[0]
const marca = async (id, rid) => (await pool.query('SELECT plantilla_pendiente, plantilla FROM pipeline_recursos WHERE proyecto_id = $1 AND id = $2', [id, rid])).rows[0]
const U = '/proyectos/curso-var/pipeline/variantes/'
let trabajoCambio

test('opciones: las de la categoría elegibles para la formación (sin las no aprobadas ni las de otra categoría); las usadas en la unidad marcan quién; las de otra unidad no cuentan', async () => {
  const ana = await entrar('ana@u.co')
  const beto = await entrar('beto@u.co')
  await prepararCurso(ana, 'curso-var', 3)
  await asignar('curso-var', 'U1-T1-R1', 1, 'TST-01', 'tst-01-v01')
  await asignar('curso-var', 'U1-T1-R2', 1, 'TST-01', 'tst-01-v02')
  await asignar('curso-var', 'U1-T1-R3', 1, 'TST-02', 'tst-02-v01')
  await asignar('curso-var', 'U2-T1-R1', 2, 'TST-01', 'tst-01-v03') // otra unidad: no bloquea la v03 en la unidad 1
  const r = await ana('GET', U + 'U1-T1-R1')
  assert.equal(r.status, 200)
  const j = await r.json()
  assert.equal(j.plantillaActual, 'tst-01-v01'); assert.equal(j.categoria, 'TST-01'); assert.equal(j.bloqueo, null)
  assert.deepEqual(j.opciones.map((o) => o.plantilla), ['tst-01-v01', 'tst-01-v02', 'tst-01-v03', 'tst-01-v04', 'tst-01-v06'])
  assert.equal(j.opciones.find((o) => o.plantilla === 'tst-01-v01').actual, true)
  assert.equal(j.opciones.find((o) => o.plantilla === 'tst-01-v02').usadaPor, 'U1-T1-R2')
  assert.equal(j.opciones.find((o) => o.plantilla === 'tst-01-v03').usadaPor, null)
  assert.equal((await ana('GET', U + 'U1-T1-A1')).status, 404) // ese recurso no tiene actividad asignada
  assert.equal((await ana('GET', U + 'U1-T1-R9')).status, 404)
  assert.equal((await ana('GET', U + 'malo')).status, 400)
  assert.equal((await beto('GET', U + 'U1-T1-R1')).status, 403)
})

test('cambiar: ok guarda la anterior y la marca y manda a n8n {codigo, plantilla} completo; usada → 409; otra categoría, sin aprobar o inexistente → 400; igual → 200; en proceso → 409', async () => {
  const ana = await entrar('ana@u.co')
  const beto = await entrar('beto@u.co')
  const cambiar = (codigo, plantilla) => ana('POST', U + 'cambiar', { codigo, plantilla })
  // rechazos que no tocan nada
  let r = await cambiar('U1-T1-R2', 'tst-01-v01'); assert.equal(r.status, 409); assert.equal((await r.json()).usadaPor, 'U1-T1-R1')
  r = await cambiar('U1-T1-R2', 'tst-02-v01'); assert.equal(r.status, 400); assert.equal((await r.json()).motivo, 'otra_categoria')
  r = await cambiar('U1-T1-R2', 'tst-01-v05'); assert.equal(r.status, 400); assert.equal((await r.json()).motivo, 'no_elegible')
  r = await cambiar('U1-T1-R2', 'tst-01-v99'); assert.equal(r.status, 400); assert.equal((await r.json()).motivo, 'plantilla_inexistente')
  r = await cambiar('U1-T1-A1', 'tst-01-v03'); assert.equal(r.status, 404); assert.equal((await r.json()).motivo, 'actividad_sin_asignar')
  r = await cambiar('U1-T1-R8', 'tst-01-v03'); assert.equal(r.status, 404)
  assert.equal((await ana('POST', U + 'cambiar', { codigo: 'U1-T1-R2', plantilla: 'MAL NOMBRE' })).status, 400)
  assert.equal((await beto('POST', U + 'cambiar', { codigo: 'U1-T1-R2', plantilla: 'tst-01-v03' })).status, 403)
  assert.equal((await fila('curso-var', 'U1-T1-R2')).plantilla, 'tst-01-v02')
  assert.equal((await marca('curso-var', 'r2')).plantilla_pendiente, null)
  // igual: 200 sin cambio
  r = await cambiar('U1-T1-R1', 'tst-01-v01'); assert.equal(r.status, 200); assert.equal((await r.json()).resultado, 'igual')
  // ok
  const antes = recibidas.length
  r = await cambiar('U1-T1-R1', 'tst-01-v03')
  assert.equal(r.status, 200)
  const j = await r.json()
  assert.equal(j.resultado, 'cambiada'); assert.equal(j.desde, 'tst-01-v01'); assert.equal(j.hasta, 'tst-01-v03'); assert.equal(j.regeneracion.lanzada, true); assert.equal(j.pendiente, false)
  trabajoCambio = j.regeneracion.trabajo_id
  assert.deepEqual(await fila('curso-var', 'U1-T1-R1'), { plantilla: 'tst-01-v03', plantilla_anterior: 'tst-01-v01', estado: 'asignada', motivo: null, repetida: false })
  assert.equal((await marca('curso-var', 'r1')).plantilla_pendiente, 'tst-01-v03')
  assert.equal(recibidas.length, antes + 1)
  assert.deepEqual(recibidas.at(-1).regenerar, [{ codigo: 'U1-T1-R1', plantilla: 'tst-01-v03' }]) // sin partes ni «actual»
  // en proceso: 409 y nada cambia
  r = await cambiar('U1-T1-R1', 'tst-01-v04'); assert.equal(r.status, 409); assert.equal((await r.json()).motivo, 'en_proceso')
  assert.equal((await fila('curso-var', 'U1-T1-R1')).plantilla, 'tst-01-v03')
})

test('el aviso h5p_recurso con la plantilla nueva limpia la marca; con marca pendiente, regenerar (aun «por partes») va completo y con la plantilla', async () => {
  const ana = await entrar('ana@u.co')
  sec++
  assert.equal((await firmado({ evento_id: 'var-av-001', evento: 'h5p_recurso', etapa: 'h5p', trabajo_id: trabajoCambio, proyecto_id: 'curso-var', ejecucion_id: 'ej-var-b', secuencia: sec, fecha_evento: new Date().toISOString(), unidad: 1, id: 'r1', codigo: 'U1-T1-R1',
    estado: 'POR_REVISAR', plantilla: 'tst-01-v03', contenido: { v: 'nuevo' } })).status, 200)
  assert.deepEqual(await marca('curso-var', 'r1'), { plantilla_pendiente: null, plantilla: 'tst-01-v03' })
  assert.equal((await fin('curso-var', trabajoCambio, 2, 'ej-var-b')).status, 200)
  // marca puesta a mano en R2 (la hoja aún tiene otra plantilla): el ítem pedido por partes sale completo con la plantilla
  await pool.query("UPDATE pipeline_recursos SET plantilla_pendiente = 'tst-01-v04' WHERE proyecto_id = 'curso-var' AND id = 'r2'")
  const antes = recibidas.length
  const r = await ana('POST', '/proyectos/curso-var/pipeline/h5p', { regenerar: [{ codigo: 'U1-T1-R2', partes: ['recurso'] }] })
  assert.equal(r.status, 202)
  assert.equal(recibidas.length, antes + 1)
  assert.deepEqual(recibidas.at(-1).regenerar, [{ codigo: 'U1-T1-R2', plantilla: 'tst-01-v04' }])
  assert.equal((await fin('curso-var', (await r.json()).trabajo_id, 3, 'ej-var-c')).status, 200)
})

test('usar variantes de los guiones: intercambio de dos recursos en un solo paso, choque descartado, pendiente sin regenerar, sin plantilla / sin asignación omitidos', async () => {
  const ana = await entrar('ana@u.co')
  await prepararCurso(ana, 'curso-var2', 3)
  // R4 aún pendiente (sin generar) con asignación
  await pool.query("INSERT INTO pipeline_recursos (propietario_id, proyecto_id, id, unidad, codigo, estado, plantilla, actualizado_en) VALUES ($1, 'curso-var2', 'r4', 1, 'U1-T1-R4', 'PENDIENTE', 'tst-01-v04', now())", [ids.ana])
  await asignar('curso-var2', 'U1-T1-R1', 1, 'TST-01', 'tst-01-v01')
  await asignar('curso-var2', 'U1-T1-R2', 1, 'TST-01', 'tst-01-v02')
  await asignar('curso-var2', 'U1-T1-R3', 1, 'TST-01', 'tst-01-v03')
  await asignar('curso-var2', 'U1-T1-R4', 1, 'TST-01', 'tst-01-v04')
  const docs = {
    u1g1abcdefghij: { presentacion: null, recursos: [{ id: 'U1-T1-R1', plantilla: 'tst-01-v02' }, { id: 'U1-T1-R2', plantilla: 'tst-01-v01' }] }, // intercambio
    u1g2abcdefghij: { presentacion: { id: 'U1-PRES', plantilla: 'pre-05-v01' }, recursos: [{ id: 'U1-T2-R1', plantilla: null }, { id: 'U1-T1-R3', plantilla: 'tst-01-v02' }, { id: 'U1-T1-R4', plantilla: 'tst-01-v06' }] }
  }
  const leer = async (id) => { if (!docs[id]) throw Object.assign(new Error('x'), { codigo: 'no_publico' }); return docs[id] }
  const antes = recibidas.length
  const usuario = { id: ids.ana, permisos: new Set(['proyectos.ver_propios']), roles: [] }
  const r = await variantes.usarVariantesDeGuiones({ usuario, propietarioId: ids.ana, proyectoId: 'curso-var2', unidad: 1, pedidoPor: ids.ana, leerGuion: leer })
  assert.equal(r.codigo, 200, JSON.stringify(r.cuerpo))
  const por = Object.fromEntries(r.cuerpo.resultados.map((x) => [x.codigo, x]))
  assert.equal(por['U1-T1-R1'].resultado, 'cambiada'); assert.equal(por['U1-T1-R1'].hasta, 'tst-01-v02')
  assert.equal(por['U1-T1-R2'].resultado, 'cambiada'); assert.equal(por['U1-T1-R2'].hasta, 'tst-01-v01')
  assert.equal(por['U1-T1-R3'].resultado, 'omitida'); assert.equal(por['U1-T1-R3'].motivo, 'repetida'); assert.equal(por['U1-T1-R3'].usadaPor, 'U1-T1-R1')
  assert.equal(por['U1-T1-R4'].resultado, 'cambiada')
  assert.equal(por['U1-PRES'].motivo, 'no_existe')
  assert.equal(por['U1-T2-R1'].motivo, 'guion_sin_plantilla')
  assert.deepEqual(r.cuerpo.resumen, { cambiadas: 3, iguales: 0, omitidas: 3 })
  assert.deepEqual(r.cuerpo.pendientes, ['U1-T1-R4'])
  assert.equal(r.cuerpo.guiones.filter((g) => g.leido).length, 2)
  // la base quedó con el estado final
  assert.equal((await fila('curso-var2', 'U1-T1-R1')).plantilla, 'tst-01-v02')
  assert.equal((await fila('curso-var2', 'U1-T1-R2')).plantilla, 'tst-01-v01')
  assert.equal((await fila('curso-var2', 'U1-T1-R3')).plantilla, 'tst-01-v03')
  assert.equal((await fila('curso-var2', 'U1-T1-R4')).plantilla, 'tst-01-v06')
  assert.equal((await marca('curso-var2', 'r4')).plantilla_pendiente, 'tst-01-v06') // pendiente: queda la marca, no se regenera
  // un solo lanzamiento a n8n con los dos generados (R4 no va)
  assert.equal(recibidas.length, antes + 1)
  assert.deepEqual(recibidas.at(-1).regenerar, [{ codigo: 'U1-T1-R1', plantilla: 'tst-01-v02' }, { codigo: 'U1-T1-R2', plantilla: 'tst-01-v01' }])
  assert.equal(r.cuerpo.regeneracion.lanzada, true)
  // un guion ilegible no impide el resto; si ninguno se lee, 502
  const mal = await variantes.usarVariantesDeGuiones({ usuario, propietarioId: ids.ana, proyectoId: 'curso-var2', unidad: 1, leerGuion: async () => { throw Object.assign(new Error('x'), { codigo: 'no_publico' }) } })
  assert.equal(mal.codigo, 502)
  assert.equal((await variantes.usarVariantesDeGuiones({ usuario, propietarioId: ids.ana, proyectoId: 'curso-var2', unidad: 2, leerGuion: leer })).codigo, 409) // la unidad 2 no tiene guiones
})

test('la ruta desde-guiones valida el cuerpo y el permiso', async () => {
  const ana = await entrar('ana@u.co')
  const beto = await entrar('beto@u.co')
  assert.equal((await ana('POST', U + 'desde-guiones', { unidad: 0 })).status, 400)
  assert.equal((await ana('POST', U + 'desde-guiones', { unidad: 1, otro: 1 })).status, 400)
  assert.equal((await beto('POST', U + 'desde-guiones', { unidad: 1 })).status, 403)
})

test('plantilla eliminada: las opciones salen sin actual y con las restantes; elegir otra la asigna y manda {codigo, plantilla}', async () => {
  const ana = await entrar('ana@u.co')
  await prepararCurso(ana, 'curso-var3', 1)
  await asignar('curso-var3', 'U1-T1-R1', 1, 'TST-03', 'tst-03-v01')
  await pool.query("UPDATE pipeline_recursos SET plantilla = 'tst-03-v01' WHERE proyecto_id = 'curso-var3' AND id = 'r1'") // generado con la que se va a eliminar
  const dani = await entrar('dani@u.co') // eliminar plantillas es de diseño
  assert.equal((await dani('DELETE', '/plantillas/subidas/tst-03-v01')).status, 200)
  const V = '/proyectos/curso-var3/pipeline/variantes/'
  const o = await (await ana('GET', V + 'U1-T1-R1')).json()
  assert.equal(o.plantillaActual, null)
  assert.deepEqual(o.opciones.map((x) => [x.plantilla, x.actual, x.usadaPor]), [['tst-03-v02', false, null]])
  const antes = recibidas.length
  const r = await ana('POST', V + 'cambiar', { codigo: 'U1-T1-R1', plantilla: 'tst-03-v02' })
  assert.equal(r.status, 200)
  assert.equal((await r.json()).regeneracion.lanzada, true)
  assert.equal(recibidas.length, antes + 1)
  assert.deepEqual(recibidas.at(-1).regenerar, [{ codigo: 'U1-T1-R1', plantilla: 'tst-03-v02' }])
  const a = await fila('curso-var3', 'U1-T1-R1')
  assert.equal(a.estado, 'asignada'); assert.equal(a.plantilla, 'tst-03-v02'); assert.equal(a.plantilla_anterior, 'tst-03-v01')
})

test('si n8n falla, la variante elegida sale «por generar» y repetir el cambio la vuelve a lanzar; sin marca pendiente, «igual» no lanza nada', async () => {
  const ana = await entrar('ana@u.co')
  await prepararCurso(ana, 'curso-var4', 2)
  await asignar('curso-var4', 'U1-T1-R1', 1, 'TST-01', 'tst-01-v01')
  await asignar('curso-var4', 'U1-T1-R2', 1, 'TST-01', 'tst-01-v02')
  const V = '/proyectos/curso-var4/pipeline/variantes/'
  const cambiar = async (codigo, plantilla) => (await ana('POST', V + 'cambiar', { codigo, plantilla })).json()
  const opcion = async () => (await (await ana('GET', V + 'U1-T1-R1')).json()).opciones.find((x) => x.plantilla === 'tst-01-v03')
  n8nFalla = true
  let j
  try { j = await cambiar('U1-T1-R1', 'tst-01-v03') } finally { n8nFalla = false }
  assert.equal(j.resultado, 'cambiada'); assert.equal(j.regeneracion.lanzada, false)
  let o = await opcion()
  assert.equal(o.porGenerar, true); assert.equal(o.actual, false); assert.equal(o.usadaPor, null)
  const antes = recibidas.length
  j = await cambiar('U1-T1-R1', 'tst-01-v03')
  assert.equal(j.resultado, 'cambiada'); assert.equal(j.desde, 'tst-01-v01'); assert.equal(j.regeneracion.lanzada, true)
  assert.equal(recibidas.length, antes + 1)
  assert.deepEqual(recibidas.at(-1).regenerar, [{ codigo: 'U1-T1-R1', plantilla: 'tst-01-v03' }])
  assert.equal((await fila('curso-var4', 'U1-T1-R1')).plantilla_anterior, 'tst-01-v01')
  o = await opcion() // ya en proceso: vuelve a ser la actual
  assert.equal(o.actual, true); assert.equal(o.porGenerar, undefined)
  // sin marca pendiente
  assert.equal((await cambiar('U1-T1-R2', 'tst-01-v02')).resultado, 'igual')
  assert.equal(recibidas.length, antes + 1)
})

test('recurso generado con una plantilla que ya no existe y otra repartida sin marca: la asignada sale «por generar» y se lanza; con las dos vigentes sigue «igual»', async () => {
  const ana = await entrar('ana@u.co')
  await prepararCurso(ana, 'curso-var5', 2)
  await asignar('curso-var5', 'U1-T1-R1', 1, 'TST-01', 'tst-01-v02')
  await asignar('curso-var5', 'U1-T1-R2', 1, 'TST-01', 'tst-01-v03')
  await pool.query("UPDATE pipeline_recursos SET plantilla = 'tst-01-v99' WHERE proyecto_id = 'curso-var5' AND id = 'r1'")
  await pool.query("UPDATE pipeline_recursos SET plantilla = 'tst-01-v01' WHERE proyecto_id = 'curso-var5' AND id = 'r2'")
  const V = '/proyectos/curso-var5/pipeline/variantes/'
  const opcion = async (codigo, plantilla) => (await (await ana('GET', V + codigo)).json()).opciones.find((x) => x.plantilla === plantilla)
  const cambiar = async (codigo, plantilla) => (await ana('POST', V + 'cambiar', { codigo, plantilla })).json()
  const o = await opcion('U1-T1-R1', 'tst-01-v02')
  assert.equal(o.porGenerar, true); assert.equal(o.actual, false)
  assert.equal((await opcion('U1-T1-R2', 'tst-01-v03')).actual, true)
  const antes = recibidas.length
  assert.equal((await cambiar('U1-T1-R2', 'tst-01-v03')).resultado, 'igual')
  assert.equal(recibidas.length, antes)
  const j = await cambiar('U1-T1-R1', 'tst-01-v02')
  assert.equal(j.resultado, 'cambiada'); assert.equal(j.regeneracion.lanzada, true)
  assert.equal(recibidas.length, antes + 1)
  assert.deepEqual(recibidas.at(-1).regenerar, [{ codigo: 'U1-T1-R1', plantilla: 'tst-01-v02' }])
})

test('variante de la ACTIVIDAD: solo las del mismo uso (práctica o calificable), puede repetirse, regenera solo la actividad con la nueva y no toca la plantilla del recurso', async () => {
  const ana = await entrar('ana@u.co')
  const beto = await entrar('beto@u.co')
  await dueno.query("INSERT INTO plantilla_categorias (id, nombre, tipo) VALUES ('ACT-T-01', 'Act', 'actividad')")
  await dueno.query("INSERT INTO plantilla_categoria_formacion (categoria, formacion) VALUES ('ACT-T-01', 'profesional')")
  for (const n of ['act-t-01-pro-p-v1', 'act-t-01-pro-p-v2', 'act-t-01-pro-p-v3', 'act-t-01-pro-c-v1']) {
    await dueno.query("INSERT INTO plantilla_subidas (nombre, html_crudo, html, subida_nombre, formacion) VALUES ($1, 'x', 'x', 'prueba', 'profesional')", [n])
    await dueno.query("INSERT INTO plantilla_categoria (plantilla, categoria) VALUES ($1, 'ACT-T-01')", [n])
    await dueno.query("INSERT INTO plantilla_historial (plantilla, estado, observacion, usuario_nombre) VALUES ($1, 'aprobada', 'ok', 'Dani')", ['pub-' + n])
  }
  const C = 'curso-act', V = '/proyectos/' + C + '/pipeline/variantes/'
  await prepararCurso(ana, C, 2)
  await asignar(C, 'U1-T1-R1', 1, 'TST-01', 'tst-01-v06')
  await asignar(C, 'U1-T1-A1', 1, 'ACT-T-01', 'act-t-01-pro-p-v1')
  await asignar(C, 'U1-T1-A2', 1, 'ACT-T-01', 'act-t-01-pro-p-v2')
  await pool.query("UPDATE pipeline_recursos SET actividad = $2 WHERE proyecto_id = $1 AND id = 'r1'", [C, JSON.stringify({ plantilla: 'act-t-01-pro-p-v1', contenido: { q: 1 } })])
  const j = await (await ana('GET', V + 'U1-T1-A1')).json()
  assert.equal(j.recurso, 'U1-T1-R1'); assert.equal(j.plantillaActual, 'act-t-01-pro-p-v1'); assert.equal(j.calificable, false); assert.equal(j.bloqueo, null)
  assert.deepEqual(j.opciones.map((o) => [o.plantilla, o.actual, o.usadaPor, o.tambienEn]), [['act-t-01-pro-p-v1', true, null, null], ['act-t-01-pro-p-v2', false, null, 'U1-T1-R2'], ['act-t-01-pro-p-v3', false, null, null]])
  const cambiar = (plantilla, quien = ana) => quien('POST', V + 'cambiar', { codigo: 'U1-T1-A1', plantilla })
  let r = await cambiar('act-t-01-pro-c-v1'); assert.equal(r.status, 400); assert.equal((await r.json()).motivo, 'no_elegible')
  r = await cambiar('tst-01-v03'); assert.equal((await r.json()).motivo, 'otra_categoria')
  r = await cambiar('act-t-01-pro-p-v1'); assert.equal((await r.json()).resultado, 'igual')
  assert.equal((await cambiar('act-t-01-pro-p-v3', beto)).status, 403)
  // una que ya tiene otra actividad de la unidad: se acepta como repetida
  r = await cambiar('act-t-01-pro-p-v2'); assert.equal(r.status, 200)
  const k = await r.json()
  assert.equal(k.resultado, 'cambiada'); assert.equal(k.desde, 'act-t-01-pro-p-v1'); assert.equal(k.regeneracion.lanzada, true)
  assert.deepEqual(await fila(C, 'U1-T1-A1'), { plantilla: 'act-t-01-pro-p-v2', plantilla_anterior: 'act-t-01-pro-p-v1', estado: 'asignada', motivo: 'variante_repetida', repetida: true })
  assert.equal((await fila(C, 'U1-T1-R1')).plantilla, 'tst-01-v06')
  assert.equal((await marca(C, 'r1')).plantilla_pendiente, null)
  const item = recibidas.at(-1).regenerar[0]
  assert.deepEqual(item.partes, ['actividad']); assert.equal(item.actividad_plantilla, 'act-t-01-pro-p-v2'); assert.deepEqual(item.actual.contenido, { v: 1 }); assert.ok(!('plantilla' in item))
  // mientras se genera no se cambia otra vez
  r = await cambiar('act-t-01-pro-p-v3'); assert.equal(r.status, 409); assert.equal((await r.json()).motivo, 'en_proceso')
  assert.equal((await fin(C, k.regeneracion.trabajo_id, 2, 'ej-act-b')).status, 200)
  // aún con la anterior: la asignada sale «por generar» y elegirla la vuelve a lanzar
  await pool.query("UPDATE pipeline_recursos SET estado = 'POR_REVISAR' WHERE proyecto_id = $1 AND id = 'r1'", [C])
  const d = await (await ana('GET', V + 'U1-T1-A1')).json()
  assert.equal(d.opciones.find((o) => o.plantilla === 'act-t-01-pro-p-v2').porGenerar, true)
  // si n8n falla, el cambio queda guardado y se avisa
  n8nFalla = true
  try { r = await cambiar('act-t-01-pro-p-v3') } finally { n8nFalla = false }
  const m = await r.json()
  assert.equal(m.regeneracion.lanzada, false)
  assert.deepEqual(await fila(C, 'U1-T1-A1'), { plantilla: 'act-t-01-pro-p-v3', plantilla_anterior: 'act-t-01-pro-p-v2', estado: 'asignada', motivo: null, repetida: false })
})
