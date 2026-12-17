// «Generación de videos» en el curso: un solo botón que abre la página propia (PaginaVideos.jsx, ruta #/videos/<curso>).
// Se muestra solo si la generación está encendida en «Conexión n8n» y el curso tiene videos en sus guiones.
import { useEffect, useState } from 'react'
import { api as apiBase, conPropietario } from '../lib/api.js'
import './videos-curso.css'

export default function VideosCurso({ s, propietario, soloLectura = false }) {
  const [hay, setHay] = useState(false)
  useEffect(() => {
    let vivo = true
    apiBase('GET', conPropietario('/videos/proyectos/' + encodeURIComponent(s.id), propietario)).then((d) => { if (vivo) setHay(!!(d && d.activo && d.videos.length > 0)) }).catch(() => {})
    return () => { vivo = false }
  }, [s.id, propietario])
  if (!hay) return null
  const abrir = () => window.dispatchEvent(new CustomEvent('praxia:videos', { detail: { id: s.id, propietario: propietario || '', soloLectura } }))
  return (
    <div className="vc-entrada">
      <button type="button" className="vc-abrir" onClick={abrir}>Generación de videos<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg></button>
    </div>
  )
}
