import { useCallback, useEffect, useRef, useState } from 'react'
import { mensajeDelCurso } from '../lib/agrupacion.js'
import { api as apiBase, conPropietario } from '../lib/api.js'
import EnlaceDoc from './EnlaceDoc.jsx'
import { useConfirmar } from './Confirmar.jsx'

// Paso «Evaluaciones» del curso (entre Guiones y Matrices y H5P). Praxia envía al flujo de n8n «Banco de evaluaciones por unidad» las direcciones del syllabus,
// del documento de la unidad y de sus guiones; n8n crea en la carpeta «Evaluaciones» del curso un Google Doc por banco (Formativa 1, Formativa 2, Sumativa)
// y el informe de producción, y al terminar avisa a Praxia con los enlaces. Aquí solo se lanza y se muestra lo que n8n avisó (el navegador no llama a n8n).
const EVALS = [['F1', 'Formativa 1'], ['F2', 'Formativa 2'], ['S', 'Sumativa']]
const ESTADO = { listo: ['ok', 'Bancos listos'], generando: ['en', 'Generando…'], error: ['pe', 'Con error'], sin: ['pe', 'Sin generar'] }
const hace = (f) => { if (!f) return ''; const m = Math.round((Date.now() - new Date(f).getTime()) / 60000); return m < 1 ? 'hace un momento' : m < 60 ? 'hace ' + m + ' min' : 'hace ' + Math.round(m / 60) + ' h' }

const Ico = ({ d, s = 16 }) => <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>
const I_VISTO = <path d="M5 12.5l4.5 4.5L19 7.5" />
const I_FLECHA = <path d="M6 9l6 6 6-6" />
const I_CARPETA = <path d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2z" />
const I_DOC = <><path d="M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8l-5-5z" /><path d="M14 3v5h5M9 13h6M9 17h6" /></>
const I_RELOJ = <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>
const tipoBanco = (nombre) => { const m = /(Formativa 1|Formativa 2|Sumativa)/i.exec(String(nombre || '')); return m ? m[1] : 'Banco de preguntas' }

export default function Evaluaciones({ s, propietario, aviso = () => {} }) {
  const api = useCallback((m, r, c) => apiBase(m, conPropietario(r, propietario), c), [propietario])
  const [datos, setDatos] = useState(null)
  const [error, setError] = useState('')
  const [enviando, setEnviando] = useState(null)
  const [elegidas, setElegidas] = useState({}) // unidad → ['F1','F2','S']
  const [manual, setManual] = useState({}) // «unidad:índice» → abierto o cerrado por el usuario (por defecto solo el primero está abierto)
  const reloj = useRef(null)
  const [enviadas, setEnviadas] = useState({}) // unidad → enviada y aún sin ver su estado (p. ej. no se pudo volver a consultar)
  const ocupado = useRef(false)
  const [confirmar, dialogo] = useConfirmar()
  const docs = s.syllabus.documentos.slice().sort((a, b) => a.unidad - b.unidad)

  const cargar = useCallback(async () => {
    try { setDatos(await api('GET', '/evaluaciones/proyectos/' + encodeURIComponent(s.id))); setError(''); setEnviadas({}) } catch (e) { setError(e.message || 'No se pudo cargar') }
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
    if (ocupado.current) return
    ocupado.current = true
    const repite = enviadas[n] || (deUnidad(n) || {}).estado === 'listo'
    if (!repite || await confirmar({ titulo: '¿Generar otra vez?', texto: 'Las evaluaciones de la Unidad ' + n + ' ya se pidieron. Se generarán de nuevo.', tono: 'aviso', textoConfirmar: 'Generar otra vez' })) {
      setEnviando(n)
      try {
        await api('POST', '/evaluaciones/proyectos/' + encodeURIComponent(s.id) + '/unidades/' + n, { evaluaciones: evalsDe(n) })
        aviso('Se enviaron los documentos de la Unidad ' + n + '. Los bancos aparecerán aquí al terminar (de 10 a 30 minutos).')
        setEnviadas((x) => ({ ...x, [n]: true }))
        await cargar()
      } catch (e) { aviso(e.message || 'No se pudo enviar') }
      setEnviando(null)
    }
    ocupado.current = false
  }

  const listas = datos ? datos.unidades.filter((u) => u.estado === 'listo').length : 0
  return (
    <div>
      <div className="pj">
        <div style={{ flex: 1, minWidth: 260 }}>
          <h2 style={{ margin: 0 }}>Evaluaciones por unidad de «{s.curso}»</h2>
          <p className="help" style={{ margin: '2px 0 0' }}>Con el syllabus, el documento de la unidad y sus guiones se crean los bancos (Formativa 1, Formativa 2 y Sumativa) y el informe de producción en la carpeta «Evaluaciones / Unidad N» de la carpeta de destino del curso.</p>
        </div>
      </div>
      {error && <div className="msg warn" style={{ marginTop: 12 }}>{error}</div>}
      {datos && !datos.configurada && <div className="msg warn" style={{ marginTop: 12 }}>La generación de evaluaciones todavía no está activa: avise a la administración de la plataforma (se conecta en «Conexión n8n»).</div>}
      {!s.carpetaUrl && <div className="msg warn" style={{ marginTop: 12 }}>El curso no tiene carpeta de destino en Drive: agréguela en el paso Syllabus para poder generar las evaluaciones.</div>}
      {docs.length > 0 && datos && (
        <div className="ud-resumen" style={{ marginTop: 14 }}>
          <div className="ud-res-tx"><b>Avance de evaluaciones</b><span>{listas} de {docs.length} unidades con bancos</span></div>
          <div className="ud-res-seg" aria-hidden="true">{docs.map((d) => { const u = deUnidad(d.unidad); const k = u ? ESTADO[u.estado][0] : 'pe'; return <i key={d.unidad} className={k + (u && u.estado === 'generando' ? ' gen' : '')} style={k === 'en' ? { '--p': '50%' } : undefined} /> })}</div>
          <ul className="ud-leyenda"><li className="ok">Listas</li><li className="en">Generando</li><li className="pe">Pendiente</li></ul>
        </div>
      )}
      {docs.map((d) => {
        const u = deUnidad(d.unidad)
        const [k, txt] = ESTADO[u ? u.estado : 'sin']
        const guiones = guionesDe(d.unidad)
        const generando = u && u.estado === 'generando'
        const bancos = u ? (u.documentos || []).filter((x) => x.tipo === 'banco') : []
        const informe = u ? (u.documentos || []).find((x) => x.tipo === 'informe') : null
        const sinFuentes = !guiones.length && !d.url
        const items = bancos.map((b) => ({ ...b, rotulo: tipoBanco(b.nombre) })).concat(informe ? [{ ...informe, rotulo: 'Informe de producción', nombre: 'Informe de producción' }] : [])
        const bloqueaGenerar = generando || enviando === d.unidad || sinFuentes || !s.carpetaUrl || !s.syllabusUrl || !evalsDe(d.unidad).length || (datos && !datos.configurada)
        return (
          <section className="card guiones gu-hero gu-con fade" style={{ margin: '14px 0' }} key={d.unidad}>
            <div className="gu-banda">
              <div className="gu-tx">
                <span className="tipo">Unidad {d.unidad}{d.nombre ? ' · ' + d.nombre : ''}</span>
                <h3>Evaluaciones de la unidad</h3>
                <p className="help">Se leen el syllabus, el documento de la unidad y sus guiones, y se crean los bancos de preguntas (Formativa 1, Formativa 2 y Sumativa) y el informe de producción. Ábralos para revisarlos.</p>
              </div>
              <div className="gu-prog">
                <b>{bancos.length} de 3 bancos · {txt}</b>
                <div className="gu-prog-fila"><div className="bar"><i style={{ width: (Math.min(bancos.length, 3) / 3 * 100) + '%' }} /></div><span>{Math.round(Math.min(bancos.length, 3) / 3 * 100)}%</span></div>
                <span className="help" style={{ margin: '6px 0 0', display: 'block' }}>{guiones.length} {guiones.length === 1 ? 'guion con enlace' : 'guiones con enlace'}{u && u.estado === 'listo' ? ' · actualizado ' + hace(u.actualizado_en) : generando ? ' · enviado ' + hace(u.pedido_en) : ''}</span>
              </div>
            </div>
            {u && u.estado === 'error' && u.error && <div className="msg warn" style={{ margin: '0 0 12px' }}>{mensajeDelCurso(u.error)}</div>}
            {generando && (
              <div className="msg info gv-generando" role="status" aria-live="polite" style={{ marginBottom: 12 }}>
                <span className="gv-spin" aria-hidden="true" />
                <div><b>Generando las evaluaciones de la Unidad {d.unidad}… </b>Puede tardar de 10 a 30 minutos. Puede salir de esta pantalla: los bancos aparecerán aquí al terminar.</div>
              </div>
            )}
            {items.length > 0 && (
              <div className="docs">
                {items.map((b, i) => {
                  const clave = d.unidad + ':' + i
                  const abierto = clave in manual ? manual[clave] : i === 0
                  const alternarItem = () => setManual({ ...manual, [clave]: !abierto })
                  const esInforme = b.tipo === 'informe'
                  return (
                    <article className={'gu-it aprobado' + (abierto ? ' abierto' : '')} key={b.url}>
                      <button type="button" data-nav className="gu-it-cab" aria-expanded={abierto} onClick={alternarItem}>
                        <span className="gu-it-n" aria-hidden="true">{esInforme ? <Ico d={I_DOC} s={18} /> : i + 1}</span>
                        <span className="gu-it-tit">
                          <b>{b.nombre}</b>
                          <span className="gu-it-meta"><span className="gu-mini"><Ico d={I_CARPETA} s={13} />{esInforme ? 'Informe' : b.rotulo}</span></span>
                        </span>
                        <span className="gu-est ok"><Ico d={I_VISTO} s={15} />Listo</span>
                        <span className="gu-chev" aria-hidden="true"><Ico d={I_FLECHA} s={20} /></span>
                      </button>
                      {abierto && (
                        <div className="gu-it-cu">
                          <div className="gu-it-izq"><EnlaceDoc compacto titulo={b.nombre} url={b.url} /></div>
                        </div>
                      )}
                    </article>
                  )
                })}
              </div>
            )}
            {!generando && (
              <div className="row" style={{ marginTop: 14, gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
                {EVALS.map(([key, nom]) => (
                  <label key={key} className="help" style={{ margin: 0, display: 'inline-flex', gap: 6, alignItems: 'center' }}>
                    <input type="checkbox" checked={evalsDe(d.unidad).includes(key)} onChange={() => alternar(d.unidad, key)} />{nom}
                  </label>
                ))}
                <button className="btn gold gu-ir" style={{ marginLeft: 'auto' }} disabled={bloqueaGenerar} title={sinFuentes ? 'La unidad no tiene guiones ni documento con enlace.' : ''} onClick={() => generar(d.unidad)}>
                  {enviando === d.unidad ? 'Enviando…' : enviadas[d.unidad] ? 'Enviado' : u && u.estado === 'listo' ? 'Volver a generar' : 'Generar evaluaciones'}
                </button>
                {u && u.carpeta_url && <a className="btn sec" style={{ textDecoration: 'none' }} href={u.carpeta_url} target="_blank" rel="noopener noreferrer">Ver carpeta</a>}
              </div>
            )}
          </section>
        )
      })}
      {dialogo}
    </div>
  )
}
