import { useLayoutEffect, useRef, useState } from 'react'
import { IcoTabla, IcoGrafica } from './iconos.jsx'

// ---- Medición del ancho disponible (el SVG se dibuja en píxeles reales, así el texto no se encoge en móvil) ----
function useAncho() {
  const ref = useRef(null)
  const [w, setW] = useState(0)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return undefined
    setW(Math.round(el.getBoundingClientRect().width))
    if (typeof ResizeObserver === 'undefined') return undefined
    const ro = new ResizeObserver(([e]) => setW(Math.round(e.contentRect.width)))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return [ref, w]
}

// Marco de cada gráfico: título, leyenda, tooltip compartido y «Ver como tabla» (equivalente accesible con los mismos datos).
export function Figura({ titulo, sub, leyenda, tabla, children }) {
  const [ref, w] = useAncho()
  const [ver, setVer] = useState(false)
  const [tip, setTip] = useState(null)
  const caja = useRef(null)
  const on = (e, dato) => {
    const r = caja.current.getBoundingClientRect()
    const b = e.currentTarget.getBoundingClientRect()
    const puntero = e.type.startsWith('pointer') || e.type.startsWith('mouse')
    const x = puntero ? e.clientX - r.left : b.left + b.width / 2 - r.left
    const y = puntero ? e.clientY - r.top : b.top + Math.min(b.height / 2, 24) - r.top
    setTip({ x: Math.max(96, Math.min(r.width - 96, x)), y, dato })
  }
  const off = () => setTip(null)
  return (
    <figure className="ma-fig">
      <figcaption className="ma-fig-hd">
        <div>
          <h3>{titulo}</h3>
          {sub && <p>{sub}</p>}
        </div>
        <button type="button" className="ma-ver-tabla" aria-pressed={ver} onClick={() => { setVer((v) => !v); off() }}>
          {ver ? <IcoGrafica /> : <IcoTabla />}{ver ? 'Ver gráfica' : 'Ver como tabla'}
        </button>
      </figcaption>
      {leyenda && leyenda.length > 1 && (
        <ul className="ma-ley" aria-label="Leyenda">
          {leyenda.map((l) => <li key={l.nombre}><i style={{ background: l.color }} aria-hidden="true" />{l.nombre}{l.valor != null && <b>{l.valor}</b>}</li>)}
        </ul>
      )}
      <div className="ma-fig-cuerpo" ref={caja} hidden={ver}>
        <div ref={ref} className="ma-fig-medida">{w > 0 && children(w, { on, off })}</div>
        {tip && (
          <div className={'ma-tip' + (tip.y < 80 ? ' abajo' : '')} style={{ left: tip.x, top: tip.y }} aria-hidden="true">
            <strong>{tip.dato.titulo}</strong>
            {tip.dato.filas.map((f, i) => <div key={i} className="ma-tip-f">{f.color && <i style={{ background: f.color }} />}<b>{f.valor}</b><span>{f.nombre}</span></div>)}
          </div>
        )}
      </div>
      {ver && (
        <div className="ma-tabla-eq" role="region" aria-label={'Tabla: ' + titulo} tabIndex={0}>
          <table>
            <caption className="ma-vh">{titulo}</caption>
            <thead><tr>{tabla.cols.map((c, i) => <th key={i} scope="col" className={i ? 'num' : ''}>{c}</th>)}</tr></thead>
            <tbody>{tabla.filas.map((f, i) => <tr key={i}>{f.map((c, j) => (j ? <td key={j} className="num">{c}</td> : <th key={j} scope="row">{c}</th>))}</tr>)}</tbody>
          </table>
        </div>
      )}
    </figure>
  )
}

// ---- Escala ----
export function ticksDe(max) {
  const m = Math.max(1, max)
  const bruto = m / 4
  const mag = 10 ** Math.floor(Math.log10(bruto))
  const paso = Math.max(1, ([1, 2, 5, 10].find((f) => f * mag >= bruto) || 10) * mag) // son conteos: nunca decimales
  const t = []
  for (let v = 0; v <= m + 1e-9; v += paso) t.push(v)
  if (t[t.length - 1] < m) t.push(t[t.length - 1] + paso)
  return t
}

// Barra con extremo de datos redondeado (4 px) y base cuadrada.
const trazo = (x, y, w, h, r) => { const q = Math.min(r, w, h / 2); return `M${x},${y}h${w - q}a${q},${q} 0 0 1 ${q},${q}v${h - 2 * q}a${q},${q} 0 0 1 -${q},${q}h-${w - q}z` }
const corto = (s, n) => (s.length > n ? s.slice(0, Math.max(1, n - 1)).trimEnd() + '…' : s)
const Ico = ({ tipo, x, y }) => (
  <g transform={`translate(${x} ${y})`} fill="none" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" stroke={tipo === 'ok' ? '#0a5a2c' : '#6b4a00'}>
    {tipo === 'ok' ? <><circle cx="8" cy="8" r="7" /><path d="M5 8.2l2 2 4-4" /></> : <><path d="M8 1.8l7 12.2H1z" /><path d="M8 6.5v3.2M8 11.800h.01" /></>}
  </g>
)

// Barras horizontales (apiladas o simples) sobre un único eje que nace en la base izquierda.
// filas: [{ etiqueta, partes:[{ clave, valor }], tip:{ titulo, filas }, aria, valorTxt, icono }]
export function BarrasH({ w, filas, colores, max, ticks, fmt = (v) => v, gutter = 44, tip, aria }) {
  const PITCH = 32, BAR = 16, TOP = 6, EJE = 24
  const labelW = Math.round(Math.min(240, Math.max(112, w * 0.36)))
  const x0 = labelW + 8, x1 = Math.max(x0 + 40, w - gutter), plot = x1 - x0
  const tk = ticks || ticksDe(max)
  const tope = tk[tk.length - 1] || 1
  const sx = (v) => (v / tope) * plot
  const H = TOP + filas.length * PITCH + EJE
  const maxCh = Math.floor(labelW / 6.4)
  return (
    <svg width={w} height={H} viewBox={`0 0 ${w} ${H}`} role="group" aria-label={aria} className="ma-svg">
      {tk.map((v) => <g key={v}><line x1={x0 + sx(v)} x2={x0 + sx(v)} y1={TOP} y2={H - EJE} className="ma-grid" /><text x={x0 + sx(v)} y={H - 7} textAnchor="middle" className="ma-eje">{fmt(v)}</text></g>)}
      <line x1={x0} x2={x0} y1={TOP} y2={H - EJE} className="ma-base" />
      {filas.map((f, i) => {
        const y = TOP + i * PITCH, cy = y + PITCH / 2
        const vis = f.partes.filter((p) => p.valor > 0)
        let acc = 0
        const total = f.partes.reduce((a, p) => a + p.valor, 0)
        return (
          <g key={i}>
            <text x={0} y={cy} dominantBaseline="central" className="ma-et">{corto(f.etiqueta, maxCh)}</text>
            {vis.map((p, k) => {
              const ini = sx(acc), fin = sx(acc + p.valor); acc += p.valor
              const ult = k === vis.length - 1
              const ancho = Math.max(1, fin - ini - (ult ? 0 : 2))
              const d = ult ? trazo(x0 + ini, cy - BAR / 2, ancho, BAR, 4) : `M${x0 + ini},${cy - BAR / 2}h${ancho}v${BAR}h-${ancho}z`
              return <path key={p.clave} d={d} fill={colores[p.clave]} />
            })}
            <text x={x0 + sx(total) + 7} y={cy} dominantBaseline="central" className="ma-val">{f.valorTxt ?? fmt(total)}</text>
            {f.icono && <Ico tipo={f.icono} x={w - 18} y={cy - 8} />}
            <rect x={0} y={y} width={w} height={PITCH} className="ma-hit" tabIndex={0} role="img" aria-label={f.aria}
              onPointerEnter={(e) => tip.on(e, f.tip)} onPointerMove={(e) => tip.on(e, f.tip)} onPointerLeave={tip.off} onFocus={(e) => tip.on(e, f.tip)} onBlur={tip.off} />
          </g>
        )
      })}
    </svg>
  )
}

// Barra 100 % segmentada (una pieza dividida en partes): 28 px, esquinas de 4 px, 2 px de separación.
export function BarraSeg({ w, partes, tip, aria }) {
  const total = partes.reduce((a, p) => a + p.n, 0) || 1
  const H = 28, gap = 2
  let x = 0
  return (
    <svg width={w} height={H} viewBox={`0 0 ${w} ${H}`} role="group" aria-label={aria} className="ma-svg">
      {partes.filter((p) => p.n > 0).map((p) => {
        const ancho = (p.n / total) * w
        const rx = x; x += ancho
        const pct = Math.round((p.n / total) * 100)
        const dato = { titulo: p.nombre, filas: [{ color: p.color, valor: p.n, nombre: pct + ' % del total' }] }
        const oscuro = p.color === '#f2a600' || p.color === '#8c8c8c'
        return (
          <g key={p.nombre}>
            <rect x={rx + gap / 2} y={0} width={Math.max(1, ancho - gap)} height={H} rx={4} fill={p.color} />
            {ancho - gap >= 46 && <text x={rx + gap / 2 + 8} y={H / 2} dominantBaseline="central" className="ma-seg-t" fill={oscuro ? '#0b0b0b' : '#ffffff'}>{pct} %</text>}
            <rect x={rx} y={0} width={Math.max(1, ancho)} height={H} rx={4} className="ma-hit" tabIndex={0} role="img" aria-label={p.nombre + ': ' + p.n + ' (' + pct + ' %)'}
              onPointerEnter={(e) => tip.on(e, dato)} onPointerMove={(e) => tip.on(e, dato)} onPointerLeave={tip.off} onFocus={(e) => tip.on(e, dato)} onBlur={tip.off} />
          </g>
        )
      })}
    </svg>
  )
}
