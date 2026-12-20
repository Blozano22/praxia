import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../lib/api.js'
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
      {!datos.claude && <p className="tp-error" role="alert">Claude no está activo: falta ANTHROPIC_API_KEY en el servidor.</p>}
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


// Tras reemplazar la plantilla: el recurso del que salió el borrador guarda el contenido que quedó en el taller (ediciones incluidas) y se manda a regenerar
// con la plantilla nueva. Usa las rutas del curso (permisos, bloqueos y cola incluidos). Un fallo aquí no deshace el reemplazo de la plantilla: se avisa qué falta.
async function actualizarRecurso(rec) {
  const cod = rec.codigo || rec.id
  const base = '/proyectos/' + encodeURIComponent(rec.proyecto) + '/pipeline/recursos/' + encodeURIComponent(rec.id) + '/contenido'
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
  } catch (er) { return 'La plantilla se reemplazó, pero no se pudo guardar el contenido en el recurso ' + cod + ': ' + msg(er) + ' Regenérelo desde el curso cuando se resuelva.' }
  try {
    const resp = await api('POST', '/proyectos/' + encodeURIComponent(rec.proyecto) + '/pipeline/h5p', { regenerar: [{ codigo: rec.codigo, partes: [rec.parte] }] })
    return 'Plantilla reemplazada.' + guardado + (resp && resp.encolado ? ' El recurso ' + cod + ' quedó en cola para regenerarse con la plantilla nueva.' : ' El recurso ' + cod + ' se está regenerando con la plantilla nueva.')
  } catch (er) { return 'La plantilla se reemplazó.' + guardado + ' El recurso ' + cod + ' no se pudo mandar a regenerar: ' + msg(er) }
}

function Chat({ id, onVolver, etiqueta = 'Volver', irCurso = null }) {
  const [b, setB] = useState(null)
  const [texto, setTexto] = useState('')
  const [espera, setEspera] = useState(false)
  const [pendiente, setPendiente] = useState('') // lo que se acaba de mandar y Claude aún no contestó
  const [error, setError] = useState('')
  const [aviso, setAviso] = useState('') // resultado de actualizar el recurso al aprobar
  const caja = useRef(null)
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
    if (!window.confirm('¿Aprobar esta versión? La plantilla «' + b.base + '» se reemplazará por esta. La versión actual NO se elimina: queda guardada en el historial. Los recursos ya generados no cambian hasta que se regeneren.' + (deRecurso ? '\n\nEl recurso ' + b.recurso + ', del que salió este borrador, se actualizará y se mandará a regenerar con la plantilla nueva.' : ''))) return
    // Ya aprobada y sin cambios desde entonces: volver a aplicar no cambia nada, pero volvería a mandar el recurso a regenerar (con su costo). Se pregunta aparte.
    const repetida = Boolean(b.aprobadaEn)
    const regenerar = !(deRecurso && repetida) || window.confirm('Esta versión ya se aprobó y no ha cambiado desde entonces. ¿Mandar el recurso ' + b.recurso + ' a regenerar otra vez?\n\nAceptar: se regenera de nuevo.\nCancelar: solo se vuelve a aplicar la plantilla.')
    setError(''); setAviso('')
    let r
    try { r = await api('POST', RUTA + '/' + id + '/aplicar', {}); setB((x) => ({ ...x, aprobadaEn: new Date().toISOString(), aplicadaEn: new Date().toISOString() })) } catch (er) { setError(msg(er)); return }
    if (r && r.recurso) setAviso(regenerar ? await actualizarRecurso(r.recurso) : 'Plantilla aplicada de nuevo. El recurso ' + b.recurso + ' no se mandó a regenerar.')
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
        <button type="button" className="tp-b pri" onClick={aprobar} disabled={espera || !b.historial.some((m) => m.aplicado > 0)} title={'Reemplaza la plantilla ' + b.base + ' por esta versión; la anterior queda guardada'}>{b.aprobadaEn ? 'Aplicar de nuevo' : 'Aprobar y reemplazar'}</button>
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
    </div>
  )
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
  const eliminar = async (b) => {
    if (!window.confirm('¿Eliminar el borrador «' + b.nombre + '»? No se puede deshacer.')) return
    try { await api('DELETE', RUTA + '/' + b.id); cargar() } catch (e) { setError(msg(e)) }
  }
  if (abierto) {
    const hayCurso = Boolean(retornoDe && irAlCurso && retornoDe(abierto))
    const alCurso = hayCurso ? () => irAlCurso(abierto) : null
    // Recién abierto desde un recurso: «Volver» regresa a él. Abierto desde la lista: «Volver» va a la lista y aparte hay «Ir al curso del recurso».
    return abrir && alCurso
      ? <Chat id={abierto} etiqueta="Volver al recurso" onVolver={alCurso} />
      : <Chat id={abierto} onVolver={() => { setAbierto(null); cargar() }} irCurso={alCurso} />
  }
  if (!datos) return <div className="tp-lista">{error ? <p className="tp-error" role="alert">{error}</p> : <p className="tp-nota">Cargando…</p>}</div>
  return <Lista datos={datos} onAbrir={setAbierto} onCrear={crear} onEliminar={eliminar} error={error} ocupado={ocupado} />
}
