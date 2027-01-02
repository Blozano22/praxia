import { useMemo, useState } from 'react'
import { ORDEN_FASES, PARADO, conCorrecciones, diasParado, faseEvento, fechaCorta, fechaLarga, hora, mayuscula, nombreDeFase, nombreDia, porDias, textoEvento, textoLinea } from '../lib/trazabilidad.js'
import { ArteVacio } from './AsignacionDiseno.jsx'
import { Ico, Selector, conCodigos } from './traza-comun.jsx'

// «Historial»: paso a paso, del más nuevo al más viejo, y abre con todo. «Lo importante» deja fuera las ediciones, las generaciones y los mensajes sueltos, menos los videos y lo que se hizo para atender una corrección.
const importante = (e) => e.corrige || !['trabajo', 'mensaje'].includes(textoEvento(e).tono) || /_list[ao]s$|^videos?_/.test(e.tipo)
const PAUSA = 3 // días seguidos sin nada desde los que se marca la pausa
const TANDA = 40, CODIGOS = 8

// La conversación donde está el mensaje de un paso (misma clave que arma el servidor).
const claveHilo = (e) => (/^correccion_/.test(e.tipo) ? 'c-' + (e.datos || {}).correccion_id : /^(aud_chat|temas_)/.test(e.tipo) ? 'u' + e.nivel + '-' + e.unidad : 'r' + e.nivel + '-' + e.recurso_id)

// «15 de diciembre» y debajo «Martes»; para hoy y ayer, la fecha va debajo.
const Dia = ({ v }) => { const [a, b] = nombreDia(v).split(', '); return <h3>{b ? mayuscula(b) : a}<small>{b ? a : fechaCorta(v)}</small></h3> }

function Linea({ l, hilos, onHilo }) {
  const [todos, setTodos] = useState(false)
  const t = textoLinea(l), { codigos } = t
  const clave = l.texto && claveHilo(l)
  return (
    <li className={'tz-h-linea ' + t.tono}>
      <span className="tz-h-ico" aria-hidden="true"><Ico n={t.icono} t={16} g={2.1} /></span>
      <div className="tz-h-tx">
        <p>{l.actor && <b>{l.actor} </b>}{conCodigos(t.texto)}{t.aparte && <span className="tz-h-aparte"> · {t.aparte}</span>}</p>
        {codigos.length > 0 && <span className="tz-h-codigos">{(todos ? codigos : codigos.slice(0, CODIGOS)).map((c, i) => <span key={c + i}>{c}</span>)}{!todos && codigos.length > CODIGOS && <button type="button" onClick={() => setTodos(true)}>y {codigos.length - CODIGOS} más</button>}</span>}
        {l.falta && <span className="tz-h-falta">{codigos.length ? 'Falta devolverlos al auditor' : 'Falta devolverlo al auditor'}</span>}
        {l.texto && <blockquote>{l.texto}{hilos.has(clave) && <button type="button" onClick={() => onHilo(clave)}>Ver la conversación</button>}</blockquote>}
      </div>
      <span className="tz-h-fase">{nombreDeFase(t.fase, 'corto')}</span>
      <time dateTime={l.creado_en} title={fechaLarga(l.creado_en)}>{hora(l.creado_en)}</time>
    </li>
  )
}

// persona: abre con todos los movimientos de esa persona.
export default function TrazaHistorial({ d: curso, persona = '', onHilo }) {
  const d = useMemo(() => ({ ...curso, historial: conCorrecciones(curso.historial) }), [curso])
  const [todo, setTodo] = useState(true)
  const [fase, setFase] = useState('')
  const [quien, setQuien] = useState(persona)
  const [tope, setTope] = useState(TANDA)
  const hilos = useMemo(() => new Set(d.conversaciones.map((h) => h.clave)), [d])
  const personas = useMemo(() => [...new Set(d.historial.map((e) => e.actor).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es')), [d])
  const nImportantes = useMemo(() => d.historial.filter(importante).length, [d])
  const filtrado = useMemo(() => d.historial.filter((e) => (todo || importante(e)) && (!fase || faseEvento(e) === fase) && (!quien || e.actor === quien)), [d, todo, fase, quien])
  const dias = useMemo(() => porDias(filtrado), [filtrado])
  const lineas = dias.reduce((n, x) => n + x.lineas.length, 0), parado = diasParado(d)
  // Las pausas solo se marcan con todo a la vista: con un filtro puesto no serían pausas de verdad.
  const verPausas = todo && !fase && !quien
  let quedan = tope
  const cambiar = (f) => (v) => { f(v); setTope(TANDA) }
  return (
    <section className="tz-caja tz-historial" aria-label="Historial del curso">
      <div className="tz-h-barra">
        <div className="asd-tabs" role="group" aria-label="Cuánto detalle ver">
          <button type="button" className={todo ? 'on' : ''} aria-pressed={todo} onClick={() => cambiar(setTodo)(true)}>Todo <span>{d.historial.length}</span></button>
          <button type="button" className={todo ? '' : 'on'} aria-pressed={!todo} onClick={() => cambiar(setTodo)(false)}>Lo importante <span>{nImportantes}</span></button>
        </div>
        <span className="tz-h-filtros">
          <Selector etiqueta="Fase" valor={fase} onCambiar={cambiar(setFase)} className={fase ? 'on' : ''}><option value="">Todas las fases</option>{ORDEN_FASES.map((k) => <option key={k} value={k}>{nombreDeFase(k)}</option>)}</Selector>
          <Selector etiqueta="Persona" valor={quien} onCambiar={cambiar(setQuien)} className={quien ? 'on' : ''}><option value="">Todas las personas</option>{personas.map((p) => <option key={p} value={p}>{p}</option>)}</Selector>
        </span>
      </div>
      {!dias.length && <div className="asd-vacio"><ArteVacio /><b>Sin pasos con ese filtro</b><button type="button" className="btn sec" onClick={() => { setTodo(true); setFase(''); setQuien('') }}>Ver todo el historial</button></div>}
      {verPausas && parado >= PAUSA && <p className={'tz-h-pausa' + (parado >= PARADO ? ' larga' : '')}><Ico n="pausa" t={14} g={2.6} />Lleva {parado} días sin movimiento</p>}
      {dias.map((x) => {
        if (quedan <= 0) return null
        const van = x.lineas.slice(0, quedan); quedan -= van.length
        return (
          <div key={x.dia} className="tz-h-dia">
            <Dia v={x.dia} />
            <ol>{van.map((l) => <Linea key={l.id} l={l} hilos={hilos} onHilo={onHilo} />)}</ol>
            {verPausas && x.pausa >= PAUSA && quedan > 0 && <p className={'tz-h-pausa' + (x.pausa >= PARADO ? ' larga' : '')}><Ico n="pausa" t={14} g={2.6} />{x.pausa} días sin movimiento</p>}
          </div>
        )
      })}
      {lineas > tope && <div className="tz-ver-mas"><button type="button" className="btn sec" onClick={() => setTope(tope + TANDA)}>Ver más pasos</button></div>}
    </section>
  )
}
