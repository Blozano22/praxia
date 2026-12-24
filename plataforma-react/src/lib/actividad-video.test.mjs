import test from 'node:test'
import assert from 'node:assert/strict'
import { esH5p, enEditor, enlacePublicado, formatoDe, etiquetaActividad, nombreActividad, estadoVideo } from './actividad-video.js'

test('enEditor: los H5P y las actividades de los videos; un video sin actividad no', () => {
  assert.equal(esH5p({ generador: 'h5p' }), true)
  assert.equal(enEditor({ generador: 'H5P' }), true)
  assert.equal(enEditor({ generador: 'Videos', actividadVideo: true }), true)
  assert.equal(enEditor({ generador: 'Videos' }), false)
  assert.equal(enEditor(null), false)
})
test('enlacePublicado: de un video, el de su actividad y nunca el del video', () => {
  assert.equal(enlacePublicado({ enlaceRecurso: 'https://a', enlaceEntregable: 'https://b' }), 'https://a')
  assert.equal(enlacePublicado({ actividadVideo: true, enlaceRecurso: 'https://video', enlaceEntregable: 'https://b' }), 'https://b')
  assert.equal(enlacePublicado({ actividadVideo: true, enlaceRecurso: 'https://video', enlaceEntregable: null }), '')
})
test('formatoDe: la actividad de un video sale en H5P y solo la entregable en HTML', () => {
  assert.equal(formatoDe({ actividadVideo: true }), 'H5P')
  assert.equal(formatoDe({ actividadVideo: true, actividadEntregable: false }), 'H5P')
  assert.equal(formatoDe({ actividadVideo: true, actividadEntregable: true }), 'HTML')
  assert.equal(formatoDe({ generador: 'H5P', entregable: true }), 'H5P') // un recurso: su entregable es otro archivo
})
test('la etiqueta dice que es de un video y si es entregable', () => {
  assert.equal(etiquetaActividad({ actividadVideo: true }), 'Actividad de video')
  assert.equal(etiquetaActividad({ actividadVideo: true, actividadEntregable: true }), 'Actividad de video · Entregable')
  assert.equal(nombreActividad({ actividadGuion: { nombre: 'Foro' }, tipoActividad: 'Otra' }), 'Foro')
  assert.equal(nombreActividad({ tipoActividad: 'Otra' }), 'Otra')
  assert.equal(nombreActividad({}), '')
})
test('estadoVideo: cada estado tiene su texto y su tono', () => {
  const v = (estado, mas) => { const x = estadoVideo({ estado, ...mas }); return [x.texto, x.tono] }
  assert.deepEqual(v('sin'), ['Video sin generar', 'pe'])
  assert.deepEqual(v('enviando'), ['Enviando el video', 'en'])
  assert.deepEqual(v('en_cola'), ['Video en cola', 'en'])
  assert.deepEqual(v('en_revision'), ['Video esperando revisión', 'prev'])
  assert.deepEqual(v('subido', { progreso: 100 }), ['Video generado', 'ok'])
  assert.deepEqual(v('error'), ['Video con error', 'er'])
  assert.deepEqual(v('error_drive'), ['Video hecho, falló la subida', 'er'])
  assert.deepEqual(v('error_drive', { reintenta: true }), ['Video hecho, subiéndolo', 'en'])
  assert.deepEqual(v('cancelado'), ['Video cancelado', 'pe'])
  assert.deepEqual(v('rechazada'), ['Video con error', 'er'])
  assert.deepEqual(v('borrada'), ['Video no disponible', 'er'])
  assert.deepEqual(v('fallo_envio'), ['Video sin enviar', 'er'])
  assert.deepEqual(v('otro_nuevo'), ['Video: otro nuevo', 'pe'])
  assert.equal(estadoVideo(undefined).texto, 'Video sin generar')
})
test('estadoVideo: el avance solo sale mientras se genera', () => {
  assert.equal(estadoVideo({ estado: 'procesando', progreso: 44.6 }).texto, 'Generando el video · 45 %')
  assert.equal(estadoVideo({ estado: 'procesando', progreso: 0 }).texto, 'Generando el video')
  assert.equal(estadoVideo({ estado: 'procesando', progreso: null }).texto, 'Generando el video')
  assert.equal(estadoVideo({ estado: 'en_cola', progreso: 30 }).texto, 'Video en cola')
})
test('estadoVideo: el texto corto cabe en la línea de la lista (hasta 19 letras) y siempre dice que es del video', () => {
  const c = (estado, mas) => estadoVideo({ estado, ...mas }).corto
  assert.equal(c('sin'), 'Video sin generar')
  assert.equal(c('subido', { progreso: 100 }), 'Video generado')
  assert.equal(c('en_revision'), 'Video por revisar')
  assert.equal(c('procesando', { progreso: 44.6 }), 'Video al 45 %')
  assert.equal(c('procesando'), 'Generando video')
  assert.equal(c('error_drive'), 'Video sin subir')
  assert.equal(c('error_drive', { reintenta: true }), 'Subiendo el video')
  assert.equal(c('sin', { pausa: true }), 'Video en pausa')
  for (const e of ['sin', 'enviando', 'en_cola', 'procesando', 'en_revision', 'subido', 'error', 'error_drive', 'cancelado', 'rechazada', 'borrada', 'fallo_envio']) for (const mas of [{}, { reintenta: true }, { pausa: true }, { progreso: 45 }]) assert.match(c(e, mas), /^(?=.{1,19}$).*video/i, e)
})
test('estadoVideo: la pausa del microlearning no tapa lo que ya está en marcha', () => {
  assert.equal(estadoVideo({ estado: 'sin', pausa: true }).texto, 'Microlearning en pausa')
  assert.equal(estadoVideo({ estado: 'error', pausa: true }).texto, 'Microlearning en pausa')
  assert.equal(estadoVideo({ estado: 'procesando', progreso: 10, pausa: true }).texto, 'Generando el video · 10 %')
})
