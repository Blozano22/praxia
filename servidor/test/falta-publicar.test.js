// «Falta publicar»: el diseñador cambió algo después de publicarlo, o lo mandó a publicar y no terminó. Los dos lados tienen que decir lo mismo:
// antes él leía «Corregido» y el auditor «Modificándose», y nadie sabía que faltaba publicar (U1-T2-R6, 31-dic-2026).
// La publicación va completa: la orden a n8n (simulado) y su aviso firmado, como en producción.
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
const PUERTO_PG = 56485
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ova-pg-fpub-'))
const servidorPg = new EmbeddedPostgres({ databaseDir: dir, user: 'postgres', password: 'duenio', port: PUERTO_PG, persistent: false })
const CLAVE = 'ClaveSegura123', SECRETO = 'secreto-de-prueba-0123456789abcdef0123456789'
const CAMBIOS = 'tiene cambios sin publicar', SIN_AVISO = 'se mandó a publicar y no hubo respuesta', SIN_ENTREGABLE = 'su entregable no se publicó'
let servidor, base, pool, dueno, n8n, motivoNoListo, paraDevolver, avisos = 0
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
  n8n = http.createServer((req, res) => {
    const partes = []
    req.on('data', (c) => partes.push(c))
    req.on('end', () => { ordenes.push(JSON.parse(Buffer.concat(partes).toString('utf8') || '{}')); res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"ok":true}') })
  }).listen(0)
  Object.assign(process.env, { DATABASE_URL: `postgres://ova_app:appclave@localhost:${PUERTO_PG}/ova`, JWT_SECRET: crypto.randomBytes(48).toString('hex'), N8N_EVENTOS_SECRETO: SECRETO, PRUEBAS_PLANTILLAS: '0', LIMITE_LOGIN: '1000',
    LIMITE_EDITAR_RECURSO: '500', LIMITE_LANZAR_PIPELINE: '500', N8N_PUBLICAR_URL: 'http://127.0.0.1:' + n8n.address().port + '/webhook/publicar' })
  const { crearApp } = await import('../src/app.js')
  const { hashClave } = await import('../src/seguridad.js')
  const { Q } = await import('../src/consultas.js')
  ;({ motivoNoListo, paraDevolver } = await import('../src/auditoria-unidades.js'))
  pool = (await import('../src/db.js')).pool
  const clave = await hashClave(CLAVE)
  for (const [n, roles] of [['ana', ['docente']], ['dina', ['disenador']], ['aura', ['auditor_unidades']], ['gala', ['auditor_general']], ['coco', ['coordinador']]]) ids[n] = (await pool.query(Q.usuarioCrear, [n, n + '@u.co', clave, roles])).rows[0].id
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
const A = '/auditoria-unidades', cur = () => A + '/cursos/' + ids.ana + '/c1', PIPE = '/proyectos/c1/pipeline', DE = () => '?propietario=' + ids.ana
const delAuditor = async (id) => (await espera(pide.aura('GET', cur()), 200)).unidades.flatMap((u) => u.recursos).find((r) => r.id === id)
const delDisenador = async (id) => (await espera(pide.dina('GET', PIPE + DE()), 200)).recursos.find((r) => r.id === id)
const delTema = async () => (await espera(pide.dina('GET', PIPE + DE()), 200)).auditoria.unidades[0].temas[0]
const abre = (id) => pide.aura('GET', PIPE + '/recursos/' + id + '/contenido' + DE())
const enLista = async () => { const f = (await espera(pide.aura('GET', A + '/mias'), 200))[0]; return [f.modificando, f.por_publicar, f.general_modificando, f.general_por_publicar] }
// «Corregidos» en la lista: los que ya puede abrir. Y lo que ve el diseñador en «Cursos asignados a mí».
const corregidos = async () => { const f = (await espera(pide.aura('GET', A + '/mias'), 200))[0]; return [f.corregidos, f.general_corregidos] }
const enDiseno = async () => { const { por_publicar: p, corregidos: c } = (await espera(pide.dina('GET', '/diseno/mios'), 200))[0].auditoria; return [p, c] }
const corregida = (id) => pide.dina('POST', A + '/proyectos/c1/recursos/' + id + '/corregida' + DE(), {})
const publica = (id) => espera(pide.dina('POST', PIPE + '/recursos/' + id + '/aprobar' + DE(), {}), 202)
const cambia = (id, que) => pool.query('UPDATE pipeline_recursos SET ' + que + " WHERE propietario_id = $1 AND proyecto_id = 'c1' AND id = $2", [ids.ana, id])
// El aviso de n8n al terminar de publicar, con el trabajo de la última orden de ese recurso (parte: 'entregable' = su actividad aparte).
async function termina(id, parte = null, estado = 'GENERADO') {
  const o = ordenes.filter((x) => x.id === id && (x.parte || null) === parte).at(-1), enlace = 'https://drive.google.com/file/d/' + id + (parte || '') + '/view'
  const c = JSON.stringify({ evento_id: 'aviso-' + ++avisos + '-prueba', proyecto_id: 'c1', trabajo_id: o.trabajo_id, etapa: 'h5p', ejecucion_id: 'publicar-' + avisos, secuencia: 1, fecha_evento: new Date().toISOString(), evento: 'h5p_recurso', unidad: 1, id, codigo: id, ...(parte ? { parte } : {}), estado,
    ...(estado === 'GENERADO' ? { enlace_recurso: enlace, observaciones: (parte ? 'Entregable' : 'H5P') + ' publicado tras revisión: ' + enlace } : { observaciones: 'Error al publicar: no se encontró la fila' }) })
  const fecha = String(Math.floor(Date.now() / 1000))
  const r = await fetch(base + '/api/n8n/eventos', { method: 'POST', headers: { 'content-type': 'application/json', 'x-praxia-fecha': fecha, 'x-praxia-firma': crypto.createHmac('sha256', SECRETO).update(fecha + '.' + c).digest('hex') }, body: c })
  assert.equal(r.status, 200, await r.text())
}
const VIDEO = 'U1-T2-R6', RECURSO = 'U1-T2-R1', ACT = { plantilla: 'act-g-08-tec-c-v1', contenido: { titulo: 'Análisis crítico', indicacion: 'Lea y responda' } }
const guardaActividad = async (id, titulo) => {
  const c = await espera(pide.dina('GET', PIPE + '/recursos/' + id + '/contenido' + DE()), 200)
  return espera(pide.dina('PUT', PIPE + '/recursos/' + id + '/contenido' + DE(), { parte: 'actividad', contenido: { ...c.actividad.contenido, titulo }, version: c.actividadEditadoEn || '' }), 200)
}
const ponFoto = (id, n) => espera(pide.dina('PUT', PIPE + '/recursos/imagen' + DE(), { recursoId: id, imagenUrl: 'https://x.co/foto' + n + '.jpg', parte: 'actividad' }), 200)
const estado = (r) => [r.auditoria.estado, r.auditoria.listo, r.auditoria.motivo, r.auditoria.porPublicar]

test('preparación: un tema con un recurso y la actividad de un video, enviado al auditor', async () => {
  const curso = { id: 'c1', programa: 'P', curso: 'Curso c1', creado: Date.now(), syllabusUrl: 'https://docs.google.com/document/d/syllabusX1234', carpetaUrl: 'https://drive.google.com/drive/folders/carpeta1',
    syllabus: { estado: 'listo', mensaje: '', documentos: [{ unidad: 1, nombre: 'Uno', url: 'https://docs.google.com/document/d/g1abcdefghij', aprobado: true, visto: true, temas: [] }] }, recursos: [], guiones: [], info: { nivel: 'Profesional' },
    guionesUnidad: { 1: { fecha: 1, archivos: [{ nombre: 'G', tema: 2, url: 'https://docs.google.com/document/d/u1g2abcdefghij', aprobado: true, info: {} }] } } }
  await espera(pide.ana('PUT', '/proyectos/c1', curso), 200)
  await espera(conMatrices(pool, 'ana@u.co', 'c1', () => pide.ana('POST', '/proyectos/c1/enviar-diseno', {})), 200)
  await espera(pide.coco('POST', '/diseno/asignar', { propietarioId: ids.ana, proyectoId: 'c1', disenadorIds: [ids.dina] }), 200)
  await espera(pide.coco('POST', A + '/asignar', { propietarioId: ids.ana, proyectoId: 'c1', auditorIds: [ids.aura] }), 200)
  await pool.query(`INSERT INTO pipeline_recursos (propietario_id, proyecto_id, id, unidad, tema, codigo, titulo, formato, generador, con_actividad, estado, plantilla, contenido, actividad, enlace_recurso, enlace_entregable, entregable_estado, entregable_actualizado_en, aprobado_en, actualizado_en)
    VALUES ($1, 'c1', $2, 1, 2, $2, 'Recurso', 'Infografía', 'H5P', true, 'GENERADO', 'g-08-tec-v01', '{"titulo":"Uno"}'::jsonb, $4::jsonb, 'https://drive.google.com/file/d/a1/view', 'https://drive.google.com/file/d/a1e/view', 'GENERADO', now(), now(), now() + interval '5 milliseconds'),
           ($1, 'c1', $3, 1, 2, $3, 'Video', 'Video académico', 'Videos', true, 'GENERADO', NULL, NULL, $4::jsonb, NULL, 'https://drive.google.com/file/d/a6/view', 'GENERADO', now(), now(), now() + interval '5 milliseconds')`, [ids.ana, RECURSO, VIDEO, JSON.stringify(ACT)])
  await pool.query("INSERT INTO videos_trabajos (propietario_id, proyecto_id, recurso_id, codigo, estado, progreso, pedido_en) VALUES ($1, 'c1', $2, $2, 'subido', 100, now())", [ids.ana, VIDEO])
  await espera(pide.dina('POST', A + '/proyectos/c1/unidades/1/enviar' + DE(), { temas: [2] }), 200)
  assert.deepEqual([estado(await delAuditor(VIDEO)), estado(await delAuditor(RECURSO))], [['sin_revisar', true, null, false], ['sin_revisar', true, null, false]])
})

test('corregido y publicado: el auditor lo puede revisar, y sabe que el video sí está generado', async () => {
  await espera(pide.aura('POST', cur() + '/recursos/' + VIDEO + '/corregir', { mensaje: 'Cambie la foto', parte: 'actividad' }), 200)
  await guardaActividad(VIDEO, 'Con la corrección')
  const r = await delAuditor(VIDEO) // con la corrección pedida sigue siendo cosa del diseñador
  assert.deepEqual(estado(r), ['correccion', false, CAMBIOS, true])
  assert.deepEqual([await enLista(), (await delTema()).faltan], [[1, 0, 0, 0], [{ codigo: VIDEO, motivo: CAMBIOS }]]) // lo está corrigiendo: se publica al devolverlo
  assert.equal((await espera(corregida(VIDEO), 200)).publicado, true)
  assert.deepEqual(estado(await delAuditor(VIDEO)), ['corregido', false, 'se está publicando', false]) // publicarse no es que falte publicar
  await termina(VIDEO, 'entregable')
  const x = await delAuditor(VIDEO)
  assert.deepEqual(estado(x), ['corregido', true, null, false])
  assert.equal((await abre(VIDEO)).estado, 200)
  assert.equal(x.video && x.video.estado, 'subido') // antes el auditor leía siempre «Video sin generar»
  assert.deepEqual([await corregidos(), await enDiseno()], [[1, 0], [0, 1]])
})

test('el diseñador cambia la foto (o un texto) después de devolverlo: los dos leen que falta publicarlo, y al publicarlo se destraba', async () => {
  for (const cambio of [() => ponFoto(VIDEO, 1), () => guardaActividad(VIDEO, 'Otro título')]) {
    await cambio()
    assert.deepEqual(estado(await delAuditor(VIDEO)), ['corregido', false, CAMBIOS, true])
    const d = await delDisenador(VIDEO) // lo mismo llega a su pantalla
    assert.deepEqual([d.estado, d.cambiosSinAprobar, ...estado(d)], ['GENERADO', true, 'corregido', false, CAMBIOS, true])
    const no = await abre(VIDEO)
    assert.equal(no.estado, 409); assert.match(no.datos.error, /cambios sin publicar/)
    assert.deepEqual([await enLista(), await corregidos(), await enDiseno()], [[1, 1, 0, 0], [0, 0], [1, 0]]) // la lista de cursos también los separa: no dice «corregido» si no se puede abrir
    assert.deepEqual((await delTema()).faltan, [{ codigo: VIDEO, motivo: CAMBIOS, publicar: true }])
    await publica(VIDEO)
    assert.deepEqual(estado(await delAuditor(VIDEO)), ['corregido', false, 'se está publicando', false])
    await termina(VIDEO, 'entregable')
    assert.deepEqual(estado(await delAuditor(VIDEO)), ['corregido', true, null, false])
    assert.deepEqual([await enLista(), await corregidos(), await enDiseno(), (await delTema()).faltan], [[0, 0, 0, 0], [1, 0], [0, 1], []])
  }
})

test('se mandó a publicar y n8n no contestó: tampoco queda «publicando» para siempre', async () => {
  await cambia(VIDEO, "aprobado_en = now() + interval '1 second'") // recién enviado
  assert.deepEqual(estado(await delAuditor(VIDEO)), ['corregido', false, 'se está publicando', false])
  await cambia(VIDEO, "aprobado_en = now() - interval '20 minutes', actualizado_en = now() - interval '21 minutes', actividad_editado_en = NULL, actividad_cambiada_en = NULL")
  assert.deepEqual(estado(await delAuditor(VIDEO)), ['corregido', false, SIN_AVISO, true])
  const d = await delDisenador(VIDEO)
  assert.deepEqual([d.publicandoSinRespuesta, d.auditoria.porPublicar], [true, true])
  assert.deepEqual([await enLista(), await corregidos(), await enDiseno()], [[1, 1, 0, 0], [0, 0], [1, 0]])
  await publica(VIDEO); await termina(VIDEO, 'entregable')
  assert.deepEqual(estado(await delAuditor(VIDEO)), ['corregido', true, null, false])
})

test('un recurso cuyo entregable no se publicó: también falta publicarlo', async () => {
  await publica(RECURSO); await termina(RECURSO); await termina(RECURSO, 'entregable', 'ERROR')
  assert.deepEqual(estado(await delAuditor(RECURSO)), ['sin_revisar', false, SIN_ENTREGABLE, true])
  await publica(RECURSO); await termina(RECURSO); await termina(RECURSO, 'entregable')
  assert.deepEqual(estado(await delAuditor(RECURSO)), ['sin_revisar', true, null, false])
})

test('los textos que corrige el auditor no son algo que el diseñador tenga por publicar', async () => {
  const c = (await espera(abre(RECURSO), 200)).contenido
  await espera(pide.aura('PUT', PIPE + '/recursos/' + RECURSO + '/contenido' + DE() + '&auditor=1', { contenido: { ...c, titulo: 'Con la tilde' } }), 200)
  const d = await delDisenador(RECURSO)
  assert.deepEqual([d.cambiosSinAprobar, d.auditoria.editado, ...estado(d)], [true, true, 'sin_revisar', true, null, false])
})

test('con el tema ya en calidad, lo que falta publicar es de calidad y no se le cuenta al pedagógico', async () => {
  for (const id of [VIDEO, RECURSO]) await espera(pide.aura('POST', cur() + '/recursos/' + id + '/aprobar', { huella: (await delAuditor(id)).auditoria.huella }), 200)
  await termina(RECURSO); await termina(RECURSO, 'entregable') // tenía textos del auditor: se publicaron al aprobar
  await espera(pide.aura('POST', cur() + '/unidades/1/enviar', { temas: [2] }), 200)
  await espera(pide.gala('POST', A + '/general/asignar', { propietarioId: ids.ana, proyectoId: 'c1', agregar: [ids.gala] }), 200)
  const deCalidad = async () => (await espera(pide.gala('GET', A + '/general/' + ids.ana + '/c1'), 200)).unidades.flatMap((u) => u.recursos).find((r) => r.id === VIDEO)
  const enCalidad = async () => { const f = (await espera(pide.gala('GET', A + '/general/mias'), 200))[0]; return [f.general_modificando, f.general_por_publicar] }
  assert.deepEqual([estado(await deCalidad()), await enCalidad(), await enLista()], [['sin_revisar', true, null, false], [0, 0], [0, 0, 0, 0]])
  await ponFoto(VIDEO, 3)
  assert.deepEqual([estado(await deCalidad()), await enCalidad()], [['sin_revisar', false, CAMBIOS, true], [1, 1]])
  assert.deepEqual([await enLista(), (await enDiseno())[0]], [[1, 1, 1, 1], 1]) // la lista del pedagógico resta los dos últimos: le quedan 0
  await publica(VIDEO); await termina(VIDEO, 'entregable')
  assert.deepEqual([estado(await deCalidad()), await enCalidad(), await enLista(), (await enDiseno())[0]], [['sin_revisar', true, null, false], [0, 0], [0, 0, 0, 0], 0])
})

test('lo que se está generando, por revisar o con error no «falta publicarlo»; y «Ya lo corregí» sigue publicando lo pendiente', () => {
  const de = (x) => motivoNoListo({ estado: 'GENERADO', ...x })
  assert.deepEqual([de({}), de({ cambiosSinAprobar: true }), de({ publicando: true }), de({ publicando: true, publicandoSinRespuesta: true }), de({ entregable: true, entregableEstado: 'ERROR' }), de({ entregable: true, entregableEstado: 'EN_PROCESO' })],
    [null, CAMBIOS, 'se está publicando', SIN_AVISO, SIN_ENTREGABLE, 'se está publicando'])
  // una publicación en marcha manda sobre lo que se cambió mientras tanto; lo que se quedó sin respuesta, también se vuelve a publicar
  assert.equal(de({ publicando: true, cambiosSinAprobar: true }), 'se está publicando')
  for (const [x, motivo] of [[{ estado: 'EN_PROCESO' }, 'se está generando'], [{ estado: 'POR_REVISAR' }, 'falta aprobarlo'], [{ estado: 'ERROR' }, 'quedó con error'], [{ enColaRegenerar: true, cambiosSinAprobar: true }, 'se está generando'], [{ correccion: true, cambiosSinAprobar: true }, 'tiene una corrección pendiente con el docente']]) assert.equal(de(x), motivo)
  for (const x of [{ cambiosSinAprobar: true }, { publicando: true, publicandoSinRespuesta: true }, { publicando: true, publicandoSinRespuesta: true, cambiosSinAprobar: true }, { entregable: true, entregableEstado: 'ERROR' }]) assert.deepEqual(paraDevolver({ estado: 'GENERADO', ...x }), { impide: null, publica: true }, JSON.stringify(x))
})
