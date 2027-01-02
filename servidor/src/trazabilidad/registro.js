// Trazabilidad de los cursos, registro (migración 068): trazar(…) deja en «curso_eventos» cada paso de un curso. Se llama DESPUÉS de guardar el paso y nunca lo hace fallar.
// La lectura (pantalla «Seguimiento») está en lectura.js.
// Los mensajes no se copian al registro: se leen de sus tablas (correccion_mensajes, auditoria_mensajes, auditoria_chat), así un mensaje editado o eliminado también cambia aquí.
//
// Tipos de evento (tipo · datos):
//   curso_creado {montado} · curso_cambiado {campos: nombre | programa | syllabus | carpeta} · bibliografia_leida {cuantas} · unidades_pedidas · unidades_creadas {unidades} · unidades_aprobadas {unidades, montado} · unidades_reabiertas {unidades}
//   guiones_pedidos · guiones_generados {cuantos, otra_vez} · guiones_aprobados {montado} · guiones_reabiertos · guion_cambiado (otro documento) · guion_actualizado (el mismo, con otro contenido)   (unidad y temas)
//   guia_generada {drive} · sustento_generado {unidades} · presentaciones_tema {cuantas, drive}
//   enviado_diseno · disenador_asignado|disenador_quitado {persona_id, persona, eliminado} · devuelto_diseno
//   matrices_pedidas {unidades, modo} · matrices_listas {unidades, errores} · sin_plantillas {activo} (la administración dejó pasar el curso sin plantillas, o lo devolvió al paso normal) · actividades_actualizadas · recursos_pedidos {unidades, codigos, modo} · recursos_listos {generados, errores} · cola_quitada {codigos}
//   recurso_editado {veces, partes: recurso | actividad | bibliografia | imagen} (con nivel: lo editó ese auditor) · recurso_aprobado · curso_republicado {cuantos} · variante_cambiada {plantilla, primera} (primera: en un curso sin plantillas, la que se le eligió al recurso) · variantes_guiones {cuantas} · actividad_separada · actividad_unida · voz_revisada · recurso_descargado {veces, partes} (no cuenta como movimiento del curso)
//   videos_pedidos {cuantos, codigos} · video_listo · video_fallo {motivo} · video_rechazado (los tres, automáticos) · video_aprobado · video_cancelado · video_reintentado {subir} · video_editables · video_eliminado
//   video_a_auditoria · video_corregido · video_correccion {cuantas} · video_auditado   (nivel 1 = pedagógica, 2 = de calidad; migraciones 077 y 078). video_aprobado {auditado}: con las dos aprobaciones, lo mandó a generar
//   evaluaciones_pedidas {evaluaciones} · evaluaciones_listas {cuantas, error} · correccion_pedida|corregida|cerrada|reabierta {correccion_id}
//   auditor_asignado|auditor_quitado {persona_id, persona, eliminado} · temas_enviados · auditoria_parte {partes} (aprobó solo eso) · auditoria_aprobado {veces, publicado} (el recurso completo) · curso_devuelto {temas: [{unidad, temas}], parcial, motivo} (a diseño, sin correcciones) · temas_a_calidad · temas_reenviados · unidad_calidad · curso_aprobado · capturas_atendidas (el diseñador) · capturas_revisadas (el auditor) · mensaje_eliminado {era}   (nivel 1 = pedagógica, 2 = de calidad)
import { sinUsuario } from '../db.js'
import { Q } from '../consultas.js'

export const sinMigrar = (e) => Boolean(e && (e.code === '42P01' || e.code === '42703')) // migración pendiente

// mas: { nivel, unidad, temas, recursoId, codigo, datos, unir }. Con recursoId o codigo se completan solos la unidad, el tema y el código.
// unir (horas): si esa persona ya hizo lo mismo en ese recurso hace poco, suma una vez más en lugar de crear otra línea.
export async function trazar(propietarioId, proyectoId, tipo, actorId, mas = {}) {
  const { nivel = null, unidad = null, temas = null, recursoId = null, codigo = null, datos = {}, unir = 0 } = mas
  try {
    const p = [propietarioId, String(proyectoId), tipo]
    if (unir && (await sinUsuario(Q.trazaUnir, [...p, actorId, recursoId, unir, JSON.stringify(datos), nivel])).rowCount) return
    await sinUsuario(Q.trazaCrear, [...p, nivel, unidad, temas && temas.length ? temas : null, recursoId, codigo, actorId || null, JSON.stringify(datos)])
  } catch (e) { if (!sinMigrar(e) && !(e && e.code === '23503')) console.error('[trazabilidad] ' + tipo + ':', e && e.message) } // 23503: el curso todavía no se ha guardado
}

export const lista = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : [])
export const documentos = (d) => lista(d && d.syllabus && d.syllabus.documentos).filter((x) => Number.isInteger(Number(x.unidad)))
export const archivos = (d, u) => lista(d && d.guionesUnidad && d.guionesUnidad[u] && d.guionesUnidad[u].archivos)
// El mismo contenido con las claves en otro orden (la base las reordena) no es un cambio.
const estable = (v) => JSON.stringify(v ?? null, (_, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x))
const CAMPOS = { curso: 'nombre', programa: 'programa', syllabusUrl: 'syllabus', carpetaUrl: 'carpeta' }
export const orden = (l) => [...new Set(l)].sort((a, b) => a - b)

// Qué pasos hay entre dos versiones guardadas de un curso (previo = null: se acaba de crear) → [{ tipo, unidad?, temas?, datos? }].
export function pasosDelCurso(previo, datos) {
  const pasos = [], montado = previo ? {} : { montado: true }
  if (!previo) pasos.push({ tipo: 'curso_creado', datos: documentos(datos).length ? montado : {} })
  const campos = previo ? Object.keys(CAMPOS).filter((k) => String(previo[k] || '').trim() !== String(datos[k] || '').trim()).map((k) => CAMPOS[k]) : []
  if (campos.length) pasos.push({ tipo: 'curso_cambiado', datos: { campos } })
  const antes = new Map(documentos(previo).map((d) => [Number(d.unidad), d])), ahora = documentos(datos)
  const unidades = (tipo, cumple, extra = {}) => { const l = orden(ahora.filter((d) => cumple(d, antes.get(Number(d.unidad)) || {})).map((d) => Number(d.unidad))); if (l.length) pasos.push({ tipo, datos: { unidades: l, ...extra } }) }
  unidades('unidades_creadas', (d, a) => d.url && d.url !== a.url)
  unidades('unidades_aprobadas', (d, a) => d.aprobado === true && a.aprobado !== true, montado)
  unidades('unidades_reabiertas', (d, a) => d.aprobado !== true && a.aprobado === true)
  for (const u of Object.keys((datos && datos.guionesUnidad) || {}).filter((x) => /^\d{1,3}$/.test(x)).map(Number).sort((a, b) => a - b)) {
    const viejos = archivos(previo, u), nuevos = archivos(datos, u)
    if (!nuevos.length) continue
    const g0 = (previo && previo.guionesUnidad && previo.guionesUnidad[u]) || {}, g1 = datos.guionesUnidad[u]
    const igual = (a) => viejos.find((x) => x.url && x.url === a.url) || viejos.find((x) => x.tema != null && x.tema === a.tema) || null
    const temas = (cumple) => orden(nuevos.filter((a) => cumple(a, igual(a) || {})).map((a) => Number(a.tema) || 0).filter(Boolean))
    const generados = !viejos.length || (g1.trabajo || null) !== (g0.trabajo || null)
    if (generados) pasos.push({ tipo: 'guiones_generados', unidad: u, datos: { cuantos: nuevos.length, ...(viejos.length ? { otra_vez: true } : {}), ...montado } })
    else {
      const cambiados = temas((a, v) => a.url && v.url && a.url !== v.url)
      if (cambiados.length) pasos.push({ tipo: 'guion_cambiado', unidad: u, temas: cambiados })
      const otros = temas((a, v) => a.url && a.url === v.url && v.guion && a.guion && estable(a.guion) !== estable(v.guion))
      if (otros.length) pasos.push({ tipo: 'guion_actualizado', unidad: u, temas: otros })
    }
    const si = nuevos.filter((a) => a.aprobado === true && (igual(a) || {}).aprobado !== true)
    if (si.length) pasos.push({ tipo: 'guiones_aprobados', unidad: u, temas: temas((a, v) => a.aprobado === true && v.aprobado !== true), datos: montado })
    const no = nuevos.filter((a) => a.aprobado !== true && (igual(a) || {}).aprobado === true)
    if (no.length) pasos.push({ tipo: 'guiones_reabiertos', unidad: u, temas: temas((a, v) => a.aprobado !== true && v.aprobado === true) })
  }
  return pasos
}
export async function trazarCurso(propietarioId, previo, datos) {
  let pasos = []
  try { pasos = pasosDelCurso(previo, datos) } catch (e) { console.error('[trazabilidad] curso:', e && e.message) }
  for (const { tipo, ...mas } of pasos) await trazar(propietarioId, datos.id, tipo, propietarioId, mas) // uno tras otro: así quedan en orden
}
