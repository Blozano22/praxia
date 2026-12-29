// «Galería → Imágenes»: todas las fotos del banco de la DIEPO, con buscador. Quien puede, las añade (SubirFotos.jsx), corrige o quita:
// cada diseñador las suyas y la administración cualquiera. Quitar solo las oculta: los recursos que ya las usan no cambian.
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { api } from '../lib/api.js'
import { useFocoDialogo } from '../lib/foco.js'
import { FILTROS, contarFiltros, filtrarFotos, plural, sumarEtiquetas } from '../lib/fotosSubir.js'
import { olvidarCatalogoBanco } from '../lib/fotosBanco.js'
import { useConfirmar } from './Confirmar.jsx'
import './galeria-imagenes.css'

const TANDA = 24
const Ico = ({ children, t = 18 }) => <svg width={t} height={t} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
export const IcoMas = <Ico><path d="M12 5v14M5 12h14" /></Ico>
const IcoLapiz = <Ico><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z" /></Ico>
const IcoQuitar = <Ico><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></Ico>
const IcoVolver = <Ico><path d="M3 12a9 9 0 109-9 9.7 9.7 0 00-7 3L3 8" /><path d="M3 3v5h5" /></Ico>
const IcoFoto = <Ico t={78}><rect x="3" y="4" width="18" height="16" rx="3" /><circle cx="9" cy="10" r="2" /><path d="M4 18l5-5 4 4 3-3 4 4" /></Ico>
const fecha = (iso) => { const f = new Date(iso); return iso && !isNaN(f) ? f.toLocaleDateString('es-CO', { day: 'numeric', month: 'long', year: 'numeric' }) : '' }

// Etiquetas con «×» y un campo para añadir (Enter o coma).
export function Etiquetas({ valor, onCambio, id, desactivado }) {
  const [t, setT] = useState('')
  const campo = useRef(null)
  const sumar = () => { if (!t.trim()) return; onCambio(sumarEtiquetas(valor, t)); setT('') }
  return (
    <div className="gi-etq" onClick={(e) => { if (e.target === e.currentTarget && campo.current) campo.current.focus() }}>
      {valor.map((x) => <span key={x} className="gi-etq-i">{x}{!desactivado && <button type="button" onClick={() => onCambio(valor.filter((y) => y !== x))} aria-label={'Quitar la etiqueta ' + x}>×</button>}</span>)}
      {!desactivado && valor.length < 14 && (
        <input ref={campo} id={id} value={t} maxLength={80} placeholder={valor.length ? 'Añadir otra' : 'Escriba una etiqueta y Enter'} onBlur={sumar}
          onChange={(e) => { if (/[,;]/.test(e.target.value)) { onCambio(sumarEtiquetas(valor, e.target.value)); setT('') } else setT(e.target.value) }}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); sumar() } else if (e.key === 'Backspace' && !t && valor.length) onCambio(valor.slice(0, -1)) }} />
      )}
    </div>
  )
}
export function Interruptor({ activo, onCambio, desactivado, children }) {
  return <button type="button" role="switch" aria-checked={!!activo} className="gi-inter" disabled={desactivado} onClick={() => onCambio(!activo)}><span className="caja" />{children}</button>
}

function Tarjeta({ f, i, abrir }) {
  return (
    <li className={'gi-card' + (f.oculta ? ' oculta' : '')} style={{ '--i': Math.min(i, 12) }}>
      <button type="button" onClick={() => abrir(f.id)} aria-label={'Ver la foto ' + f.id + (f.descripcion ? ': ' + f.descripcion : '')}>
        <span className="gi-foto"><img src={f.url} alt="" loading="lazy" decoding="async" />{f.oculta && <em>Quitada del banco</em>}</span>
        <span className="gi-txt">
          <span className="gi-desc">{f.descripcion || 'Sin descripción'}</span>
          <span className="gi-pie"><b>{f.id}</b>{f.mia ? <i className="mia">La subió usted</i> : f.subidaPor ? <i title={'La subió ' + f.subidaPor}>{f.subidaPor}</i> : null}</span>
        </span>
      </button>
    </li>
  )
}

function Ficha({ lista, id, cerrar, ir, cambiada }) {
  const caja = useRef(null)
  useFocoDialogo(caja)
  const f = lista.find((x) => x.id === id)
  const [edicion, setEdicion] = useState(null) // { descripcion, etiquetas, uniformados }
  const [ocupado, setOcupado] = useState('')
  const [error, setError] = useState('')
  const [confirmar, dialogo] = useConfirmar()
  useEffect(() => { setEdicion(null); setError('') }, [id])
  const sucio = !!edicion && !!f && (edicion.descripcion.trim() !== f.descripcion || edicion.uniformados !== f.uniformados || edicion.etiquetas.join('|') !== f.etiquetas.join('|'))
  const salir = useCallback(async (hacer) => {
    if (ocupado) return
    if (sucio && !(await confirmar({ titulo: '¿Salir sin guardar?', texto: 'Cambió la descripción o las etiquetas de esta foto y no las ha guardado.', tono: 'aviso', textoConfirmar: 'Salir sin guardar', textoCancelar: 'Seguir editando', enfocarCancelar: true }))) return
    hacer()
  }, [ocupado, sucio, confirmar])
  useEffect(() => {
    const tecla = (e) => {
      if (document.querySelector('.cf-fondo')) return
      if (e.key === 'Escape') salir(cerrar)
      else if (!edicion && e.key === 'ArrowRight') ir(1)
      else if (!edicion && e.key === 'ArrowLeft') ir(-1)
    }
    window.addEventListener('keydown', tecla)
    const antes = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { window.removeEventListener('keydown', tecla); document.body.style.overflow = antes }
  }, [cerrar, ir, edicion, salir])
  if (!f) return null
  const pedir = async (accion, cuerpo) => {
    setOcupado(accion); setError('')
    try { const r = await api('POST', '/banco-fotos/fotos/' + f.id + '/' + accion, cuerpo || {}); cambiada(r); setEdicion(null) } catch (e) { setError(e.message) } finally { setOcupado('') }
  }
  const quitar = async () => {
    if (await confirmar({ titulo: '¿Quitar esta foto del banco?', texto: 'Deja de aparecer al elegir fotos y la IA no la vuelve a usar.\nLos recursos que ya la tienen no cambian, y se puede reponer desde «Quitadas».', tono: 'aviso', textoConfirmar: 'Quitar del banco', enfocarCancelar: true })) pedir('quitar')
  }
  return createPortal(
    <div className="vg-visor gi-visor" onMouseDown={(e) => { if (e.target === e.currentTarget) salir(cerrar) }}>
      <div ref={caja} className="gi-panel pv" role="dialog" aria-modal="true" aria-label={'Foto ' + f.id}>
        <div className="gi-grande">
          <div className="gi-marco"><img key={f.id} src={f.url} alt={f.descripcion} /></div>
          {lista.length > 1 && !edicion && <div className="vg-nav"><button type="button" onClick={() => ir(-1)} aria-label="Anterior">‹</button><span>{lista.findIndex((x) => x.id === f.id) + 1} de {lista.length}</span><button type="button" onClick={() => ir(1)} aria-label="Siguiente">›</button></div>}
        </div>
        <button type="button" className="gi-x" onClick={() => salir(cerrar)} aria-label="Cerrar">×</button>
        <div className="gi-lado">
          <div className="gi-lado-cab"><h2>{f.id}</h2>{f.oculta && <span className="gi-sello">Quitada del banco</span>}</div>
          {edicion ? (
            <form className="gi-form" onSubmit={(e) => { e.preventDefault(); pedir('corregir', { ...edicion, descripcion: edicion.descripcion.trim() }) }}>
              <label className="gi-campo"><span>Descripción</span><textarea rows={5} maxLength={600} value={edicion.descripcion} onChange={(e) => setEdicion({ ...edicion, descripcion: e.target.value })} /><small>La IA elige la foto por lo que dice aquí.</small></label>
              <div className="gi-campo"><label htmlFor="gi-etq">Etiquetas</label><Etiquetas id="gi-etq" valor={edicion.etiquetas} onCambio={(etiquetas) => setEdicion((x) => ({ ...x, etiquetas }))} /></div>
              <Interruptor activo={edicion.uniformados} onCambio={(uniformados) => setEdicion({ ...edicion, uniformados })}>Se ven policías o personal uniformado</Interruptor>
              {error && <p className="pv-resultado mal" role="alert">{error}</p>}
              <div className="gi-acc"><button type="submit" className="pv-boton" disabled={!sucio || edicion.descripcion.trim().length < 3 || !!ocupado}>{ocupado ? 'Guardando…' : 'Guardar cambios'}</button><button type="button" className="pv-boton sec" disabled={!!ocupado} onClick={() => { setEdicion(null); setError('') }}>Cancelar</button></div>
            </form>
          ) : (
            <>
              <p className="gi-lee">{f.descripcion || 'Sin descripción'}</p>
              {f.etiquetas.length > 0 && <ul className="gi-chips" aria-label="Etiquetas">{f.etiquetas.map((x) => <li key={x}>{x}</li>)}</ul>}
              <dl className="gi-datos">
                <div><dt>Tamaño</dt><dd>{f.ancho && f.alto ? f.ancho + ' × ' + f.alto + ' px' : 'Sin dato'}</dd></div>
                <div><dt>Uniformados</dt><dd>{f.uniformados ? 'Sí se ven' : 'No se ven'}</dd></div>
                <div><dt>La subió</dt><dd>{f.subidaPor || 'Ya estaba en el banco'}{f.subidaEn && <small>{fecha(f.subidaEn)}</small>}</dd></div>
              </dl>
              {error && <p className="pv-resultado mal" role="alert">{error}</p>}
              {f.puede && (
                <div className="gi-acc">
                  {f.oculta
                    ? <button type="button" className="pv-boton" disabled={!!ocupado} onClick={() => pedir('reponer')}>{IcoVolver}{ocupado ? 'Reponiendo…' : 'Reponer en el banco'}</button>
                    : <>
                      <button type="button" className="pv-boton" disabled={!!ocupado} onClick={() => { setError(''); setEdicion({ descripcion: f.descripcion, etiquetas: f.etiquetas, uniformados: f.uniformados }) }}>{IcoLapiz}Corregir</button>
                      <button type="button" className="pv-boton sec peligro" disabled={!!ocupado} onClick={quitar}>{IcoQuitar}{ocupado ? 'Quitando…' : 'Quitar del banco'}</button>
                    </>}
                </div>
              )}
            </>
          )}
        </div>
      </div>
      {dialogo}
    </div>,
    document.body
  )
}

// datos: { items, puedeSubir, administra, porRevisar, error? } o null mientras carga. cambiar(f): actualiza una foto ya cargada.
export default function GaleriaImagenes({ datos, reintentar, cambiar, porRevisar, analizando, anadir, filtroInicial = 'todas' }) {
  const [q, setQ] = useState('')
  const busqueda = useDeferredValue(q)
  const [filtro, setFiltro] = useState(filtroInicial)
  const [tope, setTope] = useState(TANDA)
  const [abierta, setAbierta] = useState(null)
  const items = useMemo(() => (datos ? datos.items : []), [datos])
  const cuentas = useMemo(() => contarFiltros(items), [items])
  const visibles = useMemo(() => filtrarFotos(items, filtro, busqueda), [items, filtro, busqueda])
  useEffect(() => { setTope(TANDA) }, [filtro, busqueda])
  useEffect(() => { if (datos && filtro !== 'todas' && !cuentas[filtro]) setFiltro('todas') }, [datos, filtro, cuentas]) // se vació ese grupo
  const cerrar = useCallback(() => setAbierta(null), [])
  const ir = useCallback((paso) => setAbierta((id) => { const k = visibles.findIndex((x) => x.id === id); return k < 0 ? id : visibles[(k + paso + visibles.length) % visibles.length].id }), [visibles])
  const cambiada = (r) => { olvidarCatalogoBanco(); cambiar(r) }
  // La ficha sigue abierta aunque la foto cambie de grupo al quitarla o reponerla.
  const lista = visibles.some((x) => x.id === abierta) ? visibles : items
  if (!datos) return <p className="pv-cargando gi-carga"><span className="pv-giro" />Cargando las fotos del banco…</p>
  if (datos.error && !items.length) return <div className="vg-vacio">{IcoFoto}<h2>No se pudo cargar el banco</h2><p>{datos.error}</p><button type="button" className="pv-boton" onClick={reintentar}>Intentar de nuevo</button></div>
  return (
    <section className="pg gi" aria-label="Fotos del banco de imágenes">
      <div className="vg-barra gi-barra">
        <label className="vg-buscar">
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m21 21-4.3-4.3" /></svg>
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por lo que se ve, etiqueta o código" aria-label="Buscar en las imágenes" />
        </label>
        {datos.puedeSubir && <button type="button" className="pv-boton gi-anadir" onClick={anadir}>{IcoMas}Añadir fotos</button>}
        <div className="vg-filtros" role="group" aria-label="Filtrar las imágenes">
          {FILTROS.filter(([k]) => k === 'todas' || cuentas[k]).map(([k, rot]) => <button key={k} type="button" aria-pressed={filtro === k} className={'vg-filtro' + (filtro === k ? ' on' : '')} onClick={() => setFiltro(k)}>{rot}<em>{cuentas[k]}</em></button>)}
        </div>
      </div>
      {porRevisar > 0 && (
        <button type="button" className="gi-pend" onClick={anadir}>
          <span className="n">{porRevisar}</span>
          <span className="t"><b>{analizando ? 'Se están analizando sus fotos' : porRevisar === 1 ? 'Tiene 1 foto por revisar' : 'Tiene ' + porRevisar + ' fotos por revisar'}</b><small>{analizando ? 'Puede seguir viendo la galería mientras tanto.' : 'Todavía no están en el banco: revíselas y guárdelas.'}</small></span>
          <span className="ir">{analizando ? 'Ver avance' : 'Revisar'}</span>
        </button>
      )}
      <p className="vg-cuenta" role="status">{visibles.length === cuentas.todas && filtro === 'todas' ? plural(visibles.length, 'foto', 'fotos') : visibles.length + ' de ' + plural(cuentas.todas, 'foto', 'fotos')}</p>
      {visibles.length === 0
        ? <div className="vg-vacio">{IcoFoto}<h2>Ninguna foto coincide</h2><p>Pruebe con otra palabra: por ejemplo «aula», «patrulla» o «computador».</p>{q && <button type="button" className="pv-boton sec" onClick={() => setQ('')}>Borrar la búsqueda</button>}</div>
        : <ul className="gi-grid" key={filtro}>{visibles.slice(0, tope).map((f, i) => <Tarjeta key={f.id} f={f} i={i % TANDA} abrir={setAbierta} />)}</ul>}
      {visibles.length > tope && <div className="vg-mas"><button type="button" className="pv-boton sec" onClick={() => setTope((n) => n + TANDA)}>Ver más ({visibles.length - tope})</button></div>}
      {abierta && <Ficha lista={lista} id={abierta} cerrar={cerrar} ir={ir} cambiada={cambiada} />}
    </section>
  )
}
