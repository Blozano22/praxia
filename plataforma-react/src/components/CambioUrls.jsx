import { useEffect, useMemo, useRef, useState } from 'react'
import { api, apiArchivo } from '../lib/api.js'
import { norm } from './matriz-aula/util.js'
import { IcoEnlaceG, IcoDescarga, IcoBuscar } from './matriz-aula/iconos.jsx'
import Confirmar, { IconoAviso } from './Confirmar.jsx'
import './matriz-aula.css'
import './matriz-aula/tablero.css'
import './sustento.css'
import './reporte-cursos.css'
import './cambio-urls.css'

// «Cambio de URLs»: 1) qué direcciones hay en los guiones de cada syllabus, 2) el archivo url_vieja → url_nueva con su vista previa,
// 3) aplicar lo confirmado, guion por guion (el servidor vuelve a leer cada documento), y 4) el registro con «Deshacer».
const TODOS = '*'
const MAX_FILAS_VISTA = 400
const ESTADO = {
  lista: ['Se cambiará', 'ok'], no_encontrada: ['No encontrada', 'gris'], conflicto: ['Conflicto', 'mal'], sin_respuesta: ['No responde', 'mal'],
  invalida: ['No válida', 'mal'], igual: ['Sin cambio', 'gris'], ya_cambiada: ['Ya cambiada', 'gris']
}
const CUENTAS = [['ya_cambiada', 'ya cambiada', 'ya cambiadas'], ['no_encontrada', 'no encontrada', 'no encontradas'], ['conflicto', 'en conflicto', 'en conflicto'], ['sin_respuesta', 'sin respuesta', 'sin respuesta'], ['invalida', 'no válida', 'no válidas']]
const RESULTADO = { aplicado: ['Aplicado', 'ok'], sin_cambios: ['Sin cambios', 'gris'], revisar: ['Revisar', 'mal'], sin_verificar: ['Sin verificar', 'mal'], pendiente: ['Pendiente', 'gris'], omitido: ['Omitido', 'gris'], error: ['Error', 'mal'] }
const Sello = ({ de, v }) => { const [t, tono] = de[v] || [v, 'gris']; return <span className={'cu-sello cu-' + tono}>{t}</span> }
const esWeb = (u) => /^https?:\/\//i.test(u)
const Enlace = ({ url, texto }) => (esWeb(url) ? <a className="cu-url" href={url} target="_blank" rel="noopener noreferrer">{texto || url}</a> : <span className="cu-url">{texto || url}</span>)
// Un guion que repite el enlace sale una sola vez, con cuántas veces lo tiene.
const porGuion = (apariciones) => {
  const m = new Map()
  for (const a of apariciones) {
    const k = [a.claveSyllabus, a.documentoId, a.bibliografia].join('|')
    if (m.has(k)) m.get(k).veces++
    else m.set(k, { ...a, veces: 1 })
  }
  return [...m.values()]
}
const lugar = (a) => (a.bibliografia ? 'Bibliografía' : 'Otra parte') + (a.veces > 1 ? ' · ' + a.veces + ' veces' : '')
const aBase64 = (archivo) => new Promise((ok, mal) => { const l = new FileReader(); l.onload = () => ok(String(l.result).split(',')[1] || ''); l.onerror = () => mal(new Error('No se pudo leer el archivo.')); l.readAsDataURL(archivo) })

export default function CambioUrls({ dentro = false }) {
  const [cursos, setCursos] = useState(null)
  const [hayN8n, setHayN8n] = useState(false)
  const [elegido, setElegido] = useState('')
  const [responsable, setResponsable] = useState('') // limita la lista de syllabus (y «Todos») a una persona
  const [datos, setDatos] = useState({}) // clave del syllabus → { guiones, urls } | { error }
  const [archivo, setArchivo] = useState(null) // { nombre, filas, sinNueva }
  const [quitadas, setQuitadas] = useState(() => new Set()) // filas que la persona desmarcó
  const [q, setQ] = useState('')
  const [error, setError] = useState('')
  const [ocupado, setOcupado] = useState('') // 'archivo' | 'excel' | 'aplicar' | 'deshacer'
  const [avance, setAvance] = useState(null) // { van, total }
  const [hechos, setHechos] = useState(null) // resultados del último «Aplicar»
  const [historial, setHistorial] = useState([])
  const [pregunta, setPregunta] = useState(null)
  const [vuelta, setVuelta] = useState(0)
  const vivo = useRef(0)

  const verHistorial = () => api('GET', '/cambio-urls/historial').then((r) => setHistorial(r.items || [])).catch(() => {})
  useEffect(() => {
    api('GET', '/cambio-urls/syllabus').then((r) => { setCursos(r.items || []); setHayN8n(!!r.n8n) }).catch((e) => { setCursos([]); setError(e.message) })
    verHistorial()
  }, [])

  const responsables = useMemo(() => [...new Set((cursos || []).map((c) => c.responsable).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es')), [cursos])
  const delResponsable = useMemo(() => (cursos || []).filter((c) => !responsable || c.responsable === responsable), [cursos, responsable])
  const alcance = useMemo(() => (!elegido ? [] : elegido === TODOS ? delResponsable : delResponsable.filter((c) => c.clave === elegido)), [delResponsable, elegido])

  // Lee los guiones de cada syllabus elegido, de a dos.
  useEffect(() => {
    const yo = ++vivo.current
    setDatos({})
    let sig = 0
    const trabajar = async () => {
      while (vivo.current === yo && sig < alcance.length) {
        const c = alcance[sig++]
        let r
        try { r = await api('GET', '/cambio-urls/syllabus/' + encodeURIComponent(c.clave) + '/urls', undefined, { espera: 5 * 60000 }) } catch (e) { r = { error: e.message, guiones: [], urls: [] } }
        if (vivo.current === yo) setDatos((v) => ({ ...v, [c.clave]: r }))
      }
    }
    trabajar(); trabajar()
    return () => { vivo.current++ }
  }, [alcance, vuelta])

  const leidos = Object.keys(datos).length
  const listo = alcance.length > 0 && leidos === alcance.length

  // Todas las direcciones del alcance: una fila por dirección, con dónde está.
  const urls = useMemo(() => {
    const m = new Map()
    for (const c of alcance) {
      const d = datos[c.clave]
      if (!d) continue
      const guion = new Map(d.guiones.map((g) => [g.documentoId, g]))
      for (const u of d.urls) {
        if (!m.has(u.clave)) m.set(u.clave, { clave: u.clave, url: u.url, apariciones: [] })
        if (u.referencia) m.get(u.clave).referencia = u.referencia
        for (const a of u.apariciones) m.get(u.clave).apariciones.push({ ...a, syllabus: c.nombre, responsable: c.responsable, claveSyllabus: c.clave, guion: guion.get(a.documentoId) || {} })
      }
    }
    return [...m.values()]
  }, [alcance, datos])
  const porClave = useMemo(() => new Map(urls.map((u) => [u.clave, u])), [urls])
  const ilegibles = useMemo(() => alcance.flatMap((c) => {
    const d = datos[c.clave]
    if (!d) return []
    if (d.error) return [{ syllabus: c.nombre, url: '', nombre: '', error: d.error }]
    return d.guiones.filter((g) => g.error).map((g) => ({ syllabus: c.nombre, ...g }))
  }), [alcance, datos])
  const visibles = useMemo(() => urls.filter((u) => !q.trim() || norm([u.url, u.referencia || '', ...u.apariciones.map((a) => a.referencia + ' ' + a.syllabus + ' ' + (a.responsable || ''))].join(' ')).includes(norm(q).trim())), [urls, q])

  const filas = useMemo(() => (archivo ? archivo.filas.map((f) => {
    const donde = porClave.get(f.claveVieja)
    const hecha = !donde?.apariciones.length && !!porClave.get(f.claveNueva)?.apariciones.length // la vieja ya no está y la nueva sí
    return { ...f, donde: donde ? donde.apariciones : [], ver: f.estado === 'lista' && !donde?.apariciones.length ? (hecha ? 'ya_cambiada' : 'no_encontrada') : f.estado }
  }) : []), [archivo, porClave])
  // Con syllabus elegido, la vista previa muestra solo lo suyo; el resto del archivo se puede ver aparte.
  const [verResto, setVerResto] = useState(false)
  const deAqui = filas.filter((f) => f.donde.length || f.ver === 'ya_cambiada')
  const enVista = verResto || !elegido || !listo ? filas : deAqui
  const aplicables = filas.filter((f) => f.ver === 'lista' && !quitadas.has(f.claveVieja))
  const cuenta = (v) => filas.filter((f) => f.ver === v).length
  // Lo que Praxia ya cambió (según el registro) y sigue vigente: sin los cambios que después se deshicieron.
  const cambiadas = useMemo(() => {
    const deshechos = new Set(historial.filter((h) => h.deshace && h.resultado === 'aplicado').map((h) => h.deshace))
    return historial.filter((h) => h.resultado === 'aplicado' && !h.deshace && !deshechos.has(h.id))
  }, [historial])
  const cambioDe = (u) => cambiadas.find((h) => (h.nueva === u.url || h.nueva === u.clave) && u.apariciones.some((a) => a.documentoId === h.documentoId))

  const [fuente, setFuente] = useState(null) // el archivo cargado; se vuelve a leer al cambiar de syllabus
  const subir = async (e) => {
    const f = e.target.files[0]
    e.target.value = ''
    if (!f) return
    setError(''); setHechos(null); setArchivo(null); setFuente(null); setQuitadas(new Set())
    if (f.size > 5 * 1024 * 1024) { setError('El archivo pasa de 5 MB.'); return }
    try { setFuente({ nombre: f.name, contenido: await aBase64(f) }) } catch (x) { setError(x.message) }
  }
  const nombreUno = elegido && elegido !== TODOS ? alcance[0]?.nombre || '' : ''
  useEffect(() => {
    if (!fuente) return
    let vigente = true
    setArchivo(null); setQuitadas(new Set()); setVerResto(false); setOcupado('archivo')
    api('POST', '/cambio-urls/comparativa', { ...fuente, ...(nombreUno ? { syllabus: nombreUno } : {}) }, { espera: 5 * 60000 })
      .then((r) => { if (vigente) { setArchivo({ nombre: fuente.nombre, ...r }); setOcupado('') } })
      .catch((x) => { if (vigente) { setError(x.message); setOcupado('') } })
    return () => { vigente = false }
  }, [fuente, nombreUno])

  const descargar = async () => {
    setError(''); setOcupado('excel')
    try {
      const filasExcel = urls.flatMap((u) => (u.apariciones.length ? u.apariciones : [{ syllabus: '', referencia: u.referencia, guion: {}, sinGuion: true }]).map((a) => ({ syllabus: a.syllabus, referencia: a.referencia, guion: a.guion.nombre || '', ubicacion: a.sinGuion ? 'No está en los guiones' : a.bibliografia ? 'Bibliografía' : 'Otra parte', url_vieja: u.url, url_nueva: '', guion_url: a.guion.url || '' })))
      const libro = await apiArchivo('/cambio-urls/excel', { filas: filasExcel })
      const url = URL.createObjectURL(new Blob([libro], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
      const a = Object.assign(document.createElement('a'), { href: url, download: 'URL de los guiones.xlsx' })
      document.body.appendChild(a); a.click(); a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 10000)
    } catch (e) { setError(e.message) } finally { setOcupado('') }
  }

  const aplicar = async (elegidas) => {
    setPregunta(null); setError(''); setHechos(null); setOcupado('aplicar')
    const seleccion = elegidas.map((f) => f.claveVieja)
    const cambios = archivo.filas.filter((f) => f.estado === 'lista' || f.estado === 'conflicto').map(({ vieja, nueva }) => ({ vieja, nueva }))
    const docs = new Map() // un guion compartido por dos versiones del syllabus se cambia una sola vez
    for (const f of elegidas) for (const a of f.donde) if (!docs.has(a.documentoId)) docs.set(a.documentoId, { clave: a.claveSyllabus, syllabus: a.syllabus, guion: a.guion })
    const salida = []
    let van = 0
    setAvance({ van, total: docs.size })
    for (const [documentoId, d] of docs) {
      const base = { syllabus: d.syllabus, guion: d.guion.nombre || 'Guion', enlace: d.guion.url || '' }
      try {
        const r = await api('POST', '/cambio-urls/aplicar', { clave: d.clave, documentoId, cambios, seleccion, confirmar: true }, { espera: 5 * 60000 })
        salida.push(...r.cambios.map((c) => ({ ...base, ...c })))
      } catch (e) { salida.push({ ...base, vieja: '', nueva: '', resultado: 'error', detalle: e.message }) }
      setAvance({ van: ++van, total: docs.size }); setHechos([...salida])
    }
    setAvance(null); setOcupado(''); verHistorial(); setVuelta((n) => n + 1)
  }

  const deshacer = async (h) => {
    setPregunta(null); setError(''); setOcupado('deshacer')
    try {
      const r = await api('POST', '/cambio-urls/deshacer', { id: h.id, confirmar: true }, { espera: 5 * 60000 })
      if (r.resultado !== 'aplicado') setError('Deshacer: ' + r.detalle)
    } catch (e) { setError(e.message) } finally { setOcupado(''); verHistorial(); setVuelta((n) => n + 1) }
  }

  const uno = elegido && elegido !== TODOS ? alcance[0] : null // el syllabus al que se limita el cambio
  const porque = !archivo ? '' : !elegido ? 'Elija arriba el syllabus en el que quiere hacer el cambio.'
    : !hayN8n ? 'Falta la dirección «Reemplazar URL en los guiones» en «Conexión n8n»: puede ver la vista previa, pero no aplicar.'
    : !listo ? 'Espere a que termine la lectura de los guiones.' : !aplicables.length ? 'No hay filas para cambiar en lo elegido.' : ''
  const total = delResponsable.length
  const deQuien = responsable ? 'los ' + total + ' syllabus de ' + responsable : 'todos los syllabus'

  return (
    <div className={dentro ? undefined : 'wrapx fade'}>
      <div className="ma rc cu">
        {error && <div className="msg bad" role="alert">{error}</div>}
        <header className="ma-hero">
          <div className="ma-hero-tx">
            <h2 className="ma-hero-et"><IcoEnlaceG /><span>Cambio de URLs</span></h2>
            <p className="ma-hero-curso">{cursos === null ? 'Cargando syllabus…' : !elegido ? 'Elija un syllabus' : listo ? urls.length + (urls.length === 1 ? ' dirección' : ' direcciones') : 'Leyendo guiones…'}</p>
            <p className="ma-hero-sub" aria-live="polite">{elegido && !listo ? 'Syllabus leídos: ' + leidos + ' de ' + alcance.length : 'Solo se reemplaza la dirección: nada se borra y todo cambio queda registrado.'}</p>
            {elegido && !listo && <div className="rc-avance" role="progressbar" aria-label="Syllabus leídos" aria-valuemin="0" aria-valuemax={alcance.length} aria-valuenow={leidos}><i style={{ width: (leidos / (alcance.length || 1)) * 100 + '%' }} /></div>}
          </div>
          <div className="ma-hero-ctl">
            <button type="button" className="ma-bajar" onClick={descargar} disabled={!listo || !urls.length || !!ocupado}>
              {ocupado === 'excel' ? <><span className="bib-spin bib-spin-s" aria-hidden="true" /> Generando…</> : <><IcoDescarga /> Descargar Excel de URL</>}
            </button>
          </div>
        </header>

        <section className="ma-card rc-panel" aria-label="URL por syllabus">
          <div className="rc-barra">
            <label className="cu-campo">Responsable
              <select value={responsable} onChange={(e) => { setResponsable(e.target.value); setElegido(''); setHechos(null) }} disabled={cursos === null || ocupado === 'aplicar'}>
                <option value="">Todos los responsables</option>
                {responsables.map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
            </label>
            <label className="cu-campo">Syllabus
              <select value={elegido} onChange={(e) => { setElegido(e.target.value); setHechos(null) }} disabled={cursos === null || ocupado === 'aplicar'}>
                <option value="">Elegir…</option>
                <option value={TODOS}>{responsable ? 'Todos los de ' + responsable : 'Todos'} ({total})</option>
                {delResponsable.map((c) => <option key={c.clave} value={c.clave}>{c.nombre}{c.responsable ? ' · ' + c.responsable : ''}</option>)}
              </select>
            </label>
            <div className="rc-buscar">
              <IcoBuscar />
              <input type="search" aria-label="Buscar URL o referencia" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por URL, referencia o syllabus" />
            </div>
            <button type="button" className="rc-sec" onClick={() => setVuelta((n) => n + 1)} disabled={!elegido || !listo || !!ocupado}>Volver a leer</button>
          </div>
          {ilegibles.length > 0 && (
            <details className="cu-aviso">
              <summary>{ilegibles.length} {ilegibles.length === 1 ? 'guion no se pudo leer' : 'guiones no se pudieron leer'}: sus URL no aparecen y no se cambiarán.</summary>
              <ul>{ilegibles.map((g, i) => <li key={i}><b>{g.syllabus}</b> · {g.url ? <Enlace url={g.url} texto={g.nombre || 'Guion'} /> : ''} {g.error}</li>)}</ul>
            </details>
          )}
          <div className="rc-scroll">
            <table className="tabla">
              <thead><tr><th scope="col">Referencia</th><th scope="col">URL</th><th scope="col">Guiones que la contienen</th></tr></thead>
              <tbody>
                {visibles.slice(0, MAX_FILAS_VISTA).map((u) => (
                  <tr key={u.clave}>
                    <th scope="row">{u.referencia || (u.apariciones.find((a) => a.bibliografia) || u.apariciones[0]).referencia}</th>
                    <td className="cu-ancha"><Enlace url={u.url} />{cambioDe(u) && <small><span className="cu-sello cu-ok">Ya cambiada</span> antes: {cambioDe(u).vieja}</small>}</td>
                    <td>{!u.apariciones.length && <span className="cu-sello cu-gris">No está en los guiones</span>}<ul className="cu-lista">{porGuion(u.apariciones).map((a, i) => (
                      <li key={i}><Enlace url={a.guion.url} texto={a.guion.nombre || 'Guion'} /> <span className={'cu-sello cu-' + (a.bibliografia ? 'ok' : 'gris')}>{lugar(a)}</span>{elegido === TODOS && <small>{a.syllabus}</small>}</li>
                    ))}</ul></td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!visibles.length && <p className="rc-vacio">{!elegido ? 'Elija un syllabus para ver sus direcciones.' : !listo ? 'Leyendo…' : urls.length ? 'Nada coincide con la búsqueda.' : 'No se encontraron direcciones en la bibliografía ni en los guiones.'}</p>}
            {visibles.length > MAX_FILAS_VISTA && <p className="rc-vacio">Se muestran {MAX_FILAS_VISTA} de {visibles.length}. Use el buscador o descargue el Excel.</p>}
          </div>
        </section>

        <section className="ma-card rc-panel" aria-label="Archivo comparativo">
          <div className="rc-barra">
            <div className="cu-tit"><h3>Reemplazar</h3><p className="rc-cuenta">Archivo .csv o .xlsx con las columnas <b>url_vieja</b> y <b>url_nueva</b>, o <b>Enlace</b> y <b>DIEPO S3</b>. Subirlo no cambia nada: primero se muestra la vista previa.</p></div>
            <label className={'rc-sec cu-subir' + (ocupado ? ' cu-off' : '')}>
              {ocupado === 'archivo' ? 'Comprobando las URL nuevas…' : 'Cargar comparativa'}
              <input type="file" accept=".csv,.xlsx" onChange={subir} disabled={!!ocupado} />
            </label>
            <button type="button" className="btn" disabled={!archivo || !!porque || !!ocupado} onClick={() => setPregunta({ tipo: 'aplicar', filas: aplicables })}>
              {ocupado === 'aplicar' ? 'Aplicando ' + (avance ? avance.van + ' de ' + avance.total : '') + '…' : 'Aplicar ' + aplicables.length + (aplicables.length === 1 ? ' cambio' : ' cambios') + (uno ? ' en este syllabus' : elegido ? ' en todos' : '')}
            </button>
          </div>
          {elegido && <p className="cu-nota">{uno ? <>El cambio se hará <b>solo en este syllabus</b> («{uno.nombre}»). Para otro, elíjalo arriba.</> : <>El cambio se hará en <b>{deQuien}</b>. Si quiere hacerlo en uno solo, elíjalo arriba.</>}</p>}
          {porque && <p className="cu-nota" role="status">{porque}</p>}
          {archivo && (
            <>
              <p className="cu-nota" role="status">
                {archivo.nombre}: {[cuenta('lista') + ' por cambiar', ...CUENTAS.filter(([v]) => cuenta(v)).map(([v, una, varias]) => cuenta(v) + ' ' + (cuenta(v) === 1 ? una : varias))].join(' · ')}
                {archivo.sinNueva > 0 && ' · ' + archivo.sinNueva + ' sin enlace nuevo (no se ' + (archivo.sinNueva === 1 ? 'toca)' : 'tocan)')}{ilegibles.length > 0 && ' · ' + ilegibles.length + ' guiones ilegibles'}
              </p>
              {archivo.porSyllabus && archivo.syllabus && <p className="cu-nota">Del archivo se usan solo las filas de <b>«{archivo.syllabus}»</b>: cada URL se reemplaza por la que tiene al frente.</p>}
              {archivo.porSyllabus && !archivo.syllabus && (
                <p className="cu-nota cu-ojo">
                  {archivo.parecidos?.length ? <>El archivo tiene {archivo.parecidos.length} syllabus con este nombre y no se puede saber cuál es: {archivo.parecidos.map((n) => '«' + n + '»').join(' y ')}.</> : <>Este syllabus <b>no está en el archivo</b>.</>} No se cambiará nada: para usarlo, póngale en el archivo el mismo nombre que tiene en Praxia.
                </p>
              )}
              {elegido && listo && filas.length > 0 && (
                <p className="cu-nota">
                  {deAqui.length ? <><b>{deAqui.length}</b> de {filas.length} {filas.length === 1 ? 'dirección' : 'direcciones'} del archivo {deAqui.length === 1 ? 'está' : 'están'} en los guiones de {uno ? 'este syllabus' : 'esta selección'}.</> : <>Ningún enlace viejo del archivo está en los guiones de {uno ? 'este syllabus' : 'esta selección'}.</>}
                  {filas.length > deAqui.length && <> <button type="button" className="rc-sec" onClick={() => setVerResto((v) => !v)}>{verResto ? 'Ver solo las de aquí' : filas.length - deAqui.length === 1 ? 'Ver la otra' : 'Ver las otras ' + (filas.length - deAqui.length)}</button></>}
                </p>
              )}
              {enVista.length > 0 && <div className="rc-scroll">
                <table className="tabla">
                  <thead><tr><th scope="col">URL vieja → nueva</th><th scope="col">Estado</th><th scope="col">Dónde está</th></tr></thead>
                  <tbody>
                    {enVista.map((f, i) => (
                      <tr key={i}>
                        <th scope="row">
                          <label className="cu-fila">
                            <input type="checkbox" aria-label={'Incluir la fila ' + f.n} checked={f.ver === 'lista' && !quitadas.has(f.claveVieja)} disabled={f.ver !== 'lista' || !!ocupado}
                              onChange={() => setQuitadas((v) => { const s = new Set(v); if (!s.delete(f.claveVieja)) s.add(f.claveVieja); return s })} />
                            <span><Enlace url={f.vieja} /><span className="cu-flecha">→</span><Enlace url={f.nueva} /></span>
                          </label>
                        </th>
                        <td><Sello de={ESTADO} v={f.ver} />{f.detalle && <small>{f.detalle}</small>}
                          {f.ver === 'lista' && <div><button type="button" className="rc-sec" disabled={!elegido || !hayN8n || !listo || !!ocupado} onClick={() => setPregunta({ tipo: 'aplicar', filas: [f] })}>Cambiar solo esta</button></div>}
                        </td>
                        <td><ul className="cu-lista">{porGuion(f.donde).map((a, j) => <li key={j}><Enlace url={a.guion.url} texto={a.guion.nombre || 'Guion'} /> <small>{elegido === TODOS ? a.syllabus + ' · ' : ''}{lugar(a)}</small></li>)}</ul></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>}
            </>
          )}
          {hechos && (
            <div className="rc-scroll">
              <div className="cu-tit cu-hechos"><h3>Lo que se acaba de cambiar</h3><p className="rc-cuenta">Guion por guion, con lo que se comprobó en el documento.</p></div>
              <table className="tabla">
                <thead><tr><th scope="col">Guion</th><th scope="col">Cambio</th><th scope="col">Resultado</th></tr></thead>
                <tbody>{hechos.map((h, i) => (
                  <tr key={i}>
                    <th scope="row"><Enlace url={h.enlace} texto={h.guion} /><small>{h.syllabus}</small></th>
                    <td className="cu-ancha">{h.vieja && <><Enlace url={h.vieja} /><span className="cu-flecha">→</span><Enlace url={h.nueva} /></>}</td>
                    <td><Sello de={RESULTADO} v={h.resultado} /><small>{h.detalle}</small></td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
        </section>

        <section className="ma-card rc-panel" aria-label="Registro de cambios">
          <div className="rc-barra"><div className="cu-tit"><h3>Registro de cambios</h3><p className="rc-cuenta">Quién cambió qué, en qué guion y con qué resultado.</p></div></div>
          <div className="rc-scroll">
            <table className="tabla">
              <thead><tr><th scope="col">Cambio</th><th scope="col">Guion</th><th scope="col">Quién y cuándo</th><th scope="col">Resultado</th><th scope="col">Acción</th></tr></thead>
              <tbody>{historial.map((h) => (
                <tr key={h.id}>
                  <th scope="row"><Enlace url={h.vieja} /><span className="cu-flecha">→</span><Enlace url={h.nueva} /></th>
                  <td><Enlace url={'https://docs.google.com/document/d/' + h.documentoId + '/edit'} texto="Abrir ↗" /><small>{h.curso || ''}</small></td>
                  <td>{h.quien || '—'}<small>{new Date(h.creado).toLocaleString('es-CO')}</small></td>
                  <td><Sello de={RESULTADO} v={h.resultado} />{h.deshace && <small>Deshizo un cambio</small>}<small>{h.detalle}</small></td>
                  <td>{h.puedeDeshacer && <button type="button" className="rc-sec" disabled={!hayN8n || !!ocupado} onClick={() => setPregunta({ tipo: 'deshacer', h })}>Deshacer</button>}</td>
                </tr>
              ))}</tbody>
            </table>
            {!historial.length && <p className="rc-vacio">Todavía no se ha cambiado ninguna URL.</p>}
          </div>
        </section>
      </div>

      {pregunta?.tipo === 'aplicar' && (
        <Confirmar icono={IconoAviso} tono="aviso" titulo="Reemplazar URL en los guiones" enfocarCancelar textoConfirmar="Sí, reemplazar"
          texto={(pregunta.filas.length === 1 ? 'Se cambiará 1 dirección (' + pregunta.filas[0].vieja + ') en' : 'Se cambiarán ' + pregunta.filas.length + ' direcciones en') + ' los documentos de Google de ' + (uno ? 'solo el syllabus «' + uno.nombre + '»' : deQuien) + ', en todas las partes del guion donde estén. No se borra nada más. Si otro syllabus usa el mismo documento, también verá el cambio.'}
          onConfirmar={() => aplicar(pregunta.filas)} onCancelar={() => setPregunta(null)} />
      )}
      {pregunta?.tipo === 'deshacer' && (
        <Confirmar icono={IconoAviso} tono="aviso" titulo="Deshacer el cambio" enfocarCancelar textoConfirmar="Sí, deshacer"
          texto={'El guion volverá a tener la dirección anterior: ' + pregunta.h.vieja} onConfirmar={() => deshacer(pregunta.h)} onCancelar={() => setPregunta(null)} />
      )}
    </div>
  )
}
