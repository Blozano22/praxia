import { useEffect, useMemo, useRef, useState } from 'react'
import { api } from '../lib/api.js'
import { useSinGuardar } from '../lib/sin-guardar.js'
import { useConfirmar } from './Confirmar.jsx'
import BuscarCurso, { coincideCurso } from './BuscarCurso.jsx'
import { ArteVacio, Esqueleto, FiltroDisenador, ICO_ESTADO, ICO_FECHA, PanelDisenadores, RAYO, colorAv, cursosTxt, fecha, ico, iniciales, mismos } from './AsignacionDiseno.jsx'
import './auditoria-unidades.css'

// Pestaña «Auditores» de «Asignación a diseño»: quién revisa las unidades de cada curso. Misma pantalla que la de diseñadores
// (resumen, filtros, casillas, acciones en masa); las reglas están en servidor/src/auditoria-unidades.js.
const TEXTOS = { buscar: 'Buscar auditor', lista: 'Auditores disponibles' }
const TEXTOS_FILTRO = { filtrar: 'Filtrar por auditor', quitar: 'Quitar el filtro de auditor', todos: 'Todos los auditores', sin: 'Sin auditor', lista: 'Auditores' }
const MAX_CHIPS = 4
// estado → [clase de la fila, clase de la pastilla, texto]
const ESTADOS = { sin: ['en_diseno', 'warn', 'Sin auditor'], asignados: ['asignado', 'ok', 'Asignado'], revision: ['en_revision_docente', 'info', 'En auditoría'], fin: ['fin', 'fin', 'Terminado'] }
const FILTROS = [['todos', 'Todos'], ['sin', 'Sin auditor'], ['asignados', 'Asignados'], ['revision', 'En auditoría'], ['fin', 'Terminados']]
const cambiados = (f) => f.cambiados || 0 // temas aprobados que el diseñador cambió después: debe enviarlos de nuevo
const enviados = (f) => f.con_auditor + f.con_general + f.aprobados + cambiados(f) // temas
// Terminado: el auditor de calidad aprobó el curso completo.
const estadoDe = (f) => (f.curso_aprobado ? 'fin' : f.auditores.length === 0 ? 'sin' : enviados(f) > 0 ? 'revision' : 'asignados')
const icono = (e) => (e === 'fin' ? <><path d="M12 3l7 3v5c0 4.500-3 8.200-7 10-4-1.800-7-5.500-7-10V6z" /><path d="M9 12l2 2 4-4" /></> : ICO_ESTADO[ESTADOS[e][0]])
const clave = (f) => f.propietario_id + '/' + f.proyecto_id
const idsDe = (f) => f.auditores.map((x) => x.id)
const conAuditor = (f, a) => !a || (a === '-' ? f.auditores.length === 0 : f.auditores.some((x) => x.id === a))
const porNombre = (a, b) => String(a.nombre).localeCompare(String(b.nombre), 'es')
const X = <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>

// Los temas del curso en una barra: aprobados, con el auditor de calidad, con el auditor, por enviar de nuevo y sin enviar.
function AvanceAuditoria({ f }) {
  const total = Math.max(f.temas || 0, enviados(f)), corr = f.correcciones + f.general_correcciones
  const detalle = total ? f.aprobados + ' de ' + total + ' temas aprobados · ' + f.con_general + ' en calidad · ' + f.con_auditor + ' en auditoría pedagógica · ' + (total - enviados(f)) + ' sin enviar' + (cambiados(f) ? ' · ' + cambiados(f) + ' por enviar de nuevo' : '') + (corr ? ' · ' + corr + (corr === 1 ? ' corrección pedida' : ' correcciones pedidas') : '') : 'Sin recursos todavía'
  return (
    <div className="asd-avance" title={detalle}>
      <span className="asd-lbl">Avance</span>
      <span className="asd-sr">{'Avance: ' + detalle}</span>
      {total > 0 && <div className="aud-barra aud-barra-min" aria-hidden="true"><i className="aprobado" style={{ flexGrow: f.aprobados }} /><i className="general" style={{ flexGrow: f.con_general }} /><i className="corregido" style={{ flexGrow: f.con_auditor }} /><i className="correccion" style={{ flexGrow: cambiados(f) }} /><i className="sin" style={{ flexGrow: total - enviados(f) }} /></div>}
      <div className="asd-paso-txt" aria-hidden="true">
        <b>{f.curso_aprobado ? 'Curso aprobado' : !enviados(f) ? 'Sin enviar' : f.aprobados + ' de ' + total + ' temas'}</b>
        {!f.curso_aprobado && f.con_auditor > 0 && <span>{f.con_auditor} con el auditor</span>}
        {!f.curso_aprobado && f.con_general > 0 && <span>{f.con_general} en calidad</span>}
        {cambiados(f) > 0 && <span>{cambiados(f)} por reenviar</span>}
        {corr > 0 && <span className="asd-paso-corr">{corr} corr.</span>}
      </div>
    </div>
  )
}

export default function AsignarAuditores() {
  const [d, setD] = useState(null)
  const [error, setError] = useState('')
  const [aviso, setAviso] = useState(null) // { texto, hechos: [{ curso, quien }] }
  const [q, setQ] = useState('')
  const [filtro, setFiltro] = useState('sin')
  const [filtroAud, setFiltroAud] = useState('') // '' todos · '-' sin auditor · id
  const [cambios, setCambios] = useState({}) // curso → ids elegidos sin guardar
  const [abierto, setAbierto] = useState(null)
  const [ocupado, setOcupado] = useState('')
  const [sel, setSel] = useState([]) // cursos marcados para la acción en masa
  const [masivo, setMasivo] = useState(null) // 'agregar' | 'quitar'
  const [idsMasivo, setIdsMasivo] = useState([])
  const [confirmarVaciar, setConfirmarVaciar] = useState(false)
  const [confirmar, dialogo] = useConfirmar()
  const botones = useRef({})
  const botonesMasivo = useRef({})
  const casillaTodos = useRef(null)

  const cargar = async () => { try { setD(await api('GET', '/auditoria-unidades/asignacion')) } catch (e) { setError(e.message || 'No se pudo cargar.') } }
  useEffect(() => { cargar() }, [])
  const filas = d ? d.cursos : null
  const auditores = d ? d.auditores : []
  useSinGuardar((filas || []).some((f) => cambios[clave(f)] && !mismos(cambios[clave(f)], idsDe(f))), 'Hay auditores elegidos que no se han guardado.')

  const buscados = useMemo(() => (filas || []).filter((f) => coincideCurso(f, q)), [filas, q])
  const enFiltro = (f, k) => k === 'todos' || estadoDe(f) === k
  const enPestana = buscados.filter((f) => enFiltro(f, filtro))
  const visibles = enPestana.filter((f) => conAuditor(f, filtroAud))
  const sinAsignar = (filas || []).filter((f) => f.auditores.length === 0)
  const opcionesFiltro = useMemo(() => {
    const m = new Map(auditores.map((x) => [x.id, { id: x.id, nombre: x.nombre, inactivo: false }]))
    for (const f of filas || []) for (const x of f.auditores) if (!m.has(x.id)) m.set(x.id, { id: x.id, nombre: x.nombre, inactivo: true })
    return [...m.values()].map((x) => ({ ...x, n: enPestana.filter((f) => conAuditor(f, x.id)).length })).sort(porNombre)
  }, [d, q, filtro]) // eslint-disable-line react-hooks/exhaustive-deps

  // ---- guardar: siempre la lista completa de auditores del curso
  const enviar = (f, ids) => api('POST', '/auditoria-unidades/asignar', { propietarioId: f.propietario_id, proyectoId: f.proyecto_id, auditorIds: ids })
  const quitarCambio = (claves) => setCambios((c) => Object.fromEntries(Object.entries(c).filter(([k]) => !claves.includes(k))))
  // El de menos cursos; `carga` se va sumando para repartir varios cursos seguidos.
  const elegirMenor = (carga) => { const x = [...auditores].sort((a, b) => carga.get(a.id) - carga.get(b.id) || porNombre(a, b))[0]; carga.set(x.id, carga.get(x.id) + 1); return x }
  const cargas = () => new Map(auditores.map((x) => [x.id, x.carga || 0]))
  const guardar = async (f, ids, rapido) => {
    setOcupado(clave(f)); setError('')
    try { await enviar(f, rapido ? [elegirMenor(cargas()).id] : ids); quitarCambio([clave(f)]); await cargar() } catch (e) { setError((f.curso || f.proyecto_id) + ': ' + (e.message || 'No se pudo asignar.')) }
    setOcupado('')
  }
  // Varios cursos, uno tras otro. `nuevos(f)`: la lista que le queda. Los que ya estaban así no se envían.
  const guardarVarios = async (nombre, cursos, nuevos) => {
    setOcupado(nombre); setError(''); setAviso(null)
    const hechos = [], fallos = []
    let iguales = 0
    for (const f of cursos) {
      const ids = nuevos(f), curso = f.curso || f.proyecto_id
      if (mismos(ids, idsDe(f))) { iguales++; continue }
      try { await enviar(f, ids); hechos.push({ curso, quien: ids.map((id) => ([...auditores, ...f.auditores].find((x) => x.id === id) || {}).nombre).filter(Boolean).join(', ') || 'sin auditor' }) } catch (e) { fallos.push(curso + ' (' + (e.message || 'no se pudo') + ')') }
    }
    if (hechos.length || !fallos.length) setAviso({ texto: cursosTxt(hechos.length) + (hechos.length === 1 ? ' actualizado' : ' actualizados') + (iguales ? ' · ' + cursosTxt(iguales) + ' sin cambios' : ''), hechos })
    if (fallos.length) setError(cursosTxt(fallos.length) + ' sin actualizar: ' + fallos.slice(0, 3).join('; '))
    quitarCambio(cursos.map(clave)); setSel([]); setMasivo(null); setConfirmarVaciar(false)
    await cargar()
    setOcupado('')
  }
  const todos = async () => {
    const n = sinAsignar.length
    if (!(await confirmar({ titulo: n === 1 ? '¿Asignar 1 curso sin auditor?' : '¿Asignar los ' + n + ' cursos sin auditor?', texto: 'Cada curso queda con el auditor que tenga menos cursos en ese momento.', tono: 'aviso', textoConfirmar: 'Asignar ' + cursosTxt(n) }))) return
    const c = cargas()
    await guardarVarios('todos', sinAsignar, () => [elegirMenor(c).id])
  }

  // ---- selección y acciones en masa (solo sobre los cursos visibles)
  useEffect(() => { setSel([]); setMasivo(null); setConfirmarVaciar(false) }, [filtro, filtroAud, q])
  const marcados = visibles.filter((f) => sel.includes(clave(f)))
  const todosMarcados = visibles.length > 0 && marcados.length === visibles.length
  useEffect(() => { if (casillaTodos.current) casillaTodos.current.indeterminate = marcados.length > 0 && !todosMarcados }, [marcados.length, todosMarcados])
  const marcar = (k) => { setSel((s) => (s.includes(k) ? s.filter((x) => x !== k) : [...s, k])); setConfirmarVaciar(false) }
  const marcadosCon = marcados.filter((f) => f.auditores.length > 0)
  const marcadosSin = marcados.filter((f) => f.auditores.length === 0)
  const presentes = (() => {
    const m = new Map()
    for (const f of marcados) for (const x of f.auditores) m.set(x.id, { ...x, en: ((m.get(x.id) || {}).en || 0) + 1 })
    return [...m.values()].sort((a, b) => b.en - a.en || porNombre(a, b))
  })()
  const abrirMasivo = (a) => { setAbierto(null); setConfirmarVaciar(false); setIdsMasivo([]); setMasivo(masivo === a ? null : a) }
  const cerrarMasivo = (foco) => { const a = masivo; setMasivo(null); if (foco && a) botonesMasivo.current[a]?.focus() }
  const alternarMasivo = (id) => setIdsMasivo((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]))
  const rapidaMasiva = () => { const c = cargas(); return guardarVarios('masivo:rapido', marcados, (f) => (f.auditores.length ? idsDe(f) : [elegirMenor(c).id])) }

  const cerrarPanel = (foco) => { const k = abierto; setAbierto(null); if (foco && k) botones.current[k]?.focus() }
  const sinGente = auditores.length === 0
  const porCarga = [...auditores].sort((a, b) => (a.carga ?? 0) - (b.carga ?? 0) || porNombre(a, b))

  return (
    <>
      {dialogo}
      {error && <div className="msg err" role="alert">{error}</div>}
      {d && sinGente && <div className="msg" role="status">Todavía no hay auditores pedagógicos. En «Usuarios», un administrador le da a la persona el rol «Auditor pedagógico» y aquí la podrá asignar.</div>}
      {aviso && (
        <div className="msg ok asd-aviso" role="status">
          <span className="asd-aviso-ico" aria-hidden="true">{ico(<path d="M20 6 9 17l-5-5" />, 16)}</span>
          <div className="asd-aviso-txt"><b>Listo: {aviso.texto}.</b>{aviso.hechos.length > 0 && <ul>{aviso.hechos.map((h, i) => <li key={i}>«{h.curso}»: {h.quien}</li>)}</ul>}</div>
          <button type="button" className="asd-x" aria-label="Cerrar aviso" onClick={() => setAviso(null)}>{X}</button>
        </div>
      )}
      {filas && (
        <div className="asd-resumen aud-resumen">
          {[['sin', 'warn', 'sin auditor'], ['asignados', 'ok', 'asignados'], ['revision', 'info', 'en auditoría'], ['fin', 'fin', 'terminados']].map(([e, cls, texto]) => {
            const n = filas.filter((f) => estadoDe(f) === e).length, pct = filas.length ? Math.round((n / filas.length) * 100) : 0
            return (
              <div className={'asd-cifra ' + cls} key={e}>
                <span className="asd-cifra-ico" aria-hidden="true">{ico(icono(e), 22)}</span>
                <div className="asd-cifra-txt"><b>{n}</b> <span>{texto}</span></div>
                <small className="asd-cifra-pct">{pct}%</small>
                <span className="asd-cifra-barra" aria-hidden="true"><i style={{ width: pct + '%' }} /></span>
              </div>
            )
          })}
        </div>
      )}
      <div className="asd-barra">
        <div className="asd-buscar">
          <BuscarCurso valor={q} onCambiar={setQ} n={visibles.length} />
          <FiltroDisenador valor={filtroAud} opciones={opcionesFiltro} sinN={enPestana.filter((f) => conAuditor(f, '-')).length} onCambiar={setFiltroAud} textos={TEXTOS_FILTRO} />
        </div>
        <div className="asd-tabs" role="group" aria-label="Filtrar cursos">
          {FILTROS.map(([k, t]) => <button key={k} type="button" className={'asd-t-' + k + (filtro === k ? ' on' : '')} aria-pressed={filtro === k} onClick={() => setFiltro(k)}>{t} <span>{buscados.filter((f) => enFiltro(f, k) && conAuditor(f, filtroAud)).length}</span></button>)}
        </div>
        {sinAsignar.length > 0 && !sinGente && <button type="button" className="btn gold sm asd-todos" disabled={!!ocupado} onClick={todos}>{RAYO}{ocupado === 'todos' ? 'Asignando…' : 'Asignar todos los pendientes (' + sinAsignar.length + ')'}</button>}
      </div>
      {!d && !error && <Esqueleto />}
      {filas && visibles.length === 0 && (
        <div className="asd-vacio">
          <ArteVacio />
          <b>{q.trim() ? 'Ningún curso de esta lista coincide con «' + q.trim() + '»' : 'No hay cursos en esta lista'}</b>
          <span>{q.trim() ? (buscados.length ? 'Hay ' + cursosTxt(buscados.length) + ' con ese nombre fuera de esta lista.' : 'Pruebe con otra palabra del nombre.') : filtroAud ? 'Ningún curso de esta pestaña coincide con el auditor elegido.' : filas.length ? 'Mire las otras pestañas.' : 'Cuando un docente envíe un curso a diseño aparecerá aquí.'}</span>
          {q.trim() && (buscados.length > 0
            ? <button type="button" className="btn sm" onClick={() => { setFiltro('todos'); setFiltroAud('') }}>{buscados.length === 1 ? 'Ver ese curso' : 'Ver esos cursos'}</button>
            : <button type="button" className="btn sec sm" onClick={() => setQ('')}>Borrar la búsqueda</button>)}
        </div>
      )}
      {marcados.length > 0 && (
        <div className="asd-masivo" role="region" aria-label="Acciones en masa">
          <div className="asd-masivo-cuenta"><b>{marcados.length}</b> {marcados.length === 1 ? 'curso marcado' : 'cursos marcados'}</div>
          <div className="asd-masivo-acc">
            <button type="button" className="btn sm" ref={(el) => { botonesMasivo.current.agregar = el }} aria-haspopup="dialog" aria-expanded={masivo === 'agregar'} disabled={!!ocupado || sinGente} onClick={() => abrirMasivo('agregar')}>Asignar auditores</button>
            <button type="button" className="btn sm sec" ref={(el) => { botonesMasivo.current.quitar = el }} aria-haspopup="dialog" aria-expanded={masivo === 'quitar'} disabled={!!ocupado || presentes.length === 0} title={presentes.length === 0 ? 'Ningún curso marcado tiene auditor' : undefined} onClick={() => abrirMasivo('quitar')}>Quitar auditores</button>
            <button type="button" className="btn sm sec" disabled={!!ocupado || sinGente || marcadosSin.length === 0} title={marcadosSin.length === 0 ? 'Todos los cursos marcados ya tienen auditor' : 'El de menor carga, uno por curso, solo a los que no tienen auditor'} onClick={rapidaMasiva}>{RAYO}{ocupado === 'masivo:rapido' ? 'Asignando…' : 'Asignación rápida' + (marcadosSin.length ? ' (' + marcadosSin.length + ')' : '')}</button>
            {!confirmarVaciar
              ? <button type="button" className="btn sm sec asd-peligro" disabled={!!ocupado || marcadosCon.length === 0} title={marcadosCon.length === 0 ? 'Ningún curso marcado tiene auditor' : undefined} onClick={() => setConfirmarVaciar(true)}>Dejar sin auditor</button>
              : <span className="asd-confirmar" role="group" aria-label="Confirmar dejar sin auditor">
                  <span>¿Quitar todos los auditores de {cursosTxt(marcadosCon.length)}? Vuelven a «Sin auditor».</span>
                  <button type="button" className="btn sm asd-peligro-si" disabled={!!ocupado} onClick={() => guardarVarios('masivo:vaciar', marcadosCon, () => [])}>{ocupado === 'masivo:vaciar' ? 'Quitando…' : 'Sí, quitar'}</button>
                  <button type="button" className="btn sm sec" disabled={!!ocupado} onClick={() => setConfirmarVaciar(false)}>No</button>
                </span>}
            <button type="button" className="asd-limpiar" disabled={!!ocupado} onClick={() => { setSel([]); setMasivo(null); setConfirmarVaciar(false) }}>Desmarcar</button>
          </div>
          {masivo === 'agregar' && <PanelDisenadores id="aud-pop-agregar" ancla={botonesMasivo.current.agregar} titulo={'Asignar auditores a ' + cursosTxt(marcados.length)} textos={TEXTOS} opciones={porCarga} ids={idsMasivo} ocupado={ocupado} onToggle={alternarMasivo} onCerrar={cerrarMasivo}
            aplicar={{ texto: ocupado ? 'Asignando…' : 'Asignar a ' + cursosTxt(marcados.length), onAplicar: () => guardarVarios('masivo:agregar', marcados, (f) => [...new Set([...idsDe(f), ...idsMasivo])]) }} />}
          {masivo === 'quitar' && <PanelDisenadores id="aud-pop-quitar" ancla={botonesMasivo.current.quitar} titulo={'Quitar auditores de ' + cursosTxt(marcados.length)} textos={TEXTOS} opciones={presentes} ids={idsMasivo} ocupado={ocupado} sinMenor detalle={(o) => 'en ' + o.en + ' de ' + cursosTxt(marcados.length)} onToggle={alternarMasivo} onCerrar={cerrarMasivo}
            aplicar={{ texto: ocupado ? 'Quitando…' : 'Quitar de ' + cursosTxt(marcados.length), onAplicar: () => guardarVarios('masivo:quitar', marcados, (f) => idsDe(f).filter((id) => !idsMasivo.includes(id))) }} />}
        </div>
      )}
      {visibles.length > 0 && (
        <div className="asd-lista">
          <div className="asd-fila asd-cab">
            <label className="asd-sel"><input type="checkbox" ref={casillaTodos} checked={todosMarcados} onChange={() => { setSel(todosMarcados ? [] : visibles.map(clave)); setConfirmarVaciar(false) }} aria-label={todosMarcados ? 'Desmarcar todos los cursos' : 'Marcar todos los cursos de esta lista'} /><span className="asd-sel-txt" aria-hidden="true">Marcar todos</span></label>
            <span>Curso</span><span>Docente</span><span>Enviado</span><span>Estado</span><span>Avance</span><span>Auditores</span>
          </div>
          {visibles.map((f, i) => {
            const k = clave(f), nombre = f.curso || f.proyecto_id, ya = idsDe(f), ids = cambios[k] || ya, hay = !mismos(ids, ya)
            const [clsFila, clsPill, txt] = ESTADOS[estadoDe(f)]
            const alternar = (id) => setCambios((c) => ({ ...c, [k]: ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id] }))
            const gente = [...porCarga, ...f.auditores.filter((x) => !auditores.some((y) => y.id === x.id)).map((x) => ({ ...x, inactivo: true }))]
            const textoGuardar = ids.length === 0 ? 'Dejar sin auditor' : ya.length ? 'Guardar' : 'Asignar'
            return (
              <div className={'asd-fila asd-e-' + clsFila + (sel.includes(k) ? ' marcada' : '') + (hay ? ' asd-cambio' : '')} style={{ '--i': Math.min(i, 10) }} key={k}>
                <label className="asd-sel"><input type="checkbox" checked={sel.includes(k)} onChange={() => marcar(k)} aria-label={'Marcar ' + nombre} /></label>
                <div className="asd-nom"><b title={nombre}>{nombre}</b>{f.programa && <small title={f.programa}>{f.programa}</small>}</div>
                <div className="asd-doc" title={f.docente_correo}><span className="asd-lbl">Docente</span><span className="asd-doc-in"><span className="asd-av" style={colorAv(f.docente)} aria-hidden="true">{iniciales(f.docente)}</span><span>{f.docente}</span></span></div>
                <div className="asd-fecha"><span className="asd-lbl">Enviado</span>{f.enviado_en && <span className="asd-fecha-in">{ico(ICO_FECHA)}{fecha(f.enviado_en)}</span>}</div>
                <div className="asd-est"><span className="asd-lbl">Estado</span><span className={'pill ' + clsPill}>{ico(icono(estadoDe(f)), 13)}{txt}</span></div>
                <AvanceAuditoria f={f} />
                <div className="asd-acc">
                  <span className="asd-lbl">Auditores</span>
                  <div className="asd-chips">
                    {(ids.length > MAX_CHIPS ? ids.slice(0, 3) : ids).map((id) => {
                      const x = gente.find((y) => y.id === id) || { id, nombre: id }
                      return (
                        <span className={'asd-chip' + (ya.includes(id) ? '' : ' nuevo')} key={id}>
                          <span className="asd-av" style={colorAv(x.nombre)} aria-hidden="true">{iniciales(x.nombre)}</span>
                          <span className="asd-chip-nom">{x.nombre}{x.inactivo && ' (inactivo)'}</span>
                          <button type="button" className="asd-x" aria-label={'Quitar a ' + x.nombre} disabled={!!ocupado} onClick={() => alternar(id)}>{X}</button>
                        </span>
                      )
                    })}
                    {ids.length > MAX_CHIPS && <button type="button" className="asd-mas" aria-label={'Ver los ' + ids.length + ' auditores de ' + nombre} onClick={() => setAbierto(k)}>+{ids.length - 3}</button>}
                    {gente.length > 0 && <button type="button" className="btn sm sec asd-agregar" ref={(el) => { botones.current[k] = el }} aria-haspopup="dialog" aria-expanded={abierto === k} aria-controls={'aud-pop-' + i} onClick={() => (abierto === k ? cerrarPanel(false) : setAbierto(k))}>{ids.length ? '+ Agregar' : 'Elegir auditores'}</button>}
                  </div>
                  {abierto === k && <PanelDisenadores id={'aud-pop-' + i} ancla={botones.current[k]} titulo={'Auditores de ' + nombre} textos={TEXTOS} opciones={gente} ids={ids} ocupado={ocupado} onToggle={alternar} onCerrar={cerrarPanel} guardar={hay ? { texto: textoGuardar, onGuardar: () => guardar(f, ids) } : null} />}
                  {hay && <small className="asd-falta">Sin guardar: falta pulsar «{textoGuardar}».</small>}
                  <div className="asd-botones">
                    {hay && <button type="button" className="btn sm" disabled={!!ocupado} onClick={() => guardar(f, ids)}>{ocupado === k ? 'Guardando…' : textoGuardar}</button>}
                    {hay && <button type="button" className="btn sm sec" disabled={!!ocupado} onClick={() => quitarCambio([k])}>Descartar</button>}
                    {!ya.length && !hay && !sinGente && <button type="button" className="btn sm sec" disabled={!!ocupado} onClick={() => guardar(f, null, true)}>{RAYO}Asignación rápida</button>}
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </>
  )
}
