import { useCallback, useEffect, useRef, useState } from 'react'
import { abiertoPorModulos } from '../lib/agrupacion.js'
import { api } from '../lib/api.js'
import { leerHash, ponerHash } from '../lib/hashEstado.js'
import { useSondeo } from '../lib/sondeo.js'
import Titulo from './Titulo.jsx'
import BuscarCurso, { coincideCurso } from './BuscarCurso.jsx'
import EditorRecurso, { DescargarUnidad, EditorUnidad } from './EditorRecurso.jsx'
import { IconoDevolver, IconoEditar, useConfirmar } from './Confirmar.jsx'
import AsignarCalidad, { Asignarmelo, FILTROS_CALIDAD, useCalidad } from './AsignarCalidad.jsx'
import { colorAv, iniciales } from './AsignacionDiseno.jsx'
import { ESTADOS_AUD, estadoAud, grupoAud, loModifica, PartesAud, porQueNoAbre, siguientePorRevisar, sinMandar, sinPublicar, temaCompleto } from './PanelAuditoria.jsx'
import { yaEnviado } from '../lib/partes-auditoria.js'
import { cuando, fechaLarga } from '../lib/trazabilidad.js'
import { useAgrupacion } from '../lib/useAgrupacion.js'
import { BotonChat, chatDeHash, ChatUnidad, EnviarTemas } from './Conversacion.jsx'
import { avisar, listaTemas, useAlCambiarMensajes, useAlNotificar } from '../lib/notificaciones.js'
import FormacionCurso from './FormacionCurso.jsx'
import Silenciar, { claseSilencio, useSilencios } from './Silenciar.jsx'
import VideosPorRevisar from './VideosPorRevisar.jsx'
import './asignacion-diseno.css'
import './auditoria-unidades.css'

// Pantalla de los auditores. nivel 1: el auditor pedagógico (los cursos que le asignan); nivel 2: el auditor de calidad (en la lista, todos los que pasaron la primera revisión; abre los que tiene asignados).
const FLECHA = <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
const Persona = ({ rol, nombre }) => <div className="asd-doc"><span className="asd-lbl">{rol}</span><span className="asd-doc-in"><span className="asd-av" style={colorAv(nombre)} aria-hidden="true">{iniciales(nombre)}</span><span>{nombre}</span></span></div>
// Con más de dos personas, las dos primeras y cuántas más: la fila no crece por los nombres (al pasar el cursor se ven todas).
const Varios = ({ rol, nombres }) => { const l = nombres.split(', '); return <div className="aud-varios" title={l.length > 2 ? nombres : undefined}><Persona rol={rol} nombre={l.length > 2 ? l.slice(0, 2).join(', ') + ' y ' + (l.length - 2) + ' más' : nombres} /></div> }
// En qué va el curso para quien lo audita, en dos renglones: cuántos temas lleva aprobados y, debajo, solo lo que hay que mirar.
function AvanceTemas({ f, nivel, listos, suyos, corregidos, cambiando, porSubir }) {
  const cambiados = nivel === 2 ? f.cambiados || 0 : 0
  return (
    <>
      {f.curso_aprobado ? <span className="aud-chip aprobado">Curso aprobado</span> : <>
        <p className="aud-av"><span><b>{listos} de {f.temas}</b> aprobados</span>{suyos > 0 && <span className="suyos">{suyos} {nivel === 2 ? 'por revisar' : 'con usted'}</span>}</p>
        <div className="aud-av-barra" aria-hidden="true"><i className="listos" style={{ flexGrow: listos }} /><i className="suyos" style={{ flexGrow: suyos }} /><i style={{ flexGrow: Math.max(0, f.temas - listos - suyos) }} /></div>
      </>}
      {corregidos + cambiando + cambiados + porSubir > 0 && (
        <p className="aud-av-notas">
          {corregidos > 0 && <span className="corregido" title="El diseñador ya los corrigió: puede revisarlos">{corregidos} {corregidos === 1 ? 'recurso corregido' : 'recursos corregidos'}</span>}
          {cambiados > 0 && <span className="cambio" title={cambiados === 1 ? 'Un tema cambió después de aprobado' : cambiados + ' temas cambiaron después de aprobados'}>{cambiados} {cambiados === 1 ? 'tema cambió' : 'temas cambiaron'}</span>}
          {cambiando > 0 && <span title={'El diseñador está modificando ' + cambiando + (cambiando === 1 ? ' recurso' : ' recursos')}>{cambiando} modificándose</span>}
          {porSubir > 0 && <span title={'Al diseñador le falta publicar ' + cuantos(porSubir) + ': podrá ' + (porSubir === 1 ? 'abrirlo' : 'abrirlos') + ' cuando lo haga'}>{porSubir} sin publicar</span>}
        </p>
      )}
    </>
  )
}
const Vacio = ({ titulo, children }) => <div className="asd-vacio"><b>{titulo}</b><span>{children}</span></div>
const TEXTOS = {
  1: { titulo: 'Cursos asignados a mí', lead: 'Cursos que la coordinación le asignó para auditar. Le llegan tema por tema: apruebe cada recurso, su actividad y su bibliografía y, con el tema aprobado, envíeselo al auditor de calidad.', vacio: 'Todavía no tiene cursos por revisar', vacioTx: 'Un curso asignado aparece aquí cuando el diseñador le envía el primer tema.' },
  2: { titulo: 'Auditoría de calidad', lead: 'Todos los cursos con temas que ya pasaron la primera revisión. Asígnese un curso para abrirlo y revisarlo: apruebe los recursos, después cada unidad y al final el curso completo.', vacio: 'Todavía no hay cursos por revisar', vacioTx: 'Aparecerán cuando un auditor pedagógico apruebe un tema y se lo envíe.' }
}

// Cómo ve cada auditor las unidades de un curso: «resumen» (una tarjeta con sus temas) o «detalle» (con todos los recursos). Lo recuerda el navegador.
const VISTA = 'praxia.auditor.vista'
const leerVista = () => { try { return localStorage.getItem(VISTA) === 'detalle' ? 'detalle' : 'resumen' } catch { return 'resumen' } }
const VISTAS = [
  ['resumen', 'Resumen', <><rect x="4" y="4" width="16" height="6" rx="1.8" /><rect x="4" y="14" width="16" height="6" rx="1.8" /></>],
  ['detalle', 'Detallada', <><path d="M9 6h11M9 12h11M9 18h11" /><path d="M4.5 6h.01M4.5 12h.01M4.5 18h.01" /></>]
]

export default function AuditoriaUnidades({ nivel = 1, pestanas }) {
  const [filas, setFilas] = useState(null)
  const [error, setError] = useState('')
  const [q, setQ] = useState('')
  const [abierto, setAbierto] = useState(() => (leerHash('p') && leerHash('c') ? { propietario_id: leerHash('p'), proyecto_id: leerHash('c') } : null))
  useEffect(() => { if (location.hash.startsWith('#/mis-cursos-diseno')) ponerHash(abierto ? { p: abierto.propietario_id, c: abierto.proyecto_id } : { p: '', c: '', r: '', parte: '', u: '' }) }, [abierto])
  const cargar = useCallback(async () => { try { setFilas(await api('GET', nivel === 2 ? '/auditoria-unidades/general/mias' : '/auditoria-unidades/mias')); setError('') } catch (e) { setError(e.message || 'No se pudo cargar.') } }, [nivel])
  useEffect(() => { if (!abierto) cargar() }, [abierto, cargar])
  useAlNotificar((n) => { if (!abierto && n.para === 'auditor' && (n.nivel || 1) === nivel) cargar() })
  useAlCambiarMensajes(() => { if (!abierto) cargar() }) // también lo que pasa en un curso silenciado
  const silencios = useSilencios(nivel === 2 ? 'calidad' : 'pedagogico')
  const tx = TEXTOS[nivel], reparto = useCalidad(nivel === 2, filas, cargar, Boolean(abierto))
  if (abierto) return <CursoAuditor nivel={nivel} propietario={abierto.propietario_id} proyecto={abierto.proyecto_id} volver={nivel === 2 ? tx.titulo : 'Cursos asignados'} onVolver={() => setAbierto(null)} />
  const buscados = (filas || []).filter((f) => coincideCurso(f, q)), visibles = reparto.listo ? buscados.filter((f) => reparto.pasa(f)) : []
  return (
    <div className="wrapx fade">
      <Titulo icono="inicio">
        <h1>{tx.titulo}</h1>
        <p className="lead">{tx.lead}</p>
      </Titulo>
      {pestanas}
      <VideosPorRevisar nivel={nivel} onAsignado={cargar} />
      {error && <div className="msg err" role="alert">{error}</div>}
      {(filas === null || (filas.length > 0 && !reparto.listo)) && !error && <p className="aud-cargando" role="status">Cargando…</p>}
      {filas && filas.length === 0 && <Vacio titulo={tx.vacio}>{tx.vacioTx}</Vacio>}
      {reparto.error && <div className="msg err" role="alert">{reparto.error}</div>}
      {filas && filas.length > 0 && <div className="asd-buscar aud-buscar"><BuscarCurso valor={q} onCambiar={setQ} n={visibles.length} /></div>}
      {filas && filas.length > 0 && reparto.gente && (
        <div className="asd-tabs cal-tabs" role="group" aria-label="Filtrar cursos">
          {FILTROS_CALIDAD.map(([k, t, cls]) => <button key={k} type="button" className={cls + (reparto.filtro === k ? ' on' : '')} aria-pressed={reparto.filtro === k} onClick={() => reparto.setFiltro(k)}>{t} <span>{buscados.filter((f) => reparto.pasa(f, k)).length}</span></button>)}
        </div>
      )}
      {filas && filas.length > 0 && reparto.listo && visibles.length === 0 && (buscados.length ? <Vacio titulo="No hay cursos en esta lista">{q.trim() ? (buscados.length === 1 ? 'Hay 1 curso con ese nombre' : 'Hay ' + buscados.length + ' cursos con ese nombre') + ' en otra pestaña. ' : 'Mire las otras pestañas. '}<button type="button" className="btn sm sec" onClick={() => reparto.setFiltro('todos')}>Ver en «Todos»</button></Vacio> : <Vacio titulo={'Ningún curso coincide con «' + q.trim() + '»'}>Pruebe con otra palabra del nombre.</Vacio>)}
      {visibles.length > 0 && (
        <div className="asd-lista" role="list">
          <div className="asd-fila aud-fila asd-cab" aria-hidden="true"><span>Curso</span><span>Docente</span><span>Diseñador</span><span>Temas</span><span /></div>
          {visibles.map((f, i) => {
            const nombre = f.curso || f.proyecto_id
            const listos = f.aprobados + (nivel === 1 ? f.con_general + (f.cambiados || 0) : 0) // para el pedagógico, lo que ya envió a calidad está aprobado
            const suyos = nivel === 2 ? f.con_general : f.con_auditor, corregidos = nivel === 2 ? f.general_corregidos : f.corregidos
            const suya = (k) => (nivel === 2 ? f['general_' + k] || 0 : (f[k] || 0) - (f['general_' + k] || 0)) // al pedagógico no se le cuenta lo de los temas que ya envió a calidad
            const porSubir = suya('por_publicar'), cambiando = suya('modificando') - porSubir // lo que falta publicar viene contado en lo que cambia el diseñador
            return (
              <div className={'asd-fila aud-fila' + (suyos > 0 ? ' pend' : listos > 0 ? ' hecha' : '') + claseSilencio(silencios, f)} role="listitem" style={{ '--i': Math.min(i, 10) }} key={f.propietario_id + '/' + f.proyecto_id}>
                <div className="asd-nom"><b>{nombre}</b><div className="aud-nom-et"><FormacionCurso formacion={f.formacion} corta />{f.programa && <small>{f.programa}</small>}</div></div>
                <Persona rol="Docente" nombre={f.docente} />
                {f.disenador ? <Varios rol="Diseñador" nombres={f.disenador} /> : <div className="asd-doc"><span className="asd-lbl">Diseñador</span>Sin asignar</div>}
                <div className="aud-cuentas">
                  <span className="asd-lbl">Temas</span>
                  <AvanceTemas f={f} nivel={nivel} listos={listos} suyos={suyos} corregidos={corregidos} cambiando={cambiando} porSubir={porSubir} />
                </div>
                <div className="aud-acc">{reparto.mio(f) ? <button type="button" className={'btn sm' + (suyos > 0 ? '' : ' sec')} aria-label={'Abrir ' + nombre} onClick={() => setAbierto(f)}>Abrir{FLECHA}</button> : <Asignarmelo f={f} nombre={nombre} reparto={reparto} pendiente={suyos > 0} />}</div>
                {reparto.gente && <AsignarCalidad f={f} nombre={nombre} reparto={reparto} />}
                <Silenciar f={f} silencios={silencios} />
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

function CursoAuditor({ nivel, propietario, proyecto, volver, onVolver }) {
  const [c, setC] = useState(null)
  useAgrupacion(c)
  const [error, setError] = useState('')
  const [ajeno, setAjeno] = useState(null) // calidad: el curso no está asignado a esta persona → { yo, curso, auditores }
  const [falla, setFalla] = useState('') // al aprobar una unidad o el curso
  const [ocupada, setOcupada] = useState('')
  const [unidad, setUnidad] = useState(null) // la unidad abierta en el editor: una a la vez
  const [viendo, setViendo] = useState(null) // su recurso abierto; sin él se ve el aviso de EditorUnidad
  const [revisa, setRevisa] = useState({}) // temas ya enviados a calidad que abrió con «Revisar tema»
  const [vista, setVista] = useState(leerVista)
  const verComo = (v) => { setVista(v); try { localStorage.setItem(VISTA, v) } catch { /* solo mientras esté abierta */ } }
  const [envio, setEnvio] = useState(null) // temas que pasan al auditor de calidad
  const [parte, setParte] = useState(() => leerHash('parte'))
  const [confirmar, dialogo] = useConfirmar()
  const base = '/auditoria-unidades/' + (nivel === 2 ? 'general/' : 'cursos/') + encodeURIComponent(propietario) + '/' + encodeURIComponent(proyecto)
  const cargar = useCallback(async () => { try { setC(await api('GET', base)); setError(''); setAjeno(null) } catch (e) { const no = e.estado === 403 && e.datos && e.datos.sinAsignar ? e.datos : null; setAjeno(no); setError(no ? '' : e.message || 'No se pudo cargar el curso.'); if (e.estado === 403) { setC(null); setUnidad(null); setViendo(null) } } }, [base])
  // Se mantiene al día solo: pueden enviarle temas o devolverle correcciones mientras tiene la pantalla abierta.
  useSondeo(cargar, { activo: base, cada: 20000 })
  useAlNotificar((n) => { if (n.para === 'auditor' && n.propietario_id === propietario && n.proyecto_id === proyecto) cargar() })
  useAlCambiarMensajes(cargar)
  const [chat, setChat] = useState(() => { const x = chatDeHash(leerHash('chat')); return x ? x.unidad : null }) // unidad con el chat abierto
  useEffect(() => { ponerHash({ chat: '' }) }, [])
  const cual = (unidad) => ({ rol: 'auditor', nivel, propietario, proyecto, unidad })
  const abierta = (c && unidad !== null && c.unidades.find((u) => u.unidad === unidad)) || null
  const cambiar = (n) => { setRevisa({}); setParte(''); setUnidad(n); setViendo(primerRecurso(c.unidades.find((u) => u.unidad === n), nivel)) }
  // Desde la vista detallada: abre ese recurso en el editor de su unidad (con su tema desplegado, si ya lo había enviado).
  const abrirRecurso = (u, r) => { setRevisa(yaEnviado(r.auditoria, nivel) ? { [r.auditoria.tema]: true } : {}); setParte(''); setUnidad(u.unidad); setViendo(r) }
  // Recargar la página vuelve a abrir el recurso (o la unidad) que se estaba viendo.
  const leido = useRef(false)
  useEffect(() => {
    if (leido.current || !c) return
    leido.current = true
    const k = leerHash('r'), r = k && c.unidades.flatMap((u) => u.recursos).find((x) => (x.codigo || x.id) === k), n = Number(leerHash('u'))
    if (r && r.auditoria.listo) { setUnidad(r.unidad); setViendo(r) } else if (!k && n && c.unidades.some((u) => u.unidad === n)) cambiar(n); else if (k || n) ponerHash({ r: '', parte: '', u: '' })
  }, [c]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (leido.current) ponerHash(viendo ? { r: viendo.codigo || viendo.id, parte: parte !== 'recurso' ? parte : '', u: '' } : { r: '', parte: '', u: unidad === null ? '' : unidad }) }, [viendo, parte, unidad])
  const aprobar = async (clave, ruta, pregunta, aviso) => {
    if (!(await confirmar(pregunta))) return
    setOcupada(clave); setFalla('')
    try { await api('POST', base + ruta, {}); avisar({ tono: 'verde', ...aviso }); await cargar() } catch (e) { setFalla(e.message || 'No se pudo aprobar.'); cargar() }
    setOcupada('')
  }
  const aprobarUnidad = (u) => aprobar('u' + u.unidad, '/unidades/' + u.unidad + '/aprobar', { titulo: '¿Aprobar la Unidad ' + u.unidad + '?', texto: 'Queda como ' + (abiertoPorModulos() ? 'revisado y correcto' : 'revisada y correcta') + '. Si más adelante ve algo, puede pedir una corrección y ese tema vuelve a revisión.', textoConfirmar: 'Aprobar la unidad' }, { titulo: 'Unidad ' + u.unidad + ' aprobada', texto: 'El diseñador y el auditor pedagógico ya recibieron el aviso.' })
  const aprobarCurso = () => aprobar('curso', '/aprobar', { titulo: '¿Aprobar el curso completo?', texto: 'Queda marcado como aprobado y se les avisa al diseñador y al auditor pedagógico. Si después cambia algo o pide una corrección, vuelve a quedar en revisión.', textoConfirmar: 'Aprobar el curso' }, { titulo: 'Curso aprobado', texto: 'El diseñador y el auditor pedagógico ya recibieron el aviso.' })
  // El pedagógico devuelve el curso a diseño sin pedir correcciones: los temas que tiene quedan como si no se los hubieran enviado. No cambia nada de los recursos.
  const suyos = c && nivel === 1 ? c.unidades.flatMap((u) => u.temas).filter((t) => t.estado === 'con_auditor') : []
  const devolver = async () => {
    const n = suyos.length, enCalidad = c.unidades.flatMap((u) => u.temas).length - n, uno = n === 1
    const pedidas = suyos.reduce((s, t) => s + t.correcciones, 0), sueltas = c.unidades.flatMap((u) => u.recursos).reduce((s, r) => s + (r.auditoria.sinEnviar || 0), 0)
    let hecho = null
    if (!(await confirmar({
      tono: 'aviso', icono: IconoDevolver, titulo: '¿Devolver el curso a diseño?',
      texto: (uno ? 'El tema que tiene usted vuelve a diseño como si no se lo hubieran enviado' : 'Los ' + n + ' temas que tiene usted vuelven a diseño como si no se los hubieran enviado') + (enCalidad ? '.' : ', y el curso sale de su lista hasta que ' + (uno ? 'lo' : 'los') + ' envíen de nuevo.') + '\nNo se pierde nada: quedan los cambios que hicieron los diseñadores y lo que usted ya aprobó o comentó.',
      items: [
        enCalidad > 0 && (enCalidad === 1 ? 'El tema que ya envió a calidad sigue allá.' : 'Los ' + enCalidad + ' temas que ya envió a calidad siguen allá.'),
        pedidas > 0 && { icono: IconoEditar, texto: 'Pidió correcciones en ' + (pedidas === 1 ? '1 recurso' : pedidas + ' recursos') + ': diseño dejará de verlas. Cuando se ' + (pedidas === 1 ? 'lo envíen otra vez, le saldrá' : 'los envíen otra vez, le saldrán') + ' para revisar.' },
        sueltas > 0 && { icono: IconoEditar, texto: sueltas === 1 ? 'Tiene 1 comentario en capturas sin enviar: queda guardado, pero diseño no lo verá.' : 'Tiene ' + sueltas + ' comentarios en capturas sin enviar: quedan guardados, pero diseño no los verá.' }
      ].filter(Boolean),
      campo: { etiqueta: 'Mensaje para los diseñadores (opcional)', placeholder: 'Por ejemplo: falta terminar la Unidad 2', ayuda: 'Les llega en la notificación.', max: 280 },
      textoConfirmar: 'Devolver el curso', textoOcupado: 'Devolviendo…', accion: async (motivo) => { hecho = await api('POST', base + '/devolver', { motivo }) }
    }))) return
    avisar({ tono: 'naranja', icono: 'volver', titulo: enCalidad ? 'Temas devueltos a diseño' : 'Curso devuelto a diseño', texto: hecho.disenadores === 0 ? 'Este curso no tiene diseñador: nadie recibió el aviso.' : hecho.disenadores === 1 ? 'El diseñador lo verá en sus notificaciones.' : 'Los diseñadores lo verán en sus notificaciones.' })
    if (enCalidad) cargar(); else onVolver()
  }
  const asignarmelo = async () => {
    setOcupada('asignar'); setFalla('')
    try { await api('POST', '/auditoria-unidades/general/asignar', { propietarioId: propietario, proyectoId: proyecto, agregar: [ajeno.yo], quitar: [] }); await cargar() } catch (e) { setFalla(e.message || 'No se pudo asignar.') }
    setOcupada('')
  }
  const nombre = (c && (c.curso || c.id)) || (ajeno && ajeno.curso) || 'Curso'
  // Puede corregir textos mientras el tema esté con él y el diseñador no lo esté cambiando.
  const { auditoria: av } = (viendo && abierta && abierta.recursos.find((r) => r.id === viendo.id)) || viendo || {}
  const editor = { auditor: nivel, curso: nombre, formacion: c ? c.formacion : null, unidad: abierta, unidades: c ? c.unidades.map((u) => ({ unidad: u.unidad, nombre: nombreDe(u), hecha: unidadHecha(u, nivel) })) : [], onUnidad: cambiar, revisa, onRevisar: (tema, abrir) => setRevisa((x) => ({ ...x, [tema]: abrir })), onElegir: (r, p) => { setParte(p || 'recurso'); setViendo(r) }, onCerrar: () => { setUnidad(null); setViendo(null); cargar() } }
  const faltan = c ? c.unidadesPorAprobar : []
  return (
    <div className="wrapx fade">
      {dialogo}
      <div className="crumbs"><button className="lnk" onClick={onVolver}>{volver}</button> <span aria-hidden="true">›</span> <b>{nombre}</b></div>
      <div className="aud-cab">
        <Titulo icono="inicio">
          <h1>{nombre}</h1>
          <div className="aud-meta">{c && <FormacionCurso formacion={c.formacion} />}<p className="lead">{c ? [c.programa, 'Docente: ' + c.docente].filter(Boolean).join(' · ') : error || ajeno ? '' : 'Cargando…'}</p></div>
        </Titulo>
        <div className="aud-cab-acc">
          {c && c.carpeta && <a className="btn sec" href={c.carpeta} target="_blank" rel="noreferrer" title="Se abre en otra pestaña"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V7z" /></svg>Carpeta de Drive</a>}
          {suyos.length > 0 && <button type="button" className="btn sec" title="Vuelve a diseño como si no se lo hubieran enviado, sin pedir correcciones" onClick={devolver}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 14L4 9l5-5" /><path d="M4 9h10.5a5.5 5.5 0 010 11H11" /></svg>Devolver curso</button>}
        </div>
      </div>
      {(error || falla) && <div className="msg err" role="alert">{error || falla}</div>}
      {ajeno && (
        <div className="asd-vacio aud-ajeno">
          <span className="aud-curso-ic" aria-hidden="true"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><rect x="5" y="11" width="14" height="9" rx="2.5" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg></span>
          <b>Este curso no está asignado a usted</b>
          <span>{ajeno.auditores.length ? 'Está a cargo de ' + ajeno.auditores.join(', ') + '. Si también lo va a revisar, asígneselo.' : 'Nadie lo tiene a cargo. Asígneselo para abrirlo y revisarlo.'}</span>
          <div><button type="button" className="btn sm" disabled={!!ocupada} onClick={asignarmelo}>{ocupada === 'asignar' ? 'Asignando…' : 'Asignármelo'}</button><button type="button" className="btn sm sec" onClick={onVolver}>Volver a los cursos</button></div>
        </div>
      )}
      {c && c.unidades.length === 0 && <Vacio titulo={nivel === 2 ? 'Este curso no tiene temas en la segunda revisión' : 'El diseñador todavía no ha enviado temas'}>{nivel === 2 ? 'Aparecerán cuando el auditor pedagógico se los envíe.' : 'Cuando termine uno y lo envíe, aparecerá aquí con todos sus recursos.'}</Vacio>}
      {c && c.unidades.length > 0 && (c.aprobado || nivel === 2) && (
        <div className={'aud-curso' + (c.aprobado ? ' aprobado' : faltan.length ? '' : ' lista')}>
          <span className="aud-curso-ic" aria-hidden="true"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">{c.aprobado ? ICONO.aprobado : <path d="M4 6h16M4 12h16M4 18h10" />}</svg></span>
          <div><b>{c.aprobado ? 'Curso aprobado' : faltan.length ? 'Aprobación del curso' : 'El curso está listo para aprobar'}</b>
            <span>{c.aprobado ? 'Lo aprobó ' + (c.aprobado.aprobado_por || 'el auditor de calidad') + ' el ' + new Date(c.aprobado.aprobado_en).toLocaleDateString() + '.' : faltan.length ? 'Podrá aprobarlo cuando todas las unidades estén aprobadas. ' + (faltan.length === 1 ? 'Falta la Unidad ' + faltan[0] : 'Faltan las unidades ' + faltan.slice(0, -1).join(', ') + ' y ' + faltan[faltan.length - 1]) + '.' : 'Todas las unidades quedaron aprobadas.'}</span></div>
          {!c.aprobado && faltan.length === 0 && <button type="button" className="btn sm" disabled={!!ocupada} onClick={aprobarCurso}>{ocupada === 'curso' ? 'Aprobando…' : 'Aprobar el curso'}</button>}
        </div>
      )}
      {c && c.unidades.length > 0 && (
        <div className="aud-vista">
          <p>{c.unidades.length === 1 ? '1 unidad' : c.unidades.length + ' unidades'}</p>
          <div role="group" aria-label="Cómo ver las unidades">
            {VISTAS.map(([k, t, d]) => <button key={k} type="button" aria-pressed={vista === k} title={k === 'detalle' ? 'Con todos los recursos de cada tema' : 'Solo las unidades y sus temas'} onClick={() => verComo(k)}><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>{t}</button>)}
          </div>
        </div>
      )}
      <div className="aud-unidades">
        {c && c.unidades.map((u) => <UnidadAuditor key={u.unidad} u={u} nivel={nivel} descarga={<DescargarUnidad nivel={nivel} proyecto={proyecto} propietario={propietario} curso={nombre} unidad={u.unidad} recursos={u.recursos} texto="Descargar HTML (.zip)" className="btn sm sec" />} detalle={vista === 'detalle'} onRecurso={(r) => abrirRecurso(u, r)} cual={cual(u.unidad)} ocupada={ocupada} onChat={() => setChat(u.unidad)} onAbrir={() => cambiar(u.unidad)} onAprobar={() => aprobarUnidad(u)} onEnviar={(t) => setEnvio({ unidad: u.unidad, tema: t.tema, nivel: 2, opciones: u.temas.filter((x) => x.estado === 'con_auditor' && temaCompleto(x)) })} />)}
      </div>
      {envio && <EnviarTemas envio={envio} desde="auditor" revisores={c ? c.generales : []} enviar={async (cuerpo) => { await api('POST', base + '/unidades/' + envio.unidad + '/enviar', cuerpo); cargar() }} onCerrar={() => setEnvio(null)} />}
      {chat != null && c && !abierta && c.unidades.some((u) => u.unidad === chat) && <ChatUnidad key={chat} cual={cual(chat)} pedir={(m, cuerpo, id) => api(m, base + '/unidades/' + chat + '/chat' + (id ? '/' + id : ''), cuerpo)} onCerrar={() => { setChat(null); cargar() }} />}
      {abierta && viendo && <EditorRecurso {...editor} proyecto={proyecto} propietario={propietario} soloLectura={av.nivel !== nivel || !av.listo} recurso={viendo} recursos={abierta.recursos} parteInicial={parte} onParte={setParte} onActualizar={cargar} />}
      {abierta && !viendo && <EditorUnidad key={unidad} {...editor} />}
    </div>
  )
}

const nombreDe = (u) => (u.nombre && u.nombre !== 'Unidad ' + u.unidad ? u.nombre : '')
const temaEnviado = (t, nivel) => nivel === 1 && t.estado !== 'con_auditor'
// ¿Terminó con la unidad? El pedagógico, cuando ya envió todos sus temas; el de calidad, cuando la aprueba.
const unidadHecha = (u, nivel) => (nivel === 2 ? u.aprobada : !u.porLlegar.length && u.temas.every((t) => temaEnviado(t, nivel)))
// Con qué se abre una unidad: lo que le toca revisar o, si no hay nada, el primero que pueda abrir. null: el pedagógico ya envió todos los temas, o el diseñador los está cambiando.
function primerRecurso(u, nivel) {
  const suyos = u.recursos.filter((r) => !yaEnviado(r.auditoria, nivel)), cod = (r) => String(r.codigo || r.id)
  return siguientePorRevisar(suyos, undefined, nivel) || suyos.filter((r) => r.auditoria.listo && (r.conContenido || r.actividadVideo)).sort((a, b) => (a.tema || 0) - (b.tema || 0) || cod(a).localeCompare(cod(b), undefined, { numeric: true }))[0] || null
}
const orden = (r) => String(r.codigo || r.id), cuantos = (n) => (n === 1 ? '1 recurso' : n + ' recursos')
const PALOMA = <path d="M5 12.5l4.5 4.5L19 7" />
const ICONO = { aprobado: PALOMA, lista: PALOMA, corregido: <><path d="M20 11a8 8 0 10-2.3 6" /><path d="M20 5v6h-6" /></>, correccion: <><path d="M12 6v7" /><path d="M12 17.5h.01" /></>, modificando: <path d="M4 20l4-1L19 8l-3-3L5 16z" />, publicar: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5v5l3 2" /></>, sin: null }

// Cuándo se publicó por última vez algo de un tema (al pasar el cursor, también cuándo le llegó a este auditor) y, si el pedagógico ya lo pasó, cuándo lo envió a calidad.
function fechasTema(t, nivel) {
  const llego = nivel === 2 ? t.general_en : t.enviada_en, l = [['Actualizado', t.actualizado || llego, 'Última actualización: ' + fechaLarga(t.actualizado || llego) + '\nRecibido: ' + fechaLarga(llego)]]
  return temaEnviado(t, nivel) && t.general_en ? [...l, ['Enviado a calidad', t.general_en, 'Enviado a calidad: ' + fechaLarga(t.general_en)]] : l
}
const Cuando = ({ l }) => l.map(([que, v, ayuda]) => <time key={que} className="aud-cuando" dateTime={v} title={ayuda}>{que} {cuando(v)}</time>)

// Un tema dentro de la tarjeta de su unidad: en qué va y, con todo aprobado, el botón para enviarlo a calidad.
function TemaAuditor({ t, nivel, sinEnviar, ocupada, onEnviar }) {
  const enviado = temaEnviado(t, nivel), completo = temaCompleto(t), lista = nivel === 1 && !enviado && completo
  const clase = enviado || (completo && !lista) ? 'aprobado' : lista ? 'lista' : t.corregidos ? 'corregido' : t.correcciones ? 'correccion' : 'sin'
  return (
    <li className={'aud-tema ' + clase}>
      <span className="aud-ic" aria-hidden="true"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">{ICONO[clase]}</svg></span>
      <div><b>Tema {t.tema}{t.presentacion && <small> y presentación</small>}</b>
        <span>{clase === 'aprobado' ? 'Tema aprobado' : lista ? 'Listo para enviar' : [t.aprobados + ' de ' + t.total + (t.total === 1 ? ' aprobado' : ' aprobados'), t.corregidos > 0 && t.corregidos + (t.corregidos === 1 ? ' corregido' : ' corregidos'), t.correcciones > 0 && t.correcciones + ' en corrección'].filter(Boolean).join(' · ')}</span>{sinEnviar > 0 && <span className="aud-sinenviar">{sinMandar(sinEnviar)}</span>}<Cuando l={fechasTema(t, nivel).slice(0, 1)} /></div>
      {lista && <button type="button" className="btn sm" disabled={!!ocupada} aria-haspopup="dialog" aria-label={'Enviar el Tema ' + t.tema + ' al auditor de calidad'} onClick={() => onEnviar(t)}>Enviar a calidad{FLECHA}</button>}
    </li>
  )
}
// Vista detallada: un recurso, que se abre al pulsar la fila.
function Recurso({ r, nivel, onAbrir }) {
  const a = r.auditoria, g = grupoAud(a, nivel), n = a.mensajes.length, mod = !yaEnviado(a, nivel) && loModifica(a)
  return (
    <li>
      <button type="button" className={'aud-rec ' + (mod ? 'modificando' : g)} disabled={!a.listo} title={a.listo ? undefined : porQueNoAbre(a)} onClick={() => onAbrir(r)}>
        <span className="aud-ic" aria-hidden="true"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">{mod ? (sinPublicar(a) ? ICONO.publicar : ICONO.modificando) : ICONO[g]}</svg></span>
        <span className="aud-rt"><b>{r.titulo || (r.tema ? 'Sin título' : 'Presentación de la unidad')}</b><small>{orden(r)}{n > 0 && ' · ' + n + (n === 1 ? ' comentario' : ' comentarios')}</small>{a.sinEnviar > 0 && <small className="aud-sinenviar">{sinMandar(a.sinEnviar)}</small>}<PartesAud r={r} vista={nivel} /></span>
        {(g !== 'sin' || a.cambio || !a.listo) && <span className="aud-est">{estadoAud(a, nivel).texto}</span>}
        <svg className="aud-ir" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
      </button>
    </li>
  )
}
// Vista detallada: un tema con sus recursos. Lo que el pedagógico ya envió a calidad está aprobado: sale recogido y solo se consulta.
function TemaDetalle({ t, nivel, recursos, filtrado, ocupada, onAbrir, onEnviar }) {
  const enviado = temaEnviado(t, nivel), completo = temaCompleto(t)
  const [ver, setVer] = useState(false)
  if (!recursos.length) return null
  const abierto = !enviado || ver || filtrado
  const pres = recursos.filter((r) => !r.tema), suyos = recursos.filter((r) => r.tema)
  const filas = (l) => <ul>{l.map((r) => <Recurso key={r.id} r={r} nivel={nivel} onAbrir={onAbrir} />)}</ul>
  return (
    <section className="aud-td">
      <div className="aud-td-cab">
        <div className="aud-td-tit"><h3>Tema {t.tema}</h3><Cuando l={fechasTema(t, nivel)} /></div>
        {(enviado || completo) && <span className="aud-chip aprobado">Tema aprobado</span>}
        {enviado && !filtrado && <button type="button" className="btn sm sec" aria-expanded={ver} aria-label={(ver ? 'Ocultar' : 'Revisar') + ' el Tema ' + t.tema} onClick={() => setVer(!ver)}>{ver ? 'Ocultar' : 'Revisar tema'}</button>}
        {nivel === 1 && !enviado && completo && <button type="button" className="btn sm" disabled={!!ocupada} aria-haspopup="dialog" aria-label={'Enviar el Tema ' + t.tema + ' al auditor de calidad'} onClick={() => onEnviar(t)}>Enviar a calidad{FLECHA}</button>}
      </div>
      {abierto && pres.length > 0 && <><h4>Presentación de la unidad <small>va con el Tema {t.tema}</small></h4>{filas(pres)}</>}
      {abierto && suyos.length > 0 && <>{pres.length > 0 && <h4>Recursos del tema</h4>}{filas(suyos)}</>}
    </section>
  )
}
// La tarjeta de una unidad: cómo va, sus temas y el botón que la abre en el editor (en el resumen toda la tarjeta lo pulsa; en la detallada se pulsa cada recurso).
function UnidadAuditor({ u, nivel, descarga, detalle, onRecurso, cual, ocupada, onChat, onAbrir, onAprobar, onEnviar }) {
  const total = u.recursos.length, nombre = nombreDe(u)
  const cuenta = Object.fromEntries(ESTADOS_AUD.map((e) => [e.id, u.recursos.filter((r) => grupoAud(r.auditoria, nivel) === e.id).length]))
  const [filtro, setFiltro] = useState('') // en la detallada, las cifras filtran los recursos
  const visto = filtro && cuenta[filtro] > 0 ? filtro : ''
  const deTema = (t) => u.recursos.filter((r) => r.auditoria.tema === t.tema && (!visto || grupoAud(r.auditoria, nivel) === visto)).sort((a, b) => orden(a).localeCompare(orden(b), undefined, { numeric: true }))
  const deDiseno = u.recursos.filter((r) => !yaEnviado(r.auditoria, nivel) && loModifica(r.auditoria)), porSubir = deDiseno.filter((r) => sinPublicar(r.auditoria)).length, cambiando = deDiseno.length - porSubir
  const toca = siguientePorRevisar(u.recursos, undefined, nivel)
  const empezo = cuenta.aprobado + cuenta.correccion + cuenta.corregido > 0
  const lista = nivel === 2 && !u.aprobada && !u.porLlegar.length && u.temas.every(temaCompleto)
  const porEnviar = u.temas.filter((t) => !temaEnviado(t, nivel)), listos = nivel === 1 ? porEnviar.filter(temaCompleto) : []
  const falta = u.porLlegar.length > 0 ? 'Falta que llegue' + (u.porLlegar.length > 1 ? 'n ' : ' ') + listaTemas(u.porLlegar) : ''
  // Sin nada por revisar: qué sigue o a quién espera.
  const espera = u.aprobada ? ['aprobado', 'Unidad aprobada'] : nivel === 1 && !porEnviar.length ? (falta ? ['espera', falta] : ['aprobado', 'Todos los temas aprobados']) : listos.length ? ['aprobado', 'Puede enviar ' + listaTemas(listos.map((t) => t.tema))] : cuenta.correccion || deDiseno.length || nivel === 1 || !falta ? ['espera', 'Esperando al diseñador'] : ['espera', falta]
  return (
    <article className={'aud-card' + (detalle ? ' det' : '')}>
      <header className="aud-card-cab">
        <span className="mx4-n aud-n">{u.unidad}</span>
        <div className="aud-card-tit"><h2>{nombre || 'Unidad ' + u.unidad}</h2><small>{[nombre && 'Unidad ' + u.unidad, (toca || lista || espera[1] !== falta) && falta].filter(Boolean).join(' · ')}</small></div>
        {!toca && !lista && <span className={'aud-chip ' + espera[0]}>{espera[1]}</span>}
        <div className="aud-card-acc">
          {descarga}
          <BotonChat cual={cual} total={u.chat} onClick={onChat} />
          {lista && <button type="button" className="btn sm" disabled={!!ocupada} onClick={onAprobar}>{ocupada === 'u' + u.unidad ? 'Aprobando…' : 'Aprobar la unidad'}</button>}
          <button type="button" className={'btn sm aud-abrir' + (toca ? '' : ' sec')} aria-label={(toca ? (empezo ? 'Seguir revisando' : 'Empezar a revisar') : 'Abrir') + ' la Unidad ' + u.unidad} onClick={onAbrir}>{toca ? (empezo ? 'Seguir revisando' : 'Empezar a revisar') : lista ? 'Abrir' : 'Abrir la unidad'}{FLECHA}</button>
        </div>
      </header>
      <div className="aud-avance">
        <div className="aud-avance-tx">
          <p><b>{cuenta.aprobado}</b> de {total} {total === 1 ? 'recurso aprobado' : 'recursos aprobados'}</p>
          {!detalle && cuenta.aprobado < total && <ul aria-label="Los demás recursos">{ESTADOS_AUD.filter((e) => e.id !== 'aprobado' && cuenta[e.id] > 0).map((e) => <li key={e.id} className={e.id}><i aria-hidden="true" /><b>{cuenta[e.id]}</b> {(cuenta[e.id] === 1 ? e.uno : e.varios).toLowerCase()}</li>)}</ul>}
        </div>
        <div className="aud-barra" aria-hidden="true">
          {ESTADOS_AUD.filter((e) => e.id !== 'sin').map((e) => <i key={e.id} className={e.id} style={{ flexGrow: cuenta[e.id] }} />)}
          <i className="sin" style={{ flexGrow: cuenta.sin }} />
        </div>
        {deDiseno.length > 0 && <p className="aud-mod" role="status">{cambiando > 0 ? 'El diseñador está modificando ' + cuantos(cambiando) + (porSubir > 0 ? ' y le falta publicar ' + porSubir : '') : 'Al diseñador le falta publicar ' + cuantos(porSubir)}: podrá {deDiseno.length === 1 ? 'abrirlo' : 'abrirlos'} cuando {cambiando > 0 ? 'termine' : 'lo haga'}.</p>}
        {detalle && (
          <div className="aud-cifras" role="group" aria-label="Ver solo los recursos de un estado">
            {ESTADOS_AUD.map((e) => <button key={e.id} type="button" className={e.id} aria-pressed={visto === e.id} disabled={!cuenta[e.id]} onClick={() => setFiltro(visto === e.id ? '' : e.id)}><i aria-hidden="true" /><b>{cuenta[e.id]}</b>{cuenta[e.id] === 1 ? e.uno : e.varios}</button>)}
            {visto && <button type="button" className="todos" onClick={() => setFiltro('')}>Ver todos</button>}
          </div>
        )}
      </div>
      {detalle ? u.temas.map((t) => <TemaDetalle key={t.tema} t={t} nivel={nivel} recursos={deTema(t)} filtrado={!!visto} ocupada={ocupada} onAbrir={onRecurso} onEnviar={onEnviar} />)
        : <ul className="aud-temas">{u.temas.map((t) => <TemaAuditor key={t.tema} t={t} nivel={nivel} sinEnviar={u.recursos.reduce((n, r) => n + (r.auditoria.tema === t.tema ? r.auditoria.sinEnviar || 0 : 0), 0)} ocupada={ocupada} onEnviar={onEnviar} />)}</ul>}
    </article>
  )
}
