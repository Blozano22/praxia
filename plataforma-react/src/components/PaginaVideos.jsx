// «Generación de videos»: página propia del curso con el diseño del servicio de videos DIEPO (carpeta, guiones, opciones de generación,
// avance con fases y reloj, historial) y la revisión previa del servicio dentro de Praxia. Pide y sigue los videos del curso y los guiones
// sueltos; la generación sigue en el servicio de videos (lo llama el servidor de Praxia con su clave: aquí nunca se usa).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { api as apiBase, conPropietario } from '../lib/api.js'
import { useConfirmar } from './Confirmar.jsx'
import { LEMA, Praxia } from './Marca.jsx'
import './pagina-videos.css'

const ETIQUETA = {
  enviando: 'Enviando…', en_cola: 'En cola', procesando: 'Generando', en_revision: 'Esperando revisión', subido: 'Listo en Drive',
  error: 'Error', error_drive: 'Listo, falló la subida', cancelado: 'Cancelado', rechazada: 'No se pudo leer', borrada: 'Ya no está en el servidor', fallo_envio: 'No se pudo enviar',
}
const FORMATOS = { microlearning: 'Microlearning', podcast: 'Podcast', academico: 'Video académico' }
const NIVELES = { tecnologia: 'Tecnología', licenciatura: 'Licenciatura', especializacion: 'Especialización', doctorado: 'Doctorado' }
const FORMATO_ARCHIVO = [['mp4', 'MP4'], ['webm', 'WebM'], ['ambos', 'MP4 y WebM']]
const REPETIBLES = new Set(['cancelado', 'rechazada', 'fallo_envio', 'error', 'error_drive'])
const RECIENTE_MS = 30 * 60 * 1000
const usd = (n) => 'US$' + n.toFixed(2).replace('.', ',')
const num = (n, d = 1) => Number(n).toLocaleString('es', { maximumFractionDigits: d })
const mmss = (s) => { s = Math.max(0, Math.round(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0') }
const humano = (s) => { s = Math.max(0, Math.round(s)); const m = Math.floor(s / 60); return m ? m + ' min' + (s % 60 ? ' ' + (s % 60) + ' s' : '') : s + ' s' }
const sinPrefijo = (m) => String(m || '').replace(/^Video \d+ de \d+ \(.*?\): /, '')
const claveVideo = (v) => !v.noSePuede && (!v.trabajo || REPETIBLES.has(v.trabajo.estado))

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
const IcoReloj = <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="13" r="8" /><path d="M12 9v4l2.5 2" /><path d="M9 2h6" /></svg>

// ---------- Avance de un video: porcentaje, barra, reloj, fases y línea de estado ----------
function Avance({ t, nombre, sesgo }) {
  const [, tic] = useState(0)
  useEffect(() => { const id = setInterval(() => tic((n) => n + 1), 1000); return () => clearInterval(id) }, [])
  const d = t.detalle || {}
  const enCola = t.estado === 'en_cola' || t.estado === 'enviando'
  const pausa = t.estado === 'en_revision' // esperando aprobación: la barra queda donde empieza la voz
  const diseno = pausa || (enCola && d.aprobado)
  const pct = pausa ? 34 : Math.max(0, Math.min(100, t.progreso || 0))
  const fases = pausa ? [...FASES.slice(0, 2), ['aprobacion', 'Aprobación'], ...FASES.slice(2)] : FASES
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
        <span className="txt">{pausa ? 'Diseño listo: falta tu aprobación para grabar la voz y generar el video' : enCola ? (d.aprobado ? 'Aprobado: empieza en cuanto se libere el turno' : 'En la cola: empieza en cuanto se libere el turno') : msg || 'Preparando'}</span>
      </div>
    </div>
  )
}

// ---------- Un pedido en «Avance» ----------
function Pedido({ t, v, puede, ocupado, accion, revisar, sesgo }) {
  const d = t.detalle || {}
  const activo = !t.final
  const html = t.archivos.find((a) => a.tipo === 'html')
  const archivo = html || t.archivos[0]
  const video = (t.archivos.find((a) => a.videoUrl) || {}).videoUrl
  const nombre = (v && (v.codigo || v.id)) || t.codigo || t.titulo || ''
  const titulo = (v && v.titulo) || t.titulo || t.codigo || 'Guion'
  const avisos = t.estado === 'subido' || t.estado === 'error_drive' ? (d.avisos || []) : []
  const pill = avisos.length && t.estado === 'subido' ? ['con_avisos', 'Listo con avisos'] : [t.estado, ETIQUETA[t.estado] || t.estado]
  const total = d.tiempo_s || (d.inicio && d.fin ? (Date.parse(d.fin) - Date.parse(d.inicio)) / 1000 : 0)
  return (
    <li className="pv-fila" data-t={t.id} data-e={t.estado}>
      <div className="pv-encabezado">
        <div className="pv-tit">{titulo}{nombre && nombre !== titulo && <div className="pv-origen">{nombre}</div>}</div>
        <div className="pv-lado">
          {d.nivel && <span className="pv-etiqueta nivel">{NIVELES[d.nivel] || d.nivel}</span>}
          {(d.formato_video || (v && v.formato)) && <span className="pv-etiqueta">{FORMATOS[d.formato_video] || (v && v.formato)}</span>}
          <span className={'pv-pill ' + pill[0]}>{pill[1]}{t.estado === 'procesando' && t.progreso != null ? ' · ' + Math.round(t.progreso) + ' %' : ''}</span>
          {puede && activo && t.estado !== 'enviando' && <button type="button" className="pv-boton sec chico peligro" disabled={ocupado} onClick={() => accion(t, 'cancelar')}>Cancelar</button>}
        </div>
      </div>
      {activo ? <Avance t={t} nombre={nombre || titulo} sesgo={sesgo} /> : <div className="pv-progreso"><i style={{ width: (t.estado === 'subido' || t.estado === 'error_drive' ? 100 : t.progreso || 0) + '%' }} /></div>}
      {t.estado === 'subido' && total > 0 && <div className="pv-hecho"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>Generado en {humano(total)}</div>}
      {!activo && t.error && <div className="pv-msg mal">{t.error}</div>}
      {!activo && !t.error && t.mensaje && t.estado !== 'subido' && <div className="pv-msg">{sinPrefijo(t.mensaje)}</div>}
      {avisos.length > 0 && <div className="pv-avisos"><b>Revisa el video antes de usarlo:</b><ul>{avisos.map((a, i) => <li key={i}>{a}</li>)}</ul></div>}
      <div className="pv-archivos">
        {t.estado === 'en_revision' && t.revisionUrl && (
          <div className="pv-arch"><span>Revisa las diapositivas antes de generar el video, o apruébalo directamente.</span>
            <span className="acc">
              {puede && <button type="button" className="pv-boton chico" disabled={ocupado} onClick={() => accion(t, 'aprobar')}>Aprobar y generar</button>}
              <button type="button" className="pv-boton sec chico" onClick={() => revisar(t, titulo)}>Revisar diapositivas</button>
              <a className="pv-boton sec chico" href={t.revisionUrl} target="_blank" rel="noopener noreferrer">Abrir aparte ↗</a>
            </span></div>
        )}
        {(archivo && archivo.enlace) || video ? (
          <div className="pv-arch"><span>📁 {(archivo && archivo.nombre) || nombre}{archivo && archivo.carpeta ? <small> · {archivo.carpeta}</small> : null}</span>
            <span className="acc">
              {video && <a className="pv-boton sec chico" href={video} target="_blank" rel="noopener noreferrer">Ver video ↗</a>}
              {archivo && archivo.enlace && <a className="pv-boton chico" href={archivo.enlace} target="_blank" rel="noopener noreferrer">Abrir en Drive ↗</a>}
            </span></div>
        ) : null}
        {puede && (t.estado === 'error' || t.estado === 'error_drive') && <div><button type="button" className="pv-boton chico" disabled={ocupado} onClick={() => accion(t, 'reintentar')}>{t.estado === 'error' ? '↻ Regenerar el video' : 'Reintentar la subida'}</button></div>}
      </div>
    </li>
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
      <button type="button" className="pv-sel-btn" aria-haspopup="listbox" aria-expanded={abierto} aria-label={etiqueta} onClick={() => setAbierto(!abierto)}><span>{actual[1]}</span></button>
      {abierto && (
        <div className="pv-sel-menu" role="listbox">
          {opciones.map((o) => <div key={o[0]} className="pv-sel-op" role="option" tabIndex={0} aria-selected={o[0] === valor} onClick={() => { onCambio(o[0]); setAbierto(false) }} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onCambio(o[0]); setAbierto(false) } }}>{o[1]}</div>)}
        </div>
      )}
    </div>
  )
}

const leerBase64 = (archivo) => new Promise((ok, mal) => {
  const r = new FileReader()
  r.onload = () => ok(String(r.result).split(',')[1] || '')
  r.onerror = () => mal(new Error('No se pudo leer el archivo.'))
  r.readAsDataURL(archivo)
})

// Tarjeta de análisis de un guion suelto (como en el servicio)
function TarjetaGuion({ it, quitar, quitarVideo }) {
  const a = it.analisis
  const bloque = (x) => {
    const [mn, mx] = x.objetivo || []
    const pido = mn === mx ? num(mn) : num(mn, 2) + ' a ' + num(mx, 2)
    return (
      <>
        <div className="pv-chips">
          <span className="pv-chip lima">{FORMATOS[x.formato] || 'Plantilla temática'}</span>
          <span className="pv-chip">{NIVELES[x.nivel] || x.nivel}</span><span className="pv-chip">{x.escenas} escenas</span><span className="pv-chip">{x.palabras} palabras</span>
          {x.preguntas ? <span className="pv-chip">{x.preguntas} pregunta{x.preguntas > 1 ? 's' : ''} interactiva{x.preguntas > 1 ? 's' : ''}</span> : null}
        </div>
        {x.minutos_estimados != null && (
          <div className="pv-duracion">Duración estimada: <b>{num(x.minutos_estimados)} min</b> <span className="pv-chip">objetivo {pido} min</span>{' '}
            {x.dentro ? <span className="pv-insignia ok">✓ dentro del tiempo</span>
              : <span className="pv-insignia aviso">⚠ {x.minutos_estimados > mx ? 'más largo' : 'más corto'} de lo que pide el nivel: unas {(x.palabras_objetivo || [])[0]}–{(x.palabras_objetivo || [])[1]} palabras</span>}</div>
        )}
      </>
    )
  }
  const fuera = it.quitados || []
  const videos = a && a.videos ? a.videos : null
  return (
    <div className="pv-guion">
      <div className="pv-g-cab">
        <div className="t"><div className="nombre">{it.nombre}</div>
          <div className="titulo">{a ? (videos ? (videos.length - fuera.length) + ' video' + (videos.length - fuera.length > 1 ? 's' : '') + ' en este guion' : a.titulo) : ''}</div></div>
        <button type="button" className="pv-x" onClick={() => quitar(it.id)} aria-label="Quitar este guion" title="Quitar">×</button>
      </div>
      {it.estado === 'cargando' && <div className="pv-cargando"><span className="pv-giro" />Leyendo el guion…</div>}
      {it.estado === 'error' && <div className="pv-resultado mal">{it.error}</div>}
      {it.estado === 'listo' && (videos
        ? videos.map((v, n) => fuera.includes(n) ? null : (
          <div key={n} className="pv-video-guion"><div className="pv-cab-video"><div className="titulo-video">{v.titulo}</div>
            {videos.length - fuera.length > 1 && <button type="button" className="pv-x" onClick={() => quitarVideo(it.id, n)} aria-label="Quitar este video" title="Quitar solo este video">×</button>}</div>{bloque(v)}</div>))
        : bloque(a))}
    </div>
  )
}

export default function PaginaVideos({ id, propietario, soloLectura = false, onVolver }) {
  const api = useCallback((metodo, ruta, cuerpo) => apiBase(metodo, conPropietario(ruta, propietario), cuerpo), [propietario])
  const ruta = '/videos/proyectos/' + encodeURIComponent(id)
  const [confirmar, dialogo] = useConfirmar()
  const [d, setD] = useState(null)
  const [error, setError] = useState('')
  const [aviso, setAviso] = useState(null) // { tipo: 'ok' | 'mal', texto }
  const [ocupado, setOcupado] = useState(false)
  const [enviando, setEnviando] = useState(false)
  const [sesgo, setSesgo] = useState(0)
  const [sel, setSel] = useState(() => new Set()) // videos del curso marcados para generar
  const [items, setItems] = useState([]) // guiones sueltos
  const [carpeta, setCarpeta] = useState('')
  const [carpetaRes, setCarpetaRes] = useState(null) // { ok, texto }
  const [enlaces, setEnlaces] = useState('')
  const [formato, setFormato] = useState('mp4')
  const [voz, setVoz] = useState('aleatoria')
  const [conRevision, setConRevision] = useState(true)
  const [revisando, setRevisando] = useState(null) // { url, titulo, t }
  const [arrastra, setArrastra] = useState(false)
  const idItem = useRef(0)
  const montado = useRef(true)
  useEffect(() => () => { montado.current = false }, [])

  const cargar = useCallback(async () => {
    try {
      const r = await api('GET', ruta)
      if (!montado.current) return
      setD(r); setError('')
      const t = r.pedidos.map((p) => p.detalle && p.detalle.ahora).find(Boolean)
      if (t) setSesgo(Date.parse(t) - Date.now()) // diferencia entre el reloj del servicio y el de este navegador
      setCarpeta((c) => c || r.carpeta || '')
    } catch (e) { if (montado.current) setError(e.message || 'No se pudieron cargar los videos.') }
  }, [api, ruta])
  useEffect(() => { cargar() }, [cargar])
  const hayActivos = !!(d && d.pedidos.some((p) => !p.final))
  useEffect(() => {
    const id2 = setInterval(() => { if (!document.hidden) cargar() }, hayActivos ? 5000 : 30000)
    return () => clearInterval(id2)
  }, [hayActivos, cargar])

  const puede = !soloLectura && !!(d && d.configurado)
  const videos = d ? d.videos : []
  const unidades = useMemo(() => [...new Set(videos.map((v) => v.unidad ?? 0))].sort((a, b) => a - b), [videos])
  const nombreUnidad = (n) => (n ? 'Unidad ' + n : 'Sin unidad')
  const videoDe = useMemo(() => new Map(videos.map((v) => [v.id, v])), [videos])

  // ---------- guiones sueltos ----------
  const revisarGuion = useCallback(async (it) => {
    try {
      const cuerpo = it.base64 ? { nombre: it.nombre, base64: it.base64 } : { url: it.url }
      const a = await api('POST', ruta + '/guiones/revisar', cuerpo)
      setItems((l) => l.map((x) => (x.id === it.id ? { ...x, analisis: a, estado: 'listo' } : x)))
    } catch (e) { setItems((l) => l.map((x) => (x.id === it.id ? { ...x, estado: 'error', error: e.message } : x))) }
  }, [api, ruta])
  const agregarArchivos = async (lista) => {
    for (const f of [...lista]) {
      if (!/\.docx$/i.test(f.name)) continue
      const it = { id: ++idItem.current, nombre: f.name, estado: 'cargando' }
      try { it.base64 = await leerBase64(f) } catch (e) { it.estado = 'error'; it.error = e.message }
      setItems((l) => [...l, it])
      if (it.estado === 'cargando') revisarGuion(it)
    }
  }
  const agregarEnlaces = () => {
    const urls = (enlaces.match(/https?:\/\/\S+/g) || [])
    setEnlaces('')
    urls.forEach((u) => {
      if (items.some((i) => i.url === u)) return
      const it = { id: ++idItem.current, nombre: u, url: u, estado: 'cargando' }
      setItems((l) => [...l, it]); revisarGuion(it)
    })
  }
  const quitar = (i) => setItems((l) => l.filter((x) => x.id !== i))
  const quitarVideo = (i, n) => setItems((l) => l.map((x) => (x.id === i ? { ...x, quitados: [...(x.quitados || []), n] } : x)))
  const revisarCarpeta = async () => {
    const url = carpeta.trim()
    if (!url) return setCarpetaRes({ ok: false, texto: 'Pega el enlace de la carpeta de Drive.' })
    setCarpetaRes({ cargando: true, texto: 'Revisando la carpeta…' })
    try { const r = await api('POST', ruta + '/carpeta/revisar', { url }); setCarpetaRes({ ok: true, texto: r.nombre || 'Carpeta lista', pie: 'Los guiones sueltos se guardarán aquí' + (r.unidad ? ' (Unidad compartida)' : '') + '.' }) } catch (e) { setCarpetaRes({ ok: false, texto: e.message }) }
  }

  // ---------- generar ----------
  const listos = items.filter((i) => i.estado === 'listo')
  const cargandoGuion = items.some((i) => i.estado === 'cargando')
  const nDeGuion = (i) => (i.analisis.videos ? i.analisis.videos.filter((v, n) => !(i.quitados || []).includes(n)).length : 1)
  const nSueltos = listos.reduce((s, i) => s + nDeGuion(i), 0)
  const nCurso = sel.size
  const total = nSueltos + nCurso
  const minutos = listos.reduce((s, i) => s + (i.analisis.videos ? i.analisis.videos.filter((v, n) => !(i.quitados || []).includes(n)) : [i.analisis]).reduce((m, v) => m + (v.minutos_estimados || 2), 0), 0)
  const fueraTiempo = listos.filter((i) => i.analisis.dentro === false).length
  const generar = async () => {
    if (!total || cargandoGuion || !puede) { setAviso({ tipo: 'mal', texto: cargandoGuion ? 'Espera a que termine de leerse cada guion.' : 'Marca videos del curso o agrega al menos un guion.' }); return }
    const costo = usd(total * ((d && d.costoUsd) || 0.9))
    const ok = await confirmar({
      titulo: total === 1 ? '¿Generar este video?' : '¿Generar ' + total + ' videos?',
      texto: 'Costo estimado: ' + costo + (total > 1 ? ' (unos US$0,90 por video)' : '') + '. Cada video tarda de 3 a 9 minutos' + (conRevision ? ' y pasa por la revisión previa antes de terminarse' : '') + '.',
      textoConfirmar: total === 1 ? 'Generar' : 'Generar ' + total + ' videos', tono: 'aviso',
    })
    if (!ok) return
    setEnviando(true); setAviso(null)
    const opciones = { formato_video: formato, voz: voz === 'aleatoria' ? '' : voz, revision: conRevision }
    const partes = []
    try {
      if (nCurso) {
        const r = await api('POST', ruta + '/generar', { recursos: [...sel], ...opciones })
        const malos = (r.pedidos || []).filter((x) => !x.ok)
        partes.push(malos.length ? 'No se pidieron ' + malos.length + ': ' + malos.map((x) => x.recursoId + ' (' + x.error + ')').join(' · ') : nCurso + ' del curso')
        setSel(new Set())
      }
      if (nSueltos) {
        const excluir = {}
        listos.forEach((i) => { if ((i.quitados || []).length) excluir[i.analisis.archivo || i.nombre] = i.quitados })
        const cambiada = carpeta.trim() && carpeta.trim() !== (d.carpeta || '').trim()
        await api('POST', ruta + '/pedido', { guiones: listos.map((i) => (i.base64 ? { nombre: i.nombre, base64: i.base64 } : { url: i.url })), carpeta: cambiada ? carpeta.trim() : undefined, excluir, ...opciones })
        partes.push(nSueltos + ' suelto' + (nSueltos > 1 ? 's' : ''))
        setItems((l) => l.filter((i) => i.estado !== 'listo'))
      }
      setAviso({ tipo: partes.some((p) => p.startsWith('No se')) ? 'mal' : 'ok', texto: 'Pedido enviado: ' + partes.join(' y ') + '.' })
    } catch (e) { setAviso({ tipo: 'mal', texto: e.message || 'No se pudo pedir.' }) } finally { setEnviando(false); cargar() }
  }
  const accion = async (t, cual) => {
    if (cual === 'cancelar' && !(await confirmar({ titulo: '¿Cancelar este video?', texto: 'El servicio de videos lo detiene. Se puede volver a generar después.', textoConfirmar: 'Cancelar el video', tono: 'aviso' }))) return
    if (cual === 'aprobar' && !(await confirmar({ titulo: '¿Aprobar y generar sin revisar más?', texto: 'Se graba la voz y se genera el video con las diapositivas tal como están. Las locuciones corregidas en la revisión que no se hayan aprobado allí no se aplican.', textoConfirmar: 'Aprobar y generar', tono: 'aviso' }))) return
    setOcupado(true); setAviso(null)
    try { await api('POST', ruta + '/trabajos/' + encodeURIComponent(t.id) + '/' + cual) } catch (e) { setAviso({ tipo: 'mal', texto: e.message || 'No se pudo.' }) } finally { setOcupado(false); cargar() }
  }
  const alternar = (v) => setSel((s) => { const n = new Set(s); if (n.has(v.id)) n.delete(v.id); else n.add(v.id); return n })
  const marcarPendientes = (u) => setSel((s) => { const n = new Set(s); videos.filter((v) => (v.unidad ?? 0) === u && claveVideo(v) && !(v.trabajo && !v.trabajo.final)).forEach((v) => n.add(v.id)); return n })

  // ---------- revisión dentro de Praxia ----------
  const abrirRevision = (t, titulo) => setRevisando({ url: t.revisionUrl, titulo, t })
  useEffect(() => { // si ya se aprobó (o cambió), la revisión se cierra
    if (!revisando || !d) return
    const actual = d.pedidos.find((p) => p.id === revisando.t.id)
    if (actual && actual.estado !== 'en_revision') setRevisando(null)
  }, [d, revisando])

  if (!d && !error) return <div className="pv pv-pagina"><p className="pv-cargando" style={{ padding: 28 }}><span className="pv-giro" />Cargando…</p></div>
  const ahora = Date.now()
  const recientes = d ? d.pedidos.filter((p) => !p.final || ahora - new Date(p.actualizadoEn).getTime() < RECIENTE_MS || p.estado === 'error' || p.estado === 'error_drive') : []
  const enAvance = recientes.filter((p) => p.estado !== 'borrada')
  const activos = d ? d.pedidos.filter((p) => !p.final) : []
  const terminados = d ? d.pedidos.filter((p) => p.final) : []
  const claseHist = (p) => (!p.final ? (p.estado === 'en_revision' ? 'revision' : 'marcha') : p.estado === 'subido' ? 'listo' : p.estado === 'cancelado' || p.estado === 'borrada' ? 'cancelado' : 'problema')
  const fila = (p) => (
    <div key={p.id} className={'pv-item ' + claseHist(p)}>
      <div className="pv-item-cab"><b>{p.titulo || p.codigo || 'Guion'}</b><span className={'pv-pill ' + p.estado}>{ETIQUETA[p.estado] || p.estado}</span></div>
      <div className="pv-item-meta">{[p.codigo, p.manual ? 'guion suelto' : ''].filter(Boolean).join(' · ')}</div>
      <div className="pv-item-pie"><small>{new Date(p.pedidoEn).toLocaleString('es-CO')}</small>
        {p.archivos[0] && p.archivos[0].enlace && <a className="pv-boton sec chico" href={p.archivos[0].enlace} target="_blank" rel="noopener noreferrer">Abrir en Drive ↗</a>}</div>
    </div>
  )

  const nListos = videos.filter((v) => v.trabajo && v.trabajo.estado === 'subido').length
  const nProceso = activos.filter((p) => p.estado !== 'en_revision').length
  const nRevisar = activos.filter((p) => p.estado === 'en_revision').length
  const estadisticas = [[videos.length, 'Videos del curso'], [nListos, 'Listos'], [nProceso, 'En proceso'], [nRevisar, 'Por revisar']]

  return (
    <div className="pv pv-pagina">
      {dialogo}
      <header className="pv-cabecera">
        <div className="pv-cab-in">
          <div className="pv-top">
            <div className="pv-marca"><Praxia claro /><small>{LEMA}</small></div>
            <button type="button" className="pv-volver" onClick={onVolver}><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6" /></svg>{(d && d.curso) || 'Volver al curso'}</button>
          </div>
          <div className="pv-hero">
            <h1>Generación de <span>videos</span></h1>
            {d && d.activo && <ul className="pv-stats" aria-label="Resumen">{estadisticas.map(([n, rotulo]) => <li key={rotulo}><b>{n}</b><span>{rotulo}</span></li>)}</ul>}
          </div>
        </div>
      </header>
      <main className="pv-main">
      {error && <p className="pv-resultado mal" role="alert">{error}</p>}
      {d && !d.activo && <p className="pv-resultado mal">La generación de videos está apagada (se enciende en «Conexión n8n»).</p>}
      {d && d.activo && !d.configurado && <p className="pv-resultado mal">La generación de videos no está activada en este servidor (falta la clave del servicio de videos).</p>}
      {d && d.activo && (
        <div className="pv-app">
          <div className="pv-col">
            <section className="pv-paso">
              <h2><span className="n">1</span>Carpeta de destino en Google Drive</h2>
              <div className="pv-campo">
                <input type="text" value={carpeta} onChange={(e) => { setCarpeta(e.target.value); setCarpetaRes(null) }} onKeyDown={(e) => { if (e.key === 'Enter') revisarCarpeta() }} placeholder="https://drive.google.com/drive/folders/…" autoComplete="off" aria-label="Carpeta de Drive" disabled={!puede} />
                <button type="button" className="pv-boton sec" onClick={revisarCarpeta} disabled={!puede}>Revisar carpeta</button>
              </div>
              {carpetaRes && <div className={'pv-resultado ' + (carpetaRes.cargando ? '' : carpetaRes.ok ? 'ok' : 'mal')}>{carpetaRes.cargando && <span className="pv-giro" />}<div><b>{carpetaRes.ok ? carpetaRes.texto : ''}</b>{carpetaRes.ok ? <><br /><small>{carpetaRes.pie}</small></> : carpetaRes.texto}</div></div>}
            </section>

            <section className="pv-paso">
              <h2><span className="n">2</span>Guiones de los recursos</h2>
              {videos.length > 0 && (
                <div className="pv-curso" aria-label="Videos del curso">
                  {unidades.map((u) => {
                    const vs = videos.filter((v) => (v.unidad ?? 0) === u)
                    const libres = vs.filter((v) => claveVideo(v) && !(v.trabajo && !v.trabajo.final)).length
                    return (
                      <div key={u} className="pv-unidad">
                        <div className="pv-u-cab">
                          <span className="pv-u-n">{u ? 'U' + u : '·'}</span>
                          <div className="pv-u-tt"><h3>{nombreUnidad(u)}</h3><small>{vs.filter((v) => v.trabajo && v.trabajo.estado === 'subido').length} de {vs.length} listos</small></div>
                          {puede && libres > 1 && <button type="button" className="pv-boton sec chico" onClick={() => marcarPendientes(u)}>Marcar los pendientes ({libres})</button>}
                        </div>
                        <ul className="pv-lista">
                          {vs.map((v) => {
                            const t = v.trabajo
                            const libre = claveVideo(v) && !(t && !t.final)
                            const malo = !!v.noSePuede || !!(t && ['error', 'error_drive', 'rechazada', 'fallo_envio'].includes(t.estado))
                            return (
                              <li key={v.id} className={'pv-vid ' + tipoDe(v.formato) + (sel.has(v.id) ? ' marcado' : '') + (libre ? '' : ' fijo') + (malo ? ' malo' : '')}>
                                <label className="pv-check">
                                  <input type="checkbox" checked={sel.has(v.id)} disabled={!puede || !libre} onChange={() => alternar(v)} />
                                  <span className="pv-tarjeta">
                                    <span className="pv-v-cab"><span className="pv-v-ic"><IcoFormato f={v.formato} /></span><span className="pv-v-fm">{v.formato}</span>
                                      <span className="pv-ok" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg></span></span>
                                    <b className="pv-v-cod">{v.codigo || v.id}</b>
                                    <span className="pv-v-ti">{v.titulo}</span>
                                    <span className="pv-v-pie">{t ? <span className={'pv-pill ' + t.estado}>{ETIQUETA[t.estado] || t.estado}</span> : <span className="pv-pill">Sin generar</span>}</span>
                                    {v.noSePuede && <span className="pv-alerta"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 9v4M12 17v.01" /><path d="M10.3 3.9 2 18a2 2 0 0 0 1.7 3h16.6a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" /></svg><span>{v.noSePuede}</span></span>}
                                  </span>
                                </label>
                              </li>
                            )
                          })}
                        </ul>
                      </div>
                    )
                  })}
                </div>
              )}
              {puede && (
                <>
                  {videos.length > 0 && <div className="pv-o">o agrega otros guiones</div>}
                  <label className={'pv-zona' + (arrastra ? ' arrastra' : '')} onDragEnter={(e) => { e.preventDefault(); setArrastra(true) }} onDragOver={(e) => { e.preventDefault(); setArrastra(true) }} onDragLeave={(e) => { e.preventDefault(); setArrastra(false) }} onDrop={(e) => { e.preventDefault(); setArrastra(false); agregarArchivos(e.dataTransfer.files) }}>
                    <strong>Arrastra aquí los guiones (.docx) o haz clic para elegirlos</strong><span>Microlearning, podcast o video académico · puedes subir varios</span>
                    <input type="file" accept=".docx" multiple onChange={(e) => { agregarArchivos(e.target.files); e.target.value = '' }} />
                  </label>
                  <div className="pv-o">o pega enlaces</div>
                  <div className="pv-campo">
                    <textarea value={enlaces} onChange={(e) => setEnlaces(e.target.value)} placeholder="Un enlace por línea (Google Docs o un .docx de Drive)" aria-label="Enlaces de guiones" />
                    <button type="button" className="pv-boton sec" onClick={agregarEnlaces}>Agregar enlaces</button>
                  </div>
                  {items.length > 0 && <div className="pv-lista-g">{items.map((it) => <TarjetaGuion key={it.id} it={it} quitar={quitar} quitarVideo={quitarVideo} />)}</div>}
                </>
              )}
            </section>

            {enAvance.length > 0 && (
              <section className="pv-paso" aria-label="Avance">
                <h2><span className="n">3</span>Avance</h2>
                <ul className="pv-filas">
                  {enAvance.map((p) => <Pedido key={p.id} t={p} v={videoDe.get(p.recursoId)} puede={puede} ocupado={ocupado} accion={accion} revisar={abrirRevision} sesgo={sesgo} />)}
                </ul>
              </section>
            )}
          </div>

          <aside className="pv-lateral">
            {puede && (
              <section className="pv-paso pv-accion">
                <h2><span className="n">▶</span>Generar</h2>
                <div className="pv-total"><b>{total}</b><span>video{total === 1 ? '' : 's'} por generar</span></div>
                <div className="pv-texto">{total
                  ? <>Se generarán <b>{total}</b> video{total > 1 ? 's' : ''}{nSueltos ? <> (≈ {num(minutos, 0)} min de video los sueltos)</> : null} y se guardarán en la carpeta.{fueraTiempo ? <span className="pv-aviso-t"> ⚠ {fueraTiempo} no cae{fueraTiempo > 1 ? 'n' : ''} en el tiempo de su nivel: puedes generarlo igual.</span> : null}</>
                  : 'Marca videos del curso o agrega al menos un guion.'}</div>
                <button type="button" className="pv-interruptor" role="switch" aria-checked={conRevision} onClick={() => setConRevision(!conRevision)} title="Los editores ven las diapositivas y aprueban antes de generar la voz y el video"><span className="caja" />Revisar antes de generar</button>
                <div className="pv-formato">Formato del video<Selector valor={formato} opciones={FORMATO_ARCHIVO} onCambio={setFormato} etiqueta="Formato del video" /></div>
                {d.voces.length > 0 && <div className="pv-formato">Voz<Selector valor={voz} onCambio={setVoz} etiqueta="Voz" opciones={[['aleatoria', 'Aleatoria (según el guion)'], ...d.voces.map((v) => [v.id, v.nombre + (v.genero === 'F' ? ' · mujer' : v.genero === 'M' ? ' · hombre' : '')])]} /></div>}
                <button type="button" className={'pv-boton pv-gen' + (!total || cargandoGuion ? ' inactivo' : '')} disabled={enviando} onClick={generar}>{enviando ? 'Enviando…' : <>Generar videos<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg></>}</button>
                {aviso && <div className={'pv-aviso-gen' + (aviso.tipo === 'mal' ? ' mal' : '')} role="status">{aviso.texto}</div>}
              </section>
            )}
            {terminados.length + activos.length > 0 && (
              <section className="pv-paso pv-hist">
                <h2><span className="n">↺</span>Últimos pedidos</h2>
                <div className="pv-hist-l">
                  {activos.length > 0 && <><div className="pv-grupo"><span>En proceso</span><em>{activos.length}</em></div>{activos.map(fila)}</>}
                  {terminados.length > 0 && <><div className="pv-grupo"><span>Terminados</span><em>{terminados.length}</em></div>{terminados.slice(0, 20).map(fila)}</>}
                </div>
              </section>
            )}
          </aside>
        </div>
      )}
      </main>
      {revisando && createPortal(
        <div className="pv-rev" role="dialog" aria-modal="true" aria-label={'Revisión de ' + revisando.titulo}>
          <div className="pv-rev-cab">
            <b>Revisión previa · {revisando.titulo}</b>
            {puede && <button type="button" className="pv-boton chico" disabled={ocupado} onClick={() => accion(revisando.t, 'aprobar')}>Aprobar y generar</button>}
            <button type="button" className="pv-boton sec chico" onClick={() => setRevisando(null)}>Cerrar</button>
          </div>
          <iframe className="pv-rev-marco" title="Revisión previa del servicio de videos" src={revisando.url} sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-downloads" />
        </div>,
        document.body
      )}
    </div>
  )
}
