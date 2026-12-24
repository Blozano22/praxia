// La ACTIVIDAD de un video (académico, podcast o microlearning). En la matriz el video es una fila más, pero su archivo lo hace el servicio de videos (src/videos/):
// por el pipeline de H5P solo pasa su actividad, sea entregable o no. Por eso, en esas filas:
//   - estado, aprobación y publicación son los de la ACTIVIDAD; cómo va el video lo dice su último pedido (videos_trabajos);
//   - plantilla y contenido quedan vacíos: la actividad va en su columna y el archivo publicado es siempre el de aparte (enlace_entregable);
//   - ese archivo es un .h5p, como el de los demás recursos; solo el de una actividad ENTREGABLE es un HTML, y solo ese va también al S3 (pedido por Roger);
//   - se pide por la vía de «regenerar», marcada con solo_actividad: en una corrida normal n8n salta las filas de video.
import { sinUsuario } from '../db.js'
import { Q } from '../consultas.js'
import { enPausa, esVideo, seReintenta } from '../videos/servicio.js'
import { esEntregable } from './entregables.js'

export const conActividadDeVideo = (f) => esVideo(f) && Boolean(f.conActividad || f.aplicaActividad || f.actividadAsignada || f.tieneActividad)
// Las de un curso (o de algunas de sus unidades; null = todas).
export const actividadesDeVideo = async (propietarioId, proyectoId, unidades = null) =>
  (await sinUsuario(Q.actVideoFilas, [propietarioId, proyectoId, unidades])).rows.filter(conActividadDeVideo)

// El «Estado» que traía la hoja en una fila de video lo escribe el equipo a mano y habla del video. Mientras no haya actividad solo cuenta lo que pasó con un pedido
// nuestro: «en proceso» (deja estado_previo) o «con error»; lo demás es «pendiente».
export function estadoActividad(f) {
  if (f.tieneActividad || f.estado === 'ERROR') return f.estado
  return f.estado === 'EN_PROCESO' && f.estadoPrevio ? 'EN_PROCESO' : 'PENDIENTE'
}
export const faltaActividadDeVideo = (f) => !f.tieneActividad && estadoActividad(f) !== 'EN_PROCESO'
// Las que salen solas con «Generar H5P» de su unidad: las pendientes y, si se pidió reintentar, las que fallaron.
export const porGenerarDeVideo = (f, errores = false) => estadoActividad(f) === 'PENDIENTE' || (errores && f.estado === 'ERROR')

// Cómo va el video, según su último pedido. Sin pedido: «sin» generar.
function estadoVideo(f, t) {
  const pausa = !(t && t.estado === 'subido') && Boolean(enPausa(f))
  return { estado: t ? t.estado : 'sin', progreso: (t && t.progreso) ?? null, en: (t && t.actualizadoEn) || null, ...(t && seReintenta(t.archivos) ? { reintenta: true } : {}), ...(pausa ? { pausa: true } : {}) }
}
// Sin actividad todavía, la observación que traía la hoja también habla del video: solo se muestra la que dejó Praxia al no poder generarla.
const observacionActividad = (f) => (f.tieneActividad || f.estado === 'ERROR' || /^No se /.test(f.observaciones || '') ? f.observaciones : null)
// La lista del curso con las filas de video que tienen actividad vistas como lo que son: su actividad. No se manda el enlace del video (aquí no se abre).
export async function conActividadesDeVideo(propietarioId, proyectoId, recursos) {
  if (!recursos.some(conActividadDeVideo)) return recursos
  let trabajos = new Map()
  try { trabajos = new Map((await sinUsuario(Q.videosUltimos, [propietarioId, proyectoId])).rows.map((t) => [t.recursoId, t])) } catch (e) { if (!e || e.code !== '42P01') throw e } // sin la tabla (migración 048 pendiente)
  return recursos.map((f) => (conActividadDeVideo(f)
    ? { ...f, actividadVideo: true, estado: estadoActividad(f), observaciones: observacionActividad(f), conContenido: Boolean(f.tieneActividad), entregable: false, actividadEntregable: esEntregable(f.actividadPlantilla || f.actividadAsignada),
      plantilla: null, enlaceRecurso: null, formatoArchivo: null, omision: null, video: estadoVideo(f, trabajos.get(f.id)) }
    : f))
}

// Lo que se puede volver a generar de una fila de video: su actividad completa o algunas de sus imágenes. x = ítem de normalizarRegenerar.
// Pedir «las imágenes» sin decir cuáles deja imagenes en null: quien lanza lo rechaza (sin la lista, el servicio las buscaría en el recurso, que aquí no existe).
export function itemDeVideo(x) {
  if (!x.partes || x.partes.includes('actividad') || !x.partes.includes('imagenes')) return { codigo: x.codigo, partes: ['actividad'], imagenes: null }
  const imagenes = (x.imagenes || []).map((r) => (r === 'IMAGEN_EJEMPLO' ? 'actividad:IMAGEN_EJEMPLO' : r)).filter((r) => r.startsWith('actividad:'))
  return { codigo: x.codigo, partes: ['imagenes'], imagenes: imagenes.length ? imagenes : null }
}
// El ítem como lo recibe n8n. Al rehacer solo imágenes, la plantilla es la de la actividad que ya existe; al rehacerla completa, la asignada (sin ella, n8n usa la de la hoja).
export function ordenDeVideo(x, asignada, actividad) {
  const act = actividad && actividad.contenido ? { plantilla: actividad.plantilla, contenido: actividad.contenido } : null
  const plantilla = (x.imagenes && act && act.plantilla) || asignada || (act && act.plantilla)
  return { codigo: x.codigo, partes: x.partes, ...(x.imagenes ? { imagenes: x.imagenes } : {}), solo_actividad: true, ...(plantilla ? { actividad_plantilla: plantilla } : {}),
    actual: { contenido: {}, actividad: act, bibliografia: null, imagen_url: null, imagen_url_actividad: (act && actividad.imagen_url) || null } }
}

// Una fila leída para abrirla, publicarla o descargarla, solo con su actividad (si antes fue un recurso H5P puede conservar contenido que ya no cuenta).
export const soloActividad = (f) => ({ ...f, plantilla: null, contenido: null, bibliografia: null, imagenUrl: null, enlaceRecurso: null })

// El archivo de una actividad que no es entregable no debe llamarse «ENTREGABLE»: en Moodle se monta distinto. n8n también decide el formato con este rótulo:
// ACTIVIDAD → .h5p · ENTREGABLE → .html.
export const rotuloActividad = (plantilla) => (esEntregable(plantilla) ? 'ENTREGABLE' : 'ACTIVIDAD')

// ---- avisos de n8n sobre la fila de un video
const MOTIVOS = {
  generador_no_h5p: 'el generador de recursos todavía no hace las de los videos',
  sin_plantilla: 'no tiene una plantilla asignada; use «Actualizar actividades asignadas» en su unidad',
  sin_guion: 'la matriz no tiene el enlace a su guion',
  no_encontrado: 'su video no aparece en la matriz'
}
export const notaOmitida = (motivo) => 'No se generó la actividad: ' + (MOTIVOS[motivo] || 'el generador la omitió (' + String(motivo || '').replace(/_/g, ' ') + ')') + '.'

// ¿Tiene HTML que guardar en el S3 o que mostrar? Los recursos de siempre, sí; de los videos, solo la actividad entregable. x = fila de la lista del curso.
export const conHtmlS3 = (x) => !x.actividadVideo || Boolean(x.actividadEntregable)

// ¿Es el resultado de PUBLICAR la actividad y no el de generarla? (al generarla queda por revisar, nunca «GENERADO»)
export const esPublicacionDeVideo = (ev) => ev.parte === 'entregable' || ev.estado === 'GENERADO' || /^(Entregable |Error al publicar|Error al generar el (H5P|HTML) del entregable)/.test(ev.observaciones || '')

// n8n la publica como «entregable»; aquí es la actividad del video, lo sea o no.
const observacionAviso = (t) => t && t.replace(/^Entregable /, '').replace(/^(Error [^:]*)del entregable/, '$1de la actividad').replace(/^(Error [^:]*)el entregable/, '$1la actividad')

// El aviso habla solo de la actividad: la plantilla (act-…) y el enlace que trae no son los del recurso. Si terminó sin traerla (el guion no la tiene o no se pudo armar), es
// un error aunque n8n diga «por revisar».
export function avisoDeVideo(ev, teniaActividad) {
  const suyo = { ...ev, plantilla: null, contenido: null, imagen_url: null, bibliografia: null, enlace_recurso: null, observaciones: observacionAviso(ev.observaciones), partes_regeneradas: teniaActividad ? ev.partes_regeneradas : null }
  if (ev.estado !== 'POR_REVISAR' || ev.actividad) return suyo
  const motivo = String(ev.alerta_actividad || '').replace(/^ALERTA\s+actividad no generada:\s*/i, '').replace(/;\s*regenere el recurso\s*$/i, '').replace(/[.\s]+$/, '').trim()
  return { ...suyo, estado: 'ERROR', alerta_actividad: '', partes_regeneradas: null, observaciones: 'No se generó la actividad: ' + (motivo || 'no se encontró en el guion de este video') + '.' }
}
