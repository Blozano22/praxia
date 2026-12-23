import { useEffect, useLayoutEffect, useMemo, useState } from 'react'
import { api } from '../lib/api.js'
import { normalizar } from '../lib/store.js'
import Titulo from './Titulo.jsx'
import Workspace from './Workspace.jsx'

import './seguimiento.css'

// Estado de diseño del curso (null = lo tiene el docente).
const ESTADOS = [
  ['docente', 'Con el docente'],
  ['en_diseno', 'En diseño'],
  ['asignado', 'Asignado'],
  ['en_revision_docente', 'Revisión solicitada']
]
const claveEstado = (f) => f.estado_diseno || 'docente'
const textoEstado = (k) => (ESTADOS.find(([c]) => c === k) || [k, k])[1]

// Etapa más avanzada que alcanzó el curso: syllabus → unidades → guiones → recursos.
const ETAPAS = [
  ['syllabus', 'Solo syllabus'],
  ['unidades', 'Hasta unidades'],
  ['guiones', 'Hasta guiones'],
  ['recursos', 'Con recursos']
]
const etapaDe = (f) => (f.recursos_listos > 0 ? 'recursos' : (f.unidades_con_guion > 0 || f.guiones_cargados > 0) ? 'guiones' : f.unidades > 0 ? 'unidades' : 'syllabus')

const fecha = (t) => { try { return new Date(t).toLocaleDateString() } catch { return '' } }
// «hoy», «ayer», «hace 3 días»… y la fecha completa al pasar el cursor.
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

function Pasos({ etapa }) {
  const n = ETAPAS.findIndex(([k]) => k === etapa)
  return (
    <span className="sg-pasos" aria-hidden="true">
      {ETAPAS.map(([k, t], i) => <i key={k} className={i <= n ? 'on' : ''} title={t} />)}
    </span>
  )
}

// Esqueleto de la lista mientras llegan los cursos (misma forma que la pantalla final).
function EsqueletoLista() {
  return (
    <div aria-busy="true">
      <span className="sg-sk-oculto" role="status">Cargando el seguimiento…</span>
      <div aria-hidden="true">
        <section className="sg2-resumen">
          <div className="sg-sk-total"><span className="pl-sk n" /><span className="pl-sk t" /></div>
          <div className="sg2-embudo">
            <div className="pl-sk sg-sk-barra" />
            <div className="sg2-leyenda">{[0, 1, 2, 3].map((i) => <span key={i} className="pl-sk sg-sk-f" />)}</div>
          </div>
        </section>
        <div className="sg2-filtros">
          <span className="pl-sk sg-sk-busca" />
          {[0, 1, 2, 3].map((i) => <span key={i} className="pl-sk sg-sk-sel" />)}
        </div>
        <div className="pl-sk sg-sk-cuenta" />
        <div className="card sg2-caja">
          <div className="sg-sk-tabla">
            <div className="sg-sk-fila cab">{[0, 1, 2, 3, 4, 5].map((i) => <span key={i} className="pl-sk" />)}</div>
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="sg-sk-fila">
                <div className="sg-sk-dos"><span className="pl-sk a" /><span className="pl-sk b" /></div>
                <div className="sg-sk-pers"><span className="pl-sk sg-sk-av" /><div className="sg-sk-dos"><span className="pl-sk a" /><span className="pl-sk b" /></div></div>
                <span className="pl-sk sg-sk-pastilla" />
                <span className="pl-sk sg-sk-barrita" />
                <span className="pl-sk sg-sk-barrita" />
                <span className="pl-sk sg-sk-boton" />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}

// Esqueleto del espacio de trabajo de un curso ajeno (la miga «Seguimiento» es real para poder volver).
function EsqueletoCurso({ onVolver }) {
  return (
    <div className="wrapx fade" aria-busy="true">
      <span className="sg-sk-oculto" role="status">Cargando el curso…</span>
      <div className="crumbs sg-sk-miga">
        <button className="lnk" onClick={onVolver}>Seguimiento</button>
        <span aria-hidden="true">›</span><span className="pl-sk" aria-hidden="true" />
        <span aria-hidden="true">›</span><span className="pl-sk" aria-hidden="true" />
      </div>
      <div aria-hidden="true">
        <div className="pl-sk sg-sk-franja" />
        <div className="pl-sk sg-sk-h1" />
        <div className="pl-sk sg-sk-sub" />
        <div className="sg-sk-pasos">
          {[0, 1, 2, 3, 4].map((i) => <div key={i} className="sg-sk-paso"><span className="pl-sk c" /><span className="l"><span className="pl-sk" /><span className="pl-sk" /></span></div>)}
        </div>
        <div className="pl-sk sg-sk-h2" />
        <div className="pl-sk sg-sk-tarjeta" />
        <div className="pl-sk sg-sk-tarjeta" />
        <div className="ed-grid"><div className="pl-sk sg-sk-enlace" /><div className="pl-sk sg-sk-enlace" /></div>
      </div>
    </div>
  )
}

// Al volver de un curso la lista queda como estaba: búsqueda, filtros, orden, filas abiertas y posición (solo en esta pestaña).
const MEMORIA = 'praxia:seguimiento'
const recordado = (k) => { try { return JSON.parse(sessionStorage.getItem(k)) } catch { return null } }
const recordar = (k, v) => { try { sessionStorage.setItem(k, JSON.stringify(v)) } catch { /* sin almacenamiento */ } }
const TANDA = 25

// Vista de la coordinación: en qué va cada curso, de todas las personas. Solo lectura y solo cifras.
export default function Seguimiento({ onAbrir }) {
  const [filas, setFilas] = useState(null)
  const [error, setError] = useState('')
  const [g] = useState(() => recordado(MEMORIA) || {})
  const [etapa, setEtapa] = useState(g.etapa || 'todas')
  const [responsable, setResponsable] = useState(g.responsable || 'todos')
  const [programa, setPrograma] = useState(g.programa || 'todos')
  const [disenador, setDisenador] = useState(g.disenador || 'todos')
  const [estadoDis, setEstadoDis] = useState(g.estadoDis || 'todos')
  const [buscar, setBuscar] = useState(g.buscar || '')
  const [orden, setOrden] = useState(g.orden || { k: 'actualizado', d: -1 })
  // Las filas abiertas valen mientras no cambien los filtros ni el orden.
  const firma = JSON.stringify([etapa, responsable, programa, disenador, estadoDis, buscar, orden])
  const [pag, setPag] = useState(g.pag || { firma: '', n: TANDA })
  const tope = pag.firma === firma ? pag.n : TANDA
  useEffect(() => { recordar(MEMORIA, { etapa, responsable, programa, disenador, estadoDis, buscar, orden, pag }) }, [etapa, responsable, programa, disenador, estadoDis, buscar, orden, pag])
  // La posición se repone cuando ya están las filas.
  useLayoutEffect(() => {
    if (!filas) return
    const y = recordado(MEMORIA + ':y')
    if (y) window.scrollTo(0, y)
    try { sessionStorage.removeItem(MEMORIA + ':y') } catch { /* sin almacenamiento */ }
  }, [filas])
  const abrir = (f) => { recordar(MEMORIA + ':y', window.scrollY); onAbrir(f.propietario_id, f.id) }

  useEffect(() => {
    api('GET', '/seguimiento').then(setFilas).catch((e) => setError(e.message || 'No se pudo cargar el seguimiento.'))
  }, [])

  const conEtapa = useMemo(() => (filas || []).map((f) => ({ ...f, etapa: etapaDe(f) })), [filas])
  const responsables = useMemo(() => [...new Set(conEtapa.map((f) => f.responsable))].sort((a, b) => a.localeCompare(b)), [conEtapa])
  const programas = useMemo(() => [...new Set(conEtapa.map((f) => f.programa))].sort((a, b) => a.localeCompare(b)), [conEtapa])
  const disenadores = useMemo(() => [...new Set(conEtapa.flatMap((f) => (f.disenadores || []).map((d) => d.nombre)).filter(Boolean))].sort((a, b) => a.localeCompare(b)), [conEtapa])
  const visibles = conEtapa.filter((f) =>
    (etapa === 'todas' || f.etapa === etapa) && (responsable === 'todos' || f.responsable === responsable) &&
    (disenador === 'todos' || (disenador === '__sin' ? !(f.disenadores || []).length : (f.disenadores || []).some((d) => d.nombre === disenador))) &&
    (estadoDis === 'todos' || claveEstado(f) === estadoDis) &&
    (programa === 'todos' || f.programa === programa) && (!buscar.trim() || (f.curso + ' ' + f.programa).toLowerCase().includes(buscar.trim().toLowerCase())))
    .sort((a, b) => {
      const v = orden.k === 'curso' ? a.curso.localeCompare(b.curso)
        : orden.k === 'etapa' ? ETAPAS.findIndex(([k]) => k === a.etapa) - ETAPAS.findIndex(([k]) => k === b.etapa)
        : new Date(a.actualizado) - new Date(b.actualizado)
      return v * orden.d
    })
  const cuenta = (k) => conEtapa.filter((f) => f.etapa === k).length
  const hayFiltros = etapa !== 'todas' || responsable !== 'todos' || programa !== 'todos' || disenador !== 'todos' || estadoDis !== 'todos' || buscar.trim() !== ''
  const limpiar = () => { setEtapa('todas'); setResponsable('todos'); setPrograma('todos'); setDisenador('todos'); setEstadoDis('todos'); setBuscar('') }
  const ordenar = (k) => setOrden((o) => (o.k === k ? { k, d: -o.d } : { k, d: k === 'actualizado' ? -1 : 1 }))
  const Th = ({ k, children }) => (
    <th aria-sort={orden.k === k ? (orden.d === 1 ? 'ascending' : 'descending') : 'none'}>
      <button className={'sg2-th' + (orden.k === k ? ' on' : '')} onClick={() => ordenar(k)}>{children}<span aria-hidden="true">{orden.k === k ? (orden.d === 1 ? '↑' : '↓') : '↕'}</span></button>
    </th>
  )

  return (
    <div className="wrapx fade sg-pag">
      <Titulo icono="seguimiento">
        <h1>Seguimiento de cursos</h1>
        <p className="lead">En qué etapa va cada curso de la facultad. Abra cualquier curso para revisarlo completo; es solo de consulta.</p>
      </Titulo>
      {error && <div className="msg bad" role="alert">{error}</div>}
      {!filas && !error && <EsqueletoLista />}
      {filas && (
        <>
          <section className="sg2-resumen" aria-label="Resumen por etapa">
            <div className="sg2-total"><b>{conEtapa.length}</b><span>Cursos</span></div>
            <div className="sg2-embudo">
              <div className="sg2-barra" role="img" aria-label={ETAPAS.map(([k, t]) => cuenta(k) + ' ' + t.toLowerCase()).join(', ')}>
                {conEtapa.length === 0 ? <i className="vacia" style={{ flexGrow: 1 }} /> : ETAPAS.map(([k], i) => cuenta(k) > 0 && <i key={k} className={'e' + i} style={{ flexGrow: cuenta(k) }} />)}
              </div>
              <div className="sg2-leyenda">
                {ETAPAS.map(([k, t], i) => (
                  <button key={k} className={'sg2-f e' + i + (etapa === k ? ' on' : '')} aria-pressed={etapa === k} onClick={() => setEtapa(etapa === k ? 'todas' : k)}>
                    <i /><b>{cuenta(k)}</b><span>{t}</span>
                  </button>
                ))}
              </div>
            </div>
          </section>

          <div className="sg2-filtros">
            <label className="pl2-busca">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M20 20l-4-4" /></svg>
              <input aria-label="Buscar curso o programa" placeholder="Buscar curso o programa" value={buscar} onChange={(e) => setBuscar(e.target.value)} />
            </label>
            <select aria-label="Responsable" value={responsable} onChange={(e) => setResponsable(e.target.value)}>
              <option value="todos">Todas las personas</option>
              {responsables.map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
            <select aria-label="Programa" value={programa} onChange={(e) => setPrograma(e.target.value)}>
              <option value="todos">Todos los programas</option>
              {programas.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
            <select aria-label="Diseñador" value={disenador} onChange={(e) => setDisenador(e.target.value)}>
              <option value="todos">Todos los diseñadores</option>
              <option value="__sin">Sin diseñador</option>
              {disenadores.map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
            <select aria-label="Estado de diseño" value={estadoDis} onChange={(e) => setEstadoDis(e.target.value)}>
              <option value="todos">Todos los estados de diseño</option>
              {ESTADOS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}
            </select>
            {hayFiltros && <button className="btn sec sm" onClick={limpiar}>Limpiar filtros</button>}
          </div>
          <p className="help sg2-cuenta" role="status">{visibles.length === conEtapa.length ? conEtapa.length + ' cursos' : visibles.length + ' de ' + conEtapa.length + ' cursos'}</p>

          {visibles.length === 0 ? (
            <div className="drop"><p>No hay cursos con esos filtros.</p><div className="row center"><button className="btn sec sm" onClick={limpiar}>Quitar los filtros</button></div></div>
          ) : (
            <div className="card sg2-caja">
              <table className="sg-tabla sg2-tabla">
                <colgroup><col className="sg2-c-curso" /><col className="sg2-c-doc" /><col className="sg2-c-etapa" /><col className="sg2-c-avance" /><col className="sg2-c-diseno" /><col className="sg2-c-fecha" /><col className="sg2-c-ver" /></colgroup>
                <thead><tr><Th k="curso">Curso</Th><th>Docente</th><Th k="etapa">Etapa</Th><th>Avance</th><th>Diseño</th><Th k="actualizado">Actualizado</Th><th aria-label="Abrir" /></tr></thead>
                <tbody>
                  {visibles.slice(0, tope).map((f) => {
                    const i = ETAPAS.findIndex(([k]) => k === f.etapa)
                    const dis = f.disenadores || []
                    return (
                      <tr key={f.propietario_id + f.id} className="sup-fila" onClick={() => abrir(f)}>
                        <td className="sg2-d-curso"><b title={f.curso}>{f.curso}</b><small title={f.programa}>{f.programa}</small></td>
                        <td data-l="Docente"><div className="sg2-resp" title={f.responsable + ' · ' + f.correo}><span className="sg2-av" aria-hidden="true">{iniciales(f.responsable)}</span><div><span>{f.responsable}</span><small>{f.correo}</small></div></div></td>
                        <td data-l="Etapa"><span className={'sg2-etapa e' + i}><Pasos etapa={f.etapa} />{ETAPAS[i][1]}</span></td>
                        <td data-l="Avance">
                          <dl className="sg2-avance">
                            <div><dt>Unidades</dt><dd>{f.unidades ? f.unidades_aprobadas + ' de ' + f.unidades + ' aprobadas' : <span className="sg2-no">—</span>}</dd></div>
                            <div><dt>Guiones</dt><dd>{f.unidades_con_guion ? f.unidades_con_guion + (f.unidades ? ' de ' + f.unidades : '') + ' unidades' : f.guiones_cargados ? f.guiones_cargados + ' cargados' : <span className="sg2-no">—</span>}</dd></div>
                            <div><dt>Recursos</dt><dd>{f.recursos_total ? <b>{f.recursos_listos || 0} de {f.recursos_total}</b> : <span className="sg2-no">—</span>}</dd></div>
                          </dl>
                        </td>
                        <td data-l="Diseño">
                          <div className="sg2-diseno">
                            <div className="sg2-estado">
                              <span className={'pill ' + (f.estado_diseno ? 'warn' : 'ok')}>{textoEstado(claveEstado(f))}</span>
                              {f.correcciones_abiertas > 0 && <span className="pill warn" title="Correcciones abiertas">{f.correcciones_abiertas} {f.correcciones_abiertas === 1 ? 'corrección' : 'correcciones'}</span>}
                            </div>
                            {dis.length
                              ? <ul className="sg2-dis">{dis.map((d) => <li key={d.id} title={d.nombre + ' · ' + d.correo}><span className="sg2-av" aria-hidden="true">{iniciales(d.nombre)}</span><span>{d.nombre}</span><small>{d.correo}</small></li>)}</ul>
                              : <span className="sg2-no">Sin asignar</span>}
                          </div>
                        </td>
                        <td data-l="Actualizado" title={fecha(f.actualizado)}>{relativa(f.actualizado)}</td>
                        <td className="sg2-d-ver"><button className="btn sec sm" aria-label={'Ver curso ' + f.curso} onClick={(e) => { e.stopPropagation(); abrir(f) }}>Ver curso</button></td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
              {visibles.length > tope && <div className="sg2-mas"><button type="button" className="btn sec sm" onClick={() => setPag({ firma, n: tope + TANDA })}>Ver más ({visibles.length - tope})</button></div>}
            </div>
          )}
        </>
      )}
    </div>
  )
}

// Un curso ajeno abierto en el espacio de trabajo, todo en solo lectura (el servidor tampoco deja escribir).
export function SeguimientoCurso({ propietario, id, tab, setTab, unidadSel, setUnidadSel, recSel, setRecSel, aviso, onVolver }) {
  const [c, setC] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    setC(null); setError('')
    api('GET', '/seguimiento/cursos/' + encodeURIComponent(propietario) + '/' + encodeURIComponent(id)).then(setC).catch((e) => setError(e.message || 'No se pudo cargar el curso.'))
  }, [propietario, id])
  const s = useMemo(() => {
    if (!c) return null
    const n = normalizar({ ...(c.datos || {}), id: c.id, programa: c.programa || (c.datos || {}).programa, curso: c.curso || (c.datos || {}).curso })
    return { ...n, syllabus: { ...n.syllabus, documentos: n.syllabus.documentos || [] } }
  }, [c])
  if (error) return <div className="wrapx fade"><div className="crumbs"><button className="lnk" onClick={onVolver}>Seguimiento</button></div><div className="msg bad" role="alert">{error}</div></div>
  if (!s) return <EsqueletoCurso onVolver={onVolver} />
  return (
    <Workspace key={propietario + id} s={s} tab={tab} setTab={setTab} unidadSel={unidadSel} setUnidadSel={setUnidadSel} recSel={recSel} setRecSel={setRecSel}
      aviso={aviso} onCambio={() => {}} onVolver={onVolver} onEditar={() => {}} esAdmin={false}
      consulta={{ propietario, docente: c.docente, disenador: c.disenador || '', estado: c.estado_diseno || null }} />
  )
}
