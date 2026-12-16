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

function FilaVideo({ v, puede, ocupado, generar, accion }) {
  const t = v.trabajo
  const activo = t && !t.final
  const html = t && t.archivos.find((a) => a.tipo === 'html')
  const archivo = t && (html || t.archivos[0])
  const video = t && (t.archivos.find((a) => a.videoUrl) || {}).videoUrl
  return (
    <li className="vc-video">
      <div className="vc-v-cab">
        <b className="vc-cod">{v.codigo || v.id}</b>
        {t ? <span className={'vc-pill ' + (TONO[t.estado] || 'act')}>{ETIQUETA[t.estado] || t.estado}{t.estado === 'procesando' && t.progreso != null ? ' · ' + t.progreso + '%' : ''}</span> : <span className="vc-pill gris">Sin generar</span>}
      </div>
      <div className="vc-id">
        <span>{v.titulo || v.formato}</span>
        {v.formato && <small>{v.formato}</small>}
      </div>
      {activo && t.estado === 'procesando' && <span className="vc-barra" role="progressbar" aria-label={'Avance de ' + (v.codigo || v.id)} aria-valuemin={0} aria-valuemax={100} aria-valuenow={t.progreso || 0}><i style={{ width: (t.progreso || 0) + '%' }} /></span>}
      {t && (t.error || (activo && t.mensaje)) && <small className={'vc-msj' + (t.error ? ' vc-err' : '')}>{t.error || t.mensaje}</small>}
      {v.noSePuede && <small className="vc-msj vc-err">{v.noSePuede}</small>}
      <div className="vc-acc">
        {puede && pendiente(v) && <button type="button" className="btn sm" disabled={ocupado} onClick={() => generar([v])}>{t ? 'Generar de nuevo' : 'Generar video'}</button>}
        {t && t.revisionUrl && <a className="btn sm" href={t.revisionUrl} target="_blank" rel="noopener noreferrer">Revisar en el servicio de videos ↗</a>}
        {puede && t && (t.estado === 'error' || t.estado === 'error_drive') && <button type="button" className="btn sm" disabled={ocupado} onClick={() => accion(t, 'reintentar')}>Reintentar</button>}
        {archivo && archivo.enlace && <a className="btn sm sec" href={archivo.enlace} target="_blank" rel="noopener noreferrer">Abrir en Drive ↗</a>}
        {video && <a className="btn sm sec" href={video} target="_blank" rel="noopener noreferrer">Ver video ↗</a>}
        {puede && activo && t.estado !== 'enviando' && <button type="button" className="btn sm sec" disabled={ocupado} onClick={() => accion(t, 'cancelar')}>Cancelar</button>}
        {puede && t && t.estado === 'subido' && <button type="button" className="btn sm sec" disabled={ocupado} onClick={() => generar([v], true)}>Generar de nuevo</button>}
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
  const [unidad, setUnidad] = useState(null) // unidad elegida en la vista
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
  const u = unidades.includes(unidad) ? unidad : unidades[0]
  const vs = d ? d.videos.filter((v) => (v.unidad ?? 0) === u) : []
  const pend = vs.filter(pendiente)
  const nombreUnidad = (n) => (n ? 'Unidad ' + n : 'Sin unidad')
  return (
    <>
      <div className="vc-entrada">
        <button type="button" className="vc-abrir" ref={botonAbrir} onClick={abrirVista}>Generación de videos<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg></button>
      </div>
      {visible && createPortal(
        <div className="vc-fondo">
          <div className="vc-caja" ref={vista} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Generación de videos">
            <header className="vc-cab">
              <h3>Generación de videos</h3>
              <button type="button" className="vc-x" onClick={cerrar} aria-label="Cerrar"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg></button>
            </header>
            {error && <p className="vc-msg mal" role="alert">{error}</p>}
            {d && !d.configurado && <p className="vc-msg">La generación de videos no está activada en este servidor (falta la clave del servicio de videos).</p>}
            {aviso && <p className="vc-msg" role="status">{aviso}</p>}
            <div className="vc-cuerpo">
              <nav className="vc-unidades" aria-label="Unidades">
                {unidades.map((n) => {
                  const de = d.videos.filter((v) => (v.unidad ?? 0) === n)
                  return (
                    <button key={n} type="button" className={n === u ? 'on' : ''} aria-current={n === u ? 'true' : undefined} onClick={() => setUnidad(n)}>
                      <span>{nombreUnidad(n)}</span>
                      <i>{de.filter((v) => v.trabajo && v.trabajo.estado === 'subido').length}/{de.length}</i>
                    </button>
                  )
                })}
              </nav>
              {d && (
                <section className="vc-zona" aria-label={nombreUnidad(u)}>
                  <div className="vc-u-cab">
                    <h4>{nombreUnidad(u)}</h4>
                    {puede && pend.length > 1 && <button type="button" className="btn sm" disabled={ocupado} onClick={() => generar(pend)}>Generar los pendientes ({pend.length})</button>}
                  </div>
                  <ul className="vc-lista">
                    {vs.map((v) => <FilaVideo key={v.id} v={v} puede={puede} ocupado={ocupado} generar={generar} accion={accion} />)}
                  </ul>
                </section>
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
