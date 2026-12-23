// Diseños de ejemplo de la galería (carpeta /ejemplos), con su contenido ya puesto. No van dentro de la página: se piden al verlos.
// Los que empiezan por «o-» son HTML hechos a mano, tal cual. Lo usan la galería de plantillas y la vista previa de «Categorías para n8n».
import { RUTA_API } from './api.js'

// { clave: { nivel | 'unico': ruta } }
export const CATALOGO = (() => {
  const c = {}
  __EJEMPLOS__.forEach((ruta) => {
    const o = /^originales\/([a-z0-9-]+)\.html$/.exec(ruta)
    if (o) { c['o-' + o[1]] = { unico: ruta }; return }
    const m = /^([a-z0-9-]+?)-(diepo)\.html$/.exec(ruta)
    if (m) (c[m[1]] = c[m[1]] || {})[m[2]] = ruta
  })
  return c
})()

// Cada ejemplo se pide una vez; si falla no se guarda el fallo, para que se pueda reintentar.
const cache = new Map()
const traer = (ruta) => {
  if (!cache.has(ruta)) {
    const pide = fetch(RUTA_API.replace(/\/api$/, '') + '/ejemplos/' + ruta).then((r) => { if (!r.ok) throw new Error('No se pudo cargar el ejemplo.'); return r.text() })
    pide.catch(() => cache.delete(ruta))
    cache.set(ruta, pide)
  }
  return cache.get(ruta)
}
export const CARGA = Object.fromEntries(__EJEMPLOS__.map((ruta) => [ruta, () => traer(ruta)]))

// Las plantillas publicadas (las que descarga n8n) se llaman casi igual que los diseños de la galería: acordeon-v2 → acordeon-2.
const NOMBRE_PUBLICO = { 'estudio-casos': 'casos', 'diagrama-flujo': 'flujo', 'mapa-conceptual': 'mapa', 'linea-tiempo': 'lineatiempo' }
export const nombrePublico = (k) => {
  if (k.startsWith('pub-')) return k.slice(4) // variante activa sin diseño de ejemplo en la galería: la clave ES su nombre publicado
  if (k.startsWith('o-')) return '' // los HTML originales hechos a mano no se publican
  const m = /^(.*?)(?:-v(\d+))?$/.exec(k)
  const base = NOMBRE_PUBLICO[m[1]] || m[1]
  return m[2] ? base + '-' + m[2] : base
}

// Clave del diseño de ejemplo que corresponde a una plantilla publicada (o null si no hay uno con contenido).
export const ejemploDe = (nombre) => Object.keys(CATALOGO).find((k) => nombrePublico(k) === nombre) || null

// HTML del ejemplo (con su contenido puesto), o null.
export async function cargarEjemplo(nombre) {
  const k = ejemploDe(nombre)
  const ruta = k && Object.values(CATALOGO[k])[0]
  return ruta && CARGA[ruta] ? CARGA[ruta]() : null
}
