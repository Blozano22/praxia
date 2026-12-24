// Imágenes de un recurso cuyo enlace ya no abre (p. ej. las que quedaron en Drive y perdieron el acceso público): el campo tiene dirección, así que nadie las daba por faltantes.
// Solo se revisan direcciones que son una imagen y de sitios conocidos (Drive y el S3 de la DIEPO). Una falla de red o un «demasiadas peticiones» NO cuenta como rota.
// La misma regla está en el servicio de plantillas (src/imagenes_rotas.mjs), que es quien las vuelve a generar: si cambia una, cambiar la otra.
const RE_REVISABLE = /^https:\/\/(?:drive\.google\.com\/(?:thumbnail|uc)\?|lh3\.googleusercontent\.com\/|diepo\.sfo3\.(?:cdn\.)?digitaloceanspaces\.com\/[^?#]+\.(?:jpe?g|png|webp|gif|svg)(?:[?#]|$))/i
const BIEN_MS = 10 * 60 * 1000, MAL_MS = 60 * 1000, A_LA_VEZ = 8, MAX_GUARDADAS = 5000
const guardadas = new Map() // dirección → { rota, hasta }
const sinEnfoque = (u) => u.replace(/#.*$/, '')

// [{ ruta, url }] de las imágenes de una fila { imagenUrl, contenido, actividad }. IMAGEN_EJEMPLO = la principal; «actividad:» delante de las de la actividad.
export function imagenesDe(f) {
  const l = []
  const ir = (v, ruta) => {
    if (typeof v === 'string') { if (RE_REVISABLE.test(v)) l.push({ ruta, url: v }) } else if (Array.isArray(v)) v.forEach((x, i) => ir(x, ruta + '[' + i + ']'))
    else if (v && typeof v === 'object') for (const k of Object.keys(v)) ir(v[k], ruta && !ruta.endsWith(':') ? ruta + '.' + k : ruta + k)
  }
  ir(f.imagenUrl, 'IMAGEN_EJEMPLO'); ir(f.contenido, '')
  if (f.actividad) { ir(f.actividad.imagen_url, 'actividad:IMAGEN_EJEMPLO'); ir(f.actividad.contenido, 'actividad:') }
  return l
}

async function probar(url, buscar) {
  const r = await buscar(url, { signal: AbortSignal.timeout(12000) })
  const tipo = String(r.headers.get('content-type') || '')
  try { await r.body?.cancel() } catch { /* ya cerrada */ }
  if ([401, 403, 404, 410].includes(r.status)) return true
  return r.status === 200 && /^text\/html/i.test(tipo) // Google manda a la página de inicio de sesión
}
async function rota(url, buscar) {
  for (let i = 0; i < 2; i++) { try { if (!(await probar(url, buscar))) return false } catch { return false } } // se confirma con una segunda prueba
  return true
}

// Cuáles de esas direcciones no abren: Set con las direcciones tal como vinieron.
export async function imagenesRotas(urls, { buscar = fetch, ahora = Date.now } = {}) {
  const pend = [...new Set(urls.filter((u) => typeof u === 'string' && RE_REVISABLE.test(u)).map(sinEnfoque))].filter((u) => !(guardadas.get(u)?.hasta > ahora()))
  if (guardadas.size > MAX_GUARDADAS) guardadas.clear()
  const hilo = async () => { while (pend.length) { const u = pend.shift(), mal = await rota(u, buscar); guardadas.set(u, { rota: mal, hasta: ahora() + (mal ? MAL_MS : BIEN_MS) }) } }
  const revisar = [...pend]
  await Promise.all(Array.from({ length: Math.min(A_LA_VEZ, revisar.length) }, hilo))
  return new Set(urls.filter((u) => typeof u === 'string' && guardadas.get(sinEnfoque(u))?.rota))
}
