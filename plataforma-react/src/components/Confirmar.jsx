import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import './confirmar.css'
import { useFocoDialogo } from '../lib/foco.js'

const Svg = ({ children, size = 18 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
export const IconoEnviar = <Svg size={26}><path d="M22 2L11 13" /><path d="M22 2l-7 20-4-9-9-4 20-7z" /></Svg>
export const IconoAviso = <Svg size={26}><path d="M10.3 3.9L1.8 18a2 2 0 001.7 3h17a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0z" /><path d="M12 9v4M12 17h.01" /></Svg>
export const IconoDevolver = <Svg size={26}><path d="M9 14L4 9l5-5" /><path d="M4 9h10.5a5.5 5.5 0 010 11H11" /></Svg>
export const IconoAprobar = <Svg size={26}><path d="M5 12.5l4.5 4.5L19 7" /></Svg>
export const IconoCheck = <Svg size={16}><path d="M5 12.5l4.5 4.5L19 7" /></Svg>
export const IconoOjo = <Svg size={16}><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8S1 12 1 12z" /><circle cx="12" cy="12" r="3" /></Svg>
export const IconoCandado = <Svg size={16}><rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V7a4 4 0 018 0v4" /></Svg>
export const IconoEditar = <Svg size={16}><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z" /></Svg>

const FOCO = 'button:not([disabled]),[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])'

// El segundo clic de un doble clic (el primero abrió la ventana) no la cierra ni confirma nada sin haberla leído.
export const sinSegundoClic = (e) => { if (e.detail > 1 && !e.target.closest('input,label')) { e.preventDefault(); e.stopPropagation() } }

// Diálogo de confirmación. tono: 'normal' | 'aviso' (ámbar) | 'peligro' (rojo).
// textoSecundario: una tercera salida (devuelve 'otro'), en rojo; con secundarioSuave, neutra.
// accion (opcional): función async que se ejecuta al confirmar; el diálogo queda abierto con «Enviando…» y muestra el error si falla.
// campo (opcional): { etiqueta, placeholder, ayuda, max }, un mensaje que acompaña lo que se confirma; accion lo recibe: accion(mensaje).
export default function Confirmar({ titulo, texto, items = [], icono, tono = 'normal', textoConfirmar = 'Aceptar', textoOcupado = 'Enviando…', textoCancelar = 'Cancelar', textoSecundario, secundarioSuave = false, accion, campo, enfocarCancelar = false, onConfirmar, onCancelar }) {
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState('')
  const [mensaje, setMensaje] = useState('')
  const caja = useRef(null)
  const principal = useRef(null)
  const nota = useRef(null)
  const ocupadoRef = useRef(false)
  ocupadoRef.current = ocupado
  const cancelarRef = useRef(onCancelar)
  cancelarRef.current = onCancelar

  useEffect(() => {
    const previo = document.activeElement
    if (principal.current) (nota.current || (enfocarCancelar ? caja.current.querySelector('.cf-sec') : principal.current)).focus() // si aceptar pierde algo, Enter no lo hace solo
    const tecla = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); if (!ocupadoRef.current) cancelarRef.current() ; return }
      if (e.key !== 'Tab' || !caja.current) return
      const l = [...caja.current.querySelectorAll(FOCO)]
      if (!l.length) { e.preventDefault(); return }
      const a = document.activeElement
      if (!caja.current.contains(a)) { e.preventDefault(); l[0].focus() }
      else if (e.shiftKey && a === l[0]) { e.preventDefault(); l[l.length - 1].focus() }
      else if (!e.shiftKey && a === l[l.length - 1]) { e.preventDefault(); l[0].focus() }
    }
    document.addEventListener('keydown', tecla, true)
    return () => { document.removeEventListener('keydown', tecla, true); if (previo && previo.focus) previo.focus() }
  }, [])

  const aceptar = async () => {
    if (ocupado) return
    if (!accion) { onConfirmar(); return }
    setOcupado(true); setError('')
    try { await accion(mensaje.trim()); onConfirmar() } catch (e) { setError((e && e.message) || 'No se pudo completar la acción.'); setOcupado(false) }
  }

  return createPortal(
    <div className="cf-fondo" onMouseDownCapture={sinSegundoClic} onClickCapture={sinSegundoClic} onMouseDown={(e) => { if (e.target === e.currentTarget && !ocupado && !mensaje.trim()) onCancelar() }}>
      <div className={'cf-caja cf-' + tono} ref={caja} role="dialog" aria-modal="true" aria-labelledby="cf-titulo" aria-describedby="cf-texto">
        <div className="cf-icono">{icono || IconoAviso}</div>
        <h2 id="cf-titulo" className="cf-titulo">{titulo}</h2>
        <div id="cf-texto" className="cf-texto">{String(texto || '').split('\n').map((p, i) => <p key={i}>{p}</p>)}</div>
        {items.length > 0 && (
          <ul className="cf-lista">
            {items.map((it, i) => { const o = typeof it === 'string' ? { texto: it } : it; return <li key={i}><span className="cf-li-ic">{o.icono || IconoCheck}</span><span>{o.texto}</span></li> })}
          </ul>
        )}
        {campo && (
          <div className="cf-campo">
            <label htmlFor="cf-nota">{campo.etiqueta}</label>
            <textarea id="cf-nota" ref={nota} rows={3} maxLength={campo.max} placeholder={campo.placeholder} value={mensaje} readOnly={ocupado} aria-describedby="cf-nota-ay" onChange={(e) => setMensaje(e.target.value)} />
            <p className="cf-ayuda"><span id="cf-nota-ay">{campo.ayuda}</span>{mensaje && <span>{mensaje.length} de {campo.max}</span>}</p>
          </div>
        )}
        {error && <div className="cf-error" role="alert">{error}</div>}
        <div className="cf-pie">
          <button type="button" className="cf-btn cf-sec" onClick={onCancelar} disabled={ocupado}>{textoCancelar}</button>
          {textoSecundario && <button type="button" className={'cf-btn ' + (secundarioSuave ? 'cf-otro' : 'cf-peli')} onClick={() => onConfirmar('otro')} disabled={ocupado}>{textoSecundario}</button>}
          <button type="button" className="cf-btn cf-pri" ref={principal} onClick={aceptar} disabled={ocupado}>{ocupado ? textoOcupado : textoConfirmar}</button>
        </div>
      </div>
    </div>,
    document.body
  )
}

// Uso: const [confirmar, dialogo] = useConfirmar(); ... if (!(await confirmar({ titulo, texto, ... }))) return; ... y render {dialogo}.
export function useConfirmar() {
  const [cfg, setCfg] = useState(null)
  const res = useRef(null)
  const confirmar = useCallback((opts) => new Promise((resolver) => { if (res.current) res.current(false); res.current = resolver; setCfg(opts) }), [])
  const cerrar = (v) => { const r = res.current; res.current = null; setCfg(null); if (r) r(v) }
  const dialogo = cfg ? <Confirmar {...cfg} onConfirmar={(v) => cerrar(v === 'otro' ? 'otro' : true)} onCancelar={() => cerrar(false)} /> : null
  return [confirmar, dialogo]
}

// Reemplazo de window.prompt: un campo de texto con validación.
function PedirTexto({ titulo, texto, etiqueta, tipo = 'text', valor = '', validar, textoConfirmar = 'Aceptar', textoCancelar = 'Cancelar', onListo }) {
  const [v, setV] = useState(valor)
  const [error, setError] = useState('')
  const [ver, setVer] = useState(false)
  const caja = useRef(null)
  const clave = tipo === 'password'
  useFocoDialogo(caja)
  const enviar = (e) => {
    e.preventDefault()
    const m = (validar && validar(v)) || ''
    if (m) setError(m); else onListo(v)
  }
  const tecla = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onListo(null) } }
  return createPortal(
    <div className="cf-fondo" onMouseDownCapture={sinSegundoClic} onClickCapture={sinSegundoClic} onMouseDown={(e) => { if (e.target === e.currentTarget && v === valor) onListo(null) }}>
      <form className="cf-caja" ref={caja} role="dialog" aria-modal="true" aria-labelledby="cf-titulo" onSubmit={enviar} onKeyDown={tecla} noValidate>
        <h2 id="cf-titulo" className="cf-titulo">{titulo}</h2>
        {texto && <div className="cf-texto">{String(texto).split('\n').map((p, i) => <p key={i}>{p}</p>)}</div>}
        <div className="cf-campo">
          <label htmlFor="cf-campo">{etiqueta}</label>
          <div className="cf-entrada">
            <input id="cf-campo" className={clave ? 'con-ojo' : undefined} type={clave && ver ? 'text' : tipo} value={v} autoComplete={clave ? 'new-password' : 'off'} aria-invalid={error ? true : undefined} onChange={(e) => { setV(e.target.value); setError('') }} />
            {clave && (
              <button type="button" className="cf-ojo" aria-label={ver ? 'Ocultar la clave' : 'Mostrar la clave'} aria-pressed={ver} onClick={() => setVer((x) => !x)}>
                <Svg size={20}>{ver ? <><path d="M3 3l18 18M10.6 5.1A9.6 9.6 0 0112 5c6.5 0 10 7 10 7a17 17 0 01-3.2 4M6.4 6.4A17 17 0 002 12s3.5 7 10 7a9.7 9.7 0 004.1-.9" /><path d="M9.9 9.9a3 3 0 004.2 4.2" /></> : <><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></>}</Svg>
              </button>
            )}
          </div>
        </div>
        {error && <div className="cf-error" role="alert">{error}</div>}
        <div className="cf-pie">
          <button type="button" className="cf-btn cf-sec" onClick={() => onListo(null)}>{textoCancelar}</button>
          <button type="submit" className="cf-btn cf-pri">{textoConfirmar}</button>
        </div>
      </form>
    </div>,
    document.body
  )
}

// Uso: const [pedirTexto, dialogoTexto] = usePedirTexto(); const v = await pedirTexto({ titulo, etiqueta, ... }) (texto o null); render {dialogoTexto}.
export function usePedirTexto() {
  const [cfg, setCfg] = useState(null)
  const res = useRef(null)
  const pedir = useCallback((opts) => new Promise((resolver) => { if (res.current) res.current(null); res.current = resolver; setCfg(opts) }), [])
  const cerrar = (v) => { const r = res.current; res.current = null; setCfg(null); if (r) r(v) }
  return [pedir, cfg ? <PedirTexto {...cfg} onListo={cerrar} /> : null]
}
