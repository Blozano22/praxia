// Ordena el S3 por fuera de la pantalla: pasa las imágenes y audios de los cursos a Cursos/<Programa>/<Curso>/Unidad-N/Tema-M (ver src/orden-s3.js y src/carpetas-s3.js).
// No es obligatorio: «Volver a publicar lo aprobado» hace lo mismo con cada recurso que publica. Sirve para ver antes qué se movería y para el banco de fotos.
// Los archivos viejos no se borran. Se puede repetir: lo ya hecho no se hace otra vez.
//   npm run ordenar:s3                              solo informa: no copia ni cambia nada
//   npm run ordenar:s3 -- --curso <id>              informa de un solo curso
//   npm run ordenar:s3 -- --aplicar [--curso <id>]  copia y cambia (guarda un respaldo en servidor/data/)
//   npm run ordenar:s3 -- --banco [--aplicar]       el banco de fotos («Banco Imagenes DIEPO»)
//   npm run ordenar:s3 -- --videos [--aplicar] [--curso <id>]  los videos ya hechos (los copia el servicio de videos, sin volver a producirlos)
//   npm run ordenar:s3 -- --bibliografia [--aplicar] [--curso <id>]  agrega la pestaña «Bibliografía» a los videos ya hechos (la página cambia de dirección en el S3)
//   npm run ordenar:s3 -- --deshacer <respaldo>     vuelve a poner las direcciones de antes
import 'dotenv/config'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import pg from 'pg'
import { config } from '../src/config.js'
import { carpetaCurso } from '../src/carpetas-s3.js'
import { ordenarVideos, deshacerVideos } from '../src/orden-videos.js'
import { conPaciencia, llamar } from '../src/videos/servicio.js'
import { ordenarRecurso, pedirCopias, resolver, deshacer, CARPETA_BANCO } from '../src/orden-s3.js'

const args = process.argv.slice(2)
const valor = (n) => { const i = args.indexOf(n); return i < 0 ? null : args[i + 1] || '' }
const hacer = args.includes('--aplicar')
const curso = valor('--curso')
const respaldo = valor('--deshacer')
const salir = (m) => { console.error(m); process.exit(1) }
const desconocido = args.find((a, i) => !['--aplicar', '--banco', '--videos', '--bibliografia', '--curso', '--deshacer'].includes(a) && !['--curso', '--deshacer'].includes(args[i - 1]))
if (desconocido) salir('No conozco la opción «' + desconocido + '».')
if (curso === '') salir('Falta el id del curso después de --curso.')
if (respaldo === '') salir('Falta el archivo de respaldo después de --deshacer.')
if (!process.env.DATABASE_URL) salir('Falta DATABASE_URL en servidor/.env.')
const conBib = args.includes('--bibliografia')
const deVideos = args.includes('--videos') || conBib
if (deVideos && !config.servicioVideosClave) salir('Falta SERVICIO_VIDEOS_CLAVE en servidor/.env.')
if (!deVideos && !config.servicioPlantillasClave && respaldo === null) salir('Falta SERVICIO_PLANTILLAS_CLAVE en servidor/.env.')

const pedir = async (urls) => {
  try { return await pedirCopias(urls, { simular: !hacer, tiempoMs: 10 * 60 * 1000 }) } catch (e) { if (/todavía no tiene esta función/.test(e.message)) salir(e.message); throw e }
}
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
  const lista = await resolver(fotos.map((url) => ({ url })), pedir, { avance: (n, total) => console.log('  ' + n + ' de ' + total) })
  informar(lista)
  // El catálogo va al final y solo si todas las fotos quedaron: en cuanto existe, Praxia y el servicio empiezan a usar la carpeta nueva.
  if (lista.some((x) => x.estado === 'error')) salir('Hay fotos con problema: el catálogo no se pasa todavía. Repita el comando.')
  if (hacer) { for (const f of ['indice.json', 'catalogo.json']) { const [x] = await resolver([{ url: CARPETA_BANCO + f }], pedir); if (x.estado === 'error') salir('No se pudo pasar ' + f + ': ' + x.motivo); console.log(f + ': listo') } }
  process.exit(0)
}

const cliente = new pg.Client({ connectionString: process.env.DATABASE_URL })
await cliente.connect()
const consulta = (t, v) => cliente.query(t, v)
const transaccion = async (trabajo) => {
  await cliente.query('BEGIN')
  try { const r = await trabajo(cliente); await cliente.query('COMMIT'); return r } catch (e) { await cliente.query('ROLLBACK').catch(() => {}); throw e }
}
try {
  await cliente.query("SELECT set_config('app.ver_todos', 'on', false)")
  if (respaldo !== null) {
    const lineas = fs.readFileSync(respaldo, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)), dv = lineas.filter((l) => l.video)
    if (dv.length) { const v = await deshacerVideos(consulta, dv); console.log('Direcciones de antes puestas de nuevo en ' + v.hechas + ' videos. Sin tocar porque cambiaron después: ' + v.distintas + '.') }
    const r = await deshacer(transaccion, lineas.filter((l) => !l.video))
    if (!dv.length) console.log('Direcciones de antes puestas de nuevo en ' + r.hechas + ' recursos. Sin tocar porque cambiaron después: ' + r.distintas + '.')
  } else {
    const cursos = (await consulta('SELECT propietario_id, id, datos, curso FROM proyectos WHERE $1::text IS NULL OR id = $1 ORDER BY curso, id', [curso])).rows
    if (curso !== null && !cursos.length) salir('No hay un curso con ese id.')
    console.log(hacer ? 'APLICANDO' : 'SOLO INFORME (no se cambia nada)')
    const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data')
    const archivo = path.join(dir, (conBib ? 'bibliografia-videos-' : deVideos ? 'orden-videos-' : 'orden-s3-') + new Date().toISOString().replace(/[:.]/g, '-') + '.jsonl')
    const anotar = (l) => { fs.mkdirSync(dir, { recursive: true }); fs.appendFileSync(archivo, JSON.stringify(l) + '\n') }
    if (deVideos) {
      const cuenta = {}; let mb = 0, ejemplo = null
      for (const p of cursos) {
        if (!(await consulta("SELECT 1 FROM videos_trabajos WHERE propietario_id = $1 AND proyecto_id = $2 AND estado = 'subido' LIMIT 1", [p.propietario_id, p.id])).rows.length) continue
        const { ruta } = await carpetaCurso(consulta, p.propietario_id, p.id, { curso: p.curso, ...p.datos })
        console.log('- ' + p.curso + ' [' + p.id + '] → ' + ruta)
        // De a uno: cada video puede tardar varios minutos en copiarse. Un tropiezo pasajero se repite (lo ya copiado no se copia otra vez).
        await ordenarVideos({ consulta, clave: [p.propietario_id, p.id], rutaCurso: ruta, simular: !hacer, bibliografia: conBib, anotar, pedir: (json) => conPaciencia(() => llamar('POST', conBib ? '/publicados/bibliografia' : '/publicados/ordenar', undefined, { json, tiempoMs: 10 * 60 * 1000 }), [5000, 20000]),
          avance: (x) => {
            cuenta[x.estado] = (cuenta[x.estado] || 0) + 1; mb += x.mb || 0; if (x.despues) ejemplo ||= x
            if (x.motivo || x.referencias || x.estado === 'ordenado') console.log('  ' + (x.estado === 'error' ? '! ' : '') + x.codigo + ': ' + (conBib && x.estado === 'en_su_sitio' ? 'ya la tiene' : x.estado) + (x.referencias ? ' · ' + x.referencias + ' referencias' : '') + (x.motivo ? ' (' + x.motivo + ')' : ''))
          } })
      }
      const n = (e) => cuenta[e] || 0
      if (conBib) console.log('Bibliografía: ' + (hacer ? 'agregada: ' + n('ordenado') + ' · cambiaron mientras tanto (repita el comando): ' + n('cambio') : 'por agregar: ' + n('pendiente')) + ' · ya la tenían: ' + n('en_su_sitio') + ' · sin referencias en su guion: ' + n('sin_bibliografia') + ' · no se tocan: ' + n('omitido') + ' · con problema: ' + n('error'))
      else console.log('Videos: ' + (hacer ? 'pasados: ' + n('ordenado') + ' · cambiaron mientras tanto (repita el comando): ' + n('cambio') : 'por pasar: ' + n('pendiente')) + ' · ya en su carpeta: ' + n('en_su_sitio') + ' · no se tocan: ' + n('omitido') + ' · con problema: ' + n('error') + ' · ' + Math.round(mb) + ' MB')
      if (ejemplo) console.log('Ejemplo:\n  antes:  ' + ejemplo.antes + '\n  después: ' + ejemplo.despues)
      if (n('ordenado')) console.log('Respaldo: ' + archivo)
    } else {
    const todas = new Map(); let cambiados = 0, mientras = 0
    for (const p of cursos) {
      const recursos = (await consulta("SELECT id FROM pipeline_recursos WHERE propietario_id = $1 AND proyecto_id = $2 AND to_jsonb(pipeline_recursos)::text LIKE '%digitaloceanspaces.com/%' ORDER BY id", [p.propietario_id, p.id])).rows
      if (!recursos.length) continue
      const { ruta } = await carpetaCurso(consulta, p.propietario_id, p.id, { curso: p.curso, ...p.datos })
      let n = 0, listos = 0
      for (const r of recursos) {
        const o = await ordenarRecurso({ consulta, transaccion, pedir, clave: [p.propietario_id, p.id, r.id], rutaCurso: ruta, simular: !hacer, anotar })
        n += o.pendientes; for (const x of o.lista) todas.set(x.url, x)
        if (o.cambiado) { cambiados++; listos++ } else if (hacer && o.lista.some((x) => x.nueva)) mientras++
      }
      console.log('- ' + p.curso + ' [' + p.id + '] → ' + ruta + ' · archivos ' + (hacer ? 'pedidos' : 'por mover') + ': ' + n + (hacer ? ' · recursos cambiados: ' + listos : ''))
    }
    informar([...todas.values()])
    if (hacer) {
      console.log('Recursos cambiados en Praxia: ' + cambiados + ' · editados mientras tanto (repita el comando): ' + mientras)
      if (cambiados) console.log('Respaldo: ' + archivo + '\nAhora, en Praxia, «Volver a publicar lo aprobado» en esos cursos.')
    }
    }
  }
} catch (e) { console.error(e.message || e); process.exitCode = 1 } finally { await cliente.end() }
