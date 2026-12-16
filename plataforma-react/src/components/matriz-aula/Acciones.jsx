import Barra from './Barra.jsx'
import { IcoOk, IcoDescarga, IcoTabla, IcoGrafica, IcoLista, IcoPresentacion, IcoEvaluacion, IcoActividad } from './iconos.jsx'
import { fmt } from './Kpis.jsx'
import { esVideoAudio } from './derivados.js'

export function Acciones({ onDescargar, bajando, puedeBajar, onTab, hayEst, hayStats }) {
  const A = [
    ['Descargar matriz', bajando ? 'Generando…' : 'Excel «Arquitectura del aula»', IcoDescarga, 'verde', onDescargar, !puedeBajar || bajando],
    ['Ver estructura', 'Unidades, temas y filas', IcoTabla, 'nav', () => onTab('estructura'), !hayEst],
    ['Ver gráficas', 'Contenido por tema y tipo', IcoGrafica, 'azul', () => onTab('graficas'), !hayStats],
    ['Ver pendientes', 'Celdas por completar', IcoLista, 'ambar', () => onTab('completar'), false]
  ]
  return (
    <section className="ma-card ma-c6" aria-labelledby="ma-ac-t">
      <header className="ma-card-h"><div><h3 id="ma-ac-t">Acciones rápidas</h3><p>Lo que más se hace con la matriz</p></div></header>
      <div className="ma-acc">
        {A.map(([t, s, Ico, tono, fn, off]) => (
          <button key={t} type="button" className={'ma-mosaico ma-s-' + tono} onClick={fn} disabled={off}>
            <span className="ma-ico"><Ico /></span><b>{t}</b><small>{s}</small>
          </button>
        ))}
      </div>
    </section>
  )
}

export function Ranking({ tipos, excluir = [] }) {
  const top = tipos.filter(([t, n]) => n > 0 && !esVideoAudio(t) && !excluir.includes(t)).slice(0, 5)
  const max = Math.max(1, ...top.map(([, n]) => n))
  return (
    <section className="ma-card ma-c6" aria-labelledby="ma-rk-t">
      <header className="ma-card-h"><div><h3 id="ma-rk-t">Tipos de recurso más usados</h3><p>Por número de recursos en el curso</p></div></header>
      {top.length === 0 ? <p className="ma-nd">Aún no hay recursos con tipo definido.</p> : (
        <ol className="ma-rank">
          {top.map(([t, n], i) => (
            <li key={t}>
              <span className={'ma-pos' + (i === 0 ? ' uno' : '')} aria-hidden="true">{i + 1}</span>
              <div className="ma-rk-c"><span className="ma-rk-t">{t}</span><Barra pct={(n / max) * 100} etiqueta={t + ': ' + n} /></div>
              <b className="ma-rk-n">{fmt(n)}</b>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}

// Tarjeta «Videos y audio»: total y desglose de Microlearning, Video académico y Podcast (0 si no hay).
export function VideoAudio({ items }) {
  const total = items.reduce((a, [, n]) => a + n, 0)
  return (
    <section className="ma-card ma-c12 ma-va" aria-labelledby="ma-va-t">
      <header className="ma-card-h"><div><h3 id="ma-va-t">Videos y audio</h3><p>Recursos de Microlearning, Video académico y Podcast</p></div></header>
      <div className="ma-va-c">
        <div className="ma-va-tot"><span className="ma-ico ma-t-azul"><IcoPresentacion /></span><b className="ma-k-n">{fmt(total)}</b><span className="ma-k-l">Total</span></div>
        <dl className="ma-va-d">{items.map(([t, n]) => <div key={t}><dt>{t}</dt><dd>{fmt(n)}</dd></div>)}</dl>
      </div>
    </section>
  )
}

const PEND = [
  ['presentacion', 'Presentación del curso', 'Revisar', IcoPresentacion, 'azul'],
  ['evaluaciones', 'Evaluaciones por completar', 'Completar', IcoEvaluacion, 'ambar'],
  ['actividades', 'Actividades sin definir', 'Definir', IcoActividad, 'naranja']
]
export function Pendientes({ pend, total, onVer }) {
  return (
    <section className="ma-c12" aria-labelledby="ma-pn-t">
      <header className="ma-card-h ma-sec-h"><div><h3 id="ma-pn-t">Pendientes por atender</h3><p>Lo que requiere su atención antes de entregar la matriz</p></div>{total > 0 && <span className="ma-ins warn">{total} por completar</span>}</header>
      {!pend ? <p className="ma-nd">Se calculan con la estructura, que no está disponible ahora.</p> : (
        <div className="ma-pgrid">
          {PEND.map(([k, t, v, Ico, tono]) => {
            const n = pend[k]
            return (
              <button key={k} type="button" className={'ma-pcard ma-t-' + tono + (n ? '' : ' al-dia')} onClick={onVer}>
                <span className="ma-pcard-top"><span className="ma-ico"><Ico /></span><b className="ma-pcard-n">{fmt(n)}</b></span>
                <span className="ma-pcard-t">{t}</span>
                <span className="ma-pcard-v">{n ? <>{v} <IcoFlechaMini /></> : <><IcoOk /> Al día</>}</span>
              </button>
            )
          })}
        </div>
      )}
    </section>
  )
}
const IcoFlechaMini = () => <span aria-hidden="true">→</span>
