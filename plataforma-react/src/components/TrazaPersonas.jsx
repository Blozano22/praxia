import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { haceCuanto, movimientos, participantes, salida } from '../lib/trazabilidad.js'
import { useFocoDialogo } from '../lib/foco.js'
import { Avatar, Caras, Ico } from './traza-comun.jsx'
import './confirmar.css'

// «Quién participa»: cuatro cajas que miden siempre lo mismo. Muestran dos personas; si hay más, o si alguien ya no está asignado, todas se ven en una ventana.
const VISIBLES = 2
const cuantas = (n) => (n === 1 ? '1 persona' : (n || 'Ninguna') + ' persona' + (n ? 's' : ''))
const Fuera = () => <span className="tz-chip fuera">Cuenta eliminada</span>

function Persona({ p, sub }) {
  return <li><Avatar nombre={p.nombre} t={38} /><span className="tz-dos"><b title={p.correo || undefined}>{p.nombre}</b>{sub.map((x) => <small key={x}>{x}</small>)}{p.eliminado && <Fuera />}</span></li>
}

function Ventana({ caja, mov, onMovimientos, onCerrar }) {
  const ref = useRef(null)
  useFocoDialogo(ref)
  useEffect(() => {
    const tecla = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onCerrar() } }
    document.addEventListener('keydown', tecla, true)
    return () => document.removeEventListener('keydown', tecla, true)
  }, [onCerrar])
  const fila = (p, sub, fuera) => {
    const m = mov.get(p.id)
    return (
      <li key={p.id} className={fuera ? 'fuera' : ''}>
        <Avatar nombre={p.nombre} t={42} />
        <span className="tz-dos"><b>{p.nombre}{p.eliminado && <Fuera />}</b>{sub.length > 0 && <small>{sub.join(' · ')}</small>}{m && <small>Último movimiento: {haceCuanto(m.ultimo)}</small>}</span>
        {m ? <button type="button" className="tz-p-mov" aria-label={'Ver ' + (m.n === 1 ? 'el movimiento' : 'los ' + m.n + ' movimientos') + ' de ' + p.nombre} onClick={() => onMovimientos(m.nombre)}>{m.n === 1 ? '1 movimiento' : m.n + ' movimientos'}<Ico n="flecha" t={14} g={2.4} /></button> : <span className="tz-p-nada">Sin movimientos</span>}
      </li>
    )
  }
  return createPortal(
    <div className="cf-fondo" onMouseDown={(e) => { if (e.target === e.currentTarget) onCerrar() }}>
      <div className="tz tz-personas" ref={ref} role="dialog" aria-modal="true" aria-labelledby="tz-p-titulo">
        <header className="tz-p-cab">
          <span className="tz-p-ico"><Ico n={caja.icono} t={22} g={1.9} /></span>
          <div><h2 id="tz-p-titulo">{caja.titulo}</h2><p>{cuantas(caja.gente.length) + (caja.clave === 'calidad' ? '' : caja.gente.length === 1 ? ' asignada' : ' asignadas') + (caja.otros.length ? ' y ' + caja.otros.length + (caja.otros.length === 1 ? ' que ya no lo está' : ' que ya no lo están') : '')}</p></div>
          <button type="button" className="tz-p-cerrar" aria-label="Cerrar" onClick={onCerrar}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg></button>
        </header>
        <div className="tz-p-cuerpo">
          {caja.gente.length > 0 && <ul>{caja.gente.map((p) => fila(p, caja.sub(p)))}</ul>}
          {caja.otros.length > 0 && <><h3>También participaron</h3><p>Ya no están asignados a este curso, pero lo que hicieron se conserva.</p><ul>{caja.otros.map((p) => fila(p, salida(p), true))}</ul></>}
        </div>
      </div>
    </div>,
    document.body
  )
}

export default function TrazaPersonas({ d, onMovimientos }) {
  const [abierta, setAbierta] = useState('')
  const mov = useMemo(() => movimientos(d.historial), [d]), cajas = participantes(d, mov)
  const caja = cajas.find((c) => c.clave === abierta)
  return (
    <section className="tz-gente" aria-label="Quién participa">
      {cajas.map((c) => {
        const total = c.gente.length + c.otros.length, resto = [...c.gente.slice(VISIBLES), ...c.otros]
        return (
          <div key={c.clave}>
            <h3><Ico n={c.icono} t={16} />{c.titulo}{c.gente.length > 1 && <span className="n" aria-label={cuantas(c.gente.length)}>{c.gente.length}</span>}</h3>
            <ul>
              {c.gente.slice(0, VISIBLES).map((p) => <Persona key={p.id} p={p} sub={c.sub(p)} />)}
              {!c.gente.length && <li className="falta"><span className="tz-av-falta" aria-hidden="true"><Ico n="persona" t={17} /></span><span className="tz-dos"><b>Sin asignar</b><small>{c.falta}</small></span></li>}
            </ul>
            {resto.length > 0 && <button type="button" className="tz-gente-ver" aria-haspopup="dialog" aria-label={'Ver las ' + cuantas(total) + ' de ' + c.titulo} onClick={() => setAbierta(c.clave)}><Caras personas={resto} t={28} />Ver todas<Ico n="flecha" t={15} g={2.4} /></button>}
          </div>
        )
      })}
      {caja && <Ventana caja={caja} mov={mov} onCerrar={() => setAbierta('')} onMovimientos={(nombre) => { setAbierta(''); onMovimientos(nombre) }} />}
    </section>
  )
}
