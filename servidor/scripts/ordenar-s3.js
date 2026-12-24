// Ordena el S3: copia los archivos de los cursos a carpetas sin espacios ni tildes y deja Praxia usando las direcciones nuevas (ver src/orden-s3.js).
// Los archivos viejos no se borran. Se puede repetir: lo ya hecho no se hace otra vez.
//   npm run ordenar:s3                              solo informa: no copia ni cambia nada
//   npm run ordenar:s3 -- --curso <id>              informa de un solo curso
//   npm run ordenar:s3 -- --aplicar [--curso <id>]  copia y cambia (guarda un respaldo en servidor/data/)
//   npm run ordenar:s3 -- --banco [--aplicar]       el banco de fotos («Banco Imagenes DIEPO»)
//   npm run ordenar:s3 -- --deshacer <respaldo>     vuelve a poner las direcciones de antes
import 'dotenv/config'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import pg from 'pg'
import { buscarCeldas, urlsSucias, resolver, aplicar, deshacer, CARPETA_BANCO } from '../src/orden-s3.js'

const args = process.argv.slice(2)
const valor = (n) => { const i = args.indexOf(n); return i < 0 ? null : args[i + 1] || '' }
const hacer = args.includes('--aplicar')
const curso = valor('--curso')
const respaldo = valor('--deshacer')
const salir = (m) => { console.error(m); process.exit(1) }
const desconocido = args.find((a, i) => !['--aplicar', '--banco', '--curso', '--deshacer'].includes(a) && !['--curso', '--deshacer'].includes(args[i - 1]))
if (desconocido) salir('No conozco la opción «' + desconocido + '».')
if (curso === '') salir('Falta el id del curso después de --curso.')
if (respaldo === '') salir('Falta el archivo de respaldo después de --deshacer.')
const base = process.env.DATABASE_URL
if (!base) salir('Falta DATABASE_URL en servidor/.env.')
const servicio = (process.env.SERVICIO_PLANTILLAS_URL || 'https://proyectos.americana.edu.co/plantillas-diepo').replace(/\/+$/, '')
const clave = process.env.SERVICIO_PLANTILLAS_CLAVE
if (!clave && respaldo === null) salir('Falta SERVICIO_PLANTILLAS_CLAVE en servidor/.env.')

async function pedir(urls) {
  const r = await fetch(servicio + '/almacen/ordenar', { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': clave }, body: JSON.stringify({ urls, simular: !hacer }), signal: AbortSignal.timeout(10 * 60 * 1000) })
  if (r.status === 404) salir('El servicio de plantillas todavía no tiene esta función: hay que subir su versión nueva primero.')
  const d = await r.json().catch(() => null)
  if (!r.ok || !d || !Array.isArray(d.resultado)) throw new Error('el servicio respondió ' + r.status + (d && d.error ? ': ' + d.error : ''))
  return d.resultado
}
const avance = (n, total) => console.log('  ' + n + ' de ' + total)
const informar = (lista) => {
  const n = (e) => lista.filter((x) => x.estado === e).length
  console.log('Archivos: ' + lista.length + ' · ' + (hacer ? 'copiados: ' + n('copiada') : 'por copiar: ' + n('pendiente')) + ' · ya estaban copiados: ' + n('ya_copiada') + ' · con problema: ' + n('error'))
  for (const x of lista.filter((y) => y.estado === 'error').slice(0, 30)) console.log('  ! ' + x.motivo + ' → ' + x.url)
  const ej = lista.find((x) => x.nueva && x.nueva !== x.url)
  if (ej) console.log('Ejemplo:\n  antes:  ' + ej.url + '\n  después: ' + ej.nueva)
}

if (args.includes('--banco')) {
  const r = await fetch(CARPETA_BANCO + 'catalogo.json', { signal: AbortSignal.timeout(60000) })
  if (!r.ok) salir('No se pudo leer el catálogo del banco (' + r.status + ').')
  const fotos = [...new Set(((await r.json()).imagenes || []).map((i) => i && i.url).filter(Boolean))]
  console.log('Banco de fotos: ' + fotos.length + ' fotos.')
  const lista = await resolver(fotos, pedir, { avance })
  informar(lista)
  // El catálogo va al final y solo si todas las fotos quedaron: en cuanto existe, Praxia y el servicio empiezan a usar la carpeta nueva.
  if (lista.some((x) => x.estado === 'error')) salir('Hay fotos con problema: el catálogo no se pasa todavía. Repita el comando.')
  if (hacer) { for (const f of ['indice.json', 'catalogo.json']) { const [x] = await resolver([CARPETA_BANCO + f], pedir); if (x.estado === 'error') salir('No se pudo pasar ' + f + ': ' + x.motivo); console.log(f + ': listo') } }
  process.exit(0)
}

// Lista de cursos con su nombre y su id: sale en el informe (para probar con uno: --curso <id>) y al terminar.
async function listar(ids) {
  const filas = (await cliente.query("SELECT DISTINCT ON (id) id, coalesce(nullif(to_jsonb(p) ->> 'curso', ''), '(sin nombre)') AS nombre FROM proyectos p WHERE id = ANY($1) ORDER BY id", [ids])).rows
  const nombre = new Map(filas.map((p) => [p.id, p.nombre]))
  for (const id of ids) console.log('  - ' + (nombre.get(id) || '(curso borrado de la lista)') + ' [' + id + ']')
}

const cliente = new pg.Client({ connectionString: base })
await cliente.connect()
try {
  await cliente.query("SELECT set_config('app.ver_todos', 'on', false)")
  if (respaldo !== null) {
    const lineas = fs.readFileSync(respaldo, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))
    const r = await deshacer(cliente, lineas)
    console.log('Direcciones de antes puestas de nuevo en ' + r.hechas + ' datos. Sin tocar porque cambiaron después: ' + r.distintas + '.')
  } else {
    const celdas = await buscarCeldas((t, v) => cliente.query(t, v), curso)
    const urls = [...new Set(celdas.flatMap((c) => urlsSucias(c.antes)))]
    console.log((hacer ? 'APLICANDO' : 'SOLO INFORME (no se cambia nada)') + ' · cursos: ' + new Set(celdas.map((c) => c.proyecto)).size + ' · direcciones con espacios o tildes: ' + urls.length)
    if (!hacer) await listar([...new Set(celdas.map((c) => c.proyecto))])
    if (urls.length) {
      const lista = await resolver(urls, pedir, { avance })
      informar(lista)
      if (hacer) {
        const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data')
        fs.mkdirSync(dir, { recursive: true })
        const archivo = path.join(dir, 'orden-s3-' + new Date().toISOString().replace(/[:.]/g, '-') + '.jsonl')
        const r = await aplicar(cliente, celdas, new Map(lista.filter((x) => x.nueva).map((x) => [x.url, x.nueva])), (l) => fs.appendFileSync(archivo, JSON.stringify(l) + '\n'))
        console.log('Datos cambiados en Praxia: ' + r.cambiadas + ' · editados mientras tanto (repita el comando): ' + r.editadas + ' · sin cambio: ' + r.sinCambio)
        if (r.cambiadas + r.editadas) console.log('Respaldo: ' + archivo)
        if (r.proyectos.size) {
          console.log('Ahora, en Praxia, «Volver a publicar lo aprobado» en estos cursos:')
          await listar([...r.proyectos])
        }
      }
    }
  }
} finally { await cliente.end() }
