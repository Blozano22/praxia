import { useCallback, useEffect, useRef, useState } from 'react'
import { api, conPropietario } from '../lib/api.js'
import { useConfirmar } from './Confirmar.jsx'
import { cambioDe } from './CategoriasPlantillas.jsx'
import VistaPlantilla from './VistaPlantilla.jsx'
import './taller-plantillas.css'

// «Taller de plantillas»: se parte de una plantilla subida, se le pide cambios a Claude en un chat y se ve el resultado al lado.
// Los borradores se guardan en una tabla propia (plantilla_borradores): las plantillas que ya usan los recursos no se tocan.
const RUTA = '/taller-plantillas'
const msg = (e) => (e && e.message) || 'No se pudo completar la acción.'

function Lista({ datos, onAbrir, onCrear, onEliminar, error, ocupado }) {
  const [nombre, setNombre] = useState('')
  const [base, setBase] = useState('')
  return (
    <div className="tp-lista">
      <h1>Taller de plantillas</h1>
      <p className="tp-nota">Parta de una plantilla subida y pídale cambios a Claude. Lo que haga aquí queda en borradores: no cambia las plantillas que ya usan los recursos.</p>
      {!datos.claude && <p className="tp-error" role="alert">Claude no está activo en este servidor: avise a la administración de la plataforma.</p>}
      <form className="tp-nuevo" onSubmit={(e) => { e.preventDefault(); onCrear(nombre, base) }}>
        <input value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Nombre del borrador" maxLength={80} aria-label="Nombre del borrador" />
        <select value={base} onChange={(e) => setBase(e.target.value)} aria-label="Plantilla de partida">
          <option value="">Plantilla de partida…</option>
          {datos.base.map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
        <button type="submit" className="tp-b pri" disabled={!nombre.trim() || !base || ocupado}>Crear borrador</button>
      </form>
      {error && <p className="tp-error" role="alert">{error}</p>}
      <h2>Mis borradores</h2>
      {datos.borradores.length === 0 ? <p className="tp-nota">Todavía no tiene borradores.</p> : (
        <ul className="tp-bor">
          {datos.borradores.map((b) => (
            <li key={b.id}>
              <button type="button" className="tp-bor-ab" onClick={() => onAbrir(b.id)}><b>{b.nombre}</b><small>desde {b.base || '—'} · {b.mensajes} mensajes · {new Date(b.actualizadoEn).toLocaleString('es-CO')}</small></button>
              <button type="button" className="tp-b" onClick={() => onEliminar(b)} aria-label={'Eliminar ' + b.nombre}>Eliminar</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

// Peticiones frecuentes: rellenan el cuadro (no se envían solas) para que la persona las ajuste.
const ATAJOS = [
  ['Restaurar texto editable', 'Hay textos que ya no se pueden editar con clic: el editor dice «Ese texto no viene de un campo que se pueda editar». Corrige la plantilla: cada campo del contenido debe dibujarse ENTERO en un solo elemento, sin partirlo en frases ni párrafos sueltos, sin mezclar dos campos y sin frases «destacadas» sacadas del texto. Revisa cada diapositiva (definición, ideas, ejemplo, referente) y deja el mismo diseño de tarjetas.'],
  ['Menos texto con tarjetas', 'Reduce el texto visible: en cada apartado muestra solo el título y una frase corta, y deja el resto del texto detrás de una tarjeta que se abre con clic. Ningún texto se borra ni se parte: cada campo sigue completo en su propio elemento y editable.']
]


// Tras reemplazar la plantilla: el recurso del que salió el borrador guarda el contenido que quedó en el taller (ediciones incluidas). NO se manda a regenerar:
// la vista del recurso se arma en el momento con la plantilla vigente + su contenido guardado, así que ya se ve con el diseño nuevo. Regenerar (n8n) volvía a
// escribir el contenido con la IA y se perdían las imágenes generadas y los ajustes. Usa las rutas del curso (permisos y bloqueos incluidos).
// Un fallo aquí no deshace el reemplazo de la plantilla: se avisa qué falta.
// propietario: dueño del curso cuando lo trabaja el diseñador asignado (fase 3). Sin él, el servidor buscaría el recurso entre los cursos de quien aprueba y
// respondería que no tiene contenido. Viene del borrador; en borradores anteriores a este dato, de lo que recordó este navegador al abrir el taller (respaldo).
async function actualizarRecurso(rec, respaldo = null) {
  const cod = rec.codigo || rec.id
  const base = conPropietario('/proyectos/' + encodeURIComponent(rec.proyecto) + '/pipeline/recursos/' + encodeURIComponent(rec.id) + '/contenido', rec.propietario || respaldo)
  let guardado = ''
  try {
    if (rec.contenido) {
      // Se guarda con la versión que tenía el recurso al abrir el taller: si alguien lo editó o se regeneró después, el servidor rechaza (409) y no se pisa nada.
      // Sin esa versión (borrador anterior a este control) tampoco se escribe: no se puede saber si el recurso cambió.
      if (!rec.version) guardado = ' No se guardó el contenido editado del taller porque este borrador no recuerda la versión del recurso; edítelo desde el recurso si lo necesita.'
      else {
        try {
          await api('PUT', base, { contenido: rec.contenido, parte: rec.parte, actualizadoEn: rec.version.actualizadoEn, editadoEn: rec.version.editadoEn || '' })
          guardado = ' Se guardó el contenido editado.'
        } catch (er) {
          if (er && er.estado === 409 && er.datos && er.datos.version) guardado = ' No se sobrescribió el contenido del recurso: cambió desde que abrió el taller (alguien lo editó o se regeneró). Se conservó la versión actual.'
          else throw er
        }
      }
    }
  } catch (er) { return 'La plantilla se reemplazó, pero no se pudo guardar el contenido en el recurso ' + cod + ': ' + msg(er) + ' Edítelo desde el recurso cuando se resuelva.' }
  return 'Plantilla reemplazada.' + guardado + ' El recurso ' + cod + ' ya se ve con la plantilla nueva, con su contenido e imágenes. Si ya estaba publicado, vuelva a publicarlo para que el enlace muestre el diseño nuevo.'
}

function Chat({ id, onVolver, etiqueta = 'Volver', irCurso = null, propietario = null }) {
  const [b, setB] = useState(null)
  const [texto, setTexto] = useState('')
  const [espera, setEspera] = useState(false)
  const [pendiente, setPendiente] = useState('') // lo que se acaba de mandar y Claude aún no contestó
  const [error, setError] = useState('')
  const [aviso, setAviso] = useState('') // resultado de actualizar el recurso al aprobar
  const caja = useRef(null)
  const [confirmar, dialogo] = useConfirmar()
  const [aplicando, setAplicando] = useState(false)
  const [viendo, setViendo] = useState(false) // la plantilla tal como está ahora (la cambió otra persona)
  const cerrarVista = useCallback(() => setViendo(false), [])
  useEffect(() => { api('GET', RUTA + '/' + id).then(setB).catch((e) => setError(msg(e))) }, [id])
  useEffect(() => { if (caja.current) caja.current.scrollTop = caja.current.scrollHeight }, [b, espera]) // solo la caja del chat: scrollIntoView movía toda la página
  const mandar = async (t) => {
    if (!t || espera) return
    setEspera(true); setError(''); setPendiente(t); setTexto('')
    try { const r = await api('POST', RUTA + '/' + id + '/mensaje', { texto: t }); setB(r.borrador) } catch (er) { setError(msg(er)); setTexto(t) }
    setEspera(false); setPendiente('')
  }
  const enviar = (e) => { e.preventDefault(); mandar(texto.trim()) }
  const aprobar = async () => {
    const deRecurso = Boolean(b.recurso)
    if (!(await confirmar({ titulo: '¿Aprobar esta versión?', texto: 'La plantilla «' + b.base + '» se reemplazará por esta. La actual no se borra: queda en «Versiones anteriores», en la plantilla. Los recursos que la usan se verán con el diseño nuevo, con su mismo contenido.' + (deRecurso ? '\nEl recurso ' + b.recurso + ', del que salió este borrador, guardará lo que se ajustó aquí (sus imágenes se conservan; no se regenera con la IA).' : ''), textoConfirmar: 'Aprobar y reemplazar' }))) return
    setError(''); setAviso(''); setAplicando(true)
    const aplicar = (cuerpo) => api('POST', RUTA + '/' + id + '/aplicar', cuerpo)
    try {
      let r
      try { r = await aplicar({}) } catch (er) {
        if (!(er.estado === 409 && er.datos && er.datos.conflicto)) throw er
        const si = await confirmar({ titulo: 'Alguien cambió la plantilla', texto: cambioDe(er.datos) + ' después de que usted empezó este borrador.\nSi la reemplaza, ese cambio queda en «Versiones anteriores».', tono: 'aviso', textoConfirmar: 'Ver la nueva', textoSecundario: 'Reemplazar de todos modos', textoCancelar: 'Cerrar' })
        if (si !== 'otro') { if (si) setViendo(true); setAplicando(false); return }
        r = await aplicar({ forzar: true })
      }
      setB((x) => ({ ...x, aprobadaEn: new Date().toISOString(), aplicadaEn: new Date().toISOString() }))
      const revisar = r && r.porRevisar ? 'La plantilla estaba aprobada: quedó por revisar de nuevo.' : ''
      const delRecurso = r && r.recurso ? await actualizarRecurso(r.recurso, propietario) : ''
      setAviso([revisar, delRecurso].filter(Boolean).join(' '))
    } catch (er) { setError(msg(er)) }
    setAplicando(false)
  }
  const descargar = () => {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([b.html], { type: 'text/html;charset=utf-8' })); a.download = (b.nombre || 'plantilla').replace(/[^\w.-]+/g, '-') + '.html'; a.click(); URL.revokeObjectURL(a.href)
  }
  if (!b) return <div className="tp-lista">{error ? <p className="tp-error" role="alert">{error}</p> : <p className="tp-nota">Cargando…</p>}<button type="button" className="tp-b" onClick={onVolver}>{etiqueta}</button></div>
  return (
    <div className="tp-taller">
      <header className="tp-cab">
        <button type="button" className="tp-b" onClick={onVolver}>{etiqueta}</button> {irCurso && <button type="button" className="tp-b" onClick={irCurso}>Ir al curso del recurso</button>}
        <h1>{b.nombre}<small>desde {b.base || '—'}{b.recurso ? ' · recurso ' + b.recurso : ''}</small></h1>
        {b.aprobadaEn && <span className="tp-ok">Aprobada y aplicada</span>}
        <button type="button" className="tp-b pri" onClick={aprobar} disabled={espera || aplicando || !b.historial.some((m) => m.aplicado > 0)} title={'Reemplaza la plantilla ' + b.base + ' por esta versión; la anterior queda guardada'}>{b.aprobadaEn ? 'Aplicar de nuevo' : 'Aprobar y reemplazar'}</button>
        <button type="button" className="tp-b" onClick={descargar} title="Descarga la plantilla tal como está en este borrador">Descargar .html</button>
      </header>
      <div className="tp-cuerpo">
        <section className="tp-vista" aria-label="Vista previa">
          {b.vista ? <iframe title="Vista previa de la plantilla" sandbox="allow-scripts" srcDoc={b.vista} /> : <p className="tp-nota">Esta plantilla no trae contenido de ejemplo para mostrar.</p>}
        </section>
        <section className="tp-chat" aria-label="Conversación con Claude">
          <div className="tp-msgs" aria-live="polite" ref={caja}>
            {b.historial.length === 0 && !pendiente && <p className="tp-nota">Pídale un cambio, por ejemplo: «haz las tarjetas más grandes y deja más espacio entre secciones».</p>}
            {b.historial.map((m, i) => <div key={i} className={'tp-m ' + m.rol}><b>{m.rol === 'claude' ? 'Claude' : 'Usted'}</b><p>{m.texto}</p>{m.rol === 'claude' && m.consultados && m.consultados.length > 0 && <small className="tp-eq">Equipo consultado: {m.consultados.join(' · ')}</small>}{m.rol === 'claude' && m.aplicado > 0 && <small>{m.aplicado} {m.aplicado === 1 ? 'cambio aplicado' : 'cambios aplicados'}</small>}</div>)}
            {pendiente && <div className="tp-m usuario"><b>Usted</b><p>{pendiente}</p></div>}
            {espera && <p className="tp-nota" role="status">Claude está trabajando… puede tardar hasta un par de minutos.</p>}
          </div>
          {error && <p className="tp-error" role="alert">{error}</p>}
          {aviso && <p className="tp-nota" role="status">{aviso}</p>}
          <div className="tp-atajos">{ATAJOS.map(([n, t]) => <button key={n} type="button" className="tp-atajo" disabled={espera} onClick={() => setTexto(t)}>{n}</button>)}</div>
          <form className="tp-envio" onSubmit={enviar}>
            <textarea value={texto} onChange={(e) => setTexto(e.target.value)} rows={3} maxLength={4000} placeholder="¿Qué quiere cambiar en la plantilla?" disabled={espera} onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) enviar(e) }} aria-label="Mensaje para Claude" />
            <button type="submit" className="tp-b pri" disabled={espera || !texto.trim()}>{espera ? 'Claude trabaja…' : 'Enviar'}</button>
          </form>
        </section>
      </div>
      {viendo && <VistaPlantilla nombre={b.base} subida onCerrar={cerrarVista} />}
      {dialogo}
    </div>
  )
}

// Dueño del curso desde el que se abrió el taller, según lo que recordó este navegador: el dato guardado o, en lo recordado antes de guardarlo, la dirección
// del curso del diseñador (#/mis-cursos-diseno?p=… o #/seguimiento/<dueño>/…).
const RE_UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i
function propietarioDe(ret) {
  if (!ret) return null
  if (ret.propietario) return ret.propietario
  const h = String(ret.hash || '')
  const m = /[?&]p=([^&]+)/.exec(h) || /^#\/seguimiento\/([^/]+)\//.exec(h)
  const v = m ? decodeURIComponent(m[1]) : ''
  return RE_UUID.test(v) ? v : null
}

export default function TallerPlantillas({ abrir = null, retornoDe = null, irAlCurso = null }) {
  const [datos, setDatos] = useState(null)
  const [abierto, setAbierto] = useState(abrir ? abrir.id : null)
  const [error, setError] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const cargar = useCallback(() => api('GET', RUTA).then(setDatos).catch((e) => setError(msg(e))), [])
  useEffect(() => { cargar() }, [cargar])
  const crear = async (nombre, base) => {
    setOcupado(true); setError('')
    try { const r = await api('POST', RUTA, { nombre: nombre.trim(), base }); setAbierto(r.id) } catch (e) { setError(msg(e)) }
    setOcupado(false)
  }
  const [confirmar, dialogo] = useConfirmar()
  const eliminar = async (b) => {
    if (!(await confirmar({ titulo: '¿Eliminar el borrador?', texto: 'Se eliminará «' + b.nombre + '». No se puede deshacer.', tono: 'peligro', textoConfirmar: 'Eliminar' }))) return
    try { await api('DELETE', RUTA + '/' + b.id); cargar() } catch (e) { setError(msg(e)) }
  }
  if (abierto) {
    const hayCurso = Boolean(retornoDe && irAlCurso && retornoDe(abierto))
    const alCurso = hayCurso ? () => irAlCurso(abierto) : null
    const propietario = propietarioDe(retornoDe ? retornoDe(abierto) : null)
    // Recién abierto desde un recurso: «Volver» regresa a él. Abierto desde la lista: «Volver» va a la lista y aparte hay «Ir al curso del recurso».
    return abrir && alCurso
      ? <Chat id={abierto} etiqueta="Volver al recurso" onVolver={alCurso} propietario={propietario} />
      : <Chat id={abierto} onVolver={() => { setAbierto(null); cargar() }} irCurso={alCurso} propietario={propietario} />
  }
  if (!datos) return <div className="tp-lista">{error ? <p className="tp-error" role="alert">{error}</p> : <p className="tp-nota">Cargando…</p>}</div>
  return <><Lista datos={datos} onAbrir={setAbierto} onCrear={crear} onEliminar={eliminar} error={error} ocupado={ocupado} />{dialogo}</>
}
