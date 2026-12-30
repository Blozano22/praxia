// Revisión de un video antes de generarlo (servidor/src/videos/auditoria.js): la página del servicio de videos en un marco y, al lado, las correcciones.
// AuditarVideo: el auditor lo ve (sin poder cambiarlo), escribe notas por diapositiva o del video completo, marca capturas y lo devuelve o lo aprueba.
// RevisarVideo: quien hace los videos lo edita, lo manda a auditoría, atiende lo que le pidieron y, con las dos aprobaciones, lo genera.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { api, conPropietario } from '../lib/api.js'
import { conImagen, useCapturas } from '../lib/capturas.js'
import { useFocoDialogo } from '../lib/foco.js'
import { vistaGuion } from '../lib/guion.js'
import { avisar, useAlNotificar } from '../lib/notificaciones.js'
import { RAPIDOS } from '../lib/partes-auditoria.js'
import { cuantos, paraDiseno } from '../lib/revision-visual.js'
import { AUDITOR, RAPIDOS_VOZ, chipVideo, cuentaNotas } from '../lib/auditoria-videos.js'
import { useConfirmar } from './Confirmar.jsx'
import RevisionVisual from './RevisionVisual.jsx'
import './editor-recurso.css'
import './auditoria-unidades.css'
import './revision-video.css'

const Ico = ({ d, t = 16 }) => <svg width={t} height={t} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
const D = {
  volver: 'M19 12H5M11 18l-6-6 6-6', check: 'M5 12.5l4.5 4.5L19 7', enviar: 'M22 2L11 13M22 2l-7 20-4-9-9-4z', imagen: 'M3 5h18v14H3zM3 16l5-5 4 4 3-3 6 6M15.5 9.5h.01', regresar: 'M3 12a9 9 0 109-9 9 9 0 00-7 3.4L3 8M3 3v5h5',
  editar: 'M12 20h9M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z', basura: 'M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14', play: 'M7 4.5v15l12-7.5z', reloj: 'M12 7v5l3.5 2M12 3a9 9 0 100 18 9 9 0 000-18z', mas: 'M12 5v14M5 12h14', guion: 'M14 3H6v18h12V7zM14 3v4h4M9 12h6M9 16h6', fuera: 'M14 3h7v7M21 3l-9 9M10 5H5a2 2 0 00-2 2v12a2 2 0 002 2h12a2 2 0 002-2v-5', cerrar: 'M6 6l12 12M18 6L6 18'
}
const ESTADO = { nuevo: ['sin', 'Sin enviar'], pendiente: ['correccion', 'Por corregir'], hecho: ['corregido', 'Corregida'], cerrado: ['aprobado', 'Quedó bien'], reabierto: ['correccion', 'Se devuelve'] }
const nada = () => {}

// La página del servicio dice qué diapositiva se está viendo y se le puede pedir otra.
function useDiapositiva() {
  const marco = useRef(null)
  const [donde, setDonde] = useState(null) // { n, i, total, titulo }
  const decir = useCallback((x) => { const w = marco.current && marco.current.contentWindow; if (w) w.postMessage(x, '*') }, [])
  useEffect(() => {
    const f = (e) => { if (marco.current && e.source === marco.current.contentWindow && e.data && e.data.tipo === 'diepo-diapositiva' && Number.isInteger(e.data.i)) setDonde({ n: e.data.n, i: e.data.i, total: e.data.total, titulo: String(e.data.titulo || '') }) }
    window.addEventListener('message', f)
    return () => window.removeEventListener('message', f)
  }, [])
  return { marco, donde, ir: useCallback((n, i) => decir({ tipo: 'diepo-ir', n, i }), [decir]), preguntar: useCallback(() => decir({ tipo: 'diepo-donde' }), [decir]) }
}
const lugar = (x) => (x.i == null ? 'Todo el video' : 'Diapositiva ' + (x.i + 1) + (x.titulo ? ' · ' + x.titulo : ''))

function Escribir({ inicial = '', etiqueta, boton, onListo, onCancelar }) {
  const [v, setV] = useState(inicial), ref = useRef(null)
  useEffect(() => { ref.current.focus(); ref.current.setSelectionRange(v.length, v.length) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const listo = () => { if (v.trim()) onListo(v.trim()) }
  return (
    <form className="rvv-escribir" onSubmit={(e) => { e.preventDefault(); listo() }} onClick={(e) => e.stopPropagation()}>
      <textarea ref={ref} value={v} rows={3} maxLength={1000} placeholder={etiqueta} aria-label={etiqueta} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); listo() } if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onCancelar() } }} />
      <div><button type="button" className="er-b er-b-s" onClick={onCancelar}>Cancelar</button><button type="submit" className="er-b er-b-s pri" disabled={!v.trim()}>{boton}</button></div>
    </form>
  )
}

// Una nota. rol: 'auditor' | 'diseno'; miTurno: puede moverla ahora. cambiar(nota, cuerpo), borrar(nota).
function Nota({ x, rol, miTurno, aqui, onIr, cambiar, borrar, ocupado }) {
  const [modo, setModo] = useState('')
  const auditor = rol === 'auditor', [clase, texto] = ESTADO[x.estado]
  const b = (t, icono, f, cls = '') => <button type="button" className={'er-b er-b-s ' + cls} disabled={ocupado} onClick={f}>{icono && <Ico d={D[icono]} t={14} />}{t}</button>
  const listo = (cuerpo) => { setModo(''); cambiar(x, cuerpo) }
  return (
    <li className={'rvv-nota e-' + x.estado + (aqui ? ' aqui' : '')}>
      <header>
        {x.i == null ? <b>Todo el video</b> : <button type="button" className="rvv-ir" title="Ver esa diapositiva" onClick={() => onIr(x)}>{lugar(x)}</button>}
        <span className={'aud-chip ' + clase}>{texto}</span>
      </header>
      {modo === 'editar' ? <Escribir inicial={x.texto} etiqueta="Diga qué hay que cambiar" boton="Guardar" onCancelar={() => setModo('')} onListo={(t) => listo({ texto: t })} /> : <p>{x.texto}</p>}
      {x.hilo.length > 0 && <div className="rvv-hilo">{x.hilo.map((h, k) => <div key={k}><b>{h.autor}</b><p>{h.texto}</p></div>)}</div>}
      {modo === 'devolver' && <Escribir etiqueta="Diga qué falta para que quede bien" boton="Devolver" onCancelar={() => setModo('')} onListo={(t) => listo({ estado: 'reabierto', motivo: t })} />}
      {modo === 'responder' && <Escribir etiqueta="Diga qué hizo (opcional para el auditor)" boton="Responder y marcar corregida" onCancelar={() => setModo('')} onListo={(t) => listo({ estado: 'hecho', respuesta: t })} />}
      {miTurno && !modo && (
        <footer>
          {auditor && x.estado === 'nuevo' && <>{b('Editar', 'editar', () => setModo('editar'))}{b('Eliminar', 'basura', () => borrar(x), 'mal')}</>}
          {auditor && ['hecho', 'pendiente'].includes(x.estado) && <>{b('Quedó bien', 'check', () => listo({ estado: 'cerrado' }), 'pri')}{b('Todavía no', 'regresar', () => setModo('devolver'))}</>}
          {auditor && x.estado === 'cerrado' && b('Volver a revisar', 'regresar', () => listo({ estado: 'hecho' }))}
          {auditor && x.estado === 'reabierto' && b('Ya quedó bien', 'check', () => listo({ estado: 'cerrado' }))}
          {!auditor && x.estado === 'pendiente' && <>{b('Ya la corregí', 'check', () => listo({ estado: 'hecho' }), 'pri')}{b('Responder', '', () => setModo('responder'))}</>}
          {!auditor && x.estado === 'hecho' && b('Falta corregirla', 'regresar', () => listo({ estado: 'pendiente' }))}
        </footer>
      )}
    </li>
  )
}
// Las que hay que atender van primero; dentro de cada grupo, en el orden del video.
const PESO = { auditor: { hecho: 0, pendiente: 0, nuevo: 1, reabierto: 1, cerrado: 2 }, diseno: { pendiente: 0, hecho: 1, cerrado: 2 } }
const ordenar = (notas, rol) => [...notas].sort((a, b) => (PESO[rol][a.estado] ?? 1) - (PESO[rol][b.estado] ?? 1))

function NotaNueva({ donde, crear, ocupado, conVoz }) {
  const [texto, setTexto] = useState('')
  const [todo, setTodo] = useState(false)
  const [fija, setFija] = useState(null) // la diapositiva en que empezó a escribir: pasar a otra no cambia de cuál habla
  const sobre = fija || donde
  const escribir = (t) => { if (!texto.trim() && t.trim()) setFija(donde); if (!t.trim()) setFija(null); setTexto(t) }
  const general = todo || !sobre
  const listo = async () => { if (texto.trim() && await crear({ ...(general ? {} : { n: sobre.n, i: sobre.i, titulo: sobre.titulo }), texto: texto.trim() })) { setTexto(''); setFija(null) } }
  return (
    <form className="rvv-nueva" onSubmit={(e) => { e.preventDefault(); listo() }}>
      <div className="rvv-sobre" role="group" aria-label="De qué es la nota">
        <button type="button" aria-pressed={!general} disabled={!sobre} onClick={() => setTodo(false)}>{sobre ? 'Diapositiva ' + (sobre.i + 1) : 'Diapositiva'}</button>
        <button type="button" aria-pressed={general} onClick={() => setTodo(true)}>Todo el video</button>
      </div>
      <textarea value={texto} rows={3} maxLength={2000} placeholder="Escriba qué hay que cambiar" aria-label={'Nota sobre ' + (general ? 'todo el video' : lugar(sobre))} onChange={(e) => escribir(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); listo() } }} />
      <div className="rvv-rapidos" role="group" aria-label="Textos rápidos">{[...(conVoz ? RAPIDOS_VOZ : []), ...RAPIDOS.video].map((r) => <button key={r} type="button" onClick={() => escribir((texto.trim() ? texto.trimEnd() + '. ' : '') + r)}>{r}</button>)}</div>
      <button type="submit" className="er-b er-b-s pri" disabled={!texto.trim() || ocupado}><Ico d={D.mas} t={14} />Agregar la nota</button>
    </form>
  )
}

// La ventana: cabecera, página del servicio y panel de correcciones.
function Ventana({ etiqueta, codigo, titulo, chip, acciones, avisos, url, version, marco, alCargar, panel, onCerrar, volver }) {
  const caja = useRef(null)
  useFocoDialogo(caja)
  return createPortal(
    <div ref={caja} className="rvv" role="dialog" aria-modal="true" aria-label={etiqueta} onKeyDown={(e) => { if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); onCerrar() } }}>
      <header className="er-cab">
        <button type="button" className="er-volver" onClick={onCerrar}><Ico d={D.volver} t={18} /><span>{volver}</span></button>
        <div className="er-tt"><b>{codigo || 'Video'}</b><span title={titulo}>{titulo}</span></div>
        {chip && <span className={'aud-chip ' + chip[0]}>{chip[1]}</span>}
        <div className="er-cab-acc">{acciones}</div>
      </header>
      {avisos}
      <div className={'rvv-cuerpo' + (panel ? '' : ' solo')}>
        {url ? <iframe key={version} ref={marco} className="rvv-marco" title="Diapositivas del video" src={url} onLoad={alCargar} allow="autoplay" sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-downloads" /> : <p className="rvv-nada">Este borrador ya no está disponible.</p>}
        {panel}
      </div>
    </div>, document.body)
}

// El guion del video, en solo lectura, sobre las correcciones: el video queda a la vista para comparar.
function Guion({ enlace, codigo, onCerrar }) {
  const vista = vistaGuion(enlace)
  return (
    <aside className="rvv-guion" id="rvv-guion" aria-label={'Guion del video ' + codigo}>
      <header><b>Guion {codigo}</b>
        <a className="er-b er-b-s" href={enlace} target="_blank" rel="noopener noreferrer"><Ico d={D.fuera} t={14} />Otra pestaña</a>
        <button type="button" className="er-b er-b-s" onClick={onCerrar}><Ico d={D.cerrar} t={14} />Cerrar</button>
      </header>
      {vista ? <iframe title={'Guion del video ' + codigo} credentialless src={vista} sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox" /> : <p className="rvv-nada">Este guion no se puede mostrar aquí. Ábralo en otra pestaña.</p>}
    </aside>
  )
}

// Capturas marcadas: las mismas de los recursos, encima de la ventana.
function Capturas({ datos, rol, puede, codigo, titulo, aprobado, enDiseno, otras, impide, enviando, error, abierto, onCerrar, onEnviar }) {
  return abierto && createPortal(
    <RevisionVisual video codigo={codigo} titulo={titulo} rol={rol} turno={enDiseno ? 'diseno' : 'auditor'} puede={puede} aprobado={aprobado} partes={['recurso']} parteInicial="recurso" otras={otras}
      capturas={datos.lista} setCapturas={datos.poner} impide={impide} guardando={datos.pendiente} enviando={enviando} error={datos.error || error} onEnviar={onEnviar} onAprobar={onCerrar} onVolver={onCerrar} />, document.body)
}
function useCapturasDe({ ruta, clave, auditor, activo }) {
  const c = useCapturas({ ruta, clave, auditor, activo })
  const lista = useMemo(() => conImagen(auditor ? c.capturas || [] : paraDiseno(c.capturas || []), ruta), [c.capturas, auditor, clave]) // eslint-disable-line react-hooks/exhaustive-deps
  return { ...c, lista }
}

// ---------------------------------------------------------------- auditor
export function AuditarVideo({ nivel, id, onVolver }) {
  const base = '/videos/auditoria/' + nivel + '/' + id
  const [v, setV] = useState(null)
  const [error, setError] = useState('')
  const [falla, setFalla] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [conCapturas, setConCapturas] = useState(false)
  const [conGuion, setConGuion] = useState(false)
  const [confirmar, dialogo] = useConfirmar()
  const { marco, donde, ir, preguntar } = useDiapositiva()
  const cap = useCapturasDe({ ruta: (sub) => base + '/' + sub, clave: 'video:' + id + ':' + nivel, auditor: true })
  const cargar = useCallback(async () => { try { setV(await api('GET', base)); setError('') } catch (e) { setError(e.message || 'No se pudo cargar el video.') } }, [base])
  useEffect(() => { cargar() }, [cargar])
  useAlNotificar((n) => { if (n.recurso_id === 'video:' + id) cargar() })
  const hacer = async (trabajo) => {
    setOcupado(true); setFalla('')
    try { await trabajo(); return true } catch (e) { setFalla(e.message || 'No se pudo.'); return false } finally { await cargar(); setOcupado(false) }
  }
  const salir = () => { cap.guardar().catch(nada).finally(onVolver) }
  if (!v) return createPortal(<div className="rvv"><header className="er-cab"><button type="button" className="er-volver" onClick={onVolver}><Ico d={D.volver} t={18} /><span>Volver</span></button></header><p className="rvv-nada" role={error ? 'alert' : 'status'}>{error || 'Cargando…'}</p></div>, document.body)

  const { nuevas, porRevisar } = cuentaNotas(v.notas), capNuevas = cuantos(cap.lista, 'nuevo', 'reabierto'), capRevisar = cuantos(cap.lista, 'hecho', 'pendiente')
  const van = nuevas + capNuevas, faltan = porRevisar + capRevisar
  const devolver = async (sinPreguntar) => {
    if (!sinPreguntar && !(await confirmar({ titulo: van === 1 ? '¿Devolver el video con 1 corrección?' : '¿Devolver el video con ' + van + ' correcciones?', texto: 'Le llegan todas juntas a quien hizo el video. Cuando las corrija, el video vuelve a usted.', textoConfirmar: 'Devolver el video' }))) return
    if (await hacer(async () => { await cap.guardar(); await api('POST', base + '/corregir'); await cap.recargar() })) { setConCapturas(false); avisar({ tono: 'naranja', titulo: 'Video devuelto', texto: 'Ya se le avisó a quien lo hizo. Le avisaremos cuando lo corrija.' }) }
  }
  const aprobar = async () => {
    if (!(await confirmar({ titulo: '¿Aprobar este video?', texto: (faltan ? 'Las correcciones que ya hicieron quedan dadas por buenas. ' : '') + (nivel === 1 ? 'Se graba la voz con su música y pasa al auditor de calidad.' : 'Con su aprobación ya se puede generar: el video se arma con esta misma voz y estas diapositivas.'), textoConfirmar: 'Aprobar el video' }))) return
    if (await hacer(async () => { await cap.guardar(); await api('POST', base + '/aprobar') })) { avisar({ tono: 'verde', titulo: 'Video aprobado', texto: nivel === 1 ? 'Se está grabando la voz. Al terminar le llega al auditor de calidad.' : 'Ya se le avisó a quien lo hizo para que lo genere.' }); onVolver() }
  }
  const porQueNo = faltan ? (faltan === 1 ? 'Falta revisar 1 corrección que ya hicieron' : 'Falta revisar ' + faltan + ' correcciones que ya hicieron') : !van ? 'Agregue una nota o una captura con lo que hay que cambiar' : ''
  const chip = v.turno ? ['sin', 'Por revisar'] : chipVideo(v, nivel)
  return (
    <>
      <Ventana etiqueta={'Revisión del video ' + v.titulo} codigo={v.codigo} titulo={v.titulo} chip={chip} volver="Volver" onCerrar={salir} url={v.url} version="ver" marco={marco} alCargar={preguntar}
        acciones={<>
          {v.guion && <button type="button" className="er-b" aria-expanded={conGuion} aria-controls="rvv-guion" onClick={() => setConGuion((x) => !x)}><Ico d={D.guion} />{conGuion ? 'Ocultar guion' : 'Ver guion'}</button>}
          {v.turno && <>
          <button type="button" className="er-b" disabled={ocupado || !!porQueNo} title={porQueNo || undefined} onClick={() => devolver()}><Ico d={D.enviar} />Devolver{van ? ' (' + van + ')' : ''}</button>
          <button type="button" className="er-b ok" disabled={ocupado || van > 0} title={van ? 'Tiene correcciones sin enviar: devuélvalas o quítelas' : undefined} onClick={aprobar}><Ico d={D.check} />Aprobar</button>
          </>}
        </>}
        avisos={(error || falla) && <div className="rvv-falla" role="alert">{falla || error}</div>}
        panel={<>
          <aside className="rvv-panel" aria-label="Correcciones">
            <div className="rvv-donde"><small>{[v.curso, v.formato].filter(Boolean).join(' · ')}</small><b>{donde ? 'Diapositiva ' + (donde.i + 1) + ' de ' + donde.total : 'Diapositivas'}</b>{donde && donde.titulo && <span>{donde.titulo}</span>}</div>
            {!v.turno && <p className="rvv-info"><Ico d={D.reloj} />{v.estado === 'correccion' && v.nivel === nivel ? 'Lo están corrigiendo. Le avisaremos cuando vuelva.' : v.estado === 'voz' && nivel === 2 ? 'Ya lo corrigieron: se está grabando la voz de lo que cambió. Le avisaremos cuando esté.' : 'Ya no lo tiene usted: solo puede consultarlo.'}</p>}
            {v.turno && nivel === 2 && v.notas.length === 0 && <p className="rvv-info"><Ico d={D.play} />Ya tiene la voz y la música. Encienda «Pasar automáticamente» para oírlo completo.</p>}
            {v.turno && <NotaNueva donde={donde} ocupado={ocupado} conVoz={nivel === 2} crear={(x) => hacer(() => api('POST', base + '/notas', x))} />}
            {cap.capturas && (v.turno || cap.lista.length > 0) && <button type="button" className="rvv-cap" onClick={() => setConCapturas(true)}><Ico d={D.imagen} t={18} /><span>{cap.lista.length ? 'Capturas marcadas (' + cap.lista.length + ')' : 'Marcar en una captura'}<small>{cap.lista.length ? 'Ver o agregar dibujos y comentarios' : 'Pegue una imagen y dibuje encima'}</small></span></button>}
            <h2>Notas {v.notas.length > 0 && <span>{v.notas.length}</span>}</h2>
            {v.turno && faltan > 0 && <p className="rvv-info">Revise lo que ya corrigieron: «Quedó bien» o «Todavía no».</p>}
            {v.notas.length === 0 && <p className="rvv-nada">Todavía no hay notas.</p>}
            <ul className="rvv-notas">{ordenar(v.notas, 'auditor').map((x) => <Nota key={x.id} x={x} rol="auditor" miTurno={v.turno} ocupado={ocupado} aqui={!!donde && x.i === donde.i && x.n === donde.n} onIr={(y) => ir(y.n, y.i)} cambiar={(y, cuerpo) => hacer(() => api('PATCH', base + '/notas/' + y.id, cuerpo))} borrar={(y) => hacer(() => api('DELETE', base + '/notas/' + y.id))} />)}</ul>
          </aside>
          {conGuion && <Guion enlace={v.guion} codigo={v.codigo} onCerrar={() => setConGuion(false)} />}
        </>} />
      <Capturas datos={cap} rol="auditor" puede={v.turno} codigo={v.codigo} titulo={v.titulo} aprobado={v.estado === 'aprobado' || v.nivel > nivel} enDiseno={v.estado === 'correccion'} otras={nuevas} enviando={ocupado} error={falla} abierto={conCapturas} onCerrar={() => setConCapturas(false)} onEnviar={() => devolver(true)} />
      {dialogo}
    </>
  )
}

// ---------------------------------------------------------------- quien hace los videos
// t: el pedido como está ahora (se refresca solo en la página). puede: hace videos; si no, solo mira. accion(t, 'aprobar'): genera.
export function RevisarVideo({ t, titulo, codigo, ruta, propietario, puede, accion, ocupado: afuera, error: errorFuera, onCambio, onCerrar }) {
  const a = t.auditoria, enRevision = t.estado === 'en_revision', con = puede && enRevision && a ? a : null
  const base = ruta + '/trabajos/' + encodeURIComponent(t.id) + '/auditoria'
  const [d, setD] = useState(null)
  const [falla, setFalla] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [conCapturas, setConCapturas] = useState(false)
  const [confirmar, dialogo] = useConfirmar()
  const { marco, donde, ir, preguntar } = useDiapositiva()
  const pedir = useCallback((m, sub = '', cuerpo) => api(m, conPropietario(base + sub, propietario), cuerpo), [base, propietario])
  const nivel = con ? con.nivel : 1, estado = con ? con.estado : ''
  const cap = useCapturasDe({ ruta: (sub) => conPropietario(base + '/' + sub + '?nivel=' + nivel, propietario), clave: 'video:' + t.id + ':' + nivel, auditor: false, activo: !!con })
  const cargar = useCallback(async () => { try { setD(await pedir('GET')) } catch (e) { setFalla(e.message || 'No se pudieron cargar las correcciones.') } }, [pedir])
  useEffect(() => { if (estado) { cargar(); cap.recargar() } else setD(null) }, [estado, nivel, cargar]) // eslint-disable-line react-hooks/exhaustive-deps
  const corrige = estado === 'correccion', sinVoz = estado === 'voz' && !!con.vozError // no se pudo grabar: lo puede corregir y volver a pedirla
  const url = useRef('') // si deja de estar en revisión, la página abierta no se cierra: se perdería lo escrito
  if (t.revisionUrl) url.current = t.revisionUrl
  const hacer = async (trabajo) => {
    setOcupado(true); setFalla('')
    try { await trabajo(); return true } catch (e) { setFalla(e.message || 'No se pudo.'); return false } finally { if (estado) await cargar(); setOcupado(false) }
  }
  const notas = d ? d.notas.filter((x) => x.nivel === nivel) : [], faltan = notas.filter((x) => x.estado === 'pendiente').length + cuantos(cap.lista, 'pendiente')
  const enviar = async (sinPreguntar) => {
    if (sinVoz) { if (await hacer(async () => { await pedir('POST', '/enviar'); await onCambio() })) avisar({ tono: 'verde', titulo: 'Se está grabando la voz', texto: 'Al terminar le llega al auditor de calidad.' }); return }
    const vuelve = estado === 'correccion', voz = vuelve && nivel === 2
    if (!sinPreguntar && !(await confirmar({ titulo: vuelve ? '¿Devolver el video a ' + AUDITOR[nivel] + '?' : '¿Mandar el video a auditoría?', texto: (voz ? 'Se graba de nuevo la voz de las diapositivas que cambiaron y le llega al terminar.' : vuelve ? 'Revisará lo que corrigió.' : 'Primero lo revisa el auditor pedagógico y después el de calidad.') + ' Mientras lo tenga el auditor, usted lo puede ver pero no cambiar. Antes de enviarlo, aplique cualquier cambio que tenga escrito en la página.', textoConfirmar: vuelve ? 'Devolver al auditor' : 'Mandar a auditoría' }))) return
    if (await hacer(async () => { await cap.guardar(); await pedir('POST', '/enviar'); await onCambio() })) { setConCapturas(false); avisar({ tono: 'verde', titulo: vuelve ? 'Video devuelto al auditor' : 'Video enviado a auditoría', texto: 'Le avisaremos cuando lo apruebe o pida cambios.' }) }
  }
  const cerrar = async () => {
    const edita = puede && enRevision && (!con || corrige || sinVoz)
    if (edita && !(await confirmar({ titulo: '¿Cerrar la revisión?', texto: 'La locución corregida queda guardada. Solo se pierde el cambio que haya escrito y no haya aplicado.', textoConfirmar: 'Cerrar la revisión', textoCancelar: 'Seguir revisando', tono: 'aviso' }))) return
    cap.guardar().catch(nada).finally(onCerrar)
  }
  const trabaja = ocupado || afuera, porQueNo = faltan ? (faltan === 1 ? 'Falta 1 corrección por marcar como hecha' : 'Faltan ' + faltan + ' correcciones por marcar como hechas') : ''
  return (
    <>
      <Ventana etiqueta={'Revisión de ' + titulo} codigo={codigo} titulo={titulo} chip={enRevision ? chipVideo(a) : null} volver="Cerrar" onCerrar={cerrar} url={url.current} version={url.current + (estado && !corrige && !sinVoz ? '|ver' : '')} marco={marco} alCargar={preguntar}
        acciones={puede && enRevision && <>
          {!con && <button type="button" className="er-b ok" disabled={trabaja} onClick={() => enviar()}><Ico d={D.enviar} />Mandar a auditoría</button>}
          {corrige && <button type="button" className="er-b ok" disabled={trabaja || !!porQueNo || !d} title={porQueNo || undefined} onClick={() => enviar()}><Ico d={D.enviar} />Devolver al auditor</button>}
          {sinVoz && <button type="button" className="er-b ok" disabled={trabaja} onClick={() => enviar()}><Ico d={D.regresar} />Volver a grabar la voz</button>}
          {estado === 'aprobado' && <button type="button" className="er-b ok" disabled={trabaja} onClick={() => accion(t, 'aprobar')}><Ico d={D.play} />Generar video</button>}
        </>}
        avisos={<>
          {!enRevision && <div className="rvv-falla" role="alert">Este video ya no está en revisión: se generó o se canceló. Si le faltó algo por aplicar, cópielo antes de cerrar.</div>}
          {(falla || errorFuera) && <div className="rvv-falla" role="alert">{falla || errorFuera}</div>}
        </>}
        panel={con && (
          <aside className="rvv-panel" aria-label="Auditoría">
            <Aprobaciones a={con} />
            {estado === 'con_auditor' && <p className="rvv-info"><Ico d={D.reloj} />Lo está revisando {AUDITOR[nivel]}. Mientras tanto puede verlo, pero no cambiarlo.</p>}
            {estado === 'voz' && !sinVoz && <p className="rvv-info"><Ico d={D.reloj} />Se está grabando la voz con su música: tarda cerca de un minuto. Al terminar le llega al auditor de calidad.</p>}
            {sinVoz && <p className="rvv-info mal"><Ico d={D.editar} />No se pudo grabar la voz. {con.vozError} Si hace falta, corrija la diapositiva, y vuelva a grabarla.</p>}
            {estado === 'aprobado' && <p className="rvv-info bien"><Ico d={D.check} />Tiene las dos aprobaciones: ya puede generarlo.</p>}
            {corrige && <p className="rvv-info mal"><Ico d={D.editar} />{AUDITOR[nivel].replace(/^e/, 'E')} pide cambios. Corrija en las diapositivas, marque cada nota y devuélvalo.</p>}
            {cap.lista.length > 0 && <button type="button" className="rvv-cap" onClick={() => setConCapturas(true)}><Ico d={D.imagen} t={18} /><span>Capturas marcadas ({cap.lista.length})<small>{cuantos(cap.lista, 'pendiente') ? 'Con correcciones por hacer' : 'Ver lo que marcó el auditor'}</small></span></button>}
            {(notas.length > 0 || corrige) && <h2>Notas {notas.length > 0 && <span>{notas.length}</span>}</h2>}
            <ul className="rvv-notas">{ordenar(notas, 'diseno').map((x) => <Nota key={x.id} x={x} rol="diseno" miTurno={corrige} ocupado={trabaja} aqui={!!donde && x.i === donde.i && x.n === donde.n} onIr={(y) => ir(y.n, y.i)} cambiar={(y, cuerpo) => hacer(() => pedir('PATCH', '/notas/' + y.id, cuerpo))} />)}</ul>
          </aside>)} />
      {con && <Capturas datos={cap} rol="diseno" puede={corrige} codigo={codigo} titulo={titulo} aprobado={estado === 'aprobado'} enDiseno={corrige} otras={0} impide={notas.some((x) => x.estado === 'pendiente') ? 'quedan notas por marcar como hechas' : ''} enviando={ocupado} error={falla} abierto={conCapturas} onCerrar={() => setConCapturas(false)} onEnviar={() => enviar(true)} />}
      {dialogo}
    </>
  )
}

// Las dos aprobaciones que necesita un video y en cuál va.
export function Aprobaciones({ a }) {
  return (
    <ol className="rvv-pasos" aria-label="Aprobaciones">
      {[1, 2].map((k) => {
        const ap = a.aprobaciones.find((x) => x.nivel === k), aqui = !ap && a.nivel === k
        return <li key={k} className={ap ? 'hecho' : aqui ? 'aqui' : ''}><i aria-hidden="true">{ap ? <Ico d={D.check} t={13} /> : k}</i><span><b>{k === 1 ? 'Auditor pedagógico' : 'Auditor de calidad'}</b><small>{ap ? 'Aprobado' + (ap.por ? ' por ' + ap.por : '') : !aqui ? 'Lo oye después del pedagógico' : a.estado === 'voz' ? (a.vozError ? 'No se pudo grabar la voz' : 'Se está grabando la voz') : a.estado === 'correccion' ? 'Pidió cambios' : k === 2 ? 'Oyéndolo y revisándolo' : 'Revisándolo'}</small></span></li>
      })}
    </ol>
  )
}
