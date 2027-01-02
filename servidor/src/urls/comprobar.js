// ¿Responde la URL nueva? Petición GET con las mismas defensas anti-SSRF de la bibliografía: cada salto se valida, sin cookies y sin leer el cuerpo.
import { pedir, validarDestino } from '../bibliografia/red.js'

const UA = 'Mozilla/5.0 (compatible; PraxiaUrls/1.0)'
const TIEMPO = 15000

// → { ok, detalle, huella, tipo }. Solo vale una respuesta 2xx: un 403 de un archivo no público en S3 no sirve.
export async function comprobarUrl(texto, deps = {}) {
  const validar = deps.validar || validarDestino
  const solicitar = deps.pedir || pedir
  let actual = texto
  try {
    for (let salto = 0; salto < 5; salto++) {
      const u = await validar(actual)
      const r = await solicitar(u, { redirect: 'manual', signal: AbortSignal.timeout(TIEMPO), headers: { 'user-agent': UA, accept: '*/*' } }, TIEMPO)
      try { r.body && (await r.body.cancel()) } catch { /* sin cuerpo */ }
      if (r.status >= 300 && r.status < 400 && r.headers.get('location')) { actual = new URL(r.headers.get('location'), u).href; continue }
      // huella = ETag + tamaño: dos copias con la misma huella son el mismo archivo.
      const etag = r.headers.get('etag'), largo = r.headers.get('content-length')
      return r.status >= 200 && r.status < 300 ? { ok: true, detalle: '', huella: etag && largo ? etag + '|' + largo : '', tipo: r.headers.get('content-type') || '' } : { ok: false, detalle: 'El enlace nuevo responde con el error ' + r.status + '.' }
    }
    return { ok: false, detalle: 'El enlace nuevo redirige demasiadas veces.' }
  } catch (e) {
    const interna = /interna|no permitido|http o https|usuario ni clave/i.test(e && e.message)
    return { ok: false, detalle: interna ? 'El enlace nuevo apunta a una dirección no permitida.' : 'El enlace nuevo no responde.' }
  }
}
