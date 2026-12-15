import { useMemo, useState } from 'react'
import Fila, { CabTabla } from './Fila.jsx'
import { Tema, Evaluacion, CabeceraUnidad, InsigniaPend } from './Tema.jsx'
import { IcoBuscar, IcoChevron } from './iconos.jsx'
import { celdasUnidad, filtrar, lista, norm, txt } from './util.js'

function PresentacionCurso({ items }) {
  if (!items.length) return null
  return (
    <article className="ma-tema" aria-label="Presentación del curso">
      <header className="ma-tema-hd"><span className="ma-eyebrow">Presentación del curso</span><InsigniaPend n={items.filter((p) => p.pendiente).length} /></header>
      <div role="table" aria-label="Presentación del curso" className="ma-tabla">
        <CabTabla />
        {items.map((p, i) => <Fila key={i} clase="presentacion" titulo={p.nombre} archivo={p.archivo} pendiente={p.pendiente} />)}
      </div>
    </article>
  )
}

function Unidad({ u, abierta, alternar }) {
  const id = 'ma-u-' + u._i
  const items = lista(u.items)
  const temas = items.filter((i) => i.clase !== 'evaluacion').length
  const pend = celdasUnidad(u).filter(Boolean).length
  return (
    <section className={'ma-unidad' + (abierta ? ' abierta' : '')}>
      <h3 className="ma-un-h">
        <button type="button" className="ma-un-btn" aria-expanded={abierta} aria-controls={id} onClick={alternar}>
          <span className="ma-un-n">Unidad {txt(u.numero)}</span>
          <span className="ma-un-nom">{u.nombre}</span>
          <span className="ma-un-meta">{temas} {temas === 1 ? 'tema' : 'temas'}</span>
          <InsigniaPend n={pend} />
          <span className="ma-chev" aria-hidden="true"><IcoChevron /></span>
        </button>
      </h3>
      <div id={id} role="region" aria-label={'Unidad ' + txt(u.numero)} hidden={!abierta} className="ma-un-cuerpo">
        <CabeceraUnidad u={u} />
        {items.map((it, i) => (it.clase === 'evaluacion' ? <Evaluacion key={i} ev={it} /> : <Tema key={i} t={it} />))}
      </div>
    </section>
  )
}

export default function Estructura({ est, pendTotal }) {
  const [q, setQ] = useState('')
  const [solo, setSolo] = useState(false)
  const [abiertas, setAbiertas] = useState(() => new Set([0]))
  const todas = useMemo(() => lista(est.unidades).map((u, i) => ({ ...u, _i: i })), [est])
  const vistas = useMemo(() => filtrar(todas, q, solo), [todas, q, solo])
  const filtrando = !!q.trim() || solo
  const abrirTodas = () => setAbiertas(new Set(todas.map((u) => u._i)))
  // Al empezar a filtrar se abren todas para que se vea lo que coincide.
  const cambiarQ = (v) => { setQ(v); if (v.trim()) abrirTodas() }
  const cambiarSolo = (v) => { setSolo(v); if (v) abrirTodas() }
  const alternar = (i) => setAbiertas((s) => { const n = new Set(s); if (n.has(i)) n.delete(i); else n.add(i); return n })
  const t = norm(q).trim()
  const curso = lista(est.presentacionCurso).filter((p) => (!solo || p.pendiente) && (!t || norm(txt(p.nombre) + ' ' + txt(p.archivo) + ' presentacion del curso').includes(t)))

  return (
    <div className="ma-estr">
      <div className="ma-tools" role="search">
        <label className="ma-buscar">
          <span className="ma-vh">Buscar en la matriz</span>
          <IcoBuscar />
          <input type="search" value={q} onChange={(e) => cambiarQ(e.target.value)} placeholder="Buscar tema, recurso, tipo, formato…" autoComplete="off" />
        </label>
        <label className="ma-check">
          <input type="checkbox" checked={solo} onChange={(e) => cambiarSolo(e.target.checked)} />
          <span>Solo por completar{pendTotal > 0 ? <b> · {pendTotal}</b> : null}</span>
        </label>
        <div className="ma-tools-btns">
          <button type="button" className="btn sec sm ma-btn-t" onClick={abrirTodas}>Expandir todo</button>
          <button type="button" className="btn sec sm ma-btn-t" onClick={() => setAbiertas(new Set())}>Contraer todo</button>
        </div>
      </div>
      <p className="ma-vh" role="status" aria-live="polite">{filtrando ? vistas.length + ' unidades con coincidencias' : ''}</p>

      <PresentacionCurso items={curso} />
      {vistas.map((u) => <Unidad key={u._i} u={u} abierta={abiertas.has(u._i)} alternar={() => alternar(u._i)} />)}
      {filtrando && vistas.length === 0 && curso.length === 0 && (
        <div className="ma-vacio ma-sin-res"><div><h3>Sin coincidencias</h3><p>Ninguna fila coincide con la búsqueda{solo ? ' entre las celdas por completar' : ''}. Pruebe con otra palabra o quite el filtro.</p></div></div>
      )}
      {!filtrando && todas.length === 0 && <div className="ma-vacio ma-sin-res"><div><h3>La estructura no tiene unidades</h3><p>El syllabus todavía no tiene unidades para mostrar.</p></div></div>}
    </div>
  )
}
