// «Generación de videos»: página propia del curso con el diseño del servicio de videos DIEPO (videos de los guiones del curso, opciones de generación,
// avance con fases y reloj, historial) y la revisión previa del servicio dentro de Praxia. Praxia ya sabe la carpeta del curso y sus guiones:
// aquí no se suben guiones ni se elige carpeta. La generación sigue en el servicio de videos (lo llama el servidor de Praxia con su clave: aquí nunca se usa).
import { useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { api as apiBase, conPropietario, RUTA_API } from '../lib/api.js'
import { useConfirmar } from './Confirmar.jsx'
import { useFocoDialogo } from '../lib/foco.js'
import { chipVideo } from '../lib/auditoria-videos.js'
import { useAlNotificar } from '../lib/notificaciones.js'
import { useAgrupacion } from '../lib/useAgrupacion.js'
import { Aprobaciones, RevisarVideo } from './RevisionVideo.jsx'
import { LEMA, Praxia } from './Marca.jsx'
import './pagina-videos.css'

const ETIQUETA = {
  enviando: 'Enviando…', en_cola: 'En cola', procesando: 'Generando', en_revision: 'Esperando revisión', subido: 'Listo en Drive',
  error: 'Error', error_drive: 'Listo, falló la subida', cancelado: 'Cancelado', rechazada: 'No se pudo leer', borrada: 'Ya no está en el servidor', fallo_envio: 'No se pudo enviar',
}
const FORMATOS = { microlearning: 'Microlearning', podcast: 'Podcast', academico: 'Video académico' }
// Un borrador dice en qué va su auditoría → [clase, texto].
const enQueVa = (t) => (t.estado === 'en_revision' ? ['en_revision ' + chipVideo(t.auditoria)[0], chipVideo(t.auditoria)[1]] : [t.estado, ETIQUETA[t.estado] || t.estado])
const NIVELES = { tecnologia: 'Tecnología', licenciatura: 'Licenciatura', especializacion: 'Especialización', doctorado: 'Doctorado', 'educacion-continua': 'Educación continua' }
const FORMATO_ARCHIVO = [['webm', 'WebM', 'Recomendada'], ['mp4', 'MP4']] // el tercer valor es una nota pequeña al costado de la opción
const REPETIBLES = new Set(['cancelado', 'rechazada', 'fallo_envio', 'error', 'error_drive', 'borrada'])
const RECIENTE_MS = 30 * 60 * 1000
const DURACION = 'de 10 a 50 minutos, según lo que dure' // medido en el servidor (dic-2026): un podcast de 4 min quedó en 9; los de 9 a 11 min, entre 22 y 50
const mmss = (s) => { s = Math.max(0, Math.round(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0') }
const humano = (s) => { s = Math.max(0, Math.round(s)); const m = Math.floor(s / 60); return m ? m + ' min' + (s % 60 ? ' ' + (s % 60) + ' s' : '') : s + ' s' }
const sinPrefijo = (m) => String(m || '').replace(/^Video \d+ de \d+ \(.*?\): /, '')
const seReintenta = (t) => t.estado === 'error_drive' && !!(t.detalle && t.detalle.reintenta) // hecho, y el servicio vuelve a intentar la subida solo
const claveVideo = (v) => !v.noSePuede && (!v.trabajo || (REPETIBLES.has(v.trabajo.estado) && !seReintenta(v.trabajo)))
// «Marcar los pendientes» deja fuera el que ya está hecho y solo le falta subir: generarlo otra vez se cobra de nuevo (se puede marcar aparte).
const esPendiente = (v) => claveVideo(v) && !(v.trabajo && (!v.trabajo.final || v.trabajo.estado === 'error_drive'))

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
const tipoDe = (f) => (/podcast/i.test(f || '') ? 'podcast' : /micro/i.test(f || '') ? 'micro' : 'acad')
const IcoFormato = ({ f }) => {
  const k = tipoDe(f)
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      {k === 'podcast' && <><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3M9 21h6" /></>}
      {k === 'micro' && <path d="M13 2 4 14h7l-1 8 9-12h-7z" />}
      {k === 'acad' && <><rect x="3" y="5" width="18" height="12" rx="2" /><path d="m10 9 5 2.5L10 14zM8 21h8M12 17v4" /></>}
    </svg>
  )
}
const Trazo = ({ children }) => <svg viewBox="0 0 24 24" aria-hidden="true">{children}</svg>
const sinMovimiento = () => typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches

// Las cifras del resumen suben hasta su valor (y se ajustan cuando cambian).
function useContar(n) {
  const [v, setV] = useState(0)
  const ant = useRef(0)
  useEffect(() => {
    if (sinMovimiento()) { setV(n); ant.current = n; return undefined }
    const de = ant.current, t0 = performance.now()
    let raf = 0
    const paso = (t) => {
      const k = Math.min(1, (t - t0) / 800)
      setV(Math.round(de + (n - de) * (1 - Math.pow(1 - k, 3))))
      if (k < 1) raf = requestAnimationFrame(paso); else ant.current = n
    }
    raf = requestAnimationFrame(paso)
    return () => cancelAnimationFrame(raf)
  }, [n])
  return v
}
export function Cifra({ n }) { return useContar(n) }

// Luz del banner: un foco que ilumina los hexágonos del fondo. Sigue al puntero; sin él, pasea solo. Se detiene cuando el banner no se ve.
export function useLuz(ref, listo) {
  useEffect(() => {
    const el = ref.current
    if (!el || !listo || sinMovimiento()) return undefined
    let raf = 0, visible = true, objetivo = null
    const pos = { x: 0.72, y: 0.4 }
    const mover = (e) => { const r = el.getBoundingClientRect(); objetivo = { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height } }
    const salir = () => { objetivo = null }
    const paso = (t) => {
      raf = 0
      if (!visible) return
      const o = objetivo || { x: 0.5 + 0.4 * Math.sin(t / 4300), y: 0.5 + 0.34 * Math.sin(t / 3000 + 1.2) }
      pos.x += (o.x - pos.x) * 0.07; pos.y += (o.y - pos.y) * 0.07
      el.style.setProperty('--lx', (pos.x * 100).toFixed(1) + '%'); el.style.setProperty('--ly', (pos.y * 100).toFixed(1) + '%')
      raf = requestAnimationFrame(paso)
    }
    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible && !raf) raf = requestAnimationFrame(paso) })
    io.observe(el)
    el.addEventListener('pointermove', mover); el.addEventListener('pointerleave', salir)
    raf = requestAnimationFrame(paso)
    return () => { cancelAnimationFrame(raf); io.disconnect(); el.removeEventListener('pointermove', mover); el.removeEventListener('pointerleave', salir) }
  }, [ref, listo])
}

function Pestanas({ vista, cambiar, n, compacta = false }) {
  return (
    <div className={'pv-tabs' + (compacta ? ' compacta' : '')} role="tablist" aria-label="Secciones">
      <span className="pv-tab-luz" style={{ transform: vista === 'galeria' ? 'translateX(100%)' : 'none' }} />
      <button type="button" role="tab" aria-selected={vista === 'generar'} className={vista === 'generar' ? 'on' : ''} onClick={() => cambiar('generar')}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13 2 4 14h7l-1 8 9-12h-7z" /></svg>Generar</button>
      <button type="button" role="tab" aria-selected={vista === 'galeria'} className={vista === 'galeria' ? 'on' : ''} onClick={() => cambiar('galeria')}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="7.5" height="7.5" rx="2" /><rect x="13.5" y="3" width="7.5" height="7.5" rx="2" /><rect x="3" y="13.5" width="7.5" height="7.5" rx="2" /><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="2" /></svg>Galería<em>{n}</em></button>
    </div>
  )
}

// ---------- Galería: los videos ya generados del curso, quién los pidió y cuándo ----------
const cuando = (iso) => {
  const f = new Date(iso)
  if (isNaN(f)) return ''
  return f.toLocaleDateString('es-CO', { day: 'numeric', month: 'short' }).replace(' de ', ' ') + ', ' + f.toLocaleTimeString('es-CO', { hour: 'numeric', minute: '2-digit' })
}
const hace = (iso) => {
  const s = (Date.now() - new Date(iso).getTime()) / 1000
  if (!(s >= 0)) return 'ahora'
  if (s < 60) return 'hace un momento'
  const m = Math.floor(s / 60); if (m < 60) return 'hace ' + m + ' min'
  const h = Math.floor(m / 60); if (h < 24) return 'hace ' + h + ' h'
  const d = Math.floor(h / 24); return d === 1 ? 'ayer' : d < 30 ? 'hace ' + d + ' días' : cuando(iso).split(',')[0]
}
const iniciales = (n) => String(n || '?').trim().split(/\s+/).slice(0, 2).map((x) => x[0]).join('').toUpperCase() || '?'
const tonoDe = (n) => { let h = 0; for (const c of String(n || '')) h = (h * 31 + c.charCodeAt(0)) % 360; return h }
const IcoPlay = <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.5v15l13-7.5z" /></svg>

// Dónde se ve un video ya generado: la página con el video y su transcripción (Spaces), incrustada en Praxia; si no la hay, el mp4 suelto.
const urlVideo = (archivos) => ((archivos || []).find((a) => a.paginaUrl) || {}).paginaUrl || ((archivos || []).find((a) => a.videoUrl) || {}).videoUrl || ''
const datosVer = (titulo, archivos) => {
  const a = archivos || []
  const base = a.find((x) => x.tipo === 'html') || a.find((x) => x.enlace) || {}
  return { titulo, paginaUrl: (a.find((x) => x.paginaUrl) || {}).paginaUrl || '', videoUrl: (a.find((x) => x.videoUrl) || {}).videoUrl || '', drive: base.enlace || '' }
}
const verVideo = (d) => window.dispatchEvent(new CustomEvent('praxia:ver-video', { detail: d }))

// Mientras se ve un video, las tarjetas de la galería sueltan los suyos: el navegador abre 6 conexiones a la vez con el almacenamiento y las
// portadas las ocupaban todas, así que el video abierto se quedaba esperando su turno. Al cerrarlo, las portadas se vuelven a pedir.
let viendo = 0
const alCambiar = new Set()
const suscribir = (f) => { alCambiar.add(f); return () => alCambiar.delete(f) }
const hayVideoAbierto = () => viendo > 0
const useVideoAbierto = () => useLayoutEffect(() => {
  viendo += 1; alCambiar.forEach((f) => f())
  return () => { viendo -= 1; alCambiar.forEach((f) => f()) }
}, [])

// Ventana con el video del pedido: la página completa (video + transcripción) en un marco; los videos antiguos, solo el mp4 y el enlace a Drive.
export function VerVideo({ d, cerrar }) {
  const caja = useRef(null)
  useVideoAbierto()
  useFocoDialogo(caja)
  useEffect(() => {
    const f = (e) => { if (e.key === 'Escape') cerrar() }
    document.addEventListener('keydown', f)
    return () => document.removeEventListener('keydown', f)
  }, [cerrar])
  return createPortal(
    <div ref={caja} className="pv-rev pv-ver" role="dialog" aria-modal="true" aria-label={'Video ' + d.titulo}>
      <div className="pv-rev-cab">
        <b>{d.titulo}</b>
        {d.paginaUrl && <a className="pv-boton sec chico" href={d.paginaUrl} target="_blank" rel="noopener noreferrer">Abrir aparte ↗</a>}
        <button type="button" className="pv-boton sec chico" onClick={cerrar} autoFocus>Cerrar</button>
      </div>
      {d.paginaUrl
        ? <iframe className="pv-rev-marco" title={'Video ' + d.titulo} src={d.paginaUrl} sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox" allow="fullscreen" allowFullScreen referrerPolicy="no-referrer" />
        : <div className="pv-ver-solo">
            {d.videoUrl && <video src={d.videoUrl} controls autoPlay playsInline />}
            <p>{d.videoUrl ? 'Este video se generó antes de que existiera la página con la transcripción; para verla, regenérelo.' : 'No hay una copia para ver aquí.'}</p>
            {d.drive && <a className="pv-boton chico" href={d.drive} target="_blank" rel="noopener noreferrer">Abrir la página en Drive ↗</a>}
          </div>}
    </div>,
    document.body,
  )
}

function TarjetaGaleria({ it, i, abrir }) {
  const k = tipoDe(it.formato)
  const raiz = useRef(null), vid = useRef(null)
  const [src, setSrc] = useState('')
  const suelta = useSyncExternalStore(suscribir, hayVideoAbierto)
  useLayoutEffect(() => { if (suelta && vid.current) vid.current.load() }, [suelta]) // quitar el src no corta la descarga: la corta load()
  useEffect(() => { // el video se pide solo cuando la tarjeta está por verse
    if (!it.videoUrl || !raiz.current) return undefined
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setSrc(it.videoUrl + '#t=0.8'); io.disconnect() } }, { rootMargin: '240px' })
    io.observe(raiz.current)
    return () => io.disconnect()
  }, [it.videoUrl])
  const jugar = () => { const v = vid.current; if (v && !suelta && !sinMovimiento()) { v.currentTime = 0; v.play().catch(() => {}) } }
  const parar = () => { const v = vid.current; if (v) { v.pause(); v.currentTime = 0.8 } }
  const portada = (
    <>
      {src && <video ref={vid} src={suelta ? undefined : src} muted loop playsInline preload="metadata" />}
      {(!src || suelta) && <span className="vg-sin"><IcoFormato f={it.formato} /></span>}
      {it.videoUrl && <span className="vg-play">{IcoPlay}</span>}
      <span className="vg-chip">{it.formato || 'Video'}</span>
    </>
  )
  return (
    <li ref={raiz} className={'vg-card ' + k} style={{ '--i': Math.min(i, 16) }} onMouseEnter={jugar} onMouseLeave={parar} onFocus={jugar} onBlur={parar}>
      {it.videoUrl
        ? <button type="button" className="vg-portada" onClick={() => abrir(it.id)} aria-label={'Ver el video ' + it.titulo}>{portada}</button>
        : <div className="vg-portada sin">{portada}</div>}
      <div className="vg-cuerpo">
        <b className="vg-cod">{it.codigo}</b>
        <h3 title={it.titulo}>{it.titulo}</h3>
        {it.curso && <small className="vg-curso" title={[it.programa, it.curso].filter(Boolean).join(' · ')}>{it.curso}</small>}
        <div className="vg-quien">
          <span className="vg-av" style={{ background: 'hsl(' + tonoDe(it.pedidoPor) + ' 52% 38%)' }} aria-hidden="true">{iniciales(it.pedidoPor)}</span>
          <span><b>{it.pedidoPor || 'Sin dato de quién lo pidió'}</b><small>{hace(it.terminadoEn)}</small><small className="exacta">{cuando(it.terminadoEn)}</small></span>
        </div>
        <div className="vg-acc">
          {it.videoUrl && <button type="button" className="pv-boton chico" onClick={() => abrir(it.id)}>Ver video</button>}
          {(it.paginaUrl || it.videoUrl) && <button type="button" className="pv-boton chico" onClick={() => verVideo({ titulo: it.titulo, paginaUrl: it.paginaUrl, videoUrl: it.videoUrl, drive: it.enlace })}>Abrir video</button>}
          {it.enlace && <a className="pv-boton sec chico" href={it.enlace} target="_blank" rel="noopener noreferrer">{it.paginaUrl ? 'Drive ↗' : 'Abrir en Drive ↗'}</a>}
        </div>
      </div>
    </li>
  )
}

function Visor({ lista, id, cerrar, ir }) {
  const caja = useRef(null)
  useVideoAbierto()
  useFocoDialogo(caja)
  const it = lista.find((x) => x.id === id)
  useEffect(() => {
    const tecla = (e) => { if (e.key === 'Escape') cerrar(); else if (e.key === 'ArrowRight') ir(1); else if (e.key === 'ArrowLeft') ir(-1) }
    window.addEventListener('keydown', tecla)
    const antes = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { window.removeEventListener('keydown', tecla); document.body.style.overflow = antes }
  }, [cerrar, ir])
  if (!it) return null
  return createPortal(
    <div ref={caja} className="vg-visor" role="dialog" aria-modal="true" aria-label={it.titulo} onClick={(e) => { if (e.target === e.currentTarget) cerrar() }}>
      <div className={'vg-panel ' + tipoDe(it.formato)}>
        <button type="button" className="vg-x" onClick={cerrar} aria-label="Cerrar">×</button>
        <video key={it.id} src={it.videoUrl} controls autoPlay playsInline />
        <div className="vg-info">
          <div className="vg-info-t"><small>{[it.formato, it.codigo].filter(Boolean).join(' · ')}</small><b>{it.titulo}</b>
            <span>{(it.pedidoPor || 'Sin dato de quién lo pidió') + ' · ' + cuando(it.terminadoEn)}</span></div>
          {(it.paginaUrl || it.videoUrl) && <button type="button" className="vg-b" onClick={() => verVideo({ titulo: it.titulo, paginaUrl: it.paginaUrl, videoUrl: it.videoUrl, drive: it.enlace })}>Abrir página</button>}
          {it.enlace && <a className="vg-b" href={it.enlace} target="_blank" rel="noopener noreferrer">{it.paginaUrl ? 'Drive ↗' : 'Abrir en Drive ↗'}</a>}
          {lista.length > 1 && <div className="vg-nav"><button type="button" onClick={() => ir(-1)} aria-label="Anterior">‹</button><button type="button" onClick={() => ir(1)} aria-label="Siguiente">›</button></div>}
        </div>
      </div>
    </div>,
    document.body
  )
}

// `general`: la galería de todos los cursos (menú «Galería de videos»): suma filtros por curso, persona y fecha, y muestra el curso en cada tarjeta.
const PERIODOS = [['todo', 'Cualquier fecha'], ['7', 'Últimos 7 días'], ['30', 'Últimos 30 días'], ['90', 'Últimos 3 meses']]
const unicos = (items, campo) => [...new Set(items.map((x) => x[campo]).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'))
const TANDA = 24 // con cientos de videos, pintarlos todos hace la página enorme y el buscador lento
export function Galeria({ datos, general = false }) {
  const [q, setQ] = useState('')
  const busqueda = useDeferredValue(q) // la letra se ve al momento y la lista se filtra enseguida
  const [tope, setTope] = useState(TANDA)
  const [filtro, setFiltro] = useState('todos')
  const [curso, setCurso] = useState('')
  const [persona, setPersona] = useState('')
  const [periodo, setPeriodo] = useState('todo')
  const [abierto, setAbierto] = useState(null)
  const items = useMemo(() => (datos ? datos.items : []), [datos])
  const cuentas = useMemo(() => { const c = { todos: items.length, acad: 0, podcast: 0, micro: 0 }; items.forEach((x) => { c[tipoDe(x.formato)] += 1 }); return c }, [items])
  const visibles = useMemo(() => {
    const b = busqueda.trim().toLowerCase()
    const desde = periodo === 'todo' ? 0 : Date.now() - Number(periodo) * 86400000
    return items.filter((x) => (filtro === 'todos' || tipoDe(x.formato) === filtro)
      && (!curso || x.curso === curso) && (!persona || x.pedidoPor === persona) && (!desde || new Date(x.terminadoEn).getTime() >= desde)
      && (!b || [x.titulo, x.codigo, x.pedidoPor, x.formato, x.curso, x.programa, x.docente].join(' ').toLowerCase().includes(b)))
  }, [items, busqueda, filtro, curso, persona, periodo])
  useEffect(() => { setTope(TANDA) }, [busqueda, filtro, curso, persona, periodo])
  const cursos = useMemo(() => unicos(items, 'curso'), [items])
  const personas = useMemo(() => unicos(items, 'pedidoPor'), [items])
  const hayFiltro = !!(q || curso || persona || periodo !== 'todo' || filtro !== 'todos')
  const limpiar = () => { setQ(''); setCurso(''); setPersona(''); setPeriodo('todo'); setFiltro('todos') }
  const conVideo = useMemo(() => visibles.filter((x) => x.videoUrl), [visibles])
  const cerrar = useCallback(() => setAbierto(null), [])
  const ir = useCallback((paso) => setAbierto((id) => {
    const k = conVideo.findIndex((x) => x.id === id)
    return k < 0 || !conVideo.length ? id : conVideo[(k + paso + conVideo.length) % conVideo.length].id
  }), [conVideo])
  const rejilla = useMemo(() => <ul className="vg-grid" key={filtro}>{visibles.slice(0, tope).map((it, i) => <TarjetaGaleria key={it.id} it={it} i={i} abrir={setAbierto} />)}</ul>, [visibles, tope]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!datos) return <p className="pv-cargando" style={{ padding: 28 }}><span className="pv-giro" />Cargando la galería…</p>
  if (datos.error && !items.length) return <p className="pv-resultado mal" role="alert">{datos.error}</p>
  if (!items.length) {
    return (
      <section className="pg" aria-label="Galería de videos generados">
        <div className="vg-vacio">
          <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="3" /><path d="m10 9.5 5 2.5-5 2.5z" /></svg>
          <h2>{general ? 'Aún no hay videos generados' : 'Aún no hay videos generados en este curso'}</h2>
          <p>{general ? 'Cuando termine el primero, desde cualquier curso, aparecerá aquí, con quién lo pidió y a qué hora.' : 'Cuando termine el primero aparecerá aquí, con quién lo pidió y a qué hora.'}</p>
        </div>
      </section>
    )
  }
  return (
    <section className="pg" aria-label="Galería de videos generados">
      <div className="vg-barra">
        <label className="vg-buscar">
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m21 21-4.3-4.3" /></svg>
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={general ? 'Buscar por título, código, curso o persona' : 'Buscar por título, código o persona'} aria-label="Buscar en la galería" />
        </label>
        <div className="vg-filtros" role="group" aria-label="Filtrar por formato">
          {[['todos', 'Todos'], ['acad', 'Video académico'], ['podcast', 'Podcast'], ['micro', 'Microlearning']].filter(([k]) => k === 'todos' || cuentas[k]).map(([k, rot]) => (
            <button key={k} type="button" aria-pressed={filtro === k} className={'vg-filtro' + (filtro === k ? ' on' : '')} onClick={() => setFiltro(k)}>{rot}<em>{cuentas[k]}</em></button>
          ))}
        </div>
        {general && (
          <div className="vg-selectores">
            <label className="vg-sel"><span>Curso</span><select value={curso} onChange={(e) => setCurso(e.target.value)}><option value="">Todos los cursos ({cursos.length})</option>{cursos.map((c) => <option key={c} value={c}>{c}</option>)}</select></label>
            <label className="vg-sel"><span>Pedido por</span><select value={persona} onChange={(e) => setPersona(e.target.value)}><option value="">Todas las personas ({personas.length})</option>{personas.map((c) => <option key={c} value={c}>{c}</option>)}</select></label>
            <label className="vg-sel"><span>Fecha</span><select value={periodo} onChange={(e) => setPeriodo(e.target.value)}>{PERIODOS.map(([k, r]) => <option key={k} value={k}>{r}</option>)}</select></label>
            {hayFiltro && <button type="button" className="vg-limpiar" onClick={limpiar}>Quitar filtros</button>}
          </div>
        )}
      </div>
      {general && <p className="vg-cuenta" role="status">{visibles.length === items.length ? items.length + ' videos' : visibles.length + ' de ' + items.length + ' videos'}</p>}
      {visibles.length === 0
        ? <p className="pv-texto vg-nada">Ningún video coincide con la búsqueda.</p>
        : rejilla}
      {visibles.length > tope && <div className="vg-mas"><button type="button" className="pv-boton sec" onClick={() => setTope((n) => n + TANDA)}>Ver más ({visibles.length - tope})</button></div>}
      {abierto && <Visor lista={conVideo} id={abierto} cerrar={cerrar} ir={ir} />}
    </section>
  )
}

const IcoReloj = <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="13" r="8" /><path d="M12 9v4l2.5 2" /><path d="M9 2h6" /></svg>

// ---------- Paquete de edición (.zip) de un video: listo (con enlace), preparándose o fallido ----------
const editablesDe = (archivos) => {
  const e = (archivos || []).filter((a) => a.tipo === 'editables')
  const listos = e.filter((a) => a.editablesUrl)
  const preparando = !listos.length && e.some((a) => a.estado === 'preparando')
  return { listos, preparando, error: !listos.length && !preparando ? e.find((a) => a.estado === 'error') : null }
}
const antesEnFila = (n) => (n === 1 ? 'hay 1 video antes' : 'hay ' + n + ' videos antes')
// Sin lugar en la fila (delante vacío) el video espera por otra cosa, p. ej. a que ElevenLabs vuelva a responder: el servicio dice por qué
const textoEnCola = (d, msg) => (d.delante == null && msg ? msg : (d.aprobado ? 'Aprobado: ' : 'En la cola: ') + (d.delante > 0 ? antesEnFila(d.delante) : 'empieza en cuanto se libere el turno'))

// ---------- Avance de un video: porcentaje, barra, reloj, fases y línea de estado ----------
function Avance({ t, nombre, sesgo }) {
  const [, tic] = useState(0)
  useEffect(() => { const id = setInterval(() => tic((n) => n + 1), 1000); return () => clearInterval(id) }, [])
  const d = t.detalle || {}
  const enCola = t.estado === 'en_cola' || t.estado === 'enviando'
  const pausa = t.estado === 'en_revision' // esperando aprobación: la barra queda donde empieza la voz
  const diseno = pausa || (enCola && d.aprobado)
  const pct = pausa ? 34 : Math.max(0, Math.min(100, t.progreso || 0))
  const fases = pausa ? [...FASES.slice(0, 2), ['aprobacion', 'Auditoría'], ...FASES.slice(2)] : FASES
  const activa = diseno ? 2 : Math.max(0, fases.findIndex((f) => f[0] === PASO_A_FASE[t.paso]))
  const clase = (i) => (enCola && !diseno ? '' : i < activa ? 'hecha' : i === activa ? (pausa ? 'pendiente' : enCola ? '' : 'activa') : '')
  const msg = sinPrefijo(t.mensaje)
  const desde = Date.parse(d.corre_desde || d.inicio || '')
  const s = desde ? (Date.now() + (sesgo || 0) - desde) / 1000 : null
  const resta = s != null && pct >= 8 && s > 25 && pct < 99 ? Math.max(5, s * (100 - pct) / pct) : null
  const historia = (d.eventos || []).map((e) => mmss(e.t) + '  ' + sinPrefijo(e.m)).join('\n')
  return (
    <div className="pv-proc">
      <div className="pv-proc-cab">
        <div className="pv-pct"><b>{pct}</b><small>%</small></div>
        <div className={'pv-barra-g' + (enCola || pausa ? ' quieta' : '')} role="progressbar" aria-label={'Avance de ' + nombre} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}><i style={{ width: pct + '%' }} /></div>
        {!diseno && s != null && (
          <div className="pv-reloj"><span>{IcoReloj}<b>{mmss(s)}</b></span>{resta != null && <span>faltan ~<b>{humano(resta)}</b></span>}</div>
        )}
      </div>
      <ol className="pv-fases">
        {fases.map((f, i) => <li key={f[0]} className={clase(i)}><span className="ic"><Trazo>{clase(i) === 'hecha' ? <path d="m5 12.5 4.5 4.5L19 7.5" /> : ICO[f[0]]}</Trazo></span>{f[1]}</li>)}
      </ol>
      <div className={'pv-vivo' + (enCola ? ' espera' : '') + (pausa ? ' pausa' : '')} role="status" title={historia}>
        <span className="orbe" aria-hidden="true" />
        <span className="txt">{pausa ? TEXTO_PAUSA(t.auditoria) : t.estado === 'enviando' ? msg || 'Enviando el pedido al servicio de videos' : enCola ? textoEnCola(d, msg) : msg || 'Preparando'}</span>
      </div>
    </div>
  )
}

const TEXTO_PAUSA = (a) => (!a ? 'Diapositivas listas: falta revisarlas y mandarlas a auditoría' : a.estado === 'aprobado' ? 'Tiene las dos aprobaciones: falta generar el video' : a.estado === 'voz' ? (a.vozError ? 'No se pudo grabar la voz: vuelva a pedirla' : 'Grabando la voz para el auditor de calidad') : a.estado === 'correccion' ? 'Le pidieron cambios en el video' : 'Lo está revisando el auditor ' + (a.nivel === 2 ? 'de calidad' : 'pedagógico'))
// ---------- Un pedido en «Avance» ----------
function Pedido({ t, v, puede, ocupado, accion, revisar, sesgo }) {
  const d = t.detalle || {}
  const activo = !t.final
  const html = t.archivos.find((a) => a.tipo === 'html')
  const archivo = html || t.archivos.find((a) => a.tipo !== 'editables')
  const { listos: editables, preparando: editablesPreparando, error: editablesError } = editablesDe(t.archivos) // paquete para editar el video (Spaces, carpeta Editables)
  const video = urlVideo(t.archivos)
  const nombre = (v && (v.codigo || v.id)) || t.codigo || t.titulo || ''
  const titulo = (v && v.titulo) || t.titulo || t.codigo || 'Guion'
  const avisos = t.estado === 'subido' || t.estado === 'error_drive' ? (d.avisos || []) : []
  const pill = avisos.length && t.estado === 'subido' ? ['con_avisos', 'Listo con avisos'] : enQueVa(t)
  const total = d.tiempo_s || (d.inicio && d.fin ? (Date.parse(d.fin) - Date.parse(d.inicio)) / 1000 : 0)
  return (
    <li className="pv-fila" data-t={t.id} data-e={t.estado}>
      <div className="pv-encabezado">
        <div className="pv-tit">{titulo}{nombre && nombre !== titulo && <div className="pv-origen">{nombre}</div>}</div>
        <div className="pv-lado">
          {d.nivel && <span className="pv-etiqueta nivel">{NIVELES[d.nivel] || d.nivel}</span>}
          {(d.formato_video || (v && v.formato)) && <span className="pv-etiqueta">{FORMATOS[d.formato_video] || (v && v.formato)}</span>}
          <span className={'pv-pill ' + pill[0]}>{pill[1]}{t.estado === 'procesando' && t.progreso != null ? ' · ' + Math.round(t.progreso) + ' %' : ''}</span>
          {puede && activo && <button type="button" className="pv-boton sec chico peligro" disabled={ocupado} onClick={() => accion(t, 'cancelar')}>Cancelar</button>}
        </div>
      </div>
      {activo ? <Avance t={t} nombre={nombre || titulo} sesgo={sesgo} /> : <div className="pv-progreso"><i style={{ width: (t.estado === 'subido' || t.estado === 'error_drive' ? 100 : t.progreso || 0) + '%' }} /></div>}
      {t.estado === 'subido' && total > 0 && <div className="pv-hecho"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>Generado en {humano(total)}</div>}
      {!activo && t.error && <div className="pv-msg mal">{t.error}</div>}
      {seReintenta(t) && <div className="pv-msg">El video está hecho y no hace falta generarlo otra vez: la subida se vuelve a intentar sola en las próximas horas. También puede reintentarla ahora.</div>}
      {!activo && !t.error && t.mensaje && t.estado !== 'subido' && <div className="pv-msg">{sinPrefijo(t.mensaje)}</div>}
      {avisos.length > 0 && <div className="pv-avisos"><b>Revise el video antes de usarlo:</b><ul>{avisos.map((a, i) => <li key={i}>{a}</li>)}</ul></div>}
      <div className="pv-archivos">
        {t.estado === 'en_revision' && t.revisionUrl && (
          <div className="pv-arch pv-aud">{puede && t.auditoria ? <Aprobaciones a={t.auditoria} /> : <span>{puede ? 'Revise las diapositivas y la locución, y mándelo a auditoría. Se genera cuando lo aprueben los dos auditores.' : 'Las diapositivas de este video están en revisión.'}</span>}
            <span className="acc">
              {puede && t.auditoria && t.auditoria.estado === 'aprobado' && <button type="button" className="pv-boton chico" disabled={ocupado} onClick={() => accion(t, 'aprobar')}>Generar video</button>}
              {puede && (!t.auditoria || t.auditoria.estado === 'correccion' || t.auditoria.vozError)
                ? <button type="button" className="pv-boton chico" onClick={() => revisar(t, titulo)}>{t.auditoria ? 'Corregir' : 'Revisar y mandar a auditoría'}</button>
                : <button type="button" className="pv-boton sec chico" onClick={() => revisar(t, titulo)}>Ver diapositivas</button>}
            </span></div>
        )}
        {(archivo && archivo.enlace) || video ? (
          <div className="pv-arch"><span>📁 {(archivo && archivo.nombre) || nombre}{archivo && archivo.carpeta ? <small> · {archivo.carpeta}</small> : null}</span>
            <span className="acc">
              {video && <button type="button" className="pv-boton chico" onClick={() => verVideo(datosVer(titulo, t.archivos))}>Abrir video</button>}
              {archivo && archivo.enlace && <a className={'pv-boton' + ' chico' + (video ? ' sec' : '')} href={archivo.enlace} target="_blank" rel="noopener noreferrer">Abrir en Drive ↗</a>}
            </span></div>
        ) : null}
        {editables.map((e, i) => (
          <div className="pv-arch" key={'ed' + i}><span>🎞️ Editables para edición de video{e.mb ? <small> · {e.mb} MB</small> : null}</span>
            <span className="acc"><a className="pv-boton sec chico" href={e.editablesUrl} target="_blank" rel="noopener noreferrer" download>Descargar .zip ↗</a></span></div>
        ))}
        {/* El video se entrega primero; el paquete se arma después: mientras tanto el botón dice «Generando editables…» y, al estar, pasa a «Descargar .zip» */}
        {editablesPreparando && (
          <div className="pv-arch" data-editables="preparando"><span>🎞️ Editables para edición de video<small> · se arman cuando no hay videos generándose; puede cerrar esta página</small></span>
            <span className="acc"><button type="button" className="pv-boton sec chico" disabled aria-busy="true"><i className="pv-giro" aria-hidden="true" />Generando editables…</button></span></div>
        )}
        {editablesError && (
          <div className="pv-arch" data-editables="error"><span>🎞️ Editables para edición de video<small> · no se pudieron generar{editablesError.error ? ': ' + editablesError.error : ''}</small></span>
            {puede && <span className="acc"><button type="button" className="pv-boton sec chico" disabled={ocupado} onClick={() => accion(t, 'editables')}>↻ Generar los editables otra vez</button></span>}</div>
        )}
        {puede && (t.estado === 'error' || t.estado === 'error_drive') && <div><button type="button" className="pv-boton chico" disabled={ocupado} onClick={() => accion(t, 'reintentar')}>{t.estado === 'error' ? '↻ Regenerar el video' : 'Reintentar la subida'}</button></div>}
      </div>
    </li>
  )
}

// ---------- Muestra de una voz: el audio que ElevenLabs ya tiene (no se genera nada ni se gasta) ----------
const muestrasBlob = new Map() // id de voz → dirección local del audio ya descargado
const tiempo = (s) => { const n = Math.max(0, Math.floor(s || 0)); return Math.floor(n / 60) + ':' + String(n % 60).padStart(2, '0') }
const ICO_REP = {
  play: <path d="M8 5.5v13l11-6.5z" fill="currentColor" />,
  pausa: <path d="M7 5.5h3.6v13H7zM13.4 5.5H17v13h-3.6z" fill="currentColor" />,
  atras: <path d="M6 5.5v13M19 6.2v11.6a.7.7 0 0 1-1.1.6L9.6 12.6a.7.7 0 0 1 0-1.2l8.3-5.8a.7.7 0 0 1 1.1.6Z" fill="currentColor" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />,
  sigue: <path d="M18 5.5v13M5 6.2v11.6a.7.7 0 0 0 1.1.6l8.3-5.8a.7.7 0 0 0 0-1.2L6.1 5.6A.7.7 0 0 0 5 6.2Z" fill="currentColor" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />,
  volumen: <path d="M11 4.8v14.4a.9.9 0 0 1-1.5.7L5.6 16H3a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1h2.6l3.9-3.9a.9.9 0 0 1 1.5.7ZM15.5 8.5a5 5 0 0 1 0 7M18.3 5.7a9 9 0 0 1 0 12.6" fill="currentColor" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />,
  mudo: <path d="M11 4.8v14.4a.9.9 0 0 1-1.5.7L5.6 16H3a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1h2.6l3.9-3.9a.9.9 0 0 1 1.5.7ZM16 9.5l5 5M21 9.5l-5 5" fill="currentColor" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />,
  ok: <path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />,
}
const IcoRep = ({ k }) => <svg viewBox="0 0 24 24" aria-hidden="true">{ICO_REP[k]}</svg>

// Reproductor de las muestras de voz (el audio que ya tiene ElevenLabs: no genera ni gasta nada). Adelantar/retroceder cambia a la
// voz siguiente/anterior y la reproduce; «Usar esta voz» la deja elegida para el pedido.
function ReproductorVoz({ voces, voz, onUsar }) {
  const lista = useMemo(() => voces.filter((v) => v.muestra), [voces])
  const [idx, setIdx] = useState(() => Math.max(0, lista.findIndex((v) => v.id === voz)))
  const [estado, setEstado] = useState('') // '' | 'cargando' | 'sonando' | 'pausa' | 'mal'
  const [t, setT] = useState(0)
  const [dur, setDur] = useState(0)
  const [mudo, setMudo] = useState(false)
  const audio = useRef(null) // { id, el }
  const turno = useRef(0)
  const actual = lista[Math.min(idx, lista.length - 1)]
  const parar = useCallback(() => { turno.current++; if (audio.current) { audio.current.el.pause(); audio.current = null } setT(0); setDur(0); setEstado('') }, [])
  useEffect(() => parar, [parar])
  // Si eligen la voz en la lista desplegable, el reproductor se pone en ella
  useEffect(() => { const i = lista.findIndex((v) => v.id === voz); if (i >= 0 && i !== idx) { parar(); setIdx(i) } }, [voz]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (audio.current) audio.current.el.muted = mudo }, [mudo])

  const sonar = useCallback(async (v) => {
    const mio = ++turno.current
    if (audio.current) { audio.current.el.pause(); audio.current = null }
    setT(0); setDur(0); setEstado('cargando')
    try {
      let url = muestrasBlob.get(v.id)
      if (!url) {
        const r = await fetch(RUTA_API + '/videos/voces/' + encodeURIComponent(v.id) + '/muestra', { credentials: 'same-origin', headers: { 'x-ova': '1' } })
        if (!r.ok) throw new Error('muestra')
        url = URL.createObjectURL(await r.blob())
        muestrasBlob.set(v.id, url)
      }
      if (mio !== turno.current) return
      const el = new Audio(url)
      el.muted = mudo
      el.ontimeupdate = () => setT(el.currentTime)
      el.onloadedmetadata = () => setDur(el.duration)
      el.onended = () => { setEstado('pausa'); setT(0) }
      audio.current = { id: v.id, el }
      await el.play()
      if (mio === turno.current) setEstado('sonando')
    } catch { if (mio === turno.current) { audio.current = null; setEstado('mal') } }
  }, [mudo])

  const alternar = () => {
    if (!actual) return
    if (audio.current && audio.current.id === actual.id) {
      const el = audio.current.el
      if (el.paused) { el.play(); setEstado('sonando') } else { el.pause(); setEstado('pausa') }
    } else sonar(actual)
  }
  const ir = (d) => { const n = (idx + d + lista.length) % lista.length; setIdx(n); sonar(lista[n]) }
  const saltar = (e) => { if (audio.current) { audio.current.el.currentTime = Number(e.target.value) * (dur || 0); setT(audio.current.el.currentTime) } }
  if (!actual) return null
  const elegida = voz === actual.id
  const sonando = estado === 'sonando'
  const avance = dur ? Math.min(1, t / dur) : 0
  return (
    <div className={'pv-rep' + (sonando ? ' sonando' : '') + (elegida ? ' elegida' : '')} role="group" aria-label="Escuchar las voces">
      <div className="pv-rep-top">
        <div className="pv-rep-pfp" aria-hidden="true"><i /><i /><i /><i /><i /></div>
        <div className="pv-rep-tx" key={actual.id}>
          <b>{actual.nombre}</b>
          <small>{estado === 'cargando' ? 'Cargando…' : estado === 'mal' ? 'No se pudo cargar' : 'Muestra ' + (Math.min(idx, lista.length - 1) + 1) + ' de ' + lista.length}</small>
        </div>
        <button type="button" className="pv-rep-b grande" onClick={alternar} disabled={estado === 'cargando'} aria-label={sonando ? 'Pausar' : 'Escuchar'}>{estado === 'cargando' ? <span className="pv-giro" /> : <IcoRep k={sonando ? 'pausa' : 'play'} />}</button>
      </div>
      <div className="pv-rep-prog">
        <span>{tiempo(t)}</span>
        <input type="range" min="0" max="1" step="0.001" value={avance} onChange={saltar} disabled={!dur} aria-label="Avance de la muestra" style={{ '--p': avance * 100 + '%' }} />
        <span>{tiempo(dur)}</span>
      </div>
      <div className="pv-rep-pie">
        <div className="pv-rep-nav">
          <button type="button" className="pv-rep-b" onClick={() => ir(-1)} disabled={lista.length < 2} aria-label="Voz anterior" title="Voz anterior"><IcoRep k="atras" /></button>
          <button type="button" className="pv-rep-b" onClick={() => ir(1)} disabled={lista.length < 2} aria-label="Voz siguiente" title="Voz siguiente"><IcoRep k="sigue" /></button>
          <button type="button" className="pv-rep-b" onClick={() => setMudo(!mudo)} aria-pressed={mudo} aria-label={mudo ? 'Activar el sonido' : 'Silenciar'} title={mudo ? 'Activar el sonido' : 'Silenciar'}><IcoRep k={mudo ? 'mudo' : 'volumen'} /></button>
        </div>
        <button type="button" className="pv-rep-usar" onClick={() => onUsar(actual.id)} disabled={elegida}>{elegida ? <><IcoRep k="ok" />Elegida</> : 'Usar esta voz'}</button>
      </div>
    </div>
  )
}

// ---------- Selector propio (como el del servicio) ----------
function Selector({ valor, opciones, onCambio, etiqueta }) {
  const [abierto, setAbierto] = useState(false)
  const raiz = useRef(null)
  useEffect(() => {
    const f = (e) => { if (raiz.current && !raiz.current.contains(e.target)) setAbierto(false) }
    document.addEventListener('click', f)
    return () => document.removeEventListener('click', f)
  }, [])
  const actual = opciones.find((o) => o[0] === valor) || opciones[0]
  return (
    <div className={'pv-sel' + (abierto ? ' abierto' : '')} ref={raiz} onKeyDown={(e) => { if (e.key === 'Escape') setAbierto(false) }}>
      <button type="button" className="pv-sel-btn" aria-haspopup="listbox" aria-expanded={abierto} aria-label={etiqueta} onClick={() => setAbierto(!abierto)}><span>{actual[1]}{actual[2] && <small className="pv-sel-nota">{actual[2]}</small>}</span></button>
      {abierto && (
        <div className="pv-sel-menu" role="listbox">
          {opciones.map((o) => <div key={o[0]} className="pv-sel-op" role="option" tabIndex={0} aria-selected={o[0] === valor} onClick={() => { onCambio(o[0]); setAbierto(false) }} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onCambio(o[0]); setAbierto(false) } }}>{o[1]}{o[2] && <small className="pv-sel-nota">{o[2]}</small>}</div>)}
        </div>
      )}
    </div>
  )
}

export default function PaginaVideos({ id, propietario, soloLectura = false, abrir = '', onVolver }) {
  const api = useCallback((metodo, ruta, cuerpo) => apiBase(metodo, conPropietario(ruta, propietario), cuerpo), [propietario])
  const ruta = '/videos/proyectos/' + encodeURIComponent(id)
  const [confirmar, dialogo] = useConfirmar()
  const [d, setD] = useState(null)
  useAgrupacion(d)
  const [error, setError] = useState('')
  const [aviso, setAviso] = useState(null) // { tipo: 'ok' | 'mal', texto }
  const [ocupado, setOcupado] = useState(false)
  const [enviando, setEnviando] = useState(false)
  const [sesgo, setSesgo] = useState(0)
  const [sel, setSel] = useState(() => new Set()) // videos del curso marcados para generar
  const [formato, setFormato] = useState('webm')
  const [voz, setVoz] = useState('automatica')
  const [conRevision, setConRevision] = useState(true)
  const [conEditables, setConEditables] = useState(true) // paquete para editar el video en Premiere, DaVinci o similar (tarda más y pesa más): va activo y cada quien lo apaga si no lo quiere
  const [revisando, setRevisando] = useState(abrir ? { id: abrir, titulo: '' } : null) // el pedido abierto: { id, titulo }
  const [viendo, setViendo] = useState(null) // { titulo, paginaUrl, videoUrl, drive }
  useEffect(() => {
    const f = (e) => setViendo(e.detail)
    window.addEventListener('praxia:ver-video', f)
    return () => window.removeEventListener('praxia:ver-video', f)
  }, [])
  const [vista, setVista] = useState('generar') // 'generar' | 'galeria'
  const [galeria, setGaleria] = useState(null) // { items, negado?, error? }
  const [compacto, setCompacto] = useState(false) // la cabecera resumida aparece al bajar
  const cabecera = useRef(null), hero = useRef(null)
  const montado = useRef(true)
  useEffect(() => () => { montado.current = false }, [])

  const cargar = useCallback(async () => {
    try {
      const r = await api('GET', ruta)
      if (!montado.current) return
      setD(r); setError('')
      const t = r.pedidos.map((p) => p.detalle && p.detalle.ahora).find(Boolean)
      if (t) setSesgo(Date.parse(t) - Date.now()) // diferencia entre el reloj del servicio y el de este navegador
    } catch (e) { if (montado.current) setError(e.message || 'No se pudieron cargar los videos.') }
  }, [api, ruta])
  useEffect(() => { cargar() }, [cargar])
  useAlNotificar((n) => { if (/^video/.test(n.tipo) && n.proyecto_id === id) cargar() }) // el auditor lo aprobó o pidió cambios
  // Un video ya entregado puede tener aún su paquete de edición «preparando» (el servicio lo arma después): se sigue consultando
  const preparaEditables = (p) => (p.archivos || []).some((a) => a.tipo === 'editables' && a.estado === 'preparando')
  const hayActivos = !!(d && d.pedidos.some((p) => !p.final || preparaEditables(p)))
  // Un pedido que acaba de entrar figura «en cola» hasta que se consulta al servicio, aunque ya haya empezado: durante el primer minuto y medio
  // (desde que cambia la cantidad de pedidos en espera) se consulta cada 2 s en vez de cada 5 s.
  const nEspera = d ? d.pedidos.filter((p) => p.estado === 'en_cola' || p.estado === 'enviando').length : 0
  const [pronto, setPronto] = useState(false)
  useEffect(() => {
    if (!nEspera) { setPronto(false); return undefined }
    setPronto(true)
    const id = setTimeout(() => setPronto(false), 90000)
    return () => clearTimeout(id)
  }, [nEspera])
  useEffect(() => {
    const id2 = setInterval(() => { if (!document.hidden) cargar() }, pronto ? 2000 : hayActivos ? 5000 : 30000)
    return () => clearInterval(id2)
  }, [hayActivos, pronto, cargar])
  useEffect(() => { // otra persona pudo generar videos mientras esta pestaña estaba oculta
    const alVolver = () => { if (document.visibilityState === 'visible') cargar() }
    document.addEventListener('visibilitychange', alVolver)
    return () => document.removeEventListener('visibilitychange', alVolver)
  }, [cargar])

  const cargada = !!(d || error)
  const activa = !!(d && d.activo)
  const nSubidos = d ? d.pedidos.filter((p) => p.estado === 'subido').length : 0
  const cargarGaleria = useCallback(async () => {
    try { const r = await api('GET', ruta + '/galeria'); if (montado.current) setGaleria({ items: Array.isArray(r.items) ? r.items : [] }) }
    catch (e) { if (montado.current) setGaleria({ items: [], negado: /permiso/i.test(e.message || ''), error: e.message || 'No se pudo cargar la galería.' }) }
  }, [api, ruta])
  useEffect(() => { if (activa) cargarGaleria() }, [activa, nSubidos, cargarGaleria]) // se recarga cuando termina un video
  useLuz(cabecera, cargada)
  useEffect(() => {
    const el = hero.current
    if (!el || !('IntersectionObserver' in window)) return undefined
    const io = new IntersectionObserver(([e]) => setCompacto(!e.isIntersecting), { rootMargin: '-72px 0px 0px 0px' })
    io.observe(el)
    return () => io.disconnect()
  }, [cargada])
  const hayGaleria = !!(galeria && !galeria.negado)
  const verVista = hayGaleria ? vista : 'generar'
  const cambiarVista = (v) => {
    setVista(v)
    requestAnimationFrame(() => { const m = document.querySelector('.pv-main'); if (m && window.scrollY > m.offsetTop) window.scrollTo({ top: Math.max(0, m.offsetTop - 70), behavior: 'smooth' }) })
  }

  const puede = !soloLectura && !!(d && d.configurado && d.puede) // genera quien hace los videos (rol «Videos») y la administración; los demás los ven
  const videos = d ? d.videos : []
  const unidades = useMemo(() => [...new Set(videos.map((v) => v.unidad ?? 0))].sort((a, b) => a - b), [videos])
  const nombreUnidad = (n) => (n ? 'Unidad ' + n : 'Sin unidad')
  const videoDe = useMemo(() => new Map(videos.map((v) => [v.id, v])), [videos])
  const nombreVideo = (idv) => { const v = videoDe.get(idv); return (v && (v.codigo || v.titulo)) || idv }

  // La selección se hizo con datos de antes: lo que otra persona ya pidió o terminó se quita (volver a pedirlo se cobra dos veces).
  useEffect(() => {
    if (!d) return
    const libres = new Set(d.videos.filter((v) => claveVideo(v) && !(v.trabajo && !v.trabajo.final)).map((v) => v.id))
    const fuera = [...sel].filter((x) => !libres.has(x))
    if (!fuera.length) return
    setSel((s) => new Set([...s].filter((x) => libres.has(x))))
    setAviso({ tipo: 'ok', texto: 'Se quitó de la selección lo que ya está listo o en marcha: ' + fuera.map(nombreVideo).join(', ') + '.' })
  }, [d]) // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- generar ----------
  const total = sel.size
  const generar = async () => {
    if (!total || !puede) { setAviso({ tipo: 'mal', texto: 'Marque los videos del curso que quiera generar.' }); return }
    const ok = await confirmar({
      titulo: total === 1 ? '¿Generar este video?' : '¿Generar ' + total + ' videos?',
      texto: 'Cada video tarda ' + DURACION + (conRevision ? '. Antes de generarse, usted lo revisa y lo aprueban los dos auditores' : '. Sale sin revisión y sin pasar por los auditores') + '. ' + (total > 1 ? 'Se hacen en fila: puede cerrar la página y volver después. ' : '') + (conEditables ? 'Los editables llegan después del video.' : ''),
      textoConfirmar: total === 1 ? 'Generar' : 'Generar ' + total + ' videos', tono: conRevision ? 'aviso' : 'peligro',
    })
    if (!ok) return
    setEnviando(true); setAviso(null)
    const opciones = { formato_video: formato, voz: voz === 'automatica' ? '' : voz, revision: conRevision, editables: conEditables }
    try {
      const r = await api('POST', ruta + '/generar', { recursos: [...sel], ...opciones })
      const malos = (r.pedidos || []).filter((x) => !x.ok && !x.yaListo)
      const listos = (r.pedidos || []).filter((x) => x.yaListo) // no es un fallo: otra persona ya lo generó
      const enviados = total - malos.length - listos.length
      setSel(new Set()); setConRevision(true) // apagarla vale solo para el pedido de la emergencia
      setAviso({ tipo: malos.length ? 'mal' : 'ok', texto: [
        enviados > 0 ? 'Pedido enviado: ' + enviados + ' video' + (enviados > 1 ? 's' : '') + '.' : '',
        listos.length ? 'Ya estaba listo y no se volvió a pedir: ' + listos.map((x) => nombreVideo(x.recursoId)).join(', ') + '.' : '',
        malos.length ? 'No se pidieron ' + malos.length + ': ' + malos.map((x) => nombreVideo(x.recursoId) + ' (' + x.error + ')').join(' · ') : '',
      ].filter(Boolean).join(' ') })
    } catch (e) { setAviso({ tipo: 'mal', texto: e.message || 'No se pudo pedir.' }) } finally { setEnviando(false); cargar() }
  }
  const accion = async (t, cual) => {
    if (cual === 'cancelar' && !(await confirmar({ titulo: '¿Cancelar este video?', texto: 'El servicio de videos lo detiene. Se puede volver a generar después.', textoConfirmar: 'Cancelar el video', tono: 'aviso' }))) return
    if (cual === 'aprobar' && !(await confirmar({ titulo: '¿Generar este video?', texto: 'Ya lo aprobaron los dos auditores. Se arma con las diapositivas y la voz que aprobaron.', textoConfirmar: 'Generar video', tono: 'aviso' }))) return
    setOcupado(true); setAviso(null)
    try { await api('POST', ruta + '/trabajos/' + encodeURIComponent(t.id) + '/' + cual); if (cual === 'aprobar') setRevisando(null) } catch (e) { setAviso({ tipo: 'mal', texto: e.message || 'No se pudo.' }) } finally { setOcupado(false); cargar() }
  }
  // Regenerar un video ya listo: se pide de nuevo con las opciones del panel «Generar»; el nuevo reemplaza al anterior (mismo enlace de Drive).
  const regenerar = async (v) => {
    if (!puede) return
    const ok = await confirmar({
      titulo: '¿Regenerar este video?', texto: 'Se genera de nuevo (' + DURACION + (conRevision ? '; con revisión y auditoría' : '; sin revisión ni auditoría') + ') y reemplaza al actual: el enlace de la página en Drive es el mismo.',
      textoConfirmar: 'Regenerar', tono: 'aviso',
    })
    if (!ok) return
    setEnviando(true); setAviso(null)
    try {
      const r = await api('POST', ruta + '/generar', { recursos: [v.id], repetir: true, formato_video: formato, voz: voz === 'automatica' ? '' : voz, revision: conRevision, editables: conEditables })
      setConRevision(true)
      const mal = (r.pedidos || []).find((x) => !x.ok)
      setAviso(mal ? { tipo: 'mal', texto: 'No se pidió: ' + mal.error } : { tipo: 'ok', texto: 'Pedido enviado: se está regenerando ' + (v.codigo || v.titulo) + '.' })
    } catch (e) { setAviso({ tipo: 'mal', texto: e.message || 'No se pudo pedir.' }) } finally { setEnviando(false); cargar() }
  }
  // Eliminar un video ya listo: se borra de Spaces (video y página incrustada) y el recurso vuelve a «Sin generar». La página de Drive se queda.
  const eliminar = async (v, t) => {
    if (!puede) return
    const ok = await confirmar({
      titulo: '¿Eliminar este video?', texto: 'Se borra el video y su página del servidor y ' + (v.codigo || v.titulo) + ' vuelve a quedar «Sin generar». La página que ya está en Drive no se toca: se actualiza sola cuando lo vuelva a generar.',
      textoConfirmar: 'Eliminar el video', tono: 'aviso',
    })
    if (!ok) return
    setOcupado(true); setAviso(null)
    try { await api('POST', ruta + '/trabajos/' + encodeURIComponent(t.id) + '/eliminar'); setAviso({ tipo: 'ok', texto: 'Video eliminado: ' + (v.codigo || v.titulo) + ' quedó pendiente.' }) } catch (e) { setAviso({ tipo: 'mal', texto: e.message || 'No se pudo eliminar.' }) } finally { setOcupado(false); cargar() }
  }
  // La revisión previa solo se apaga en una emergencia: sin ella el video sale sin que nadie lo revise.
  const cambiarRevision = async () => {
    if (!conRevision) return setConRevision(true)
    if (await confirmar({ titulo: '¿Apagar la revisión previa?', texto: 'Úselo solo en una emergencia: los videos que pida ahora se generan de una vez, sin revisión y sin la aprobación de los dos auditores.\nQueda registrado en el Seguimiento del curso, y la revisión se vuelve a encender después de este pedido.', textoConfirmar: 'Apagar la revisión', textoCancelar: 'Dejarla encendida', tono: 'peligro', enfocarCancelar: true })) setConRevision(false)
  }
  const alternar = (v) => setSel((s) => { const n = new Set(s); if (n.has(v.id)) n.delete(v.id); else n.add(v.id); return n })
  const marcarPendientes = (u) => setSel((s) => { const n = new Set(s); videos.filter((v) => (v.unidad ?? 0) === u && esPendiente(v)).forEach((v) => n.add(v.id)); return n })

  // ---------- revisión dentro de Praxia ----------
  const abrirRevision = (t, titulo) => setRevisando({ id: t.id, titulo })
  // Si otra persona lo genera o lo cancela mientras se revisa, la ventana NO se cierra sola: se perdería lo escrito. Se avisa y se deja copiar.
  const visto = useRef(null) // el último borrador abierto que se vio en revisión: un aviso viejo de uno que ya se generó no abre nada
  const enLista = revisando && d && d.pedidos.find((p) => p.id === revisando.id)
  if (enLista && enLista.estado === 'en_revision') visto.current = enLista
  const pedidoRevisado = revisando && (enLista && (enLista.estado === 'en_revision' || (visto.current && visto.current.id === enLista.id)) ? enLista : null)
  const videoRevisado = pedidoRevisado && videoDe.get(pedidoRevisado.recursoId)

  if (!d && !error) return <div className="pv pv-pagina"><p className="pv-cargando" style={{ padding: 28 }}><span className="pv-giro" />Cargando…</p></div>
  const ahora = Date.now()
  // Un pedido que ya se volvió a hacer no se muestra: su error ya no importa y sus enlaces se borraron al publicarse el nuevo.
  const superado = (p) => { const v = videoDe.get(p.recursoId); return !!(v && v.trabajo && v.trabajo.id !== p.id) }
  const recientes = d ? d.pedidos.filter((p) => !p.final || (!superado(p) && (ahora - new Date(p.actualizadoEn).getTime() < RECIENTE_MS || p.estado === 'error' || p.estado === 'error_drive'))) : []
  const enAvance = recientes.filter((p) => p.estado !== 'borrada')
  const activos = d ? d.pedidos.filter((p) => !p.final) : []

  const nListos = videos.filter((v) => v.trabajo && v.trabajo.estado === 'subido').length
  const nProceso = activos.filter((p) => p.estado !== 'en_revision').length
  const nRevisar = activos.filter((p) => p.estado === 'en_revision').length
  const estadisticas = [[videos.length, 'Videos del curso', ''], [nListos, 'Listos', ''], [nProceso, 'En proceso', nProceso ? 'vivo' : ''], [nRevisar, 'En revisión', nRevisar ? 'vivo' : '']]
  const volver = <button type="button" className="pv-volver" title={(d && d.curso) || undefined} onClick={onVolver}><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6" /></svg><span>{(d && d.curso) || 'Volver al curso'}</span></button>

  return (
    <div className="pv pv-pagina">
      {dialogo}
      {activa && (
        <div className={'pv-mini' + (compacto ? ' ver' : '')} inert={!compacto}>
          <div className="pv-mini-in">
            <div className="pv-mini-marca"><Praxia claro /></div>
            <b className="pv-mini-t">Generación de <span>videos</span></b>
            {hayGaleria && <Pestanas vista={verVista} cambiar={cambiarVista} n={galeria.items.length} compacta />}
            {volver}
          </div>
        </div>
      )}
      <header className="pv-cabecera" ref={cabecera}>
        <div className="pv-fondo" aria-hidden="true"><i className="pv-orbe a" /><i className="pv-orbe b" /><i className="pv-orbe c" /><i className="pv-brillo" /></div>
        <div className="pv-cab-in">
          <div className="pv-top">
            <div className="pv-marca"><Praxia claro /><small>{LEMA}</small></div>
            {volver}
          </div>
          <div className="pv-hero" ref={hero}>
            <h1>Generación de <span>videos</span></h1>
            {activa && <ul className="pv-stats" aria-label="Resumen">{estadisticas.map(([n, rotulo, clase]) => <li key={rotulo} className={clase}><b><Cifra n={n} /></b><span>{rotulo}</span></li>)}</ul>}
            {hayGaleria && <Pestanas vista={verVista} cambiar={cambiarVista} n={galeria.items.length} />}
          </div>
        </div>
      </header>
      <main className="pv-main">
      {error && <p className="pv-resultado mal" role="alert">{error}</p>}
      {d && !d.activo && <p className="pv-resultado mal">La generación de videos está apagada; la enciende la administración.</p>}
      {d && d.activo && !d.configurado && <p className="pv-resultado mal">La generación de videos no está activada en este servidor (falta la clave del servicio de videos).</p>}
      {activa && verVista === 'galeria' && <Galeria datos={galeria} />}
      {activa && verVista === 'generar' && (
        <div className="pv-app">
          <div className="pv-col">
            <section className="pv-paso">
              <h2><span className="n">1</span>Videos de los guiones del curso</h2>
              {!d.carpeta && <p className="pv-resultado mal">El curso no tiene registrada su carpeta de Drive: allí se guardan los videos. Regístrela en el curso antes de generar.</p>}
              {videos.length === 0 && <p className="pv-texto">Este curso no tiene videos en sus guiones.</p>}
              {videos.length > 0 && (
                <div className="pv-curso" aria-label="Videos del curso">
                  {unidades.map((u) => {
                    const vs = videos.filter((v) => (v.unidad ?? 0) === u)
                    const libres = vs.filter(esPendiente).length
                    return (
                      <div key={u} className="pv-unidad">
                        <div className="pv-u-cab">
                          <span className="pv-u-n">{u ? 'U' + u : '·'}</span>
                          <div className="pv-u-tt"><h3>{nombreUnidad(u)}</h3><small>{vs.filter((v) => v.trabajo && v.trabajo.estado === 'subido').length} de {vs.length} listos</small></div>
                          {puede && libres > 1 && <button type="button" className="pv-boton sec chico" onClick={() => marcarPendientes(u)}>Marcar los pendientes ({libres})</button>}
                        </div>
                        <ul className="pv-lista">
                          {vs.map((v, k) => {
                            const t = v.trabajo
                            const libre = claveVideo(v) && !(t && !t.final)
                            const ed = editablesDe(t && t.archivos)
                            const malo = !!v.noSePuede || !!(t && ['error', 'error_drive', 'rechazada', 'fallo_envio'].includes(t.estado))
                            return (
                              <li key={v.id} style={{ '--i': k }} className={'pv-vid ' + tipoDe(v.formato) + (sel.has(v.id) ? ' marcado' : '') + (libre ? '' : ' fijo') + (malo ? ' malo' : '')}>
                                <label className="pv-check">
                                  <input type="checkbox" checked={sel.has(v.id)} disabled={!puede || !libre} onChange={() => alternar(v)} />
                                  <span className="pv-tarjeta">
                                    <span className="pv-v-cab"><span className="pv-v-ic"><IcoFormato f={v.formato} /></span><span className="pv-v-fm">{v.formato}</span>
                                      <span className="pv-ok" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg></span></span>
                                    <b className="pv-v-cod">{v.codigo || v.id}</b>
                                    <span className="pv-v-ti">{v.titulo}</span>
                                    <span className="pv-v-pie">{t ? <span className={'pv-pill ' + enQueVa(t)[0]}>{enQueVa(t)[1]}</span> : <span className="pv-pill">Sin generar</span>}</span>
                                    {v.noSePuede && <span className="pv-alerta"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 9v4M12 17v.01" /><path d="M10.3 3.9 2 18a2 2 0 0 0 1.7 3h16.6a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" /></svg><span>{v.noSePuede}</span></span>}
                                  </span>
                                </label>
                                {t && t.estado === 'subido' && (
                                  <div className="pv-v-acc">
                                    {urlVideo(t.archivos) && <button type="button" className="pv-v-abrir" onClick={() => verVideo(datosVer(v.titulo, t.archivos))}>{IcoPlay}Abrir video</button>}
                                    {/* Los editables se quedan aquí: en «Avance» la fila se oculta a la media hora de terminar */}
                                    {ed.listos.map((e, i) => <a key={'ed' + i} className="pv-v-sec pv-v-zip" href={e.editablesUrl} target="_blank" rel="noopener noreferrer" download>Descargar editables (.zip){e.mb ? <small> · {e.mb} MB</small> : null}</a>)}
                                    {ed.preparando && <button type="button" className="pv-v-sec pv-v-zip" disabled aria-busy="true"><i className="pv-giro" aria-hidden="true" />Generando editables…</button>}
                                    {ed.error && puede && <button type="button" className="pv-v-sec pv-v-zip" disabled={ocupado || enviando} title={'No se pudieron generar' + (ed.error.error ? ': ' + ed.error.error : '')} onClick={() => accion(t, 'editables')}>↻ Generar los editables otra vez</button>}
                                    {puede && <button type="button" className="pv-v-sec" disabled={ocupado || enviando} onClick={() => regenerar(v)}>Regenerar</button>}
                                    {puede && <button type="button" className="pv-v-sec peligro" disabled={ocupado || enviando} onClick={() => eliminar(v, t)}>Eliminar</button>}
                                  </div>
                                )}
                              </li>
                            )
                          })}
                        </ul>
                      </div>
                    )
                  })}
                </div>
              )}
            </section>

            {enAvance.length > 0 && (
              <section className="pv-paso" aria-label="Avance">
                <h2><span className="n">2</span>Avance</h2>
                <ul className="pv-filas">
                  {enAvance.map((p) => <Pedido key={p.id} t={p} v={videoDe.get(p.recursoId)} puede={puede} ocupado={ocupado} accion={accion} revisar={abrirRevision} sesgo={sesgo} />)}
                </ul>
              </section>
            )}
          </div>

          <aside className="pv-lateral">
            {!puede && !soloLectura && d.configurado && <section className="pv-paso pv-accion"><h2>Solo para ver</h2><div className="pv-texto">Los videos los genera el equipo de videos. Aquí puede ver en qué va cada uno y descargar los que ya están listos.</div></section>}
            {puede && (
              <section className="pv-paso pv-accion">
                <h2><span className="n">▶</span>Generar</h2>
                <div className="pv-total"><b key={total}>{total}</b><span>video{total === 1 ? '' : 's'} por generar</span></div>
                <div className="pv-texto">{total
                  ? <>Se generarán <b>{total}</b> video{total > 1 ? 's' : ''} y se guardarán en la carpeta del curso (Audiovisuales).</>
                  : 'Marque los videos del curso que quiera generar.'}</div>
                <button type="button" className="pv-interruptor" role="switch" aria-checked={conRevision} onClick={cambiarRevision} title="Usted revisa las diapositivas y las aprueban los dos auditores antes de generar el video; el de calidad también oye la voz"><span className="caja" />Revisar antes de generar</button>
                {!conRevision && <div className="pv-aviso-gen mal" role="alert">Revisión apagada: estos videos salen sin que nadie los revise ni los aprueben los auditores.</div>}
                <button type="button" className="pv-interruptor" role="switch" aria-checked={conEditables} onClick={() => setConEditables(!conEditables)} title="Además del video, un paquete .zip para editarlo en Premiere, DaVinci Resolve o similar: clips por escena sin subtítulos, voz y música por separado, subtítulos y la secuencia armada. Se guarda junto al video, en la carpeta Editables"><span className="caja" />Incluir editables para edición de video</button>
                <div className="pv-formato">Formato del video<Selector valor={formato} opciones={FORMATO_ARCHIVO} onCambio={setFormato} etiqueta="Formato del video" /></div>
                {d.voces.length > 0 && <div className="pv-formato">Voz<Selector valor={voz} onCambio={setVoz} etiqueta="Voz" opciones={[['automatica', 'Automática (según el guion)'], ...d.voces.map((v) => [v.id, v.nombre + (v.genero === 'F' ? ' · mujer' : v.genero === 'M' ? ' · hombre' : '')])]} /></div>}
                {d.voces.some((v) => v.muestra) && <ReproductorVoz voces={d.voces} voz={voz} onUsar={setVoz} />}
                {d.voces.length > 0 && <div className="pv-nota-voz">{voz !== 'automatica' ? 'Todos los videos de este pedido usarán esta voz (en un podcast, la del primer hablante; la del segundo se elige según el guion).' : conRevision ? 'Cada video usa la voz que pide su guion (género, región) o la que se infiere de lo que dice. En la revisión puede verla, escucharla y cambiarla.' : 'Cada video usa la voz que pide su guion (género, región) o la que se infiere de lo que dice. Sin revisión previa no podrá cambiarla después.'}</div>}
                <button type="button" className={'pv-boton pv-gen' + (!total ? ' inactivo' : '')} disabled={enviando} onClick={generar}>{enviando ? 'Enviando…' : <>Generar videos<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg></>}</button>
                {aviso && !revisando && <div className={'pv-aviso-gen' + (aviso.tipo === 'mal' ? ' mal' : '')} role="status">{aviso.texto}</div>}
              </section>
            )}
          </aside>
        </div>
      )}
      </main>
      {viendo && <VerVideo d={viendo} cerrar={() => setViendo(null)} />}
      {pedidoRevisado && (
        <RevisarVideo key={pedidoRevisado.id} t={pedidoRevisado} titulo={revisando.titulo || (videoRevisado && videoRevisado.titulo) || pedidoRevisado.titulo || pedidoRevisado.codigo} codigo={(videoRevisado && videoRevisado.codigo) || pedidoRevisado.codigo} ruta={ruta} propietario={propietario} puede={puede}
          accion={accion} ocupado={ocupado} error={aviso && aviso.tipo === 'mal' ? aviso.texto : ''} onCambio={cargar} onCerrar={() => { setRevisando(null); setAviso(null) }} />
      )}
    </div>
  )
}
