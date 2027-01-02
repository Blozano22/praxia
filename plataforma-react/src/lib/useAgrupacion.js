// La pantalla que carga un curso ella misma dice aquí cómo se agrupa («unidad» o «módulo», ver lib/agrupacion.js). Se fija al pintar, antes que sus hijos, y se suelta al cerrarla.
import { useEffect, useRef } from 'react'
import { agrupacionDe, fijarAgrupacion, soltarAgrupacion } from './agrupacion.js'

export function useAgrupacion(curso) {
  const yo = useRef({}).current
  const a = agrupacionDe(curso)
  fijarAgrupacion(a, yo)
  useEffect(() => { fijarAgrupacion(a, yo); return () => soltarAgrupacion(yo) }, [a, yo])
  return a
}
