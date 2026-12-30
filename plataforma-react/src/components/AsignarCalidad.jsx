import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../lib/api.js'
import { useSinGuardar } from '../lib/sin-guardar.js'
import { avisar } from '../lib/notificaciones.js'
import { PanelDisenadores, colorAv, iniciales } from './AsignacionDiseno.jsx'

// Reparto de los cursos entre los auditores de calidad, con el mismo selector de «Asignación a diseño». Todos ven la lista completa, pero solo abre y revisa un curso quien lo tiene asignado (lo exige también el servidor).
const TEXTOS = { buscar: 'Buscar auditor de calidad', lista: 'Auditores de calidad' }
export const FILTROS_CALIDAD = [['todos', 'Todos', 'cal-t-todos'], ['mios', 'Asignados a mí', 'asd-t-asignados'], ['sin', 'Sin asignar', 'asd-t-sin'], ['otros', 'De otros auditores', 'asd-t-revision']]
const X = <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
const clave = (f) => f.propietario_id + '/' + f.proyecto_id
const NADA = { agregar: [], quitar: [] }

// gente: null mientras carga o si aún no está activo (falta la migración 071): entonces la pantalla queda como antes.
// Al entrar abre en «Asignados a mí» si la persona tiene alguno; si no, en «Sin asignar» (y si tampoco hay, en «Todos»). No salta de pestaña mientras trabaja en la lista, salvo que se acaben los que estaban sin asignar;
// al volver de un curso (dentro) se vuelve a decidir, salvo que haya elegido una pestaña.
export function useCalidad(activo, filas, recargar, dentro) {
  const [d, setD] = useState(null)
  const [fallo, setFallo] = useState(false)
  const [elegido, setFiltro] = useState(null)
  const [inicial, setInicial] = useState(null)
  const [cambios, setCambios] = useState({}) // curso → { agregar, quitar } sin guardar
  const [ocupado, setOcupado] = useState('')
  const [error, setError] = useState('')
  const cargarGente = useCallback(async () => { try { setD(await api('GET', '/auditoria-unidades/general/auditores')) } catch { setFallo(true) /* sin activar: no se muestra el reparto */ } }, [])
  useEffect(() => { if (activo) cargarGente() }, [activo, cargarGente])
  useSinGuardar((filas || []).some((f) => cambios[clave(f)]), 'Hay auditores elegidos que no se han guardado.')
  const yo = d && d.yo
  useEffect(() => {
    if (dentro) setInicial(null)
    else if (d && filas && (!inicial || (inicial === 'sin' && !filas.some((f) => !(f.auditores || []).length)))) setInicial(filas.some((f) => (f.auditores || []).some((x) => x.id === d.yo)) ? 'mios' : filas.some((f) => !(f.auditores || []).length) ? 'sin' : 'todos')
  }, [d, filas, dentro, inicial])
  const filtro = elegido || inicial || 'todos'
  const pasa = (f, cual = filtro) => {
    if (!d) return true
    const l = f.auditores || [], mio = l.some((x) => x.id === yo)
    return cual === 'todos' || (cual === 'mios' && mio) || (cual === 'sin' && !l.length) || (cual === 'otros' && l.length > 0 && !mio)
  }
  const cambiar = (f, c) => setCambios((m) => { const n = { ...m }; if (c && c.agregar.length + c.quitar.length) n[clave(f)] = c; else delete n[clave(f)]; return n })
  const guardar = async (f, c) => {
    setOcupado(clave(f)); setError('')
    try {
      await api('POST', '/auditoria-unidades/general/asignar', { propietarioId: f.propietario_id, proyectoId: f.proyecto_id, ...c })
      cambiar(f, null)
      if (c.agregar.includes(yo)) avisar({ tono: 'verde', titulo: (f.curso || f.proyecto_id) + ': asignado a usted', texto: 'Ya puede abrirlo y revisarlo. Queda en «Asignados a mí».' })
      await Promise.all([recargar(), cargarGente()])
    } catch (e) { setError((f.curso || f.proyecto_id) + ': ' + (e.message || 'No se pudo asignar.')) }
    setOcupado('')
  }
  const mio = (f) => !d || (f.auditores || []).some((x) => x.id === yo) // sin reparto activo, todos se abren
  return { mio, listo: !activo || (d ? Boolean(elegido || inicial) : fallo), gente: d && d.auditores, yo, filtro, setFiltro, pasa, cambios, cambiar, guardar, ocupado, error }
}

// Va en el lugar de «Abrir» mientras el curso no sea suyo.
export function Asignarmelo({ f, nombre, reparto, pendiente }) {
  const k = clave(f), eligiendo = Boolean(reparto.cambios[k])
  return <button type="button" className={'btn sm' + (pendiente ? '' : ' sec')} disabled={!!reparto.ocupado || eligiendo} title={eligiendo ? 'Primero guarde o descarte los auditores que eligió' : 'Para abrirlo y revisarlo primero debe asignárselo'} aria-label={'Asignarme ' + nombre} onClick={() => reparto.guardar(f, { agregar: [reparto.yo], quitar: [] })}>{reparto.ocupado === k ? 'Guardando…' : 'Asignármelo'}</button>
}

export default function AsignarCalidad({ f, nombre, reparto }) {
  const { gente, yo, cambios, cambiar, guardar, ocupado } = reparto
  const [abierto, setAbierto] = useState(false)
  const boton = useRef(null)
  const k = clave(f), actuales = f.auditores || [], ya = actuales.map((x) => x.id), c = cambios[k] || NADA, hay = Boolean(cambios[k])
  const ids = [...ya.filter((id) => !c.quitar.includes(id)), ...c.agregar.filter((id) => !ya.includes(id))]
  const opciones = [...[...gente].sort((a, b) => a.carga - b.carga || a.nombre.localeCompare(b.nombre, 'es')), ...actuales.filter((x) => !gente.some((y) => y.id === x.id)).map((x) => ({ ...x, inactivo: true }))]
  const alternar = (id) => {
    const sin = (l) => l.filter((x) => x !== id)
    const [agregar, quitar] = [sin(c.agregar), sin(c.quitar)]
    if (ids.includes(id)) { if (ya.includes(id)) quitar.push(id) } else if (!ya.includes(id)) agregar.push(id)
    cambiar(f, { agregar, quitar })
  }
  const texto = ids.length === 0 ? 'Dejar sin asignar' : ya.length ? 'Guardar' : 'Asignar', idPanel = 'cal-pop-' + k.replace(/[^\w-]/g, '-')
  return (
    <div className="cal-reparto">
      <span className="cal-lbl">A cargo de</span>
      <div className="asd-chips">
        {ids.length === 0 && <span className="cal-sin">Sin asignar</span>}
        {ids.map((id) => {
          const x = opciones.find((y) => y.id === id) || { nombre: id }, quien = x.nombre + (id === yo ? ' (usted)' : x.inactivo ? ' (inactivo)' : '')
          return (
            <span className={'asd-chip' + (ya.includes(id) ? '' : ' nuevo')} key={id}>
              <span className="asd-av" style={colorAv(x.nombre)} aria-hidden="true">{iniciales(x.nombre)}</span>
              <span className="asd-chip-nom" title={quien}>{quien}</span>
              <button type="button" className="asd-x" aria-label={'Quitar a ' + x.nombre + ' de ' + nombre} disabled={!!ocupado} onClick={() => alternar(id)}>{X}</button>
            </span>
          )
        })}
        <button type="button" className="btn sm sec asd-agregar" ref={boton} aria-haspopup="dialog" aria-expanded={abierto} aria-controls={idPanel} onClick={() => setAbierto(!abierto)}>{ids.length ? '+ Agregar' : 'Elegir auditores'}</button>
      </div>
      <div className="asd-botones">
        {hay && <button type="button" className="btn sm" disabled={!!ocupado} onClick={() => guardar(f, c)}>{ocupado === k ? 'Guardando…' : texto}</button>}
        {hay && <button type="button" className="btn sm sec" disabled={!!ocupado} onClick={() => cambiar(f, null)}>Descartar</button>}
      </div>
      {hay && <small className="asd-falta">Sin guardar: falta pulsar «{texto}».</small>}
      {abierto && <PanelDisenadores id={idPanel} ancla={boton.current} titulo={'Auditores de calidad de ' + nombre} textos={TEXTOS} opciones={opciones} ids={ids} ocupado={ocupado} onToggle={alternar}
        onCerrar={(foco) => { setAbierto(false); if (foco) boton.current?.focus() }} guardar={hay ? { texto, onGuardar: () => guardar(f, c) } : null} />}
    </div>
  )
}
