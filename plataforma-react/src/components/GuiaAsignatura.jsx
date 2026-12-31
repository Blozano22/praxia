import { useEffect, useRef, useState } from 'react'
import { api } from '../lib/api.js'
import { useBorrador } from '../lib/borrador.js'
import { useConfirmar } from './Confirmar.jsx'
import { Anteriores } from './GenerarRubrica.jsx'
import SelectorSyllabus from './matriz-aula/SelectorSyllabus.jsx'
import './matriz-aula.css'
import './matriz-aula/tablero.css'
import './sustento.css'

// «Guía de la asignatura»: se elige un syllabus de Praxia (o se pegan los Google Docs de un curso de fuera). En el servidor (/api/guia)
// OpenAI lee el syllabus y las tablas de EVALUACIONES de los documentos de unidad, y se arma el HTML de la guía para Moodle.
// Las variables de color van entre marcas (servidor/src/guia/paletas.js): cambiar de nivel es cambiar ese bloque. Las guías antiguas no las traen.
const BLOQUE = /\/\*paleta\*\/.*?\/\*fin-paleta\*\//
const recolor = (html, p) => (p && p.css ? html.replace(BLOQUE, () => p.css) : html)
// Qué pasó con la copia en Drive que hace el servidor. 'sin_configurar' no se menciona.
const AVISO_DRIVE = {
  sin_carpeta: 'No se guardó en Drive: este curso no tiene una carpeta de Drive en Praxia.',
  sin_permiso: 'No se guardó en Drive: allí solo la guardan el dueño del curso, la administración o el diseñador asignado.',
  error: 'No se pudo guardar en Drive. Descárguela y súbala a mano, o genérela de nuevo'
}
function LineaDrive({ drive, recoloreada }) {
  if (!drive || drive.estado === 'sin_configurar') return null
  if (drive.estado === 'guardado') return (
    <div className="msg info" role="status">Guardada en la carpeta de Drive del curso{recoloreada ? ' (con los colores del nivel del curso; para los que eligió use «Descargar HTML»)' : ''}. <a href={drive.url} target="_blank" rel="noopener noreferrer">Abrir en Drive</a></div>
  )
  if (!AVISO_DRIVE[drive.estado]) return null
  return <div className="msg warn" role="status">{AVISO_DRIVE[drive.estado]}{drive.estado === 'error' ? (drive.detalle ? ' (' + drive.detalle + ').' : '.') : ''}</div>
}
const esDoc =(u) => /^https:\/\/docs\.google\.com\/document\/(?:u\/\d+\/)?d\/[A-Za-z0-9_-]{10,}/.test(String(u || '').trim())

export default function GuiaAsignatura() {
  const [cat, setCat] = useState({ cargando: true, items: [], todos: true, error: '' })
  const [elegido, setElegido] = useState('')
  const [syllabus, setSyllabus] = useState('')
  const [urls, setUrls] = useState(['', ''])
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState('')
  const [guia, setGuia] = useState(null) // { curso, avisos, niveles, html }
  const [nivel, setNivel] = useState('') // '' = el nivel del curso, con el que la guía ya viene armada
  const [pendiente, setPendiente] = useBorrador('guia:generando', null) // { curso, desde }: sobrevive a salir mientras genera
  const [hechas, setHechas] = useState(0)
  const enVuelo = useRef(false) // una sola generación a la vez desde esta pantalla
  const refError = useRef(null)
  const [confirmar, dialogo] = useConfirmar()
  useEffect(() => { if (error && refError.current) refError.current.scrollIntoView({ block: 'nearest' }) }, [error])
  const paleta = guia && (guia.niveles || []).find((x) => x.id === nivel)
  const html = guia ? recolor(guia.html, paleta) : ''

  const cargar = () => {
    setCat((c) => ({ ...c, cargando: true, error: '' }))
    api('GET', '/guia/syllabus').then((d) => setCat({ cargando: false, items: d.items, todos: d.todos, error: '' }))
      .catch((e) => setCat({ cargando: false, items: [], todos: true, error: e.message }))
  }
  useEffect(cargar, [])

  const generar = async (cuerpo, nombre) => {
    if (enVuelo.current) return
    enVuelo.current = true
    try {
      if (!(await confirmar({ titulo: '¿Generar la guía?', texto: 'Se generará la guía de «' + nombre + '». Tarda cerca de un minuto y cada generación tiene costo.', textoConfirmar: 'Generar' }))) return
      setOcupado(true); setError(''); setGuia(null)
      setPendiente({ curso: nombre, desde: Date.now() })
      try {
        setGuia(await api('POST', '/guia/generar', cuerpo))
        setPendiente(null); setHechas((n) => n + 1)
      } catch (e) {
        // 502/503/504 sin mensaje propio es el intermediario: el servidor puede seguir generando
        const sigue = [502, 503, 504].includes(e.estado) && !(e.datos && e.datos.error)
        if (!sigue) setError(e.message)
        if (e.estado && !sigue) setPendiente(null) // sin respuesta (corte) puede que sí se haya generado
      } finally { setOcupado(false) }
    } finally { enVuelo.current = false }
  }

  // una guía ya guardada se abre en el mismo visor, sin volver a generarla
  const abrirGuardada = async (x) => {
    setError('')
    try {
      const r = await api('GET', '/resultados/' + x.id)
      const d = (r && r.datos) || {}
      if (!d.html) throw new Error('Esa guía no tiene contenido guardado.')
      setGuia({ ...d, curso: d.curso || r.titulo, avisos: d.avisos || [], niveles: d.niveles || [] }); setNivel('')
      window.scrollTo(0, 0)
    } catch (e) { setError(e.message) }
  }

  const bajar = () => {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([html],{ type: 'text/html' }))
    a.download = 'Guía de la asignatura - ' + guia.curso + '.html'
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000)
  }

  const validas = urls.map((u) => u.trim())
  const listoExt = esDoc(syllabus) && validas.some(Boolean) && validas.filter(Boolean).every(esDoc)

  return (
    <div className="wrapx fade se">
      {error && <div className="msg bad" role="alert" ref={refError}>{error}</div>}
      {pendiente && !ocupado && <div className="msg info" role="status">Se estaba generando la guía de «{pendiente.curso}». Cuando termine, aparecerá en «Guías anteriores».</div>}

      <div className="ma se-hero">
        <header className="ma-hero">
          <div className="ma-hero-tx">
            <h2 className="ma-hero-et"><span>Guía de la asignatura</span></h2>
            <p className="ma-hero-curso ma-hero-suave">{guia ? guia.curso : 'Elija un syllabus'}</p>
            <p className="ma-hero-sub" aria-live="polite">{ocupado ? 'OpenAI está leyendo los documentos (cerca de un minuto)…' : 'Al elegirlo se le pedirá confirmar antes de generar la guía.'}</p>
          </div>
          <div className="ma-hero-ctl">
            <SelectorSyllabus items={cat.items} valor={elegido} onElegir={(k) => { setElegido(k); if (!ocupado) generar({ proyecto: k }, (cat.items.find((x) => x.clave === k) || {}).nombre || 'este curso') }} cargando={cat.cargando} error={cat.error} onReintentar={cargar} todos={cat.todos} deshabilitado={ocupado} />
          </div>
        </header>
      </div>

      {guia && (
        <section className="card se-bloque">
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12, marginBottom: 12 }}>
            <h2 style={{ margin: 0, flex: '1 1 240px' }}>{guia.curso}</h2>
            {(guia.niveles || []).some((x) => x.css) ? (
              <>
                <label htmlFor="ga-nivel" style={{ fontWeight: 600 }}>Colores</label>
                <select id="ga-nivel" value={nivel || guia.nivel} onChange={(e) => setNivel(e.target.value)} style={{ minHeight: 38, padding: '6px 10px', borderRadius: 8 }}>
                  {guia.niveles.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}
                </select>
              </>
            ) : <span>Guía anterior a la línea gráfica: genérela de nuevo para tener los colores del nivel.</span>}
            <button type="button" className="btn" onClick={bajar}>Descargar HTML</button>
          </div>
          <LineaDrive drive={guia.drive} recoloreada={!!paleta && nivel !== guia.nivel} />
          {guia.avisos.length > 0 && <div className="msg warn"><strong>Revise:</strong><ul>{guia.avisos.map((a) => <li key={a}>{a}</li>)}</ul></div>}
          <iframe className="se-html" title={'Vista de la guía de ' + guia.curso} srcDoc={html} sandbox="allow-scripts" style={{ width: '100%', height: '75vh', border: '1px solid #dfe4ec', borderRadius: 8 }} />
        </section>
      )}

      <Anteriores tipo="guia" titulo="Guías anteriores" fallo="No se pudieron cargar las guías anteriores." recargar={hechas} onAbrir={abrirGuardada}
        desde={pendiente && !ocupado ? pendiente.desde : 0} onLlego={() => setPendiente(null)} />

      <details className="card se-bloque">
        <summary><h2>Curso fuera de Praxia</h2></summary>
        <form className="se-form" onSubmit={(e) => { e.preventDefault(); if (listoExt && !ocupado) generar({ syllabus: syllabus.trim(), urls: validas.map((u) => u || '-') }, 'el curso de fuera de Praxia') }} noValidate>
          <div className="se-fila">
            <label htmlFor="ga-syl">Syllabus</label>
            <input id="ga-syl" type="url" inputMode="url" value={syllabus} onChange={(e) => setSyllabus(e.target.value)} placeholder="https://docs.google.com/document/d/…" aria-invalid={!!syllabus.trim() && !esDoc(syllabus)} />
          </div>
          <fieldset>
            <legend>Documentos de las unidades (para la tabla de evaluaciones), en orden</legend>
            {urls.map((u, k) => (
              <div className="se-fila" key={k}>
                <label htmlFor={'ga-u' + k}>Unidad {k + 1}</label>
                <input id={'ga-u' + k} type="url" inputMode="url" value={u} onChange={(e) => setUrls(urls.map((x, j) => (j === k ? e.target.value : x)))} placeholder="https://docs.google.com/document/d/…" aria-invalid={!!u.trim() && !esDoc(u)} />
                {urls.length > 1 && <button type="button" className="btn sec sm" onClick={() => setUrls(urls.filter((_, j) => j !== k))} aria-label={'Quitar la unidad ' + (k + 1)}>Quitar</button>}
              </div>
            ))}
            {urls.length < 10 && <button type="button" className="btn sec sm" onClick={() => setUrls([...urls, ''])}>Agregar unidad</button>}
          </fieldset>
          <small className="se-ayuda">Compártalos como «Cualquier persona con el enlace».</small>
          <button type="submit" className="btn" disabled={!listoExt || ocupado}>{ocupado ? 'Leyendo documentos…' : 'Generar guía'}</button>
        </form>
      </details>
      {dialogo}
    </div>
  )
}
