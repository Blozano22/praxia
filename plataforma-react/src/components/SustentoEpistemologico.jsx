import { useEffect, useRef, useState } from 'react'
import { api, apiArchivo } from '../lib/api.js'
import Titulo from './Titulo.jsx'
import { useSondeo } from '../lib/sondeo.js'
import { useConfirmar } from './Confirmar.jsx'
import SelectorSyllabus from './matriz-aula/SelectorSyllabus.jsx'
import './matriz-aula.css'
import './matriz-aula/tablero.css'
import './presentaciones-moodle.css'
import './sustento.css'

// «Sustento epistemológico»: se elige un syllabus de Praxia (sus documentos de unidad se toman solos) o se pegan los Google Docs de un curso
// de fuera. El agente del servidor (/api/sustento) busca teorías por subtema con Claude Haiku y OpenAI y deja guardado lo generado por unidad.
// Con el curso abierto: unidades | sustento de la unidad | su documento (misma disposición y estilos que «Presentación de tema»).
const esDoc = (u) => /^https:\/\/docs\.google\.com\/document\/(?:u\/\d+\/)?d\/[A-Za-z0-9_-]{10,}/.test(String(u || '').trim())
const idDoc = (u) => (/\/document\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]{10,})/.exec(String(u || '')) || [])[1]
const vistaDoc = (url) => { const id = idDoc(url); return id ? { ver: 'https://docs.google.com/document/d/' + id + '/preview', abrir: 'https://docs.google.com/document/d/' + id + '/edit' } : null }
const CLAVE_ULTIMO = 'se-ultimo'
const CLAVE_TRABAJO = 'se-trabajo' // { id, ns }: el servidor no dice qué unidades genera; se recuerdan para después de volver o recargar
const CLAVE_RECIENTES = 'se-recientes' // [{ clave, curso, cuerpo, fecha }]: cursos abiertos aquí, aunque aún no tengan sustento guardado
const guardar = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch { /* sin almacenamiento */ } }
const leer = (k) => { try { return JSON.parse(localStorage.getItem(k)) } catch { return null } }
const fecha = (f) => (f ? new Date(f).toLocaleString('es-CO', { dateStyle: 'medium', timeStyle: 'short' }) : '')

const Ico = ({ d, t = 16 }) => <svg width={t} height={t} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
const D = {
  atras: 'M15 18l-6-6 6-6', bajar: 'M12 4v11M7 10l5 5 5-5M5 20h14', ext: 'M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1h5',
  doc: 'M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8l-5-5zM14 3v5h5M9 13h6M9 17h4', lista: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01',
  libro: 'M4 5a2 2 0 012-2h13v16H6a2 2 0 00-2 2zM4 19V5', html: 'M8 7l-5 5 5 5M16 7l5 5-5 5M14 4l-4 16', cerrar: 'M6 6l12 12M18 6L6 18', chispa: 'M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5L18 18M6 18l2.5-2.5M15.5 8.5L18 6'
}

function Unidad({ u }) {
  const s = u.sustento
  return (
    <div className="se-unidad">
      <h3>Sustento epistemológico - Unidad {u.n}: {s.nombre || u.nombre}</h3>
      {u.avisos.length > 0 && <div className="msg warn"><strong>Avisos:</strong><ul>{u.avisos.map((a) => <li key={a}>{a}</li>)}</ul></div>}
      <ul>
        <li><strong>Enfoque epistemológico:</strong> {s.enfoque || <em>sin redactar</em>}</li>
        <li><strong>Articulación con los contenidos:</strong>
          <ul>
            {s.temas.map((t) => (
              <li key={t.n}><strong>Tema {u.n}.{t.n} {t.nombre}</strong>
                <ul>
                  {t.subtemas.map((x) => (
                    <li key={x.n}>
                      <strong>Subtema {u.n}.{t.n}.{x.n}:</strong>{' '}
                      {x.teoria ? <>se sustenta en {x.teoria} ({x.cita}).{' '}
                        {!x.verificada && <span className="se-chip" title="Ninguna búsqueda la confirmó en una fuente primaria (revísela)">sin verificar</span>}
                        {x.enlace ? <a href={x.enlace} target="_blank" rel="noopener noreferrer" className="se-enlace">fuente</a>
                          : <a href={'https://scholar.google.com/scholar?q=' + encodeURIComponent(x.referencia || x.teoria + ' ' + x.cita)} target="_blank" rel="noopener noreferrer" className="se-enlace" title="No hay enlace confirmado: busque la obra en Google Académico">buscar fuente</a>}</>
                        : <em>sin teoría hallada en las búsquedas</em>}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </li>
        <li><strong>Referencias base (APA 7):</strong><ul>{s.referencias.map((r) => <li key={r}>{r}</li>)}</ul></li>
      </ul>
    </div>
  )
}

export default function SustentoEpistemologico() {
  const [cat, setCat] = useState({ cargando: true, items: [], todos: true, error: '' })
  const [guardados, setGuardados] = useState([])
  const [elegido, setElegido] = useState('')
  const [urls, setUrls] = useState(['', ''])
  const [cursoExt, setCursoExt] = useState('')
  const [fuente, setFuente] = useState(null) // cuerpo con que se abrió el curso: { proyecto } | { urls, curso }
  const [curso, setCurso] = useState(null) // { clave, curso, unidades: [...] }
  const [sel, setSel] = useState(null)
  const [panel, setPanel] = useState('centro')
  const [trabajo, setTrabajo] = useState(null) // { id, estado, progreso, error, unidades }
  const [ocupado, setOcupado] = useState('')
  const [error, setError] = useState('')
  const [modo, setModo] = useState('texto') // 'texto' | 'html'
  const [verLado, setVerLadoYa] = useState(() => leer('se-lado') !== false) // documento de la unidad a la derecha (se recuerda)
  const setVerLado = (v) => { setVerLadoYa(v); guardar('se-lado', v) }
  const [elecNivel, setElecNivel] = useState(() => leer('se-nivel') || {}) // { clave del curso: nivel elegido a mano }
  const [html, setHtml] = useState({ clave: '', texto: '', error: '' }) // HTML acordeón de la unidad, en caché por unidad y fecha
  const [avisoRed, setAvisoRed] = useState('')
  const lanzando = useRef(false) // un solo lanzamiento a la vez
  const refError = useRef(null)
  const [confirmar, dialogo] = useConfirmar()
  useEffect(() => { if (error && refError.current) refError.current.scrollIntoView({ block: 'nearest' }) }, [error])

  const cargarInicio = () => {
    setCat((c) => ({ ...c, cargando: true, error: '' }))
    api('GET', '/sustento/syllabus').then((d) => setCat({ cargando: false, items: d.items, todos: d.todos, error: '' }))
      .catch((e) => setCat({ cargando: false, items: [], todos: true, error: e.message }))
    api('GET', '/sustento/guardados').then(setGuardados).catch(() => {})
  }

  // abrir un curso solo muestra lo que ya hay: generar es siempre con el botón y confirmando
  const abrir = async (cuerpo, { quieto = false } = {}) => {
    if (!quieto) { setOcupado('abrir'); setError('') }
    try {
      const d = await api('POST', '/sustento/abrir', cuerpo)
      setFuente(cuerpo); setCurso(d); guardar(CLAVE_ULTIMO, cuerpo)
      guardar(CLAVE_RECIENTES, [{ clave: d.clave, curso: d.curso, cuerpo, fecha: new Date().toISOString() }, ...(leer(CLAVE_RECIENTES) || []).filter((x) => x.clave !== d.clave)].slice(0, 15))
      setSel((s) => (d.unidades.some((u) => u.n === s) ? s : (d.unidades[0] || {}).n ?? null))
      if (d.trabajo) {
        const g = leer(CLAVE_TRABAJO)
        setTrabajo((a) => (a && a.id === d.trabajo ? a : { id: d.trabajo, estado: 'en_curso', progreso: { paso: 'Consultando el avance', hecho: 0, total: 1 }, unidades: g && g.id === d.trabajo ? g.ns : [] }))
      }
    } catch (e) { setError(e.message) } finally { if (!quieto) setOcupado('') }
  }

  // Mientras genera se consulta el avance cada 4 s; un corte no lo borra ni detiene la consulta.
  useSondeo(async () => {
    const id = trabajo.id
    const t = await api('GET', '/sustento/trabajo/' + id)
    setAvisoRed('')
    setTrabajo((a) => (a && a.id === id ? { ...t, unidades: a.unidades } : a))
    if (t.estado === 'en_curso') return true
    abrir(fuente, { quieto: true })
    api('GET', '/sustento/guardados').then(setGuardados).catch(() => {})
    return false
  }, {
    activo: trabajo && trabajo.estado === 'en_curso' ? trabajo.id : false,
    cada: 4000,
    alFallar: (e, sigue) => {
      if (sigue) { setAvisoRed(e.message + ' Se vuelve a consultar solo.'); return }
      setAvisoRed(''); setTrabajo(null); setError(e.message)
    }
  })

  useEffect(() => {
    cargarInicio()
    const u = leer(CLAVE_ULTIMO)
    if (u && (u.proyecto || Array.isArray(u.urls))) abrir(u)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Vista HTML: se pide al servidor la unidad elegida (una vez por unidad y fecha de generación)
  const uSel = curso && curso.unidades.find((u) => u.n === sel)
  // Nivel de formación: el elegido a mano para este curso, si no el del documento de unidad, si no Profesional. Da los colores de todo.
  const nivel = curso ? elecNivel[curso.clave] || curso.nivel || 'profesional' : 'profesional'
  const paleta = (curso && (curso.niveles || []).find((x) => x.id === nivel)) || null
  const claveHtml = uSel && uSel.sustento ? curso.clave + '|' + uSel.n + '|' + uSel.actualizadoEn + '|' + nivel : ''
  useEffect(() => {
    if (modo !== 'html' || !claveHtml || html.clave === claveHtml) return
    let vivo = true
    setHtml({ clave: claveHtml, texto: '', error: '' })
    leerHtml(uSel).then((t) => { if (vivo) setHtml({ clave: claveHtml, texto: t, error: '' }) })
      .catch((e) => { if (vivo) setHtml({ clave: claveHtml, texto: '', error: e.message }) })
    return () => { vivo = false }
  }, [modo, claveHtml]) // eslint-disable-line react-hooks/exhaustive-deps

  const generar = async (ns) => {
    if (lanzando.current) return
    lanzando.current = true
    try {
      const cuales = curso.unidades.filter((u) => ns.includes(u.n)).map((u) => 'Unidad ' + u.n + ': ' + u.nombre)
      if (!(await confirmar({ titulo: ns.length === 1 ? '¿Generar el sustento de 1 unidad?' : '¿Generar el sustento de ' + ns.length + ' unidades?', texto: 'Tarda varios minutos y cada generación tiene costo.', items: cuales, textoConfirmar: 'Generar' }))) return
      setError(''); setOcupado('generar')
      try {
        const r = await api('POST', '/sustento/generar', { ...fuente, unidades: ns })
        guardar(CLAVE_TRABAJO, { id: r.id, ns })
        setTrabajo({ id: r.id, estado: 'en_curso', progreso: { paso: 'Iniciando', hecho: 0, total: 1 }, unidades: ns })
      } catch (e) { setError(e.message) } finally { setOcupado('') }
    } finally { lanzando.current = false }
  }

  const word = async () => {
    setOcupado('word'); setError('')
    try {
      const a = document.createElement('a')
      a.href = URL.createObjectURL(new Blob([await apiArchivo('/sustento/docx', { clave: curso.clave })], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }))
      a.download = 'Sustento epistemológico - ' + curso.curso + '.docx'
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000)
    } catch (e) { setError(e.message) } finally { setOcupado('') }
  }

  const leerHtml = async (u) => new TextDecoder().decode(await apiArchivo('/sustento/html', { clave: curso.clave, unidad: u.n, nivel }))
  const bajarHtml = async (u) => {
    setOcupado('html'); setError('')
    try {
      const a = document.createElement('a')
      a.href = URL.createObjectURL(new Blob([await leerHtml(u)], { type: 'text/html' }))
      a.download = 'Sustento - ' + curso.curso + ' - Unidad ' + u.n + '.html'
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000)
    } catch (e) { setError(e.message) } finally { setOcupado('') }
  }

  const salir = () => { setCurso(null); setFuente(null); setTrabajo(null); setAvisoRed(''); setError(''); guardar(CLAVE_ULTIMO, null); cargarInicio() }

  // ---------- sin curso abierto: elegir syllabus, un curso trabajado o pegar enlaces ----------
  if (!curso) {
    // Cursos trabajados: los que tienen sustentos guardados (servidor) y los abiertos aquí aunque aún no tengan ninguno
    const vistos = new Set(guardados.map((g) => g.proyecto))
    const trabajados = [...guardados, ...(leer(CLAVE_RECIENTES) || []).filter((r) => !vistos.has(r.clave)).map((r) => ({ proyecto: r.clave, curso: r.curso, unidades: 0, actualizadoEn: r.fecha, cuerpo: r.cuerpo }))]
    const validas = urls.map((u) => u.trim())
    const listoExt = validas.some(Boolean) && validas.filter(Boolean).every(esDoc)
    return (
      <div className="wrapx fade se">
        <Titulo icono="libro">
          <h1>Sustento epistemológico</h1>
          <p className="lead">Elija el syllabus: sus unidades se toman solas. Claude Haiku y OpenAI buscan teorías para cada subtema y se elige una por subtema, con su referencia APA. Lo generado queda guardado por unidad.</p>
        </Titulo>
        {error && <div className="msg bad" role="alert" ref={refError}>{error}</div>}

        {/* mismo encabezado y buscador que «Matriz del aula» (misma lista de syllabus: listarSyllabus en el servidor) */}
        <div className="ma se-hero">
          <header className="ma-hero">
            <div className="ma-hero-tx">
              <h2 className="ma-hero-et"><Ico d={D.libro} t={18} /><span>Sustento epistemológico</span></h2>
              <p className="ma-hero-curso ma-hero-suave">Elija un syllabus</p>
              <p className="ma-hero-sub" aria-live="polite">{ocupado === 'abrir' ? 'Leyendo los documentos de unidad…' : 'Al elegirlo se abre con lo que ya tiene. Para generar, pulse «Generar» dentro del curso.'}</p>
            </div>
            <div className="ma-hero-ctl">
              <SelectorSyllabus items={cat.items} valor={elegido} onElegir={(k) => { setElegido(k); if (!ocupado) abrir({ proyecto: k }) }} cargando={cat.cargando} error={cat.error} onReintentar={cargarInicio} todos={cat.todos} deshabilitado={!!ocupado} />
            </div>
          </header>
        </div>

        {trabajados.length > 0 && (
          <section className="card se-bloque">
            <h2>Cursos trabajados</h2>
            <ul className="se-guardados">
              {trabajados.map((g) => (
                <li key={g.proyecto}>
                  <button type="button" className="se-guardado" disabled={!!ocupado} onClick={() => abrir(g.cuerpo || { proyecto: g.proyecto })}>
                    <b>{g.curso || 'Curso'}</b>
                    <span>{g.unidades ? g.unidades + (g.unidades === 1 ? ' unidad' : ' unidades') + ' con sustento' : 'sin sustentos guardados todavía'} · {g.proyecto.startsWith('ext~') ? 'fuera de Praxia · ' : ''}{fecha(g.actualizadoEn)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        <details className="card se-bloque">
          <summary><h2>Curso fuera de Praxia</h2></summary>
          <form className="se-form" onSubmit={(e) => { e.preventDefault(); if (listoExt && !ocupado) abrir({ urls: validas.map((u) => u || '-'), ...(cursoExt.trim() ? { curso: cursoExt.trim() } : {}) }) }} noValidate>
            <fieldset>
              <legend>Documentos de las unidades (Google Docs), en orden</legend>
              {urls.map((u, k) => (
                <div className="se-fila" key={k}>
                  <label htmlFor={'se-u' + k}>Unidad {k + 1}</label>
                  <input id={'se-u' + k} type="url" inputMode="url" value={u} onChange={(e) => setUrls(urls.map((x, j) => (j === k ? e.target.value : x)))} placeholder="https://docs.google.com/document/d/…" aria-invalid={!!u.trim() && !esDoc(u)} />
                  {urls.length > 1 && <button type="button" className="btn sec sm" onClick={() => setUrls(urls.filter((_, j) => j !== k))} aria-label={'Quitar la unidad ' + (k + 1)}>Quitar</button>}
                </div>
              ))}
              {urls.length < 10 && <button type="button" className="btn sec sm" onClick={() => setUrls([...urls, ''])}>Agregar unidad</button>}
            </fieldset>
            <div className="se-fila">
              <label htmlFor="se-curso">Nombre del curso (opcional)</label>
              <input id="se-curso" type="text" value={cursoExt} onChange={(e) => setCursoExt(e.target.value)} placeholder="Si lo deja vacío, se toma del documento" maxLength={200} />
            </div>
            <small className="se-ayuda">Compártalos como «Cualquier persona con el enlace». Se leen «Nombre de la Unidad», los «Tema N:» y sus subtemas numerados.</small>
            <button type="submit" className="btn" disabled={!listoExt || !!ocupado}>{ocupado === 'abrir' ? 'Leyendo documentos…' : 'Abrir'}</button>
          </form>
        </details>
        {dialogo}
      </div>
    )
  }

  // ---------- curso abierto: unidades | sustento | documento ----------
  const enCurso = trabajo && trabajo.estado === 'en_curso'
  const pendientes = curso.unidades.filter((u) => !u.sustento && !u.error).map((u) => u.n)
  const hechas = curso.unidades.filter((u) => u.sustento).length
  const actual = curso.unidades.find((u) => u.n === sel)
  const enlaces = actual && vistaDoc(actual.url)
  const generandoEsta = enCurso && actual && trabajo.unidades.includes(actual.n)
  const pct = enCurso && trabajo.progreso ? Math.round((100 * trabajo.progreso.hecho) / Math.max(1, trabajo.progreso.total)) : 0
  const PESTANAS = [['temas', 'Unidades', D.lista], ['centro', 'Sustento', D.libro], ['lado', 'Documento', D.doc]]

  return (
    <div className="pm-esp fade se" style={paleta ? { '--se-base': paleta.base, '--se-tinta': paleta.tinta } : undefined}>
      <header className="pm-barra">
        <button type="button" className="pm-b pm-volver" onClick={salir}><Ico d={D.atras} />Otro curso</button>
        <div className="pm-barra-tt">
          <b>{curso.curso}</b>
          <span><span className="pm-num">{curso.unidades.length}</span> unidades · <span className="pm-num">{hechas}</span> con sustento{curso.clave.startsWith('ext~') && ' · fuera de Praxia'}</span>
        </div>
        {curso.niveles && <label className="pm-barra-nivel"><span>Nivel</span>
          <select value={nivel} onChange={(e) => { const m = { ...elecNivel, [curso.clave]: e.target.value }; setElecNivel(m); guardar('se-nivel', m) }} title={curso.nivel ? 'Tomado del documento de unidad; puede cambiarlo' : 'El documento no indica el nivel de formación'}>
            {curso.niveles.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}
          </select>
        </label>}
        <button type="button" className={'pm-op pm-solo-ancho' + (verLado ? ' on' : '')} aria-pressed={verLado} onClick={() => setVerLado(!verLado)} title={verLado ? 'Cerrar el documento de la unidad' : 'Abrir el documento de la unidad'}><Ico d={D.doc} /><span className="pm-txt">Documento</span></button>
        <button type="button" className="pm-b" onClick={() => generar(pendientes)} disabled={!pendientes.length || enCurso || !!ocupado} title="Genera las unidades que aún no tienen sustento"><Ico d={D.chispa} /><span className="pm-txt">{'Generar ' + pendientes.length + (pendientes.length === 1 ? ' unidad' : ' unidades')}</span></button>
        <button type="button" className="pm-b pri" onClick={word} disabled={!hechas || !!ocupado}><Ico d={D.bajar} /><span className="pm-txt">Word</span></button>
      </header>

      <nav className="pm-pestanas se-pestanas" aria-label="Paneles">
        {PESTANAS.map(([k, t, d]) => <button key={k} type="button" className={panel === k ? 'on' : ''} aria-current={panel === k ? 'page' : undefined} onClick={() => { if (k === 'lado') setVerLado(true); setPanel(k) }}><Ico d={d} />{t}</button>)}
      </nav>

      {error && <div className="pm-msg bad" role="alert" ref={refError}>{error}</div>}
      {enCurso && avisoRed && <div className="pm-msg warn" role="alert">{avisoRed}</div>}
      {trabajo && trabajo.estado === 'error' && <div className="pm-msg bad" role="alert">{trabajo.error}</div>}
      {enCurso && (
        <div className="pm-msg warn se-prog" aria-live="polite">
          <span>Generando {trabajo.unidades.length > 1 ? 'unidades ' + trabajo.unidades.join(', ') : trabajo.unidades.length ? 'la unidad ' + trabajo.unidades[0] : 'los sustentos pedidos'}: {trabajo.progreso.paso} · {trabajo.progreso.hecho} de {trabajo.progreso.total}</span>
          <div className="se-barra" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}><span style={{ width: pct + '%' }} /></div>
        </div>
      )}

      <div className={'pm-cols pm-p-' + panel + (verLado ? ' con-lado' : '')}>
        <nav className="pm-nav" aria-label="Unidades del curso">
          <section className="pm-un">
            <h3 className="pm-un-cab">Unidades<span className="pm-num">{curso.unidades.length}</span></h3>
            <ul>
              {curso.unidades.map((u) => {
                const gen = enCurso && trabajo.unidades.includes(u.n)
                const estado = u.error ? 'error en el documento' : gen ? 'generando' : u.sustento ? 'con sustento' : 'pendiente'
                return (
                  <li key={u.n}>
                    <button type="button" className={'pm-item' + (u.n === sel ? ' on' : '')} aria-current={u.n === sel ? 'true' : undefined} aria-label={'Unidad ' + u.n + ': ' + u.nombre + ' · ' + estado} onClick={() => { setSel(u.n); setPanel('centro') }}>
                      {gen ? <span className="pm-gira" aria-hidden="true" /> : <i className={'pm-ic ' + (u.sustento ? 'ok' : u.error ? 'mal' : 'se-pend')} aria-hidden="true">{u.sustento ? '✓' : u.error ? '!' : '·'}</i>}
                      <span className="pm-item-tx"><small>Unidad {u.n} · {estado}</small><b>{u.nombre}</b></span>
                    </button>
                  </li>
                )
              })}
            </ul>
          </section>
        </nav>

        <main className="pm-centro">
          {actual && (
            <div className="pm-centro-cab">
              <div className="pm-centro-tt">
                <small>Unidad {actual.n} · {actual.temas.length} temas{actual.actualizadoEn && ' · generado ' + fecha(actual.actualizadoEn)}</small>
                <b>{actual.nombre}</b>
              </div>
              {actual.sustento && <div className="pm-seg pm-modo" role="tablist" aria-label="Cómo ver el sustento">
                <button type="button" role="tab" aria-selected={modo === 'texto'} className={modo === 'texto' ? 'on' : ''} onClick={() => setModo('texto')}><Ico d={D.libro} t={14} />Texto</button>
                <button type="button" role="tab" aria-selected={modo === 'html'} className={modo === 'html' ? 'on' : ''} onClick={() => setModo('html')}><Ico d={D.html} t={14} />Vista HTML</button>
              </div>}
              <div className="pm-centro-acc">
                {actual.sustento && <button type="button" className="pm-b pri" onClick={() => bajarHtml(actual)} disabled={!!ocupado} aria-label={'Descargar el HTML de la unidad ' + actual.n}>{ocupado === 'html' ? <span className="pm-gira" aria-hidden="true" /> : <Ico d={D.bajar} />}HTML</button>}
                <button type="button" className={'pm-b' + (actual.sustento ? '' : ' pri')} onClick={() => generar([actual.n])} disabled={!!actual.error || enCurso || !!ocupado}>
                  {generandoEsta ? <span className="pm-gira" aria-hidden="true" /> : <Ico d={D.chispa} />}{actual.sustento ? 'Generar de nuevo' : 'Generar sustento'}
                </button>
              </div>
            </div>
          )}
          <div className="se-cuerpo">
            {!actual ? <div className="pm-vacio">Elija una unidad.</div>
              : actual.error ? <div className="pm-msg bad">{actual.error}</div>
                : actual.sustento && modo === 'html' ? (
                  html.error ? <div className="pm-msg bad">{html.error}</div>
                    : html.texto && html.clave === claveHtml ? <iframe className="se-html" title={'Vista HTML del sustento de la unidad ' + actual.n} srcDoc={html.texto} sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox" allow="clipboard-write" />
                      : <div className="pm-vacio se-vacio"><span className="pm-gira grande" aria-hidden="true" />Armando el HTML…</div>)
                : actual.sustento ? <Unidad u={actual} />
                  : (
                    <div className="pm-vacio se-vacio">
                      {generandoEsta ? <><span className="pm-gira grande" aria-hidden="true" />Buscando teorías para esta unidad…</>
                        : <><b>Esta unidad aún no tiene sustento.</b>
                          <span>Temas que se buscarán: {actual.temas.map((t) => t.n + '. ' + t.nombre).join(' · ')}</span></>}
                    </div>
                  )}
          </div>
        </main>

        {verLado && <aside className="pm-lado" aria-label="Documento de la unidad">
          <div className="pm-lado-cab">
            <b>Documento de la unidad{actual ? ' ' + actual.n : ''}</b>
            <span className="se-lado-acc">
              {enlaces && <a className="pm-link" href={enlaces.abrir} target="_blank" rel="noopener noreferrer"><Ico d={D.ext} t={14} />Abrir en Docs</a>}
              <button type="button" className="pm-op se-cerrar pm-solo-ancho" onClick={() => setVerLado(false)} aria-label="Cerrar el documento de la unidad" title="Cerrar el documento"><Ico d={D.cerrar} t={14} /></button>
            </span>
          </div>
          {enlaces ? <iframe key={enlaces.ver} className="pm-doc-marco" title={'Documento de la unidad ' + actual.n + ' (solo lectura)'} src={enlaces.ver} sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox" />
            : <div className="pm-vacio">Sin enlace al documento.</div>}
        </aside>}
      </div>
      {dialogo}
    </div>
  )
}
