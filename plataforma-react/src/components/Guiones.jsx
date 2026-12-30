import { useEffect, useState } from 'react'
import { api } from '../lib/api.js'
import EnlaceDoc from './EnlaceDoc.jsx'
import { cargarConfigN8n, leerPruebasPlantillas, mensajeDeError } from '../lib/syllabus.js'
import { descartarError, iniciarGuiones, sincronizar, useTrabajoGuiones } from '../lib/trabajosGuiones.js'
import { IconoAprobar, useConfirmar } from './Confirmar.jsx'
import { guionAPendiente } from '../lib/guionJson.js'
import { FORMACIONES } from '../lib/formaciones.js'

// Formación del curso (Tecnológico, Profesional, Especialización, Doctorado o Educación continua): de ella depende qué plantillas se le asignan. Ningún paso anterior la guarda sola,
// así que se elige aquí (queda en el curso, como «nivel»; el servidor la lee con el mismo texto). Debe ser la misma que dice el documento de la unidad.
export const formacionDe = (s) => { const t = String(((s && s.info) || {}).nivel || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); return /continua\b/.test(t) ? 'educacion-continua' : /tecnolog/.test(t) ? 'tecnologico' : /profesional|licenciatura|pregrado/.test(t) ? 'profesional' : /especializ/.test(t) ? 'especializacion' : /doctor/.test(t) ? 'doctorado' : '' }
// Error al crear los guiones: título claro, motivos en lista y qué hacer. El servidor manda un texto con líneas («título:», «• motivo: G-04 ×3», «acción»);
// aquí solo se parte para mostrarlo (no cambia lo que llega). Un mensaje de una sola línea se muestra como detalle bajo un título general.
function ErrorGuiones({ texto, onReintentar, onDescartar }) {
  const lineas = String(texto || '').split(String.fromCharCode(10)).map((l) => l.trim()).filter(Boolean)
  const motivos = lineas.filter((l) => l.startsWith('•')).map((l) => l.replace(/^•\s*/, ''))
  const otras = lineas.filter((l) => !l.startsWith('•'))
  const estructurado = motivos.length > 0
  const titulo = estructurado ? (otras[0] || '').replace(/:\s*$/, '') : 'No se pudieron crear los guiones'
  const accion = estructurado && otras.length > 1 ? otras[otras.length - 1] : ''
  const detalle = estructurado ? otras.slice(1, accion ? -1 : undefined) : otras
  return (
    <div className="gu-error" role="alert">
      <span className="gu-error-ico" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M12 8v5M12 17h.01" /><path d="M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" /></svg></span>
      <div className="gu-error-cuerpo">
        <b className="gu-error-tit">{titulo}</b>
        {detalle.map((d, i) => <p key={i} className="gu-error-det">{d}</p>)}
        {motivos.length > 0 && (
          <ul className="gu-error-mot">
            {motivos.map((m, i) => {
              const k = m.indexOf(':')
              const texto2 = k > 0 ? m.slice(0, k) : m
              const resto = k > 0 ? m.slice(k + 1).trim() : ''
              const fichas = resto && /×\s*\d/.test(resto) ? resto.split(',').map((x) => x.trim()).filter(Boolean) : null
              return (
                <li key={i}>
                  <span>{texto2}{resto && !fichas ? ': ' + resto : ''}</span>
                  {fichas && <span className="gu-error-fichas">{fichas.map((f) => <em key={f}>{f}</em>)}</span>}
                </li>
              )
            })}
          </ul>
        )}
        {accion && <p className="gu-error-acc">{accion}</p>}
      </div>
      <button type="button" className="btn sec sm gu-error-reint" onClick={onReintentar}>
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7" /></svg>
        Reintentar
      </button>
      {onDescartar && <button type="button" className="lnk" onClick={onDescartar}>Descartar aviso</button>}
    </div>
  )
}

export function FormacionCurso({ s, onCambio, aviso, soloLectura = false }) {
  const actual = formacionDe(s)
  const [editando, setEditando] = useState(false)
  const [borrador, setBorrador] = useState('')
  const [guardada, setGuardada] = useState(false)
  const abierto = !soloLectura && (!actual || editando) // sin formación se pide; con formación solo se cambia si la persona pulsa «Cambiar»
  const nombre = (id) => (FORMACIONES.find((f) => f.id === id) || {}).nombre || ''
  const guardar = () => {
    const f = FORMACIONES.find((x) => x.id === borrador)
    if (!f) return
    onCambio((u) => ({ ...u, info: { ...(u.info || {}), nivel: f.nombre } }))
    setEditando(false); setBorrador(''); setGuardada(true)
    aviso && aviso('Formación del curso guardada: ' + f.nombre)
    setTimeout(() => setGuardada(false), 6000)
  }
  const cancelar = () => { setEditando(false); setBorrador('') }
  return (
    <div className={'gu-formacion' + (actual || soloLectura ? '' : ' falta')} role="group" aria-label="Formación del curso">
      <div className="gu-formacion-tx">
        <b>Formación del curso</b>
        <small>{soloLectura ? 'Con ella se eligen las plantillas de los recursos.' : !actual ? 'Elíjala y guárdela antes de crear los guiones: sin ella no se pueden elegir las plantillas del curso.' : editando ? 'Elija la nueva formación y guarde. Cambiarla cambia las plantillas que se asignan al curso.' : 'Con ella se eligen las plantillas de los recursos. Debe ser la que dice el documento de la unidad.'}</small>
      </div>
      {abierto ? (
        <div className="gu-formacion-acc">
          <div className="cs-seg" role="radiogroup" aria-label="Formación del curso">
            {FORMACIONES.map((f) => <button key={f.id} type="button" role="radio" aria-checked={(borrador || actual) === f.id} className={(borrador || actual) === f.id ? 'on' : ''} onClick={() => setBorrador(f.id === actual ? '' : f.id)}>{f.nombre}</button>)}
          </div>
          <div className="gu-formacion-btn">
            <button type="button" className="btn sm" disabled={!borrador} onClick={guardar}>Guardar formación</button>
            {editando && <button type="button" className="btn sec sm" onClick={cancelar}>Cancelar</button>}
          </div>
        </div>
      ) : (
        <div className="gu-formacion-acc">
          <span className={'gu-formacion-val' + (guardada ? ' nueva' : '')}>{nombre(actual) || 'Sin definir'}{guardada && <em>Guardada</em>}</span>
          {!soloLectura && <button type="button" className="btn sec sm" onClick={() => { setEditando(true); setBorrador('') }}>Cambiar</button>}
        </div>
      )}
    </div>
  )
}

function Contenido({ a }) {
  const g = a.guion || {}
  const rs = [g.presentacion, ...(g.recursos || [])].filter(Boolean)
  if (!rs.length) return <p className="help">Este guion no trae recursos.</p>
  return (
    <div>
      {rs.map((r, i) => (
        <div key={i} style={{ margin: '8px 0 12px' }}>
          <div className="row"><span className="tipo">{r.id}</span><span className="pill">{r.formato}</span></div>
          <b>{r.titulo}</b>
          <ul style={{ margin: '4px 0 0', paddingLeft: 18, fontSize: '.9rem' }}>
            {(r.contenido || []).map((c, k) => <li key={k}><b>{c.rotulo}</b>{c.rotulo ? ': ' : ''}{c.texto}</li>)}
          </ul>
          {r.actividad && <p className="help" style={{ margin: '4px 0 0' }}><b>Actividad: </b>{typeof r.actividad === 'string' ? r.actividad : JSON.stringify(r.actividad)}</p>}
        </div>
      ))}
    </div>
  )
}

function Ico({ d, s = 15 }) {
  return <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>
}
const I_CARPETA = <path d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2z" />
const I_CAPAS = <><path d="M12 3l9 5-9 5-9-5z" /><path d="M3 13l9 5 9-5" /></>
const I_RELOJ = <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>
const I_VISTO = <path d="M5 12.5l4.5 4.5L19 7.5" />
const I_FLECHA = <path d="M6 9l6 6 6-6" />
const I_BLANCO = <><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="5" /><circle cx="12" cy="12" r="1.2" /></>

// Cuando alguien rehace o mueve el documento a mano, el enlace guardado queda viejo: aquí se pega el nuevo.
function CambiarEnlace({ url, onGuardar }) {
  const [editando, setEditando] = useState(false)
  const [valor, setValor] = useState('')
  const [err, setErr] = useState('')
  const guardar = () => {
    const v = valor.trim()
    if (!/^https:\/\/docs\.google\.com\/document\/d\/[A-Za-z0-9_-]+/.test(v)) { setErr('Pegue el enlace de un Google Doc (docs.google.com/document/d/…).'); return }
    onGuardar(v); setEditando(false); setErr('')
  }
  if (!editando) return <button type="button" className="btn sec sm" style={{ marginTop: 8 }} onClick={() => { setValor(url || ''); setEditando(true) }}>{url ? 'Cambiar el enlace del documento' : 'Poner el enlace del documento'}</button>
  return (
    <div style={{ marginTop: 8 }}>
      <input type="url" aria-label="Nuevo enlace del guion" value={valor} onChange={(e) => { setValor(e.target.value); setErr('') }} autoComplete="off" placeholder="https://docs.google.com/document/d/…" style={{ width: '100%' }} />
      {err && <p className="help" role="alert" style={{ color: '#8c2620' }}>{err}</p>}
      <div className="row" style={{ marginTop: 6 }}>
        <button type="button" className="btn sm" onClick={guardar}>Guardar enlace</button>
        <button type="button" className="btn sec sm" onClick={() => { setEditando(false); setErr('') }}>Cancelar</button>
      </div>
    </div>
  )
}

// Vuelve a leer el documento de Drive (por si se editó a mano) y se queda con su contenido actual.
const firmaDe = (g) => { const t = JSON.stringify(g || {}); let h = 0; for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) | 0; return String(h) }
function ActualizarDeDrive({ url, firma, onNuevo, onFirma }) {
  const [estado, setEstado] = useState({ ocupado: false, msg: '', mal: false })
  const ir = async (auto) => {
    setEstado({ ocupado: true, msg: '', mal: false })
    try {
      const r = await api('POST', '/guiones/releer', { url })
      const nueva = firmaDe(r.guion)
      if (auto === true) {
        // Automático: la primera lectura solo fija la referencia (el contenido de n8n y el leído no son idénticos); desde ahí, si cambia, se toma el cambio.
        if (!firma) { onFirma(nueva); setEstado({ ocupado: false, msg: '', mal: false }); return }
        if (firma === nueva) { setEstado({ ocupado: false, msg: 'El documento no ha cambiado en Drive.', mal: false }); return }
        onNuevo(r, nueva)
        setEstado({ ocupado: false, msg: 'Se detectaron cambios en Drive y Praxia los tomó.', mal: false })
        return
      }
      onNuevo(r, nueva)
      setEstado({ ocupado: false, msg: 'Listo: Praxia tomó el contenido actual del documento.', mal: false })
    } catch (e) { setEstado({ ocupado: false, msg: auto === true ? '' : (e.message || 'No se pudo leer el documento.'), mal: true }) }
  }
  // Al abrir el guion se revisa solo, una vez por apertura.
  useEffect(() => { if (url) ir(true); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [url])
  return (
    <div style={{ marginTop: 8 }}>
      <button type="button" className="btn sec sm" disabled={estado.ocupado || !url} onClick={() => ir(false)}>{estado.ocupado ? 'Leyendo el documento…' : 'Actualizar desde Drive'}</button>
      {estado.msg && <p className="help" role="status" style={{ color: estado.mal ? '#8c2620' : undefined }}>{estado.msg}</p>}
    </div>
  )
}

// soloLectura (seguimiento): se ve todo, sin acciones (ni aprobar, ni releer de Drive, ni cambiar el enlace).
function Guion({ a, n, activo: activoReal, abierto, onAlternar, onVisto, onAprobar, onDesaprobar, onCambiarUrl, onNuevoContenido, onFirmaDrive, soloLectura = false }) {
  const activo = activoReal && !soloLectura
  const bloqueado = !a.aprobado && !activo && !soloLectura
  const advertencias = Array.isArray(a.advertencias) ? a.advertencias : []
  const resumen = (() => { try { return guionAPendiente(a).recursos.length } catch (e) { return 0 } })()
  const estado = a.aprobado ? ['ok', I_VISTO, 'Aprobado'] : activo ? ['warn', I_RELOJ, 'En revisión'] : ['', I_RELOJ, 'Pendiente']
  const titulo = a.nombre_tema ? a.nombre_tema : (a.tema != null ? 'Tema ' + a.tema : a.nombre)
  return (
    <article className={'gu-it' + (a.aprobado ? ' aprobado' : '') + (activo ? ' activo' : '') + (bloqueado ? ' bloq' : '') + (abierto ? ' abierto' : '')}>
      <button type="button" data-nav className="gu-it-cab" aria-expanded={abierto} onClick={onAlternar}>
        <span className="gu-it-n" aria-hidden="true">{a.aprobado ? <Ico d={I_VISTO} s={18} /> : (a.tema != null ? a.tema : n)}</span>
        <span className="gu-it-tit">
          <b>{titulo}</b>
          <span className="gu-it-meta">
            <span className="gu-mini"><Ico d={I_CARPETA} s={13} />{a.nombre}</span>
            <span className="gu-mini"><Ico d={I_CAPAS} s={13} />{resumen} recursos</span>
          </span>
        </span>
        <span className={'gu-est ' + estado[0]}><Ico d={estado[1]} s={15} />{estado[2]}</span>
        <span className="gu-chev" aria-hidden="true"><Ico d={I_FLECHA} s={20} /></span>
      </button>
      {abierto && (
        <div className={'gu-it-cu' + (activo ? ' con-acc' : '')}>
          <div className="gu-it-izq">
            {a.url && <EnlaceDoc compacto titulo={'Guion ' + (a.tema != null ? 'del tema ' + a.tema : a.nombre)} url={a.url} onVisto={activo ? onVisto : undefined} />}
            {a.url && onNuevoContenido && <ActualizarDeDrive url={a.url} firma={a.driveFirma} onNuevo={onNuevoContenido} onFirma={onFirmaDrive} />}
            {onCambiarUrl && <CambiarEnlace url={a.url} onGuardar={onCambiarUrl} />}
            {advertencias.length > 0 && (
              <details className="dt">
                <summary>Notas del generador ({advertencias.length}) · solo informativas</summary>
                <p className="help" style={{ margin: '4px 0' }}>Observaciones del generador al escribir el guion. No cambian el guion ni bloquean nada: los recursos se crean tal como está.</p>
                {advertencias.map((t, k) => <div key={k} className="msg info" style={{ margin: '4px 0', padding: '6px 10px' }}>{t}</div>)}
              </details>
            )}
            {!bloqueado && (
              <details className="dt" onToggle={(e) => { if (e.target.open && activo) onVisto() }}>
                <summary>Ver el contenido del guion</summary>
                {a.guion ? <Contenido a={a} /> : <p className="help">No llegó el contenido de este guion; ábralo en Drive.</p>}
              </details>
            )}
            {!soloLectura && (a.aprobado || bloqueado) && (
              <div className="dr-pie">
                {a.aprobado && <button className="btn sec sm" onClick={onDesaprobar}>Quitar aprobación</button>}
                {bloqueado && <span className="help">Se habilita cuando apruebe el guion anterior.</span>}
              </div>
            )}
          </div>
          {activo && (
            <aside className="gu-acc">
              <h4><Ico d={I_BLANCO} s={17} />Siguiente acción</h4>
              <ol>
                <li><i>1</i><p><b>Revíselo.</b> Abra la vista previa o el documento en Drive, o despliegue «Ver el contenido del guion».</p></li>
                <li><i>2</i><p><b>Apruébelo.</b> Si está bien, apruébelo para pasar al siguiente.</p></li>
              </ol>
              <button className="btn gold" disabled={!a.visto} onClick={onAprobar}><Ico d={I_VISTO} s={18} />Aprobar este guion</button>
              {!a.visto && <p className="help">Se habilita después de abrir el contenido o el documento.</p>}
            </aside>
          )}
        </div>
      )}
    </article>
  )
}

// Segundos transcurridos desde que empezó la generación (para que se vea que sigue trabajando).
function useSegundos(desde, activo) {
  const [, tic] = useState(0)
  useEffect(() => { if (!activo) return; const i = setInterval(() => tic((n) => n + 1), 1000); return () => clearInterval(i) }, [activo])
  const t = activo && desde ? Math.max(0, Math.floor((Date.now() - desde) / 1000)) : 0
  return Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0')
}

// «Creemos los guiones»: n8n escribe un guion por tema a partir del documento de la unidad; se revisan, se aprueban
// uno por uno y entonces se habilita «Crear los recursos».
export default function Guiones({ s, unidad, doc, onCambio, onCrear, soloLectura = false }) {
  const [error, setError] = useState('')
  // ¿Está encendido el modo de pruebas de plantillas? (lo enciende la administración en «Conexión n8n»): se avisa a quien genera que se usan plantillas sin aprobar.
  const [pruebas, setPruebas] = useState(false)
  useEffect(() => { let vivo = true; cargarConfigN8n().then(() => { if (vivo) setPruebas(leerPruebasPlantillas()) }); return () => { vivo = false } }, [])
  const data = (s.guionesUnidad || {})[unidad]
  const archivos = (data && data.archivos) || []
  const aprobados = archivos.filter((a) => a.aprobado).length
  const activoIdx = archivos.findIndex((a) => !a.aprobado)
  const sinContenido = archivos.filter((a) => !a.guion).length
  const todos = archivos.length > 0 && aprobados === archivos.length && sinContenido === 0
  // Todo lo que se guarda parte del syllabus MÁS RECIENTE (la relectura de Drive responde tarde) y reconoce el guion por su nombre y
  // enlace; si ya no está (se regeneró o se le cambió el enlace), no se toca nada. «c» puede ser un parche o una función del guion actual.
  const cambiar = (i, a, c) => onCambio((u) => {
    const d = (u.guionesUnidad || {})[unidad]
    const lista = (d && d.archivos) || []
    const es = (x) => !!x && x.nombre === a.nombre && x.url === a.url
    const k = es(lista[i]) ? i : lista.findIndex(es)
    if (k < 0) return u
    const nuevos = lista.map((x, n) => (n === k ? { ...x, ...(typeof c === 'function' ? c(x) : c) } : x))
    return { ...u, guionesUnidad: { ...u.guionesUnidad, [unidad]: { ...d, fecha: d.fecha || Date.now(), archivos: nuevos } } }
  })
  const [confirmar, dialogo] = useConfirmar()
  const aprobar = async (i, a) => {
    if (!(await confirmar({ titulo: '¿Aprobar este guion?', texto: '«' + a.nombre + '» queda como revisado y correcto.\nPuede quitar la aprobación después.', icono: IconoAprobar, textoConfirmar: 'Aprobar el guion' }))) return
    cambiar(i, a, { aprobado: true, visto: true })
  }

  // Syllabus creados antes de guardar su lectura de bibliografía: se elige aquí cuál es (sin volver a crear las unidades).
  const [lecturas, setLecturas] = useState(null)
  const proponerLecturas = async () => {
    try {
      const l = (await api('GET', '/bibliografia/trabajos')).filter((x) => x.estado === 'listo')
      const cerca = (x) => Math.abs(new Date(x.creado).getTime() - (s.creado || 0))
      const mejor = l.slice().sort((a, b) => cerca(a) - cerca(b))[0]
      setLecturas(l.map((x) => ({ ...x, sugerida: mejor && x.id === mejor.id })))
    } catch (e) { setError(e.message || 'No se pudieron cargar las lecturas de bibliografía.') }
  }

  // La generación vive fuera de este componente (lib/trabajosGuiones): sigue aunque se salga de la unidad y no se puede lanzar dos veces.
  const trabajo = useTrabajoGuiones(s.id, unidad)
  const cargando = trabajo.generando
  const segundos = useSegundos(trabajo.desde, cargando)
  const e = trabajo.error
  // El fallo de una generación se queda a la vista (lo guarda el trabajo) hasta que se reintente o se descarte.
  useEffect(() => {
    if (!e || !trabajo.sinBib) return
    proponerLecturas()
    descartarError(s.id, unidad)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [e])

  const generar = async (bibId) => {
    if (cargando || trabajo.pendiente) return
    const idBib = typeof bibId === 'string' ? bibId : s.bibliografiaId
    if (data && archivos.length && !(await confirmar({
      titulo: '¿Generar de nuevo los guiones?',
      texto: 'La Unidad ' + unidad + ' ya tiene ' + archivos.length + (archivos.length === 1 ? ' guion' : ' guiones') + ' (' + aprobados + (aprobados === 1 ? ' aprobado' : ' aprobados') + '). Los nuevos los reemplazan y tendrá que revisarlos y aprobarlos otra vez.',
      tono: 'aviso', textoConfirmar: 'Generar de nuevo'
    }))) return
    setError(''); setLecturas(null)
    iniciarGuiones({ id: s.id, unidad, params: { unidadUrl: doc.url, syllabusUrl: s.syllabusUrl, bibliografiaId: idBib, unidad: doc.unidad || unidad } })
  }

  const [abierto, setAbierto] = useState(null)
  const efectivo = abierto === null ? activoIdx : abierto

  return (
    <section className={'card guiones gu-hero' + (archivos.length ? ' gu-con' : '')} style={{ margin: '14px 0' }}>
      {dialogo}
      {archivos.length > 0 && (
        <div className="gu-banda">
          <svg className="gu-banda-ilus" viewBox="0 0 120 100" aria-hidden="true">
            <path d="M14 58C4 34 22 10 52 8C86 6 112 26 108 58C104 86 66 98 38 90C26 86 18 74 14 58Z" fill="#dff5e8" />
            <g transform="rotate(-6 54 49)">
              <rect x="26" y="14" width="56" height="70" rx="8" fill="#fff" stroke="#d3dcea" strokeWidth="2" />
              <rect x="34" y="26" width="38" height="5" rx="2.5" fill="#cfd8e6" /><rect x="34" y="38" width="30" height="5" rx="2.5" fill="#cfd8e6" /><rect x="34" y="50" width="34" height="5" rx="2.5" fill="#cfd8e6" />
            </g>
            <path d="M10 50l16 6-4 26-14-8z" fill="#7fd4a6" />
            <circle cx="84" cy="74" r="17" fill="#2da56a" /><path d="M76 74l6 6 11-12" stroke="#fff" strokeWidth="4.5" fill="none" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <div className="gu-tx">
            <span className="tipo">Paso 1 de la unidad</span>
            <h3>Creemos los guiones</h3>
            <p className="help">Praxia lee el documento de la unidad y escribe un guion por cada tema. Usted los revisa y los aprueba uno por uno.</p>
          </div>
          <div className="gu-prog">
            <b>{aprobados} de {archivos.length} aprobados</b>
            <div className="gu-prog-fila"><div className="bar"><i style={{ width: (aprobados / archivos.length * 100) + '%' }} /></div><span>{Math.round(aprobados / archivos.length * 100)}%</span></div>
          </div>
        </div>
      )}
      {!archivos.length && <div className="gu-cab">
        <div className="gu-tx">
          <span className="tipo">Paso 1 de la unidad</span>
          <h3>Creemos los guiones</h3>
          <p className="help">Praxia lee el documento de la unidad y escribe un guion por cada tema. Usted los revisa y los aprueba uno por uno.</p>
          {!archivos.length && (
            <ul className="gu-chips">
              <li className={'gu-chip' + (cargando ? ' on' : doc && doc.url ? ' ok' : '')}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M7 5l12 7-12 7z" /></svg>
                {cargando ? 'Generando…' : doc && doc.url ? 'Listo para iniciar' : 'Falta el enlace'}
              </li>
              <li className="gu-chip">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3l9 5-9 5-9-5z" /><path d="M3 13l9 5 9-5" /></svg>
                Un guion por cada tema
              </li>
              <li className="gu-chip">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="6" cy="18" r="2.5" /><circle cx="18" cy="6" r="2.5" /><circle cx="18" cy="18" r="2.5" /><path d="M8 16.5l8-9M18 8.5v7" /></svg>
                Se escriben solos
              </li>
            </ul>
          )}
        </div>
        {!archivos.length && (
          <svg className="gu-ilus" viewBox="24 12 360 312" aria-hidden="true">
            <defs>
              <linearGradient id="gu-gv" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#e9f9ee" /><stop offset="1" stopColor="#cdeedb" /></linearGradient>
              <linearGradient id="gu-gc" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#f4fdf7" /><stop offset="1" stopColor="#d6f3e2" /></linearGradient>
              <linearGradient id="gu-gp" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#eef3fa" /><stop offset="1" stopColor="#dde6f2" /></linearGradient>
              <filter id="gu-sh" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy="10" stdDeviation="9" floodColor="#13235b" floodOpacity=".18" /></filter>
              <filter id="gu-sh2" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy="6" stdDeviation="6" floodColor="#0a6b5c" floodOpacity=".22" /></filter>
            </defs>
            <path d="M62 168C34 112 66 52 126 38C178 26 214 8 262 30C318 54 372 76 372 140C372 206 336 262 266 296C206 326 120 318 84 268C74 254 68 212 62 168Z" fill="url(#gu-gv)" />
            <g transform="rotate(-4 200 190)">
              <rect x="116" y="50" width="176" height="244" rx="18" fill="#dbe5f1" transform="translate(10 12)" />
              <rect x="116" y="50" width="176" height="244" rx="18" fill="#fff" stroke="#e3eaf3" filter="url(#gu-sh)" />
              <rect x="132" y="68" width="144" height="112" rx="12" fill="url(#gu-gp)" />
              <circle cx="150" cy="82" r="3" fill="#c3d0e2" /><circle cx="161" cy="82" r="3" fill="#c3d0e2" />
              <g transform="translate(166 100)">
                <rect x="0" y="22" width="84" height="50" rx="6" fill="#fff" stroke="#13235b" strokeWidth="3.5" />
                <g transform="rotate(-14 2 22)">
                  <rect x="0" y="6" width="84" height="15" rx="4" fill="#13235b" />
                  <path d="M12 6l-8 15M32 6l-8 15M52 6l-8 15M72 6l-8 15" stroke="#fff" strokeWidth="5" />
                </g>
                <path d="M34 36l22 12-22 12z" fill="#13235b" stroke="#13235b" strokeWidth="3" strokeLinejoin="round" />
              </g>
              <rect x="132" y="200" width="104" height="8" rx="4" fill="#d3dcea" />
              <rect x="132" y="219" width="80" height="8" rx="4" fill="#d3dcea" />
              <rect x="132" y="238" width="92" height="8" rx="4" fill="#d3dcea" />
              <rect x="132" y="257" width="56" height="8" rx="4" fill="#d3dcea" />
            </g>
            <g transform="rotate(5 322 208)" filter="url(#gu-sh2)">
              <rect x="262" y="132" width="120" height="152" rx="16" fill="url(#gu-gc)" stroke="#b6e3c9" strokeWidth="1.5" />
              <g fill="#2da56a">
                <circle cx="288" cy="170" r="10" /><circle cx="288" cy="208" r="10" /><circle cx="288" cy="246" r="10" />
                <rect x="306" y="166" width="58" height="8" rx="4" /><rect x="306" y="204" width="58" height="8" rx="4" /><rect x="306" y="242" width="46" height="8" rx="4" />
              </g>
              <g fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                <path d="M283 170l4 4 7-8" /><path d="M283 208l4 4 7-8" /><path d="M283 246l4 4 7-8" />
              </g>
            </g>
            <g filter="url(#gu-sh2)">
              <rect x="34" y="176" width="92" height="84" rx="18" fill="#fff" stroke="#b6e3c9" strokeWidth="1.5" />
              <path d="M54 232l22-22 22-14" fill="none" stroke="#0a6b5c" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" transform="translate(-2 -2)" />
              <circle cx="52" cy="232" r="8" fill="#fff" stroke="#0a6b5c" strokeWidth="4" />
              <circle cx="76" cy="208" r="5" fill="#0a6b5c" />
              <circle cx="102" cy="194" r="9" fill="#fff" stroke="#0a6b5c" strokeWidth="4" />
            </g>
            <path d="M80 176C80 140 84 118 108 108" fill="none" stroke="#2da56a" strokeWidth="4" strokeLinecap="round" />
            <path d="M100 99l10 8-12 6" fill="none" stroke="#2da56a" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
            <g stroke="#d7ff1e" strokeWidth="5" strokeLinecap="round"><path d="M330 28l6 14" /><path d="M352 38l12 10" /><path d="M366 64l14 4" /></g>
          </svg>
        )}
      </div>}

      {!archivos.length && !cargando && !trabajo.pendiente && (
        <div style={{ marginTop: 18 }}>
          {doc && doc.url && <FormacionCurso s={s} onCambio={onCambio} />}
          {doc && doc.url && pruebas && <div className="gu-pruebas" role="note"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 3h6M10 3v6L4.5 19a1.5 1.5 0 0 0 1.3 2.2h12.4a1.5 1.5 0 0 0 1.3-2.2L14 9V3" /><path d="M7.5 15h9" /></svg><b>Modo de pruebas</b><span>Se usan plantillas aunque no estén aprobadas.</span></div>}
          {doc && doc.url ? <button className="btn gold gu-ir" onClick={() => generar()}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 12h15M13 6l6 6-6 6" /></svg>Crear los guiones de la Unidad {unidad}</button>
            : <div className="msg warn">Esta unidad no tiene enlace del documento: agréguelo en el paso 1 para poder crear sus guiones.</div>}
        </div>
      )}
      {cargando && (
        <div className="msg info gv-generando" role="status" aria-live="polite" style={{ marginTop: 10 }}>
          <span className="gv-spin" aria-hidden="true" />
          <div><b>Trabajando en los guiones de la Unidad {unidad}… ({segundos}) </b>
            Primero se prepara el curso (se eligen las plantillas de cada recurso; unos 15 segundos) y después se lee la unidad y se escribe un guion por tema, lo que puede tardar varios minutos. Puede salir de esta unidad: seguirá trabajando y no hace falta pulsar de nuevo. Si algo falla, el aviso aparece aquí.</div>
        </div>
      )}
      {error && <ErrorGuiones texto={error} onReintentar={() => generar()} />}
      {e && !trabajo.sinBib && (trabajo.pendiente
        ? <div className="msg warn gu-pendiente" role="alert"><span>{e.message}</span> <button type="button" data-nav className="btn sec sm" onClick={() => sincronizar()}>Intentar ahora</button></div>
        : <ErrorGuiones texto={e.code === 'SIN_GUIONES' ? 'La generación terminó, pero no devolvió guiones. Revise que el documento de la unidad tenga temas y pulse «Reintentar».' : mensajeDeError(e)} onReintentar={() => generar()} onDescartar={() => descartarError(s.id, unidad)} />)}
      {lecturas && (
        <div className="msg warn gv-vincular" style={{ marginTop: 10 }} role="status">
          <b>Falta enlazar la bibliografía de este syllabus.</b>
          <p style={{ margin: '4px 0 10px' }}>Este syllabus se creó antes de guardar qué lectura de bibliografía le corresponde. Elija la suya: los guiones se escribirán con las fuentes de esa lectura. No se vuelven a crear las unidades.</p>
          {lecturas.length === 0 && <p>No hay lecturas de bibliografía completas. Léala primero en «Bibliografía».</p>}
          <ul>
            {lecturas.map((l) => (
              <li key={l.id}>
                <span><b>{new Date(l.creado).toLocaleString()}</b> · {l.total} fuentes{l.sugerida && <em className="gv-sug">Sugerida: la más cercana a la creación de este syllabus</em>}</span>
                <button className="btn sm" onClick={() => { onCambio((u) => ({ ...u, bibliografiaId: l.id })); generar(l.id) }}>Usar esta lectura</button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {sinContenido > 0 && (
        <div className="msg warn" style={{ marginTop: 10 }}>
          <b>No llegó el contenido de {sinContenido === archivos.length ? 'los guiones' : sinContenido === 1 ? 'un guion' : sinContenido + ' guiones'}. </b>
          Sin el texto no se pueden crear los recursos. Pulse «Generar de nuevo»; si vuelve a pasar, avise a quien administra la plataforma.
        </div>
      )}

      {archivos.length > 0 && (
        <>
          <div className="docs" style={{ marginTop: 10 }}>
            {archivos.map((a, i) => (
              <Guion key={a.nombre + i} a={a} n={i + 1} activo={i === activoIdx} abierto={i === efectivo}
                onAlternar={() => setAbierto(i === efectivo ? -2 : i)}
                onVisto={() => { if (!a.visto) cambiar(i, a, { visto: true }) }}
                onAprobar={() => aprobar(i, a)}
                onDesaprobar={() => cambiar(i, a, { aprobado: false })}
                soloLectura={soloLectura}
                onCambiarUrl={soloLectura ? undefined : (url) => cambiar(i, a, { url })}
                // La aprobación no se toca aquí: ni al fijar la referencia ni al tomar un cambio hecho en Drive.
                onNuevoContenido={soloLectura ? undefined : (r, firma) => cambiar(i, a, (x) => ({ guion: r.guion, info: { ...(x.info || {}), ...r.info }, driveFirma: firma }))}
                onFirmaDrive={(firma) => cambiar(i, a, { driveFirma: firma })} />
            ))}
          </div>
          <div className="row" style={{ marginTop: 14 }}>
            {!todos && sinContenido === 0 && <span className="help">Faltan {archivos.length - aprobados} guion{archivos.length - aprobados === 1 ? '' : 'es'} por aprobar.</span>}
            {todos && <span className="pill ok">✔ Todos los guiones de la unidad están aprobados</span>}
            <button className="btn sec sm" disabled={cargando || trabajo.pendiente} onClick={() => generar()}>Generar de nuevo</button>
          </div>
        </>
      )}
    </section>
  )
}
