import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { hace, leer, quitarAviso, textoNota, useAvisos, useNotificaciones } from '../lib/notificaciones.js'
import './notificaciones.css'

const DIBUJOS = {
  volver: <><path d="M9 14L4 9l5-5" /><path d="M4 9h10.5a5.5 5.5 0 010 11H11" /></>,
  enviar: <path d="M21 3L10 14M21 3l-7 18-4-7-7-4z" />,
  check: <path d="M5 12.5l4.5 4.5L19 7" />,
  lapiz: <><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z" /></>,
  chat: <path d="M4 5h16v11H9l-5 4z" />,
  campana: <><path d="M6 9a6 6 0 0112 0c0 6 2.500 7 2.500 7h-17S6 15 6 9z" /><path d="M10 20a2.200 2.200 0 004 0" /></>,
  silencio: <><path d="M8.700 4a6 6 0 019.300 5c0 2.300.400 3.900.900 5" /><path d="M6.300 7A6 6 0 006 9c0 6-2.500 7-2.500 7H16" /><path d="M10 20a2.200 2.200 0 004 0" /><path d="M3 3l18 18" /></>,
  curso: <><path d="M5 4h11a3 3 0 013 3v13H8a3 3 0 01-3-3z" /><path d="M5 17a3 3 0 013-3h11" /></>
}
const ico = (d, t = 18) => <svg width={t} height={t} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>
const CAMPANA = <><path d="M6 9a6 6 0 0112 0c0 6 2.500 7 2.500 7h-17S6 15 6 9z" /><path d="M10 20a2.200 2.200 0 004 0" /></>
const X = <path d="M6 6l12 12M18 6L6 18" />

function Fila({ n, onAbrir }) {
  const t = textoNota(n)
  return (
    <li>
      <button type="button" className={'ntf-fila ' + t.tono + (n.leida ? '' : ' nueva')} onClick={() => onAbrir(n)}>
        <span className="ntf-ic" aria-hidden="true">{ico(DIBUJOS[t.icono])}</span>
        <span className="ntf-tx">
          <b>{t.titulo}</b>
          {n.texto && <span className="ntf-cita">{n.texto}</span>}
          <small>{n.curso || n.proyecto_id} · {hace(n.creada_en)}</small>
        </span>
        {!n.leida && <i className="ntf-punto" title="Sin leer"><span className="asd-sr">Sin leer</span></i>}
      </button>
    </li>
  )
}

// Campana de la cabecera con el panel de notificaciones.
export function Campana({ onAbrir }) {
  const { lista, sinLeer } = useNotificaciones()
  const [abierta, setAbierta] = useState(false)
  const boton = useRef(null), panel = useRef(null)
  const cerrar = (foco) => { setAbierta(false); if (foco && boton.current) boton.current.focus() }
  useEffect(() => {
    if (!abierta) return undefined
    const fuera = (e) => { if (!panel.current?.contains(e.target) && !boton.current?.contains(e.target)) cerrar(false) }
    const tecla = (e) => { if (e.key === 'Escape') cerrar(true) }
    document.addEventListener('mousedown', fuera); document.addEventListener('keydown', tecla)
    panel.current?.focus()
    return () => { document.removeEventListener('mousedown', fuera); document.removeEventListener('keydown', tecla) }
  }, [abierta])
  const grupos = [['Nuevas', lista.filter((n) => !n.leida)], ['Anteriores', lista.filter((n) => n.leida)]].filter(([, l]) => l.length)
  return (
    <>
      <button type="button" ref={boton} className={'ntf-camp' + (abierta ? ' on' : '')} aria-haspopup="dialog" aria-expanded={abierta} aria-label={sinLeer ? 'Notificaciones: ' + sinLeer + ' sin leer' : 'Notificaciones'} title="Notificaciones" onClick={() => setAbierta(!abierta)}>
        {ico(CAMPANA, 21)}
        {sinLeer > 0 && <span className="ntf-n" key={sinLeer} aria-hidden="true">{sinLeer > 99 ? '99+' : sinLeer}</span>}
      </button>
      {abierta && createPortal(
        <section className="ntf-panel" ref={panel} role="dialog" aria-label="Notificaciones" tabIndex={-1}>
          <header><h2>Notificaciones</h2>{sinLeer > 0 && <button type="button" onClick={() => leer()}>Marcar todas como leídas</button>}</header>
          {lista.length === 0 && <div className="ntf-vacio"><span aria-hidden="true">{ico(CAMPANA, 30)}</span><b>Está al día</b><p>Aquí le avisaremos cuando le envíen una unidad, le pidan un cambio o le escriban.</p></div>}
          {grupos.length > 0 && <div className="ntf-cuerpo">{grupos.map(([g, l]) => <div key={g}><h3>{g}</h3><ul>{l.map((n) => <Fila key={n.id} n={n} onAbrir={(x) => { cerrar(false); onAbrir(x) }} />)}</ul></div>)}</div>}
        </section>, document.body)}
    </>
  )
}

// Avisos de la esquina inferior derecha: se van solos al terminar la barra, que se detiene con el cursor o el foco encima.
export function Avisos({ onAbrir }) {
  const avisos = useAvisos()
  return createPortal(
    <div className="ntf-avisos" role="region" aria-label="Avisos" aria-live="polite">
      {avisos.map((a) => {
        const t = a.nota ? textoNota(a.nota) : { icono: 'check', ...a }
        const cuerpo = (
          <>
            <span className="ntf-ic" aria-hidden="true">{ico(DIBUJOS[t.icono])}</span>
            <span className="ntf-tx">
              <b>{t.titulo}</b>
              {(a.nota ? a.nota.texto : a.texto) && <span className="ntf-cita">{a.nota ? a.nota.texto : a.texto}</span>}
              {a.nota && <small>{a.nota.curso || a.nota.proyecto_id} · {hace(a.nota.creada_en)}</small>}
            </span>
          </>
        )
        return (
          <div key={a.id} className={'ntf-aviso ' + (t.tono || 'verde')}>
            {a.nota ? <button type="button" className="ntf-abrir" onClick={() => { quitarAviso(a.id); onAbrir(a.nota) }}>{cuerpo}<span className="ntf-ver">Ver</span></button> : <div className="ntf-abrir">{cuerpo}</div>}
            <button type="button" className="ntf-x" aria-label="Quitar este aviso" onClick={() => quitarAviso(a.id)}>{ico(X, 14)}</button>
            <span className="ntf-barra" aria-hidden="true"><i style={{ animationDuration: a.nota ? '9s' : '5s' }} onAnimationEnd={() => quitarAviso(a.id)} /></span>
          </div>
        )
      })}
    </div>, document.body)
}
