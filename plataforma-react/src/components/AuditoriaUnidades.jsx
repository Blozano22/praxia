import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../lib/api.js'
import { leerHash, ponerHash } from '../lib/hashEstado.js'
import { useSondeo } from '../lib/sondeo.js'
import Titulo from './Titulo.jsx'
import BuscarCurso, { coincideCurso } from './BuscarCurso.jsx'
import EditorRecurso from './EditorRecurso.jsx'
import { useConfirmar } from './Confirmar.jsx'
import AsignarCalidad, { FILTROS_CALIDAD, useCalidad } from './AsignarCalidad.jsx'
import { colorAv, iniciales } from './AsignacionDiseno.jsx'
import { ESTADOS_AUD, PartesAud, estadoAud, grupoAud, loModifica, MODIFICA, siguientePorRevisar, temaCompleto } from './PanelAuditoria.jsx'
import { BotonChat, chatDeHash, ChatUnidad, EnviarTemas } from './Conversacion.jsx'
import { avisar, listaTemas, useAlCambiarMensajes, useAlNotificar } from '../lib/notificaciones.js'
import Silenciar, { claseSilencio, useSilencios } from './Silenciar.jsx'
import './asignacion-diseno.css'
import './auditoria-unidades.css'

// Pantalla de los auditores. nivel 1: el auditor pedagógico (los cursos que le asignan); nivel 2: el auditor de calidad (todos los que pasaron la primera revisión).
const FLECHA = <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
const Persona = ({ rol, nombre }) => <div className="asd-doc"><span className="asd-lbl">{rol}</span><span className="asd-doc-in"><span className="asd-av" style={colorAv(nombre)} aria-hidden="true">{iniciales(nombre)}</span><span>{nombre}</span></span></div>
const Vacio = ({ titulo, children }) => <div className="asd-vacio"><b>{titulo}</b><span>{children}</span></div>
const TEXTOS = {
  1: { titulo: 'Cursos asignados a mí', lead: 'Cursos que la coordinación le asignó para auditar. Le llegan tema por tema: apruebe cada recurso, su actividad y su bibliografía y, con el tema aprobado, envíeselo al auditor de calidad.', vacio: 'Aún no tiene cursos asignados', vacioTx: 'Cuando la coordinación le asigne un curso, aparecerá aquí.' },
  2: { titulo: 'Auditoría de calidad', lead: 'Todos los cursos con temas que ya pasaron la primera revisión. Repártanselos entre ustedes, apruebe los recursos, después cada unidad y al final el curso completo.', vacio: 'Todavía no hay cursos por revisar', vacioTx: 'Aparecerán cuando un auditor pedagógico apruebe un tema y se lo envíe.' }
}

export default function AuditoriaUnidades({ nivel = 1, pestanas }) {
  const [filas, setFilas] = useState(null)
  const [error, setError] = useState('')
  const [q, setQ] = useState('')
  const [abierto, setAbierto] = useState(() => (leerHash('p') && leerHash('c') ? { propietario_id: leerHash('p'), proyecto_id: leerHash('c') } : null))
  useEffect(() => { if (location.hash.startsWith('#/mis-cursos-diseno')) ponerHash(abierto ? { p: abierto.propietario_id, c: abierto.proyecto_id } : { p: '', c: '', r: '', parte: '' }) }, [abierto])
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
            const suyos = nivel === 2 ? f.con_general : f.con_auditor, corregidos = nivel === 2 ? f.general_corregidos : f.corregidos, cambiando = (nivel === 2 ? f.general_modificando : f.modificando) || 0
            return (
              <div className={'asd-fila aud-fila' + (suyos > 0 ? ' pend' : f.aprobados > 0 ? ' hecha' : '') + claseSilencio(silencios, f)} role="listitem" style={{ '--i': Math.min(i, 10) }} key={f.propietario_id + '/' + f.proyecto_id}>
                <div className="asd-nom"><b>{nombre}</b>{f.programa && <small>{f.programa}</small>}</div>
                <Persona rol="Docente" nombre={f.docente} />
                {f.disenador ? <Persona rol="Diseñador" nombre={f.disenador} /> : <div className="asd-doc"><span className="asd-lbl">Diseñador</span>Sin asignar</div>}
                <div className="aud-cuentas">
                  <span className="asd-lbl">Temas</span>
                  {f.curso_aprobado && <span className="aud-chip aprobado">Curso aprobado</span>}
                  {suyos > 0 && <span className="aud-chip sin">{suyos} {suyos === 1 ? 'tema' : 'temas'} {nivel === 2 ? 'por revisar' : 'con usted'}</span>}
                  {corregidos > 0 && <span className="aud-chip corregido">{corregidos} {corregidos === 1 ? 'recurso corregido' : 'recursos corregidos'}</span>}
                  {nivel === 1 && f.con_general > 0 && <span className="aud-chip general">{f.con_general} en calidad</span>}
                  {nivel === 1 && f.general_correcciones > 0 && <span className="aud-chip correccion">{f.general_correcciones} por corregir en calidad</span>}
                  {!f.curso_aprobado && f.aprobados > 0 && <span className="aud-chip aprobado">{f.aprobados} de {f.temas} aprobados</span>}
                  {cambiando > 0 && <span className="aud-chip espera">El diseñador está modificando {cambiando} {cambiando === 1 ? 'recurso' : 'recursos'}</span>}
                  {f.cambiados > 0 && <span className="aud-chip correccion">{f.cambiados === 1 ? '1 cambió después de aprobado' : f.cambiados + ' cambiaron después de aprobados'}</span>}
                  {f.con_auditor + f.con_general + f.aprobados + (f.cambiados || 0) === 0 && <span className="aud-nada">Ninguno enviado todavía</span>}
                </div>
                <div className="aud-acc"><button type="button" className={'btn sm' + (suyos > 0 ? '' : ' sec')} aria-label={'Abrir ' + nombre} onClick={() => setAbierto(f)}>Abrir{FLECHA}</button></div>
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
  const [error, setError] = useState('')
  const [falla, setFalla] = useState('') // al aprobar una unidad o el curso
  const [ocupada, setOcupada] = useState('')
  const [viendo, setViendo] = useState(null)
  const [envio, setEnvio] = useState(null) // temas que pasan al auditor de calidad
  const [parte, setParte] = useState(() => leerHash('parte'))
  const [confirmar, dialogo] = useConfirmar()
  const base = '/auditoria-unidades/' + (nivel === 2 ? 'general/' : 'cursos/') + encodeURIComponent(propietario) + '/' + encodeURIComponent(proyecto)
  const cargar = useCallback(async () => { try { setC(await api('GET', base)); setError('') } catch (e) { setError(e.message || 'No se pudo cargar el curso.'); if (e.estado === 403) { setC(null); setViendo(null) } } }, [base])
  // Se mantiene al día solo: pueden enviarle temas o devolverle correcciones mientras tiene la pantalla abierta.
  useSondeo(cargar, { activo: base, cada: 20000 })
  useAlNotificar((n) => { if (n.para === 'auditor' && n.propietario_id === propietario && n.proyecto_id === proyecto) cargar() })
  useAlCambiarMensajes(cargar)
  const [chat, setChat] = useState(() => { const x = chatDeHash(leerHash('chat')); return x ? x.unidad : null }) // unidad con el chat abierto
  useEffect(() => { ponerHash({ chat: '' }) }, [])
  const cual = (unidad) => ({ rol: 'auditor', nivel, propietario, proyecto, unidad })
  const recursos = c ? c.unidades.flatMap((u) => u.recursos) : []
  // Recargar la página vuelve a abrir el recurso que se estaba viendo.
  const leido = useRef(false)
  useEffect(() => {
    if (leido.current || !c) return
    leido.current = true
    const k = leerHash('r'), r = k && recursos.find((x) => (x.codigo || x.id) === k)
    if (r && r.auditoria.listo) setViendo(r); else if (k) ponerHash({ r: '', parte: '' })
  }, [c]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (leido.current) ponerHash(viendo ? { r: viendo.codigo || viendo.id, parte: parte !== 'recurso' ? parte : '' } : { r: '', parte: '' }) }, [viendo, parte])
  const abrir = (r) => { setParte(''); setViendo(r) }
  const aprobar = async (clave, ruta, pregunta, aviso) => {
    if (!(await confirmar(pregunta))) return
    setOcupada(clave); setFalla('')
    try { await api('POST', base + ruta, {}); avisar({ tono: 'verde', ...aviso }); await cargar() } catch (e) { setFalla(e.message || 'No se pudo aprobar.'); cargar() }
    setOcupada('')
  }
  const aprobarUnidad = (u) => aprobar('u' + u.unidad, '/unidades/' + u.unidad + '/aprobar', { titulo: '¿Aprobar la Unidad ' + u.unidad + '?', texto: 'Queda como revisada y correcta. Si más adelante ve algo, puede pedir una corrección y ese tema vuelve a revisión.', textoConfirmar: 'Aprobar la unidad' }, { titulo: 'Unidad ' + u.unidad + ' aprobada', texto: 'El diseñador y el auditor pedagógico ya recibieron el aviso.' })
  const aprobarCurso = () => aprobar('curso', '/aprobar', { titulo: '¿Aprobar el curso completo?', texto: 'Queda marcado como aprobado y se les avisa al diseñador y al auditor pedagógico. Si después cambia algo o pide una corrección, vuelve a quedar en revisión.', textoConfirmar: 'Aprobar el curso' }, { titulo: 'Curso aprobado', texto: 'El diseñador y el auditor pedagógico ya recibieron el aviso.' })
  const nombre = (c && (c.curso || c.id)) || 'Curso'
  // Puede corregir textos mientras el tema esté con él y el diseñador no lo esté cambiando.
  const { auditoria: av } = (viendo && recursos.find((r) => r.id === viendo.id)) || viendo || {}
  const faltan = c ? c.unidadesPorAprobar : []
  return (
    <div className="wrapx fade">
      {dialogo}
      <div className="crumbs"><button className="lnk" onClick={onVolver}>{volver}</button> <span aria-hidden="true">›</span> <b>{nombre}</b></div>
      <Titulo icono="inicio">
        <h1>{nombre}</h1>
        <p className="lead">{c ? [c.programa, 'Docente: ' + c.docente].filter(Boolean).join(' · ') : error ? '' : 'Cargando…'}</p>
      </Titulo>
      {(error || falla) && <div className="msg err" role="alert">{error || falla}</div>}
      {c && c.unidades.length === 0 && <Vacio titulo={nivel === 2 ? 'Este curso no tiene temas en la segunda revisión' : 'El diseñador todavía no ha enviado temas'}>{nivel === 2 ? 'Aparecerán cuando el auditor pedagógico se los envíe.' : 'Cuando termine uno y lo envíe, aparecerá aquí con todos sus recursos.'}</Vacio>}
      {c && c.unidades.length > 0 && (c.aprobado || nivel === 2) && (
        <div className={'aud-curso' + (c.aprobado ? ' aprobado' : faltan.length ? '' : ' lista')}>
          <span className="aud-curso-ic" aria-hidden="true"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">{c.aprobado ? ICONO.aprobado : <path d="M4 6h16M4 12h16M4 18h10" />}</svg></span>
          <div><b>{c.aprobado ? 'Curso aprobado' : faltan.length ? 'Aprobación del curso' : 'El curso está listo para aprobar'}</b>
            <span>{c.aprobado ? 'Lo aprobó ' + (c.aprobado.aprobado_por || 'el auditor de calidad') + ' el ' + new Date(c.aprobado.aprobado_en).toLocaleDateString() + '.' : faltan.length ? 'Podrá aprobarlo cuando todas las unidades estén aprobadas. ' + (faltan.length === 1 ? 'Falta la Unidad ' + faltan[0] : 'Faltan las unidades ' + faltan.slice(0, -1).join(', ') + ' y ' + faltan[faltan.length - 1]) + '.' : 'Todas las unidades quedaron aprobadas.'}</span></div>
          {!c.aprobado && faltan.length === 0 && <button type="button" className="btn sm" disabled={!!ocupada} onClick={aprobarCurso}>{ocupada === 'curso' ? 'Aprobando…' : 'Aprobar el curso'}</button>}
        </div>
      )}
      <div className="aud-unidades">
        {c && c.unidades.map((u) => <UnidadAuditor key={u.unidad} u={u} nivel={nivel} cual={cual(u.unidad)} ocupada={ocupada} onChat={() => setChat(u.unidad)} onAbrir={abrir} onAprobar={() => aprobarUnidad(u)} onEnviar={(t) => setEnvio({ unidad: u.unidad, tema: t.tema, nivel: 2, opciones: u.temas.filter((x) => x.estado === 'con_auditor' && temaCompleto(x)) })} />)}
      </div>
      {envio && <EnviarTemas envio={envio} desde="auditor" revisores={c ? c.generales : []} enviar={async (cuerpo) => { await api('POST', base + '/unidades/' + envio.unidad + '/enviar', cuerpo); cargar() }} onCerrar={() => setEnvio(null)} />}
      {chat != null && c && !viendo && c.unidades.some((u) => u.unidad === chat) && <ChatUnidad key={chat} cual={cual(chat)} pedir={(m, cuerpo, id) => api(m, base + '/unidades/' + chat + '/chat' + (id ? '/' + id : ''), cuerpo)} onCerrar={() => { setChat(null); cargar() }} />}
      {viendo && <EditorRecurso auditor={nivel} proyecto={proyecto} propietario={propietario} soloLectura={av.nivel !== nivel || !av.listo} recurso={viendo} recursos={recursos} parteInicial={parte} onParte={setParte} onElegir={(r, p) => { setParte(p || 'recurso'); setViendo(r) }} onActualizar={cargar} onCerrar={() => { setViendo(null); cargar() }} />}
    </div>
  )
}

const orden = (r) => String(r.codigo || r.id)
const ICONO = {
  aprobado: <path d="M5 12.5l4.5 4.5L19 7" />,
  corregido: <><path d="M20 11a8 8 0 10-2.3 6" /><path d="M20 5v6h-6" /></>,
  correccion: <><path d="M12 6v7" /><path d="M12 17.5h.01" /></>,
  modificando: <path d="M4 20l4-1L19 8l-3-3L5 16z" />,
  sin: null
}
function Recurso({ r, nivel, onAbrir }) {
  const a = r.auditoria, g = grupoAud(a, nivel), n = a.mensajes.length, codigo = r.codigo || r.id, mod = loModifica(a)
  return (
    <li>
      <button type="button" className={'aud-rec ' + (mod ? 'modificando' : g)} disabled={!a.listo} title={a.listo ? undefined : mod ? MODIFICA + ': podrá abrirlo cuando termine' : 'Se está publicando: podrá abrirlo cuando termine'} onClick={() => onAbrir(r)}>
        <span className="aud-ic" aria-hidden="true"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">{mod ? ICONO.modificando : ICONO[g]}</svg></span>
        <span className="aud-rt"><b>{r.titulo || (r.tema ? 'Sin título' : 'Presentación de la unidad')}</b><small>{codigo}{n > 0 && ' · ' + n + (n === 1 ? ' comentario' : ' comentarios')}</small><PartesAud r={r} vista={nivel} /></span>
        {(g !== 'sin' || a.cambio || !a.listo) && <span className="aud-est">{estadoAud(a, nivel).texto}</span>}
        <svg className="aud-ir" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
      </button>
    </li>
  )
}
// Un tema con sus recursos. El primer auditor lo envía al de calidad cuando está completo; lo ya enviado queda recogido y solo se consulta.
function TemaAuditor({ t, nivel, recursos, filtrado, ocupada, onAbrir, onEnviar }) {
  const enviado = nivel === 1 && t.estado !== 'con_auditor'
  const [ver, setVer] = useState(false)
  if (!recursos.length) return null
  const abierto = !enviado || ver || filtrado
  const pres = recursos.filter((r) => !r.tema), suyos = recursos.filter((r) => r.tema)
  const lista = nivel === 1 && !enviado && temaCompleto(t)
  return (
    <section className={'aud-tema' + (enviado ? ' enviado' : '')}>
      <div className="aud-tema-cab">
        <h3>Tema {t.tema}</h3>
        {enviado ? <span className={'aud-chip ' + (t.estado === 'aprobado' ? (t.cambios > 0 ? 'cambio' : 'aprobado') : 'general')}>{t.estado === 'aprobado' ? (t.cambios > 0 ? 'Cambió después de aprobado' : 'Aprobado por el auditor de calidad') : 'Con el auditor de calidad · ' + t.aprobados + ' de ' + t.total + ' aprobados' + (t.correcciones ? ' · ' + t.correcciones + ' en corrección' : '')}</span>
          : temaCompleto(t) && <span className="aud-chip aprobado">Tema aprobado</span>}
        {enviado && !filtrado && <button type="button" className="mx4-q" aria-expanded={ver} aria-label={(ver ? 'Ocultar' : 'Ver') + ' los recursos del Tema ' + t.tema} onClick={() => setVer(!ver)}>{ver ? 'Ocultar' : 'Ver recursos'}</button>}
        {lista && <button type="button" className="btn sm" disabled={!!ocupada} aria-haspopup="dialog" aria-label={'Enviar el Tema ' + t.tema + ' al auditor de calidad'} onClick={() => onEnviar(t)}>Enviar al auditor de calidad{FLECHA}</button>}
      </div>
      {abierto && pres.length > 0 && <><h4>Presentación de la unidad <small>va con el Tema {t.tema}</small></h4><ul>{pres.map((r) => <Recurso key={r.id} r={r} nivel={nivel} onAbrir={onAbrir} />)}</ul></>}
      {abierto && suyos.length > 0 && <>{pres.length > 0 && <h4>Recursos del tema</h4>}<ul>{suyos.map((r) => <Recurso key={r.id} r={r} nivel={nivel} onAbrir={onAbrir} />)}</ul></>}
    </section>
  )
}
// Una unidad con los temas que le llegaron: cómo va (barra y cifras, que también filtran la lista), un solo botón con lo que sigue y los recursos, que se abren al pulsar la fila.
function UnidadAuditor({ u, nivel, cual, ocupada, onChat, onAbrir, onAprobar, onEnviar }) {
  const [filtro, setFiltro] = useState('')
  const total = u.recursos.length
  const cuenta = Object.fromEntries(ESTADOS_AUD.map((e) => [e.id, u.recursos.filter((r) => grupoAud(r.auditoria, nivel) === e.id).length]))
  const cambiando = u.recursos.filter((r) => loModifica(r.auditoria)).length
  const visto = filtro && cuenta[filtro] > 0 ? filtro : ''
  const toca = siguientePorRevisar(u.recursos, undefined, nivel)
  const empezo = cuenta.aprobado + cuenta.correccion + cuenta.corregido > 0
  const lista = nivel === 2 && !u.aprobada && !u.porLlegar.length && u.temas.every(temaCompleto)
  const porEnviar = u.temas.filter((t) => t.estado === 'con_auditor')
  const deTema = (t) => u.recursos.filter((r) => r.auditoria.tema === t.tema && (!visto || grupoAud(r.auditoria, nivel) === visto)).sort((a, b) => orden(a).localeCompare(orden(b), undefined, { numeric: true }))
  // Lo que sigue: revisar, aprobar la unidad o esperar a otro.
  const espera = u.aprobada ? ['aprobado', 'Unidad aprobada'] : nivel === 1 && !porEnviar.length ? ['general', 'Con el auditor de calidad'] : nivel === 1 && porEnviar.some(temaCompleto) ? ['aprobado', 'Puede enviar ' + listaTemas(porEnviar.filter(temaCompleto).map((t) => t.tema))] : cuenta.correccion || u.temas.some((t) => t.faltan.length) || nivel === 1 || !u.porLlegar.length ? ['espera', 'Esperando al diseñador'] : ['espera', 'Falta que llegue ' + listaTemas(u.porLlegar)]
  return (
    <article className="aud-card">
      <header className="aud-card-cab">
        <span className="mx4-n aud-n">{u.unidad}</span>
        <div className="aud-card-tit"><h2>{u.nombre && u.nombre !== 'Unidad ' + u.unidad ? u.nombre : 'Unidad ' + u.unidad}</h2><small>Unidad {u.unidad}{u.porLlegar.length > 0 && ' · Todavía no le ha llegado ' + listaTemas(u.porLlegar)}</small></div>
        <div className="aud-card-acc">
          <BotonChat cual={cual} total={u.chat} onClick={onChat} />
          {toca ? <button type="button" className="btn sm" title={'Abre ' + (toca.codigo || toca.id)} onClick={() => onAbrir(toca)}>{empezo ? 'Seguir revisando' : 'Empezar a revisar'}{FLECHA}</button>
            : lista ? <button type="button" className="btn sm" disabled={!!ocupada} onClick={onAprobar}>{ocupada === 'u' + u.unidad ? 'Aprobando…' : 'Aprobar la unidad'}</button>
              : <span className={'aud-chip ' + espera[0]}>{espera[1]}</span>}
        </div>
      </header>
      <div className="aud-avance">
        <p><b>{cuenta.aprobado}</b> de {total} {total === 1 ? 'recurso aprobado' : 'recursos aprobados'}{lista && '. Ya puede aprobar la unidad.'}</p>
        {cambiando > 0 && <p className="aud-mod" role="status">El diseñador está modificando {cambiando === 1 ? '1 recurso: podrá abrirlo' : cambiando + ' recursos: podrá abrirlos'} cuando termine.</p>}
        <div className="aud-barra" role="img" aria-label={ESTADOS_AUD.map((e) => cuenta[e.id] + ' ' + e.varios.toLowerCase()).join(', ')}>
          {ESTADOS_AUD.filter((e) => e.id !== 'sin').map((e) => <i key={e.id} className={e.id} style={{ flexGrow: cuenta[e.id] }} />)}
          <i className="sin" style={{ flexGrow: cuenta.sin }} />
        </div>
        <div className="aud-cifras" role="group" aria-label="Ver solo los recursos de un estado">
          {ESTADOS_AUD.map((e) => <button key={e.id} type="button" className={e.id} aria-pressed={visto === e.id} disabled={!cuenta[e.id]} onClick={() => setFiltro(visto === e.id ? '' : e.id)}><i aria-hidden="true" /><b>{cuenta[e.id]}</b>{cuenta[e.id] === 1 ? e.uno : e.varios}</button>)}
          {visto && <button type="button" className="todos" onClick={() => setFiltro('')}>Ver todos</button>}
        </div>
      </div>
      {u.temas.map((t) => <TemaAuditor key={t.tema} t={t} nivel={nivel} recursos={deTema(t)} filtrado={!!visto} ocupada={ocupada} onAbrir={onAbrir} onEnviar={onEnviar} />)}
    </article>
  )
}
