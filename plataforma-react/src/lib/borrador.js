// Como useState, pero sobrevive a cerrar el panel, cambiar de pantalla y recargar (solo en esta pestaña). Guarda únicamente JSON.
import { useCallback, useRef, useState } from 'react'

const PREFIJO = 'praxia:borrador:'

const leer = (clave, inicial) => {
  try { const v = sessionStorage.getItem(PREFIJO + clave); if (v !== null) return JSON.parse(v) } catch { /* sin almacenamiento o ilegible */ }
  return typeof inicial === 'function' ? inicial() : inicial
}
const quitar = (clave) => { try { sessionStorage.removeItem(PREFIJO + clave) } catch { /* sin almacenamiento */ } }

export function borrarBorradores() {
  try { for (const k of Object.keys(sessionStorage)) if (k.startsWith(PREFIJO)) sessionStorage.removeItem(k) } catch { /* sin almacenamiento */ }
}

export function useBorrador(clave, inicial) {
  const [, pintar] = useState(0)
  const caja = useRef(null)
  const base = useRef(inicial)
  base.current = inicial
  if (!caja.current || caja.current.clave !== clave) caja.current = { clave, valor: leer(clave, inicial) }

  // Se escribe al momento (no dentro de React): así vale aunque el panel ya se haya cerrado.
  const poner = useCallback((v) => {
    const c = caja.current
    c.valor = typeof v === 'function' ? v(c.valor) : v
    try {
      const t = JSON.stringify(c.valor)
      if (t === undefined || t === JSON.stringify(base.current)) quitar(c.clave)
      else sessionStorage.setItem(PREFIJO + c.clave, t)
    } catch { /* sin espacio o sin almacenamiento: queda en memoria */ }
    pintar((n) => n + 1)
  }, [])
  const limpiar = useCallback(() => {
    quitar(clave)
    if (caja.current.clave !== clave) return
    caja.current.valor = typeof base.current === 'function' ? base.current() : base.current
    pintar((n) => n + 1)
  }, [clave])

  return [caja.current.valor, poner, limpiar]
}
