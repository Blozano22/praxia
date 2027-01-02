// Notificaciones de la auditoría de unidades (servidor/src/notificaciones.js) y avisos breves de la esquina inferior derecha.
// El servidor avisa al instante por EventSource; si esa conexión falla, se consulta cada minuto. Con la pestaña oculta no se mantiene la conexión.
import { useEffect, useRef, useSyncExternalStore } from 'react'
import { segunCurso } from './agrupacion.js'
import { api, RUTA_API } from './api.js'

const RESPALDO_MS = 60000
const MAX_AVISOS = 3

const crearAlmacen = (inicial) => {
  let valor = inicial
  const oyentes = new Set()
  const suscribir = (f) => { oyentes.add(f); return () => oyentes.delete(f) }
  const ver = () => valor
  return { ver, poner: (v) => { valor = v; oyentes.forEach((f) => f()) }, usar: () => useSyncExternalStore(suscribir, ver) }
}
const VACIO = { lista: [], sinLeer: 0 }
const notas = crearAlmacen(VACIO)
const avisos = crearAlmacen([])
export const useNotificaciones = notas.usar
export const useAvisos = avisos.usar

// Aviso breve con barra de tiempo: { tono: 'azul'|'verde'|'naranja'|'morado', titulo, texto } o { nota } (una notificación).
let serie = 0
// El de una notificación que juntó otro mensaje reemplaza al anterior.
export const avisar = (a) => avisos.poner([...avisos.ver().filter((x) => !a.nota || x.nota?.id !== a.nota.id), { id: ++serie, ...a }].slice(-MAX_AVISOS))
export const quitarAviso = (id) => avisos.poner(avisos.ver().filter((x) => x.id !== id))

let vistas = null // ya anunciadas; null hasta la primera carga: lo que había de antes solo cuenta en la campana
let trayendo = null, otra = false, vuelta = 0
const clave = (n) => n.id + '|' + n.creada_en // una que junta mensajes conserva el id y cambia la fecha
async function traer() {
  if (trayendo) { otra = true; return trayendo }
  const mia = vuelta
  trayendo = (async () => {
    try {
      const r = await api('GET', '/notificaciones')
      if (mia !== vuelta) return
      notas.poner(r)
      const nuevas = vistas ? r.lista.filter((n) => !n.leida && !vistas.has(clave(n))).reverse() : []
      vistas = new Set([...(vistas || []), ...r.lista.map(clave)])
      // La pantalla que ya lo está mostrando (el chat abierto) lo recibe y evita el aviso con preventDefault.
      for (const nota of nuevas) if (window.dispatchEvent(new CustomEvent('praxia:notificacion', { detail: nota, cancelable: true }))) avisar({ nota })
    } catch { /* sin red o sesión vencida: se intenta en la siguiente */ }
  })()
  await trayendo
  trayendo = null
  if (otra) { otra = false; if (mia === vuelta) await traer() }
}

export const refrescar = () => traer()
export async function leer(ids) {
  const { lista, sinLeer } = notas.ver()
  const mias = lista.filter((n) => !n.leida && (!ids || ids.includes(n.id)))
  if (ids && !mias.length) return
  notas.poner({ lista: lista.map((n) => (mias.includes(n) ? { ...n, leida: true } : n)), sinLeer: ids ? Math.max(0, sinLeer - mias.length) : 0 })
  try { await api('POST', '/notificaciones/leidas', ids ? { ids: mias.map((n) => n.id) } : { todas: true }) } catch { traer() }
}

let canal = null, reloj = null
const cerrar = () => { if (canal) canal.close(); canal = null }
const conectar = () => {
  if (document.visibilityState !== 'visible') return cerrar()
  if (canal && canal.readyState !== EventSource.CLOSED) return
  canal = new EventSource(RUTA_API + '/notificaciones/vivo')
  canal.addEventListener('lista', traer)
  canal.addEventListener('nueva', traer)
  canal.addEventListener('cambio', () => { traer(); window.dispatchEvent(new Event('praxia:cambio')) }) // alguien editó o eliminó un mensaje
}
const respaldo = () => { if (document.visibilityState !== 'visible') return; conectar(); traer() }
let yo = ''
export const esMio = (m) => Boolean(m.envio || (yo && m.autor_id === yo)) // mensaje escrito por quien tiene la sesión
export function arrancarNotificaciones(id) {
  yo = id
  if (reloj) return
  reloj = setInterval(respaldo, RESPALDO_MS)
  document.addEventListener('visibilitychange', conectar)
  traer(); conectar()
}
export function detenerNotificaciones() {
  clearInterval(reloj); reloj = null; vuelta++; vistas = null
  document.removeEventListener('visibilitychange', conectar)
  cerrar(); notas.poner(VACIO); avisos.poner([])
}

// Llama a `f()` cuando otra persona edita o elimina un mensaje.
export function useAlCambiarMensajes(f) {
  const ultima = useRef(f)
  ultima.current = f
  useEffect(() => {
    const oir = () => ultima.current()
    window.addEventListener('praxia:cambio', oir)
    return () => window.removeEventListener('praxia:cambio', oir)
  }, [])
}

// Llama a `f(nota, evento)` cuando llega una notificación.
export function useAlNotificar(f) {
  const ultima = useRef(f)
  ultima.current = f
  useEffect(() => {
    const oir = (e) => ultima.current(e.detail, e)
    window.addEventListener('praxia:notificacion', oir)
    return () => window.removeEventListener('praxia:notificacion', oir)
  }, [])
}

// [2] → «el Tema 2»; [1, 2] → «los temas 1 y 2».
export const listaTemas = (l) => (!l || !l.length ? 'un tema' : l.length === 1 ? 'el Tema ' + l[0] : 'los temas ' + l.slice(0, -1).join(', ') + ' y ' + l[l.length - 1])

// Qué dice cada notificación → { tono, icono, titulo }. Al diseñador se le aclara cuando es del auditor de calidad (nivel 2). Cada una, con la palabra de su curso («unidad» o «módulo»).
export const textoNota = (n) => { const t = nota(n); return { ...t, titulo: segunCurso(n, t.titulo) } }
const cuantos = (n, uno, varios) => (n.veces > 1 ? n.veces + ' ' + varios : uno)
function nota(n) {
  const quien = n.autor || 'Alguien', unidad = 'la Unidad ' + n.unidad, temas = listaTemas(n.temas) + ' de ' + unidad
  const cargo = n.para === 'disenador' && n.nivel === 2 ? ' (auditor de calidad)' : ''
  switch (n.tipo) {
    case 'temas_enviados': return { tono: 'azul', icono: 'enviar', titulo: quien + ' le envió ' + temas }
    case 'temas_reenviados': return { tono: 'azul', icono: 'enviar', titulo: quien + ' le envió de nuevo ' + temas }
    case 'temas_aprobados': return { tono: 'verde', icono: 'check', titulo: quien + ' aprobó ' + temas + ' y ' + (n.temas && n.temas.length > 1 ? 'los' : 'lo') + ' envió al auditor de calidad' }
    case 'curso_devuelto': return { tono: 'naranja', icono: 'volver', titulo: quien + ' le devolvió el curso' } // sin pedir correcciones: queda como si no se hubiera enviado
    case 'temas_devueltos': return { tono: 'naranja', icono: 'volver', titulo: quien + ' le devolvió los temas que estaba revisando' } // los demás ya están en calidad
    case 'curso_aprobado': return { tono: 'verde', icono: 'check', titulo: quien + ' aprobó el curso completo' }
    case 'unidad_enviada': return { tono: 'azul', icono: 'enviar', titulo: quien + ' le envió ' + unidad }
    case 'unidad_reenviada': return { tono: 'azul', icono: 'enviar', titulo: quien + ' le envió de nuevo ' + unidad }
    case 'unidad_aprobada': return { tono: 'verde', icono: 'check', titulo: quien + ' aprobó ' + unidad }
    case 'correccion': return { tono: 'naranja', icono: 'lapiz', titulo: quien + cargo + ' pide un cambio en ' + n.codigo }
    case 'corregido': return { tono: 'azul', icono: 'check', titulo: quien + ' corrigió ' + n.codigo }
    case 'comentario': return { tono: 'azul', icono: 'chat', titulo: quien + cargo + ' dejó ' + cuantos(n, 'un comentario', 'comentarios') + ' en ' + n.codigo }
    case 'chat': return { tono: 'azul', icono: 'chat', titulo: quien + cargo + ' escribió ' + cuantos(n, '', 'mensajes ') + 'en el chat de ' + unidad }
    case 'video_enviado': return { tono: 'azul', icono: 'enviar', titulo: n.nivel === 2 ? quien + ' aprobó el video ' + n.codigo + ': ya puede oírlo y revisarlo' : quien + ' le envió el video ' + n.codigo + ' para revisar' }
    case 'video_corregido': return { tono: 'azul', icono: 'check', titulo: quien + ' corrigió el video ' + n.codigo }
    case 'video_correccion': return { tono: 'naranja', icono: 'lapiz', titulo: quien + cargo + ' pide cambios en el video ' + n.codigo }
    case 'video_auditado': return { tono: 'verde', icono: 'check', titulo: quien + cargo + ' aprobó el video ' + n.codigo + (n.nivel === 2 ? ': ya puede generarlo' : '; se graba la voz y pasa al auditor de calidad') }
    case 'video_sin_voz': return { tono: 'naranja', icono: 'lapiz', titulo: 'No se pudo grabar la voz del video ' + n.codigo }
    case 'asignado': return { tono: 'verde', icono: 'curso', titulo: quien + ' le asignó un curso para auditar' }
    default: return { tono: 'azul', icono: 'chat', titulo: 'Hay una novedad en ' + unidad }
  }
}

export function hace(fecha, ahora = Date.now()) {
  const d = new Date(fecha), min = Math.floor((ahora - d) / 60000)
  if (min < 1) return 'ahora'
  if (min < 60) return 'hace ' + min + ' min'
  if (min < 24 * 60) return 'hace ' + Math.floor(min / 60) + ' h'
  const dias = Math.floor(min / 1440)
  return dias === 1 ? 'ayer' : dias < 7 ? 'hace ' + dias + ' días' : d.toLocaleDateString()
}
