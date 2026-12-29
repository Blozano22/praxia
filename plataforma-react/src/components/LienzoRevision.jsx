import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ajustar, altoTexto, cajaDe, camino, flecha, lineas, mover, nuevoId, recto, seVe, sumarPunto, unidad } from '../lib/revision-visual.js'

const LETRA = 'Montserrat,"Segoe UI",system-ui,sans-serif'
let lienzoMedir = null
export const medir = (t, tam) => {
  lienzoMedir ||= document.createElement('canvas').getContext('2d')
  lienzoMedir.font = '700 100px ' + LETRA
  return (lienzoMedir.measureText(t || ' ').width * tam) / 100
}

function Forma({ f }) {
  const c = { fill: 'none', stroke: f.color, strokeWidth: f.g, strokeLinecap: 'round', strokeLinejoin: 'round' }
  if (f.tipo === 'lapiz') return <path d={camino(f.pts)} {...c} />
  if (f.tipo === 'marcador') return <path d={camino(f.pts)} {...c} opacity=".42" style={{ mixBlendMode: 'multiply' }} />
  if (f.tipo === 'linea') return <line x1={f.x1} y1={f.y1} x2={f.x2} y2={f.y2} {...c} />
  if (f.tipo === 'flecha') { const p = flecha(f); return <g><line x1={f.x1} y1={f.y1} x2={p.x} y2={p.y} {...c} /><path d={p.d} fill={f.color} stroke={f.color} strokeWidth={f.g * 0.5} strokeLinejoin="round" /></g> }
  if (f.tipo === 'rect') return <rect x={f.x} y={f.y} width={f.w} height={f.h} rx={Math.min(f.g * 1.6, f.w / 2, f.h / 2)} {...c} />
  if (f.tipo === 'elipse') return <ellipse cx={f.x + f.w / 2} cy={f.y + f.h / 2} rx={f.w / 2} ry={f.h / 2} {...c} />
  return (
    <text x={f.x} y={f.y} fontSize={f.tam} fontWeight="700" fontFamily={LETRA} fill={f.color} stroke={/^#f/i.test(f.color) && f.color.toLowerCase() !== '#f97316' ? '#13235b' : '#fff'} strokeWidth={f.tam * 0.2} strokeLinejoin="round" paintOrder="stroke" style={{ whiteSpace: 'pre' }}>
      {lineas(f).map((t, i) => <tspan key={i} x={f.x} y={f.y + f.tam * (0.98 + i * 1.25)}>{t || ' '}</tspan>)}
    </text>
  )
}
// Las marcas solas, para las miniaturas.
export const Marcas = ({ captura }) => <svg viewBox={'0 0 ' + captura.w + ' ' + captura.h} aria-hidden="true">{captura.formas.map((f) => <Forma key={f.id} f={f} />)}</svg>

const Ico = ({ d }) => <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
const ESQUINAS = [['no', 0, 0], ['ne', 1, 0], ['so', 0, 1], ['se', 1, 1]]

// La captura con sus marcas encima. soloLectura: se ven las marcas y se pueden pulsar los números, nada más.
export default function LienzoRevision({ captura, soloLectura, herr, setHerr, color, g, sel, setSel, onFormas, numeros, activo, onActivar, onNota, onMoverNota, provisional, zoom, setZoom }) {
  const marco = useRef(null), svg = useRef(null), op = useRef(null), editando = useRef(null)
  const [hueco, setHueco] = useState({ w: 0, h: 0 })
  const [vivas, setVivas] = useState(null) // formas mientras se arrastra; al soltar se guardan de una vez
  const [trazo, setTrazo] = useState(null)
  const [edita, setEdita] = useState(null)
  const [pin, setPin] = useState(null)
  const u = unidad(captura), formas = vivas || captura.formas
  const base = hueco.w ? Math.min((hueco.w - 48) / captura.w, (hueco.h - 88) / captura.h, 1.4) : 0
  const esc = Math.max(0.05, base * zoom)
  const elegida = formas.find((f) => f.id === sel) || null

  useLayoutEffect(() => {
    const el = marco.current, medirHueco = () => setHueco({ w: el.clientWidth, h: el.clientHeight })
    medirHueco()
    const ro = new ResizeObserver(medirHueco); ro.observe(el)
    return () => ro.disconnect()
  }, [])
  useEffect(() => { setVivas(null); setTrazo(null); setEdita(null); op.current = null }, [captura.id])
  useEffect(() => { // Ctrl + rueda acerca o aleja
    const el = marco.current, rueda = (e) => { if (!e.ctrlKey) return; e.preventDefault(); setZoom((z) => Math.min(5, Math.max(1, z * (e.deltaY < 0 ? 1.12 : 1 / 1.12)))) }
    el.addEventListener('wheel', rueda, { passive: false })
    return () => el.removeEventListener('wheel', rueda)
  }, [setZoom])
  useEffect(() => { // al elegir un comentario, su número queda a la vista
    const c = captura.comentarios.find((x) => x.id === activo), el = marco.current
    if (!c || c.x === null || !el) return
    el.scrollTo({ left: 24 + c.x * esc - el.clientWidth / 2, top: 24 + c.y * esc - el.clientHeight / 2, behavior: 'smooth' })
  }, [activo, captura.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const punto = (e) => { const r = svg.current.getBoundingClientRect(); return [Math.min(captura.w, Math.max(0, (e.clientX - r.left) / esc)), Math.min(captura.h, Math.max(0, (e.clientY - r.top) / esc))] }
  const agarrar = (e, o) => { e.stopPropagation(); svg.current.setPointerCapture(e.pointerId); op.current = o }

  const abajo = (e) => {
    if (e.button !== 0 || edita) return
    const [x, y] = punto(e)
    if (herr === 'mano') { agarrar(e, { k: 'pan', cx: e.clientX, cy: e.clientY, l: marco.current.scrollLeft, t: marco.current.scrollTop }); setSel(null); onActivar(null); return }
    if (herr === 'texto' || herr === 'nota') return // se resuelven al soltar (clic): si no, el campo perdería el foco
    const f = { id: nuevoId('f'), tipo: herr, color, g: (herr === 'marcador' ? g * 4.5 : g) * u }
    agarrar(e, { k: 'dibujo', x, y })
    setSel(null)
    setTrazo(herr === 'lapiz' || herr === 'marcador' ? { ...f, pts: [[x, y]] } : herr === 'linea' || herr === 'flecha' ? { ...f, x1: x, y1: y, x2: x, y2: y } : { ...f, x, y, w: 0, h: 0 })
  }
  const enMovimiento = (e) => {
    const o = op.current
    if (!o) return
    if (o.k === 'pan') { marco.current.scrollLeft = o.l - (e.clientX - o.cx); marco.current.scrollTop = o.t - (e.clientY - o.cy); return }
    let [x, y] = punto(e)
    if (o.k === 'dibujo') {
      setTrazo((t) => {
        if (!t) return t
        if (t.pts) return { ...t, pts: e.shiftKey ? [t.pts[0], recto(o.x, o.y, x, y)] : sumarPunto(t.pts, [x, y], 2.2 * u) }
        if (e.shiftKey) [x, y] = recto(o.x, o.y, x, y, t.x1 === undefined)
        return t.x1 !== undefined ? { ...t, x2: x, y2: y } : { ...t, x: Math.min(o.x, x), y: Math.min(o.y, y), w: Math.abs(x - o.x), h: Math.abs(y - o.y) }
      })
      return
    }
    o.movido = o.movido || Math.hypot(x - o.x, y - o.y) * esc > 3
    if (!o.movido) return
    const nueva = o.k === 'mover' ? mover(o.f, x - o.x, y - o.y) : o.k === 'punta' ? (() => { const fijo = o.n === 1 ? [o.f.x2, o.f.y2] : [o.f.x1, o.f.y1], p = e.shiftKey ? recto(fijo[0], fijo[1], x, y) : [x, y]; return { ...o.f, ['x' + o.n]: p[0], ['y' + o.n]: p[1] } })() : ajustar(o.f, o.esquina, x, y, medir)
    o.ultima = captura.formas.map((f) => (f.id === nueva.id ? nueva : f))
    setVivas(o.ultima)
  }
  const arriba = () => {
    const o = op.current
    op.current = null
    if (!o) return
    if (o.k === 'dibujo') { if (trazo && seVe(trazo, 4 * u)) { onFormas([...captura.formas, trazo]); if (!trazo.pts) { setSel(trazo.id); setHerr('mano') } } setTrazo(null) } else if (o.ultima) { onFormas(o.ultima); setVivas(null) }
  }
  const clic = (e) => {
    if (soloLectura || edita) return
    const [x, y] = punto(e)
    if (herr === 'nota') onNota(x, y)
    if (herr === 'texto') abrirTexto({ id: null, x, y: Math.max(0, y - 14 * u), texto: '', tam: 24 * u, color })
  }
  const abrirTexto = (t) => { editando.current = t; setSel(null); setEdita(t) }
  const cerrarTexto = () => {
    const t = editando.current
    if (!t) return
    editando.current = null
    setEdita(null)
    const vale = t.texto.trim(), { id, ...resto } = t
    if (id) { const antes = captura.formas.find((f) => f.id === id); if (!vale) onFormas(captura.formas.filter((f) => f.id !== id)); else if (antes && antes.texto !== t.texto) onFormas(captura.formas.map((f) => (f.id === id ? { ...f, texto: t.texto.trimEnd() } : f))); setSel(vale ? id : null) } else if (vale) { const n = { ...resto, id: nuevoId('f'), tipo: 'texto', g: 0, texto: t.texto.trimEnd() }; onFormas([...captura.formas, n]); setSel(n.id) }
    setHerr('mano')
  }

  const caja = elegida && !trazo ? cajaDe(elegida, medir) : null, pad = caja ? (elegida.g || 0) / 2 + 5 / esc : 0
  const notas = [...captura.comentarios.filter((c) => c.x !== null), ...(provisional && provisional.x !== null ? [{ ...provisional, id: 'provisional', estado: 'nuevo' }] : [])]
  const moverPin = (c) => soloLectura || !['nuevo', 'reabierto'].includes(c.estado) || c.id === 'provisional' ? {} : {
    onPointerDown: (e) => { e.currentTarget.setPointerCapture(e.pointerId); setPin({ id: c.id, cx: e.clientX, cy: e.clientY, x: c.x, y: c.y, movido: false }) },
    onPointerMove: (e) => { if (!pin || pin.id !== c.id) return; const m = pin.movido || Math.hypot(e.clientX - pin.cx, e.clientY - pin.cy) > 4; if (m) { const [x, y] = punto(e); setPin({ ...pin, x, y, movido: true }) } },
    onPointerUp: () => { if (pin && pin.movido) onMoverNota(c.id, pin.x, pin.y); setPin(null) }
  }
  const ancho = captura.w * esc, alto = captura.h * esc

  return (
    <div ref={marco} className="capv-marco">
      <div className={'capv-hoja h-' + (soloLectura ? 'mano' : herr)} style={{ width: ancho, height: alto, visibility: base ? 'visible' : 'hidden' }}>
        <img src={captura.src} alt={'Captura de ' + (captura.titulo || 'lo que vio el auditor')} draggable={false} />
        <svg ref={svg} viewBox={'0 0 ' + captura.w + ' ' + captura.h} onPointerDown={abajo} onPointerMove={enMovimiento} onPointerUp={arriba} onPointerCancel={() => { op.current = null; setTrazo(null); setVivas(null) }} onClick={clic} onDoubleClick={() => { if (!soloLectura && herr === 'mano' && elegida?.tipo === 'texto') abrirTexto({ ...elegida }) }}>
          {formas.map((f) => {
            if (edita && edita.id === f.id) return null
            const toca = !soloLectura && herr === 'mano' ? {
              onPointerDown: (e) => { if (e.button !== 0) return; const [x, y] = punto(e); setSel(f.id); onActivar(null); agarrar(e, { k: 'mover', f, x, y }) }
            } : null
            const b = toca && f.tipo === 'texto' ? cajaDe(f, medir) : null, t = { stroke: 'transparent', fill: 'none', strokeWidth: Math.max(f.g, 16 / esc), pointerEvents: 'stroke' }
            return (
              <g key={f.id} className={toca ? 'capv-forma' : ''} {...toca}>
                <g pointerEvents="none"><Forma f={f} /></g>
                {toca && (b ? <rect x={b.x} y={b.y} width={b.w} height={b.h} fill="transparent" />
                  : f.pts ? <path d={camino(f.pts)} {...t} /> : f.x1 !== undefined ? <line x1={f.x1} y1={f.y1} x2={f.x2} y2={f.y2} {...t} />
                    : f.tipo === 'rect' ? <rect x={f.x} y={f.y} width={f.w} height={f.h} {...t} /> : <ellipse cx={f.x + f.w / 2} cy={f.y + f.h / 2} rx={f.w / 2} ry={f.h / 2} {...t} />)}
              </g>
            )
          })}
          {trazo && <g pointerEvents="none"><Forma f={trazo} /></g>}
          {caja && !soloLectura && (
            <g>
              {elegida.x1 === undefined && <rect x={caja.x - pad} y={caja.y - pad} width={caja.w + pad * 2} height={caja.h + pad * 2} fill="none" stroke="#2563eb" strokeWidth={1.5 / esc} strokeDasharray={5 / esc + ' ' + 4 / esc} pointerEvents="none" />}
              {elegida.x1 !== undefined
                ? [1, 2].map((n) => <circle key={n} className="capv-tira" cx={elegida['x' + n]} cy={elegida['y' + n]} r={7 / esc} fill="#fff" stroke="#2563eb" strokeWidth={2 / esc} style={{ cursor: 'move' }} onPointerDown={(e) => { const [x, y] = punto(e); agarrar(e, { k: 'punta', n, f: elegida, x, y }) }} />)
                : ESQUINAS.map(([k, cx, cy]) => <rect key={k} className="capv-tira" x={caja.x - pad + cx * (caja.w + pad * 2) - 6 / esc} y={caja.y - pad + cy * (caja.h + pad * 2) - 6 / esc} width={12 / esc} height={12 / esc} rx={3 / esc} fill="#fff" stroke="#2563eb" strokeWidth={2 / esc} style={{ cursor: k === 'no' || k === 'se' ? 'nwse-resize' : 'nesw-resize' }} onPointerDown={(e) => { const [x, y] = punto(e); agarrar(e, { k: 'tamano', esquina: k, f: elegida, x, y }) }} />)}
            </g>
          )}
        </svg>
        {edita && (
          <textarea
            className="capv-escribe" autoFocus aria-label="Texto sobre la captura" placeholder="Escriba aquí" value={edita.texto} maxLength={300} spellCheck
            onFocus={(e) => { const n = e.target.value.length; e.target.setSelectionRange(n, n) }}
            onChange={(e) => { const t = { ...edita, texto: e.target.value }; editando.current = t; setEdita(t) }} onBlur={cerrarTexto}
            onKeyDown={(e) => { if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) { e.preventDefault(); e.stopPropagation(); cerrarTexto() } }}
            style={{ left: edita.x * esc, top: edita.y * esc, fontSize: edita.tam * esc, color: edita.color === '#ffffff' ? '#13235b' : edita.color, width: Math.max(...lineas(edita).map((t) => medir(t, edita.tam)), medir('Escriba aquí', edita.tam)) * esc + 22, height: altoTexto(edita) * esc + 10 }}
          />
        )}
        {notas.map((c) => {
          const p = pin && pin.id === c.id ? pin : c
          return <button key={c.id} type="button" className={'capv-pin e-' + c.estado + (activo === c.id || c.id === 'provisional' ? ' on' : '')} style={{ left: p.x * esc, top: p.y * esc }} title={c.texto || 'Comentario'} aria-label={'Corrección ' + (numeros.get(c.id) || 'nueva')} onClick={() => { if (c.id !== 'provisional') onActivar(c.id) }} {...moverPin(c)}><span>{numeros.get(c.id) || '+'}</span></button>
        })}
        {caja && !soloLectura && !vivas && !edita && (
          <div className="capv-sobre" style={{ left: Math.min(Math.max((caja.x + caja.w / 2) * esc, 90), Math.max(90, ancho - 90)), top: caja.y * esc - 62 > 0 ? (caja.y - pad) * esc - 54 : Math.min((caja.y + caja.h + pad) * esc + 12, alto - 46) }}>
            <button type="button" className="capv-sobre-c" onClick={() => { const e = elegida.x1 !== undefined ? [elegida.x1, elegida.y1] : [Math.min(captura.w - 10 * u, caja.x + caja.w + pad), Math.max(10 * u, caja.y - pad)]; onNota(e[0], e[1]) }}><Ico d="M21 15a2 2 0 01-2 2H8l-5 4V5a2 2 0 012-2h14a2 2 0 012 2z" />Comentar</button>
            <button type="button" title="Duplicar (Ctrl + D)" aria-label="Duplicar" onClick={() => { const n = { ...mover(elegida, 18 * u, 18 * u), id: nuevoId('f') }; onFormas([...captura.formas, n]); setSel(n.id) }}><Ico d="M9 9h12v12H9zM5 15H3V3h12v2" /></button>
            <button type="button" title="Eliminar (Supr)" aria-label="Eliminar" onClick={() => { onFormas(captura.formas.filter((f) => f.id !== sel)); setSel(null) }}><Ico d="M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14M10 11v6M14 11v6" /></button>
          </div>
        )}
      </div>
    </div>
  )
}
