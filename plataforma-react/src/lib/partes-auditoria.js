// Partes de un recurso en la auditoría de unidades: qué se aprueba, qué se mandó a corregir y los mensajes rápidos con que se pide.
export const PARTES = {
  recurso: { nombre: 'recurso', con: 'el recurso', boton: 'Recurso' },
  actividad: { nombre: 'actividad', con: 'la actividad', boton: 'Actividad' },
  bibliografia: { nombre: 'bibliografía', con: 'la bibliografía', boton: 'Bibliografía' }
}
const ORDEN = Object.keys(PARTES)

// ['a', 'b', 'c'] → «a, b y c»
export const enumerar = (l) => (l.length < 2 ? l.join('') : l.slice(0, -1).join(', ') + ' y ' + l[l.length - 1])
export const nombres = (partes) => enumerar(partes.map((p) => PARTES[p].nombre))
export const conArticulo = (partes) => enumerar(partes.map((p) => PARTES[p].con))

// Las que tiene un recurso (la misma regla del servidor): de un video solo se audita su actividad.
export const partesDe = (r) => ORDEN.filter((p) => (p === 'recurso' ? !r.actividadVideo : p === 'actividad' ? r.actividadVideo || r.tieneActividad : r.tieneBibliografia))

// Las que pidió corregir el auditor en la vuelta actual (a.ronda la calcula el servidor). Vacío si no hay o si se pidió sin decir la parte (mensajes anteriores a la migración 066).
export function partesPedidas(a) {
  if (!a || !['correccion', 'corregido'].includes(a.estado)) return []
  const ronda = (a.mensajes || []).filter((m) => (a.ronda || []).includes(m.id))
  return ronda.some((m) => !m.parte) ? [] : ORDEN.filter((p) => ronda.some((m) => m.parte === p))
}

// Un clic pide la corrección con ese texto. Cortos a propósito: caben tres por fila en el cajón.
export const RAPIDOS = {
  recurso: ['No sigue el guion', 'Falta contenido', 'Ortografía', 'Imagen incorrecta', 'Texto cortado', 'Botón no funciona'],
  actividad: ['No sigue el guion', 'Faltan preguntas', 'Ortografía', 'Respuesta errónea', 'Instrucción confusa', 'No funciona'],
  bibliografia: ['No sigue el guion', 'Falta una fuente', 'Ortografía', 'Enlace no abre', 'Normas APA', 'Fuente repetida']
}
