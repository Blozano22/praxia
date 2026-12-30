import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { verNombre } from '../lib/nombres.js'
import { api } from '../lib/api.js'
import { FORMACIONES, NOMBRE_FORMACION, PRIORIDAD } from '../lib/formaciones.js'
import VistaPlantilla from './VistaPlantilla.jsx'
import ErrorCarga from './ErrorCarga.jsx'
import { useConfirmar, usePedirTexto } from './Confirmar.jsx'
import './categorias.css'

// Categorías de las plantillas publicadas (las que n8n descarga). Cada categoría es un tipo de HTML del catálogo (ID + nombre) y es un
// «recurso» o una «actividad de autoaprendizaje». Aquí solo se ve CUÁNTAS variantes tiene cada una; quien revisa las plantillas puede crear
// categorías y subir variantes nuevas (HTML) sin esperar a un despliegue.
const RE_ID = /^([A-Z]{1,4}(-[A-Z]{1,4}){0,2}-[0-9]{2,3}|ACT-E-[0-9]{2,3}-(TEC|PRO|ESP|DOC|EDC))$/ // G-09, PRE-05, ACT-G-01, ACT-E-03-TEC
// Las actividades específicas llevan su formación al final del código (ACT-E-03-TEC): esa es la única que se puede marcar.
const FORM_DE_SUFIJO = { TEC: 'tecnologico', PRO: 'profesional', ESP: 'especializacion', DOC: 'doctorado', EDC: 'educacion-continua' }
const formacionDelId = (id) => { const m = /^ACT-E-[0-9]{2,3}-(TEC|PRO|ESP|DOC|EDC)$/.exec(String(id || '').trim().toUpperCase()); return m ? FORM_DE_SUFIJO[m[1]] : null }
// Grupo de una categoría, para ordenarlas y filtrarlas: en las actividades, generales (ACT-G) y específicas por formación (ACT-E-03-TEC → Tecnológico);
// en los recursos, generales (G), pregrado (PRE) y posgrado (POS). Dentro de cada grupo van por número.
const GRUPOS_ACT = { TEC: [1, 'Tecnológico'], PRO: [2, 'Profesional'], ESP: [3, 'Especialización'], DOC: [4, 'Doctorado'], EDC: [5, 'Educación continua'] }
const GRUPOS_REC = { G: [0, 'Generales'], PRE: [1, 'Pregrado'], POS: [2, 'Posgrado'] }
export function grupoDe(c) {
  const id = String(c.id || '').toUpperCase()
  if (c.tipo === 'actividad') {
    if (/^ACT-G-/.test(id)) return { k: 'G', nombre: 'Generales', orden: 0 }
    const f = /^ACT-E-(?:[0-9]{2,3}-)?(TEC|PRO|ESP|DOC|EDC)(?:-|$)/.exec(id)
    if (f) return { k: f[1], nombre: GRUPOS_ACT[f[1]][1], orden: GRUPOS_ACT[f[1]][0] }
    return { k: 'otras', nombre: 'Otras', orden: 9 }
  }
  const pre = id.split('-')[0]
  return GRUPOS_REC[pre] ? { k: pre, nombre: GRUPOS_REC[pre][1], orden: GRUPOS_REC[pre][0] } : { k: pre || 'otras', nombre: pre || 'Otras', orden: 9 }
}
const numeroDe = (id) => { const m = /-([0-9]{2,3})(?:-|$)/.exec(String(id || '')); return m ? Number(m[1]) : 0 }
export const ordenarCategorias = (lista) => [...lista].sort((a, b) => grupoDe(a).orden - grupoDe(b).orden || numeroDe(a.id) - numeroDe(b.id) || String(a.id).localeCompare(String(b.id)))
export const MAX_BYTES = 1536 * 1024
const TIPOS = { recurso: ['Recursos', 'Recurso'], actividad: ['Actividades', 'Actividad de autoaprendizaje'], bibliografia: ['Bibliografía', 'Bibliografía'] }
export const kb = (b) => (b < 1024 * 1024 ? Math.max(1, Math.round(b / 1024)) + ' KB' : (b / 1024 / 1024).toFixed(1) + ' MB')

// Textos que comparten las pantallas que reemplazan o eliminan una plantilla subida.
export const fechaHora = (t) => (t ? new Date(t).toLocaleString('es-CO', { dateStyle: 'medium', timeStyle: 'short' }) : '')
export const cambioDe = (d) => ((d && d.por) || 'Otra persona') + ' cambió esta plantilla' + (d && d.en ? ' el ' + fechaHora(d.en) : '')
// uso: null = comprobando | { cursos, recursos } | false (no se pudo saber)
export const textoUso = (u) => {
  if (u === null) return 'Comprobando cuántos cursos la usan…'
  if (!u) return 'No se pudo comprobar cuántos cursos la usan.'
  if (!u.cursos && !u.recursos) return 'Ningún curso la usa.'
  return 'La usan ' + u.cursos + (u.cursos === 1 ? ' curso' : ' cursos') + ' y ' + u.recursos + (u.recursos === 1 ? ' recurso.' : ' recursos.')
}

// Etiquetas de las formaciones a las que sirve una categoría (con P / C: prioritaria o complementaria).
export function EtiquetasFormacion({ lista, vacio = true }) {
  if (!lista || !lista.length) return vacio ? <div className="cat-forms"><span className="cat-form-ninguna">Sin formaciones asignadas</span></div> : null
  return (
    <div className="cat-forms" aria-label="Formaciones de la categoría">
      {lista.map((f) => {
        const info = FORMACIONES.find((x) => x.id === f.formacion)
        return (
          <span key={f.formacion} className="cat-form-et" title={NOMBRE_FORMACION[f.formacion] + ' · ' + (PRIORIDAD[f.prioridad] || f.prioridad)}>
            <i style={{ background: info ? info.base : '#8590a8' }} aria-hidden="true" />
            {NOMBRE_FORMACION[f.formacion] || f.formacion}
            <b className={'cat-form-pc ' + f.prioridad}>{f.prioridad}</b>
          </span>
        )
      })}
    </div>
  )
}

// Formaciones marcadas ({ tec: 'P', ... }) como las pide el servidor.
const listaFormaciones = (v) => FORMACIONES.filter((f) => v && v[f.id]).map((f) => ({ formacion: f.id, prioridad: v[f.id] }))

// Casillas de formación con su prioridad (para crear o editar una categoría).
function EditorFormaciones({ valor, onChange, fija }) {
  return (
    <fieldset className="cat-ren-formaciones">
      <legend>Formaciones a las que sirve</legend>
      {FORMACIONES.map((f) => {
        const on = !!valor[f.id]
        return (
          <div key={f.id} className={'cat-ef' + (on ? ' on' : '')} style={{ '--fc': f.base }}>
            <label>
              <input type="checkbox" checked={on} disabled={!!fija && fija !== f.id} title={fija && fija !== f.id ? 'El código de la categoría ya dice la formación' : undefined} onChange={(e) => { const n = { ...valor }; if (e.target.checked) n[f.id] = 'P'; else delete n[f.id]; onChange(n) }} />
              <i style={{ background: f.base }} aria-hidden="true" />
              <span>{f.nombre}</span>
            </label>
            <div className="cs-seg chico" role="radiogroup" aria-label={'Prioridad en ' + f.nombre}>
              {['P', 'C'].map((pr) => <button key={pr} type="button" role="radio" aria-checked={valor[f.id] === pr} disabled={!on} className={valor[f.id] === pr ? 'on' : ''} title={PRIORIDAD[pr]} onClick={() => onChange({ ...valor, [f.id]: pr })}>{pr}</button>)}
            </div>
          </div>
        )
      })}
    </fieldset>
  )
}

// Fila compacta de «Sin categoría»: nombre · Ver | categoría · Ocultar (una sola línea).
const I_ETQ = <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20.6 13.4l-7.2 7.2a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z" /><circle cx="7.5" cy="7.5" r="1" /></svg>
const I_CH = <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
const I_BASURA = <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" /></svg>
const I_SUBIR = <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 16V4M7 9l5-5 5 5M4 20h16" /></svg>
const I_OK = <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7" /></svg>
const I_X = <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
const I_OJO_X = <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M17.9 17.9A10.4 10.4 0 0 1 12 20c-6 0-10-8-10-8a18.5 18.5 0 0 1 5.1-5.9M9.9 4.2A9.6 9.6 0 0 1 12 4c6 0 10 8 10 8a18.6 18.6 0 0 1-2.2 3.2M1 1l22 22M14.1 14.1a3 3 0 1 1-4.2-4.2" /></svg>
const I_OJO = <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2 12s4-8 10-8 10 8 10 8-4 8-10 8-10-8-10-8z" /><circle cx="12" cy="12" r="3" /></svg>

const I_CHECK_OP = <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7" /></svg>

// Interruptor de dos o más opciones (reemplaza al «select» de tipo).
function Seg({ valor, onChange, opciones, etiqueta, chico }) {
  return (
    <div className={'cs-seg' + (chico ? ' chico' : '')} role="radiogroup" aria-label={etiqueta}>
      {opciones.map(([v, t]) => <button key={v} type="button" role="radio" aria-checked={valor === v} className={valor === v ? 'on' : ''} onClick={() => onChange(v)}>{t}</button>)}
    </div>
  )
}

// Lista desplegable propia para elegir una categoría: con búsqueda, grupos (Recursos / Actividades) y el ID de cada una.
export function ListaCategorias({ valor, categorias, onChange, etiqueta, vacio, conVacio, ocupado, insignia }) {
  const [abierta, setAbierta] = useState(false)
  const [q, setQ] = useState('')
  const caja = useRef(null)
  useEffect(() => {
    if (!abierta) return undefined
    const fuera = (e) => { if (caja.current && !caja.current.contains(e.target)) setAbierta(false) }
    const tecla = (e) => { if (e.key === 'Escape') setAbierta(false) }
    document.addEventListener('mousedown', fuera); document.addEventListener('keydown', tecla)
    return () => { document.removeEventListener('mousedown', fuera); document.removeEventListener('keydown', tecla) }
  }, [abierta])
  const actual = categorias.find((c) => c.id === valor)
  const t = q.trim().toLowerCase()
  const elegir = (id) => { onChange(id); setAbierta(false); setQ('') }
  return (
    <div className="cs-dd" ref={caja}>
      <button type="button" className={'cs-dd-btn' + (actual ? ' lista' : '')} aria-haspopup="listbox" aria-expanded={abierta} aria-label={etiqueta} disabled={ocupado} onClick={() => setAbierta(!abierta)}>
        <span className="cs-dd-i">{I_ETQ}</span>
        <span className="cs-dd-t">{actual ? actual.id + ' · ' + actual.nombre : vacio}</span>
        <span className="cs-dd-c">{I_CH}</span>
      </button>
      {abierta && (
        <div className="cs-dd-panel">
          <div className="cs-dd-bus">
            <input autoFocus type="search" placeholder="Buscar por ID o nombre…" aria-label="Buscar categoría" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <div className="cs-dd-lista" role="listbox" aria-label={etiqueta}>
            {conVacio && !t && <button type="button" role="option" aria-selected={!valor} className={'cs-op' + (!valor ? ' sel' : '')} onClick={() => elegir('')}><span className="cs-op-n">{vacio}</span></button>}
            {['recurso', 'actividad', 'bibliografia'].map((tp) => {
              const lista = categorias.filter((c) => c.tipo === tp && (!t || (c.id + ' ' + c.nombre).toLowerCase().includes(t)))
              if (!lista.length) return null
              return (
                <div key={tp}>
                  <div className="cs-dd-g">{TIPOS[tp][0].toUpperCase()} · {lista.length}</div>
                  {lista.map((c) => (
                    <button key={c.id} type="button" role="option" aria-selected={c.id === valor} className={'cs-op' + (c.id === valor ? ' sel' : '')} onClick={() => elegir(c.id)}>
                      <span className="cs-op-id">{c.id}</span>
                      <span className="cs-op-n">{c.nombre}</span>
                      {insignia && insignia(c) && <span className={'pg-pc ' + insignia(c)} title={insignia(c) === 'P' ? 'Prioritaria para esta formación' : 'Complementaria para esta formación'}>{insignia(c)}</span>}
                      {c.id === valor && I_CHECK_OP}
                    </button>
                  ))}
                </div>
              )
            })}
            {t && !categorias.some((c) => (c.id + ' ' + c.nombre).toLowerCase().includes(t)) && <div className="cs-dd-nada">Ninguna categoría coincide.</div>}
          </div>
        </div>
      )}
    </div>
  )
}

function SelectCategoria({ valor, categorias, ocupado, onChange, etiqueta, vacio }) {
  return (
    <label className="cs-cw">
      <span className="cs-ic">{I_ETQ}</span>
      <select className={'cs-sel' + (valor ? ' lista' : '')} aria-label={etiqueta} value={valor} disabled={ocupado} onChange={(e) => onChange(e.target.value)}>
        <option value="">{vacio}</option>
        {['recurso', 'actividad', 'bibliografia'].map((t) => (
          <optgroup key={t} label={TIPOS[t][0]}>{categorias.filter((c) => c.tipo === t).map((c) => <option key={c.id} value={c.id}>{c.id} · {c.nombre}</option>)}</optgroup>
        ))}
      </select>
      <span className="cs-ch">{I_CH}</span>
    </label>
  )
}

function FilaSin({ elegidos, onElegido, onQuitarElegido, resaltada, nombre, actual = '', compacta, categorias, puedeCambiar, ocupado, onAsignar, subida, oculta, onReemplazar, onEliminar, onOcultar, onVer, confirmando, setConfirmando, fallo }) {
  const archivo = useRef(null)
  return (
    <li id={'var-' + nombre} style={resaltada ? { outline: '2px solid #2563eb', outlineOffset: 2, background: '#eff6ff' } : undefined} className={'cs-fila' + (compacta ? ' compacta' : '') + (oculta ? ' oculta' : '') + (puedeCambiar ? '' : ' sin-sel')}>
      <span className="cat-var-w"><span className="cat-var-n" title={verNombre(nombre)}>{verNombre(nombre)}{subida && <em className="cat-sub" title={'Subida por ' + (subida.por || 'alguien')}>subida</em>}{oculta && <em className="cat-ocu" title="Oculta para n8n: no sale en el índice ni se descarga">oculta</em>}</span>{subida && subida.reemplazada_por && <span className="cat-reemp">Reemplazada por {subida.reemplazada_por}{subida.reemplazada_en ? ' el ' + new Date(subida.reemplazada_en).toLocaleDateString('es-CO', { dateStyle: 'medium' }) : ''}</span>}</span>
      <button type="button" className="cat-var-ver" onClick={() => onVer(nombre)}>Ver</button>
      {puedeCambiar && <span className="cs-sep" aria-hidden="true" />}
      {puedeCambiar && <SelectCategoria valor={actual} categorias={categorias} ocupado={ocupado} onChange={(v) => v !== actual && onAsignar(nombre, v || null)} etiqueta={'Categoría de ' + nombre} vacio="Sin categoría" />}
      {puedeCambiar && (
        subida ? (
          <span className="cs-acc">
            <input ref={archivo} type="file" accept=".html,.htm,text/html" hidden onChange={(e) => { const f = e.target.files[0]; e.target.value = ''; if (f) onReemplazar(nombre, f) }} />
            <button type="button" className="cs-oc" disabled={ocupado} aria-label={'Reemplazar el archivo de ' + nombre} title="Reemplazar el archivo" onClick={() => archivo.current.click()}>{I_SUBIR}</button>
            <button type="button" className="cs-oc peligro" disabled={ocupado} aria-label={'Eliminar ' + nombre} title="Eliminar" onClick={() => onEliminar(nombre)}>{I_BASURA}</button>
          </span>
        ) : (
          <span className="cs-acc">
            {oculta ? (
              <button type="button" className="cs-oc" disabled={ocupado} aria-label={'Volver a mostrar ' + nombre + ' a n8n'} title="Vuelve a ofrecerse a n8n" onClick={() => onOcultar(nombre, false)}>{I_OJO}</button>
            ) : (
              <button type="button" className="cs-oc" disabled={ocupado} aria-label={'Ocultar ' + nombre + ' de n8n'} title="n8n deja de ver esta plantilla; no se borra y se puede volver a mostrar" onClick={() => onOcultar(nombre, true)}>{I_OJO_X}</button>
            )}
            {confirmando === nombre
              ? <><button type="button" className="cs-oc confirma" disabled={ocupado} aria-label={'Sí, eliminar ' + nombre} title="Sí, eliminar: sale de la pantalla y de n8n; desde aquí no se puede deshacer" onClick={() => onEliminar(nombre, true)}>{I_OK}</button><button type="button" className="cs-oc" aria-label="No eliminar" title="No eliminar" onClick={() => setConfirmando('')}>{I_X}</button></>
              : <button type="button" className="cs-oc peligro" disabled={ocupado} aria-label={'Eliminar ' + nombre} title="Eliminar" onClick={() => setConfirmando(nombre)}>{I_BASURA}</button>}
          </span>
        )
      )}
      {elegidos[nombre] && (
        <div className="cat-elegido">
          <span>Archivo elegido: <b>{elegidos[nombre].archivo}</b></span>
          <button type="button" className="btn sm" disabled={ocupado} onClick={() => onElegido(nombre)}>Reemplazar con el archivo elegido</button>
          <button type="button" className="btn sec sm" disabled={ocupado} onClick={() => onQuitarElegido(nombre)}>Quitar</button>
        </div>
      )}
      {fallo && <div className="msg bad cat-fallo" role="alert">{fallo}</div>}
    </li>
  )
}

export default function CategoriasPlantillas({ puedeCambiar = false, esAdmin = false, aviso, enlace = null }) {
  const [d, setD] = useState(null)
  const [error, setError] = useState(null) // { en, texto }: el mensaje sale junto a lo que se pulsó, no arriba fuera de la vista
  const [falloCarga, setFalloCarga] = useState('')
  const [confirmar, dialogo] = useConfirmar()
  const [pedirTexto, dialogoTexto] = usePedirTexto()
  const [deshacer, setDeshacer] = useState(null) // { nombres, categoria } de la última asignación en bloque, por unos segundos
  const turno = useRef(0) // solo vale la respuesta del último pedido de la lista
  const falla = (en) => (error && error.en === en ? <div className="msg bad cat-fallo" role="alert">{error.texto}</div> : null)
  const [ocupado, setOcupado] = useState(false)
  const [ver, setVer] = useState('recurso') // qué tipo de categorías se ven: recurso | actividad
  const [grupo, setGrupo] = useState('') // filtro por grupo (generales, tecnológico…): '' = todos
  const [buscar, setBuscar] = useState('') // filtro por texto (ID o nombre)
  const [buscarArch, setBuscarArch] = useState('') // búsqueda dentro de las archivadas
  const [nueva, setNueva] = useState(null) // { id, nombre, tipo } mientras se crea una categoría
  const [edit, setEdit] = useState(null) // { id, nombre, tipo } mientras se edita una
  const [borrar, setBorrar] = useState('') // id de categoría con la confirmación a la vista
  const [borrarSub, setBorrarSub] = useState('') // nombre de plantilla subida con la confirmación a la vista
  const [gestionando, setGestionando] = useState('') // id de la categoría cuya lista de variantes está abierta para gestionarla
  const [sinAbierta, setSinAbierta] = useState(true) // la tarjeta «Sin categoría» se puede plegar
  const [paraTodas, setParaTodas] = useState('') // categoría elegida para asignar a todas las de «Sin categoría»
  const [viendo, setViendo] = useState('') // nombre de la plantilla cuya vista previa está abierta

  const cargar = useCallback(async () => {
    const t = ++turno.current
    try { const r = await api('GET', '/plantillas/categorias'); if (t === turno.current) { setD(r); setFalloCarga('') } } catch (e) { if (t === turno.current) setFalloCarga(e.message || 'No se pudieron cargar las categorías.') }
  }, [])
  useEffect(() => { cargar() }, [cargar])

  // Deep link: abre la categoría de la variante, su gestión de variantes y resalta la variante (o abre su vista previa si no se puede gestionar).
  const [resaltada, setResaltada] = useState('')
  const enlaceHecho = useRef(false)
  useEffect(() => {
    if (!enlace || !d || enlaceHecho.current) return
    enlaceHecho.current = true
    const vb = String(enlace.variante || '').replace(/\.html$/i, '').toLowerCase()
    const nom = vb ? d.plantillas.find((n) => String(n).replace(/\.html$/i, '').toLowerCase() === vb) || '' : ''
    const id = (nom && d.asignaciones[nom]) || enlace.categoria
    const cat = id && d.categorias.find((c) => c.id.toUpperCase() === String(id).toUpperCase())
    if (!cat) { if (aviso) aviso('No se encontró la categoría o la variante de ese enlace.'); return }
    setVer(cat.tipo); setGrupo(''); setBuscar('')
    if (!nom) { if (aviso) aviso('No se encontró la variante ' + enlace.variante + '; se muestra su categoría.') }
    if (puedeCambiar) setGestionando(cat.id)
    if (nom) { setResaltada(nom); if (!puedeCambiar) setViendo(nom) }
    setIntentos(1)
  }, [enlace, d, puedeCambiar, aviso])
  // Cuando la lista ya está pintada, scroll a la fila; si aún no existe el elemento, reintenta unas veces.
  const [intentos, setIntentos] = useState(0)
  useEffect(() => {
    if (!intentos) return
    const el = (resaltada && document.getElementById('var-' + resaltada)) || (gestionando && document.getElementById('cat-' + gestionando))
    if (el) { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); setIntentos(0); return }
    if (intentos > 15) { setIntentos(0); return }
    const t = setTimeout(() => setIntentos((n) => n + 1), 200)
    return () => clearTimeout(t)
  }, [intentos, resaltada, gestionando, d, ver])

  const hacer = async (fn, ok, en) => {
    setOcupado(true); setError(null)
    try { await fn(); await cargar(); if (ok && aviso) aviso(ok) } catch (e) { setError({ en, texto: e.message || 'No se pudo guardar.' }) }
    setOcupado(false)
  }
  // Asignar se ve al instante en pantalla; la lista completa se vuelve a pedir en segundo plano.
  const ponerCategoria = async (n, categoria) => {
    await api('PUT', '/plantillas/asignacion/' + encodeURIComponent(n), { categoria })
    turno.current++
    setD((x) => { const asignaciones = { ...x.asignaciones }; if (categoria) asignaciones[n] = categoria; else delete asignaciones[n]; return { ...x, asignaciones } })
  }
  const asignar = async (plantilla, categoria) => {
    setOcupado(true); setError(null)
    try { await ponerCategoria(plantilla, categoria) } catch (e) { setError({ en: 'var-' + plantilla, texto: e.message || 'No se pudo guardar.' }) }
    setOcupado(false); cargar()
  }
  const variasAsignar = async (nombres, categoria, ok) => {
    const hechas = []
    setOcupado(true); setError(null); setDeshacer(null)
    try { for (const n of nombres) { await ponerCategoria(n, categoria); hechas.push(n) } if (aviso) aviso(ok) } catch (e) { setError({ en: 'masiva', texto: e.message || 'No se pudo guardar.' }) }
    setOcupado(false); cargar()
    return hechas
  }
  const asignarTodas = async () => {
    const nombres = [...sin], c = d.categorias.find((x) => x.id === paraTodas)
    const cuantasSon = nombres.length === 1 ? '1 plantilla' : nombres.length + ' plantillas'
    if (!(await confirmar({ titulo: '¿Asignar ' + paraTodas + ' a ' + cuantasSon + '?', texto: 'Todas las de «Sin categoría» pasarán a ' + paraTodas + (c ? ' · ' + c.nombre : '') + '.', items: nombres.map(verNombre), tono: 'aviso', textoConfirmar: 'Asignar' }))) return
    const hechas = await variasAsignar(nombres, paraTodas, 'Categoría asignada a ' + cuantasSon)
    if (hechas.length) { setDeshacer({ nombres: hechas, categoria: paraTodas }); setParaTodas('') }
  }
  const deshacerTodas = () => variasAsignar(deshacer.nombres, null, 'Volvieron a «Sin categoría»')
  useEffect(() => {
    if (!deshacer) return undefined
    const t = setTimeout(() => setDeshacer(null), 15000)
    return () => clearTimeout(t)
  }, [deshacer])
  const crear = () => hacer(async () => { await api('POST', '/plantillas/categorias', { id: nueva.id.trim().toUpperCase(), nombre: nueva.nombre.trim(), tipo: nueva.tipo, formaciones: listaFormaciones(nueva.formaciones) }); setVer(nueva.tipo); setNueva(null) }, 'Categoría creada', 'nueva')
  const guardarEdicion = () => hacer(async () => {
    await api('PUT', '/plantillas/categorias/' + edit.id, { nombre: edit.nombre.trim(), tipo: edit.tipo })
    await api('PUT', '/plantillas/categorias/' + edit.id + '/formaciones', { formaciones: listaFormaciones(edit.formaciones) })
    if (edit.tipo !== ver) setVer(edit.tipo)
    setEdit(null)
  }, 'Cambios guardados', edit.id)
  const quitar = (id) => hacer(async () => { await api('DELETE', '/plantillas/categorias/' + id); setBorrar('') }, 'Categoría eliminada', id)

  const ocultas = useMemo(() => new Set(d ? d.ocultas || [] : []), [d])
  // todasPorCategoria: todas las variantes de cada categoría (para gestionarlas y para proponer el nombre siguiente);
  // porCategoria: solo las que n8n ve (las quitadas de n8n no cuentan).
  const todasPorCategoria = useMemo(() => {
    if (!d) return {}
    const m = {}
    d.plantillas.forEach((n) => { const c = d.asignaciones[n]; if (c) (m[c] = m[c] || []).push(n) })
    return m
  }, [d])
  const porCategoria = useMemo(() => Object.fromEntries(Object.entries(todasPorCategoria).map(([c, l]) => [c, l.filter((n) => !ocultas.has(n))])), [todasPorCategoria, ocultas])
  const sin = d ? d.plantillas.filter((n) => !d.asignaciones[n]) : []
  const cuantas = (t) => (d ? d.categorias.filter((c) => c.tipo === t).length : 0)
  const delTipo = useMemo(() => (d ? ordenarCategorias(d.categorias.filter((c) => c.tipo === ver)) : []), [d, ver])
  const grupos = useMemo(() => { const m = new Map(); delTipo.forEach((c) => { const g = grupoDe(c); m.set(g.k, { ...g, n: (m.has(g.k) ? m.get(g.k).n : 0) + 1 }) }); return [...m.values()].sort((a, b) => a.orden - b.orden) }, [delTipo])
  const texto = buscar.trim().toLowerCase()
  const visibles = delTipo.filter((c) => (!grupo || grupoDe(c).k === grupo) && (!texto || (c.id + ' ' + c.nombre).toLowerCase().includes(texto)))
  const conTitulos = !grupo && !texto && grupos.length > 1 // sin filtro: cada grupo con su título

  // ---- subir una plantilla (HTML)
  const leerArchivo = async (f, en) => {
    if (!f) return null
    if (f.size > MAX_BYTES) { setError({ en, texto: 'El archivo pesa ' + kb(f.size) + ' y el máximo es 1,5 MB.' }); return null }
    try { return await f.text() } catch { setError({ en, texto: 'No se pudo leer el archivo.' }); return null }
  }
  const [elegidos, setElegidos] = useState({}) // archivo ya elegido que no se ha podido poner: { nombre: { archivo, html, vista } }
  const quitarElegido = (nombre) => setElegidos((x) => { const y = { ...x }; delete y[nombre]; return y })
  const reemplazar = async (nombre, f) => {
    const html = await leerArchivo(f, 'var-' + nombre)
    if (html !== null) await ponerArchivo(nombre, { archivo: f.name, html, vista: d.subidas[nombre].actualizado })
  }
  const ponerArchivo = async (nombre, elegido) => {
    const enviar = (vista) => api('PUT', '/plantillas/subidas/' + encodeURIComponent(nombre), { html: elegido.html, ...(vista ? { vista } : {}) })
    setOcupado(true); setError(null)
    try {
      try { await enviar(elegido.vista) } catch (e) {
        if (!(e.estado === 409 && e.datos && e.datos.conflicto)) throw e
        const r = await confirmar({ titulo: 'Alguien la cambió mientras tanto', texto: cambioDe(e.datos), tono: 'aviso', textoConfirmar: 'Ver la nueva', textoSecundario: 'Reemplazar de todos modos', textoCancelar: 'Cerrar' })
        if (r !== 'otro') { // el archivo queda ofrecido en la fila; quien ya vio la nueva no vuelve a recibir el mismo aviso
          setElegidos((x) => ({ ...x, [nombre]: { ...elegido, vista: r ? e.datos.en : elegido.vista } }))
          if (r) { await cargar(); setViendo(nombre) }
          setOcupado(false); return
        }
        await enviar(e.datos.en)
      }
      quitarElegido(nombre)
      await cargar()
      if (aviso) aviso('Plantilla reemplazada. Si estaba aprobada, queda por revisar de nuevo.')
    } catch (e) { setError({ en: 'var-' + nombre, texto: e.message || 'No se pudo reemplazar la plantilla.' }) }
    setOcupado(false)
  }
  // Archivar: no se borran; salen de las categorías, del índice de n8n y del reparto de variantes (los recursos ya generados siguen pudiéndose editar). Se pueden restaurar.
  const subidasActivas = d ? d.plantillas.filter((n) => d.subidas && d.subidas[n]) : []
  const archivarTodas = async () => {
    const uso = await usoDeGrupo('?solo=activas')
    if (!(await confirmar({ titulo: '¿Archivar las ' + subidasActivas.length + ' plantillas subidas?', texto: uso + '\nSalen de todas las categorías y dejan de ofrecerse a n8n (no se borran y se pueden restaurar). Lo asignado con ellas en los cursos quedará sin plantilla hasta volver a prepararlo.', tono: 'aviso', textoConfirmar: 'Archivar todas' }))) return
    hacer(() => api('POST', '/plantillas/subidas/archivar-todas', {}), 'Plantillas archivadas: las categorías quedaron limpias', 'todas')
  }
  // Cuántas plantillas de un grupo están puestas en cursos (lo cuenta el servidor).
  const usoDeGrupo = async (filtro) => {
    setOcupado(true)
    const u = await api('GET', '/plantillas/subidas-uso' + filtro).catch(() => null)
    setOcupado(false)
    if (!u || typeof u.enUso !== 'number') return 'No se pudo comprobar cuántas están puestas en cursos.'
    if (!u.enUso) return 'Ninguna está puesta en un curso.'
    return u.enUso + ' de ellas ' + (u.enUso === 1 ? 'está puesta' : 'están puestas') + ' en ' + u.cursos + (u.cursos === 1 ? ' curso' : ' cursos') + ' (' + u.recursos + (u.recursos === 1 ? ' recurso' : ' recursos') + ').'
  }
  const archivarCategoria = async (c) => {
    const n = (todasPorCategoria[c.id] || []).filter((x) => d.subidas && d.subidas[x]).length
    const uso = await usoDeGrupo('?categoria=' + encodeURIComponent(c.id) + '&solo=activas')
    if (!(await confirmar({ titulo: '¿Archivar las plantillas de ' + c.id + '?', texto: uso + '\nSe archivarán las ' + n + ' plantillas subidas de ' + c.id + ' · ' + c.nombre + ': salen de la categoría y dejan de ofrecerse a n8n (no se borran, quedan en «Archivadas» agrupadas por categoría y se pueden restaurar).', tono: 'aviso', textoConfirmar: 'Archivar' }))) return
    hacer(() => api('POST', '/plantillas/subidas/archivar-todas', { categoria: c.id }), 'Plantillas de ' + c.id + ' archivadas', c.id)
  }
  // ELIMINAR en bloque (sin vuelta atrás): hay que escribir ELIMINAR. Los recursos ya generados con esas plantillas ya no se podrán abrir en el editor.
  const eliminarEnBloque = async (solo) => {
    const nArch = d && d.archivadas ? d.archivadas.length : 0
    const n = solo === 'archivadas' ? nArch : subidasActivas.length + nArch
    const uso = await usoDeGrupo('?solo=' + (solo === 'archivadas' ? 'archivadas' : 'todas'))
    const r = await pedirTexto({
      titulo: '¿Eliminar ' + n + (solo === 'archivadas' ? ' plantillas archivadas?' : ' plantillas subidas?'),
      texto: uso + '\n' + (solo === 'archivadas' ? '' : 'Son las de las categorías y las archivadas. ') + 'No se puede deshacer: se borran de Praxia y los recursos que ya se generaron con ellas ya no se podrán abrir en el editor. Las categorías no se borran y su numeración vuelve a empezar en v01.',
      etiqueta: 'Escriba ELIMINAR para confirmar', validar: (v) => (v.trim().toUpperCase() === 'ELIMINAR' ? '' : 'Escriba ELIMINAR para confirmar.'), textoConfirmar: 'Eliminar'
    })
    if (r === null) return
    hacer(() => api('POST', '/plantillas/subidas/eliminar-todas', { confirmar: true, solo }), 'Plantillas eliminadas', solo === 'archivadas' ? 'arch' : 'todas')
  }
  const restaurar = (nombre) => hacer(() => api('PUT', '/plantillas/subidas/' + encodeURIComponent(nombre) + '/archivo', { archivada: false }), 'Plantilla restaurada', 'arch')
  const ocultar = (nombre, oculta) => hacer(() => api('PUT', '/plantillas/ocultas/' + encodeURIComponent(nombre), { oculta }), oculta ? 'Quitada de n8n' : 'Vuelve a ofrecerse a n8n', 'var-' + nombre)
  const eliminar = async (nombre, delSistema = false) => {
    if (!delSistema) {
      setOcupado(true)
      const uso = await api('GET', '/plantillas/subidas/' + encodeURIComponent(nombre) + '/uso').catch(() => false)
      setOcupado(false)
      if (!(await confirmar({ titulo: '¿Eliminar ' + verNombre(nombre) + '?', texto: textoUso(uso) + '\nSe borra la plantilla y deja de ofrecerse a n8n; no se puede deshacer.', tono: 'peligro', textoConfirmar: 'Eliminar' }))) return
    }
    hacer(async () => { await api('DELETE', (delSistema ? '/plantillas/sistema/' : '/plantillas/subidas/') + encodeURIComponent(nombre)); setBorrarSub('') }, 'Plantilla eliminada', 'var-' + nombre)
  }

  const idValido = nueva ? RE_ID.test(nueva.id.trim().toUpperCase()) : false
  const idRepetido = nueva && d ? d.categorias.some((c) => c.id === nueva.id.trim().toUpperCase()) : false
  const propsFila = { categorias: d ? d.categorias : [], puedeCambiar, ocupado, onAsignar: asignar, onReemplazar: reemplazar, elegidos, onElegido: (n) => ponerArchivo(n, elegidos[n]), onQuitarElegido: quitarElegido, onEliminar: eliminar, onOcultar: ocultar, onVer: setViendo, confirmando: borrarSub, setConfirmando: setBorrarSub }
  const falloDe = (n) => (error && error.en === 'var-' + n ? error.texto : '')
  const OPC_TIPO = [['recurso', 'Recurso'], ['actividad', 'Actividad'], ['bibliografia', 'Bibliografía']]

  return (
    <div className="cat">
      <p className="lead cat-lead">Cada categoría es un tipo de HTML del catálogo, con su ID, y puede ser un <b>recurso</b> o una <b>actividad de autoaprendizaje</b> (como un crucigrama). Reúne las variantes que n8n puede elegir al generar. {puedeCambiar ? 'Cree categorías y suba variantes nuevas.' : 'Solo quien revisa las plantillas puede cambiarlas.'}</p>
      {falloCarga && <ErrorCarga texto={falloCarga} onReintentar={cargar} />}
      {!d && !falloCarga && <p className="help">Cargando…</p>}

      {d && (
        <>
          <div className="cat-tipos" role="tablist" aria-label="Tipo de HTML">
            {['recurso', 'actividad', 'bibliografia'].map((t) => (
              <button key={t} role="tab" aria-selected={ver === t} className={ver === t ? 'on' : ''} onClick={() => { setVer(t); setGrupo(''); setBuscar('') }}>{TIPOS[t][0]} <span>· {cuantas(t)}</span></button>
            ))}
          </div>

          {puedeCambiar && subidasActivas.length > 0 && (
            <div className="cat-arch-barra">
              <span><b>{subidasActivas.length}</b> {subidasActivas.length === 1 ? 'plantilla subida' : 'plantillas subidas'} en las categorías</span>
              <button type="button" className="btn sm" disabled={ocupado} onClick={archivarTodas} title="Las deja guardadas pero fuera de las categorías y de n8n, para volver a subirlas limpias">Archivar todas</button>
              {esAdmin && <button type="button" className="btn danger sm" disabled={ocupado} onClick={() => eliminarEnBloque('todas')} title="Las borra de Praxia (no se puede deshacer) y la numeración vuelve a empezar">Eliminar todas…</button>}
              {falla('todas')}
            </div>
          )}

          {delTipo.length > 1 && (
            <div className="cat-filtro">
              {grupos.length > 1 && (
                <div className="cat-chips" role="group" aria-label="Filtrar por categoría">
                  <button type="button" className={'cat-chip' + (!grupo ? ' on' : '')} aria-pressed={!grupo} onClick={() => setGrupo('')}>Todas <span>{delTipo.length}</span></button>
                  {grupos.map((g) => <button key={g.k} type="button" className={'cat-chip' + (grupo === g.k ? ' on' : '')} aria-pressed={grupo === g.k} onClick={() => setGrupo(grupo === g.k ? '' : g.k)}>{g.nombre} <span>{g.n}</span></button>)}
                </div>
              )}
              <input type="search" className="cat-buscar" placeholder="Buscar por ID o nombre…" aria-label="Buscar categoría por ID o nombre" value={buscar} onChange={(e) => setBuscar(e.target.value)} />
            </div>
          )}

          {puedeCambiar && (
            <div className="cat-barra">
              {!nueva && (
                <>
                  <button className="btn" onClick={() => setNueva({ id: '', nombre: '', tipo: ver, formaciones: {} })}>+ Nueva categoría de {ver === 'actividad' ? 'actividad' : ver === 'bibliografia' ? 'bibliografía' : 'recurso'}</button>
                </>
              )}
              {nueva && (
                <form className="card cat-form" onSubmit={(e) => { e.preventDefault(); if (idValido && !idRepetido && nueva.nombre.trim()) crear() }}>
                  <div className="cat-campo"><span className="cat-lbl">Se crea como</span><span className="cat-tipo-fijo">{nueva.tipo === 'actividad' ? 'Actividad' : nueva.tipo === 'bibliografia' ? 'Bibliografía' : 'Recurso'}</span><small>{nueva.tipo === 'bibliografia' ? 'Una plantilla por formación para mostrar las referencias de cada recurso.' : nueva.tipo === 'actividad' ? 'Una actividad de autoaprendizaje (como un crucigrama).' : 'Un tipo de HTML que n8n elige para mostrar contenido.'}</small></div>
                  <label>ID del catálogo
                    <input value={nueva.id} onChange={(e) => { const id = e.target.value; const fid = formacionDelId(id); setNueva({ ...nueva, id, ...(fid ? { formaciones: { [fid]: (nueva.formaciones || {})[fid] || 'P' } } : {}) }) }} placeholder={nueva.tipo === 'actividad' ? 'ACT-G-01' : 'G-13'} maxLength={16} aria-invalid={!!nueva.id && (!idValido || idRepetido)} />
                    <small className={nueva.id && (!idValido || idRepetido) ? 'mal' : ''}>{idRepetido ? 'Ya existe una categoría con ese ID.' : 'Letras y número: G-13, PRE-10, ACT-G-01, ACT-E-03-TEC…'}</small>
                  </label>
                  <label>Nombre
                    <input value={nueva.nombre} onChange={(e) => setNueva({ ...nueva, nombre: e.target.value })} placeholder={nueva.tipo === 'actividad' ? 'Crucigrama' : 'Tarjetas de repaso'} maxLength={120} />
                  </label>
                  <div className="cat-form-forms">
                    <div className="cat-form-forms-cab">
                      <b>Formaciones <em>opcional</em></b>
                      <span>Marque para qué formaciones sirve esta categoría y si es <b>P</b> (prioritaria) o <b>C</b> (complementaria). Puede dejarlo en blanco y cambiarlo después con «Editar».</span>
                    </div>
                    <EditorFormaciones valor={nueva.formaciones || {}} fija={formacionDelId(nueva.id)} onChange={(formaciones) => setNueva({ ...nueva, formaciones })} />
                  </div>
                  <div className="cat-form-acc">
                    <button className="btn" type="submit" disabled={ocupado || !idValido || idRepetido || !nueva.nombre.trim()}>Crear</button>
                    <button className="btn sec" type="button" onClick={() => setNueva(null)}>Cancelar</button>
                  </div>
                  {falla('nueva')}
                </form>
              )}
            </div>
          )}

          <div className="cat-lista">
            {visibles.map((c, i) => {
              const n = (porCategoria[c.id] || []).length
              const g = grupoDe(c)
              const titulo = conTitulos && (i === 0 || grupoDe(visibles[i - 1]).k !== g.k)
              return (
                <Fragment key={c.id}>
                {titulo && <h3 className="cat-grupo">{g.nombre} <span>{(grupos.find((x) => x.k === g.k) || {}).n}</span></h3>}
                <section id={'cat-' + c.id} className={'card cat-card cat-res' + (n ? '' : ' vacia') + (edit && edit.id === c.id ? ' editando' : '')}>
                  <header className="cat-cab">
                    <span className="cat-id">{c.id}</span>
                    {edit && edit.id === c.id ? (
                      <form className="cat-ren" onSubmit={(e) => { e.preventDefault(); if (edit.nombre.trim()) guardarEdicion() }}>
                        <input aria-label="Nombre de la categoría" value={edit.nombre} onChange={(e) => setEdit({ ...edit, nombre: e.target.value })} maxLength={120} autoFocus />
                        <div className="cat-ren-acc">
                          <Seg chico valor={edit.tipo} onChange={(tipo) => setEdit({ ...edit, tipo })} opciones={OPC_TIPO} etiqueta="Tipo" />
                          <button className="btn sm" type="submit" disabled={ocupado || !edit.nombre.trim()}>Guardar</button>
                          <button className="btn sec sm" type="button" onClick={() => setEdit(null)}>Cancelar</button>
                        </div>
                        <EditorFormaciones valor={edit.formaciones || {}} fija={formacionDelId(edit.id)} onChange={(formaciones) => setEdit({ ...edit, formaciones })} />
                      </form>
                    ) : (
                      <h3>{c.nombre}</h3>
                    )}
                    {!(edit && edit.id === c.id) && <span className="cat-cuenta" title={n + (n === 1 ? ' variante' : ' variantes')}><b>{n}</b><small>{n === 1 ? 'variante' : 'variantes'}</small></span>}
                  </header>
                  {!(edit && edit.id === c.id) && <EtiquetasFormacion lista={(d.formaciones || {})[c.id]} />}
                  {puedeCambiar && !(edit && edit.id === c.id) && (
                    <div className="cat-acc">
                      <button className="btn sec sm" aria-expanded={gestionando === c.id} onClick={() => setGestionando(gestionando === c.id ? '' : c.id)}>{gestionando === c.id ? 'Cerrar variantes' : 'Gestionar variantes'}</button>
                      {(todasPorCategoria[c.id] || []).some((x) => d.subidas && d.subidas[x]) && <button className="btn sec sm" disabled={ocupado} onClick={() => archivarCategoria(c)} title="Deja guardadas las plantillas subidas de esta categoría pero fuera de ella y de n8n">Archivar variantes</button>}
                      <button className="btn sec sm" onClick={() => setEdit({ id: c.id, nombre: c.nombre, tipo: c.tipo, formaciones: Object.fromEntries(((d.formaciones || {})[c.id] || []).map((f) => [f.formacion, f.prioridad])) })}>Editar</button>
                      {borrar === c.id
                        ? <><button className="btn danger sm" disabled={ocupado} onClick={() => quitar(c.id)}>Sí, eliminar</button><button className="btn sec sm" onClick={() => setBorrar('')}>No</button></>
                        : <button className="btn danger sm" onClick={() => setBorrar(c.id)}>Eliminar</button>}
                    </div>
                  )}
                  {falla(c.id)}
                  {borrar === c.id && <p className="help cat-aviso">Sus {(todasPorCategoria[c.id] || []).length} plantillas quedarán «sin categoría». Las plantillas no se borran.</p>}
                  {puedeCambiar && gestionando === c.id && (
                    <div className="cat-gestion">
                      <p className="cs-info"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 8h.01" /></svg><span><b>Subidas por una persona:</b> se reemplazan o se eliminan. <b>Del sistema:</b> no se borran; se pueden ocultar de n8n y volver a mostrar.</span></p>
                      {(todasPorCategoria[c.id] || []).length
                        ? <ul className="cs-lista una">{todasPorCategoria[c.id].map((nom) => <FilaSin resaltada={nom === resaltada} compacta key={nom} nombre={nom} actual={c.id} subida={d.subidas && d.subidas[nom]} oculta={ocultas.has(nom)} fallo={falloDe(nom)} {...propsFila} />)}</ul>
                        : <p className="help cat-vacia">Esta categoría todavía no tiene variantes.</p>}
                    </div>
                  )}
                </section>
                </Fragment>
              )
            })}
            {visibles.length === 0 && <div className="cat-ninguna">{delTipo.length ? 'Ninguna categoría coincide con el filtro.' : 'No hay categorías de ' + TIPOS[ver][0].toLowerCase() + '. ' + (puedeCambiar ? 'Cree la primera con «+ Nueva categoría».' : '')}</div>}
          </div>

          {deshacer && (
            <div className="msg ok cat-deshacer" role="status">
              <span>{deshacer.nombres.length === 1 ? '1 plantilla quedó' : deshacer.nombres.length + ' plantillas quedaron'} en {deshacer.categoria}.</span>
              <button type="button" className="btn sec sm" disabled={ocupado} onClick={deshacerTodas}>Deshacer</button>
            </div>
          )}
          {!sin.length && falla('masiva')}
          {sin.length > 0 && (
            <section className="card cat-card cat-sin hay cs-card">
              <button type="button" className="cs-tog" aria-expanded={sinAbierta} onClick={() => setSinAbierta(!sinAbierta)}>
                <span className="cs-warn" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 9v4M12 17h.01" /><path d="M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" /></svg></span>
                <span className="cs-tit">
                  <b>Sin categoría <em>{sin.length} {sin.length === 1 ? 'plantilla' : 'plantillas'}</em></b>
                  <small>n8n no usa estas plantillas hasta que tengan categoría.{puedeCambiar ? ' Elija la de cada una o, si no se van a usar, ocúltelas de n8n.' : ''}</small>
                </span>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ transform: sinAbierta ? 'rotate(180deg)' : 'none', transition: 'transform .2s' }}><path d="M6 9l6 6 6-6" /></svg>
              </button>
              {sinAbierta && (
                <>
                  {puedeCambiar && sin.length > 1 && (
                    <div className="cs-masiva">
                      <span>Misma categoría para todas</span>
                      <ListaCategorias valor={paraTodas} categorias={d.categorias} ocupado={ocupado} onChange={setParaTodas} etiqueta="Categoría para todas" vacio="Elegir categoría…" />
                      <button type="button" className="btn sm" disabled={ocupado || !paraTodas} onClick={asignarTodas}>Aplicar a {sin.length === 2 ? 'las 2' : 'las ' + sin.length}</button>
                    </div>
                  )}
                  {falla('masiva')}
                  <ul className="cs-lista">{sin.map((n) => <FilaSin key={n} nombre={n} subida={d.subidas && d.subidas[n]} oculta={ocultas.has(n)} fallo={falloDe(n)} {...propsFila} />)}</ul>
                </>
              )}
            </section>
          )}
        </>
      )}
      {d && (d.archivadas || []).length > 0 && (() => {
        const q = buscarArch.trim().toLowerCase()
        const lista = d.archivadas.filter((a) => !q || (a.nombre + ' ' + (a.categoria || 'sin categoria')).toLowerCase().includes(q))
        const grupos = new Map()
        lista.forEach((a) => { const k = a.categoria || ''; if (!grupos.has(k)) grupos.set(k, []); grupos.get(k).push(a) })
        const claves = [...grupos.keys()].sort((x, y) => (x === '' ? 1 : 0) - (y === '' ? 1 : 0) || x.localeCompare(y, undefined, { numeric: true }))
        const titulo = (k) => { const c = d.categorias.find((x) => x.id === k); return k ? k + (c ? ' · ' + c.nombre : '') : 'Sin categoría' }
        return (
          <details className="cat-arch">
            <summary>Archivadas <span>{d.archivadas.length}</span></summary>
            <p className="help">No se ven en las categorías ni las recibe n8n, pero siguen guardadas (y se siguen entregando por su dirección para editar los recursos que ya se generaron con ellas). Aquí quedan agrupadas por la categoría de la que salieron.</p>
            {esAdmin && <p className="cat-arch-elim"><button type="button" className="btn danger sm" disabled={ocupado} onClick={() => eliminarEnBloque('archivadas')}>Eliminar las {d.archivadas.length} archivadas…</button></p>}
            <input type="search" className="cat-arch-buscar" placeholder="Buscar una archivada por nombre o categoría…" aria-label="Buscar entre las archivadas" value={buscarArch} onChange={(e) => setBuscarArch(e.target.value)} />
            {falla('arch')}
            {claves.length === 0 && <p className="help">No hay archivadas que coincidan con la búsqueda.</p>}
            {claves.map((k) => (
              <details key={k || 'sin'} className="cat-arch-g" open={!!q}>
                <summary>{titulo(k)} <span>{grupos.get(k).length}</span></summary>
                <ul>
                  {grupos.get(k).map((a) => (
                    <li key={a.nombre}>
                      <span className="cat-arch-n" title={a.nombre}>{a.nombre.toUpperCase()}</span>
                      <span className="cat-arch-i">{a.archivadaEn ? 'archivada ' + new Date(a.archivadaEn).toLocaleDateString('es-CO', { dateStyle: 'medium' }) : ''}{a.por ? ' por ' + a.por : ''}</span>
                      <button type="button" className="lnk" onClick={() => setViendo(a.nombre)}>Ver</button>
                      {puedeCambiar && <button type="button" className="lnk" disabled={ocupado} onClick={() => restaurar(a.nombre)}>Restaurar</button>}
                    </li>
                  ))}
                </ul>
              </details>
            ))}
          </details>
        )
      })()}
      {viendo && <VistaPlantilla nombre={viendo} subida={!!(d && ((d.subidas && d.subidas[viendo]) || (d.archivadas || []).some((x) => x.nombre === viendo)))} categoria={d ? (d.categorias.find((c) => c.id === d.asignaciones[viendo]) || null) : null} onCerrar={() => setViendo('')} />}
      {dialogo}
      {dialogoTexto}
    </div>
  )
}
