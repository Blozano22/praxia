// Informe de referencias bibliográficas por syllabus: genera un Excel con dos hojas («Resumen por syllabus» y «Referencias»).
// Uso: npm run informe:bibliografia [-- archivo.xls]   (por defecto: informe-bibliografia-AAAA-MM-DD.xls en la carpeta actual)
// Solo lee: toma la última lectura de bibliografía de cada syllabus (la terminada si la hay) y también lista los syllabus sin lectura.
import 'dotenv/config'
import fs from 'node:fs'
import pg from 'pg'
import { pathToFileURL } from 'node:url'
import { Q } from '../src/consultas.js'
import { armarInforme, libroExcel } from '../src/bibliografia/informe.js'

async function principal() {
  const url = process.env.DATABASE_URL || process.env.DATABASE_URL_DUENO
  if (!url) { console.error('Falta DATABASE_URL en servidor/.env.'); process.exit(1) }
  const destino = process.argv[2] || 'informe-bibliografia-' + new Date().toISOString().slice(0, 10) + '.xls'
  const cliente = new pg.Client({ connectionString: url })
  await cliente.connect()
  try {
    await cliente.query('BEGIN READ ONLY')
    await cliente.query("SELECT set_config('app.ver_todos', 'on', true)")   // sin esto la base solo muestra lo de un usuario
    const proyectos = (await cliente.query(Q.bibInformeProyectos)).rows
    const lecturas = (await cliente.query(Q.bibInformeLecturas)).rows
    const fuentes = (await cliente.query(Q.bibInformeFuentes, [[...new Set(lecturas.map(t => t.id))]])).rows
    const coincidencias = (await cliente.query(Q.bibInformeCoincidencias)).rows
    await cliente.query('COMMIT')
    const informe = armarInforme(proyectos, lecturas, fuentes, { soloConGuiones: true, coincidencias, resaltar: ['Syllabus Fundamentos Administración.'] })
    fs.writeFileSync(destino, libroExcel(informe))
    const conRefs = informe.resumen.filter(r => r.total > 0).length
    console.log('Listo: ' + destino + ' · ' + informe.syllabus.length + ' syllabus, ' + informe.resumen.length + ' lecturas (' + conRefs + ' con referencias) · ' + informe.referencias.length + ' referencias.')
  } finally { await cliente.end() }
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) principal().catch(e => { console.error('No se pudo generar el informe: ' + e.message); process.exit(1) })
