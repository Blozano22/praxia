// Partes de un recurso en la auditoría de unidades: qué se aprueba, qué se mandó a corregir y los mensajes rápidos con que se pide.
export const PARTES = {
  recurso: { nombre: 'recurso', con: 'el recurso', boton: 'Recurso', o: 'o' },
  actividad: { nombre: 'actividad', con: 'la actividad', boton: 'Actividad', o: 'a' },
  bibliografia: { nombre: 'bibliografía', con: 'la bibliografía', boton: 'Bibliografía', o: 'a' }
}
const ORDEN = Object.keys(PARTES)

// ['a', 'b', 'c'] → «a, b y c»
export const enumerar = (l) => (l.length < 2 ? l.join('') : l.slice(0, -1).join(', ') + ' y ' + l[l.length - 1])
export const nombres = (partes) => enumerar(partes.map((p) => PARTES[p].nombre))
export const conArticulo = (partes) => enumerar(partes.map((p) => PARTES[p].con))

// Las que tiene un recurso (la misma regla del servidor): de un video solo se audita su actividad.
export const partesDe = (r) => ORDEN.filter((p) => (p === 'recurso' ? !r.actividadVideo : p === 'actividad' ? r.actividadVideo || r.tieneActividad : r.tieneBibliografia))

// Lo que el auditor pedagógico ya envió a calidad: para él quedó aprobado y solo lo consulta. No se le dice en qué va con calidad.
export const yaEnviado = (a, vista) => Boolean(a) && vista === 1 && a.nivel > vista

// Las que pidió corregir el auditor en la vuelta actual (a.ronda la calcula el servidor). Vacío si no hay o si se pidió sin decir la parte (mensajes anteriores a la migración 066).
export function partesPedidas(a) {
  if (!a || !['correccion', 'corregido'].includes(a.estado)) return []
  const ronda = (a.mensajes || []).filter((m) => (a.ronda || []).includes(m.id))
  return ronda.some((m) => !m.parte) ? [] : ORDEN.filter((p) => ronda.some((m) => m.parte === p))
}

// En qué va cada parte por separado, para quien está revisando → [{ p, estado, clase, texto }]. Vacío si el recurso tiene una sola parte, si lo tiene el otro auditor o sin la migración 072.
const EN_PARTE = { aprobada: ['aprobado', (o) => 'Aprobad' + o], correccion: ['correccion', () => 'Corrección pedida'], corregida: ['corregido', (o) => 'Corregid' + o], cambio: ['cambio', () => 'Cambió'], sin: ['sin', () => 'Por revisar'] }
export function porPartes(r, vista) {
  const a = r && r.auditoria, l = a && a.partes && a.nivel === vista ? partesDe(r).filter((p) => EN_PARTE[a.partes[p]]) : []
  return l.length < 2 ? [] : l.map((p) => { const [clase, texto] = EN_PARTE[a.partes[p]]; return { p, estado: a.partes[p], clase, texto: texto(PARTES[p].o) } })
}
// Las que no ha aprobado todavía. Las que esperan al diseñador (corrección pedida) van aparte: no le toca revisarlas a él.
export const sinAprobar = (partes) => ORDEN.filter((p) => partes && partes[p] && partes[p] !== 'aprobada')
// La siguiente que puede revisar, a partir de la abierta (da la vuelta).
export function siguienteParte(partes, abierta) {
  const i = ORDEN.indexOf(abierta)
  return [...ORDEN.slice(i + 1), ...ORDEN.slice(0, i + 1)].find((p) => p !== abierta && partes && ['sin', 'corregida', 'cambio'].includes(partes[p])) || ''
}
export const falta = (partes) => (partes.length > 1 ? 'Faltan ' : 'Falta ') + conArticulo(partes) + '.'

// Un clic pide la corrección con ese texto. Cortos a propósito: caben tres por fila en el cajón.
export const RAPIDOS = {
  recurso: ['No sigue el guion', 'Falta contenido', 'Ortografía', 'Imagen incorrecta', 'Texto cortado', 'Botón no funciona'],
  actividad: ['No sigue el guion', 'Faltan preguntas', 'Ortografía', 'Respuesta errónea', 'Instrucción confusa', 'No funciona'],
  bibliografia: ['No sigue el guion', 'Falta una fuente', 'Ortografía', 'Enlace no abre', 'Normas APA', 'Fuente repetida'],
  video: ['No sigue el guion', 'Falta contenido', 'Ortografía', 'Dato errado', 'Imagen incorrecta', 'Texto cortado']
}
