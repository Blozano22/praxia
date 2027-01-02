// Cursos que pasan SIN PLANTILLAS (src/pipeline/sin-plantillas.js + sql/084): la excepción la pone solo la administración y solo en Educación continua; la matriz se arma sin
// repartir variantes; cada recurso espera su diseño y, al elegírselo, se genera solo ese; la actividad sale con él o aparte; al quitarla vuelve el paso de siempre.
// El n8n simulado rechaza Educación continua en la preparación, como el real. Las migraciones las corre un dueño que no es superusuario y la app entra con su propio usuario.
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
const PUERTO_PG = 59517
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ova-pg-sinpl-'))
const servidorPg = new EmbeddedPostgres({ databaseDir: dir, user: 'postgres', password: 'duenio', port: PUERTO_PG, persistent: false })
const CLAVE = 'ClaveSegura123'
const SECRETO = 'secreto-de-prueba-sin-plantillas-0123456789'
const CARPETA = 'https://drive.google.com/drive/folders/carpetaDiplomado1'
const EDC = 'educacion-continua'
const SQL = path.join(aqui, '..', 'sql')
const ARCHIVOS = fs.readdirSync(SQL).filter((f) => f.endsWith('.sql')).sort()

let dueno, pool, servidor, base, n8n, ana, dina, gala, coco
const ids = {}, ordenes = { matrices: [], h5p: [], preparacion: [] }
let falloH5p = false, prepara = null, rechaza = 400 // prepara: qué recursos pide la preparación (null = rechaza la formación, con ese código)

const migrar = async (lista) => { for (const f of lista) await dueno.query(fs.readFileSync(path.join(SQL, f), 'utf8')) }
const firmar = (cuerpo) => { const fecha = String(Math.floor(Date.now() / 1000)); return { 'content-type': 'application/json', 'x-praxia-fecha': fecha, 'x-praxia-firma': crypto.createHmac('sha256', SECRETO).update(fecha + '.' + cuerpo).digest('hex') } }

before(async () => {
  await servidorPg.initialise(); await servidorPg.start(); await servidorPg.createDatabase('ova')
  const raiz = new pg.Client({ connectionString: `postgres://postgres:duenio@localhost:${PUERTO_PG}/ova` })
  await raiz.connect()
  await raiz.query("CREATE ROLE dueno_app LOGIN PASSWORD 'dueno' NOSUPERUSER NOBYPASSRLS")
  await raiz.query("CREATE ROLE ova_app LOGIN PASSWORD 'appclave' NOSUPERUSER NOBYPASSRLS")
  await raiz.query('ALTER DATABASE ova OWNER TO dueno_app'); await raiz.query('ALTER SCHEMA public OWNER TO dueno_app')
  await raiz.end()
  dueno = new pg.Client({ connectionString: `postgres://dueno_app:dueno@localhost:${PUERTO_PG}/ova` })
  await dueno.connect()
  await migrar(ARCHIVOS); await migrar(ARCHIVOS) // volver a migrar todo no rompe nada
  for (const [c, tipo] of [['ACT-G-03', 'actividad'], ['ACT-G-05', 'actividad'], ['G-13', 'recurso']]) { // G-04 y G-11 ya vienen con el esquema
    await dueno.query("INSERT INTO plantilla_categorias (id, nombre, tipo) VALUES ($1, 'Categoría ' || $1, $2) ON CONFLICT DO NOTHING", [c, tipo])
    await dueno.query('INSERT INTO plantilla_categoria_formacion (categoria, formacion) VALUES ($1, $2) ON CONFLICT DO NOTHING', [c, EDC])
  }

  n8n = http.createServer((req, res) => {
    const partes = []
    req.on('data', (c) => partes.push(c))
    req.on('end', async () => {
      const cuerpo = JSON.parse(Buffer.concat(partes).toString('utf8') || '{}'), cual = req.url.split('/').pop()
      const responder = (estado, obj) => { res.writeHead(estado, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)) }
      ordenes[cual].push(cuerpo)
      if (cual === 'preparacion') {
        if (!prepara) return responder(rechaza, { ok: false, errores: ['La formación no es válida: ' + cuerpo.formacion] })
        const c = JSON.stringify({ trabajo_id: cuerpo.trabajo_id, formacion: cuerpo.formacion, forzar: cuerpo.forzar, recursos: prepara })
        const r = await fetch(base + '/api/n8n/asignaciones/pedir', { method: 'POST', headers: firmar(c), body: c })
        return responder(r.ok ? 200 : 500, { ok: r.ok })
      }
      responder(cual === 'h5p' && falloH5p ? 500 : 200, { ok: true })
    })
  }).listen(0)
  const web = 'http://127.0.0.1:' + n8n.address().port + '/webhook/'
  process.env.DATABASE_URL = `postgres://ova_app:appclave@localhost:${PUERTO_PG}/ova`
  process.env.JWT_SECRET = crypto.randomBytes(48).toString('hex')
  process.env.PRUEBAS_PLANTILLAS = '0'
  process.env.N8N_EVENTOS_SECRETO = SECRETO
  process.env.N8N_PREPARACION_URL = web + 'preparacion'
  process.env.N8N_MATRICES_URL = web + 'matrices'
  process.env.N8N_H5P_URL = web + 'h5p'
  process.env.LIMITE_LANZAR_PIPELINE = '500'
  process.env.LIMITE_LOGIN = '1000'
  const { crearApp } = await import('../src/app.js')
  const db = await import('../src/db.js')
  const { hashClave } = await import('../src/seguridad.js')
  const { Q } = await import('../src/consultas.js')
  pool = db.pool
  for (const [nombre, rol] of [['ana', 'docente'], ['dina', 'disenador'], ['gala', 'admin'], ['coco', 'coordinador']]) ids[nombre] = (await pool.query(Q.usuarioCrear, [nombre, nombre + '@u.co', await hashClave(CLAVE), [rol]])).rows[0].id
  servidor = crearApp().listen(0)
  base = 'http://127.0.0.1:' + servidor.address().port
  const entrar = async (nombre, propietario) => {
    const r = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-ova': '1' }, body: JSON.stringify({ correo: nombre + '@u.co', clave: CLAVE }) })
    const h = { cookie: (r.headers.get('set-cookie') || '').split(';')[0], 'x-ova': '1', 'content-type': 'application/json', ...(propietario ? { 'x-propietario': propietario } : {}) }
    return async (metodo, ruta, cuerpo) => { const x = await fetch(base + '/api/proyectos/' + ruta, { method: metodo, headers: h, body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo) }); return { estado: x.status, ...(await x.json().catch(() => ({}))) } }
  }
  ana = await entrar('ana'); dina = await entrar('dina', ids.ana); gala = await entrar('gala', ids.ana); coco = await entrar('coco')
})
after(async () => {
  servidor && servidor.close()
  n8n && n8n.close()
  pool && (await pool.end())
  dueno && (await dueno.end())
  await servidorPg.stop()
  fs.rmSync(dir, { recursive: true, force: true })
})

// ---- el curso: un diplomado por módulos cuyos guiones traen la formación que decía el Syllabus
const guion = (u, t) => ({ nombre: 'Guion tema ' + t, tema: t, url: 'https://docs.google.com/document/d/u' + u + 'g' + t + 'abcdefghij/edit', aprobado: true, info: { nivel: 'Especialización' } })
const curso = (id, nivel) => ({ id, programa: 'Diplomado', curso: 'Curso ' + id, creado: Date.now(), agrupacion: 'modulo', carpetaUrl: CARPETA, recursos: [], guiones: [], info: { nivel },
  syllabus: { estado: 'listo', mensaje: '', documentos: [1, 2].map((u) => ({ unidad: u, nombre: 'Módulo ' + u, url: 'https://docs.google.com/document/d/g' + u + 'abcdefghij', aprobado: true, visto: true, temas: [] })) },
  guionesUnidad: { 1: { fecha: 1, archivos: [guion(1, 1), guion(1, 2)] }, 2: { fecha: 1, archivos: [guion(2, 1)] } } })
// Así llegan de n8n las filas de una matriz sin plantillas: con su tipo (id_base) y sin «Plantilla usada».
const rec = (codigo, base_, mas = {}) => ({ id: base_ + '-A', id_base: base_, variante: 'A', codigo, tema: Number((/-T(\d+)/.exec(codigo) || [0, 0])[1]), formato: base_, titulo: 'Recurso ' + codigo, con_actividad: true, generador: 'H5P', estado: 'PENDIENTE', enlace_guion: 'https://docs.google.com/document/d/u1g1abcdefghij/edit', ...mas })
const FILAS = [rec('U1-PRES', 'G-13', { id: 'G-13-C', variante: 'C', con_actividad: false }), rec('U1-T1-R1', 'G-11'), rec('U1-T1-R2', 'G-11'), rec('U1-T2-R1', 'G-04'), rec('U1-T2-R2', 'G-05', { formato: 'Video académico', generador: 'Videos' }), rec('U1-T2-R3', 'SIN ID')]
let reloj = 0
const avisar = async (id, orden, cuerpo) => {
  const c = JSON.stringify({ evento_id: 'aviso-' + (++reloj) + '-prueba', proyecto_id: id, trabajo_id: orden.trabajo_id, ejecucion_id: 'ej-' + orden.trabajo_id, secuencia: reloj, fecha_evento: new Date(Date.now() + reloj).toISOString(), ...cuerpo })
  const r = await fetch(base + '/api/n8n/eventos', { method: 'POST', headers: firmar(c), body: c })
  assert.equal(r.status, 200, await r.text())
}
const matrizLista = (id, unidad, filas) => avisar(id, ordenes.matrices.at(-1), { evento: 'matrices_fin', etapa: 'matrices', resultados: [{ unidad, resultado: 'creada', formacion: 'Educación continua', matriz: { id: 'M' + unidad, url: 'https://docs.google.com/spreadsheets/d/m1abcdefgh/edit', nombre: 'M' }, filas }] })
const recurso = (id, codigo, mas) => avisar(id, ordenes.h5p.at(-1), { evento: 'h5p_recurso', etapa: 'h5p', unidad: 1, id: codigo, codigo, ...mas })
const terminar = (id) => avisar(id, ordenes.h5p.at(-1), { evento: 'h5p_fin', etapa: 'h5p', resumen: {} })
const asignada = async (id, codigo) => (await pool.query('SELECT categoria, id_catalogo, formacion, plantilla, estado, motivo, repetida FROM asignacion_variantes WHERE proyecto_id = $1 AND codigo = $2', [id, codigo])).rows[0]
const guardada = async (id, codigo) => (await pool.query('SELECT estado, estado_previo, plantilla, plantilla_pendiente, observaciones FROM pipeline_recursos WHERE proyecto_id = $1 AND codigo = $2', [id, codigo])).rows[0]
const ver = async (quien, id, codigo) => (await quien('GET', id + '/pipeline')).recursos.find((x) => x.codigo === codigo)
const cambiar = (quien, id, codigo, plantilla) => quien('POST', id + '/pipeline/variantes/cambiar', { codigo, plantilla })
const disenos = async (lista) => {
  for (const [nombre, categoria, formacion = EDC, estado = 'aprobada', calificable = null] of lista) {
    await dueno.query("INSERT INTO plantilla_subidas (nombre, html_crudo, html, subida_nombre, formacion, calificable) VALUES ($1, 'x', 'x', 'prueba', $2, $3)", [nombre, formacion, calificable])
    await dueno.query('INSERT INTO plantilla_categoria (plantilla, categoria) VALUES ($1, $2)', [nombre, categoria])
    await dueno.query("INSERT INTO plantilla_historial (plantilla, estado, observacion, usuario_nombre) VALUES ($1, $2, 'ok', 'Dina')", ['pub-' + nombre, estado])
  }
}
// Lo que dice la página del curso en «Seguimiento».
const enSeguimiento = async (quien, id) => { const r = await quien('GET', '../trazabilidad/' + ids.ana + '/' + id); assert.equal(r.estado, 200); return r.sinPlantillas }
const aDiseno = async (id) => {
  await dueno.query("SELECT set_config('app.usuario_id', $1, false)", [ids.ana])
  await dueno.query("INSERT INTO curso_diseno (propietario_id, proyecto_id, estado, enviado_por) VALUES ($1, $2, 'asignado', $1)", [ids.ana, id])
  await dueno.query('INSERT INTO curso_disenadores (propietario_id, proyecto_id, disenador_id) VALUES ($1, $2, $3)', [ids.ana, id, ids.dina])
}

test('sin la excepción, un curso de Educación continua se queda en la matriz, como hasta ahora', async () => {
  assert.equal((await ana('PUT', 'dip', curso('dip', 'Educación continua'))).estado, 200)
  const r = await ana('POST', 'dip/pipeline/matrices', { unidades: [1] })
  assert.equal(r.estado, 409); assert.match(r.error, /^No se generó la matriz: Todavía no hay plantillas de Educación continua .*«Seguimiento»/); assert.equal(r.preparacion, 'error') // dice por dónde seguir, no que lo intente otra vez
  assert.equal(ordenes.preparacion.length, 1); assert.equal(ordenes.matrices.length, 0)
  assert.deepEqual((await ana('GET', 'dip/pipeline')).sinPlantillas, { activo: false, puede: false })
  assert.deepEqual((await gala('GET', 'dip/pipeline')).sinPlantillas, { activo: false, puede: true, esperan: false })
  rechaza = 500 // si n8n falla por otra cosa, el mensaje de siempre
  const otro = await ana('POST', 'dip/pipeline/matrices', { unidades: [1] }); assert.equal(otro.estado, 409); assert.match(otro.error, /La preparación del curso falló \(HTTP 500\)/)
  rechaza = 400
})

test('en «Seguimiento» se le ofrece a la administración, que no siempre abre el contenido de un curso ajeno, y a nadie más', async () => {
  assert.deepEqual(await enSeguimiento(gala, 'dip'), { activo: false }); assert.equal(await enSeguimiento(coco, 'dip'), null)
  assert.equal((await ana('PUT', 'esp', curso('esp', 'Especialización'))).estado, 200); assert.equal(await enSeguimiento(gala, 'esp'), null)
})

test('la pone solo la administración y solo en Educación continua; queda en el historial una vez', async () => {
  const poner = (quien, id, cuerpo = { activo: true }) => quien('PUT', id + '/pipeline/sin-plantillas', cuerpo)
  assert.equal((await poner(ana, 'dip')).estado, 403)
  assert.equal((await poner(gala, 'dip', { activo: 'si' })).estado, 400)
  const no = await poner(gala, 'esp'); assert.equal(no.estado, 409); assert.match(no.error, /Educación continua/)
  assert.equal((await poner(gala, 'no-existe')).estado, 404)
  assert.equal((await poner(gala, 'dip')).activo, true); assert.equal((await poner(gala, 'dip')).activo, true) // dos clics: una sola vez
  assert.equal((await ana('GET', 'dip/pipeline')).sinPlantillas.activo, true); assert.equal((await ana('GET', 'esp/pipeline')).sinPlantillas.activo, false)
  assert.deepEqual(await enSeguimiento(gala, 'dip'), { activo: true }); assert.equal(await enSeguimiento(coco, 'dip'), null)
  await new Promise((r) => setTimeout(r, 200))
  const h = (await dueno.query("SELECT proyecto_id, actor_id, datos FROM curso_eventos WHERE tipo = 'sin_plantillas'")).rows
  assert.deepEqual(h, [{ proyecto_id: 'dip', actor_id: ids.gala, datos: { activo: true } }])
})

test('con la excepción la matriz se pide sin preparar: con la formación del curso (no la de los guiones), sin plantillas y sin avisos', async () => {
  const antes = ordenes.preparacion.length
  const r = await ana('POST', 'dip/pipeline/matrices', { unidades: [1] })
  assert.equal(r.estado, 202); assert.equal(r.avisos, undefined); assert.equal(ordenes.preparacion.length, antes)
  const [d] = ordenes.matrices.at(-1).unidades_detalle
  assert.equal(d.formacion, 'Educación continua'); assert.deepEqual(d.asignaciones, []); assert.equal(d.guiones.length, 2)
  await matrizLista('dip', 1, FILAS)
  // las unidades sin aprobar siguen sin pasar, y el otro curso sigue preparándose
  assert.equal((await ana('POST', 'esp/pipeline/matrices', { unidades: [1] })).estado, 409); assert.equal(ordenes.preparacion.length, antes + 1)
})

test('cada recurso queda «sin plantilla» con su tipo; «Generar» no manda nada mientras no haya diseños elegidos', async () => {
  const g = await ana('GET', 'dip/pipeline'), de = (c) => g.recursos.find((x) => x.codigo === c)
  for (const c of ['U1-PRES', 'U1-T1-R1', 'U1-T2-R1', 'U1-T2-R3']) { assert.equal(de(c).estado, 'PENDIENTE'); assert.equal(de(c).sinPlantilla, true, c); assert.equal(de(c).plantillaElegida, null) }
  assert.equal(de('U1-T1-R1').idBase, 'G-11'); assert.equal(de('U1-T1-R1').sinPlantillaActividad, true); assert.equal(de('U1-PRES').sinPlantillaActividad, false)
  assert.equal(de('U1-T2-R2').actividadVideo, true); assert.equal(de('U1-T2-R2').sinPlantilla, true); assert.equal(de('U1-T2-R2').sinPlantillaActividad, false) // de un video solo se hace su actividad
  assert.deepEqual(g.completar, [])
  await aDiseno('dip')
  const r = await dina('POST', 'dip/pipeline/h5p', { unidades: [1] })
  assert.equal(r.estado, 409); assert.equal(r.sin_diseno, true); assert.match(r.error, /se genera cuando se le elige la suya/); assert.equal(ordenes.h5p.length, 0)
  assert.equal((await dina('POST', 'dip/pipeline/h5p', { regenerar: ['U1-T1-R1'] })).estado, 409) // sin diseño no se puede pedir
})

test('elegir: los diseños de su tipo y de la formación, aunque nadie le hubiera repartido ninguno; lo que no corresponde se rechaza sin dejar rastro', async () => {
  await disenos([['g-11-esp-v01', 'G-11', 'especializacion']])
  let o = await dina('GET', 'dip/pipeline/variantes/U1-T1-R1')
  assert.equal(o.estado, 200); assert.equal(o.categoria, 'G-11'); assert.equal(o.formacion, EDC); assert.equal(o.estrena, true); assert.equal(o.sinPlantillas, 'Educación continua')
  assert.deepEqual(o.opciones, []); assert.equal(o.motivo, 'sin_variantes_de_la_formacion'); assert.ok(o.categoriaNombre)
  await disenos([['g-11-edc-v01', 'G-11'], ['g-11-edc-v02', 'G-11'], ['g-11-edc-v03', 'G-11', EDC, 'revision'], ['g-04-edc-v01', 'G-04']])
  o = await dina('GET', 'dip/pipeline/variantes/U1-T1-R1')
  assert.deepEqual(o.opciones.map((x) => x.plantilla), ['g-11-edc-v01', 'g-11-edc-v02'])
  assert.equal((await dina('GET', 'dip/pipeline/variantes/U1-T2-R3')).motivo, 'tipo_sin_reconocer') // la matriz no supo de qué tipo es
  for (const [codigo, plantilla, motivo, estado] of [['U1-T1-R1', 'g-11-esp-v01', 'no_elegible', 400], ['U1-T1-R1', 'g-11-edc-v03', 'no_elegible', 400], ['U1-T1-R1', 'g-04-edc-v01', 'otra_categoria', 400], ['U1-T2-R3', 'g-11-edc-v01', 'tipo_sin_reconocer', 400], ['U1-T9-R9', 'g-11-edc-v01', 'no_existe', 404]]) {
    const r = await cambiar(dina, 'dip', codigo, plantilla); assert.equal(r.estado, estado, codigo); assert.equal(r.motivo, motivo)
  }
  assert.equal((await dueno.query("SELECT count(*)::int AS n FROM asignacion_variantes WHERE proyecto_id = 'dip'")).rows[0].n, 0); assert.equal(ordenes.h5p.length, 0)
})

test('al elegirle el diseño a un recurso se genera solo ese, con su plantilla; los demás siguen esperando', async () => {
  const r = await cambiar(dina, 'dip', 'U1-T1-R1', 'g-11-edc-v01')
  assert.equal(r.estado, 200); assert.equal(r.resultado, 'cambiada'); assert.equal(r.desde, null); assert.equal(r.primera, true); assert.equal(r.pendiente, false); assert.equal(r.regeneracion.lanzada, true)
  assert.deepEqual(ordenes.h5p.at(-1).regenerar, [{ codigo: 'U1-T1-R1', plantilla: 'g-11-edc-v01' }])
  assert.deepEqual(await asignada('dip', 'U1-T1-R1'), { categoria: 'G-11', id_catalogo: 'G-11-A', formacion: EDC, plantilla: 'g-11-edc-v01', estado: 'asignada', motivo: null, repetida: false })
  const f = await guardada('dip', 'U1-T1-R1'); assert.equal(f.estado, 'EN_PROCESO'); assert.equal(f.estado_previo, 'PENDIENTE')
  assert.equal((await guardada('dip', 'U1-T1-R2')).estado, 'PENDIENTE'); assert.equal((await ver(dina, 'dip', 'U1-T1-R2')).sinPlantilla, true)
  assert.equal((await cambiar(dina, 'dip', 'U1-T1-R1', 'g-11-edc-v02')).motivo, 'en_proceso')
  // otro del mismo tipo en el mismo módulo no repite el diseño; con otro, espera en la cola a que termine la corrida
  assert.equal((await cambiar(dina, 'dip', 'U1-T1-R2', 'g-11-edc-v01')).motivo, 'repetida')
  const cola = await cambiar(dina, 'dip', 'U1-T1-R2', 'g-11-edc-v02')
  assert.equal(cola.regeneracion.encolado, true); assert.equal((await ver(dina, 'dip', 'U1-T1-R2')).enColaRegenerar, true)

  await avisar('dip', ordenes.h5p.at(-1), { evento: 'h5p_inicio', etapa: 'h5p', plan: { a_generar: [{ id: 'G-11-A', codigo: 'U1-T1-R1' }], omitidas: [] } })
  await recurso('dip', 'U1-T1-R1', { estado: 'EN_PROCESO', plantilla: 'g-11-edc-v01' })
  await recurso('dip', 'U1-T1-R1', { estado: 'POR_REVISAR', plantilla: 'g-11-edc-v01', contenido: { titulo: 'Uno' } })
  const listo = await guardada('dip', 'U1-T1-R1'); assert.equal(listo.estado, 'POR_REVISAR'); assert.equal(listo.plantilla, 'g-11-edc-v01'); assert.equal(listo.plantilla_pendiente, null)
  await dueno.query("UPDATE pipeline_recursos SET alerta_actividad = 'No se generó la actividad' WHERE proyecto_id = 'dip' AND codigo = 'U1-T1-R1'")
  const v = await ver(dina, 'dip', 'U1-T1-R1'); assert.equal(v.sinPlantilla, false); assert.equal(v.sinPlantillaActividad, true); assert.equal(v.alertaActividad, null) // se generó sin su actividad: no es una alerta, la espera
  assert.deepEqual((await dina('GET', 'dip/pipeline')).completar, [{ codigo: 'U1-T1-R1', falta: ['bibliografia'] }]) // la actividad sin diseño no «falta»: espera
  await terminar('dip') // y sale lo que esperaba en la cola
  for (let i = 0; i < 60 && ordenes.h5p.length < 2; i++) await new Promise((x) => setTimeout(x, 50))
  assert.deepEqual(ordenes.h5p.at(-1).regenerar, [{ codigo: 'U1-T1-R2', plantilla: 'g-11-edc-v02' }])
  await recurso('dip', 'U1-T1-R2', { estado: 'ERROR', observaciones: 'Falló' }); await terminar('dip')
  assert.deepEqual((await dueno.query("SELECT datos FROM curso_eventos WHERE proyecto_id = 'dip' AND tipo = 'variante_cambiada' AND codigo = 'U1-T1-R1'")).rows, [{ datos: { plantilla: 'g-11-edc-v01', primera: true } }]) // en el historial dice «eligió», no «cambió»
})

test('si n8n no lo hace, el recurso vuelve a esperar con su diseño elegido y se puede pedir otra vez: eligiéndolo o con «Generar»', async () => {
  falloH5p = true
  const r = await cambiar(dina, 'dip', 'U1-T2-R1', 'g-04-edc-v01'); falloH5p = false
  assert.equal(r.estado, 200); assert.equal(r.regeneracion.lanzada, false)
  let f = await guardada('dip', 'U1-T2-R1'); assert.equal(f.estado, 'PENDIENTE'); assert.equal(f.plantilla_pendiente, 'g-04-edc-v01')
  const v = await ver(dina, 'dip', 'U1-T2-R1'); assert.equal(v.sinPlantilla, false); assert.equal(v.plantillaElegida, 'g-04-edc-v01')
  const [o] = (await dina('GET', 'dip/pipeline/variantes/U1-T2-R1')).opciones; assert.equal(o.actual, false); assert.equal(o.porGenerar, true)

  assert.equal((await cambiar(dina, 'dip', 'U1-T2-R1', 'g-04-edc-v01')).regeneracion.lanzada, true)
  await avisar('dip', ordenes.h5p.at(-1), { evento: 'h5p_inicio', etapa: 'h5p', plan: { a_generar: [], omitidas: [{ id: 'G-04-A', codigo: 'U1-T2-R1', motivo: 'sin_plantilla' }] } })
  f = await guardada('dip', 'U1-T2-R1'); assert.equal(f.estado, 'PENDIENTE'); assert.match(f.observaciones, /^No se regeneró: el generador no reconoció la plantilla/)
  await terminar('dip')

  const g = await dina('POST', 'dip/pipeline/h5p', { unidades: [1] }) // «Generar»: solo lo que ya tiene diseño y falta
  assert.equal(g.estado, 202); assert.deepEqual(g.regenerar, ['U1-T2-R1']); assert.equal(ordenes.h5p.at(-1).unidades, undefined)
  assert.deepEqual(ordenes.h5p.at(-1).regenerar, [{ codigo: 'U1-T2-R1', plantilla: 'g-04-edc-v01' }])
  // n8n se cayó a mitad: pasada media hora se puede volver a pedir, aunque nunca llegara a avisar con qué plantilla iba
  await dueno.query("UPDATE pipeline_recursos SET actualizado_en = now() - interval '40 minutes' WHERE proyecto_id = 'dip' AND codigo = 'U1-T2-R1'")
  await terminar('dip'); await dueno.query("UPDATE pipeline_recursos SET estado = 'EN_PROCESO', plantilla = NULL, actualizado_en = now() - interval '40 minutes' WHERE proyecto_id = 'dip' AND codigo = 'U1-T2-R1'")
  assert.equal((await dina('POST', 'dip/pipeline/h5p', { regenerar: ['U1-T2-R1'] })).estado, 202); await terminar('dip')
  // «reintentar» suma los que fallaron
  const e = await dina('POST', 'dip/pipeline/h5p', { unidades: [1], reintentarErrores: true }); assert.ok(e.regenerar.includes('U1-T1-R2')); await terminar('dip')
})

test('la actividad: se elige entre todas las de la formación; si el recurso no se ha generado sale con él, y si ya está generado se hace solo ella', async () => {
  await disenos([['act-g-03-edc-p-v1', 'ACT-G-03', EDC, 'aprobada', false], ['act-g-05-edc-c-v1', 'ACT-G-05', EDC, 'aprobada', true], ['act-g-05-esp-c-v1', 'ACT-G-05', 'especializacion', 'aprobada', true], ['g-13-edc-v01', 'G-13']])
  let o = await dina('GET', 'dip/pipeline/variantes/U1-T1-A1')
  assert.equal(o.estado, 200); assert.equal(o.deActividad, true); assert.equal(o.estrena, true); assert.equal(o.conSuRecurso, false)
  assert.deepEqual(o.opciones.map((x) => [x.plantilla, x.calificable, Boolean(x.tipo)]), [['act-g-03-edc-p-v1', false, true], ['act-g-05-edc-c-v1', true, true]])
  assert.equal((await dina('GET', 'dip/pipeline/variantes/U1-T2-A9')).motivo, 'sin_actividad')
  assert.equal((await cambiar(dina, 'dip', 'U1-T1-A1', 'act-g-05-esp-c-v1')).motivo, 'no_elegible')

  const r = await cambiar(dina, 'dip', 'U1-T1-A1', 'act-g-05-edc-c-v1') // recurso ya generado: solo la actividad
  assert.equal(r.estado, 200); assert.equal(r.regenerando, true); assert.equal(r.pendiente, false)
  const [item] = ordenes.h5p.at(-1).regenerar; assert.equal(item.codigo, 'U1-T1-R1'); assert.deepEqual(item.partes, ['actividad']); assert.equal(item.actividad_plantilla, 'act-g-05-edc-c-v1'); assert.deepEqual(item.actual.contenido, { titulo: 'Uno' })
  assert.deepEqual(await asignada('dip', 'U1-T1-A1'), { categoria: 'ACT-G-05', id_catalogo: 'ACT-G-05', formacion: EDC, plantilla: 'act-g-05-edc-c-v1', estado: 'asignada', motivo: null, repetida: false })
  await recurso('dip', 'U1-T1-R1', { estado: 'POR_REVISAR', plantilla: 'g-11-edc-v01', contenido: { titulo: 'Uno' }, actividad: { plantilla: 'act-g-05-edc-c-v1', contenido: { titulo: 'Act' } }, partes_regeneradas: ['actividad'] }); await terminar('dip')
  const hecha = await ver(dina, 'dip', 'U1-T1-R1'); assert.equal(hecha.sinPlantillaActividad, false); assert.equal(hecha.alertaActividad, null)
  assert.equal((await cambiar(dina, 'dip', 'U1-T1-A1', 'act-g-05-edc-c-v1')).resultado, 'igual')

  // en un curso nuevo, antes que el recurso: queda elegida, no se genera nada y luego va en la misma orden
  assert.equal((await ana('PUT', 'dip2', curso('dip2', 'Educación continua'))).estado, 200); assert.equal((await gala('PUT', 'dip2/pipeline/sin-plantillas', { activo: true })).estado, 200)
  assert.equal((await ana('POST', 'dip2/pipeline/matrices', { unidades: [1] })).estado, 202); await matrizLista('dip2', 1, FILAS); await aDiseno('dip2')
  const n = ordenes.h5p.length
  o = await dina('GET', 'dip2/pipeline/variantes/U1-T1-A1'); assert.equal(o.conSuRecurso, true)
  const p = await cambiar(dina, 'dip2', 'U1-T1-A1', 'act-g-03-edc-p-v1'); assert.equal(p.pendiente, true); assert.equal(p.regeneracion, null); assert.equal(ordenes.h5p.length, n)
  assert.equal((await ver(dina, 'dip2', 'U1-T1-R1')).actividadElegida, 'act-g-03-edc-p-v1')
  await cambiar(dina, 'dip2', 'U1-T1-R1', 'g-11-edc-v01')
  assert.deepEqual(ordenes.h5p.at(-1).regenerar, [{ codigo: 'U1-T1-R1', plantilla: 'g-11-edc-v01', actividad_plantilla: 'act-g-03-edc-p-v1' }]); await terminar('dip2')
  // la misma actividad puede repetirse en el módulo, con su marca
  const t = await cambiar(dina, 'dip2', 'U1-T1-A2', 'act-g-03-edc-p-v1'); assert.equal(t.estado, 200); assert.equal((await asignada('dip2', 'U1-T1-A2')).repetida, true); assert.equal((await asignada('dip2', 'U1-T1-A2')).motivo, 'variante_repetida')
})

test('de un video solo se hace su actividad: se genera al elegirle el diseño, sin esperar al video', async () => {
  const r = await cambiar(dina, 'dip2', 'U1-T2-A2', 'act-g-05-edc-c-v1')
  assert.equal(r.estado, 200); assert.equal(r.regenerando, true)
  const [item] = ordenes.h5p.at(-1).regenerar; assert.equal(item.codigo, 'U1-T2-R2'); assert.equal(item.solo_actividad, true); assert.equal(item.actividad_plantilla, 'act-g-05-edc-c-v1')
  const v = await ver(dina, 'dip2', 'U1-T2-R2'); assert.equal(v.estado, 'EN_PROCESO'); assert.equal(v.sinPlantilla, false); assert.equal(v.plantillaElegida, 'act-g-05-edc-c-v1'); await terminar('dip2')
})

test('un curso montado antes como Especialización: al ponerle la excepción suelta esas variantes y ya no salen en la matriz', async () => {
  assert.equal((await ana('PUT', 'mal', curso('mal', 'Educación continua'))).estado, 200)
  const fila = (codigo, categoria, formacion, plantilla) => dueno.query("INSERT INTO asignacion_variantes (propietario_id, proyecto_id, codigo, unidad, categoria, formacion, plantilla, estado) VALUES ($1, 'mal', $2, 1, $3, $4, $5, 'asignada')", [ids.ana, codigo, categoria, formacion, plantilla])
  await fila('U1-T1-R1', 'G-11', 'especializacion', 'g-11-esp-v01'); await fila('U1-T1-A1', 'ACT-G-05', 'especializacion', 'act-g-05-esp-c-v1'); await fila('U1-T2-R1', 'G-04', EDC, 'g-04-edc-v01')
  assert.equal((await gala('PUT', 'mal/pipeline/sin-plantillas', { activo: true })).estado, 200)
  for (const c of ['U1-T1-R1', 'U1-T1-A1']) { const x = await asignada('mal', c); assert.equal(x.estado, 'pendiente'); assert.equal(x.plantilla, null); assert.equal(x.formacion, EDC); assert.equal(x.motivo, 'sin_variantes_de_la_formacion') }
  assert.equal((await ana('POST', 'mal/pipeline/matrices', { unidades: [1] })).estado, 202)
  assert.deepEqual(ordenes.matrices.at(-1).unidades_detalle[0].asignaciones.map((a) => a.plantilla), ['g-04-edc-v01']) // la de su formación se queda
})

test('al quitarla vuelve el paso de siempre: lo elegido se conserva y lo que faltaba se reparte en la preparación', async () => {
  assert.equal((await gala('PUT', 'dip2/pipeline/sin-plantillas', { activo: false })).activo, false)
  assert.equal((await dina('GET', 'dip2/pipeline')).sinPlantillas.activo, false)
  // ya están todas las matrices que se pidieron, pero quedan recursos sin diseño: si se quitó por error, se puede volver a poner
  assert.deepEqual((await gala('GET', 'dip2/pipeline')).sinPlantillas, { activo: false, puede: true, esperan: true })
  assert.equal((await ver(dina, 'dip2', 'U1-T1-R2')).sinPlantilla, undefined)
  assert.equal((await asignada('dip2', 'U1-T1-R1')).plantilla, 'g-11-edc-v01')
  assert.deepEqual(await asignada('dip2', 'U1-T1-R2'), { categoria: 'G-11', id_catalogo: 'G-11-A', formacion: EDC, plantilla: null, estado: 'pendiente', motivo: 'sin_variantes_de_la_formacion', repetida: false })
  assert.equal(await asignada('dip2', 'U1-T2-R3'), undefined) // sin tipo no hay qué repartir
  const antes = ordenes.preparacion.length
  prepara = FILAS.slice(0, 4).map((f) => ({ codigo: f.codigo, categoria: f.id_base, id_catalogo: f.id, id_base: f.id_base }))
  const r = await gala('POST', 'dip2/pipeline/matrices', { unidades: [1], forzar: true })
  assert.equal(r.estado, 202, JSON.stringify(r)); assert.equal(ordenes.preparacion.length, antes + 1)
  const a = Object.fromEntries(ordenes.matrices.at(-1).unidades_detalle[0].asignaciones.map((x) => [x.codigo, x.plantilla]))
  assert.equal(a['U1-T1-R1'], 'g-11-edc-v01'); assert.equal(a['U1-T1-R2'], 'g-11-edc-v02'); assert.equal(a['U1-PRES'], 'g-13-edc-v01')
})

test('quitada, en «Seguimiento» se sigue ofreciendo mientras haya recursos por generar sin diseño; con todos repartidos, ya no', async () => {
  assert.equal((await ana('PUT', 'uno', { ...curso('uno', 'Educación continua'), syllabus: { ...curso('uno').syllabus, documentos: curso('uno').syllabus.documentos.slice(0, 1) } })).estado, 200)
  await gala('PUT', 'uno/pipeline/sin-plantillas', { activo: true }); assert.equal((await ana('POST', 'uno/pipeline/matrices', { unidades: [1] })).estado, 202); await matrizLista('uno', 1, FILAS.slice(1, 3))
  assert.deepEqual(await enSeguimiento(gala, 'uno'), { activo: true })
  await gala('PUT', 'uno/pipeline/sin-plantillas', { activo: false }); assert.deepEqual(await enSeguimiento(gala, 'uno'), { activo: false }); assert.equal(await enSeguimiento(coco, 'uno'), null)
  await dueno.query("UPDATE asignacion_variantes SET estado = 'asignada', plantilla = CASE codigo WHEN 'U1-T1-R1' THEN 'g-11-edc-v01' ELSE 'g-11-edc-v02' END, motivo = NULL WHERE proyecto_id = 'uno'")
  assert.equal(await enSeguimiento(gala, 'uno'), null); assert.equal((await gala('GET', 'uno/pipeline')).sinPlantillas.esperan, false)
})

test('los cursos sin la excepción siguen igual: un recurso que nadie preparó no se puede elegir y uno pendiente no se regenera', async () => {
  await dueno.query("INSERT INTO pipeline_recursos (propietario_id, proyecto_id, id, unidad, id_base, variante, tema, codigo, generador, estado, con_actividad, actualizado_en) VALUES ($1, 'esp', 'U1-T1-R1', 1, 'G-11', 'A', 1, 'U1-T1-R1', 'H5P', 'PENDIENTE', true, now())", [ids.ana])
  await aDiseno('esp')
  assert.equal((await dina('GET', 'esp/pipeline/variantes/U1-T1-R1')).motivo, 'no_existe'); assert.equal((await cambiar(dina, 'esp', 'U1-T1-R1', 'g-11-esp-v01')).motivo, 'no_existe')
  await dueno.query("UPDATE pipeline_recursos SET plantilla_pendiente = 'g-11-esp-v01' WHERE proyecto_id = 'esp'")
  assert.equal((await dina('POST', 'esp/pipeline/h5p', { regenerar: ['U1-T1-R1'] })).estado, 409)
  assert.equal((await ver(dina, 'esp', 'U1-T1-R1')).sinPlantilla, undefined)
})

test('sin la migración 084 todo sigue como antes', async () => {
  await dueno.query('ALTER TABLE curso_sin_plantillas RENAME TO guardada_aparte')
  try { const g = await dina('GET', 'dip/pipeline'); assert.equal(g.estado, 200); assert.equal(g.sinPlantillas.activo, false); assert.equal((await dina('GET', 'dip/pipeline/variantes/U1-T1-R1')).estado, 200) } finally { await dueno.query('ALTER TABLE guardada_aparte RENAME TO curso_sin_plantillas') }
})
