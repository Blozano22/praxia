// Limpieza del bucket S3 al volver a publicar un recurso: las imágenes que usaba la versión publicada anterior y la nueva ya no usa se borran
// (servicio de plantillas: POST /imagenes/borrar). Para borrar una URL deben cumplirse las tres: (a) no es del banco compartido («Banco Imagenes…»),
// (b) su ruta tiene la carpeta «/Imagenes/» (las que el servicio sube por recurso) y (c) ninguna OTRA fila de pipeline_recursos la usa (consulta pipeImagenesEnUso, en eventos.js).
// Todo es «mejor esfuerzo»: un error del servicio nunca afecta al aviso de n8n.
import { config } from '../config.js'
import { Q } from '../consultas.js'

const RE_BUCKET = /^https:\/\/[^/]+\.digitaloceanspaces\.com\/.+\.(jpe?g|png|webp)(\?|$)/i
const RE_CLAVE_IMAGEN = /(url|src|imagen|image)$/i
const LOTE = 100

// Sin el #fragmento: el editor guarda el encuadre de la imagen como «…/foto.jpg#enfoque=X,Y» (docs/ENFOQUE-IMAGEN.md) y la imagen es la misma.
export const sinFragmento = (u) => (typeof u === 'string' ? u.split('#')[0] : u)

export const esUrlBucket = (v) => typeof v === 'string' && RE_BUCKET.test(v)

function recorrer(v, salida, profundidad = 0) {
  if (!v || typeof v !== 'object' || profundidad > 30) return
  if (Array.isArray(v)) { for (const x of v) recorrer(x, salida, profundidad + 1); return }
  for (const [k, x] of Object.entries(v)) {
    if (typeof x === 'string') { if (RE_CLAVE_IMAGEN.test(k) && /^https:\/\//i.test(x)) salida.add(sinFragmento(x)) } else recorrer(x, salida, profundidad + 1)
  }
}

// Todas las URLs de imagen que usa un recurso: imagen_url (o imagenUrl), actividad.imagen_url y toda cadena https cuya clave termine en url/src/imagen/image
// dentro de contenido, actividad.contenido y bibliografia.contenido.
export function urlsImagenesRecurso(f) {
  const s = new Set()
  if (!f) return []
  const p = f.imagen_url ?? f.imagenUrl
  if (typeof p === 'string' && /^https:\/\//i.test(p)) s.add(sinFragmento(p))
  const act = f.actividad
  if (act && typeof act.imagen_url === 'string' && /^https:\/\//i.test(act.imagen_url)) s.add(sinFragmento(act.imagen_url))
  recorrer(f.contenido, s)
  if (act) recorrer(act.contenido, s)
  if (f.bibliografia) recorrer(f.bibliografia.contenido, s)
  return [...s]
}

// Ruta de la URL ya decodificada (%20 → espacio), sin consulta. Si no se puede decodificar se usa tal cual.
function rutaDecodificada(u) {
  let ruta = String(u).replace(/^https:\/\/[^/]+/i, '').split(/[?#]/)[0]
  try { ruta = decodeURIComponent(ruta) } catch { /* se deja como viene */ }
  return ruta
}

// Solo se borra lo que el servicio sube por recurso (carpeta «/Imagenes/») y nunca el banco compartido de imágenes («Banco Imagenes…»).
export function esImagenBorrable(u) {
  if (!esUrlBucket(u)) return false
  const ruta = rutaDecodificada(u)
  if (/(^|\/)banco[ _-]*im[aá]genes/i.test(ruta)) return false
  return /\/Imagenes\//.test(ruta)
}

// Imágenes del bucket que estaban en la publicación anterior y ya no están, y que son borrables (generadas por recurso, no del banco).
// Sin publicación anterior (null) no hay nada que borrar. Que otro recurso las use se comprueba aparte (consulta pipeImagenesEnUso).
export function imagenesSobrantes(anteriores, nuevas) {
  if (!Array.isArray(anteriores)) return []
  const siguen = new Set((nuevas || []).map(sinFragmento))
  return [...new Set(anteriores.map(sinFragmento))].filter((u) => esImagenBorrable(u) && !siguen.has(u))
}

// Imágenes que una fila dejó de usar al cambiar (regeneración o edición): estaban ANTES, ya no están DESPUÉS, no siguen en el archivo publicado (imagenes_publicadas;
// ese se limpia al republicar) y son borrables (bucket, carpeta «/Imagenes/», nunca el banco). Todo se compara sin el #fragmento del encuadre.
// «antes» y «despues» son listas de URLs (urlsImagenesRecurso); «publicadas» es la lista guardada de la última publicación (o null).
export function imagenesDescartadas(antes, despues, publicadas) {
  const siguen = new Set([...(despues || []), ...(Array.isArray(publicadas) ? publicadas : [])].map(sinFragmento))
  return [...new Set((antes || []).map(sinFragmento))].filter((u) => esImagenBorrable(u) && !siguen.has(u))
}

// Lee las imágenes de la fila (con su lista publicada). «consulta» = (sql, valores) => Promise<{rows}>. Sin la columna imagenes_publicadas (migración 041) lanza el error 42703.
export async function leerImagenesFila(consulta, P, Y, id) {
  const f = (await consulta(Q.pipeImagenesLeer, [P, Y, id])).rows[0]
  return f ? { urls: urlsImagenesRecurso(f), publicadas: Array.isArray(f.imagenes_publicadas) ? f.imagenes_publicadas : null } : null
}

// De lo que la fila usaba antes (lectura de leerImagenesFila) y usa ahora, devuelve lo que se puede borrar del bucket: lo descartado y que ninguna OTRA fila usa.
export async function imagenesParaBorrar(consulta, P, Y, id, antes, despues) {
  if (!antes || !despues) return []
  let lista = imagenesDescartadas(antes.urls, despues.urls, [...(antes.publicadas || []), ...(despues.publicadas || [])])
  if (!lista.length) return []
  const enUso = new Set((await consulta(Q.pipeImagenesEnUso, [lista, P, Y, id])).rows.map((x) => x.url))
  lista = lista.filter((u) => !enUso.has(u))
  return lista
}

// Para las rutas del editor (sin transacción abierta): ejecuta el cambio entre la lectura de antes y la de después y pide borrar lo descartado, sin esperar y sin que
// un fallo (incluida la columna aún no migrada) afecte la respuesta.
export async function conLimpiezaDeImagenes(consulta, P, Y, id, cambio) {
  let antes = null
  try { antes = await leerImagenesFila(consulta, P, Y, id) } catch { /* sin la columna o sin lectura: no se limpia */ }
  const r = await cambio()
  if (antes && r && r.rowCount) {
    try {
      const lista = await imagenesParaBorrar(consulta, P, Y, id, antes, await leerImagenesFila(consulta, P, Y, id))
      if (lista.length) setImmediate(() => borrarImagenes(lista).catch((e) => console.error('[imagenes] ' + ((e && e.message) || e))))
    } catch (e) { console.error('[imagenes] no se pudo revisar qué imágenes sobran: ' + ((e && e.message) || e)) }
  }
  return r
}

// Llama al servicio en lotes de 100; devuelve cuántas se mandaron. Nunca lanza.
export async function borrarImagenes(urls) {
  const lista = [...new Set(urls.map(sinFragmento))].filter(esUrlBucket)
  if (!lista.length) return 0
  if (!config.servicioPlantillasClave) { console.warn('[imagenes] sin SERVICIO_PLANTILLAS_CLAVE: no se borran ' + lista.length + ' imágenes viejas'); return 0 }
  for (let i = 0; i < lista.length; i += LOTE) {
    const lote = lista.slice(i, i + LOTE)
    try {
      const r = await fetch(config.servicioPlantillasUrl + '/imagenes/borrar', { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': config.servicioPlantillasClave }, body: JSON.stringify({ urls: lote }), signal: AbortSignal.timeout(15 * 1000) })
      let d = null
      try { d = await r.json() } catch { /* sin cuerpo */ }
      console.log('[imagenes] borrado en bucket: HTTP ' + r.status + ', pedidas ' + lote.length + (d && d.borradas != null ? ', borradas ' + d.borradas : ''))
    } catch (e) { console.error('[imagenes] no se pudo borrar en el bucket: ' + ((e && e.message) || e)) }
  }
  return lista.length
}
