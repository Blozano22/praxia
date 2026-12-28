import { useCallback, useEffect, useRef, useState } from 'react'
import { useBorrador } from '../lib/borrador.js'
import { esMio, leer, listaTemas, useAlCambiarMensajes, useAlNotificar, useNotificaciones } from '../lib/notificaciones.js'
import { PARTES } from '../lib/partes-auditoria.js'
import { colorAv, iniciales } from './AsignacionDiseno.jsx'
import { CajonLateral } from './PanelCorreccion.jsx'
import './asignacion-diseno.css'
import './conversacion.css'

// Conversación entre un auditor y el diseñador: la usan el hilo de cada recurso (PanelAuditoria), el chat general de la unidad y el envío de temas.
// nivel: con cuál auditor es (1 = pedagógico, 2 = de calidad). Son conversaciones separadas.
const ico = (d, t = 16) => <svg width={t} height={t} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>
export const ENVIAR = <path d="M21 3L10 14M21 3l-7 18-4-7-7-4z" />
const ENLACE = <><path d="M10 14a4 4 0 006 .5l3-3a4 4 0 00-6-6l-1 1" /><path d="M14 10a4 4 0 00-6-.5l-3 3a4 4 0 006 6l1-1" /></>
const CHAT = <path d="M4 5h16v11H9l-5 4z" />
const CHECK = <path d="M5 12.5l4.5 4.5L19 7" />
const ABRIR = <path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1h5" />
const LAPIZ = <><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z" /></>
const CANECA = <path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 002 2h6a2 2 0 002-2l1-12M9 7V4h6v3" />
// En la conversación del auditor de calidad, lo que trae temas es la nota con que el auditor pedagógico se los envió.
const cargo = (m) => ({ disenador: 'Diseñador', docente: 'Docente' }[m.rol] || (m.nivel === 2 && !m.temas ? 'Auditor de calidad' : 'Auditor pedagógico'))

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

// Editar o confirmar la eliminación de un mensaje propio, dentro de su globo. guardar y eliminar fallan si el servidor no lo acepta.
function EdicionMensaje({ m, modo, conEnlace, avisoAlEliminar, guardar, eliminar, onFin }) {
  const [texto, setTexto] = useState(m.texto || '')
  const [enlace, setEnlace] = useState(m.enlace || '')
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState('')
  const foco = useRef(null)
  useEffect(() => { const el = foco.current; if (!el) return; el.focus(); if (el.setSelectionRange) el.setSelectionRange(el.value.length, el.value.length); el.closest('.cnv-globo').scrollIntoView({ block: 'nearest' }) }, [])
  const t = texto.trim(), url = conEnlace ? enlaceLimpio(enlace) : ''
  const puede = url !== null && !!(t || url) && (t !== (m.texto || '') || (url || '') !== (m.enlace || ''))
  const hacer = async (f) => { setOcupado(true); setError(''); try { await f(); onFin() } catch (e) { setError(e.message || 'No se pudo guardar.'); setOcupado(false) } }
  const enviar = () => { if (puede && !ocupado) hacer(() => guardar(m, { texto: t, enlace: url || '' })) }
  const tecla = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); e.nativeEvent.stopImmediatePropagation(); if (!ocupado) onFin() } }
  const pie = error && <small className="cnv-ed-error" role="alert">{error}</small>
  if (modo === 'eliminar') {
    return (
      <div className="cnv-ed" role="group" aria-label="Eliminar el mensaje" onKeyDown={tecla}>
        <p className="cnv-ed-preg"><b>¿Eliminar este mensaje?</b> {avisoAlEliminar || 'Desaparece también para la otra persona.'}</p>
        {pie}
        <div className="cnv-ed-bt"><button type="button" ref={foco} disabled={ocupado} onClick={onFin}>Cancelar</button><button type="button" className="borrar" disabled={ocupado} onClick={() => hacer(() => eliminar(m))}>{ocupado ? 'Eliminando…' : 'Eliminar'}</button></div>
      </div>
    )
  }
  return (
    <div className="cnv-ed" role="group" aria-label="Editar el mensaje" onKeyDown={tecla}>
      <textarea ref={foco} rows={2} maxLength={4000} value={texto} disabled={ocupado} aria-label="Texto del mensaje" onChange={(e) => setTexto(e.target.value)} />
      {conEnlace && <CampoEnlace valor={enlace} onCambiar={setEnlace} alEnviar={enviar} />}
      {pie}
      <div className="cnv-ed-bt"><button type="button" disabled={ocupado} onClick={onFin}>Cancelar</button><button type="button" className="guardar" disabled={ocupado || !puede} onClick={enviar}>{ocupado ? 'Guardando…' : 'Guardar'}</button></div>
    </div>
  )
}

// mensajes: { id, rol, autor, autor_id, texto, enlace?, tipo?, creado_en, editado_en?, envio?: 'enviando'|'error' }. Los de quien mira van a la derecha.
// propios: { guardar(m, { texto, enlace }), eliminar(m), eliminable?(m), aviso?(m), conEnlace? } si puede editar y eliminar los suyos.
// derecha(m): para quien solo mira (Seguimiento), cuáles van a la derecha.
export function Burbujas({ mensajes, propios, vacio, onReintentar, derecha }) {
  const [tocando, setTocando] = useState(null) // { id, modo: 'editar'|'eliminar' }
  const caja = useRef(null)
  const ultimo = mensajes.length ? mensajes[mensajes.length - 1].id : ''
  useEffect(() => { if (caja.current) caja.current.scrollTop = caja.current.scrollHeight }, [ultimo])
  return (
    <div className="cnv-lista" ref={caja} role="log" aria-label="Mensajes" tabIndex={0}>
      {mensajes.length === 0 && <div className="cnv-vacio"><span aria-hidden="true">{ico(CHAT, 28)}</span>{vacio}</div>}
      {mensajes.map((m, i) => {
        const antes = mensajes[i - 1], mio = derecha ? derecha(m) : esMio(m), abierto = tocando && tocando.id === m.id
        const otroDia = !antes || dia(antes.creado_en) !== dia(m.creado_en)
        const sigue = !otroDia && antes.rol === m.rol && antes.autor === m.autor && !m.tipo?.startsWith('corr') && !m.temas
        const quien = m.autor || cargo(m)
        return (
          <div key={m.id} className="cnv-paso">
            {otroDia && <div className="cnv-dia"><span>{dia(m.creado_en)}</span></div>}
            <div className={'cnv-msj' + (mio ? ' mio' : '') + (sigue ? ' sigue' : '') + (m.envio ? ' ' + m.envio : '') + (m.tipo === 'correccion' ? ' pide' : m.tipo === 'corregido' ? ' hecho' : '') + (abierto ? ' tocando' : '')}>
              <span className="asd-av cnv-av" style={colorAv(quien)} aria-hidden="true">{iniciales(quien)}</span>
              <div className="cnv-globo">
                {!sigue && <small className="cnv-quien"><b>{quien}</b> · {cargo(m)}</small>}
                {m.temas && m.temas.length > 0 && <span className="cnv-marca envio">Al enviar {listaTemas(m.temas)}</span>}
                {m.tipo === 'correccion' && <span className="cnv-marca">{m.parte ? 'Pidió corregir ' + PARTES[m.parte].con : 'Pidió una corrección'}</span>}
                {m.tipo === 'corregido' && <span className="cnv-marca">Lo marcó como corregido</span>}
                {!(abierto && tocando.modo === 'editar') && <>{m.texto && <p>{conEnlaces(m.texto)}</p>}{m.enlace && <Tarjeta url={m.enlace} />}</>}
                {abierto && <EdicionMensaje key={tocando.modo} m={m} modo={tocando.modo} conEnlace={propios.conEnlace} avisoAlEliminar={propios.aviso && propios.aviso(m)} guardar={propios.guardar} eliminar={propios.eliminar} onFin={() => setTocando(null)} />}
                {!abierto && <small className="cnv-hora">{mio && propios && !m.envio && (
                  <span className="cnv-acc">
                    <button type="button" aria-label="Editar el mensaje" title="Editar" onClick={() => setTocando({ id: m.id, modo: 'editar' })}>{ico(LAPIZ, 14)}</button>
                    {(!propios.eliminable || propios.eliminable(m)) && <button type="button" className="borrar" aria-label="Eliminar el mensaje" title="Eliminar" onClick={() => setTocando({ id: m.id, modo: 'eliminar' })}>{ico(CANECA, 14)}</button>}
                  </span>
                )}{m.envio === 'enviando' ? 'Enviando…' : m.envio === 'error' ? <>No se envió. <button type="button" onClick={() => onReintentar(m)}>Reintentar</button></> : <>{m.editado_en && 'Editado · '}{hora(m.creado_en)}{mio && !derecha && <span className="cnv-ok" title="Enviado">{ico(CHECK, 13)}<span className="asd-sr">Enviado</span></span>}</>}</small>}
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

// Botón «Chat de la unidad» con los mensajes que faltan por leer. Sin `cual.nivel` (el diseñador) cuenta los de los dos auditores y abre el que tenga algo nuevo.
const esDelChat = (n, c) => n.tipo === 'chat' && n.para === c.rol && (!c.nivel || (n.nivel || 1) === c.nivel) && n.unidad === c.unidad && n.proyecto_id === c.proyecto && (!c.propietario || n.propietario_id === c.propietario)
const cuantosNuevos = (lista, c) => lista.filter((n) => !n.leida && esDelChat(n, c)).reduce((s, n) => s + n.veces, 0)
export function BotonChat({ cual, total, onClick }) {
  const { lista } = useNotificaciones()
  const nuevos = cuantosNuevos(lista, cual), ultimo = lista.find((n) => !n.leida && esDelChat(n, cual))
  return <button type="button" className={'cnv-boton' + (nuevos ? ' nuevos' : '')} aria-haspopup="dialog" onClick={() => onClick(ultimo ? ultimo.nivel || 1 : 0)}>{ico(CHAT, 17)}Chat de la unidad{nuevos > 0 ? <span className="cnv-nuevos">{nuevos} {nuevos === 1 ? 'nuevo' : 'nuevos'}</span> : total > 0 && <span className="cnv-total">{total}</span>}</button>
}
// «chat=2» o «chat=2.2» (el del auditor de calidad) en la dirección: se llega desde una notificación. → { unidad, nivel } o null.
export const chatDeHash = (v) => { const [u, n] = String(v || '').split('.').map(Number); return u >= 0 && v ? { unidad: u, nivel: n === 2 ? 2 : 1 } : null }

// Chat general de una unidad. cual: { rol, nivel, proyecto, propietario, unidad }. pedir(metodo, cuerpo, idMensaje?): la ruta del chat según quien lo abre.
// niveles y onNivel: el diseñador pasa de un auditor al otro (montar con key por nivel).
export function ChatUnidad({ cual, niveles = [], onNivel, pedir, onCerrar }) {
  const clave = 'chat:' + (cual.propietario || '') + ':' + cual.proyecto + ':' + cual.unidad + ':' + cual.rol + (cual.nivel === 2 ? ':2' : '')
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
  useAlCambiarMensajes(cargar)
  const porLeer = lista.filter((n) => !n.leida && esDelChat(n, cual)).map((n) => n.id).join()
  useEffect(() => { if (porLeer) leer(porLeer.split(',')) }, [porLeer])

  const mandar = async (m) => {
    setSaliendo((l) => [...l.filter((x) => x.id !== m.id), { ...m, envio: 'enviando' }])
    try {
      const r = await pide.current('POST', { texto: m.texto, ...(m.enlace ? { enlace: m.enlace } : {}) })
      setMensajes((l) => [...(l || []).filter((x) => x.id !== r.mensaje.id), r.mensaje]); setSaliendo((l) => l.filter((x) => x.id !== m.id)); setError('')
    } catch (e) { setSaliendo((l) => l.map((x) => (x.id === m.id ? { ...x, envio: 'error' } : x))); setError(e.message || 'No se pudo enviar el mensaje.') }
  }
  const propios = { conEnlace: true,
    guardar: async (m, { texto: tx, enlace: en }) => { await pide.current('PATCH', { texto: tx, ...(en ? { enlace: en } : {}) }, m.id); await cargar() },
    eliminar: async (m) => { await pide.current('DELETE', undefined, m.id); await cargar() } }
  const url = enlaceLimpio(enlace), t = texto.trim()
  const puede = url !== null && !!(t || url)
  const enviar = () => { if (!puede) return; limpiarTexto(); limpiarEnlace(); mandar({ id: 'local-' + Date.now(), rol: cual.rol, nivel: cual.nivel, autor: 'Usted', texto: t, enlace: url || null, creado_en: new Date().toISOString() }) }
  return (
    <CajonLateral titulo={'Chat de la Unidad ' + cual.unidad} chip={<small className="cnv-sub">Para lo general de la unidad. Lo de un recurso se escribe en ese recurso.</small>} onCerrar={onCerrar}>
      <div className="cnv">
        {niveles.length > 1 && <div className="cnv-hilos" role="group" aria-label="Con quién">{niveles.map((n) => { const k = n === cual.nivel ? 0 : cuantosNuevos(lista, { ...cual, nivel: n }); return <button key={n} type="button" aria-pressed={n === cual.nivel} onClick={() => onNivel(n)}>{n === 2 ? 'Auditor de calidad' : 'Auditor pedagógico'}{k > 0 && <span className="cnv-nuevos">{k}</span>}</button> })}</div>}
        {mensajes === null && !error ? <p className="cnv-carga" role="status">Cargando…</p> : <Burbujas mensajes={[...(mensajes || []), ...saliendo]} propios={propios} onReintentar={mandar} vacio={<><b>Empiece la conversación</b><p>{cual.rol === 'auditor' ? 'Escríbale al diseñador lo que aplica a toda la unidad. Si tiene las correcciones en un documento, puede dejar el enlace.' : 'Escríbale al ' + (cual.nivel === 2 ? 'auditor de calidad' : 'auditor pedagógico') + ' lo que deba saber de toda la unidad. También puede dejar un enlace.'}</p></>} />}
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

// Enviar temas de una unidad: cuáles, a quién van, nota y enlace opcionales, y la confirmación de que salieron. enviar({ temas, texto?, enlace? }) debe fallar si no se pudo.
// envio: { unidad, tema (el que se pulsó), nivel (a quién van), opciones: temas que se pueden enviar juntos }. desde: 'disenador' o 'auditor' (el pedagógico, al de calidad).
export function EnviarTemas({ envio, desde = 'disenador', revisores, enviar, onCerrar }) {
  const { unidad, tema, nivel, opciones } = envio
  const [temas, setTemas] = useState([tema])
  const [texto, setTexto] = useState('')
  const [enlace, setEnlace] = useState('')
  const [paso, setPaso] = useState('') // '' | 'enviando' | 'listo'
  const [error, setError] = useState('')
  const url = enlaceLimpio(enlace), a = nivel === 2 ? 'auditor de calidad' : 'auditor pedagógico'
  const van = opciones.filter((t) => temas.includes(t.tema)), total = van.reduce((s, t) => s + t.total, 0)
  const nombres = revisores.join(', ').replace(/, ([^,]*)$/, ' y $1')
  const mandar = async () => {
    if (url === null || !van.length) return
    setPaso('enviando'); setError('')
    try { await enviar({ temas: van.map((t) => t.tema), ...(texto.trim() ? { texto: texto.trim() } : {}), ...(url ? { enlace: url } : {}) }); setPaso('listo') } catch (e) { setError(e.message || 'No se pudo enviar.'); setPaso('') }
  }
  const cerrar = () => { if (paso !== 'enviando') onCerrar() }
  if (paso === 'listo') {
    const uno = van.length === 1
    return (
      <CajonLateral titulo={uno ? 'Tema enviado' : 'Temas enviados'} onCerrar={onCerrar}>
        <div className="env-listo" role="status">
          <span className="env-sello" aria-hidden="true"><svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">{CHECK}</svg></span>
          <h3>{listaTemas(van.map((t) => t.tema)).replace(/^e/, 'E').replace(/^l/, 'L')} de la Unidad {unidad} ya {uno ? 'está' : 'están'} con el {a}</h3>
          <p>{revisores.length ? 'Ya le llegó el aviso a ' + nombres + '. ' + (desde === 'auditor' ? 'Usted puede seguir viendo cómo va.' : 'Usted recibirá una notificación cuando le pidan un cambio.') : nivel === 2 ? 'Todavía no hay nadie con el rol «Auditor de calidad»: queda en espera hasta que administración lo asigne.' : 'El curso todavía no tiene auditor: queda en espera hasta que la coordinación asigne uno.'}</p>
          <button type="button" className="btn" onClick={onCerrar}>Entendido</button>
        </div>
      </CajonLateral>
    )
  }
  const alternar = (n) => setTemas((l) => (l.includes(n) ? l.filter((x) => x !== n) : [...l, n]))
  return (
    <CajonLateral titulo={'Enviar al ' + a} onCerrar={cerrar}>
      <div className="env">
        <div>
          <h3>{opciones.length > 1 ? 'Qué temas envía' : 'Qué envía'} <small>· Unidad {unidad}</small></h3>
          <ul className="env-temas">
            {opciones.map((t) => (
              <li key={t.tema}>
                <label className={temas.includes(t.tema) ? 'on' : ''}>
                  {opciones.length > 1 && <input type="checkbox" checked={temas.includes(t.tema)} disabled={!!paso} onChange={() => alternar(t.tema)} />}
                  <span className="env-n" aria-hidden="true">{t.tema}</span>
                  <span className="env-tema-tx"><b>Tema {t.tema}</b><span>{t.total} {t.total === 1 ? 'recurso' : 'recursos'}{t.presentacion && ', con la presentación de la unidad'}</span></span>
                </label>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <h3>Quién lo revisa</h3>
          {revisores.length ? <ul className="env-quien">{revisores.map((r) => <li key={r}><span className="asd-av" style={colorAv(r)} aria-hidden="true">{iniciales(r)}</span>{r}</li>)}</ul> : <p className="env-aviso">{nivel === 2 ? 'Todavía no hay nadie con el rol «Auditor de calidad». Puede enviarlo: quedará en espera hasta que administración lo asigne en «Usuarios».' : 'El curso todavía no tiene auditor. Puede enviarlo: quedará en espera hasta que la coordinación asigne uno.'}</p>}
        </div>
        <div>
          <h3>Mensaje para el {a} <small>(opcional)</small></h3>
          <textarea rows={4} maxLength={4000} value={texto} aria-label={'Mensaje para el ' + a + ' (opcional)'} placeholder="Algo que deba tener en cuenta" onChange={(e) => setTexto(e.target.value)} />
          <CampoEnlace valor={enlace} onCambiar={setEnlace} />
          {desde === 'auditor' && <p className="cnv-nota env-nota">El mensaje queda en el chat del auditor de calidad con el diseñador: los dos lo leen.</p>}
        </div>
        {error && <p className="er-msg bad" role="alert"><span>{error}</span></p>}
        <div className="env-bt">
          <button type="button" className={'btn env-enviar' + (paso ? ' yendo' : '')} disabled={!!paso || url === null || !van.length} onClick={mandar}>{ico(ENVIAR, 18)}{paso ? 'Enviando…' : van.length > 1 ? 'Enviar ' + van.length + ' temas (' + total + ' recursos)' : 'Enviar al ' + a}</button>
          <button type="button" className="btn sec" disabled={!!paso} onClick={cerrar}>Cancelar</button>
        </div>
      </div>
    </CajonLateral>
  )
}
