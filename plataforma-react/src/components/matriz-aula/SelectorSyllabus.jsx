import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { IcoBuscar, IcoChevron, IcoPersona } from './iconos.jsx'
import { norm, txt } from './util.js'

const etiqueta = (s) => txt(s.nombre) + (s.programa ? ' · ' + txt(s.programa) : '')
const plural = (n, a, b) => n + ' ' + (n === 1 ? a : b)

// Combobox con buscador (nombre, programa, responsable), agrupado por programa. Teclado: ↑ ↓ Inicio Fin Enter Escape.
export default function SelectorSyllabus({ items, valor, onElegir, cargando, error, onReintentar, deshabilitado, todos, respaldo }) {
  const uid = useId()
  const [abierto, setAbierto] = useState(false)
  const [q, setQ] = useState('')
  const [act, setAct] = useState(0)
  const caja = useRef(null)
  const sel = items.find((s) => s.clave === valor)

  const grupos = useMemo(() => {
    const t = norm(q).trim()
    const m = new Map()
    items.filter((s) => !t || norm([s.nombre, s.programa, s.responsable].join(' ')).includes(t)).forEach((s) => {
      const g = txt(s.programa) || 'Sin programa'
      if (!m.has(g)) m.set(g, [])
      m.get(g).push(s)
    })
    return [...m].sort((a, b) => a[0].localeCompare(b[0], 'es'))
  }, [items, q])
  const planos = useMemo(() => grupos.flatMap(([, l]) => l), [grupos])
  const idOp = (i) => uid + '-op-' + i

  useEffect(() => { if (abierto) document.getElementById(idOp(act))?.scrollIntoView({ block: 'nearest' }) }, [act, abierto]) // eslint-disable-line react-hooks/exhaustive-deps

  const abrir = () => {
    if (abierto || deshabilitado || !items.length) return
    setQ(''); setAbierto(true); setAct(Math.max(0, items.findIndex((s) => s.clave === valor)))
  }
  const cerrar = () => { setAbierto(false); setQ('') }
  const elegir = (s) => { if (s) onElegir(s.clave); cerrar() }
  const teclas = (e) => {
    if (e.key === 'Escape') { if (abierto) { e.preventDefault(); cerrar() } return }
    if (!abierto) { if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter') { e.preventDefault(); abrir() } return }
    const n = planos.length
    if (e.key === 'ArrowDown') { e.preventDefault(); setAct((a) => (n ? (a + 1) % n : 0)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setAct((a) => (n ? (a + n - 1) % n : 0)) }
    else if (e.key === 'Home') { e.preventDefault(); setAct(0) }
    else if (e.key === 'End') { e.preventDefault(); setAct(Math.max(0, n - 1)) }
    else if (e.key === 'Enter') { e.preventDefault(); elegir(planos[act]) }
    else if (e.key === 'Tab') cerrar()
  }

  const ph = cargando ? 'Cargando syllabus…' : items.length ? 'Buscar syllabus por nombre, programa o responsable' : 'No hay syllabus todavía'
  let k = -1
  return (
    <div className="ma-sel" ref={caja} onBlur={(e) => { if (!caja.current?.contains(e.relatedTarget)) cerrar() }}>
      <label className="ma-sel-l" htmlFor={uid + '-in'}>Syllabus</label>
      <div className="ma-sel-c">
        <IcoBuscar />
        <input
          id={uid + '-in'} type="text" role="combobox" autoComplete="off" spellCheck={false}
          aria-expanded={abierto} aria-controls={uid + '-lb'} aria-autocomplete="list" aria-haspopup="listbox"
          aria-activedescendant={abierto && planos.length ? idOp(act) : undefined}
          disabled={deshabilitado || cargando || !items.length}
          value={abierto ? q : sel ? etiqueta(sel) : ''} placeholder={ph}
          onFocus={abrir} onClick={abrir} onKeyDown={teclas}
          onChange={(e) => { setQ(e.target.value); setAct(0); if (!abierto) setAbierto(true) }}
        />
        {cargando ? <span className="bib-spin bib-spin-s" aria-hidden="true" /> : <span className={'ma-sel-chev' + (abierto ? ' on' : '')} aria-hidden="true"><IcoChevron /></span>}
        {abierto && (
          <ul id={uid + '-lb'} role="listbox" aria-label="Syllabus disponibles" className="ma-lb">
            {planos.length === 0 && <li role="presentation" className="ma-lb-vacio">Sin coincidencias para «{q}».</li>}
            {grupos.map(([g, lista], gi) => (
              <li key={g} role="presentation">
                <ul role="group" aria-labelledby={uid + '-g' + gi}>
                  <li role="presentation" id={uid + '-g' + gi} className="ma-lb-g">{g}</li>
                  {lista.map((s) => {
                    k += 1
                    const i = k
                    return (
                      <li key={s.clave} id={idOp(i)} role="option" aria-selected={s.clave === valor} className={'ma-op' + (i === act ? ' act' : '') + (s.clave === valor ? ' sel' : '')}
                        onMouseDown={(e) => e.preventDefault()} onClick={() => elegir(s)} onMouseMove={() => setAct(i)}>
                        <span className="ma-op-t">{txt(s.nombre)}</span>
                        <span className="ma-op-s">{s.responsable ? <><IcoPersona />{txt(s.responsable)}</> : (txt(s.programa) || 'Sin programa')}</span>
                        <span className="ma-op-b">{(Number(s.guiones) ? plural(Number(s.guiones), 'guion', 'guiones') : 'sin guiones')}{s.unidades != null ? ' · ' + plural(Number(s.unidades) || 0, 'unidad', 'unidades') : ''}</span>
                      </li>
                    )
                  })}
                </ul>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="ma-sel-pie" aria-live="polite">
        {error ? (
          <span className="ma-sel-err">{error}{onReintentar && <button type="button" className="ma-link" onClick={onReintentar}>Reintentar</button>}</span>
        ) : cargando ? <span>Buscando syllabus…</span> : items.length ? (
          <span>{plural(items.length, 'syllabus', 'syllabus')}{respaldo ? ' (solo los propios)' : ''}{todos === false ? ' · Solo ves tus syllabus' : ''}</span>
        ) : <span>No hay syllabus todavía.</span>}
      </div>
    </div>
  )
}
