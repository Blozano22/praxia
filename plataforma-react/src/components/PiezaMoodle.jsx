import { useEffect, useRef, useState } from 'react'

// Lo que comparten las dos pantallas de «Presentación de tema»: la vista previa aislada, la descarga y el id del Google Doc.
export const idDoc = (url) => (/^https:\/\/docs\.google\.com\/document\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]+)/.exec(String(url || '').trim()) || [])[1] || ''

export function bajar(datos, nombre, tipo) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([datos], { type: tipo }))
  a.download = nombre
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

// La pieza dentro de un iframe aislado; como en Moodle, solo se acepta la altura que manda su propio iframe.
// Se dibuja al ancho de una etiqueta de Moodle en computador y se reduce para caber: así se ve igual que allá.
// En pantallas angostas (menos de 640 px) se muestra a su ancho real, que es la versión que ve el estudiante en el celular.
const ANCHO_MOODLE = 1006
const ANCHO_CELULAR = 640
export function Pieza({ html, titulo }) {
  const caja = useRef(null)
  const marco = useRef(null)
  const [alto, setAlto] = useState(640)
  const [escala, setEscala] = useState(1)
  const [ancho, setAncho] = useState(ANCHO_MOODLE)
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => {
      const w = e.contentRect.width
      if (!w) return
      if (w < ANCHO_CELULAR) { setAncho(w); setEscala(1) } else { setAncho(ANCHO_MOODLE); setEscala(Math.min(1, w / ANCHO_MOODLE)) }
    })
    ro.observe(caja.current)
    return () => ro.disconnect()
  }, [])
  useEffect(() => {
    const ajustar = (e) => {
      if (!marco.current || e.source !== marco.current.contentWindow || !e.data || e.data.tipo !== 'diepo-altura-v1') return
      const h = e.data.alto
      if (Number.isInteger(h) && h > 90 && h < 10000) setAlto(h)
    }
    window.addEventListener('message', ajustar)
    return () => window.removeEventListener('message', ajustar)
  }, [])
  return (
    <div ref={caja} className="pm-pieza" style={{ height: Math.ceil(alto * escala) }}>
      <iframe ref={marco} className="pm-marco" title={'Vista previa: ' + titulo} sandbox="allow-scripts" srcDoc={html} style={{ width: ancho, height: alto, transform: 'scale(' + escala + ')' }} />
    </div>
  )
}
