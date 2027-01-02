// La matriz también puede estar en una hoja de Google: se baja como Excel y se lee igual que un archivo subido.
// Praxia no entra con ninguna cuenta: la hoja debe estar compartida con «cualquier persona con el enlace».
import { descargarGoogle, ErrorGoogle, RE_ID } from '../piloto/google.js'
import { ErrorArchivo } from './comparativa.js'

const MAX = 5 * 1024 * 1024

// El identificador de una hoja de Google o de un Excel guardado en Drive; null si el enlace es otra cosa.
export function idDeHoja(enlace) {
  let u
  try { u = new URL(String(enlace || '').trim()) } catch { return null }
  if (u.protocol !== 'https:' || !['docs.google.com', 'drive.google.com'].includes(u.hostname)) return null
  const id = (/^\/(?:spreadsheets|file)\/(?:u\/\d+\/)?d\/([^/]+)/.exec(u.pathname) || [])[1] || (/^\/(?:open|uc)$/.test(u.pathname) && u.searchParams.get('id')) || ''
  return RE_ID.test(id) ? id : null
}

// → { nombre, datos } con el libro completo (.xlsx). Lanza ErrorArchivo con lo que la persona debe hacer.
export async function leerHoja(enlace, deps = {}) {
  const id = idDeHoja(enlace)
  if (!id) throw new ErrorArchivo('Ese enlace no es de una hoja de Google. Ábrala y copie la dirección completa: empieza por docs.google.com/spreadsheets.')
  const bajar = deps.descargar || descargarGoogle
  const rutas = ['https://docs.google.com/spreadsheets/d/' + id + '/export?format=xlsx', 'https://drive.google.com/uc?export=download&id=' + id] // la segunda: un Excel subido a Drive
  let motivo = ''
  for (const url of rutas) {
    try {
      const r = await bajar(url, { maxBytes: MAX, tiempoMs: 25000 })
      if (r.estado === 200 && r.datos.subarray(0, 2).toString('latin1') === 'PK') return { nombre: String(r.nombre || '').replace(/\.xlsx$/i, ''), datos: r.datos }
    } catch (e) {
      if (!(e instanceof ErrorGoogle)) throw e
      if (!motivo || e.codigo === 'demasiado_grande') motivo = e.codigo
    }
  }
  throw new ErrorArchivo(motivo === 'demasiado_grande' ? 'La hoja pasa de 5 MB.'
    : motivo === 'tiempo' || motivo === 'error_descarga' ? 'Google no respondió. Inténtelo de nuevo en un momento.'
      : 'No se pudo abrir la hoja. En Google, pulse «Compartir», elija «Cualquier persona con el enlace» y vuelva a leerla.')
}
