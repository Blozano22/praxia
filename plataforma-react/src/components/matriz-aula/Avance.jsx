import Barra from './Barra.jsx'
import { IcoOk, IcoAlerta, IcoFlecha } from './iconos.jsx'
import { fmt } from './Kpis.jsx'
import { pct } from './derivados.js'
import { txt } from './util.js'

const TILES = (comp, t) => [
  ['Celdas llenas', comp?.llenas, 'Ya con dato', 'verde'],
  ['Por completar', comp?.porCompletar, 'En amarillo en el Excel', 'ambar'],
  ['Recursos h5p', t?.h5p, t ? t.html + ' en formato html' : '', 'azul'],
  ['Con enlace (URL)', t?.conUrl, 'Enlace real, no nombre de archivo', 'agua']
]

export function Avance({ unidades, comp, tab }) {
  return (
    <section className="ma-card ma-c8" aria-labelledby="ma-av-t">
      <header className="ma-card-h"><div><h3 id="ma-av-t">Avance por unidad</h3><p>Celdas llenas frente al total de cada unidad</p></div></header>
      {unidades.length === 0 ? <p className="ma-nd">Sin unidades para medir el avance.</p> : (
        <ul className="ma-av-lista">
          {unidades.map((u, i) => {
            const pc = pct(u.llenas, u.total)
            return (
              <li key={i} className={'ma-av-fila' + (u.pend ? '' : ' ok')}>
                <div className="ma-av-t"><span className="ma-av-nom"><b>Unidad {txt(u.numero)}</b> {txt(u.nombre)}</span><b className="ma-av-pct">{pc == null ? '—' : pc + ' %'}</b></div>
                <Barra pct={pc} etiqueta={'Avance de la unidad ' + txt(u.numero)} />
                <div className="ma-av-m">
                  <span>{u.llenas} de {u.total} celdas</span>
                  {u.pend ? <span className="ma-ins warn"><IcoAlerta />{u.pend} por completar</span> : <span className="ma-ins ok"><IcoOk />Completa</span>}
                </div>
              </li>
            )
          })}
        </ul>
      )}
      <dl className="ma-tiles">
        {TILES(comp, tab).map(([t, n, s, tono]) => <div key={t} className={'ma-tile ma-t-' + tono}><dt>{t}</dt><dd>{fmt(n ?? null)}</dd><small>{s}</small></div>)}
      </dl>
    </section>
  )
}

const MAX_FEED = 6
export function Feed({ items, onVer }) {
  const vistos = items.slice(0, MAX_FEED)
  return (
    <section className="ma-card ma-c4" aria-labelledby="ma-fd-t">
      <header className="ma-card-h">
        <div><h3 id="ma-fd-t">Por completar</h3><p>Lo que falta en la matriz</p></div>
        {items.length > 0 && <span className="ma-ins warn"><IcoAlerta />{items.length}</span>}
      </header>
      {items.length === 0 ? <p className="ma-nd ok"><IcoOk /> No hay pendientes: la matriz está completa.</p> : (
        <ul className="ma-feed">
          {vistos.map((x, i) => (
            <li key={i} className={'ma-t-' + x.tono}><span className="ma-ico sm"><x.Ico /></span><span className="ma-feed-tx">{x.texto}</span><span className="ma-chipx">{x.chip}</span></li>
          ))}
        </ul>
      )}
      {items.length > 0 && <button type="button" className="ma-ver-todos" onClick={onVer}>Ver todos ({items.length}) <IcoFlecha /></button>}
    </section>
  )
}
