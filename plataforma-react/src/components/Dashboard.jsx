import { useCallback, useMemo, useRef, useState } from 'react'
import { adjetivo, segunCurso } from '../lib/agrupacion.js'
import { api } from '../lib/api.js'
import Titulo from './Titulo.jsx'
import SolicitudesDiseno from './SolicitudesDiseno.jsx'
import { colorAv, iniciales } from './AsignacionDiseno.jsx'
import { useConfirmar } from './Confirmar.jsx'
import BuscarCurso, { coincideCurso } from './BuscarCurso.jsx'
import './dashboard.css'

const ESTADOS = {
  listo: ['ok', 'Documentos generados'],
  error: ['warn', 'Con error al generar'],
  pendiente: ['warn', 'Pendiente de generar'],
  sin: ['', 'Sin syllabus generado']
}

// Avance real de un curso en cuatro pasos. «hechos» = pasos seguidos ya cumplidos; «paso» es la pestaña del curso donde está lo pendiente.
const PASOS = ['Syllabus', 'Unidades', 'Guiones', 'Recursos H5P']
const archivosDe = (s, d) => ((s.guionesUnidad || {})[d.unidad] || {}).archivos || []
function avance(s) {
  const docs = s.syllabus.documentos
  const falta = (hechos, paso, detalle) => ({ hechos, paso, texto: segunCurso(s, 'Paso ' + (hechos + 1) + ' de 4 · ' + PASOS[hechos]) + ': ' + detalle })
  if (!s.syllabusUrl) return falta(0, 'syllabus', 'falta el enlace')
  const aprobados = docs.filter((d) => d.aprobado).length
  if (!docs.length || aprobados < docs.length) return falta(1, 'docs', docs.length ? aprobados + ' de ' + docs.length + ' ' + adjetivo(s, 'aprobadas') : 'sin documentos')
  const archivos = docs.flatMap((d) => archivosDe(s, d))
  const listos = archivos.filter((a) => a.aprobado).length
  const sin = docs.filter((d) => !archivosDe(s, d).length).length
  if (sin || listos < archivos.length) return falta(2, 'unidades', !archivos.length ? 'sin generar' : listos < archivos.length ? listos + ' de ' + archivos.length + ' aprobados' : segunCurso(s, sin === 1 ? 'falta 1 unidad' : 'faltan ' + sin + ' unidades'))
  const h = s._avance || {}
  if (!(h.total > 0 && h.listos === h.total)) return falta(3, 'matrices', h.total ? h.listos + ' de ' + h.total : 'sin generar')
  return { hechos: 4, paso: 'matrices', texto: 'Todo listo' }
}
const pasoPendiente = (s) => avance(s).paso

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
        <div className="pl-sk db2-sk-nuevo" />
      </div>
      <div className="asd-buscar db2-buscar" aria-hidden="true"><div className="pl-sk db2-sk-busca" /></div>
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
                <div className="db2-seg">{[0, 1, 2, 3].map((k) => <i key={k} className="pl-sk" />)}</div>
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
  // La primera carga la pide «SolicitudesDiseno» (con onCambio) al entrar y cada vez que cambia la lista: aquí no se repite.
  const cargarDiseno = useCallback(() => api('GET', '/diseno').then((f) => setDiseno(Object.fromEntries(f.map((x) => [x.proyecto_id, x])))).catch(() => {}), [])
  const [confirmar, dialogo] = useConfirmar()
  const [borrando, setBorrando] = useState('') // id del curso que se está eliminando
  const [falloBorrar, setFalloBorrar] = useState(null) // { id, texto }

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
  const visibles = lista.filter((s) => (!filtraDiseno || diseno[s.id]) && (prog === 'todos' || s.programa === prog) && coincideCurso(s, q))
  const porRevisar = lista.find((s) => s.syllabus.estado === 'error' || s.syllabus.estado === 'pendiente')

  const tot = (f) => visibles.reduce((a, s) => a + f(s), 0)
  const resumen = [
    visibles.length + (visibles.length === 1 ? ' syllabus' : ' syllabus'),
    new Set(visibles.map((s) => s.programa)).size + ' programas',
    tot((s) => s.syllabus.documentos.length) + ' documentos por unidad',
    tot((s) => (s._avance || {}).listos || 0) + ' recursos H5P listos'
  ].join(' · ')

  const eliminar = async (s) => {
    const unidades = s.syllabus.documentos.length
    const guiones = Object.values(s.guionesUnidad || {}).reduce((n, u) => n + ((u && u.archivos) || []).length, 0)
    const recursos = ((s._avance || {}).total || 0) + s.recursos.length
    if (!(await confirmar({
      titulo: '¿Eliminar «' + s.curso + '»?',
      texto: 'Se borra el curso completo de Praxia y no se puede deshacer. Se pierden:',
      items: [segunCurso(s, unidades + (unidades === 1 ? ' unidad' : ' unidades')), guiones + (guiones === 1 ? ' guion' : ' guiones'), recursos + (recursos === 1 ? ' recurso' : ' recursos')],
      tono: 'peligro', textoConfirmar: 'Eliminar curso'
    }))) return
    setBorrando(s.id); setFalloBorrar(null)
    try { await onEliminar(s) } catch (e) { setFalloBorrar({ id: s.id, texto: (e && e.message) || 'inténtelo de nuevo.' }) } finally { setBorrando('') }
  }

  return (
    <div className="wrapx fade">
      {dialogo}
      <div className="db2-cab">
        <Titulo icono="inicio">
          <h1>{prog === 'todos' ? 'Mis syllabus' : prog}</h1>
          <p className="lead">{resumen}</p>
        </Titulo>
        <button className="btn gold db2-nuevo" onClick={onNuevo}>＋ Nuevo curso</button>
      </div>

      {porRevisar && (
        <div className="db2-aviso">
          <span><b>Le falta un paso:</b> «{porRevisar.curso}» {porRevisar.syllabus.estado === 'error' ? 'terminó con error al generar.' : 'está pendiente de generar.'}</span>
          <button className="btn sm" onClick={() => onAbrir(porRevisar.id, pasoPendiente(porRevisar))}>Continuar donde quedó</button>
        </div>
      )}

      <SolicitudesDiseno lista={lista} diseno={diseno} onAbrir={onAbrir} onCambio={cargarDiseno} onVerDiseno={verDiseno} />

      {lista.length > 0 && <div className="asd-buscar db2-buscar" ref={chipsRef}><BuscarCurso valor={q} onCambiar={setQ} n={visibles.length} /></div>}
      <div className="db2-progs">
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
              const av = avance(s)
              const listo = av.hechos === 4
              return (
                <div className="db2-fila" key={s.id}>
                  <div className="db2-nom"><b>{s.curso}</b><small>{s.programa} · {new Date(s.creado).toLocaleDateString()}</small></div>
                  <div className="db2-av">
                    <div className="db2-seg">{PASOS.map((p, i) => <i key={p} className={i < av.hechos ? 'on' : ''} />)}</div>
                    <small>{av.texto}</small>
                  </div>
                  <div className="db2-est"><span className={'pill ' + cls}>{txt}</span>{diseno[s.id] && <EstadoDiseno d={diseno[s.id]} />}</div>
                  <div className="db2-acc">
                    <button className="btn sm" onClick={() => onAbrir(s.id, av.paso)}>{listo ? 'Abrir' : 'Continuar'}</button>
                    <button className="btn danger sm" aria-label={'Eliminar ' + s.curso} disabled={borrando === s.id} onClick={() => eliminar(s)}>{borrando === s.id ? 'Eliminando…' : 'Eliminar'}</button>
                  </div>
                  {falloBorrar && falloBorrar.id === s.id && <div className="msg bad" role="alert" style={{ gridColumn: '1 / -1', margin: 0 }}>No se pudo eliminar este curso: {falloBorrar.texto}</div>}
                </div>
              )
            })}
            {visibles.length === 0 && (
              <div className="db2-vacio">
                <div>{q.trim() ? 'Ningún curso' + (prog !== 'todos' || filtraDiseno ? ' de este filtro' : '') + ' coincide con «' + q.trim() + '».' : 'No hay cursos con estos filtros.'}</div>
                <button type="button" className="btn sec sm" onClick={() => { setQ(''); setProg('todos'); setSoloDiseno(false) }}>Ver todos los cursos</button>
              </div>
            )}
          </div></div>
        </div>
      )}
    </div>
  )
}
