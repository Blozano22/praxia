import { useEffect, useRef, useState } from 'react'
import { api } from '../lib/api.js'
import { ListaCategorias, kb, MAX_BYTES, cambioDe, fechaHora, textoUso } from './CategoriasPlantillas.jsx'
import { verNombre } from '../lib/nombres.js'
import { NOMBRE_FORMACION, conFormacion } from '../lib/formaciones.js'
import { marcoPlantilla } from '../lib/vista.js'
import DetalleCampos from './DetalleCampos.jsx'
import ErrorCarga from './ErrorCarga.jsx'
import { useConfirmar } from './Confirmar.jsx'

// Selector de formación (cuando la categoría sirve a varias, cada formación tiene sus propios campos y hay que decir a cuál pertenece la plantilla).
function ElegirFormacion({ lista, valor, onChange, ocupado, etiqueta }) {
  return (
    <div className="sv-campo">
      <span className="sv-lbl">{etiqueta}</span>
      <div className="sv-formas" role="radiogroup" aria-label={etiqueta}>
        {lista.map((f) => <button key={f} type="button" role="radio" aria-checked={valor === f} className={'sv-forma' + (valor === f ? ' on' : '')} disabled={ocupado} onClick={() => onChange(f)}>{NOMBRE_FORMACION[f] || f}</button>)}
      </div>
      {!valor && <small className="sv-form-falta">Elija la formación: cada una tiene sus propios campos.</small>}
    </div>
  )
}

// Panel de una plantilla SUBIDA (la propia, o cualquiera si se revisa): mover a otra categoría, reemplazar el archivo y eliminarla.
// Solo se muestra para plantillas subidas; las del sistema no tienen nada de esto.
export default function PlantillaPropia({ nombre, info, cats, categoriaActual, formacion = '', puedeRevisar = false, aprobada = false, onCambio }) {
  const [modo, setModo] = useState('') // '' | mover | reemplazar | versiones | eliminar
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState('')
  const [conflicto, setConflicto] = useState(null) // el servidor pidió confirmar: los campos no coinciden con los de la categoría { accion, mensaje, faltan, sobran, referencia }
  // mover
  const [destino, setDestino] = useState('')
  const [soloFormacion, setSoloFormacion] = useState(!!formacion)
  const [formM, setFormM] = useState('') // formación con la que queda al mover a una categoría compartida
  // reemplazar
  const [formR, setFormR] = useState('') // formación al reemplazar, si su categoría es compartida
  const [archivo, setArchivo] = useState(null) // { nombre, bytes, html }
  const [prev, setPrev] = useState({ estado: 'nada' }) // nada | revisando | ok | error
  const [esc, setEsc] = useState(0.2)
  const entrada = useRef(null)
  const marco = useRef(null)
  const [vista, setVista] = useState('') // cuándo había cambiado por última vez al abrir «Reemplazar»: el servidor avisa si otra persona lo hizo después
  const [choque, setChoque] = useState(null) // { por, en } de quien la reemplazó mientras tanto
  const [mantener, setMantener] = useState(false) // «Ya revisé este archivo: dejarla aprobada»
  const [versiones, setVersiones] = useState(null) // null = cargando | 'error' | 'no' (el servidor aún no las ofrece) | [{ id, por, en }]
  const [uso, setUso] = useState(null) // null = comprobando | { cursos, recursos } | false
  const [turno, setTurno] = useState(0) // vuelve a pedir las versiones
  const [confirmar, dialogo] = useConfirmar()
  const ruta = '/plantillas/subidas/' + encodeURIComponent(nombre)

  // al cambiar de plantilla el panel vuelve a su estado de reposo
  useEffect(() => { setModo(''); setError(''); setConflicto(null); setChoque(null); setMantener(false); setDestino(''); setArchivo(null); setPrev({ estado: 'nada' }); setFormR((info && info.formacion) || formacion || '') }, [nombre]) // eslint-disable-line react-hooks/exhaustive-deps
  const formsDe = (id) => ((cats.formaciones || {})[id] || []).map((x) => x.formacion)
  const formsM = destino ? formsDe(destino) : []
  const compartidaM = formsM.length >= 2
  const formMUsada = compartidaM && formsM.includes(formM) ? formM : ''
  useEffect(() => { // al elegir destino se preselecciona la formación que ya tenía la plantilla, o la de la galería
    const f = formsDe(destino)
    setFormM(f.includes(info && info.formacion) ? info.formacion : f.includes(formacion) ? formacion : '')
  }, [destino]) // eslint-disable-line react-hooks/exhaustive-deps
  const formsR = categoriaActual ? formsDe(categoriaActual) : []
  const compartidaR = formsR.length >= 2
  const formRUsada = compartidaR && formsR.includes(formR) ? formR : ''

  const prioridad = (c) => { const f = ((cats.formaciones || {})[c.id] || []).find((x) => x.formacion === formacion); return f ? f.prioridad : '' }
  const base = cats.categorias.filter((c) => c.id !== categoriaActual)
  const visibles = soloFormacion && formacion ? base.filter((c) => !!prioridad(c)) : base
  const elegido = cats.categorias.find((c) => c.id === destino)

  useEffect(() => {
    if (!archivo) { setPrev({ estado: 'nada' }); return undefined }
    let vigente = true
    setPrev({ estado: 'revisando' })
    api('POST', '/plantillas/subidas/previa', { html: archivo.html, ...(categoriaActual ? { categoria: categoriaActual, reemplaza: nombre } : {}), ...(formRUsada ? { formacion: formRUsada } : {}) })
      .then((r) => { if (vigente) setPrev({ estado: 'ok', conEjemplo: !!r.conEjemplo, html: r.html || '', esquema: r.esquema || null, avisos: Array.isArray(r.avisos) ? r.avisos : [] }) })
      .catch((e) => { if (vigente) setPrev({ estado: 'error', mensaje: e.message || 'No se pudo revisar el archivo.' }) })
    return () => { vigente = false }
  }, [archivo, categoriaActual, nombre, formRUsada])
  useEffect(() => {
    const el = marco.current
    if (!el) return undefined
    const medir = () => { const w = el.clientWidth; if (w > 0) setEsc(w / 1280) }
    medir()
    const ro = new ResizeObserver(medir)
    ro.observe(el)
    return () => ro.disconnect()
  }, [prev.estado])

  const abrir = (m) => { setError(''); setConflicto(null); setChoque(null); setMantener(false); setVista((info && info.actualizado) || ''); setModo(modo === m ? '' : m); setArchivo(null); setDestino('') }
  const cancelar = () => { setModo(''); setError(''); setConflicto(null); setChoque(null); setMantener(false); setArchivo(null); setDestino('') }

  useEffect(() => {
    if (modo !== 'versiones') return undefined
    let vigente = true
    setVersiones(null)
    api('GET', ruta + '/versiones').then((l) => { if (vigente) setVersiones(Array.isArray(l) ? l : []) }).catch((e) => { if (vigente) setVersiones(e.estado === 404 ? 'no' : 'error') })
    return () => { vigente = false }
  }, [modo, ruta, turno])
  useEffect(() => {
    if (modo !== 'eliminar' && modo !== 'reemplazar') return undefined
    let vigente = true
    setUso(null)
    api('GET', ruta + '/uso').then((u) => { if (vigente) setUso(u || false) }).catch(() => { if (vigente) setUso(false) })
    return () => { vigente = false }
  }, [modo, ruta])
  const esEsquema = (e) => !!(e && e.datos && e.datos.requiereConfirmacion === 'esquema')

  const mover = async () => {
    if (!destino || ocupado) return
    setOcupado(true); setError(''); setConflicto(null)
    try {
      const r = await api('POST', '/plantillas/subidas/' + encodeURIComponent(nombre) + '/mover', { categoria: destino, ...(formMUsada ? { formacion: formMUsada } : {}) })
      await onCambio({ tipo: 'mover', nuevo: r && r.nombre, mensaje: 'Plantilla movida' + (r && r.nombre ? ': ' + verNombre(r.nombre) : '') })
      setModo('')
    } catch (e) {
      if (esEsquema(e)) setConflicto({ accion: 'mover', mensaje: e.message, faltan: e.datos.faltan || [], sobran: e.datos.sobran || [], referencia: e.datos.referencia || '' })
      else setError(e.message || 'No se pudo mover la plantilla.')
    }
    setOcupado(false)
  }
  const elegirArchivo = async (f) => {
    if (!f) return
    if (f.size > MAX_BYTES) { setError('El archivo pesa ' + kb(f.size) + ' y el máximo es 1,5 MB.'); return }
    try { setArchivo({ nombre: f.name, bytes: f.size, html: await f.text() }); setError('') } catch { setError('No se pudo leer el archivo.') }
  }
  const distinto = prev.estado === 'ok' && !!prev.esquema && !prev.esquema.coincide
  const reemplazar = async (desde = vista) => { // «desde»: hasta qué cambio ajeno ha visto la persona
    if (!archivo || prev.estado !== 'ok' || ocupado || distinto) return
    setOcupado(true); setError(''); setConflicto(null); setChoque(null)
    try {
      await api('PUT', ruta, { html: archivo.html, ...(formRUsada ? { formacion: formRUsada } : {}), ...(desde ? { vista: desde } : {}), ...(aprobada && puedeRevisar && mantener ? { mantenerAprobada: true } : {}) })
      await onCambio({ tipo: 'reemplazar', mensaje: 'Plantilla reemplazada' })
      cancelar()
    } catch (e) {
      if (e.estado === 409 && e.datos && e.datos.conflicto) setChoque(e.datos)
      else if (esEsquema(e)) setConflicto({ accion: 'reemplazar', mensaje: e.message, faltan: e.datos.faltan || [], sobran: e.datos.sobran || [], referencia: e.datos.referencia || '' })
      else setError(e.message || 'No se pudo reemplazar la plantilla.')
    }
    setOcupado(false)
  }
  const verNueva = async () => { cancelar(); await onCambio({ tipo: 'ver' }) }
  // Tras el aviso al reemplazar: se muestra la nueva y el archivo elegido sigue ahí, listo para «Reemplazar»
  const verSinPerderArchivo = async () => { setVista(choque.en); setChoque(null); await onCambio({ tipo: 'ver' }) }
  const restaurar = async (v) => {
    if (ocupado) return
    if (!(await confirmar({ titulo: '¿Restaurar esta versión?', texto: 'La plantilla volverá al archivo que se reemplazó el ' + fechaHora(v.en).replace(/\.$/, '') + '. Los recursos que la usan se verán así.' + (aprobada ? ' Como está aprobada, quedará por revisar de nuevo.' : ''), tono: 'aviso', textoConfirmar: 'Restaurar' }))) return
    setOcupado(true); setError('')
    try {
      const volver = (desde) => api('POST', ruta + '/versiones/' + encodeURIComponent(v.id) + '/restaurar', desde ? { vista: desde } : {})
      try { await volver(info && info.actualizado) } catch (e) {
        if (!(e.estado === 409 && e.datos && e.datos.conflicto)) throw e
        const r = await confirmar({ titulo: 'Alguien la cambió mientras tanto', texto: cambioDe(e.datos), tono: 'aviso', textoConfirmar: 'Ver la nueva', textoSecundario: 'Restaurar de todos modos', textoCancelar: 'Cerrar' })
        if (r !== 'otro') { setOcupado(false); if (r) await verNueva(); return }
        await volver(e.datos.en)
      }
      await onCambio({ tipo: 'reemplazar', mensaje: 'Versión restaurada' })
      setTurno((n) => n + 1)
    } catch (e) { setError(e.message || 'No se pudo restaurar esa versión.') }
    setOcupado(false)
  }
  const eliminar = async () => {
    if (ocupado) return
    setOcupado(true); setError('')
    try {
      await api('DELETE', '/plantillas/subidas/' + encodeURIComponent(nombre))
      await onCambio({ tipo: 'eliminar', mensaje: 'Plantilla eliminada' })
      setModo('')
    } catch (e) { setError(e.message || 'No se pudo eliminar la plantilla.') }
    setOcupado(false)
  }

  const propia = !!(info && info.propia)
  return (
    <div className="card pg-propia">
      <h4>{propia ? 'Usted subió esta plantilla' : 'Subida por ' + ((info && info.por) || 'otra persona')}</h4>
      {info && info.formacion && <p className="pg-formacion">Formación: <b>{NOMBRE_FORMACION[info.formacion] || info.formacion}</b></p>}
      <p className="help">Puede cambiarla de categoría, reemplazar su archivo o eliminarla. <b>{verNombre(nombre)}</b></p>
      {error && <div className="msg bad" role="alert">{error}</div>}

      <div className="pg-propia-acc">
        <button type="button" className={'btn sec sm' + (modo === 'mover' ? ' act' : '')} disabled={ocupado} aria-expanded={modo === 'mover'} onClick={() => abrir('mover')}>Mover a otra categoría</button>
        <button type="button" className={'btn sec sm' + (modo === 'reemplazar' ? ' act' : '')} disabled={ocupado} aria-expanded={modo === 'reemplazar'} onClick={() => abrir('reemplazar')}>Reemplazar archivo</button>
        <button type="button" className={'btn sec sm' + (modo === 'versiones' ? ' act' : '')} disabled={ocupado} aria-expanded={modo === 'versiones'} onClick={() => abrir('versiones')}>Versiones anteriores</button>
        <button type="button" className={'btn sec sm peligro' + (modo === 'eliminar' ? ' act' : '')} disabled={ocupado} aria-expanded={modo === 'eliminar'} onClick={() => abrir('eliminar')}>Eliminar</button>
      </div>

      {conflicto && (
        <div className="pg-conflicto" role="alert">
          <b>No se puede: los campos no coinciden</b>
          <span>{conflicto.mensaje}</span>
          <DetalleCampos faltan={conflicto.faltan} sobran={conflicto.sobran} referencia={conflicto.referencia} abierto />
        </div>
      )}

      {modo === 'mover' && (
        <div className="pg-propia-panel">
          <ListaCategorias valor={destino} categorias={visibles} ocupado={ocupado} onChange={setDestino} etiqueta="Categoría de destino" vacio="Elegir categoría…" insignia={soloFormacion && formacion ? prioridad : undefined} />
          {soloFormacion && formacion && <p className="sv-filtro">Solo categorías de {NOMBRE_FORMACION[formacion]}. <button type="button" className="sv-enlace" onClick={() => setSoloFormacion(false)} disabled={ocupado}>Ver todas</button></p>}
          {compartidaM && <ElegirFormacion lista={formsM} valor={formMUsada} onChange={setFormM} ocupado={ocupado} etiqueta="Formación en la categoría de destino" />}
          {elegido && <p className="pg-aviso">Cambiará su nombre a <b>{elegido.id}-V##</b>: el número lo asigna el servidor. Su historial de revisión se traslada con ella.</p>}
          <div className="pg-propia-fin">
            <button type="button" className="btn sec sm" disabled={ocupado} onClick={cancelar}>Cancelar</button>
            <button type="button" className="btn sm" disabled={ocupado || !destino || (compartidaM && !formMUsada)} onClick={() => mover()}>{ocupado ? 'Moviendo…' : 'Mover'}</button>
          </div>
        </div>
      )}

      {modo === 'reemplazar' && (
        <div className="pg-propia-panel">
          <input ref={entrada} type="file" accept=".html,.htm,text/html" hidden onChange={(e) => { const f = e.target.files[0]; e.target.value = ''; elegirArchivo(f) }} />
          <button type="button" className="sv-zona" disabled={ocupado} onClick={() => entrada.current.click()}>
            <b>{archivo ? archivo.nombre : 'Elegir archivo HTML'}</b>
            <span>{archivo ? kb(archivo.bytes) + ' · pulse para cambiarlo' : 'Reemplaza el contenido de ' + verNombre(nombre) + ' · hasta 1,5 MB'}</span>
          </button>
          {compartidaR && <ElegirFormacion lista={formsR} valor={formRUsada} onChange={setFormR} ocupado={ocupado} etiqueta="Formación de esta plantilla" />}
          {prev.estado === 'revisando' && <p className="sv-revisando" role="status"><span className="sv-giro" aria-hidden="true" />Revisando…</p>}
          {prev.estado === 'error' && <div className="msg bad" role="alert">{prev.mensaje}</div>}
          {distinto && (
            <div className="pg-conflicto" role="alert">
              <b>Campos distintos: no se puede reemplazar</b>
              <span>No usa los mismos campos que las demás de {categoriaActual || 'la categoría'}{formRUsada ? ' en ' + NOMBRE_FORMACION[formRUsada] : ''}.</span>
              <DetalleCampos faltan={prev.esquema.faltan} sobran={prev.esquema.sobran} referencia={prev.esquema.referencia} />
            </div>
          )}
          {prev.estado === 'ok' && (
            <div className="sv-prev">
              <p className={'sv-nota' + (prev.conEjemplo ? '' : ' aviso')}>{prev.conEjemplo ? 'Se muestra con el contenido de ejemplo que trae el archivo.' : 'No trae contenido de ejemplo: se verá vacía en la galería.'}</p>
              <div className="sv-marco" ref={marco}>
                <iframe sandbox="allow-scripts" title="Vista previa del archivo nuevo" srcDoc={conFormacion(prev.html, formRUsada || formacion)} style={marcoPlantilla(esc)} />
              </div>
            </div>
          )}
          {prev.estado === 'ok' && (prev.avisos || []).map((a) => <p key={a} className="pg-aviso">{a}</p>)}
          {!(uso && !uso.cursos && !uso.recursos) && <p className="pg-aviso" role="status">{textoUso(uso)}{uso ? ' Se verán con el archivo nuevo; lo ya publicado cambia cuando se vuelva a publicar.' : ''}</p>}
          {aprobada && !mantener && <div className="msg warn">Esta plantilla está aprobada: al reemplazarla quedará por revisar de nuevo.</div>}
          {aprobada && puedeRevisar && (
            <label className="pg-mantener"><input type="checkbox" checked={mantener} disabled={ocupado} onChange={(e) => setMantener(e.target.checked)} /> Ya revisé este archivo: dejarla aprobada</label>
          )}
          {choque && (
            <div className="msg warn" role="alert">
              <p>{cambioDe(choque)} mientras usted elegía su archivo.</p>
              <div className="pg-choque">
                <button type="button" className="btn sec sm" disabled={ocupado} onClick={verSinPerderArchivo}>Ver la nueva</button>
                <button type="button" className="btn danger sm" disabled={ocupado} onClick={() => reemplazar(choque.en)}>Reemplazar de todos modos</button>
              </div>
            </div>
          )}
          <div className="pg-propia-fin">
            <button type="button" className="btn sec sm" disabled={ocupado} onClick={cancelar}>Cancelar</button>
            <button type="button" className="btn sm" disabled={ocupado || !archivo || prev.estado !== 'ok' || (compartidaR && !formRUsada) || distinto || !!choque} onClick={() => reemplazar()}>{ocupado ? 'Reemplazando…' : 'Reemplazar'}</button>
          </div>
        </div>
      )}

      {modo === 'versiones' && (
        <div className="pg-propia-panel">
          {versiones === null && <p className="help" role="status">Cargando versiones…</p>}
          {versiones === 'error' && <ErrorCarga texto="No se pudieron cargar las versiones anteriores." onReintentar={() => setTurno((n) => n + 1)} />}
          {versiones === 'no' && <p className="help">Las versiones anteriores todavía no están disponibles.</p>}
          {Array.isArray(versiones) && !versiones.length && <p className="help">Todavía no hay versiones anteriores: se guardan al reemplazar el archivo.</p>}
          {Array.isArray(versiones) && versiones.length > 0 && (
            <ul className="pg-versiones">
              {versiones.map((v) => (
                <li key={v.id}>
                  <span>Reemplazada el <b>{fechaHora(v.en)}</b>{v.por ? ' por ' + v.por : ''}</span>
                  <button type="button" className="btn sec sm" disabled={ocupado} onClick={() => restaurar(v)}>Restaurar</button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {modo === 'eliminar' && (
        <div className="pg-propia-panel pel" role="alertdialog" aria-label="Confirmar eliminación">
          <p className="pg-aviso mal"><b>Se borra la plantilla; no se puede deshacer.</b> Ya no se usará al generar.</p>
          <p className="pg-aviso" role="status">{textoUso(uso)}</p>
          <div className="pg-propia-fin">
            <button type="button" className="btn sec sm" disabled={ocupado} onClick={cancelar}>No</button>
            <button type="button" className="btn danger sm" disabled={ocupado || uso === null} onClick={eliminar}>{ocupado ? 'Eliminando…' : 'Sí, eliminar'}</button>
          </div>
        </div>
      )}
      {dialogo}
    </div>
  )
}
