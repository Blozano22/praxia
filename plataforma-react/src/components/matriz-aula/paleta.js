import { createContext } from 'react'
import { norm } from './util.js'

// Paleta categórica del skill dataviz (modo claro), en orden fijo: azul, naranja, aguamarina, amarillo, magenta.
// Validada con validate_palette.js (ver reporte). Más allá de 5 formatos se pliega a «Otros» (gris neutro), nunca se cicla.
export const SERIE = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac']
export const OTROS = '#8c8c8c'
export const SERIE_RAP = { recursos: SERIE[0], actividades: SERIE[1], entregables: SERIE[2] }

// El color sigue a la entidad (el formato), no a la posición: se fija por orden de frecuencia en este curso.
export function mapaColores(porFormato) {
  const m = new Map()
  ;(porFormato || []).slice(0, SERIE.length).forEach(([f], i) => m.set(norm(f), SERIE[i]))
  return (f) => m.get(norm(f)) || OTROS
}

export const CtxColores = createContext(() => OTROS)
