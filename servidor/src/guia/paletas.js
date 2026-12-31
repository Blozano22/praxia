// Colores de la guía por nivel: «Línea gráfica niveles DIEPO 2026», con los HEX del documento tal cual.
// navy: títulos · teal: bordes e indicadores · texto: letra de color sobre blanco · solido: fondo con letra blanca ·
// sel: número de la unidad elegida · grad: degradado de encabezados (extremo oscuro a la izquierda, donde va el texto).
// Gris de apoyo #C8C8C8, blanco y negro #161616 son iguales en todos los niveles.
const P = (id, nombre, navy, teal, grad, extra = {}) => ({ id, nombre, navy, teal, texto: teal, solido: teal, sel: teal, selTexto: '#FFFFFF', grad, ...extra })

export const PALETAS = [
  P('tecnologico', 'Tecnológico', '#142749', '#00665F', ['#142749', '#00665F']),
  // El cian no se lee como letra sobre blanco (el documento pide comprobar contraste): el texto va en el azul base. Sin el lima del documento (pedido de la coordinación).
  P('especializacion', 'Especialización', '#22335D', '#08A6CB', ['#151B3B', '#08A6CB'], { texto: '#22335D', solido: '#22335D', sel: '#08A6CB', selTexto: '#151B3B' }),
  P('profesional', 'Profesional', '#151B3B', '#1C45B4', ['#151B3B', '#1C45B4']),
  // Cian #14A4C9: acento del documento para líneas e indicadores.
  P('doctorado', 'Doctorado', '#151B3B', '#14A4C9', ['#22335D', '#151B3B'], { texto: '#22335D', solido: '#22335D', sel: '#22335D' }),
  P('educacion-continua', 'Educación continua', '#013C56', '#278393', ['#013C56', '#18587C', '#278393', '#1AA1A8'], { texto: '#18587C', solido: '#18587C', sel: '#18587C' })
]

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(',')

// Bloque de variables de un nivel; las marcas permiten cambiarlo en una guía ya armada. Sin nivel reconocido: Tecnológico.
export function cssPaleta(id) {
  const p = PALETAS.find((x) => x.id === id) || PALETAS[0]
  return `/*paleta*/#diepo-guide{--navy:${p.navy};--teal:${p.teal};--texto:${p.texto};--solido:${p.solido};--sel:${p.sel};--sel-texto:${p.selTexto};--grad:linear-gradient(90deg,${p.grad.join(',')});--navy-rgb:${rgb(p.navy)};--teal-rgb:${rgb(p.teal)};--gray:#C8C8C8;--white:#FFFFFF;--black:#161616;--tint:rgba(${rgb(p.teal)},.06)}/*fin-paleta*/`
}
