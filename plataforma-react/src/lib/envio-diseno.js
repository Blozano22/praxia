import { textoDelCurso } from './agrupacion.js'

// Qué le falta al curso para enviarlo a diseño, un paso a la vez y en el orden del curso; '' = listo. «envio» es la revisión del servidor (GET /proyectos/:id/diseno).
const cuales = (l) => (l.length === 1 ? 'la Unidad ' + l[0] : 'las Unidades ' + l.slice(0, -1).join(', ') + ' y ' + l[l.length - 1])
export const motivoEnvioDe = (curso) => textoDelCurso(motivo(curso))
function motivo({ sinFormacion, unidades, faltan, guionesOk, envio }) {
  if (sinFormacion) return 'Elija la formación en el paso Syllabus.'
  if (!unidades.length) return 'El curso no tiene unidades.'
  if (faltan) return 'Apruebe todas las unidades.'
  if (!guionesOk) return 'Genere y apruebe los guiones de todas las unidades.'
  const e = envio || {}
  const pendientes = unidades.filter((n) => !(e.matricesListas || []).includes(n))
  const sinGenerar = pendientes.filter((n) => !(e.matricesGenerando || []).includes(n))
  if (sinGenerar.length) return 'Genere la matriz de ' + cuales(sinGenerar) + '.'
  return pendientes.length ? 'Espere a que termine la matriz de ' + cuales(pendientes) + '.' : ''
}
