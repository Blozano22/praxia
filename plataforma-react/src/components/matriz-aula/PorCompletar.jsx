import { IcoOk, IcoAlerta, IcoChevron } from './iconos.jsx'
import { Leyenda } from './Tema.jsx'
import { lista } from './util.js'

// Agrupa los pendientes por «Unidad N» cuando el texto lo trae; el resto queda en «General».
function agrupar(pend) {
  const m = new Map()
  pend.forEach((p) => {
    const k = (/^\s*(Unidad\s*\d+)/i.exec(String(p)) || [])[1] || 'General'
    if (!m.has(k)) m.set(k, [])
    m.get(k).push(String(p))
  })
  return [...m].sort((a, b) => (a[0] === 'General') - (b[0] === 'General') || a[0].localeCompare(b[0], 'es', { numeric: true }))
}

export default function PorCompletar({ res, amarillas, porUnidad }) {
  const pend = lista(res?.pendientes)
  const dif = Number(res?.auditoria?.diferencias) || 0
  const detalle = lista(res?.auditoria?.detalle)
  const grupos = agrupar(pend)
  const celdas = amarillas ?? porUnidad.reduce((a, u) => a + u.pend, 0)
  return (
    <div className="ma-pc">
      <section className="ma-pc-bloque" aria-labelledby="ma-pc-ley">
        <h3 id="ma-pc-ley">Cómo leer la matriz</h3>
        <div className="ma-muestrario">
          <span className="ma-celda-ej pend"><em className="ma-porcom">Por completar</em></span>
          <span className="ma-celda-ej">Celda ya llena</span>
        </div>
        <Leyenda>Las celdas en amarillo (#FFF2CC) quedan vacías en el Excel hasta que se completen. Hay <b>{celdas}</b> {celdas === 1 ? 'celda' : 'celdas'} así ahora.</Leyenda>
      </section>

      <section className="ma-pc-bloque" aria-labelledby="ma-pc-aud">
        <h3 id="ma-pc-aud">Auditoría de la plantilla</h3>
        {dif === 0
          ? <p className="ma-chip ok"><IcoOk /> Plantilla íntegra · 0 diferencias</p>
          : (
            <details className="ma-audit">
              <summary className="ma-chip warn"><IcoAlerta /> {dif} {dif === 1 ? 'diferencia' : 'diferencias'}<span className="ma-ver"> · ver detalle</span></summary>
              {detalle.length > 0 && <ul className="ma-lista">{detalle.map((x, i) => <li key={i}>{x}</li>)}</ul>}
            </details>
          )}
      </section>

      <section className="ma-pc-bloque" aria-labelledby="ma-pend-t">
        {pend.length === 0 ? (
          <h3 id="ma-pend-t" className="ma-pend-ok"><IcoOk /> Nada por completar</h3>
        ) : (
          <>
            <h3 id="ma-pend-t">Pendientes <span className="ma-n">{pend.length}</span></h3>
            <p className="ma-info">Puede descargar la matriz ahora; estos datos quedarán vacíos hasta completarlos.</p>
            {grupos.map(([g, items], i) => (
              <details key={g} className="ma-grupo" open={i === 0 || grupos.length === 1}>
                <summary><span>{g}</span><span className="ma-n">{items.length}</span><span className="ma-chev"><IcoChevron /></span></summary>
                <ul className="ma-lista">{items.map((x, j) => <li key={j}>{x}</li>)}</ul>
              </details>
            ))}
          </>
        )}
      </section>
    </div>
  )
}
