import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { api } from '../lib/api.js'
import Titulo from './Titulo.jsx'
import './asignacion-diseno.css'

// «Asignación a diseño» (coordinación): cursos que los docentes enviaron a diseño; se asignan a uno o varios diseñadores (chips + panel de búsqueda), a mano o con «Asignación rápida» (el de menor carga).
const ESTADOS = { en_diseno: ['warn', 'Sin asignar'], asignado: ['ok', 'Asignado'], en_revision_docente: ['info', 'En revisión del docente'] }
const FILTROS = [['todos', 'Todos'], ['sin', 'Sin asignar'], ['asignados', 'Asignados'], ['revision', 'En revisión']]
const coincide = (f, filtro) => filtro === 'todos' || (filtro === 'sin' && f.estado === 'en_diseno') || (filtro === 'asignados' && f.estado === 'asignado') || (filtro === 'revision' && f.estado === 'en_revision_docente')
const fecha = (t) => { try { return new Date(t).toLocaleDateString() } catch { return '' } }
const mismos = (a, b) => a.length === b.length && a.every((x) => b.includes(x))
const DRIVE_TXT = { sin_configurar: 'Compartir a mano' }
const RAYO = <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M13 2 4 14h7l-1 8 9-12h-7z" /></svg>

const iniciales = (n) => String(n || '?').trim().split(/\s+/).slice(0, 2).map((p) => p[0]).join('').toUpperCase()
const norm = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
const cursosTxt = (n) => n + ' ' + (n === 1 ? 'curso' : 'cursos')
const driveTxt = (d) => DRIVE_TXT[d.drive_compartido] || 'Drive: ' + d.drive_compartido
const MAX_CHIPS = 4

// Panel flotante (en el body, para que no lo recorte la tarjeta) anclado al botón; se reubica si no cabe abajo o a la derecha.
function PanelDisenadores({ id, ancla, titulo, opciones, ids, ocupado, onToggle, onCerrar }) {
  const panel = useRef(null)
  const [q, setQ] = useState('')
  const [pos, setPos] = useState({ top: -9999, left: 0, width: 340 })
  const menor = useMemo(() => Math.min(...opciones.filter((o) => !o.inactivo).map((o) => o.carga ?? 0)), [opciones])
  // «Menor carga» solo orienta si pocos comparten el mínimo; si casi todos están en 0, marcarlos a todos no ayuda a elegir.
  const nMenor = useMemo(() => opciones.filter((o) => !o.inactivo && (o.carga ?? 0) === menor).length, [opciones, menor])
  const lista = useMemo(() => {
    const n = norm(q)
    return opciones.filter((o) => !n || norm(o.nombre).includes(n) || norm(o.correo).includes(n))
  }, [opciones, q])

  useLayoutEffect(() => {
    const colocar = () => {
      if (!ancla || !panel.current) return
      const r = ancla.getBoundingClientRect()
      const vw = window.innerWidth, vh = window.innerHeight
      const width = Math.min(340, vw - 16)
      const left = Math.max(8, Math.min(r.left, vw - width - 8))
      const h = panel.current.offsetHeight
      const abajo = vh - r.bottom - 12, arriba = r.top - 12
      const subir = h > abajo && arriba > abajo
      setPos({ left, width, top: subir ? Math.max(8, r.top - 6 - h) : r.bottom + 6 })
    }
    colocar()
    window.addEventListener('resize', colocar)
    window.addEventListener('scroll', colocar, true)
    return () => { window.removeEventListener('resize', colocar); window.removeEventListener('scroll', colocar, true) }
  }, [ancla, lista.length])

  useEffect(() => {
    panel.current?.querySelector('input[type="search"]')?.focus()
    const fuera = (e) => { if (!panel.current?.contains(e.target) && !ancla?.contains(e.target)) onCerrar(false) }
    const tecla = (e) => { if (e.key === 'Escape') { e.preventDefault(); onCerrar(true) } }
    document.addEventListener('mousedown', fuera)
    document.addEventListener('keydown', tecla)
    return () => { document.removeEventListener('mousedown', fuera); document.removeEventListener('keydown', tecla) }
  }, [])

  const flechas = (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    const els = [...panel.current.querySelectorAll('input[type="search"], .asd-op input:not(:disabled)')]
    const i = els.indexOf(document.activeElement)
    if (i < 0) return
    e.preventDefault()
    els[Math.max(0, Math.min(els.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))].focus()
  }

  return createPortal(
    <div className="asd-pop" id={id} ref={panel} role="dialog" aria-label={titulo} style={{ top: pos.top, left: pos.left, width: pos.width }} onKeyDown={flechas}>
      <input type="search" className="asd-pop-q" placeholder="Buscar por nombre o correo" aria-label="Buscar diseñador" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="asd-pop-lista" role="group" aria-label="Diseñadores disponibles">
        {lista.length === 0 && <p className="asd-pop-vacio">Nadie coincide con la búsqueda.</p>}
        {lista.map((o) => (
          <label key={o.id} className={'asd-op' + (ids.includes(o.id) ? ' on' : '')}>
            <input type="checkbox" checked={ids.includes(o.id)} disabled={!!ocupado} onChange={() => onToggle(o.id)} />
            <span className="asd-av" aria-hidden="true">{iniciales(o.nombre)}</span>
            <span className="asd-op-txt"><b>{o.nombre}</b><small>{o.inactivo ? '(inactivo)' : cursosTxt(o.carga ?? 0)}</small></span>
            {!o.inactivo && nMenor <= 3 && (o.carga ?? 0) === menor && <span className="asd-menor">Menor carga</span>}
          </label>
        ))}
      </div>
      <div className="asd-pop-pie"><span>{ids.length} {ids.length === 1 ? 'seleccionado' : 'seleccionados'}</span><button type="button" className="btn sm" onClick={() => onCerrar(true)}>Listo</button></div>
    </div>, document.body)
}

export default function AsignacionDiseno() {
  const [filas, setFilas] = useState(null)
  const [disenadores, setDisenadores] = useState([])
  const [filtro, setFiltro] = useState('sin')
  const [elegido, setElegido] = useState({}) // clave del curso → ids marcados (sin clave: los actuales)
  const [ocupado, setOcupado] = useState('')
  const [error, setError] = useState('')
  const [avisos, setAvisos] = useState([]) // resultados de Drive por revisar: { clave, curso, nombre, drive, carpeta }
  const [abierto, setAbierto] = useState(null) // clave del curso con el panel de diseñadores abierto
  const botones = useRef({})
  const [quitar, setQuitar] = useState([]) // accesos de Drive que hay que quitar a mano: { clave, curso, personas }

  const cargar = () => Promise.all([api('GET', '/diseno/bandeja'), api('GET', '/diseno/disenadores')])
    .then(([b, d]) => { setFilas(b); setDisenadores(d) })
    .catch((e) => setError(e.message || 'No se pudo cargar la bandeja.'))
  useEffect(() => { cargar() }, [])

  const clave = (f) => f.propietario_id + '/' + f.proyecto_id
  const actuales = (f) => (f.disenadores || []).map((d) => d.id)
  const marcados = (f) => elegido[clave(f)] || actuales(f)
  const alternar = (f, id) => {
    const base = marcados(f)
    setElegido({ ...elegido, [clave(f)]: base.includes(id) ? base.filter((x) => x !== id) : [...base, id] })
  }
  const cerrarPanel = (devolverFoco) => { const k = abierto; setAbierto(null); if (devolverFoco && k) botones.current[k]?.focus() }
  const descartar = (f) => setElegido((e) => { const n = { ...e }; delete n[clave(f)]; return n })
  const visibles = useMemo(() => (filas || []).filter((f) => coincide(f, filtro)), [filas, filtro])
  const sinAsignar = (filas || []).filter((f) => f.estado === 'en_diseno' && (f.disenadores || []).length === 0).length

  const registrarAviso = (f, r) => {
    const lista = r.disenadores || (r.disenador ? [{ ...r.disenador, drive_compartido: r.drive_compartido }] : [])
    const nuevos = lista.filter((d) => d.drive_compartido && d.drive_compartido !== 'ok')
      .map((d) => ({ clave: clave(f) + '/' + d.id, curso: f.curso || f.proyecto_id, nombre: d.nombre, drive: d.drive_compartido, carpeta: r.carpeta || f.carpeta }))
    setAvisos((a) => [...a.filter((x) => !x.clave.startsWith(clave(f) + '/')), ...nuevos])
    const q = r.drive_quitar_a_mano || []
    setQuitar((x) => [...x.filter((y) => y.clave !== clave(f)), ...(q.length ? [{ clave: clave(f), curso: f.curso || f.proyecto_id, personas: q }] : [])])
  }
  const asignar = async (f, rapido) => {
    const ids = marcados(f)
    if (!rapido && ids.length === 0) return
    setOcupado(clave(f) + (rapido ? '/r' : '')); setError('')
    try {
      const r = rapido ? await api('POST', '/diseno/asignar-rapido', { propietarioId: f.propietario_id, proyectoId: f.proyecto_id })
        : await api('POST', '/diseno/asignar', { propietarioId: f.propietario_id, proyectoId: f.proyecto_id, disenadorIds: ids })
      registrarAviso(f, r)
      setElegido((e) => { const n = { ...e }; delete n[clave(f)]; return n })
      await cargar()
    } catch (e) { setError(e.message || 'No se pudo asignar.') }
    setOcupado('')
  }
  const todos = async () => {
    setOcupado('todos'); setError('')
    try {
      const r = await api('POST', '/diseno/asignar-rapido-todos', {})
      setAvisos((a) => [...a, ...r.hechos.filter((h) => h.drive_compartido !== 'ok').map((h) => ({ clave: 'h/' + h.proyecto_id, curso: h.proyecto_id, drive: h.drive_compartido, carpeta: h.carpeta }))])
      if (r.fallos.length) setError(r.fallos.length + ' no se pudieron asignar: ' + r.fallos[0].error)
      await cargar()
    } catch (e) { setError(e.message || 'No se pudo asignar.') }
    setOcupado('')
  }

  return (
    <div className="wrapx fade">
      <Titulo icono="inicio">
        <h1>Asignación a diseño</h1>
        <p className="lead">Cursos enviados a diseño por los docentes. Asigne cada uno a uno o varios diseñadores.</p>
      </Titulo>
      {error && <div className="msg err" role="alert">{error}</div>}
      {quitar.map((q) => (
        <div className="db2-aviso asd-quitar" key={q.clave} role="status">
          <span><b>Quita a mano el acceso a la carpeta de Drive</b> de «{q.curso}» de: {q.personas.map((p) => p.nombre + (p.correo ? ' (' + p.correo + ')' : '')).join(', ')}.</span>
          <button className="btn sm sec" onClick={() => setQuitar((x) => x.filter((y) => y !== q))}>Entendido</button>
        </div>
      ))}
      {avisos.map((a) => (
        <div className="db2-aviso" key={a.clave} role="status">
          <span><b>Comparta la carpeta manualmente</b> con {a.nombre || 'el diseñador'} de «{a.curso}»{a.drive && a.drive !== 'sin_configurar' ? ' (' + a.drive + ')' : ''}.{' '}
            {a.carpeta ? <a href={a.carpeta} target="_blank" rel="noreferrer">Abrir la carpeta del curso</a> : 'El curso no tiene carpeta de Drive registrada.'}</span>
          <button className="btn sm sec" onClick={() => setAvisos((x) => x.filter((y) => y !== a))}>Entendido</button>
        </div>
      ))}
      {filas && (
        <div className="asd-resumen">
          <div className="asd-cifra warn"><b>{sinAsignar}</b> sin asignar</div>
          <div className="asd-cifra ok"><b>{filas.filter((f) => f.estado === 'asignado').length}</b> asignados</div>
          <div className="asd-cifra"><b>{filas.filter((f) => f.estado === 'en_revision_docente').length}</b> en revisión</div>
        </div>
      )}
      <div className="asd-barra">
        <div className="asd-tabs" role="group" aria-label="Filtrar cursos">
          {FILTROS.map(([k, t]) => <button key={k} className={filtro === k ? 'on' : ''} aria-pressed={filtro === k} onClick={() => setFiltro(k)}>{t} <span>{(filas || []).filter((f) => coincide(f, k)).length}</span></button>)}
        </div>
        {sinAsignar > 0 && <button className="btn gold sm asd-todos" disabled={ocupado === 'todos'} onClick={todos}>{RAYO}{ocupado === 'todos' ? 'Asignando…' : 'Asignar todos los pendientes (' + sinAsignar + ')'}</button>}
      </div>
      {filas === null && !error && <p className="lead">Cargando…</p>}
      {filas && visibles.length === 0 && (
        <div className="asd-vacio">
          <span className="asd-vacio-ico"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg></span>
          <b>No hay cursos en esta lista</b>
          <span>Cuando un docente envíe un curso a diseño aparecerá aquí.</span>
        </div>
      )}
      {filas && visibles.length > 0 && (
        <div className="asd-lista">
          <div className="asd-fila asd-cab"><span>Curso</span><span>Docente</span><span>Enviado</span><span>Estado</span><span>Diseñadores</span></div>
          {visibles.map((f, idx) => {
            const [cls, txt] = ESTADOS[f.estado] || ['', f.estado]
            const k = clave(f)
            const ids = marcados(f)
            const ya = f.disenadores || []
            const cambio = !mismos(ids, actuales(f)) && ids.length > 0
            const asignado = ya.length > 0
            const hayCambio = !mismos(ids, actuales(f))
            const conocidos = [...disenadores, ...ya]
            const opciones = [...disenadores, ...ya.filter((a) => !disenadores.some((d) => d.id === a.id)).map((a) => ({ ...a, inactivo: true }))]
              .sort((a, b) => (a.inactivo ? 1 : 0) - (b.inactivo ? 1 : 0) || (a.carga ?? 0) - (b.carga ?? 0) || String(a.nombre).localeCompare(String(b.nombre), 'es'))
            const nombreCurso = f.curso || f.proyecto_id
            return (
              <div className="asd-fila" key={k}>
                <div className="asd-nom"><b>{nombreCurso}</b>{f.programa && <small>{f.programa}</small>}</div>
                <div className="asd-doc" title={f.docente_correo}><span className="asd-lbl">Docente</span>{f.docente}</div>
                <div className="asd-fecha"><span className="asd-lbl">Enviado</span>{fecha(f.enviado_en)}</div>
                <div className="asd-est"><span className="asd-lbl">Estado</span><span className={'pill ' + cls}>{txt}</span></div>
                <div className="asd-acc">
                  <span className="asd-lbl">Diseñadores</span>
                  <div className="asd-chips">
                    {ids.length === 0 && <span className="asd-sin">Sin diseñadores</span>}
                    {(ids.length > MAX_CHIPS ? ids.slice(0, 3) : ids).map((id) => {
                      const d = conocidos.find((x) => x.id === id) || { id, nombre: id }
                      const dr = ya.find((x) => x.id === id)
                      const aviso = dr && dr.drive_compartido && dr.drive_compartido !== 'ok'
                      return (
                        <span className="asd-chip" key={id}>
                          <span className="asd-av" aria-hidden="true">{iniciales(d.nombre)}</span>
                          <span className="asd-chip-nom">{d.nombre}{!disenadores.some((x) => x.id === id) && ' (inactivo)'}</span>
                          {aviso && <span className="asd-drive" title={driveTxt(dr)} role="img" aria-label={driveTxt(dr)} />}
                          <button type="button" className="asd-x" aria-label={'Quitar a ' + d.nombre} disabled={!!ocupado} onClick={() => alternar(f, id)}>
                            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
                          </button>
                        </span>
                      )
                    })}
                    {ids.length > MAX_CHIPS && <button type="button" className="asd-mas" aria-label={'Ver los ' + ids.length + ' diseñadores de ' + nombreCurso} onClick={() => setAbierto(k)}>+{ids.length - 3}</button>}
                    <button type="button" className="btn sm sec asd-agregar" ref={(el) => { botones.current[k] = el }} aria-haspopup="dialog" aria-expanded={abierto === k} aria-controls={'asd-pop-' + idx}
                      onClick={() => (abierto === k ? cerrarPanel(false) : setAbierto(k))}>
                      {ids.length === 0 ? 'Elegir diseñadores' : '+ Agregar'}
                    </button>
                  </div>
                  {abierto === k && <PanelDisenadores id={'asd-pop-' + idx} ancla={botones.current[k]} titulo={'Diseñadores de ' + nombreCurso} opciones={opciones} ids={ids} ocupado={ocupado} onToggle={(id) => alternar(f, id)} onCerrar={cerrarPanel} />}
                  <div className="asd-botones">
                    {hayCambio && <button className="btn sm" disabled={!cambio || !!ocupado} title={cambio ? undefined : 'Elija al menos un diseñador'} onClick={() => asignar(f, false)}>{ocupado === k ? 'Guardando…' : asignado ? 'Guardar' : 'Asignar'}</button>}
                    {hayCambio && <button className="btn sm sec" disabled={!!ocupado} onClick={() => descartar(f)}>Descartar</button>}
                    {!asignado && !hayCambio && <button className="btn sm sec" disabled={!!ocupado} onClick={() => asignar(f, true)}>{RAYO}Asignación rápida</button>}
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
