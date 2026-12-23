// Fase 2: lanzar la generación de matrices desde Praxia. n8n se simula con un servidor HTTP local que confirma (ack) la orden;
// el resultado llega después por avisos firmados, como en producción.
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
const PUERTO_PG = 54381
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ova-pg-mat-'))
const servidorPg = new EmbeddedPostgres({ databaseDir: dir, user: 'postgres', password: 'duenio', port: PUERTO_PG, persistent: false })
const CLAVE = 'ClaveSegura123'
const SECRETO = 'secreto-de-prueba-0123456789abcdef0123456789'
const CARPETA = 'https://drive.google.com/drive/folders/carpetaMatrices1'

let servidor, base, pool, n8n, config
const recibidas = []
let respuestaN8n = { estado: 200, cuerpo: { ok: true } }
const ids = {}

before(async () => {
  await servidorPg.initialise()
  await servidorPg.start()
  await servidorPg.createDatabase('ova')
  const dueno = new pg.Client({ connectionString: `postgres://postgres:duenio@localhost:${PUERTO_PG}/ova` })
  await dueno.connect()
  await dueno.query("CREATE ROLE ova_app LOGIN PASSWORD 'appclave' NOSUPERUSER NOBYPASSRLS")
  for (const f of ['001_esquema.sql', '002_bibliografia.sql', '005_asignacion_variantes.sql', '007_pipeline_plantilla.sql', '008_pipeline_contenido.sql', '009_pipeline_contenido_editado.sql', '010_pipeline_aprobacion.sql', '011_plantilla_archivo.sql', '012_banco_iconos.sql', '013_asignacion_por_unidad.sql', '014_tipo_bibliografia.sql', '015_imagen_consumo_recurso.sql', '017_partes_recurso.sql', '018_estado_previo.sql', '019_actividad_tipos.sql', '020_alerta_actividad.sql', '021_matriz_actualizada.sql', '024_curso_diseno.sql', '025_asignar_diseno.sql', '026_correcciones.sql', '027_cola_regenerar.sql', '028_cola_partes.sql', '029_permiso_h5p.sql', '030_plantilla_reemplazada.sql', '031_disenador_sin_categorias.sql', '035_plantilla_pendiente.sql', '036_plantillas_rendimiento.sql', '037_entregable.sql', '039_regenerando_partes.sql', '040_formato_archivo.sql', '041_imagenes_publicadas.sql', '042_entregable_formato_archivo.sql', '045_curso_disenadores.sql', '045_plantilla_borradores.sql', '046_imagen_editada.sql', '046_plantilla_versiones.sql', '052_voz_indicacion.sql', '053_borrador_recurso.sql', '054_actividad_cambiada.sql', '055_actividad_separada.sql', '058_resultados.sql', '059_plantilla_versiones_permisos.sql']) await dueno.query(fs.readFileSync(path.join(aqui, '..', 'sql', f), 'utf8'))
  await dueno.end()
  n8n = http.createServer((req, res) => {
    const partes = []
    req.on('data', (c) => partes.push(c))
    req.on('end', () => {
      recibidas.push(JSON.parse(Buffer.concat(partes).toString('utf8') || '{}'))
      res.writeHead(respuestaN8n.estado, { 'content-type': 'application/json' })
      res.end(JSON.stringify(respuestaN8n.cuerpo))
    })
  }).listen(0)
  process.env.DATABASE_URL = `postgres://ova_app:appclave@localhost:${PUERTO_PG}/ova`
  process.env.JWT_SECRET = crypto.randomBytes(48).toString('hex')
  process.env.PRUEBAS_PLANTILLAS = '0' // por defecto el modo de pruebas de plantillas está encendido; estas pruebas parten de apagado
  process.env.N8N_EVENTOS_SECRETO = SECRETO
  process.env.LIMITE_LANZAR_PIPELINE = '500'
  process.env.N8N_MATRICES_URL = 'http://127.0.0.1:' + n8n.address().port + '/webhook/matrices'
  process.env.N8N_H5P_URL = 'http://127.0.0.1:' + n8n.address().port + '/webhook/h5p'
  const { crearApp } = await import('../src/app.js')
  const db = await import('../src/db.js')
  config = (await import('../src/config.js')).config
  const { hashClave } = await import('../src/seguridad.js')
  const { Q } = await import('../src/consultas.js')
  pool = db.pool
  for (const [nombre, correo, rol] of [['Ana', 'ana@u.co', 'docente,admin'], ['Beto', 'beto@u.co', 'docente'], ['Admin', 'admin@u.co', 'admin']]) ids[nombre.toLowerCase()] = (await pool.query(Q.usuarioCrear, [nombre, correo, await hashClave(CLAVE), rol.split(',')])).rows[0].id
  servidor = crearApp().listen(0)
  base = 'http://127.0.0.1:' + servidor.address().port
})

after(async () => {
  servidor && servidor.close()
  n8n && n8n.close()
  pool && (await pool.end())
  await servidorPg.stop()
  fs.rmSync(dir, { recursive: true, force: true })
})

async function entrar(correo) {
  const r = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-ova': '1' }, body: JSON.stringify({ correo, clave: CLAVE }) })
  const cookie = (r.headers.get('set-cookie') || '').split(';')[0]
  const h = { cookie, 'x-ova': '1', 'content-type': 'application/json' }
  return (metodo, ruta, cuerpo) => fetch(base + '/api' + ruta, { method: metodo, headers: h, body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo) })
}
const curso = (id, aprobadas = [1, 2]) => ({
  id, programa: 'P', curso: 'Curso ' + id, creado: Date.now(), syllabusUrl: 'https://docs.google.com/document/d/syllabusX1234', carpetaUrl: CARPETA,
  syllabus: { estado: 'listo', mensaje: '', documentos: [1, 2, 3].map((u) => ({ unidad: u, nombre: 'U' + u, url: 'https://docs.google.com/document/d/g' + u + 'abcdefghij', aprobado: aprobadas.includes(u), visto: true, temas: [] })) },
  recursos: [], guiones: [], info: { nivel: 'Profesional' },
  guionesUnidad: Object.fromEntries([1, 2].map((u) => [u, { fecha: 1, archivos: [
    { nombre: 'Guion tema 2', tema: 2, url: 'https://docs.google.com/document/d/u' + u + 'g2abcdefghij', info: { nivel: 'Tecnológico' }, guion: { largo: 'x'.repeat(50) } },
    { nombre: 'Guion tema 1', tema: 1, url: 'https://docs.google.com/document/d/u' + u + 'g1abcdefghij', info: {} },
    { nombre: 'Sin enlace', tema: 3, url: '' }
  ] }]))
})
const firmado = async (obj) => {
  const cuerpo = JSON.stringify(obj)
  const fecha = String(Math.floor(Date.now() / 1000))
  const firma = crypto.createHmac('sha256', SECRETO).update(fecha + '.' + cuerpo).digest('hex')
  return fetch(base + '/api/n8n/eventos', { method: 'POST', headers: { 'content-type': 'application/json', 'x-praxia-fecha': fecha, 'x-praxia-firma': firma }, body: cuerpo })
}
const origenes = (persona, proyecto) => pool.query("SELECT * FROM pipeline_origen WHERE propietario_id = $1 AND proyecto_id = $2 AND etapa = 'matrices'", [ids[persona], proyecto]).then((r) => r.rows)

test('programa y curso de la orden H5P: se sanean (sin \\ / : * ? " < > | # %, saltos ni espacios repetidos, ≤120) y no se mandan si faltan', async () => {
  const { programaCurso } = await import('../src/pipeline/lanzar.js')
  assert.deepEqual(programaCurso({ programa: '  Licenciatura:\n en  Educación/Física ', curso: 'Cálculo #1 <100%> "A|B"?*' }), { programa: 'Licenciatura en Educación Física', curso: 'Cálculo 1 100 A B' })
  const largo = programaCurso({ programa: 'x'.repeat(300), curso: 'c' })
  assert.equal(largo.programa.length, 120)
  assert.deepEqual(programaCurso({ programa: '', curso: 5 }), {})
  assert.deepEqual(programaCurso({ curso: 'Solo curso' }), { curso: 'Solo curso' })
  assert.deepEqual(programaCurso(null), {})
  // Rellenos de la pantalla y sufijo del documento de Google: se descartan; se prefiere lo del syllabus
  assert.deepEqual(programaCurso({ programa: 'Sin programa', curso: 'Syllabus Derecho Penal - Google Docs' }), { curso: 'Syllabus Derecho Penal' })
  assert.deepEqual(programaCurso({ programa: 'Sin programa', curso: 'Sin nombre', info: { programa: 'Derecho', nombre_de_la_asignatura: 'Derecho Penal y Actuaciones de Policía Judicial' } }), { programa: 'Derecho', curso: 'Derecho Penal y Actuaciones de Policía Judicial' })
})

test('lanzar: valida el curso y las unidades, entrega la orden a n8n con los identificadores y anota el origen', async () => {
  const ana = await entrar('ana@u.co')
  assert.equal((await ana('PUT', '/proyectos/curso-m', curso('curso-m'))).status, 200)
  assert.equal((await fetch(base + '/api/proyectos/curso-m/pipeline/matrices', { method: 'POST', headers: { 'x-ova': '1', 'content-type': 'application/json' }, body: '{"unidades":[1]}' })).status, 401)
  assert.equal((await ana('POST', '/proyectos/curso-m/pipeline/matrices', { unidades: [] })).status, 400)
  assert.equal((await ana('POST', '/proyectos/curso-m/pipeline/matrices', { unidades: [1], extra: 1 })).status, 400)
  assert.equal((await ana('POST', '/proyectos/curso-m/pipeline/matrices', { unidades: [3] })).status, 400) // la 3 no está aprobada
  assert.equal((await ana('POST', '/proyectos/no-existe/pipeline/matrices', { unidades: [1] })).status, 404)
  assert.equal(recibidas.length, 0)
  const r = await ana('POST', '/proyectos/curso-m/pipeline/matrices', { unidades: [2, 1, 2] })
  assert.equal(r.status, 202)
  const j = await r.json()
  assert.deepEqual(j.unidades, [1, 2])
  assert.equal(recibidas.length, 1)
  const guionesDe = (u) => [{ tema: 2, nombre: 'Guion tema 2', url: 'https://docs.google.com/document/d/u' + u + 'g2abcdefghij' }, { tema: 1, nombre: 'Guion tema 1', url: 'https://docs.google.com/document/d/u' + u + 'g1abcdefghij' }]
  assert.deepEqual(recibidas[0], { trabajo_id: j.trabajo_id, proyecto_id: 'curso-m', carpeta_raiz: CARPETA, unidades: [1, 2],
    unidades_detalle: [{ numero: 1, formacion: 'Tecnológico', guiones: guionesDe(1), asignaciones: [] }, { numero: 2, formacion: 'Tecnológico', guiones: guionesDe(2), asignaciones: [] }], forzar: false })
  const o = await origenes('ana', 'curso-m')
  assert.equal(o.length, 1); assert.equal(o[0].trabajo_id, j.trabajo_id); assert.equal(o[0].carpeta_raiz, CARPETA)
  const lectura = await (await ana('GET', '/proyectos/curso-m/pipeline')).json()
  assert.equal(lectura.puedeGenerarMatrices, true)
})

test('una sola generación a la vez por UNIDAD (unidades distintas del curso en paralelo); al terminar (aviso firmado) se puede volver a lanzar, con forzar', async () => {
  const ana = await entrar('ana@u.co')
  const seg = await ana('POST', '/proyectos/curso-m/pipeline/matrices', { unidades: [1] })
  assert.equal(seg.status, 409); assert.equal((await seg.json()).ya, true)
  assert.equal(recibidas.length, 1) // no se molestó a n8n
  const trabajo = (await origenes('ana', 'curso-m'))[0].trabajo_id
  const fecha = (s) => new Date(Date.now() - 60 * 1000 + s * 1000).toISOString()
  const comunes = { etapa: 'matrices', origen_trabajo_id: trabajo, trabajo_id: trabajo, proyecto_id: 'curso-m', ejecucion_id: 'ej-m1' }
  assert.equal((await firmado({ evento_id: 'm-inicio-0001', evento: 'matrices_inicio', ...comunes, unidades: [1, 2], forzar: false, secuencia: 1, fecha_evento: fecha(1) })).status, 200)
  assert.equal((await ana('POST', '/proyectos/curso-m/pipeline/matrices', { unidades: [1] })).status, 409) // la corrida avisó: sigue en curso
  assert.equal((await firmado({ evento_id: 'm-fin-0001', evento: 'matrices_fin', ...comunes, secuencia: 2, fecha_evento: fecha(2),
    resultados: [{ unidad: 1, formacion: 'Tecnológico', resultado: 'creada', matriz: { id: 'M1', url: 'https://docs.google.com/spreadsheets/d/m1abcdefgh/edit', nombre: 'Matriz U1' }, filas: [] }] })).status, 200)
  // la Unidad 2 de esa misma orden sigue «generando»: ella sí está ocupada; la 1 ya terminó
  const dos = await ana('POST', '/proyectos/curso-m/pipeline/matrices', { unidades: [2] })
  assert.equal(dos.status, 409); assert.deepEqual((await dos.json()).unidades, [2])
  const otra = await ana('POST', '/proyectos/curso-m/pipeline/matrices', { unidades: [1], forzar: true })
  assert.equal(otra.status, 202)
  assert.equal(recibidas.at(-1).forzar, true)
  // la misma unidad no se pide dos veces mientras n8n no empieza; una unidad distinta del mismo curso no espera a la otra
  const repetida = await ana('POST', '/proyectos/curso-m/pipeline/matrices', { unidades: [1] })
  assert.equal(repetida.status, 409); assert.deepEqual((await repetida.json()).unidades, [1])
  assert.equal((await firmado({ evento_id: 'm-fin-0002', evento: 'matrices_fin', ...comunes, secuencia: 3, fecha_evento: fecha(3),
    resultados: [{ unidad: 2, formacion: 'Tecnológico', resultado: 'creada', matriz: { id: 'M2', url: 'https://docs.google.com/spreadsheets/d/m2abcdefgh/edit', nombre: 'Matriz U2' }, filas: [] }] })).status, 200)
  const paralela = await ana('POST', '/proyectos/curso-m/pipeline/matrices', { unidades: [2] })
  assert.equal(paralela.status, 202) // la Unidad 1 sigue en marcha y no la bloquea
})

test('si n8n no acepta la orden (409, error o caído) se avisa con claridad y no queda bloqueado el curso', async () => {
  const ana = await entrar('ana@u.co')
  assert.equal((await ana('PUT', '/proyectos/curso-n', curso('curso-n'))).status, 200)
  respuestaN8n = { estado: 409, cuerpo: { error: 'ya hay una ejecución' } }
  let r = await ana('POST', '/proyectos/curso-n/pipeline/matrices', { unidades: [1] })
  assert.equal(r.status, 409); assert.equal((await origenes('ana', 'curso-n')).length, 0)
  respuestaN8n = { estado: 500, cuerpo: { error: 'boom' } }
  r = await ana('POST', '/proyectos/curso-n/pipeline/matrices', { unidades: [1] })
  assert.equal(r.status, 502); assert.equal((await origenes('ana', 'curso-n')).length, 0)
  const guardada = config.n8nMatricesUrl
  config.n8nMatricesUrl = 'http://127.0.0.1:1/nada' // nadie escucha
  r = await ana('POST', '/proyectos/curso-n/pipeline/matrices', { unidades: [1] })
  assert.equal(r.status, 502); assert.equal((await origenes('ana', 'curso-n')).length, 0)
  config.n8nMatricesUrl = ''
  r = await ana('POST', '/proyectos/curso-n/pipeline/matrices', { unidades: [1] })
  assert.equal(r.status, 503)
  assert.equal((await (await ana('GET', '/proyectos/curso-n/pipeline')).json()).puedeGenerarMatrices, false)
  config.n8nMatricesUrl = guardada
  respuestaN8n = { estado: 200, cuerpo: { ok: true } }
  assert.equal((await ana('POST', '/proyectos/curso-n/pipeline/matrices', { unidades: [1] })).status, 202) // ya no estaba bloqueado
})

test('nadie lanza sobre un curso ajeno y dos clics a la vez lanzan una sola vez', async () => {
  const ana = await entrar('ana@u.co')
  const beto = await entrar('beto@u.co')
  assert.equal((await beto('POST', '/proyectos/curso-m/pipeline/matrices', { unidades: [1] })).status, 404) // el curso de otro docente no existe para él
  assert.equal((await ana('PUT', '/proyectos/curso-p', curso('curso-p'))).status, 200)
  const antes = recibidas.length
  const rs = await Promise.all([1, 2, 3, 4].map(() => ana('POST', '/proyectos/curso-p/pipeline/matrices', { unidades: [1] })))
  const codigos = rs.map((r) => r.status).sort()
  assert.deepEqual(codigos, [202, 409, 409, 409])
  assert.equal(recibidas.length, antes + 1)
})

test('H5P: exige matrices listas, valida unidades y máximo, entrega la orden con el plan por pedir y recoge el ejecucion_id del ack', async () => {
  const ana = await entrar('ana@u.co')
  assert.equal((await ana('PUT', '/proyectos/curso-h', curso('curso-h'))).status, 200)
  assert.equal((await fetch(base + '/api/proyectos/curso-h/pipeline/h5p', { method: 'POST', headers: { 'x-ova': '1', 'content-type': 'application/json' }, body: '{}' })).status, 401)
  assert.equal((await ana('POST', '/proyectos/curso-h/pipeline/h5p', { maximo: 0 })).status, 400)
  assert.equal((await ana('POST', '/proyectos/curso-h/pipeline/h5p', { maximo: 5, otro: 1 })).status, 400)
  const sinMatrices = await ana('POST', '/proyectos/curso-h/pipeline/h5p', { maximo: 5 })
  assert.equal(sinMatrices.status, 409); assert.match((await sinMatrices.json()).error, /matrices/)
  // n8n avisa que la matriz de la unidad 1 quedó lista (así llega en producción)
  const comun = { etapa: 'matrices', proyecto_id: 'curso-h', ejecucion_id: 'ej-h-m' }
  const mat = await ana('POST', '/proyectos/curso-h/pipeline/matrices', { unidades: [1] })
  assert.equal(mat.status, 202)
  const tm = (await mat.json()).trabajo_id
  const f = (s) => new Date(Date.now() - 60 * 1000 + s * 1000).toISOString()
  assert.equal((await firmado({ evento_id: 'h-m-fin-0001', evento: 'matrices_fin', ...comun, trabajo_id: tm, origen_trabajo_id: tm, secuencia: 1, fecha_evento: f(1),
    resultados: [{ unidad: 1, formacion: 'Tecnológico', resultado: 'creada', matriz: { id: 'MH1', url: 'https://docs.google.com/spreadsheets/d/mh1abcdefgh/edit', nombre: 'Matriz U1' }, filas: [] }] })).status, 200)
  assert.equal((await ana('POST', '/proyectos/curso-h/pipeline/h5p', { maximo: 5, unidades: [2] })).status, 400) // la unidad 2 no tiene matriz
  respuestaN8n = { estado: 200, cuerpo: { ejecucion_id: 'ej-n8n-77', plan: { a_generar: [], omitidas: [] } } }
  const antes = recibidas.length
  const r = await ana('POST', '/proyectos/curso-h/pipeline/h5p', { maximo: 7, unidades: [1], reintentarErrores: true })
  assert.equal(r.status, 202)
  const j = await r.json()
  assert.equal(j.ejecucion_id, 'ej-n8n-77')
  assert.equal(recibidas.length, antes + 1)
  assert.deepEqual(recibidas.at(-1), { trabajo_id: j.trabajo_id, proyecto_id: 'curso-h', carpeta_raiz: CARPETA, programa: 'P', curso: 'Curso curso-h', maximo: 7, unidades: [1], reintentar_errores: true })
  const o = await pool.query("SELECT etapa, carpeta_raiz FROM pipeline_origen WHERE trabajo_id = $1", [j.trabajo_id])
  assert.deepEqual(o.rows[0], { etapa: 'h5p', carpeta_raiz: CARPETA })
  respuestaN8n = { estado: 200, cuerpo: { ok: true } }
})

test('H5P: una sola corrida a la vez, el 409 de n8n y los fallos se explican y no dejan bloqueado el curso, y sin configurar da 503', async () => {
  const ana = await entrar('ana@u.co')
  assert.equal((await ana('POST', '/proyectos/curso-h/pipeline/h5p', { maximo: 3 })).status, 409) // la anterior sigue en curso (sin aviso de fin)
  // se da por terminada con el aviso firmado
  const o = (await pool.query("SELECT trabajo_id FROM pipeline_origen WHERE propietario_id = $1 AND proyecto_id = 'curso-h' AND etapa = 'h5p'", [ids.ana])).rows[0].trabajo_id
  const f = (s) => new Date(Date.now() - 30 * 1000 + s * 1000).toISOString()
  const comun = { etapa: 'h5p', trabajo_id: o, proyecto_id: 'curso-h', ejecucion_id: 'ej-n8n-77' }
  assert.equal((await firmado({ evento_id: 'h-h-ini-0001', evento: 'h5p_inicio', ...comun, secuencia: 1, fecha_evento: f(1), maximo: 7, plan: { a_generar: [], omitidas: [] } })).status, 200)
  assert.equal((await firmado({ evento_id: 'h-h-fin-0001', evento: 'h5p_fin', ...comun, secuencia: 2, fecha_evento: f(2), resumen: { generados: 0, errores: 0, omitidos: 0 } })).status, 200)
  respuestaN8n = { estado: 409, cuerpo: { error: 'ya hay una ejecución' } }
  let r = await ana('POST', '/proyectos/curso-h/pipeline/h5p', { maximo: 3 })
  assert.equal(r.status, 409); assert.equal((await r.json()).ya, true)
  respuestaN8n = { estado: 500, cuerpo: { error: 'boom' } }
  assert.equal((await ana('POST', '/proyectos/curso-h/pipeline/h5p', { maximo: 3 })).status, 502)
  const guardada = config.n8nH5pUrl
  config.n8nH5pUrl = ''
  assert.equal((await ana('POST', '/proyectos/curso-h/pipeline/h5p', { maximo: 3 })).status, 503)
  assert.equal((await (await ana('GET', '/proyectos/curso-h/pipeline')).json()).puedeGenerarH5p, false)
  config.n8nH5pUrl = guardada
  respuestaN8n = { estado: 200, cuerpo: { ok: true } }
  assert.equal((await ana('POST', '/proyectos/curso-h/pipeline/h5p', { maximo: 3 })).status, 202) // los fallos no dejaron bloqueado el curso
  const beto = await entrar('beto@u.co')
  assert.equal((await beto('POST', '/proyectos/curso-h/pipeline/h5p', { maximo: 3 })).status, 403) // curso ajeno
})

test('matrices: la orden lleva formación y guiones por unidad; sin guiones no sale, y el 400 de n8n se explica; el ack trae ejecucion_id', async () => {
  const ana = await entrar('ana@u.co')
  const c = curso('curso-g'); c.guionesUnidad = { 2: { fecha: 1, archivos: [{ nombre: 'G', tema: 1, url: 'https://docs.google.com/document/d/solo2abcdefgh' }] } }
  assert.equal((await ana('PUT', '/proyectos/curso-g', c)).status, 200)
  const antes = recibidas.length
  const sin = await ana('POST', '/proyectos/curso-g/pipeline/matrices', { unidades: [1, 2] }) // la 1 está aprobada pero no tiene guiones
  assert.equal(sin.status, 400); assert.match((await sin.json()).error, /guiones.*: 1\./)
  assert.equal(recibidas.length, antes)
  respuestaN8n = { estado: 400, cuerpo: { error: 'Falta la lista de guiones de la unidad 2' } }
  const r400 = await ana('POST', '/proyectos/curso-g/pipeline/matrices', { unidades: [2] })
  assert.equal(r400.status, 400); assert.match((await r400.json()).error, /El generador rechazó la orden: Falta la lista de guiones/)
  assert.equal((await origenes('ana', 'curso-g')).length, 0) // no quedó bloqueado
  // la unidad 2 ya tiene una variante elegida por Praxia: viaja en la orden para que la matriz diga qué plantilla usa cada recurso
  await pool.query("INSERT INTO asignacion_variantes (propietario_id, proyecto_id, codigo, unidad, id_catalogo, id_base, categoria, formacion, plantilla, estado) VALUES ($1, 'curso-g', 'U2-T1-R1', 2, 'G-09-A', 'G-09', 'G-09', 'profesional', 'g-09-pro-v03', 'asignada')", [ids.ana])
  respuestaN8n = { estado: 200, cuerpo: { ok: true, ejecucion_id: 'ej-mat-9' } }
  const ok = await ana('POST', '/proyectos/curso-g/pipeline/matrices', { unidades: [2] })
  assert.equal(ok.status, 202); assert.equal((await ok.json()).ejecucion_id, 'ej-mat-9')
  assert.deepEqual(recibidas.at(-1).unidades_detalle, [{ numero: 2, formacion: 'Profesional', guiones: [{ tema: 1, nombre: 'G', url: 'https://docs.google.com/document/d/solo2abcdefgh' }], asignaciones: [{ codigo: 'U2-T1-R1', categoria: 'G-09', id_catalogo: 'G-09-A', formacion: 'profesional', plantilla: 'g-09-pro-v03' }] }]) // sin formación en el guion: la del curso
  respuestaN8n = { estado: 200, cuerpo: { ok: true } }
})

test('las direcciones se leen de «Conexión n8n» (tabla configuracion) y, si no hay, del .env; el administrador las guarda por la ruta de configuración', async () => {
  const { Q } = await import('../src/consultas.js')
  const ana = await entrar('ana@u.co')
  assert.equal((await ana('PUT', '/proyectos/curso-c', curso('curso-c'))).status, 200)
  const antes = recibidas.length
  // Una dirección guardada en la configuración manda sobre la del .env: aquí apunta a un puerto sin nadie, así que la orden falla.
  await pool.query(Q.configGuardar, ['n8n.matrices', 'http://127.0.0.1:1/otra'])
  assert.equal((await ana('POST', '/proyectos/curso-c/pipeline/matrices', { unidades: [1], forzar: true })).status, 502)
  assert.equal(recibidas.length, antes)
  // Borrada la de la configuración, vuelve la del .env
  await pool.query(Q.configBorrar, ['n8n.matrices'])
  assert.equal((await ana('POST', '/proyectos/curso-c/pipeline/matrices', { unidades: [1], forzar: true })).status, 202)
  // Sin ninguna, la función queda desactivada y la pantalla lo sabe
  const guardada = config.n8nH5pUrl
  config.n8nH5pUrl = ''
  assert.equal((await (await ana('GET', '/proyectos/curso-c/pipeline')).json()).puedeGenerarH5p, false)
  await pool.query(Q.configGuardar, ['n8n.h5p', 'https://n8n.ejemplo.edu.co/webhook/h5p'])
  assert.equal((await (await ana('GET', '/proyectos/curso-c/pipeline')).json()).puedeGenerarH5p, true)
  await pool.query(Q.configBorrar, ['n8n.h5p'])
  config.n8nH5pUrl = guardada
  // La ruta del administrador acepta y devuelve las dos direcciones nuevas; una docente no puede cambiarlas
  const admin = await entrar('admin@u.co')
  assert.equal((await admin('PUT', '/config/n8n', { matrices: 'https://n8n.ejemplo.edu.co/webhook/m', h5p: 'https://n8n.ejemplo.edu.co/webhook/h' })).status, 200)
  const c = await (await admin('GET', '/config/n8n')).json()
  assert.deepEqual([c.matrices, c.h5p], ['https://n8n.ejemplo.edu.co/webhook/m', 'https://n8n.ejemplo.edu.co/webhook/h'])
  assert.equal((await admin('PUT', '/config/n8n', { matrices: 'http://inseguro.test/x' })).status, 400)
  assert.equal((await (await entrar('beto@u.co'))('PUT', '/config/n8n', { matrices: 'https://n8n.ejemplo.edu.co/webhook/x' })).status, 403)
  assert.equal((await admin('PUT', '/config/n8n', { matrices: '', h5p: '', preparacion: '' })).status, 200)
  assert.deepEqual(await (await admin('GET', '/config/n8n')).json(), { syllabus: '', guiones: '', matrices: '', h5p: '', publicar: '', preparacion: '', rubricas: '', auditor: '', compartir_carpeta: '', evaluaciones: '', evaluaciones_explorar: '', pruebas_plantillas: false, videos_activo: false })
})

test('H5P: el máximo es opcional; sin él Praxia no lo envía a n8n (lo define n8n) y con él lo reenvía', async () => {
  const ana = await entrar('ana@u.co')
  assert.equal((await ana('PUT', '/proyectos/curso-x', curso('curso-x'))).status, 200)
  const mat = await ana('POST', '/proyectos/curso-x/pipeline/matrices', { unidades: [1] })
  assert.equal(mat.status, 202)
  const tm = (await mat.json()).trabajo_id
  const f = (s) => new Date(Date.now() - 60 * 1000 + s * 1000).toISOString()
  assert.equal((await firmado({ evento_id: 'x-m-fin-0001', evento: 'matrices_fin', etapa: 'matrices', trabajo_id: tm, proyecto_id: 'curso-x', ejecucion_id: 'ej-x', secuencia: 1, fecha_evento: f(1),
    resultados: [{ unidad: 1, formacion: 'Tecnológico', resultado: 'creada', matriz: { id: 'MX1', url: 'https://docs.google.com/spreadsheets/d/mx1abcdefgh/edit', nombre: 'M' }, filas: [] }] })).status, 200)
  respuestaN8n = { estado: 200, cuerpo: { ok: true } }
  const r = await ana('POST', '/proyectos/curso-x/pipeline/h5p', {})
  assert.equal(r.status, 202)
  const enviado = recibidas.at(-1)
  assert.equal('maximo' in enviado, false); assert.equal(enviado.reintentar_errores, false)
  assert.equal((await ana('POST', '/proyectos/curso-x/pipeline/h5p', { maximo: 0 })).status, 400) // si viene, se valida
}) 

test('regenerar: la orden lleva solo «regenerar» (sin unidades), valida estado/plantilla/códigos, conserva el enlace hasta el aviso y el POR_REVISAR nuevo reemplaza el contenido', async () => {
  const ana = await entrar('ana@u.co')
  assert.equal((await ana('PUT', '/proyectos/curso-rg', curso('curso-rg'))).status, 200)
  const mat = await ana('POST', '/proyectos/curso-rg/pipeline/matrices', { unidades: [1] })
  const tm = (await mat.json()).trabajo_id
  const f = (s) => new Date(Date.now() - 600 * 1000 + s * 1000).toISOString()
  assert.equal((await firmado({ evento_id: 'rg-m-fin-0001', evento: 'matrices_fin', etapa: 'matrices', proyecto_id: 'curso-rg', ejecucion_id: 'ej-rg-m', trabajo_id: tm, origen_trabajo_id: tm, secuencia: 1, fecha_evento: f(1),
    resultados: [{ unidad: 1, formacion: 'Tecnológico', resultado: 'creada', matriz: { id: 'MR1', url: 'https://docs.google.com/spreadsheets/d/mr1abcdefgh/edit', nombre: 'M' }, filas: [] }] })).status, 200)
  respuestaN8n = { estado: 200, cuerpo: { ok: true } }
  const gen = await ana('POST', '/proyectos/curso-rg/pipeline/h5p', {})
  assert.equal(gen.status, 202)
  const t = (await gen.json()).trabajo_id
  const ENL = 'https://drive.google.com/file/d/archivoViejo123/view'
  let sec = 1
  const aviso = (id, codigo, estado, extra = {}) => firmado({ evento_id: 'rg-r-' + id + '-' + estado + '-' + (++sec), evento: 'h5p_recurso', etapa: 'h5p', trabajo_id: t, proyecto_id: 'curso-rg', ejecucion_id: 'ej-rg', secuencia: sec, fecha_evento: f(sec), unidad: 1, id, codigo, estado, ...extra })
  assert.equal((await aviso('r1', 'U1-T1-R1', 'GENERADO', { plantilla: 'quiz', enlace_recurso: ENL, contenido: { v: 'viejo' } })).status, 200)
  assert.equal((await aviso('r2', 'U1-T1-R2', 'ERROR', { plantilla: 'quiz', observaciones: 'x' })).status, 200)
  assert.equal((await aviso('r3', 'U1-T1-R3', 'PENDIENTE')).status, 200) // sin plantilla ni avance
  assert.equal((await aviso('r4', 'U1-T1-R4', 'EN_PROCESO', { plantilla: 'quiz' })).status, 200)
  assert.equal((await firmado({ evento_id: 'rg-fin-0001', evento: 'h5p_fin', etapa: 'h5p', trabajo_id: t, proyecto_id: 'curso-rg', ejecucion_id: 'ej-rg', secuencia: 99, fecha_evento: f(99), resumen: {} })).status, 200)
  await pool.query("UPDATE pipeline_recursos SET contenido_editado_en = now() WHERE proyecto_id = 'curso-rg' AND id = 'r1'").catch(() => {})
  // validaciones
  assert.equal((await ana('POST', '/proyectos/curso-rg/pipeline/h5p', { regenerar: [] })).status, 400)
  assert.equal((await ana('POST', '/proyectos/curso-rg/pipeline/h5p', { regenerar: ['cualquiera'] })).status, 400)
  const antes = recibidas.length
  for (const malo of ['U1-T1-R3', 'U1-T1-R4', 'U1-T1-R9']) { // pendiente, en proceso, inexistente/ajeno
    const r = await ana('POST', '/proyectos/curso-rg/pipeline/h5p', { regenerar: ['U1-T1-R1', malo] })
    assert.equal(r.status, 409); assert.deepEqual((await r.json()).invalidos, [malo])
  }
  assert.equal(recibidas.length, antes)
  // lanzar
  const ok = await ana('POST', '/proyectos/curso-rg/pipeline/h5p', { regenerar: ['U1-T1-R1', 'U1-T1-R2'] })
  assert.equal(ok.status, 202)
  const j = await ok.json()
  assert.deepEqual(recibidas.at(-1), { trabajo_id: j.trabajo_id, proyecto_id: 'curso-rg', carpeta_raiz: CARPETA, programa: 'P', curso: 'Curso curso-rg', regenerar: ['U1-T1-R1', 'U1-T1-R2'], reintentar_errores: false })
  const fila = async (id) => (await pool.query("SELECT estado, enlace_recurso, contenido, contenido_editado_en FROM pipeline_recursos WHERE proyecto_id = 'curso-rg' AND id = $1", [id])).rows[0]
  let r1 = await fila('r1')
  assert.equal(r1.estado, 'EN_PROCESO'); assert.equal(r1.enlace_recurso, ENL); assert.deepEqual(r1.contenido, { v: 'viejo' })
  assert.equal((await ana('POST', '/proyectos/curso-rg/pipeline/h5p', { regenerar: ['U1-T1-R1'] })).status, 409) // ya hay una corrida / ya en proceso
  // el aviso nuevo POR_REVISAR reemplaza el contenido, descarta lo editado y conserva el enlace
  const nuevo = (id, codigo, extra) => firmado({ evento_id: 'rg-n-' + id + '-0001', evento: 'h5p_recurso', etapa: 'h5p', trabajo_id: j.trabajo_id, proyecto_id: 'curso-rg', ejecucion_id: 'ej-rg2', secuencia: 1, fecha_evento: new Date(Date.now() + 5000).toISOString(), unidad: 1, id, codigo, ...extra })
  assert.equal((await nuevo('r1', 'U1-T1-R1', { estado: 'POR_REVISAR', plantilla: 'quiz', contenido: { v: 'nuevo' } })).status, 200)
  r1 = await fila('r1')
  assert.equal(r1.estado, 'POR_REVISAR'); assert.deepEqual(r1.contenido, { v: 'nuevo' }); assert.equal(r1.enlace_recurso, ENL); assert.equal(r1.contenido_editado_en, null)
})

test('conservar: la orden lleva conservar:true y forzar:false; la matriz «actualizada» cuenta como lista', async () => {
  const ana = await entrar('ana@u.co')
  assert.equal((await ana('PUT', '/proyectos/curso-cs', curso('curso-cs'))).status, 200)
  const t1 = (await (await ana('POST', '/proyectos/curso-cs/pipeline/matrices', { unidades: [1] })).json()).trabajo_id
  const f = (s) => new Date(Date.now() - 600 * 1000 + s * 1000).toISOString()
  const URL = 'https://docs.google.com/spreadsheets/d/m1abcdefgh/edit'
  const fin = (id, t, resultado, sec) => firmado({ evento_id: id, evento: 'matrices_fin', etapa: 'matrices', proyecto_id: 'curso-cs', ejecucion_id: 'ej-cs', trabajo_id: t, origen_trabajo_id: t, secuencia: sec, fecha_evento: f(sec),
    resultados: [{ unidad: 1, formacion: 'Tecnológico', resultado, matriz: { id: 'M1', url: URL }, filas: [] }] })
  assert.equal((await fin('cs-fin-0001', t1, 'creada', 1)).status, 200)
  const r = await ana('POST', '/proyectos/curso-cs/pipeline/matrices', { unidades: [1], forzar: true, conservar: true })
  assert.equal(r.status, 202)
  assert.equal(recibidas.at(-1).conservar, true); assert.equal(recibidas.at(-1).forzar, false)
  const cuerpo = await r.json(); assert.equal(cuerpo.conservar, true)
  assert.equal((await fin('cs-fin-0002', cuerpo.trabajo_id, 'actualizada', 2)).status, 200)
  assert.equal((await ana('POST', '/proyectos/curso-cs/pipeline/matrices', { unidades: [1], conservar: 'si' })).status, 400)
  respuestaN8n = { estado: 200, cuerpo: { ok: true } }
  assert.equal((await ana('POST', '/proyectos/curso-cs/pipeline/h5p', {})).status, 202) // «actualizada» cuenta como lista para lanzar H5P
})

test('actividades sin asignar: un recurso «con actividad» (…-A) sin su U#-T#-A# se detecta; las alertas del flujo de preparación se leen de la respuesta', async () => {
  const { actividadesSinAsignar } = await import('../src/pipeline/lanzar.js')
  const { alertasDe } = await import('../src/pipeline/preparacion.js')
  const filas = [{ codigo: 'U1-T1-R2', id_catalogo: 'G-09-A' }, { codigo: 'U1-T1-A2', id_catalogo: 'ACT-G-01' }, { codigo: 'U1-T1-R4', id_catalogo: 'G-09-A' }, { codigo: 'U1-T1-R1', id_catalogo: 'G-01-C' }, { codigo: 'U1-PRES', id_catalogo: 'G-13-C' }]
  assert.deepEqual(actividadesSinAsignar(filas), ['U1-T1-R4'])
  assert.deepEqual(actividadesSinAsignar([]), [])
  assert.deepEqual(alertasDe(JSON.stringify({ ok: true, avisos: ['Unidad 1, U1-T4-A6: ALERTA la actividad «X» no coincide…', 'Unidad 1, U1-T3-A2: «Y» se tomó como ACT-E-11-DOC'] })), ['Unidad 1, U1-T4-A6: ALERTA la actividad «X» no coincide…'])
  assert.deepEqual(alertasDe('no es json'), [])
})

test('volver a generar una matriz (forzar) espera a que termine la corrida de H5P del curso; generar sin forzar no espera', async () => {
  const ana = await entrar('ana@u.co')
  respuestaN8n = { estado: 200, cuerpo: { ok: true } }
  assert.equal((await ana('PUT', '/proyectos/curso-x', curso('curso-x'))).status, 200)
  const { Q } = await import('../src/consultas.js')
  await pool.query(Q.pipeOrigenGuardar, [crypto.randomUUID(), ids.ana, 'curso-x', CARPETA, 'h5p', null]) // una corrida de H5P recién lanzada
  const antes = recibidas.length
  const r = await ana('POST', '/proyectos/curso-x/pipeline/matrices', { unidades: [1], forzar: true })
  assert.equal(r.status, 409)
  const j = await r.json()
  assert.equal(j.h5p_en_curso, true)
  assert.match(j.error, /Espere a que termine/)
  assert.equal(recibidas.length, antes) // no se molestó a n8n
  const g = await ana('POST', '/proyectos/curso-x/pipeline/matrices', { unidades: [1] })
  assert.equal(g.status, 202)
})