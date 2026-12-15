import { IcoOk, IcoAlerta } from './iconos.jsx'

const KPIS = [['unidades', 'Unidades'], ['temas', 'Temas'], ['subtemas', 'Subtemas'], ['recursos', 'Recursos'], ['actividades', 'Actividades'], ['entregables', 'Entregables'], ['evaluaciones', 'Evaluaciones']]
const fmt = (n) => (n == null ? '—' : new Intl.NumberFormat('es-CO').format(n))

// Anillo de completitud: verde = llenas, ámbar = por completar. El % va al centro y el estado también en texto con icono.
export function Anillo({ llenas, porCompletar }) {
  const total = llenas + porCompletar
  const pct = total > 0 ? Math.round((llenas / total) * 100) : null
  const R = 40, C = 2 * Math.PI * R
  const arco = total > 0 ? (llenas / total) * C : 0
  const etiqueta = pct == null ? 'Sin celdas que medir' : 'Completitud ' + pct + ' %: ' + llenas + ' llenas y ' + porCompletar + ' por completar'
  return (
    <div className="ma-anillo">
      <svg viewBox="0 0 100 100" width="96" height="96" role="img" aria-label={etiqueta}>
        <circle cx="50" cy="50" r={R} fill="none" stroke="var(--ma-ambar)" strokeWidth="11" />
        {arco > 0 && <circle cx="50" cy="50" r={R} fill="none" stroke="var(--brand)" strokeWidth="11" strokeDasharray={arco + ' ' + (C - arco)} transform="rotate(-90 50 50)" />}
        <text x="50" y="50" textAnchor="middle" dominantBaseline="central" className="ma-anillo-n">{pct == null ? '—' : pct + '%'}</text>
      </svg>
      <ul className="ma-anillo-ley" aria-hidden={pct == null}>
        <li className="ok"><IcoOk /> <b>{fmt(llenas)}</b> llenas</li>
        <li className={porCompletar ? 'pend' : 'ok'}>{porCompletar ? <IcoAlerta /> : <IcoOk />} <b>{fmt(porCompletar)}</b> por completar</li>
      </ul>
    </div>
  )
}

export function Kpis({ totales, comp }) {
  return (
    <section className="ma-kpis" aria-label="Resumen de la matriz">
      {KPIS.map(([k, t]) => <div key={k} className="ma-k"><b>{fmt(totales?.[k] ?? null)}</b><span>{t}</span></div>)}
      <div className="ma-k ma-k-anillo">
        {comp ? <Anillo llenas={comp.llenas} porCompletar={comp.porCompletar} /> : <span className="ma-k-nd">Completitud no disponible</span>}
      </div>
    </section>
  )
}

export function KpisEsqueleto() {
  return (
    <div className="ma-kpis ma-esq" aria-hidden="true">
      {[...Array(8)].map((_, i) => <div key={i} className={'ma-k' + (i === 7 ? ' ma-k-anillo' : '')}><i /><i /></div>)}
    </div>
  )
}
