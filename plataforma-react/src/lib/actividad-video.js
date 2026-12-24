// La actividad de un VIDEO (académico, podcast o microlearning). En la matriz el video es una fila más, pero su archivo se hace en «Generación de videos»: en la lista
// de recursos y en el editor solo se trabaja su actividad y del video se dice en qué va, sin llevar a él. El servidor marca esas filas con actividadVideo: true
// (servidor/src/pipeline/actividad-video.js). Sin React: se prueba con node --test (actividad-video.test.mjs).

export const esH5p = (r) => String((r && r.generador) || '').toUpperCase() === 'H5P'
// Lo que se genera, se revisa y se publica en la pantalla de recursos: los H5P y las actividades de los videos.
export const enEditor = (r) => esH5p(r) || !!(r && r.actividadVideo)
// El archivo que quedó publicado en Drive: el del recurso o, si es la actividad de un video, el de ella.
export const enlacePublicado = (r) => (r.actividadVideo ? r.enlaceEntregable : r.enlaceRecurso) || ''
// En qué formato se publica y se descarga: «H5P», como los demás recursos; de los videos, solo la actividad ENTREGABLE sale en «HTML» (pedido por Roger).
export const formatoDe = (r) => (r.actividadVideo && r.actividadEntregable ? 'HTML' : 'H5P')
export const etiquetaActividad = (r) => 'Actividad de video' + (r.actividadEntregable ? ' · Entregable' : '')
export const nombreActividad = (r) => (r.actividadGuion && r.actividadGuion.nombre) || r.tipoActividad || ''

// Estado del video → [texto, tono, explicación, texto corto si el largo no cabe en la línea de la lista del editor]. Los tonos son los de las etiquetas de la lista:
// ok, en (en marcha), prev (espera a alguien), er y pe (nada hecho).
const DONDE = '«Generación de videos»'
const VIDEO = {
  sin: ['Video sin generar', 'pe', 'Este video todavía no se ha generado. Se pide en ' + DONDE + '.'],
  enviando: ['Enviando el video', 'en', 'Se está enviando al servicio de videos.'],
  en_cola: ['Video en cola', 'en', 'Espera su turno en el servicio de videos.'],
  procesando: ['Generando el video', 'en', 'El servicio de videos lo está haciendo.', 'Generando video'],
  en_revision: ['Video esperando revisión', 'prev', 'Para seguir, alguien debe revisarlo en ' + DONDE + '.', 'Video por revisar'],
  subido: ['Video generado', 'ok', 'El video ya está listo.'],
  error: ['Video con error', 'er', 'No se pudo generar. Se puede repetir en ' + DONDE + '.'],
  error_drive: ['Video hecho, falló la subida', 'er', 'El video está hecho, pero no se pudo subir. Se reintenta en ' + DONDE + '.', 'Video sin subir'],
  cancelado: ['Video cancelado', 'pe', 'Se canceló antes de terminar. Se puede pedir de nuevo en ' + DONDE + '.'],
  rechazada: ['Video con error', 'er', 'El servicio de videos no pudo leer su guion.'],
  borrada: ['Video no disponible', 'er', 'Ya no está en el servidor de videos: hay que generarlo de nuevo en ' + DONDE + '.'],
  fallo_envio: ['Video sin enviar', 'er', 'No se pudo enviar al servicio de videos. Se puede pedir de nuevo en ' + DONDE + '.']
}
const EN_MARCHA = ['enviando', 'en_cola', 'procesando', 'en_revision']

// En qué va el video de esa fila. v = { estado, progreso, reintenta?, pausa? } (lo que manda el servidor).
export function estadoVideo(v) {
  const e = (v && v.estado) || 'sin'
  if (v && v.pausa && !EN_MARCHA.includes(e)) return { texto: 'Microlearning en pausa', corto: 'Video en pausa', tono: 'pe', ayuda: 'Por ahora no se generan microlearning.' }
  if (e === 'error_drive' && v.reintenta) return { texto: 'Video hecho, subiéndolo', corto: 'Subiendo el video', tono: 'en', ayuda: 'El video está hecho; la subida se vuelve a intentar sola.' }
  const [texto, tono, ayuda, corto] = VIDEO[e] || ['Video: ' + String(e).replace(/_/g, ' '), 'pe', '']
  const p = Math.round(Number(v && v.progreso))
  const avance = e === 'procesando' && p > 0 && p < 100 ? p + ' %' : ''
  return { texto: avance ? texto + ' · ' + avance : texto, corto: avance ? 'Video al ' + avance : corto || texto, tono, ayuda }
}
