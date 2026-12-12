import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { api } from '../lib/api.js'
import { cargarCatalogoBanco, normalizarBusqueda, textoBusquedaFoto } from '../lib/fotosBanco.js'
import './confirmar.css'
import './selector-banco-fotos.css'

// Selector modal de fotos del banco. onElegir(url) recibe la dirección de la foto; onCancelar cierra sin elegir.
export default function SelectorBancoFotos({ onElegir, onCancelar }) {
  const [lista, setLista] = useState(null)
  const [error, setError] = useState('')
  const [q, setQ] = useState('')
  const buscador = useRef(null)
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

  return createPortal(
    <div className="cf-fondo sbf-fondo" onMouseDown={(e) => { if (e.target === e.currentTarget) onCancelar() }}>
      <div className="cf-caja sbf-caja" role="dialog" aria-modal="true" aria-labelledby="sbf-titulo">
        <h2 id="sbf-titulo" className="cf-titulo">Elegir del banco de fotos</h2>
        <input ref={buscador} type="search" className="sbf-buscar" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por descripción, etiqueta o código…" aria-label="Buscar foto" />
        {error && <div className="cf-error" role="alert">{error}</div>}
        {!error && lista === null && <p className="sbf-nota">Cargando el banco de fotos…</p>}
        {lista !== null && (
          <>
            <small className="sbf-nota">{visibles.length} de {lista.length} fotos</small>
            {visibles.length === 0
              ? <p className="sbf-nota">Ninguna foto coincide con la búsqueda.</p>
              : <ul className="sbf-grilla">
                {visibles.map((f) => (
                  <li key={f.id + f.url}>
                    <button type="button" className="sbf-foto" title={f.descripcion || f.id} onClick={() => onElegir(f.url)}>
                      <img src={f.url} alt={f.descripcion || f.id} loading="lazy" referrerPolicy="no-referrer" />
                      <span>{f.id}</span>
                    </button>
                  </li>
                ))}
              </ul>}
          </>
        )}
        <div className="cf-pie"><button type="button" className="cf-btn cf-sec" onClick={onCancelar}>Cancelar</button></div>
      </div>
    </div>,
    document.body
  )
}
