import SelectorSyllabus from './SelectorSyllabus.jsx'
import { IcoTabla, IcoDescarga } from './iconos.jsx'

export default function Hero({ curso, programa, nivel, selector, onDescargar, bajando, puedeBajar }) {
  return (
    <header className="ma-hero">
      <div className="ma-hero-tx">
        <h2 className="ma-hero-et"><IcoTabla /><span>Matriz del aula</span></h2>
        {curso ? <p className="ma-hero-curso">{curso}</p> : <p className="ma-hero-curso ma-hero-suave">Elija un syllabus</p>}
        {(programa || nivel) ? (
          <ul className="ma-hero-chips">{programa && <li>{programa}</li>}{nivel && <li>{nivel}</li>}</ul>
        ) : <p className="ma-hero-sub">La arquitectura de su curso, tal como saldrá en el Excel «Arquitectura del aula».</p>}
      </div>
      <div className="ma-hero-ctl">
        <SelectorSyllabus {...selector} />
        <button type="button" className="ma-bajar" onClick={onDescargar} disabled={!puedeBajar || bajando} aria-busy={bajando}>
          {bajando ? <><span className="bib-spin bib-spin-s" aria-hidden="true" /> Generando…</> : <><IcoDescarga /> Descargar matriz</>}
        </button>
      </div>
    </header>
  )
}
