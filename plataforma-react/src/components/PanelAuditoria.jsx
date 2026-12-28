import { useEffect, useState } from 'react'
import { api, conPropietario } from '../lib/api.js'
import { useBorrador } from '../lib/borrador.js'
import { CajonLateral } from './PanelCorreccion.jsx'
import './auditoria-unidades.css'

// Auditoría de unidades (servidor/src/auditoria-unidades.js): lo que comparten la pantalla del auditor, «Matrices y H5P» y el editor.
const ico = (d, t = 15) => <svg width={t} height={t} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>
const CHECK = <path d="M5 12.5l4.5 4.5L19 7" />
const plural = (n, uno, varios) => n + ' ' + (n === 1 ? uno : varios)

// Estado de un recurso → { clase, texto }. Quien no audita ve de quién es la corrección.
export function estadoAud(a, esAuditor = false) {
  if (!a) return null
  if (esAuditor && !a.listo) return { clase: 'espera', texto: 'El diseñador lo está cambiando' }
  if (a.estado === 'aprobado') return a.cambio ? { clase: 'cambio', texto: esAuditor ? 'Cambió después de aprobarlo' : 'Cambió después de la auditoría' } : { clase: 'aprobado', texto: esAuditor ? 'Aprobado' : 'Aprobado por el auditor' }
  if (a.estado === 'correccion') return { clase: 'correccion', texto: esAuditor ? 'Corrección pedida' : 'El auditor pide un cambio' }
  if (a.estado === 'corregido') return { clase: 'corregido', texto: esAuditor ? 'Corregido: revíselo' : 'Corregido, lo revisa el auditor' }
  return { clase: 'sin', texto: esAuditor ? 'Por revisar' : 'Con el auditor' }
}
export const ChipAud = ({ a, esAuditor = false }) => { const e = estadoAud(a, esAuditor); return e && <span className={'aud-chip ' + e.clase}>{e.texto}</span> }

// Franja del editor: estado, último mensaje y lo que puede hacer cada uno. rol: 'auditor' | 'disenador' | '' (solo mira).
export default function PanelAuditoria({ proyecto, propietario, recurso, rol, listo = true, onCambio }) {
  const a = recurso.auditoria
  const [texto, setTexto, limpiar] = useBorrador('auditoria:' + (propietario || '') + ':' + proyecto + ':' + recurso.id, '')
  const [abierto, setAbierto] = useState('') // '' | 'hilo' | 'corregir'
  const [ocupado, setOcupado] = useState('')
  const [error, setError] = useState('')
  useEffect(() => { setError(''); setAbierto('') }, [recurso.id])
  if (!a) return null
  const esAuditor = rol === 'auditor'
  const id = encodeURIComponent(proyecto), rec = encodeURIComponent(recurso.id)
  const ruta = (accion) => (esAuditor ? '/auditoria-unidades/cursos/' + encodeURIComponent(propietario) + '/' + id + '/recursos/' + rec + '/' + accion : conPropietario('/auditoria-unidades/proyectos/' + id + '/recursos/' + rec + '/' + accion, propietario))
  const hacer = async (accion, cuerpo, cierra = true) => {
    setOcupado(accion); setError('')
    try { await api('POST', ruta(accion), cuerpo); if ('mensaje' in cuerpo) limpiar(); if (cierra) setAbierto(''); if (onCambio) await onCambio() }
    catch (e) { setError(e.message || 'No se pudo completar la acción.'); if (e.datos && e.datos.cambio && onCambio) onCambio() }
    finally { setOcupado('') }
  }
  const t = texto.trim()
  const msgs = a.mensajes || []
  const ultimo = msgs[msgs.length - 1]
  const quien = (m) => (m.rol === 'auditor' ? 'Auditor' : 'Diseñador')
  const puedeAprobar = esAuditor && a.listo && (a.estado !== 'aprobado' || a.cambio)
  const puedeCorregir = esAuditor && a.listo && a.estado !== 'correccion'
  const puedeDevolver = rol === 'disenador' && a.estado === 'correccion'
  const aviso = error && <p className="er-msg bad" role="alert"><span>{error}</span></p>
  return (
    <>
      <div className={'er-corr aud-franja ' + (estadoAud(a, esAuditor) || {}).clase}>
        <ChipAud a={a} esAuditor={esAuditor} />
        <span className="er-corr-res" title={ultimo ? ultimo.texto : undefined}>{ultimo ? <><b>{quien(ultimo)}:</b> {ultimo.texto}</> : esAuditor ? 'Revise el recurso completo y apruébelo, o pida el cambio que necesita.' : 'El auditor todavía no ha dejado comentarios.'}</span>
        <button type="button" className="er-b er-b-s" onClick={() => setAbierto('hilo')} aria-haspopup="dialog">Comentarios ({msgs.length})</button>
        {puedeCorregir && <button type="button" className="er-b er-b-s aud-pedir" disabled={!!ocupado} onClick={() => setAbierto('corregir')} aria-haspopup="dialog">Pedir corrección</button>}
        {puedeAprobar && <button type="button" className="er-b er-b-s ok" disabled={!!ocupado || !listo} title={listo ? undefined : 'Espere a que el recurso termine de abrirse'} onClick={() => hacer('aprobar', { huella: a.huella })}>{ico(CHECK)}{ocupado === 'aprobar' ? 'Aprobando…' : 'Aprobar recurso'}</button>}
        {puedeDevolver && <button type="button" className="er-b er-b-s ok" disabled={!!ocupado} onClick={() => setAbierto('hilo')} aria-haspopup="dialog">Responder al auditor</button>}
      </div>
      {!abierto && error && aviso}
      {abierto === 'corregir' && (
        <CajonLateral titulo={'Pedir corrección · ' + (recurso.codigo || recurso.id)} onCerrar={() => setAbierto('')}>
          <div className="er-corr-form">
            <small className="er-corr-nota">El diseñador recibe este mensaje, cambia el recurso y se lo devuelve para que lo revise otra vez.</small>
            <textarea rows={7} maxLength={4000} value={texto} onChange={(e) => setTexto(e.target.value)} aria-label="Qué debe cambiar el diseñador" placeholder="Diga qué está mal, en qué pantalla y cómo debería quedar" />
            {aviso}
            <div className="er-corr-bt">
              <button type="button" className="er-b pri" disabled={!!ocupado || !t} onClick={() => hacer('corregir', { mensaje: t })}>{ocupado === 'corregir' ? 'Enviando…' : 'Enviar al diseñador'}</button>
              <button type="button" className="er-b" disabled={!!ocupado} onClick={() => setAbierto('')}>Cancelar</button>
            </div>
          </div>
        </CajonLateral>
      )}
      {abierto === 'hilo' && (
        <CajonLateral titulo={esAuditor ? 'Comentarios con el diseñador' : 'Comentarios del auditor'} chip={<ChipAud a={a} esAuditor={esAuditor} />} onCerrar={() => setAbierto('')}>
          <ul className="er-corr-hilo aud-hilo">
            {msgs.length === 0 && <li className="vacio"><p>Todavía no hay comentarios.</p></li>}
            {msgs.map((m) => <li key={m.id} className={m.rol}><small>{quien(m)}{m.autor ? ' · ' + m.autor : ''} · {new Date(m.creado_en).toLocaleString()}{m.tipo === 'correccion' ? ' · Pidió una corrección' : m.tipo === 'corregido' ? ' · Lo marcó como corregido' : ''}</small><p>{m.texto}</p></li>)}
          </ul>
          {puedeDevolver && <small className="er-corr-nota">{a.listo ? 'Cuando el cambio esté aprobado y publicado, márquelo como corregido para que el auditor lo revise.' : 'Para devolverlo al auditor falta que quede aprobado y publicado: ' + a.motivo + '.'}</small>}
          {rol && <textarea rows={4} maxLength={4000} value={texto} onChange={(e) => setTexto(e.target.value)} aria-label="Comentario" placeholder={puedeDevolver ? 'Cuente qué cambió (opcional)' : 'Escribir un comentario'} />}
          {aviso}
          {rol && (
            <div className="er-corr-bt">
              {puedeDevolver && <button type="button" className="er-b ok" disabled={!!ocupado || !a.listo} onClick={() => hacer('corregida', { mensaje: t })}>{ocupado === 'corregida' ? 'Enviando…' : 'Marcar como corregido'}</button>}
              <button type="button" className="er-b" disabled={!!ocupado || !t} onClick={() => hacer('comentar', { mensaje: t }, false)}>{ocupado === 'comentar' ? 'Enviando…' : 'Solo comentar'}</button>
            </div>
          )}
        </CajonLateral>
      )}
    </>
  )
}

// Franja en la tarjeta de cada unidad de «Matrices y H5P»: el diseñador la envía y ve en qué va. u: resumen de la unidad (o undefined si no tiene recursos H5P).
export function FranjaUnidad({ u, auditores = [], puede, enviar }) {
  const [enviando, setEnviando] = useState(false)
  const [ver, setVer] = useState(false)
  if (!u) return null
  const faltan = u.faltan.length
  const repetir = u.estado === 'aprobada' && u.cambios > 0
  const [clase, titulo, detalle] = u.estado === 'aprobada'
    ? repetir ? ['cambio', 'La unidad cambió después de la auditoría', plural(u.cambios, 'recurso cambió', 'recursos cambiaron') + '. Envíela otra vez para que el auditor los revise.'] : ['aprobado', 'Unidad aprobada por el auditor', 'Aprobada el ' + new Date(u.aprobada_en).toLocaleDateString() + '.']
    : u.estado
      ? u.correcciones > 0 ? ['correccion', 'El auditor pide ' + plural(u.correcciones, 'corrección', 'correcciones'), u.aprobados + ' de ' + u.total + ' aprobados. Abra cada recurso marcado para ver qué cambiar.'] : ['corregido', 'La unidad está con el auditor', u.aprobados + ' de ' + u.total + ' aprobados' + (auditores.length ? ' · ' + auditores.join(', ') : ' · el curso aún no tiene auditor asignado') + '.']
      : faltan > 0 ? ['sin', 'Auditoría de la unidad', 'Se podrá enviar cuando todos sus recursos estén aprobados y publicados. Falta' + (faltan === 1 ? '' : 'n') + ' ' + faltan + ' de ' + u.total + '.'] : ['lista', 'Unidad lista para el auditor', auditores.length ? 'La revisará ' + auditores.join(', ') + '.' : 'El curso aún no tiene auditor: puede enviarla y quedará en espera.']
  const puedeEnviar = puede && enviar && faltan === 0 && (!u.estado || repetir)
  return (
    <div className={'aud-unidad ' + clase}>
      <span className="aud-unidad-ic" aria-hidden="true">{ico(clase === 'aprobado' ? CHECK : clase === 'correccion' || clase === 'cambio' ? <path d="M12 7v6M12 17h.01" /> : <><path d="M12 3l7 3v5c0 4.5-3 8.2-7 10-4-1.800-7-5.500-7-10V6z" /><path d="M9 12l2 2 4-4" /></>, 18)}</span>
      <div className="aud-unidad-tx"><b>{titulo}</b><span>{detalle}</span>
        {(!u.estado || repetir) && faltan > 0 && ver && <ul>{u.faltan.map((x) => <li key={x.codigo}><b>{x.codigo}</b> {x.motivo}</li>)}</ul>}
      </div>
      {(!u.estado || repetir) && faltan > 0 && <button type="button" className="mx4-q" aria-expanded={ver} onClick={() => setVer(!ver)}>{ver ? 'Ocultar' : 'Ver qué falta'}</button>}
      {puedeEnviar && <button type="button" className="btn sm" disabled={enviando} onClick={async () => { setEnviando(true); try { await enviar(u) } finally { setEnviando(false) } }}>{enviando ? 'Enviando…' : repetir ? 'Enviar de nuevo' : 'Enviar al auditor'}</button>}
    </div>
  )
}
