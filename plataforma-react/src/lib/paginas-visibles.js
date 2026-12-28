// Números de página que caben en «cupo» casillas: si no caben todos, siempre la primera, la última y los más cercanos a la actual.
// Los huecos van como texto «…N» (clave única) y ocupan una casilla, así el total de casillas no cambia al pasar de página.
export function paginasVisibles(actual, total, cupo = 7) {
  const n = Math.max(5, Math.floor(cupo) || 0)
  const rango = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i)
  if (total <= n) return rango(1, total)
  const medio = n - 4 // sin la primera, la última y los dos huecos
  if (actual <= medio + 2) return [...rango(1, n - 2), '…' + total, total]
  if (actual >= total - medio - 1) return [1, '…1', ...rango(total - n + 3, total)]
  const desde = actual - Math.floor(medio / 2)
  return [1, '…1', ...rango(desde, desde + medio - 1), '…' + total, total]
}
