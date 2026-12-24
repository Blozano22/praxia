// Orden del S3: carpeta única por curso, sin espacios, tildes ni ñ; «Volver a publicar lo aprobado» la aplica sin perder nada y se puede volver atrás.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import EmbeddedPostgres from 'embedded-postgres'
import pg from 'pg'

const aqui = path.dirname(fileURLToPath(import.meta.url))
const PUERTO = 59437
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ova-pg-orden-'))
const servidorPg = new EmbeddedPostgres({ databaseDir: dir, user: 'postgres', password: 'duenio', port: PUERTO, persistent: false })
const CLAVE = 'ClaveSegura123'
const B = 'https://diepo.sfo3.digitaloceanspaces.com/'
const TITULO = '7. Syllabus - Seminario Investigacion II'
const RAIZ = 'Cursos/Doctorado-en-Seguridad-y-Convivencia/Seminario-de-Investigacion-II'
const VIEJA = B + encodeURI(TITULO) + '/Imagenes/Unidad%201/Tema%202%20-%20Dise%C3%B1o%20y%20m%C3%A9todo/U1-T2-R3-Ni%C3%B1ez-img1-abc.jpg'
const NUEVA = B + RAIZ + '/Unidad-1/Tema-2/Imagenes/U1-T2-R3-Ninez-img1-abc.jpg'
const AUDIO = B + 'Praxia/curso-a/Audios/Unidad%201/U1-T2-R3-actividad-voz-1.mp3'
const BANCO = B + 'Banco%20Imagenes%20DIEPO/IMG%200001.jpg'
const AJENA = B + 'syllabus/44/Informe%20%20GESTION.pdf'
let c, app, base, servicio, n8n, h, ana, mod, carpetas, db
let caido = false
const pedidos = [], ordenes = []

// La misma regla de nombres que el servicio de plantillas (claveSegura).
const limpia = (k) => k.split('/').map((p) => p.normalize('NFD').replace(/\p{M}+/gu, '').replace(/[^A-Za-z0-9._-]+/g, '-').replace(/-{2,}/g, '-').replace(/^[-.]+|[-.]+$/g, '')).filter(Boolean).join('/')
const escuchar = async (hacer) => {
  const s = http.createServer((req, res) => { let t = ''; req.on('data', (d) => { t += d }); req.on('end', () => { const [n, x] = hacer(req, JSON.parse(t || '{}')); res.writeHead(n, { 'content-type': 'application/json' }); res.end(JSON.stringify(x)) }) })
  await new Promise((r) => s.listen(0, '127.0.0.1', r)); return s
}

before(async () => {
  await servidorPg.initialise(); await servidorPg.start(); await servidorPg.createDatabase('ova')
  c = new pg.Client({ connectionString: `postgres://postgres:duenio@localhost:${PUERTO}/ova` })
  await c.connect()
  await c.query("CREATE ROLE ova_app LOGIN PASSWORD 'appclave' NOSUPERUSER NOBYPASSRLS")
  for (const f of fs.readdirSync(path.join(aqui, '..', 'sql')).filter((x) => x.endsWith('.sql')).sort()) await c.query(fs.readFileSync(path.join(aqui, '..', 'sql', f), 'utf8'))
  await c.query(fs.readFileSync(path.join(aqui, '..', 'sql', '060_carpetas_s3.sql'), 'utf8')) // repetirla no falla
  servicio = await escuchar((req, b) => {
    if (caido) return [502, { ok: false, error: 'caído' }]
    if (req.url !== '/almacen/ordenar') return [200, { ok: true, resultados: {} }]
    pedidos.push(b)
    return [200, { ok: true, resultado: b.urls.map((x) => { const k = limpia(decodeURIComponent(x.url.slice(B.length))); return { url: x.url, nueva: B + (x.carpeta ? x.carpeta + '/' + k.split('/').pop() : k), estado: b.simular ? 'pendiente' : 'copiada' } }) }]
  })
  n8n = await escuchar((req, b) => { ordenes.push(b); return [202, { ok: true }] })
  Object.assign(process.env, { DATABASE_URL: `postgres://ova_app:appclave@localhost:${PUERTO}/ova`, JWT_SECRET: crypto.randomBytes(48).toString('hex'), N8N_EVENTOS_SECRETO: 'secreto-de-prueba-0123456789abcdef0123456789',
    SERVICIO_PLANTILLAS_URL: 'http://127.0.0.1:' + servicio.address().port, SERVICIO_PLANTILLAS_CLAVE: 'k', N8N_PUBLICAR_URL: 'http://127.0.0.1:' + n8n.address().port + '/p' })
  const { crearApp } = await import('../src/app.js'); db = await import('../src/db.js')
  const { hashClave } = await import('../src/seguridad.js'); const { Q } = await import('../src/consultas.js')
  mod = await import('../src/orden-s3.js'); carpetas = await import('../src/carpetas-s3.js')
  ana = (await db.pool.query(Q.usuarioCrear, ['Ana', 'ana@u.co', await hashClave(CLAVE), ['docente', 'admin']])).rows[0].id
  app = crearApp().listen(0); base = 'http://127.0.0.1:' + app.address().port + '/api'
  const r = await fetch(base + '/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-ova': '1' }, body: JSON.stringify({ correo: 'ana@u.co', clave: CLAVE }) })
  h = { cookie: (r.headers.get('set-cookie') || '').split(';')[0], 'x-ova': '1', 'content-type': 'application/json' }
  for (const id of ['curso-a', 'curso-b']) assert.equal((await fetch(base + '/proyectos/' + id, { method: 'PUT', headers: h, body: JSON.stringify({ id, programa: 'Sin programa', curso: TITULO, creado: 1, carpetaUrl: 'https://drive.google.com/drive/folders/carpeta-' + id, recursos: [], guiones: [], info: {} }) })).status, 200)
  const act = { plantilla: 'act-e-04-tec-c-v1', imagen_url: VIEJA, contenido: { t: 'á "ñ"' } }
  for (const [curso, id] of [['curso-a', 'r1'], ['curso-b', 'r2']]) await c.query(`INSERT INTO pipeline_recursos (propietario_id, proyecto_id, id, codigo, unidad, estado, plantilla, enlace_recurso, actualizado_en, aprobado_en, imagen_url, contenido, actividad, voz, bibliografia, imagenes_publicadas)
    VALUES ($1, $2, $3, 'U1-T2-R3', 1, 'GENERADO', 'g-11-doc-v01', 'https://drive.google.com/file/d/abc/view', now() - interval '2 hours', now() - interval '3 hours', $4, $5, $6, $7, $8, $9)`,
  [ana, curso, id, VIEJA + '#enfoque=10,20', JSON.stringify({ html: `<img src="${VIEJA}">.`, foto_url: BANCO, titulo: 'Diseño y método' }), JSON.stringify(act), JSON.stringify({ actividad: { url: AUDIO } }), JSON.stringify({ plantilla: 'bib-00', contenido: { enlace: AJENA } }), JSON.stringify([VIEJA])])
  await c.query("UPDATE pipeline_recursos SET actividad_cambiada_en = now() - interval '4 hours'")
})
after(async () => { app?.close(); servicio?.close(); n8n?.close(); await db?.pool.end(); await c?.end(); await servidorPg.stop(); fs.rmSync(dir, { recursive: true, force: true }) })

const leer = async (id) => (await c.query('SELECT to_jsonb(r) AS f FROM pipeline_recursos r WHERE id = $1', [id])).rows[0].f

test('nombres: las tildes se quitan, la ñ pasa a n (también si vienen separadas) y no queda ningún otro signo', () => {
  assert.equal(carpetas.nombreCarpeta('Diseño de Enseñanza: Pedagogía, Lingüística & Niñez (ÁÉÍÓÚ Ñ)'), 'Diseno-de-Ensenanza-Pedagogia-Linguistica-Ninez-AEIOU-N')
  assert.equal(carpetas.nombreCarpeta('Diseño'.normalize('NFD')), 'Diseno')
  const largo = carpetas.nombreCarpeta('palabra '.repeat(30)); assert.ok(largo.length <= 80 && largo.endsWith('palabra'))
})

test('programa y curso: los documentos sueltos de la raíz van a su programa del plan, con el nombre bien escrito', () => {
  const de = (curso, programa = 'Sin programa', info) => { const x = carpetas.programaYCurso({ curso, programa, info }); return x.programa + '/' + x.curso }
  assert.equal(de(TITULO), RAIZ.slice(7))
  assert.equal(de('14. Syllabus - Psicología del aprendizaje Ok. (1)'), 'Licenciatura-en-Educacion-Comunitaria/Psicologia-del-Aprendizaje')
  assert.equal(de('Syllabus Preparación física y bienestar emocional_271026 (2)'), 'Tecnologia-en-Gestion-del-Servicio-de-Policia/Preparacion-Fisica-y-Bienestar-Emocional')
  assert.equal(de('Syllabus Fundamentos Administración.'), 'Tecnologia-en-Gestion-del-Servicio-de-Policia/Fundamentos-de-Administracion')
  assert.equal(de('Métodos y gestión de la investigación', 'Especialización Técnica Profesional en Estudio de Niveles de Riesgo'), 'Especializacion-Tecnica-en-Niveles-de-Riesgo/Metodos-y-Gestion-de-la-Investigacion')
  assert.equal(de('5. Syllabus - Curso que no está en el plan - Google Docs'), 'Sin-programa/Curso-que-no-esta-en-el-plan')
  assert.equal(de('Otro curso', 'Derecho'), 'Derecho/Otro-curso')
  assert.equal(de('x', 'Sin programa', { programa: 'Derecho', nombre_de_la_asignatura: 'Ética' }), 'Derecho/Etica')
})

test('a dónde va cada dirección: lo ajeno no se toca, el banco solo se limpia y lo que ya está en su sitio se deja', () => {
  const k = RAIZ + '/Unidad-1/Tema-2'
  assert.equal(carpetas.carpetaRecurso(RAIZ, 'U1-T2-R3'), k); assert.equal(carpetas.carpetaRecurso(RAIZ, 'U1-PRES'), RAIZ + '/Unidad-1')
  assert.deepEqual(mod.destinoUrl(VIEJA, k), { url: VIEJA, carpeta: k + '/Imagenes' }); assert.deepEqual(mod.destinoUrl(AUDIO, k), { url: AUDIO, carpeta: k + '/Audios' })
  assert.deepEqual(mod.destinoUrl(BANCO, k), { url: BANCO })
  for (const u of [AJENA, NUEVA, B + 'Banco-Imagenes-DIEPO/IMG-0001.jpg', B + 'moodle/Imagenes/a%20b.jpg', B + 'Tecnologia_en_Gestion_del_Servicio_de_Policia/C/Imagenes/a.jpg', B + 'Videos/Curso%20piloto/v.mp4', B + 'P/C/Videos/v.mp4']) assert.equal(mod.destinoUrl(u, k), null, u)
  const par = B + '14.%20Syllabus%20-%20Psicolog%C3%ADa%20Ok.%20(1)/Imagenes/Unidad%201/a.jpg' // con paréntesis en la carpeta, escritos o codificados
  assert.deepEqual(mod.urlsDe(`(${par}) y (${par.replace('(1)', '%281%29')}).`), [par, par.replace('(1)', '%281%29')]); assert.deepEqual(mod.destinoUrl(par, k), { url: par, carpeta: k + '/Imagenes' })
  assert.equal(mod.destinoUrl(VIEJA.replace('sfo3.', 'sfo3.cdn.'), k).url, VIEJA)
  assert.equal(mod.cambiarUrls(`${VIEJA}#enfoque=1,2 y ${VIEJA}.`, new Map([[VIEJA, NUEVA]])), `${NUEVA}#enfoque=1,2 y ${NUEVA}.`)
})

test('la carpeta queda fija aunque renombren el curso, y dos cursos iguales no se mezclan', async () => {
  const q = db.sinUsuario
  assert.equal((await carpetas.carpetaCurso(q, ana, 'curso-a', { curso: TITULO })).ruta, RAIZ)
  assert.equal((await carpetas.carpetaCurso(q, ana, 'curso-a', { curso: 'Otro nombre', programa: 'Derecho' })).ruta, RAIZ)
  assert.equal((await carpetas.carpetaCurso(q, ana, 'curso-b', { curso: TITULO })).ruta, RAIZ + '-2')
  assert.equal((await carpetas.carpetaCurso(q, ana, 'curso-b', { curso: TITULO })).ruta, RAIZ + '-2')
  assert.equal((await carpetas.carpetaCurso(q, ana, 'no-existe', { curso: 'Raro' })).ruta, 'Cursos/Sin-programa/Raro') // sin curso: se calcula y no se guarda
})

test('informar no cambia nada; ordenar cambia y deshacer lo devuelve; en proceso no se toca', async () => {
  const antes = await leer('r2'), clave = [ana, 'curso-b', 'r2'], comun = { consulta: db.sinUsuario, transaccion: db.conTransaccion, clave, rutaCurso: RAIZ + '-2' }
  const r = await mod.ordenarRecurso({ ...comun, pedir: (u) => mod.pedirCopias(u, { simular: true }), simular: true })
  assert.equal(r.pendientes, 3); assert.deepEqual(await leer('r2'), antes)
  const lineas = []
  assert.equal((await mod.ordenarRecurso({ ...comun, pedir: mod.pedirCopias, anotar: (l) => lineas.push(JSON.parse(JSON.stringify(l))) })).cambiado, true)
  assert.match((await leer('r2')).imagen_url, /Seminario-de-Investigacion-II-2\/Unidad-1\/Tema-2\/Imagenes\/U1-T2-R3-Ninez-img1-abc\.jpg#enfoque=10,20$/)
  assert.deepEqual(await mod.deshacer(db.conTransaccion, lineas), { hechas: 1, distintas: 0 })
  assert.deepEqual({ ...(await leer('r2')), actualizado_en: 0 }, { ...antes, actualizado_en: 0 })
  await c.query("UPDATE pipeline_recursos SET estado = 'EN_PROCESO' WHERE id = 'r2'")
  assert.equal((await mod.ordenarRecurso({ ...comun, pedir: mod.pedirCopias })).cambiado, false)
})

test('«Volver a publicar lo aprobado»: mueve imágenes, audio y foto del banco, publica con las direcciones nuevas y no toca nada más', async () => {
  const abierto = await (await fetch(base + '/proyectos/curso-a/pipeline/recursos/r1/contenido', { headers: h })).json() // alguien lo tiene abierto en el editor
  const otro = await leer('r2'); pedidos.length = 0; ordenes.length = 0
  const r = await fetch(base + '/proyectos/curso-a/pipeline/republicar', { method: 'POST', headers: h })
  assert.equal(r.status, 202); assert.equal((await r.json()).enviados, 1)
  for (let i = 0; i < 100 && !ordenes.length; i++) await new Promise((ok) => setTimeout(ok, 50))
  const o = ordenes[0], f = await leer('r1')
  assert.equal(o.imagen_url.split('#')[0], NUEVA); assert.match(o.imagen_url, /#enfoque=10,20$/); assert.equal(o.contenido.html, `<img src="${NUEVA}">.`)
  assert.equal(o.contenido.foto_url, B + 'Banco-Imagenes-DIEPO/IMG-0001.jpg'); assert.equal(o.contenido.titulo, 'Diseño y método') // el texto del recurso conserva sus tildes y ñ
  assert.equal(o.bibliografia.contenido.enlace, AJENA)
  assert.equal(f.voz.actividad.url, B + RAIZ + '/Unidad-1/Tema-2/Audios/U1-T2-R3-actividad-voz-1.mp3')
  assert.equal(f.actividad.imagen_url, NUEVA); assert.equal(f.actividad.contenido.t, 'á "ñ"')
  for (const x of JSON.stringify({ i: o.imagen_url, c: o.contenido, v: f.voz }).match(/https:\/\/diepo[^"#<]+/g)) assert.doesNotMatch(x, /[%\s]|[^\x21-\x7e]/)
  assert.deepEqual(f.imagenes_publicadas, [VIEJA]) // las que ya están en Moodle siguen protegidas
  assert.deepEqual(await leer('r2'), otro)
  // quien lo tenía abierto no puede devolver las direcciones viejas
  const g = await fetch(base + '/proyectos/curso-a/pipeline/recursos/r1/contenido', { method: 'PUT', headers: h, body: JSON.stringify({ contenido: abierto.contenido, actualizadoEn: abierto.actualizadoEn, editadoEn: abierto.editadoEn }) })
  assert.equal(g.status, 409); assert.equal((await g.json()).version, true)
  // otra vez: ya está en su sitio, no se pide nada, y sigue contando como aprobado
  await c.query("UPDATE pipeline_recursos SET aprobado_en = now() - interval '1 hour' WHERE id = 'r1'"); pedidos.length = 0; ordenes.length = 0
  assert.equal((await (await fetch(base + '/proyectos/curso-a/pipeline/republicar', { method: 'POST', headers: h })).json()).enviados, 1)
  for (let i = 0; i < 100 && !ordenes.length; i++) await new Promise((ok) => setTimeout(ok, 50))
  assert.equal(ordenes.length, 1); assert.equal(pedidos.length, 0)
})

test('si el servicio no responde, se publica igual con las direcciones de siempre', async () => {
  await c.query("UPDATE pipeline_recursos SET imagen_url = $1, aprobado_en = now() - interval '1 hour' WHERE id = 'r1'", [VIEJA]); ordenes.length = 0; caido = true
  try { assert.equal((await fetch(base + '/proyectos/curso-a/pipeline/recursos/r1/aprobar', { method: 'POST', headers: h })).status, 202) } finally { caido = false }
  assert.equal(ordenes[0].imagen_url, VIEJA)
})
