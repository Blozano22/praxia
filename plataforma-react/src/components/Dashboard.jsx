import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api } from '../lib/api.js'
import Titulo from './Titulo.jsx'
import SolicitudesDiseno from './SolicitudesDiseno.jsx'
import { colorAv, iniciales } from './AsignacionDiseno.jsx'

const ESTADOS = {
  listo: ['ok', 'Documentos generados'],
  error: ['warn', 'Con error al generar'],
  pendiente: ['warn', 'Pendiente de generar'],
  sin: ['', 'Sin syllabus generado']
}

// Avance de un syllabus en tres pasos: enviado, documentos por unidad generados, recursos creados.
const PASOS = ['Syllabus enviado', 'Documentos generados', 'Recursos creados']
const avance = (s) => {
  const n = 1 + (s.syllabus.estado === 'listo' && s.syllabus.documentos.length ? 1 : 0) + (s.recursos.length ? 1 : 0)
  return n
}

// Pill corta del estado de diseño (sin nombres) y, si está asignado, pila de avatares de los diseñadores.
const DISENO = { en_diseno: ['espera', 'En diseño'], asignado: ['asignado', 'Asignado'] }
const MAX_CARAS = 3
function EstadoDiseno({ d }) {
  const [cls, txt] = DISENO[d.estado] || ['revision', 'Revisión solicitada']
  const nombres = d.estado === 'asignado' && d.disenador ? d.disenador.split(', ') : []
  const resto = nombres.slice(MAX_CARAS)
  return (
    <span className="db2-dis">
      <span className={'pill db2-pd ' + cls}>{txt}</span>
      {nombres.length > 0 && (
        <span className="db2-avs" role="img" aria-label={(nombres.length === 1 ? 'Diseñador: ' : 'Diseñadores: ') + nombres.join(', ')}>
          {nombres.slice(0, MAX_CARAS).map((n) => <span key={n} className="db2-cara" style={colorAv(n)} title={n}>{iniciales(n)}</span>)}
          {resto.length > 0 && <span className="db2-cara db2-cara-mas" title={resto.join(', ')}>+{resto.length}</span>}
        </span>
      )}
    </span>
  )
}

// Esqueleto con la misma forma que el Dashboard mientras llega la lista de cursos.
const ANCHOS_SK = ['62%', '48%', '70%', '55%', '66%']
export function DashboardEsqueleto({ filas = 5 }) {
  return (
    <div className="wrapx fade" aria-busy="true" aria-label="Cargando sus cursos" role="status">
      <div className="db2-cab">
        <Titulo icono="inicio">
          <div className="pl-sk pl-sk-txt db2-sk-h1" />
          <div className="pl-sk pl-sk-txt db2-sk-lead" />
        </Titulo>
        <div className="pl-sk db2-sk-busca" />
        <div className="pl-sk db2-sk-nuevo" />
      </div>
      <div className="db2-progs" aria-hidden="true">
        {[84, 110, 96].map((w, i) => <span key={i} className="pl-sk pl-sk-pill" style={{ width: w, height: 42 }} />)}
      </div>
      <div className="db2-tabla" aria-hidden="true">
        <div className="db2-scroll"><div className="db2-min">
          <div className="db2-fila db2-cabt"><span>Syllabus</span><span>Avance</span><span>Estado</span><span>Acciones</span></div>
          {Array.from({ length: filas }, (_, i) => (
            <div className="db2-fila" key={i}>
              <div className="db2-nom">
                <div className="pl-sk pl-sk-txt db2-sk-nom" style={{ width: ANCHOS_SK[i % ANCHOS_SK.length] }} />
                <div className="pl-sk pl-sk-txt db2-sk-sub" />
              </div>
              <div className="db2-av">
                <div className="db2-seg">{[0, 1, 2].map((k) => <i key={k} className="pl-sk" />)}</div>
                <div className="pl-sk pl-sk-txt db2-sk-sub" style={{ width: '80%' }} />
              </div>
              <span><span className="pl-sk pl-sk-pill db2-sk-estado" /></span>
              <div className="db2-acc">
                <span className="pl-sk pl-sk-btn db2-sk-acc" />
                <span className="pl-sk pl-sk-btn db2-sk-acc" />
              </div>
            </div>
          ))}
        </div></div>
      </div>
    </div>
  )
}

export default function Dashboard({ lista, onNuevo, onAbrir, onEliminar }) {
  const [prog, setProg] = useState('todos')
  const [q, setQ] = useState('')
  const [diseno, setDiseno] = useState({}) // estado de diseño por curso: sin entrada = lo tiene el docente
  const cargarDiseno = useCallback(() => api('GET', '/diseno').then((f) => setDiseno(Object.fromEntries(f.map((x) => [x.proyecto_id, x])))).catch(() => {}), [])
  useEffect(() => { cargarDiseno() }, [lista.length, cargarDiseno])
  const [seguro, setSeguro] = useState('') // id del syllabus que espera la segunda pulsación para eliminarse

  const programas = useMemo(() => {
    const m = new Map()
    lista.forEach((s) => m.set(s.programa, (m.get(s.programa) || 0) + 1))
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]))
  }, [lista])
  const [soloDiseno, setSoloDiseno] = useState(false)
  const chipsRef = useRef(null)
  const nDiseno = lista.filter((s) => diseno[s.id]).length
  const filtraDiseno = soloDiseno && nDiseno > 0
  // «Ver en la tabla»: muestra todos los enviados a diseño (sin programa ni búsqueda) y lleva a la tabla.
  const verDiseno = () => {
    setSoloDiseno(true); setProg('todos'); setQ('')
    chipsRef.current?.scrollIntoView({ block: 'start' })
  }
  const busca = q.trim().toLowerCase()
  const visibles = lista.filter((s) => (!filtraDiseno || diseno[s.id]) && (prog === 'todos' || s.programa === prog) && (!busca || (s.curso + ' ' + s.programa).toLowerCase().includes(busca)))
  const porRevisar = lista.find((s) => s.syllabus.estado === 'error' || s.syllabus.estado === 'pendiente')

  const tot = (f) => visibles.reduce((a, s) => a + f(s), 0)
  const resumen = [
    visibles.length + (visibles.length === 1 ? ' syllabus' : ' syllabus'),
    new Set(visibles.map((s) => s.programa)).size + ' programas',
    tot((s) => s.syllabus.documentos.length) + ' documentos por unidad',
    tot((s) => s.recursos.length) + ' recursos creados'
  ].join(' · ')

  const eliminar = (s) => {
    if (seguro !== s.id) { setSeguro(s.id); setTimeout(() => setSeguro((v) => (v === s.id ? '' : v)), 3000); return }
    setSeguro('')
    onEliminar(s)
  }

  return (
    <div className="wrapx fade">
      <div className="db2-cab">
        <Titulo icono="inicio">
          <h1>{prog === 'todos' ? 'Mis syllabus' : prog}</h1>
          <p className="lead">{resumen}</p>
        </Titulo>
        <label className="pl2-busca">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M20 20l-4-4" /></svg>
          <input aria-label="Buscar un syllabus" placeholder="Buscar un syllabus" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        <button className="btn gold db2-nuevo" onClick={onNuevo}>＋ Nuevo curso</button>
      </div>

      {porRevisar && (
        <div className="db2-aviso">
          <span><b>Le falta un paso:</b> «{porRevisar.curso}» {porRevisar.syllabus.estado === 'error' ? 'terminó con error al generar.' : 'está pendiente de generar.'}</span>
          <button className="btn sm" onClick={() => onAbrir(porRevisar.id)}>Continuar donde quedó</button>
        </div>
      )}

      <SolicitudesDiseno lista={lista} diseno={diseno} onAbrir={onAbrir} onCambio={cargarDiseno} onVerDiseno={verDiseno} />

      <div className="db2-progs" ref={chipsRef}>
        <button className={prog === 'todos' && !filtraDiseno ? 'on' : ''} onClick={() => { setProg('todos'); setSoloDiseno(false) }}>Todos <span>· {lista.length}</span></button>
        {programas.map(([p, n]) => <button key={p} className={prog === p ? 'on' : ''} onClick={() => setProg(p)}>{p} <span>· {n}</span></button>)}
        {nDiseno > 0 && <button type="button" className={'db2-f-dis' + (filtraDiseno ? ' on' : '')} aria-pressed={filtraDiseno} onClick={() => setSoloDiseno(!filtraDiseno)}>En diseño <span>· {nDiseno}</span></button>}
      </div>


      {lista.length === 0 && (
        <div className="drop" style={{ marginTop: 18 }}>
          <h2>Aún no hay cursos</h2>
          <p>Pulse «Nuevo curso» para empezar: puede crear las unidades desde el syllabus o continuar con unidades que ya existen.</p>
        </div>
      )}

      {lista.length > 0 && (
        <div className="db2-tabla">
          <div className="db2-scroll"><div className="db2-min">
            <div className="db2-fila db2-cabt"><span>Syllabus</span><span>Avance</span><span>Estado</span><span>Acciones</span></div>
            {visibles.map((s) => {
              const [cls, txt] = ESTADOS[s.syllabus.estado] || ESTADOS.sin
              const n = avance(s)
              const listo = n === 3
              return (
                <div className="db2-fila" key={s.id}>
                  <div className="db2-nom"><b>{s.curso}</b><small>{s.programa} · {new Date(s.creado).toLocaleDateString()}</small></div>
                  <div className="db2-av">
                    <div className="db2-seg">{PASOS.map((p, i) => <i key={p} className={i < n ? 'on' : ''} />)}</div>
                    <small>{listo ? 'Todo listo' : `Paso ${n} de 3 · ${PASOS[n - 1]}`}{s.syllabus.documentos.length ? ` · ${s.syllabus.documentos.length} unidades` : ''}</small>
                  </div>
                  <div className="db2-est"><span className={'pill ' + cls}>{txt}</span>{diseno[s.id] && <EstadoDiseno d={diseno[s.id]} />}</div>
                  <div className="db2-acc">
                    <button className="btn sm" onClick={() => onAbrir(s.id)}>{listo ? 'Abrir' : 'Continuar'}</button>
                    <button className={'btn danger sm' + (seguro === s.id ? ' sure' : '')} aria-label={'Eliminar ' + s.curso} onClick={() => eliminar(s)}>{seguro === s.id ? '¿Seguro?' : 'Eliminar'}</button>
                  </div>
                </div>
              )
            })}
            {visibles.length === 0 && <div className="db2-vacio">No hay syllabus con esa búsqueda. Pruebe con otra palabra o elija «Todos».</div>}
          </div></div>
        </div>
      )}
    </div>
  )
}
