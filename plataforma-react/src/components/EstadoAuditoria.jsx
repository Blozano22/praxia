import { useState } from 'react'
import { cuentasDe, devueltos, pedidos, situacion } from '../lib/estado-diseno.js'
import { PARTES } from '../lib/partes-auditoria.js'
import './estado-auditoria.css'

// Cómo va la auditoría, para quien diseña: la barra por temas (lista de cursos) y la franja con lo devuelto (arriba del curso).
const ico = (d, t = 20) => <svg width={t} height={t} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>
export const ICO_SITUACION = {
  devuelto: <><path d="M9 14L4 9l5-5" /><path d="M4 9h10a6 6 0 010 12h-3" /></>,
  revision: <><path d="M2 12s3.600-7 10-7 10 7 10 7-3.600 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></>,
  diseno: <><path d="M12 20h9" /><path d="M16.500 3.500a2.100 2.100 0 013 3L7 19l-4 1 1-4z" /></>,
  aprobado: <path d="M5 12.500l4.500 4.500L19 7" />
}
const FLECHA = ico(<path d="M5 12h14M13 6l6 6-6 6" />, 17)
const TRAMOS = [['devueltos', 'devuelto', 'devueltos'], ['aprobados', 'aprobado', 'aprobados'], ['revision', 'en revisión', 'en revisión'], ['cambiados', 'por reenviar', 'por reenviar'], ['sin', 'sin enviar', 'sin enviar']]

export function BarraTemas({ temas, titulo = '' }) {
  if (!temas.total) return null
  const con = TRAMOS.filter(([k]) => temas[k] > 0)
  return (
    <div className="ead-temas">
      <div className="ead-barra" aria-hidden="true">{con.map(([k]) => <i key={k} className={k} style={{ flexGrow: temas[k] }} />)}</div>
      <p>{titulo && <b>{titulo}</b>}{con.map(([k, uno, varios]) => <span key={k} className={k}>{temas[k]} {temas[k] === 1 ? uno : varios}</span>)}</p>
    </div>
  )
}

const MAX = 4
// Arriba del curso: lo que devolvió el auditor, con lo que pidió en cada recurso; si no hay nada devuelto, en qué va. onAbrir(r) abre ese recurso en el editor.
export default function EstadoAuditoria({ auditoria, recursos, onAbrir }) {
  const [todos, setTodos] = useState(false)
  const s = situacion({ auditoria: cuentasDe(auditoria) }), { temas } = s
  if (temas.total === temas.sin) return null // no se ha enviado nada
  const lista = devueltos(recursos).sort((a, b) => (a.unidad || 0) - (b.unidad || 0) || String(a.codigo || a.id).localeCompare(String(b.codigo || b.id), undefined, { numeric: true }))
  const grupo = lista.length ? 'devuelto' : s.grupo === 'devuelto' ? 'revision' : s.grupo
  const niveles = [...new Set(lista.map((r) => r.auditoria.nivel))], abrible = (r) => r.conContenido || r.estado === 'ERROR'
  const primero = lista.find(abrible), visibles = todos ? lista : lista.slice(0, MAX)
  const n = lista.length === 1 ? '1 recurso' : lista.length + ' recursos'
  const [titulo, texto] = grupo === 'devuelto'
    ? [(niveles.length > 1 ? 'Los auditores le devolvieron ' : niveles[0] === 2 ? 'El auditor de calidad le devolvió ' : 'El auditor pedagógico le devolvió ') + n, (lista.length === 1 ? 'Corríjalo y devuélvalo' : 'Corríjalos y devuélvalos') + ' desde el editor.']
    : grupo === 'aprobado' ? [s.texto, auditoria.curso ? 'Lo aprobó el auditor de calidad el ' + new Date(auditoria.curso.aprobado_en).toLocaleDateString() + '. No tiene nada por corregir.' : 'Todos los temas pasaron las dos revisiones. Falta que el auditor de calidad apruebe el curso.']
    : grupo === 'revision' ? [s.texto, s.corregidos > 0 ? 'Ya devolvió lo que le pidieron. No tiene nada por corregir.' : 'No le han devuelto nada: no tiene nada por corregir.']
    : [s.texto, temas.cambiados > 0 ? 'Hay temas que cambiaron después de aprobados. Envíelos otra vez desde su unidad.' : 'No tiene nada por corregir. Siga con los temas que faltan por enviar.']
  return (
    <section className={'ead ' + grupo} aria-label="Estado de la auditoría del curso">
      <div className="ead-cab">
        <span className="ead-ic" aria-hidden="true">{ico(ICO_SITUACION[grupo], 22)}</span>
        <div className="ead-tx"><h3>{titulo}</h3><p>{texto}</p></div>
        {primero && <button type="button" className="ead-ir" onClick={() => onAbrir(primero)}>Corregir ahora{FLECHA}</button>}
      </div>
      {lista.length > 0 && (
        <ul className="ead-lista">
          {visibles.map((r) => {
            const p = pedidos(r)
            return (
              <li key={r.id}>
                <button type="button" disabled={!abrible(r)} onClick={() => onAbrir(r)}>
                  <b>{r.codigo || r.id}</b>
                  <span className="ead-rec">
                    <span className="ead-t">{r.titulo || 'Sin título'}</span>
                    {p.slice(0, 2).map((m, i) => <small key={i}>{m.parte && m.parte !== 'recurso' && <em>{PARTES[m.parte].boton}</em>}{m.texto}</small>)}
                    {p.length > 2 && <small className="mas">y {p.length - 2} más</small>}
                  </span>
                  {ico(<path d="M9 6l6 6-6 6" />, 18)}
                </button>
              </li>
            )
          })}
        </ul>
      )}
      {lista.length > MAX && <button type="button" className="ead-todos" aria-expanded={todos} onClick={() => setTodos(!todos)}>{todos ? 'Ver menos' : 'Ver los ' + lista.length}</button>}
      <BarraTemas temas={temas} titulo="Temas del curso" />
    </section>
  )
}
