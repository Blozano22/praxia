// Menú «Galería de videos»: todos los videos generados desde Praxia, de todos los cursos que la persona puede ver (administración y coordinación,
// todos; el diseñador, los de sus cursos asignados). Misma visual que la página «Generación de videos», pero sin lo de generar: solo la galería.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api } from '../lib/api.js'
import { Cifra, Galeria, VerVideo, useLuz } from './PaginaVideos.jsx'
import './pagina-videos.css'

export default function GaleriaVideos() {
  const [datos, setDatos] = useState(null) // { items, error? }
  const [viendo, setViendo] = useState(null)
  const cabecera = useRef(null)
  const montado = useRef(true)
  useEffect(() => () => { montado.current = false }, [])
  useEffect(() => { // «Abrir video» de una tarjeta avisa con este evento
    const f = (e) => setViendo(e.detail)
    window.addEventListener('praxia:ver-video', f)
    return () => window.removeEventListener('praxia:ver-video', f)
  }, [])
  const cargar = useCallback(async () => {
    try { const r = await api('GET', '/videos/galeria'); if (montado.current) setDatos({ items: Array.isArray(r.items) ? r.items : [] }) }
    catch (e) { if (montado.current) setDatos((d) => (d && d.items.length ? d : { items: [], error: e.message || 'No se pudo cargar la galería.' })) }
  }, [])
  useEffect(() => {
    cargar()
    const id = setInterval(() => { if (!document.hidden) cargar() }, 60000) // los videos que terminan aparecen solos
    return () => clearInterval(id)
  }, [cargar])
  useLuz(cabecera, !!datos)
  const items = useMemo(() => (datos ? datos.items : []), [datos])
  const cursos = useMemo(() => new Set(items.map((x) => x.curso).filter(Boolean)).size, [items])
  const personas = useMemo(() => new Set(items.map((x) => x.pedidoPor).filter(Boolean)).size, [items])
  const estadisticas = [[items.length, 'Videos generados'], [cursos, 'Cursos'], [personas, 'Personas']]
  return (
    <div className="pv pv-pagina pv-general">
      <header className="pv-cabecera" ref={cabecera}>
        <div className="pv-fondo" aria-hidden="true"><i className="pv-orbe a" /><i className="pv-orbe b" /><i className="pv-orbe c" /><i className="pv-brillo" /></div>
        <div className="pv-cab-in">
          <div className="pv-hero">
            <h1>Galería de <span>videos</span></h1>
            {datos && !datos.error && <ul className="pv-stats" aria-label="Resumen">{estadisticas.map(([n, rotulo]) => <li key={rotulo}><b><Cifra n={n} /></b><span>{rotulo}</span></li>)}</ul>}
          </div>
        </div>
      </header>
      <main className="pv-main">
        <Galeria datos={datos} general />
      </main>
      {viendo && <VerVideo d={viendo} cerrar={() => setViendo(null)} />}
    </div>
  )
}
