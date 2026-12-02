// Formato legible de la respuesta 422 «entrega_detenida» del flujo de guiones (la validación final detuvo la entrega).
// Función pura: devuelve el texto (una línea por detalle, «• guion: detalle») o '' si la respuesta no es de ese tipo.
export const MAX_ERROR = 580 // la columna guiones_trabajos.error tiene CHECK <= 600

export function textoEntregaDetenida(texto, max = MAX_ERROR) {
  let j
  try { j = JSON.parse(texto) } catch { return '' }
  if (!j || typeof j !== 'object' || j.error !== 'entrega_detenida') return ''
  const problemas = Array.isArray(j.problemas) ? j.problemas : []
  const lineas = []
  for (const p of problemas) {
    const guion = String((p && p.guion) || 'Guion').trim()
    const detalles = Array.isArray(p && p.detalles) && p.detalles.length ? p.detalles : ['con problemas']
    for (const d of detalles) lineas.push('• ' + guion + ': ' + String(d).replace(/\s+/g, ' ').trim())
  }
  const n = problemas.length
  const titulo = String(j.mensaje || '').trim() || ('La entrega se detuvo: ' + n + (n === 1 ? ' guion con problemas.' : ' guiones con problemas.'))
  const salida = [titulo]
  let largo = titulo.length
  for (let i = 0; i < lineas.length; i++) {
    const resto = lineas.length - i
    const reserva = resto > 1 ? 20 : 0 // espacio para «… y N más»
    if (largo + 1 + lineas[i].length + reserva > max) {
      const cuantos = lineas.length - i
      salida.push('… y ' + cuantos + ' más')
      break
    }
    salida.push(lineas[i]); largo += 1 + lineas[i].length
  }
  return salida.join('\n').slice(0, max)
}
