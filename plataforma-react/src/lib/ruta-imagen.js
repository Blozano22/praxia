// Busca en el contenido (JSON) de un recurso la ruta del campo de texto cuyo valor es la URL de una imagen (la que se vio en la vista previa).
// Módulo puro (sin DOM) para poder probarlo con node. Compara la URL tal cual, con &amp; limpiado y con decodeURI/encodeURI, sin el «#fragmento» (las
// plantillas le agregan #escena, #clave-1… a la misma imagen). La «?query» SÍ cuenta: en Drive (thumbnail?id=…) es lo único que distingue una imagen de otra.

function sinEsc(u) { return String(u).replace(/&amp;/g, '&') }

function sinHash(u) { return u.replace(/#.*$/, '') }

function sinQuery(u) { return u.replace(/[?#].*$/, '') }

// Todas las formas equivalentes de una URL (para comparar la guardada con la que normalizó el navegador).
export function variantesUrl(u) {
  const base = sinEsc(String(u || '').trim())
  const set = new Set()
  const meter = (x) => { if (x) { set.add(x); set.add(sinHash(x)) } }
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

// Ruta con puntos («pantallas.1.ilustracion.url») del primer campo string cuya URL es la de la imagen; null si no hay.
// Respaldo: si la vista mostró la URL sin «?query» (una plantilla que la recorta), vale el campo que coincide sin su query, solo si es uno solo.
export function rutaDeImagen(contenido, url) {
  if (!contenido || typeof contenido !== 'object' || !url) return null
  const campos = []
  const rec = (v, ruta, prof) => {
    if (prof > 12) return
    if (typeof v === 'string') { if (ruta && /^(https?:)?\/\//i.test(v.trim())) campos.push([ruta, v.trim()]); return }
    if (v && typeof v === 'object') for (const k of Object.keys(v)) rec(v[k], ruta ? ruta + '.' + k : k, prof + 1)
  }
  rec(contenido, '', 0)
  const igual = campos.find(([, v]) => mismaUrl(v, url))
  if (igual) return igual[0]
  if (sinHash(sinEsc(String(url).trim())).includes('?')) return null
  const sinQ = campos.filter(([, v]) => mismaUrl(sinQuery(v), url))
  return sinQ.length === 1 ? sinQ[0][0] : null
}

// Texto legible de una ruta para el título del cuadro: «pantallas 1 · ilustracion · url».
export function rutaLegible(ruta) {
  return String(ruta || '').replace(/\[(\d+)\]/g, '.$1').split('.').filter(Boolean).join(' · ')
}

// «ideas.2.imagen_url» → «ideas[2].imagen_url»: así pide las posiciones de una lista el servidor al regenerar una imagen (RE_RUTA en pipeline/lanzar.js).
export function rutaConCorchetes(ruta) {
  return String(ruta || '').replace(/\.(\d+)(?=\.|\[|$)/g, '[$1]')
}
