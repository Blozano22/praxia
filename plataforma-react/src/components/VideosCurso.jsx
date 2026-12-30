// «Generación de videos» en el curso: banner al inicio de la sección (visible en las dos fases) que abre la página propia (PaginaVideos.jsx, ruta #/videos/<curso>).
// Se muestra solo si la generación está encendida en «Conexión n8n» y el curso tiene videos en sus guiones. Trae el conteo del curso y avisa si hay videos en marcha o por revisar.
import { useEffect, useState } from 'react'
import { api as apiBase, conPropietario } from '../lib/api.js'
import ErrorCarga from './ErrorCarga.jsx'
import './videos-curso.css'

export default function VideosCurso({ s, propietario, soloLectura = false }) {
  const [d, setD] = useState(null)
  const [error, setError] = useState('')
  const [vuelta, setVuelta] = useState(0) // «Reintentar»
  useEffect(() => {
    let vivo = true
    const pedir = () => apiBase('GET', conPropietario('/videos/proyectos/' + encodeURIComponent(s.id), propietario)).then((r) => { if (vivo) { setD(r); setError('') } }).catch((e) => { if (vivo && ![403, 404].includes(e.estado)) setError(e.message || ' ') })
    pedir()
    const i = setInterval(() => { if (!document.hidden) pedir() }, 20000)
    return () => { vivo = false; clearInterval(i) }
  }, [s.id, propietario, vuelta])
  if (!d && error) return <ErrorCarga texto={'No se pudo cargar la generación de videos. ' + error} onReintentar={() => setVuelta((v) => v + 1)} />
  if (!d || !d.activo || !d.videos.length) return null
  const abrir = () => window.dispatchEvent(new CustomEvent('praxia:videos', { detail: { id: s.id, propietario: propietario || '', soloLectura } }))
  const listos = d.videos.filter((v) => v.trabajo && v.trabajo.estado === 'subido').length
  const activos = d.pedidos.filter((p) => !p.final)
  const enProceso = activos.filter((p) => p.estado !== 'en_revision').length
  const porRevisar = activos.length - enProceso
  return (
    <button type="button" className="vc-banner" onClick={abrir}>
      <span className="vc-fondo" aria-hidden="true"><i className="a" /><i className="b" /></span>
      <span className="vc-icono" aria-hidden="true"><svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="3" /><path d="m10 9.5 5 2.5-5 2.5z" /></svg></span>
      <span className="vc-texto">
        <b>Generación de videos</b>
        <span className="vc-chips">
          <span className="vc-chip"><b>{d.videos.length}</b> en el curso</span>
          <span className="vc-chip ok"><b>{listos}</b> listos</span>
          {enProceso > 0 && <span className="vc-chip vivo"><b>{enProceso}</b> generándose</span>}
          {porRevisar > 0 && <span className="vc-chip rev"><b>{porRevisar}</b> en revisión</span>}
        </span>
      </span>
      <span className="vc-cta">{soloLectura || !d.puede ? 'Ver videos' : 'Generar videos'}<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg></span>
    </button>
  )
}
