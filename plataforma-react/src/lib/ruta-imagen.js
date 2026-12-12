// Busca en el contenido (JSON) de un recurso la ruta del campo de texto cuyo valor es la URL de una imagen (la que se vio en la vista previa).
// Módulo puro (sin DOM) para poder probarlo con node. Compara la URL tal cual, con &amp; limpiado, decodeURI/encodeURI y sin la parte «?query» / «#hash».

function sinEsc(u) { return String(u).replace(/&amp;/g, '&') }

function sinQuery(u) { return u.replace(/[?#].*$/, '') }

// Todas las formas equivalentes de una URL (para comparar la guardada con la que normalizó el navegador).
export function variantesUrl(u) {
  const base = sinEsc(String(u || '').trim())
  const set = new Set()
  const meter = (x) => { if (x) { set.add(x); set.add(sinQuery(x)) } }
  meter(base)
  let d = ''
  try { d = decodeURI(base) } catch { d = '' }
  if (d) { meter(d); try { meter(encodeURI(d)) } catch { /* sin variante */ } }
  set.delete('')
  return set
}

export function mismaUrl(a, b) {
  if (!a || !b) return false
  const va = variantesUrl(a), vb = variantesUrl(b)
  for (const x of va) if (vb.has(x)) return true
  return false
}

// Ruta con puntos («pantallas.1.ilustracion.url») del primer campo string que coincide con la URL; null si no hay.
export function rutaDeImagen(contenido, url) {
  if (!contenido || typeof contenido !== 'object' || !url) return null
  const rec = (v, ruta, prof) => {
    if (prof > 12) return null
    if (typeof v === 'string') return ruta && /^(https?:)?\/\//i.test(v.trim()) && mismaUrl(v.trim(), url) ? ruta : null
    if (v && typeof v === 'object') {
      for (const k of Object.keys(v)) {
        const r = rec(v[k], ruta ? ruta + '.' + k : k, prof + 1)
        if (r) return r
      }
    }
    return null
  }
  return rec(contenido, '', 0)
}

// Texto legible de una ruta para el título del cuadro: «pantallas 1 · ilustracion · url».
export function rutaLegible(ruta) {
  return String(ruta || '').replace(/\[(\d+)\]/g, '.$1').split('.').filter(Boolean).join(' · ')
}
