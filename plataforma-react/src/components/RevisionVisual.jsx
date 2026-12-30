import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import './editor-recurso.css'
import './auditoria-unidades.css'
import './revision-visual.css'
import { useConfirmar } from './Confirmar.jsx'
import LienzoRevision, { Marcas } from './LienzoRevision.jsx'
import { useFocoDialogo } from '../lib/foco.js'
import { PARTES, RAPIDOS } from '../lib/partes-auditoria.js'
import { COLORES, GROSORES, cambiarComentario, cuantos, faltaParaDevolver, faltaParaEntregar, mover, nuevoId, numerar, puedeAprobar, siguienteNumero, todos, unidad } from '../lib/revision-visual.js'

const Ico = ({ d, t = 18 }) => <svg width={t} height={t} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
const D = {
  mano: 'M5 3l6 17 2.6-7.4L21 10z', nota: 'M21 15a2 2 0 01-2 2H8l-5 4V5a2 2 0 012-2h14a2 2 0 012 2zM12 7v6M9 10h6', lapiz: 'M4 20l1-4L16.5 4.5a2.1 2.1 0 013 3L8 19z',
  marcador: 'M9 14l-3 3v3h4l2-2M9 14l8-10 4 4-9 9zM3 22h18', flecha: 'M5 19L19 5M10 5h9v9', linea: 'M5 19L19 5', rect: 'M4 6h16v12H4z', elipse: 'M12 5c5 0 9 3.1 9 7s-4 7-9 7-9-3.1-9-7 4-7 9-7z', texto: 'M5 7V4h14v3M12 4v16M9 20h6',
  atras: 'M9 14L4 9l5-5M4 9h10a6 6 0 010 12h-3', adelante: 'M15 14l5-5-5-5M20 9H10a6 6 0 000 12h3', mas: 'M12 5v14M5 12h14', menos: 'M5 12h14', check: 'M5 12.5l4.5 4.5L19 7', x: 'M6 6l12 12M18 6L6 18', enviar: 'M22 2L11 13M22 2l-7 20-4-9-9-4z',
  volver: 'M19 12H5M11 18l-6-6 6-6', basura: 'M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14', editar: 'M12 20h9M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z', regresar: 'M3 12a9 9 0 109-9 9 9 0 00-7 3.4L3 8M3 3v5h5', dividir: 'M3 5h18v14H3zM12 5v14', imagen: 'M3 5h18v14H3zM3 16l5-5 4 4 3-3 6 6M15.5 9.5h.01'
}
const HERRAMIENTAS = [
  [['mano', 'Seleccionar y mover', 'V'], ['nota', 'Comentar un punto', 'C']],
  [['lapiz', 'Lápiz', 'P'], ['marcador', 'Resaltador', 'M'], ['texto', 'Texto', 'T']],
  [['flecha', 'Flecha', 'F'], ['linea', 'Línea', 'L'], ['rect', 'Rectángulo', 'R'], ['elipse', 'Círculo', 'O']]
]
const TECLAS = Object.fromEntries(HERRAMIENTAS.flat().map(([id, , k]) => [k.toLowerCase(), id]))
const ESTADO = { nuevo: ['sin', 'Sin enviar'], pendiente: ['correccion', 'Por corregir'], hecho: ['corregido', 'Corregida'], cerrado: ['aprobado', 'Quedó bien'], reabierto: ['correccion', 'Se devuelve'] } // [clase de la etiqueta, texto]
const QUIEN = { auditor: 'Auditor', diseno: 'Diseñador' }
const hora = (v) => new Date(v).toLocaleTimeString('es', { hour: 'numeric', minute: '2-digit', hour12: true })

// Lee una imagen y la deja como mucho de 2400 px de ancho, para que no pese de más.
export async function leerCaptura(archivo) {
  const url = URL.createObjectURL(archivo)
  try {
    const img = await new Promise((ok, mal) => { const i = new Image(); i.onload = () => ok(i); i.onerror = mal; i.src = url })
    const k = Math.min(1, 2400 / img.naturalWidth, 5000 / img.naturalHeight), w = Math.round(img.naturalWidth * k), h = Math.round(img.naturalHeight * k)
    const c = document.createElement('canvas'); c.width = w; c.height = h
    const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); x.drawImage(img, 0, 0, w, h)
    return { src: c.toDataURL('image/jpeg', 0.88), w, h }
  } finally { URL.revokeObjectURL(url) }
}

// Campo para escribir un comentario, una respuesta o el motivo de una devolución.
function Escribir({ inicial = '', etiqueta, boton, rapidos, onListo, onCancelar }) {
  const [v, setV] = useState(inicial), ref = useRef(null)
  useEffect(() => { const e = ref.current; e.focus({ preventScroll: true }); e.setSelectionRange(e.value.length, e.value.length); e.closest('.capv-tarjeta')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }) }, [])
  const listo = () => { if (v.trim()) onListo(v.trim()) }
  return (
    <form className="capv-escribir" onSubmit={(e) => { e.preventDefault(); listo() }} onClick={(e) => e.stopPropagation()}>
      <textarea ref={ref} value={v} rows={3} maxLength={1000} placeholder={etiqueta} aria-label={etiqueta} onChange={(e) => setV(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); listo() } if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onCancelar() } }} />
      {rapidos && <div className="capv-rapidos" role="group" aria-label="Textos rápidos">{rapidos.map((r) => <button key={r} type="button" onClick={() => { setV((a) => (a.trim() ? a.trimEnd() + '. ' : '') + r); ref.current.focus() }}>{r}</button>)}</div>}
      <div className="capv-escribir-pie">
        <button type="button" className="er-b er-b-s" onClick={onCancelar}>Cancelar</button>
        <button type="submit" className="er-b er-b-s pri" disabled={!v.trim()}>{boton}</button>
      </div>
    </form>
  )
}

function Tarjeta({ c, n, activa, auditor, miTurno, rol, onActivar, cambiar, onEliminar }) {
  const [modo, setModo] = useState(''), ref = useRef(null)
  useEffect(() => { if (activa) ref.current.scrollIntoView({ block: 'nearest', behavior: 'smooth' }) }, [activa])
  const decir = (texto) => [...c.hilo, { id: nuevoId('h'), autor: QUIEN[rol], texto, en: Date.now() }]
  const b = (texto, icono, f, cls = '') => <button type="button" className={'er-b er-b-s ' + cls} onClick={(e) => { e.stopPropagation(); f() }}>{icono && <Ico d={D[icono]} t={15} />}{texto}</button>
  return (
    <article ref={ref} className={'capv-tarjeta e-' + c.estado + (activa ? ' on' : '')} onClick={() => onActivar(c.id)}>
      <header>
        <button type="button" className="capv-num" aria-label={'Ver la corrección ' + n + ' en la captura'}>{n}</button>
        <span className="capv-quien"><b>{c.autor}</b><small>{hora(c.en)}{c.x === null ? ' · Toda la captura' : ''}</small></span>
        <span className={'aud-chip ' + ESTADO[c.estado][0]}>{ESTADO[c.estado][1]}</span>
      </header>
      {modo === 'editar' ? <Escribir inicial={c.texto} etiqueta="Diga qué hay que cambiar" boton="Guardar" onCancelar={() => setModo('')} onListo={(texto) => { cambiar(c.id, { texto }); setModo('') }} /> : <p>{c.texto}</p>}
      {c.hilo.length > 0 && <div className="capv-hilo">{c.hilo.map((h) => <div key={h.id}><b>{h.autor}</b><small>{hora(h.en)}</small><p>{h.texto}</p></div>)}</div>}
      {modo === 'responder' && <Escribir etiqueta="Escriba su respuesta" boton="Responder" onCancelar={() => setModo('')} onListo={(t) => { cambiar(c.id, { hilo: decir(t) }); setModo('') }} />}
      {modo === 'devolver' && <Escribir etiqueta="Diga qué falta para que quede bien" boton="Devolver" onCancelar={() => setModo('')} onListo={(t) => { cambiar(c.id, { hilo: decir(t), estado: 'reabierto' }); setModo('') }} />}
      {miTurno && !modo && (
        <footer>
          {auditor && c.estado === 'nuevo' && <>{b('Editar', 'editar', () => setModo('editar'))}{b('Eliminar', 'basura', () => onEliminar(c.id), 'mal')}</>}
          {auditor && ['hecho', 'pendiente'].includes(c.estado) && <>{b('Quedó bien', 'check', () => cambiar(c.id, { estado: 'cerrado' }), 'pri')}{b('Todavía no', 'regresar', () => setModo('devolver'))}</>}
          {auditor && c.estado === 'cerrado' && b('Volver a revisar', 'regresar', () => cambiar(c.id, { estado: 'hecho' }))}
          {auditor && c.estado === 'reabierto' && b('Ya quedó bien', 'check', () => cambiar(c.id, { estado: 'cerrado' }))}
          {!auditor && c.estado === 'pendiente' && <>{b('Ya la corregí', 'check', () => cambiar(c.id, { estado: 'hecho' }), 'pri')}{b('Responder', '', () => setModo('responder'))}</>}
          {!auditor && c.estado === 'hecho' && <>{b('Falta corregirla', 'regresar', () => cambiar(c.id, { estado: 'pendiente' }))}{b('Responder', '', () => setModo('responder'))}</>}
        </footer>
      )}
    </article>
  )
}

// Correcciones sobre capturas, encima del editor. rol: 'auditor' | 'diseno'; turno: quién la tiene ahora; puede: si no, solo mira. pagina(parte) → HTML del recurso como está hoy, para comparar.
// partes: las que tiene el recurso; parteInicial: de cuál es una captura recién pegada. guardando: hay algo sin guardar todavía.
// video: es de un video (una sola parte, y las palabras cambian); otras: correcciones que van en el mismo envío y no son de capturas.
// impide: por qué diseño todavía no lo puede devolver (sin publicar, etc.).
export default function RevisionVisual({ codigo, titulo, rol, turno, puede, aprobado, partes, parteInicial, capturas, setCapturas, pagina, impide, guardando, enviando, error, onEnviar, onAprobar, onVolver, onOtraPestana, video = false, otras = 0 }) {
  const cosa = video ? 'video' : 'recurso'
  const auditor = rol === 'auditor', miTurno = turno === rol && puede, edita = auditor && miTurno
  const [capId, setCapId] = useState(capturas[0]?.id || '')
  const [herr, setHerr] = useState('mano')
  const [color, setColor] = useState(COLORES[0][1])
  const [g, setG] = useState(GROSORES[1][1])
  const [sel, setSel] = useState(null)
  const [activo, setActivo] = useState(null)
  const [nota, setNota] = useState(null) // comentario que se está escribiendo: { x, y } o x null = toda la captura
  const [zoom, setZoom] = useState(1)
  const [comparar, setComparar] = useState(!edita || cuantos(capturas, 'hecho') > 0)
  const [encima, setEncima] = useState(false)
  const [menu, setMenu] = useState('') // 'color' | 'grosor'
  const [aviso, setAviso] = useState('')
  const [hist, setHist] = useState({ atras: [], adelante: [] })
  const [confirmar, dialogo] = useConfirmar()
  const caja = useRef(null), archivo = useRef(null), panel = useRef(null)
  useFocoDialogo(caja)
  const captura = capturas.find((c) => c.id === capId) || capturas[0] || null, parteVista = captura?.parte
  const actual = useMemo(() => (comparar && parteVista && pagina ? pagina(parteVista) : ''), [comparar, parteVista, pagina])
  const numeros = useMemo(() => numerar(capturas), [capturas])
  const lista = todos(capturas), total = lista.length
  const listas = auditor ? cuantos(capturas, 'cerrado') : cuantos(capturas, 'hecho', 'cerrado')
  const falta = auditor ? faltaParaDevolver(capturas) : faltaParaEntregar(capturas) || (impide ? 'Todavía no se puede devolver: ' + impide + '.' : '')
  const aprueba = edita && total > 0 && puedeAprobar(capturas)
  const elegida = captura?.formas.find((f) => f.id === sel)

  useEffect(() => { if (!aviso) return; const t = setTimeout(() => setAviso(''), 5000); return () => clearTimeout(t) }, [aviso])

  useEffect(() => { if (!menu) return; const f = (e) => { if (!e.target.closest('.capv-desp')) setMenu('') }; document.addEventListener('pointerdown', f, true); return () => document.removeEventListener('pointerdown', f, true) }, [menu])

  useEffect(() => { if (error) setAviso(error) }, [error])

  const irA = (id) => { setCapId(id); setSel(null); setNota(null); setZoom(1) }
  const activar = (id) => { setActivo(id); if (!id) return; setSel(null); const c = lista.find((x) => x.id === id); if (c && c.captura !== captura?.id) irA(c.captura) }
  const poner = (id, formas) => setCapturas((l) => l.map((c) => (c.id === id ? { ...c, formas } : c)))
  const onFormas = (formas) => { setHist((h) => ({ atras: [...h.atras.slice(-79), { id: captura.id, formas: captura.formas }], adelante: [] })); poner(captura.id, formas) }
  const paso = (de, a) => {
    const e = hist[de][hist[de].length - 1], c = e && capturas.find((x) => x.id === e.id)
    if (!e) return
    setHist({ ...hist, [de]: hist[de].slice(0, -1), [a]: c ? [...hist[a], { id: e.id, formas: c.formas }] : hist[a] })
    if (c) { poner(e.id, e.formas); if (captura.id !== e.id) irA(e.id); setSel(null) }
  }
  const cambiar = (id, f) => setCapturas((l) => cambiarComentario(l, id, f))
  const pintar = (cambio) => { if (elegida) onFormas(captura.formas.map((f) => (f.id === sel ? { ...f, ...cambio(f) } : f))) }

  const agregar = useCallback(async (archivos) => {
    const imgs = [...archivos].filter((f) => f.type.startsWith('image/'))
    if (!imgs.length) return setAviso('Eso no es una imagen. Pegue o suba una captura.')
    try {
      const nuevas = (await Promise.all(imgs.map(leerCaptura))).map((c) => ({ ...c, id: nuevoId('c'), parte: parteInicial, en: Date.now(), formas: [], comentarios: [] }))
      setCapturas((l) => [...l, ...nuevas])
      setCapId(nuevas[0].id); setSel(null); setNota(null); setActivo(null); setZoom(1); setComparar(false)
      setAviso(nuevas.length > 1 ? nuevas.length + ' capturas agregadas.' : 'Captura agregada. Marque y comente lo que hay que cambiar.')
    } catch { setAviso('No se pudo leer esa imagen. Pruebe con otra.') }
  }, [setCapturas, parteInicial])

  const abrirNota = (x, y) => { setNota({ x, y }); setActivo(null); setSel(null); setHerr('mano'); panel.current?.scrollTo({ top: 0 }) }
  const guardarNota = (texto) => {
    const n = { id: nuevoId('n'), x: nota.x, y: nota.y, texto, n: siguienteNumero(capturas), estado: 'nuevo', autor: QUIEN[rol], en: Date.now(), hilo: [] }
    setCapturas((l) => l.map((c) => (c.id === captura.id ? { ...c, comentarios: [...c.comentarios, n] } : c)))
    setNota(null); setActivo(n.id)
  }
  const eliminarNota = async (id) => {
    if (!(await confirmar({ titulo: '¿Eliminar esta corrección?', texto: 'Todavía no se ha enviado a diseño, así que nadie más la ha visto.', tono: 'peligro', textoConfirmar: 'Eliminar' }))) return
    setCapturas((l) => l.map((c) => ({ ...c, comentarios: c.comentarios.filter((x) => x.id !== id) }))); setActivo(null)
  }
  const quitarCaptura = async (c, i) => {
    if ((c.formas.length || c.comentarios.length) && !(await confirmar({ titulo: '¿Quitar la captura ' + (i + 1) + '?', texto: 'También se quitan sus dibujos y sus comentarios.', tono: 'peligro', textoConfirmar: 'Quitar' }))) return
    setCapturas((l) => l.filter((x) => x.id !== c.id))
    if (c.id === captura?.id) { const r = capturas.filter((x) => x.id !== c.id); irA((r[i] || r[i - 1] || {}).id || '') }
  }
  const enviar = async () => {
    const n = (auditor ? cuantos(capturas, 'nuevo', 'reabierto') : listas) + otras
    const ok = await confirmar(auditor
      ? { titulo: n === 1 ? '¿Devolver a diseño con 1 corrección?' : '¿Devolver a diseño con ' + n + ' correcciones?', texto: 'Le llegan todas juntas, con las capturas marcadas. Mientras corrige, usted las puede ver pero no cambiar.', textoConfirmar: 'Devolver a diseño' }
      : { titulo: '¿Entregar al auditor?', texto: video ? 'Verá cada captura con lo que usted respondió.' : 'Verá cada captura al lado del recurso como está ahora.', textoConfirmar: 'Entregar' })
    if (ok) onEnviar()
  }

  const teclas = useRef(null)
  teclas.current = (e) => {
    if (document.querySelector('.cf-fondo') || e.target.closest?.('input,textarea,select,[contenteditable=true]')) return
    e.stopPropagation() // el editor de abajo no debe recibirlas (Esc lo cerraría, Ctrl + Z desharía sus textos)
    const k = e.key.toLowerCase(), ctrl = e.ctrlKey || e.metaKey
    if (e.key === 'Escape') { if (menu) return setMenu(''); setHerr('mano'); setSel(null); setActivo(null); setNota(null); return }
    if (!edita || !captura) return
    if (ctrl && k === 'z') { e.preventDefault(); paso(e.shiftKey ? 'adelante' : 'atras', e.shiftKey ? 'atras' : 'adelante') } else if (ctrl && k === 'y') { e.preventDefault(); paso('adelante', 'atras') } else if (ctrl && k === 'd' && elegida) { e.preventDefault(); const n = { ...mover(elegida, 18 * unidad(captura), 18 * unidad(captura)), id: nuevoId('f') }; onFormas([...captura.formas, n]); setSel(n.id) } else if ((k === 'delete' || k === 'backspace') && elegida) { e.preventDefault(); onFormas(captura.formas.filter((f) => f.id !== sel)); setSel(null) } else if (/^arrow/.test(k) && elegida) { e.preventDefault(); const p = (e.shiftKey ? 10 : 2) * unidad(captura); onFormas(captura.formas.map((f) => (f.id === sel ? mover(f, k === 'arrowleft' ? -p : k === 'arrowright' ? p : 0, k === 'arrowup' ? -p : k === 'arrowdown' ? p : 0) : f))) } else if (!ctrl && !e.altKey && TECLAS[k]) { setHerr(TECLAS[k]); setSel(null) }
  }
  useEffect(() => { const f = (e) => teclas.current(e); window.addEventListener('keydown', f, true); return () => window.removeEventListener('keydown', f, true) }, [])
  useEffect(() => { // Ctrl + V en cualquier parte de la pantalla
    if (!edita) return
    const f = (e) => { const l = [...(e.clipboardData?.files || [])]; if (l.some((x) => x.type.startsWith('image/'))) { e.preventDefault(); e.stopPropagation(); agregar(l) } }
    window.addEventListener('paste', f, true)
    return () => window.removeEventListener('paste', f, true)
  }, [edita, agregar])

  const elegir = <input ref={archivo} type="file" accept="image/*" multiple hidden onChange={(e) => { if (e.target.files.length) agregar(e.target.files); e.target.value = '' }} />
  const estado = aprobado ? ['aprobado', 'Aprobado'] : turno === 'auditor' ? (auditor ? ['sin', 'En revisión'] : ['corregido', 'Lo revisa el auditor']) : ['correccion', auditor ? 'Lo está corrigiendo el diseñador' : 'Correcciones por hacer']

  return (
    <div ref={caja} className="capv-todo" role="dialog" aria-modal="true" aria-label={'Capturas de ' + codigo} onKeyDown={(e) => e.stopPropagation()} onPaste={(e) => e.stopPropagation()} onDragOver={(e) => { if (edita && e.dataTransfer.types.includes('Files')) { e.preventDefault(); setEncima(true) } }} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setEncima(false) }} onDrop={(e) => { if (!edita) return; e.preventDefault(); setEncima(false); if (e.dataTransfer.files.length) agregar(e.dataTransfer.files) }}>
      {elegir}
      <header className="er-cab">
        <button type="button" className="er-volver" onClick={onVolver} title={'Volver al ' + cosa}><Ico d={D.volver} /><span>Volver</span></button>
        <div className="er-tt capv-tt"><b>{codigo}</b><span title={titulo}>{titulo}</span></div>
        <span className={'aud-chip ' + estado[0]}>{estado[1]}</span>
        {miTurno && capturas.length > 0 && <span className="capv-guardado" role="status">{guardando ? 'Guardando…' : 'Guardado'}</span>}
        <div className="er-cab-acc">
          {onOtraPestana && <button type="button" className="er-b" title="Sigue en una pestaña aparte y aquí vuelve al recurso" onClick={onOtraPestana}><Ico d="M14 4h6v6M20 4l-9 9M10 5H5v14h14v-5" t={16} />Abrir en otra pestaña</button>}
          {captura && pagina && <button type="button" className={'er-b' + (comparar ? ' on' : '')} aria-pressed={comparar} title="Ver la captura al lado del recurso como está ahora" onClick={() => setComparar(!comparar)}><Ico d={D.dividir} t={16} />Comparar con el actual</button>}
          {miTurno && <>
            {edita && aprueba && <button type="button" className="er-b ok" onClick={onAprobar}><Ico d={D.check} t={16} />Volver y aprobar</button>}
            {!aprueba && <button type="button" className="er-b ok" disabled={!!falta || enviando} title={falta || undefined} onClick={enviar}><Ico d={D.enviar} t={16} />{enviando ? 'Enviando…' : auditor ? 'Devolver a diseño' : 'Entregar al auditor'}</button>}
          </>}
        </div>
      </header>

      <div className="capv-cuerpo">
        <nav className="capv-tiras" aria-label="Capturas">
          <h2>Capturas</h2>
          {capturas.map((c, i) => (
            <div key={c.id} className={'capv-mini' + (c.id === captura?.id ? ' on' : '')}>
              <button type="button" className="capv-mini-b" aria-current={c.id === captura?.id} aria-label={'Captura ' + (i + 1) + ', ' + PARTES[c.parte].nombre} onClick={() => { irA(c.id); setActivo(null) }}>
                <span className="capv-mini-img"><img src={c.src} alt="" /><Marcas captura={c} /></span>
                <span className="capv-mini-pie"><b>{i + 1}</b>{video ? 'Captura' : PARTES[c.parte].boton}<i>{c.comentarios.length}</i></span>
              </button>
              {edita && c.comentarios.every((x) => x.estado === 'nuevo') && <button type="button" className="capv-mini-x" title="Quitar esta captura" aria-label={'Quitar la captura ' + (i + 1)} onClick={() => quitarCaptura(c, i)}><Ico d={D.x} t={14} /></button>}
            </div>
          ))}
          {edita && <button type="button" className="capv-nueva" onClick={() => archivo.current.click()}><Ico d={D.mas} t={20} />Agregar captura<small>o péguela con Ctrl + V</small></button>}
        </nav>

        <main className="capv-centro">
          {captura && edita && (
            <div className="capv-barra" role="toolbar" aria-label="Herramientas">
                <div className="capv-grupo">
                  <button type="button" className="capv-h" disabled={!hist.atras.length} title="Deshacer (Ctrl + Z)" aria-label="Deshacer" onClick={() => paso('atras', 'adelante')}><Ico d={D.atras} /></button>
                  <button type="button" className="capv-h" disabled={!hist.adelante.length} title="Rehacer (Ctrl + Y)" aria-label="Rehacer" onClick={() => paso('adelante', 'atras')}><Ico d={D.adelante} /></button>
                </div>
                {HERRAMIENTAS.map((gr, i) => <div key={i} className="capv-grupo">{gr.map(([id, n, k]) => <button key={id} type="button" className={'capv-h' + (herr === id ? ' on' : '') + (id === 'nota' ? ' con-texto' : '')} aria-pressed={herr === id} title={n + ' (' + k + ')'} aria-label={n} onClick={() => { setHerr(id); setSel(null) }}><Ico d={D[id]} />{id === 'nota' && 'Comentar'}</button>)}</div>)}
                <div className="capv-grupo">
                <div className="capv-desp">
                  <button type="button" className={'capv-h' + (menu === 'color' ? ' abre' : '')} aria-expanded={menu === 'color'} title="Color" aria-label="Color" onClick={() => setMenu(menu === 'color' ? '' : 'color')}><i className="capv-muestra" style={{ background: elegida?.color || color }} /><Ico d="M7 10l5 5 5-5" t={14} /></button>
                  {menu === 'color' && <div className="capv-caja capv-colores" role="group" aria-label="Colores">{COLORES.map(([n, v]) => <button key={v} type="button" className={(elegida?.color || color) === v ? 'on' : ''} title={n} aria-label={n} aria-pressed={(elegida?.color || color) === v} style={{ '--c': v }} onClick={() => { setColor(v); pintar(() => ({ color: v })); setMenu('') }} />)}</div>}
                </div>
                <div className="capv-desp">
                  <button type="button" className={'capv-h capv-g' + (menu === 'grosor' ? ' abre' : '')} aria-expanded={menu === 'grosor'} title="Grosor del trazo y tamaño del texto" aria-label="Grosor" onClick={() => setMenu(menu === 'grosor' ? '' : 'grosor')}><i style={{ height: g }} /><Ico d="M7 10l5 5 5-5" t={14} /></button>
                  {menu === 'grosor' && <div className="capv-caja" role="group" aria-label="Grosores">{GROSORES.map(([n, v]) => <button key={n} type="button" className={'capv-h capv-g' + (g === v ? ' on' : '')} title={'Trazo ' + n.toLowerCase()} aria-label={'Trazo ' + n.toLowerCase()} aria-pressed={g === v} onClick={() => { setG(v); setMenu(''); pintar((f) => (f.tipo === 'texto' ? { tam: (v === 2.5 ? 17 : v === 5 ? 24 : 36) * unidad(captura) } : { g: (f.tipo === 'marcador' ? v * 4.5 : v) * unidad(captura) })) }}><i style={{ height: v }} />{n}</button>)}</div>}
                </div>
                </div>
            </div>
          )}
          {captura ? (
            <div className={'capv-vista' + (comparar && pagina ? ' dos' : '')}>
              <section className="capv-lado" aria-label="Captura">
                {comparar && pagina && <h3>Lo que vio el auditor</h3>}
                <LienzoRevision captura={captura} soloLectura={!edita} herr={edita ? herr : 'mano'} setHerr={setHerr} color={color} g={g} sel={sel} setSel={setSel} onFormas={onFormas} numeros={numeros} activo={activo} onActivar={activar} onNota={abrirNota} provisional={nota} zoom={zoom} setZoom={setZoom}
                  onMoverNota={(id, x, y) => cambiar(id, { x, y })} />
                <div className="capv-zoom" role="group" aria-label="Tamaño">
                  <button type="button" aria-label="Alejar" disabled={zoom <= 1} onClick={() => setZoom((z) => Math.max(1, z / 1.25))}><Ico d={D.menos} t={16} /></button>
                  <button type="button" className="capv-zoom-n" title="Ajustar a la pantalla" onClick={() => setZoom(1)}>{zoom === 1 ? 'Ajustada' : Math.round(zoom * 100) + ' %'}</button>
                  <button type="button" aria-label="Acercar" disabled={zoom >= 5} onClick={() => setZoom((z) => Math.min(5, z * 1.25))}><Ico d={D.mas} t={16} /></button>
                </div>
              </section>
              {comparar && pagina && <section className="capv-lado" aria-label="Recurso actual"><h3>Como está ahora</h3>{actual ? <iframe srcDoc={actual} title="Recurso como está ahora" sandbox="allow-scripts" /> : <p className="capv-nada">{PARTES[captura.parte].con.replace(/^./, (x) => x.toUpperCase())} todavía no se ha terminado de abrir en el editor.</p>}</section>}
            </div>
          ) : (
            <div className="capv-vacio">
              <span><Ico d={D.imagen} t={34} /></span>
              <h2>{edita ? 'Muestre qué hay que cambiar' : 'Todavía no hay capturas'}</h2>
              {edita && <><p>Tome una captura del {cosa} con <kbd>Windows</kbd> + <kbd>Mayús</kbd> + <kbd>S</kbd> y péguela aquí con <kbd>Ctrl</kbd> + <kbd>V</kbd>.</p><button type="button" className="er-b pri" onClick={() => archivo.current.click()}><Ico d={D.mas} />Subir una imagen</button></>}
            </div>
          )}
        </main>

        <aside className="capv-panel" aria-label="Correcciones">
          <div className="capv-panel-cab">
            <h2>Correcciones</h2>
            {total > 0 && <span>{listas} de {total} {auditor ? 'aprobadas' : 'hechas'}</span>}
            {total > 0 && <div className="capv-avance"><i style={{ width: (listas / total) * 100 + '%' }} /></div>}
          </div>
          {miTurno && !aprueba && falta && total > 0 && <p className="capv-falta">{falta}</p>}
          {miTurno && auditor && edita && !video && !falta && <p className="capv-falta">{cuantos(capturas, 'nuevo', 'reabierto') === 1 ? 'Diseño todavía no ve esta corrección. Para enviarla, pulse «Devolver a diseño».' : 'Diseño todavía no ve estas correcciones. Para enviarlas, pulse «Devolver a diseño».'}</p>}
          <div className="capv-lista" ref={panel}>
            {nota && captura && (
              <div className="capv-tarjeta e-nuevo on">
                <header><span className="capv-num">+</span><span className="capv-quien"><b>Nueva corrección</b><small>{nota.x === null ? 'Sobre toda la captura' : 'En el punto marcado'}</small></span></header>
                <Escribir key={nota.x + '-' + nota.y} etiqueta="Diga qué hay que cambiar" boton="Agregar" rapidos={RAPIDOS[video ? 'video' : captura.parte]} onCancelar={() => setNota(null)} onListo={guardarNota} />
              </div>
            )}
            {edita && captura && !nota && (
              <div className="capv-esta">
                {!video && <label>La captura es de<select value={captura.parte} onChange={(e) => setCapturas((l) => l.map((c) => (c.id === captura.id ? { ...c, parte: e.target.value } : c)))}>{Object.entries(PARTES).filter(([k]) => partes.includes(k) || k === captura.parte).map(([k, p]) => <option key={k} value={k}>{p.con}</option>)}</select></label>}
                <button type="button" className="er-b er-b-s" onClick={() => abrirNota(null, null)}><Ico d={D.mas} t={15} />Comentar toda la captura</button>
              </div>
            )}
            {capturas.map((c, i) => c.comentarios.length > 0 && (
              <section key={c.id} className="capv-de">
                <h3>Captura {i + 1}{!video && ' · ' + PARTES[c.parte].boton}</h3>
                {c.comentarios.map((x) => <Tarjeta key={x.id} c={x} n={numeros.get(x.id)} activa={activo === x.id} auditor={auditor} miTurno={miTurno} rol={rol} onActivar={activar} cambiar={cambiar} onEliminar={eliminarNota} />)}
              </section>
            ))}
            {!total && !nota && <p className="capv-nada">{captura ? 'Pulse «Comentar» y luego el punto de la captura que hay que cambiar.' : 'Aquí aparecerán los comentarios de las capturas.'}</p>}
          </div>
        </aside>
      </div>
      {encima && <div className="capv-soltar">Suelte la captura aquí</div>}
      <div className="capv-aviso" role="status">{aviso && <span>{aviso}</span>}</div>
      {dialogo}
    </div>
  )
}
