// «Videos del curso»: en el curso hay un botón («Generación de videos») que abre esta vista a pantalla completa. Los videos de los guiones (podcast, video académico, microlearning) se piden al servicio de videos DIEPO desde aquí.
// Por video y por unidad (con el costo estimado); el servicio pasa por su revisión previa (enlace «Revisar») y deja el resultado en Drive,
// en <carpeta del curso>/Audiovisuales/Unidad N. Praxia guarda el estado y los enlaces (el servicio borra sus trabajos a los 3 días).
import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { api as apiBase, conPropietario } from '../lib/api.js'
import { useConfirmar } from './Confirmar.jsx'
import { leerHash, ponerHash } from '../lib/hashEstado.js'
import './videos-curso.css'

const ETIQUETA = {
  enviando: 'Enviando…', en_cola: 'En cola', procesando: 'Generando', en_revision: 'Esperando revisión', subido: 'Listo',
  error: 'Con error', error_drive: 'Falló la subida a Drive', cancelado: 'Cancelado', rechazada: 'Guion rechazado',
  borrada: 'Ya no está en el servicio', fallo_envio: 'No se pudo enviar',
}
const TONO = { subido: 'ok', en_revision: 'rev', error: 'mal', error_drive: 'mal', rechazada: 'mal', fallo_envio: 'mal', cancelado: 'gris', borrada: 'gris' }
const REPETIBLES = new Set(['cancelado', 'rechazada', 'fallo_envio'])
const usd = (n) => 'US$' + n.toFixed(2).replace('.', ',')

// ¿Se puede pedir (otra vez) este video? Sin pedido, o el último quedó cancelado / rechazado / sin enviar.
const pendiente = (v) => !v.noSePuede && (!v.trabajo || REPETIBLES.has(v.trabajo.estado))

// Las fases y los iconos son los de la pantalla «Avance» del servicio de videos.
const ICO = {
  guion: <><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" /></>,
  dibujos: <><path d="M12 3a9 9 0 1 0 0 18c1.7 0 2-1.3 1.3-2.2-.7-1 0-2.3 1.2-2.3H17a4 4 0 0 0 4-4c0-5-4-9.5-9-9.5Z" /><circle cx="7.5" cy="11" r="1" /><circle cx="11" cy="7" r="1" /><circle cx="16" cy="8" r="1" /></>,
  aprobacion: <><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7Z" /><circle cx="12" cy="12" r="3" /></>,
  voz: <><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0" /><path d="M12 18v3" /></>,
  calidad: <><circle cx="11" cy="11" r="7" /><path d="m21 21-4.3-4.3" /><path d="m8.5 11 2 2 3.5-4" /></>,
  render: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m10 9 5 3-5 3Z" /></>,
  montaje: <><path d="M4 7h10M4 12h16M4 17h7" /><circle cx="17" cy="7" r="2" /><circle cx="14" cy="17" r="2" /></>,
  drive: <><path d="M12 16V4" /><path d="m7 9 5-5 5 5" /><path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" /></>,
}
const FASES = [['guion', 'Guion'], ['dibujos', 'Dibujos'], ['voz', 'Voz'], ['calidad', 'Revisión'], ['render', 'Render'], ['montaje', 'Montaje'], ['drive', 'Drive']]
const PASO_A_FASE = { ideas: 'guion', guion: 'guion', dibujos: 'dibujos', voz: 'voz', calidad: 'calidad', avatar: 'render', render: 'render', montaje: 'montaje', drive: 'drive' }
const Trazo = ({ children }) => <svg viewBox="0 0 24 24" aria-hidden="true">{children}</svg>

function Avance({ t, nombre }) {
  const enCola = t.estado === 'en_cola' || t.estado === 'enviando'
  const pausa = t.estado === 'en_revision' // esperando aprobación: la barra queda donde empieza la voz
  const pct = pausa ? 34 : Math.max(0, Math.min(100, t.progreso || 0))
  const fases = pausa ? [...FASES.slice(0, 2), ['aprobacion', 'Aprobación'], ...FASES.slice(2)] : FASES
  const activa = pausa ? 2 : Math.max(0, fases.findIndex((f) => f[0] === PASO_A_FASE[t.paso]))
  const clase = (i) => (enCola ? '' : i < activa ? 'hecha' : i === activa ? (pausa ? 'pendiente' : 'activa') : '')
  const msg = String(t.mensaje || '').replace(/^Video \d+ de \d+ \(.*?\): /, '')
  return (
    <div className="vc-proc">
      <div className="vc-proc-cab">
        <div className="vc-pct"><b>{pct}</b><small>%</small></div>
        <div className={'vc-barra' + (enCola || pausa ? ' quieta' : '')} role="progressbar" aria-label={'Avance de ' + nombre} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}><i style={{ width: pct + '%' }} /></div>
      </div>
      <ol className="vc-fases">
        {fases.map((f, i) => <li key={f[0]} className={clase(i)}><span className="ic"><Trazo>{clase(i) === 'hecha' ? <path d="m5 12.5 4.5 4.5L19 7.5" /> : ICO[f[0]]}</Trazo></span>{f[1]}</li>)}
      </ol>
      <div className={'vc-vivo' + (enCola ? ' espera' : '') + (pausa ? ' pausa' : '')} role="status">
        <span className="orbe" aria-hidden="true" />
        <span className="txt">{pausa ? 'Diseño listo: falta tu aprobación para grabar la voz y generar el video' : enCola ? 'En la cola: empieza en cuanto se libere el turno' : msg || 'Preparando'}</span>
      </div>
    </div>
  )
}

function FilaVideo({ v, puede, ocupado, generar, accion }) {
  const t = v.trabajo
  const activo = t && !t.final
  const html = t && t.archivos.find((a) => a.tipo === 'html')
  const archivo = t && (html || t.archivos[0])
  const video = t && (t.archivos.find((a) => a.videoUrl) || {}).videoUrl
  const nombre = v.codigo || v.id
  return (
    <li className="vc-fila">
      <div className="vc-encabezado">
        <div className="vc-tit">{v.titulo || v.formato}<div className="vc-origen">{nombre}</div></div>
        <div className="vc-lado">
          {v.formato && <span className="vc-etiqueta">{v.formato}</span>}
          {t ? <span className={'vc-pill ' + t.estado}>{ETIQUETA[t.estado] || t.estado}{t.estado === 'procesando' && t.progreso != null ? ' · ' + t.progreso + ' %' : ''}</span> : <span className="vc-pill">Sin generar</span>}
          {puede && activo && t.estado !== 'enviando' && <button type="button" className="vc-boton sec chico peligro" disabled={ocupado} onClick={() => accion(t, 'cancelar')}>Cancelar</button>}
        </div>
      </div>
      {activo && <Avance t={t} nombre={nombre} />}
      {t && t.estado === 'subido' && <div className="vc-progreso"><i style={{ width: '100%' }} /></div>}
      {t && t.error && <div className="vc-msg mal">{t.error}</div>}
      {v.noSePuede && <div className="vc-msg mal">{v.noSePuede}</div>}
      <div className="vc-archivos">
        {t && t.revisionUrl && (
          <div className="vc-arch"><span>Revisa las diapositivas antes de generar el video.</span><a className="vc-boton chico" href={t.revisionUrl} target="_blank" rel="noopener noreferrer">Revisar en el servicio de videos ↗</a></div>
        )}
        {(archivo && archivo.enlace) || video ? (
          <div className="vc-arch">
            <span>📁 {(archivo && archivo.nombre) || nombre}</span>
            {video && <a className="vc-boton sec chico" href={video} target="_blank" rel="noopener noreferrer">Ver video ↗</a>}
            {archivo && archivo.enlace && <a className="vc-boton chico" href={archivo.enlace} target="_blank" rel="noopener noreferrer">Abrir en Drive ↗</a>}
          </div>
        ) : null}
        {puede && t && (t.estado === 'error' || t.estado === 'error_drive') && <div><button type="button" className="vc-boton chico" disabled={ocupado} onClick={() => accion(t, 'reintentar')}>Reintentar</button></div>}
        {puede && pendiente(v) && <div><button type="button" className="vc-boton chico" disabled={ocupado} onClick={() => generar([v])}>{t ? 'Generar de nuevo' : 'Generar video'}</button></div>}
        {puede && t && t.estado === 'subido' && <div><button type="button" className="vc-boton sec chico" disabled={ocupado} onClick={() => generar([v], true)}>Generar de nuevo</button></div>}
      </div>
    </li>
  )
}

export default function VideosCurso({ s, propietario, soloLectura = false }) {
  const api = useCallback((metodo, ruta, cuerpo) => apiBase(metodo, conPropietario(ruta, propietario), cuerpo), [propietario])
  const [confirmar, dialogo] = useConfirmar()
  const [d, setD] = useState(null)
  const [error, setError] = useState('')
  const [aviso, setAviso] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [abierta, setAbierta] = useState(() => leerHash('videos') === '1') // la vista queda en la dirección: recargar no saca de ella
  const vista = useRef(null)
  const botonAbrir = useRef(null)
  const ruta = '/videos/proyectos/' + encodeURIComponent(s.id)

  const cargar = useCallback(async () => {
    try { setD(await api('GET', ruta)); setError('') } catch (e) { setError(e.message || 'No se pudieron cargar los videos.') }
  }, [api, ruta])
  useEffect(() => { cargar() }, [cargar])
  // Mientras haya pedidos en curso, se consulta cada 10 s (el servidor pregunta al servicio de videos).
  const hayActivos = !!(d && d.videos.some((v) => v.trabajo && !v.trabajo.final))
  useEffect(() => {
    if (!hayActivos) return undefined
    const id = setInterval(cargar, 10000)
    return () => clearInterval(id)
  }, [hayActivos, cargar])

  const visible = abierta && !!(d ? d.activo && d.videos.length > 0 : error)
  const cerrar = useCallback(() => { setAbierta(false); ponerHash({ videos: '' }); setTimeout(() => botonAbrir.current && botonAbrir.current.focus(), 0) }, [])
  const abrirVista = () => { setAbierta(true); ponerHash({ videos: '1' }) }
  // Vista a pantalla completa (como el editor): sin desplazamiento detrás, foco dentro y Escape para cerrar.
  useEffect(() => {
    if (!visible) return undefined
    const antes = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    if (vista.current) vista.current.focus()
    const tecla = (e) => {
      if (e.key === 'Escape' && !e.defaultPrevented) { cerrar(); return }
      if (e.key !== 'Tab' || !vista.current || !vista.current.contains(document.activeElement)) return
      const l = [...vista.current.querySelectorAll('button:not([disabled]),[href]')]
      if (!l.length) return
      const a = document.activeElement
      if (e.shiftKey && (a === l[0] || a === vista.current)) { e.preventDefault(); l[l.length - 1].focus() }
      else if (!e.shiftKey && a === l[l.length - 1]) { e.preventDefault(); l[0].focus() }
    }
    window.addEventListener('keydown', tecla)
    return () => { document.body.style.overflow = antes; window.removeEventListener('keydown', tecla) }
  }, [visible, cerrar])

  if (!d && !error) return null
  if (d && (!d.activo || d.videos.length === 0)) return null // apagada en «Conexión n8n», o el curso no tiene videos
  const puede = !soloLectura && !!(d && d.configurado)

  const generar = async (lista, repetir = false) => {
    const n = lista.length
    const costo = usd(n * ((d && d.costoUsd) || 0.9))
    const ok = await confirmar({
      titulo: n === 1 ? (repetir ? '¿Generar este video otra vez?' : '¿Generar este video?') : '¿Generar ' + n + ' videos?',
      texto: (n === 1 ? (lista[0].codigo || '') + ' · ' : '') + 'Costo estimado: ' + costo + (n > 1 ? ' (unos US$0,90 por video)' : '') + '. Cada video tarda de 3 a 9 minutos y pasa por la revisión previa del servicio de videos antes de terminarse. Queda en Drive, en Audiovisuales/Unidad N.' + (repetir ? ' El video anterior sigue en Drive.' : ''),
      textoConfirmar: n === 1 ? 'Generar' : 'Generar ' + n + ' videos', tono: 'aviso',
    })
    if (!ok) return
    setOcupado(true); setAviso('')
    try {
      const r = await api('POST', ruta + '/generar', { recursos: lista.map((v) => v.id) })
      const malos = (r.pedidos || []).filter((x) => !x.ok)
      setAviso(malos.length ? 'No se pidieron ' + malos.length + ': ' + malos.map((x) => x.recursoId + ' (' + x.error + ')').join(' · ') : n === 1 ? 'Video pedido.' : n + ' videos pedidos.')
    } catch (e) { setAviso(e.message || 'No se pudo pedir.') }
    finally { setOcupado(false); cargar() }
  }
  const accion = async (t, cual) => {
    if (cual === 'cancelar' && !(await confirmar({ titulo: '¿Cancelar este video?', texto: 'El servicio de videos lo detiene. Se puede volver a generar después.', textoConfirmar: 'Cancelar el video', tono: 'aviso' }))) return
    setOcupado(true); setAviso('')
    try { await api('POST', ruta + '/trabajos/' + encodeURIComponent(t.id) + '/' + cual) } catch (e) { setAviso(e.message || 'No se pudo.') } finally { setOcupado(false); cargar() }
  }

  const unidades = d ? [...new Set(d.videos.map((v) => v.unidad ?? 0))].sort((a, b) => a - b) : []
  const nombreUnidad = (n) => (n ? 'Unidad ' + n : 'Sin unidad')
  return (
    <>
      <div className="vc-entrada">
        <button type="button" className="vc-abrir" ref={botonAbrir} onClick={abrirVista}>Generación de videos<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg></button>
      </div>
      {visible && createPortal(
        <div className="vc-fondo">
          <div className="vc-caja" ref={vista} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Generación de videos">
            <button type="button" className="vc-x" onClick={cerrar} aria-label="Cerrar"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg></button>
            <div className="vc-app">
              <div className="vc-col">
                {error && <p className="vc-resultado mal" role="alert">{error}</p>}
                {d && !d.configurado && <p className="vc-resultado mal">La generación de videos no está activada en este servidor (falta la clave del servicio de videos).</p>}
                {aviso && <p className="vc-resultado ok" role="status">{aviso}</p>}
                {d && unidades.map((u) => {
                  const vs = d.videos.filter((v) => (v.unidad ?? 0) === u)
                  return (
                    <section key={u} className="vc-paso" aria-label={nombreUnidad(u)}>
                      <h2><span className="n">{u || '·'}</span>{nombreUnidad(u)}</h2>
                      <ul className="vc-filas">
                        {vs.map((v) => <FilaVideo key={v.id} v={v} puede={puede} ocupado={ocupado} generar={generar} accion={accion} />)}
                      </ul>
                    </section>
                  )
                })}
              </div>
              {puede && (
                <aside className="vc-paso vc-accion">
                  <h2><span className="n">▶</span>Generar</h2>
                  {unidades.map((u) => {
                    const pend = d.videos.filter((v) => (v.unidad ?? 0) === u).filter(pendiente)
                    return <button key={u} type="button" className="vc-boton" disabled={ocupado || !pend.length} onClick={() => generar(pend)}>{nombreUnidad(u)}: generar los pendientes ({pend.length})</button>
                  })}
                </aside>
              )}
            </div>
          </div>
        </div>,
        document.body
      )}
      {dialogo}
    </>
  )
}
