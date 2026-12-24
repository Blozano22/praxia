// Catálogo del banco de fotos (S3). Se descarga en el servidor, se guarda 1 hora en memoria y se entrega reducido al editor de recursos.
// Se monta en /api/banco-fotos (exige sesión y el permiso de editar recursos, igual que el guardado del contenido).
import { Router } from 'express'
import { exigirSesion } from './seguridad.js'

// Primero la carpeta limpia; mientras no exista (scripts/ordenar-s3.js --banco), la de antes, con espacios.
export const URLS_CATALOGO = ['Banco-Imagenes-DIEPO', 'Banco%20Imagenes%20DIEPO'].map((c) => 'https://diepo.sfo3.digitaloceanspaces.com/' + c + '/catalogo.json')
const VIGENCIA_MS = 60 * 60 * 1000
const TIEMPO_MAX_MS = 10 * 1000

// Deja solo {id, url, descripcion, etiquetas}. Acepta una lista o un objeto que la traiga dentro (fotos/imagenes/items/catalogo).
export function reducirCatalogo(crudo) {
  let lista = crudo
  if (!Array.isArray(lista) && lista && typeof lista === 'object') {
    lista = ['fotos', 'imagenes', 'items', 'catalogo', 'data'].map((k) => lista[k]).find(Array.isArray) || Object.values(lista).find(Array.isArray)
  }
  if (!Array.isArray(lista)) return []
  const salida = []
  for (const f of lista) {
    if (!f || typeof f !== 'object' || typeof f.url !== 'string' || !f.url) continue
    const et = Array.isArray(f.etiquetas) ? f.etiquetas : typeof f.etiquetas === 'string' ? f.etiquetas.split(/[,;]/) : []
    salida.push({
      id: String(f.id ?? ''),
      url: f.url,
      descripcion: typeof f.descripcion === 'string' ? f.descripcion : '',
      etiquetas: et.map((x) => String(x).trim()).filter(Boolean)
    })
  }
  return salida
}

let cache = null // { en, lista }

export async function obtenerCatalogo({ descargar = fetch, ahora = Date.now, urls = URLS_CATALOGO } = {}) {
  if (cache && ahora() - cache.en < VIGENCIA_MS) return cache.lista
  let resp
  for (const url of urls) { resp = await descargar(url, { signal: AbortSignal.timeout(TIEMPO_MAX_MS) }); if (resp.ok) break }
  if (!resp.ok) throw new Error('HTTP ' + resp.status)
  const lista = reducirCatalogo(await resp.json())
  if (!lista.length) throw new Error('catálogo vacío')
  cache = { en: ahora(), lista }
  return lista
}

export const vaciarCacheCatalogo = () => { cache = null }

export const rutasBancoFotos = Router()

rutasBancoFotos.get('/catalogo', exigirSesion, async (req, res) => {
  try {
    res.json(await obtenerCatalogo())
  } catch {
    res.status(502).json({ error: 'No se pudo cargar el catálogo del banco de fotos. Intente de nuevo en unos minutos.' })
  }
})
