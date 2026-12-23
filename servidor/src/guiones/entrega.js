// Formato legible de la respuesta 422 «entrega_detenida» del flujo de guiones (la validación final detuvo la entrega).
// Función pura: devuelve el texto o '' si la respuesta no es de ese tipo. Lo pinta ErrorGuiones (Guiones.jsx):
//   1.ª línea = título · líneas «• código: qué pasa» = lista · última línea sin «•» = qué hacer.
// Los detalles del flujo son técnicos y largos («9 campo(s) obligatorio(s) vacío(s): Fila con etiqueta y sin contenido: Recurso U2-T3-R2,
// tabla «…», fila 10 «Texto en pantalla». · …»): se agrupan por recurso y campo para que quepan y se entiendan.
export const MAX_ERROR = 580 // la columna guiones_trabajos.error tiene CHECK <= 600

const plano = (s) => String(s ?? '').replace(/\s+/g, ' ').trim()
const recortar = (s, n) => (s.length > n ? s.slice(0, n - 1).replace(/\s+\S*$/, '') + '…' : s)

// Un detalle del flujo → líneas «código: explicación» y el tipo de problema (para el consejo final).
export function resumirDetalle(detalle, guion) {
  const d = plano(detalle)
  const vacios = /^(\d+)\s+campo\(s\)\s+obligatorio\(s\)\s+vac[ií]o\(s\)\s*:\s*(.*)$/i.exec(d)
  if (vacios) {
    const total = Number(vacios[1])
    const grupos = new Map() // «U2-T3-R2|Texto en pantalla» → filas
    for (const parte of vacios[2].split(/\s+·\s+/)) {
      const m = /Recurso\s+(U\d+-[A-Z0-9-]+)[^«]*«[^»]*»,\s*fila\s+(\d+)\s+«([^»]+)»/i.exec(parte)
      if (!m) continue
      const k = m[1] + '|' + m[3]
      if (!grupos.has(k)) grupos.set(k, [])
      grupos.get(k).push(Number(m[2]))
    }
    if (!grupos.size) return { lineas: [guion + ': ' + total + ' campo(s) obligatorio(s) sin contenido'], tipo: 'vacios' }
    const vistos = [...grupos.values()].reduce((a, f) => a + f.length, 0)
    const lineas = [...grupos].map(([k, filas]) => {
      const [codigo, campo] = k.split('|')
      return codigo + ': «' + campo + '» quedó vacío en ' + filas.length + (filas.length === 1 ? ' fila' : ' filas') + ' (fila ' + filas.slice(0, 4).join(', ') + (filas.length > 4 ? '…' : '') + ')'
    })
    if (total > vistos) lineas[lineas.length - 1] += ' y ' + (total - vistos) + ' campo(s) más'
    return { lineas, tipo: 'vacios' }
  }
  const enlace = /^(U\d+-[A-Z0-9-]+):\s*falta el enlace de la variante\s+(\S+)/i.exec(d)
  if (enlace) return { lineas: [enlace[1] + ': el guion no trae esta parte (debía usar la plantilla ' + enlace[2] + ')'], tipo: 'enlace' }
  const conCodigo = /^(U\d+-[A-Z0-9-]+):\s*(.+)$/.exec(d)
  if (conCodigo) return { lineas: [conCodigo[1] + ': ' + recortar(conCodigo[2], 200)], tipo: 'otro' }
  return { lineas: [guion + ': ' + recortar(d, 200)], tipo: 'otro' }
}

const CONSEJO = {
  vacios: 'El modelo dejó campos obligatorios sin escribir. Pulse «Reintentar»: suele salir bien en otro intento. Si se repite, avísenos.',
  enlace: 'Revise que el documento de la unidad declare el formato de esa parte y vuelva a intentar.',
  otro: 'Revise lo indicado y vuelva a intentar. Si se repite, avísenos.'
}

export function textoEntregaDetenida(texto, max = MAX_ERROR) {
  let j
  try { j = JSON.parse(texto) } catch { return '' }
  if (!j || typeof j !== 'object' || j.error !== 'entrega_detenida') return ''
  const problemas = Array.isArray(j.problemas) ? j.problemas : []
  const lineas = []
  const tipos = new Set()
  for (const p of problemas) {
    const guion = plano((p && p.guion) || 'Guion')
    const detalles = Array.isArray(p && p.detalles) && p.detalles.length ? p.detalles : ['con problemas']
    for (const d of detalles) { const r = resumirDetalle(d, guion); r.lineas.forEach((l) => lineas.push('• ' + l)); tipos.add(r.tipo) }
  }
  const nombres = problemas.map((p) => plano(p && p.guion)).filter(Boolean)
  const titulo = 'La entrega se detuvo: ' + (nombres.length === 1 ? 'el guion ' + nombres[0] + ' tiene problemas.' : nombres.length + ' guiones tienen problemas.')
  const consejo = CONSEJO[tipos.size === 1 ? [...tipos][0] : 'otro']
  const salida = [titulo]
  let largo = titulo.length + 1 + consejo.length
  for (let i = 0; i < lineas.length; i++) {
    const quedan = lineas.length - i
    const reserva = quedan > 1 ? 40 : 0
    if (largo + 1 + lineas[i].length + reserva > max) { salida.push('• y ' + quedan + ' problema(s) más en el mismo guion'); break }
    salida.push(lineas[i]); largo += 1 + lineas[i].length
  }
  salida.push(consejo)
  return salida.join('\n').slice(0, max)
}
