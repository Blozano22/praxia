import Fila, { CabTabla, Celda } from './Fila.jsx'
import { IcoAlerta } from './iconos.jsx'
import { lista, txt } from './util.js'

export function Leyenda({ children }) {
  return <p className="ma-leyenda"><i className="ma-muestra" aria-hidden="true" />{children || 'Celdas en amarillo = por completar'}</p>
}

const pendDe = (it) => (it.intro?.pendiente ? 1 : 0) + lista(it.subtemas).reduce((a, s) => a + lista(s.filas).filter((f) => f.pendiente).length, 0)

export function InsigniaPend({ n }) {
  return n > 0 ? <span className="ma-insig"><IcoAlerta />{n} por completar</span> : null
}

// Tarjeta de un tema: su introducción y, por subtema, las filas recurso / actividad / entregable.
export function Tema({ t }) {
  const subs = lista(t.subtemas)
  return (
    <article className="ma-tema" aria-label={'Tema ' + txt(t.numero) + ': ' + txt(t.nombre)}>
      <header className="ma-tema-hd">
        <span className="ma-eyebrow">Tema {txt(t.numero)}</span>
        <h4>{t.nombre}</h4>
        <InsigniaPend n={pendDe(t)} />
      </header>
      <div role="table" aria-label={'Filas del tema ' + txt(t.numero)} className="ma-tabla">
        <CabTabla />
        {t.intro && <Fila clase="intro" titulo="Introducción del tema" tipo={t.intro.tipo} formato={t.intro.formato} archivo={t.intro.archivo} pendiente={t.intro.pendiente} />}
        {subs.map((s, i) => (
          <div role="rowgroup" key={i} className="ma-sub">
            <div role="row" className="ma-sub-hd"><div role="rowheader"><b>Subtema {txt(s.numero)}</b> {s.nombre}</div></div>
            {lista(s.filas).map((f, j) => <Fila key={j} {...f} clase={f.clase || 'recurso'} />)}
          </div>
        ))}
        {!t.intro && subs.length === 0 && <p className="ma-sin-filas">Este tema no tiene filas.</p>}
      </div>
    </article>
  )
}

// Evaluación: tarjeta con sus filas (Banner, Rúbrica, Banco de preguntas, Formatos de preguntas) y la leyenda del amarillo.
export function Evaluacion({ ev }) {
  return (
    <article className="ma-tema ma-eval" aria-label={'Evaluación: ' + txt(ev.nombre)}>
      <header className="ma-tema-hd">
        <span className="ma-eyebrow">{ev.rotulo}</span>
        <h4>{ev.nombre}</h4>
        <InsigniaPend n={lista(ev.filas).filter((f) => f.pendiente).length} />
      </header>
      <div role="table" aria-label={'Filas de ' + txt(ev.rotulo)} className="ma-tabla">
        {lista(ev.filas).map((f, i) => (
          <div role="row" key={i} className={'ma-fila ma-f-eval' + (f.pendiente ? ' tiene-pend' : '')}>
            <Celda et="Concepto" tipo="ma-c-tit"><span className="ma-titulo">{f.rotulo}</span></Celda>
            <Celda et="Formato" pend={!!f.pendiente}>{f.formato ? <span className="ma-fmt">{f.formato}</span> : null}</Celda>
          </div>
        ))}
      </div>
      <Leyenda />
    </article>
  )
}

// Banner y presentación de la unidad, en una tabla corta con las mismas columnas.
export function CabeceraUnidad({ u }) {
  if (!u.banner && !u.presentacion) return null
  return (
    <article className="ma-tema" aria-label={'Banner y presentación de la unidad ' + txt(u.numero)}>
      <header className="ma-tema-hd"><span className="ma-eyebrow">Apertura de la unidad</span><InsigniaPend n={(u.banner?.pendiente ? 1 : 0) + (u.presentacion?.pendiente ? 1 : 0)} /></header>
      <div role="table" aria-label="Banner y presentación" className="ma-tabla">
        <CabTabla />
        {u.banner && <Fila clase="banner" titulo="Banner de la unidad" formato={u.banner.formato} pendiente={u.banner.pendiente} />}
        {u.presentacion && <Fila clase="presentacion" titulo="Presentación de la unidad" tipo={u.presentacion.tipo} formato={u.presentacion.formato} archivo={u.presentacion.archivo} pendiente={u.presentacion.pendiente} />}
      </div>
    </article>
  )
}
