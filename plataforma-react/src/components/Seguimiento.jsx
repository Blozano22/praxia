import { useEffect, useLayoutEffect, useMemo, useState } from 'react'
import { conAgrupacion } from '../lib/agrupacion.js'
import { api } from '../lib/api.js'
import { exportarLista } from '../lib/seguimiento-exportar.js'
import { normalizar } from '../lib/store.js'
import { FASES, ORDENES, ORDEN_FASES, PARADO, desdeCuando, diasParado, duracion, enFase, fechaCorta, fechaLarga, haceCuanto, mayuscula, nombresCortos, ordenar, personasDe, porCorregir, queHace, textoEvento, titular, ultimoMovimiento } from '../lib/trazabilidad.js'
import { useAgrupacion } from '../lib/useAgrupacion.js'
import { ArteVacio, FiltroDisenador } from './AsignacionDiseno.jsx'
import BuscarCurso, { coincideCurso } from './BuscarCurso.jsx'
import ExportarSeguimiento from './ExportarSeguimiento.jsx'
import Titulo from './Titulo.jsx'
import Workspace from './Workspace.jsx'
import { Caras, Ico, Pista, Selector, conCodigos } from './traza-comun.jsx'
import './seguimiento.css'

// Al volver de un curso la lista queda como estaba: búsqueda, filtros, orden, filas abiertas y posición (solo en esta pestaña).
const MEMORIA = 'praxia:seguimiento'
const recordado = (k) => { try { return JSON.parse(sessionStorage.getItem(k)) } catch { return null } }
const recordar = (k, v) => { try { sessionStorage.setItem(k, JSON.stringify(v)) } catch { /* sin almacenamiento */ } }
const TANDA = 25
const PERSONAS = { filtrar: 'Filtrar por persona', quitar: 'Quitar el filtro de persona', todos: 'Todas las personas', lista: 'Personas' }
const INICIAL = { fase: '', q: '', persona: '', programa: '', orden: 'reciente' }
// Los filtros, para la pantalla y para lo que se exporta. La fase se aplica al final: así los números del flujo cuentan solo lo que dejan los demás.
const sinFase = (cursos, f) => cursos.filter((c) => (!f.programa || c.programa === f.programa) && (!f.persona || personasDe(c).some((p) => p.id === f.persona))
  && (!f.q.trim() || coincideCurso({ curso: c.curso, programa: c.programa + ' ' + personasDe(c).map((p) => p.nombre).join(' ') }, f.q)))
const deFase = (cursos, f) => ordenar(f.fase ? cursos.filter((c) => enFase(c, f.fase)) : cursos, ORDENES[f.orden] ? f.orden : 'reciente')
const nombreFase = (k) => (k === 'aprobado' ? 'Aprobados' : FASES[k].nombre)

function EsqueletoLista() {
  return (
    <div role="status">
      <span className="asd-sr">Cargando los cursos…</span>
      <div aria-hidden="true">
        <div className="tz-flujo">{[0, 1, 2, 3, 4, 5].map((i) => <span key={i} className="pl-sk tz-sk-paso" />)}</div>
        <div className="tz-barra"><span className="pl-sk tz-sk-busca" /><span className="pl-sk tz-sk-sel" /><span className="pl-sk tz-sk-sel" /></div>
        <div className="tz-lista">{[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="tz-fila tz-sk-fila">
            <span className="tz-sk-dos"><span className="pl-sk" /><span className="pl-sk" /></span><span className="tz-sk-dos"><span className="pl-sk" /><span className="pl-sk" /></span>
            <span className="tz-sk-dos"><span className="pl-sk" /><span className="pl-sk" /></span><span className="tz-sk-dos"><span className="pl-sk" /><span className="pl-sk" /></span><span />
          </div>
        ))}</div>
      </div>
    </div>
  )
}

// Las cinco fases en orden y «Aprobados», con cuántos cursos tiene cada una. Tocar una deja solo esos.
function Flujo({ cursos, fase, onFase }) {
  return (
    <div className="tz-flujo" role="group" aria-label="Filtrar los cursos por fase">
      {[...ORDEN_FASES, 'aprobado'].map((k) => {
        const n = cursos.filter((c) => enFase(c, k)).length, nombre = nombreFase(k)
        return (
          <button key={k} type="button" className={'tz-paso' + (k === 'aprobado' ? ' fin' : '') + (fase === k ? ' on' : '') + (n ? '' : ' cero')} aria-pressed={fase === k} title={k === 'aprobado' ? 'Cursos que ya pasaron las dos auditorías.' : FASES[k].que} onClick={() => onFase(fase === k ? '' : k)}>
            <span className="tz-paso-ico"><Ico n={k} t={20} g={1.8} /></span>
            <span className="tz-paso-tx"><b>{n}</b><span>{nombre}</span></span>
          </button>
        )
      })}
    </div>
  )
}

// Quién tiene el curso ahora. Con varias personas, sus nombres cortos; el título las nombra completas y dice qué hace cada una.
function LoTiene({ c }) {
  if (c.aprobado) return <span className="tz-tiene listo"><span className="tz-punto aprobado" aria-hidden="true"><Ico n="check" t={13} g={3} /></span><span className="tz-dos"><b>Terminado</b><small>Lo aprobó {c.aprobado.por || 'el auditor de calidad'} · {fechaCorta(c.aprobado.en)}</small></span></span>
  const t = c.tiene[0]
  if (!t) return <span className="tz-no">—</span>
  const gente = [...new Map(c.tiene.flatMap((x) => x.personas).map((p) => [p.id, p])).values()]
  const fases = new Set(c.tiene.map((x) => x.fase)).size
  const hace = (x) => conAgrupacion(c, () => queHace(x))
  const todos = c.tiene.map((x) => (x.personas.map((p) => p.nombre).join(', ') || 'Coordinación') + ': ' + hace(x)).join('\n')
  if (!gente.length) return <span className="tz-tiene falta" title={todos}><span className="tz-av-falta" aria-hidden="true"><Ico n="persona" t={16} /></span><span className="tz-dos"><b>Coordinación</b><small>{hace(t)}</small></span></span>
  return (
    <span className="tz-tiene" title={todos}>
      <Caras personas={gente} />
      <span className="tz-dos"><b>{nombresCortos(gente)}</b><small>{fases > 1 ? 'Trabajan en ' + fases + ' fases a la vez' : hace(c.tiene.find((x) => x.motivo) || t)}</small></span>
    </span>
  )
}

function Fila({ c, i, onAbrir }) {
  const parado = diasParado(c), corregir = porCorregir(c), u = c.ultimo, [va, ev] = conAgrupacion(c, () => [titular(c), u && textoEvento(u)])
  const abrir = (e) => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return; e.preventDefault(); onAbrir(c) }
  return (
    <a className={'tz-fila' + (c.aprobado ? ' ok' : '')} href={'#/seguimiento/' + c.propietario_id + '/' + c.id} onClick={abrir} style={{ '--i': Math.min(i, 12) }}>
      <span className="tz-f-curso"><b>{c.curso}</b>{c.programa && <small>{c.programa}</small>}</span>
      <span className="tz-f-va">
        <Pista curso={c} />
        <span className="tz-f-fase"><b>{va}</b><span>{c.aprobado ? 'en ' + duracion(new Date(c.aprobado.en) - new Date(c.creado_en)) : duracion(Date.now() - new Date(desdeCuando(c)))}</span></span>
        {corregir > 0 && <span className="tz-chip corregir"><Ico n="lapiz" t={12} />{corregir} por corregir</span>}
      </span>
      <span className="tz-f-tiene"><span className="tz-rot">Lo tiene</span><LoTiene c={c} /></span>
      <span className="tz-f-mov">
        <span className="tz-rot">Último movimiento</span>
        <b className={parado >= PARADO ? 'parado' : ''} title={fechaLarga(ultimoMovimiento(c))}>{parado >= PARADO && <Ico n="reloj" t={14} g={2.3} />}{parado >= PARADO ? parado + ' días sin movimiento' : mayuscula(haceCuanto(ultimoMovimiento(c)))}</b>
        {ev && <small>{u.actor ? u.actor + ' ' : ''}{conCodigos(ev.texto)}</small>}
      </span>
      <span className="tz-f-ir" aria-hidden="true"><Ico n="flecha" t={18} g={2.4} /></span>
    </a>
  )
}

// «Seguimiento» (administración, coordinación y auditor de calidad): todos los cursos en resumen. Al abrir uno se ve su trazabilidad completa (TrazaCurso.jsx).
export default function Seguimiento({ onAbrir, aviso }) {
  const [cursos, setCursos] = useState(null)
  const [error, setError] = useState('')
  const [f, setF] = useState(() => ({ ...INICIAL, ...(recordado(MEMORIA) || {}).f }))
  const [pag, setPag] = useState(() => (recordado(MEMORIA) || {}).pag || { firma: '', n: TANDA })
  const firma = JSON.stringify(f), tope = pag.firma === firma ? pag.n : TANDA // «Ver más» vale mientras no cambien los filtros
  const poner = (k, v) => setF((a) => ({ ...a, [k]: v }))
  useEffect(() => { recordar(MEMORIA, { f, pag }) }, [f, pag])
  const cargar = () => { setError(''); api('GET', '/trazabilidad').then((r) => setCursos(r.cursos)).catch((e) => setError(e.message || 'No se pudo cargar el seguimiento.')) }
  useEffect(cargar, [])
  useLayoutEffect(() => { // la posición se repone cuando ya están las filas
    if (!cursos) return
    const y = recordado(MEMORIA + ':y')
    if (y) window.scrollTo(0, y)
    try { sessionStorage.removeItem(MEMORIA + ':y') } catch { /* sin almacenamiento */ }
  }, [cursos])
  const abrir = (c) => { recordar(MEMORIA + ':y', window.scrollY); onAbrir(c.propietario_id, c.id) }

  const programas = useMemo(() => [...new Set((cursos || []).map((c) => c.programa).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es')), [cursos])
  const personas = useMemo(() => {
    const m = new Map()
    for (const c of cursos || []) for (const id of new Set(personasDe(c).map((p) => p.id))) { const p = personasDe(c).find((x) => x.id === id); m.set(id, { id, nombre: p.nombre, n: ((m.get(id) || {}).n || 0) + 1 }) }
    return [...m.values()].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
  }, [cursos])
  const base = useMemo(() => sinFase(cursos || [], f), [cursos, f])
  const visibles = useMemo(() => deFase(base, f), [base, f])
  const filtra = f.fase || f.q.trim() || f.persona || f.programa
  const limpiar = () => setF((a) => ({ ...INICIAL, orden: a.orden }))
  // Se exporta lo que se está viendo, con los datos de este momento (la lista pudo quedarse abierta un buen rato).
  const exportar = async (formato) => {
    const todos = (await api('GET', '/trazabilidad')).cursos, lista = deFase(sinFase(todos, f), f), persona = personas.find((p) => p.id === f.persona)
    setCursos(todos)
    if (!lista.length) throw new Error('Ya ningún curso coincide con los filtros.')
    const filtros = [f.fase && ['Fase', nombreFase(f.fase)], persona && ['Persona', persona.nombre], f.programa && ['Programa', f.programa], f.q.trim() && ['Búsqueda', '«' + f.q.trim() + '»']].filter(Boolean)
    return exportarLista(lista, { formato, filtros, total: todos.length })
  }
  const cuantos = visibles.length + (visibles.length === 1 ? ' curso' : ' cursos')

  return (
    <div className="wrapx fade tz">
      <header className="tz-cabeza">
        <Titulo icono="seguimiento">
          <h1>Seguimiento de cursos</h1>
          <p className="lead">Dónde está cada curso, quién lo tiene y cuánto lleva ahí. Abra uno para ver todo su recorrido.</p>
        </Titulo>
        {(!cursos || cursos.length > 0) && <ExportarSeguimiento que={filtra ? cuantos + ', con los filtros puestos' : visibles.length > 1 ? 'Los ' + cuantos : cuantos} generar={exportar} falta={!cursos ? 'Los cursos todavía se están cargando' : visibles.length ? '' : 'Ningún curso coincide con los filtros'} aviso={aviso} />}
      </header>
      {error && <div className="msg bad tz-error" role="alert"><span>{error}</span><button type="button" className="btn sec sm" onClick={cargar}>Reintentar</button></div>}
      {!cursos && !error && <EsqueletoLista />}
      {cursos && cursos.length === 0 && <div className="asd-vacio"><ArteVacio /><b>Todavía no hay cursos</b><span>Aquí aparecerá cada curso desde que un docente lo cree.</span></div>}
      {cursos && cursos.length > 0 && (
        <>
          <Flujo cursos={base} fase={f.fase} onFase={(k) => poner('fase', k)} />
          <div className="tz-barra">
            <BuscarCurso valor={f.q} onCambiar={(v) => poner('q', v)} n={visibles.length} texto="Buscar curso, programa o persona" />
            <FiltroDisenador valor={f.persona} opciones={personas} onCambiar={(v) => poner('persona', v)} textos={PERSONAS} />
            {programas.length > 1 && <Selector etiqueta="Programa" valor={f.programa} onCambiar={(v) => poner('programa', v)} className={f.programa ? 'on' : ''}><option value="">Todos los programas</option>{programas.map((p) => <option key={p} value={p}>{p}</option>)}</Selector>}
            <Selector etiqueta="Ordenar por" valor={f.orden} onCambiar={(v) => poner('orden', v)} className="tz-orden">{Object.entries(ORDENES).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</Selector>
          </div>
          <div className="tz-cuenta">
            <span role="status">{filtra ? visibles.length + ' de ' + cursos.length + ' cursos' : cursos.length + (cursos.length === 1 ? ' curso' : ' cursos')}</span>
            {filtra ? <button type="button" className="lnk" onClick={limpiar}>Quitar los filtros</button> : <small>Un curso puede estar en varias fases a la vez: los temas avanzan por separado.</small>}
          </div>
          {visibles.length === 0
            ? <div className="asd-vacio"><ArteVacio /><b>Ningún curso coincide</b><span>Pruebe con otra fase, otra persona u otro nombre.</span><button type="button" className="btn sec" onClick={limpiar}>Quitar los filtros</button></div>
            : (
              <>
                <div className="tz-cab" aria-hidden="true"><span>Curso</span><span>En qué va</span><span>Lo tiene</span><span>Último movimiento</span><span /></div>
                <div className="tz-lista" key={f.fase + f.orden}>{visibles.slice(0, tope).map((c, i) => <Fila key={c.propietario_id + c.id} c={c} i={i} onAbrir={abrir} />)}</div>
                {visibles.length > tope && <div className="tz-ver-mas"><button type="button" className="btn sec" onClick={() => setPag({ firma, n: tope + TANDA })}>Ver {Math.min(TANDA, visibles.length - tope)} más</button></div>}
              </>
            )}
        </>
      )}
    </div>
  )
}

// Esqueleto del espacio de trabajo de un curso ajeno (la miga «Seguimiento» es real para poder volver).
function EsqueletoCurso({ onVolver }) {
  return (
    <div className="wrapx fade" aria-busy="true">
      <span className="asd-sr" role="status">Cargando el curso…</span>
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

// El contenido de un curso ajeno en el espacio de trabajo, todo en solo lectura (el servidor tampoco deja escribir). Se abre desde su trazabilidad.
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
  useAgrupacion(s)
  if (error) return <div className="wrapx fade"><div className="crumbs"><button className="lnk" onClick={onVolver}>Seguimiento</button></div><div className="msg bad" role="alert">{error}</div></div>
  if (!s) return <EsqueletoCurso onVolver={onVolver} />
  return (
    <Workspace key={propietario + id} s={s} tab={tab} setTab={setTab} unidadSel={unidadSel} setUnidadSel={setUnidadSel} recSel={recSel} setRecSel={setRecSel}
      aviso={aviso} onCambio={() => {}} onVolver={onVolver} onEditar={() => {}} esAdmin={false}
      consulta={{ propietario, docente: c.docente, disenador: c.disenador || '', estado: c.estado_diseno || null }} />
  )
}
