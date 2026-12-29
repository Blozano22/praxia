import { useEffect, useRef, useState } from 'react'
import { api, apiArchivo, conPropietario } from '../lib/api.js'
import { Pieza, bajar, idDoc } from './PiezaMoodle.jsx'
import './presentaciones-moodle.css'

// Fase 3 de «Matrices y H5P»: la presentación de cada tema del curso, leída del documento «Temas».
// El servidor la arma (/api/presentaciones-moodle/curso/:id); aquí se elige el nivel, se completan los textos y se descarga.
// El enlace y el nivel se guardan por curso, y lo escrito a mano por curso y documento, en este navegador; el documento no se toca.
const NIVELES = [['tecnologico', 'Tecnológico'], ['profesional', 'Profesional'], ['especializacion', 'Especialización'], ['doctorado', 'Doctorado']]
const PASOS = ['Encontrarás', 'Luego', 'Finalmente']
const TRES = [0, 1, 2]

const memoria = new Map() // respaldo para cambiar de fase sin perder nada cuando no hay localStorage
const guardado = {
  leer: (k) => { try { const v = localStorage.getItem(k); if (v) return JSON.parse(v) } catch { /* sin almacenamiento */ } return memoria.get(k) || {} },
  poner: (k, v) => { memoria.set(k, v); try { localStorage.setItem(k, JSON.stringify(v)) } catch { /* sin almacenamiento */ } }
}

// Lo escrito queda por documento (porDoc[id][clave]); lo guardado antes pertenecía al documento de «url».
const porDocumento = ({ cambios, ...d }) => (cambios && idDoc(d.url) ? { ...d, porDoc: { [idDoc(d.url)]: cambios, ...d.porDoc } } : d)
const escritos = (d, url) => (d.porDoc || {})[idDoc(url)] || {}

// Campos editables, como clave plana: titulo, intro, s0.titulo, s0.reverso, estrategia, p0, aplicacion.
const original = (t, k) => {
  const sub = /^s(\d)\.(\w+)$/.exec(k)
  if (sub) return ((t.subtemas || [])[sub[1]] || {})[sub[2]] || ''
  const paso = /^p(\d)$/.exec(k)
  if (paso) return (t.pasos || [])[paso[1]] || ''
  return t[k] || ''
}
// plano → forma que espera el servidor; los pasos van los tres (los no escritos, con su texto del documento).
const aCambio = (t, plano) => {
  if (!plano) return undefined
  const c = {}
  for (const k of ['titulo', 'intro', 'estrategia', 'aplicacion']) if (k in plano) c[k] = plano[k]
  if (Object.keys(plano).some((k) => k[0] === 's' && k[2] === '.')) {
    c.subtemas = TRES.map((i) => Object.fromEntries(['titulo', 'reverso'].filter((x) => 's' + i + '.' + x in plano).map((x) => [x, plano['s' + i + '.' + x]])))
  }
  if (TRES.some((i) => 'p' + i in plano)) c.pasos = TRES.map((i) => plano['p' + i] ?? original(t, 'p' + i))
  return c
}

const SECCIONES = [
  ['Presentación', [['titulo', 'Título del tema', 1], ['intro', 'Introducción', 4]]],
  ...TRES.map((i) => ['Subtema ' + (i + 1), [['s' + i + '.titulo', 'Título', 1], ['s' + i + '.reverso', 'Reverso de la tarjeta', 3]]]),
  ['Cómo aprenderá', [['estrategia', 'Estrategia', 3], ...TRES.map((i) => ['p' + i, 'Paso ' + (i + 1), 2, 'Empieza por «' + PASOS[i] + '».']), ['aplicacion', 'Aplicación (opcional)', 3, '', true]]]
]

// Qué pasó con la copia en Drive que hace el servidor.
const AVISO_DRIVE = {
  sin_configurar: 'No se guardó en Drive: falta la dirección «Guardar en Drive» en «Conexión n8n». Descargue el ZIP.',
  sin_carpeta: 'No se guardó en Drive: este curso no tiene una carpeta de Drive en Praxia.',
  sin_permiso: 'No se guardó en Drive: allí solo guardan el dueño del curso, la administración o el diseñador asignado.',
  error: 'No se pudo guardar en Drive. Descargue el ZIP o vuelva a intentarlo'
}

function ResultadoDrive({ r }) {
  if (!r) return null
  const abrir = r.url && <a href={r.url} target="_blank" rel="noopener noreferrer">Abrir en Drive</a>
  if (r.estado === 'guardado') return <div className="pm-msg ok" role="status">Se guardaron {r.guardados} de {r.total} temas en Drive. {abrir}</div>
  if (r.estado === 'parcial') return <div className="pm-msg warn" role="status">Se guardaron {r.guardados} de {r.total} temas en Drive. No se guardaron: {r.fallidos.join(', ')}. Vuelva a intentarlo. {abrir}</div>
  return <div className="pm-msg warn" role="status">{AVISO_DRIVE[r.estado] || AVISO_DRIVE.error}{r.estado === 'error' ? (r.detalle ? ' (' + r.detalle + ').' : '.') : ''}</div>
}

export default function PresentacionTemaCurso({ s, propietario }) {
  const clave = 'pt:' + (propietario || '') + ':' + s.id
  const [datos, setDatos] = useState(() => porDocumento(guardado.leer(clave))) // { url, nivel (solo si se eligió a mano), porDoc }
  const [campoUrl, setCampoUrl] = useState(datos.url || '')
  const [doc, setDoc] = useState(null) // lo que devolvió «analizar», con la url con la que se leyó
  const [sel, setSel] = useState('')
  const [vista, setVista] = useState(null) // { de, html }
  const [revision, setRevision] = useState({}) // estado de cada tema ya revisado con sus textos
  const [modo, setModo] = useState('textos')
  const [ocupado, setOcupado] = useState('')
  const [error, setError] = useState('')
  const [errorVista, setErrorVista] = useState('')
  const [hecho, setHecho] = useState('')
  const [drive, setDrive] = useState(null) // resultado de «Guardar en Drive»
  const datosRef = useRef(datos)
  const lectura = useRef(0)
  const revisiones = useRef(new Map()) // revisión en espera o en curso de cada tema
  const deActual = useRef('')

  const guardar = (parte) => {
    const nuevo = { ...datosRef.current, ...parte }
    datosRef.current = nuevo; setDatos(nuevo); guardado.poner(clave, nuevo)
  }
  const ruta = (que) => conPropietario('/presentaciones-moodle/curso/' + encodeURIComponent(s.id) + '/' + que, propietario)
  const cambios = escritos(datos, doc && doc.url)
  const nivel = datos.nivel || (doc && doc.nivel) || ''
  const previa = (url, n, t) => api('POST', ruta('vista-previa'), { url, nivel: n, clave: t.clave, cambios: aCambio(t, escritos(datosRef.current, url)[t.clave]) })
  const anotar = (k, r) => setRevision((p) => ({ ...p, [k]: { estado: r.estado, faltan: r.faltan || [], avisos: r.avisos || [] } }))

  const leer = async (url) => {
    const turno = ++lectura.current
    setOcupado('leer'); setError(''); setHecho(''); setDrive(null); setErrorVista('')
    try {
      const d = await api('POST', ruta('analizar'), { url })
      if (turno !== lectura.current) return
      guardar({ url })
      setDoc({ ...d, url }); setRevision({}); setVista(null)
      setSel((x) => (d.temas.some((t) => t.clave === x) ? x : (d.temas[0] || {}).clave || ''))
      // los temas con textos escritos se revisan de nuevo, para que la lista no muestre faltantes ya resueltos
      const n = datosRef.current.nivel || d.nivel
      if (n) for (const t of d.temas.filter((x) => escritos(datosRef.current, url)[x.clave])) {
        const r = await previa(url, n, t).catch(() => null)
        if (turno !== lectura.current) return
        if (r) anotar(t.clave, r)
      }
    } catch (e) { if (turno === lectura.current) setError(e.message || 'No se pudo leer el documento.') }
    if (turno === lectura.current) setOcupado('')
  }
  useEffect(() => {
    if (idDoc(datosRef.current.url)) leer(datosRef.current.url)
    return () => { lectura.current++ }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const actual = doc && doc.temas.find((t) => t.clave === sel)
  // La vista previa se rearma al cambiar de tema, de nivel o de texto (con una pausa mientras se escribe).
  const de = actual && nivel ? doc.url + '|' + nivel + '|' + sel : ''
  const escrito = JSON.stringify(cambios[sel] || null)
  deActual.current = de
  // Cambiar de tema no cancela la revisión del anterior: solo la reemplaza otra del mismo tema.
  useEffect(() => {
    if (!de) return
    const k = sel, turno = lectura.current, tarea = {}
    const vigente = () => turno === lectura.current && revisiones.current.get(k) === tarea
    clearTimeout((revisiones.current.get(k) || {}).espera)
    revisiones.current.set(k, tarea)
    tarea.espera = setTimeout(async () => {
      try {
        const r = await previa(doc.url, nivel, actual)
        if (!vigente()) return
        anotar(k, r)
        if (deActual.current === de) { setVista({ de, html: r.html }); setErrorVista('') }
      } catch (e) { if (vigente() && deActual.current === de) setErrorVista(e.message || 'No se pudo armar la vista previa.') }
    }, 600)
  }, [de, escrito, doc]) // eslint-disable-line react-hooks/exhaustive-deps

  // Con más de 3 subtemas en el documento, un título igual al original también cuenta como elegido.
  const elegible = (k) => Boolean(actual && actual.eligeSubtemas) && /^s\d\.titulo$/.test(k)
  const escribir = (k, v, restaurar = false) => {
    const todos = { ...escritos(datosRef.current, doc.url) }
    const plano = { ...(todos[sel] || {}) }
    if (restaurar || (v === original(actual, k) && !elegible(k))) delete plano[k]; else plano[k] = v
    if (Object.keys(plano).length) todos[sel] = plano; else delete todos[sel]
    guardar({ porDoc: { ...datosRef.current.porDoc, [idDoc(doc.url)]: todos } }); setHecho(''); setDrive(null)
  }

  const pedido = () => ({ url: doc.url, nivel, cambios: Object.fromEntries(doc.temas.filter((t) => cambios[t.clave]).map((t) => [t.clave, aCambio(t, cambios[t.clave])])) })
  const aDrive = async () => {
    setOcupado('drive'); setError(''); setHecho(''); setDrive(null)
    try {
      setDrive(await api('POST', ruta('drive'), pedido(), { espera: 10 * 60000 }))
    } catch (e) { setError(e.message || 'No se pudo guardar en Drive.') }
    setOcupado('')
  }

  const zip = async () => {
    setOcupado('zip'); setError(''); setHecho(''); setDrive(null)
    try {
      const nombre = 'Presentaciones - ' + (doc.curso || 'curso').slice(0, 80) + '.zip'
      bajar(await apiArchivo(ruta('zip'), pedido()), nombre, 'application/zip')
      setHecho('Descargado ' + nombre)
    } catch (e) { setError(e.message || 'No se pudo descargar.') }
    setOcupado('')
  }

  const estadoDe = (t) => revision[t.clave] || { estado: t.estado, faltan: t.faltan || [], avisos: [] }
  const temas = doc ? doc.temas : []
  const listos = temas.filter((t) => estadoDe(t).estado === 'listo').length
  const est = actual ? estadoDe(actual) : null
  const tituloDe = (t) => (cambios[t.clave] && cambios[t.clave].titulo) || t.titulo || 'Sin título'
  const avisos = [...((doc && doc.avisos) || []), ...((est && est.avisos) || [])]

  return (
    <section className="pt" aria-label="Presentación de tema">
      <form className="card pm-form" onSubmit={(e) => { e.preventDefault(); leer(campoUrl.trim()) }} noValidate>
        <div className="pm-campo pm-url">
          <label htmlFor="pt-url">Documento «Temas» (Google Docs)</label>
          <input id="pt-url" type="url" inputMode="url" value={campoUrl} onChange={(e) => setCampoUrl(e.target.value)} placeholder="https://docs.google.com/document/d/…" aria-invalid={!!campoUrl.trim() && !idDoc(campoUrl)} />
          <small className="pm-ayuda">Compártalo como «Cualquier persona con el enlace».</small>
        </div>
        <div className="pm-campo pm-campo-nivel">
          <label htmlFor="pt-nivel">Nivel de formación</label>
          <select id="pt-nivel" value={nivel} onChange={(e) => { guardar({ nivel: e.target.value }); setDrive(null) }} disabled={!doc}>
            <option value="" disabled>{doc ? 'Elija el nivel' : 'Lea primero el documento'}</option>
            {NIVELES.map(([id, nombre]) => <option key={id} value={id}>{nombre}</option>)}
          </select>
          <small className="pm-ayuda">Se propone el del curso.</small>
        </div>
        <button type="submit" className="btn pm-leer" disabled={!idDoc(campoUrl) || !!ocupado}>{ocupado === 'leer' ? <><span className="pm-gira" aria-hidden="true" />Leyendo…</> : 'Leer documento'}</button>
      </form>

      {error && <div className="pm-msg bad" role="alert">{error}</div>}
      {avisos.length > 0 && <div className="pm-msg warn" role="status">{avisos.join(' · ')}</div>}

      {doc && (
        <>
          <div className="pm-barra">
            <div className="pm-barra-tt">
              <b>{doc.curso || 'Curso sin nombre'}</b>
              <span><span className="pm-num">{temas.length}</span> temas · <span className="pm-num">{listos}</span> listos</span>
            </div>
            <button type="button" className="pm-b pri" onClick={zip} disabled={!listos || !nivel || !!ocupado}>{ocupado === 'zip' ? 'Preparando…' : 'Descargar ZIP'}</button>
            <button type="button" className="pm-b pri" onClick={aDrive} disabled={!listos || !nivel || !!ocupado}>{ocupado === 'drive' ? 'Guardando…' : 'Guardar en Drive'}</button>
          </div>
          <p className="pt-nota">{hecho ? hecho + '. ' : ''}«Guardar en Drive» deja un HTML por tema listo en la subcarpeta «Presentación de tema» de la carpeta del curso.</p>
          <ResultadoDrive r={drive} />

          <div className="pt-cols">
            <nav className="pm-nav" aria-label="Temas del documento">
              {[...new Set(temas.map((t) => t.unidad))].map((u) => (
                <section key={u} className="pm-un">
                  <h3 className="pm-un-cab">Unidad {u}</h3>
                  <ul>
                    {temas.filter((t) => t.unidad === u).map((t) => {
                      const e = estadoDe(t), ok = e.estado === 'listo'
                      return (
                        <li key={t.clave}>
                          <button type="button" className={'pm-item' + (t.clave === sel ? ' on' : '')} aria-current={t.clave === sel ? 'true' : undefined} onClick={() => setSel(t.clave)}>
                            <i className={'pm-ic ' + (ok ? 'ok' : 'mal')} aria-hidden="true">{ok ? '✓' : '!'}</i>
                            <span className="pm-item-tx">
                              <small>Tema {t.tema} · {ok ? 'listo' : 'incompleto'}</small>
                              <b>{tituloDe(t)}</b>
                              {e.faltan.length > 0 && <span className="pt-falta">Falta: {e.faltan.join(', ')}</span>}
                            </span>
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                </section>
              ))}
            </nav>

            <div className="pm-centro">
              <div className="pm-centro-cab">
                <div className="pm-centro-tt">
                  <small>{actual ? 'Unidad ' + actual.unidad + ' · Tema ' + actual.tema : 'Tema'}</small>
                  <b>{actual ? tituloDe(actual) : 'Elija un tema'}</b>
                </div>
                <div className="pm-seg" role="tablist" aria-label="Qué ver del tema">
                  {[['textos', 'Textos'], ['vista', 'Vista previa']].map(([k, t]) => (
                    <button key={k} type="button" role="tab" aria-selected={modo === k} className={modo === k ? 'on' : ''} onClick={() => setModo(k)}>{t}</button>
                  ))}
                </div>
              </div>
              {errorVista && <div className="pm-notas"><p className="bad" role="alert">{errorVista}</p></div>}
              {modo === 'textos' && actual && (
                <div className="pm-textos">
                  <div className="pm-textos-cab"><p>Complete o corrija los textos. Se guardan en este navegador y <b>no cambian el documento</b>.</p></div>
                  {SECCIONES.map(([titulo, campos]) => (
                    <section key={titulo} className="pm-sec">
                      <div className="pm-sec-t"><h4>{titulo}</h4></div>
                      {campos.map(([k, etiqueta, filas, ayuda, opcional]) => {
                        const plano = cambios[sel] || {}
                        const editado = k in plano
                        const v = editado ? plano[k] : original(actual, k)
                        const vacio = !opcional && !v.trim()
                        const id = 'pt-c-' + k.replace('.', '-')
                        return (
                          <div key={k} className={'pm-campo-tx' + (vacio ? ' mal' : '') + (editado ? ' editado' : '')}>
                            <div className="pm-campo-fila">
                              <label htmlFor={id}>{etiqueta}</label>
                              {editado && <button type="button" className="pm-restaurar" onClick={() => escribir(k, original(actual, k), true)} aria-label={'Restaurar «' + etiqueta + '» de «' + titulo + '» como está en el documento'}>Restaurar</button>}
                              {!editado && elegible(k) && v && <button type="button" className="pm-restaurar" onClick={() => escribir(k, v)} aria-label={'Usar tal cual «' + etiqueta + '» de «' + titulo + '»'}>Usar tal cual</button>}
                            </div>
                            <textarea id={id} rows={filas} maxLength={3000} value={v} onChange={(e) => escribir(k, e.target.value)} aria-describedby={ayuda || vacio ? id + '-a' : undefined} aria-invalid={vacio || undefined} spellCheck="true" lang="es" />
                            {(ayuda || vacio) && <small id={id + '-a'} className="pm-campo-ayuda">{[vacio && 'Falta: escriba el texto.', ayuda].filter(Boolean).join(' ')}</small>}
                          </div>
                        )
                      })}
                    </section>
                  ))}
                </div>
              )}
              {/* La pieza solo se monta al verla: oculta no tiene ancho con el que dibujarse */}
              {(modo === 'vista' || !actual) && (
                <div className="pm-escena">
                  {vista && vista.de === de ? <Pieza key={de} html={vista.html} titulo={actual ? tituloDe(actual) : sel} />
                    : <div className="pm-vacio">{!nivel ? 'Elija el nivel de formación para ver la pieza.' : de && !errorVista ? <><span className="pm-gira grande" aria-hidden="true" />Armando la vista previa…</> : 'Sin vista previa.'}</div>}
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </section>
  )
}
