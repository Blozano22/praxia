import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api, conPropietario } from '../lib/api.js'
import { leerHash, ponerHash } from '../lib/hashEstado.js'
import { exportarCurso } from '../lib/seguimiento-exportar.js'
import { ESTADO_FASE, PARADO, ROLES, avanceFase, diasEntre, diasParado, duracion, duracionFase, escala, faseEvento, fechaCorta, fechaLarga, haceCuanto, mayuscula, mueve, nombreDeFase, nombresLargos, porCorregir, queHace, textoEvento, titular, tramos, ultimoMovimiento } from '../lib/trazabilidad.js'
import { useAgrupacion } from '../lib/useAgrupacion.js'
import { useConfirmar } from './Confirmar.jsx'
import ExportarSeguimiento from './ExportarSeguimiento.jsx'
import SinPlantillas, { cambiarExcepcion } from './SinPlantillas.jsx'
import Titulo from './Titulo.jsx'
import TrazaPersonas from './TrazaPersonas.jsx'
import TrazaUnidades from './TrazaUnidades.jsx'
import TrazaConversaciones from './TrazaConversaciones.jsx'
import TrazaHistorial from './TrazaHistorial.jsx'
import { Caras, Ico, conCodigos } from './traza-comun.jsx'

// «Ahora»: en qué va, quién lo tiene y las tres cifras que más se preguntan.
function Ahora({ d }) {
  const parado = diasParado(d), corregir = porCorregir(d), u = d.ultimo, ev = u && textoEvento(u, 1)
  const total = duracion(new Date(d.aprobado ? d.aprobado.en : Date.now()) - new Date(d.creado_en)), [n, ...que] = total.split(' ')
  return (
    <section className={'tz-ahora' + (d.aprobado ? ' ok' : '')} aria-label="Cómo va el curso">
      <svg className="tz-ola" viewBox="0 0 420 200" preserveAspectRatio="none" aria-hidden="true"><path d="M420 40C320 60 300 150 170 160S40 190 0 200h420z" /><path d="M420 90c-90 10-120 70-210 82S90 194 60 200h360z" /></svg>
      <div className="tz-ahora-tx">
        <small className="tz-ahora-rot">{d.aprobado ? 'Terminado' : 'Ahora'}</small>
        <h2>{titular(d)}</h2>
        {d.aprobado
          ? <p>Lo aprobó <b>{d.aprobado.por || 'el auditor de calidad'}</b> el {fechaLarga(d.aprobado.en)}</p>
          : (
            <ul className="tz-quien">
              {d.tiene.map((t) => (
                <li key={t.rol + t.motivo}>
                  {t.personas.length ? <Caras personas={t.personas} t={36} /> : <span className="tz-av-falta" aria-hidden="true"><Ico n="persona" t={17} /></span>}
                  <span className="tz-dos"><b>{t.personas.length ? nombresLargos(t.personas) : ROLES[t.rol]}</b><small>{queHace(t)}</small></span>
                </li>
              ))}
            </ul>
          )}
      </div>
      <dl className="tz-cifras">
        <div><dt>{d.aprobado ? 'De principio a fin' : 'Desde que se creó'}</dt><dd>{n === 'menos' ? '<1' : n}<small>{n === 'menos' ? 'hora' : que.join(' ')}</small></dd><p>Se creó el {fechaCorta(d.creado_en)}</p></div>
        <div className={parado >= PARADO ? 'aviso' : ''}>
          <dt>{parado >= PARADO ? 'Sin movimiento' : 'Último movimiento'}</dt>
          {parado >= PARADO ? <dd>{parado}<small>días</small></dd> : <dd className="tx">{mayuscula(haceCuanto(ultimoMovimiento(d)))}</dd>}
          {ev && <p>{u.actor ? u.actor + ' ' : ''}{conCodigos(ev.texto)}</p>}
        </div>
        <div className={corregir ? 'aviso' : ''}><dt>Correcciones</dt><dd>{corregir}<small>por atender</small></dd><p>{corregir ? [['docente', 'docente'], ['pedagogica', 'pedagógica'], ['calidad', 'de calidad']].filter(([k]) => d.cifras.correcciones[k]).map(([k, t]) => <span key={k}>{d.cifras.correcciones[k]} {t}</span>) : 'Todo al día'}</p></div>
      </dl>
    </section>
  )
}

// «Recorrido»: cada fase en su renglón sobre el mismo calendario, de la creación a hoy (o a la aprobación). Las rayitas de abajo son los movimientos de esa fase.
function Recorrido({ d }) {
  const ahora = new Date(), fin = d.aprobado ? d.aprobado.en : ahora
  const { pos, marcas } = escala(d.creado_en, fin, ahora)
  const rayas = useMemo(() => {
    const m = {}
    for (const e of d.historial) { const k = faseEvento(e), x = Math.round(pos(e.creado_en) * 2.5) / 2.5; (m[k] = m[k] || new Set()).add(x) }
    return m
  }, [d]) // eslint-disable-line react-hooks/exhaustive-deps
  const hay = (tono) => d.fases.some((f) => f.estado === tono && !f.sin_asignar)
  const aprox = d.fases.some((f) => f.aprox), sin = d.fases.some((f) => f.sin_asignar || f.espera_hasta)
  return (
    <section className="tz-caja" aria-labelledby="tz-recorrido">
      <header className="tz-caja-cab">
        <div><h2 id="tz-recorrido">Recorrido</h2><p>Cuánto tiempo ha pasado en cada fase.</p></div>
        <ul className="tz-leyenda" aria-hidden="true">{hay('hecha') && <li className="hecha">Terminada</li>}{hay('en_curso') && <li className="curso">En curso</li>}{hay('espera') && <li className="espera">Esperando más temas</li>}{sin && <li className="sin">Esperando que se asigne</li>}<li className="raya">Un movimiento</li></ul>
      </header>
      <div className="tz-gantt" style={{ '--filas': d.fases.length + 1 }}>
        <div className="tz-g-eje" aria-hidden="true">
          {marcas.map((m) => <span key={m.x} className="tz-g-marca" style={{ left: m.x + '%' }}>{m.texto}</span>)}
          <span className="tz-g-marca hoy">{d.aprobado ? 'Aprobado' : 'Hoy'}</span>
        </div>
        <div className="tz-g-lineas" aria-hidden="true">{marcas.map((m) => <i key={m.x} style={{ left: m.x + '%' }} />)}<i className="hoy" /></div>
        {d.fases.map((f, i) => {
          const nombre = nombreDeFase(f.clave), ts = tramos(f, ahora), abierta = f.estado === 'en_curso', fila = { gridRow: i + 2 }
          const a = ts.length ? pos(ts[0].desde) : 0, b = ts.length ? pos(ts[ts.length - 1].hasta) : 0
          const cuando = f.estado === 'pendiente' ? '' : fechaCorta(f.desde) + ' → ' + (f.hasta ? (f.aprox ? '≈ ' : '') + fechaCorta(f.hasta) : 'hoy')
          return (
            <div key={f.clave} className={'tz-g-fila ' + f.estado + (f.sin_asignar ? ' sin' : '')}>
              <div className="tz-g-nom" style={fila}><span className="tz-g-ico"><Ico n={f.clave} t={18} g={1.9} /></span><span className="tz-dos"><b>{nombre}</b><small>{avanceFase(f)}</small></span></div>
              <div className="tz-g-pista" style={fila} tabIndex={ts.length ? 0 : undefined} role={ts.length ? 'img' : undefined} aria-label={ts.length ? nombre + ': ' + cuando + ', ' + duracionFase(f) + '. ' + avanceFase(f) : undefined}>
                {ts.map((t, k) => { const x = pos(t.desde), w = pos(t.hasta) - x; return <span key={t.tono + t.desde} className={'tz-g-barra ' + t.tono + (k === 0 ? ' ini' : '') + (k === ts.length - 1 ? ' fin' : '') + (abierta && k === ts.length - 1 ? ' viva' : '')} style={{ left: x + '%', width: w + '%', '--d': i * 60 + 'ms' }} /> })}
                {ts.length > 0 && [...(rayas[f.clave] || [])].map((x) => <i key={x} className="tz-g-raya" style={{ left: x + '%' }} />)}
                {ts.length > 0 && (
                  <span className="tz-tip" style={{ left: 'clamp(120px,' + (a + b) / 2 + '%,calc(100% - 120px))' }} aria-hidden="true">
                    <b>{nombre}</b><span>{cuando}</span>
                    {f.espera_hasta && diasEntre(f.desde, f.espera_hasta) > 0 && <span>{duracion(new Date(f.espera_hasta) - new Date(f.desde))} esperando diseñador</span>}
                    {f.sin_asignar && <span>Esperando que se asigne a alguien</span>}
                    <span>{(rayas[f.clave] ? d.historial.filter((e) => faseEvento(e) === f.clave).length : 0) + ' movimientos'}</span>
                  </span>
                )}
              </div>
              <div className="tz-g-dur" style={fila}>{f.estado === 'pendiente' ? <span className="tz-no">—</span> : <><b>{duracionFase(f)}</b><small>{f.sin_asignar ? 'Sin asignar' : ESTADO_FASE[f.estado]}</small></>}</div>
            </div>
          )
        })}
      </div>
      {aprox && <p className="tz-nota">≈ La fecha en que terminó esa fase no se guardaba antes; se toma la del paso siguiente.</p>}
    </section>
  )
}

function Esqueleto() {
  return (
    <div role="status">
      <span className="asd-sr">Cargando el recorrido del curso…</span>
      <div aria-hidden="true">
        <div className="pl-sk tz-sk-titulo" /><div className="pl-sk tz-sk-ahora" />
        <div className="tz-gente">{[0, 1, 2, 3].map((i) => <div key={i}><span className="pl-sk tz-sk-linea" /><span className="pl-sk tz-sk-linea larga" /></div>)}</div>
        <div className="tz-caja">{[0, 1, 2, 3, 4].map((i) => <div key={i} className="tz-sk-barra"><span className="pl-sk" /><span className="pl-sk" style={{ marginLeft: i * 12 + '%', width: 34 - i * 3 + '%' }} /></div>)}</div>
      </div>
    </div>
  )
}

const PESTANAS = ['unidades', 'conversaciones', 'historial']
const REFRESCO = 60000

// La trazabilidad completa de un curso: quién lo hizo, por dónde pasó, cuánto tardó, quién aprobó cada cosa y lo que se conversó.
export default function TrazaCurso({ propietario, id, onVolver, onContenido, aviso }) {
  const [d, setD] = useState(null)
  const [error, setError] = useState('')
  const [noEsta, setNoEsta] = useState(false) // el curso se eliminó: no hay nada que reintentar
  const [pest, setPest] = useState(() => (PESTANAS.includes(leerHash('v')) ? leerHash('v') : 'unidades'))
  const [hilo, setHilo] = useState(() => leerHash('h') || '')
  const [persona, setPersona] = useState('') // «Historial» abierto con los movimientos de una persona
  const pestanas = useRef(null), cuando = useRef(0)
  useAgrupacion(d)
  const traer = useCallback(async () => {
    cuando.current = Date.now()
    const r = await api('GET', '/trazabilidad/' + encodeURIComponent(propietario) + '/' + encodeURIComponent(id))
    setD({ ...r, ultimo: r.historial.find(mueve) || null }); setError('')
    return r
  }, [propietario, id])
  const cargar = useCallback((callado) => {
    if (!callado) setError('')
    return traer().catch((e) => { setNoEsta(e.estado === 404); if (!callado) setError(e.message || 'No se pudo cargar el recorrido del curso.') })
  }, [traer])
  // «Pasar sin plantillas»: el servidor solo se lo manda a la administración, que no siempre puede abrir el contenido de un curso ajeno.
  const [confirmar, dialogo] = useConfirmar()
  const [cambiandoEx, setCambiandoEx] = useState(false)
  const alCambiarExcepcion = async (activo) => {
    try {
      const dicho = await cambiarExcepcion({ confirmar, api: (metodo, ruta, cuerpo) => api(metodo, conPropietario(ruta, propietario), cuerpo), id, activo, alEmpezar: () => setCambiandoEx(true) })
      if (dicho) { aviso(dicho); await cargar(true) }
    } catch (e) { aviso(e.message || 'No se pudo cambiar la excepción del curso.', { error: true }) }
    setCambiandoEx(false)
  }
  const exportar = async (formato) => exportarCurso(await traer(), { formato }) // con los datos de este momento; la pantalla queda igual de al día
  useEffect(() => { cargar() }, [cargar])
  // Al volver a la pestaña del navegador se pone al día sola, sin mover nada de sitio.
  useEffect(() => {
    const ver = () => { if (document.visibilityState === 'visible' && Date.now() - cuando.current > REFRESCO) cargar(true) }
    document.addEventListener('visibilitychange', ver)
    return () => document.removeEventListener('visibilitychange', ver)
  }, [cargar])
  useEffect(() => { if (location.hash.startsWith('#/seguimiento/')) ponerHash({ v: pest === 'unidades' ? '' : pest, h: pest === 'conversaciones' ? hilo : '' }) }, [pest, hilo])
  useEffect(() => { if (d) document.title = d.curso + ' · Seguimiento · Praxia' }, [d])
  const bajar = () => setTimeout(() => pestanas.current && pestanas.current.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60) // después de que la ventana de personas devuelva el foco
  const irAHilo = (clave) => { setHilo(clave); setPest('conversaciones'); bajar() }
  const verMovimientos = (nombre) => { setPersona(nombre); setPest('historial'); bajar() }

  return (
    <div className="wrapx fade tz">
      <nav className="crumbs" aria-label="Ubicación"><button type="button" className="lnk" onClick={onVolver}>Seguimiento</button>{d && <><span aria-hidden="true">›</span><b>{d.curso}</b></>}</nav>
      {error && <div className="msg bad tz-error" role="alert"><span>{error}</span>{!noEsta && <button type="button" className="btn sec sm" onClick={() => cargar()}>Reintentar</button>}{noEsta && <button type="button" className="btn sec sm" onClick={onVolver}>Ver todos los cursos</button>}</div>}
      {!d && !error && <Esqueleto />}
      {d && (
        <>
          <header className="tz-cabeza">
            <Titulo icono="curso"><h1>{d.curso}</h1><p className="lead">{[d.programa, d.nivel].filter(Boolean).join(' · ') || 'Sin programa'}</p></Titulo>
            <div className="tz-acciones">
              {onContenido && <button type="button" className="btn sec tz-abrir" onClick={onContenido}><Ico n="ojo" t={17} />Ver el contenido del curso</button>}
              <ExportarSeguimiento que="Todo el recorrido del curso, sin lo que se escribió en las conversaciones" generar={exportar} aviso={aviso} />
            </div>
          </header>
          <Ahora d={d} />
          <TrazaPersonas d={d} onMovimientos={verMovimientos} />
          {d.sinPlantillas && <SinPlantillas activo={d.sinPlantillas.activo} puede esperan={0} ocupado={cambiandoEx} onCambiar={alCambiarExcepcion} />}
          <Recorrido d={d} />
          <div className="tz-pestanas" ref={pestanas}>
            <div className="asd-tabs" role="group" aria-label="Detalle del curso">
              {[['unidades', 'Quién hizo qué', null], ['conversaciones', 'Conversaciones', d.conversaciones.length], ['historial', 'Historial', d.historial.length]].map(([k, t, n]) => (
                <button key={k} type="button" className={pest === k ? 'on' : ''} aria-pressed={pest === k} onClick={() => { setPest(k); setPersona('') }}>{t}{n != null && <> <span>{n}</span></>}</button>
              ))}
            </div>
          </div>
          {pest === 'unidades' && <TrazaUnidades d={d} onHilo={irAHilo} />}
          {pest === 'conversaciones' && <TrazaConversaciones hilos={d.conversaciones} reservadas={d.reservadas} elegido={hilo} onElegir={setHilo} />}
          {pest === 'historial' && <TrazaHistorial key={persona} d={d} persona={persona} onHilo={irAHilo} />}
          {d.desde && new Date(d.creado_en) < new Date(d.desde) && <p className="tz-nota pie">Praxia guarda cada paso con su persona desde el {fechaLarga(d.desde).split(',')[0]}. Lo anterior se reconstruyó con lo que estaba guardado: donde no se sabe quién o cuándo, se dice.</p>}
        </>
      )}
      {dialogo}
    </div>
  )
}
