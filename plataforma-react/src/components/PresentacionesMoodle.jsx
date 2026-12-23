import { useEffect, useRef, useState } from 'react'
import { api, apiArchivo } from '../lib/api.js'
import Titulo from './Titulo.jsx'
import { useSinGuardar } from '../lib/sin-guardar.js'
import { useBorrador } from '../lib/borrador.js'
import { useConfirmar } from './Confirmar.jsx'
import './presentaciones-moodle.css'

// «Presentación de tema para Moodle»: lee el Google Doc «Temas» del curso y arma, por tema, el HTML y el TXT para pegar en una etiqueta de Moodle.
// Todo lo arma el servidor (/api/presentaciones-moodle); aquí se elige, se corrigen textos, se previsualiza y se descarga. Sin base de datos.
// Distribución como el editor de recursos: temas | pieza o sus textos (se alterna en el centro) | documento original, siempre a la vista.
// En pantallas angostas, un panel a la vez con pestañas.
// Los textos corregidos viven en este navegador (localStorage, por documento) y viajan con cada petición; el documento no se toca.
const BASE = '/presentaciones-moodle/'
const NIVELES = [{ id: 'tecnologico', nombre: 'Tecnológico' }, { id: 'profesional', nombre: 'Profesional' }, { id: 'especializacion', nombre: 'Especialización' }, { id: 'doctorado', nombre: 'Doctorado' }, { id: 'educacion-continua', nombre: 'Educación continua' }]
const idDoc = (url) => (/^https:\/\/docs\.google\.com\/document\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]+)/.exec(String(url || '').trim()) || [])[1] || ''
// Solo lectura = /preview (formato fiel y Ctrl+F), igual que el guion en EditorRecurso.
const vistaDoc = (url) => { const id = idDoc(url); return id ? { ver: 'https://docs.google.com/document/d/' + id + '/preview', abrir: 'https://docs.google.com/document/d/' + id + '/edit' } : null }
const guardado = {
  leer: (k, def) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : def } catch { return def } },
  poner: (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)) } catch { /* sin almacenamiento */ } }
}
const CLAVE_URL = 'pm-ultimo-doc'
const CLAVE_RECIENTES = 'pm-recientes' // [{ id, url, curso, nivel, corregidos, fecha }], el más reciente primero
const claveCambios = (url) => 'pm-cambios:' + idDoc(url)
const fechaCorta = (iso) => { try { return new Date(iso).toLocaleString('es-CO', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) } catch { return '' } }

// Campos editables (clave plana → dónde vive en el tema). Mismo orden que la pieza.
const SECCIONES = [
  ['Presentación', [['titulo', 'Título del tema', 1], ['intro', 'Introducción', 4]]],
  ['¿Qué aprenderá? · Tarjeta 1', [['t1.frente', 'Cara frontal', 2], ['t1.resultado', 'Resultado', 1], ['t1.texto', 'Cara posterior', 4]]],
  ['¿Qué aprenderá? · Tarjeta 2', [['t2.frente', 'Cara frontal', 2], ['t2.resultado', 'Resultado', 1], ['t2.texto', 'Cara posterior', 4]]],
  ['Cómo aprenderá', [['estrategias', 'Estrategias de aprendizaje', 4], ['i1.titulo', 'Recuadro 1 · título', 1], ['i1.texto', 'Recuadro 1 · texto', 4], ['i2.titulo', 'Recuadro 2 · título', 1], ['i2.texto', 'Recuadro 2 · texto', 4]]]
]
const original = (t, k) => {
  if (k === 'subtemas') return t.subtemas
  const [a, b] = k.split('.')
  if (!b) return t[a] ?? ''
  const grupo = a[0] === 't' ? t.tarjetas : t.info
  return (grupo[Number(a[1]) - 1] || {})[b] ?? ''
}
// plano → forma que espera el servidor ({ tarjetas:[{…},{…}], info:[…] })
const aCambio = (plano) => {
  if (!plano) return undefined
  const c = {}
  for (const [k, v] of Object.entries(plano)) {
    const [a, b] = k.split('.')
    if (!b) { c[a] = v; continue }
    const lista = a[0] === 't' ? (c.tarjetas ||= [{}, {}]) : (c.info ||= [{}, {}])
    lista[Number(a[1]) - 1][b] = v
  }
  return c
}
const pareceCortado = (k, v) => /^i[12]\.texto$/.test(k) && v.trim() && !/[.!?:)»”]$/.test(v.trim())

function bajar(datos, nombre, tipo) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([datos], { type: tipo }))
  a.download = nombre
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

const Ico = ({ d, t = 16 }) => <svg width={t} height={t} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
const D = {
  bajar: 'M12 4v11M7 10l5 5 5-5M5 20h14',
  doc: 'M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8l-5-5zM14 3v5h5M9 13h6M9 17h4',
  ext: 'M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1h5',
  lista: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01',
  ojo: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zM12 15a3 3 0 100-6 3 3 0 000 6z',
  lapiz: 'M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4',
  cambiar: 'M4 12a8 8 0 0114-5.3L20 9M20 4v5h-5M20 12a8 8 0 01-14 5.3L4 15M4 20v-5h5',
  atras: 'M15 18l-6-6 6-6',
  mas: 'M12 5v14M5 12h14',
  quitar: 'M6 6l12 12M18 6L6 18',
  guardar: 'M5 3h11l3 3v15H5zM8 3v6h8V3M8 21v-7h8v7',
  listo: 'M5 12l5 5L20 7',
  deshacer: 'M9 14L4 9l5-5M4 9h11a5 5 0 010 10h-3'
}

// La pieza dentro de un iframe aislado; como en Moodle, solo se acepta la altura que manda su propio iframe.
// Se dibuja al ancho de una etiqueta de Moodle en computador y se reduce para caber: así se ve igual que allá.
// En pantallas angostas (menos de 640 px) se muestra a su ancho real, que es la versión que ve el estudiante en el celular.
const ANCHO_MOODLE = 1006
const ANCHO_CELULAR = 640
function Pieza({ html, titulo }) {
  const caja = useRef(null)
  const marco = useRef(null)
  const [alto, setAlto] = useState(640)
  const [escala, setEscala] = useState(1)
  const [ancho, setAncho] = useState(ANCHO_MOODLE)
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => {
      const w = e.contentRect.width
      if (!w) return
      if (w < ANCHO_CELULAR) { setAncho(w); setEscala(1) } else { setAncho(ANCHO_MOODLE); setEscala(Math.min(1, w / ANCHO_MOODLE)) }
    })
    ro.observe(caja.current)
    return () => ro.disconnect()
  }, [])
  useEffect(() => {
    const ajustar = (e) => {
      if (!marco.current || e.source !== marco.current.contentWindow || !e.data || e.data.tipo !== 'diepo-altura-v1') return
      const h = e.data.alto
      if (Number.isInteger(h) && h > 90 && h < 10000) setAlto(h)
    }
    window.addEventListener('message', ajustar)
    return () => window.removeEventListener('message', ajustar)
  }, [])
  return (
    <div ref={caja} className="pm-pieza" style={{ height: Math.ceil(alto * escala) }}>
      <iframe ref={marco} className="pm-marco" title={'Vista previa: ' + titulo} sandbox="allow-scripts" srcDoc={html} style={{ width: ancho, height: alto, transform: 'scale(' + escala + ')' }} />
    </div>
  )
}

// Un texto editable: se guarda al salir del campo (como en el editor de recursos).
function Campo({ id, etiqueta, filas, valor, orig, onGuardar }) {
  const [v, setV] = useState(valor)
  useEffect(() => setV(valor), [valor])
  const editado = valor !== orig
  const vacio = !v.trim()
  const cortado = pareceCortado(id, v)
  const ayuda = vacio ? 'Falta: escriba el texto.' : cortado ? 'Parece cortado: complete la frase.' : ''
  const idCampo = 'pm-c-' + id.replace('.', '-')
  return (
    <div className={'pm-campo-tx' + (vacio ? ' mal' : cortado ? ' ojo' : '') + (editado ? ' editado' : '')}>
      <div className="pm-campo-fila">
        <label htmlFor={idCampo}>{etiqueta}</label>
        {editado && <span className="pm-chip">Editado</span>}
        {editado && <button type="button" className="pm-restaurar" onClick={() => onGuardar(id, orig)} aria-label={'Restaurar «' + etiqueta + '» como está en el documento'}><Ico d={D.deshacer} t={13} />Restaurar</button>}
      </div>
      <textarea id={idCampo} rows={filas} value={v} onChange={(e) => setV(e.target.value)} onBlur={() => { if (v !== valor) onGuardar(id, v) }} aria-describedby={ayuda ? idCampo + '-a' : undefined} aria-invalid={vacio || undefined} spellCheck="true" lang="es" />
      {ayuda && <small id={idCampo + '-a'} className="pm-campo-ayuda">{ayuda}</small>}
    </div>
  )
}

function Subtemas({ valor, orig, onGuardar }) {
  const [lista, setLista] = useState(valor)
  useEffect(() => setLista(valor), [valor])
  const editado = JSON.stringify(valor) !== JSON.stringify(orig)
  const guardar = (l) => { if (JSON.stringify(l) !== JSON.stringify(valor)) onGuardar('subtemas', l) }
  return (
    <section className="pm-sec">
      <div className="pm-sec-t">
        <h4>Ruta de aprendizaje · Subtemas</h4>
        {editado && <span className="pm-chip">Editado</span>}
        {editado && <button type="button" className="pm-restaurar" onClick={() => onGuardar('subtemas', orig)}><Ico d={D.deshacer} t={13} />Restaurar</button>}
      </div>
      <ol className="pm-subs">
        {lista.map((s, i) => (
          <li key={i}>
            <span className="pm-sub-n" aria-hidden="true">{i + 1}</span>
            <textarea rows={2} value={s} aria-label={'Subtema ' + (i + 1)} onChange={(e) => setLista(lista.map((x, j) => (j === i ? e.target.value : x)))} onBlur={() => guardar(lista)} lang="es" />
            <button type="button" className="pm-sub-x" onClick={() => { const l = lista.filter((_, j) => j !== i); setLista(l); guardar(l) }} disabled={lista.length <= 1} aria-label={'Quitar el subtema ' + (i + 1)}><Ico d={D.quitar} t={14} /></button>
          </li>
        ))}
      </ol>
      {lista.length < 8 && <button type="button" className="pm-b pm-sub-mas" onClick={() => setLista([...lista, ''])}><Ico d={D.mas} t={14} />Agregar subtema</button>}
    </section>
  )
}

function Textos({ tema, plano, onGuardar, onDescartar }) {
  const n = Object.keys(plano || {}).length
  const valor = (k) => (plano && k in plano ? plano[k] : original(tema, k))
  return (
    <div className="pm-textos">
      <div className="pm-textos-cab">
        <p>Corrija aquí un texto cortado o mejórelo. Se guarda en este navegador y <b>no cambia el documento</b>.</p>
        {n > 0 && <button type="button" className="pm-restaurar" onClick={onDescartar}><Ico d={D.deshacer} t={13} />Restaurar todo el tema ({n})</button>}
      </div>
      {SECCIONES.map(([titulo, campos]) => (
        <section key={titulo} className="pm-sec">
          <div className="pm-sec-t"><h4>{titulo}</h4></div>
          {campos.map(([k, etiqueta, filas]) => <Campo key={tema.clave + k} id={k} etiqueta={etiqueta} filas={filas} valor={valor(k)} orig={original(tema, k)} onGuardar={onGuardar} />)}
        </section>
      ))}
      <Subtemas key={tema.clave} valor={valor('subtemas')} orig={tema.subtemas} onGuardar={onGuardar} />
    </div>
  )
}

export default function PresentacionesMoodle() {
  const [url, setUrl] = useBorrador('presentacion:url', () => guardado.leer(CLAVE_URL, ''))
  const [nivel, setNivel] = useBorrador('presentacion:nivel', 'tecnologico')
  const [doc, setDoc] = useState(null)
  const [docUrl, setDocUrl] = useState('') // la URL con la que se leyó lo que se ve (el campo puede cambiar)
  const [sel, setSel] = useState('')
  const [html, setHtml] = useState('')
  const [ocupado, setOcupado] = useState('')
  const [error, setError] = useState('')
  const [hecho, setHecho] = useState('')
  const [cambios, setCambios] = useState({}) // { 'U1-T2': { 'i2.texto': '…', subtemas: [...] } } — lo que se ve y se descarga
  const [guardadoYa, setGuardadoYa] = useState('{}') // copia (JSON) de lo último guardado, para saber si hay cambios sin guardar
  const [recientes, setRecientes] = useState(() => guardado.leer(CLAVE_RECIENTES, []))
  const [revision, setRevision] = useState({}) // estado de cada tema ya revisado con sus cambios: { clave: { estado, faltan, avisos } }
  const [modo, setModo] = useState('vista') // centro: vista (la pieza) | textos (corregirlos)
  const [verLado, setVerLado] = useState(true)
  const [panel, setPanel] = useState('centro') // en pantallas angostas: temas | centro | lado
  const cambiosRef = useRef(cambios)
  cambiosRef.current = cambios

  const hacer = async (que, fn) => {
    setOcupado(que); setError(''); setHecho('')
    try { await fn() } catch (e) { setError(e.message || 'No se pudo completar.') }
    setOcupado('')
  }

  const pintar = async (clave, u, n, plano) => {
    const r = await api('POST', BASE + 'vista-previa', { url: u, nivel: n, clave, cambios: aCambio(plano) })
    setHtml(r.html)
    setRevision((p) => ({ ...p, [clave]: { estado: r.estado, faltan: r.faltan, avisos: r.avisos } }))
  }

  const ver = (clave, { u = docUrl, n = nivel, irVista = true } = {}) => hacer('ver', async () => {
    setSel(clave); setHtml('')
    if (irVista) setPanel('centro')
    await pintar(clave, u, n, cambiosRef.current[clave])
  })

  const sinGuardar = !!doc && JSON.stringify(cambios) !== guardadoYa
  useSinGuardar(sinGuardar, 'Tiene textos corregidos sin guardar en la presentación de tema.')
  const [confirmar, dialogo] = useConfirmar()

  const abrir = (u, n = nivel) => hacer('analizar', async () => {
    const d = await api('POST', BASE + 'analizar', { url: u })
    const guardados = guardado.leer(claveCambios(u), {})
    guardado.poner(CLAVE_URL, u)
    setUrl(u); setNivel(n); setDoc(d); setDocUrl(u); setCambios(guardados); cambiosRef.current = guardados; setGuardadoYa(JSON.stringify(guardados))
    setRevision({}); setSel(''); setHtml(''); setPanel('centro'); setModo('vista')
    if (d.temas[0]) { setSel(d.temas[0].clave); await pintar(d.temas[0].clave, u, n, guardados[d.temas[0].clave]) }
    // los temas corregidos se revisan con sus textos guardados, para que la lista no muestre avisos ya resueltos
    for (const k of Object.keys(guardados)) if (k !== (d.temas[0] || {}).clave) {
      const r = await api('POST', BASE + 'vista-previa', { url: u, nivel: n, clave: k, cambios: aCambio(guardados[k]) }).catch(() => null)
      if (r) setRevision((p) => ({ ...p, [k]: { estado: r.estado, faltan: r.faltan, avisos: r.avisos } }))
    }
  })
  const analizar = (ev) => { ev.preventDefault(); abrir(url.trim()) }

  // Vuelve a leer el mismo documento desde Google Docs (sin la copia de 10 min del servidor) y conserva
  // el tema abierto y los textos corregidos, guardados o no.
  const releer = () => hacer('releer', async () => {
    const d = await api('POST', BASE + 'analizar', { url: docUrl, fresco: true })
    const clave = d.temas.some((t) => t.clave === sel) ? sel : (d.temas[0] || {}).clave
    setDoc(d); setRevision({}); setSel(clave || ''); setHtml('')
    if (clave) await pintar(clave, docUrl, nivel, cambiosRef.current[clave])
    for (const k of Object.keys(cambiosRef.current)) if (k !== clave && d.temas.some((t) => t.clave === k)) {
      const r = await api('POST', BASE + 'vista-previa', { url: docUrl, nivel, clave: k, cambios: aCambio(cambiosRef.current[k]) }).catch(() => null)
      if (r) setRevision((p) => ({ ...p, [k]: { estado: r.estado, faltan: r.faltan, avisos: r.avisos } }))
    }
    setHecho('Documento leído de nuevo · ' + d.temas.length + ' temas' + (Object.keys(cambiosRef.current).length ? '; sus textos corregidos se conservan' : ''))
  })

  // Guarda en este navegador las correcciones del documento abierto y lo anota en «Documentos trabajados».
  const guardar = () => {
    const todos = cambiosRef.current
    const n = Object.keys(todos).length
    guardado.poner(claveCambios(docUrl), n ? todos : null)
    const fila = { id: idDoc(docUrl), url: docUrl, curso: doc.curso || 'Curso sin nombre', nivel, corregidos: n, fecha: new Date().toISOString() }
    const lista = [fila, ...recientes.filter((r) => r.id !== fila.id)].slice(0, 12)
    guardado.poner(CLAVE_RECIENTES, lista); setRecientes(lista)
    setGuardadoYa(JSON.stringify(todos)); setError('')
    setHecho('Guardado · ' + (n ? n + (n === 1 ? ' tema corregido' : ' temas corregidos') : 'sin correcciones'))
  }
  // un campo en edición se confirma al perder el foco: se suelta primero y luego se guarda
  const guardarYa = () => { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); setTimeout(() => guardarRef.current(), 0) }
  const guardarRef = useRef(guardar)
  guardarRef.current = guardar

  const salirDoc = async () => {
    if (sinGuardar && !(await confirmar({ titulo: '¿Salir sin guardar?', texto: 'Hay textos corregidos sin guardar.', tono: 'aviso', textoConfirmar: 'Salir sin guardar' }))) return
    setDoc(null); setError(''); setHecho('')
  }
  const quitarReciente = async (r) => {
    if (!(await confirmar({ titulo: '¿Quitar de la lista?', texto: '«' + r.curso + '»: se borran sus textos corregidos de este navegador. El Google Doc no cambia.', tono: 'peligro', textoConfirmar: 'Quitar' }))) return
    guardado.poner(claveCambios(r.url), null)
    const lista = recientes.filter((x) => x.id !== r.id)
    guardado.poner(CLAVE_RECIENTES, lista); setRecientes(lista)
  }

  // Ctrl+S guarda; cerrar o recargar la pestaña con cambios sin guardar pide confirmación
  useEffect(() => {
    if (!doc) return
    const tecla = (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); guardarYa() } }
    const antes = (e) => { if (sinGuardar) { e.preventDefault(); e.returnValue = '' } }
    window.addEventListener('keydown', tecla); window.addEventListener('beforeunload', antes)
    return () => { window.removeEventListener('keydown', tecla); window.removeEventListener('beforeunload', antes) }
  })

  const fijarCambios = (clave, plano) => {
    const todos = { ...cambiosRef.current }
    if (plano && Object.keys(plano).length) todos[clave] = plano; else delete todos[clave]
    setCambios(todos); cambiosRef.current = todos
    hacer('ver', () => pintar(clave, docUrl, nivel, todos[clave]))
  }

  const guardarCampo = (k, v) => {
    const t = doc.temas.find((x) => x.clave === sel)
    const plano = { ...(cambiosRef.current[sel] || {}) }
    if (JSON.stringify(v) === JSON.stringify(original(t, k))) delete plano[k]; else plano[k] = v
    fijarCambios(sel, plano)
  }

  const cambiarNivel = (n) => { setNivel(n); if (sel) ver(sel, { n, irVista: false }) }

  const descargar = (t, formato) => hacer('bajar-' + formato, async () => {
    const base = 'U' + t.unidad + '_T' + t.tema
    const datos = await apiArchivo(BASE + 'descargar', { url: docUrl, nivel, clave: t.clave, formato, cambios: aCambio(cambios[t.clave]) })
    const nombre = formato === 'html' ? base + '.html' : base + '_Moodle.txt'
    bajar(datos, nombre, formato === 'html' ? 'text/html' : 'text/plain')
    setHecho('Descargado ' + nombre + (cambios[t.clave] ? ' (con sus textos corregidos)' : ''))
  })

  const zip = () => hacer('zip', async () => {
    const nombre = 'Presentaciones - ' + (doc.curso || 'curso') + '.zip'
    const todos = Object.fromEntries(Object.entries(cambios).map(([k, v]) => [k, aCambio(v)]))
    bajar(await apiArchivo(BASE + 'zip', { url: docUrl, nivel, cambios: todos }), nombre, 'application/zip')
    setHecho('Descargado ' + nombre)
  })

  // ---------- sin documento: el formulario ----------
  if (!doc) {
    return (
      <div className="wrapx fade pm">
        <Titulo icono="curso">
          <h1>Presentación de tema para Moodle</h1>
          <p className="lead">Convierta el documento «Temas» del curso en la presentación interactiva de cada tema, lista para pegar en una etiqueta de Moodle.</p>
        </Titulo>
        <form className="card pm-form" onSubmit={analizar} noValidate>
          <div className="pm-campo pm-url">
            <label htmlFor="pm-url">Documento «Temas» (Google Docs)</label>
            <input id="pm-url" type="url" inputMode="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://docs.google.com/document/d/…" aria-invalid={!!url.trim() && !vistaDoc(url)} />
            <small className="pm-ayuda">Compártalo como «Cualquier persona con el enlace». No se guarda en el servidor: cada vez se lee el documento.</small>
          </div>
          <div className="pm-campo pm-campo-nivel">
            <label htmlFor="pm-nivel">Nivel de formación</label>
            <select id="pm-nivel" value={nivel} onChange={(e) => setNivel(e.target.value)}>
              {NIVELES.map((n) => <option key={n.id} value={n.id}>{n.nombre}</option>)}
            </select>
          </div>
          <button type="submit" className="btn pm-leer" disabled={!vistaDoc(url) || !!ocupado}>{ocupado === 'analizar' ? <><span className="pm-gira" aria-hidden="true" />Leyendo…</> : 'Leer documento'}</button>
          {error && <div className="msg bad pm-form-msg" role="alert">{error}</div>}
        </form>
        {recientes.length > 0 && (
          <section className="card pm-recientes" aria-labelledby="pm-rec-t">
            <h2 id="pm-rec-t">Documentos trabajados <span className="pm-num">{recientes.length}</span></h2>
            <p className="pm-ayuda">Sus textos corregidos quedan guardados en este navegador. Abra uno para seguir donde lo dejó.</p>
            <ul>
              {recientes.map((r) => (
                <li key={r.id}>
                  <div className="pm-rec-tx">
                    <b>{r.curso}</b>
                    <small>{(NIVELES.find((n) => n.id === r.nivel) || {}).nombre || r.nivel} · <span className="pm-num">{r.corregidos}</span> {r.corregidos === 1 ? 'tema corregido' : 'temas corregidos'} · guardado {fechaCorta(r.fecha)}</small>
                  </div>
                  <button type="button" className="pm-b pri" onClick={() => abrir(r.url, r.nivel)} disabled={!!ocupado}>Abrir</button>
                  <button type="button" className="pm-b pm-rec-x" onClick={() => quitarReciente(r)} aria-label={'Quitar ' + r.curso + ' de la lista'}><Ico d={D.quitar} t={14} /></button>
                </li>
              ))}
            </ul>
          </section>
        )}
        {dialogo}
      </div>
    )
  }

  // ---------- con documento ----------
  const estadoDe = (t) => revision[t.clave] || t
  const unidades = [...new Set(doc.temas.map((t) => t.unidad))]
  const completos = doc.temas.filter((t) => estadoDe(t).estado === 'completo').length
  const editados = Object.keys(cambios).length
  const actual = doc.temas.find((t) => t.clave === sel)
  const est = actual ? estadoDe(actual) : null
  const enlaces = vistaDoc(docUrl)
  const listo = est && est.estado === 'completo'
  const PESTANAS = [['temas', 'Temas', D.lista], ['vista', 'Vista previa', D.ojo], ['textos', 'Textos', D.lapiz], ['doc', 'Documento', D.doc]]
  const pestanaActiva = panel === 'centro' ? modo : panel === 'lado' ? 'doc' : panel
  const abrirPestana = (k) => {
    if (k === 'vista' || k === 'textos') { setModo(k); setPanel('centro') }
    else if (k === 'doc') { setVerLado(true); setPanel('lado') } else setPanel(k)
  }

  return (
    <div className="pm-esp fade">
      <header className="pm-barra">
        <button type="button" className="pm-b pm-volver" onClick={salirDoc} disabled={!!ocupado}><Ico d={D.atras} />Otro documento</button>
        <div className="pm-barra-tt">
          <b>{doc.curso || 'Curso sin nombre'}</b>
          <span><span className="pm-num">{doc.temas.length}</span> temas · <span className="pm-num">{completos}</span> completos{editados > 0 && <> · <span className="pm-num">{editados}</span> con textos corregidos</>}</span>
        </div>
        <label className="pm-barra-nivel"><span>Nivel</span>
          <select value={nivel} onChange={(e) => cambiarNivel(e.target.value)} disabled={!!ocupado}>
            {(doc.niveles || NIVELES).map((n) => <option key={n.id} value={n.id}>{n.nombre}</option>)}
          </select>
        </label>
        <button type="button" className="pm-op" onClick={releer} disabled={!!ocupado} aria-label="Volver a leer el documento desde Google Docs" title="Trae los cambios hechos en el Google Doc; sus textos corregidos se conservan">{ocupado === 'releer' ? <span className="pm-gira" aria-hidden="true" /> : <Ico d={D.cambiar} />}<span className="pm-txt">Volver a leer</span></button>
        <button type="button" className={'pm-op pm-solo-ancho' + (verLado ? ' on' : '')} aria-pressed={verLado} onClick={() => setVerLado(!verLado)} aria-label="Mostrar el documento original"><Ico d={D.doc} /><span className="pm-txt">Documento</span></button>
        <button type="button" className={'pm-b pm-guardar' + (sinGuardar ? ' sucio' : '')} onClick={guardarYa} title="Guardar (Ctrl+S)" aria-label={sinGuardar ? 'Guardar los textos corregidos (Ctrl+S)' : 'Todo guardado'}>
          <Ico d={sinGuardar ? D.guardar : D.listo} /><span className="pm-txt">{sinGuardar ? 'Guardar' : 'Guardado'}</span>
        </button>
        <button type="button" className="pm-b pri" onClick={zip} disabled={!completos || !!ocupado} aria-label="Descargar todo en .zip">{ocupado === 'zip' ? <span className="pm-gira" aria-hidden="true" /> : <Ico d={D.bajar} />}<span className="pm-txt">Todo (.zip)</span></button>
      </header>

      <nav className="pm-pestanas" aria-label="Paneles">
        {PESTANAS.map(([k, t, d]) => (
          <button key={k} type="button" className={pestanaActiva === k ? 'on' : ''} aria-current={pestanaActiva === k ? 'page' : undefined} onClick={() => abrirPestana(k)}><Ico d={d} />{t}</button>
        ))}
      </nav>

      {(error || hecho || doc.avisos.length > 0) && (
        <div className={'pm-msg ' + (error ? 'bad' : hecho ? 'ok' : 'warn')} role={error ? 'alert' : 'status'}>{error || hecho || doc.avisos.join(' · ')}</div>
      )}

      <div className={'pm-cols pm-p-' + panel + (verLado ? ' con-lado' : '')}>
        <nav className="pm-nav" aria-label="Temas del documento">
          {unidades.map((u) => {
            const temas = doc.temas.filter((t) => t.unidad === u)
            return (
              <section key={u} className="pm-un">
                <h3 className="pm-un-cab">Unidad {u}<span className="pm-num">{temas.length}</span></h3>
                <ul>
                  {temas.map((t) => {
                    const e = estadoDe(t), ok = e.estado === 'completo', ed = !!cambios[t.clave]
                    return (
                      <li key={t.clave}>
                        <button type="button" className={'pm-item' + (t.clave === sel ? ' on' : '')} aria-current={t.clave === sel ? 'true' : undefined}
                          aria-label={'Tema ' + t.tema + ': ' + (t.titulo || 'sin título') + ' · ' + (ok ? 'completo' : 'incompleto') + (e.avisos.length ? ' · con aviso' : '') + (ed ? ' · textos corregidos' : '')} onClick={() => ver(t.clave)}>
                          <i className={'pm-ic ' + (ok ? 'ok' : 'mal')} aria-hidden="true">{ok ? '✓' : '!'}</i>
                          <span className="pm-item-tx"><small>Tema {t.tema}{ed && <em> · corregido</em>}</small><b>{(cambios[t.clave] && cambios[t.clave].titulo) || t.titulo || 'Sin título'}</b></span>
                          {e.avisos.length > 0 && <span className="pm-punto" title={e.avisos.join('\n')} aria-hidden="true" />}
                        </button>
                      </li>
                    )
                  })}
                </ul>
              </section>
            )
          })}
        </nav>

        <main className="pm-centro">
          <div className="pm-centro-cab">
            <div className="pm-centro-tt">
              <small>{actual ? 'Unidad ' + actual.unidad + ' · Tema ' + actual.tema : 'Vista previa'}</small>
              <b>{actual ? (cambios[sel] && cambios[sel].titulo) || actual.titulo || 'Sin título' : 'Elija un tema'}</b>
            </div>
            {actual && <div className="pm-seg pm-modo" role="tablist" aria-label="Qué ver del tema">
              <button type="button" role="tab" aria-selected={modo === 'vista'} className={modo === 'vista' ? 'on' : ''} onClick={() => setModo('vista')}><Ico d={D.ojo} t={14} />Vista previa</button>
              <button type="button" role="tab" aria-selected={modo === 'textos'} className={modo === 'textos' ? 'on' : ''} onClick={() => setModo('textos')}><Ico d={D.lapiz} t={14} />Textos{cambios[sel] && <span className="pm-seg-n pm-num">{Object.keys(cambios[sel]).length}</span>}</button>
            </div>}
            {actual && <div className="pm-centro-acc">
              <button type="button" className="pm-b pri" onClick={() => descargar(actual, 'txt')} disabled={!listo || !!ocupado}><Ico d={D.bajar} />TXT Moodle</button>
              <button type="button" className="pm-b" onClick={() => descargar(actual, 'html')} disabled={!listo || !!ocupado}><Ico d={D.bajar} />HTML</button>
            </div>}
          </div>
          {est && (est.faltan.length > 0 || est.avisos.length > 0) && (
            <div className="pm-notas">
              {est.faltan.length > 0 && <p className="bad"><b>Falta:</b> {est.faltan.join(', ')}. <button type="button" className="pm-enlace" onClick={() => abrirPestana('textos')}>Complételo en Textos</button>; no se descarga incompleto.</p>}
              {est.avisos.map((a) => <p key={a} className="warn">{a}. <button type="button" className="pm-enlace" onClick={() => abrirPestana('textos')}>Corríjalo en Textos</button></p>)}
            </div>
          )}
          {modo === 'textos' && actual && <Textos tema={actual} plano={cambios[sel]} onGuardar={guardarCampo} onDescartar={() => fijarCambios(sel, null)} />}
          <div className="pm-escena" aria-busy={ocupado === 'ver'} hidden={modo === 'textos' && !!actual}>
            {html ? <Pieza key={sel + nivel} html={html} titulo={actual ? actual.titulo || sel : sel} />
              : <div className="pm-vacio">{sel ? <><span className="pm-gira grande" aria-hidden="true" />Armando la vista previa…</> : 'Elija un tema de la lista.'}</div>}
          </div>
        </main>

        {verLado && (
          <aside className="pm-lado" aria-label="Documento «Temas» original">
            <div className="pm-lado-cab">
              <b>Documento original</b>
              {enlaces && <a className="pm-link" href={enlaces.abrir} target="_blank" rel="noopener noreferrer"><Ico d={D.ext} t={14} />Abrir en Docs</a>}
            </div>
            {enlaces && <iframe className="pm-doc-marco" title="Documento «Temas» (solo lectura)" src={enlaces.ver} sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox" />}
          </aside>
        )}
      </div>
      {dialogo}
    </div>
  )
}
