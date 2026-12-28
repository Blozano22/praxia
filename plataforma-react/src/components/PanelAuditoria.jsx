import { useEffect, useRef, useState } from 'react'
import { api, conPropietario } from '../lib/api.js'
import { useBorrador } from '../lib/borrador.js'
import { leerHash, ponerHash } from '../lib/hashEstado.js'
import { avisar, leer, useAlNotificar, useNotificaciones } from '../lib/notificaciones.js'
import { CajonLateral } from './PanelCorreccion.jsx'
import { BotonChat, Burbujas } from './Conversacion.jsx'
import './auditoria-unidades.css'

// Auditoría de unidades (servidor/src/auditoria-unidades.js): lo que comparten la pantalla del auditor, «Matrices y H5P» y el editor.
const ico = (d, t = 15) => <svg width={t} height={t} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>
const CHECK = <path d="M5 12.5l4.5 4.5L19 7" />
const plural = (n, uno, varios) => n + ' ' + (n === 1 ? uno : varios)

// Estado de un recurso → { clase, texto }. Quien no audita ve de quién es la corrección.
export function estadoAud(a, esAuditor = false) {
  if (!a) return null
  if (esAuditor && !a.listo) return { clase: a.estado === 'correccion' ? 'correccion' : 'espera', texto: 'El diseñador lo está cambiando' }
  if (a.estado === 'aprobado') return a.cambio ? { clase: 'cambio', texto: esAuditor ? 'Cambió después de aprobarlo' : 'Cambió después de la auditoría' } : { clase: 'aprobado', texto: esAuditor ? 'Aprobado' : 'Aprobado por el auditor' }
  if (a.estado === 'correccion') return { clase: 'correccion', texto: esAuditor ? 'Corrección pedida' : 'El auditor pide un cambio' }
  if (a.estado === 'corregido') return { clase: 'corregido', texto: esAuditor ? 'Corregido: revíselo' : 'Corregido, lo revisa el auditor' }
  return { clase: 'sin', texto: esAuditor ? 'Por revisar' : 'Con el auditor' }
}
// Para contar y ordenar: lo aprobado que cambió después vuelve a estar por revisar.
export const ESTADOS_AUD = [{ id: 'aprobado', uno: 'Aprobado', varios: 'Aprobados' }, { id: 'corregido', uno: 'Corregido', varios: 'Corregidos' }, { id: 'correccion', uno: 'En corrección', varios: 'En corrección' }, { id: 'sin', uno: 'Por revisar', varios: 'Por revisar' }]
export const grupoAud = (a) => (a.estado === 'aprobado' ? (a.cambio ? 'sin' : 'aprobado') : a.estado === 'correccion' || a.estado === 'corregido' ? a.estado : 'sin')
// El que le toca al auditor: el siguiente de la lista (da la vuelta) que espera su revisión. Sin `actualId`, primero lo que ya le corrigieron.
export function siguientePorRevisar(recursos, actualId) {
  const cod = (r) => String(r.codigo || r.id)
  const l = [...recursos].sort((a, b) => (a.unidad || 0) - (b.unidad || 0) || (a.tema || 0) - (b.tema || 0) || cod(a).localeCompare(cod(b), undefined, { numeric: true }))
  const espera = (r) => r.auditoria && r.auditoria.listo && ['sin', 'corregido'].includes(grupoAud(r.auditoria)) && r.id !== actualId
  const i = l.findIndex((r) => r.id === actualId)
  return (i < 0 && l.find((r) => espera(r) && r.auditoria.estado === 'corregido')) || [...l.slice(i + 1), ...l.slice(0, i + 1)].find(espera) || null
}
export const ChipAud = ({ a, esAuditor = false }) => { const e = estadoAud(a, esAuditor); return e && <span className={'aud-chip ' + e.clase}>{e.texto}</span> }

const HECHO = {
  aprobar: { tono: 'verde', titulo: ' aprobado', texto: 'Puede seguir con el siguiente recurso.' },
  corregir: { tono: 'naranja', icono: 'lapiz', titulo: ': corrección enviada', texto: 'El diseñador ya recibió el aviso.' },
  corregida: { tono: 'azul', titulo: ' devuelto al auditor', texto: 'El auditor ya recibió el aviso para revisarlo.' }
}
// Franja del editor: estado, último mensaje y lo que puede hacer cada uno. rol: 'auditor' | 'disenador' | '' (solo mira).
export default function PanelAuditoria({ proyecto, propietario, recurso, rol, listo = true, onCambio, siguiente, onSiguiente }) {
  const a = recurso.auditoria
  const [texto, setTexto, limpiar] = useBorrador('auditoria:' + (propietario || '') + ':' + proyecto + ':' + recurso.id, '')
  // «hilo=1» en la dirección (se llega desde una notificación): se abre la conversación.
  const [abierto, setAbierto] = useState(() => leerHash('hilo') === '1')
  const [elegido, setElegido] = useState('') // qué hace el mensaje; vacío = lo propio del momento
  const [ocupado, setOcupado] = useState('')
  const [error, setError] = useState('')
  const previo = useRef(recurso.id)
  useEffect(() => { ponerHash({ hilo: '' }) }, [])
  useEffect(() => { if (previo.current === recurso.id) return; previo.current = recurso.id; setError(''); setAbierto(false); setElegido('') }, [recurso.id])
  // Con la conversación a la vista, lo que llega de este recurso queda leído y no salta el aviso.
  const { lista } = useNotificaciones()
  const esDeAqui = (n) => n.recurso_id === recurso.id && n.para === rol && n.proyecto_id === proyecto && (!propietario || n.propietario_id === propietario)
  useAlNotificar((n, e) => { if (abierto && esDeAqui(n)) e.preventDefault() })
  const porLeer = abierto ? lista.filter((n) => !n.leida && esDeAqui(n)).map((n) => n.id).join() : ''
  useEffect(() => { if (porLeer) leer(porLeer.split(',')) }, [porLeer])
  if (!a) return null
  const esAuditor = rol === 'auditor'
  const id = encodeURIComponent(proyecto), rec = encodeURIComponent(recurso.id)
  const ruta = (accion) => (esAuditor ? '/auditoria-unidades/cursos/' + encodeURIComponent(propietario) + '/' + id + '/recursos/' + rec + '/' + accion : conPropietario('/auditoria-unidades/proyectos/' + id + '/recursos/' + rec + '/' + accion, propietario))
  const hacer = async (accion, cuerpo) => {
    setOcupado(accion); setError('')
    try {
      await api('POST', ruta(accion), cuerpo)
      if ('mensaje' in cuerpo) limpiar()
      setElegido('')
      if (HECHO[accion]) avisar({ ...HECHO[accion], titulo: (recurso.codigo || recurso.id) + HECHO[accion].titulo })
      if (onCambio) await onCambio()
    } catch (e) { setError(e.message || 'No se pudo completar la acción.'); if (e.datos && e.datos.cambio && onCambio) onCambio() }
    finally { setOcupado('') }
  }
  const t = texto.trim()
  const msgs = a.mensajes || []
  const ultimo = msgs[msgs.length - 1]
  const quien = (m) => (m.rol === 'auditor' ? 'Auditor' : 'Diseñador')
  const puedeAprobar = esAuditor && a.listo && (a.estado !== 'aprobado' || a.cambio)
  const puedeCorregir = esAuditor && a.listo && a.estado !== 'correccion'
  const puedeDevolver = rol === 'disenador' && a.estado === 'correccion'
  // Lo que puede hacer el mensaje además de comentar: el auditor pide la corrección y el diseñador la devuelve ya hecha.
  const accion = puedeCorregir ? 'corregir' : puedeDevolver ? 'corregida' : ''
  const modo = elegido === 'comentar' || !accion || (accion === 'corregida' && !a.listo) ? 'comentar' : accion
  const enviar = () => hacer(modo, { mensaje: t })
  // Los propios se editan siempre; una corrección pedida o devuelta solo se elimina mientras sea el último paso (la misma regla del servidor).
  const pasos = msgs.filter((m) => m.tipo !== 'comentario'), paso = pasos[pasos.length - 1]
  const tocar = async (metodo, m, cuerpo) => { await api(metodo, ruta('mensajes/' + m.id), cuerpo); if (onCambio) await onCambio() }
  const propios = rol ? {
    guardar: (m, x) => tocar('PATCH', m, { mensaje: x.texto }), eliminar: (m) => tocar('DELETE', m),
    eliminable: (m) => m.tipo === 'comentario' || (m === paso && a.estado === m.tipo),
    aviso: (m) => (m.tipo === 'correccion' ? 'También se retira la corrección: el diseñador ya no tendrá que atenderla.' : m.tipo === 'corregido' ? 'El recurso vuelve a quedar con la corrección pendiente.' : '')
  } : undefined
  const aviso = error && <p className="er-msg bad" role="alert"><span>{error}</span></p>
  return (
    <>
      <div className={'er-corr aud-franja ' + (estadoAud(a, esAuditor) || {}).clase}>
        <ChipAud a={a} esAuditor={esAuditor} />
        <span className="er-corr-res" title={ultimo ? ultimo.texto : undefined}>{ultimo ? <><b>{quien(ultimo)}:</b> {ultimo.texto}</> : esAuditor ? 'Revise el recurso completo y apruébelo, o pida el cambio que necesita.' : 'El auditor todavía no ha dejado comentarios.'}</span>
        <button type="button" className={'er-b er-b-s' + (puedeCorregir ? ' aud-pedir' : puedeDevolver ? ' ok' : '')} onClick={() => setAbierto(true)} aria-haspopup="dialog">{puedeDevolver ? 'Responder al auditor' : puedeCorregir ? 'Pedir corrección o comentar' : 'Comentarios'}{msgs.length > 0 && ' (' + msgs.length + ')'}</button>
        {puedeAprobar && <button type="button" className="er-b er-b-s ok" disabled={!!ocupado || !listo} title={listo ? undefined : 'Espere a que el recurso termine de abrirse'} onClick={() => hacer('aprobar', { huella: a.huella })}>{ico(CHECK)}{ocupado === 'aprobar' ? 'Aprobando…' : 'Aprobar recurso'}</button>}
        {esAuditor && !puedeAprobar && siguiente && <button type="button" className="er-b er-b-s ok" title={'Abre ' + (siguiente.codigo || siguiente.id)} onClick={() => onSiguiente(siguiente)}>Siguiente por revisar{ico(<path d="M9 6l6 6-6 6" />)}</button>}
      </div>
      {!abierto && error && aviso}
      {abierto && (
        <CajonLateral titulo={(recurso.codigo || recurso.id) + (esAuditor ? ' · Con el diseñador' : ' · Con el auditor')} chip={<ChipAud a={a} esAuditor={esAuditor} />} onCerrar={() => setAbierto(false)}>
          <div className="cnv">
            <Burbujas mensajes={msgs} propios={propios} vacio={<><b>Todavía no hay mensajes</b><p>{esAuditor ? 'Pida el cambio que necesita este recurso o deje un comentario.' : 'Aquí verá lo que el auditor escriba sobre este recurso.'}</p></>} />
            {rol && (
              <form className="cnv-red" onSubmit={(e) => { e.preventDefault(); if (t || modo === 'corregida') enviar() }}>
                {accion && (
                  <div className="cnv-modo" role="group" aria-label="Qué hace este mensaje">
                    <button type="button" className={esAuditor ? 'pide' : 'hecho'} aria-pressed={modo === accion} disabled={accion === 'corregida' && !a.listo} onClick={() => setElegido(accion)}>{esAuditor ? 'Pedir corrección' : 'Ya lo corregí'}</button>
                    <button type="button" aria-pressed={modo === 'comentar'} onClick={() => setElegido('comentar')}>Solo comentar</button>
                  </div>
                )}
                {accion && <p className="cnv-nota">{modo === 'corregir' ? 'El recurso vuelve al diseñador para que lo cambie y se lo devuelva.' : modo === 'corregida' ? 'El recurso vuelve al auditor para que lo revise otra vez.' : accion === 'corregida' && !a.listo ? 'Para devolverlo al auditor falta que quede aprobado y publicado: ' + a.motivo + '.' : 'Le llega el mensaje, sin cambiar el estado del recurso.'}</p>}
                <textarea rows={3} maxLength={4000} value={texto} onChange={(e) => setTexto(e.target.value)} aria-label="Mensaje" placeholder={modo === 'corregir' ? 'Diga qué está mal, en qué pantalla y cómo debería quedar' : modo === 'corregida' ? 'Cuente qué cambió (opcional)' : 'Escriba un comentario'} />
                {aviso}
                <button type="submit" className="btn" disabled={!!ocupado || (!t && modo !== 'corregida')}>{ocupado ? 'Enviando…' : modo === 'corregir' ? 'Enviar la corrección' : modo === 'corregida' ? 'Devolver al auditor' : 'Enviar comentario'}</button>
              </form>
            )}
          </div>
        </CajonLateral>
      )}
    </>
  )
}

// Franja en la tarjeta de cada unidad de «Matrices y H5P»: el diseñador la envía y ve en qué va. u: resumen de la unidad (o undefined si no tiene recursos H5P).
// chat: { cual, abrir } para abrir el chat de la unidad, o undefined si quien mira no participa.
export function FranjaUnidad({ u, auditores = [], puede, enviar, chat }) {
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
      {u.estado && chat && <BotonChat cual={chat.cual} total={u.chat} onClick={chat.abrir} />}
      {puedeEnviar && <button type="button" className="btn sm" aria-haspopup="dialog" onClick={() => enviar(u)}>{repetir ? 'Enviar de nuevo' : 'Enviar al auditor'}</button>}
    </div>
  )
}
