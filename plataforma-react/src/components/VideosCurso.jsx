// «Videos del curso»: los videos de los guiones (podcast, video académico, microlearning) se piden al servicio de videos DIEPO desde aquí.
// Por video y por unidad (con el costo estimado); el servicio pasa por su revisión previa (enlace «Revisar») y deja el resultado en Drive,
// en <carpeta del curso>/Audiovisuales/Unidad N. Praxia guarda el estado y los enlaces (el servicio borra sus trabajos a los 3 días).
import { useCallback, useEffect, useState } from 'react'
import { api as apiBase, conPropietario } from '../lib/api.js'
import { useConfirmar } from './Confirmar.jsx'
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
    <li className="vc-fila">
      <div className="vc-id">
        <b>{v.codigo || v.id}</b>
        <span>{v.titulo || v.formato}</span>
        {v.formato && <small>{v.formato}</small>}
      </div>
      <div className="vc-estado">
        {t ? <span className={'vc-pill ' + (TONO[t.estado] || 'act')}>{ETIQUETA[t.estado] || t.estado}{t.estado === 'procesando' && t.progreso != null ? ' · ' + t.progreso + '%' : ''}</span> : <span className="vc-pill gris">Sin generar</span>}
        {activo && t.estado === 'procesando' && <span className="vc-barra" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={t.progreso || 0}><i style={{ width: (t.progreso || 0) + '%' }} /></span>}
        {t && (t.error || (activo && t.mensaje)) && <small className={t.error ? 'vc-err' : ''}>{t.error || t.mensaje}</small>}
        {v.noSePuede && <small className="vc-err">{v.noSePuede}</small>}
      </div>
      <div className="vc-acc">
        {t && t.revisionUrl && <a className="btn sm" href={t.revisionUrl} target="_blank" rel="noopener noreferrer">Revisar en el servicio de videos ↗</a>}
        {archivo && archivo.enlace && <a className="btn sm sec" href={archivo.enlace} target="_blank" rel="noopener noreferrer">Abrir en Drive ↗</a>}
        {video && <a className="btn sm sec" href={video} target="_blank" rel="noopener noreferrer">Ver video ↗</a>}
        {puede && activo && t.estado !== 'enviando' && <button type="button" className="btn sm sec" disabled={ocupado} onClick={() => accion(t, 'cancelar')}>Cancelar</button>}
        {puede && t && (t.estado === 'error' || t.estado === 'error_drive') && <button type="button" className="btn sm" disabled={ocupado} onClick={() => accion(t, 'reintentar')}>Reintentar</button>}
        {puede && pendiente(v) && <button type="button" className="btn sm" disabled={ocupado} onClick={() => generar([v])}>{t ? 'Generar de nuevo' : 'Generar video'}</button>}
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
  return (
    <section className="vc card" aria-label="Videos del curso">
      {dialogo}
      <div className="vc-cab">
        <div>
          <h4>Videos del curso</h4>
          <p>Podcast, video académico y microlearning de los guiones. Los genera el servicio de videos DIEPO y quedan en Drive, en <b>Audiovisuales/Unidad N</b>.</p>
        </div>
      </div>
      {error && <p className="vc-err" role="alert">{error}</p>}
      {d && !d.configurado && <p className="vc-nota">La generación de videos no está activada en este servidor (falta la clave del servicio de videos).</p>}
      {aviso && <p className="vc-nota" role="status">{aviso}</p>}
      {d && unidades.map((u) => {
        const vs = d.videos.filter((v) => (v.unidad ?? 0) === u)
        const pend = vs.filter(pendiente)
        return (
          <div key={u} className="vc-unidad">
            <div className="vc-u-cab">
              <h5>{u ? 'Unidad ' + u : 'Sin unidad'}</h5>
              {puede && pend.length > 1 && <button type="button" className="btn sm" disabled={ocupado} onClick={() => generar(pend)}>Generar los pendientes ({pend.length})</button>}
            </div>
            <ul className="vc-lista">
              {vs.map((v) => <FilaVideo key={v.id} v={v} puede={puede} ocupado={ocupado} generar={generar} accion={accion} />)}
            </ul>
          </div>
        )
      })}
    </section>
  )
}
