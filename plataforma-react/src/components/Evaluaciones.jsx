import { useCallback, useEffect, useRef, useState } from 'react'
import { api as apiBase, conPropietario } from '../lib/api.js'

// Paso «Evaluaciones» del curso (entre Guiones y Matrices y H5P). Praxia envía al flujo de n8n «Banco de evaluaciones por unidad» las direcciones del syllabus,
// del documento de la unidad y de sus guiones; n8n crea en la carpeta «Evaluaciones» del curso un Google Doc por banco (Formativa 1, Formativa 2, Sumativa)
// y el informe de producción, y al terminar avisa a Praxia con los enlaces. Aquí solo se lanza y se muestra lo que n8n avisó (el navegador no llama a n8n).
const EVALS = [['F1', 'Formativa 1'], ['F2', 'Formativa 2'], ['S', 'Sumativa']]
const ESTADO = { listo: ['ok', 'Bancos listos'], generando: ['en', 'Generando…'], error: ['pe', 'Con error'], sin: ['pe', 'Sin generar'] }
const hace = (f) => { if (!f) return ''; const m = Math.round((Date.now() - new Date(f).getTime()) / 60000); return m < 1 ? 'hace un momento' : m < 60 ? 'hace ' + m + ' min' : 'hace ' + Math.round(m / 60) + ' h' }

export default function Evaluaciones({ s, propietario, aviso = () => {} }) {
  const api = useCallback((m, r, c) => apiBase(m, conPropietario(r, propietario), c), [propietario])
  const [datos, setDatos] = useState(null)
  const [error, setError] = useState('')
  const [enviando, setEnviando] = useState(null)
  const [elegidas, setElegidas] = useState({}) // unidad → ['F1','F2','S']
  const reloj = useRef(null)
  const docs = s.syllabus.documentos.slice().sort((a, b) => a.unidad - b.unidad)

  const cargar = useCallback(async () => {
    try { setDatos(await api('GET', '/evaluaciones/proyectos/' + encodeURIComponent(s.id))); setError('') } catch (e) { setError(e.message || 'No se pudo cargar') }
  }, [api, s.id])
  useEffect(() => { cargar() }, [cargar])
  // Mientras alguna unidad se genera, se consulta a Praxia (no a n8n) cada 20 s.
  const hayGenerando = !!(datos && datos.unidades.some((u) => u.estado === 'generando'))
  useEffect(() => {
    if (!hayGenerando) return undefined
    reloj.current = setInterval(cargar, 20000)
    return () => clearInterval(reloj.current)
  }, [hayGenerando, cargar])

  const deUnidad = (n) => (datos ? datos.unidades.find((u) => u.unidad === n) : null)
  const guionesDe = (n) => (((s.guionesUnidad || {})[n] || {}).archivos || []).filter((a) => a && a.url)
  const evalsDe = (n) => elegidas[n] || ['F1', 'F2', 'S']
  const alternar = (n, k) => { const a = evalsDe(n); const b = a.includes(k) ? a.filter((x) => x !== k) : [...a, k]; setElegidas({ ...elegidas, [n]: EVALS.map(([x]) => x).filter((x) => b.includes(x)) }) }

  const generar = async (n) => {
    setEnviando(n)
    try {
      await api('POST', '/evaluaciones/proyectos/' + encodeURIComponent(s.id) + '/unidades/' + n, { evaluaciones: evalsDe(n) })
      aviso('Se enviaron los documentos de la Unidad ' + n + ' a n8n. Los bancos aparecerán aquí al terminar (de 10 a 30 minutos).')
      await cargar()
    } catch (e) { aviso(e.message || 'No se pudo enviar') }
    setEnviando(null)
  }

  const listas = datos ? datos.unidades.filter((u) => u.estado === 'listo').length : 0
  return (
    <div>
      <div className="pj">
        <div style={{ flex: 1, minWidth: 260 }}>
          <h2 style={{ margin: 0 }}>Evaluaciones por unidad de «{s.curso}»</h2>
          <p className="help" style={{ margin: '2px 0 0' }}>Envíe el syllabus, el documento de la unidad y sus guiones al flujo de evaluaciones. Se crean los bancos (Formativa 1, Formativa 2 y Sumativa) y el informe de producción en la carpeta «Evaluaciones / Unidad N» de la carpeta de destino del curso.</p>
        </div>
      </div>
      {error && <div className="msg warn" style={{ marginTop: 12 }}>{error}</div>}
      {datos && !datos.configurada && <div className="msg warn" style={{ marginTop: 12 }}>La generación de evaluaciones no está configurada: falta la dirección del flujo en «Conexión n8n».</div>}
      {!s.carpetaUrl && <div className="msg warn" style={{ marginTop: 12 }}>El curso no tiene carpeta de destino en Drive: agréguela en el paso Syllabus para poder generar las evaluaciones.</div>}
      {docs.length > 0 && datos && (
        <div className="ud-resumen" style={{ marginTop: 14 }}>
          <div className="ud-res-tx"><b>Avance de evaluaciones</b><span>{listas} de {docs.length} unidades con bancos</span></div>
          <div className="ud-res-seg" aria-hidden="true">{docs.map((d) => { const u = deUnidad(d.unidad); const k = u ? ESTADO[u.estado][0] : 'pe'; return <i key={d.unidad} className={k + (u && u.estado === 'generando' ? ' gen' : '')} style={k === 'en' ? { '--p': '50%' } : undefined} /> })}</div>
          <ul className="ud-leyenda"><li className="ok">Listas</li><li className="en">Generando</li><li className="pe">Pendiente</li></ul>
        </div>
      )}
      <div className="grid ud-grid" style={{ marginTop: 14 }}>
        {docs.map((d) => {
          const u = deUnidad(d.unidad)
          const [k, txt] = ESTADO[u ? u.estado : 'sin']
          const guiones = guionesDe(d.unidad)
          const generando = u && u.estado === 'generando'
          const bancos = u ? (u.documentos || []).filter((x) => x.tipo === 'banco') : []
          const informe = u ? (u.documentos || []).find((x) => x.tipo === 'informe') : null
          const sinFuentes = !guiones.length && !d.url
          return (
            <div className={'card ud ud-' + k + ' fade'} key={d.unidad}>
              <div className="ud-cab">
                <span className="ud-num" aria-hidden="true">{k === 'ok' ? <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7" /></svg> : d.unidad}</span>
                <div className="ud-tt"><h3>Unidad {d.unidad}</h3><span className="ud-sub">{d.nombre}</span></div>
                <span className={'ud-est ' + k}>{txt}</span>
              </div>
              <div className="ud-cifras">
                <div><b>{guiones.length}</b><span>{guiones.length === 1 ? 'guion con enlace' : 'guiones con enlace'}</span></div>
                <div className="g"><b>{bancos.length}/3</b><span>bancos</span></div>
                <div><b>{u && u.estado === 'listo' ? hace(u.actualizado_en) : generando ? hace(u.pedido_en) : '—'}</b><span>{generando ? 'enviado' : 'actualizado'}</span></div>
              </div>
              {u && u.estado === 'error' && u.error && <div className="msg warn" style={{ margin: '8px 0 0' }}>{u.error}</div>}
              {bancos.length > 0 && (
                <ul style={{ listStyle: 'none', padding: 0, margin: '10px 0 0', display: 'grid', gap: 6 }}>
                  {bancos.map((b) => <li key={b.url}><a href={b.url} target="_blank" rel="noopener noreferrer">{b.nombre}</a></li>)}
                  {informe && <li><a href={informe.url} target="_blank" rel="noopener noreferrer">Informe de producción</a></li>}
                </ul>
              )}
              {!generando && (
                <div className="row" style={{ margin: '10px 0 0', gap: 12, flexWrap: 'wrap' }}>
                  {EVALS.map(([key, nom]) => (
                    <label key={key} className="help" style={{ margin: 0, display: 'inline-flex', gap: 6, alignItems: 'center' }}>
                      <input type="checkbox" checked={evalsDe(d.unidad).includes(key)} onChange={() => alternar(d.unidad, key)} />{nom}
                    </label>
                  ))}
                </div>
              )}
              <div className="ud-acc">
                <button className={'btn ud-main ' + k} disabled={generando || enviando === d.unidad || sinFuentes || !s.carpetaUrl || !s.syllabusUrl || !evalsDe(d.unidad).length || (datos && !datos.configurada)}
                  title={sinFuentes ? 'La unidad no tiene guiones ni documento con enlace.' : ''} onClick={() => generar(d.unidad)}>
                  {generando ? 'Generando en n8n…' : enviando === d.unidad ? 'Enviando…' : u && u.estado === 'listo' ? 'Volver a generar' : 'Generar evaluaciones'}
                </button>
                {u && u.carpeta_url && <a className="btn sec" style={{ textDecoration: 'none' }} href={u.carpeta_url} target="_blank" rel="noopener noreferrer">Ver carpeta</a>}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
