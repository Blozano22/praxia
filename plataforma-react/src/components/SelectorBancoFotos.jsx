import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { api } from '../lib/api.js'
import { cargarCatalogoBanco, normalizarBusqueda, textoBusquedaFoto } from '../lib/fotosBanco.js'
import { paginasVisibles } from '../lib/paginas-visibles.js'
import { sinSegundoClic } from './Confirmar.jsx'
import './confirmar.css'
import './selector-banco-fotos.css'

const POR_PAGINA = 24

// Cuántas casillas de número (36 px + 4 de separación) caben entre «Anterior» y «Siguiente»; se vuelve a medir si cambia el ancho.
function useCupo(hay) {
  const nav = useRef(null)
  const [cupo, setCupo] = useState(7)
  useLayoutEffect(() => {
    const el = nav.current
    if (!el) return undefined
    const medir = () => {
      const botones = [...el.querySelectorAll('.sbf-pag-b')].reduce((a, b) => a + b.offsetWidth + 4, 0)
      setCupo(Math.floor((el.clientWidth - botones + 4) / 40))
    }
    medir()
    const ro = new ResizeObserver(medir)
    ro.observe(el)
    return () => ro.disconnect()
  }, [hay])
  return [nav, cupo]
}

// Selector modal de fotos del banco. onElegir(url) recibe la dirección de la foto; onCancelar cierra sin elegir.
export default function SelectorBancoFotos({ onElegir, onCancelar }) {
  const [lista, setLista] = useState(null)
  const [error, setError] = useState('')
  const [q, setQ] = useState('')
  const [pagina, setPagina] = useState(1)
  const buscador = useRef(null)
  const grilla = useRef(null)
  const cancelarRef = useRef(onCancelar)
  cancelarRef.current = onCancelar

  useEffect(() => {
    let vivo = true
    cargarCatalogoBanco(api).then((l) => { if (vivo) setLista(Array.isArray(l) ? l : []) }).catch((e) => { if (vivo) setError((e && e.message) || 'No se pudo cargar el banco de fotos.') })
    return () => { vivo = false }
  }, [])
  useEffect(() => {
    if (buscador.current) buscador.current.focus()
    const tecla = (e) => { if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); cancelarRef.current() } }
    document.addEventListener('keydown', tecla, true)
    return () => document.removeEventListener('keydown', tecla, true)
  }, [])

  const indice = useMemo(() => (lista || []).map((f) => ({ f, t: textoBusquedaFoto(f) })), [lista])
  const visibles = useMemo(() => {
    const palabras = normalizarBusqueda(q).split(/\s+/).filter(Boolean)
    return (palabras.length ? indice.filter((x) => palabras.every((p) => x.t.includes(p))) : indice).map((x) => x.f)
  }, [indice, q])

  const total = Math.max(1, Math.ceil(visibles.length / POR_PAGINA))
  const actual = Math.min(pagina, total)
  const desde = (actual - 1) * POR_PAGINA
  const [nav, cupo] = useCupo(total > 1)
  const pagVisibles = visibles.slice(desde, desde + POR_PAGINA)
  useEffect(() => { if (grilla.current) grilla.current.scrollTop = 0 }, [actual, q])
  const ir = (n) => setPagina(Math.min(Math.max(1, n), total))

  return createPortal(
    <div className="cf-fondo sbf-fondo" onMouseDownCapture={sinSegundoClic} onClickCapture={sinSegundoClic} onMouseDown={(e) => { if (e.target === e.currentTarget) onCancelar() }}>
      <div className="cf-caja sbf-caja" role="dialog" aria-modal="true" aria-labelledby="sbf-titulo">
        <header className="sbf-cabecera">
          <h2 id="sbf-titulo" className="sbf-titulo">Elegir del banco de fotos</h2>
          <button type="button" className="sbf-cerrar" onClick={onCancelar} aria-label="Cerrar">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
        </header>
        <div className="sbf-barra">
          <label className="sbf-buscar-caja">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>
            <input ref={buscador} type="search" className="sbf-buscar" value={q} onChange={(e) => { setQ(e.target.value); setPagina(1) }} placeholder="Buscar por descripción, etiqueta o código…" aria-label="Buscar foto" />
          </label>
        </div>
        {error && <div className="cf-error sbf-error" role="alert">{error}</div>}
        <div className="sbf-cuerpo" ref={grilla}>
          {!error && lista === null && (
            <ul className="sbf-grilla" aria-busy="true" aria-label="Cargando el banco de fotos">
              {Array.from({ length: 12 }, (_, i) => <li key={i} className="sbf-esqueleto"><div className="sbf-esq-img" /><div className="sbf-esq-l" /><div className="sbf-esq-l sbf-esq-c" /></li>)}
            </ul>
          )}
          {lista !== null && (visibles.length === 0
            ? <p className="sbf-vacio">No hay fotos que coincidan</p>
            : <ul className="sbf-grilla">
              {pagVisibles.map((f) => (
                <li key={f.id + f.url}>
                  <button type="button" className="sbf-foto" title={f.descripcion || f.id} onClick={() => onElegir(f.url)}>
                    <img src={f.url} alt={f.descripcion || f.id} loading="lazy" decoding="async" referrerPolicy="no-referrer" />
                    <span className="sbf-cod">{f.id}</span>
                    {f.descripcion && <span className="sbf-desc">{f.descripcion}</span>}
                  </button>
                </li>
              ))}
            </ul>)}
        </div>
        <footer className="sbf-pie">
          <div className="sbf-pag-zona">
            {lista !== null && visibles.length > 0 && (
              <>
                <span className="sbf-rango" aria-live="polite">{desde + 1}–{desde + pagVisibles.length} de {visibles.length}</span>
                {total > 1 && (
                  <nav ref={nav} className="sbf-pag" aria-label="Paginación">
                    <button type="button" className="sbf-pag-b" onClick={() => ir(actual - 1)} disabled={actual <= 1}>‹ Anterior</button>
                    {paginasVisibles(actual, total, cupo).map((n) => typeof n === 'string'
                      ? <span key={n} className="sbf-pag-el" aria-hidden="true">…</span>
                      : <button key={n} type="button" className={'sbf-pag-n' + (n === actual ? ' sbf-activa' : '')} onClick={() => ir(n)} aria-label={'Página ' + n} aria-current={n === actual ? 'page' : undefined}>{n}</button>)}
                    <button type="button" className="sbf-pag-b" onClick={() => ir(actual + 1)} disabled={actual >= total}>Siguiente ›</button>
                  </nav>
                )}
              </>
            )}
          </div>
          <button type="button" className="cf-btn cf-sec" onClick={onCancelar}>Cancelar</button>
        </footer>
      </div>
    </div>,
    document.body
  )
}
