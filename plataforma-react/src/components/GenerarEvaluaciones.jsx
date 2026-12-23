import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../lib/api.js'
import Titulo from './Titulo.jsx'
import './evaluaciones.css'
import { useBorrador } from '../lib/borrador.js'
import { useConfirmar } from './Confirmar.jsx'
import EvaluacionesCarpeta from './EvaluacionesCarpeta.jsx'

// «Generar evaluaciones»: para la unidad de un curso que no es propio en Praxia (por ejemplo, la de un compañero). Se dan el syllabus y la carpeta
// de Drive con los guiones de la unidad; el servidor lo envía al flujo de n8n «Banco de evaluaciones por unidad», que crea los bancos (Formativa 1,
// Formativa 2, Sumativa) y el informe en «Evaluaciones - <carpeta del guion> - <syllabus> / Unidad N», y al terminar avisa a Praxia con los enlaces.
// El navegador nunca llama a n8n; esta pantalla solo pregunta a Praxia cómo van los pedidos (cada 20 s mientras alguno se genera).
// Diseño: el mismo de las tarjetas de unidades y guiones (card ud, ud-cab, ud-est, ud-resumen): una tarjeta por fuente con su estado.

const esDoc = (u) => /^https:\/\/docs\.google\.com\/document\/d\/[A-Za-z0-9_-]{20,}/.test(u)
const esCarpeta = (u) => /^https:\/\/drive\.google\.com\/drive\/(?:u\/\d+\/)?folders\/[A-Za-z0-9_-]{10,}/.test(u)
const EVALS = [['F1', 'Formativa 1'], ['F2', 'Formativa 2'], ['S', 'Sumativa']]
const ESTADO = { listo: ['ok', 'Bancos listos'], generando: ['en', 'Generando…'], error: ['pe', 'Con error'] }
const hace = (f) => { if (!f) return ''; const m = Math.round((Date.now() - new Date(f).getTime()) / 60000); return m < 1 ? 'hace un momento' : m < 60 ? 'hace ' + m + ' min' : m < 1440 ? 'hace ' + Math.round(m / 60) + ' h' : new Date(f).toLocaleDateString('es-CO') }
const VACIO = { curso: '', unidad: '1', syllabus: '', guiones: '', estructura: '', salida: '' }

const ICONO = {
  doc: 'M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8l-5-5zM14 3v5h5M9 13h6M9 17h6',
  carpeta: 'M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V7z',
  destino: 'M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V7zM12 10v6M9 13h6'
}
const Icono = ({ d }) => <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
const Listo = () => <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7" /></svg>

// Las fuentes del pedido: una tarjeta por cada una (como los documentos de unidad y los guiones).
const FUENTES = [
  { k: 'syllabus', titulo: 'Syllabus', tipo: 'doc', valida: esDoc, obligatoria: true, sub: 'Google Doc del syllabus del curso', ph: 'https://docs.google.com/document/d/…', mal: 'Debe ser el enlace de un Google Doc (docs.google.com/document/d/…).' },
  { k: 'guiones', titulo: 'Carpeta de los guiones', tipo: 'carpeta', valida: esCarpeta, obligatoria: true, sub: 'Carpeta de Drive con los guiones de la unidad', ph: 'https://drive.google.com/drive/folders/…', mal: 'Debe ser el enlace de una carpeta de Drive (drive.google.com/drive/folders/…).', ayuda: 'Compartida como Editor con la cuenta de automatización.' },
  { k: 'estructura', titulo: 'Documento de la unidad', tipo: 'doc', valida: esDoc, obligatoria: false, sub: 'Opcional · ayuda a ubicar los temas', ph: 'https://docs.google.com/document/d/…', mal: 'Debe ser el enlace de un Google Doc.' },
  { k: 'salida', titulo: 'Carpeta de destino', tipo: 'destino', valida: esCarpeta, obligatoria: false, sub: 'Opcional · si no, junto a la carpeta de los guiones', ph: 'https://drive.google.com/drive/folders/…', mal: 'Debe ser el enlace de una carpeta de Drive.' }
]

export default function GenerarEvaluaciones() {
  const [f, setF] = useState(VACIO)
  const [evals, setEvals] = useState(['F1', 'F2', 'S'])
  const [tocado, setTocado] = useState(false)
  const [enviando, setEnviando] = useState(false)
  const [errorEnvio, setErrorEnvio] = useState('')
  const [hecho, setHecho] = useState('')
  const [datos, setDatos] = useState(null) // { configurada, pedidos }
  const [errorCarga, setErrorCarga] = useState('')
  const [modo, setModo] = useState('carpeta') // 'carpeta' (solo la carpeta del curso) | 'enlaces' (cada enlace a mano)
  const [enviado, setEnviado] = useBorrador('evaluaciones:enviado-enlaces', '') // lo último enviado: repetirlo pide confirmación
  const ocupado = useRef(false)
  const [confirmar, dialogo] = useConfirmar()
  const vivo = useRef(true)
  useEffect(() => { vivo.current = true; return () => { vivo.current = false } }, [])

  const cargar = useCallback(async () => {
    try { const d = await api('GET', '/evaluaciones/pedidos'); if (vivo.current) { setDatos(d); setErrorCarga('') } } catch (e) { if (vivo.current) setErrorCarga(e.message || 'No se pudo cargar') }
  }, [])
  useEffect(() => { cargar() }, [cargar])
  const hayGenerando = !!(datos && datos.pedidos.some((p) => p.estado === 'generando'))
  useEffect(() => {
    if (!hayGenerando) return undefined
    const t = setInterval(cargar, 20000)
    return () => clearInterval(t)
  }, [hayGenerando, cargar])

  const v = (k) => f[k].trim()
  const unidad = Number(v('unidad'))
  // estado de cada fuente: 'ok' (enlace válido), 'en' (hay texto pero no es un enlace válido), 'pe' (vacía)
  const estadoDe = (x) => (!v(x.k) ? 'pe' : x.valida(v(x.k)) ? 'ok' : 'en')
  const err = {
    curso: v('curso').length < 2 ? 'Escriba el nombre del curso.' : '',
    unidad: !Number.isInteger(unidad) || unidad < 1 || unidad > 200 ? 'Indique el número de la unidad.' : '',
    evals: !evals.length ? 'Elija al menos una evaluación.' : ''
  }
  FUENTES.forEach((x) => { const e = estadoDe(x); err[x.k] = e === 'en' ? x.mal : e === 'pe' && x.obligatoria ? 'Pegue el enlace.' : '' })
  const hayError = Object.values(err).some(Boolean)
  const obligatorias = [{ ok: !err.curso && !err.unidad }, ...FUENTES.filter((x) => x.obligatoria).map((x) => ({ ok: estadoDe(x) === 'ok' }))]
  const listas = obligatorias.filter((x) => x.ok).length
  const cambiar = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const alternar = (k) => setEvals(EVALS.map(([x]) => x).filter((x) => (x === k ? !evals.includes(k) : evals.includes(x))))

  const pedido = () => ({ curso: v('curso'), unidad, syllabus_url: v('syllabus'), guiones_url: v('guiones'), estructura_url: v('estructura'), salida_url: v('salida'), evaluaciones: evals })
  const yaEnviado = enviado === JSON.stringify(pedido())

  const generar = async (e) => {
    e.preventDefault()
    setTocado(true); setErrorEnvio(''); setHecho('')
    if (hayError || ocupado.current) return
    ocupado.current = true
    const cuerpo = pedido()
    if (!yaEnviado || await confirmar({ titulo: '¿Enviar otra vez?', texto: 'La Unidad ' + unidad + ' de «' + cuerpo.curso + '» ya se envió. Se generarán los bancos de nuevo.', tono: 'aviso', textoConfirmar: 'Enviar otra vez' })) {
      setEnviando(true)
      setEnviado(JSON.stringify(cuerpo)) // desde el clic: también si sale de la pantalla antes de la respuesta
      try {
        await api('POST', '/evaluaciones/pedidos', cuerpo)
        setHecho('Se envió la Unidad ' + unidad + ' de «' + cuerpo.curso + '». Los bancos aparecerán abajo al terminar (de 10 a 30 minutos).')
        setTocado(false)
      } catch (er) { setEnviado(''); setErrorEnvio(er.message || 'No se pudo enviar.') }
      await cargar() // también tras un error: el pedido queda en la lista con su motivo
      setEnviando(false)
    }
    ocupado.current = false
  }

  const cursoOk = !err.curso && !err.unidad
  return (
    <div className="wrapx fade ge">
      <Titulo icono="revision">
        <h1>Generar evaluaciones</h1>
        <p className="lead">Cree los bancos de evaluación de una unidad que no está en sus cursos de Praxia, por ejemplo la de un compañero, a partir de su syllabus y sus guiones.</p>
      </Titulo>

      {datos && !datos.configurada && <div className="msg warn" role="status">La generación de evaluaciones todavía no está activa: avise a la administración de la plataforma (se conecta en «Conexión n8n»).</div>}
      {errorCarga && <div className="msg warn" role="status">{errorCarga}</div>}

      <div className="ge-modos" role="tablist" aria-label="Cómo indicar los documentos">
        <button type="button" role="tab" aria-selected={modo === 'carpeta'} className={modo === 'carpeta' ? 'on' : ''} onClick={() => setModo('carpeta')}><b>Desde la carpeta del curso</b><span>Pegue la carpeta y elija los guiones</span></button>
        <button type="button" role="tab" aria-selected={modo === 'enlaces'} className={modo === 'enlaces' ? 'on' : ''} onClick={() => setModo('enlaces')}><b>Pegar los enlaces</b><span>Syllabus, carpeta de guiones y destino, uno a uno</span></button>
      </div>

      {modo === 'carpeta' && <EvaluacionesCarpeta deshabilitado={!!(datos && !datos.configurada)} onEnviado={cargar} />}

      {modo === 'enlaces' && <form onSubmit={generar} noValidate>
        <div className="ud-resumen">
          <div className="ud-res-tx"><b>Fuentes de la unidad</b><span>{listas} de {obligatorias.length} datos obligatorios listos</span></div>
          <div className="ud-res-seg" aria-hidden="true">{obligatorias.map((x, i) => <i key={i} className={x.ok ? 'ok' : ''} />)}</div>
          <ul className="ud-leyenda"><li className="ok">Listo</li><li className="en">Revisar</li><li className="pe">Pendiente</li></ul>
        </div>

        <div className="grid ud-grid ge-grid" style={{ marginTop: 14 }}>
          {/* curso y unidad */}
          <div className={'card ud ud-' + (cursoOk ? 'ok' : (v('curso') ? 'en' : 'pe')) + ' fade'}>
            <div className="ud-cab">
              <span className="ud-num" aria-hidden="true">{cursoOk ? <Listo /> : (Number.isInteger(unidad) && unidad > 0 ? unidad : '?')}</span>
              <div className="ud-tt"><h3>Curso y unidad</h3><span className="ud-sub">De qué unidad son las evaluaciones</span></div>
              <span className={'ud-est ' + (cursoOk ? 'ok' : 'pe')}>{cursoOk ? 'Listo' : 'Pendiente'}</span>
            </div>
            <div className="ge-fila">
              <label className="ge-campo" style={{ flex: 1 }}><span>Nombre del curso</span>
                <input value={f.curso} onChange={cambiar('curso')} placeholder="Derecho Penal" autoComplete="off" aria-invalid={tocado && !!err.curso} />
              </label>
              <label className="ge-campo" style={{ width: 96 }}><span>Unidad</span>
                <input type="number" min={1} max={200} inputMode="numeric" value={f.unidad} onChange={cambiar('unidad')} aria-invalid={tocado && !!err.unidad} />
              </label>
            </div>
            {tocado && (err.curso || err.unidad) && <small className="ge-err">{err.curso || err.unidad}</small>}
          </div>

          {FUENTES.map((x) => {
            const e = estadoDe(x)
            return (
              <div className={'card ud ud-' + e + ' fade'} key={x.k}>
                <div className="ud-cab">
                  <span className="ud-num" aria-hidden="true">{e === 'ok' ? <Listo /> : <Icono d={ICONO[x.tipo]} />}</span>
                  <div className="ud-tt"><h3>{x.titulo}</h3><span className="ud-sub" title={x.sub}>{x.sub}</span></div>
                  <span className={'ud-est ' + e}>{e === 'ok' ? 'Enlace listo' : e === 'en' ? 'Revisar' : x.obligatoria ? 'Pendiente' : 'Opcional'}</span>
                </div>
                <label className="ge-campo"><span>Enlace</span>
                  <input type="url" value={f[x.k]} onChange={cambiar(x.k)} placeholder={x.ph} autoComplete="off" aria-label={'Enlace: ' + x.titulo} aria-invalid={(tocado || e === 'en') && !!err[x.k]} />
                </label>
                {(tocado || e === 'en') && err[x.k] ? <small className="ge-err">{err[x.k]}</small> : x.ayuda ? <small className="ge-ayuda">{x.ayuda}</small> : null}
                {e === 'ok' && (
                  <div className="ud-acc">
                    <a className="btn sec" style={{ textDecoration: 'none' }} href={v(x.k)} target="_blank" rel="noopener noreferrer">{x.tipo === 'doc' ? 'Ver documento' : 'Ver carpeta'}</a>
                  </div>
                )}
              </div>
            )
          })}
        </div>

        <div className="ud-resumen ge-enviar">
          <div className="ud-res-tx"><b>Evaluaciones a generar</b><span>Se crean en «Evaluaciones - carpeta del guion - syllabus / Unidad {Number.isInteger(unidad) && unidad > 0 ? unidad : 'N'}»</span></div>
          <div className="ge-chips" role="group" aria-label="Evaluaciones a generar">
            {EVALS.map(([k, nom]) => (
              <label key={k} className={'ge-chip' + (evals.includes(k) ? ' on' : '')}>
                <input type="checkbox" checked={evals.includes(k)} onChange={() => alternar(k)} />{nom}
              </label>
            ))}
          </div>
          <button type="submit" className="btn ge-btn" disabled={enviando || (datos && !datos.configurada)}>
            {enviando ? 'Enviando…' : yaEnviado ? 'Enviado' : 'Generar evaluaciones'}
            {!enviando && !yaEnviado && <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>}
          </button>
        </div>
        {tocado && err.evals && <div className="msg warn" role="alert">{err.evals}</div>}
        {tocado && hayError && !err.evals && <div className="msg warn" role="alert">Complete las tarjetas marcadas antes de generar.</div>}
        {errorEnvio && <div className="msg bad" role="alert">{errorEnvio}</div>}
        {hecho && <div className="msg ok" role="status">{hecho}</div>}
      </form>}

      <section style={{ marginTop: 26 }} aria-live="polite">
        <h2 style={{ margin: '0 0 10px' }}>Mis pedidos</h2>
        {datos && !datos.pedidos.length && <p className="help">Todavía no ha pedido evaluaciones desde esta pantalla.</p>}
        <div className="grid ud-grid ge-grid">
          {datos && datos.pedidos.map((p) => {
            const [k, txt] = ESTADO[p.estado] || ESTADO.error
            const bancos = (p.documentos || []).filter((x) => x.tipo === 'banco')
            const informe = (p.documentos || []).find((x) => x.tipo === 'informe')
            return (
              <div className={'card ud ud-' + k} key={p.trabajo_id}>
                <div className="ud-cab">
                  <span className="ud-num" aria-hidden="true">{k === 'ok' ? <Listo /> : p.unidad}</span>
                  <div className="ud-tt"><h3>{p.curso}</h3><span className="ud-sub">Unidad {p.unidad} · {p.evaluaciones.map((e) => (EVALS.find(([x]) => x === e) || [e, e])[1]).join(', ')}</span></div>
                  <span className={'ud-est ' + k}>{txt}</span>
                </div>
                <div className="ud-cifras">
                  <div className="g"><b>{bancos.length}/{p.evaluaciones.length}</b><span>bancos</span></div>
                  <div><b>{informe ? 1 : 0}</b><span>informe</span></div>
                  <div><b>{p.estado === 'generando' ? hace(p.pedido_en) : hace(p.actualizado_en)}</b><span>{p.estado === 'generando' ? 'enviado' : 'actualizado'}</span></div>
                </div>
                {p.estado === 'error' && p.error && <div className="msg warn" style={{ margin: 0 }}>{p.error}</div>}
                {bancos.length > 0 && (
                  <ul className="ge-docs">
                    {bancos.map((b) => <li key={b.url}><a href={b.url} target="_blank" rel="noopener noreferrer">{b.nombre}</a></li>)}
                    {informe && <li><a href={informe.url} target="_blank" rel="noopener noreferrer">Informe de producción</a></li>}
                  </ul>
                )}
                <div className="ud-acc">
                  {p.carpeta_url && <a className="btn ud-main ok" style={{ textDecoration: 'none' }} href={p.carpeta_url} target="_blank" rel="noopener noreferrer">Ver carpeta</a>}
                  <a className="btn sec" style={{ textDecoration: 'none' }} href={p.guiones_url} target="_blank" rel="noopener noreferrer">Carpeta de los guiones</a>
                </div>
              </div>
            )
          })}
        </div>
      </section>
      {dialogo}
    </div>
  )
}
