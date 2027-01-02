import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { adjetivoDelCurso, mensajeDelCurso } from '../lib/agrupacion.js'
import { api as apiBase, conPropietario, RUTA_API } from '../lib/api.js'
import { textoCorreccion } from './PanelCorreccion.jsx'
import { ChipAud, FranjaUnidad, avisarDevuelto, faltaQuePublique, porDevolver, preguntaDevolver } from './PanelAuditoria.jsx'
import EstadoAuditoria from './EstadoAuditoria.jsx'
import { devueltos, etiquetaAuditoria, faltaPublicar, parteDevuelta, porPublicar, POR_QUE_FALTA } from '../lib/estado-diseno.js'
import { porRevisar as esperaRevision } from '../lib/editor-estado.js'
import { chatDeHash, ChatUnidad, EnviarTemas } from './Conversacion.jsx'
import { useAlCambiarMensajes, useAlNotificar } from '../lib/notificaciones.js'
import { resumenConsumo, tokensDe, costoDe, usd, miles, esUrlImagen } from '../lib/consumo.js'
import { leerHash, ponerHash } from '../lib/hashEstado.js'
import EditorRecurso from './EditorRecurso.jsx'
import CargaRecurso from './CargaRecurso.jsx'
import VideosCurso from './VideosCurso.jsx'
import PresentacionTemaCurso from './PresentacionTemaCurso.jsx'
import { ChipVideo, EtiquetaVideo } from './ActividadVideo.jsx'
import { useConfirmar, IconoAviso, IconoEditar, IconoEnviar } from './Confirmar.jsx'
import { usePedirRegenerar, itemRegenerar } from './RegenerarPartes.jsx'
import ErrorCarga from './ErrorCarga.jsx'
import CambiarVariante from './CambiarVariante.jsx'
import ElegirPlantilla from './ElegirPlantilla.jsx'
import SinPlantillas, { cambiarExcepcion } from './SinPlantillas.jsx'
import { formacionDe } from './Guiones.jsx'
import { useSondeo } from '../lib/sondeo.js'
import { mensajeDeError } from '../lib/syllabus.js'
import { pendientesPorTope, omitidasDe, soloDesactualizados, avisoActividad, detalleFaltantes, noRegenerado } from '../lib/avisos-h5p.js'
import { enEditor, enlacePublicado, formatoDe } from '../lib/actividad-video.js'
import { actividadDelGuion, avisoElegida, botonElegir, espera, pasaSinPlantillas, seEstrena } from '../lib/sin-plantillas.js'
import './matrices.css'

// «Rediseñar con Claude (chat)» está oculto en «¿Qué desea regenerar?» (lo pidió Roger, 30-12-2026). Con true vuelve a verse.
const REDISENAR_CON_CLAUDE = false

// Paso «Matrices y H5P» del curso: muestra lo que n8n AVISÓ a Praxia (la matriz de cada unidad, sus recursos y las corridas de H5P).
// Lee solo de Praxia (GET /api/proyectos/:id/pipeline); no consulta a n8n ni a Google. Se refresca solo mientras haya algo en proceso.

const MATRIZ = {
  generando: ['warn', 'Generando la matriz…'],
  creada: ['ok', 'Matriz creada'],
  omitida: ['ok', 'Matriz ya existente'],
  reemplazada: ['ok', 'Matriz regenerada'],
  actualizada: ['ok', 'Matriz actualizada'],
  error: ['bad', 'Error al crear la matriz']
}
const SIN_RESPUESTA = ['bad', 'Sin respuesta']
const RECURSO = { PENDIENTE: ['', 'Pendiente'], EN_PROCESO: ['warn', 'En proceso'], POR_REVISAR: ['warn', 'Por revisar'], GENERADO: ['ok', 'Generado'], ERROR: ['bad', 'Error'] }
// Por qué una corrida de H5P dejó fuera un recurso (lo dice n8n en el plan).
const MOTIVO = {
  sin_plantilla: 'Todavía no hay una plantilla H5P para este tipo de recurso',
  generador_no_h5p: 'Lo hace otro generador (por ejemplo, Videos), no H5P; la actividad de un video se genera aparte',
  estado_no_pendiente: 'Ya estaba generado o en proceso',
  sin_lector: 'Todavía no hay lector del guion para este tipo de recurso',
  sin_variante_disponible: 'No queda una variante libre de este tipo: se reintenta sola en la siguiente corrida',
  tipo_inactivo: 'Este tipo de recurso está desactivado',
  no_encontrado: 'No se encontró este recurso en las matrices',
  supera_maximo: 'Quedó fuera por el máximo de la corrida: genere de nuevo'
}
const motivoTexto = (m) => MOTIVO[m] || String(m || '').replace(/_/g, ' ')
// Tema de un recurso: el que avisó n8n o, si falta, el del código («U1-T4-R6» → 4). 0 = sin tema.
const temaDe = (r) => { if (r.tema != null && Number.isFinite(Number(r.tema))) return Number(r.tema); const x = /-T(\d+)-/i.exec(r.codigo || ''); return x ? Number(x[1]) : 0 }
const fecha = (c) => (c ? new Date(c).toLocaleString('es-CO', { dateStyle: 'medium', timeStyle: 'short' }) : '')
const hace = (c) => {
  if (!c) return ''
  const s = Math.max(0, Math.round((Date.now() - new Date(c).getTime()) / 1000))
  if (s < 60) return 'hace unos segundos'
  if (s < 3600) return 'hace ' + Math.round(s / 60) + ' min'
  if (s < 86400) return 'hace ' + Math.round(s / 3600) + ' h'
  return fecha(c)
}

// «Unidad 1: 5 · Unidad 2: 7»: quien trabaja una unidad ve que la acción también alcanza las de su compañero.
const porUnidad = (lista) => Object.entries(lista.reduce((a, r) => { const n = Number(r.unidad != null ? r.unidad : (/^U(\d+)-/i.exec(r.codigo || '') || [])[1]) || 0; a[n] = (a[n] || 0) + 1; return a }, {})).sort((a, b) => a[0] - b[0]).map(([n, c]) => (Number(n) ? 'Unidad ' + n : 'Sin unidad') + ': ' + c).join(' · ')

function AvisoTope({ e }) {
  const n = pendientesPorTope(e)
  if (!n) return null
  return <p className="mx-nada" role="status"><b>Quedan {n} {n === 1 ? 'recurso' : 'recursos'} sin generar</b> (cada corrida genera hasta un máximo). Pulse «Generar H5P» otra vez para continuar.</p>
}

function AvisoMensaje({ r }) {
  if (!r || !r.mensaje) return null
  return r.sin_matrices
    ? <p className="mx-nada mx-err" role="alert"><b>No se generó nada.</b> {mensajeDelCurso(r.mensaje)}</p>
    : <p className="help mx-nota">{mensajeDelCurso(r.mensaje)}</p>
}

function Pill({ par }) { return <span className={'pill ' + par[0]}>{par[1]}</span> }

function CorridaFranja({ e }) {
  const [abierto, setAbierto] = useState(false)
  const omitidas = omitidasDe(e)
  const r = e.resumen
  const porMotivo = Object.entries(omitidas.reduce((a, o) => { a[o.motivo] = (a[o.motivo] || 0) + 1; return a }, {})).sort((x, y) => y[1] - x[1])
  const nOmit = omitidas.length || (r ? r.omitidos ?? 0 : 0)
  const nadaQueGenerar = e.estado !== 'en_curso' && !!e.plan && e.plan.aGenerar === 0 && porMotivo.length > 0
  const total = porMotivo.reduce((a, x) => a + x[1], 0) || 1
  return (
    <div className="mx6-corr">
      <div className="mx6-corr-cab">
        <span className="mx6-corr-t"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>Última corrida</span>
        <span className="mx6-corr-f">{e.estado === 'en_curso' ? 'En curso' : fecha(e.terminadoEn || e.ultimoEventoEn)}{e.maximo ? ' · máximo ' + e.maximo + ' recursos' : ''}</span>
        {e.estado !== 'en_curso' && (r && r.sin_matrices ? <span className="pill bad">Con error</span> : <span className="mx6-ok">Terminada</span>)}
        <span className="mx6-sp" />
        <span className="mx6-res"><b>{r ? r.generados ?? 0 : 0}</b> generados · <b>{nOmit}</b> omitidos · <b>{r ? r.errores ?? 0 : 0}</b> con error</span>
        {(porMotivo.length > 0 || omitidas.length > 0) && (
          <button type="button" className="mx6-ver" aria-expanded={abierto} onClick={() => setAbierto(!abierto)}>
            {abierto ? 'Ocultar el motivo' : 'Ver por qué se omitieron'}
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ transform: abierto ? 'rotate(180deg)' : 'none' }}><path d="M6 9l6 6 6-6" /></svg>
          </button>
        )}
      </div>
      <AvisoMensaje r={r} />
      {abierto && (
        <div className="mx6-mot">
          {nadaQueGenerar && <p><b>Ningún recurso se generó:</b> se revisaron y se omitieron. Estos son los motivos.</p>}
          <ul>
            {porMotivo.map(([m, n]) => (
              <li key={m}>
                <span className="mx6-n">{n}</span>
                <div><span>{motivoTexto(m)}</span><div className="mx6-b"><i style={{ width: (n / total) * 100 + '%' }} /></div></div>
              </li>
            ))}
          </ul>
          {omitidas.length > 0 && (
            <details className="mx-omitidas">
              <summary>Ver el listado de los {omitidas.length} omitidos</summary>
              <ul>{omitidas.map((o, i) => <li key={(o.codigo || o.id) + '-' + i}><b>{o.codigo || o.id}</b><span>{motivoTexto(o.motivo)}</span></li>)}</ul>
            </details>
          )}
        </div>
      )}
    </div>
  )
}

function Corrida({ e }) {
  const omitidas = omitidasDe(e)
  const r = e.resumen
  const porMotivo = Object.entries(omitidas.reduce((a, o) => { a[o.motivo] = (a[o.motivo] || 0) + 1; return a }, {})).sort((x, y) => y[1] - x[1])
  const nadaQueGenerar = e.estado !== 'en_curso' && !!e.plan && e.plan.aGenerar === 0 && porMotivo.length > 0
  return (
    <section className="card mx-corrida" aria-label="Última corrida de H5P">
      <div className="mx-corrida-cab">
        <div>
          <h3>Última corrida de H5P</h3>
          <p className="help">{e.estado === 'en_curso' ? (e.sinRespuesta ? 'Sin avisos desde ' + hace(e.ultimoEventoEn) + ': puede haberse interrumpido' : 'En curso · último aviso ' + hace(e.ultimoEventoEn)) : 'Terminada ' + fecha(e.terminadoEn || e.ultimoEventoEn)}{e.maximo ? ' · máximo ' + e.maximo + ' recursos' : ''}</p>
        </div>
        <Pill par={e.estado === 'en_curso' ? (e.sinRespuesta ? SIN_RESPUESTA : ['warn', 'En curso']) : r && r.sin_matrices ? ['bad', 'Con error'] : ['ok', 'Terminada']} />
      </div>
      <div className="mx-cifras">
        {e.plan && <div><b>{e.plan.aGenerar}</b><span>a generar</span></div>}
        {r && <div className="g"><b>{r.generados ?? 0}</b><span>generados</span></div>}
        {r && <div className={r.errores ? 'r' : ''}><b>{r.errores ?? 0}</b><span>con error</span></div>}
        <div><b>{omitidas.length || (r ? r.omitidos ?? 0 : 0)}</b><span>omitidos</span></div>
        {r && r.pendientes_restantes != null && <div><b>{r.pendientes_restantes}</b><span>pendientes</span></div>}
      </div>
      <AvisoTope e={e} />
      <AvisoMensaje r={r} />
      {nadaQueGenerar && <p className="mx-nada"><b>Se revisaron los recursos pero no se generó ninguno.</b> {porMotivo.map(([m, n]) => n + ' × ' + motivoTexto(m)).join(' · ')}.</p>}
      {omitidas.length > 0 && (
        <details className="mx-omitidas">
          <summary>Qué se omitió y por qué ({omitidas.length})</summary>
          <ul>{omitidas.map((o, i) => <li key={(o.codigo || o.id) + '-' + i}><b>{o.codigo || o.id}</b><span>{motivoTexto(o.motivo)}</span></li>)}</ul>
        </details>
      )}
    </section>
  )
}

const I_CHECK = <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7" /></svg>
const I_ALERTA = <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" aria-hidden="true"><path d="M12 6v7M12 17.5v.5" /></svg>
const I_RELOJ = <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="8" /><path d="M12 8v4l2.5 2" /></svg>

// Una línea por recurso: generado (verde), por generar (círculo vacío), en proceso o con error.
let descargaEntregable = null // la fija MatricesH5P (conoce el curso y el propietario)
// HTML guardado en el S3 al publicar: su dirección es la que se pone en el iframe de Moodle.
function EnlaceS3({ dato, ...resto }) {
  if (!dato) return null
  return <>
    {dato.url && <a {...resto} href={dato.url} target="_blank" rel="noopener noreferrer" title="El HTML guardado en el S3: esta es la dirección para Moodle">HTML en S3 ↗</a>}
    {dato.error && <span title={dato.error}>{dato.url ? 'El S3 tiene la versión anterior' : 'No se guardó en el S3'}</span>}
  </>
}

function FilaEntregable({ r, k, texto, abierto }) {
  const [bus, setBus] = useState(false)
  const [err, setErr] = useState('')
  const nombre = (r.actividadGuion && r.actividadGuion.nombre) || r.tipoActividad || 'Actividad de autoaprendizaje'
  const bajar = async () => {
    if (!descargaEntregable) return
    setBus(true); setErr('')
    try { await descargaEntregable(r) } catch (e) { setErr(mensajeDeError(e)) } finally { setBus(false) }
  }
  return (
    <li className={'mx4-entw' + (abierto ? ' abierto' : '')} aria-hidden={!abierto}>
      <div className="mx4-entin">
        <div className={'mx4-ent ' + k}>
          <span className="mx4-act">Entregable</span>
          <span className="mx4-rt" title={nombre}>{nombre}</span>
          <span className="mx4-re">{r.entregableEstado === 'EN_PROCESO' ? (r.entregableSinRespuesta ? 'Sin respuesta al publicar' : 'Publicando…') : r.entregableEstado === 'ERROR' ? 'Error al publicar' : texto}</span>
          {r.enlaceEntregable && <a className="mx4-ed" href={r.enlaceEntregable} target="_blank" rel="noopener noreferrer" tabIndex={abierto ? 0 : -1}>{r.entregableFormatoArchivo === 'html' ? 'Abrir HTML ↗' : 'Abrir en Drive'}</a>}
          <EnlaceS3 dato={r.htmlS3 && r.htmlS3.entregable} className="mx4-ed" tabIndex={abierto ? 0 : -1} />
          <button type="button" className="mx4-ed" disabled={bus || !abierto} onClick={bajar}>{bus ? 'Armando…' : 'Descargar .html'}</button>
          {err && <p className="mx4-nota" role="alert">{err}</p>}
          {r.entregableEstado === 'ERROR' && r.entregableObservaciones && <p className="mx4-nota" role="alert">{r.entregableObservaciones}</p>}
        </div>
      </div>
    </li>
  )
}

function Fila({ r, editar, aprobar, regenerar, elegir, bloqueado, puedePublicar, hija, etiqueta, soloLectura = false, conAuditoria = false }) {
  const [abierto, setAbierto] = useState(false)
  // Regenerando solo la actividad entregable: el recurso muestra su estado anterior y es la fila del entregable la que dice «Regenerando…».
  const soloAct = r.estado === 'EN_PROCESO' && !r.sinRespuesta && r.entregable && Array.isArray(r.regenerandoPartes) && r.regenerandoPartes.length > 0 && r.regenerandoPartes.every((p) => p === 'actividad')
  const estadoVis = soloAct ? (r.estadoPrevio || 'POR_REVISAR') : r.estado
  const mal = r.sinRespuesta || estadoVis === 'ERROR'
  const hecho = estadoVis === 'GENERADO' && !r.sinRespuesta
  const porRevisar = estadoVis === 'POR_REVISAR' && !r.sinRespuesta
  const enColaPub = !!r.enColaPublicar && !(r.publicando && !r.publicandoSinRespuesta) // «Volver a publicar lo aprobado»: aún no sale su orden
  const publicando = (!!r.publicando && !r.publicandoSinRespuesta) || enColaPub
  // Lo que ya tiene el auditor se marca con su estado; lo publicado que aún no se le envía dice «Publicado», no «Aprobado»; lo que cambió después de publicarlo, «Falta publicar».
  const etq = etiquetaAuditoria({ ...r, estado: estadoVis }, publicando || !!r.enColaRegenerar || !!r.enCola || !!r.sinRespuesta)
  const k = publicando ? 'en' : etq ? etq.k : hecho ? (conAuditoria ? 'pub' : 'ok') : mal ? 'er' : porRevisar ? 'prev' : r.estado === 'EN_PROCESO' ? 'en' : 'pe'
  const texto = enColaPub ? 'En cola para publicar' : publicando ? 'Publicando…' : r.publicandoSinRespuesta ? 'Sin respuesta al publicar' : r.enColaRegenerar ? ((r.actividadVideo || pasaSinPlantillas(r)) && !r.conContenido ? 'En cola para generar' : 'En cola para regenerar') : r.enCola && r.regenera ? 'Se regenerará' : porRevisar ? 'Por revisar' : r.enCola ? 'En cola' : etq ? etq.texto : hecho ? (conAuditoria ? 'Publicado' : 'Aprobado') : r.sinRespuesta ? 'Sin avisos' : r.estado === 'ERROR' ? 'Con error' : r.estado === 'EN_PROCESO' ? (r.conContenido ? 'Regenerando…' : 'Generando') : r.sinPlantilla ? 'Sin plantilla' : 'Por generar'
  const porSubir = !!etq && etq.k === 'prev', entAlDia = porSubir && r.entregableEstado === 'GENERADO' && !r.actividadSinPublicar // lo que falta publicar es el recurso: su entregable está al día
  const av = !!r.actividadVideo // la actividad de un video: se genera sin plantilla de recurso y su archivo publicado es el de aparte
  const plantilla = r.plantilla || (av ? r.actividadPlantilla || r.actividadAsignada : '') || r.plantillaElegida
  const porElegir = elegir ? botonElegir(r) : null // curso que pasa sin plantillas: la suya se le elige aquí
  const nota = noRegenerado(r) ? noRegenerado(r) : porRevisar ? '' : r.estado === 'ERROR' ? r.observaciones : r.omision ? 'Se omitió: ' + motivoTexto(r.omision) : hecho ? '' : r.observaciones
  return (
    <>
    <li className={'mx4-r ' + k + (hija ? ' hija' : '') + (r.entregable ? ' conent' : '')}>
      <span className={'mx4-pt ' + k} aria-hidden="true">{mal || k === 'dev' ? I_ALERTA : hecho && k !== 'aud' && !porSubir ? I_CHECK : null}</span>
      <span className="mx4-cod">{r.codigo || r.id}</span>
      {esUrlImagen(r.imagenUrl) && <a className="mx4-img" href={r.imagenUrl} target="_blank" rel="noopener noreferrer" title="Imagen del recurso (abrir)"><img src={r.imagenUrl} alt="" loading="lazy" referrerPolicy="no-referrer" /></a>}
      {etiqueta && <span className="mx4-act">Actividad</span>}
      {av && <EtiquetaVideo r={r} />}
      <span className="mx4-rt" title={r.titulo || ''}>{r.titulo || 'Sin título'}</span>
      {espera(r) && !av && r.formato && <span className="mx4-tipo" title="Tipo de recurso: su plantilla es una de esa categoría">{r.formato}{r.idBase && r.idBase !== 'SIN ID' ? ' · ' + r.idBase : ''}</span>}
      <span className="mx4-re" title={porSubir ? POR_QUE_FALTA[faltaPublicar(r)] : undefined}>{texto}</span>
      {av && <ChipVideo r={r} />}
      {r.entregable && <span className="mx4-chipent">Con entregable</span>}
      {r.voz && r.voz.aplica && (() => {
        const v = r.voz
        const [clase, txt, ayuda] = v.error ? ['er', 'Voz con error', 'No se pudo generar la voz de la indicación; se publicará con la voz anterior (si la hay) o sin voz. Se vuelve a intentar al publicar.']
          : v.cambio ? ['av', 'Voz desactualizada', 'La indicación cambió desde que se generó su voz. Al publicar se preguntará si se genera de nuevo.']
          : v.pendiente ? ['pe', 'Voz pendiente', 'La voz de la indicación se genera con ElevenLabs al publicar.']
          : ['ok', 'Voz lista', 'La voz de la indicación ya está generada.']
        return <span className={'mx4-chipvoz ' + clase} title={ayuda}><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M11 5L6 9H3v6h3l5 4zM15.5 8.5a5 5 0 010 7M18.5 5.5a9 9 0 010 13" /></svg>{txt}</span>
      })()}
      {r.entregable && <button type="button" className="mx4-chev" aria-expanded={abierto} aria-label={(abierto ? 'Ocultar' : 'Mostrar') + ' el entregable de ' + (r.codigo || r.id)} onClick={() => setAbierto((v) => !v)}><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg></button>}
      {!porSubir && faltaPublicar(r) === 'cambios' && <span className="mx4-cambios" title="Se editó después de publicarlo: se publica al devolverlo corregido">Cambios sin publicar</span>}
      {r.alertaActividad && <span className="mx4-alerta" title={avisoActividad(r.alertaActividad, !!r.tieneActividad || !!r.actividadVideo).texto}>Alerta de actividad</span>}
      {r.correccion && <span className={'mx4-corr ' + r.correccion.estado}>{textoCorreccion(r.correccion)}</span>}
      {r.auditoria && (r.auditoria.estado === 'correccion' || (!etq && r.auditoria.estado !== 'sin_revisar' && !faltaQuePublique(r.auditoria))) && <ChipAud a={r.auditoria} />}
      <span className="mx4-rl">
        {r.conContenido && !publicando && !r.enCola && !r.enColaRegenerar && ['POR_REVISAR', 'GENERADO', 'ERROR'].includes(r.estado) && editar && <button type="button" data-nav className="mx4-ed" onClick={() => editar(r)} title={soloLectura ? 'Ver el recurso con su contenido (solo consulta)' : 'Corregir los textos del recurso antes de publicarlo'}>{soloLectura ? (av ? 'Ver actividad' : 'Ver recurso') : 'Editar textos'}</button>}
        {r.conContenido && !publicando && !r.enCola && !r.enColaRegenerar && (['POR_REVISAR', 'ERROR'].includes(r.estado) || porPublicar(r)) && puedePublicar && aprobar && !r.correccion && <button type="button" className="mx4-ed ok" onClick={() => aprobar(r)} title={av ? 'Aprobar la actividad: se arma su ' + formatoDe(r) + ' y se sube a Drive. El video no se toca.' : 'Aprobar el contenido: se arma el H5P y se sube a Drive'}>{r.estado === 'GENERADO' ? 'Aprobar y volver a publicar' : 'Aprobar y publicar'}</button>}
        {(r.plantilla || av || r.plantillaElegida) && !r.sinPlantilla && !publicando && !r.enCola && (['POR_REVISAR', 'GENERADO', 'ERROR'].includes(r.estado) || r.sinRespuesta || (av && r.estado === 'PENDIENTE')) && puedePublicar && regenerar && <button type="button" className="mx4-ed" disabled={!!r.enColaRegenerar || (r.correccion && r.correccion.estado === 'abierta')} onClick={() => regenerar(r)} title={av && !r.conContenido ? 'Generar la actividad con el guion del video' : 'Crear de nuevo con la misma plantilla'}>{av && !r.conContenido ? 'Generar actividad' : 'Regenerar'}</button>}
        {porElegir && <button type="button" className={'mx4-ed' + (espera(r) ? ' pri' : '')} disabled={!!(r.correccion && r.correccion.estado === 'abierta')} onClick={() => elegir(r, porElegir.deActividad)} title={porElegir.deActividad ? 'Elegir con qué plantilla se genera su actividad' : 'Elegir con qué plantilla se genera este recurso'}>{porElegir.texto}</button>}
        {hecho && enlacePublicado(r) && <a href={enlacePublicado(r)} target="_blank" rel="noopener noreferrer">{(av ? r.entregableFormatoArchivo : r.formatoArchivo) === 'html' ? 'Abrir HTML' : av ? 'Actividad' : 'Recurso'} ↗</a>}
        {hecho && <EnlaceS3 dato={r.htmlS3 && r.htmlS3[av ? 'entregable' : 'recurso']} />}
        {r.enlaceGuion && <a href={r.enlaceGuion} target="_blank" rel="noopener noreferrer">Guion ↗</a>}
        {r.consumo && <span className="mx4-cons" title="Tokens de texto y costo estimado de este recurso">{miles(tokensDe(r.consumo))} tokens · {usd(costoDe(r.consumo))}{r.consumo.costo_parcial ? ' (parcial)' : ''}</span>}
        {hecho && r.revisionPendiente > 0 && <span title="Campos que el generador dejó para revisión humana">REVISAR {r.revisionPendiente} campo{r.revisionPendiente === 1 ? '' : 's'}</span>}
        {plantilla && <a href={'https://proyectos.americana.edu.co/praxia/plantillas-html/ver/' + encodeURIComponent(plantilla)} target="_blank" rel="noopener noreferrer" title={'Plantilla con la que se genera ' + (av ? 'esta actividad' : 'este recurso')}>{plantilla.toUpperCase()} ↗</a>}
      </span>
      {nota && <p className="mx4-nota">{nota}</p>}
    </li>
    {r.entregable && <FilaEntregable r={r} k={soloAct ? 'en' : entAlDia ? (conAuditoria ? 'pub' : 'ok') : k} texto={soloAct ? 'Regenerando…' : entAlDia ? (conAuditoria ? 'Publicado' : 'Aprobado') : texto} abierto={abierto} />}
    </>
  )
}

// Tiempo transcurrido desde que se pidió algo (mm:ss), para que se note que sigue en marcha.
function Cronometro({ desde }) {
  const [, t] = useState(0)
  useEffect(() => { const i = setInterval(() => t((n) => n + 1), 1000); return () => clearInterval(i) }, [])
  const ms = new Date(desde).getTime()
  if (!ms) return null
  const seg = Math.max(0, Math.floor((Date.now() - ms) / 1000))
  return <span className="mx3-crono">{Math.floor(seg / 60)}:{String(seg % 60).padStart(2, '0')}</span>
}

// Unidades cuya lista de recursos H5P abrió la persona durante la sesión (la lista sale cerrada por defecto).
const listasAbiertas = {}
// Id del Google Doc de un enlace (…/document/d/<id>/…), para comparar guiones sin importar el resto de la URL.
const docDe = (u) => (/document\/d\/([A-Za-z0-9_-]+)/.exec(String(u || '')) || [])[1] || ''

function Unidad({ clave, unidad, nombre, matriz, recursos, guiones, puede, ocupado, lanzar, actualizar, usarVariantes, enviada, desdeEnvio, editar, aprobar, regenerar, elegir, bloqueado, h5pCorriendo, puedePublicar, fase, soloLectura = false, auditoria, enviarAuditoria, chatAuditoria }) {
  const [todos, setTodos0] = useState(() => !!listasAbiertas[clave])
  const setTodos = (v) => { listasAbiertas[clave] = !!v; setTodos0(!!v) }
  const [filtro, setFiltro] = useState('todos')
  const [confirmar, setConfirmar] = useState(false)
  const [actualizando, setActualizando] = useState(false)
  const conteo = useMemo(() => {
    const c = { total: recursos.length, deVideo: recursos.filter((r) => r.actividadVideo).length, actividades: recursos.filter((r) => /-T\d+-A\d+$/i.test(String(r.codigo || ''))).length, PENDIENTE: 0, EN_PROCESO: 0, GENERADO: 0, ERROR: 0, enCola: 0, h5p: 0, otros: 0 }
    recursos.forEach((r) => { c[r.estado] = (c[r.estado] || 0) + 1; if (r.enCola) c.enCola++; if (String(r.generador || '').toUpperCase() === 'H5P') c.h5p++; else c.otros++ })
    return c
  }, [recursos])
  const nRev = conteo.POR_REVISAR || 0, nPub = recursos.filter(porPublicar).length, alDia = conteo.GENERADO - nPub // nPub: ya publicados, pero falta publicar lo que se les cambió después
  const generados = conteo.GENERADO + nRev // generados = por revisar + aprobados
  const esperan = recursos.filter(espera).length, todosEsperan = esperan > 0 && esperan === recursos.filter(enEditor).length // curso que pasa sin plantillas
  const esHecho = (r) => r.estado === 'GENERADO' && !r.sinRespuesta
  const filas = recursos.filter((r) => (filtro === 'generados' ? esHecho(r) && !porPublicar(r) : filtro === 'revisar' ? esperaRevision(r) : filtro === 'pendientes' ? !esHecho(r) && r.estado !== 'POR_REVISAR' : true)).sort((a, b) => temaDe(a) - temaDe(b) || esHecho(b) - esHecho(a) || (b.estado === 'ERROR') - (a.estado === 'ERROR') || String(a.codigo || a.id).localeCompare(String(b.codigo || b.id), undefined, { numeric: true }))
  const porGenerar = conteo.PENDIENTE + conteo.EN_PROCESO
  const matrizMal = !!matriz && (matriz.estado === 'error' || !!matriz.sinRespuesta)
  const completa = conteo.total > 0 && conteo.GENERADO === conteo.total
  const nDev = devueltos(recursos).length, aprobadaU = !!auditoria && (auditoria.unidades.find((x) => x.unidad === unidad) || {}).aprobada // lo que devolvió el auditor manda sobre «Completa»
  const estadoU = matrizMal || conteo.ERROR > 0 ? 'bad' : nDev > 0 ? 'dev' : nRev + nPub > 0 ? 'prev' : completa ? 'ok' : conteo.GENERADO === 0 ? 'vacia' : 'en'
  const chipU = matrizMal ? 'Matriz con error' : conteo.ERROR === 0 && nDev > 0 ? nDev + ' por corregir' : conteo.ERROR === 0 && nRev === 0 && nPub > 0 ? nPub + ' por publicar' : completa ? adjetivoDelCurso(aprobadaU ? 'Aprobada' : 'Completa') : conteo.total === 0 ? 'Sin recursos' : conteo.ERROR > 0 ? 'Con errores' : conteo.POR_REVISAR > 0 ? 'Por revisar' : todosEsperan ? 'Sin plantillas' : conteo.GENERADO === 0 ? 'Por generar' : conteo.EN_PROCESO > 0 ? 'Generando' : 'En progreso'
  const porSubir = nPub === 0 ? '' : ' · falta publicar ' + (nPub === 1 ? '1 recurso' : nPub + ' recursos')
  const resumenU = matrizMal ? 'Hay que reintentar la matriz' : completa ? (nPub > 0 ? 'Matriz lista' + porSubir : 'Matriz y recursos listos') : conteo.total === 0 ? 'Matriz lista · sin recursos todavía' : nRev > 0 ? (generados === 1 ? '1 recurso generado' : generados + ' recursos generados') + (conteo.GENERADO ? ' · ' + nRev + ' por revisar' + (alDia > 0 ? ' y ' + alDia + (auditoria ? ' publicado' : ' aprobado') + (alDia === 1 ? '' : 's') : '') + porSubir : nRev === 1 ? ', listo para revisar' : ', listos para revisar') + (conteo.total - conteo.GENERADO - nRev > 0 ? ' · faltan ' + (conteo.total - conteo.GENERADO - nRev) + ' por generar' : '') : esperan > 0 && conteo.GENERADO === 0 ? 'Matriz lista · ' + (esperan === 1 ? '1 recurso espera su plantilla' : esperan + ' recursos esperan su plantilla') : conteo.GENERADO === 0 ? 'Matriz lista · recursos H5P sin generar' : 'Matriz lista · faltan ' + (conteo.total - conteo.GENERADO) + ' recursos'
  const generandoMat = (!!matriz && matriz.estado === 'generando' && !matriz.sinRespuesta) || (!matriz && !!enviada)
  // La matriz apunta a guiones que ya no son los de la unidad (se generaron de nuevo; o «Generar» encontró en Drive una matriz anterior y la dejó):
  // los H5P saldrían del contenido viejo. Solo si se conocen los guiones actuales.
  const actuales = new Set((Array.isArray(guiones) ? guiones : []).map((a) => docDe(a && a.url)).filter(Boolean))
  const guionesViejos = actuales.size > 0 && recursos.some((r) => { const d = docDe(r.enlaceGuion); return !!d && !actuales.has(d) })
  const yaGenerados = recursos.filter((r) => r.conContenido).length
  // Sin matriz (o generándose sin recursos aún): una fila simple, sin tarjeta con datos vacíos.
  if (!matriz || (generandoMat && conteo.total === 0)) {
    return (
      <article className={'mx3-fila' + (generandoMat ? ' gen' : '')}>
        <div className="mx3-fila-in">
          <span className="mx3-n">{unidad}</span>
          <div className="mx3-fila-tx">
            <b>Unidad {unidad}</b>
            {generandoMat
              ? <span className="mx3-gen-tx"><span className="mx3-gira chico" aria-hidden="true" />Generando la matriz… <Cronometro desde={matriz ? matriz.actualizadoEn : desdeEnvio} /></span>
              : <span className="mx3-sin">{nombre && nombre !== 'Unidad ' + unidad ? nombre + ' · ' : ''}Sin matriz</span>}
          </div>
          {generandoMat
            ? <button type="button" className="btn sm" disabled>En proceso</button>
            : puede && <button type="button" className="btn sec sm mx3-bt" disabled={ocupado} onClick={() => lanzar([unidad], false)}>Generar matriz</button>}
        </div>
        {generandoMat && <div className="mx3-barra chica" aria-hidden="true"><i /></div>}
      </article>
    )
  }
  return (
    <article className={'mx4-card ' + estadoU}>
      <header className="mx4-cab">
        <span className="mx4-n">{unidad}</span>
        <div className="mx4-tit">
          <h3>Unidad {unidad}</h3>
          {/* En la fase 2 la fila de recursos ya trae las cifras: aquí no se repiten */}
          {!(fase === 2 && conteo.total > 0) && <small>{resumenU}</small>}
        </div>
        <span className="mx4-chip">{completa && !nDev && !nPub && I_CHECK}{chipU}</span>
      </header>

      <div className="mx4-paso">
        <span className={'mx4-ic ' + (matrizMal ? 'er' : 'ok')} aria-hidden="true">{matrizMal ? I_ALERTA : I_CHECK}</span>
        <div className="mx4-paso-tx">
          <b>{matrizMal ? 'La matriz no se generó' : 'Matriz lista'}</b>
          <span>{matriz.formacion ? ' · ' + matriz.formacion : ''} · actualizada {hace(matriz.actualizadoEn)}</span>
        </div>
        {matriz.matrizUrl && <a className="mx4-lk" href={matriz.matrizUrl} target="_blank" rel="noopener noreferrer" title={matriz.matrizNombre || ''} aria-label={'Abrir la matriz de la Unidad ' + unidad + ' (se abre en otra pestaña)'}>Abrir matriz<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1h5" /></svg></a>}
        {puede && matrizMal && <button type="button" className="btn sm" disabled={ocupado} onClick={() => lanzar([unidad], false)}>Reintentar la matriz</button>}
        {fase === 1 && puede && actualizar && !matrizMal && ['creada', 'omitida', 'reemplazada', 'actualizada'].includes(matriz.estado) && (
          <button type="button" className="mx4-q" disabled={ocupado || actualizando} onClick={async () => { setActualizando(true); try { await actualizar(unidad) } finally { setActualizando(false) } }} aria-label={'Actualizar las actividades asignadas de la Unidad ' + unidad} title="Asigna las actividades nuevas o corregidas de la estructura y las escribe en la matriz">
            {actualizando ? 'Actualizando actividades…' : 'Actualizar actividades asignadas'}
          </button>
        )}
        {usarVariantes && !matrizMal && ['creada', 'omitida', 'reemplazada', 'actualizada'].includes(matriz.estado) && (
          <button type="button" className="mx4-q" disabled={ocupado || actualizando} onClick={async () => { setActualizando(true); try { await usarVariantes(unidad) } finally { setActualizando(false) } }} aria-label={'Usar las variantes de los guiones en la Unidad ' + unidad} title="Lee los guiones de la unidad y cambia la variante de los recursos donde el guion indica otra plantilla">
            {actualizando ? 'Trabajando…' : 'Usar variantes de los guiones'}
          </button>
        )}
        {fase === 1 && puede && !matrizMal && ['creada', 'omitida', 'reemplazada', 'actualizada'].includes(matriz.estado) && !confirmar && (
          <button type="button" className="mx4-q" disabled={ocupado || h5pCorriendo} onClick={() => setConfirmar(true)} aria-label={'Volver a generar la matriz de la Unidad ' + unidad} title={h5pCorriendo ? 'Espere a que termine la generación de los recursos H5P' : undefined}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7" /></svg>
            Volver a generar
          </button>
        )}
      </div>
      {matriz.sinRespuesta && <p className="mx-detalle mal">La matriz empezó a generarse {hace(matriz.actualizadoEn)} y no ha habido más avisos. Puede haberse interrumpido.</p>}
      {matriz.detalle && matriz.estado === 'error' && <p className="mx-detalle mal">{mensajeDelCurso(matriz.detalle)}</p>}
      {guionesViejos && !generandoMat && <p className="mx-detalle mal">Esta matriz apunta a guiones que ya no son los de la unidad (los guiones se generaron de nuevo). Use «Volver a generar» para rehacerla con los actuales; si no, los recursos H5P saldrían del contenido anterior.</p>}
      {confirmar && (
        <div className="mx4-conf" role="alertdialog" aria-label="Confirmar nueva generación">
          <p><b>¿Volver a generar la matriz de la Unidad {unidad}?</b> La actual irá a la papelera de Drive y se perderán los cambios hechos a mano en ella.{yaGenerados > 0 && (yaGenerados === 1 ? ' El recurso ya generado de esta unidad volverá a «Por generar» y habrá que generarlo de nuevo.' : ' Los ' + yaGenerados + ' recursos ya generados de esta unidad volverán a «Por generar» y habrá que generarlos de nuevo.')}</p>
          <button type="button" className="btn sm danger" disabled={ocupado || h5pCorriendo} onClick={() => { setConfirmar(false); lanzar([unidad], true) }}>Sí, volver a generar</button>
          <button type="button" className="btn sec sm" onClick={() => setConfirmar(false)}>Cancelar</button>
        </div>
      )}

      {/* El avance y la lista de recursos H5P se ven en la fase «Recursos H5P»; en la de matrices no se repiten. */}
      {conteo.total > 0 && fase === 2 && (
        <div className="mx4-paso mx4-rec">
          <div className="mx4-fila-h5p">
            <span className={'mx4-ic ' + (completa ? 'ok' : 'n')} aria-hidden="true">2</span>
            <div className="mx4-paso-tx">
              <b>Recursos H5P</b>
              <span className="mx4-cifra" role="status"><strong>{generados}</strong> de {conteo.total} generados{alDia > 0 && <em className="mx4-cifra-rv ok">{alDia} {(auditoria ? 'publicado' : 'aprobado') + (alDia === 1 ? '' : 's')}</em>}{conteo.actividades > 0 && <em className="mx4-cifra-rv">{conteo.actividades} son actividades</em>}{conteo.deVideo > 0 && <em className="mx4-cifra-rv vid">{conteo.deVideo} {conteo.deVideo === 1 ? 'es actividad de un video' : 'son actividades de videos'}</em>}{nRev > 0 && <em className="mx4-cifra-rv">{nRev} por revisar</em>}{nPub > 0 && <em className="mx4-cifra-rv">{nPub} por publicar</em>}{conteo.enCola > 0 && <em className="mx4-cifra-rv">{conteo.enCola} en cola</em>}{esperan > 0 && <em className="mx4-cifra-rv gris">{esperan} sin plantilla</em>}{conteo.ERROR > 0 ? ' · ' + conteo.ERROR + ' con error' : ''}</span>
            </div>
            {nRev + nPub > 0 && <button type="button" className="mx4-cta-b" disabled={todos && filtro === 'revisar'} onClick={() => { setTodos(true); setFiltro('revisar') }} title="Los textos ya se generaron y están en Praxia, todavía sin publicar. Revíselos, corrija lo que haga falta con «Editar textos» y apruebe para publicarlos en Drive.">{todos && filtro === 'revisar' ? 'Están aquí abajo ↓' : 'Revisar ahora'}</button>}
            {nRev + nPub === 0 && esperan > 0 && elegir && <button type="button" className="mx4-cta-b" disabled={todos && filtro === 'pendientes'} onClick={() => { setTodos(true); setFiltro('pendientes') }} title="Cada recurso se genera al elegirle su plantilla">{todos && filtro === 'pendientes' ? 'Están aquí abajo ↓' : 'Elegir plantillas'}</button>}
            <button type="button" className="mx4-ver" aria-expanded={todos} onClick={() => setTodos(!todos)}>
              {todos ? 'Ocultar recursos' : 'Ver recursos (' + conteo.total + ')'}
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ transform: todos ? 'rotate(180deg)' : 'none' }}><path d="M6 9l6 6 6-6" /></svg>
            </button>
          </div>
          <div className="mx4-barra" role="img" aria-label={generados + ' generados de ' + conteo.total + ', ' + alDia + (auditoria ? ' publicados' : ' aprobados')}>
            <i className="ok" style={{ width: (alDia / conteo.total) * 100 + '%' }} />
            {nRev + nPub > 0 && <i className="prev" style={{ width: ((nRev + nPub) / conteo.total) * 100 + '%' }} />}
            {conteo.ERROR > 0 && <i className="er" style={{ width: (conteo.ERROR / conteo.total) * 100 + '%' }} />}
          </div>
          {todos && (
            <div className="mx4-lista-w">
              <div className="mx4-filtros" role="tablist" aria-label="Filtrar recursos">
                {[['todos', 'Todos', conteo.total], ['revisar', 'Por revisar', nRev + nPub], ['generados', auditoria ? 'Publicados' : 'Aprobados', alDia], ['pendientes', 'Por generar', conteo.total - conteo.GENERADO - (conteo.POR_REVISAR || 0)]].map(([k, t, n]) => (
                  <button key={k} type="button" role="tab" aria-selected={filtro === k} className={'mx4-f ' + k + (filtro === k ? ' on' : '')} onClick={() => setFiltro(k)}>{t} <b>{n}</b></button>
                ))}
              </div>
              <ul className="mx4-lista">{(() => {
                const cod = (r) => String(r.codigo || r.id || '')
                const pos = (r) => { const x = /-([RA])(\d+)$/i.exec(cod(r)); return x ? Number(x[2]) : Infinity }
                const esAct = (r) => /-T\d+-A\d+$/i.test(cod(r))
                const clave = (r) => cod(r).replace(/-[RA](\d+)$/i, '').toUpperCase() + '|' + pos(r)
                const mk = (r, extra) => <Fila key={r.id} r={r} editar={editar} aprobar={aprobar} regenerar={regenerar} elegir={elegir} bloqueado={bloqueado} puedePublicar={puedePublicar} soloLectura={soloLectura} conAuditoria={!!auditoria} {...extra} />
                const pres = filas.filter((r) => /-PRES$/i.test(cod(r)))
                const resto = filas.filter((r) => !/-PRES$/i.test(cod(r)))
                const recs = resto.filter((r) => !esAct(r))
                const acts = resto.filter(esAct)
                const dueño = new Set(recs.map(clave))
                const hijas = {}
                acts.forEach((a) => { if (dueño.has(clave(a))) (hijas[clave(a)] = hijas[clave(a)] || []).push(a) })
                // Recursos por posición numérica (R1, R2…); las actividades sueltas (sin su recurso) van como filas normales.
                const items = [...recs, ...acts.filter((a) => !dueño.has(clave(a)))].sort((a, b) => temaDe(a) - temaDe(b) || pos(a) - pos(b) || (esAct(a) - esAct(b)) || cod(a).localeCompare(cod(b), undefined, { numeric: true }))
                const out = []
                if (pres.length) out.push(<li key="pres" className="mx4-tema">Presentación de la unidad</li>, ...pres.map((r) => mk(r)))
                let ult = null
                items.forEach((r) => {
                  const t = temaDe(r)
                  if (t !== ult) { ult = t; out.push(<li key={'tema-' + t} className="mx4-tema">{t === 0 ? 'Sin tema' : 'Tema ' + t}</li>) }
                  out.push(mk(r, esAct(r) ? { etiqueta: true } : {}))
                  ;(hijas[clave(r)] || []).forEach((a) => { if (!esAct(r)) out.push(mk(a, { hija: true, etiqueta: true })) })
                })
                return out
              })()}</ul>
            </div>
          )}
        </div>
      )}
      {fase === 2 && auditoria && <FranjaUnidad u={auditoria.unidades.find((x) => x.unidad === unidad)} auditoria={auditoria} puede={auditoria.puede && !soloLectura} enviar={enviarAuditoria} chat={auditoria.puede && !soloLectura ? chatAuditoria(unidad) : undefined} />}
    </article>
  )
}

// Lo que la corrida en curso planificó y todavía no empezó se muestra «en cola» desde el primer momento, para saber cuántos faltan. Si ya tenía algo generado (se puso en
// PENDIENTE en la matriz), se avisa que se regenerará.
function marcarEnCola(data) {
  const e = (data.ejecuciones || []).find((x) => x.etapa === 'h5p')
  if (!e || e.estado !== 'en_curso' || e.sinRespuesta || !e.plan || !Array.isArray(e.plan.aGenerarClaves) || !e.plan.aGenerarClaves.length) return data
  const codigos = new Set(), ids = new Set()
  e.plan.aGenerarClaves.forEach((k) => { if (k.codigo) codigos.add(k.codigo); else ids.add(k.id) })
  // Un recurso del plan que ya cambió de estado DESPUÉS de empezar la corrida ya se procesó en ella (no está en cola ni «se regenerará»).
  const inicio = Date.parse(e.iniciadoEn) || 0
  const yaHecho = (r) => r.estado !== 'PENDIENTE' && inicio && (Date.parse(r.actualizadoEn) || 0) >= inicio
  return { ...data, recursos: data.recursos.map((r) => (r.estado !== 'EN_PROCESO' && !yaHecho(r) && (codigos.has(r.codigo) || (!r.codigo && ids.has(r.id))) ? { ...r, enCola: true, regenera: r.estado !== 'PENDIENTE' } : r)) }
}

// matricesDocente: el docente dueño (en solo lectura para los H5P) sí puede generar y rehacer las matrices de su curso.
export default function MatricesH5P({ s, propietario, soloLectura = false, matricesDocente = false, conPresentacion = true }) {
  const [confirmar, dialogo] = useConfirmar()
  const [pedirRegenerar, dialogoRegenerar] = usePedirRegenerar()
  descargaEntregable = async (r) => {
    const resp = await fetch(RUTA_API + conPropietario('/proyectos/' + encodeURIComponent(s.id) + '/pipeline/recursos/' + encodeURIComponent(r.id) + '/h5p?parte=entregable', propietario), { method: 'POST', credentials: 'same-origin', headers: { 'x-ova': '1' } })
    if (!resp.ok) { let d = null; try { d = await resp.json() } catch { /* sin cuerpo */ } throw new Error((d && mensajeDelCurso(d.error)) || 'No se pudo armar el entregable.') }
    const cd = resp.headers.get('content-disposition') || ''
    const m = /filename\*=UTF-8''([^;]+)/i.exec(cd) || /filename="?([^";]+)"?/i.exec(cd)
    let nombre = ''
    try { nombre = m ? decodeURIComponent(m[1]) : '' } catch { nombre = m ? m[1] : '' }
    if (!nombre) nombre = String(r.codigo || r.id).replace(/[^A-Za-z0-9_-]+/g, '_') + '.1-ENTREGABLE.html'
    const url = URL.createObjectURL(await resp.blob())
    const a = document.createElement('a')
    a.href = url; a.download = nombre
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 10000)
  }
  const api = (metodo, ruta, cuerpo) => apiBase(metodo, conPropietario(ruta, propietario), cuerpo) // con propietario: el diseñador actúa en nombre del dueño del curso
  const [d, setD] = useState(null)
  const [error, setError] = useState('') // de una acción: se queda hasta que la persona lo cierre o la repita
  const [errorCarga, setErrorCarga] = useState('') // de la consulta: se borra al cargar bien
  const [cargando, setCargando] = useState(false)
  const [, tic] = useState(0)
  const [lanzando, setLanzando] = useState(false)
  const [aviso, setAviso] = useState('')
  const [faseSel, setFaseSel] = useState(null) // fase elegida a mano (1 = Matrices, 2 = Recursos H5P, 3 = Presentación de tema); null = la que corresponde al estado
  const [yaEnCurso, setYaEnCurso] = useState(0) // el servidor dijo que ya hay una generación en marcha
  const [enviadas, setEnviadas] = useState([]) // unidades cuya matriz se pidió hace poco
  // Matrices por UNIDAD: unidades distintas se piden por separado sin esperar a las demás. lanzandoU: pedido en curso (incluye la preparación del curso);
  // pedidasU: unidad → cuándo se pidió (hasta que n8n avise el inicio o el resultado).
  const [lanzandoU, setLanzandoU] = useState([])
  const [pedidasU, setPedidasU] = useState({})
  // Aprobar = pedir a n8n que arme el .h5p y lo suba a Drive; si ya estaba publicado, reemplaza el contenido del mismo archivo. Lanza el error para que quien llama lo muestre.
  // Con una corrección del auditor pendiente se pregunta si ya se le devuelve. devolver: true o false si ya se preguntó (varios a la vez).
  // Siempre se pregunta antes de publicar, una sola vez; confirmado: ya se preguntó (tenía una alerta).
  const aprobarRecurso = async (r, { devolver, confirmado = false } = {}) => {
    let vuelve = devolver === true && porDevolver(r)
    if (devolver === undefined && porDevolver(r) && d && d.auditoria && d.auditoria.puede && !soloLectura) {
      const dec = await confirmar(preguntaDevolver(r))
      if (!dec) return false
      vuelve = dec === true
    } else if (r.estado === 'GENERADO' && !(await confirmar({ titulo: '¿Volver a publicar el recurso?', texto: (r.actividadVideo ? 'La actividad de este video' : 'Este recurso') + ' ya se publicó en Drive. Se reemplazará el contenido del mismo archivo (no se crea un duplicado).', tono: 'aviso', textoConfirmar: 'Aprobar y publicar' }))) return false
    else if (r.estado !== 'GENERADO' && devolver === undefined && !confirmado && !(await confirmar({ titulo: '¿Aprobar y publicar ' + (r.codigo || r.id) + '?', texto: r.actividadVideo ? 'Se publica solo la actividad, no el video: se arma su ' + formatoDe(r) + ' y se sube a Drive.' : 'Se arma el ' + formatoDe(r) + ' y se sube a Drive.' + (r.sinPlantillaActividad ? '\nLleva actividad y todavía no se le ha elegido plantilla: saldrá sin ella.' : ''), icono: IconoEnviar, textoConfirmar: 'Aprobar y publicar' }))) return false
    // Voz de la indicación: si el texto cambió desde que se generó su voz, se pregunta si se genera de nuevo (gasta ElevenLabs) o se publica con la anterior.
    // Se consulta el estado vigente (el de la lista puede ser anterior a una edición recién guardada).
    const vozVigente = r.voz && r.voz.aplica ? await api('GET', '/proyectos/' + encodeURIComponent(s.id) + '/pipeline/recursos/' + encodeURIComponent(r.id) + '/voz').catch(() => null) : null
    const regenerarVoz = !!((vozVigente && vozVigente.resumen ? vozVigente.resumen.cambio : r.voz && r.voz.cambio)) && (await confirmar({ titulo: '¿Generar de nuevo la voz?', texto: 'La indicación de la actividad cambió desde que se generó su voz con ElevenLabs. Puede generarla de nuevo con el texto actual o publicar con la voz anterior (que leerá el texto viejo).', tono: 'aviso', textoConfirmar: 'Generar la voz de nuevo', textoCancelar: 'Usar la voz anterior' })) === true
    await api('POST', '/proyectos/' + encodeURIComponent(s.id) + '/pipeline/recursos/' + encodeURIComponent(r.id) + '/aprobar', { regenerar_voz: regenerarVoz })
    if (vuelve) {
      try { await api('POST', '/auditoria-unidades/proyectos/' + encodeURIComponent(s.id) + '/recursos/' + encodeURIComponent(r.id) + '/corregida', {}); avisarDevuelto(r, { publicado: true }) }
      catch (e) { cargar(); throw new Error('Se está publicando, pero no se pudo devolver al auditor: ' + (e.message || 'error') + ' Devuélvalo desde «Responder al auditor».') }
    }
    setAviso('Se aprobó ' + (r.actividadVideo ? 'la actividad de ' : '') + (r.codigo || r.id) + '. Se está armando el ' + formatoDe(r) + ' y subiéndolo a Drive; aparecerá como Aprobado en unos instantes.')
    cargar()
    return vuelve ? 'devuelto' : true
  }
  // Regenerar = crear de nuevo con la misma plantilla; queda un borrador «Por revisar» y publicarlo reemplaza el archivo ya publicado.
  const marcarRegenerando = (codigos, encolado) => setD((x) => x && ({ ...x, recursos: x.recursos.map((r) => (codigos.includes(r.codigo) ? (encolado ? { ...r, enColaRegenerar: true } : { ...r, estado: 'EN_PROCESO', conContenido: r.actividadVideo || pasaSinPlantillas(r) ? r.conContenido : true, sinRespuesta: false }) : r)) }))
  const regenerarRecurso = async (r, selFijo, parte) => {
    const sel = selFijo !== undefined ? selFijo : r.actividadVideo && !r.conContenido ? null : await pedirRegenerar(r, () => api('GET', '/proyectos/' + encodeURIComponent(s.id) + '/pipeline/recursos/' + encodeURIComponent(r.id) + '/contenido'), REDISENAR_CON_CLAUDE) // undefined = canceló; null = todo (la actividad de un video que aún no existe se pide completa, sin preguntar)
    if (sel === undefined) return false
    if (sel && sel.claude) { // «Rediseñar con Claude»: borrador aparte con el contenido de este recurso; abre el taller (chat) sin regenerar nada
      const c = await api('GET', '/proyectos/' + encodeURIComponent(s.id) + '/pipeline/recursos/' + encodeURIComponent(r.id) + '/contenido')
      const act = (parte === 'actividad' || r.actividadVideo) && c.actividad && c.actividad.plantilla && c.actividad.contenido ? c.actividad : null // desde la pestaña Actividad se rediseña el entregable, con su propia plantilla
      const t = await api('POST', '/taller-plantillas', { nombre: r.codigo + (act ? '.1 ' + (r.actividadVideo && !r.actividadEntregable ? 'Actividad' : 'Entregable') : '') + ' · ' + (r.titulo || 'recurso').slice(0, 50), base: act ? act.plantilla : r.plantilla, recurso: r.codigo, contenido: act ? act.contenido : c.contenido, proyecto: s.id, recursoId: r.id, parte: act ? 'actividad' : 'recurso', ...(propietario ? { propietario } : {}), version: { actualizadoEn: c.actualizadoEn ? String(c.actualizadoEn) : null, editadoEn: (act ? c.actividadEditadoEn : c.editadoEn) || '' } })
      window.dispatchEvent(new CustomEvent('praxia:taller', { detail: { id: t.id, propietario: propietario || null } }))
      return false
    }
    const resp = await api('POST', '/proyectos/' + encodeURIComponent(s.id) + '/pipeline/h5p', { regenerar: [itemRegenerar(r.codigo, sel)] })
    if (resp && resp.encolado) setAviso((r.actividadVideo ? 'La actividad de ' : '') + r.codigo + ' quedó en cola para ' + (r.actividadVideo && !r.conContenido ? 'generar' : 'regenerar') + ': empieza apenas termine la corrida en curso (' + resp.en_cola + (resp.en_cola === 1 ? ' recurso' : ' recursos') + ' en cola).')
    else {
      setLanzadoEn(Date.now()); setYaEnCurso(0); setEnviadas([])
      setAviso((r.actividadVideo ? 'Generando la actividad… ' : 'Regenerando… ') + r.codigo + ' aparecerá como «Por revisar» cuando termine.')
    }
    marcarRegenerando([r.codigo], !!(resp && resp.encolado))
    cargar()
    return true
  }
  // Regenerar varios recursos elegidos en el editor: un solo envío; si hay corrida en curso el servidor los encola.
  const regenerarVarios = async (codigos) => {
    const resp = await api('POST', '/proyectos/' + encodeURIComponent(s.id) + '/pipeline/h5p', { regenerar: codigos })
    if (resp && resp.encolado) setAviso(codigos.length + ' recursos quedaron en cola para regenerar: empiezan apenas termine la corrida en curso.')
    else { setLanzadoEn(Date.now()); setYaEnCurso(0); setEnviadas([]); setAviso('Regenerando ' + codigos.length + ' recursos… aparecerán como «Por revisar» cuando terminen.') }
    marcarRegenerando(codigos, !!(resp && resp.encolado))
    cargar()
    return { encolado: !!(resp && resp.encolado) }
  }
  // Quitar de la cola de regenerar lo que aún espera (lo que ya empezó a generarse no se puede cancelar): devuelve { quitados, noEstaban }.
  const quitarDeCola = async (codigos) => {
    const resp = await api('DELETE', '/proyectos/' + encodeURIComponent(s.id) + '/pipeline/cola-regenerar', { codigos })
    await cargar()
    return { quitados: (resp && resp.quitados) || [], noEstaban: (resp && resp.noEstaban) || [] }
  }
  // Regenerar todo el curso: manda los códigos desactualizados; n8n omite lo que pase de su máximo por corrida y Praxia restaura esos (AvisoTope avisa cuántos quedan).
  const regenerarDesactualizados = async () => {
    const x = soloDesactualizados(d)
    if (!x || !x.total) return
    const costo = x.costoEstimadoUsd == null ? null : Number(x.costoEstimadoUsd) || 0 // el servidor solo lo envía a administradores
    if (!(await confirmar({ titulo: x.total === 1 ? '¿Regenerar este recurso?' : '¿Regenerar estos ' + x.total + ' recursos?', texto: 'Se regenerarán ' + x.total + (x.total === 1 ? ' recurso' : ' recursos') + ' desde cero, con su actividad y su bibliografía (si la tienen). Los demás recursos del curso no se tocan.' + (costo == null ? '' : '\nCosto estimado: ≈ US$ ' + costo.toFixed(2) + ' (es una estimación).') + '\nSe perderán las ediciones hechas a mano; cada archivo .h5p publicado se reemplazará solo cuando usted vuelva a aprobarlo.', tono: 'peligro', textoConfirmar: 'Regenerar' }))) return
    setError('')
    try {
      const resp = await api('POST', '/proyectos/' + encodeURIComponent(s.id) + '/pipeline/h5p', { regenerar: x.codigos })
      if (resp && resp.encolado) setAviso(x.total + ' recursos quedaron en cola para regenerar: empiezan apenas termine la corrida en curso.')
      else {
        setLanzadoEn(Date.now()); setYaEnCurso(0); setEnviadas([])
        setAviso('Regenerando ' + x.total + ' recursos… aparecerán como «Por revisar» cuando terminen.')
      }
      marcarRegenerando(x.codigos, !!(resp && resp.encolado))
      cargar()
    } catch (e) { setError(e.message || 'No se pudieron regenerar los recursos.') }
  }
  // Completar actividades y bibliografías: regenera SOLO la parte que falta de cada recurso (el texto y las imágenes no se tocan).
  const completarFaltantes = async () => {
    const lista = (d && d.completar) || []
    if (!lista.length) return
    const rot = { actividad: 'actividad', bibliografia: 'bibliografía' }
    const items = lista.slice(0, 40).map((x) => x.codigo + ': falta ' + x.falta.map((p) => rot[p] || p).join(' y ') + (x.video ? ' (es un video)' : ''))
    if (lista.length > 40) items.push('… y ' + (lista.length - 40) + ' más')
    if (!(await confirmar({ titulo: '¿Completar actividades y bibliografías?', texto: 'Es para todo el curso (' + porUnidad(lista) + ').\nSe generará solo lo que falta en ' + lista.length + (lista.length === 1 ? ' recurso' : ' recursos') + '. El texto y las imágenes no cambian.\nAl terminar, cada recurso quedará «Por revisar» y deberá aprobarlo de nuevo para publicarlo.', items, textoConfirmar: 'Completar' }))) return
    setError('')
    try {
      const resp = await api('POST', '/proyectos/' + encodeURIComponent(s.id) + '/pipeline/completar')
      if (resp && resp.encolado) setAviso(lista.length + ' recursos quedaron en cola para completarse: empiezan apenas termine la corrida en curso.')
      else {
        setLanzadoEn(Date.now()); setYaEnCurso(0); setEnviadas([])
        setAviso('Completando ' + lista.length + ' recursos… aparecerán como «Por revisar» cuando terminen.')
      }
      marcarRegenerando(lista.map((x) => x.codigo), !!(resp && resp.encolado))
      cargar()
    } catch (e) { setError(e.message || 'No se pudo completar el curso.') }
  }
  // Volver a publicar lo ya aprobado: reenvía a Drive los recursos «Generado» con enlace (y sus entregables aparte).
  const [republicando, setRepublicando] = useState(false)
  const republicarTodo = async () => {
    setRepublicando(true); setError(''); setAviso('')
    try {
      // Se consulta antes de preguntar: otra persona pudo editar un recurso desde que se cargó esta pantalla.
      const x = marcarEnCola(await api('GET', '/proyectos/' + encodeURIComponent(s.id) + '/pipeline'))
      setD(x)
      const publicados = x.recursos.filter((r) => r.estado === 'GENERADO' && enlacePublicado(r))
      const fuera = publicados.filter((r) => r.cambiosSinAprobar).map((r) => r.codigo || r.id)
      const n = publicados.length - fuera.length
      if (!n) { if (fuera.length) setAviso('No hay nada para volver a publicar: lo publicado tiene cambios sin publicar (' + fuera.join(', ') + ').'); return }
      if (!(await confirmar({ titulo: '¿Volver a publicar lo aprobado?', texto: 'Se ' + (n === 1 ? 'volverá a publicar en Drive 1 recurso ya aprobado (y su entregable aparte, si lo tiene).' : 'volverán a publicar en Drive ' + n + ' recursos ya aprobados (y sus entregables aparte).') + '\nSus imágenes y audios pasan a la carpeta ordenada del curso, sin espacios, tildes ni ñ.' + (fuera.length ? '\nSe ' + (fuera.length === 1 ? 'queda 1 por fuera porque tiene' : 'quedan ' + fuera.length + ' por fuera porque tienen') + ' cambios sin publicar (publíquelos uno por uno):' : ''), items: fuera.map((c) => ({ texto: c, icono: IconoEditar })), tono: 'aviso', textoConfirmar: 'Volver a publicar' }))) return
      const resp = await api('POST', '/proyectos/' + encodeURIComponent(s.id) + '/pipeline/republicar', {})
      const errs = (resp && resp.errores) || []
      const min = Math.max(1, Math.ceil(((resp && resp.segundos) || 0) / 60))
      setAviso((resp && (resp.enviados || 0) + (resp.entregables || 0) === 1 ? 'Se está enviando ' : 'Se están enviando ') + ((resp && resp.enviados) || 0) + (resp && resp.enviados === 1 ? ' recurso y ' : ' recursos y ') + ((resp && resp.entregables) || 0) + (resp && resp.entregables === 1 ? ' entregable' : ' entregables') + ', de uno en uno (unos ' + min + ' min). Cada uno queda «En cola para publicar» hasta que sale su orden.' + (errs.length ? ' No se enviaron: ' + errs.map((x) => x.codigo + ' (' + x.error + ')').join('; ') : '') + (resp && resp.sinAprobar && resp.sinAprobar.length ? ' Quedaron por fuera por tener cambios sin publicar: ' + resp.sinAprobar.join(', ') + '.' : ''))
      cargar()
    } catch (e) { setError(e.message || 'No se pudo volver a publicar.') } finally { setRepublicando(false) }
  }
  // Curso que pasa sin plantillas (lib/sin-plantillas.js): cada recurso espera a que se le elija la suya, y al elegirla se genera.
  const sinPl = !!(d && d.sinPlantillas && d.sinPlantillas.activo)
  const [eligiendo, setEligiendo] = useState(null) // { r, act }: a qué recurso se le elige (act: la de su actividad)
  const yaElegida = (x) => {
    const { r, act } = eligiendo, g = x.regeneracion, dicho = avisoElegida(r, act, x)
    setEligiendo(null)
    setError(dicho.tipo === 'ok' ? '' : dicho.texto); setAviso(dicho.tipo === 'ok' ? dicho.texto : '')
    if (g && g.lanzada) {
      if (!g.encolado) { setLanzadoEn(Date.now()); setYaEnCurso(0); setEnviadas([]) }
      marcarRegenerando(g.codigos || [r.codigo], !!g.encolado)
    }
    cargar()
  }
  const [cambiandoEx, setCambiandoEx] = useState(false)
  const alCambiarExcepcion = async (activo) => {
    try {
      const dicho = await cambiarExcepcion({ confirmar, api, id: s.id, activo, alEmpezar: () => { setCambiandoEx(true); setError(''); setAviso('') } })
      if (dicho) { setAviso(dicho); await cargar() }
    } catch (e) { setError(e.message || 'No se pudo cambiar la excepción del curso.') }
    setCambiandoEx(false)
  }
  const regenerarDesdeFila = async (r) => { setError(''); try { await regenerarRecurso(r) } catch (e) { setError(e.message || 'No se pudo regenerar el recurso.') } }
  const aprobarDesdeFila = async (r) => {
    setError('')
    if (r.alertaActividad) {
      const dec = await confirmar({ titulo: r.actividadVideo ? 'Esta actividad tiene una alerta' : 'Este recurso tiene una alerta', texto: avisoActividad(r.alertaActividad, !!r.tieneActividad || !!r.actividadVideo).texto + (r.actividadVideo || r.tieneActividad ? '\nSi la aprueba ahora, se publicará la actividad que ya tenía. Lo' : '\nSi lo aprueba ahora, se publicará sin actividad. Lo') + ' recomendable es abrir el recurso y generar la actividad o, si le falta algo al guion, pedir la corrección al docente.', tono: 'aviso', textoConfirmar: 'Abrir el recurso', textoSecundario: 'Aprobar de todas formas' })
      if (!dec) return
      if (dec === true) { setEditando(r); return }
    }
    try { await aprobarRecurso(r, { confirmado: !!r.alertaActividad }) } catch (e) { setError(e.message || 'No se pudo aprobar el recurso.') } }
  const [editando, setEditando] = useState(null) // recurso abierto en el editor de textos
  const [parteEd, setParteEd] = useState(() => leerHash('parte')) // parte abierta en el editor (queda en la dirección)
  const hashLeido = useRef(false)
  // Recargar la página no saca del editor: la dirección guarda el recurso (?r=código) y la parte (&parte=); al llegar la lista se vuelve a abrir.
  useEffect(() => {
    if (hashLeido.current || !d) return
    hashLeido.current = true
    const k = leerHash('r')
    const r = k && d.recursos.find((x) => (x.codigo || x.id) === k && enEditor(x))
    if (r) setEditando(r); else if (k) ponerHash({ r: '', parte: '' })
  }, [d])
  useEffect(() => {
    if (!hashLeido.current && !editando) return // todavía no se leyó la dirección: no se borra
    ponerHash(editando && !editando.esperando ? { r: editando.codigo || editando.id, parte: parteEd !== 'recurso' ? parteEd : '' } : { r: '', parte: '' })
  }, [editando, parteEd])
  const [lanzadoEn, setLanzadoEn] = useState(0) // hasta que n8n avise del inicio pasan unos segundos: mientras tanto se sigue refrescando

  const cargar = useCallback(async () => {
    setCargando(true)
    try { setD(marcarEnCola(await api('GET', '/proyectos/' + encodeURIComponent(s.id) + '/pipeline'))); setErrorCarga('') } catch (e) { setErrorCarga(e.message || 'No se pudo cargar.') }
    setCargando(false)
  }, [s.id])
  useEffect(() => { cargar() }, [cargar])

  // Auditoría de unidades: el diseñador envía cada tema terminado al auditor del curso.
  const [enviandoU, setEnviandoU] = useState(null) // { unidad, tema, nivel, opciones }: lo que se está por enviar
  const [filtroEd, setFiltroEd] = useState('') // con qué filtro se abre la lista del editor
  const [chatU, setChatU] = useState(() => chatDeHash(leerHash('chat'))) // { unidad, nivel } del chat abierto (se puede llegar desde una notificación)
  useEffect(() => { ponerHash({ chat: '' }) }, [])
  const rutaAud = (n) => '/auditoria-unidades/proyectos/' + encodeURIComponent(s.id) + '/unidades/' + n
  const chatDe = (n, nivel) => ({ rol: 'disenador', nivel, propietario, proyecto: s.id, unidad: n })
  const enviarAuditoria = async (nota) => { setError(''); setAviso(''); try { await api('POST', rutaAud(enviandoU.unidad) + '/enviar', nota) } finally { cargar() } }
  useAlCambiarMensajes(() => cargar())
  useAlNotificar((n) => { if (n.para === 'disenador' && n.proyecto_id === s.id && (!propietario || n.propietario_id === propietario)) cargar() })

  // Las unidades pedidas ya tienen su resultado (matriz lista o con error, avisado DESPUÉS de pedirla): no hay nada más que esperar,
  // aunque no hayan pasado los 2 minutos de margen que se dan para que n8n avise del inicio.
  // Cada unidad se compara con SU propio pedido (pedidasU): antes se usaba el último pedido para todas y una unidad pedida antes
  // y ya terminada seguía contando, así que al pedir la 3 el aviso decía «Generando las matrices de las unidades 1, 2, 3».
  const terminadaU = (n) => {
    const m = d && d.matrices.find((x) => x.unidad === n)
    return !!m && m.estado !== 'generando' && new Date(m.actualizadoEn).getTime() >= (pedidasU[n] || lanzadoEn) - 15000
  }
  const enviadasVivas = enviadas.filter((n) => !terminadaU(n))
  const pedidasTerminadas = !!d && enviadas.length > 0 && lanzadoEn > 0 && enviadasVivas.length === 0
  const lanzadoReciente = !pedidasTerminadas && ((lanzadoEn > 0 && Date.now() - lanzadoEn < 120000) || (yaEnCurso > 0 && Date.now() - yaEnCurso < 600000))
  const enProgreso = lanzadoReciente || !!d && (d.matrices.some((m) => m.estado === 'generando' && !m.sinRespuesta) || d.ejecuciones.some((e) => e.estado === 'en_curso' && !e.sinRespuesta) || d.republicandoPendientes > 0 || d.recursos.some((r) => (r.publicando && !r.publicandoSinRespuesta) || r.enColaPublicar || r.estado === 'EN_PROCESO' && !r.sinRespuesta || r.enColaRegenerar))
  // Mientras algo esté en proceso se refresca solo (consulta a Praxia, no a n8n); además, al volver a la pestaña.
  useSondeo(cargar, { activo: enProgreso ? s.id : false, cada: 8000 })
  const sondeando = useRef(false)
  sondeando.current = enProgreso
  useEffect(() => {
    const alVolver = () => { if (document.visibilityState === 'visible' && !sondeando.current) cargar() } // con algo en marcha ya consulta el sondeo
    document.addEventListener('visibilitychange', alVolver)
    const i = setInterval(() => tic((n) => n + 1), 30000) // para que «hace X min» se mantenga al día
    return () => { document.removeEventListener('visibilitychange', alVolver); clearInterval(i) }
  }, [cargar])

  // Actividades que la preparación dejó sin asignar (la matriz se genera igual, pero sin «Actividad usada» en esas filas): se avisan.
  const avisarFaltantes = (avisos) => { if (Array.isArray(avisos) && avisos.length) setError('La matriz se está generando, pero hay actividades sin asignar:\n' + avisos.map((a) => '• ' + mensajeDelCurso(a)).join('\n')) }
  const lanzar = useCallback(async (nums, forzar, conservar) => {
    setLanzandoU((l) => [...new Set([...l, ...nums])]); setError(''); setAviso('')
    try {
      const resp = await api('POST', '/proyectos/' + encodeURIComponent(s.id) + '/pipeline/matrices', { unidades: nums, forzar, ...(conservar ? { conservar: true } : {}) })
      const ahora = Date.now()
      setLanzadoEn(ahora); setYaEnCurso(0); setEnviadas((e) => [...new Set([...e, ...nums])].sort((a, b) => a - b)); setPedidasU((p) => ({ ...p, ...Object.fromEntries(nums.map((n) => [n, ahora])) })); setFaseSel(1)
      setAviso((conservar ? 'Se pidió agregar las actividades a' : forzar ? 'Se pidió volver a generar' : 'Se pidió generar') + (nums.length === 1 ? ' la matriz de la Unidad ' + nums[0] : ' las matrices de las unidades ' + nums.join(', ')) + '. Se está preparando; esta pantalla se actualiza sola.')
      avisarFaltantes(resp && resp.avisos)
      await cargar()
    } catch (e) {
      // 409 con «preparacion: error»: no se pudieron asignar las plantillas y la matriz no se generó (se explica cuáles faltan)
      if (e && e.datos && (e.datos.preparacion === 'error' || e.datos.h5p_en_curso)) setError(mensajeDeError(e))
      else if (e && (e.estado === 409 || /ya se est/i.test(e.message || ''))) { const us = (e.datos && e.datos.unidades) || nums; setPedidasU((p) => ({ ...p, ...Object.fromEntries(us.map((n) => [n, Date.now()])) })); setAviso(e.message) } // no es un fallo: esa unidad ya está en marcha (las demás se pueden pedir)
      else setError(e.message || 'No se pudo lanzar la generación')
    }
    setLanzandoU((l) => l.filter((x) => !nums.includes(x)))
  }, [s.id, cargar])

  // «Actualizar actividades asignadas»: el servidor corre la preparación (sin forzar) y, si no hay pendientes, la matriz con conservar (solo «Actividad usada»).
  const actualizarActividades = async (n) => {
    if (!(await confirmar({ titulo: '¿Actualizar las actividades de la Unidad ' + n + '?', texto: 'Asigna las actividades nuevas o corregidas de la estructura y las escribe en la matriz, sin cambiar estados ni recursos ya generados.\nDespués regenere los recursos afectados.', tono: 'aviso', icono: IconoAviso, textoConfirmar: 'Actualizar actividades' }))) return
    setLanzandoU((l) => [...new Set([...l, n])]); setError(''); setAviso('')
    try {
      const r = await api('POST', '/proyectos/' + encodeURIComponent(s.id) + '/pipeline/actualizar-actividades', { unidad: n })
      const ahora = Date.now()
      setLanzadoEn(ahora); setYaEnCurso(0); setEnviadas((e) => [...new Set([...e, n])].sort((a, b) => a - b)); setPedidasU((p) => ({ ...p, [n]: ahora })); setFaseSel(1)
      setAviso('Actividades de la Unidad ' + n + ' actualizadas (' + ((r && r.preparacion && r.preparacion.asignadas) || 0) + ' recursos con variante asignada). Se está escribiendo «Actividad usada» en la matriz; esta pantalla se actualiza sola. Después regenere los recursos afectados.')
      avisarFaltantes(r && r.matrices && r.matrices.avisos)
      await cargar()
    } catch (e) {
      if (e && e.estado === 409 && e.datos && e.datos.ya) { setPedidasU((p) => ({ ...p, [n]: Date.now() })); setAviso(e.message) }
      else setError(e.message || 'No se pudieron actualizar las actividades de la unidad ' + n + '.')
    }
    setLanzandoU((l) => l.filter((x) => x !== n))
  }

  // «Usar variantes de los guiones»: el servidor lee los guiones de la unidad y, donde indican una plantilla distinta a la asignada, la cambia (todos los cambios juntos);
  // lo ya generado se regenera completo con la plantilla nueva. Responde por código: cambiada / igual / omitida + motivo.
  const usarVariantesGuiones = async (n) => {
    if (!(await confirmar({ titulo: '¿Usar las variantes de los guiones en la Unidad ' + n + '?', texto: 'Se leen los guiones de la unidad y, donde indican una plantilla distinta a la asignada, se cambia la variante.\nLos recursos ya generados se regenerarán completos con la plantilla nueva: se pierden las ediciones hechas a mano y volverán a «Por revisar».', tono: 'peligro', icono: IconoAviso, textoConfirmar: 'Usar variantes de los guiones' }))) return
    setLanzando(true); setError(''); setAviso('')
    try {
      const r = await api('POST', '/proyectos/' + encodeURIComponent(s.id) + '/pipeline/variantes/desde-guiones', { unidad: n })
      const res = (r && r.resultados) || []
      const cambiadas = res.filter((x) => x.resultado === 'cambiada')
      const omitidas = res.filter((x) => x.resultado === 'omitida' && x.motivo !== 'guion_sin_plantilla')
      const g = r && r.regeneracion
      let t = 'Unidad ' + n + ': ' + cambiadas.length + (cambiadas.length === 1 ? ' variante cambiada' : ' variantes cambiadas') + ' (' + cambiadas.map((x) => x.codigo + ' → ' + String(x.hasta).toUpperCase()).join(', ') + '), ' + ((r && r.resumen && r.resumen.iguales) || 0) + ' sin cambio'
      if (omitidas.length) t += ', ' + omitidas.length + ' omitidas: ' + omitidas.slice(0, 6).map((x) => x.codigo + ' (' + mensajeDelCurso(x.mensaje) + ')').join('; ') + (omitidas.length > 6 ? '; …' : '')
      t += '.'
      if (g && g.lanzada) { t += g.encolado ? ' Los ya generados quedaron en cola para regenerarse.' : ' Regenerando los ya generados con la plantilla nueva…'; if (!g.encolado) { setLanzadoEn(Date.now()); setYaEnCurso(0); setEnviadas([]) } marcarRegenerando(g.codigos || [], !!g.encolado) }
      else if (g) t += ' No se pudo lanzar la regeneración (' + (mensajeDelCurso(g.error) || 'error') + '): use «Regenerar» en cada recurso.'
      if (r && r.pendientes && r.pendientes.length) t += ' ' + r.pendientes.join(', ') + ' aún no se generaron: solo se cambió la variante.'
      setAviso(t)
      await cargar()
    } catch (e) { setError(e.message || 'No se pudieron usar las variantes de los guiones de la unidad ' + n + '.') }
    setLanzando(false)
  }

  const lanzarH5p = async (reintentar) => {
    const lista = d.recursos.filter((r) => (reintentar ? r.estado === 'ERROR' : r.estado === 'PENDIENTE' && enEditor(r)) && !espera(r))
    if (!(await confirmar({ titulo: reintentar ? '¿Reintentar los recursos con error de todo el curso?' : '¿Generar los recursos H5P de todo el curso?', texto: 'Es para todo el curso, también las unidades que esté trabajando otra persona.' + (lista.length ? '\n' + (reintentar ? 'Con error' : 'Por generar') + ': ' + porUnidad(lista) + '.' : '') + (porElegir > 0 && !reintentar ? '\nNo se ' + (porElegir === 1 ? 'incluye 1 recurso que todavía no tiene' : 'incluyen ' + porElegir + ' recursos que todavía no tienen') + ' plantilla.' : ''), tono: 'aviso', textoConfirmar: reintentar ? 'Reintentar' : 'Generar H5P' }))) return
    setLanzando(true); setError(''); setAviso('')
    try {
      const resp = await api('POST', '/proyectos/' + encodeURIComponent(s.id) + '/pipeline/h5p', { reintentarErrores: reintentar })
      const deVideos = (resp && resp.actividadesVideo) || 0 // las de los videos esperan a que termine esta corrida; si no quedaba ningún H5P, el servidor ya pidió solo esas (regenerar)
      setLanzadoEn(Date.now()); setYaEnCurso(0); setEnviadas([]); setFaseSel(2)
      const conSuya = sinPl && resp && resp.regenerar ? resp.regenerar.length : 0 // curso que pasa sin plantillas: el servidor pide solo los que ya la tienen
      if (sinPl && resp && resp.encolado) setAviso('Los recursos que ya tienen su plantilla quedaron en cola: se generan apenas termine lo que está en marcha.')
      else setAviso((conSuya ? 'Se ' + (conSuya === 1 ? 'pidió generar 1 recurso, que ya tiene' : 'pidieron ' + conSuya + ' recursos, que ya tienen') + ' su plantilla.' : resp && resp.regenerar ? 'Se pidieron las actividades de los videos (' + resp.regenerar.length + ').' : reintentar ? 'Se pidió reintentar los recursos con error.' : 'Se pidió generar los recursos H5P.') + ' Se está planificando la corrida; el avance aparece aquí y se actualiza solo.' + (deVideos ? ' Las actividades de los videos (' + deVideos + ') se generan al terminar esta corrida.' : ''))
      await cargar()
    } catch (e) { setError(e.message || 'No se pudo lanzar la generación de H5P') }
    setLanzando(false)
  }

  const unidades = useMemo(() => {
    const docs = (s.syllabus.documentos || []).slice().sort((a, b) => a.unidad - b.unidad)
    const nums = new Set(docs.map((x) => x.unidad))
    if (d) { d.matrices.forEach((m) => nums.add(m.unidad)); d.recursos.forEach((r) => { if (r.unidad != null) nums.add(r.unidad) }) }
    return [...nums].sort((a, b) => a - b).map((n) => ({ unidad: n, nombre: ((docs.find((x) => x.unidad === n) || {}).nombre) || '' }))
  }, [s.syllabus.documentos, d])

  const resumen = useMemo(() => {
    if (!d) return null
    const creadas = d.matrices.filter((m) => ['creada', 'omitida', 'reemplazada', 'actualizada'].includes(m.estado)).length
    const h5p = d.recursos.filter(enEditor)
    return { creadas, unidades: unidades.length, h5p: h5p.length, generados: h5p.filter((r) => r.estado === 'GENERADO' && !porPublicar(r)).length, errores: d.recursos.filter((r) => r.estado === 'ERROR').length }
  }, [d, unidades.length])
  const ultimaH5P = d && d.ejecuciones.find((e) => e.etapa === 'h5p')
  const corridaNueva = !!ultimaH5P && ultimaH5P.estado !== 'en_curso' && lanzadoEn > 0 && enviadas.length === 0 && new Date(ultimaH5P.ultimoEventoEn).getTime() >= lanzadoEn - 15000 // la corrida pedida ya terminó
  const puede = (!soloLectura || matricesDocente) && !!(d && d.puedeGenerarMatrices) // los H5P los genera el diseñador; las matrices también el docente mientras tenga el curso
  // Una unidad está ocupada si su pedido va en camino, si su matriz se está generando o si se pidió hace menos de 2 minutos y n8n aún no da el resultado.
  const ocupadaU = (n) => {
    if (lanzandoU.includes(n)) return true
    const m = d && d.matrices.find((x) => x.unidad === n)
    if (m && m.estado === 'generando' && !m.sinRespuesta) return true
    const t = pedidasU[n]
    return !!t && Date.now() - t < 120000 && !(m && m.estado !== 'generando' && new Date(m.actualizadoEn).getTime() >= t - 15000)
  }
  const puedeH5p = !soloLectura && !!(d && d.puedeGenerarH5p)
  const puedePublicar = !soloLectura && !!(d && d.puedePublicar)
  const listas = d ? d.matrices.filter((m) => ['creada', 'omitida', 'reemplazada', 'actualizada'].includes(m.estado) && !m.sinRespuesta).length : 0
  // Solo una corrida de H5P (pedida o en marcha): bloquea «Volver a generar» la matriz. Generar otra matriz no cuenta (h5pOcupado sí la incluye).
  const h5pCorriendo = lanzando || !!(d && d.ejecuciones.some((e) => e.etapa === 'h5p' && e.estado === 'en_curso' && !e.sinRespuesta))
  const h5pOcupado = lanzando ||lanzandoU.length > 0 || (lanzadoReciente && !corridaNueva) || !!(d && d.ejecuciones.some((e) => e.etapa === 'h5p' && e.estado === 'en_curso' && !e.sinRespuesta))
  const conError = d ? d.recursos.filter((r) => r.estado === 'ERROR').length : 0
  const porAprobar = d ? d.recursos.filter((r) => r.estado === 'POR_REVISAR' && enEditor(r)).length : 0, porSubir = d ? d.recursos.filter((r) => porPublicar(r) && enEditor(r)).length : 0
  const porRevisarTotal = porAprobar + porSubir // lo mismo que cuenta «Por revisar» en el editor
  // Recursos (y actividades de videos) con contenido que ya se puede abrir en el editor: primero los por revisar, (y los que falta publicar), luego los que dieron error y al final los publicados
  const turno = (r) => (esperaRevision(r) ? 0 : r.estado === 'ERROR' ? 1 : 2)
  const editables = d ? d.recursos.filter((r) => enEditor(r) && r.conContenido && ['POR_REVISAR', 'ERROR', 'GENERADO'].includes(r.estado)).sort((a, b) => turno(a) - turno(b) || (a.unidad || 0) - (b.unidad || 0) || String(a.codigo || a.id).localeCompare(String(b.codigo || b.id))) : []
  const h5pActivo = !!d && (lanzadoReciente || d.recursos.some((r) => enEditor(r) && (r.estado === 'EN_PROCESO' || r.enCola)))
  const ESPERA = { id: '__espera', codigo: 'Editor de recursos', titulo: 'Esperando que se genere el primero', conContenido: false, estado: 'PENDIENTE', esperando: true }
  useEffect(() => { if (editando && editando.esperando && editables.length > 0) setEditando(editables[0]) }, [editando, editables.length]) // eslint-disable-line react-hooks/exhaustive-deps
  const porHacer = d ? d.recursos.filter((r) => r.estado === 'PENDIENTE' && enEditor(r)) : []
  const pendientes = porHacer.length, pendientesVideo = porHacer.filter((r) => r.actividadVideo).length
  const enEspera = porHacer.filter(espera).sort((a, b) => (a.unidad || 0) - (b.unidad || 0) || temaDe(a) - temaDe(b) || String(a.codigo || a.id).localeCompare(String(b.codigo || b.id), undefined, { numeric: true }))
  const porElegir = enEspera.length, listos = pendientes - porElegir // sin plantillas: los que esperan la suya no entran en «Generar H5P»
  const elegir = sinPl && puedeH5p && puedePublicar ? (r, act) => { setError(''); setAviso(''); setEligiendo({ r, act }) } : undefined
  const aprobadas = new Set((s.syllabus.documentos || []).filter((x) => x.aprobado).map((x) => x.unidad))
  const faltan = d ? unidades.map((u) => u.unidad).filter((n) => aprobadas.has(n) && (() => { const m = d.matrices.find((x) => x.unidad === n); return !m || m.estado === 'error' || m.sinRespuesta })()) : []

  const enCursoMat = d ? d.matrices.filter((m) => m.estado === 'generando' && !m.sinRespuesta) : []
  const corridaH5p = ultimaH5P && ultimaH5P.estado === 'en_curso' && !ultimaH5P.sinRespuesta ? ultimaH5P : null
  const soloEnviado = lanzadoReciente && !corridaNueva && !enCursoMat.length && !corridaH5p
  const nombres = (l) => (l.length === 1 ? 'la matriz de la Unidad ' + l[0].unidad : 'las matrices de las unidades ' + l.map((m) => m.unidad).join(', '))
  const desdeMat = enCursoMat.map((m) => new Date(m.actualizadoEn).getTime()).filter(Boolean).sort((a, b) => a - b)[0]
  const desact = soloDesactualizados(d) // lo que «Completar» no resuelve
  const nDevueltos = d ? devueltos(d.recursos).length : 0
  const todoAlDia = !!d && unidades.length > 0 && listas === unidades.length && resumen && resumen.h5p > 0 && pendientes === 0 && conError === 0
  const fase1Activa = enCursoMat.length > 0 || faltan.length > 0 || (soloEnviado && enviadasVivas.length > 0)
  useEffect(() => { if (yaEnCurso && (enCursoMat.length > 0 || (d && faltan.length === 0))) setYaEnCurso(0) }, [yaEnCurso, enCursoMat.length, d, faltan.length])
  const faseAuto = fase1Activa || listas === 0 ? 1 : 2
  // La fase 3 (presentación de tema) no depende de las matrices; la 2 no se abre sin una matriz lista.
  const conFase3 = !!d && conPresentacion // no pide generar H5P: la ve quien la API autoriza
  const fase = faseSel === 3 && conFase3 ? 3 : listas === 0 ? 1 : (faseSel === 3 ? faseAuto : faseSel || faseAuto)
  const conCompletar = !!d && fase === 2 && puedeH5p && puedePublicar && !!d.completar && d.completar.length > 0 && !(enCursoMat.length > 0 || corridaH5p || soloEnviado)
  const subFase2 = listas === 0 ? 'Se habilita cuando haya una matriz lista' : resumen && resumen.h5p ? (porAprobar > 0 ? porAprobar + ' por revisar · ' : '') + (porSubir > 0 ? porSubir + ' por publicar · ' : '') + resumen.generados + ' de ' + resumen.h5p + (d.auditoria ? ' publicados' : ' aprobados') : 'Aún sin recursos generados'

  const conEditor = !!d && fase === 2 && (editables.length > 0 || h5pActivo || porElegir > 0)
  const conGenerar = !!d && fase === 2 && !(enCursoMat.length > 0 || corridaH5p || soloEnviado) && puedeH5p && listas > 0 && !todoAlDia
  const generarPrimero = porRevisarTotal === 0 && listos > 0
  const textoEditor = editables.length === 0 && porElegir > 0 ? (puedeH5p ? 'Ábralo para leer el guion de cada recurso y elegirle su plantilla ahí mismo.' : 'Ábralo para leer el guion de cada recurso mientras se le elige su plantilla.') : (editables.length === 0 ? 'Los recursos se irán habilitando en el editor a medida que se generen.' : porRevisarTotal > 0 ? 'Hay ' + [porAprobar > 0 && (porAprobar === 1 ? '1 recurso listo para revisar' : porAprobar + ' recursos listos para revisar'), porSubir > 0 && porSubir + (porAprobar > 0 ? '' : porSubir === 1 ? ' recurso' : ' recursos') + ' por publicar'].filter(Boolean).join(' y ') + '.' : editables.length === 1 ? '1 recurso generado se puede revisar.' : editables.length + ' recursos generados se pueden revisar.') + ' Ábralo para ver la lista completa, corregir textos y aprobar sin desplegar cada recurso.'
  const botonEditor = <button type="button" className={'mx7-ed-b' + (conGenerar && generarPrimero ? ' sec' : '')} onClick={() => setEditando(editables[0] || enEspera[0] || ESPERA)}>Abrir el editor<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg></button>

  return (
    <div className="mx">
      {dialogo}
      {dialogoRegenerar}
      {d && d.auditoria && d.auditoria.puede && !soloLectura && fase !== 3 && <EstadoAuditoria auditoria={d.auditoria} recursos={d.recursos.filter(enEditor)} onAbrir={(r) => { const dev = porDevolver(r); setFiltroEd(dev ? 'devueltos' : 'revisar'); setParteEd(dev ? parteDevuelta(r) : ''); setEditando(r) }} />}
      {fase !== 3 && <VideosCurso s={s} propietario={propietario} soloLectura={soloLectura} />}
      <div className="mx3-cab">
        <div>
          <h2>Matrices y H5P</h2>
          <p className="help">{fase === 3 ? 'La presentación de cada tema, para pegar en Moodle. No necesita las matrices.' : 'Cada unidad necesita su matriz; con ella se generan los recursos H5P.'}</p>
        </div>
        {fase !== 3 && <div className="mx-act">
          <span className="help">{enProgreso ? 'Se actualiza sola' : d ? 'Actualizado ' + hace(d.generado) : ''}</span>
          <button className="btn sec sm" onClick={cargar} disabled={cargando}>{cargando ? 'Actualizando…' : 'Actualizar'}</button>
        </div>}
      </div>

      {errorCarga && (d ? <div className="msg warn" role="alert" style={{ marginTop: 12 }}>No se pudo actualizar: {errorCarga}</div> : <ErrorCarga texto={'No se pudieron cargar las matrices y los recursos. ' + errorCarga} onReintentar={cargar} />)}
      {!d && !errorCarga && <p className="help" style={{ marginTop: 14 }}>Cargando…</p>}

      {d && resumen && (
        <div className="mx3-fases" role="tablist" aria-label="Fases del paso">
          <button type="button" role="tab" aria-selected={fase === 1} className={'mx3-fase' + (fase === 1 ? ' on' : listas > 0 && faltan.length === 0 ? ' hecha' : '')} onClick={() => setFaseSel(1)}>
            <i>{!fase1Activa && listas > 0 && faltan.length === 0 ? I_CHECK : '1'}</i>
            <span><b>Matrices</b><small>{listas} de {unidades.length} listas{enCursoMat.length ? ' · ' + enCursoMat.length + ' generándose' : ''}</small></span>
          </button>
          <button type="button" role="tab" aria-selected={fase === 2} disabled={listas === 0} className={'mx3-fase' + (listas === 0 ? ' bloq' : fase === 2 ? ' on' : '')} onClick={() => setFaseSel(2)}>
            <i>{listas === 0 ? <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg> : '2'}</i>
            <span><b>Recursos H5P</b><small>{subFase2}</small></span>
          </button>
          {conFase3 && (
            <button type="button" role="tab" aria-selected={fase === 3} className={'mx3-fase' + (fase === 3 ? ' on' : '')} onClick={() => setFaseSel(3)}>
              <i>3</i>
              <span><b>Presentación de tema</b><small>Para pegar en Moodle</small></span>
            </button>
          )}
        </div>
      )}

      {fase === 3 && <PresentacionTemaCurso key={(propietario || '') + ':' + s.id} s={s} propietario={propietario} />}

      {d && fase !== 3 && (enCursoMat.length > 0 || corridaH5p || soloEnviado) && (
        <section className="mx3-ahora proceso" aria-live="polite">
          <div className="mx3-ahora-fila">
            <span className="mx3-anillo" aria-hidden="true"><CargaRecurso tam="medio" /></span>
            <div className="mx3-ahora-tx">
              <span className="mx3-etq">EN PROCESO</span>
              <h3>{enCursoMat.length ? 'Generando ' + nombres(enCursoMat) : corridaH5p ? 'Generando los recursos H5P' : yaEnCurso ? 'Ya se están generando las matrices de este curso' : enviadasVivas.length ? 'Generando ' + (enviadasVivas.length === 1 ? 'la matriz de la Unidad ' + enviadasVivas[0] : 'las matrices de las unidades ' + enviadasVivas.join(', ')) : 'Orden enviada'}</h3>
              <p>{enCursoMat.length ? 'Se está preparando. Puede tardar unos minutos: deje esta pantalla abierta, el resultado aparece aquí solo.' : corridaH5p ? (corridaH5p.plan ? corridaH5p.resumen ? (corridaH5p.resumen.generados ?? 0) + ' de ' + corridaH5p.plan.aGenerar + ' recursos listos. ' : corridaH5p.plan.aGenerar + ' recursos por generar. ' : 'Se está planificando la corrida. ') + 'El avance se actualiza solo.' : yaEnCurso ? 'Ya se pidió: no hace falta repetirlo. Espere a que termine; el resultado aparece aquí solo.' : 'El trabajo está empezando. Puede tardar unos minutos: deje esta pantalla abierta, el resultado aparece aquí solo.'}</p>
            </div>
            {(desdeMat || (soloEnviado && !yaEnCurso)) && <div className="mx3-tiempo"><Cronometro desde={desdeMat || lanzadoEn} /><span>desde que se pidió</span></div>}
          </div>
          {corridaH5p && corridaH5p.plan && corridaH5p.plan.aGenerar > 0 && corridaH5p.resumen
            ? <div className="mx3-barra det" role="progressbar" aria-valuemin="0" aria-valuemax={corridaH5p.plan.aGenerar} aria-valuenow={corridaH5p.resumen.generados ?? 0}><i style={{ width: Math.min(100, Math.round(((corridaH5p.resumen.generados ?? 0) / corridaH5p.plan.aGenerar) * 100)) + '%' }} /></div>
            : <div className="mx3-barra" aria-hidden="true"><i /></div>}
        </section>
      )}

      {/* Educación continua todavía no tiene plantillas: la administración puede dejar pasar el curso sin ellas (también desde Seguimiento, que es de consulta) */}
      {d && (sinPl ? fase === 1 || (fase === 2 && !puedeH5p && porElegir > 0) : fase === 1 && !!(d.sinPlantillas && d.sinPlantillas.puede) && formacionDe(s) === 'educacion-continua' && (listas < unidades.length || d.sinPlantillas.esperan)) && (
        <SinPlantillas activo={sinPl} puede={!!d.sinPlantillas.puede} esperan={porElegir} ocupado={cambiandoEx} onCambiar={alCambiarExcepcion} />
      )}
      {d && fase === 1 && !(enCursoMat.length > 0 || corridaH5p || soloEnviado) && puede && faltan.length > 0 && (
        <section className="mx3-ahora paso">
          <div className="mx3-ahora-fila">
            <span className="mx3-ico" aria-hidden="true"><svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M3 10h18M9 4v16" /></svg></span>
            <div className="mx3-ahora-tx">
              <span className="mx3-etq">SIGUIENTE PASO</span>
              <h3>{faltan.length === 1 ? 'Genere la matriz de la Unidad ' + faltan[0] : 'Genere las matrices de ' + (faltan.length === unidades.length ? 'las ' + faltan.length + ' unidades' : 'las unidades ' + faltan.join(', '))}</h3>
              <p>{faltan.length === unidades.length ? 'Ninguna unidad tiene matriz todavía.' : 'Estas unidades aún no tienen matriz.'} Puede crear {faltan.length === 1 ? 'esta' : 'todas'} de una vez{faltan.length > 1 ? ' o una por una desde la lista' : ''}. Las que ya existen no se tocan.</p>
            </div>
            <button type="button" className="mx3-gran" disabled={!faltan.some((n) => !ocupadaU(n))} onClick={() => lanzar(faltan.filter((n) => !ocupadaU(n)), false)}>{faltan.some((n) => lanzandoU.includes(n)) ? 'Enviando…' : faltan.length === 1 ? 'Generar la matriz' : 'Generar ' + (faltan.length === unidades.length ? 'las ' + faltan.length + ' matrices' : 'las ' + faltan.length + ' que faltan')}<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg></button>
          </div>
        </section>
      )}
      {d && fase !== 3 && !d.puedeGenerarMatrices && <p className="help" style={{ marginTop: 10 }}>La generación de matrices desde Praxia todavía no está activada en este servidor.</p>}
      {d && fase === 1 && !(enCursoMat.length > 0 || corridaH5p || soloEnviado) && faltan.length === 0 && listas > 0 && (
        <section className="mx3-ahora listo" aria-label="Matrices listas">
          <div className="mx3-ahora-fila">
            <span className="mx3-ico ok" aria-hidden="true">{I_CHECK}</span>
            <div className="mx3-ahora-tx">
              <span className="mx3-etq">MATRICES LISTAS</span>
              <h3>{listas === 1 ? 'La matriz está lista' : 'Las ' + listas + ' matrices están listas'}</h3>
              <p>Si necesita rehacer una, use «Volver a generar la matriz» en su unidad (la anterior va a la papelera de Drive).</p>
            </div>
            {(puedeH5p || soloLectura) && <button type="button" className="mx3-gran" onClick={() => setFaseSel(2)}>Ir a los recursos H5P</button>}
          </div>
        </section>
      )}

      {/* Editor y «Paso 2» en una sola tarjeta. La acción principal es el editor mientras haya algo por revisar; si no, generar. */}
      {conEditor && !conGenerar && (
        <section className={'mx7-ed' + (porRevisarTotal > 0 ? ' prev' : '')} aria-label="Editor de recursos H5P">
          <span className="mx7-ed-ic" aria-hidden="true"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z" /></svg></span>
          <div className="mx7-ed-tx">
            <b>Editor de recursos H5P</b>
            <span>{textoEditor}</span>
          </div>
          {botonEditor}
        </section>
      )}

      {conGenerar && (
        <section className="mx6-card" aria-label="Generar recursos H5P">
          <div className="mx6-top">
            <span className="mx6-ico" aria-hidden="true"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M8 8l-5 4 5 4M16 8l5 4-5 4M14 5l-4 14" /></svg></span>
            <div className="mx6-tx">
              <span className="mx6-etq">PASO 2 · RECURSOS H5P</span>
              <h3>{porElegir > 0 ? 'Elija la plantilla de cada recurso' : 'Genere los recursos interactivos'}</h3>
              {porElegir > 0 ? <p>Este curso pasa sin plantillas: cada recurso se genera al elegirle la suya. <b>{porElegir}</b> {porElegir === 1 ? 'recurso la espera' : 'recursos la esperan'}{listos > 0 && <> y <b>{listos}</b> {listos === 1 ? 'ya la tiene y está por generar' : 'ya la tienen y están por generar'}</>}.</p> : <p>Se arma un recurso H5P por cada guion de las matrices listas. <b>{pendientes}</b> {pendientes === 1 ? 'recurso por generar' : 'recursos por generar'}{pendientesVideo > 0 && ' (' + (pendientesVideo === pendientes ? (pendientes === 1 ? 'es la actividad de un video' : 'son actividades de videos') : pendientesVideo === 1 ? '1 es la actividad de un video' : pendientesVideo + ' son actividades de videos') + ')'}.</p>}
            </div>
            <div className="mx6-btns">
              {conEditor && botonEditor}
              {conError > 0 && <button type="button" className="btn sec" disabled={h5pOcupado} onClick={() => lanzarH5p(true)}>Reintentar los {conError} con error</button>}
              {(porElegir === 0 || listos > 0) && <button type="button" className={'mx6-gen' + (conEditor && !generarPrimero ? ' sec' : '')} disabled={h5pOcupado} onClick={() => lanzarH5p(false)}>{lanzando ? 'Enviando…' : 'Generar H5P'}<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg></button>}
            </div>
          </div>
          {conEditor && <p className="mx6-nota"><b>Editor de recursos H5P.</b> {textoEditor}</p>}
          <AvisoTope e={ultimaH5P} />
          {ultimaH5P && <CorridaFranja e={ultimaH5P} />}
        </section>
      )}
      {d && fase !== 3 && d.rolH5p && !puedeH5p && !soloLectura && listas > 0 && <p className="help" style={{ marginTop: 10 }}>La generación de H5P desde Praxia todavía no está activada en este servidor.</p>}

      {d && fase === 2 && todoAlDia && nDevueltos === 0 && porRevisarTotal === 0 && !conCompletar && !(enCursoMat.length > 0 || corridaH5p || soloEnviado) && (
        <section className="mx3-ahora listo">
          <div className="mx3-ahora-fila">
            <span className="mx3-ico ok" aria-hidden="true">{I_CHECK}</span>
            <div className="mx3-ahora-tx"><span className="mx3-etq">TODO AL DÍA</span><h3>Las matrices y los recursos H5P están listos</h3></div>
          </div>
        </section>
      )}

      {d && fase === 2 && puedeH5p && puedePublicar && desact && !(enCursoMat.length > 0 || corridaH5p || soloEnviado) && (
        <section className="mx8-aviso adv" role="status">
          <span className="mx8-ic" aria-hidden="true"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M10.3 3.9 1.8 18a2 2 0 001.7 3h17a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0zM12 9v4M12 17h.01" /></svg></span>
          <div className="mx8-tx">
            <b>La matriz se actualizó con actividades.</b>
            <p>{desact.total} {desact.total === 1 ? 'recurso ya generado no incluye' : 'recursos ya generados no incluyen'} su actividad ni su bibliografía.</p>
          </div>
          <button type="button" className="mx8-btn sec" disabled={h5pOcupado} onClick={regenerarDesactualizados}><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 12a8 8 0 11-2.3-5.7M20 4v4h-4" /></svg>{desact.total === 1 ? 'Regenerar este recurso' : 'Regenerar estos ' + desact.total + ' recursos'}</button>
          <details className="mx8-det">
            <summary>Ver cuáles</summary>
            <ul className="mx8-chips">{desact.codigos.map((c, i) => <li key={c + i}><b>{c}</b></li>)}</ul>
          </details>
        </section>
      )}

      {conCompletar && (
        <section className="mx8-aviso" role="status">
          <span className="mx8-ic" aria-hidden="true"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8l-5-5zM14 3v5h5M12 11v6M9 14h6" /></svg></span>
          <div className="mx8-tx">
            <b>Faltan actividades o bibliografías.</b>
            <p>{d.completar.length} {d.completar.length === 1 ? 'recurso no tiene' : 'recursos no tienen'} alguna de esas partes. Pulse el botón y se genera solo lo que falta, sin tocar el texto ni las imágenes.</p>
          </div>
          <button type="button" className="mx8-btn" disabled={h5pOcupado} onClick={completarFaltantes}>Completar actividades y bibliografías ({d.completar.length})</button>
          <details className="mx8-det" open={d.completar.length <= 6}>
            <summary>Qué falta en cada uno</summary>
            <ul className="mx8-faltan">{detalleFaltantes(d.completar, d.recursos).map((x, i) => <li key={x.codigo + i}><b>{x.codigo}</b><span>{x.falta}{x.motivo && <small>{mensajeDelCurso(x.motivo)}</small>}</span></li>)}</ul>
            <p className="mx8-nota">Si después de completar sigue faltando, revise en el guion de ese recurso que la bibliografía esté en «Fuentes bibliográficas» o «Fuentes aplicables» y que la actividad esté en «Actividad de autoaprendizaje».</p>
          </details>
        </section>
      )}

      {fase === 2 && ultimaH5P && !corridaH5p && !(d && !(enCursoMat.length > 0 || corridaH5p || soloEnviado) && puedeH5p && listas > 0 && !todoAlDia) && <Corrida e={ultimaH5P} />}

      {d && fase !== 3 && (
        <>
          <div className="mx-uds">
            <h4 className="mx2-h mx3-h">Unidades</h4>
            {fase === 2 && puedeH5p && puedePublicar && d.recursos.some((r) => r.estado === 'GENERADO' && enlacePublicado(r)) && !(enCursoMat.length > 0 || corridaH5p || soloEnviado) && (
              <button type="button" className="btn sec sm" disabled={republicando || h5pOcupado || (d && d.republicandoPendientes > 0)} onClick={republicarTodo} title="Reenvía a Drive los recursos ya aprobados y sus entregables">{republicando ? 'Enviando…' : d && d.republicandoPendientes > 0 ? 'Publicando… faltan ' + d.republicandoPendientes : 'Volver a publicar lo aprobado'}</button>
            )}
          </div>
          <div className="mx-grid mx3-lista">
            {unidades.map((u) => (
              <Unidad key={u.unidad} clave={String((s && s.id) || '') + ':' + u.unidad} unidad={u.unidad} nombre={u.nombre} matriz={d.matrices.find((m) => m.unidad === u.unidad)} recursos={d.recursos.filter((r) => r.unidad === u.unidad)} guiones={(((s && s.guionesUnidad) || {})[u.unidad] || {}).archivos} puede={puede} ocupado={ocupadaU(u.unidad)} lanzar={lanzar} actualizar={sinPl ? undefined : actualizarActividades} usarVariantes={puedeH5p && puedePublicar && !h5pOcupado && !sinPl ? usarVariantesGuiones : undefined} enviada={lanzadoReciente && enviadasVivas.includes(u.unidad)} desdeEnvio={yaEnCurso ? 0 : lanzadoEn} editar={setEditando} aprobar={aprobarDesdeFila} regenerar={regenerarDesdeFila} elegir={elegir} bloqueado={h5pOcupado} h5pCorriendo={h5pCorriendo} puedePublicar={puedePublicar} fase={fase} soloLectura={soloLectura} auditoria={d.auditoria} enviarAuditoria={setEnviandoU} chatAuditoria={(n) => ({ cual: chatDe(n), abrir: (nivel) => setChatU({ unidad: n, nivel: nivel || 0 }) })} />
            ))}
          </div>
        </>
      )}
      {d && fase !== 3 && (() => {
        const rs = d.recursos.filter(enEditor)
        const c = resumenConsumo(rs)
        if (!c.conConsumo) return null
        return (
          <section className="mx4-consumo" aria-label="Consumo del curso">
            <h4 className="mx2-h mx3-h">Consumo del curso{c.parcial ? ' (parcial)' : ''}</h4>
            <div className="mx4-consumo-f">
              <span><b>{miles(c.tokens)}</b> tokens</span>
              <span><b>{c.imagenes}</b> {c.imagenes === 1 ? 'imagen' : 'imágenes'}</span>
              <span><b>{usd(c.costo)}</b> costo estimado{c.parcial ? ' (parcial)' : ''}</span>
            </div>
            {c.parcial && <small>Hay recursos sin consumo avisado o con costo parcial: el total puede ser mayor.</small>}
          </section>
        )
      })()}

      {/* Pegado al borde inferior: se ve junto al botón que se pulsó, esté donde esté en la lista */}
      {(error || aviso) && (
        <div className="mx-msgs">
          {error && <div className="msg warn" role="alert"><span>{error}</span><button type="button" aria-label="Cerrar el mensaje" onClick={() => setError('')}>×</button></div>}
          {aviso && <div className="msg ok" role="status"><span>{aviso}</span><button type="button" aria-label="Cerrar el aviso" onClick={() => setAviso('')}>×</button></div>}
        </div>
      )}
      {enviandoU && <EnviarTemas envio={enviandoU} revisores={(d && d.auditoria && d.auditoria[enviandoU.nivel === 2 ? 'generales' : 'auditores']) || []} enviar={enviarAuditoria} onCerrar={() => setEnviandoU(null)} />}
      {chatU && !editando && d && d.auditoria && d.auditoria.puede && !soloLectura && (() => {
        const temas = (d.auditoria.unidades.find((u) => u.unidad === chatU.unidad) || { temas: [] }).temas.filter((t) => t.estado)
        if (!temas.length) return null
        const niveles = temas.some((t) => t.estado !== 'con_auditor') ? [2, 1] : [1], nivel = niveles.includes(chatU.nivel) ? chatU.nivel : niveles[0]
        return <ChatUnidad key={chatU.unidad + '.' + nivel} cual={chatDe(chatU.unidad, nivel)} niveles={niveles} onNivel={(n) => setChatU({ ...chatU, nivel: n })} pedir={(m, cuerpo, id) => api(m, rutaAud(chatU.unidad) + '/chat' + (id ? '/' + id : '') + (nivel === 2 ? '?nivel=2' : ''), cuerpo)} onCerrar={() => { setChatU(null); cargar() }} />
      })()}
      {eligiendo && createPortal(seEstrena(eligiendo.r, eligiendo.act)
        ? <ElegirPlantilla proyecto={s.id} recurso={eligiendo.r} deActividad={eligiendo.act} pide={actividadDelGuion(s, eligiendo.r.codigo)} api={api} onCerrar={() => setEligiendo(null)} onHecho={yaElegida} />
        : <CambiarVariante proyecto={s.id} recurso={eligiendo.r} deActividad={eligiendo.act} api={api} confirmar={confirmar} onCerrar={() => setEligiendo(null)} onHecho={yaElegida} />, document.body)}
      {editando && <EditorRecurso respondeAuditor={!!(d && d.auditoria && d.auditoria.puede)} conAuditoria={!!(d && d.auditoria)} filtroInicial={filtroEd} proyecto={s.id} propietario={propietario} soloLectura={soloLectura} recurso={editando} recursos={d ? d.recursos.filter(enEditor) : []} puedePublicar={puedePublicar} onAprobar={aprobarRecurso} onRegenerar={regenerarRecurso} onRegenerarVarios={regenerarVarios} onQuitarCola={quitarDeCola} actividadPedida={sinPl ? (r) => actividadDelGuion(s, r.codigo) : undefined} parteInicial={parteEd} onParte={setParteEd} onElegir={(r, p) => { setParteEd(p || 'recurso'); setEditando(r) }} onActualizar={cargar} onCerrar={() => { if (editando.actividadVideo) setParteEd(''); /* el siguiente que se abra empieza por su recurso */ setFiltroEd(''); setEditando(null); cargar() }} />}
    </div>
  )
}
