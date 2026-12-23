import { useRef, useState } from 'react'
import { api } from '../lib/api.js'
import { useBorrador } from '../lib/borrador.js'
import { useConfirmar } from './Confirmar.jsx'

// «Generar evaluaciones» · modo «carpeta del curso»: se pega solo la carpeta del curso; Praxia (con el flujo de n8n «Explorar carpeta de curso»)
// muestra el syllabus y las carpetas de guiones; el docente elige la carpeta y los guiones a evaluar, y se envía con esos enlaces.
// Mismo diseño que las tarjetas de unidades y guiones (card ud, ud-cab, ud-est, ud-resumen).

const esCarpeta = (u) => /^https:\/\/drive\.google\.com\/drive\/(?:u\/\d+\/)?folders\/[A-Za-z0-9_-]{10,}/.test(u)
const EVALS = [['F1', 'Formativa 1'], ['F2', 'Formativa 2'], ['S', 'Sumativa']]
const Listo = () => <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7" /></svg>
const Icono = ({ d }) => <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
const CARPETA = 'M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V7z'
const DOC = 'M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8l-5-5zM14 3v5h5M9 13h6M9 17h6'
const Flecha = () => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>

export default function EvaluacionesCarpeta({ deshabilitado, onEnviado }) {
  const [url, setUrl] = useState('')
  const [buscando, setBuscando] = useState(false)
  const [errorBusca, setErrorBusca] = useState('')
  const [res, setRes] = useState(null) // { carpeta, syllabus, unidades, carpetas, fuente }
  const [sylId, setSylId] = useState('')
  const [selId, setSelId] = useState('') // carpeta de guiones elegida
  const [docsSel, setDocsSel] = useState([]) // ids de los guiones elegidos
  const [curso, setCurso] = useState('')
  const [unidad, setUnidad] = useState('')
  const [evals, setEvals] = useState(['F1', 'F2', 'S'])
  const [enviando, setEnviando] = useState(false)
  const [errorEnvio, setErrorEnvio] = useState('')
  const [hecho, setHecho] = useState('')
  const [enviado, setEnviado] = useBorrador('evaluaciones:enviado', '') // lo último enviado: repetirlo pide confirmación
  const ocupado = useRef(false)
  const [confirmar, dialogo] = useConfirmar()

  const buscar = async (e) => {
    e.preventDefault()
    setErrorBusca(''); setHecho(''); setErrorEnvio('')
    if (!esCarpeta(url.trim())) { setErrorBusca('Pegue el enlace de la carpeta del curso (drive.google.com/drive/folders/…).'); return }
    setBuscando(true)
    try {
      const d = await api('POST', '/evaluaciones/explorar', { carpeta_url: url.trim() })
      setRes(d)
      setSylId(d.syllabus.length === 1 ? d.syllabus[0].id : '')
      setCurso(d.carpeta.nombre || '')
      const unica = d.carpetas.length === 1 ? d.carpetas[0] : null
      elegir(unica)
    } catch (er) { setRes(null); setErrorBusca(er.message || 'No se pudo leer la carpeta.') }
    setBuscando(false)
  }
  const elegir = (c) => {
    setSelId(c ? c.id : '')
    setDocsSel(c ? c.documentos.map((d) => d.id) : [])
    if (c && c.unidad) setUnidad(String(c.unidad))
  }
  const sel = res ? res.carpetas.find((c) => c.id === selId) : null
  const syl = res ? res.syllabus.find((s) => s.id === sylId) : null
  const n = Number(unidad)
  const unidadOk = Number.isInteger(n) && n >= 1 && n <= 200
  const docUnidad = res && unidadOk ? res.unidades[n] : null
  const faltan = [!syl && 'el syllabus', !sel && 'la carpeta de guiones', sel && !docsSel.length && 'al menos un guion', curso.trim().length < 2 && 'el nombre del curso', !unidadOk && 'la unidad', !evals.length && 'una evaluación'].filter(Boolean)
  const alternarDoc = (id) => setDocsSel(docsSel.includes(id) ? docsSel.filter((x) => x !== id) : [...docsSel, id])
  const alternarEval = (k) => setEvals(EVALS.map(([x]) => x).filter((x) => (x === k ? !evals.includes(k) : evals.includes(x))))

  const pedido = () => ({ curso: curso.trim(), unidad: n, syllabus_url: syl.url, guiones_url: sel.url, estructura_url: docUnidad ? docUnidad.url : '', salida_url: '', evaluaciones: evals, guiones: sel.documentos.filter((d) => docsSel.includes(d.id)).map((d) => ({ url: d.url, nombre: d.nombre, tema: d.tema })) })
  const yaEnviado = !faltan.length && enviado === JSON.stringify(pedido())

  const generar = async () => {
    setErrorEnvio(''); setHecho('')
    if (faltan.length || ocupado.current) return
    ocupado.current = true
    const cuerpo = pedido()
    if (!yaEnviado || await confirmar({ titulo: '¿Enviar otra vez?', texto: 'La Unidad ' + n + ' de «' + cuerpo.curso + '» ya se envió. Se generarán los bancos de nuevo.', tono: 'aviso', textoConfirmar: 'Enviar otra vez' })) {
      setEnviando(true)
      setEnviado(JSON.stringify(cuerpo)) // desde el clic: también si sale de la pantalla antes de la respuesta
      try {
        await api('POST', '/evaluaciones/pedidos', cuerpo)
        setHecho('Se envió la Unidad ' + n + ' de «' + cuerpo.curso + '» con ' + cuerpo.guiones.length + (cuerpo.guiones.length === 1 ? ' guion' : ' guiones') + '. Los bancos aparecerán abajo al terminar (de 10 a 30 minutos).')
      } catch (er) { setEnviado(''); setErrorEnvio(er.message || 'No se pudo enviar.') }
      await onEnviado()
      setEnviando(false)
    }
    ocupado.current = false
  }

  return (
    <div>
      <form className="ud-resumen ge-buscar" onSubmit={buscar} noValidate>
        <div className="ud-res-tx"><b>Carpeta del curso</b><span>La que tiene el syllabus y las carpetas «Guiones U#»</span></div>
        <label className="ge-campo ge-buscar-in"><span className="sr-only">Enlace de la carpeta del curso</span>
          <input type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://drive.google.com/drive/folders/…" autoComplete="off" aria-invalid={!!errorBusca} />
        </label>
        <button type="submit" className="btn ge-btn" disabled={buscando}>{buscando ? 'Buscando…' : 'Buscar en la carpeta'}{!buscando && <Flecha />}</button>
      </form>
      {buscando && <p className="help" role="status" style={{ margin: '8px 0 0' }}>Leyendo la carpeta y sus subcarpetas… puede tardar unos segundos.</p>}
      {errorBusca && <div className="msg warn" role="alert" style={{ marginTop: 10 }}>{errorBusca}</div>}

      {res && (
        <>
          {res.fuente === 'publica' && <div className="msg info" style={{ marginTop: 12 }}>Se leyó la carpeta como pública (la lectura con la cuenta de automatización no respondió). Para generar, la carpeta debe estar compartida como Editor con la cuenta de automatización.</div>}

          <h3 className="ge-sec">Syllabus</h3>
          {!res.syllabus.length && <div className="msg warn">No se encontró un documento con «Syllabus» en el nombre en la carpeta «{res.carpeta.nombre || 'del curso'}». Use el modo «Pegar los enlaces».</div>}
          <div className="grid ud-grid ge-grid">
            {res.syllabus.map((s) => {
              const on = s.id === sylId
              return (
                <button type="button" className={'card ud ge-opcion ud-' + (on ? 'ok' : 'pe')} key={s.id} onClick={() => setSylId(s.id)} aria-pressed={on}>
                  <div className="ud-cab">
                    <span className="ud-num" aria-hidden="true">{on ? <Listo /> : <Icono d={DOC} />}</span>
                    <div className="ud-tt"><h3>{s.nombre}</h3><span className="ud-sub">Google Doc del syllabus</span></div>
                    <span className={'ud-est ' + (on ? 'ok' : 'pe')}>{on ? 'Elegido' : 'Elegir'}</span>
                  </div>
                </button>
              )
            })}
          </div>

          <h3 className="ge-sec">Carpetas de guiones</h3>
          {!res.carpetas.length && <div className="msg warn">No hay subcarpetas con Google Docs en esta carpeta. Revise que sea la carpeta del curso o use el modo «Pegar los enlaces».</div>}
          <div className="grid ud-grid ge-grid">
            {res.carpetas.map((c) => {
              const on = c.id === selId
              const k = on ? 'ok' : 'pe'
              return (
                <div className={'card ud ud-' + k} key={c.id}>
                  <div className="ud-cab">
                    <span className="ud-num" aria-hidden="true">{on ? <Listo /> : c.unidad || <Icono d={CARPETA} />}</span>
                    <div className="ud-tt"><h3>{c.nombre}</h3><span className="ud-sub">{c.unidad ? 'Unidad ' + c.unidad + ' · ' : ''}{c.documentos.length} {c.documentos.length === 1 ? 'guion' : 'guiones'}{c.otros ? ' · ' + c.otros + ' en Word (no se usan)' : ''}</span></div>
                    <span className={'ud-est ' + k}>{on ? 'Elegida' : 'Disponible'}</span>
                  </div>
                  {on && (
                    <fieldset className="ge-docs-sel">
                      <legend>¿De qué guiones genera las evaluaciones?</legend>
                      {c.documentos.map((d) => (
                        <label key={d.id} className={'ge-doc' + (docsSel.includes(d.id) ? ' on' : '')}>
                          <input type="checkbox" checked={docsSel.includes(d.id)} onChange={() => alternarDoc(d.id)} />
                          <span><b>Tema {d.tema}</b> · {d.nombre}</span>
                          <a href={d.url} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()} aria-label={'Abrir ' + d.nombre}>Abrir</a>
                        </label>
                      ))}
                      <div className="row" style={{ gap: 12 }}>
                        <button type="button" className="btn sec sm" onClick={() => setDocsSel(c.documentos.map((d) => d.id))}>Todos</button>
                        <button type="button" className="btn sec sm" onClick={() => setDocsSel([])}>Ninguno</button>
                      </div>
                    </fieldset>
                  )}
                  <div className="ud-acc">
                    {!on && <button type="button" className="btn ud-main pe" onClick={() => elegir(c)}>Elegir esta carpeta<Flecha /></button>}
                    <a className="btn sec" style={{ textDecoration: 'none' }} href={c.url} target="_blank" rel="noopener noreferrer">Ver carpeta</a>
                  </div>
                </div>
              )
            })}
          </div>

          <div className="ud-resumen ge-enviar">
            <div className="ge-fila" style={{ flex: '1 1 340px' }}>
              <label className="ge-campo" style={{ flex: 1 }}><span>Nombre del curso</span><input value={curso} onChange={(e) => setCurso(e.target.value)} autoComplete="off" /></label>
              <label className="ge-campo" style={{ width: 96 }}><span>Unidad</span><input type="number" min={1} max={200} inputMode="numeric" value={unidad} onChange={(e) => setUnidad(e.target.value)} /></label>
            </div>
            <div className="ge-chips" role="group" aria-label="Evaluaciones a generar">
              {EVALS.map(([k, nom]) => (
                <label key={k} className={'ge-chip' + (evals.includes(k) ? ' on' : '')}><input type="checkbox" checked={evals.includes(k)} onChange={() => alternarEval(k)} />{nom}</label>
              ))}
            </div>
            <button type="button" className="btn ge-btn" onClick={generar} disabled={enviando || deshabilitado || faltan.length > 0}>{enviando ? 'Enviando…' : yaEnviado ? 'Enviado' : 'Generar evaluaciones'}{!enviando && !yaEnviado && <Flecha />}</button>
          </div>
          <p className="help" style={{ margin: '8px 2px 0' }}>
            {faltan.length ? 'Falta elegir: ' + faltan.join(', ') + '.' : 'Se creará «Evaluaciones - ' + (sel ? sel.nombre : '') + ' - ' + (syl ? syl.nombre : '') + ' / Unidad ' + n + '» junto a la carpeta de guiones' + (docUnidad ? ', usando también «' + docUnidad.nombre + '».' : '.')}
          </p>
          {errorEnvio && <div className="msg bad" role="alert">{errorEnvio}</div>}
          {hecho && <div className="msg ok" role="status">{hecho}</div>}
        </>
      )}
      {dialogo}
    </div>
  )
}
