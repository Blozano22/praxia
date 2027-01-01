import { useEffect, useRef, useState } from 'react'
import { bajarArchivo } from '../lib/descarga-unida.js'
import { Ico } from './traza-comun.jsx'
import './exportar-seguimiento.css'

const FORMATOS = [
  { k: 'excel', icono: 'tabla', nombre: 'Excel', para: 'Para filtrar y ordenar' },
  { k: 'pdf', icono: 'doc', nombre: 'PDF', para: 'Para enviar o imprimir' }
]

// «Exportar» de Seguimiento (la lista y cada curso): se elige Excel o PDF y se descarga. Menú con teclado (flechas, Inicio/Fin, Esc, Tab) y cierre al tocar fuera.
// que: lo que va en el archivo. generar(formato) → { blob, nombre }. falta: por qué no se puede exportar ahora.
export default function ExportarSeguimiento({ que, generar, falta = '', aviso }) {
  const [abierto, setAbierto] = useState(false)
  const [ocupado, setOcupado] = useState(false)
  const raiz = useRef(null), boton = useRef(null), menu = useRef(null)
  const opciones = () => (menu.current ? [...menu.current.querySelectorAll('[role="menuitem"]')] : [])
  const enfocar = (i) => { const l = opciones(); if (l.length) l[(i + l.length) % l.length].focus() }
  useEffect(() => {
    if (!abierto) return undefined
    enfocar(0)
    const fuera = (e) => { if (raiz.current && !raiz.current.contains(e.target)) setAbierto(false) }
    document.addEventListener('pointerdown', fuera)
    return () => document.removeEventListener('pointerdown', fuera)
  }, [abierto])
  const cerrar = () => { setAbierto(false); if (boton.current) boton.current.focus() }
  const teclas = (e) => {
    const i = opciones().indexOf(document.activeElement), va = { ArrowDown: i + 1, ArrowUp: i <= 0 ? -1 : i - 1, Home: 0, End: -1 }[e.key]
    if (!abierto) { if (e.key === 'ArrowDown' && !ocupado && !falta) { e.preventDefault(); setAbierto(true) } return }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cerrar() }
    else if (e.key === 'Tab') setAbierto(false)
    else if (va !== undefined) { e.preventDefault(); enfocar(va) }
  }
  const exportar = async (f) => {
    cerrar(); setOcupado(true)
    try {
      const { blob, nombre } = await generar(f.k)
      bajarArchivo(blob, nombre)
      aviso('Seguimiento descargado en ' + f.nombre)
    } catch (e) { aviso('No se pudo exportar. ' + (e.message || 'Intente de nuevo.'), { error: true }) }
    setOcupado(false)
  }
  return (
    <div className="tz-exp" ref={raiz} onKeyDown={teclas}>
      <button ref={boton} type="button" className="btn sec tz-abrir tz-exp-btn" aria-haspopup="menu" aria-expanded={abierto} aria-busy={ocupado} aria-disabled={ocupado} disabled={Boolean(falta)} title={falta || undefined} onClick={() => { if (!ocupado) setAbierto(!abierto) }}>
        {ocupado ? <><span className="tz-exp-gira" aria-hidden="true" />Preparando…</> : <><Ico n="bajar" t={17} />Exportar<span className="tz-exp-mas" aria-hidden="true"><Ico n="abajo" t={15} g={2.4} /></span></>}
      </button>
      {abierto && (
        <div className="tz-exp-panel">
          <p className="tz-exp-que">{que}</p>
          <div role="menu" aria-label={'Exportar. ' + que} ref={menu}>
            {FORMATOS.map((f) => (
              <button key={f.k} type="button" role="menuitem" tabIndex={-1} className={'tz-exp-op ' + f.k} onClick={() => exportar(f)}>
                <span className="tz-exp-ico"><Ico n={f.icono} t={20} g={1.9} /></span>
                <span className="tz-dos"><b>{f.nombre}</b><small>{f.para}</small></span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
