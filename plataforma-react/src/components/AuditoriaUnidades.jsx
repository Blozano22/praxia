import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../lib/api.js'
import { leerHash, ponerHash } from '../lib/hashEstado.js'
import { useSondeo } from '../lib/sondeo.js'
import Titulo from './Titulo.jsx'
import BuscarCurso, { coincideCurso } from './BuscarCurso.jsx'
import EditorRecurso from './EditorRecurso.jsx'
import { useConfirmar } from './Confirmar.jsx'
import { colorAv, iniciales } from './AsignacionDiseno.jsx'
import { ChipAud } from './PanelAuditoria.jsx'
import { BotonChat, ChatUnidad } from './Conversacion.jsx'
import { avisar, useAlNotificar } from '../lib/notificaciones.js'
import './asignacion-diseno.css'
import './auditoria-unidades.css'

const FLECHA = <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
const Persona = ({ rol, nombre }) => <div className="asd-doc"><span className="asd-lbl">{rol}</span><span className="asd-doc-in"><span className="asd-av" style={colorAv(nombre)} aria-hidden="true">{iniciales(nombre)}</span><span>{nombre}</span></span></div>
const Vacio = ({ titulo, children }) => <div className="asd-vacio"><b>{titulo}</b><span>{children}</span></div>

// Inicio del auditor: los cursos que le asignó la coordinación. Solo ve las unidades que el diseñador ya le envió; no edita nada.
export default function AuditoriaUnidades({ pestanas }) {
  const [filas, setFilas] = useState(null)
  const [error, setError] = useState('')
  const [q, setQ] = useState('')
  const [abierto, setAbierto] = useState(() => (leerHash('p') && leerHash('c') ? { propietario_id: leerHash('p'), proyecto_id: leerHash('c') } : null))
  useEffect(() => { if (location.hash.startsWith('#/mis-cursos-diseno')) ponerHash(abierto ? { p: abierto.propietario_id, c: abierto.proyecto_id } : { p: '', c: '', r: '', parte: '' }) }, [abierto])
  const cargar = useCallback(async () => { try { setFilas(await api('GET', '/auditoria-unidades/mias')); setError('') } catch (e) { setError(e.message || 'No se pudo cargar.') } }, [])
  useEffect(() => { if (!abierto) cargar() }, [abierto, cargar])
  useAlNotificar((n) => { if (!abierto && n.para === 'auditor') cargar() })
  if (abierto) return <CursoAuditor propietario={abierto.propietario_id} proyecto={abierto.proyecto_id} onVolver={() => setAbierto(null)} />
  const visibles = (filas || []).filter((f) => coincideCurso(f, q))
  return (
    <div className="wrapx fade">
      <Titulo icono="inicio">
        <h1>Cursos asignados a mí</h1>
        <p className="lead">Cursos que la coordinación le asignó para auditar. Revise cada recurso de las unidades enviadas y apruébelo o pida una corrección.</p>
      </Titulo>
      {pestanas}
      {error && <div className="msg err" role="alert">{error}</div>}
      {filas === null && !error && <p className="aud-cargando" role="status">Cargando…</p>}
      {filas && filas.length === 0 && <Vacio titulo="Aún no tiene cursos asignados">Cuando la coordinación le asigne un curso, aparecerá aquí.</Vacio>}
      {filas && filas.length > 0 && <div className="asd-buscar aud-buscar"><BuscarCurso valor={q} onCambiar={setQ} n={visibles.length} /></div>}
      {filas && filas.length > 0 && visibles.length === 0 && <Vacio titulo={'Ningún curso coincide con «' + q.trim() + '»'}>Pruebe con otra palabra del nombre.</Vacio>}
      {visibles.length > 0 && (
        <div className="asd-lista" role="list">
          <div className="asd-fila aud-fila asd-cab" aria-hidden="true"><span>Curso</span><span>Docente</span><span>Diseñador</span><span>Unidades</span><span /></div>
          {visibles.map((f, i) => {
            const nombre = f.curso || f.proyecto_id
            return (
              <div className={'asd-fila aud-fila' + (f.en_auditoria > 0 ? ' pend' : f.aprobadas > 0 ? ' hecha' : '')} role="listitem" style={{ '--i': Math.min(i, 10) }} key={f.propietario_id + '/' + f.proyecto_id}>
                <div className="asd-nom"><b>{nombre}</b>{f.programa && <small>{f.programa}</small>}</div>
                <Persona rol="Docente" nombre={f.docente} />
                {f.disenador ? <Persona rol="Diseñador" nombre={f.disenador} /> : <div className="asd-doc"><span className="asd-lbl">Diseñador</span>Sin asignar</div>}
                <div className="aud-cuentas">
                  <span className="asd-lbl">Unidades</span>
                  {f.en_auditoria > 0 && <span className="aud-chip sin">{f.en_auditoria} por auditar</span>}
                  {f.corregidos > 0 && <span className="aud-chip corregido">{f.corregidos} {f.corregidos === 1 ? 'recurso corregido' : 'recursos corregidos'}</span>}
                  {f.aprobadas > 0 && <span className="aud-chip aprobado">{f.aprobadas}{f.unidades >= f.aprobadas ? ' de ' + f.unidades : ''} {f.aprobadas === 1 && !f.unidades ? 'aprobada' : 'aprobadas'}</span>}
                  {f.en_auditoria + f.aprobadas === 0 && <span className="aud-nada">Ninguna enviada todavía</span>}
                </div>
                <div className="aud-acc"><button type="button" className={'btn sm' + (f.en_auditoria > 0 ? '' : ' sec')} aria-label={'Abrir ' + nombre} onClick={() => setAbierto(f)}>Abrir{FLECHA}</button></div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

function CursoAuditor({ propietario, proyecto, onVolver }) {
  const [c, setC] = useState(null)
  const [error, setError] = useState('')
  const [falla, setFalla] = useState('') // al aprobar una unidad
  const [ocupada, setOcupada] = useState(null)
  const [viendo, setViendo] = useState(null)
  const [parte, setParte] = useState(() => leerHash('parte'))
  const [confirmar, dialogo] = useConfirmar()
  const base = '/auditoria-unidades/cursos/' + encodeURIComponent(propietario) + '/' + encodeURIComponent(proyecto)
  const cargar = useCallback(async () => { try { setC(await api('GET', base)); setError('') } catch (e) { setError(e.message || 'No se pudo cargar el curso.'); if (e.estado === 403) { setC(null); setViendo(null) } } }, [base])
  // Se mantiene al día solo: el diseñador puede enviar unidades o devolver correcciones mientras el auditor tiene la pantalla abierta.
  useSondeo(cargar, { activo: base, cada: 20000 })
  useAlNotificar((n) => { if (n.para === 'auditor' && n.propietario_id === propietario && n.proyecto_id === proyecto) cargar() })
  const [chat, setChat] = useState(() => Number(leerHash('chat')) || null) // unidad con el chat abierto
  useEffect(() => { ponerHash({ chat: '' }) }, [])
  const cual = (unidad) => ({ rol: 'auditor', propietario, proyecto, unidad })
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
  const aprobarUnidad = async (u) => {
    if (!(await confirmar({ titulo: '¿Aprobar la Unidad ' + u.unidad + '?', texto: 'Queda como revisada y correcta. Si más adelante ve algo, puede pedir una corrección y la unidad vuelve a auditoría.', textoConfirmar: 'Aprobar la unidad' }))) return
    setOcupada(u.unidad); setFalla('')
    try { await api('POST', base + '/unidades/' + u.unidad + '/aprobar', {}); avisar({ tono: 'verde', titulo: 'Unidad ' + u.unidad + ' aprobada', texto: 'El diseñador ya recibió el aviso.' }); await cargar() } catch (e) { setFalla(e.message || 'No se pudo aprobar la unidad.') }
    setOcupada(null)
  }
  const nombre = (c && (c.curso || c.id)) || 'Curso'
  return (
    <div className="wrapx fade">
      {dialogo}
      <div className="crumbs"><button className="lnk" onClick={onVolver}>Cursos asignados</button> <span aria-hidden="true">›</span> <b>{nombre}</b></div>
      <Titulo icono="inicio">
        <h1>{nombre}</h1>
        <p className="lead">{c ? [c.programa, 'Docente: ' + c.docente].filter(Boolean).join(' · ') : error ? '' : 'Cargando…'}</p>
      </Titulo>
      {(error || falla) && <div className="msg err" role="alert">{error || falla}</div>}
      {c && c.unidades.length === 0 && <Vacio titulo="El diseñador todavía no ha enviado unidades">Cuando termine una y la envíe, aparecerá aquí con todos sus recursos.</Vacio>}
      <div className="aud-unidades">
        {c && c.unidades.map((u) => {
          const lista = u.estado !== 'aprobada' && u.aprobados === u.total && u.faltan.length === 0
          const grupos = [...new Set(u.recursos.map((r) => r.tema || 0))].sort((a, b) => a - b).map((t) => [t, u.recursos.filter((r) => (r.tema || 0) === t).sort((a, b) => String(a.codigo || a.id).localeCompare(String(b.codigo || b.id), undefined, { numeric: true }))])
          return (
            <article className="aud-card" key={u.unidad}>
              <header className="aud-card-cab">
                <span className="mx4-n aud-n">{u.unidad}</span>
                <div className="aud-card-tit"><h2>Unidad {u.unidad}</h2><small>{u.nombre && u.nombre !== 'Unidad ' + u.unidad ? u.nombre + ' · ' : ''}Enviada{u.enviada_por ? ' por ' + u.enviada_por : ''} el {new Date(u.enviada_en).toLocaleDateString()}</small></div>
                <BotonChat cual={cual(u.unidad)} total={u.chat} onClick={() => setChat(u.unidad)} />
                {u.estado === 'aprobada'
                  ? <span className={'aud-chip ' + (u.cambios > 0 ? 'cambio' : 'aprobado')}>{u.cambios > 0 ? 'Aprobada, pero cambió después' : 'Unidad aprobada'}</span>
                  : <button type="button" className="btn sm" disabled={!lista || ocupada !== null} title={lista ? undefined : 'Se activa cuando todos sus recursos estén aprobados'} onClick={() => aprobarUnidad(u)}>{ocupada === u.unidad ? 'Aprobando…' : 'Aprobar la unidad'}</button>}
              </header>
              <div className="aud-avance">
                <span><b>{u.aprobados}</b> de {u.total} recursos aprobados{u.correcciones > 0 && ' · ' + u.correcciones + (u.correcciones === 1 ? ' corrección pedida' : ' correcciones pedidas')}{u.corregidos > 0 && ' · ' + u.corregidos + (u.corregidos === 1 ? ' corregido por revisar' : ' corregidos por revisar')}</span>
                <span className="aud-barra" aria-hidden="true"><i style={{ width: (u.total ? (u.aprobados / u.total) * 100 : 0) + '%' }} /></span>
              </div>
              {grupos.map(([t, rs]) => (
                <section key={t} className="aud-tema">
                  <h3>{t ? 'Tema ' + t : 'Toda la unidad'}</h3>
                  <ul>
                    {rs.map((r) => (
                      <li key={r.id} className="aud-rec">
                        <b className="aud-cod">{r.codigo || r.id}</b>
                        <span className="aud-rt">{r.titulo || 'Sin título'}{r.auditoria.mensajes.length > 0 && <small>{r.auditoria.mensajes.length} {r.auditoria.mensajes.length === 1 ? 'comentario' : 'comentarios'}</small>}</span>
                        <ChipAud a={r.auditoria} esAuditor />
                        <button type="button" className={'btn sm' + (['sin_revisar', 'corregido'].includes(r.auditoria.estado) || r.auditoria.cambio ? '' : ' sec')} disabled={!r.auditoria.listo} title={r.auditoria.listo ? undefined : 'El diseñador lo está cambiando: ' + r.auditoria.motivo} aria-label={'Revisar ' + (r.codigo || r.id)} onClick={() => abrir(r)}>{r.auditoria.estado === 'aprobado' && !r.auditoria.cambio ? 'Ver' : 'Revisar'}</button>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </article>
          )
        })}
      </div>
      {chat != null && c && !viendo && c.unidades.some((u) => u.unidad === chat) && <ChatUnidad key={chat} cual={cual(chat)} pedir={(m, cuerpo) => api(m, base + '/unidades/' + chat + '/chat', cuerpo)} onCerrar={() => { setChat(null); cargar() }} />}
      {viendo && <EditorRecurso auditor proyecto={proyecto} propietario={propietario} soloLectura recurso={viendo} recursos={recursos.filter((r) => r.auditoria.listo || r.id === viendo.id)} parteInicial={parte} onParte={setParte} onElegir={(r, p) => { setParte(p || 'recurso'); setViendo(r) }} onActualizar={cargar} onCerrar={() => { setViendo(null); cargar() }} />}
    </div>
  )
}
