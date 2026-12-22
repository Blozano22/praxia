import { useEffect, useRef, useState } from 'react'

export const FOCO = 'button:not([disabled]),[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])'

// Foco de un diálogo (misma lógica que Confirmar.jsx): entra al primer control, Tab no sale y al cerrar vuelve a donde estaba.
export function useFocoDialogo(refCaja) {
  const [previo] = useState(() => document.activeElement) // se toma al pintar: después, un autoFocus de dentro ya habría movido el foco
  const dentro = useRef(null)
  useEffect(() => {
    const caja = refCaja.current
    if (!caja) return undefined
    if (!caja.hasAttribute('tabindex')) caja.tabIndex = -1
    if (caja.contains(document.activeElement)) dentro.current = document.activeElement
    else (dentro.current && caja.contains(dentro.current) ? dentro.current : caja.querySelector(FOCO) || caja).focus()
    const tecla = (e) => {
      if (e.key !== 'Tab') return
      const a = document.activeElement
      if (!caja.contains(a) && a !== document.body) return // hay otra ventana encima: ella manda
      const l = [...caja.querySelectorAll(FOCO)]
      if (!l.length) { e.preventDefault(); return }
      if (!caja.contains(a)) { e.preventDefault(); l[0].focus() }
      else if (e.shiftKey && (a === l[0] || a === caja)) { e.preventDefault(); l[l.length - 1].focus() }
      else if (!e.shiftKey && a === l[l.length - 1]) { e.preventDefault(); l[0].focus() }
    }
    document.addEventListener('keydown', tecla, true)
    return () => { document.removeEventListener('keydown', tecla, true); if (previo && previo.isConnected && previo.focus) previo.focus() }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
}
