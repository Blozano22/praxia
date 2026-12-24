// Al publicar, el HTML de una presentación (U1-PRES) o de una actividad entregable se guarda en Drive (lo hace n8n) y TAMBIÉN en el S3, en la carpeta del recurso:
//   Cursos/<Programa>/<Curso>/Unidad-N/Tema-M/HTML/<nombre>.html
// DIEPO lo muestra en Moodle con un iframe a esa dirección. Por eso el nombre no cambia después de la primera vez, aunque cambie el título: al volver a publicar
// se reemplaza el mismo archivo y Moodle muestra lo nuevo sin tocar el enlace. Lo arma y lo sube el servicio de plantillas (POST /moodle con «guardar»), que tiene las claves.
// Un fallo aquí nunca impide publicar en Drive: queda anotado en pipeline_recursos.html_s3 (sql/061) y se ve en la lista.
import { config } from '../config.js'
import { sinUsuario } from '../db.js'
import { Q } from '../consultas.js'
import { carpetaRecurso } from '../carpetas-s3.js'
import { esUrlImagen } from './eventos.js'
import { nombreArchivo } from './entregables.js'
import { conVozUrl, vozDe } from './voz.js'

export const esPresentacion = (codigo) => /^U\d+-PRES$/.test(String(codigo || ''))

// Nombre del archivo: el que ya tenía si sigue en la misma carpeta; si no, el mismo que en Drive.
export function nombreHtml(fila, parte, ruta) {
  const url = fila.htmlS3 && fila.htmlS3[parte] && fila.htmlS3[parte].url
  try {
    const p = url ? decodeURIComponent(new URL(url).pathname) : ''
    if (p.endsWith('.html') && p.slice(0, p.lastIndexOf('/')).endsWith('/' + ruta)) return p.slice(p.lastIndexOf('/') + 1, -5)
  } catch { /* dirección ilegible: nombre nuevo */ }
  return nombreArchivo(fila, parte === 'entregable' && (fila.rotulo || true)) // rotulo: actividad de un video (actividad-video.js)
}

// Lo que hay que guardar de una fila recién aprobada: [{ parte, cuerpo }]. Vacío si el recurso solo sale como .h5p.
export function pedidosHtml(fila, rutaCurso, entregable) {
  const ruta = carpetaRecurso(rutaCurso, fila.codigo, fila.unidad) + '/HTML'
  const con = (parte, plantilla, contenido, imagen, voz) => ({ parte, cuerpo: { plantilla, contenido: conVozUrl(contenido, ...vozDe(fila.voz, voz)), ...(esUrlImagen(imagen) ? { imagen_url: imagen } : {}), guardar: { ruta, nombre: nombreHtml(fila, parte, ruta) } } })
  const l = []
  if (esPresentacion(fila.codigo)) l.push(con('recurso', fila.plantilla, fila.contenido, fila.imagenUrl, 'recurso'))
  if (entregable) l.push(con('entregable', fila.actividad.plantilla, fila.actividad.contenido, fila.actividad.imagen_url, 'actividad'))
  return l
}

async function pedir(cuerpo) {
  const r = await fetch(config.servicioPlantillasUrl + '/moodle', { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': config.servicioPlantillasClave }, body: JSON.stringify(cuerpo), signal: AbortSignal.timeout(90 * 1000) })
  const d = /json/i.test(r.headers.get('content-type') || '') ? await r.json().catch(() => null) : null
  if (r.ok && !d) throw new Error('el servicio de plantillas todavía no tiene esta función: hay que subir su versión nueva')
  if (!r.ok || !d || !/^https:\/\//.test(d.url || '')) throw new Error((d && d.error) || 'el servicio respondió ' + r.status)
  return d.url
}

// Nunca lanza. Se llama sin esperarla: publicar en Drive no depende de esto.
export async function guardarHtmlS3({ fila, rutaCurso, entregable, usuarioId, proyectoId }) {
  if (!config.servicioPlantillasClave) return
  for (const { parte, cuerpo } of pedidosHtml(fila, rutaCurso, entregable)) {
    const previo = (fila.htmlS3 && fila.htmlS3[parte]) || {}
    let dato
    try { dato = { url: await pedir(cuerpo), en: new Date().toISOString() } } catch (e) {
      const motivo = String((e && e.message) || e).replace(/\s+/g, ' ').slice(0, 300)
      console.warn('[html-s3] ' + proyectoId + ' ' + (fila.codigo || fila.id) + ' ' + parte + ': ' + motivo)
      dato = { ...(previo.url ? { url: previo.url, en: previo.en } : {}), error: motivo, error_en: new Date().toISOString() }
    }
    try { await sinUsuario(Q.htmlS3Guardar, [usuarioId, proyectoId, fila.id, JSON.stringify({ [parte]: dato })]) } catch (e) { console.warn('[html-s3] no se pudo anotar la dirección: ' + ((e && e.message) || e)) } // sin la columna (migración 061 pendiente)
  }
}

// Para la lista del curso: Map id → html_s3. Sin la columna (migración 061 pendiente), vacío.
export async function htmlS3Curso(propietarioId, proyectoId) {
  try { return new Map((await sinUsuario(Q.htmlS3Leer, [propietarioId, proyectoId])).rows.map((f) => [f.id, f.htmlS3])) } catch (e) { if (e && e.code === '42703') return new Map(); throw e }
}
