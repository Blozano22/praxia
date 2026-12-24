// Orden del S3: buscar direcciones con espacios o tildes en la base, cambiarlas sin perder nada y poder volver atrás.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import EmbeddedPostgres from 'embedded-postgres'
import pg from 'pg'
import { urlsSucias, cambiarUrls, buscarCeldas, resolver, aplicar, deshacer } from '../src/orden-s3.js'

const aqui = path.dirname(fileURLToPath(import.meta.url))
const PUERTO = 59437
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ova-pg-orden-'))
const servidorPg = new EmbeddedPostgres({ databaseDir: dir, user: 'postgres', password: 'duenio', port: PUERTO, persistent: false })
const B = 'https://diepo.sfo3.digitaloceanspaces.com/'
const VIEJA = B + 'Polic%C3%ADa/Curso%20uno/Imagenes/Unidad%201/U1-img1-abc.jpg'
const NUEVA = B + 'Policia/Curso-uno/Imagenes/Unidad-1/U1-img1-abc.jpg'
const LIMPIA = B + 'Policia/Curso/Imagenes/x_1-2.jpg'
let c
const P = '11111111-1111-4111-8111-111111111111'

before(async () => {
  await servidorPg.initialise(); await servidorPg.start(); await servidorPg.createDatabase('ova')
  c = new pg.Client({ connectionString: `postgres://postgres:duenio@localhost:${PUERTO}/ova` })
  await c.connect()
  await c.query("CREATE ROLE ova_app LOGIN PASSWORD 'appclave' NOSUPERUSER NOBYPASSRLS")
  for (const f of fs.readdirSync(path.join(aqui, '..', 'sql')).filter((x) => x.endsWith('.sql')).sort()) await c.query(fs.readFileSync(path.join(aqui, '..', 'sql', f), 'utf8'))
  await c.query("INSERT INTO usuarios (id, nombre, correo, clave_hash) VALUES ($1, 'Ana', 'ana@u.co', 'x')", [P])
  const act = { plantilla: 'act-e-04-tec-c-v1', imagen_url: VIEJA, contenido: { t: 'á "b"' } }
  for (const [id, curso] of [['r1', 'curso-a'], ['r2', 'curso-b']]) {
    await c.query(`INSERT INTO pipeline_recursos (propietario_id, proyecto_id, id, estado, actualizado_en, imagen_url, contenido, actividad, imagenes_publicadas)
      VALUES ($1, $2, $3, 'GENERADO', now(), $4, $5, $6, $7)`, [P, curso, id, VIEJA + '#enfoque=10,20', JSON.stringify({ html: `<img src="${VIEJA}">.`, otra: LIMPIA }), JSON.stringify(act), JSON.stringify([VIEJA])])
  }
  await c.query("UPDATE pipeline_recursos SET actividad_cambiada_en = '2026-12-01T10:00:00Z'")
  await c.query('INSERT INTO videos_trabajos (propietario_id, proyecto_id, recurso_id, archivos) VALUES ($1, $2, $3, $4)', [P, 'curso-a', 'v1', JSON.stringify([{ tipo: 'html', enlace: 'https://drive.google.com/x', videoUrl: B + 'Curso%20uno/Videos/v.mp4' }])])
})
after(async () => { await c?.end(); await servidorPg.stop(); fs.rmSync(dir, { recursive: true, force: true }) })

test('solo reconoce direcciones del S3 con espacios o tildes y respeta el encuadre y la puntuación', () => {
  assert.deepEqual(urlsSucias(`${VIEJA}#enfoque=1,2 (${VIEJA}). ${LIMPIA} https://otro.com/a%20b.jpg`), [VIEJA])
  assert.equal(cambiarUrls(`${VIEJA}#enfoque=1,2 y ${VIEJA}.`, new Map([[VIEJA, NUEVA]])), `${NUEVA}#enfoque=1,2 y ${NUEVA}.`)
})

test('resolver reintenta el lote que falla y, si no se puede, deja esas direcciones como estaban', async () => {
  let n = 0
  const r = await resolver([VIEJA], async (u) => { if (++n < 3) throw new Error('504'); return u.map((url) => ({ url, nueva: NUEVA, estado: 'copiada' })) }, { espera: 1 })
  assert.equal(r[0].nueva, NUEVA); assert.equal(n, 3)
  assert.equal((await resolver([VIEJA], async () => { throw new Error('504') }, { espera: 1 }))[0].nueva, null)
})

test('aplicar en un curso: cambia todo, conserva la fecha de la actividad y las imágenes publicadas, no toca otros cursos; deshacer lo devuelve', async () => {
  const leer = async (id) => (await c.query('SELECT to_jsonb(r) AS f FROM pipeline_recursos r WHERE id = $1', [id])).rows[0].f
  const antes = await leer('r1'); const otro = await leer('r2')
  const celdas = await buscarCeldas((t, v) => c.query(t, v), 'curso-a')
  assert.equal(celdas.length, 4) // imagen_url, contenido, actividad y el video
  const mapa = new Map([[VIEJA, NUEVA], [B + 'Curso%20uno/Videos/v.mp4', B + 'Curso-uno/Videos/v.mp4']]); const lineas = []
  const r = await aplicar(c, celdas, mapa, (l) => lineas.push(JSON.parse(JSON.stringify(l))))
  assert.deepEqual([r.cambiadas, r.editadas, [...r.proyectos]], [4, 0, ['curso-a']])
  const f = await leer('r1')
  assert.equal(f.imagen_url, NUEVA + '#enfoque=10,20'); assert.equal(f.contenido.html, `<img src="${NUEVA}">.`); assert.equal(f.contenido.otra, LIMPIA)
  assert.equal(f.actividad.imagen_url, NUEVA); assert.equal(f.actividad.contenido.t, 'á "b"')
  assert.equal(f.actividad_cambiada_en, antes.actividad_cambiada_en) // si no, saldría «sin aprobar» y no se volvería a publicar
  assert.deepEqual(f.imagenes_publicadas, [VIEJA])
  assert.deepEqual(await leer('r2'), otro)
  assert.equal((await buscarCeldas((t, v) => c.query(t, v), 'curso-a')).length, 0)
  assert.deepEqual(await deshacer(c, lineas), { hechas: 4, distintas: 0 })
  assert.deepEqual(await leer('r1'), antes)
})

test('lo que alguien editó entre la lectura y el cambio no se pisa', async () => {
  const celdas = (await buscarCeldas((t, v) => c.query(t, v), 'curso-b')).filter((x) => x.col === 'contenido')
  await c.query(`UPDATE pipeline_recursos SET contenido = '{"nuevo": 1}' WHERE id = 'r2'`)
  const r = await aplicar(c, celdas, new Map([[VIEJA, NUEVA]]), () => {})
  assert.deepEqual([r.cambiadas, r.editadas], [0, 1])
  assert.deepEqual((await c.query("SELECT contenido FROM pipeline_recursos WHERE id = 'r2'")).rows[0].contenido, { nuevo: 1 })
})
