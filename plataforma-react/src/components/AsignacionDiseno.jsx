import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { api } from '../lib/api.js'
import { sinGuardar, useSinGuardar } from '../lib/sin-guardar.js'
import { useConfirmar } from './Confirmar.jsx'
import Titulo from './Titulo.jsx'
import BuscarCurso, { coincideCurso } from './BuscarCurso.jsx'
import AsignarAuditores from './AsignarAuditores.jsx'
import './asignacion-diseno.css'

// «Asignación a diseño» (coordinación): cursos que los docentes enviaron a diseño; se asignan a uno o varios diseñadores (chips + panel de búsqueda), a mano o con «Asignación rápida» (el de menor carga).
const ESTADOS = { en_diseno: ['warn', 'Sin asignar'], asignado: ['ok', 'Asignado'], en_revision_docente: ['info', 'En revisión del docente'] }
const FILTROS = [['todos', 'Todos'], ['sin', 'Sin asignar'], ['asignados', 'Asignados'], ['revision', 'En revisión']]
// Avance del curso en 4 pasos (Matrices → H5P → Aprobación → Revisión del docente) a partir de `f.avance` (bandeja).
// Cada paso: hecho / actual (con % y cifra) / pendiente; error en rojo. El primero sin terminar es el actual.
export function pasosDe(f) {
  const a = f.avance || {}; const m = a.matrices || {}; const h = a.h5p || {}
  const totMat = Math.max(a.unidades || 0, m.total || 0)
  const p = [
    { k: 'mat', t: 'Matrices', corto: 'Mat', hechos: m.listas || 0, total: totMat, error: (m.error || 0) > 0, enCurso: (m.generando || 0) > 0, de: 'unidades' },
    { k: 'h5p', t: 'H5P', corto: 'H5P', hechos: h.generados || 0, total: h.total || 0, error: (h.error || 0) > 0, enCurso: (h.en_proceso || 0) > 0, de: 'recursos' },
    { k: 'apr', t: 'Aprobación', corto: 'Apr', hechos: h.aprobados || 0, total: h.total || 0, de: 'aprobados' },
    // Con las cuentas de la auditoría (lista del diseñador) el último paso son las revisiones de los auditores, por temas.
    f.auditoria && f.estado !== 'en_revision_docente' ? { k: 'rev', t: 'Auditoría', corto: 'Aud', hechos: f.auditoria.aprobados || 0, total: f.auditoria.temas || 0, de: 'temas aprobados' } : { k: 'rev', t: 'Revisión docente', corto: 'Rev', hechos: 0, total: 0 }
  ]
  const hecho = (x) => x.total > 0 && x.hechos >= x.total
  let actual = f.estado === 'en_revision_docente' ? 3 : p.findIndex((x, i) => i < 3 && !hecho(x))
  if (actual < 0) actual = 3
  return { pasos: p.map((x, i) => ({ ...x, estado: i < actual ? 'hecho' : i === actual ? 'actual' : 'pendiente' })), actual, correcciones: a.correcciones || 0 }
}
const coincide = (f, filtro) => filtro === 'todos' || (filtro === 'sin' && f.estado === 'en_diseno') || (filtro === 'asignados' && f.estado === 'asignado') || (filtro === 'revision' && f.estado === 'en_revision_docente')
export const fecha = (t) => { try { return new Date(t).toLocaleDateString() } catch { return '' } }
export const mismos = (a, b) => a.length === b.length && a.every((x) => b.includes(x))
export const RAYO = <svg className="asd-rayo" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M13 2 4 14h7l-1 8 9-12h-7z" /></svg>

// Solo presentación: iconos en línea y color estable del avatar según el nombre.
export const ico = (d, t = 14) => <svg width={t} height={t} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>
export const ICO_ESTADO = {
  en_diseno: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  asignado: <><circle cx="12" cy="12" r="9" /><path d="m8 12 3 3 5-6" /></>,
  en_revision_docente: <><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></>
}
export const ICO_FECHA = <><rect x="3" y="5" width="18" height="16" rx="3" /><path d="M8 3v4M16 3v4M3 10h18" /></>
// Fondos suaves con texto oscuro (contraste AA).
const PALETA = [['#dcefe9', '#0a5c4e'], ['#e3eafc', '#27408f'], ['#f6e8cf', '#6d4a05'], ['#f8e1e4', '#8c2740'], ['#ece4f8', '#563189'], ['#dceef6', '#135a75'], ['#e8f1d3', '#47600f'], ['#fbe5d6', '#8a3d0e']]
export const colorAv = (n) => {
  const [background, color] = PALETA[[...norm(n)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % PALETA.length]
  return { background, color }
}

export const iniciales = (n) => String(n || '?').trim().split(/\s+/).slice(0, 2).map((p) => p[0]).join('').toUpperCase()
const norm = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
export const cursosTxt = (n) => n + ' ' + (n === 1 ? 'curso' : 'cursos')
const MAX_CHIPS = 4

// Panel flotante (en el body, para que no lo recorte la tarjeta) anclado al botón; se reubica si no cabe abajo o a la derecha.
// `aplicar` ({ texto, onAplicar }): modo «en masa», el pie trae Cancelar + el botón que aplica a los cursos marcados.
// `detalle(o)`: texto bajo el nombre en lugar de la carga (p. ej. «en 3 de 5 cursos»); `sinMenor` oculta «Menor carga».
// `textos`: cómo se llama a las personas de la lista (los auditores usan el mismo panel).
const DE_DISENO = { buscar: 'Buscar diseñador', lista: 'Diseñadores disponibles' }
export function PanelDisenadores({ id, ancla, titulo, opciones, ids, ocupado, onToggle, onCerrar, aplicar, guardar, detalle, sinMenor, textos = DE_DISENO }) {
  const panel = useRef(null)
  const [q, setQ] = useState('')
  const [pos, setPos] = useState({ top: -9999, left: 0, width: 340 })
  const menor = useMemo(() => Math.min(...opciones.filter((o) => !o.inactivo).map((o) => o.carga ?? 0)), [opciones])
  // «Menor carga» solo orienta si pocos comparten el mínimo; si casi todos están en 0, marcarlos a todos no ayuda a elegir.
  const nMenor = useMemo(() => opciones.filter((o) => !o.inactivo && (o.carga ?? 0) === menor).length, [opciones, menor])
  const lista = useMemo(() => {
    const n = norm(q)
    return opciones.filter((o) => !n || norm(o.nombre).includes(n) || norm(o.correo).includes(n))
  }, [opciones, q])

  useLayoutEffect(() => {
    const colocar = () => {
      if (!ancla || !panel.current) return
      const r = ancla.getBoundingClientRect()
      const vw = window.innerWidth, vh = window.innerHeight
      const width = Math.min(340, vw - 16)
      const left = Math.max(8, Math.min(r.left, vw - width - 8))
      const h = panel.current.offsetHeight
      const abajo = vh - r.bottom - 12, arriba = r.top - 12
      const subir = h > abajo && arriba > abajo
      setPos({ left, width, top: subir ? Math.max(8, r.top - 6 - h) : r.bottom + 6 })
    }
    colocar()
    window.addEventListener('resize', colocar)
    window.addEventListener('scroll', colocar, true)
    return () => { window.removeEventListener('resize', colocar); window.removeEventListener('scroll', colocar, true) }
  }, [ancla, lista.length])

  useEffect(() => {
    panel.current?.querySelector('input[type="search"]')?.focus()
    const fuera = (e) => { if (!panel.current?.contains(e.target) && !ancla?.contains(e.target)) onCerrar(false) }
    const tecla = (e) => { if (e.key === 'Escape') { e.preventDefault(); onCerrar(true) } }
    document.addEventListener('mousedown', fuera)
    document.addEventListener('keydown', tecla)
    return () => { document.removeEventListener('mousedown', fuera); document.removeEventListener('keydown', tecla) }
  }, [])

  const flechas = (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    const els = [...panel.current.querySelectorAll('input[type="search"], .asd-op input:not(:disabled)')]
    const i = els.indexOf(document.activeElement)
    if (i < 0) return
    e.preventDefault()
    els[Math.max(0, Math.min(els.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))].focus()
  }

  return createPortal(
    <div className="asd-pop" id={id} ref={panel} role="dialog" aria-label={titulo} style={{ top: pos.top, left: pos.left, width: pos.width }} onKeyDown={flechas}>
      <input type="search" className="asd-pop-q" placeholder="Buscar por nombre o correo" aria-label={textos.buscar} value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="asd-pop-lista" role="group" aria-label={textos.lista}>
        {lista.length === 0 && <p className="asd-pop-vacio">Nadie coincide con la búsqueda.</p>}
        {lista.map((o) => (
          <label key={o.id} className={'asd-op' + (ids.includes(o.id) ? ' on' : '')}>
            <input type="checkbox" checked={ids.includes(o.id)} disabled={!!ocupado} onChange={() => onToggle(o.id)} />
            <span className="asd-av" style={colorAv(o.nombre)} aria-hidden="true">{iniciales(o.nombre)}</span>
            <span className="asd-op-txt"><b>{o.nombre}</b><small>{detalle ? detalle(o) : o.inactivo ? '(inactivo)' : cursosTxt(o.carga ?? 0)}</small></span>
            {!sinMenor && !o.inactivo && nMenor <= 3 && (o.carga ?? 0) === menor && <span className="asd-menor">Menor carga</span>}
          </label>
        ))}
      </div>
      {aplicar
        ? <div className="asd-pop-pie"><span>{ids.length} {ids.length === 1 ? 'seleccionado' : 'seleccionados'}</span><span className="asd-pop-acc"><button type="button" className="btn sm sec" onClick={() => onCerrar(true)}>Cancelar</button><button type="button" className="btn sm" disabled={!ids.length || !!ocupado} onClick={aplicar.onAplicar}>{aplicar.texto}</button></span></div>
        : <div className="asd-pop-pie"><span>{ids.length} {ids.length === 1 ? 'seleccionado' : 'seleccionados'}</span>{guardar
            ? <button type="button" className="btn sm" disabled={!!ocupado} onClick={() => { onCerrar(true); guardar.onGuardar() }}>{guardar.texto}</button>
            : <button type="button" className="btn sm" onClick={() => onCerrar(true)}>Listo</button>}</div>}
    </div>, document.body)
}

// Columna «Avance»: 4 segmentos (uno por paso) y debajo el paso actual con su cifra. El detalle completo va en el título y para lectores de pantalla.
export function Avance({ f }) {
  const { pasos, actual, correcciones } = pasosDe(f)
  const a = pasos[actual]
  const sinEmpezar = actual === 0 && a.hechos === 0 && !a.enCurso && !a.error
  const cifra = (x) => (x.total ? x.hechos + '/' + x.total : '')
  const detalle = pasos.map((x) => x.t + ': ' + (x.estado === 'hecho' ? 'listo' : x.estado === 'pendiente' ? 'pendiente' : x.error ? 'con errores' + (x.total ? ' (' + cifra(x) + ')' : '') : x.total ? cifra(x) + ' ' + x.de : 'en curso')).join(' · ') + (correcciones ? ' · ' + correcciones + (correcciones === 1 ? ' corrección abierta' : ' correcciones abiertas') : '')
  return (
    <div className="asd-avance" title={detalle}>
      <span className="asd-lbl">Avance</span>
      <span className="asd-sr">{'Avance: ' + detalle}</span>
      <div className="asd-pasos" aria-hidden="true">
        {pasos.map((x) => (
          <span key={x.k} className={'asd-paso ' + x.estado + (x.estado === 'actual' && x.error ? ' error' : '') + (x.estado === 'actual' && x.enCurso ? ' encurso' : '')}
            style={x.estado === 'actual' ? { '--p': (x.total ? Math.round((x.hechos / x.total) * 100) : 0) + '%' } : undefined}>
            <i />
          </span>
        ))}
      </div>
      <div className="asd-paso-txt" aria-hidden="true">
        <b className={a.error ? 'error' : ''}>{sinEmpezar ? 'Sin empezar' : a.t}</b>
        {!sinEmpezar && a.total > 0 && <span>{cifra(a)}</span>}
        {a.enCurso && !a.error && <span className="asd-paso-vivo" title="Generando">●</span>}
        {correcciones > 0 && <span className="asd-paso-corr" title={correcciones + ' correcciones abiertas'}>{correcciones} corr.</span>}
      </div>
    </div>
  )
}

export const ArteVacio = () => (
  <svg className="asd-vacio-arte" width="160" height="112" viewBox="0 0 160 112" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <ellipse className="asd-arte-fondo" cx="80" cy="60" rx="72" ry="48" />
    <rect className="asd-arte-hoja atras" x="46" y="18" width="62" height="74" rx="9" transform="rotate(-8 77 55)" />
    <rect className="asd-arte-hoja" x="52" y="20" width="62" height="74" rx="9" />
    <path className="asd-arte-linea" d="M64 38h38M64 50h38M64 62h22" />
    <circle className="asd-arte-sello" cx="112" cy="80" r="17" />
    <path className="asd-arte-check" d="m104 80 6 6 11-12" />
    <path className="asd-arte-chispa" d="M28 30v10M23 35h10M136 30v8M132 34h8" />
  </svg>
)
export const Esqueleto = () => (
  <div className="asd-sk" role="status">
    <span className="asd-sk-voz">Cargando…</span>
    {[0, 1, 2, 3].map((i) => (
      <div className="asd-sk-fila" key={i} aria-hidden="true">
        <span className="pl-sk asd-sk-av" />
        <span className="asd-sk-col"><span className="pl-sk asd-sk-nom" /><span className="pl-sk asd-sk-sub" /></span>
        <span className="pl-sk asd-sk-pill" />
        <span className="pl-sk asd-sk-btn" />
      </div>
    ))}
  </div>
)

// Filtro por diseñador (o por auditor, con `textos`): una sola caja donde se escribe para buscar o se elige de la lista (combobox accesible).
// valor: '' todos · '-' sin diseñador (solo si hay textos.sin) · id. opciones: [{ id, nombre, inactivo, n }].
const FILTRO_DISENO = { filtrar: 'Filtrar por diseñador', quitar: 'Quitar el filtro de diseñador', todos: 'Todos los diseñadores', sin: 'Sin diseñador', lista: 'Diseñadores' }
export function FiltroDisenador({ valor, opciones, sinN, onCambiar, textos = FILTRO_DISENO }) {
  const [q, setQ] = useState(null) // null: no se está escribiendo (la caja muestra lo elegido)
  const [abierto, setAbierto] = useState(false)
  const [activo, setActivo] = useState(0)
  const caja = useRef(null)
  const entrada = useRef(null)
  const todas = useMemo(() => [{ id: '', nombre: textos.todos, fijo: true }, ...(textos.sin ? [{ id: '-', nombre: textos.sin, n: sinN, fijo: true }] : []), ...opciones], [opciones, sinN])
  const elegida = todas.find((o) => o.id === valor)
  const lista = q ? todas.filter((o) => !o.fijo && norm(o.nombre).includes(norm(q))) : todas
  useEffect(() => {
    if (!abierto) return
    const fuera = (e) => { if (!caja.current?.contains(e.target)) { setAbierto(false); setQ(null) } }
    document.addEventListener('mousedown', fuera)
    return () => document.removeEventListener('mousedown', fuera)
  }, [abierto])
  useEffect(() => { document.getElementById('asd-fdis-op-' + activo)?.scrollIntoView({ block: 'nearest' }) }, [activo])
  const elegir = (o) => { onCambiar(o.id); setQ(null); setAbierto(false) }
  const tecla = (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (!abierto) { setAbierto(true); setActivo(0); return }
      setActivo((i) => Math.max(0, Math.min(lista.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1))))
    } else if (e.key === 'Enter' && abierto) {
      e.preventDefault(); if (lista[activo]) elegir(lista[activo])
    } else if (e.key === 'Escape') {
      if (abierto || q !== null) { e.preventDefault(); setAbierto(false); setQ(null) }
    }
  }
  return (
    <div className={'asd-fdis' + (valor ? ' on' : '') + (abierto ? ' abierto' : '')} ref={caja}>
      <svg className="asd-fdis-lupa" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
      <input ref={entrada} type="text" role="combobox" aria-label={textos.filtrar} aria-expanded={abierto} aria-controls="asd-fdis-lista" aria-autocomplete="list"
        aria-activedescendant={abierto && lista[activo] ? 'asd-fdis-op-' + activo : undefined}
        placeholder={textos.filtrar} value={q !== null ? q : valor ? elegida?.nombre || '' : ''}
        onChange={(e) => { setQ(e.target.value); setAbierto(true); setActivo(0) }}
        onFocus={(e) => { e.target.select(); setAbierto(true); setActivo(Math.max(0, todas.findIndex((o) => o.id === valor))) }}
        onClick={() => setAbierto(true)} onKeyDown={tecla} />
      {valor
        ? <button type="button" className="asd-x" aria-label={textos.quitar} onClick={() => { onCambiar(''); setQ(null); entrada.current?.focus() }}>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
        : <svg className="asd-fdis-flecha" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>}
      {abierto && (
        <ul className="asd-fdis-lista" id="asd-fdis-lista" role="listbox" aria-label={textos.lista}>
          {lista.length === 0 && <li className="asd-fdis-vacio">Nadie coincide con «{q}».</li>}
          {lista.map((o, i) => (
            <li key={o.id || 'todos'} id={'asd-fdis-op-' + i} role="option" aria-selected={o.id === valor}
              className={'asd-fdis-op' + (i === activo ? ' activo' : '') + (o.id === valor ? ' elegido' : '') + (o.fijo ? ' fijo' : '')}
              onMouseDown={(e) => { e.preventDefault(); elegir(o) }} onMouseEnter={() => setActivo(i)}>
              {o.fijo ? <span className="asd-av asd-fdis-av-fijo" aria-hidden="true">{o.id === '' ? '∗' : '–'}</span> : <span className="asd-av" style={colorAv(o.nombre)} aria-hidden="true">{iniciales(o.nombre)}</span>}
              <span className="asd-fdis-nom">{o.nombre}{o.inactivo && <small> (inactivo)</small>}</span>
              {o.n !== undefined && <span className="asd-fdis-n">{o.n}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export default function AsignacionDiseno() {
  const [vista, setVista] = useState('disenadores') // disenadores | auditores
  const [filas, setFilas] = useState(null)
  const [disenadores, setDisenadores] = useState([])
  const [filtro, setFiltro] = useState('sin')
  const [filtroDis, setFiltroDis] = useState('') // '' todos · '-' sin diseñador · id de un diseñador
  const [q, setQ] = useState('') // búsqueda por nombre del curso
  const [elegido, setElegido] = useState({}) // clave del curso → ids marcados (sin clave: los actuales)
  const [ocupado, setOcupado] = useState('')
  const [error, setError] = useState('')
  const [abierto, setAbierto] = useState(null) // clave del curso con el panel de diseñadores abierto
  const [sel, setSel] = useState([]) // claves de los cursos marcados para la acción en masa
  const [masivo, setMasivo] = useState(null) // panel en masa abierto: 'agregar' | 'quitar'
  const [idsMasivo, setIdsMasivo] = useState([])
  const [confirmarVaciar, setConfirmarVaciar] = useState(false)
  const [aviso, setAviso] = useState(null) // { texto, drive: [{ curso, nombre, correo }] } tras una acción en masa
  const [confirmar, dialogo] = useConfirmar()
  const botones = useRef({})
  const botonesMasivo = useRef({})
  const casillaTodos = useRef(null)

  const cargar = () => Promise.all([api('GET', '/diseno/bandeja'), api('GET', '/diseno/disenadores')])
    .then(([b, d]) => { setFilas(b); setDisenadores(d) })
    .catch((e) => setError(e.message || 'No se pudo cargar la bandeja.'))
  useEffect(() => { cargar() }, [])

  const clave = (f) => f.propietario_id + '/' + f.proyecto_id
  const actuales = (f) => (f.disenadores || []).map((d) => d.id)
  const marcados = (f) => elegido[clave(f)] || actuales(f)
  const alternar = (f, id) => {
    const base = marcados(f)
    setElegido({ ...elegido, [clave(f)]: base.includes(id) ? base.filter((x) => x !== id) : [...base, id] })
  }
  const cerrarPanel = (devolverFoco) => { const k = abierto; setAbierto(null); if (devolverFoco && k) botones.current[k]?.focus() }
  const descartar = (f) => setElegido((e) => { const n = { ...e }; delete n[clave(f)]; return n })
  useSinGuardar((filas || []).some((f) => elegido[clave(f)] && !mismos(elegido[clave(f)], actuales(f))), 'Eligió diseñadores y aún no los ha asignado.')
  const deDisenador = (f, d) => !d || (d === '-' ? (f.disenadores || []).length === 0 : (f.disenadores || []).some((x) => x.id === d))
  const buscados = useMemo(() => (filas || []).filter((f) => coincideCurso(f, q)), [filas, q]) // pestañas y filtro por diseñador cuentan sobre estos
  const visibles = useMemo(() => buscados.filter((f) => coincide(f, filtro) && deDisenador(f, filtroDis)), [buscados, filtro, filtroDis])
  // Diseñadores para el filtro: los activos y los inactivos que aún figuran en algún curso; la cifra cuenta los cursos de la pestaña actual.
  const opcionesDis = useMemo(() => {
    const m = new Map(disenadores.map((d) => [d.id, { id: d.id, nombre: d.nombre, inactivo: false }]))
    for (const f of filas || []) for (const d of f.disenadores || []) if (!m.has(d.id)) m.set(d.id, { id: d.id, nombre: d.nombre, inactivo: true })
    const enPestana = buscados.filter((f) => coincide(f, filtro))
    return [...m.values()].map((d) => ({ ...d, n: enPestana.filter((f) => deDisenador(f, d.id)).length })).sort((a, b) => String(a.nombre).localeCompare(String(b.nombre), 'es'))
  }, [disenadores, filas, buscados, filtro])
  const sinDisEnPestana = buscados.filter((f) => coincide(f, filtro) && deDisenador(f, '-')).length
  const sinAsignar = (filas || []).filter((f) => f.estado === 'en_diseno' && (f.disenadores || []).length === 0).length

  // ---- selección y acciones en masa (solo sobre los cursos visibles con el filtro actual) ----
  useEffect(() => { setSel([]); setMasivo(null); setConfirmarVaciar(false) }, [filtro, filtroDis, q])
  useEffect(() => { if (filas) setSel((s) => s.filter((k) => filas.some((f) => clave(f) === k))) }, [filas])
  const marcadosMasivo = visibles.filter((f) => sel.includes(clave(f)))
  const todosMarcados = visibles.length > 0 && marcadosMasivo.length === visibles.length
  useEffect(() => { if (casillaTodos.current) casillaTodos.current.indeterminate = marcadosMasivo.length > 0 && !todosMarcados }, [marcadosMasivo.length, todosMarcados])
  const marcar = (f) => { const k = clave(f); setSel((s) => (s.includes(k) ? s.filter((x) => x !== k) : [...s, k])); setConfirmarVaciar(false) }
  const marcarTodos = () => { setSel(todosMarcados ? [] : visibles.map(clave)); setConfirmarVaciar(false) }
  const conDisenador = marcadosMasivo.filter((f) => (f.disenadores || []).length > 0)
  const sinDisenador = marcadosMasivo.length - conDisenador.length
  // Diseñadores presentes en los cursos marcados (para «Quitar»), con cuántos de esos cursos tiene cada uno.
  const presentes = useMemo(() => {
    const m = new Map()
    for (const f of marcadosMasivo) for (const d of f.disenadores || []) m.set(d.id, { ...d, ...(disenadores.find((x) => x.id === d.id) || {}), en: ((m.get(d.id) || {}).en || 0) + 1 })
    return [...m.values()].sort((a, b) => b.en - a.en || String(a.nombre).localeCompare(String(b.nombre), 'es'))
  }, [marcadosMasivo, disenadores])
  const abrirMasivo = (accion) => { setAbierto(null); setConfirmarVaciar(false); setIdsMasivo([]); setMasivo(masivo === accion ? null : accion) }
  const cerrarMasivo = (devolverFoco) => { const a = masivo; setMasivo(null); if (devolverFoco && a) botonesMasivo.current[a]?.focus() }
  const nombreDe = (proyectoId) => { const f = (filas || []).find((x) => x.proyecto_id === proyectoId); return (f && f.curso) || proyectoId }
  const aplicarMasivo = async (accion, disenadorIds = []) => {
    const cursos = marcadosMasivo.map((f) => ({ propietarioId: f.propietario_id, proyectoId: f.proyecto_id }))
    if (!cursos.length) return
    setOcupado('masivo:' + accion); setError(''); setAviso(null)
    try {
      const r = await api('POST', '/diseno/asignar-masivo', { cursos, accion, ...(disenadorIds.length ? { disenadorIds } : {}) })
      const partes = [cursosTxt(r.cambiados) + (r.cambiados === 1 ? ' actualizado' : ' actualizados')]
      if (r.sin_cambio.length) partes.push(cursosTxt(r.sin_cambio.length) + ' sin cambios' + (accion === 'rapido' ? ' (ya tenían diseñador)' : ''))
      setAviso({ texto: partes.join(' · '), drive: r.drive_quitar_a_mano.map((q) => ({ curso: nombreDe(q.proyecto_id), nombre: q.nombre, correo: q.correo })) })
      if (r.fallos.length) setError(r.fallos.length + (r.fallos.length === 1 ? ' curso no se pudo actualizar' : ' cursos no se pudieron actualizar') + ': ' + r.fallos.map((x) => nombreDe(x.proyecto_id) + ' (' + x.error + ')').slice(0, 3).join('; '))
      const tocados = marcadosMasivo.map(clave)
      setMasivo(null); setConfirmarVaciar(false); setSel([]); setElegido((e) => Object.fromEntries(Object.entries(e).filter(([k]) => !tocados.includes(k))))
      await cargar()
    } catch (e) { setError(e.message || 'No se pudo aplicar a los cursos marcados.') }
    setOcupado('')
  }

  const asignar = async (f, rapido) => {
    const ids = marcados(f)
    if (!rapido && ids.length === 0 && actuales(f).length === 0) return // sin diseñadores antes ni ahora: nada que guardar
    setOcupado(clave(f) + (rapido ? '/r' : '')); setError('')
    try {
      rapido ? await api('POST', '/diseno/asignar-rapido', { propietarioId: f.propietario_id, proyectoId: f.proyecto_id })
        : await api('POST', '/diseno/asignar', { propietarioId: f.propietario_id, proyectoId: f.proyecto_id, disenadorIds: ids })
      setElegido((e) => { const n = { ...e }; delete n[clave(f)]; return n })
      await cargar()
    } catch (e) { setError(e.message || 'No se pudo asignar.') }
    setOcupado('')
  }
  const todos = async () => {
    if (!(await confirmar({ titulo: sinAsignar === 1 ? '¿Asignar 1 curso pendiente?' : '¿Asignar los ' + sinAsignar + ' cursos pendientes?', texto: 'Cada curso queda con el diseñador que tenga menos cursos en ese momento.', tono: 'aviso', textoConfirmar: sinAsignar === 1 ? 'Asignar' : 'Asignar ' + sinAsignar + ' cursos' }))) return
    setOcupado('todos'); setError(''); setAviso(null)
    try {
      const r = await api('POST', '/diseno/asignar-rapido-todos', {})
      // A quién quedó cada curso (se arma antes de recargar, con los nombres que ya están en pantalla).
      const hechos = (r.hechos || []).map((h) => ({ curso: h.curso || nombreDe(h.proyecto_id), quien: [].concat(h.disenadores || h.disenador || []).map((x) => (typeof x === 'string' ? x : x.nombre)).filter(Boolean).join(', ') }))
      if (hechos.length) setAviso({ texto: cursosTxt(hechos.length) + (hechos.length === 1 ? ' asignado' : ' asignados'), hechos, drive: [] })
      if (r.fallos.length) setError(r.fallos.length + ' no se pudieron asignar: ' + r.fallos[0].error)
      await cargar()
    } catch (e) { setError(e.message || 'No se pudo asignar.') }
    setOcupado('')
  }

  const cambiarVista = async (v) => {
    if (v === vista) return
    if (vista === 'auditores' && sinGuardar() && !(await confirmar({ titulo: 'Hay cambios sin guardar', texto: 'Si sale de «Auditores pedagógicos» se pierde lo que eligió y no ha guardado.', tono: 'aviso', textoConfirmar: 'Salir sin guardar', textoCancelar: 'Quedarme aquí' }))) return
    setVista(v)
  }

  return (
    <div className="wrapx fade asd-pag">
      {dialogo}
      <Titulo icono="inicio">
        <h1>Asignación a diseño</h1>
        <p className="lead">{vista === 'auditores' ? 'Quién hace la primera revisión de cada curso. La segunda les llega a todos los auditores de calidad, que se reparten los cursos entre ellos.' : 'Cursos enviados a diseño por los docentes. Asigne cada uno a uno o varios diseñadores.'}</p>
      </Titulo>
      <div className="asd-tabs aud-vistas" role="group" aria-label="Qué asignar">
        {[['disenadores', 'Diseñadores'], ['auditores', 'Auditores pedagógicos']].map(([k, t]) => <button key={k} type="button" className={vista === k ? 'on' : ''} aria-pressed={vista === k} onClick={() => cambiarVista(k)}>{t}</button>)}
      </div>
      {vista === 'auditores' ? <AsignarAuditores /> : <>
      {error && <div className="msg err" role="alert">{error}</div>}
      {aviso && (
        <div className="msg ok asd-aviso" role="status">
          <span className="asd-aviso-ico" aria-hidden="true">{ico(<path d="M20 6 9 17l-5-5" />, 16)}</span>
          <div className="asd-aviso-txt">
            <b>Listo: {aviso.texto}.</b>
            {aviso.hechos && <ul>{aviso.hechos.map((h, i) => <li key={i}>«{h.curso}»{h.quien ? ': ' + h.quien : ''}</li>)}</ul>}
            {aviso.drive.length > 0 && (
              <>
                <span>Quite a mano el acceso a la carpeta de Drive (nadie los reemplazó):</span>
                <ul>{aviso.drive.map((d, i) => <li key={i}>{d.nombre} <small>({d.correo})</small> en «{d.curso}»</li>)}</ul>
              </>
            )}
          </div>
          <button type="button" className="asd-x" aria-label="Cerrar aviso" onClick={() => setAviso(null)}>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
        </div>
      )}
      {filas && (
        <div className="asd-resumen">
          {[
            ['warn', 'en_diseno', sinAsignar, 'sin asignar'],
            ['ok', 'asignado', filas.filter((f) => f.estado === 'asignado').length, 'asignados'],
            ['info', 'en_revision_docente', filas.filter((f) => f.estado === 'en_revision_docente').length, 'en revisión']
          ].map(([cls, estado, n, texto]) => {
            const pct = filas.length ? Math.round((n / filas.length) * 100) : 0
            return (
              <div className={'asd-cifra ' + cls} key={estado}>
                <span className="asd-cifra-ico" aria-hidden="true">{ico(ICO_ESTADO[estado], 22)}</span>
                <div className="asd-cifra-txt"><b>{n}</b> <span>{texto}</span></div>
                <small className="asd-cifra-pct">{pct}% del total</small>
                <span className="asd-cifra-barra" aria-hidden="true"><i style={{ width: pct + '%' }} /></span>
              </div>
            )
          })}
        </div>
      )}
      <div className="asd-barra">
        <div className="asd-buscar">
          <BuscarCurso valor={q} onCambiar={setQ} n={visibles.length} />
          <FiltroDisenador valor={filtroDis} opciones={opcionesDis} sinN={sinDisEnPestana} onCambiar={setFiltroDis} />
        </div>
        <div className="asd-tabs" role="group" aria-label="Filtrar cursos">
          {FILTROS.map(([k, t]) => <button key={k} className={'asd-t-' + k + (filtro === k ? ' on' : '')} aria-pressed={filtro === k} onClick={() => setFiltro(k)}>{t} <span>{buscados.filter((f) => coincide(f, k) && deDisenador(f, filtroDis)).length}</span></button>)}
        </div>
        {sinAsignar > 0 && <button className="btn gold sm asd-todos" disabled={ocupado === 'todos'} onClick={todos}>{RAYO}{ocupado === 'todos' ? 'Asignando…' : 'Asignar todos los pendientes (' + sinAsignar + ')'}</button>}
      </div>
      {filas === null && !error && <Esqueleto />}
      {filas && visibles.length === 0 && (
        <div className="asd-vacio">
          <ArteVacio />
          <b>{q.trim() ? 'Ningún curso de esta lista coincide con «' + q.trim() + '»' : 'No hay cursos en esta lista'}</b>
          <span>{q.trim() ? (buscados.length === 1 ? 'Hay 1 curso con ese nombre fuera de esta lista.' : buscados.length ? 'Hay ' + buscados.length + ' cursos con ese nombre fuera de esta lista.' : 'Pruebe con otra palabra del nombre.') : filtroDis ? 'Ningún curso de esta pestaña coincide con el diseñador elegido.' : 'Cuando un docente envíe un curso a diseño aparecerá aquí.'}</span>
          {q.trim() && (buscados.length > 0
            ? <button type="button" className="btn sm" onClick={() => { setFiltro('todos'); setFiltroDis('') }}>{buscados.length === 1 ? 'Ver ese curso' : 'Ver esos cursos'}</button>
            : <button type="button" className="btn sec sm" onClick={() => setQ('')}>Borrar la búsqueda</button>)}
        </div>
      )}
      {filas && visibles.length > 0 && marcadosMasivo.length > 0 && (
        <div className="asd-masivo" role="region" aria-label="Acciones en masa">
          <div className="asd-masivo-cuenta"><b>{marcadosMasivo.length}</b> {marcadosMasivo.length === 1 ? 'curso marcado' : 'cursos marcados'}</div>
          <div className="asd-masivo-acc">
            <button type="button" className="btn sm" ref={(el) => { botonesMasivo.current.agregar = el }} aria-haspopup="dialog" aria-expanded={masivo === 'agregar'} aria-controls="asd-pop-masivo-agregar" disabled={!!ocupado} onClick={() => abrirMasivo('agregar')}>Asignar diseñadores</button>
            <button type="button" className="btn sm sec" ref={(el) => { botonesMasivo.current.quitar = el }} aria-haspopup="dialog" aria-expanded={masivo === 'quitar'} aria-controls="asd-pop-masivo-quitar" disabled={!!ocupado || presentes.length === 0} title={presentes.length === 0 ? 'Ningún curso marcado tiene diseñador' : undefined} onClick={() => abrirMasivo('quitar')}>Quitar diseñadores</button>
            <button type="button" className="btn sm sec" disabled={!!ocupado || sinDisenador === 0} title={sinDisenador === 0 ? 'Todos los cursos marcados ya tienen diseñador' : 'El de menor carga, uno por curso, solo a los que no tienen diseñador'} onClick={() => aplicarMasivo('rapido')}>{RAYO}{ocupado === 'masivo:rapido' ? 'Asignando…' : 'Asignación rápida' + (sinDisenador ? ' (' + sinDisenador + ')' : '')}</button>
            {!confirmarVaciar
              ? <button type="button" className="btn sm sec asd-peligro" disabled={!!ocupado || conDisenador.length === 0} title={conDisenador.length === 0 ? 'Ningún curso marcado tiene diseñador' : undefined} onClick={() => setConfirmarVaciar(true)}>Dejar sin diseñador</button>
              : <span className="asd-confirmar" role="group" aria-label="Confirmar dejar sin diseñador">
                  <span>¿Quitar todos los diseñadores de {cursosTxt(conDisenador.length)}? Vuelven a «Sin asignar».</span>
                  <button type="button" className="btn sm asd-peligro-si" disabled={!!ocupado} onClick={() => aplicarMasivo('vaciar')}>{ocupado === 'masivo:vaciar' ? 'Quitando…' : 'Sí, quitar'}</button>
                  <button type="button" className="btn sm sec" disabled={!!ocupado} onClick={() => setConfirmarVaciar(false)}>No</button>
                </span>}
            <button type="button" className="asd-limpiar" disabled={!!ocupado} onClick={() => { setSel([]); setMasivo(null); setConfirmarVaciar(false) }}>Desmarcar</button>
          </div>
          {masivo === 'agregar' && <PanelDisenadores id="asd-pop-masivo-agregar" ancla={botonesMasivo.current.agregar} titulo={'Asignar diseñadores a ' + cursosTxt(marcadosMasivo.length)} opciones={[...disenadores].sort((a, b) => (a.carga ?? 0) - (b.carga ?? 0) || String(a.nombre).localeCompare(String(b.nombre), 'es'))} ids={idsMasivo} ocupado={ocupado}
            onToggle={(id) => setIdsMasivo((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]))} onCerrar={cerrarMasivo}
            aplicar={{ texto: ocupado === 'masivo:agregar' ? 'Asignando…' : 'Asignar a ' + cursosTxt(marcadosMasivo.length), onAplicar: () => aplicarMasivo('agregar', idsMasivo) }} />}
          {masivo === 'quitar' && <PanelDisenadores id="asd-pop-masivo-quitar" ancla={botonesMasivo.current.quitar} titulo={'Quitar diseñadores de ' + cursosTxt(marcadosMasivo.length)} opciones={presentes} ids={idsMasivo} ocupado={ocupado} sinMenor
            detalle={(o) => 'en ' + o.en + ' de ' + cursosTxt(marcadosMasivo.length)}
            onToggle={(id) => setIdsMasivo((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]))} onCerrar={cerrarMasivo}
            aplicar={{ texto: ocupado === 'masivo:quitar' ? 'Quitando…' : 'Quitar de ' + cursosTxt(marcadosMasivo.length), onAplicar: () => aplicarMasivo('quitar', idsMasivo) }} />}
        </div>
      )}
      {filas && visibles.length > 0 && (
        <div className="asd-lista">
          <div className="asd-fila asd-cab">
            <label className="asd-sel"><input type="checkbox" ref={casillaTodos} checked={todosMarcados} onChange={marcarTodos} aria-label={todosMarcados ? 'Desmarcar todos los cursos' : 'Marcar todos los cursos de esta lista'} /><span className="asd-sel-txt" aria-hidden="true">Marcar todos</span></label>
            <span>Curso</span><span>Docente</span><span>Enviado</span><span>Estado</span><span>Avance</span><span>Diseñadores</span>
          </div>
          {visibles.map((f, idx) => {
            const [cls, txt] = ESTADOS[f.estado] || ['', f.estado]
            const k = clave(f)
            const ids = marcados(f)
            const ya = f.disenadores || []
            const cambio = !mismos(ids, actuales(f)) // también quitarlos todos: el curso queda sin diseñador (pendiente de asignar)
            const asignado = ya.length > 0
            const hayCambio = !mismos(ids, actuales(f))
            const textoGuardar = ids.length === 0 ? 'Dejar sin diseñador' : asignado ? 'Guardar' : 'Asignar'
            const conocidos = [...disenadores, ...ya]
            const opciones = [...disenadores, ...ya.filter((a) => !disenadores.some((d) => d.id === a.id)).map((a) => ({ ...a, inactivo: true }))]
              .sort((a, b) => (a.inactivo ? 1 : 0) - (b.inactivo ? 1 : 0) || (a.carga ?? 0) - (b.carga ?? 0) || String(a.nombre).localeCompare(String(b.nombre), 'es'))
            const nombreCurso = f.curso || f.proyecto_id
            return (
              <div className={'asd-fila asd-e-' + f.estado + (sel.includes(k) ? ' marcada' : '') + (hayCambio ? ' asd-cambio' : '')} style={{ '--i': Math.min(idx, 10) }} key={k}>
                <label className="asd-sel"><input type="checkbox" checked={sel.includes(k)} onChange={() => marcar(f)} aria-label={'Marcar ' + nombreCurso} /></label>
                <div className="asd-nom"><b title={nombreCurso}>{nombreCurso}</b>{f.programa && <small title={f.programa}>{f.programa}</small>}</div>
                <div className="asd-doc" title={f.docente_correo}><span className="asd-lbl">Docente</span><span className="asd-doc-in"><span className="asd-av" style={colorAv(f.docente)} aria-hidden="true">{iniciales(f.docente)}</span><span>{f.docente}</span></span></div>
                <div className="asd-fecha"><span className="asd-lbl">Enviado</span><span className="asd-fecha-in">{ico(ICO_FECHA)}{fecha(f.enviado_en)}</span></div>
                <div className="asd-est"><span className="asd-lbl">Estado</span><span className={'pill ' + cls}>{ICO_ESTADO[f.estado] && ico(ICO_ESTADO[f.estado], 13)}{txt}</span></div>
                <Avance f={f} />
                <div className="asd-acc">
                  <span className="asd-lbl">Diseñadores</span>
                  <div className="asd-chips">
                    {ids.length === 0 && <span className="asd-sin">Sin diseñadores</span>}
                    {(ids.length > MAX_CHIPS ? ids.slice(0, 3) : ids).map((id) => {
                      const d = conocidos.find((x) => x.id === id) || { id, nombre: id }
                      return (
                        <span className={'asd-chip' + (actuales(f).includes(id) ? '' : ' nuevo')} key={id}>
                          <span className="asd-av" style={colorAv(d.nombre)} aria-hidden="true">{iniciales(d.nombre)}</span>
                          <span className="asd-chip-nom">{d.nombre}{!disenadores.some((x) => x.id === id) && ' (inactivo)'}</span>
                          <button type="button" className="asd-x" aria-label={'Quitar a ' + d.nombre} disabled={!!ocupado} onClick={() => alternar(f, id)}>
                            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
                          </button>
                        </span>
                      )
                    })}
                    {ids.length > MAX_CHIPS && <button type="button" className="asd-mas" aria-label={'Ver los ' + ids.length + ' diseñadores de ' + nombreCurso} onClick={() => setAbierto(k)}>+{ids.length - 3}</button>}
                    <button type="button" className="btn sm sec asd-agregar" ref={(el) => { botones.current[k] = el }} aria-haspopup="dialog" aria-expanded={abierto === k} aria-controls={'asd-pop-' + idx}
                      onClick={() => (abierto === k ? cerrarPanel(false) : setAbierto(k))}>
                      {ids.length === 0 ? 'Elegir diseñadores' : '+ Agregar'}
                    </button>
                  </div>
                  {abierto === k && <PanelDisenadores id={'asd-pop-' + idx} ancla={botones.current[k]} titulo={'Diseñadores de ' + nombreCurso} opciones={opciones} ids={ids} ocupado={ocupado} onToggle={(id) => alternar(f, id)} onCerrar={cerrarPanel} guardar={hayCambio ? { texto: textoGuardar, onGuardar: () => asignar(f, false) } : null} />}
                  {hayCambio && <small className="asd-falta">Sin guardar: falta pulsar «{textoGuardar}».</small>}
                  <div className="asd-botones">
                    {hayCambio && <button className="btn sm" disabled={!cambio || !!ocupado} title={ids.length === 0 ? 'El curso queda sin diseñador y vuelve a «pendiente de asignar»' : undefined} onClick={() => asignar(f, false)}>{ocupado === k ? 'Guardando…' : textoGuardar}</button>}
                    {hayCambio && <button className="btn sm sec" disabled={!!ocupado} onClick={() => descartar(f)}>Descartar</button>}
                    {!asignado && !hayCambio && <button className="btn sm sec" disabled={!!ocupado} onClick={() => asignar(f, true)}>{RAYO}Asignación rápida</button>}
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}
      </>}
    </div>
  )
}
