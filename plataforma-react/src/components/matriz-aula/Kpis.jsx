import { IcoOk, IcoAlerta, IcoUnidad, IcoTema, IcoSubtema, IcoRecurso, IcoActividad, IcoEntregable, IcoEvaluacion } from './iconos.jsx'

const KPIS = [
  ['unidades', 'Unidades', IcoUnidad, 'nav'], ['temas', 'Temas', IcoTema, 'verde'], ['subtemas', 'Subtemas', IcoSubtema, 'rosa'], ['recursos', 'Recursos', IcoRecurso, 'azul'],
  ['actividades', 'Actividades', IcoActividad, 'naranja'], ['entregables', 'Entregables', IcoEntregable, 'agua'], ['evaluaciones', 'Evaluaciones', IcoEvaluacion, 'ambar']
]
export const fmt = (n) => (n == null ? '—' : new Intl.NumberFormat('es-CO').format(n))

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
    <>
      {KPIS.map(([k, t, Ico, tono]) => {
        return (
          <div key={k} className={'ma-card ma-k ma-c3 ma-t-' + tono}>
            <div className="ma-k-top"><span className="ma-ico"><Ico /></span></div>
            <b className="ma-k-n">{fmt(totales?.[k] ?? null)}</b>
            <span className="ma-k-l">{t}</span>
          </div>
        )
      })}
      <div className="ma-card ma-k ma-k-anillo ma-c3 ma-t-verde">
        <span className="ma-k-l">Completitud de la matriz</span>
        {comp ? <Anillo llenas={comp.llenas} porCompletar={comp.porCompletar} /> : <span className="ma-k-nd">Completitud no disponible</span>}
      </div>
    </>
  )
}
