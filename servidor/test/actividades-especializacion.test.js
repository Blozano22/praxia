// Migración 083: las nueve actividades nuevas de Especialización (ACT-E-14-ESP a ACT-E-22-ESP) y Especialización en las dos generales que no la tenían (ACT-G-01 y ACT-G-03).
// Se aplica una sola vez y respeta lo que se haya creado o quitado a mano. Migra un dueño que NO es superusuario, como en producción.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import EmbeddedPostgres from 'embedded-postgres'
import pg from 'pg'

const aqui = path.dirname(fileURLToPath(import.meta.url))
const PUERTO_PG = 58611
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ova-pg-actesp-'))
const servidorPg = new EmbeddedPostgres({ databaseDir: dir, user: 'postgres', password: 'duenio', port: PUERTO_PG, persistent: false })
const ARCHIVOS = fs.readdirSync(path.join(aqui, '..', 'sql')).filter((f) => f.endsWith('.sql')).sort()
const N083 = '083_actividades_especializacion.sql'
const NUEVAS = ['ACT-E-14-ESP', 'ACT-E-15-ESP', 'ACT-E-16-ESP', 'ACT-E-17-ESP', 'ACT-E-18-ESP', 'ACT-E-19-ESP', 'ACT-E-20-ESP', 'ACT-E-21-ESP', 'ACT-E-22-ESP']
let dueno
const migrar = async (lista) => { for (const f of lista) await dueno.query(fs.readFileSync(path.join(aqui, '..', 'sql', f), 'utf8')) }
const formaciones = async (id) => (await dueno.query('SELECT formacion FROM plantilla_categoria_formacion WHERE categoria = $1 ORDER BY formacion', [id])).rows.map((x) => x.formacion)
const categorias = async () => (await dueno.query('SELECT id, nombre, tipo FROM plantilla_categorias WHERE id = ANY($1) ORDER BY id', [NUEVAS])).rows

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
  await migrar(ARCHIVOS.filter((f) => f < N083))
  // Lo que ya hay antes de esta migración: las dos generales con otras formaciones, una variante que no dice la suya y una de las nueve creada a mano.
  const cat = async (id, lista, nombre = id) => {
    await dueno.query("INSERT INTO plantilla_categorias (id, nombre, tipo) VALUES ($1, $2, 'actividad')", [id, nombre])
    for (const f of lista) await dueno.query('INSERT INTO plantilla_categoria_formacion (categoria, formacion) VALUES ($1, $2)', [id, f])
  }
  await cat('ACT-G-01', ['tecnologico', 'profesional', 'educacion-continua'])
  await cat('ACT-G-03', ['tecnologico'])
  await cat('ACT-E-16-ESP', ['especializacion'], 'Creada a mano')
  await dueno.query("INSERT INTO plantilla_subidas (nombre, html_crudo, html, subida_nombre, calificable) VALUES ('act-g-03-vieja', 'x', 'x', 'prueba', false)")
  await dueno.query("INSERT INTO plantilla_categoria (plantilla, categoria) VALUES ('act-g-03-vieja', 'ACT-G-03')")
  await migrar([N083])
})
after(async () => { await dueno?.end().catch(() => {}); await servidorPg.stop().catch(() => {}); fs.rmSync(dir, { recursive: true, force: true }) })

test('crea las nueve como actividades de Especialización y respeta la que ya existía', async () => {
  const c = await categorias()
  assert.deepEqual(c.map((x) => x.id), NUEVAS)
  assert.ok(c.every((x) => x.tipo === 'actividad'))
  assert.equal(c.find((x) => x.id === 'ACT-E-16-ESP').nombre, 'Creada a mano')
  assert.equal(c.find((x) => x.id === 'ACT-E-22-ESP').nombre, 'Juego de roles')
  for (const id of NUEVAS) assert.deepEqual(await formaciones(id), ['especializacion'])
})

test('las dos generales suman Especialización sin perder las que tenían', async () => {
  assert.deepEqual(await formaciones('ACT-G-01'), ['educacion-continua', 'especializacion', 'profesional', 'tecnologico'])
  assert.deepEqual(await formaciones('ACT-G-03'), ['especializacion', 'tecnologico'])
  // la variante que no decía su formación se sigue repartiendo: era de la única que tenía la categoría
  assert.equal((await dueno.query("SELECT formacion FROM plantilla_subidas WHERE nombre = 'act-g-03-vieja'")).rows[0].formacion, 'tecnologico')
})

test('se puede repetir y no devuelve lo que se quitó en la pantalla', async () => {
  await dueno.query("DELETE FROM plantilla_categorias WHERE id = 'ACT-E-18-ESP'")
  await dueno.query("DELETE FROM plantilla_categoria_formacion WHERE categoria = 'ACT-G-01' AND formacion = 'especializacion'")
  await migrar(ARCHIVOS) // como hace db:migrar en cada despliegue
  assert.equal((await categorias()).length, 8)
  assert.ok(!(await formaciones('ACT-G-01')).includes('especializacion'))
})

test('en una base sin las generales no las inventa', async () => {
  await dueno.query("DELETE FROM plantilla_categorias WHERE id LIKE 'ACT-%'")
  await migrar([N083])
  assert.equal((await categorias()).length, 9)
  assert.equal((await dueno.query("SELECT 1 FROM plantilla_categorias WHERE id LIKE 'ACT-G-%'")).rowCount, 0)
})
