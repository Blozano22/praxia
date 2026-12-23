import { useEffect, useRef, useState } from 'react'

const CONTROLES = 'button:not([disabled]),[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])'
export const FOCO = CONTROLES + ',iframe,video[controls]'

const pila = [] // ventanas abiertas con este foco: la última es la de arriba

// Foco de un diálogo (misma lógica que Confirmar.jsx): entra al primer control, Tab no sale y al cerrar vuelve a donde estaba.
export function useFocoDialogo(refCaja) {
  const [previo] = useState(() => document.activeElement) // se toma al pintar: después, un autoFocus de dentro ya habría movido el foco
  const dentro = useRef(null)
  useEffect(() => {
    const caja = refCaja.current
    if (!caja) return undefined
    if (!caja.hasAttribute('tabindex')) caja.tabIndex = -1
    if (caja.contains(document.activeElement)) dentro.current = document.activeElement
    else (dentro.current && caja.contains(dentro.current) ? dentro.current : caja.querySelector(CONTROLES) || caja).focus()
    // Desde dentro de un marco no llegan las teclas, y los controles de un video se recorren por dentro: un centinela al final recoge el Tab al salir.
    const fin = document.createElement('span')
    fin.tabIndex = 0
    fin.setAttribute('aria-hidden', 'true')
    fin.style.cssText = 'position:absolute;width:1px;height:1px;opacity:0'
    const lista = () => [...caja.querySelectorAll(FOCO)].filter((el) => el !== fin && el.getClientRects().length > 0)
    const conMarco = () => !!caja.querySelector('iframe,video[controls]')
    const ponerFin = () => { if (conMarco() && caja.lastChild !== fin) caja.appendChild(fin) }
    ponerFin()
    const cambios = new MutationObserver(ponerFin)
    cambios.observe(caja, { childList: true, subtree: true })
    pila.push(caja)
    // El foco cayó detrás (al salir de un marco): vuelve a la ventana. Otra ventana encima (Confirmar, PedirTexto…) manda en lo suyo.
    const entra = (e) => {
      const a = e.target
      if (a !== fin) {
        if (caja.contains(a) || pila[pila.length - 1] !== caja || !conMarco() || document.querySelector('.cf-fondo')) return
        const otra = a.closest && a.closest('[role="dialog"],[role="alertdialog"]')
        if (otra && !pila.includes(otra)) return
      }
      (lista()[0] || caja).focus()
    }
    document.addEventListener('focusin', entra)
    const tecla = (e) => {
      if (e.key !== 'Tab') return
      const a = document.activeElement
      if (!caja.contains(a) && a !== document.body) return // hay otra ventana encima: ella manda
      const l = lista()
      if (!l.length) { e.preventDefault(); return }
      if (!caja.contains(a)) { e.preventDefault(); l[0].focus() }
      else if (e.shiftKey && (a === l[0] || a === caja)) { e.preventDefault(); l[l.length - 1].focus() }
      else if (!e.shiftKey && a === l[l.length - 1] && a.tagName !== 'VIDEO') { e.preventDefault(); l[0].focus() }
    }
    document.addEventListener('keydown', tecla, true)
    return () => {
      document.removeEventListener('keydown', tecla, true); document.removeEventListener('focusin', entra)
      cambios.disconnect(); fin.remove(); pila.splice(pila.indexOf(caja), 1)
      if (previo && previo.isConnected && previo.focus) previo.focus()
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
}
