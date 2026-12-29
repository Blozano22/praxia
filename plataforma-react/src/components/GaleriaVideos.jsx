// Menú «Galería»: pantalla completa (sin el menú ni la cabecera de Praxia, como «Generación de videos») con dos pestañas:
// «Videos», todos los generados desde Praxia, e «Imágenes», las fotos del banco de la DIEPO (GaleriaImagenes.jsx) y añadir otras (SubirFotos.jsx).
// La ve cualquier persona con sesión; añadir fotos, solo diseñadores y administración.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api } from '../lib/api.js'
import { useSubidaFotos } from '../lib/useSubidaFotos.js'
import { useSinGuardar } from '../lib/sin-guardar.js'
import { LEMA, Praxia } from './Marca.jsx'
import { Cifra, Galeria, VerVideo, useLuz } from './PaginaVideos.jsx'
import GaleriaImagenes from './GaleriaImagenes.jsx'
import SubirFotos from './SubirFotos.jsx'
import './pagina-videos.css'

const VISTAS = ['videos', 'imagenes', 'anadir']
const vistaDeDireccion = () => { const v = new URLSearchParams(location.hash.split('?')[1] || '').get('v'); return VISTAS.includes(v) ? v : 'videos' }

export default function GaleriaVideos({ onVolver }) {
  const [vista, setVista] = useState(vistaDeDireccion)
  const [datos, setDatos] = useState(null) // videos: { items, error? }
  const [fotos, setFotos] = useState(null) // imágenes: { items, puedeSubir, administra, porRevisar, error? }
  const [viendo, setViendo] = useState(null)
  const cabecera = useRef(null)
  const montado = useRef(true)
  useEffect(() => { montado.current = true; return () => { montado.current = false } }, [])
  // Cada pestaña tiene su dirección: «Atrás» vuelve a la anterior y recargar la conserva.
  const abrir = useCallback((v) => { if (vistaDeDireccion() !== v) history.pushState(null, '', '#/galeria-videos' + (v === 'videos' ? '' : '?v=' + v)); setVista(v); window.scrollTo(0, 0) }, [])
  useEffect(() => {
    const f = () => { if (location.hash.startsWith('#/galeria-videos')) setVista(vistaDeDireccion()) }
    window.addEventListener('popstate', f)
    return () => window.removeEventListener('popstate', f)
  }, [])
  useEffect(() => { // «Abrir video» de una tarjeta avisa con este evento
    const f = (e) => setViendo(e.detail)
    window.addEventListener('praxia:ver-video', f)
    return () => window.removeEventListener('praxia:ver-video', f)
  }, [])
  const cargar = useCallback(async () => {
    try { const r = await api('GET', '/videos/galeria'); if (montado.current) setDatos({ items: Array.isArray(r.items) ? r.items : [] }) }
    catch (e) { if (montado.current) setDatos((d) => (d && d.items.length ? d : { items: [], error: e.message || 'No se pudo cargar la galería.' })) }
  }, [])
  const cargarFotos = useCallback(async () => {
    try { const r = await api('GET', '/banco-fotos/galeria'); if (montado.current) setFotos(r) }
    catch (e) { if (montado.current) setFotos((d) => (d && d.items.length ? d : { items: [], puedeSubir: !!(d && d.puedeSubir), error: e.message || 'No se pudo cargar el banco de imágenes.' })) }
  }, [])
  useEffect(() => {
    cargar()
    const id = setInterval(() => { if (!document.hidden) cargar() }, 60000) // los videos que terminan aparecen solos
    return () => clearInterval(id)
  }, [cargar])
  useEffect(() => { cargarFotos() }, [cargarFotos])
  const enFotos = vista !== 'videos'
  const puedeSubir = !!(fotos && fotos.puedeSubir)
  const subida = useSubidaFotos(puedeSubir)
  useSinGuardar(subida.subiendo > 0, 'Todavía se están subiendo fotos al banco. Las que falten por subir se pierden.')
  // Quien no puede añadir y llega con esa dirección ve las imágenes.
  useEffect(() => { if (vista === 'anadir' && fotos && !fotos.error && !fotos.puedeSubir) { history.replaceState(null, '', '#/galeria-videos?v=imagenes'); setVista('imagenes') } }, [vista, fotos])
  const cambiarFoto = useCallback((r) => setFotos((d) => ({ ...d, items: d.items.map((x) => (x.id === r.id ? { ...x, ...r } : x)) })), [])
  useLuz(cabecera, !!(enFotos ? fotos : datos))

  const items = useMemo(() => (datos ? datos.items : []), [datos])
  const cursos = useMemo(() => new Set(items.map((x) => x.curso).filter(Boolean)).size, [items])
  const personas = useMemo(() => new Set(items.map((x) => x.pedidoPor).filter(Boolean)).size, [items])
  const vivas = useMemo(() => (fotos ? fotos.items.filter((x) => !x.oculta) : []), [fotos])
  const estadisticas = enFotos
    ? [[vivas.length, 'Fotos en el banco'], [vivas.filter((x) => x.uniformados).length, 'Con uniformados'], puedeSubir ? [vivas.filter((x) => x.mia).length, 'Subidas por usted'] : [vivas.filter((x) => !x.uniformados).length, 'Sin uniformados']]
    : [[items.length, 'Videos generados'], [cursos, 'Cursos'], [personas, 'Personas']]
  const actual = enFotos ? fotos : datos
  return (
    <div className="pv pv-pagina pv-general">
      <header className="pv-cabecera" ref={cabecera}>
        <div className="pv-fondo" aria-hidden="true"><i className="pv-orbe a" /><i className="pv-orbe b" /><i className="pv-orbe c" /><i className="pv-brillo" /></div>
        <div className="pv-cab-in">
          <div className="pv-top">
            <div className="pv-marca"><Praxia claro /><small>{LEMA}</small></div>
            <button type="button" className="pv-volver" onClick={onVolver}><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6" /></svg><span>Volver a Praxia</span></button>
          </div>
          <div className="pv-hero">
            <h1>Galería de <span>{enFotos ? 'imágenes' : 'videos'}</span></h1>
            <div className="pv-tabs" role="group" aria-label="Qué ver en la galería">
              <span className="pv-tab-luz" style={{ transform: enFotos ? 'translateX(100%)' : 'none' }} />
              <button type="button" aria-pressed={!enFotos} className={enFotos ? '' : 'on'} onClick={() => abrir('videos')}><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="3" /><path d="M10.5 9.5l4.5 2.5-4.5 2.5z" /></svg>Videos</button>
              <button type="button" aria-pressed={enFotos} className={enFotos ? 'on' : ''} onClick={() => abrir('imagenes')}><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3" /><circle cx="9" cy="10" r="1.8" /><path d="M4 18l5-5 4 4 3-3 4 4" /></svg>Imágenes</button>
            </div>
            {actual && !actual.error && <ul className="pv-stats" key={enFotos ? 'f' : 'v'} aria-label="Resumen">{estadisticas.map(([n, rotulo]) => <li key={rotulo}><b><Cifra n={n} /></b><span>{rotulo}</span></li>)}</ul>}
          </div>
        </div>
      </header>
      <main className="pv-main">
        {vista === 'videos' && <Galeria datos={datos} general />}
        {vista === 'imagenes' && <GaleriaImagenes datos={fotos} reintentar={cargarFotos} cambiar={cambiarFoto} porRevisar={subida.items.length} analizando={subida.subiendo + subida.analizando} anadir={() => abrir('anadir')} />}
        {vista === 'anadir' && (puedeSubir ? <SubirFotos s={subida} volver={() => abrir('imagenes')} guardadas={cargarFotos} /> : <GaleriaImagenes datos={fotos} reintentar={cargarFotos} cambiar={cambiarFoto} porRevisar={0} analizando={0} anadir={() => {}} />)}
      </main>
      {viendo && <VerVideo d={viendo} cerrar={() => setViendo(null)} />}
    </div>
  )
}
