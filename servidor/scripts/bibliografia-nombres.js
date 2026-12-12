// Rellena el nombre del syllabus (título del Google Doc) en las lecturas de bibliografía que no lo tienen. Idempotente; solo toca syllabus_titulo.
// Uso: npm run bibliografia:nombres   (los documentos deben permitir lectura con el enlace; los borrados o privados se omiten)
import 'dotenv/config'
import pg from 'pg'

const url = process.env.DATABASE_URL || process.env.DATABASE_URL_DUENO
if (!url) { console.error('Falta DATABASE_URL en servidor/.env.'); process.exit(1) }
const { Q } = await import('../src/consultas.js')
const ENT = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&nbsp;': ' ' }
async function nombre(id) {
  const r = await fetch('https://docs.google.com/document/d/' + id + '/edit', { redirect: 'follow', signal: AbortSignal.timeout(15000) })
  if (!r.ok) return ''
  const m = /<title>([^<]{1,400})<\/title>/i.exec((await r.text()).slice(0, 200000))
  return m ? m[1].replace(/&(?:amp|lt|gt|quot|#39|nbsp);/g, (x) => ENT[x]).replace(/\s*[-–]\s*Documentos de Google\s*$/i, '').replace(/\s+/g, ' ').trim().slice(0, 250) : ''
}
const c = new pg.Client({ connectionString: url })
await c.connect()
let hechos = 0, omitidos = 0
try {
  await c.query('BEGIN'); await c.query("SELECT set_config('app.ver_todos', 'on', true)")
  const filas = (await c.query(Q.bibTituloSinNombre)).rows
  await c.query('COMMIT')
  for (const f of filas) {
    const t = await nombre(f.syllabus_doc).catch(() => '')
    if (!t || /^(Documentos de Google|Google Docs|Iniciar sesión)/i.test(t)) { omitidos++; continue }
    await c.query('BEGIN'); await c.query("SELECT set_config('app.usuario_id', $1, true)", [f.propietario_id])   // la política de filas solo deja escribir lo propio
    await c.query(Q.bibTituloGuardar, [f.id, f.propietario_id, t]); await c.query('COMMIT'); hechos++
  }
  console.log('Nombres guardados: ' + hechos + ' · sin nombre legible (privados o borrados): ' + omitidos + ' · lecturas revisadas: ' + filas.length)
} finally { await c.end() }
