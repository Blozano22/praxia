// El .zip del agente (el «Download ZIP» de GitHub) → solo lo que se reparte a los diseñadores, revisado y listo para guardar.
// Lo que sale de aquí se instala en los equipos de otras personas: se acepta por lista, nunca por exclusión.
import { createHash } from 'node:crypto'
import { promisify } from 'node:util'
import { gzip } from 'node:zlib'
import JSZip from 'jszip'

const MAX_ARCHIVOS = 6000, MAX_BYTES = 60 * 1024 * 1024
// La misma lista está en herramientas/actualizar.mjs: si cambia aquí, cambia allá.
export const PERMITIDO = /^(?:\.claude\/(?:skills|agents)\/.+|herramientas\/.+|[^/]+\.md|[^/]+\.skill|px-carga\.js|\.gitignore)$/
const PROPIOS = /^(?:avance|CLAUDE)\.md$|(?:^|\/)(?:__pycache__|node_modules)\/|\.pyc$/i // bitácora de una persona y restos de programas
const PROGRAMA = /\.(?:exe|dll|com|scr|msi|bat|cmd|ps1|vbs|lnk|reg|jar)$/i
const CLAVE = /-----BEGIN [A-Z ]*PRIVATE KEY|\bAKIA[0-9A-Z]{16}\b|\bgh[pousr]_[A-Za-z0-9]{30,}|\bgithub_pat_\w{30,}|\bsk-(?:proj-|ant-)?[A-Za-z0-9_-]{32,}/
const EXIGE = ['.claude/skills/revisar-diepo/SKILL.md', '.claude/skills/crear-plantilla/SKILL.md', '.claude/skills/auditoria-recursos-diepo/scripts/aprender.js', 'herramientas/actualizar.mjs']

export class PaqueteNoValido extends Error {}
export const sha = (b) => createHash('sha256').update(b).digest('hex')
export const rutaSegura = (r) => PERMITIDO.test(r) && !/[\\:*?"<>|\x00-\x1f]/.test(r) && r.split('/').every((p) => p && p !== '.' && p !== '..' && !/[. ]$/.test(p) && !/^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(p))

// → { manifiesto: { ruta: sha }, huella, contenido: { ruta: base64 } }
export async function leerPaquete(datos) {
  let zip
  try { zip = await JSZip.loadAsync(datos) } catch { throw new PaqueteNoValido('Ese archivo no es un .zip o llegó incompleto.') }
  const todos = Object.values(zip.files).filter((f) => !f.dir).map((f) => ({ f, ruta: f.unsafeOriginalName || f.name }))
  if (todos.length > MAX_ARCHIVOS) throw new PaqueteNoValido('El .zip trae demasiados archivos.')
  // GitHub mete todo dentro de una carpeta (AGENTE-DIEPO-main/): se quita si es una sola para todos.
  const raiz = todos.length ? todos[0].ruta.split('/')[0] + '/' : ''
  const corta = todos.some((x) => x.ruta.startsWith('.claude/')) || !todos.every((x) => x.ruta.startsWith(raiz)) ? 0 : raiz.length
  const elegidos = todos.map((x) => ({ f: x.f, ruta: x.ruta.slice(corta) })).filter((x) => PERMITIDO.test(x.ruta) && !PROPIOS.test(x.ruta)).sort((a, b) => (a.ruta < b.ruta ? -1 : 1))
  const faltan = EXIGE.filter((r) => !elegidos.some((x) => x.ruta === r))
  if (faltan.length) throw new PaqueteNoValido('No parece el .zip de AGENTE-DIEPO: le falta ' + faltan[0] + '.')
  if (elegidos.reduce((s, x) => s + ((x.f._data && x.f._data.uncompressedSize) || 0), 0) > MAX_BYTES) throw new PaqueteNoValido('El .zip es demasiado grande.')
  const manifiesto = {}, contenido = {}, vistos = new Set()
  let peso = 0
  for (const { f, ruta } of elegidos) {
    if (!rutaSegura(ruta) || vistos.has(ruta.toLowerCase())) throw new PaqueteNoValido('Hay un nombre de archivo que no se puede instalar: ' + ruta.slice(0, 120))
    if (PROGRAMA.test(ruta)) throw new PaqueteNoValido('No se reparten programas: quite ' + ruta)
    vistos.add(ruta.toLowerCase())
    let b
    try { b = await f.async('nodebuffer') } catch { throw new PaqueteNoValido('El .zip está dañado en ' + ruta) }
    if ((peso += b.length) > MAX_BYTES) throw new PaqueteNoValido('El .zip es demasiado grande.')
    if (CLAVE.test(b.toString('latin1'))) throw new PaqueteNoValido('Parece que hay una clave escrita en ' + ruta + '. Quítela antes de publicar.')
    manifiesto[ruta] = sha(b); contenido[ruta] = b.toString('base64')
  }
  return { manifiesto, contenido, huella: sha(JSON.stringify(manifiesto)) }
}

export const comprimir = (numero, contenido) => promisify(gzip)(JSON.stringify({ numero, archivos: contenido }))

export function comparar(antes, ahora) {
  const a = antes || {}
  return { nuevos: Object.keys(ahora).filter((r) => !(r in a)).length, cambian: Object.keys(ahora).filter((r) => r in a && a[r] !== ahora[r]).length, salen: Object.keys(a).filter((r) => !(r in ahora)).length, total: Object.keys(ahora).length }
}
