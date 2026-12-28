import { useCallback, useEffect, useRef, useState } from 'react'
import { useBorrador } from '../lib/borrador.js'
import { leer, useAlNotificar, useNotificaciones } from '../lib/notificaciones.js'
import { colorAv, iniciales } from './AsignacionDiseno.jsx'
import { CajonLateral } from './PanelCorreccion.jsx'
import './asignacion-diseno.css'
import './conversacion.css'

// Conversación entre auditor y diseñador: la usan el hilo de cada recurso (PanelAuditoria), el chat general de la unidad y el envío de la unidad.
const ico = (d, t = 16) => <svg width={t} height={t} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>
const ENVIAR = <path d="M21 3L10 14M21 3l-7 18-4-7-7-4z" />
const ENLACE = <><path d="M10 14a4 4 0 006 .5l3-3a4 4 0 00-6-6l-1 1" /><path d="M14 10a4 4 0 00-6-.5l-3 3a4 4 0 006 6l1-1" /></>
const CHAT = <path d="M4 5h16v11H9l-5 4z" />
const CHECK = <path d="M5 12.5l4.5 4.5L19 7" />
const ABRIR = <path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1h5" />
const NOMBRE = { auditor: 'Auditor', disenador: 'Diseñador' }

// «docs.google.com/…» → con https:// delante. '' si está vacío; null si no parece un enlace.
export function enlaceLimpio(v) {
  const t = String(v || '').trim()
  if (!t) return ''
  try { const u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(t) ? t : 'https://' + t); return ['http:', 'https:'].includes(u.protocol) && u.hostname.includes('.') && !/\s/.test(t) ? u.href : null } catch { return null }
}
const nombreEnlace = (u) => {
  try {
    const { hostname: h, pathname: p } = new URL(u)
    if (h === 'docs.google.com') return p.startsWith('/spreadsheets') ? 'Hoja de cálculo de Google' : p.startsWith('/presentation') ? 'Presentación de Google' : 'Documento de Google'
    return h === 'drive.google.com' ? 'Archivo de Drive' : h.replace(/^www\./, '')
  } catch { return 'Enlace' }
}
const Tarjeta = ({ url }) => <a className="cnv-enlace" href={url} target="_blank" rel="noopener noreferrer"><span aria-hidden="true">{ico(ENLACE, 18)}</span><span className="cnv-enlace-tx"><b>{nombreEnlace(url)}</b><small>{url.replace(/^https?:\/\//, '')}</small></span>{ico(ABRIR, 15)}</a>
const conEnlaces = (t) => String(t).split(/(https?:\/\/[^\s<>"]+)/).map((x, i) => (i % 2 ? <a key={i} href={x} target="_blank" rel="noopener noreferrer">{x}</a> : x))

const dia = (f) => {
  const d = new Date(f), hoy = new Date(), ayer = new Date(); ayer.setDate(hoy.getDate() - 1)
  return d.toDateString() === hoy.toDateString() ? 'Hoy' : d.toDateString() === ayer.toDateString() ? 'Ayer' : d.toLocaleDateString(undefined, { day: 'numeric', month: 'long' })
}
const hora = (f) => new Date(f).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

// mensajes: { id, rol, autor, texto, enlace?, tipo?, creado_en, envio?: 'enviando'|'error' }. lado: el papel de quien mira (sus mensajes van a la derecha).
export function Burbujas({ mensajes, lado, vacio, onReintentar }) {
  const caja = useRef(null)
  const ultimo = mensajes.length ? mensajes[mensajes.length - 1].id : ''
  useEffect(() => { if (caja.current) caja.current.scrollTop = caja.current.scrollHeight }, [ultimo])
  return (
    <div className="cnv-lista" ref={caja} role="log" aria-label="Mensajes" tabIndex={0}>
      {mensajes.length === 0 && <div className="cnv-vacio"><span aria-hidden="true">{ico(CHAT, 28)}</span>{vacio}</div>}
      {mensajes.map((m, i) => {
        const antes = mensajes[i - 1], mio = m.rol === lado
        const otroDia = !antes || dia(antes.creado_en) !== dia(m.creado_en)
        const sigue = !otroDia && antes.rol === m.rol && antes.autor === m.autor && !m.tipo?.startsWith('corr')
        const quien = m.autor || NOMBRE[m.rol]
        return (
          <div key={m.id} className="cnv-paso">
            {otroDia && <div className="cnv-dia"><span>{dia(m.creado_en)}</span></div>}
            <div className={'cnv-msj' + (mio ? ' mio' : '') + (sigue ? ' sigue' : '') + (m.envio ? ' ' + m.envio : '') + (m.tipo === 'correccion' ? ' pide' : m.tipo === 'corregido' ? ' hecho' : '')}>
              <span className="asd-av cnv-av" style={colorAv(quien)} aria-hidden="true">{iniciales(quien)}</span>
              <div className="cnv-globo">
                {!sigue && <small className="cnv-quien"><b>{quien}</b> · {NOMBRE[m.rol]}</small>}
                {m.tipo === 'correccion' && <span className="cnv-marca">Pidió una corrección</span>}
                {m.tipo === 'corregido' && <span className="cnv-marca">Lo marcó como corregido</span>}
                {m.texto && <p>{conEnlaces(m.texto)}</p>}
                {m.enlace && <Tarjeta url={m.enlace} />}
                <small className="cnv-hora">{m.envio === 'enviando' ? 'Enviando…' : m.envio === 'error' ? <>No se envió. <button type="button" onClick={() => onReintentar(m)}>Reintentar</button></> : <>{hora(m.creado_en)}{mio && <span className="cnv-ok" title="Enviado">{ico(CHECK, 13)}<span className="asd-sr">Enviado</span></span>}</>}</small>
              </div>
            </div>
          </div>
        )
      })}
    </div>
  )
}

// Campo del enlace opcional: cerrado hasta que se pide.
export function CampoEnlace({ valor, onCambiar, alEnviar }) {
  const [abierto, setAbierto] = useState(!!valor)
  const caja = useRef(null)
  const malo = enlaceLimpio(valor) === null
  if (!abierto && !valor) return <button type="button" className="cnv-poner" onClick={() => { setAbierto(true); setTimeout(() => caja.current && caja.current.focus(), 0) }}>{ico(ENLACE)}Agregar un enlace <small>(opcional)</small></button>
  return (
    <div className="cnv-campo">
      <div className={'cnv-campo-in' + (malo ? ' malo' : '')}>
        {ico(ENLACE)}
        <input ref={caja} type="url" inputMode="url" maxLength={2000} value={valor} aria-label="Enlace donde están las correcciones (opcional)" aria-invalid={malo} placeholder="Pegue el enlace de las correcciones" onChange={(e) => onCambiar(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && alEnviar) { e.preventDefault(); alEnviar() } }} />
        <button type="button" aria-label="Quitar el enlace" onClick={() => { onCambiar(''); setAbierto(false) }}>{ico(<path d="M6 6l12 12M18 6L6 18" />, 14)}</button>
      </div>
      {malo && <small role="alert">Ese enlace no parece completo. Debe verse como https://docs.google.com/…</small>}
    </div>
  )
}

// Botón «Chat de la unidad» con los mensajes que faltan por leer.
const esDelChat = (n, c) => n.tipo === 'chat' && n.para === c.rol && n.unidad === c.unidad && n.proyecto_id === c.proyecto && (!c.propietario || n.propietario_id === c.propietario)
export function BotonChat({ cual, total, onClick }) {
  const { lista } = useNotificaciones()
  const nuevos = lista.filter((n) => !n.leida && esDelChat(n, cual)).reduce((s, n) => s + n.veces, 0)
  return <button type="button" className={'cnv-boton' + (nuevos ? ' nuevos' : '')} aria-haspopup="dialog" onClick={onClick}>{ico(CHAT, 17)}Chat de la unidad{nuevos > 0 ? <span className="cnv-nuevos">{nuevos} {nuevos === 1 ? 'nuevo' : 'nuevos'}</span> : total > 0 && <span className="cnv-total">{total}</span>}</button>
}

// Chat general de una unidad. cual: { rol, proyecto, propietario, unidad }. pedir(metodo, cuerpo): la ruta del chat según quien lo abre.
export function ChatUnidad({ cual, pedir, onCerrar }) {
  const clave = 'chat:' + (cual.propietario || '') + ':' + cual.proyecto + ':' + cual.unidad + ':' + cual.rol
  const [texto, setTexto, limpiarTexto] = useBorrador(clave, '')
  const [enlace, setEnlace, limpiarEnlace] = useBorrador(clave + ':enlace', '')
  const [mensajes, setMensajes] = useState(null)
  const [saliendo, setSaliendo] = useState([]) // enviados que el servidor aún no confirma
  const [error, setError] = useState('')
  const { lista } = useNotificaciones()
  const pide = useRef(pedir); pide.current = pedir
  const cargar = useCallback(async () => { try { setMensajes((await pide.current('GET')).mensajes); setError('') } catch (e) { setError(e.message || 'No se pudo cargar el chat.') } }, [])
  useEffect(() => { cargar() }, [cargar])
  // Con el chat a la vista, sus notificaciones quedan leídas y no salta el aviso.
  useAlNotificar((n, e) => { if (esDelChat(n, cual)) { e.preventDefault(); cargar() } })
  const porLeer = lista.filter((n) => !n.leida && esDelChat(n, cual)).map((n) => n.id).join()
  useEffect(() => { if (porLeer) leer(porLeer.split(',')) }, [porLeer])

  const mandar = async (m) => {
    setSaliendo((l) => [...l.filter((x) => x.id !== m.id), { ...m, envio: 'enviando' }])
    try {
      const r = await pide.current('POST', { texto: m.texto, ...(m.enlace ? { enlace: m.enlace } : {}) })
      setMensajes((l) => [...(l || []).filter((x) => x.id !== r.mensaje.id), r.mensaje]); setSaliendo((l) => l.filter((x) => x.id !== m.id)); setError('')
    } catch (e) { setSaliendo((l) => l.map((x) => (x.id === m.id ? { ...x, envio: 'error' } : x))); setError(e.message || 'No se pudo enviar el mensaje.') }
  }
  const url = enlaceLimpio(enlace), t = texto.trim()
  const puede = url !== null && !!(t || url)
  const enviar = () => { if (!puede) return; limpiarTexto(); limpiarEnlace(); mandar({ id: 'local-' + Date.now(), rol: cual.rol, autor: 'Usted', texto: t, enlace: url || null, creado_en: new Date().toISOString() }) }
  return (
    <CajonLateral titulo={'Chat de la Unidad ' + cual.unidad} chip={<small className="cnv-sub">Para lo general de la unidad. Lo de un recurso se escribe en ese recurso.</small>} onCerrar={onCerrar}>
      <div className="cnv">
        {mensajes === null && !error ? <p className="cnv-carga" role="status">Cargando…</p> : <Burbujas mensajes={[...(mensajes || []), ...saliendo]} lado={cual.rol} onReintentar={mandar} vacio={<><b>Empiece la conversación</b><p>{cual.rol === 'auditor' ? 'Escríbale al diseñador lo que aplica a toda la unidad. Si tiene las correcciones en un documento, puede dejar el enlace.' : 'Escríbale al auditor lo que deba saber de toda la unidad. También puede dejar un enlace.'}</p></>} />}
        <form className="cnv-red" onSubmit={(e) => { e.preventDefault(); enviar() }}>
          {error && <p className="er-msg bad" role="alert"><span>{error}</span></p>}
          <CampoEnlace key={enlace ? 'con' : 'sin'} valor={enlace} onCambiar={setEnlace} alEnviar={enviar} />
          <div className="cnv-escribe">
            <textarea rows={2} maxLength={4000} value={texto} aria-label="Mensaje" placeholder="Escriba un mensaje" onChange={(e) => setTexto(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); enviar() } }} />
            <button type="submit" className="cnv-enviar" disabled={!puede} aria-label="Enviar mensaje" title="Enviar">{ico(ENVIAR, 19)}</button>
          </div>
        </form>
      </div>
    </CajonLateral>
  )
}

// Enviar una unidad al auditor: a quién va, nota y enlace opcionales, y la confirmación de que salió. enviar(nota) debe fallar si no se pudo.
export function EnviarUnidad({ u, auditores, enviar, onCerrar }) {
  const [texto, setTexto] = useState('')
  const [enlace, setEnlace] = useState('')
  const [paso, setPaso] = useState('') // '' | 'enviando' | 'listo'
  const [error, setError] = useState('')
  const url = enlaceLimpio(enlace)
  const mandar = async () => {
    if (url === null) return
    setPaso('enviando'); setError('')
    try { await enviar({ ...(texto.trim() ? { texto: texto.trim() } : {}), ...(url ? { enlace: url } : {}) }); setPaso('listo') } catch (e) { setError(e.message || 'No se pudo enviar la unidad.'); setPaso('') }
  }
  const cerrar = () => { if (paso !== 'enviando') onCerrar() }
  if (paso === 'listo') {
    return (
      <CajonLateral titulo="Unidad enviada" onCerrar={onCerrar}>
        <div className="env-listo" role="status">
          <span className="env-sello" aria-hidden="true"><svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">{CHECK}</svg></span>
          <h3>La Unidad {u.unidad} ya está con el auditor</h3>
          <p>{auditores.length ? 'Ya le llegó el aviso a ' + auditores.join(', ').replace(/, ([^,]*)$/, ' y $1') + '. Usted recibirá una notificación cuando le pidan un cambio o la aprueben.' : 'El curso todavía no tiene auditor: queda en espera hasta que la coordinación asigne uno.'}</p>
          <button type="button" className="btn" onClick={onCerrar}>Entendido</button>
        </div>
      </CajonLateral>
    )
  }
  return (
    <CajonLateral titulo={'Enviar la Unidad ' + u.unidad + ' al auditor'} onCerrar={cerrar}>
      <div className="env">
        <div className="env-resumen">
          <span className="env-n" aria-hidden="true">{u.unidad}</span>
          <div><b>{u.total} {u.total === 1 ? 'recurso listo' : 'recursos listos'}</b><span>El auditor los aprueba uno por uno o le pide cambios.</span></div>
        </div>
        <div>
          <h3>Quién la revisa</h3>
          {auditores.length ? <ul className="env-quien">{auditores.map((a) => <li key={a}><span className="asd-av" style={colorAv(a)} aria-hidden="true">{iniciales(a)}</span>{a}</li>)}</ul> : <p className="env-aviso">El curso todavía no tiene auditor. Puede enviarla: quedará en espera hasta que la coordinación asigne uno.</p>}
        </div>
        <div>
          <h3>Mensaje para el auditor <small>(opcional)</small></h3>
          <textarea rows={4} maxLength={4000} value={texto} aria-label="Mensaje para el auditor (opcional)" placeholder="Algo que deba tener en cuenta" onChange={(e) => setTexto(e.target.value)} />
          <CampoEnlace valor={enlace} onCambiar={setEnlace} />
        </div>
        {error && <p className="er-msg bad" role="alert"><span>{error}</span></p>}
        <div className="env-bt">
          <button type="button" className={'btn env-enviar' + (paso ? ' yendo' : '')} disabled={!!paso || url === null} onClick={mandar}>{ico(ENVIAR, 18)}{paso ? 'Enviando…' : 'Enviar al auditor'}</button>
          <button type="button" className="btn sec" disabled={!!paso} onClick={cerrar}>Cancelar</button>
        </div>
      </div>
    </CajonLateral>
  )
}
