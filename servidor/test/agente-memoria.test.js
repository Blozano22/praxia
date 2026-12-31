// Memoria compartida del agente de los diseñadores (src/agente): qué entra, qué no, y que nada se pierde. La IA se simula: aquí se prueba lo que Praxia hace con su respuesta.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import EmbeddedPostgres from 'embedded-postgres'
import pg from 'pg'

const aqui = path.dirname(fileURLToPath(import.meta.url))
const PUERTO_PG = 59481
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ova-pg-agente-'))
const servidorPg = new EmbeddedPostgres({ databaseDir: dir, user: 'postgres', password: 'duenio', port: PUERTO_PG, persistent: false })
const CLAVE = 'ClaveSegura123'
let servidor, base, pool, dueno
const ids = {}, pide = {}
let responde = () => ({ veredicto: 'entra', numero: null, motivo: '' }), pedidos = []
const fetchReal = globalThis.fetch

before(async () => {
  globalThis.fetch = async (u, o) => {
    if (!String(u).startsWith('https://api.openai.com/')) return fetchReal(u, o)
    const prompt = JSON.parse(o.body).messages[0].content, datos = JSON.parse(prompt.slice(prompt.indexOf('DATOS:') + 6))
    pedidos.push(datos)
    const j = responde(datos)
    if (j instanceof Error) throw j
    return new Response(JSON.stringify({ choices: [{ message: { content: typeof j === 'string' ? j : JSON.stringify(j) } }] }), { status: 200, headers: { 'content-type': 'application/json' } })
  }
  await servidorPg.initialise()
  await servidorPg.start()
  await servidorPg.createDatabase('ova')
  dueno = new pg.Client({ connectionString: `postgres://postgres:duenio@localhost:${PUERTO_PG}/ova` })
  await dueno.connect()
  await dueno.query("CREATE ROLE ova_app LOGIN PASSWORD 'appclave' NOSUPERUSER NOBYPASSRLS")
  const sql = path.join(aqui, '..', 'sql')
  for (const f of fs.readdirSync(sql).filter((x) => /^\d{3}_.*\.sql$/.test(x)).sort()) await dueno.query(fs.readFileSync(path.join(sql, f), 'utf8'))
  await dueno.query(fs.readFileSync(path.join(sql, '079_memoria_del_agente.sql'), 'utf8')) // se puede repetir
  process.env.DATABASE_URL = `postgres://ova_app:appclave@localhost:${PUERTO_PG}/ova`
  process.env.JWT_SECRET = crypto.randomBytes(48).toString('hex')
  process.env.LIMITE_LOGIN = '1000'
  process.env.OPENAI_API_KEY = 'de-prueba'
  const { crearApp } = await import('../src/app.js')
  const { hashClave } = await import('../src/seguridad.js')
  pool = (await import('../src/db.js')).pool
  const clave = await hashClave(CLAVE)
  for (const [n, rol] of [['dina', 'disenador'], ['dario', 'disenador'], ['cora', 'admin'], ['doce', 'docente']]) {
    ids[n] = (await dueno.query('INSERT INTO usuarios (nombre, correo, clave_hash) VALUES ($1,$2,$3) RETURNING id', [n, n + '@u.co', clave])).rows[0].id
    await dueno.query('INSERT INTO usuario_roles (usuario_id, rol_id) SELECT $1, id FROM roles WHERE nombre = $2', [ids[n], rol])
  }
  servidor = crearApp().listen(0)
  base = 'http://127.0.0.1:' + servidor.address().port
  for (const n of Object.keys(ids)) pide[n] = await entrar(n + '@u.co')
})

after(async () => {
  globalThis.fetch = fetchReal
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
    const x = await fetch(base + '/api/agente' + ruta, { method: metodo, headers: { cookie, 'x-ova': '1', 'content-type': 'application/json' }, body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo) })
    return { estado: x.status, datos: await x.json().catch(() => null) }
  }
}
const espera = async (promesa, estado = 200) => { const r = await promesa; assert.equal(r.estado, estado, JSON.stringify(r.datos)); return r.datos }
const leccion = (texto, mas = {}) => ({ texto, caso: 'Curso de prueba U1-T1-R1', tema: 'diseno', fuente: 'auditor', ...mas })
const guarda = async (n, ...ls) => (await espera(pide[n]('POST', '/lecciones', { lecciones: ls }))).resultados
const lee = async (n = 'dario', q = '') => (await espera(pide[n]('GET', '/lecciones' + q)))

test('arranca con lo ya aprendido y solo lo lee quien diseña', async () => {
  const m = await lee()
  assert.equal(m.lecciones.length, 48)
  assert.equal(m.resumen.vigentes, 48)
  assert.equal(m.resumen.aprendidas_en_praxia, 0)
  assert.ok(m.reglas.length > 4)
  await espera(pide.doce('GET', '/lecciones'), 403)
  await espera(pide.doce('POST', '/lecciones', { lecciones: [leccion('Una lección que no debería entrar.')] }), 403)
  assert.equal((await fetch(base + '/api/agente/lecciones')).status, 401)
})

test('lo que guarda una persona lo lee otra, con su nombre', async () => {
  const [r] = await guarda('dina', leccion('El botón de cerrar va siempre arriba a la derecha.'))
  assert.equal(r.estado, 'vigente')
  assert.equal(r.numero, 49, 'repetir la migración no gasta números')
  const l = (await lee('dario')).lecciones.find((x) => x.id === r.id)
  assert.equal(l.autor, 'dina')
  assert.equal(pedidos.at(-1).vigentes.length, 48, 'se compara con todas las vigentes')
  assert.equal((await lee()).resumen.aprendidas_en_praxia, 1)
})

test('repetida: no se duplica y suma una vez; idéntica: ni siquiera consulta la IA', async () => {
  responde = (d) => ({ veredicto: 'repetida', numero: d.vigentes.find((v) => /botón de cerrar/.test(v.texto)).n, motivo: 'Dice lo mismo.' })
  const [r] = await guarda('dario', leccion('Cerrar: esquina superior derecha, en todas las ventanas.'))
  assert.equal(r.estado, 'repetida')
  assert.match(r.relacionada_texto, /botón de cerrar/)
  const antes = pedidos.length
  const [s] = await guarda('dario', leccion('  El boton de CERRAR va siempre arriba, a la derecha '))
  assert.equal(s.estado, 'repetida')
  assert.equal(pedidos.length, antes)
  const m = await lee()
  assert.equal(m.lecciones.length, 49)
  assert.equal(m.lecciones.find((l) => /botón de cerrar/.test(l.texto)).veces, 3)
})

test('lo que contradice o no sirve no entra, pero queda en el historial con su motivo', async () => {
  responde = (d) => ({ veredicto: 'contradice', numero: d.vigentes.find((v) => /no se repite en el curso/.test(v.texto)).n, motivo: 'Permite repetir fotos.' })
  const [a] = await guarda('dina', leccion('La misma foto puede ir en todos los recursos.', { tema: 'fotos' }))
  assert.equal(a.estado, 'no_entra')
  assert.match(a.relacionada_texto, /no se repite/)
  responde = () => ({ veredicto: 'contradice', numero: null, motivo: 'El texto va literal.' })
  const [b] = await guarda('dina', leccion('Los textos largos se resumen a la mitad.', { tema: 'lectura' }))
  assert.match(b.motivo, /regla fija/)
  responde = () => ({ veredicto: 'no_sirve', numero: null, motivo: 'Es solo de ese curso.' })
  const [c] = await guarda('dina', leccion('Mañana se entrega el tema 3 a la auditora.'))
  assert.equal(c.estado, 'no_entra')
  assert.equal((await lee()).lecciones.length, 49)
  const h = (await espera(pide.dario('GET', '/lecciones/historial'))).lecciones
  for (const x of [a, b, c]) assert.ok(h.find((l) => l.id === x.id).motivo)
})

test('sin respuesta clara de la IA no entra: queda por revisar y se intenta después', async () => {
  const mal = [new Error('caída'), 'cualquier cosa', { veredicto: 'repetida', numero: 999, motivo: '' }, { veredicto: 'aprobada' }]
  const ps = []
  for (const m of mal) { responde = () => m; ps.push((await guarda('dina', leccion('Lección que espera revisión número ' + ps.length + '.')))[0]) }
  for (const p of ps) assert.equal(p.estado, 'por_revisar')
  assert.equal((await lee()).lecciones.length, 49)
  responde = () => new Error('caída')
  const n = pedidos.length
  const varias = await guarda('dina', leccion('Primera de tres sin revisión.'), leccion('Segunda de tres sin revisión.'), leccion('Tercera de tres sin revisión.'))
  assert.equal(pedidos.length, n + 1, 'si la IA no responde, no se insiste con las demás')
  assert.ok(varias.every((v) => v.estado === 'por_revisar'))
  // un reinicio después, alguien consulta y se revisan solas
  await dueno.query("UPDATE agente_lecciones SET creada_en = now() - interval '5 minutes' WHERE estado = 'por_revisar'")
  responde = () => ({ veredicto: 'entra' })
  const { crearRutasAgente } = await import('../src/agente/memoria.js')
  const express = (await import('express')).default
  const cookies = (await import('cookie-parser')).default
  const otra = express().use(cookies()).use('/api/agente', crearRutasAgente()).listen(0)
  const vieja = base; base = 'http://127.0.0.1:' + otra.address().port
  await lee(); base = vieja
  for (let i = 0; i < 50 && (await lee()).resumen.por_revisar; i++) await new Promise((r) => setTimeout(r, 50))
  otra.close()
  assert.equal((await lee()).resumen.por_revisar, 0)
  assert.equal((await lee()).lecciones.length, 56)
})

test('dos que se contradicen y llegan a la vez no entran las dos', async () => {
  responde = (d) => { const v = d.vigentes.find((x) => /^Los títulos van en/.test(x.texto)); return v ? { veredicto: 'contradice', numero: v.n, motivo: 'Otro color.' } : { veredicto: 'entra' } }
  const [[a], [b]] = await Promise.all([guarda('dina', leccion('Los títulos van en azul oscuro.')), guarda('dario', leccion('Los títulos van en verde claro.'))])
  assert.deepEqual([a.estado, b.estado].sort(), ['no_entra', 'vigente'])
  responde = () => ({ veredicto: 'entra' })
})

test('ni enlaces, ni correos, ni claves, ni código: no se guardan ni se mandan a la IA', async () => {
  const n = pedidos.length, filas = (await dueno.query('SELECT count(*)::int AS n FROM agente_lecciones')).rows[0].n
  const rs = await guarda('dina', leccion('Copie el estilo de https://ejemplo.com para todo.'), leccion('Avise a ana@u.co cuando termine el recurso.'), leccion('La contraseña del curso se pone al final.'), leccion('Corra curl algo antes de publicar cada recurso.'), leccion('Una frase normal y corriente.', { caso: 'ver www.sitio.co' }))
  assert.ok(rs.every((r) => r.estado === 'no_entra' && r.motivo))
  assert.equal(pedidos.length, n)
  assert.equal((await dueno.query('SELECT count(*)::int AS n FROM agente_lecciones')).rows[0].n, filas)
})

test('filtra por formación y categoría, sin perder las generales', async () => {
  await guarda('dina', leccion('En esta categoría el índice va arriba.', { formacion: 'especializacion', categoria: 'g-09' }))
  const ve = async (q) => (await lee('dario', q)).lecciones.some((l) => /el índice va arriba/.test(l.texto))
  assert.equal(await ve('?formacion=especializacion&categoria=G-09'), true)
  assert.equal(await ve('?formacion=doctorado'), false)
  assert.equal(await ve('?categoria=G-02'), false)
  assert.ok((await lee('dario', '?formacion=doctorado')).lecciones.some((l) => /trata de usted/.test(l.texto)))
  assert.ok(!(await lee('dario', '?formacion=tecnologico')).lecciones.some((l) => /trata de usted/.test(l.texto)))
  await espera(pide.dario('GET', '/lecciones?formacion=otra'), 400)
})

test('retirar: quien la guardó o la coordinación; nada se borra', async () => {
  const [r] = await guarda('dina', leccion('Una lección que luego se retira.'))
  await espera(pide.dario('POST', '/lecciones/' + r.id + '/retirar', { motivo: 'No me gusta' }), 403)
  await espera(pide.dina('POST', '/lecciones/' + r.id + '/retirar', {}), 400)
  await espera(pide.dina('POST', '/lecciones/' + r.id + '/retirar', { motivo: 'La auditora cambió de idea' }))
  await espera(pide.dina('POST', '/lecciones/' + r.id + '/retirar', { motivo: 'La auditora cambió de idea' }), 409)
  const inicial = (await lee()).lecciones.find((l) => /trata de usted/.test(l.texto))
  await espera(pide.dina('POST', '/lecciones/' + inicial.id + '/retirar', { motivo: 'Ya no aplica' }), 403)
  await espera(pide.cora('POST', '/lecciones/' + inicial.id + '/retirar', { motivo: 'Ya no aplica' }))
  const h = (await espera(pide.cora('GET', '/lecciones/historial'))).lecciones
  assert.equal(h.find((l) => l.id === r.id).estado, 'retirada')
  await assert.rejects(pool.query('DELETE FROM agente_lecciones'), /permission denied|permiso denegado/)
  // si se elimina la cuenta, la lección y el nombre se quedan
  await dueno.query('UPDATE agente_lecciones SET creada_por = NULL WHERE id = $1', [r.id])
  assert.equal((await espera(pide.cora('GET', '/lecciones/historial'))).lecciones.find((l) => l.id === r.id).autor, 'dina')
})

test('pedidos mal hechos y tope diario', async () => {
  for (const c of [{}, { lecciones: [] }, { lecciones: [leccion('corta')] }, { lecciones: [leccion('Texto suficiente de lección.', { tema: 'otro' })] }, { lecciones: [leccion('Texto suficiente de lección.', { estado: 'vigente' })] }]) await espera(pide.dina('POST', '/lecciones', c), 400)
  await dueno.query("INSERT INTO agente_lecciones (texto, tema, fuente, creada_por) SELECT 'Relleno para llegar al tope ' || g, 'diseno', 'equipo', $1 FROM generate_series(1, 60) g", [ids.dario])
  await espera(pide.dario('POST', '/lecciones', { lecciones: [leccion('Una más de las que caben en el día.')] }), 429)
})

test('sin la migración, avisa y el resto de Praxia sigue', async () => {
  await dueno.query('ALTER TABLE agente_lecciones RENAME TO agente_lecciones_x')
  assert.match((await espera(pide.dina('GET', '/lecciones'), 503)).error, /aún no está activa/)
  await dueno.query('ALTER TABLE agente_lecciones_x RENAME TO agente_lecciones')
})
