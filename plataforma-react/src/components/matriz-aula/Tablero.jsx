import { Kpis } from './Kpis.jsx'
import { Acciones, Ranking, Pendientes, VideoAudio } from './Acciones.jsx'
import { tableroDe, TIPOS_VIDEO_AUDIO } from './derivados.js'
import { useMemo } from 'react'

// Rejilla del tablero: KPIs 4×, acciones 6 + ranking 6, pendientes 4×.
export function Tablero({ est, stats, res, totales, comp, pendTotal, onTab, onDescargar, bajando, puedeBajar }) {
  const t = useMemo(() => tableroDe(est), [est])
  return (
    <div className="ma-grid">
      <Kpis totales={totales} comp={comp} />
      <Acciones onDescargar={onDescargar} bajando={bajando} puedeBajar={puedeBajar} onTab={onTab} hayEst={!!est} hayStats={!!stats} />
      <Ranking tipos={stats?.porTipo || []} excluir={t?.tiposVideoAudio} />
      <VideoAudio items={t?.videoAudio || TIPOS_VIDEO_AUDIO.map((x) => [x, 0])} />
      <Pendientes pend={t?.pendientes} total={pendTotal} onVer={() => onTab('completar')} />
    </div>
  )
}

export function TableroEsqueleto() {
  return (
    <div className="ma-grid ma-esq" aria-hidden="true">
      {[...Array(8)].map((_, i) => <div key={i} className="ma-card ma-k ma-c3"><i style={{ width: 36, height: 36, borderRadius: 11 }} /><i style={{ width: 70, height: 28 }} /><i style={{ width: 90, height: 11 }} /><i style={{ width: '100%', height: 6 }} /></div>)}
      <div className="ma-card ma-c6 ma-esq-bloque"><div className="ma-esq-mos"><i /><i /><i /><i /></div></div>
      <div className="ma-card ma-c6 ma-esq-bloque">{[0, 1, 2].map((i) => <div key={i}><i style={{ width: '60%', height: 13 }} /></div>)}</div>
    </div>
  )
}
