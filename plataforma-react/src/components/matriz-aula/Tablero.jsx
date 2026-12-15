import { Kpis } from './Kpis.jsx'
import { Avance, Feed } from './Avance.jsx'
import { Acciones, Ranking, Pendientes } from './Acciones.jsx'
import { tableroDe, feedDe } from './derivados.js'
import { useMemo } from 'react'

// Rejilla del tablero: KPIs 4×, avance 8 + feed 4, acciones 6 + ranking 6, pendientes 4×.
export function Tablero({ est, stats, res, totales, comp, pendTotal, onTab, onDescargar, bajando, puedeBajar }) {
  const t = useMemo(() => tableroDe(est), [est])
  const feed = useMemo(() => feedDe(res, stats?.porUnidad), [res, stats])
  return (
    <div className="ma-grid">
      <Kpis totales={totales} comp={comp} />
      {stats ? <Avance unidades={stats.porUnidad} comp={comp} tab={t} /> : (
        <section className="ma-card ma-c8"><h3>Avance por unidad</h3><p className="ma-nd">Se calcula con la estructura, que no está disponible ahora.</p></section>
      )}
      <Feed items={feed} onVer={() => onTab('completar')} />
      <Acciones onDescargar={onDescargar} bajando={bajando} puedeBajar={puedeBajar} onTab={onTab} hayEst={!!est} hayStats={!!stats} />
      <Ranking tipos={stats?.porTipo || []} />
      <Pendientes pend={t?.pendientes} total={pendTotal} onVer={() => onTab('completar')} />
    </div>
  )
}

export function TableroEsqueleto() {
  return (
    <div className="ma-grid ma-esq" aria-hidden="true">
      {[...Array(8)].map((_, i) => <div key={i} className="ma-card ma-k ma-c3"><i style={{ width: 36, height: 36, borderRadius: 11 }} /><i style={{ width: 70, height: 28 }} /><i style={{ width: 90, height: 11 }} /><i style={{ width: '100%', height: 6 }} /></div>)}
      <div className="ma-card ma-c8 ma-esq-bloque">{[0, 1, 2].map((i) => <div key={i}><i style={{ width: '45%', height: 13 }} /><i style={{ width: '100%', height: 10 }} /></div>)}</div>
      <div className="ma-card ma-c4 ma-esq-bloque">{[0, 1, 2, 3].map((i) => <div key={i}><i style={{ width: '80%', height: 13 }} /></div>)}</div>
      <div className="ma-card ma-c6 ma-esq-bloque"><div className="ma-esq-mos"><i /><i /><i /><i /></div></div>
      <div className="ma-card ma-c6 ma-esq-bloque">{[0, 1, 2].map((i) => <div key={i}><i style={{ width: '60%', height: 13 }} /></div>)}</div>
    </div>
  )
}
