// Copia de la «Guía de la asignatura» en la subcarpeta «Guía de la asignatura» del Drive del curso (la crea el flujo de n8n). Praxia no tiene credenciales de Drive: si «Conexión n8n» tiene la
// dirección «guardar en Drive» (clave n8n.guardar_drive), le envía el HTML a n8n (flujo n8n/guardar-en-drive.json), que crea o reemplaza el archivo.
import { conUsuario, sinUsuario } from '../db.js'
import { Q } from '../consultas.js'
import { publicar } from '../guiones/rutas.js'

export const CLAVE_GUARDAR_DRIVE = 'n8n.guardar_drive'
const MINUTOS = 0.5 // la persona está esperando la guía: no se alarga más por Drive

// Sin barras, comillas ni caracteres de control: sirve como nombre de archivo en Drive.
export const limpiarNombre = (t, max = 150) => String(t || '').replace(/[\u0000-\u001f\u007f\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim()

// Nombre estable por curso: al volver a generar, n8n actualiza el mismo archivo.
export function nombreArchivo(curso) {
  return 'Guia de la asignatura - ' + (limpiarNombre(curso) || 'curso') + '.html'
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

// Lo común a toda copia en Drive: dirección de n8n, permisos y carpeta del curso. → { estado } si no se puede, o { destino, carpeta }.
async function preparar({ usuario, lector, dueno, id }) {
  const destino = ((await sinUsuario(Q.configLeer, [[CLAVE_GUARDAR_DRIVE]])).rows[0] || {}).valor || ''
  if (!destino) return { estado: 'sin_configurar' }
  if (!id) return { estado: 'sin_carpeta' } // curso de fuera de Praxia
  if (!(await puede(usuario, dueno, id))) return { estado: 'sin_permiso' }
  const fila = await conUsuario(lector, async (c) => (await c.query(Q.pipeCarpetaDeProyecto, [dueno, id])).rows[0])
  const carpeta = String((fila && fila.carpeta) || '').trim()
  return carpeta ? { destino, carpeta } : { estado: 'sin_carpeta' }
}

// Un envío al flujo de n8n. → { j } (respuesta confirmada y con enlace de Drive) o { detalle }.
async function enviar(destino, cuerpo, minutos) {
  const r = await publicar(destino, cuerpo, minutos)
  if (r.estado < 200 || r.estado >= 300) return { detalle: 'n8n respondió con HTTP ' + r.estado }
  let j = null
  try { j = JSON.parse(r.texto) } catch { /* se informa abajo */ }
  if (!j || j.ok !== true) return { detalle: 'n8n no confirmó que guardó el archivo' }
  if (!urlDeDrive(j.url)) return { detalle: 'n8n no devolvió un enlace de Drive válido' }
  return { j }
}

const auditar = (accion, usuario, id, ip) => sinUsuario(Q.auditoriaRegistrar, [usuario.id, accion, 'proyecto', id, ip || null]).catch(() => {})
const registrar = (e) => console.error('[drive] no se pudo guardar en Drive:', e && (e.code || e.message))

// → { estado: 'guardado'|'sin_carpeta'|'sin_configurar'|'sin_permiso'|'error', url?, detalle? }. No lanza.
export async function guardarEnDrive({ usuario, lector, dueno, id, curso, html, ip }, { minutos = MINUTOS } = {}) {
  try {
    const p = await preparar({ usuario, lector, dueno, id })
    if (p.estado) return p
    const r = await enviar(p.destino, { proyecto_id: id, carpeta_raiz: p.carpeta, nombre: nombreArchivo(curso), tipo_mime: 'text/html', contenido: html }, minutos)
    if (!r.j) return fallo(r.detalle)
    await auditar('guia_guardar_drive', usuario, id, ip)
    return { estado: 'guardado', url: r.j.url }
  } catch (e) {
    registrar(e)
    return fallo('no se pudo completar el envío a n8n') // sin la causa: puede llevar direcciones internas
  }
}

// Varios HTML, uno tras otro, en la subcarpeta indicada (debe estar en la lista del flujo de n8n). Si falla el primero, no se intenta el resto.
// → { estado: 'guardado'|'parcial'|'error'|'sin_…', url?, guardados, total, fallidos: [nombres], detalle? }. No lanza.
export async function guardarVariosEnDrive({ usuario, lector, dueno, id, subcarpeta, archivos, accion, ip }, { minutos = MINUTOS } = {}) {
  const total = archivos.length
  const nada = (r) => ({ ...r, guardados: 0, total, fallidos: archivos.map((a) => a.nombre) })
  try {
    const p = await preparar({ usuario, lector, dueno, id })
    if (p.estado) return nada(p)
    const fallidos = []
    let url = urlDeDrive(p.carpeta) ? p.carpeta : undefined
    let detalle
    for (const [i, a] of archivos.entries()) {
      let r
      try {
        r = await enviar(p.destino, { proyecto_id: id, carpeta_raiz: p.carpeta, subcarpeta, nombre: a.nombre, tipo_mime: 'text/html', contenido: a.html }, minutos)
      } catch (e) { registrar(e); r = { detalle: 'no se pudo completar el envío a n8n' } }
      if (r.j) { url = r.j.url; continue }
      detalle = r.detalle
      if (i === 0) return nada(fallo(detalle))
      fallidos.push(a.nombre)
    }
    await auditar(accion, usuario, id, ip)
    const guardados = total - fallidos.length
    return { estado: fallidos.length ? 'parcial' : 'guardado', url, guardados, total, fallidos, ...(detalle ? { detalle } : {}) }
  } catch (e) {
    registrar(e)
    return nada(fallo('no se pudo completar el envío a n8n'))
  }
}
