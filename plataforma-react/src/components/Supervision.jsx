import { useEffect, useMemo, useState } from 'react'
import { api } from '../lib/api.js'
import { normalizar } from '../lib/store.js'
import Titulo from './Titulo.jsx'
import Workspace from './Workspace.jsx'

import './supervision.css'

// Estado de diseño del curso (null = lo tiene el docente).
const ESTADOS = [
  ['docente', 'Con el docente'],
  ['en_diseno', 'En diseño'],
  ['asignado', 'Asignado'],
  ['en_revision_docente', 'Revisión solicitada']
]
const claveEstado = (f) => f.estado_diseno || 'docente'
const textoEstado = (k) => (ESTADOS.find(([c]) => c === k) || [k, k])[1]

const relativa = (t) => {
  const d = new Date(t)
  if (isNaN(d)) return ''
  const dias = Math.floor((new Date().setHours(0, 0, 0, 0) - new Date(d).setHours(0, 0, 0, 0)) / 86400000)
  if (dias <= 0) return 'Hoy'
  if (dias === 1) return 'Ayer'
  if (dias < 30) return 'Hace ' + dias + ' días'
  return d.toLocaleDateString()
}
const iniciales = (n) => (n || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0].toUpperCase()).join('')

function Persona({ nombre, correo }) {
  if (!nombre) return <span className="sg2-no">Sin asignar</span>
  return <div className="sg2-resp"><span className="sg2-av" aria-hidden="true">{iniciales(nombre)}</span><div><span>{nombre}</span><small>{correo}</small></div></div>
}

// Lista de todos los cursos con su docente y su diseñador. Solo consulta.
export default function Supervision({ onAbrir }) {
  const [filas, setFilas] = useState(null)
  const [error, setError] = useState('')
  const [docente, setDocente] = useState('todos')
  const [disenador, setDisenador] = useState('todos')
  const [estado, setEstado] = useState('todos')
  const [buscar, setBuscar] = useState('')

  useEffect(() => { api('GET', '/supervision/cursos').then(setFilas).catch((e) => setError(e.message || 'No se pudo cargar la lista de cursos.')) }, [])

  const lista = filas || []
  const docentes = useMemo(() => [...new Set(lista.map((f) => f.docente))].sort((a, b) => a.localeCompare(b)), [lista])
  const disenadores = useMemo(() => [...new Set(lista.map((f) => f.disenador).filter(Boolean))].sort((a, b) => a.localeCompare(b)), [lista])
  const visibles = lista.filter((f) =>
    (docente === 'todos' || f.docente === docente) &&
    (disenador === 'todos' || (disenador === '__sin' ? !f.disenador : f.disenador === disenador)) &&
    (estado === 'todos' || claveEstado(f) === estado) &&
    (!buscar.trim() || ((f.curso || '') + ' ' + (f.programa || '')).toLowerCase().includes(buscar.trim().toLowerCase())))
  const hayFiltros = docente !== 'todos' || disenador !== 'todos' || estado !== 'todos' || buscar.trim() !== ''
  const limpiar = () => { setDocente('todos'); setDisenador('todos'); setEstado('todos'); setBuscar('') }

  return (
    <div className="wrapx fade">
      <Titulo icono="seguimiento">
        <h1>Supervisión de cursos</h1>
        <p className="lead">Todos los cursos de los docentes, con su diseñador. Abra uno para revisar el syllabus, las unidades, los guiones, las evaluaciones y los recursos H5P.</p>
      </Titulo>
      <div className="msg info sup-aviso" role="note"><b>Solo consulta.</b> Desde aquí no se puede editar, aprobar ni generar nada.</div>
      {error && <div className="msg bad" role="alert">{error}</div>}
      {!filas && !error && <p className="help">Cargando…</p>}
      {filas && (
        <>
          <div className="sg2-filtros">
            <label className="pl2-busca">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M20 20l-4-4" /></svg>
              <input aria-label="Buscar curso o programa" placeholder="Buscar curso o programa" value={buscar} onChange={(e) => setBuscar(e.target.value)} />
            </label>
            <select aria-label="Docente" value={docente} onChange={(e) => setDocente(e.target.value)}>
              <option value="todos">Todos los docentes</option>
              {docentes.map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
            <select aria-label="Diseñador" value={disenador} onChange={(e) => setDisenador(e.target.value)}>
              <option value="todos">Todos los diseñadores</option>
              <option value="__sin">Sin diseñador</option>
              {disenadores.map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
            <select aria-label="Estado de diseño" value={estado} onChange={(e) => setEstado(e.target.value)}>
              <option value="todos">Todos los estados</option>
              {ESTADOS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}
            </select>
            {hayFiltros && <button className="btn sec sm" onClick={limpiar}>Limpiar filtros</button>}
          </div>
          <p className="help sg2-cuenta" role="status">{visibles.length === lista.length ? lista.length + ' cursos' : visibles.length + ' de ' + lista.length + ' cursos'}</p>

          {visibles.length === 0 ? (
            <div className="drop"><p>No hay cursos con esos filtros.</p>{hayFiltros && <div className="row center"><button className="btn sec sm" onClick={limpiar}>Quitar los filtros</button></div>}</div>
          ) : (
            <div className="card sg2-caja">
              <table className="sg-tabla sg2-tabla sup-tabla">
                <thead><tr><th>Curso</th><th>Docente</th><th>Diseñador</th><th>Estado de diseño</th><th>Avance</th><th>Correcciones abiertas</th><th>Actualizado</th></tr></thead>
                <tbody>
                  {visibles.map((f) => (
                    <tr key={f.propietario_id + f.id} className="sup-fila" tabIndex={0} role="link" aria-label={'Abrir ' + f.curso}
                      onClick={() => onAbrir(f.propietario_id, f.id)} onKeyDown={(e) => { if (e.key === 'Enter') onAbrir(f.propietario_id, f.id) }}>
                      <td><b>{f.curso}</b><small>{f.programa}</small></td>
                      <td><Persona nombre={f.docente} correo={f.docente_correo} /></td>
                      <td><Persona nombre={f.disenador} correo={f.disenador_correo} /></td>
                      <td><span className={'pill ' + (f.estado_diseno ? 'warn' : 'ok')}>{textoEstado(claveEstado(f))}</span></td>
                      <td>
                        {f.unidades ? <div className="sg2-prog"><span>{f.unidades_aprobadas} de {f.unidades} unidades aprobadas</span><i><b style={{ width: (f.unidades_aprobadas / f.unidades * 100) + '%' }} /></i></div> : <span className="sg2-no">Sin unidades</span>}
                        <small>{f.guiones_generados} {f.guiones_generados === 1 ? 'guion' : 'guiones'} · {f.recursos} {f.recursos === 1 ? 'recurso' : 'recursos'}</small>
                      </td>
                      <td>{f.correcciones_abiertas ? <span className="pill warn">{f.correcciones_abiertas}</span> : <span className="sg2-no">—</span>}</td>
                      <td title={new Date(f.actualizado).toLocaleString()}>{relativa(f.actualizado)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  )
}

// Un curso ajeno abierto en el espacio de trabajo, todo en solo lectura (el servidor tampoco deja escribir).
export function SupervisionCurso({ propietario, id, tab, setTab, unidadSel, setUnidadSel, recSel, setRecSel, aviso, onVolver }) {
  const [c, setC] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    setC(null); setError('')
    api('GET', '/supervision/cursos/' + encodeURIComponent(propietario) + '/' + encodeURIComponent(id)).then(setC).catch((e) => setError(e.message || 'No se pudo cargar el curso.'))
  }, [propietario, id])
  const s = useMemo(() => {
    if (!c) return null
    const n = normalizar({ ...(c.datos || {}), id: c.id, programa: c.programa || (c.datos || {}).programa, curso: c.curso || (c.datos || {}).curso })
    return { ...n, syllabus: { ...n.syllabus, documentos: n.syllabus.documentos || [] } }
  }, [c])
  if (error) return <div className="wrapx fade"><div className="crumbs"><button className="lnk" onClick={onVolver}>Supervisión</button></div><div className="msg bad" role="alert">{error}</div></div>
  if (!s) return <div className="wrapx fade"><p className="help">Cargando…</p></div>
  return (
    <Workspace key={propietario + id} s={s} tab={tab} setTab={setTab} unidadSel={unidadSel} setUnidadSel={setUnidadSel} recSel={recSel} setRecSel={setRecSel}
      aviso={aviso} onCambio={() => {}} onVolver={onVolver} onEditar={() => {}} esAdmin={false}
      supervision={{ propietario, docente: c.docente, disenador: c.disenador || '', estado: c.estado_diseno || null }} />
  )
}
