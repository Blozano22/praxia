// Informe de recursos con imágenes cuyo enlace ya no abre, en todos los cursos. Solo lee: no cambia nada.
//   npm run imagenes:rotas                  todos los cursos
//   npm run imagenes:rotas -- --curso <id>  uno solo
import 'dotenv/config'
import pg from 'pg'
import { imagenesDe, imagenesRotas } from '../src/imagenes-rotas.js'

const args = process.argv.slice(2), i = args.indexOf('--curso'), curso = i < 0 ? null : args[i + 1] || ''
const salir = (m) => { console.error(m); process.exit(1) }
if (args.some((a, n) => a !== '--curso' && n !== i + 1) || (i < 0 && args.length)) salir('Opción no conocida. Use: npm run imagenes:rotas -- --curso <id>')
if (curso === '') salir('Falta el id del curso después de --curso.')
if (!process.env.DATABASE_URL) salir('Falta DATABASE_URL en servidor/.env.')
const cliente = new pg.Client({ connectionString: process.env.DATABASE_URL })
await cliente.connect()
try {
  await cliente.query('BEGIN READ ONLY')
  await cliente.query("SELECT set_config('app.ver_todos', 'on', true)")
  const filas = (await cliente.query(`SELECT p.id, p.curso, r.codigo, r.id AS recurso, r.estado, r.imagen_url AS "imagenUrl", to_jsonb(r) -> 'contenido' AS contenido, r.actividad
    FROM pipeline_recursos r JOIN proyectos p ON p.propietario_id = r.propietario_id AND p.id = r.proyecto_id
   WHERE ($1::text IS NULL OR p.id = $1) ORDER BY p.curso, p.id, r.unidad NULLS LAST, r.codigo`, [curso])).rows
  await cliente.query('COMMIT')
  const con = filas.map((f) => ({ ...f, imagenes: imagenesDe(f) })).filter((f) => f.imagenes.length)
  const rotas = await imagenesRotas(con.flatMap((f) => f.imagenes.map((x) => x.url)))
  let actual = '', recursos = 0, total = 0, sueltas = 0
  for (const f of con) {
    const mal = f.imagenes.filter((x) => rotas.has(x.url)), propias = mal.filter((x) => !x.ruta.endsWith('IMAGEN_EJEMPLO'))
    if (!mal.length) continue
    // Con imágenes propias la plantilla casi nunca usa la principal: si lo único roto es esa, se avisa aparte para no alarmar.
    const soloPrincipal = !propias.length && f.imagenes.some((x) => !x.ruta.endsWith('IMAGEN_EJEMPLO'))
    if (f.id !== actual) { actual = f.id; console.log('- ' + f.curso + ' [' + f.id + ']') }
    console.log('    ' + (f.codigo || f.recurso) + ' (' + f.estado + '): ' + (soloPrincipal ? 'solo la imagen principal, que quizá la plantilla no usa' : mal.length + (mal.length === 1 ? ' imagen que no abre' : ' imágenes que no abren')))
    if (soloPrincipal) sueltas++; else { recursos++; total += mal.length }
  }
  console.log('Revisados: ' + con.length + ' recursos con imágenes · con imágenes que no abren: ' + recursos + ' (' + total + ' imágenes)' + (sueltas ? ' · solo la principal: ' + sueltas : ''))
  if (recursos) console.log('Para arreglarlos: abra cada recurso y use «Más acciones › Generar imágenes que faltan».')
} finally { await cliente.end() }
