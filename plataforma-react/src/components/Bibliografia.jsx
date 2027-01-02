import { useCallback, useEffect, useRef, useState } from 'react'
import { api, RUTA_API } from '../lib/api.js'
import { useSondeo } from '../lib/sondeo.js'
import { useConfirmar } from './Confirmar.jsx'
import ErrorCarga from './ErrorCarga.jsx'
import Titulo from './Titulo.jsx'
import CambioUrls from './CambioUrls.jsx'

const ESTADO = {
  resuelta: ['ok', 'Leída completa'],
  parcial: ['warn', 'Solo la cita'],
  sin_acceso: ['bad', 'Sin acceso'],
  error: ['bad', 'Error'],
  pendiente: ['', 'Pendiente']
}
const TIPO = { articulo: 'Artículo', libro: 'Libro', capitulo: 'Capítulo', web: 'Página web', informe: 'Informe', tesis: 'Tesis', otro: 'Otro' }
const RE_DOC = /^https:\/\/docs\.google\.com\/document\/d\/[A-Za-z0-9_-]{10,100}/

// Cursiva de APA: *texto* → <i>texto</i>
const Apa = ({ t }) => String(t || '').split(/(\*[^*]+\*)/).map((p, i) => (p.startsWith('*') && p.endsWith('*') && p.length > 2 ? <i key={i}>{p.slice(1, -1)}</i> : p))

const POR_VEZ = 10

// El formulario «Enlace del syllabus» (leer una bibliografía pegando un enlace) ya no se usa en esta pantalla: se deja oculto.
const MOSTRAR_FORMULARIO = false

// Búsqueda de las CITAS que traen los guiones (referencias en APA con su enlace), en todos los cursos: sirve para ver qué cita pone cada guion y sacar sus enlaces.
function BuscarReferencias() {
  const [q, setQ] = useState('')
  const [guiones, setGuiones] = useState(null)
  const [error, setError] = useState('')
  const [aviso, setAviso] = useState('')
  const [cargando, setCargando] = useState(false)
  useEffect(() => {
    const t = q.trim()
    setAviso('')
    if (t.length < 2) { setGuiones(null); setError(''); return undefined }
    let vivo = true
    const id = setTimeout(() => {
      setCargando(true)
      api('GET', '/bibliografia/buscar-en-guiones?q=' + encodeURIComponent(t))
        .then((g) => { if (vivo) { setGuiones(g); setError('') } })
        .catch((e) => { if (vivo) setError(e.message || 'No se pudo buscar.') })
        .finally(() => { if (vivo) setCargando(false) })
    }, 350)
    return () => { vivo = false; clearTimeout(id) }
  }, [q])
  const [mostrar, setMostrar] = useState('todas')
  // Se muestran solo los guiones con citas del tipo elegido (todas, las que no están en la bibliografía del syllabus o las que no traen enlace).
  const pasa = (x) => mostrar === 'todas' || (mostrar === 'no' ? x.bibliografia === 'no' : x.bibliografia === 'sin_enlace')
  const visibles = (guiones || []).map((g) => ({ ...g, fragmentos: g.fragmentos.filter(pasa) })).filter((g) => g.fragmentos.length)
  const urls = [...new Set(visibles.flatMap((g) => g.fragmentos.flatMap((x) => x.urls)))]
  const total = visibles.reduce((a, g) => a + g.fragmentos.length, 0)
  const ETIQ = { si: ['ok', 'Está en la bibliografía del syllabus'], no: ['warn', 'No está en la bibliografía del syllabus'], sin_enlace: ['', 'La cita no trae enlace'], sin_lectura: ['', 'El curso no tiene bibliografía leída'] }
  const copiar = async (texto, msg) => { try { await navigator.clipboard.writeText(texto); setAviso(msg) } catch { setAviso('No se pudo copiar.') } }
  return (
    <section className="card bib-lecturas" aria-label="Buscar citas en los guiones">
      <div className="bib-lec-cab">
        <div><h2>Citas de los guiones</h2><p className="help">Busque entre las citas que ponen los guiones de todos los cursos: autor, título, año o enlace. Sirve para ver qué cita trae cada guion y sacar sus enlaces.</p></div>
        <label className="pl2-busca"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M20 20l-4-4" /></svg>
          <input aria-label="Buscar citas en los guiones" placeholder="Autor, título, año o enlace" value={q} onChange={(e) => setQ(e.target.value)} /></label>
      </div>
      {error && <div className="msg bad" role="alert">{error}</div>}
      {cargando && <p className="help">Buscando…</p>}
      {guiones && !cargando && (
        <>
          <div className="row" style={{ alignItems: 'center', margin: '8px 0' }}>
            <span className="help" role="status">{total + ' cita' + (total === 1 ? '' : 's') + ' en ' + visibles.length + ' guion' + (visibles.length === 1 ? '' : 'es') + ' · ' + urls.length + ' enlace' + (urls.length === 1 ? '' : 's')}</span>
            <select aria-label="Qué citas mostrar" value={mostrar} onChange={(e) => setMostrar(e.target.value)}>
              <option value="todas">Todas las citas</option>
              <option value="no">Las que no están en la bibliografía</option>
              <option value="sin_enlace">Las que no traen enlace</option>
            </select>
            <button className="btn sec sm" disabled={!urls.length} onClick={() => copiar(urls.join('\n'), urls.length + ' enlaces copiados.')}>Copiar los enlaces</button>
          </div>
          {aviso && <div className="msg info" role="status">{aviso}</div>}
          {visibles.length === 0 ? <div className="db2-vacio">Ningún guion tiene una cita así.</div> : (
            <div style={{ display: 'grid', gap: 8 }}>
              {visibles.map((g, i) => (
                <article key={g.proyecto_id + g.unidad + g.guion + i} style={{ border: '1px solid var(--line, #d9e1e6)', borderRadius: 12, padding: '10px 12px' }}>
                  <p style={{ margin: 0 }}><b>{g.guion || ('Tema ' + g.tema)}</b> <span className="help">· {(g.curso || 'Sin nombre') + ' · ' + g.responsable + ' · Unidad ' + g.unidad}</span></p>
                  {g.fragmentos.map((x, k) => (
                    <div key={k} style={{ marginTop: 6 }}>
                      <p style={{ margin: 0 }}><Apa t={x.texto} /></p>
                      <span className={'pill ' + ETIQ[x.bibliografia][0]} style={{ marginTop: 4, display: 'inline-block' }}>{ETIQ[x.bibliografia][1]}</span>
                      {x.urls.map((u) => <p key={u} style={{ margin: '2px 0 0', wordBreak: 'break-all' }}><a href={u} target="_blank" rel="noopener noreferrer">{u}</a> <button className="lnk" onClick={() => copiar(u, 'Enlace copiado.')}>copiar</button></p>)}
                    </div>
                  ))}
                  {g.url_guion && <p className="help" style={{ margin: '6px 0 0' }}><a href={g.url_guion} target="_blank" rel="noopener noreferrer">Abrir el guion en Drive</a></p>}
                </article>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  )
}

// Lector del texto completo de un documento, con el número de página y la cita lista para copiar.
function Lector({ doc, fuente, onCerrar, onAviso }) {
  const [desde, setDesde] = useState(1)
  const [paginas, setPaginas] = useState(null)
  const [error, setError] = useState('')
  const total = doc.num_paginas || 1
  const rotulo = doc.formato === 'pdf' ? 'Página' : 'Bloque'
  useEffect(() => {
    let vivo = true
    setPaginas(null); setError('')
    api('GET', '/bibliografia/documentos/' + doc.id + '/paginas?desde=' + desde + '&hasta=' + (desde + POR_VEZ - 1)).then((r) => vivo && setPaginas(r)).catch((e) => vivo && setError(e.message))
    return () => { vivo = false }
  }, [doc.id, desde])
  const ir = (n) => setDesde(Math.max(1, Math.min(Math.max(1, total - POR_VEZ + 1), n)))
  const citar = async (n) => {
    const c = String(fuente.cita_apa || '').slice(0, -1) + ', ' + (doc.formato === 'pdf' ? 'p. ' : 'bloque ') + n + ')'
    try { await navigator.clipboard.writeText(c); onAviso('Cita copiada: ' + c) } catch { /* sin portapapeles */ }
  }
  return (
    <div className="bib-lector" role="dialog" aria-modal="true" aria-label="Texto completo">
      <div className="bib-lector-in">
        <div className="row" style={{ alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ minWidth: 0 }}>
            <b><Apa t={fuente.referencia_apa || fuente.entrada_cruda} /></b>
            <p className="help" style={{ margin: '2px 0 0' }}>{doc.formato.toUpperCase()} · {rotulo.toLowerCase()}s {desde} a {Math.min(total, desde + POR_VEZ - 1)} de {total}</p>
          </div>
          <button className="btn sec sm" onClick={onCerrar}>Cerrar</button>
        </div>
        <div className="row" style={{ margin: '10px 0', alignItems: 'center' }}>
          <button className="btn sec sm" disabled={desde <= 1} onClick={() => ir(desde - POR_VEZ)}>← Anteriores</button>
          <button className="btn sec sm" disabled={desde + POR_VEZ > total} onClick={() => ir(desde + POR_VEZ)}>Siguientes →</button>
          <label className="help" style={{ margin: 0 }}>Ir a la {rotulo.toLowerCase()} <input type="number" min={1} max={total} style={{ width: 80 }} onKeyDown={(e) => { if (e.key === 'Enter') ir(Number(e.target.value) || 1) }} /></label>
        </div>
        {error && <div className="msg bad">{error}</div>}
        {!paginas && !error && <p className="help">Cargando…</p>}
        <div className="bib-paginas">
          {(paginas || []).map((p) => (
            <article key={p.numero} className="bib-pagina">
              <header><b>{rotulo} {p.numero}</b><button className="lnk" onClick={() => citar(p.numero)}>copiar cita con esta {rotulo.toLowerCase()}</button></header>
              <pre>{p.texto}</pre>
            </article>
          ))}
        </div>
      </div>
    </div>
  )
}

export default function Bibliografia({ lista = [], fijo = null, onEstado, yo = null }) {
  // «Cambio de URL» es otra vista de este mismo apartado (permiso urls.cambiar, solo administración).
  const puedeCambiar = !fijo && !!yo?.permisos?.includes('urls.cambiar')
  const [pestana, setPestana] = useState('lecturas')
  const conUrl = lista.filter((s) => s.syllabusUrl)
  const [url, setUrl] = useState(conUrl[0] ? conUrl[0].syllabusUrl : '')
  const [proyecto, setProyecto] = useState(conUrl[0] ? conUrl[0].id : '')
  const [trabajos, setTrabajos] = useState([])
  const [resumen, setResumen] = useState(null) // todas las lecturas con su responsable y el syllabus vinculado (administración)
  const [qLect, setQLect] = useState('')
  const [persona, setPersona] = useState('todas')
  const [activo, setActivo] = useState(null)
  const [d, setD] = useState(null)
  const [error, setError] = useState('')
  const [creando, setCreando] = useState(false)
  const [aviso, setAviso] = useState('')
  const [q, setQ] = useState('')
  const [res, setRes] = useState(null)
  const [filtro, setFiltro] = useState('todas')
  const [abierta, setAbierta] = useState(null)
  const [lector, setLector] = useState(null)
  const [errorLista, setErrorLista] = useState(false)
  const [errorArranque, setErrorArranque] = useState('') // no se pudo empezar: se ofrece reintentar
  const [errorSondeo, setErrorSondeo] = useState('')
  const [intento, setIntento] = useState(0)
  const [vuelta, setVuelta] = useState(0) // «volver a leer» puede devolver el mismo trabajo: hay que consultarlo de nuevo
  const activoRef = useRef(activo)
  activoRef.current = activo
  const refError = useRef(null)
  const [confirmar, dialogo] = useConfirmar()
  // Se depende del texto del enlace, no del objeto «fijo»: quien lo usa crea uno nuevo en cada pintada y repetía las peticiones.
  const enlace = fijo ? fijo.syllabusUrl : ''
  const esFijo = !!fijo
  // el error puede quedar arriba, fuera de la vista de quien pulsó el botón
  useEffect(() => { if (error && refError.current) refError.current.scrollIntoView({ block: 'nearest' }) }, [error])

  // En el flujo del syllabus la lectura arranca sola; si ya había una reciente de este mismo enlace, se retoma.
  useEffect(() => {
    if (!fijo) return undefined
    let vivo = true
    setErrorArranque('')
    ;(async () => {
      let id = null
      // Se retoma la lectura más reciente de este enlace (de los últimos 14 días), guardada en el servidor: sirve desde otra
      // pestaña, tras cerrar la página o desde otro equipo. Si no hay ninguna (o la última falló), se lee de nuevo.
      // Solo «no encontrado» significa que no hay lectura previa: con otro fallo no se lanza una nueva.
      try { const r = await api('GET', '/bibliografia/trabajos/por-syllabus?url=' + encodeURIComponent(fijo.syllabusUrl)); if (r && r.estado !== 'error') id = r.id } catch (e) { if (e.estado !== 404) { if (vivo) setErrorArranque(e.message); return } }
      if (!id) {
        try { id = (await api('POST', '/bibliografia/trabajos', { syllabusUrl: fijo.syllabusUrl, ...(fijo.proyectoId ? { proyectoId: fijo.proyectoId } : {}) })).id } catch (e) { if (vivo) setErrorArranque(e.message); return }
      }
      if (vivo) setActivo(id)
    })()
    return () => { vivo = false }
  }, [enlace, intento]) // eslint-disable-line react-hooks/exhaustive-deps

  // Borra una lectura completa (sus fuentes y textos leídos). Pide confirmación; no se puede deshacer.
  const borrar = async (id, nombre) => {
    if (!(await confirmar({ titulo: '¿Borrar la lectura?', texto: '«' + (nombre || 'Sin syllabus vinculado') + '»: se eliminan sus referencias y los textos leídos. No se puede deshacer.', tono: 'peligro', textoConfirmar: 'Borrar' }))) return
    setError(''); setAviso('')
    try {
      await api('DELETE', '/bibliografia/trabajos/' + id)
      if (id === activo) { setActivo(null); setD(null); setRes(null) }
      setAviso('Lectura borrada.')
      cargarLista()
    } catch (e) { setError(e.message) }
  }

  const releer = async () => {
    setError(''); setAviso(''); setD(null)
    try {
      const id = (await api('POST', '/bibliografia/trabajos', { syllabusUrl: fijo.syllabusUrl, ...(fijo.proyectoId ? { proyectoId: fijo.proyectoId } : {}) })).id
      setActivo(id); setVuelta((n) => n + 1)
    } catch (e) { setError(e.message) }
  }

  // Excel de referencias por syllabus: se pide desde la página (con la sesión) para poder explicar el motivo si falla, en vez del aviso genérico del navegador.
  const [generando, setGenerando] = useState(false)
  const descargarInforme = async () => {
    if (generando) return
    setError('')
    setGenerando(true)
    try {
      const r = await fetch(RUTA_API + '/bibliografia/informe', { credentials: 'same-origin', headers: { 'x-ova': '1' }, cache: 'no-store' })
      if (!r.ok) throw new Error(r.status === 401 ? 'La sesión venció: vuelva a iniciar sesión y descargue de nuevo.' : r.status === 403 ? 'Su rol no puede descargar este informe.' : 'No se pudo generar el Excel. Inténtelo de nuevo.')
      const url = URL.createObjectURL(await r.blob())
      const a = Object.assign(document.createElement('a'), { href: url, download: 'bibliografia-por-syllabus-' + new Date().toISOString().slice(0, 10) + '.xls' })
      document.body.appendChild(a); a.click(); a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 10000)
    } catch (e) { setError(e instanceof TypeError ? 'No hay conexión con Praxia. Revise su internet e inténtelo de nuevo.' : e.message) } finally { setGenerando(false) }
  }

  const cargarLista = useCallback(async () => {
    if (esFijo) return // dentro del syllabus no se muestran las listas
    try {
      const [r, t] = await Promise.all([api('GET', '/bibliografia/resumen'), api('GET', '/bibliografia/trabajos')])
      setResumen(r); setTrabajos(t); setErrorLista(false)
    } catch { setErrorLista(true) }
  }, [esFijo])
  useEffect(() => { cargarLista() }, [cargarLista])

  // Mientras el trabajo corre se consulta su avance cada 2 s; un corte de red no detiene la consulta.
  useEffect(() => { if (!activo) setD(null); setErrorSondeo('') }, [activo])
  useSondeo(async () => {
    const id = activo
    const x = await api('GET', '/bibliografia/trabajos/' + id)
    if (id !== activoRef.current) return false
    setD(x); setErrorSondeo('')
    if (x.estado === 'pendiente' || x.estado === 'procesando') return true
    cargarLista()
    return false
  }, { activo: activo ? activo + '#' + vuelta : false, cada: 2000, alFallar: (e, sigue) => setErrorSondeo(e.message + (sigue ? ' Se vuelve a intentar solo.' : '')) })

  const crear = async () => {
    setError(''); setAviso('')
    if (!RE_DOC.test(url.trim())) { setError('Pegue el enlace del syllabus (Google Docs).'); return }
    setCreando(true)
    try {
      const r = await api('POST', '/bibliografia/trabajos', { syllabusUrl: url.trim(), ...(proyecto ? { proyectoId: proyecto } : {}) })
      setRes(null); setQ(''); setActivo(r.id); cargarLista()
    } catch (e) { setError(e.message) }
    setCreando(false)
  }

  const copiar = async () => {
    try {
      const r = await api('GET', '/bibliografia/trabajos/' + activo + '/referencias')
      await navigator.clipboard.writeText(r.texto)
      setAviso('Bibliografía APA 7 copiada (' + r.total + ' referencias).')
    } catch (e) { setError(e.message || 'No se pudo copiar') }
  }
  const copiarCita = async (f) => {
    try { await navigator.clipboard.writeText(f.cita_apa || ''); setAviso('Cita copiada: ' + f.cita_apa) } catch { setError('No se pudo copiar') }
  }
  // El documento lo descargó la persona (sitios que no atienden a programas): se sube y se lee igual que los demás.
  const [subiendo, setSubiendo] = useState(null)
  const subir = async (f, archivo) => {
    if (!archivo) return
    setError(''); setAviso(''); setSubiendo(f.id)
    try {
      const r = await fetch(RUTA_API + '/bibliografia/fuentes/' + f.id + '/archivo', { method: 'POST', credentials: 'same-origin', headers: { 'x-ova': '1', 'x-nombre': encodeURIComponent(archivo.name), 'content-type': 'application/octet-stream' }, body: archivo })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || 'No se pudo leer el archivo')
      setAviso('Leído: ' + j.paginas + (j.formato === 'pdf' ? ' páginas' : ' bloques') + ' de «' + archivo.name + '».')
      setD(await api('GET', '/bibliografia/trabajos/' + activo))
    } catch (e) { setError(e instanceof TypeError ? 'No hay conexión con Praxia. Revise su internet e inténtelo de nuevo.' : e.message) }
    setSubiendo(null)
  }
  // Omitir a mano una referencia que no se puede descargar (o volver a incluirla).
  const omitir = async (f, valor) => {
    setError(''); setAviso('')
    try {
      await api('PUT', '/bibliografia/fuentes/' + f.id + '/omitir', { omitir: valor })
      setAviso(valor ? 'Referencia omitida: no se usará para crear las unidades.' : 'Referencia incluida de nuevo: falta descargarla y subirla.')
      setD(await api('GET', '/bibliografia/trabajos/' + activo))
    } catch (e) { setError(e.message || 'No se pudo cambiar') }
  }
  const buscar = async (e) => {
    e.preventDefault()
    if (q.trim().length < 2) return
    try { setRes(await api('GET', '/bibliografia/trabajos/' + activo + '/buscar?q=' + encodeURIComponent(q.trim()))) } catch (x) { setError(x.message) }
  }

  const fuentes = d ? d.fuentes.filter((f) => filtro === 'todas' || (filtro === 'leidas' ? f.estado === 'resuelta' : f.estado !== 'resuelta')) : []
  const leidas = d ? d.fuentes.filter((f) => f.estado === 'resuelta').length : 0
  const hecho = d ? d.resueltas + d.fallidas : 0
  const Envoltura = fijo ? 'details' : 'div'
  const enlaceDe = (f) => f.url_final || f.url || (f.doi ? 'https://doi.org/' + f.doi : '')
  // Sin lectura y sin enlace: no hay nada que descargar ni subir. Esa referencia se omite y no bloquea el paso siguiente.
  // También se omite a mano lo que no se puede descargar (sitios de pago o con inicio de sesión): marca guardada en el servidor.
  const esManual = (f) => Boolean(f.estado_detalle && f.estado_detalle.startsWith('Omitida a mano'))
  const sinLeer = d ? d.fuentes.filter((f) => f.estado !== 'resuelta') : []
  const omitidas = sinLeer.filter((f) => esManual(f) || !enlaceDe(f))
  const porCargar = sinLeer.filter((f) => !esManual(f) && enlaceDe(f))
  const aUsar = d ? d.fuentes.length - omitidas.length : 0
  const todoOk = Boolean(d && d.estado === 'listo' && aUsar > 0 && porCargar.length === 0)
  useEffect(() => { if (onEstado) onEstado(todoOk) }, [todoOk]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className={fijo ? 'bib-fijo' : 'wrapx fade'}>
      {!fijo && <div className="bib-cab"><Titulo icono="libro">
        <h1>{puedeCambiar && pestana === 'urls' ? 'Cambio de URL' : 'Bibliografía del syllabus'}</h1>
        <p className="lead">{puedeCambiar && pestana === 'urls' ? 'Cambia en los guiones el enlace de cada fuente por el de su copia guardada en el S3 de DIEPO.' : 'Encuentra las referencias del syllabus, lee cada fuente completa (PDF o página web) y arma la cita y la bibliografía en APA 7. No usa inteligencia artificial: solo lectura de los archivos y sus metadatos.'}</p>
      </Titulo></div>}

      {puedeCambiar && <div className="seg" role="tablist" aria-label="Vista de bibliografía" style={{ marginBottom: 16 }}>
        {[['lecturas', 'Lecturas y citas'], ['urls', 'Cambio de URL']].map(([k, n]) => <button key={k} type="button" role="tab" aria-selected={pestana === k} className={pestana === k ? 'on' : ''} onClick={() => setPestana(k)}>{n}</button>)}
      </div>}
      {puedeCambiar && pestana === 'urls' && <CambioUrls />}
      <div hidden={puedeCambiar && pestana === 'urls'}>

      {!fijo && MOSTRAR_FORMULARIO && <section className="card bib-form">
        <label className="l" htmlFor="bib-url" style={{ marginTop: 0 }}>Enlace del syllabus (Google Docs)</label>
        <div className="bib-fila">
          {conUrl.length > 0 && (
            <select aria-label="Syllabus de la plataforma" value={proyecto}
              onChange={(e) => { setProyecto(e.target.value); const s = conUrl.find((x) => x.id === e.target.value); if (s) setUrl(s.syllabusUrl) }}>
              <option value="">Otro enlace…</option>
              {conUrl.map((s) => <option key={s.id} value={s.id}>{s.curso}</option>)}
            </select>
          )}
          <input id="bib-url" type="text" value={url} onChange={(e) => { setUrl(e.target.value); setProyecto('') }} placeholder="https://docs.google.com/document/d/…" />
          <button className="btn" disabled={creando} onClick={crear}>{creando ? 'Enviando…' : 'Leer la bibliografía'}</button>
        </div>
        <p className="help">El documento debe permitir la lectura a cualquier persona con el enlace. Tarda unos minutos: puede dejar esta pantalla abierta.</p>
        {(!resumen || !resumen.length) && trabajos.length > 0 && (
          <div className="bib-hist">
            <span>Lecturas anteriores</span>
            <div>
              {trabajos.slice(0, 6).map((t) => (
                <button key={t.id} className={t.id === activo ? 'on' : ''} aria-pressed={t.id === activo} onClick={() => { setActivo(t.id); setRes(null); setAviso('') }}>
                  <b>{new Date(t.creado).toLocaleDateString()}</b><small>{t.total} fuentes</small>
                </button>
              ))}
            </div>
          </div>
        )}
      </section>}

      {!fijo && errorLista && <ErrorCarga texto="No se pudo cargar la lista de lecturas." onReintentar={cargarLista} />}
      {!fijo && resumen && resumen.length > 0 && <BuscarReferencias />}

      {!fijo && resumen && resumen.length > 0 && (() => {
        const personas = [...new Set(resumen.map((r) => r.responsable))].sort((a, b) => a.localeCompare(b))
        const qq = qLect.trim().toLowerCase()
        const filas = resumen.filter((r) => (persona === 'todas' || r.responsable === persona) && (!qq || ((r.curso || 'sin syllabus vinculado') + ' ' + r.responsable + ' ' + (r.programa || '')).toLowerCase().includes(qq)))
        const ini = (n) => (n || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0].toUpperCase()).join('')
        const ESTADO = { listo: ['ok', 'Completa'], procesando: ['warn', 'Leyendo…'], pendiente: ['warn', 'En cola'], error: ['bad', 'Con error'] }
        return (
          <section className="card bib-lecturas" aria-label="Lecturas por syllabus">
            <div className="bib-lec-cab">
              <div><h2>Lecturas por syllabus</h2><p className="help">Cada lectura de bibliografía, con quién la montó y el syllabus al que quedó vinculada. Pulse una fila para ver sus referencias.</p></div>
              <button type="button" className="btn sec sm" onClick={descargarInforme} disabled={generando} aria-busy={generando} title="Excel con las referencias de cada syllabus; siempre trae lo último montado">{generando ? <><span className="bib-spin bib-spin-s" aria-hidden="true" /> Generando Excel…</> : 'Descargar Excel'}</button>
              <label className="pl2-busca"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M20 20l-4-4" /></svg>
                <input aria-label="Buscar una lectura" placeholder="Buscar syllabus o persona" value={qLect} onChange={(e) => setQLect(e.target.value)} /></label>
              <select aria-label="Persona" value={persona} onChange={(e) => setPersona(e.target.value)}>
                <option value="todas">Todas las personas</option>
                {personas.map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </div>
            <div className="bib-lec-tabla">
              <div className="bib-lec-min">
                <div className="bib-lec-fila bib-lec-th"><span>Syllabus</span><span>Montado por</span><span>Referencias</span><span>Estado</span></div>
                {filas.map((r) => {
                  const [cls, txt] = ESTADO[r.estado] || ['', r.estado]
                  return (
                    <div key={r.id} className="bib-lec-item">
                    <button className={'bib-lec-fila' + (r.id === activo ? ' on' : '')} aria-pressed={r.id === activo}
                      onClick={() => { setActivo(r.id); setRes(null); setAviso(''); window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' }) }}>
                      <span className="bib-lec-nom"><b>{r.curso || r.syllabus_titulo || 'Sin syllabus vinculado'}</b><small>{r.programa && r.programa !== 'Sin programa' ? r.programa + ' · ' : ''}{new Date(r.creado).toLocaleString()}</small></span>
                      <span className="sg2-resp"><span className="sg2-av" aria-hidden="true">{ini(r.responsable)}</span><span><b>{r.responsable}</b><small>{r.correo}</small></span></span>
                      <span className="bib-lec-cifras">
                        <em title="Leídas completas" className="c-ok">{r.leidas} leídas</em>
                        {r.parciales > 0 && <em title="Solo la cita" className="c-par">{r.parciales} solo cita</em>}
                        {r.sin_acceso > 0 && <em title="Sin acceso" className="c-mal">{r.sin_acceso} sin acceso</em>}
                        {r.omitidas > 0 && <em title="Omitidas" className="c-omi">{r.omitidas} omitidas</em>}
                        <small>de {r.total}</small>
                      </span>
                      <span><span className={'pill ' + cls}>{txt}</span></span>
                    </button>
                    {(!yo || yo.permisos.includes('proyectos.ver_todos') || r.correo === yo.correo) && <button type="button" className="bib-lec-borrar" title="Borrar esta lectura" aria-label={'Borrar la lectura ' + (r.curso || 'sin syllabus vinculado')} onClick={() => borrar(r.id, r.curso)}>
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 11v5M14 11v5" /></svg>
                    </button>}
                    </div>
                  )
                })}
                {filas.length === 0 && <div className="db2-vacio">No hay lecturas con ese filtro.</div>}
              </div>
            </div>
          </section>
        )
      })()}

      {error && <div className="msg bad" role="alert" ref={refError}>{error}</div>}
      {aviso && <div className="msg info" role="status">{aviso}</div>}
      {errorArranque && <ErrorCarga texto={'No se pudo empezar a leer la bibliografía. ' + (errorArranque === 'Error interno' ? 'Vuelva a intentarlo en unos minutos.' : errorArranque)} onReintentar={() => setIntento((n) => n + 1)} />}
      {errorSondeo && <div className="msg warn" role="alert">{errorSondeo}</div>}
      {fijo && !d && !errorArranque && !error && !errorSondeo && (
        <div className="bib-leyendo" role="status">
          <span className="bib-spin" aria-hidden="true" />
          <div className="bib-ley-tx"><b>Empezando a leer la bibliografía…</b><small>Puede tardar unos segundos.</small></div>
        </div>
      )}

      {d && (
        <>
          <div className="stats" style={fijo ? { display: 'none' } : undefined}>
            <div className="card st"><b>{d.total}</b><span>Referencias</span></div>
            <div className="card st"><b>{leidas}</b><span>Leídas completas</span></div>
            <div className="card st"><b>{d.fuentes.filter((f) => f.estado === 'parcial').length}</b><span>Solo la cita</span></div>
            <div className="card st"><b>{d.fuentes.filter((f) => f.estado === 'sin_acceso' || f.estado === 'error').length}</b><span>Sin acceso</span></div>
          </div>
          {(d.estado === 'pendiente' || d.estado === 'procesando') && (
            <div className="bib-leyendo" role="status">
              <span className="bib-spin" aria-hidden="true" />
              <div className="bib-ley-tx"><b>Leyendo las referencias…</b><small>{hecho} de {d.total} · puede dejar esta pantalla abierta</small></div>
              <span className="bib-ley-pct">{d.total ? Math.round(hecho / d.total * 100) : 0}%</span>
              <div className="bar bib-ley-bar"><i style={{ width: (d.total ? hecho / d.total * 100 : 0) + '%' }} /></div>
            </div>
          )}
          {d.estado === 'error' && <div className="msg bad">El trabajo se detuvo: {d.detalle || 'error inesperado'}. Puede volver a leer la bibliografía.</div>}

          {d.estado === 'listo' && fijo && (porCargar.length > 0 ? (
            <section className="bib-faltan" style={{ margin: '6px 0 14px' }}>
              <div className="bib-resumen">
                <div><b>{aUsar}</b><span>referencias</span></div>
                <div><b>{aUsar - porCargar.length}</b><span>ya leídas</span></div>
                <div className="pend"><b>{porCargar.length}</b><span>por cargar</span></div>
              </div>
              <h3 style={{ margin: '14px 0 2px' }}>Descargue y suba {porCargar.length === 1 ? 'este documento' : 'estos ' + porCargar.length + ' documentos'}</h3>
              <p className="help" style={{ marginTop: 0 }}>El programa no pudo leerlos solo. Para cada uno: abra el enlace, descargue el archivo (PDF, Word o página guardada) y súbalo. Cuando no quede ninguno, podrá continuar.</p>
              {porCargar.map((f) => (
                <article key={f.id} className="bib-tarjeta">
                  <div className="bib-num">{f.orden}</div>
                  <div className="bib-cuerpo">
                    <p className="bib-ref">{f.referencia_apa ? <Apa t={f.referencia_apa} /> : f.entrada_cruda}</p>
                    <p className="bib-meta">{f.unidad ? 'Unidad ' + f.unidad : ''}{f.categoria ? (f.unidad ? ' · ' : '') + (f.categoria === 'basica' ? 'Bibliografía básica' : 'Bibliografía complementaria') : ''}</p>
                    <div className="bib-pasos">
                      <div className="bib-paso"><i>1</i>{enlaceDe(f) ? <a className="btn sec sm" href={enlaceDe(f)} target="_blank" rel="noopener noreferrer">Abrir y descargar</a> : <span className="help" style={{ margin: 0 }}>Sin enlace en el syllabus: consiga el documento por otro medio</span>}</div>
                      <div className="bib-paso"><i>2</i>
                        <label className="btn sm" style={{ cursor: 'pointer' }}>{subiendo === f.id ? 'Leyendo…' : 'Subir archivo'}
                          <input type="file" accept=".pdf,.docx,.html,.htm,application/pdf" hidden disabled={subiendo === f.id} onChange={(e) => { subir(f, e.target.files[0]); e.target.value = '' }} />
                        </label>
                      </div>
                    </div>
                    <div className="bib-omitir">
                      <span>¿No se puede descargar? Por ejemplo, si pide pago o inicio de sesión.</span>
                      <button className="btn sec sm" type="button" onClick={() => omitir(f, true)}>Omitir esta referencia</button>
                    </div>
                  </div>
                </article>
              ))}
            </section>
          ) : (
            <div className="msg ok" role="status" style={{ margin: '14px 0' }}><b>Bibliografía completa.</b> Las {aUsar} referencias con documento están leídas y citadas. Ya puede continuar con el siguiente paso.</div>
          ))}
          {d.estado === 'listo' && fijo && omitidas.length > 0 && (
            <section className="bib-omitidas" aria-label="Referencias omitidas">
              <h3>{omitidas.length === 1 ? 'Se omitirá 1 referencia' : 'Se omitirán ' + omitidas.length + ' referencias'}</h3>
              <p className="help">Sin documento o sin ruta para conseguirlo (no traen enlace, o usted marcó que no se pueden descargar): se dejan fuera de la creación de unidades.</p>
              <ul>
                {omitidas.map((f) => (
                  <li key={f.id}>
                    <span className="bib-num">{f.orden}</span>
                    <div><p className="bib-ref">{f.referencia_apa ? <Apa t={f.referencia_apa} /> : f.entrada_cruda}</p>
                      <small>{f.unidad ? 'Unidad ' + f.unidad : ''}{f.categoria ? (f.unidad ? ' · ' : '') + (f.categoria === 'basica' ? 'Bibliografía básica' : 'Bibliografía complementaria') : ''}</small></div>
                    {esManual(f)
                      ? <button className="btn sec sm" type="button" onClick={() => omitir(f, false)}>Incluir de nuevo</button>
                      : <span className="pill">Omitida · sin enlace</span>}
                  </li>
                ))}
              </ul>
            </section>
          )}
          {d.estado === 'listo' && fijo && <div className="row" style={{ margin: '0 0 8px' }}><button className="btn sec sm" onClick={releer}>Volver a leer toda la bibliografía</button></div>}
          <Envoltura className={fijo ? 'bib-todo' : undefined}>
          {fijo && <summary>Ver todo lo extraído y lo que decía el syllabus ({d.fuentes.length} referencias)</summary>}
          <div className="row" style={{ margin: '14px 0', alignItems: 'center' }}>
            <button className="btn" disabled={d.estado !== 'listo'} onClick={copiar}>Copiar bibliografía (APA 7)</button>
            <div className="seg" role="tablist" aria-label="Filtro">
              {[['todas', 'Todas'], ['leidas', 'Leídas'], ['otras', 'Sin texto']].map(([k, n]) => <button key={k} role="tab" aria-selected={filtro === k} className={filtro === k ? 'on' : ''} onClick={() => setFiltro(k)}>{n}</button>)}
            </div>
            <form className="row" onSubmit={buscar} style={{ marginLeft: 'auto', alignItems: 'center' }}>
              <span className="bib-q"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5" /><path d="M16 16l4.5 4.5" /></svg>
                <input type="text" aria-label="Buscar en el texto de todas las fuentes" placeholder="Buscar en el texto leído…" value={q} onChange={(e) => setQ(e.target.value)} /></span>
              <button className="btn sec sm" type="submit">Buscar</button>
            </form>
          </div>

          {res && (
            <section className="card" style={{ marginBottom: 14 }}>
              <h2 style={{ marginTop: 0 }}>{res.length ? res.length + ' resultados para «' + q + '»' : 'Sin resultados para «' + q + '»'}</h2>
              {res.map((x, i) => (
                <div key={i} className="bib-res">
                  <p dangerouslySetInnerHTML={{ __html: String(x.fragmento || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/&lt;b>/g, '<b>').replace(/&lt;\/b>/g, '</b>') }} />
                  <small><b>{x.cita}</b> · {x.formato === 'pdf' ? 'página' : 'bloque'} {x.pagina}</small>
                </div>
              ))}
              <button className="btn sec sm" onClick={() => setRes(null)}>Cerrar resultados</button>
            </section>
          )}

          <div className="card bib-tabla-caja" style={{ padding: 0, overflowX: 'auto' }}>
            <table className="sg-tabla bib-tabla"><colgroup><col style={{ width: 118 }} /><col /><col style={{ width: 96 }} /><col style={{ width: 132 }} /><col style={{ width: 168 }} /></colgroup>
              <thead><tr><th>#</th><th>Referencia (APA 7)</th><th>Tipo</th><th>Estado</th><th>Texto leído</th></tr></thead>
              <tbody>
                {fuentes.map((f) => {
                  const [cl, tx] = ESTADO[f.estado] || ESTADO.pendiente
                  const pag = f.documentos.filter((x) => x.estado === 'extraido').reduce((a, x) => a + (x.num_paginas || 0), 0)
                  return (
                    <tr key={f.id}>
                      <td><span className="bib-n">{f.orden}</span><small className="bib-u">{f.unidad ? 'U' + f.unidad : ''}{f.categoria ? (f.categoria === 'basica' ? ' · básica' : ' · compl.') : ''}</small></td>
                      <td>
                        {f.referencia_apa ? <Apa t={f.referencia_apa} /> : <span className="help">{f.entrada_cruda}</span>}
                        <div className="bib-acc">
                          {f.cita_apa && <span className="bib-cita">{f.cita_apa}</span>}
                          {f.cita_apa && <button className="lnk" onClick={() => copiarCita(f)}>Copiar cita</button>}
                          <button className="lnk bib-det-bt" aria-expanded={abierta === f.id} onClick={() => setAbierta(abierta === f.id ? null : f.id)}>{abierta === f.id ? 'Ocultar detalle' : 'Ver detalle'}</button>
                        </div>
                        {abierta === f.id && (
                          <div className="bib-det">
                            <div className="bib-comp">
                              <div><h4>Lo que decía el syllabus</h4><p>{f.entrada_cruda}</p></div>
                              <div>
                                <h4>Lo que se extrajo</h4>
                                <dl>
                                  <dt>Título</dt><dd>{f.titulo || '—'}</dd>
                                  <dt>Autores</dt><dd>{(f.autores || []).map((a) => (a.nombres ? a.apellido + ', ' + a.nombres : a.apellido)).join('; ') || '—'}</dd>
                                  <dt>Año</dt><dd>{f.anio || 's. f.'}</dd>
                                  <dt>Tipo</dt><dd>{TIPO[f.tipo] || f.tipo}</dd>
                                  <dt>Publicación</dt><dd>{[f.publicacion, f.volumen && 'vol. ' + f.volumen, f.numero && 'n.º ' + f.numero, f.paginas && 'págs. ' + f.paginas].filter(Boolean).join(', ') || f.editorial || '—'}</dd>
                                  <dt>DOI / enlace</dt><dd>{f.doi ? 'https://doi.org/' + f.doi : (enlaceDe(f) || '—')}</dd>
                                  <dt>Idioma</dt><dd>{f.idioma || '—'}</dd>
                                </dl>
                              </div>
                            </div>
                            {f.estado_detalle && <p><b>Notas de la lectura:</b> {f.estado_detalle}</p>}
                            <p><b>Metadatos de:</b> {f.fuente_datos || '—'}</p>
                            {f.documentos.map((x) => (
                              <p key={x.id}><b>{x.formato.toUpperCase()}</b> · {x.estado === 'extraido' ? (x.num_paginas || 0) + (x.formato === 'pdf' ? ' páginas' : ' bloques') + ' · ' + Math.round((x.num_caracteres || 0) / 1000) + ' mil caracteres' : 'error: ' + (x.error || '')} · <a href={x.url} target="_blank" rel="noopener noreferrer">abrir origen</a>{x.estado === 'extraido' && x.num_caracteres > 0 && <> · <button className="lnk" onClick={() => setLector({ doc: x, fuente: f })}>leer el texto</button></>}</p>
                            ))}
                          </div>
                        )}
                      </td>
                      <td>{TIPO[f.tipo] || f.tipo}</td>
                      <td><span className={'pill ' + cl}>{tx}</span></td>
                      <td>{pag ? <><span className="bib-pags"><b>{pag}</b> págs./bloques</span><button className="btn sm" onClick={() => { const dd = f.documentos.filter((x) => x.estado === 'extraido' && x.num_caracteres > 0).sort((a, b) => (b.formato === 'pdf') - (a.formato === 'pdf') || b.num_caracteres - a.num_caracteres)[0]; if (dd) setLector({ doc: dd, fuente: f }) }}>Leer el texto</button></> : '—'}
                        {f.estado !== 'resuelta' && (
                          <div className="bib-sube">
                            <label className="btn sec sm" style={{ cursor: 'pointer' }}>{subiendo === f.id ? 'Leyendo…' : 'Subir archivo'}
                              <input type="file" accept=".pdf,.docx,.html,.htm,application/pdf" hidden disabled={subiendo === f.id} onChange={(e) => { subir(f, e.target.files[0]); e.target.value = '' }} />
                            </label>
                          </div>
                        )}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          </Envoltura>
        </>
      )}
      </div>
      {lector && <Lector doc={lector.doc} fuente={lector.fuente} onCerrar={() => setLector(null)} onAviso={setAviso} />}
      {dialogo}
      {!d && !error && !fijo && !(puedeCambiar && pestana === 'urls') && (
        <ol className="bib-pasos3">
          <li><i>1</i><b>Pegue el enlace</b><span>Del syllabus en Google Docs, con lectura para cualquiera que tenga el enlace.</span></li>
          <li><i>2</i><b>Leemos cada fuente</b><span>Se descarga el PDF o la página y se guarda el texto completo, página por página.</span></li>
          <li><i>3</i><b>Revise y copie</b><span>Verá cada referencia con su cita y la bibliografía completa en APA 7.</span></li>
        </ol>
      )}
    </div>
  )
}
