import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../lib/api.js'
import Documentos from './Documentos.jsx'
import PortalSyllabus from './PortalSyllabus.jsx'
import EnlaceDoc from './EnlaceDoc.jsx'
import CargarGuion from './CargarGuion.jsx'
import Revision from './Revision.jsx'
import MatricesH5P from './MatricesH5P.jsx'
import Evaluaciones from './Evaluaciones.jsx'
import CorreccionesCurso from './CorreccionesCurso.jsx'
import ErrorCarga from './ErrorCarga.jsx'
import './workspace.css'
import { useConfirmar, IconoEnviar, IconoCandado, IconoOjo, IconoEditar } from './Confirmar.jsx'
import { FormacionCurso, formacionDe } from './Guiones.jsx'
import { Recursos, Unidades, UnidadVista } from './Unidades.jsx'
import { recursosDeGuion } from '../lib/guionJson.js'
import { motivoEnvioDe } from '../lib/envio-diseno.js'
import { temaBase } from '../lib/render.js'
import { uid } from '../lib/util.js'

const ESTADOS = { listo: ['ok', 'Documentos generados'], error: ['warn', 'Con error'], pendiente: ['warn', 'Pendiente de generar'], sin: ['', 'Sin generar'] }

// Deshabilita los controles de un paso (fieldset disabled): en solo lectura todo; en revisión del docente solo queda libre la edición de guiones.
// En solo lectura se puede mirar y navegar (botones con data-nav, enlaces, desplegables) pero nada de lo demás: se deshabilita cada control salvo los de navegación.
const Cierre = ({ activo, children }) => {
  const ref = useRef(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return undefined
    if (!activo) { el.querySelectorAll('[data-cierre]').forEach((c) => { c.disabled = false; delete c.dataset.cierre }); return undefined }
    const cerrar = () => el.querySelectorAll('button, input, select, textarea').forEach((c) => {
      if (c.closest('[data-nav]') || c.hasAttribute('data-nav')) { if (c.dataset.cierre) { c.disabled = false; delete c.dataset.cierre } return }
      if (!c.disabled) { c.disabled = true; c.dataset.cierre = '1' }
    })
    cerrar()
    const o = new MutationObserver(cerrar)
    o.observe(el, { childList: true, subtree: true })
    return () => o.disconnect()
  }, [activo])
  // El contenedor se queda siempre: así, al saberse el estado de diseño, lo de dentro no se vuelve a montar (ni relee Drive otra vez).
  return <div ref={ref} className={activo ? 'ws-lectura' : undefined}>{children}</div>
}

// Espacio de trabajo de UN syllabus: 1) documentos por unidad (se revisan y aprueban), 2) unidades con sus temas y recursos.
export default function Workspace({ s, tab, setTab, unidadSel, setUnidadSel, recSel, setRecSel, onCambio, onVolver, onEditar, aviso, pendInicial, esAdmin = false, consulta = null }) {
  // Seguimiento (solo consulta de un curso ajeno): { propietario, docente, disenador, estado }. Todo queda en lectura y nada se guarda ni se pide al servidor como dueño.
  const sup = consulta
  const [regenerar, setRegenerar] = useState(false)
  const [modo, setModo] = useState(pendInicial ? 'revision' : 'lista') // lista | cargar | revision
  const [pend, setPend] = useState(pendInicial ? pendInicial[0].pend : null)
  const [cola, setCola] = useState(pendInicial ? pendInicial.slice(1) : []) // guiones que siguen por revisar
  const [cls, txt] = ESTADOS[s.syllabus.estado] || ESTADOS.sin
  // Estado de diseño del curso (null = lo tiene el docente). En diseño o asignado es solo lectura; en revisión solo se corrigen los guiones.
  // Sin respuesta del servidor no se sabe (dis = null): el curso queda en solo lectura hasta saberlo.
  const [dis, setDis] = useState(sup ? { estado: sup.estado || null, disenador: sup.disenador || '' } : null)
  const [errorDis, setErrorDis] = useState(false)
  const [confirmar, dialogo] = useConfirmar()
  const enviando = false
  const cargarDis = useCallback(() => api('GET', '/proyectos/' + encodeURIComponent(s.id) + '/diseno').then((d) => { setDis(d); setErrorDis(false) }).catch(() => setErrorDis(true)), [s.id])
  useEffect(() => { if (!sup) cargarDis() }, [cargarDis]) // eslint-disable-line react-hooks/exhaustive-deps
  const sinEstado = !sup && !dis
  const estadoDis = dis && dis.estado
  const [conAbierta, setConAbierta] = useState(false) // el docente corrige guiones mientras tenga una corrección abierta (el curso sigue asignado)
  useEffect(() => { if (sup) return; api('GET', '/diseno/correcciones?proyecto=' + encodeURIComponent(s.id)).then((r) => setConAbierta(((r && r.correcciones) || []).some((c) => c.estado === 'abierta'))).catch(() => {}) }, [s.id, estadoDis]) // eslint-disable-line react-hooks/exhaustive-deps
  const lectura = sup ? true : sinEstado || ((estadoDis === 'en_diseno' || estadoDis === 'asignado') && !conAbierta)
  const revision = sup ? false : estadoDis === 'en_revision_docente'
  // El docente dueño genera sus matrices mientras tiene el curso (sin enviar o devuelto para revisión); igual que el servidor (docentePuedeMatrices).
  const matricesDocente = !sup && !sinEstado && !esAdmin && (!estadoDis || estadoDis === 'en_revision_docente')
  // El docente que además es el diseñador asignado de este curso (id propio o null): trabaja matrices y H5P aquí mismo, igual que en «Cursos asignados».
  const disenaPropio = (!sup && !esAdmin && dis && dis.disenadorPropio) || null
  const ETIQUETA_DIS = { en_diseno: 'En diseño (sin asignar)', asignado: 'Asignado', en_revision_docente: 'Revisión solicitada' }
  const enviarADiseno = async () => {
    const ok = await confirmar({
      titulo: '¿Enviar el curso a diseño?',
      texto: 'Un diseñador generará los recursos H5P a partir de sus guiones aprobados y sus matrices.',
      icono: IconoEnviar,
      items: [
        { icono: IconoCandado, texto: 'Ya no podrá editar el curso mientras esté en diseño' },
        { icono: IconoOjo, texto: 'Podrá ver todo su avance' },
        { icono: IconoEditar, texto: 'Si el diseñador le pide una corrección, podrá corregir los guiones' }
      ],
      textoConfirmar: 'Enviar a diseño',
      accion: async () => { await api('POST', '/proyectos/' + encodeURIComponent(s.id) + '/enviar-diseno', {}) }
    })
    if (!ok) return
    try { setDis(await api('GET', '/proyectos/' + encodeURIComponent(s.id) + '/diseno')) } catch (e) { aviso(e.message) }
    aviso('Curso enviado a diseño')
  }

  const docs = s.syllabus.documentos
  const aprobados = docs.filter((d) => d.aprobado).length
  const faltan = !sup && docs.length > 0 && aprobados < docs.length // las unidades se habilitan al aprobar todos los documentos
  const sinFormacion = !formacionDe(s) // sin formación no se pueden elegir las plantillas del curso: el paso Syllabus queda con «!»
  // Guiones reales del curso (los mismos datos que la pantalla de guiones y el botón de envío): datos.guionesUnidad[n].archivos de cada unidad.
  const archivosGuion = docs.flatMap((d) => ((s.guionesUnidad || {})[d.unidad] || {}).archivos || [])
  const nGuiones = archivosGuion.length
  const textoGuiones = nGuiones + (nGuiones === 1 ? ' guion cargado' : ' guiones cargados') + (nGuiones ? ' · ' + archivosGuion.filter((x) => x && x.aprobado).length + ' de ' + nGuiones + ' aprobados' : '')
  const pasos = [
    ['syllabus', '1', 'Syllabus', !s.syllabusUrl ? 'Sin enlace' : !sinFormacion ? 'Documento base del curso' : 'Falta la formación'],
    ['docs', '2', 'Unidades', docs.length ? aprobados + ' de ' + docs.length + ' documentos aprobados' : 'Sin documentos'],
    ['unidades', '3', 'Guiones', faltan ? 'Apruebe las unidades' : textoGuiones],
    ['evaluaciones', '4', 'Evaluaciones', faltan ? 'Apruebe las unidades' : 'Bancos F1, F2 y S por unidad'],
    ['matrices', '5', 'Matrices y H5P', faltan ? 'Apruebe las unidades' : 'Recursos H5P por unidad']
    // El paso «Recursos» queda fuera por ahora.
  ]
  // Un paso se marca como listo (chulito) cuando su trabajo está terminado, sin importar en cuál paso se esté: así «Unidades» sigue con su chulito al volver al syllabus.
  const guionesOk = docs.length > 0 && docs.every((d) => { const a = ((s.guionesUnidad || {})[d.unidad] || {}).archivos || []; return a.length > 0 && a.every((x) => x.aprobado) })
  const motivoEnvio = motivoEnvioDe({ sinFormacion, unidades: docs.map((d) => Number(d.unidad)), faltan, guionesOk, envio: dis && dis.envio }) // el servidor comprueba lo mismo al enviar
  // Mientras solo falten matrices se vuelve a preguntar: terminan de generarse aunque la persona esté en otro paso.
  const esperaMatrices = !sup && !!dis && !estadoDis && !sinFormacion && guionesOk && !faltan && !!motivoEnvio
  useEffect(() => {
    if (!esperaMatrices) return undefined
    const t = setInterval(() => { if (!document.hidden) cargarDis() }, 10000)
    return () => clearInterval(t)
  }, [esperaMatrices, cargarDis])
  const completo = { syllabus: !!s.syllabusUrl && !sinFormacion, docs: docs.length > 0 && !faltan, unidades: guionesOk, evaluaciones: false, matrices: false }
  if (faltan && (tab === 'unidades' || tab === 'recursos' || tab === 'evaluaciones' || tab === 'matrices')) setTimeout(() => setTab('docs'), 0)
  // Al cambiar de paso el contenido se desliza: entra por la derecha al avanzar y por la izquierda al volver.
  const ORDEN = ['syllabus', 'docs', 'unidades', 'recursos', 'evaluaciones', 'matrices']
  const previo = useRef(tab)
  const dir = useRef('der')
  if (previo.current !== tab) { dir.current = ORDEN.indexOf(tab) >= ORDEN.indexOf(previo.current) ? 'der' : 'izq'; previo.current = tab }
  // Pulsar un paso siempre lleva a su lista: estando dentro de una unidad, «Guiones» vuelve a las tarjetas de las unidades.
  const irA = (k) => { setTab(k); setModo('lista'); setUnidadSel(null); if (k === 'recursos') setRecSel({ u: null }) }
  const unidadesLista = docs.map((d) => ({ unidad: d.unidad, nombre: d.nombre }))

  // Antes de volver a generar se avisa: los documentos nuevos llegan sin aprobar.
  const volverAGenerar = async () => {
    if (docs.length && !(await confirmar({
      titulo: '¿Volver a generar los documentos?',
      texto: (aprobados === 1 ? 'Hay 1 unidad aprobada de ' + docs.length : 'Hay ' + aprobados + ' unidades aprobadas de ' + docs.length) + '. Los documentos nuevos reemplazan a los actuales: tendrá que revisarlos y aprobarlos otra vez.' + (Object.keys(s.guionesUnidad || {}).length ? ' Los guiones que ya tiene no cambian: si las unidades cambian mucho, vuelva a generarlos.' : ''),
      tono: 'aviso', textoConfirmar: 'Continuar'
    }))) return
    setRegenerar(true)
  }

  const crearRecursos = (recursos, temas) => {
    const guion = { nombre: pend.nombre, fecha: Date.now(), recursos: recursos.length }
    const infoGuion = pend.info
    onCambio((u) => {
      const t = { ...(u.temas || {}) }
      temas.forEach((x) => {
        t[x.unidad] = { ...(t[x.unidad] || {}) }
        t[x.unidad][x.numTema] = { nombre: (t[x.unidad][x.numTema] || {}).nombre || '', info: x.info }
      })
      return { ...u, info: Object.keys(u.info || {}).length ? u.info : infoGuion, temas: t, recursos: [...u.recursos, ...recursos], guiones: [...u.guiones, guion] }
    })
    const u = [...new Set(recursos.map((r) => r.unidad))].filter((x) => x != null)
    if (cola.length) { // quedan guiones de otras unidades: se pasa al siguiente
      setPend(cola[0].pend); setUnidadSel(cola[0].unidad); setCola(cola.slice(1)); window.scrollTo({ top: 0 })
      aviso(recursos.length + ' recursos ubicados. Sigue el guion de la Unidad ' + cola[0].unidad)
      return
    }
    setPend(null); setModo('lista')
    setRecSel(u.length === 1 ? { u: u[0], t: undefined } : { u: null }); setUnidadSel(null); setTab('recursos'); window.scrollTo({ top: 0 })
    aviso(recursos.length + ' recursos ubicados' + (u.length ? ' en ' + u.map((x) => 'Unidad ' + x).join(', ') : ''))
  }

  // Con los guiones aprobados se crean los recursos de la unidad, cada uno en su tema, y se muestra la vista de recursos.
  const crearDeGuiones = (unidad, archivos) => {
    try { crearRecursosDeGuiones(unidad, archivos) } catch (e) {
      console.error('[recursos]', e)
      aviso('No se pudieron crear los recursos de esta unidad: ' + ((e && e.message) || 'error inesperado') + '. Avise a quien administra la plataforma.')
    }
  }
  const crearRecursosDeGuiones = (unidad, archivos) => {
    const hechos = archivos.map((a) => recursosDeGuion(a, unidad, uid, temaBase))
    const recursos = hechos.flatMap((r) => r.recursos)
    const origenes = new Set(archivos.map((a) => a.nombre))
    const guion = { nombre: 'Guiones de la Unidad ' + unidad + ' (n8n)', fecha: Date.now(), recursos: recursos.length }
    onCambio((u) => {
      const t = { ...(u.temas || {}) }
      let info = u.info || {}
      hechos.forEach((r) => {
        if (!Object.keys(info).length) info = r.info
        if (r.tema) {
          t[unidad] = { ...(t[unidad] || {}) }
          const previo = t[unidad][r.tema.numTema] || {}
          t[unidad][r.tema.numTema] = { nombre: previo.nombre || r.nombreTema, info: r.tema.info }
        }
      })
      const conservar = u.recursos.filter((r) => !(r.unidad === unidad && r.guionOrigen && origenes.has(r.guionOrigen)))
      return { ...u, info, temas: t, recursos: [...conservar, ...recursos], guiones: [...u.guiones, guion] }
    })
    setRecSel({ u: unidad, t: undefined }); setUnidadSel(null); setModo('lista'); setTab('recursos'); window.scrollTo({ top: 0 })
    aviso(recursos.length + ' recursos creados en la Unidad ' + unidad)
  }

  return (
    <div className="wrapx fade">
      {dialogo}
      <div className="crumbs">
        <button className="lnk" onClick={onVolver}>{sup ? 'Seguimiento' : 'Dashboard'}</button> › <span>{s.programa}</span> › <b>{s.curso}</b>
      </div>
      {sup && (
        <div className="sup-franja" role="status">
          <b>Solo consulta: no se puede editar nada.</b>
          <span>Docente: <b>{sup.docente || '—'}</b></span>
          <span>{(sup.disenador || '').includes(', ') ? 'Diseñadores' : 'Diseñador'}: <b>{sup.disenador || 'Sin asignar'}</b></span>
          <span className={'pill ' + (estadoDis ? 'warn' : 'ok')}>{estadoDis ? (ETIQUETA_DIS[estadoDis] || estadoDis) : 'Con el docente'}</span>
          <CorreccionesCurso proyecto={s.id} propietario={sup.propietario} soloLectura />
        </div>
      )}
      <div className="pj" style={{ marginTop: 6 }}>
        <div>
          <h1 style={{ margin: '0 0 6px' }}>{s.curso}</h1>
          <div className="row" style={{ marginTop: 4 }}>
            {s.programa !== 'Sin programa' && <span className="help" style={{ margin: 0 }}>{s.programa}</span>}
            <span className={'pill ' + cls}>{txt}</span>
          </div>
        </div>
        {!sup && !sinEstado && (lectura || revision || estadoDis) && (
          <div className="ws-envio ws-envio-fila">
            {lectura && <span className="pill warn">{estadoDis === 'asignado' ? 'Asignado a ' + (dis.disenador || 'un diseñador') : 'En diseño'}</span>}
            {revision && <span className="pill warn">Revisión solicitada</span>}
            {estadoDis && <CorreccionesCurso proyecto={s.id} refrescar={estadoDis} onCambio={() => api('GET', '/diseno/correcciones?proyecto=' + encodeURIComponent(s.id)).then((r) => setConAbierta(((r && r.correcciones) || []).some((c) => c.estado === 'abierta'))).catch(() => {})} />}
          </div>
        )}
        {!sup && !estadoDis && dis && (
          <div className="ws-envio">
            <button className={'btn ws-envio-btn ' + (motivoEnvio ? 'sec' : 'gold')} disabled={Boolean(motivoEnvio) || enviando} title={motivoEnvio} onClick={enviarADiseno}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M22 2L11 13" /><path d="M22 2l-7 20-4-9-9-4 20-7z" /></svg>
              {enviando ? 'Enviando…' : 'Enviar a diseño'}
            </button>
            {motivoEnvio && (
              <div className="ws-envio-motivo">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V7a4 4 0 018 0v4" /></svg>
                {motivoEnvio}
              </div>
            )}
          </div>
        )}
      </div>
      {sinEstado && errorDis && <ErrorCarga texto="No se pudo comprobar si este curso está en diseño. Mientras tanto solo puede consultarlo." onReintentar={cargarDis} />}
      {lectura && !sup && !sinEstado && <div className="msg info" style={{ marginTop: 10 }}><b>Curso en diseño: solo lectura.</b> Puede ver todo; el diseñador genera las matrices y los H5P.</div>}
      {revision && <div className="msg info" style={{ marginTop: 10 }}><b>Revisión solicitada: puede corregir los guiones.</b> Las matrices y los H5P los genera el diseñador.</div>}

      <div className="stepper2" role="tablist">
        {pasos.map(([k, n, t, sub]) => (
          <button key={k} role="tab" className={(tab === k ? 'on' : '') + (completo[k] ? ' hecho' : '') + (k === 'syllabus' && sinFormacion && s.syllabusUrl ? ' alerta' : '')} disabled={k === 'integracion' || ((k === 'unidades' || k === 'recursos' || k === 'evaluaciones' || k === 'matrices') && faltan)}
            title={k === 'integracion' ? 'La integración con el syllabus se habilitará más adelante' : ((k === 'unidades' || k === 'recursos' || k === 'evaluaciones' || k === 'matrices') && faltan ? 'Apruebe todas las unidades para habilitar este paso' : '')}
            onClick={() => irA(k)}>
            <i>{completo[k] ? <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7" /></svg> : (k === 'syllabus' && sinFormacion && s.syllabusUrl ? '!' : n)}</i><span><b>{t}</b><small>{sub}</small></span>
          </button>
        ))}
      </div>

      <div key={tab} className={'ws-paso ws-' + dir.current}>
      {tab === 'syllabus' && (
        <Cierre activo={lectura || revision}><div>
          <h2>Syllabus</h2>
          {regenerar ? (
            <div>
              <PortalSyllabus modo="regenerar" proyectoId={s.id} inicial={{ syllabusUrl: s.syllabusUrl, carpetaUrl: s.carpetaUrl }} />
              <div className="row" style={{ marginTop: 12 }}><button className="btn sec" onClick={() => setRegenerar(false)}>Volver al syllabus</button></div>
            </div>
          ) : (
            <>
              <div className="card kvc kvc2 ws-curso">
                <div><b>Curso</b><span>{s.curso}</span></div>
              </div>
              <FormacionCurso s={s} onCambio={onCambio} aviso={aviso} soloLectura={lectura || revision} />
              <div className="ed-grid">
                <EnlaceDoc titulo="Syllabus" url={s.syllabusUrl} />
                <EnlaceDoc titulo="Carpeta de destino" url={s.carpetaUrl} />
              </div>
              <div className="row" style={{ margin: '12px 0' }}>
                {!sup && <button className="btn sm" onClick={volverAGenerar}>{docs.length ? 'Volver a generar documentos' : 'Generar documentos'}</button>}
              </div>
              <div className="row" style={{ marginTop: 18 }}>
                <button data-nav className="btn gold" onClick={() => irA('docs')}>Continuar a las unidades →</button>
              </div>
            </>
          )}
        </div></Cierre>
      )}

      {tab === 'docs' && (
        <Cierre activo={lectura || revision}><div>
          <h2>Unidades del syllabus</h2>
          <p className="help">Revise el documento de cada unidad y apruébelo. Al aprobarlas todas se habilitan los guiones.</p>
          <Documentos s={s} onCambio={onCambio} />
          <div className="row" style={{ marginTop: 18 }}>
            <button data-nav className="btn gold" disabled={faltan} onClick={() => irA('unidades')}>Continuar a los guiones →</button>
            {faltan && <span className="help">Faltan {docs.length - aprobados} documento{docs.length - aprobados === 1 ? '' : 's'} por aprobar.</span>}
          </div>
        </div></Cierre>
      )}

      {tab === 'unidades' && (
        <div>
          {modo === 'revision' && pend ? (
            <Revision pend={pend} destino={'Unidad ' + unidadSel + ' · ' + s.curso} unidades={unidadesLista} unidadPorDefecto={typeof unidadSel === 'number' ? unidadSel : null}
              onCancelar={() => { setPend(null); setModo('lista') }} onCrear={crearRecursos} />
          ) : modo === 'cargar' ? (
            <div>
              <h2>Cargar el guion de la Unidad {unidadSel}</h2>
              <p className="help">Los recursos se agregan a esta unidad y cada uno se ubica solo en su tema según su código (por ejemplo U{unidadSel}-T1-OVA1 va en el Tema 1).</p>
              <CargarGuion onAnalizado={(p) => { setPend(p); setModo('revision') }} onCancelar={() => setModo('lista')} />
            </div>
          ) : unidadSel != null && sinEstado && !errorDis ? (
            <p className="help" role="status">Abriendo la unidad…</p> // se espera el estado de diseño: en solo lectura no contaría lo que abra
          ) : unidadSel != null ? (
            <Cierre activo={lectura}><UnidadVista s={s} unidad={unidadSel} onCambio={onCambio} onVolver={() => setUnidadSel(null)} onCrearDeGuiones={crearDeGuiones} aviso={aviso} soloLectura={Boolean(sup) || sinEstado} /></Cierre>
          ) : (
            <Unidades s={s} onAbrir={setUnidadSel} soloLectura={lectura} />
          )}
        </div>
      )}

      {tab === 'evaluaciones' && <Cierre activo={Boolean(sup) || sinEstado}><Evaluaciones s={s} propietario={sup ? sup.propietario : undefined} aviso={aviso} /></Cierre>}

      {tab === 'matrices' && (
        <>
          {sup || sinEstado ? null : esAdmin
            ? <p className="help" style={{ margin: '0 0 8px' }}>Como administrador puede generar aquí (normalmente lo hace el diseñador).</p>
            : <div className="msg info" style={{ marginBottom: 10 }}>{disenaPropio
              ? <><b>Usted es el diseñador asignado de este curso.</b> Puede generar aquí las matrices y los recursos H5P, revisarlos y publicarlos.</>
              : matricesDocente
              ? <><b>Puede generar y volver a generar las matrices de su curso.</b> Los recursos H5P los genera el diseñador asignado{estadoDis ? ' (revisión solicitada)' : ': envíe el curso a diseño cuando sus guiones estén aprobados y todas las unidades tengan su matriz'}.</>
              : <><b>Mientras el curso está con el diseñador, él genera las matrices y los recursos H5P.</b> Estado de diseño: {estadoDis === 'asignado' ? 'asignado a ' + ((dis && dis.disenador) || 'un diseñador') : 'en diseño, pendiente de asignar'}.</>}</div>}
          <MatricesH5P s={s} soloLectura={sup || sinEstado ? true : !esAdmin && !disenaPropio} matricesDocente={matricesDocente} conPresentacion={!sup || esAdmin} propietario={sup ? sup.propietario : disenaPropio || undefined} />
        </>
      )}

      {tab === 'recursos' && <Cierre activo={lectura || revision}><Recursos s={s} sel={recSel} setSel={setRecSel} onCambio={onCambio} onEditar={onEditar} aviso={aviso} /></Cierre>}
      </div>
    </div>
  )
}
