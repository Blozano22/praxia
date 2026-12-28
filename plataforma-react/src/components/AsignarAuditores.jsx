import { useEffect, useRef, useState } from 'react'
import { api } from '../lib/api.js'
import { useSinGuardar } from '../lib/sin-guardar.js'
import BuscarCurso, { coincideCurso } from './BuscarCurso.jsx'
import { PanelDisenadores, colorAv, iniciales } from './AsignacionDiseno.jsx'
import './auditoria-unidades.css'

const clave = (f) => f.propietario_id + '/' + f.proyecto_id
const TEXTOS = { buscar: 'Buscar auditor', lista: 'Auditores disponibles' }

// Pestaña «Auditores» de «Asignación a diseño»: quién revisa las unidades de cada curso (roles y reglas en servidor/src/auditoria-unidades.js).
export default function AsignarAuditores() {
  const [d, setD] = useState(null)
  const [error, setError] = useState('')
  const [q, setQ] = useState('')
  const [cambios, setCambios] = useState({}) // curso → ids elegidos sin guardar
  const [abierto, setAbierto] = useState(null)
  const [ocupado, setOcupado] = useState('')
  const botones = useRef({})
  const cargar = async () => { try { setD(await api('GET', '/auditoria-unidades/asignacion')); setError('') } catch (e) { setError(e.message || 'No se pudo cargar.') } }
  useEffect(() => { cargar() }, [])
  useSinGuardar(Object.keys(cambios).length > 0, 'Hay auditores elegidos que no se han guardado.')
  const guardar = async (f, ids) => {
    const k = clave(f)
    setOcupado(k); setError('')
    try {
      await api('POST', '/auditoria-unidades/asignar', { propietarioId: f.propietario_id, proyectoId: f.proyecto_id, auditorIds: ids })
      await cargar()
      setCambios((c) => { const n = { ...c }; delete n[k]; return n })
    } catch (e) { setError((f.curso || f.proyecto_id) + ': ' + (e.message || 'No se pudo asignar.')) }
    setOcupado('')
  }
  if (!d) return error ? <div className="msg err" role="alert">{error}</div> : <p className="aud-cargando" role="status">Cargando…</p>
  const visibles = d.cursos.filter((f) => coincideCurso(f, q))
  return (
    <>
      {error && <div className="msg err" role="alert">{error}</div>}
      {d.auditores.length === 0 && <div className="msg" role="status">Todavía no hay auditores. En «Usuarios», un administrador le da a la persona el rol «Auditor de unidades» y aquí la podrá asignar.</div>}
      <div className="asd-buscar aud-buscar"><BuscarCurso valor={q} onCambiar={setQ} n={visibles.length} /></div>
      {visibles.length === 0 && <div className="asd-vacio"><b>{q.trim() ? 'Ningún curso coincide con «' + q.trim() + '»' : 'No hay cursos en diseño'}</b><span>{q.trim() ? 'Pruebe con otra palabra del nombre.' : 'Cuando un docente envíe un curso a diseño aparecerá aquí.'}</span></div>}
      {visibles.length > 0 && (
        <div className="asd-lista">
          <div className="asd-fila aud-asig asd-cab" aria-hidden="true"><span>Curso</span><span>Docente</span><span>Unidades</span><span>Auditores</span></div>
          {visibles.map((f, i) => {
            const k = clave(f), nombre = f.curso || k, ya = f.auditores.map((x) => x.id), ids = cambios[k] || ya, hay = !!cambios[k]
            const poner = (l) => setCambios((c) => { const n = { ...c }; if (l.length === ya.length && l.every((x) => ya.includes(x))) delete n[k]; else n[k] = l; return n })
            const alternar = (id) => poner(ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id])
            const gente = [...d.auditores, ...f.auditores.filter((x) => !d.auditores.some((y) => y.id === x.id)).map((x) => ({ ...x, inactivo: true }))]
            return (
              <div className={'asd-fila aud-asig' + (ya.length ? ' hecha' : '') + (hay ? ' asd-cambio' : '')} style={{ '--i': Math.min(i, 10) }} key={k}>
                <div className="asd-nom"><b>{nombre}</b>{f.programa && <small>{f.programa}</small>}</div>
                <div className="asd-doc" title={f.docente_correo}><span className="asd-lbl">Docente</span><span className="asd-doc-in"><span className="asd-av" style={colorAv(f.docente)} aria-hidden="true">{iniciales(f.docente)}</span><span>{f.docente}</span></span></div>
                <div className="aud-cuentas">
                  <span className="asd-lbl">Unidades</span>
                  {f.en_auditoria > 0 && <span className="aud-chip sin">{f.en_auditoria} en auditoría</span>}
                  {f.correcciones > 0 && <span className="aud-chip correccion">{f.correcciones} por corregir</span>}
                  {f.aprobadas > 0 && <span className="aud-chip aprobado">{f.aprobadas}{f.unidades >= f.aprobadas ? ' de ' + f.unidades : ''} aprobadas</span>}
                  {f.en_auditoria + f.aprobadas === 0 && <span className="aud-nada">Ninguna enviada</span>}
                </div>
                <div className="asd-acc">
                  <span className="asd-lbl">Auditores</span>
                  <div className="asd-chips">
                    {ids.length === 0 && <span className="asd-sin">Sin auditor</span>}
                    {ids.map((id) => {
                      const x = gente.find((y) => y.id === id) || { id, nombre: id }
                      return (
                        <span className={'asd-chip' + (ya.includes(id) ? '' : ' nuevo')} key={id}>
                          <span className="asd-av" style={colorAv(x.nombre)} aria-hidden="true">{iniciales(x.nombre)}</span>
                          <span className="asd-chip-nom">{x.nombre}{x.inactivo && ' (inactivo)'}</span>
                          <button type="button" className="asd-x" aria-label={'Quitar a ' + x.nombre} disabled={!!ocupado} onClick={() => alternar(id)}><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg></button>
                        </span>
                      )
                    })}
                    {gente.length > 0 && <button type="button" className="btn sm sec asd-agregar" ref={(el) => { botones.current[k] = el }} aria-haspopup="dialog" aria-expanded={abierto === k} onClick={() => setAbierto(abierto === k ? null : k)}>{ids.length ? '+ Agregar' : 'Elegir auditor'}</button>}
                  </div>
                  {abierto === k && <PanelDisenadores id={'aud-pop-' + i} ancla={botones.current[k]} titulo={'Auditores de ' + nombre} textos={TEXTOS} opciones={gente} ids={ids} ocupado={ocupado} onToggle={alternar} onCerrar={(foco) => { setAbierto(null); if (foco && botones.current[k]) botones.current[k].focus() }} guardar={hay ? { texto: 'Guardar', onGuardar: () => guardar(f, ids) } : null} />}
                  {hay && <div className="asd-botones">
                    <button type="button" className="btn sm" disabled={!!ocupado} onClick={() => guardar(f, ids)}>{ocupado === k ? 'Guardando…' : ids.length ? 'Guardar' : 'Dejar sin auditor'}</button>
                    <button type="button" className="btn sm sec" disabled={!!ocupado} onClick={() => poner(ya)}>Descartar</button>
                  </div>}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </>
  )
}
