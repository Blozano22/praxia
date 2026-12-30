import { useEffect, useRef, useState } from 'react'
import { api, RUTA_API } from '../lib/api.js'
import { verNombre } from '../lib/nombres.js'
import { cambioDe, fechaHora, textoUso } from './CategoriasPlantillas.jsx'
import { useConfirmar } from './Confirmar.jsx'
import { useFocoDialogo } from '../lib/foco.js'
import { useSinGuardar } from '../lib/sin-guardar.js'

const MAX_ARCHIVOS = 40
const BASE = RUTA_API.replace(/\/api$/, '')
const sinExt = (n) => n.replace(/\.html?$/i, '').toLowerCase()
const resumen = (l) => (l || []).map((p) => p.split(':')[0]).join(', ')

// Miniatura a escala (1280x720) de un HTML no confiable: sin allow-same-origin. Se monta solo al hacerse visible.
function Mini({ etiqueta, html, cargar, nombre, onAmpliar }) {
  const ref = useRef(null)
  const [visible, setVisible] = useState(false)
  const [doc, setDoc] = useState(null)
  const [fallo, setFallo] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el || typeof IntersectionObserver === 'undefined') { setVisible(true); return undefined }
    const o = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) { setVisible(true); o.disconnect() } }, { rootMargin: '120px' })
    o.observe(el)
    return () => o.disconnect()
  }, [])
  useEffect(() => {
    if (!visible || html != null || !cargar) return undefined
    let vivo = true
    cargar().then((t) => { if (vivo) setDoc(t) }).catch(() => { if (vivo) setFallo(true) })
    return () => { vivo = false }
  }, [visible, html, cargar])
  const d = html != null ? html : doc
  return (
    <figure className="rm-fig">
      <figcaption>{etiqueta}</figcaption>
      <button type="button" className="rm-mini" ref={ref} onClick={() => d && onAmpliar({ etiqueta, nombre, html: d })} aria-label={'Ampliar vista ' + etiqueta.toLowerCase() + ' de ' + nombre} disabled={!d}>
        {d && visible ? <iframe title={etiqueta + ' ' + nombre} srcDoc={d} sandbox="allow-scripts" tabIndex={-1} /> : <span className="rm-mini-vacio">{fallo ? 'Sin vista previa' : 'Cargando…'}</span>}
      </button>
    </figure>
  )
}

// Ventana «Reemplazar en masa»: varias variantes de una categoría (y formación) se reemplazan TODAS a la vez o NINGUNA.
// Cada archivo se asocia a su variante por el nombre del archivo (act-e-10-tec-p-v1.html ↔ act-e-10-tec-p-v1); se puede corregir la asociación.
export default function ReemplazoMasivo({ categoria, formacion = '', cats, puedeRevisar = false, aprobadaDe, onRecargar, onCerrar, onHecho }) {
  const variantes = Object.keys(cats.subidas || {}).filter((n) => (cats.asignaciones || {})[n] === categoria).sort() // todas las formaciones: el nombre del archivo decide, no el filtro de pantalla
  const [items, setItems] = useState([]) // { id, archivo, html, variante }
  const [res, setRes] = useState(null) // resultados del servidor por variante
  const [verificado, setVerificado] = useState(false)
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState('')
  const [hecho, setHecho] = useState(false)
  const [porRevisar, setPorRevisar] = useState([]) // las que estaban aprobadas y quedaron por revisar
  const [grande, setGrande] = useState(null)
  const [sobre, setSobre] = useState(false)
  const entrada = useRef(null)
  const ventana = useRef(null)
  useFocoDialogo(ventana)
  const [confirmar, dialogo] = useConfirmar()
  const preguntando = useRef(false)
  // cuándo había cambiado cada variante al abrir esta ventana: el servidor avisa si otra persona la reemplazó después
  const fotos = (c) => Object.fromEntries(Object.entries((c && c.subidas) || {}).map(([n, x]) => [n, x.actualizado]))
  const [vistas, setVistas] = useState(() => fotos(cats))
  const [choque, setChoque] = useState(null) // { por, en, soloVerificar }
  const [mantener, setMantener] = useState(false)
  const porEnviar = items.length > 0 && !hecho
  useSinGuardar(porEnviar, 'Eligió archivos que aún no reemplaza.')

  const actual = (v) => async () => {
    const sub = (cats.subidas || {})[v]
    if (sub && sub.ejemplo) { const d = await api('GET', '/plantillas/subidas/' + encodeURIComponent(v) + '/ejemplo'); if (d && d.html) return d.html; throw new Error('x') }
    const r = await fetch(BASE + '/plantillas-html/' + v + '.html'); if (!r.ok) throw new Error('x')
    return (await r.text()).replace('{{TITULO}}', () => v).replace('/*CONTENIDO*/', () => '{}')
  }
  const cargarArchivos = async (todos) => {
    const fs = todos.slice(0, MAX_ARCHIVOS)
    if (!fs.length) return
    const nuevos = []
    for (const f of fs) nuevos.push({ id: f.name + Math.random(), archivo: f.name, html: await f.text(), variante: variantes.includes(sinExt(f.name)) ? sinExt(f.name) : '' })
    setItems(nuevos); setRes(null); setVerificado(false); setError(''); setChoque(null); setMantener(false)
  }
  const elegir = (e) => { const fs = [...e.target.files]; e.target.value = ''; return cargarArchivos(fs) }
  const soltar = (e) => { e.preventDefault(); setSobre(false); if (!ocupado && !hecho) cargarArchivos([...e.dataTransfer.files].filter((f) => /\.html?$/i.test(f.name))) }
  const cambiar = (id, variante) => { setItems((l) => l.map((i) => (i.id === id ? { ...i, variante } : i))); setRes(null); setVerificado(false) }
  const repetidas = items.filter((i) => i.variante && items.filter((x) => x.variante === i.variante).length > 1).map((i) => i.variante)
  const completo = items.length > 0 && items.every((i) => i.variante) && !repetidas.length

  const aprobadas = aprobadaDe ? items.filter((i) => i.variante && aprobadaDe(i.variante)).length : 0

  const enviar = async (soloVerificar, conVistas = vistas) => {
    setOcupado(true); setError(''); setChoque(null)
    try {
      const r = await api('POST', '/plantillas/subidas/reemplazo-masivo', { archivos: items.map((i) => ({ nombre: i.variante, html: i.html, archivo: i.archivo, ...(conVistas[i.variante] ? { vista: conVistas[i.variante] } : {}) })), soloVerificar, ...(puedeRevisar && mantener && aprobadas ? { mantenerAprobadas: true } : {}) })
      setRes(r.resultados); setVerificado(true)
      if (!soloVerificar) { setPorRevisar(r.porRevisar || []); setHecho(true); onHecho && onHecho(r.resultados.length) }
    } catch (e) {
      setRes(e.datos && e.datos.resultados ? e.datos.resultados : null); setVerificado(false)
      if (e.estado === 409 && e.datos && e.datos.conflicto) setChoque({ ...e.datos, soloVerificar })
      else setError(e.message)
    } finally { setOcupado(false) }
  }
  // «Reemplazar de todos modos»: solo se perdona lo que se mostró. Si alguien cambia algo después, se vuelve a avisar.
  const aceptarChoque = () => {
    const v = { ...vistas }
    for (const c of choque.conflictos || []) v[c.nombre] = c.en
    setVistas(v); enviar(choque.soloVerificar, v)
  }
  // «Ver la nueva»: se vuelve a pedir la lista, así la columna «Actual» muestra lo que hay ahora y hay que verificar otra vez
  const verNuevas = async () => {
    setChoque(null); setRes(null); setOcupado(true)
    try { const c = onRecargar && (await onRecargar()); setVistas((v) => (c ? fotos(c) : v)) } finally { setOcupado(false) }
  }
  const cerrar = async () => {
    if (ocupado || preguntando.current) return
    if (porEnviar) {
      preguntando.current = true
      const si = await confirmar({ titulo: '¿Cerrar sin reemplazar?', texto: items.length === 1 ? 'Se pierde el archivo que eligió.' : 'Se pierden los ' + items.length + ' archivos que eligió.', tono: 'aviso', textoConfirmar: 'Cerrar sin reemplazar', textoCancelar: 'Seguir aquí' })
      preguntando.current = false
      if (!si) return
    }
    onCerrar()
  }
  useEffect(() => {
    const tecla = (e) => { if (e.key !== 'Escape' || preguntando.current) return; if (grande) setGrande(null); else setTimeout(cerrar) } // tras el evento: si no, la pregunta recibiría ese mismo Escape
    window.addEventListener('keydown', tecla, true)
    return () => window.removeEventListener('keydown', tecla, true)
  })
  const de = (v) => (res || []).find((r) => r.nombre === v)

  return (
    <>
    <div className="sv-fondo" onMouseDown={(e) => { if (e.target === e.currentTarget) cerrar() }}>
      <div className="sv-ventana rm-ventana" ref={ventana} role="dialog" aria-modal="true" aria-label="Reemplazar en masa">
        <header className="sv-cab">
          <h2>Reemplazar en masa · {categoria}</h2>
          <button type="button" className="sv-x" aria-label="Cerrar" onClick={cerrar} disabled={ocupado}>×</button>
        </header>
        <div className="sv-cuerpo rm-cuerpo">
          {error && <div className="msg bad" role="alert">{error}</div>}
          {hecho && <div className="msg ok" role="status">{items.length === 1 ? 'Se reemplazó la variante.' : 'Se reemplazaron las ' + items.length + ' variantes.'}</div>}
          {hecho && porRevisar.length > 0 && <div className="msg warn" role="status">{porRevisar.length === 1 ? 'Quedó' : 'Quedaron'} por revisar de nuevo: {porRevisar.map(verNombre).join(', ')}.</div>}
          <p className="help">Se reemplazan <b>todas a la vez o ninguna</b>. Los campos se comparan entre los archivos nuevos y con las variantes de la categoría que no se reemplacen. Cada archivo se asocia a su variante por el nombre del archivo (de cualquier formación) y su formación debe coincidir con la de la variante: un reemplazo nunca la cambia.</p>
          {!hecho && (
            <div className={'rm-zona' + (sobre ? ' sobre' : '')} onDragOver={(e) => { e.preventDefault(); setSobre(true) }} onDragLeave={() => setSobre(false)} onDrop={soltar}>
              <input ref={entrada} type="file" multiple accept=".html,.htm,text/html" onChange={elegir} disabled={ocupado} hidden />
              <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 16V4M7 9l5-5 5 5M4 20h16" /></svg>
              <span>Arrastre aquí los archivos .html o</span>
              <button type="button" className="btn sec" onClick={() => entrada.current && entrada.current.click()} disabled={ocupado}>Elegir archivos .html</button>
              <small>{items.length ? items.length + (items.length === 1 ? ' archivo elegido' : ' archivos elegidos') : 'Ningún archivo elegido'} · máximo {MAX_ARCHIVOS}</small>
            </div>
          )}
          {items.length > 0 && (
            <ul className="rm-lista">
              {items.map((i) => {
                const r = i.variante ? de(i.variante) : null
                const rep = i.variante && repetidas.includes(i.variante)
                return (
                  <li key={i.id} className={'rm-item' + (r ? (r.ok ? ' ok' : ' mal') : '') + (!i.variante ? ' sin' : '')}>
                    <div className="rm-info">
                      <b className="rm-arch">{i.archivo}</b>
                      <label className="rm-sel">
                        <span>Variante</span>
                        <select value={i.variante} disabled={ocupado || hecho} onChange={(e) => cambiar(i.id, e.target.value)} aria-label={'Variante de ' + i.archivo}>
                          <option value="">Sin variante con ese nombre</option>
                          {variantes.map((v) => <option key={v} value={v}>{verNombre(v)}</option>)}
                        </select>
                      </label>
                      {!i.variante && <span className="rm-chip mal">Sin variante con ese nombre</span>}
                      {rep && <span className="rm-chip mal">Variante repetida</span>}
                      {r && (r.ok
                        ? <span className="rm-chip ok">Correcto</span>
                        : <span className="rm-chip mal">{r.error || 'No cumple'}{r.faltan && r.faltan.length ? ' · faltan: ' + resumen(r.faltan) : ''}{r.sobran && r.sobran.length ? ' · sobran: ' + resumen(r.sobran) : ''}{r.referencia ? ' (contra ' + r.referencia + ')' : ''}</span>)}
                      {!hecho && r && r.ok && r.uso && r.uso.cursos + r.uso.recursos > 0 && <p className="rm-uso">{textoUso(r.uso)}</p>}
                      {!hecho && r && r.ok && (r.avisos || []).map((a) => <p key={a} className="rm-uso aviso">{a}</p>)}
                    </div>
                    <div className="rm-minis">
                      {i.variante
                        ? <Mini key={i.variante + (vistas[i.variante] || '')} etiqueta="Actual" nombre={i.variante} cargar={actual(i.variante)} onAmpliar={setGrande} />
                        : <figure className="rm-fig"><figcaption>Actual</figcaption><div className="rm-mini"><span className="rm-mini-vacio">Sin variante</span></div></figure>}
                      <span className="rm-flecha" aria-hidden="true">→</span>
                      <Mini etiqueta="Nueva" nombre={i.archivo} html={i.html} onAmpliar={setGrande} />
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
        {!hecho && (aprobadas > 0 || choque) && (
          <div className="rm-avisos">
            {aprobadas > 0 && !mantener && <div className="msg warn">{aprobadas === 1 ? 'Una de las variantes está aprobada: al reemplazarla quedará por revisar de nuevo.' : aprobadas + ' de las variantes están aprobadas: al reemplazarlas quedarán por revisar de nuevo.'}</div>}
            {aprobadas > 0 && puedeRevisar && <label className="pg-mantener"><input type="checkbox" checked={mantener} disabled={ocupado} onChange={(e) => setMantener(e.target.checked)} /> Ya revisé estos archivos: dejar aprobadas</label>}
            {choque && (
              <div className="msg warn" role="alert">
                <p>{choque.conflictos ? 'No se reemplazó ninguna variante. Cambiaron mientras usted preparaba el reemplazo: ' + choque.conflictos.map((c) => verNombre(c.nombre) + ' (' + (c.por || 'otra persona') + ', ' + fechaHora(c.en) + ')').join('; ') + '.' : cambioDe(choque) + ' mientras usted preparaba el reemplazo.'}</p>
                <div className="pg-choque">
                  <button type="button" className="btn sec sm" disabled={ocupado} onClick={verNuevas}>Ver la nueva</button>
                  <button type="button" className="btn danger sm" disabled={ocupado} onClick={aceptarChoque}>Reemplazar de todos modos</button>
                </div>
              </div>
            )}
          </div>
        )}
        <footer className="sv-pie">
          <button type="button" className="btn sec" onClick={cerrar} disabled={ocupado}>{hecho ? 'Cerrar' : 'Cancelar'}</button>
          {!hecho && <button type="button" className="btn sec" disabled={ocupado || !completo} onClick={() => enviar(true)}>{ocupado ? 'Verificando…' : 'Verificar'}</button>}
          {!hecho && <button type="button" className="btn" disabled={ocupado || !completo || !verificado} onClick={() => enviar(false)}>Reemplazar todas</button>}
        </footer>
      </div>
      {grande && (
        <div className="rm-grande" role="dialog" aria-modal="true" aria-label="Vista ampliada" onMouseDown={(e) => { if (e.target === e.currentTarget) setGrande(null) }}>
          <div className="rm-grande-c">
            <header><b>{grande.etiqueta} · {grande.nombre}</b><button type="button" className="sv-x" aria-label="Cerrar vista ampliada" onClick={() => setGrande(null)}>×</button></header>
            <div className="rm-grande-m"><iframe title="Vista ampliada" srcDoc={grande.html} sandbox="allow-scripts" /></div>
          </div>
        </div>
      )}
    </div>
    {dialogo}
    </>
  )
}
