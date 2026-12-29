// Copia de la «Guía de la asignatura» en la subcarpeta «Guía de la asignatura» del Drive del curso (la crea el flujo de n8n). Praxia no tiene credenciales de Drive: si «Conexión n8n» tiene la
// dirección «guardar en Drive» (clave n8n.guardar_drive), le envía el HTML a n8n (flujo n8n/guardar-en-drive.json), que crea o reemplaza el archivo.
import { conUsuario, sinUsuario } from '../db.js'
import { Q } from '../consultas.js'
import { publicar } from '../guiones/rutas.js'

export const CLAVE_GUARDAR_DRIVE = 'n8n.guardar_drive'
const MINUTOS = 0.5 // la persona está esperando la guía: no se alarga más por Drive

// Nombre estable por curso: al volver a generar, n8n actualiza el mismo archivo.
export function nombreArchivo(curso) {
  const limpio = String(curso || '').replace(/[\u0000-\u001f\u007f\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 150).trim()
  return 'Guia de la asignatura - ' + (limpio || 'curso') + '.html'
}

export function urlDeDrive(u) {
  if (typeof u !== 'string' || u.length > 600) return false
  try {
    const x = new URL(u)
    return x.protocol === 'https:' && ['drive.google.com', 'docs.google.com'].includes(x.hostname) && !x.username && !x.password && !x.port
  } catch { return false }
}

async function puede(usuario, dueno, id) {
  if (dueno === usuario.id || (usuario.roles || []).includes('admin')) return true
  const f = (await sinUsuario(Q.disenoObtener, [dueno, id])).rows[0]
  return !!f && f.disenador_ids.includes(usuario.id)
}

const fallo = (detalle) => ({ estado: 'error', detalle })

// → { estado: 'guardado'|'sin_carpeta'|'sin_configurar'|'sin_permiso'|'error', url?, detalle? }. No lanza.
export async function guardarEnDrive({ usuario, lector, dueno, id, curso, html, ip }, { minutos = MINUTOS } = {}) {
  try {
    const destino = ((await sinUsuario(Q.configLeer, [[CLAVE_GUARDAR_DRIVE]])).rows[0] || {}).valor || ''
    if (!destino) return { estado: 'sin_configurar' }
    if (!id) return { estado: 'sin_carpeta' } // curso de fuera de Praxia
    if (!(await puede(usuario, dueno, id))) return { estado: 'sin_permiso' }
    const fila = await conUsuario(lector, async (c) => (await c.query(Q.pipeCarpetaDeProyecto, [dueno, id])).rows[0])
    const carpeta = String((fila && fila.carpeta) || '').trim()
    if (!carpeta) return { estado: 'sin_carpeta' }
    const r = await publicar(destino, { proyecto_id: id, carpeta_raiz: carpeta, nombre: nombreArchivo(curso), tipo_mime: 'text/html', contenido: html }, minutos)
    if (r.estado < 200 || r.estado >= 300) return fallo('n8n respondió con HTTP ' + r.estado)
    let j = null
    try { j = JSON.parse(r.texto) } catch { /* se informa abajo */ }
    if (!j || j.ok !== true) return fallo('n8n no confirmó que guardó el archivo')
    if (!urlDeDrive(j.url)) return fallo('n8n no devolvió un enlace de Drive válido')
    await sinUsuario(Q.auditoriaRegistrar, [usuario.id, 'guia_guardar_drive', 'proyecto', id, ip || null]).catch(() => {})
    return { estado: 'guardado', url: j.url }
  } catch (e) {
    console.error('[guia] no se pudo guardar en Drive:', e && (e.code || e.message))
    return fallo('no se pudo completar el envío a n8n') // sin la causa: puede llevar direcciones internas
  }
}
