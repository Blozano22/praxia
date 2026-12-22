import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import CargaRecurso from './CargaRecurso.jsx'
import { api as apiBase, conPropietario, RUTA_API } from '../lib/api.js'
import { tokensDe, costoDe, imagenesDe, usd, miles, esUrlImagen } from '../lib/consumo.js'
import codigoEditor from '../lib/editor-campos.js?raw'
import { listasDe, agregarElemento, quitarElemento, moverElemento } from '../lib/listas-contenido.js'
import { imagenesVaciasDelContenido } from './RegenerarPartes.jsx'
import PanelCorreccion from './PanelCorreccion.jsx'
import CambiarVariante from './CambiarVariante.jsx'
import SelectorBancoFotos from './SelectorBancoFotos.jsx'
import { esFotoBanco } from '../lib/fotosBanco.js'
import { rutaDeImagen, rutaLegible, mismaUrl } from '../lib/ruta-imagen.js'
import { modoPlantilla, camposVacios, GUARDIA_ROTULO } from '../lib/imagenes-h5p.js'
import { leerEnfoque, quitarEnfoque, ponerEnfoque, SCRIPT_ENFOQUE } from '../lib/enfoque-imagen.js'
import { useConfirmar } from './Confirmar.jsx'
import './editor-recurso.css'

// Editor de un recurso H5P ya generado: se pinta la plantilla con el contenido (JSON) que guardó el flujo, dentro de un iframe aislado (sandbox sin
// allow-same-origin: sus scripts no pueden usar la sesión de Praxia), y con un clic en un texto se edita ese campo del JSON. Solo se cambian textos:
// el servidor rechaza cualquier cambio de estructura. «Descargar .h5p» lo arma el servidor con el servicio de plantillas (la clave no llega al navegador).
// Listas del contenido (agregar, quitar y reordenar elementos): lógica y límites min/max en src/lib/listas-contenido.js; aquí, cambiarLista (comprobación del
// repintado y reversión si la plantilla falla) y la API para el panel: listasContenido (lista de listas con límites) + agregarEnLista / quitarDeLista / moverEnLista.
// El módulo del iframe (src/lib/editor-campos.js) viene del servicio de H5P; habla con esta pantalla por postMessage ({ fuente: 'praxia-editor', … }).

const NIVEL = { tecnologico: 'tecnologia', profesional: 'profesional', especializacion: 'especializacion', doctorado: 'doctorado' }
const esc = (t) => String(t).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]))
const json = (o) => JSON.stringify(o).replace(/<\//g, '<\\/').replace(/<!--/g, '\\u003c!--') // dentro de un <script> (\u003c vale tanto en JSON como en JS)
let secToken = 0 // identificador de cada pintado (vista y mapa): los mensajes del iframe que no lo traigan vigente se ignoran

function leerRuta(obj, r) {
  let a = obj
  for (const k of r.replace(/\[(\d+)\]/g, '.$1').split('.').filter(Boolean)) { a = a == null ? a : a[k] }
  return a
}
function ponerRuta(obj, ruta, valor) {
  const ks = ruta.replace(/\[(\d+)\]/g, '.$1').split('.').filter(Boolean)
  let a = obj
  for (let i = 0; i < ks.length - 1; i++) { a = a == null ? a : a[ks[i]]; if (a == null) return false }
  if (a == null) return false
  a[ks[ks.length - 1]] = valor
  return true
}
// Descripción con la que se generó una imagen, junto a su URL: para «x.imagen_url» es «x.imagen» (texto, u objeto con descripcion/texto_alternativo);
// en {descripcion, imagen_url} es «descripcion»; la imagen principal (ruta '') usa «imagen» de primer nivel. null = no se puede ubicar con seguridad.
function ubicarDescripcion(contenido, ruta) {
  if (!contenido || typeof contenido !== 'object') return null
  const i = ruta.lastIndexOf('.')
  const clave = ruta ? ruta.slice(i + 1) : 'imagen_url'
  if (/\]$/.test(clave)) return null
  const padre = ruta ? (i < 0 ? contenido : leerRuta(contenido, ruta.slice(0, i))) : contenido
  if (!padre || typeof padre !== 'object' || Array.isArray(padre)) return null
  const esTexto = (v) => typeof v === 'string' && !esUrlImagen(v.trim())
  const textoDe = (v) => typeof v === 'string' ? v : v && typeof v === 'object' ? String(v.descripcion || v.texto_alternativo || '') : ''
  const nombres = clave === 'imagen_url' ? ['imagen', 'descripcion'] : ['descripcion']
  for (const campo of nombres) {
    const v = padre[campo]
    if (esTexto(v)) return { padre, campo, objeto: false, texto: v }
    if (v && typeof v === 'object' && !Array.isArray(v)) return { padre, campo, objeto: true, texto: textoDe(v) }
  }
  return clave === 'imagen_url' && !('imagen' in padre && padre.imagen != null && padre.imagen !== '') ? { padre, campo: 'imagen', objeto: false, texto: '' } : null
}

// La página de la plantilla con el contenido puesto (igual que la vista de ejemplo) y el editor inyectado.
// IMAGEN_EJEMPLO: la plantilla declara la imagen de ejemplo en una constante; en el .h5p la librería pone ahí la imagen principal (imagen_url). Aquí se hace
// igual y con la MISMA expresión que la librería: solo la declaración (var/let/const) y sobre la plantilla antes de meter el contenido, para que un texto del
// contenido nunca se tome por ella. (Hasta dic-2026 la expresión llevaba un carácter de control invisible y nunca coincidía: la vista caía al respaldo por rótulo.)
const RE_IMAGEN_EJEMPLO = /((?:var|let|const)\s+IMAGEN_EJEMPLO\s*=\s*)(?:'([^'\n]*)'|"([^"\n]*)")/
// Mapa exacto de textos: el módulo del editor se evalúa aquí (sin tocar la página) solo para marcar el contenido con centinelas invisibles.
let moduloEditor
function editorMarcas() {
  if (moduloEditor === undefined) {
    // Sin new Function: la CSP del servidor no permite 'unsafe-eval' (sí scripts incrustados). Se ejecuta como <script> incrustado con un «window» propio.
    try {
      const g = {}; window.__praxiaEditorMod = g
      const sc = document.createElement('script')
      sc.textContent = '(function (window) {' + String.fromCharCode(10) + codigoEditor + String.fromCharCode(10) + '})(window.__praxiaEditorMod);'
      document.head.appendChild(sc); sc.remove(); delete window.__praxiaEditorMod
      moduloEditor = g.PraxiaEditor || null
    } catch { moduloEditor = null }
  }
  return moduloEditor
}
// marcado: { rutas } → página para el iframe oculto (contenido ya marcado); calcula el mapa ruta → posición en el DOM y lo envía al padre.
function armarPagina(esqueleto, contenido, titulo, formacion, activo, imagenUrl, marcado, token) {
  const marca = NIVEL[formacion] ? '<script>window.__NIVEL=' + JSON.stringify(NIVEL[formacion]) + '</script>' : ''
  // Plantilla con imágenes propias: como en el .h5p, la principal no rellena los campos vacíos (salen «Imagen pendiente»); si es mixta, solo va en las figuras que la usan.
  const modo = modoPlantilla(esqueleto, contenido)
  const base = modo.html
  const m = RE_IMAGEN_EJEMPLO.exec(base)
  const original = m ? (m[2] ?? m[3]) : undefined // undefined: la plantilla no declara IMAGEN_EJEMPLO; la vista queda como el .h5p (sin la imagen principal)
  const usar = esUrlImagen(imagenUrl) && (!modo.propias || modo.mixta) ? imagenUrl : ''
  let h = usar && original !== undefined ? base.replace(RE_IMAGEN_EJEMPLO, (_m, pre) => pre + JSON.stringify(usar)) : base
  // Contenido como en la librería: el bloque /*CONTENIDO*/…/*FIN-CONTENIDO*/ si lo hay; si no, la marca sola.
  const datos = json(contenido)
  h = h.replace('{{TITULO}}', () => esc(titulo || 'Recurso')).replace(/\/\*CONTENIDO\*\/[\s\S]*?\/\*FIN-CONTENIDO\*\//, () => datos).replace('/*CONTENIDO*/', () => datos)
  const imagenes = [usar, original].filter((u) => u)
  { const leyendas = '<style>figure figcaption{display:none!important}</style>'; h = /<head(?:\s[^>]*)?>/i.test(h) ? h.replace(/<head(?:\s[^>]*)?>/i, (m) => m + leyendas) : leyendas + h } // las leyendas no se ven (igual que en la librería H5P)
  if (usar && original !== undefined && !modo.propias) { const est = '<style>.figura-marca{display:none !important}</style>'; h = /<\/head>/i.test(h) ? h.replace(/<\/head>/i,() => est + '</head>') : est + h } // con imagen reemplazada no se muestra el rótulo «Imagen de ejemplo»
  if (modo.propias && original) { const g = '<script>(' + GUARDIA_ROTULO + ')(' + JSON.stringify(original).split('</').join('<\\/') + ',true)</script>'; h = /<\/body>/i.test(h) ? h.replace(/<\/body>/i, () => g + '</body>') : h + g } // campo de imagen vacío → «Imagen pendiente», como en el .h5p
  if (marca) h = /<head[^>]*>/i.test(h) ? h.replace(/<head[^>]*>/i, (m) => m + marca) : marca + h
  if (marcado) {
    const err = '<script>window.__praxiaErr=0;window.addEventListener("error",function(){window.__praxiaErr++});window.addEventListener("unhandledrejection",function(){window.__praxiaErr++})</script>'
    h = /<head[^>]*>/i.test(h) ? h.replace(/<head[^>]*>/i, (m) => m + err) : err + h
    const mapeo = '<script>' + codigoEditor + '</script><script>PraxiaEditor.mapear({ rutas: ' + json(marcado.rutas) + ', token: ' + json(token || '') + ' })</script>'
    return /<\/body>/i.test(h) ? h.replace(/<\/body>/i, () => mapeo + '</body>') : h + mapeo
  }
  // El encuadre (#enfoque=X,Y) se aplica en la vista previa con el mismo script que usa el servicio H5P al publicar (docs/ENFOQUE-IMAGEN.md).
  const editor = '<script>' + SCRIPT_ENFOQUE + '</script><script>' + codigoEditor + '</script><script>PraxiaEditor.iniciar({ contenido: ' + json(contenido) + ', activo: ' + (activo ? 'true' : 'false') + ', imagenes: ' + json(imagenes) + ', imagenNueva: ' + json(usar) + ', imagenOriginal: ' + json(original || '') + ', token: ' + json(token || '') + ' })</script>'
  return /<\/body>/i.test(h) ? h.replace(/<\/body>/i, () => editor + '</body>') : h + editor
}

// Lista de recursos del curso (lado izquierdo del editor): los generados, los que se están generando y los que esperan revisión, agrupados por unidad,
// con un botón rápido para aprobar cada uno y otro para aprobar todos los de una unidad. Solo lee `recursos` (ya vienen de la pantalla de Matrices y H5P).
// Tema de un recurso: el que avisó n8n o, si falta, el del código («U1-T4-R6» → 4). 0 = sin tema.
const temaDe = (r) => { if (r.tema != null && Number.isFinite(Number(r.tema))) return Number(r.tema); const m = /-T(\d+)-/i.exec(r.codigo || ''); return m ? Number(m[1]) : 0 }
// El guion (Google Doc) se muestra incrustado para leerlo y compararlo con el recurso; si no es un Doc de Google no se incrusta.
// Solo lectura = /preview (formato fiel y Ctrl+F; Google no deja copiar ahí). Probados y descartados: /mobilebasic (pierde formato, actividades y búsqueda) y /view?rm=minimal (deja editar).
const vistaGuion = (url, editar) => { const m = /^https:\/\/docs\.google\.com\/document\/d\/([A-Za-z0-9_-]+)/.exec(String(url || '')); return m ? 'https://docs.google.com/document/d/' + m[1] + (editar ? '/edit?rm=minimal' : '/preview') : '' }
const CLAVE_MODO_GUION = 'praxia.guion.modo'
const ORDEN_ESTADO = { POR_REVISAR: 0, ERROR: 1, EN_PROCESO: 2, GENERADO: 3, PENDIENTE: 4 }
const TEXTO_ESTADO = { POR_REVISAR: 'Por revisar', ERROR: 'Con error', EN_PROCESO: 'Generando', GENERADO: 'Generado', PENDIENTE: 'Por generar' }

// Ícono de voz (barras) que reemplaza al del estado en la lista cuando el recurso tiene botón de voz detectado: toma el color del estado (amarillo, blanco sobre verde o rojo).
const IconoVoz = () => <svg className="er-rec-voz" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true"><path d="M3 10.5v3M6.5 7v10M10 3.5v17M13.5 8v8M17 6v12M20.5 10v4" /></svg>
const textoVozLista = (v) => (v.error ? 'Voz con error' : v.cambio ? 'Voz desactualizada' : v.pendiente ? 'Voz pendiente (se genera al publicar)' : 'Voz lista')
function ListaRecursos({ recursos, actualId, parteActual, puedePublicar, sucio, onElegir, onAprobar, onRegenerarVarios, onQuitarCola, antesDeLanzar, revisandoVoz = null }) {
  const [filtro, setFiltro] = useState(() => (recursos.some((r) => r.estado !== 'PENDIENTE' || r.enCola) ? 'con' : 'todos')) // con = los que ya tienen algo que ver; revisar; todos
  const [confirmar, dialogo] = useConfirmar()
  const [cerradas, setCerradas] = useState({})
  const [ocupados, setOcupados] = useState({}) // id → true mientras se aprueba
  const [unidadBusy, setUnidadBusy] = useState(null)
  const [aviso, setAviso] = useState(null) // { tipo, texto }
  const [modoSel, setModoSel] = useState(false)
  const [sel, setSel] = useState(() => new Set()) // ids marcados para regenerar
  const [enviando, setEnviando] = useState(false)
  const conteo = useMemo(() => {
    const c = { total: recursos.length, revisar: 0, generando: 0, generados: 0, errores: 0, pendientes: 0, enCola: 0 }
    recursos.forEach((r) => {
      if (r.estado === 'POR_REVISAR') c.revisar++
      else if (r.estado === 'EN_PROCESO') c.generando++
      else if (r.estado === 'GENERADO') c.generados++
      else if (r.estado === 'ERROR') c.errores++
      else if (r.enCola) c.enCola++
      else c.pendientes++
    })
    return c
  }, [recursos])
  const pasa = (r) => (filtro === 'todos' ? true : filtro === 'revisar' ? r.estado === 'POR_REVISAR' : r.estado !== 'PENDIENTE' || !!r.enCola)
  const grupos = useMemo(() => {
    const m = new Map()
    recursos.filter(pasa).forEach((r) => { const u = r.unidad == null ? 0 : r.unidad; const t = temaDe(r); if (!m.has(u)) m.set(u, new Map()); const mt = m.get(u); if (!mt.has(t)) mt.set(t, []); mt.get(t).push(r) })
    const orden = (a, b) => (ORDEN_ESTADO[a.estado] ?? 9) - (ORDEN_ESTADO[b.estado] ?? 9) || String(a.codigo || a.id).localeCompare(String(b.codigo || b.id), undefined, { numeric: true })
    return [...m.entries()].sort((a, b) => a[0] - b[0]).map(([u, mt]) => [u, [...mt.entries()].sort((a, b) => a[0] - b[0]).map(([t, l]) => [t, l.sort(orden)])])
  }, [recursos, filtro]) // eslint-disable-line react-hooks/exhaustive-deps
  const aprobable = (r) => puedePublicar && onAprobar && !r.correccion && r.conContenido && !r.publicando && !r.enCola && (r.estado === 'POR_REVISAR' || r.estado === 'ERROR')

  // Misma regla que el botón «Regenerar» individual: con plantilla, no publicándose ni en cola, ya generado (o sin avisos), sin regeneración en cola ni corrección abierta.
  const regenerable = (r) => !!onRegenerarVarios && !!r.plantilla && !r.publicando && !r.enCola && !r.enColaRegenerar && r.estado !== 'EN_PROCESO' && r.estado !== 'PENDIENTE' && (['POR_REVISAR', 'GENERADO', 'ERROR'].includes(r.estado) || !!r.sinRespuesta) && !(r.correccion && r.correccion.estado === 'abierta')
  const quitable = (r) => !!onQuitarCola && !!r.enColaRegenerar && !r.publicando && !!r.codigo // espera en la cola de regenerar (los EN_PROCESO no se cancelan)
  const marcable = (r) => regenerable(r) || quitable(r)
  const alternar = (ids, poner) => setSel((s0) => { const n = new Set(s0); ids.forEach((i) => (poner ? n.add(i) : n.delete(i))); return n })
  const salirSel = () => { setModoSel(false); setSel(new Set()) }
  const casillaGrupo = (lista, etiqueta) => {
    const ids = lista.filter(marcable).map((r) => r.id)
    if (!ids.length) return null
    const n = ids.filter((i) => sel.has(i)).length
    return <input type="checkbox" className="er-sel-ck" aria-label={'Marcar todos los regenerables o en cola de ' + etiqueta} checked={n === ids.length} ref={(el) => { if (el) el.indeterminate = n > 0 && n < ids.length }} onChange={(e) => alternar(ids, e.target.checked)} />
  }
  const regenerarSel = async () => {
    const lista = recursos.filter((r) => sel.has(r.id) && regenerable(r))
    if (!lista.length) return
    if (sucio && lista.some((r) => r.id === actualId) && antesDeLanzar && !(await antesDeLanzar('regenerar'))) return
    const n = lista.length
    if (!(await confirmar({ titulo: '¿Regenerar ' + n + (n === 1 ? ' recurso?' : ' recursos?'), texto: 'Se regenerarán ' + n + (n === 1 ? ' recurso' : ' recursos') + ' con su actividad y su bibliografía (si la tienen).\nSe perderán las ediciones hechas a mano; cada archivo .h5p publicado se reemplazará solo cuando usted vuelva a aprobarlo.', tono: 'peligro', textoConfirmar: 'Regenerar' }))) return
    setEnviando(true); setAviso(null)
    try { const r = await onRegenerarVarios(lista.map((x) => x.codigo || x.id)); if (r !== false) salirSel() }
    catch (e) { setAviso({ tipo: 'bad', texto: e.message || 'No se pudo regenerar.' }) }
    setEnviando(false)
  }
  const nSel = recursos.filter((r) => sel.has(r.id) && regenerable(r)).length
  const enColaSel = recursos.filter((r) => sel.has(r.id) && quitable(r))
  const quitarSel = async () => {
    if (!enColaSel.length) return
    setEnviando(true); setAviso(null)
    try { const ok = await onQuitarCola(enColaSel.map((x) => x.codigo)); if (ok !== false) salirSel() }
    catch (e) { setAviso({ tipo: 'bad', texto: e.message || 'No se pudo quitar de la cola.' }) }
    setEnviando(false)
  }

  const aprobarUno = async (r) => {
    if (sucio && r.id === actualId) { setAviso({ tipo: 'warn', texto: 'Guarde o descarte los cambios del recurso abierto antes de aprobarlo.' }); return }
    setOcupados((o) => ({ ...o, [r.id]: true })); setAviso(null)
    try { await onAprobar(r) } catch (e) { setAviso({ tipo: 'bad', texto: (r.codigo || r.id) + ': ' + (e.message || 'No se pudo aprobar.') }) }
    setOcupados((o) => { const n = { ...o }; delete n[r.id]; return n })
  }
  const aprobarUnidad = async (u, lista) => {
    const por = lista.filter((r) => aprobable(r) && r.estado === 'POR_REVISAR')
    if (!por.length) return
    if (sucio && por.some((r) => r.id === actualId)) { setAviso({ tipo: 'warn', texto: 'Guarde o descarte los cambios del recurso abierto antes de aprobar la unidad.' }); return }
    const conAlerta = por.filter((r) => r.alertaActividad)
    if (conAlerta.length) {
      const sinAlerta = por.length - conAlerta.length
      const dec = await confirmar({ titulo: 'Hay recursos con alerta de actividad', texto: conAlerta.length + (conAlerta.length === 1 ? ' recurso tiene alerta de actividad: se publicará sin actividad.' : ' recursos tienen alerta de actividad: se publicarán sin actividad.') + '\nLos que tienen alerta: ' + conAlerta.map((r) => r.codigo || r.id).join(', ') + '.', tono: 'aviso', textoConfirmar: sinAlerta ? 'Aprobar solo los que no tienen alerta (' + sinAlerta + ')' : 'Aprobar todos', textoSecundario: sinAlerta ? 'Aprobar todos (' + por.length + ')' : undefined })
      if (!dec) return
      if (dec === true && sinAlerta) por.splice(0, por.length, ...por.filter((r) => !r.alertaActividad))
    } else if (!(await confirmar({ titulo: '¿Aprobar y publicar la unidad?', texto: 'Se aprobarán y publicarán ' + por.length + (por.length === 1 ? ' recurso' : ' recursos') + ' de la Unidad ' + u + '.', textoConfirmar: 'Aprobar y publicar' }))) return
    setUnidadBusy(u); setAviso(null)
    let hechos = 0
    const fallos = []
    for (const r of por) {
      try { const ok = await onAprobar(r); if (ok !== false) hechos++ } catch (e) { fallos.push((r.codigo || r.id) + ' (' + (e.message || 'error') + ')') }
    }
    setUnidadBusy(null)
    setAviso(fallos.length ? { tipo: 'warn', texto: 'Se aprobaron ' + hechos + ' de ' + por.length + '. Con problema: ' + fallos.join('; ') } : { tipo: 'ok', texto: 'Se aprobaron los ' + hechos + ' de la Unidad ' + u + '. n8n los está publicando en Drive.' })
  }

  const filtros = [['con', 'Disponibles', conteo.total - conteo.pendientes], ['revisar', 'Por revisar', conteo.revisar], ['todos', 'Todos', conteo.total]]
  return (
    <nav className="er-nav" aria-label="Recursos del curso">
      {dialogo}
      <div className="er-nav-cab">
        <b>Recursos del curso</b>
        {onRegenerarVarios && !modoSel && (
          <button type="button" className="er-sel-tog" onClick={() => setModoSel(true)} title="Seleccionar recursos para regenerarlos" aria-label="Seleccionar para regenerar">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="3" /><path d="M8.5 12.5l2.5 2.5 4.5-5" /></svg>Seleccionar
          </button>
        )}
        <span>{conteo.revisar > 0 ? conteo.revisar + (conteo.revisar === 1 ? ' por revisar' : ' por revisar') : 'Nada por revisar'} · {conteo.generando} generándose{conteo.enCola > 0 ? ' · ' + conteo.enCola + ' en cola' : ''} · {conteo.generados} publicados</span>
      </div>
      <div className="er-nav-filtros" role="tablist" aria-label="Filtrar">
        {filtros.map(([k, t, n]) => <button key={k} type="button" role="tab" aria-selected={filtro === k} className={(filtro === k ? 'on ' : '') + (k === 'revisar' && n > 0 ? 'prev' : '')} onClick={() => setFiltro(k)}>{t} <b>{n}</b></button>)}
      </div>
      {aviso && <p className={'er-nav-aviso ' + aviso.tipo} role="status">{aviso.texto}<button type="button" aria-label="Cerrar aviso" onClick={() => setAviso(null)}>×</button></p>}
      <div className="er-nav-lista">
        {grupos.length === 0 && <p className="er-vacio">{filtro === 'revisar' ? 'No hay recursos por revisar.' : 'Todavía no hay recursos con contenido.'}</p>}
        {grupos.map(([u, temas]) => {
          const lista = temas.flatMap(([, l]) => l)
          const nRev = lista.filter((r) => r.estado === 'POR_REVISAR' && aprobable(r)).length
          const cerrada = !!cerradas[u]
          return (
            <section key={u} className="er-un">
              <header className="er-un-cab">
                <button type="button" className="er-un-t" aria-expanded={!cerrada} onClick={() => setCerradas((c) => ({ ...c, [u]: !c[u] }))}>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ transform: cerrada ? 'rotate(-90deg)' : 'none', transition: 'transform .15s' }}><path d="M6 9l6 6 6-6" /></svg>
                  <b>{u === 0 ? 'Sin unidad' : 'Unidad ' + u}</b>
                  <span>{lista.length}</span>
                </button>
                {modoSel && casillaGrupo(lista, u === 0 ? 'Sin unidad' : 'la unidad ' + u)}
                {puedePublicar && nRev > 0 && (
                  <button type="button" className="er-un-ok" disabled={unidadBusy !== null} onClick={() => aprobarUnidad(u, lista)} title={'Aprobar y publicar los ' + nRev + ' recursos por revisar de esta unidad'}>
                    {unidadBusy === u ? <><i className="er-gira" aria-hidden="true" />Aprobando…</> : <>Aprobar la unidad <em>{nRev}</em></>}
                  </button>
                )}
              </header>
              {!cerrada && temas.map(([t, sub]) => {
                const kT = u + ':' + t
                const cT = !!cerradas[kT]
                const nRevT = sub.filter((x) => x.estado === 'POR_REVISAR').length
                return (
                <div key={kT} className="er-tm">
                  <div className="er-tm-fila">
                  <button type="button" className="er-tm-t" aria-expanded={!cT} onClick={() => setCerradas((c) => ({ ...c, [kT]: !c[kT] }))}>
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ transform: cT ? 'rotate(-90deg)' : 'none', transition: 'transform .15s' }}><path d="M6 9l6 6 6-6" /></svg>
                    <b>{t === 0 ? 'Sin tema' : 'Tema ' + t}</b><span>{sub.length}</span>{nRevT > 0 && <em>{nRevT} por revisar</em>}
                  </button>
                  {modoSel && casillaGrupo(sub, t === 0 ? 'Sin tema' : 'el tema ' + t)}
                  </div>
                  {!cT && (
                <ul>
                  {sub.map((r) => {
                    const pub = !!r.publicando && !r.publicandoSinRespuesta
                    const sin = !!r.sinRespuesta && !pub // lleva mucho sin avisos: no es «generando», es un aviso que no llegó
                    const cr = !!r.enColaRegenerar && !pub
                    // Regenerando solo la actividad entregable: el recurso conserva su estado anterior y el entregable dice «Regenerando…».
                    const soloAct = r.estado === 'EN_PROCESO' && !sin && !!r.entregable && Array.isArray(r.regenerandoPartes) && r.regenerandoPartes.length > 0 && r.regenerandoPartes.every((p) => p === 'actividad')
                    const est = soloAct ? (r.estadoPrevio || 'POR_REVISAR') : r.estado
                    const k = cr ? 'en' : sin ? 'er' : pub || est === 'EN_PROCESO' ? 'en' : est === 'POR_REVISAR' ? 'prev' : est === 'GENERADO' ? 'ok' : est === 'ERROR' ? 'er' : 'pe'
                    const enActEnt = !!r.entregable && r.id === actualId && parteActual === 'actividad'
                    // Entregable ya publicado pero su actividad cambió después (regenerada o editada): «Por revisar» hasta volver a publicar.
                    const actCambio = r.entregableEstado === 'GENERADO' && !!r.actividadSinPublicar
                    const kE = soloAct ? 'en' : r.entregableEstado === 'EN_PROCESO' ? (r.entregableSinRespuesta ? 'er' : 'en') : r.entregableEstado === 'ERROR' ? 'er' : r.entregableEstado === 'GENERADO' ? (actCambio ? 'prev' : 'ok') : k
                    const etE = soloAct ? 'Regenerando…' : r.entregableEstado === 'EN_PROCESO' ? (r.entregableSinRespuesta ? 'Sin respuesta' : 'Publicando…') : r.entregableEstado === 'ERROR' ? 'Error' : r.entregableEstado === 'GENERADO' ? (actCambio ? 'Por revisar' : 'Generado') : pub ? 'Publicando…' : TEXTO_ESTADO[r.estado] || r.estado
                    return (
                      <Fragment key={r.id}>
                      <li className={'er-rec ' + k + (r.id === actualId && !enActEnt ? ' on' : '')}>
                        {modoSel && <label className="er-sel-fila"><input type="checkbox" className="er-sel-ck" disabled={!marcable(r) || enviando} checked={sel.has(r.id) && marcable(r)} onChange={(e) => alternar([r.id], e.target.checked)} aria-label={'Seleccionar ' + (r.codigo || r.id)} title={marcable(r) ? undefined : 'No se puede regenerar ahora (en proceso, sin generar o con corrección abierta)'} /></label>}
                        <button type="button" className="er-rec-btn" disabled={!r.conContenido && r.estado !== 'ERROR' && r.id !== actualId} aria-current={r.id === actualId && !enActEnt ? 'true' : undefined} onClick={() => onElegir(r, 'recurso')}>
                          {(() => { const vz = !r.entregable && r.voz && r.voz.aplica && !cr && k !== 'en', rv = revisandoVoz === r.id && !r.entregable; return <span className={'er-rec-ic ' + k + (vz ? ' voz' : '') + (rv ? ' revisa' : '')} aria-hidden="true" title={rv ? 'Revisando si tiene voz…' : vz ? textoVozLista(r.voz) : undefined}>{rv ? <i className="er-gira" /> : cr ? '⏳' : k === 'en' ? <i className="er-gira" /> : vz ? <IconoVoz /> : k === 'ok' ? '✓' : k === 'er' ? '!' : ''}</span> })()}
                          <span className="er-rec-tx"><b>{r.codigo || r.id}</b><small>{r.titulo || 'Sin título'}</small>{(r.tieneActividad || r.tieneBibliografia) && <small className="er-rec-partes">{[r.tieneActividad && (r.entregable ? 'Con entregable' : 'Con actividad'), r.tieneBibliografia && 'Con bibliografía'].filter(Boolean).join(' · ')}</small>}{r.alertaActividad && <small className="er-rec-alerta" title={r.alertaActividad}>Alerta de actividad</small>}</span>
                          <span className={'er-rec-et ' + k}>{pub ? 'Publicando…' : cr ? 'En cola para regenerar' : sin ? 'Sin avisos' : r.enCola ? (r.regenera ? 'Se regenerará' : 'En cola') : TEXTO_ESTADO[est] || est}</span>
                        </button>
                        {aprobable(r) && (
                          <button type="button" className="er-rec-ok" disabled={!!ocupados[r.id] || unidadBusy !== null} onClick={() => aprobarUno(r)} aria-label={'Aprobar y publicar ' + (r.codigo || r.id)} title="Aprobar y publicar">
                            {ocupados[r.id] ? <i className="er-gira" aria-hidden="true" /> : <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7" /></svg>}
                          </button>
                        )}
                      </li>
                      {r.entregable && (
                        <li className={'er-rec er-rec-hijo ' + kE + (enActEnt ? ' on' : '')}>
                          <span className="er-rec-l" aria-hidden="true" />
                          <button type="button" className="er-rec-btn" disabled={!r.conContenido && r.id !== actualId} aria-current={enActEnt ? 'true' : undefined} onClick={() => onElegir(r, 'actividad')}>
                            {(() => { const vz = r.voz && r.voz.aplica && kE !== 'en', rv = revisandoVoz === r.id; return <span className={'er-rec-ic ' + kE + (vz ? ' voz' : '') + (rv ? ' revisa' : '')} aria-hidden="true" title={rv ? 'Revisando si tiene voz…' : vz ? textoVozLista(r.voz) : undefined}>{rv || kE === 'en' ? <i className="er-gira" /> : vz ? <IconoVoz /> : kE === 'ok' ? '✓' : kE === 'er' ? '!' : ''}</span> })()}
                            <span className="er-rec-tx"><b>{(r.codigo || r.id) + '.1 · Entregable'}</b><small>{(r.actividadGuion && r.actividadGuion.nombre) || r.tipoActividad || 'Actividad de autoaprendizaje'}</small></span>
                            <span className={'er-rec-et ' + kE}>{etE}</span>
                          </button>
                        </li>
                      )}
                      </Fragment>
                    )
                  })}
                </ul>
                  )}
                </div>
                )
              })}
            </section>
          )
        })}
      </div>
      {onRegenerarVarios && modoSel && (
        <div className="er-sel-barra" role="group" aria-label="Regenerar recursos seleccionados">
          <button type="button" className="er-sel-b pel" disabled={nSel === 0 || enviando} onClick={regenerarSel}>{enviando ? <><i className="er-gira" aria-hidden="true" />Enviando…</> : <span>Regenerar seleccionados ({nSel})</span>}</button>
          {enColaSel.length > 0 && <button type="button" className="er-sel-b" disabled={enviando} onClick={quitarSel}>Quitar de la cola ({enColaSel.length})</button>}
          <button type="button" className="er-sel-b" disabled={sel.size === 0 || enviando} onClick={() => setSel(new Set())} aria-label="Quitar selección" title="Quitar selección">Quitar</button>
          <button type="button" className="er-sel-b" disabled={enviando} onClick={salirSel}>Listo</button>
        </div>
      )}
      <p className="er-nav-pie">{conteo.pendientes > 0 ? conteo.pendientes + (conteo.pendientes === 1 ? ' recurso espera' : ' recursos esperan') + ' su generación.' : 'Todos los recursos ya se generaron.'}</p>
    </nav>
  )
}

// Panel «Todos los textos»: cajón sobre la vista previa con todos los campos de la parte activa (lista que envía el iframe). Edita por el mismo camino que el clic.
const CLAVE_TEXTOS = 'praxia.editor.textos'
const CLAVE_LADO = 'praxia.editor.lado'
function CampoTexto({ c, soloLectura, onGuardar, onVer }) {
  const [v, setV] = useState(c.valor)
  const [foco, setFoco] = useState(false)
  const ta = useRef(null)
  useEffect(() => { if (!foco) setV(c.valor) }, [c.valor, foco])
  useEffect(() => { const t = ta.current; if (t) { t.style.height = 'auto'; t.style.height = Math.min(t.scrollHeight + 2, 260) + 'px' } }, [v])
  const confirmar = () => { if (soloLectura) return; if (v !== c.valor) onGuardar(c.ruta, v) }
  const pal = v.trim() ? v.trim().split(/\s+/).length : 0
  return (
    <div className={'er-tx-campo' + (foco ? ' foco' : '')}>
      <div className="er-tx-fila">
        <label htmlFor={'er-tx-' + c.ruta}>{c.etiqueta || c.ruta}</label>
        {c.valor === '' && <span className="er-tx-vacio" title="Este texto está vacío; escriba para volver a llenarlo">(vacío)</span>}
        {!soloLectura && v !== '' && <button type="button" className="er-tx-ver er-tx-vaciar" onMouseDown={(e) => e.preventDefault()} onClick={() => { setV(''); onGuardar(c.ruta, '') }} aria-label={'Vaciar «' + (c.etiqueta || c.ruta) + '»'} title="Vaciar este texto"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 6h18" /><path d="M8 6V4h8v2" /><path d="M19 6l-1 14H6L5 6" /><path d="M10 11v6M14 11v6" /></svg></button>}
        {c.valor !== '' && !c.enPantalla && <span className="er-tx-no" title="Este texto no se ve en la pantalla actual de la vista previa">no visible en pantalla</span>}
        <button type="button" className="er-tx-ver" onClick={() => onVer(c.ruta)} disabled={!c.enPantalla} aria-label={'Ver «' + (c.etiqueta || c.ruta) + '» en la vista'} title="Ver en la vista">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z" /><circle cx="12" cy="12" r="3" /></svg>
        </button>
      </div>
      <textarea id={'er-tx-' + c.ruta} ref={ta} rows={1} value={v} disabled={soloLectura} onChange={(e) => setV(e.target.value)}
        onFocus={() => { setFoco(true); if (c.enPantalla) onVer(c.ruta) }}
        onBlur={() => { setFoco(false); confirmar() }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); e.currentTarget.blur() }
          else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setV(c.valor); const t = e.currentTarget; setTimeout(() => t.blur(), 0) }
        }} />
      <small className="er-tx-cnt">{v.length} caracteres · {pal} {pal === 1 ? 'palabra' : 'palabras'}</small>
    </div>
  )
}

// Listas editables: cada lista es un grupo; cada elemento, una tarjeta con sus campos de texto y una barra de acciones (subir, bajar, quitar con confirmación inline, agregar después).
const normRuta = (r) => r.replace(/\[(\d+)\]/g, '.$1')
function elementoDe(campo, listas) { // lista más específica a la que pertenece el campo y su índice
  const rc = normRuta(campo.ruta)
  let mejor = null
  listas.forEach((l) => {
    const rl = normRuta(l.ruta) + '.'
    if (rc.startsWith(rl) && (!mejor || rl.length > mejor.rl.length)) { const m = /^(\d+)/.exec(rc.slice(rl.length)); if (m) mejor = { ruta: l.ruta, i: Number(m[1]), rl } }
  })
  return mejor
}
const IcoLista = ({ d }) => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>
const ICO = {
  subir: <path d="M12 19V5M5 12l7-7 7 7" />, bajar: <path d="M12 5v14M19 12l-7 7-7-7" />,
  quitar: <path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 11v6M14 11v6" />, mas: <path d="M12 5v14M5 12h14" />,
}
function ListasEditables({ listas, campos, soloLectura, onGuardar, onVer, onAgregar, onQuitar, onMover, aviso, colapsadas, onColapsar }) {
  const [conf, setConf] = useState(null) // { ruta, i } esperando «¿Quitar?»
  const [err, setErr] = useState({})
  const [nuevo, setNuevo] = useState(null) // { ruta, i } recién agregado: resaltar y enfocar
  if (!listas.length) return null
  const porElem = new Map()
  campos.forEach((c) => { const e = elementoDe(c, listas); if (!e) return; const k = e.ruta + '|' + e.i; if (!porElem.has(k)) porElem.set(k, []); porElem.get(k).push(c) })
  const ejecutar = (ruta, f) => { const r = f(); setErr((x) => ({ ...x, [ruta]: r && r.ok === false ? r.error : null })); setConf(null); return r }
  const agregar = (l, despuesDe) => {
    const r = ejecutar(l.ruta, () => onAgregar(l.ruta, despuesDe))
    if (r && r.ok !== false) setNuevo({ ruta: l.ruta, i: despuesDe == null ? l.n : despuesDe + 1 })
  }
  return (
    <section className="er-tx-sec er-ls" aria-label="Listas del recurso">
      {aviso && <p className="er-ls-aviso" role="alert">{aviso}</p>}
      {listas.map((l) => {
        const lleno = l.max != null && l.n >= l.max, enMin = l.n <= l.min
        return (
          <div key={l.ruta} className="er-ls-grupo">
            <div className="er-ls-cab">
              <b>{l.etiqueta}</b>
              <span className="er-ls-cnt">{l.n} {l.n === 1 ? 'elemento' : 'elementos'}</span>
              {(l.min > 0 || l.max != null) && <small className="er-ls-lim">{l.min > 0 ? 'mín. ' + l.min : ''}{l.min > 0 && l.max != null ? ' · ' : ''}{l.max != null ? 'máx. ' + l.max : ''}</small>}
            </div>
            {err[l.ruta] && <p className="er-ls-err" role="alert">{err[l.ruta]}</p>}
            {Array.from({ length: l.n }, (_, i) => (
              <ElementoLista key={l.ruta + '-' + i} l={l} i={i} cs={porElem.get(l.ruta + '|' + i) || []}
                es={!!nuevo && nuevo.ruta === l.ruta && nuevo.i === i} pide={!!conf && conf.ruta === l.ruta && conf.i === i}
                lleno={lleno} enMin={enMin} colapsada={!!colapsadas[l.ruta + '|' + i]} onColapsar={() => onColapsar(l.ruta + '|' + i)} soloLectura={soloLectura} onGuardar={onGuardar} onVer={onVer}
                onListo={() => setNuevo(null)} onPedir={() => setConf({ ruta: l.ruta, i })} onNo={() => setConf(null)}
                onQuitar={() => ejecutar(l.ruta, () => onQuitar(l.ruta, i))} onMover={(dl) => ejecutar(l.ruta, () => onMover(l.ruta, i, dl))} onAgregar={() => agregar(l, i)} />
            ))}
            <button type="button" className="er-ls-fin" disabled={lleno} title={lleno ? 'Máximo alcanzado' : 'Agregar un elemento al final'} onClick={() => agregar(l)}>
              <IcoLista d={ICO.mas} /> Agregar elemento
            </button>
          </div>
        )
      })}
    </section>
  )
}
function ElementoLista({ l, i, cs, es, pide, lleno, enMin, colapsada, onColapsar, soloLectura, onGuardar, onVer, onListo, onPedir, onNo, onQuitar, onMover, onAgregar }) {
  const caja = useRef(null)
  const etq = ' el elemento ' + (i + 1) + ' de ' + l.etiqueta
  const hayCampos = cs.length > 0
  useEffect(() => {
    if (!es || !caja.current) return undefined
    const t = caja.current.querySelector('textarea')
    if (t) { t.focus(); t.select(); caja.current.scrollIntoView({ block: 'nearest', behavior: 'smooth' }) }
    const id = setTimeout(onListo, 1800)
    return () => clearTimeout(id)
  }, [es, hayCampos])
  return (
    <div ref={caja} className={'er-ls-el' + (es ? ' nuevo' : '') + (colapsada ? ' colapsada' : '')}>
      <div className="er-ls-barra">
        <button type="button" className="er-ls-chev" aria-expanded={!colapsada} onClick={onColapsar} aria-label={(colapsada ? 'Abrir' : 'Colapsar') + etq} title={colapsada ? 'Abrir' : 'Colapsar'}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ transform: colapsada ? 'rotate(-90deg)' : 'none', transition: 'transform .15s' }}><path d="M6 9l6 6 6-6" /></svg>
        </button>
        <span className="er-ls-num">{i + 1}</span>
        {colapsada && <span className="er-ls-resumen">{(cs[0] && cs[0].valor) || 'Sin texto'}</span>}
        {pide ? (
          <span className="er-ls-conf" role="group" aria-label={'Confirmar quitar' + etq}>
            <span>¿Quitar?</span>
            <button type="button" className="er-ls-si" onClick={onQuitar} autoFocus>Sí</button>
            <button type="button" className="er-ls-no" onClick={onNo}>No</button>
          </span>
        ) : (
          <span className="er-ls-acc">
            <button type="button" disabled={i === 0} onClick={() => onMover(-1)} aria-label={'Subir' + etq} title="Subir"><IcoLista d={ICO.subir} /></button>
            <button type="button" disabled={i === l.n - 1} onClick={() => onMover(1)} aria-label={'Bajar' + etq} title="Bajar"><IcoLista d={ICO.bajar} /></button>
            <button type="button" className="er-ls-q" disabled={enMin} onClick={onPedir} aria-label={'Quitar' + etq} title={enMin ? 'Mínimo alcanzado' : 'Quitar'}><IcoLista d={ICO.quitar} /></button>
            <button type="button" disabled={lleno} onClick={onAgregar} aria-label={'Agregar después de' + etq} title={lleno ? 'Máximo alcanzado' : 'Agregar después'}><IcoLista d={ICO.mas} /></button>
          </span>
        )}
      </div>
      {!colapsada && cs.map((c) => <CampoTexto key={c.ruta} c={c} soloLectura={soloLectura} onGuardar={onGuardar} onVer={onVer} />)}
    </div>
  )
}

function useEstadoTextos() {
  const [q, setQ] = useState('')
  const [plegadas, setPlegadas] = useState({})
  const [colapsadas, setColapsadas] = useState({}) // por ruta|índice, mientras dure la sesión del editor
  return { q, setQ, plegadas, setPlegadas, colapsadas, setColapsadas }
}
// Cuerpo del panel de textos: se pinta en el cajón sobre la vista previa o en el lado del guion
function CuerpoTextos({ campos, activo = true, soloLectura, onGuardar, onVer, listas = [], onAgregar, onQuitar, onMover, aviso, estado, cabeza }) {
  const { q, setQ, plegadas, setPlegadas, colapsadas, setColapsadas } = estado
  const n = campos.length
  const conListas = activo && !soloLectura && !q.trim() && listas.length > 0
  const grupos = useMemo(() => {
    const t = q.trim().toLowerCase()
    const m = new Map()
    campos.forEach((c) => {
      if (conListas && elementoDe(c, listas)) return
      if (t && !((c.etiqueta || '') + ' ' + c.ruta + ' ' + (c.valor || '')).toLowerCase().includes(t)) return
      const k = c.seccion || 'General'
      if (!m.has(k)) m.set(k, [])
      m.get(k).push(c)
    })
    return [...m.entries()].sort((a, b) => (a[0] === 'Encabezado' ? -1 : 0) - (b[0] === 'Encabezado' ? -1 : 0)) // «Encabezado» siempre primero (el resto conserva su orden)
  }, [campos, q, conListas, listas])
  // Al agregar, quitar o mover elementos las tarjetas cambian de índice: se reubican las colapsadas de esa lista (y se sueltan las de listas anidadas, que cambian de ruta).
  const reindexar = (ruta, f) => setColapsadas((p) => {
    const x = {}
    Object.keys(p).forEach((k) => {
      const m = k.lastIndexOf('|'), lr = k.slice(0, m)
      if (lr === ruta) { const j = f(Number(k.slice(m + 1))); if (j != null && p[k]) x[ruta + '|' + j] = true } else if (!lr.startsWith(ruta + '[')) x[k] = p[k]
    })
    return x
  })
  const alAgregar = (r, i) => { const x = onAgregar(r, i); if (x && x.ok !== false) { const k = Number.isInteger(x.indice) ? x.indice : null; if (k != null) reindexar(r, (j) => (j >= k ? j + 1 : j)) } return x }
  const alQuitar = (r, i) => { const x = onQuitar(r, i); if (x && x.ok !== false) reindexar(r, (j) => (j === i ? null : j > i ? j - 1 : j)); return x }
  const alMover = (r, i, d) => { const x = onMover(r, i, d); if (x && x.ok !== false) reindexar(r, (j) => (j === i ? i + d : j === i + d ? i : j)); return x }
  const claves = []
  if (conListas) listas.forEach((l) => { for (let i = 0; i < l.n; i++) claves.push(l.ruta + '|' + i) })
  const secs = grupos.map(([sec]) => sec)
  const todoCerrado = (claves.length + secs.length) > 0 && claves.every((k) => colapsadas[k]) && secs.every((k) => plegadas[k])
  const alternarTodo = () => {
    const v = !todoCerrado
    setColapsadas((p) => { const x = { ...p }; claves.forEach((k) => { x[k] = v }); return x })
    setPlegadas((p) => { const x = { ...p }; secs.forEach((k) => { x[k] = v }); return x })
  }
  return (
    <>
      <header className="er-tx-cab">
        <b>Todos los textos <span>{n}</span></b>
        <span className="er-tx-acc">
          {(claves.length + secs.length) > 0 && !q.trim() && (
            <button type="button" className="er-tx-todo" onClick={alternarTodo} tabIndex={activo ? 0 : -1} title={todoCerrado ? 'Abrir todas las tarjetas y secciones' : 'Colapsar todas las tarjetas y secciones'}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={todoCerrado ? 'M7 8l5-5 5 5M7 16l5 5 5-5' : 'M7 4l5 5 5-5M7 20l5-5 5 5'} /></svg>
              {todoCerrado ? 'Abrir todo' : 'Colapsar todo'}
            </button>
          )}
          {cabeza}
        </span>
      </header>
      <div className="er-tx-busca">
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar en los textos…" aria-label="Buscar en los textos" tabIndex={activo ? 0 : -1} />
        {soloLectura && <small>Solo lectura: no se pueden editar.</small>}
      </div>
      <div className="er-tx-lista">
        {n === 0 && <p className="er-vacio">Todavía no hay textos para mostrar.</p>}
        {n > 0 && grupos.length === 0 && <p className="er-vacio">Ningún texto coincide con la búsqueda.</p>}
        {activo && grupos.filter(([sec]) => sec === 'Encabezado').map(([sec, lista]) => seccion(sec, lista))}
        {conListas && <ListasEditables listas={listas} campos={campos} soloLectura={soloLectura} onGuardar={onGuardar} onVer={onVer} aviso={aviso} onAgregar={alAgregar} onQuitar={alQuitar} onMover={alMover} colapsadas={colapsadas} onColapsar={(k) => setColapsadas((p) => ({ ...p, [k]: !p[k] }))} />}
        {activo && grupos.filter(([sec]) => sec !== 'Encabezado').map(([sec, lista]) => seccion(sec, lista))}
      </div>
    </>
  )
  function seccion(sec, lista) {
          const cerrada = !!plegadas[sec] && !q.trim()
          return (
            <section key={sec} className="er-tx-sec">
              <button type="button" className="er-tx-sec-t" aria-expanded={!cerrada} onClick={() => setPlegadas((p) => ({ ...p, [sec]: !p[sec] }))}>
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ transform: cerrada ? 'rotate(-90deg)' : 'none', transition: 'transform .15s' }}><path d="M6 9l6 6 6-6" /></svg>
                <b>{sec}</b><span>{lista.length}</span>
              </button>
              {!cerrada && lista.map((c) => <CampoTexto key={c.ruta} c={c} soloLectura={soloLectura} onGuardar={onGuardar} onVer={onVer} />)}
            </section>
          )
  }
}
// Cajón superpuesto sobre la vista previa
function PanelTextos({ abierto, onAbrir, onCerrar, n, ...resto }) {
  return (
    <>
      {!abierto && (
        <button type="button" className="er-tx-tab" onClick={onAbrir} aria-expanded="false" aria-controls="er-tx-panel" title="Ver y editar todos los textos del recurso">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h10" /></svg>
          Textos ({n})
        </button>
      )}
      <aside id="er-tx-panel" className={'er-tx' + (abierto ? ' abierto' : '')} aria-label="Todos los textos" aria-hidden={!abierto}>
        <CuerpoTextos {...resto} activo={abierto} cabeza={
          <button type="button" className="er-tx-cerrar" onClick={onCerrar} aria-label="Cerrar el panel de textos" tabIndex={abierto ? 0 : -1}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
            <span>Cerrar</span>
          </button>} />
      </aside>
    </>
  )
}

// «Más acciones ⋮»: menú desplegable con teclado (flechas, Inicio/Fin, Esc, Tab) y cierre al hacer clic fuera.
function MenuAcciones({ items }) {
  const [abierto, setAbierto] = useState(false)
  const raiz = useRef(null)
  const boton = useRef(null)
  const lista = useRef(null)
  const enfocar = (i) => { const l = lista.current ? [...lista.current.querySelectorAll('[role="menuitem"]:not(:disabled)')] : []; if (l.length) l[(i + l.length) % l.length].focus() }
  useEffect(() => {
    if (!abierto) return undefined
    enfocar(0)
    const fuera = (e) => { if (raiz.current && !raiz.current.contains(e.target)) setAbierto(false) }
    document.addEventListener('mousedown', fuera)
    return () => document.removeEventListener('mousedown', fuera)
  }, [abierto])
  const teclas = (e) => {
    const l = lista.current ? [...lista.current.querySelectorAll('[role="menuitem"]:not(:disabled)')] : []
    const i = l.indexOf(document.activeElement)
    if (e.key === 'Escape' && abierto) { e.preventDefault(); e.stopPropagation(); setAbierto(false); boton.current && boton.current.focus() }
    else if (e.key === 'ArrowDown') { e.preventDefault(); if (!abierto) setAbierto(true); else enfocar(i + 1) }
    else if (e.key === 'ArrowUp' && abierto) { e.preventDefault(); enfocar(i <= 0 ? -1 : i - 1) }
    else if (e.key === 'Home' && abierto) { e.preventDefault(); enfocar(0) }
    else if (e.key === 'End' && abierto) { e.preventDefault(); enfocar(-1) }
    else if (e.key === 'Tab' && abierto) setAbierto(false)
  }
  if (!items.length) return null
  return (
    <div className="er-mas" ref={raiz} onKeyDown={teclas}>
      <button ref={boton} type="button" className={'er-b er-mas-btn' + (abierto ? ' on' : '')} aria-haspopup="menu" aria-expanded={abierto} onClick={() => setAbierto(!abierto)}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="5" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="12" cy="19" r="2" /></svg>
        <span>Más acciones</span>
      </button>
      {abierto && (
        <div className="er-mas-lista" role="menu" aria-label="Más acciones" ref={lista}>
          {items.map((it) => (
            <button key={it.k} type="button" role="menuitem" disabled={it.deshab} title={it.titulo} onClick={() => { setAbierto(false); it.onClick() }}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={it.icono} /></svg>{it.texto}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

export default function EditorRecurso({ proyecto, propietario, soloLectura = false, recurso, recursos = [], puedePublicar, onAprobar, onRegenerar, onRegenerarVarios, onQuitarCola, parteInicial = '', onParte, onElegir, onCerrar, onActualizar }) {
  const [confirmar, dialogo] = useConfirmar()
  const [veGestion, setVeGestion] = useState(false) // quien ve «Plantillas HTML» abre la plantilla ahí; el resto, la vista pública
  const [puedeGenerar, setPuedeGenerar] = useState(false) // permiso recursos.generar: regenerar y generar lo que falta lo exigen en el servidor
  useEffect(() => { apiBase('GET', '/auth/yo').then((y) => { setVeGestion(!!(y && y.permisos && y.permisos.includes('plantillas.ver'))); setPuedeGenerar(!!(y && y.permisos && y.permisos.includes('recursos.generar'))) }).catch(() => {}) }, [])
  const raiz = useRef(null)
  const actual = recursos.find((x) => x.id === recurso.id) || recurso
  const publicandoAhora = !!actual.publicando && !actual.publicandoSinRespuesta
  // Mientras se regenera, espera en la cola o se publica, el contenido cambiará o ya está en manos de n8n: no se edita ni se guarda (el servidor también lo rechaza).
  const bloqueado = actual.estado === 'EN_PROCESO' || !!actual.enColaRegenerar || publicandoAhora
  const lecturaRef = useRef(false)
  lecturaRef.current = soloLectura || bloqueado
  const api = useCallback((metodo, ruta, cuerpo) => apiBase(metodo, conPropietario(ruta, propietario), cuerpo), [propietario])
  const [estado, setEstado] = useState('cargando') // cargando | listo | error
  const [error, setError] = useState('')
  const [pagina, setPagina] = useState('')
  const [activo, setActivo] = useState(!soloLectura)
  const [sucio, setSucio] = useState(false)
  const [msg, setMsg] = useState(null) // { tipo: 'ok' | 'bad' | 'warn', texto }
  useEffect(() => { // los avisos de éxito (flotantes) se cierran solos; los de alerta o error se quedan hasta cerrarlos
    if (!msg || msg.tipo !== 'ok') return undefined
    const t = setTimeout(() => setMsg((m) => (m === msg ? null : m)), 8000)
    return () => clearTimeout(t)
  }, [msg])
  const [ocupado, setOcupado] = useState('')
  const [navAbierta, setNavAbierta] = useState(() => typeof window === 'undefined' || window.innerWidth > 860) // en pantallas angostas la lista de recursos se abre a demanda
  const [parte, setParte] = useState('recurso') // parte abierta: recurso | actividad | bibliografia
  const [partesDisp, setPartesDisp] = useState(['recurso'])
  // partes: por cada una { contenido, esqueleto, titulo }; sucias: las partes con cambios sin guardar
  const ref = useRef({ partes: {}, parte: 'recurso', formacion: null, activo: !soloLectura, sucias: new Set() })
  // Plantilla de la pestaña abierta (para «Abrir la plantilla usada»): la del recurso o la de su actividad / bibliografía.
  const plantillaVista = parte === 'recurso' ? actual.plantilla : ((ref.current.partes || {})[parte] || {}).plantilla || null
  const marco = useRef(null)
  const [campos, setCampos] = useState([]) // lista de textos de la parte activa (la envía el iframe)
  const [textosAbierto, setTextosAbierto] = useState(() => { try { return localStorage.getItem(CLAVE_TEXTOS) === '1' } catch { return false } })
  const estadoTextos = useEstadoTextos()
  const [ladoVista, setLadoVista] = useState(() => { try { return localStorage.getItem(CLAVE_LADO) === 'textos' ? 'textos' : 'guion' } catch { return 'guion' } })
  const cambiarLado = (v) => { setLadoVista(v); try { localStorage.setItem(CLAVE_LADO, v) } catch { /* sin almacenamiento */ } }
  const abrirTextos = (v) => { setTextosAbierto(v); try { localStorage.setItem(CLAVE_TEXTOS, v ? '1' : '0') } catch { /* sin almacenamiento */ } }
  const marcoMapa = useRef(null) // iframe oculto con el contenido marcado
  const marcadaRef = useRef(null)
  const ediciones = useRef({}) // contador de ediciones por parte: guardar() solo da por guardada la parte si nadie la tocó mientras iba el PUT
  const tocar = (k) => { ediciones.current[k] = (ediciones.current[k] || 0) + 1 }
  const versiones = useRef({ actualizadoEn: '', partes: {} }) // versión que se cargó o se guardó por última vez (control de versión del PUT)
  const cajaAbierta = useRef(false) // hay una caja de edición abierta dentro de la vista previa
  const [marcada, setMarcada] = useState(null) // { parte, html, token } de la página marcada que se está mapeando
  const parteDeseada = useRef(parteInicial) // parte a abrir al terminar de cargar (la de la dirección, o la que se tenía al recargar la versión nueva)
  const versionCargada = useRef('') // «actualizadoEn» del recurso que se cargó (para detectar una regeneración nueva)
  const [recarga, setRecarga] = useState(0)
  const [hayNueva, setHayNueva] = useState(false) // hay una versión nueva del recurso y la persona tiene cambios sin guardar
  const imgUrlRef = useRef('') // imagen guardada del recurso (la vista previa la usa en lugar de IMAGEN_EJEMPLO)
  const pintadaImg = useRef('')
  const [imgHayNueva, setImgHayNueva] = useState(false)
  const [imgEstado, setImgEstado0] = useState(null)
  const setImgEstado = (items, hay) => { setImgEstado0(items); if (hay !== undefined) setImgHayNueva(hay) }
  // // items que reporta la vista previa sobre la carga de sus imágenes (null = aún sin reporte)
  const [dlgImg, setDlgImg] = useState(null) // null = cerrado; texto = enlace que se está escribiendo
  const [dlgImgRuta, setDlgImgRuta] = useState('') // '' = imagen principal del recurso; si no, ruta del campo del contenido cuya imagen se cambia
  const [dlgImgOpciones, setDlgImgOpciones] = useState([]) // campos de imagen vacíos entre los que elegir (clic en una «Imagen pendiente»): [{ ruta, texto }]
  const [dlgDesc, setDlgDesc] = useState('') // descripción (prompt) de la imagen del diálogo, para generar una nueva
  const [dlgEnf, setDlgEnf] = useState({ x: 50, y: 50 }) // punto de enfoque (% de object-position) de la imagen del diálogo; 50,50 = centro
  const [verDoc, setVerDoc] = useState(null) // { url, titulo }: PDF que la vista previa pidió mostrar (mensaje «ver_documento»)
  const [cajaImg, setCajaImg] = useState(null) // { ancho, alto } del último cuadro de imagen pulsado en la vista (mensaje «imagen_caja»); da la forma del marco de encuadre
  const [imgNat, setImgNat] = useState(null) // tamaño natural de la imagen del diálogo
  const marcoEnc = useRef(null)
  const arrEnc = useRef(null)
  // Abre el diálogo de imagen: el campo muestra el enlace sin el token #enfoque y el enfoque va aparte.
  const abrirDlgImg = (url) => { const u = typeof url === 'string' ? url : ''; setDlgEnf(leerEnfoque(u) || { x: 50, y: 50 }); setImgNat(null); setDlgImg(quitarEnfoque(u)) }
  const [bancoAbierto, setBancoAbierto] = useState(false) // selector de fotos del banco sobre el panel de la imagen
  const ruta = '/proyectos/' + encodeURIComponent(proyecto) + '/pipeline/recursos/' + encodeURIComponent(recurso.id) + '/contenido'

  const pintar = useCallback((activoAhora, remapear) => {
    const r = ref.current
    const p = r.partes[r.parte]
    const url = r.parte === 'recurso' ? imgUrlRef.current : p.imagenUrl
    pintadaImg.current = imgUrlRef.current
    setImgEstado(null)
    setCampos([]) // la lista de textos es de la parte que se pinta: la de la parte anterior no debe verse
    cajaAbierta.current = false
    r.tokenVista = 't' + (++secToken)
    setPagina(armarPagina(p.esqueleto, p.contenido, p.titulo, r.formacion, activoAhora, url, null, r.tokenVista))
    if (!r.mapas) r.mapas = {}
    if (remapear) r.mapas[r.parte] = undefined // cambió la estructura (lista con otros elementos u otro orden): el mapa por marcas se calcula de nuevo
    const enCurso = !!(marcadaRef.current && marcadaRef.current.parte === r.parte)
    // undefined = nunca; null = pendiente (si al volver a esta parte no hay un mapeo en curso, se recalcula); false = la plantilla dio error de JS (no se reintenta); array = listo
    if (r.mapas[r.parte] === undefined || (r.mapas[r.parte] === null && !enCurso)) { // una sola vez por parte: el mapa no cambia al editar textos
      r.mapas[r.parte] = null
      try {
        const mk = editorMarcas() && editorMarcas().marcar(p.contenido)
        if (mk && mk.rutas.length) { const tm = 'm' + (++secToken); setMarcada({ parte: r.parte, token: tm, html: armarPagina(p.esqueleto, mk.contenido, p.titulo, r.formacion, false, url, { rutas: mk.rutas }, tm) }) }
        else { r.mapas[r.parte] = false; r.pendiente = null } // sin marcas no hay comprobación del repintado
      } catch { r.mapas[r.parte] = false; r.pendiente = null /* sin mapa: queda la comparación por texto */ }
    }
  }, [])

  useEffect(() => {
    let vivo = true
    if (!parteDeseada.current) parteDeseada.current = parteInicial // al elegir desde el hijo «Entregable» llega 'actividad'
    setEstado('cargando'); setError(''); setSucio(false); setMsg(null); setPagina(''); setParte('recurso'); setPartesDisp(['recurso']); setHayNueva(false)
    setMarcada(null); setCampos([]); ref.current.pendiente = null; cajaAbierta.current = false // nada del recurso anterior debe seguir vivo
    if (recurso.conContenido === false) { setEstado('sinContenido'); return () => { vivo = false } }
    ;(async () => {
      try {
        const c = await api('GET', ruta)
        if (!c.plantilla) throw new Error('Este recurso no tiene plantilla registrada.')
        const r = await fetch(RUTA_API.replace(/\/api$/, '') + '/plantillas-html/' + encodeURIComponent(c.plantilla) + '.html')
        if (!r.ok) throw new Error('No se encontró la plantilla ' + c.plantilla.toUpperCase() + '.')
        const esqueleto = await r.text()
        if (!vivo) return
        const partes = { recurso: { plantilla: c.plantilla, contenido: c.contenido, esqueleto, titulo: (c.contenido && c.contenido.titulo) || c.titulo } }
        const faltan = []
        for (const k of ['actividad', 'bibliografia']) {
          const x = c[k]
          if (!x || !x.plantilla || !x.contenido) continue
          try {
            const rp = await fetch(RUTA_API.replace(/\/api$/, '') + '/plantillas-html/' + encodeURIComponent(x.plantilla) + '.html')
            if (!rp.ok) throw new Error('sin plantilla')
            partes[k] = { plantilla: x.plantilla, contenido: x.contenido, imagenUrl: typeof x.imagen_url === 'string' ? x.imagen_url : (x.contenido && x.contenido.imagen_url) || '', esqueleto: await rp.text(), titulo: (x.contenido && x.contenido.titulo) || c.titulo }
          } catch { faltan.push(k === 'actividad' ? 'la actividad' : 'la bibliografía') }
        }
        if (!vivo) return
        const deseada = partes[parteDeseada.current] ? parteDeseada.current : 'recurso'
        parteDeseada.current = ''
        versionCargada.current = String(c.actualizadoEn || '')
        ediciones.current = {}
        versiones.current = { actualizadoEn: c.actualizadoEn || '', partes: { recurso: c.editadoEn || '', actividad: c.actividadEditadoEn || '', bibliografia: c.bibliografiaEditadoEn || '' } }
        ref.current = { mapas: {}, partes, parte: deseada, formacion: c.formacion || null, activo: soloLectura ? false : ref.current.activo, sucias: new Set() } // conserva «Editar con clic» al cambiar de recurso
        setParte(deseada); if (onParte) onParte(deseada)
        setPartesDisp(['recurso', 'actividad', 'bibliografia'].filter((k) => partes[k]))
        if (faltan.length) setMsg({ tipo: 'warn', texto: 'No se encontró la plantilla de ' + faltan.join(' ni de ') + ': esa parte no se puede editar aquí.' })
        pintar(ref.current.activo)
        setEstado('listo')
      } catch (e) { if (vivo) { setError(e.message || 'No se pudo abrir el editor'); setEstado('error') } }
    })()
    return () => { vivo = false }
  }, [ruta, pintar, recurso.conContenido, recarga]) // eslint-disable-line react-hooks/exhaustive-deps

  marcadaRef.current = marcada
  const enviarMapa = () => {
    const m = ref.current.mapas && ref.current.mapas[ref.current.parte]
    if (m) try { marco.current && marco.current.contentWindow.postMessage({ fuente: 'praxia-editor', tipo: 'mapa', entradas: m, token: ref.current.tokenVista }, '*') } catch { /* iframe aún sin cargar */ }
  }
  const enviarModo = () => { try { marco.current && marco.current.contentWindow.postMessage({ fuente: 'praxia-editor', tipo: 'modo', activo: !!ref.current.activo && !lecturaRef.current }, '*') } catch { /* iframe aún sin cargar */ } }
  useEffect(() => { enviarModo() }, [bloqueado, soloLectura]) // eslint-disable-line react-hooks/exhaustive-deps
  // Mensajes del módulo del iframe
  useEffect(() => {
    const alMensaje = (e) => {
      const d = e.data
      if (marcoMapa.current && e.source === marcoMapa.current.contentWindow) { // el iframe oculto terminó de mapear
        if (!d || d.fuente !== 'praxia-editor' || d.tipo !== 'mapa') return
        if (!marcadaRef.current || d.token !== marcadaRef.current.token) return // de una página marcada anterior (mismo iframe, otro srcdoc)
        const r = ref.current, k = marcadaRef.current && marcadaRef.current.parte
        if (!k || !r.mapas) return
        r.mapas[k] = d.error || !Array.isArray(d.entradas) ? false : d.entradas
        setMarcada(null)
        const pen = r.pendiente
        if (pen && pen.parte === k) { // comprobación de un cambio de lista: si la plantilla dio error de JS (y antes pintaba bien), se revierte
          r.pendiente = null
          if (d.error && pen.mapaOk && r.partes[k]) {
            if ((ediciones.current[k] || 0) !== pen.edicion) { // hubo ediciones después de la operación: revertir devolvería el contenido anterior y pisaría esos textos
              setMsg({ tipo: 'warn', texto: 'Esta plantilla no admite esa cantidad de elementos. No se deshizo el cambio automáticamente (hay textos editados después): ajuste la lista a mano antes de guardar.' })
              return
            }
            r.partes[k].contenido = pen.anterior
            tocar(k)
            if (!pen.sucioAntes) r.sucias.delete(k)
            setSucio(r.sucias.size > 0)
            setMsg({ tipo: 'warn', texto: 'Esta plantilla no admite esa cantidad. Se deshizo el cambio.' })
            if (k === r.parte) pintar(r.activo, true)
            return
          }
        }
        if (r.mapas[k] && k === r.parte) enviarMapa()
        return
      }
      if (!marco.current || e.source !== marco.current.contentWindow) return
      // La vista previa está aislada (sandbox) y ahí el navegador no muestra PDF: la plantilla de bibliografía le pide a Praxia que lo muestre.
      // Solo documentos del Space de la DIEPO (los que la CSP deja incrustar).
      if (d && d.tipo === 'ver_documento') {
        const url = String(d.url || '')
        if (/^https:\/\/diepo\.[a-z0-9]+\.(?:cdn\.)?digitaloceanspaces\.com\/[^\s"'<>]+$/i.test(url)) setVerDoc({ url, titulo: String(d.titulo || '').slice(0, 200) })
        return
      }
      if (d && d.tipo === 'imagen_caja') { // tamaño en pantalla del cuadro de la imagen pulsada (lo manda el script de encuadre, sin «fuente»)
        const an = Number(d.ancho), al = Number(d.alto)
        if (an > 0 && al > 0 && an < 20000 && al < 20000) setCajaImg({ ancho: an, alto: al })
        return
      }
      if (!d || d.fuente !== 'praxia-editor') return
      if (d.token !== ref.current.tokenVista) return // de un pintado anterior de la vista
      if (d.tipo === 'edicion') { cajaAbierta.current = !!d.abierta; return }
      if ((d.tipo === 'listo' || d.tipo === 'lista') && Array.isArray(d.campos)) setCampos(d.campos.filter((c) => c && typeof c.ruta === 'string'))
      if (d.tipo === 'listo') { enviarMapa(); enviarModo(); return }
      if (d.tipo === 'lista') return
      if (lecturaRef.current && (d.tipo === 'campo' || d.tipo === 'imagen_clic')) return
      if (d.tipo === 'campo' && typeof d.ruta === 'string' && typeof d.valor === 'string') {
        if (!ponerRuta(ref.current.partes[ref.current.parte].contenido, d.ruta, d.valor)) return
        ref.current.sucias.add(ref.current.parte); tocar(ref.current.parte)
        setSucio(true); setMsg(null)
        if (!d.parchado) pintar(ref.current.activo) // el texto no se pudo cambiar en pantalla: se vuelve a pintar con el JSON nuevo
      } else if (d.tipo === 'imagenes_estado') {
        setImgEstado(Array.isArray(d.items) ? d.items.slice(0, 20).map((x) => ({ src: String((x && x.src) || ''), ok: !!(x && x.ok), error: !!(x && x.error), esEjemplo: !!(x && x.esEjemplo) })) : [], !!d.hayNueva)
      } else if (d.tipo === 'imagen_clic') {
        const p = ref.current.parte
        if (p === 'bibliografia') setMsg({ tipo: 'warn', texto: 'La bibliografía no tiene imagen que cambiar.' })
        else {
          const u = typeof d.url === 'string' ? d.url : ''
          const rc = u && ref.current.partes[p] ? rutaDeImagen(ref.current.partes[p].contenido, u) : null
          // Imagen de ejemplo en una plantilla con imágenes propias = campo de imagen VACÍO («Imagen pendiente»): se llena ese campo, no la imagen principal.
          const pp = ref.current.partes[p]
          const vacios = !rc && pp ? camposVacios(pp.esqueleto, pp.contenido) : []
          const mo = vacios.length ? RE_IMAGEN_EJEMPLO.exec(modoPlantilla(pp.esqueleto, pp.contenido).html) : null
          const orig = mo ? (mo[2] ?? mo[3]) : ''
          if (rc) { // imagen que viene de un campo del contenido (también «imagen_url» de primer nivel: hay plantillas que la muestran antes que IMAGEN_EJEMPLO): se cambia ese campo
            const v = leerRuta(ref.current.partes[p].contenido, rc)
            setDlgImgOpciones([]); setDlgImgRuta(rc); abrirDlgImg(typeof v === 'string' ? v : u)
          } else if (vacios.length && (!u || (orig && mismaUrl(u, orig)))) {
            setDlgImgOpciones(vacios); setDlgImgRuta(vacios[0].ruta); abrirDlgImg('')
          } else { setDlgImgOpciones([]); setDlgImgRuta(''); abrirDlgImg(p === 'actividad' ? (ref.current.partes.actividad.imagenUrl || '') : imgUrlRef.current || '') }
        }
      } else if (d.tipo === 'sin_campo') setMsg({ tipo: 'warn', texto: 'Ese texto no viene de un campo que se pueda editar por clic.' })
    }
    window.addEventListener('message', alMensaje)
    return () => window.removeEventListener('message', alMensaje)
  }, [pintar])

  // Edición desde el panel: mismo camino que el clic (JSON de la parte + marca de cambios sin guardar); se avisa al iframe para que lo cambie en pantalla.
  const editarCampo = (rutaCampo, valor) => {
    if (lecturaRef.current || !ref.current.partes[ref.current.parte]) return
    if (!ponerRuta(ref.current.partes[ref.current.parte].contenido, rutaCampo, valor)) return
    ref.current.sucias.add(ref.current.parte); tocar(ref.current.parte)
    setSucio(true); setMsg(null)
    setCampos((l) => l.map((c) => (c.ruta === rutaCampo ? { ...c, valor, largo: valor.length } : c)))
    try { marco.current && marco.current.contentWindow.postMessage({ fuente: 'praxia-editor', tipo: 'actualizar', ruta: rutaCampo, valor }, '*') } catch { /* iframe aún sin cargar */ }
  }
  const resaltarCampo = (rutaCampo) => { try { marco.current && marco.current.contentWindow.postMessage({ fuente: 'praxia-editor', tipo: 'resaltar', ruta: rutaCampo }, '*') } catch { /* iframe aún sin cargar */ } }
  // ---- Listas del contenido. Cada operación trabaja sobre una copia; si es válida reemplaza el JSON de la parte activa, marca sucio y repinta con el mapa
  // recalculado. Ese cálculo (iframe oculto) cuenta los errores de JS de la plantilla: si hay y antes no los había, se restaura el JSON anterior y se avisa.
  const [, setVersionListas] = useState(0)
  const cambiarLista = (op) => {
    const r = ref.current, p = r.partes[r.parte]
    if (lecturaRef.current || !p) return { ok: false, error: 'No se puede editar.' }
    const copia = JSON.parse(JSON.stringify(p.contenido))
    const antes = p.contenido, sucioAntes = r.sucias.has(r.parte)
    const res = op(copia, { esEditable: editorMarcas() && editorMarcas().esEditable })
    if (!res.ok) { setMsg({ tipo: 'warn', texto: res.error }); return res }
    p.contenido = copia
    r.sucias.add(r.parte); tocar(r.parte)
    r.pendiente = { parte: r.parte, anterior: JSON.parse(JSON.stringify(antes)), sucioAntes: r.sucias.has(r.parte) && sucioAntes, edicion: ediciones.current[r.parte] || 0, mapaOk: !!(r.mapas && Array.isArray(r.mapas[r.parte])) }
    setSucio(true); setMsg(null); setVersionListas((n) => n + 1)
    pintar(r.activo, true)
    return res
  }
  // API para el panel: listasContenido (cada una { ruta, etiqueta, n, min, max, tipo, plantillaElemento }), agregarEnLista(ruta, indice?), quitarDeLista(ruta, indice), moverEnLista(ruta, indice, delta)
  const parteActual = ref.current.partes[ref.current.parte]
  const listasContenido = estado === 'listo' && parteActual ? listasDe(parteActual.contenido, { esEditable: editorMarcas() && editorMarcas().esEditable }) : []
  const agregarEnLista = (rutaLista, indice) => cambiarLista((c, o) => agregarElemento(c, rutaLista, indice, o))
  const quitarDeLista = (rutaLista, indice) => cambiarLista((c, o) => quitarElemento(c, rutaLista, indice, o))
  const moverEnLista = (rutaLista, indice, delta) => cambiarLista((c, o) => moverElemento(c, rutaLista, indice, delta, o))
  const cambiarParte = (k) => { if (k === ref.current.parte || !ref.current.partes[k]) return; ref.current.parte = k; setParte(k); if (onParte) onParte(k); pintar(ref.current.activo) }
  const cambiarModo = (v) => {
    ref.current.activo = v; setActivo(v)
    try { marco.current && marco.current.contentWindow.postMessage({ fuente: 'praxia-editor', tipo: 'modo', activo: v }, '*') } catch { /* iframe aún sin cargar */ }
  }


  // Guarda las partes con cambios. Cada PUT lleva la versión que se tenía (el servidor responde 409 si el recurso cambió o se está regenerando) y devuelve la nueva.
  // Una parte solo se da por guardada si nadie la editó mientras iba el PUT; si hubo ediciones, queda sucia. Devuelve true solo si ya no queda nada sin guardar.
  const guardar = async () => {
    let forzar = false
    if (hayNueva) {
      if (!(await confirmar({ titulo: '¿Guardar sobre la versión nueva?', texto: 'Hay una versión nueva de este recurso (se regeneró o alguien la cambió). Si guarda ahora, sus cambios reemplazarán esa versión nueva.', tono: 'aviso', textoConfirmar: 'Guardar y reemplazar' }))) return false
      forzar = true
    }
    setOcupado('guardar'); setMsg(null)
    try {
      for (const k of [...ref.current.sucias]) {
        const enviada = ediciones.current[k] || 0
        const cuerpo = { contenido: ref.current.partes[k].contenido, ...(k === 'recurso' ? {} : { parte: k }) }
        if (forzar) cuerpo.actualizadoEn = String(actual.actualizadoEn || versiones.current.actualizadoEn || '') // ya vio la versión nueva y decidió pisarla
        else { cuerpo.editadoEn = versiones.current.partes[k] || ''; if (versiones.current.actualizadoEn) cuerpo.actualizadoEn = String(versiones.current.actualizadoEn) }
        const resp = await api('PUT', ruta, cuerpo)
        if (resp && resp.editadoEn !== undefined) versiones.current.partes[k] = resp.editadoEn || ''
        if ((ediciones.current[k] || 0) === enviada) ref.current.sucias.delete(k)
      }
      if (forzar) { versiones.current.actualizadoEn = actual.actualizadoEn || versiones.current.actualizadoEn; versionCargada.current = String(actual.actualizadoEn || versionCargada.current); setHayNueva(false) }
      const quedan = ref.current.sucias.size > 0
      setSucio(quedan)
      setMsg(quedan ? { tipo: 'warn', texto: 'Se guardó, pero hubo cambios mientras se guardaba: quedan cambios sin guardar.' } : { tipo: 'ok', texto: 'Cambios guardados.' })
      return !quedan }
    catch (e) {
      if (e && e.estado === 409 && e.datos && e.datos.version) setHayNueva(true) // otra persona o una regeneración cambió el recurso: se ofrece cargar la versión nueva
      setMsg({ tipo: 'bad', texto: e.message || 'No se pudo guardar.' }); return false }
    finally { setOcupado('') }
  }

  const esPres = /^U\d+-PRES$/.test(String(recurso.codigo || ''))
  // moodle: la pieza (presentación o entregable) como fragmento HTML para pegar en el editor de Moodle (Parámetros HTML de DIEPO).
  const descargar = async (parteEnt, moodle = false) => {
    const ent = parteEnt === 'entregable'
    const q = [ent && 'parte=entregable', moodle && 'formato=moodle'].filter(Boolean).join('&')
    if (sucio && !(await guardar())) return
    setOcupado('h5p'); setMsg(null)
    try {
      const r = await fetch(RUTA_API + conPropietario('/proyectos/' + encodeURIComponent(proyecto) + '/pipeline/recursos/' + encodeURIComponent(recurso.id) + '/h5p' + (q ? '?' + q : ''), propietario), { method: 'POST', credentials: 'same-origin', headers: { 'x-ova': '1' } })
      if (!r.ok) { let d = null; try { d = await r.json() } catch { /* sin cuerpo */ } throw new Error((d && d.error) || 'No se pudo armar el H5P (' + r.status + ').') }
      const sin = r.headers.get('x-iconos-sin-resolver')
      const url = URL.createObjectURL(await r.blob())
      const a = document.createElement('a')
      const delServidor = /filename="([^"]+)"/.exec(r.headers.get('content-disposition') || '') // U1-T1-R1-Titulo[-ENTREGABLE].h5p, armado en el servidor
      a.href = url; a.download = delServidor ? delServidor[1] : ((recurso.codigo || recurso.id) + '').replace(/[^A-Za-z0-9_-]+/g, '_') + (ent ? '.1-ENTREGABLE' : '') + (esPres || ent ? '.html' : '.h5p')
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 10000)
      setMsg(sin ? { tipo: 'warn', texto: 'Descargado, pero no se pudieron resolver estos íconos: ' + sin } : { tipo: 'ok', texto: (moodle ? 'HTML para Moodle' : esPres || ent ? 'HTML' : 'H5P') + ' descargado con los cambios.' })
    } catch (e) { setMsg({ tipo: 'bad', texto: e.message || 'No se pudo armar el H5P.' }) }
    finally { setOcupado('') }
  }

  // Aprobar y publicar: guarda lo editado, pide la publicación (el componente de arriba confirma si hay que reemplazar un archivo ya publicado) y cierra.
  const [senalCorr, setSenalCorr] = useState(0)
  const [alertaVer, setAlertaVer] = useState(null) // id del recurso cuya alerta de actividad se muestra completa
  const pedirCorr = () => setSenalCorr((n) => n + 1)
  // Voz de la indicación (ElevenLabs, se genera al publicar): estado por parte del recurso abierto. La pregunta de «¿generar de nuevo?» la hace onAprobar (MatricesH5P).
  const [vozEstado, setVozEstado] = useState(null)
  const [vozTick, setVozTick] = useState(0)
  useEffect(() => {
    let vivo = true
    setVozEstado(null)
    api('GET', '/proyectos/' + encodeURIComponent(proyecto) + '/pipeline/recursos/' + encodeURIComponent(actual.id) + '/voz').then((r) => { if (vivo) setVozEstado(r) }).catch(() => {})
    return () => { vivo = false }
  }, [proyecto, actual.id, vozTick, sucio, actual.estado, !!actual.publicando, actual.actualizadoEn]) // al aprobar (desde el editor o la lista) la voz se genera: se vuelve a consultar
  const vozR = vozEstado && vozEstado.resumen && vozEstado.resumen.aplica ? vozEstado.resumen : null
  const vozChip = vozR ? (vozR.error ? 'Voz con error' : vozR.cambio ? 'Voz desactualizada' : vozR.pendiente ? 'Voz pendiente' : 'Voz lista') : ''
  const vozAyuda = !vozR ? '' : vozR.error ? 'No se pudo generar o revisar la voz de la indicación; se vuelve a intentar al publicar.' : vozR.cambio ? 'La indicación cambió desde que se generó su voz: al publicar se pregunta si se genera de nuevo.' : vozR.pendiente ? 'Tiene botón para escuchar la indicación: la voz se genera con ElevenLabs al publicar.' : 'La voz de la indicación ya está generada con ElevenLabs.'
  // «Revisar si tiene voz»: el servicio abre la plantilla en Chrome y pulsa sus botones (5–40 s); no gasta créditos de ElevenLabs, así que no pide confirmación.
  const revisarVoz = async (parte) => {
    setOcupado('voz'); setMsg(null)
    try {
      const r = await api('POST', '/proyectos/' + encodeURIComponent(proyecto) + '/pipeline/recursos/' + encodeURIComponent(actual.id) + '/voz/revisar', { parte })
      setVozEstado({ partes: r.partes, resumen: r.resumen })
      setVozTick((n) => n + 1)
      const x = (r.revision && r.revision[parte]) || {}
      const p = x.plantilla || (r.partes && r.partes[parte] && r.partes[parte].plantilla) || ''
      if (x.error || x.voz === null || x.voz === undefined) setMsg({ tipo: 'bad', texto: 'No se pudo revisar la plantilla ' + p + ': ' + (x.error || 'sin resultado') })
      else if (x.voz && x.conectable) setMsg({ tipo: 'ok', texto: 'La plantilla ' + p + ' tiene un botón para escuchar la indicación («' + (x.boton || 'sin nombre') + '»). La voz se generará con ElevenLabs al publicar.' })
      else if (x.voz) setMsg({ tipo: 'warn', texto: 'La plantilla ' + p + ' tiene un botón de voz («' + (x.boton || 'sin nombre') + '»), pero no se puede conectar automáticamente. Hay que revisar la variante.' })
      else setMsg({ tipo: 'ok', texto: 'La plantilla ' + p + ' no tiene un botón que lea la indicación: no se le pondrá voz.' })
      if (onActualizar) onActualizar()
    } catch (e) { setMsg({ tipo: 'bad', texto: e.message || 'No se pudo revisar la plantilla.' }) }
    finally { setOcupado('') }
  }
  const aprobarYPublicar = async () => {
    if (actual.alertaActividad) {
      const dec = await confirmar({ titulo: 'Este recurso tiene una alerta', texto: actual.alertaActividad + '\nSi lo aprueba ahora, se publicará sin actividad. Lo recomendable es pedir la corrección al docente.', tono: 'aviso', textoConfirmar: puedePedirCorr ? 'Pedir corrección al docente' : 'Aprobar de todas formas', textoSecundario: puedePedirCorr ? 'Aprobar de todas formas' : undefined })
      if (!dec) return
      if (dec === true && puedePedirCorr) { pedirCorr(); return }
    }
    if (sucio && !(await guardar())) return
    setOcupado('aprobar'); setMsg(null)
    try { const hecho = await onAprobar(actual); if (hecho) setMsg({ tipo: 'ok', texto: 'Enviado a publicar. Puede seguir revisando otros recursos mientras se publica.' }) }
    catch (e) { setMsg({ tipo: 'bad', texto: e.message || 'No se pudo aprobar el recurso.' }) }
    finally { setOcupado(''); setVozTick((n) => n + 1) }
  }


  const cerrar = async () => { if (sucio && !(await confirmar({ titulo: '¿Cerrar sin guardar?', texto: 'Hay cambios sin guardar. Si cierra ahora se perderán.', tono: 'aviso', textoConfirmar: 'Cerrar sin guardar' }))) return; onCerrar() }
  useEffect(() => {
    const tecla = (e) => { if (e.key === 'Escape' && !sucio && !ocupado && !dialogo && dlgImg === null && !e.defaultPrevented) onCerrar() }
    window.addEventListener('keydown', tecla)
    return () => window.removeEventListener('keydown', tecla)
  }, [sucio, onCerrar, ocupado, dialogo, dlgImg])


  // ---- Distribución de la pantalla (solo aspecto): dividida, panel flotante o solo recurso. El iframe NO cambia de sitio en el árbol: solo cambian clases y medidas,
  // así no se recarga ni pierde su estado.
  const [modo, setModo] = useState('dividida') // dividida | flotante | recurso
  const [orient, setOrient] = useState('h') // h = lado a lado, v = arriba/abajo
  const [invertido, setInvertido] = useState(false) // el panel de textos va primero
  const [frac, setFrac] = useState(0.7) // parte del espacio para la vista del recurso
  const [flota, setFlota] = useState({ x: 40, y: 20, w: 360, h: 420, min: false })
  const [arrastre, setArrastre] = useState(null)
  const cuerpo = useRef(null)
  // Arrastre con pointer events: el elemento captura el puntero, así no se pierde al salir del área ni sobre el iframe, y siempre se suelta.
  const empezar = (tipo, e) => {
    if (e.button !== undefined && e.button !== 0) return
    e.preventDefault()
    try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* sin captura */ }
    const r = cuerpo.current ? cuerpo.current.getBoundingClientRect() : { width: 900, height: 600 }
    setArrastre({ tipo, x0: e.clientX, y0: e.clientY, w: r.width, h: r.height, frac, flota: { ...flota } })
  }
  const mover = (e) => {
    if (!arrastre) return
    const dx = e.clientX - arrastre.x0, dy = e.clientY - arrastre.y0
    if (arrastre.tipo === 'divisor') {
      const total = (orient === 'h' ? arrastre.w : arrastre.h) - 12
      const base = invertido ? 1 - arrastre.frac : arrastre.frac
      const nf = Math.min(0.85, Math.max(0.2, base + (orient === 'h' ? dx : dy) / total))
      setFrac(invertido ? 1 - nf : nf)
    } else if (arrastre.tipo === 'mover') {
      setFlota((f) => ({ ...f, x: Math.min(arrastre.w - 120, Math.max(0, arrastre.flota.x + dx)), y: Math.min(arrastre.h - 44, Math.max(0, arrastre.flota.y + dy)) }))
    } else if (arrastre.tipo === 'redim') {
      setFlota((f) => ({ ...f, w: Math.min(arrastre.w - f.x, Math.max(280, arrastre.flota.w + dx)), h: Math.min(arrastre.h - f.y, Math.max(200, arrastre.flota.h + dy)) }))
    }
  }
  const soltar = (e) => { try { if (e && e.currentTarget && e.currentTarget.hasPointerCapture && e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId) } catch { /* ya soltado */ } setArrastre(null) }
  useEffect(() => {
    if (!arrastre) return undefined
    const fin = () => setArrastre(null)
    window.addEventListener('pointerup', fin); window.addEventListener('pointercancel', fin); window.addEventListener('blur', fin)
    return () => { window.removeEventListener('pointerup', fin); window.removeEventListener('pointercancel', fin); window.removeEventListener('blur', fin) }
  }, [arrastre])
  const ptr = { onPointerMove: mover, onPointerUp: soltar, onPointerCancel: soltar, onLostPointerCapture: () => setArrastre(null) }
  const pesos = [['Vista 30%', 0.3], ['50 / 50', 0.5], ['Vista 70%', 0.7]]
  const estiloLado = modo === 'flotante' ? { left: flota.x, top: flota.y, width: flota.w, height: flota.min ? 64 : flota.h } : undefined
  // Lo que le falta a este recurso (mismas reglas que el servidor): actividad asignada sin actividad; bibliografía en todo salvo PRES y VI.
  const faltantes = [!actual.tieneBibliografia && !/-(PRES|VI)$/.test(actual.codigo || '') && 'bibliografia', !actual.tieneActividad && actual.aplicaActividad && 'actividad'].filter(Boolean)
  const textoFalta = faltantes.length === 2 ? 'Generar bibliografía y actividad' : faltantes[0] === 'actividad' ? 'Generar actividad' : 'Generar bibliografía'
  // Regenerar usa lo GUARDADO en el servidor: con cambios sin guardar se pregunta si se guardan antes (true = seguir).
  const antesDeLanzar = async (que) => {
    if (!sucio) return true
    const dec = await confirmar({ titulo: 'Hay cambios sin guardar', texto: 'Para ' + que + ' se usa la versión guardada del recurso. ¿Guardar sus cambios antes de continuar?', tono: 'aviso', textoConfirmar: 'Guardar y continuar', textoSecundario: 'Continuar sin guardar' })
    if (!dec) return false
    return dec === 'otro' ? true : guardar()
  }
  // «Dividir actividad» / «Unir actividad»: se marca a mano si la actividad sale en un HTML aparte (la matriz solo es el valor por defecto). No publica nada.
  const cambiarSeparacion = async (accion) => {
    const dividir = accion === 'dividir'
    if (!(await antesDeLanzar(dividir ? 'dividir la actividad' : 'unir la actividad'))) return
    setOcupado(accion); setMsg(null)
    try {
      const r = await api('POST', '/proyectos/' + encodeURIComponent(proyecto) + '/pipeline/recursos/' + encodeURIComponent(actual.id) + '/' + accion)
      setMsg({ tipo: 'ok', texto: (r && r.mensaje) || 'Listo.' })
      if (onActualizar) onActualizar()
    } catch (e) { setMsg({ tipo: 'bad', texto: e.message || (dividir ? 'No se pudo dividir la actividad.' : 'No se pudo unir la actividad.') }) }
    finally { setOcupado('') }
  }
  const dividirActividad = () => cambiarSeparacion('dividir')
  const unirActividad = () => cambiarSeparacion('unir')
  const generarFalta = async () => {
    if (!(await confirmar({ titulo: textoFalta + '?', texto: 'Se generará solo lo que falta; el texto y las imágenes no se tocan. El recurso volverá a «Por revisar».', tono: 'aviso', textoConfirmar: 'Generar' }))) return
    if (!(await antesDeLanzar('generar lo que falta'))) return
    setOcupado('regenerar'); setMsg(null)
    try { const hecho = await onRegenerar(actual, { partes: faltantes }); if (hecho) setMsg({ tipo: 'ok', texto: 'Generando lo que falta… el recurso aparecerá como «Por revisar».' }) }
    catch (e) { setMsg({ tipo: 'bad', texto: e.message || 'No se pudo generar lo que falta.' }) }
    finally { setOcupado('') }
  }
  // Imágenes vacías (elementos nuevos): se piden por ruta; el servidor arma lo vigente desde lo guardado, así que primero se guardan los cambios.
  const generarImagenesFaltan = async () => {
    if (!(await confirmar({ titulo: 'Generar imágenes que faltan (' + rutasVacias.length + ')?', texto: 'Se generarán solo las imágenes vacías' + (sucio ? ' (antes se guardan los cambios)' : '') + '; las demás no se tocan. El recurso volverá a «Por revisar».', tono: 'aviso', textoConfirmar: 'Generar' }))) return
    if (sucio && !(await guardar())) return
    setOcupado('regenerar'); setMsg(null)
    try { const hecho = await onRegenerar(actual, { partes: ['imagenes'], imagenes: rutasVacias }); if (hecho) setMsg({ tipo: 'ok', texto: 'Generando imágenes… el recurso aparecerá como «Por revisar».' }) }
    catch (e) { setMsg({ tipo: 'bad', texto: e.message || 'No se pudieron generar las imágenes.' }) }
    finally { setOcupado('') }
  }
  // Cambiar variante: el servidor regenera el recurso completo con la plantilla nueva (no usa lo guardado, así que no hace falta guardar antes; las ediciones se pierden).
  const [varAbierto, setVarAbierto] = useState(false)
  const varHecho = (r) => {
    setVarAbierto(false)
    const g = r && r.regeneracion
    if (r && r.resultado === 'igual') setMsg({ tipo: 'warn', texto: 'El recurso ya tenía esa variante.' })
    else if (g && g.lanzada) setMsg({ tipo: g.encolado ? 'warn' : 'ok', texto: g.encolado ? 'Variante cambiada. El recurso quedó en cola para regenerarse apenas termine la corrida en curso.' : 'Variante cambiada. Regenerando el recurso con la plantilla nueva… aparecerá como «Por revisar».' })
    else if (g) setMsg({ tipo: 'warn', texto: 'Variante cambiada, pero no se pudo lanzar la regeneración: ' + (g.error || 'error') + '. Use «Regenerar» para reintentarlo; usará la plantilla nueva.' })
    else setMsg({ tipo: 'ok', texto: 'Variante cambiada. El recurso aún no está generado: se usará la nueva al generarlo.' })
    if (onActualizar) onActualizar()
  }
  const regenerarEste = async () => {
    if (!(await antesDeLanzar('regenerar'))) return
    setOcupado('regenerar'); setMsg(null)
    try { const hecho = await onRegenerar(actual, undefined, parte); if (hecho) { setMsg({ tipo: 'ok', texto: 'Regenerando… el borrador nuevo aparecerá como «Por revisar».' }) } }
    catch (e) { setMsg({ tipo: 'bad', texto: e.message || 'No se pudo regenerar el recurso.' }) }
    finally { setOcupado('') }
  }
  const regenerarVarios = async (codigos) => {
    const r = await onRegenerarVarios(codigos)
    setMsg({ tipo: r && r.encolado ? 'warn' : 'ok', texto: r && r.encolado ? codigos.length + ' quedaron en cola para regenerar: empiezan apenas termine la corrida en curso.' : 'Regenerando ' + codigos.length + ' recursos… aparecerán como «Por revisar».' })
    return true
  }
  // Quita de la cola de regenerar (solo lo que aún espera; lo que ya empezó en n8n no se cancela). El servidor responde cuáles no estaban.
  const quitarCola = async (codigos) => {
    if (!(await confirmar({ titulo: '¿Quitar de la cola?', texto: codigos.length === 1 ? 'Dejará de esperar para regenerarse y volverá a poder editarse.' : 'Dejarán de esperar ' + codigos.length + ' recursos para regenerarse.', textoConfirmar: 'Quitar de la cola' }))) return false
    setOcupado('cola'); setMsg(null)
    try {
      const r = await onQuitarCola(codigos)
      if (r.quitados.length) setMsg({ tipo: r.noEstaban.length ? 'warn' : 'ok', texto: r.noEstaban.length ? 'Se quitaron ' + r.quitados.length + ' de la cola; ' + r.noEstaban.join(', ') + ' ya empezó a generarse o ya no estaba en cola.' : 'Se quitó de la cola.' })
      else setMsg({ tipo: 'warn', texto: codigos.length === 1 ? 'Ya empezó a generarse (o ya no estaba en cola): no se puede cancelar.' : 'Ya empezaron a generarse (o ya no estaban en cola): no se pueden cancelar.' })
      return true
    } catch (e) { setMsg({ tipo: 'bad', texto: e.message || 'No se pudo quitar de la cola.' }); return false }
    finally { setOcupado('') }
  }
  const puedePedirCorr = !!propietario && !soloLectura && !actual.correccion
  const [guionEdita, setGuionEdita] = useState(() => { try { return localStorage.getItem(CLAVE_MODO_GUION) === 'editar' } catch { return false } })
  const cambiarModoGuion = (v) => { setGuionEdita(v); try { localStorage.setItem(CLAVE_MODO_GUION, v ? 'editar' : 'leer') } catch { /* sin almacenamiento */ } }
  const urlGuion = vistaGuion(actual.enlaceGuion, guionEdita)
  // Si el recurso se regeneró (la lista del curso trae una fecha nueva y ya no está en proceso): sin cambios sin guardar se recarga solo; con cambios se avisa.
  const nuevaVersion = estado === 'listo' && !!versionCargada.current && !!actual.actualizadoEn && actual.estado !== 'EN_PROCESO' && String(actual.actualizadoEn) !== versionCargada.current
  const cargarNueva = () => { parteDeseada.current = ref.current.parte; setRecarga((n) => n + 1) }
  useEffect(() => {
    if (!nuevaVersion) return
    // Sin cambios sin guardar se recarga sola, salvo que la persona esté escribiendo (campo del panel, caja de edición de la vista) o haya un diálogo abierto: entonces, el aviso de siempre.
    const ae = document.activeElement
    const escribiendo = !!(ae && raiz.current && raiz.current.contains(ae) && /^(TEXTAREA|INPUT)$/.test(ae.tagName)) || cajaAbierta.current || !!dialogo || dlgImg !== null
    if (sucio || escribiendo) setHayNueva(true)
    else cargarNueva()
  }, [nuevaVersion, actual.actualizadoEn]) // eslint-disable-line react-hooks/exhaustive-deps
  // Imagen del recurso: se cambia con un clic sobre ella en la vista previa (enlace https; cadena vacía = quitarla).
  const [imgGuardada, setImgGuardada] = useState({}) // id → URL guardada en esta sesión (hasta que la lista del curso se refresque)
  const imgActual = actual.id in imgGuardada ? imgGuardada[actual.id] : actual.imagenUrl || ''
  // La imagen principal también cuenta como faltante si la plantilla la usa (declara IMAGEN_EJEMPLO) y el recurso no tiene una válida: la vista muestra la de ejemplo.
  const faltaPrincipal = estado === 'listo' && !!ref.current.partes.recurso && RE_IMAGEN_EJEMPLO.test(ref.current.partes.recurso.esqueleto || '') && !esUrlImagen(imgActual)
  const rutasVacias = estado === 'listo' ? [...(faltaPrincipal ? ['IMAGEN_EJEMPLO'] : []), ...[...imagenesVaciasDelContenido(ref.current.partes.recurso && ref.current.partes.recurso.contenido), ...imagenesVaciasDelContenido(ref.current.partes.actividad && ref.current.partes.actividad.contenido, 'actividad:')].map((x) => x.ruta)] : []
  const imgDlgValida = dlgImg !== null && (dlgImg.trim() === '' || esUrlImagen(dlgImg.trim()))
  imgUrlRef.current = esUrlImagen(imgActual) ? imgActual : ''
  // Encuadre: se arrastra la imagen dentro de un marco con la forma del cuadro real (object-fit: cover + object-position).
  const urlEnc = dlgImg !== null ? dlgImg.trim() : ''
  const verEnc = urlEnc !== '' && esUrlImagen(urlEnc)
  const razonEnc = cajaImg ? Math.max(0.25, Math.min(4, cajaImg.ancho / cajaImg.alto)) : 16 / 9
  const moverEnfoque = (x, y) => setDlgEnf({ x: Math.max(0, Math.min(100, Math.round(x))), y: Math.max(0, Math.min(100, Math.round(y))) })
  const sobraEnc = () => { // píxeles de imagen que quedan fuera del marco en cada eje
    const m = marcoEnc.current
    if (!m || !imgNat) return null
    const fw = m.clientWidth, fh = m.clientHeight
    if (!fw || !fh) return null
    const s = Math.max(fw / imgNat.w, fh / imgNat.h)
    return { ox: imgNat.w * s - fw, oy: imgNat.h * s - fh }
  }
  const empezarEnc = (e) => {
    if (e.button !== undefined && e.button !== 0) return
    e.preventDefault()
    e.currentTarget.focus({ preventScroll: true }) // preventDefault quita el foco: se da a mano para que luego funcionen las flechas
    try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* sin captura */ }
    arrEnc.current = { px: e.clientX, py: e.clientY, x0: dlgEnf.x, y0: dlgEnf.y, id: e.pointerId }
  }
  const moverEnc = (e) => {
    const a = arrEnc.current
    if (!a || a.id !== e.pointerId) return
    const s = sobraEnc()
    if (!s) return
    // arrastrar hacia la derecha/abajo muestra la parte izquierda/superior (el porcentaje baja), como mover una foto
    const x = s.ox > 1 ? a.x0 - ((e.clientX - a.px) / s.ox) * 100 : a.x0
    const y = s.oy > 1 ? a.y0 - ((e.clientY - a.py) / s.oy) * 100 : a.y0
    moverEnfoque(x, y)
  }
  const soltarEnc = (e) => { const a = arrEnc.current; if (a && a.id === e.pointerId) arrEnc.current = null }
  const teclaEnc = (e) => {
    const d = { ArrowLeft: [-5, 0], ArrowRight: [5, 0], ArrowUp: [0, -5], ArrowDown: [0, 5] }[e.key]
    if (!d) return
    e.preventDefault(); e.stopPropagation()
    const s = sobraEnc()
    moverEnfoque(dlgEnf.x + (s && s.ox <= 1 ? 0 : d[0]), dlgEnf.y + (s && s.oy <= 1 ? 0 : d[1]))
  }
  const guardarImagen = async (valor) => {
    const v = (valor || '').trim()
    if (dlgImgRuta) { // imagen de un campo del contenido: se guarda con el botón Guardar normal, como una edición de texto
      if (lecturaRef.current || !ref.current.partes[ref.current.parte]) { setDlgImg(null); return }
      if (!ponerRuta(ref.current.partes[ref.current.parte].contenido, dlgImgRuta, v)) { setMsg({ tipo: 'bad', texto: 'No se pudo cambiar la imagen en ese campo.' }); return }
      const principal = dlgImgRuta === 'imagen_url', parteP = ref.current.parte === 'actividad' ? 'actividad' : 'recurso', idP = actual.id
      ref.current.sucias.add(ref.current.parte); tocar(ref.current.parte)
      setSucio(true); setDlgImg(null); setDlgImgRuta('')
      setMsg({ tipo: 'ok', texto: 'Imagen cambiada. Pulsa Guardar para conservarla.' })
      pintar(ref.current.activo)
      // «imagen_url» de primer nivel es la imagen principal: la imagen del recurso (la que se manda al publicar) se iguala para que no quede otra distinta.
      if (principal) {
        api('PUT', '/proyectos/' + encodeURIComponent(proyecto) + '/pipeline/recursos/imagen', { recursoId: idP, imagenUrl: v, parte: parteP })
          .then(() => { if (parteP === 'actividad') { if (ref.current.partes.actividad) ref.current.partes.actividad.imagenUrl = v } else setImgGuardada((g) => ({ ...g, [idP]: v })) })
          .catch((e) => setMsg({ tipo: 'bad', texto: 'La imagen se cambió en el contenido, pero no se pudo igualar la imagen del recurso: ' + ((e && e.message) || 'error') + '. Pulsa Guardar y vuelve a elegirla.' }))
      }
      return
    }
    const parte = ref.current.parte === 'actividad' ? 'actividad' : 'recurso', id = actual.id // se toman antes del await: la persona puede cambiar de parte o de recurso mientras se guarda
    setOcupado('imagen'); setMsg(null)
    try {
      await api('PUT', '/proyectos/' + encodeURIComponent(proyecto) + '/pipeline/recursos/imagen', { recursoId: id, imagenUrl: v, parte })
      if (parte === 'actividad') { if (ref.current.partes.actividad) { ref.current.partes.actividad.imagenUrl = v; if (ref.current.parte === 'actividad') pintar(ref.current.activo) } } else setImgGuardada((g) => ({ ...g, [id]: v })); setDlgImg(null); setMsg({ tipo: 'ok', texto: v ? 'Imagen guardada. Se usará al publicar.' : 'Imagen quitada.' })
    } catch (e) { setMsg({ tipo: 'bad', texto: e.message || 'No se pudo guardar la imagen.' }) }
    finally { setOcupado('') }
  }
  // Al guardar otro enlace, la vista previa se vuelve a armar con la imagen nueva (el texto editado sin guardar se conserva en memoria).
  useEffect(() => { if (estado === 'listo' && pintadaImg.current !== imgUrlRef.current) pintar(ref.current.activo) }, [imgActual, estado, pintar])
  useEffect(() => { setDlgImg(null) }, [recurso.id])
  // Al abrir el diálogo (o cambiar de imagen con el selector), el campo de descripción se llena con la guardada en el contenido.
  const dlgAbierto = dlgImg !== null
  useEffect(() => {
    if (!dlgAbierto) return
    const p = ref.current.partes[ref.current.parte]
    const u = p ? ubicarDescripcion(p.contenido, dlgImgRuta) : null
    setDlgDesc(u ? u.texto : '')
  }, [dlgAbierto, dlgImgRuta]) // eslint-disable-line react-hooks/exhaustive-deps
  // Generar una imagen nueva desde el diálogo: guarda la descripción en el contenido, deja vacía la URL si era foto del banco (el servicio no regenera esas) y regenera solo esa imagen.
  const parteDlg = ref.current.parte === 'actividad' ? 'actividad' : 'recurso'
  const ubicDlg = dlgAbierto && estado === 'listo' && ref.current.partes[ref.current.parte] && (parteDlg === 'recurso' || dlgImgRuta) ? ubicarDescripcion(ref.current.partes[ref.current.parte].contenido, dlgImgRuta) : null
  const puedeGenerarImg = !soloLectura && puedePublicar && puedeGenerar && !!onRegenerar && estado === 'listo' && (['POR_REVISAR', 'GENERADO', 'ERROR'].includes(actual.estado) || actual.sinRespuesta)
  const bloqueadoImg = !!ocupado || publicandoAhora || !!actual.enColaRegenerar || !!(actual.correccion && actual.correccion.estado === 'abierta')
  const generarImagenNueva = async () => {
    const desc = dlgDesc.trim()
    const p = ref.current.partes[ref.current.parte]
    if (!desc) { setMsg({ tipo: 'warn', texto: 'Escribe la descripción con la que se generará la imagen.' }); return }
    if (!p || !ubicDlg || lecturaRef.current) return
    const principal = parteDlg === 'recurso' && (dlgImgRuta === '' || (dlgImgRuta === 'imagen_url' && esUrlImagen(imgActual)))
    const rutaGen = principal ? 'IMAGEN_EJEMPLO' : (parteDlg === 'actividad' ? 'actividad:' : '') + dlgImgRuta
    const guardada = dlgImgRuta ? leerRuta(p.contenido, dlgImgRuta) : imgActual
    const eraBanco = typeof guardada === 'string' && esFotoBanco(guardada)
    if (!(await confirmar({ titulo: '¿Generar una imagen nueva?', texto: (eraBanco ? 'La foto del banco se reemplazará por una imagen generada con IA. ' : 'La imagen actual se reemplazará por una generada con IA. ') + 'Se guardan los cambios pendientes del recurso y solo se regenera esta imagen; el recurso volverá a «Por revisar».', tono: 'aviso', textoConfirmar: 'Generar imagen' }))) return
    // Descripción en su campo del contenido (objeto → .descripcion; si no existe, se crea como texto en la hermana «imagen»)
    const { padre, campo, objeto } = ubicDlg
    if (objeto) padre[campo] = { ...padre[campo], descripcion: desc }; else padre[campo] = desc
    // Foto del banco: URL vacía antes de pedir la generación
    if (eraBanco) {
      if (dlgImgRuta) ponerRuta(p.contenido, dlgImgRuta, '')
      if (principal) {
        try { await api('PUT', '/proyectos/' + encodeURIComponent(proyecto) + '/pipeline/recursos/imagen', { recursoId: actual.id, imagenUrl: '', parte: 'recurso' }); setImgGuardada((g) => ({ ...g, [actual.id]: '' })) }
        catch (e) { setMsg({ tipo: 'bad', texto: 'No se pudo dejar vacía la foto del banco: ' + ((e && e.message) || 'error') }); return }
      }
    }
    ref.current.sucias.add(ref.current.parte); tocar(ref.current.parte); setSucio(true)
    setDlgImg(null); setDlgImgRuta(''); setDlgImgOpciones([])
    if (!(await guardar())) return
    setOcupado('regenerar'); setMsg(null)
    try { const hecho = await onRegenerar(actual, { partes: ['imagenes'], imagenes: [rutaGen] }); if (hecho) setMsg({ tipo: 'ok', texto: 'Generando la imagen nueva… el recurso aparecerá como «Por revisar».' }) }
    catch (e) { setMsg({ tipo: 'bad', texto: e.message || 'No se pudo generar la imagen nueva.' }) }
    finally { setOcupado('') }
  }
  useEffect(() => { setImgGuardada({}) }, [actual.imagenUrl, actual.actualizadoEn, recarga]) // la lista ya trae lo vigente (una versión nueva o una imagen distinta): lo guardado en esta sesión deja de valer
  const elegirRecurso = async (r, p = 'recurso') => {
    if (r.id === recurso.id) { if (estado === 'listo' && ref.current.partes[p]) cambiarParte(p); return } // mismo recurso: solo cambia de parte (Recurso / Actividad)
    if (!onElegir) return
    if (sucio && !(await confirmar({ titulo: '¿Pasar a otro recurso?', texto: 'Hay cambios sin guardar en este recurso. Si pasa a otro se perderán.', tono: 'aviso', textoConfirmar: 'Pasar sin guardar' }))) return
    onElegir(r, p)
    if (typeof window !== 'undefined' && window.innerWidth <= 860) setNavAbierta(false)
  }
  // Página completa: el resto de la pantalla no se desplaza detrás
  useEffect(() => { const o = document.body.style.overflow; document.body.style.overflow = 'hidden'; return () => { document.body.style.overflow = o } }, [])

  // Se pinta en <body>: así ocupa toda la ventana aunque la pantalla de abajo tenga transformaciones o se haya desplazado
  return createPortal(
    <div className="er-fondo" ref={raiz} role="dialog" aria-modal="true" aria-label={'Editar ' + (recurso.codigo || recurso.id)}>
      {dialogo}
      {varAbierto && <CambiarVariante proyecto={proyecto} recurso={actual} api={api} confirmar={confirmar} onCerrar={() => setVarAbierto(false)} onHecho={varHecho} />}
      <div className="er-caja">
        <header className="er-cab">
          <button type="button" className="er-volver" onClick={cerrar} aria-label="Volver a Matrices y H5P"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M19 12H5M11 6l-6 6 6 6" /></svg>Volver</button>
          {recursos.length > 0 && <button type="button" className={'er-navbtn' + (navAbierta ? ' on' : '')} aria-expanded={navAbierta} onClick={() => setNavAbierta(!navAbierta)}><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h10" /></svg>Recursos</button>}
          <div className="er-tt"><b>{recurso.codigo || recurso.id}</b><span>{recurso.titulo || 'Sin título'}</span><div className="er-tt-chips">{vozChip && <small className="er-cons" style={{ color: vozEstado.resumen.error ? '#a32020' : vozEstado.resumen.cambio ? '#8a5a00' : '#15703b' }} title={vozAyuda}>{vozChip}</small>}{estado === 'listo' && imgEstado && (() => {
            const ok = imgEstado.some((x) => x.ok), mal = imgEstado.filter((x) => x.error)
            if (!imgEstado.length) return <small className="er-cons" style={{ color: '#6b7280' }} title="Esta plantilla no muestra imagen">Sin imagen</small>
            const ej = imgEstado.find((x) => x.esEjemplo), src = (ej || imgEstado[0]).src
            if (ok) return ej && imgHayNueva
              ? <small className="er-cons" style={{ color: '#b45309' }} title={'Cargó, pero es la IMAGEN DE EJEMPLO (no se reemplazó): ' + src}>Imagen de ejemplo</small>
              : <small className="er-cons" style={{ color: '#15803d' }} title={'Cargó · ' + (ej ? 'es la imagen de ejemplo' : 'es la imagen del recurso/actividad') + ': ' + src}>{ej ? 'Imagen de ejemplo' : 'Imagen OK'}</small>
            if (mal.length) { const u = mal[0].src; return <small className="er-cons" style={{ color: '#b45309' }} title={'No cargó: haga clic en la imagen para revisar el enlace (' + u + ')'}>Imagen no cargó</small> }
            return null
          })()}{actual.consumo && /* el servidor solo envía el consumo a administradores */ <small className="er-cons" title="Consumo de la generación de este recurso">{miles(tokensDe(actual.consumo))} tokens · {imagenesDe(actual.consumo)} img · {usd(costoDe(actual.consumo))}{actual.consumo.costo_parcial ? ' (parcial)' : ''}</small>}</div></div>
          {estado === 'listo' && (
            <div className="er-cab-acc">
              {!soloLectura && sucio && <button type="button" className="er-b pri" onClick={guardar} disabled={!!ocupado || bloqueado} title={bloqueado ? 'No se puede guardar mientras el recurso se regenera, espera en la cola o se publica' : undefined}>{ocupado === 'guardar' ? <><i className="er-gira" aria-hidden="true" />Guardando…</> : 'Guardar cambios'}</button>}
              {puedePublicar && onAprobar && !actual.correccion && ['POR_REVISAR', 'GENERADO', 'ERROR'].includes(actual.estado) && <button type="button" className="er-b ok" onClick={aprobarYPublicar} disabled={!!ocupado || publicandoAhora} title="Aprobar este contenido: n8n arma el H5P y lo sube a Drive">{ocupado === 'aprobar' ? 'Enviando…' : publicandoAhora ? 'Publicando…' : actual.estado === 'GENERADO' ? 'Aprobar y volver a publicar' : 'Aprobar y publicar'}</button>}
              <MenuAcciones items={[
                puedePublicar && puedeGenerar && onRegenerar && (['POR_REVISAR', 'GENERADO', 'ERROR'].includes(actual.estado) || actual.sinRespuesta) && { k: 'reg', texto: ocupado === 'regenerar' ? 'Regenerando…' : actual.enColaRegenerar ? 'En cola para regenerar' : 'Regenerar', icono: 'M20 11a8 8 0 10-2.3 5.7M20 4v7h-7', onClick: regenerarEste, deshab: !!ocupado || publicandoAhora || !!actual.enColaRegenerar || (actual.correccion && actual.correccion.estado === 'abierta'), titulo: 'Crear de nuevo con la misma plantilla' },
                puedePublicar && puedeGenerar && onRegenerar && faltantes.length > 0 && (['POR_REVISAR', 'GENERADO', 'ERROR'].includes(actual.estado) || actual.sinRespuesta) && { k: 'falta', texto: textoFalta, icono: 'M12 5v14M5 12h14', onClick: generarFalta, deshab: !!ocupado || publicandoAhora || !!actual.enColaRegenerar || (actual.correccion && actual.correccion.estado === 'abierta'), titulo: 'Genera solo lo que le falta a este recurso, sin abrir el popup' },
                puedePublicar && puedeGenerar && onRegenerar && rutasVacias.length > 0 && (['POR_REVISAR', 'GENERADO', 'ERROR'].includes(actual.estado) || actual.sinRespuesta) && { k: 'imgfalta', texto: 'Generar imágenes que faltan (' + rutasVacias.length + ')', icono: 'M4 5h16v14H4zM8 11l3 3 2-2 4 4', onClick: generarImagenesFaltan, deshab: !!ocupado || publicandoAhora || !!actual.enColaRegenerar || (actual.correccion && actual.correccion.estado === 'abierta'), titulo: 'Genera solo las imágenes vacías (elementos nuevos), sin tocar las existentes' },
                puedePublicar && puedeGenerar && onActualizar && !soloLectura && /-(PRES|T\d+-R\d+)$/.test(actual.codigo || '') && (['POR_REVISAR', 'GENERADO', 'ERROR'].includes(actual.estado) || actual.sinRespuesta) && { k: 'var', texto: 'Cambiar variante', icono: 'M4 7h12M4 12h8M4 17h12M19 5v14', onClick: () => setVarAbierto(true), deshab: !!ocupado || publicandoAhora || !!actual.enColaRegenerar || (actual.correccion && actual.correccion.estado === 'abierta'), titulo: 'Elegir otra variante de plantilla de la misma categoría y regenerar el recurso completo con ella' },
                puedePedirCorr && !actual.alertaActividad && { k: 'corr', texto: 'Pedir corrección al docente', icono: 'M21 15a2 2 0 01-2 2H7l-4 4V5a2 2 0 012-2h14a2 2 0 012 2z', onClick: pedirCorr, deshab: !!ocupado, titulo: 'El problema depende del guion: se lo envía al docente y este recurso queda bloqueado hasta que lo resuelva' },
                plantillaVista && { k: 'plant', texto: parte === 'actividad' ? 'Abrir la plantilla de la actividad' : parte === 'bibliografia' ? 'Abrir la plantilla de la bibliografía' : 'Abrir la plantilla usada', icono: 'M14 3h7v7M21 3l-9 9M10 5H5a2 2 0 00-2 2v12a2 2 0 002 2h12a2 2 0 002-2v-5', onClick: () => {
                  // La plantilla de la pestaña abierta (recurso, actividad o bibliografía). Categoría: en el recurso «g-08» del nombre; en actividad y bibliografía, el nombre sin la versión («act-g-01-v02» → «ACT-G-01»).
                  const v = String(plantillaVista).toLowerCase(); const m = parte === 'recurso' ? v.match(/^([a-z]-\d+)/i) : v.match(/^(.+?)-v\d+$/i)
                  window.open(veGestion ? location.origin + location.pathname + location.search + '#/plantillas?' + (m ? 'categoria=' + encodeURIComponent(m[1].toUpperCase()) + '&' : '') + 'variante=' + encodeURIComponent(v) : RUTA_API.replace(/[/]api$/, '') + '/plantillas-html/ver/' + encodeURIComponent(plantillaVista), '_blank', 'noopener')
                }, titulo: 'Abre en otra pestaña la variante con la que se generó ' + (parte === 'actividad' ? 'esta actividad' : parte === 'bibliografia' ? 'esta bibliografía' : 'este recurso') },
                puedePublicar && onAprobar && !soloLectura && actual.tieneActividad && !actual.entregable && { k: 'div', texto: ocupado === 'dividir' ? 'Dividiendo…' : 'Dividir actividad', icono: 'M4 6h16M4 12h7M13 12h7M4 18h16', onClick: dividirActividad, deshab: !!ocupado || publicandoAhora, titulo: 'Separa la actividad del recurso en un HTML aparte (no publica nada hasta que apruebes y publiques).' },
                puedePublicar && onAprobar && !soloLectura && actual.tieneActividad && actual.entregable && { k: 'uni', texto: ocupado === 'unir' ? 'Uniendo…' : 'Unir actividad', icono: 'M4 6h16M4 12h16M4 18h16', onClick: unirActividad, deshab: !!ocupado || publicandoAhora, titulo: 'Vuelve a juntar la actividad con el recurso (no publica nada hasta que apruebes y publiques).' },
                ...(puedeGenerar && !soloLectura && vozEstado && vozEstado.partes ? (() => {
                  const conIndic = ['actividad', 'recurso'].filter((pt) => vozEstado.partes[pt] && vozEstado.partes[pt].indicacion)
                  return conIndic.map((pt) => ({ k: 'vozrev-' + pt, texto: ocupado === 'voz' ? 'Revisando la plantilla… (puede tardar hasta un minuto)' : 'Revisar si tiene voz' + (conIndic.length > 1 ? (pt === 'recurso' ? ' (recurso)' : ' (actividad)') : ''), icono: 'M11 5L6 9H3v6h3l5 4zM15.5 8.5a5 5 0 010 7', onClick: () => revisarVoz(pt), deshab: !!ocupado || publicandoAhora, titulo: 'El servicio abre la plantilla (' + vozEstado.partes[pt].plantilla + ') en Chrome y comprueba si tiene un botón que lea la indicación. No gasta créditos de ElevenLabs.' }))
                })() : []),
                { k: 'h5p', texto: ocupado === 'h5p' ? (esPres ? 'Armando el HTML…' : 'Armando el H5P…') : esPres ? 'Descargar .html' : 'Descargar .h5p', icono: 'M12 4v11M7 11l5 5 5-5M4 20h16', onClick: () => descargar(), deshab: !!ocupado },
                esPres && { k: 'moodle', texto: 'Descargar para Moodle (.html)', icono: 'M12 4v11M7 11l5 5 5-5M4 20h16', onClick: () => descargar('', true), deshab: !!ocupado, titulo: 'La presentación como fragmento HTML para pegar en el editor de Moodle (vista de código)' },
                actual.entregable && { k: 'ent', texto: 'Descargar entregable (.html)', icono: 'M12 4v11M7 11l5 5 5-5M4 20h16', onClick: () => descargar('entregable'), deshab: !!ocupado, titulo: 'Descarga solo la actividad como un .html aparte' }
              ].filter(Boolean)} />
            </div>
          )}
        </header>

        <div className={'er-cols' + (navAbierta ? ' nav' : '')}>
        {recursos.length > 0 && navAbierta && <ListaRecursos recursos={recursos} actualId={recurso.id} parteActual={parte} puedePublicar={puedePublicar} sucio={sucio} onElegir={elegirRecurso} onAprobar={onAprobar} onRegenerarVarios={!soloLectura && puedePublicar && puedeGenerar && onRegenerarVarios ? regenerarVarios : undefined} onQuitarCola={!soloLectura && puedePublicar && puedeGenerar && onQuitarCola ? quitarCola : undefined} antesDeLanzar={antesDeLanzar} revisandoVoz={ocupado === 'voz' ? actual.id : null} />}
        <div className="er-main">
        <div className="er-toasts">
          {msg && (
            <div className={'er-toast ' + msg.tipo} role={msg.tipo === 'bad' ? 'alert' : 'status'}>
              <i className="er-toast-ic" aria-hidden="true">{msg.tipo === 'ok'
                ? <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
                : <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M12 7v6M12 17h.01" /></svg>}</i>
              <p className="er-toast-tx">{msg.texto}</p>
              <button type="button" className="er-toast-x" aria-label="Cerrar aviso" onClick={() => setMsg(null)}>×</button>
            </div>
          )}
          {ocupado === 'voz' && <div className="er-toast info" role="status"><i className="er-toast-ic" aria-hidden="true"><span className="er-gira" /></i><p className="er-toast-tx">Revisando si la plantilla tiene un botón para escuchar la indicación: se abre en el servidor y se prueban sus botones. Puede tardar hasta un minuto.</p></div>}
          {publicandoAhora && <div className="er-toast info" role="status"><i className="er-toast-ic" aria-hidden="true"><span className="er-gira" /></i><p className="er-toast-tx">Publicando en Drive. Este aviso se quita solo cuando n8n termina; puede seguir revisando otros recursos mientras tanto.</p></div>}
          {bloqueado && estado === 'listo' && <div className="er-toast info" role="status"><i className="er-toast-ic" aria-hidden="true"><span className="er-gira" /></i><p className="er-toast-tx">{publicandoAhora ? 'Se está publicando' : actual.enColaRegenerar ? 'En cola para regenerar' : 'Generando'}: la edición está desactivada hasta que termine.</p>{!publicandoAhora && !!actual.enColaRegenerar && !soloLectura && puedeGenerar && onQuitarCola && <button type="button" className="er-toast-b" disabled={!!ocupado} onClick={() => quitarCola([actual.codigo])}>Quitar de la cola</button>}</div>}
          {hayNueva && (
            <div className="er-toast warn" role="status">
              <i className="er-toast-ic" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M12 7v6M12 17h.01" /></svg></i>
              <div className="er-toast-tx"><b>Hay una versión nueva de este recurso.</b>{sucio && <span> Se perderán los cambios sin guardar; si guarda, pisará la versión nueva.</span>}
                <div className="er-toast-acc"><button type="button" className="er-b" onClick={cargarNueva}>Cargar la versión nueva</button></div></div>
            </div>
          )}
          {ocupado === 'h5p' && <div className="er-toast info" role="status"><i className="er-toast-ic" aria-hidden="true"><span className="er-gira" /></i><p className="er-toast-tx">Armando el H5P con los cambios. Suele tardar unos 3 segundos; en algunos casos hasta 90. No cierre esta ventana.</p></div>}
        </div>

        {propietario && !soloLectura && <PanelCorreccion proyecto={proyecto} propietario={propietario} recurso={actual} onCambio={onActualizar} senal={senalCorr} />}
        {actual.alertaActividad && (() => {
          const ver = alertaVer === actual.id
          return (
            <div className={'er-alerta-act' + (ver ? ' ver' : '')} role="alert">
              <div className="er-alerta-fila">
                <svg className="er-alerta-ic" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3l10 18H2zM12 10v5M12 18v.01" /></svg>
                <b>Alerta de actividad</b>
                <span className="er-alerta-res" title={ver ? undefined : actual.alertaActividad}>{actual.alertaActividad}</span>
                <button type="button" className="er-alerta-mas" aria-expanded={ver} onClick={() => setAlertaVer(ver ? null : actual.id)}>{ver ? 'ver menos' : 'ver más'}</button>
                {puedePedirCorr && <button type="button" className="er-alerta-btn" onClick={pedirCorr} title="El problema depende del guion: se lo envía al docente y este recurso queda bloqueado hasta que lo resuelva">Pedir corrección al docente</button>}
              </div>
              {ver && <small className="er-alerta-pie">Corrija el guion o la tabla de tipos de actividad y use «Regenerar» en este recurso</small>}
            </div>
          )
        })()}

        {estado === 'listo' && partesDisp.length > 1 && (
          <div className="er-partes" role="tablist" aria-label="Partes del recurso">
            {partesDisp.map((k) => <button key={k} type="button" role="tab" aria-selected={parte === k} className={parte === k ? 'on' : ''} onClick={() => cambiarParte(k)}>{{ recurso: 'Recurso', actividad: 'Actividad', bibliografia: 'Bibliografía' }[k]}</button>)}
          </div>
        )}

        {estado === 'listo' && (
          <div className="er-barra">
              <div className="er-modos" role="tablist" aria-label="Distribución">
                {[['dividida', 'Dividida', 'M3 5h18v14H3zM12 5v14'], ['flotante', 'Panel flotante', 'M3 5h18v14H3zM11 11h8v6h-8z'], ['recurso', 'Solo recurso', 'M4 5h16v14H4zM4 9h16']].map(([k, t, d]) => (
                  <button key={k} type="button" role="tab" aria-selected={modo === k} className={modo === k ? 'on' : ''} onClick={() => setModo(k)}>
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>{t}
                  </button>
                ))}
              </div>
              {modo === 'dividida' && (
                <div className="er-opc">
                  <div className="er-pesos" role="group" aria-label="Proporción">
                    {pesos.map(([t, v]) => <button key={t} type="button" className={Math.abs(frac - v) < 0.02 ? 'on' : ''} onClick={() => setFrac(v)}>{t}</button>)}
                  </div>
                  <button type="button" className="er-op" onClick={() => setOrient(orient === 'h' ? 'v' : 'h')} title="Cambiar entre lado a lado y arriba/abajo">{orient === 'h' ? 'Arriba / abajo' : 'Lado a lado'}</button>
                  <button type="button" className="er-op" onClick={() => setInvertido(!invertido)} title="Intercambiar de lado">Intercambiar</button>
                </div>
              )}
              {modo === 'flotante' && <span className="er-ayuda">Arrastre el panel del guion desde su título; cambie su tamaño desde la esquina.</span>}
              {modo === 'recurso' && <span className="er-ayuda">Haga clic en cualquier texto del recurso para editarlo.</span>}
              {!soloLectura && <label className={'er-modo er-modo-barra' + (activo ? ' on' : '')} title="Con esto activo, un clic en cualquier texto del recurso lo abre para editarlo">
                <input type="checkbox" checked={activo} onChange={(e) => cambiarModo(e.target.checked)} />
                <i className="er-sw" aria-hidden="true" />
                Editar con clic
              </label>}
            </div>
        )}

            <div ref={cuerpo} className={'er-cuerpo er-m-' + modo + ' er-o-' + orient + (invertido ? ' er-inv' : '')} style={{ '--f': frac }}>
              <div className="er-vista">
                {estado === 'listo' && marcada && <iframe key={marcada.parte} ref={marcoMapa} title="Mapa de textos" aria-hidden="true" tabIndex={-1} sandbox="allow-scripts" srcDoc={marcada.html} style={{ position: 'absolute', left: -10000, top: 0, width: 1024, height: 768, border: 0, visibility: 'hidden', pointerEvents: 'none' }} />}
                {estado === 'listo' && <iframe ref={marco} className="er-marco" title="Vista del recurso" sandbox="allow-scripts" srcDoc={pagina} />}
                {estado === 'listo' && !(ladoVista === 'textos' && modo !== 'recurso') && <PanelTextos n={campos.length} abierto={textosAbierto} onAbrir={() => abrirTextos(true)} onCerrar={() => abrirTextos(false)} campos={campos} soloLectura={soloLectura || bloqueado} onGuardar={editarCampo} onVer={resaltarCampo} listas={listasContenido} onAgregar={agregarEnLista} onQuitar={quitarDeLista} onMover={moverEnLista} aviso={msg && msg.tipo === 'warn' ? msg.texto : null} estado={estadoTextos} />}
                {estado === 'sinContenido' && <div className="er-estado">{actual.esperando || actual.estado === 'EN_PROCESO' || actual.publicando ? <CargaRecurso tam="grande" /> : <i className="er-estado-ic info" aria-hidden="true">{actual.estado === 'PENDIENTE' ? '…' : 'i'}</i>}<b>{actual.esperando ? 'Los recursos se están generando' : actual.publicando ? 'Este recurso se está publicando' : actual.estado === 'EN_PROCESO' ? 'Este recurso se está generando' : actual.estado === 'PENDIENTE' ? 'Este recurso todavía no se genera' : actual.estado === 'ERROR' ? 'La generación de este recurso falló' : 'Este recurso no se puede editar aquí'}</b><span>{actual.esperando ? 'Se irán habilitando en la lista a medida que se generen; el primero se abrirá solo.' : actual.publicando ? 'n8n está armando el H5P y subiéndolo a Drive. Cuando termine, el recurso aparecerá como «Generado».' : actual.estado === 'EN_PROCESO' || actual.estado === 'PENDIENTE' ? 'Cuando n8n termine, aparecerá en la lista como «Por revisar» y podrá abrirlo para corregir sus textos.' : actual.estado === 'ERROR' ? (actual.observaciones ? actual.observaciones + ' ' : '') + 'No hay contenido que mostrar. Si el error se repite con esta variante, use «Cambiar variante» para generarlo con otra.' : 'Se generó antes de que Praxia guardara su contenido, así que sus textos no se pueden corregir desde esta pantalla.'}</span>{actual.estado === 'ERROR' && !actual.esperando && !actual.publicando && puedePublicar && puedeGenerar && !soloLectura && (onActualizar || onRegenerar) && (() => {
                  // Recurso con error y sin contenido: la barra de acciones no se muestra (depende del contenido), así que las dos salidas van aquí.
                  const deshab = !!ocupado || !!actual.enColaRegenerar || (actual.correccion && actual.correccion.estado === 'abierta')
                  return <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap', marginTop: 14 }}>
                    {onActualizar && /-(PRES|T\d+-R\d+)$/.test(actual.codigo || '') && <button type="button" className="er-b pri" onClick={() => setVarAbierto(true)} disabled={deshab}>Cambiar variante</button>}
                    {onRegenerar && <button type="button" className="er-b" onClick={regenerarEste} disabled={deshab}>{ocupado === 'regenerar' ? 'Regenerando…' : actual.enColaRegenerar ? 'En cola para regenerar' : 'Regenerar con la misma variante'}</button>}
                  </div>
                })()}</div>}
                {estado === 'cargando' && <div className="er-estado"><CargaRecurso tam="grande" etiqueta="Abriendo el recurso" /><b>Abriendo el recurso…</b><span>Se está preparando la plantilla con su contenido.</span></div>}
                {estado === 'error' && <div className="er-estado mal" role="alert"><i className="er-estado-ic" aria-hidden="true">!</i><b>No se pudo abrir el editor</b><span>{error}</span></div>}
              </div>
              <div className={'er-asa' + (arrastre && arrastre.tipo === 'divisor' ? ' act' : '')} role="separator" aria-label="Repartir el espacio entre la vista y el guion" onPointerDown={(e) => empezar('divisor', e)} {...ptr}><i /></div>
              <aside className={'er-lado' + (flota.min && modo === 'flotante' ? ' min' : '')} style={estiloLado} aria-label="Guion del recurso">
                <div className="er-lado-cab" onPointerDown={modo === 'flotante' ? (e) => { if (!e.target.closest('button') && !e.target.closest('a')) empezar('mover', e) } : undefined} {...(modo === 'flotante' ? ptr : {})}>
                  <div className="er-lado-tt">
                    <b>Guion del recurso</b>
                    <span>{urlGuion ? 'Para leerlo y compararlo con el recurso' : 'Sin guion para mostrar'}</span>
                  </div>
                  <div className="er-lado-sel" role="tablist" aria-label="Contenido del panel">
                    <button type="button" role="tab" aria-selected={ladoVista === 'guion'} className={ladoVista === 'guion' ? 'on' : ''} onClick={() => cambiarLado('guion')}>Guion</button>
                    <button type="button" role="tab" aria-selected={ladoVista === 'textos'} className={ladoVista === 'textos' ? 'on' : ''} onClick={() => cambiarLado('textos')}>Textos</button>
                  </div>
                  {urlGuion && ladoVista === 'guion' && <div className="er-guion-modo" role="group" aria-label="Modo del guion">
                    <button type="button" className={guionEdita ? '' : 'on'} aria-pressed={!guionEdita} onClick={() => cambiarModoGuion(false)}>Solo lectura</button>
                    <button type="button" className={guionEdita ? 'on' : ''} aria-pressed={guionEdita} onClick={() => cambiarModoGuion(true)}>Editar</button>
                  </div>}
                  {ladoVista === 'guion' && actual.enlaceGuion && <a className="er-link" href={actual.enlaceGuion} target="_blank" rel="noopener noreferrer">Abrir en otra pestaña ↗</a>}
                  {modo === 'flotante' && <button type="button" className="er-mini" aria-label={flota.min ? 'Expandir el panel' : 'Minimizar el panel'} onClick={() => setFlota((f) => ({ ...f, min: !f.min }))}><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true"><path d={flota.min ? 'M5 12h14M12 5v14' : 'M5 12h14'} /></svg></button>}
                </div>
                {ladoVista === 'guion' && urlGuion && guionEdita && <p className="er-guion-nota">Edita el documento original. Necesita sesión de Google con permiso de edición.</p>}
                {ladoVista === 'textos' && <div className="er-lado-cuerpo er-lado-textos">{estado === 'listo' ? <CuerpoTextos campos={campos} soloLectura={soloLectura || bloqueado} onGuardar={editarCampo} onVer={resaltarCampo} listas={listasContenido} onAgregar={agregarEnLista} onQuitar={quitarDeLista} onMover={moverEnLista} aviso={msg && msg.tipo === 'warn' ? msg.texto : null} estado={estadoTextos} /> : <p className="er-vacio">Los textos estarán disponibles cuando se abra el recurso.</p>}</div>}
                {ladoVista === 'guion' && <div className="er-lado-cuerpo guion">
                  {urlGuion
                    ? <iframe key={guionEdita ? 'e' : 'l'} className="er-guion-marco" title="Guion del recurso" src={urlGuion} sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox" />
                    : <p className="er-vacio">{actual.enlaceGuion ? 'El guion de este recurso no es un documento de Google que se pueda mostrar aquí. Ábralo con el enlace de arriba.' : 'Este recurso no tiene enlace al guion todavía.'}</p>}
                </div>}
                {modo === 'flotante' && !flota.min && <span className="er-redim" aria-hidden="true" onPointerDown={(e) => empezar('redim', e)} {...ptr}><svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M11 1L1 11M11 6L6 11" /></svg></span>}
              </aside>
              {arrastre && <div className={'er-capa ' + arrastre.tipo} onPointerMove={mover} onPointerUp={soltar} onPointerCancel={soltar} />}
            </div>

        {estado === 'listo' && (
            <footer className={'er-estadobar' + (sucio ? ' sucio' : '')}>
              <span className="er-punto" aria-hidden="true" />
              <b>{sucio ? 'Cambios sin guardar' : msg && msg.tipo === 'ok' ? 'Guardado' : 'Sin cambios pendientes'}</b>
              <span className="er-sp" />
              <span className="er-ayuda">Clic en un texto para editarlo · Enter confirma · Esc cierra si no hay cambios</span>
            </footer>
        )}
        </div>
        </div>
      </div>
      {dlgImg !== null && (
        <div className="er-dlg-fondo" onMouseDown={(e) => { if (e.target === e.currentTarget && !ocupado) setDlgImg(null) }}>
          <form className="er-dlg" role="dialog" aria-modal="true" aria-label={dlgImgRuta ? 'Imagen · ' + rutaLegible(dlgImgRuta) : 'Enlace de la imagen'} onSubmit={(e) => { e.preventDefault(); if (imgDlgValida && !ocupado) guardarImagen(ponerEnfoque(dlgImg.trim(), dlgEnf.x, dlgEnf.y)) }} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setDlgImg(null); setDlgImgRuta('') } }}>
            <div className="er-dlg-cab">
              <b>{dlgImgRuta ? 'Imagen · ' + rutaLegible(dlgImgRuta) : 'Imagen principal del recurso'}</b>
              {esFotoBanco(dlgImg) ? <span className="er-banco-et">Banco de fotos</span> : verEnc ? <span className="er-banco-et ia">Generada con IA</span> : <span className="er-banco-et sin">Sin imagen</span>}
            </div>
            <div className="er-dlg-cuerpo">
            {dlgImgOpciones.length > 1 && (
              <label className="er-img-campo">
                <small>Esta plantilla tiene {dlgImgOpciones.length} imágenes sin llenar. ¿Cuál es la que pulsó?</small>
                <select value={dlgImgRuta} onChange={(e) => setDlgImgRuta(e.target.value)}>
                  {dlgImgOpciones.map((o) => <option key={o.ruta} value={o.ruta}>{rutaLegible(o.ruta) + (o.texto ? ' — ' + o.texto : '')}</option>)}
                </select>
              </label>
            )}
            {verEnc ? (
              <div className="er-enc">
                <span className="er-enc-tit">Encuadre</span>
                <div
                  ref={marcoEnc} className="er-enc-marco" style={{ aspectRatio: String(razonEnc), width: 'min(100%, ' + (34 * razonEnc).toFixed(2) + 'vh)' }}
                  tabIndex={0} role="slider" aria-label="Encuadre de la imagen" aria-valuemin={0} aria-valuemax={100} aria-valuenow={dlgEnf.y}
                  aria-valuetext={dlgEnf.x + ' % horizontal, ' + dlgEnf.y + ' % vertical'}
                  onPointerDown={empezarEnc} onPointerMove={moverEnc} onPointerUp={soltarEnc} onPointerCancel={soltarEnc} onKeyDown={teclaEnc}
                >
                  <img src={urlEnc} alt="" draggable={false} style={{ objectPosition: dlgEnf.x + '% ' + dlgEnf.y + '%' }} onLoad={(e) => setImgNat({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })} />
                </div>
                <div className="er-enc-pie">
                  <small className="er-cons">Arrastra la imagen para elegir qué parte se ve en el cuadro</small>
                  <button type="button" className="er-b" onClick={() => setDlgEnf({ x: 50, y: 50 })} disabled={dlgEnf.x === 50 && dlgEnf.y === 50}>Centrar</button>
                </div>
              </div>
            ) : <small className="er-cons">Esta imagen aún no tiene enlace: genere una nueva o use otra imagen.</small>}
            {puedeGenerarImg && (
              <section className="er-dlg-sec">
                <span className="er-enc-tit">Generar una imagen nueva</span>
                {ubicDlg ? (
                  <>
                    <label className="er-img-campo">
                      <small>Descripción para generar la imagen</small>
                      <textarea className="er-dlg-desc" rows={4} maxLength={1500} value={dlgDesc} onChange={(e) => setDlgDesc(e.target.value)} placeholder="Describa la escena que debe tener la imagen…" disabled={bloqueadoImg} />
                    </label>
                    {esFotoBanco(dlgImg) && <small className="er-cons">Al generar, se reemplaza la foto del banco por una imagen creada con IA.</small>}
                    <div className="er-dlg-acc">
                      <button type="button" className="er-b pri" onClick={generarImagenNueva} disabled={bloqueadoImg || !dlgDesc.trim() || !imgDlgValida}>Generar imagen nueva</button>
                    </div>
                  </>
                ) : <small className="er-cons">No se puede ubicar con seguridad la descripción de esta imagen en el contenido; no se puede generar una nueva desde aquí.</small>}
              </section>
            )}
            <section className="er-dlg-sec">
              <span className="er-enc-tit">Usar otra imagen</span>
              <input type="url" autoFocus={!puedeGenerarImg} value={dlgImg} maxLength={2000} placeholder="https://…" onChange={(e) => { setDlgImg(e.target.value); setDlgEnf({ x: 50, y: 50 }); setImgNat(null) }} aria-invalid={!imgDlgValida} />
              {!imgDlgValida && <small className="mal">Debe empezar con https:// y no llevar espacios ni comillas.</small>}
              <div className="er-dlg-acc">
                <button type="button" className="er-b" onClick={() => setBancoAbierto(true)} disabled={!!ocupado}>Elegir del banco</button>
                <button type="button" className="er-b" onClick={() => guardarImagen('')} disabled={!!ocupado || (!dlgImgRuta && !imgActual)}>Quitar imagen</button>
              </div>
            </section>
            </div>
            <div className="er-dlg-acc er-dlg-pie">
              <span className="er-sp" />
              <button type="button" className="er-b" onClick={() => setDlgImg(null)} disabled={!!ocupado}>Cancelar</button>
              <button type="submit" className="er-b pri" disabled={!!ocupado || !imgDlgValida}>{ocupado === 'imagen' ? 'Guardando…' : 'Guardar'}</button>
            </div>
          </form>
        </div>
      )}
      {verDoc && (
        <div className="er-dlg-fondo" onMouseDown={(e) => { if (e.target === e.currentTarget) setVerDoc(null) }} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setVerDoc(null) } }}>
          <div className="er-dlg er-doc" role="dialog" aria-modal="true" aria-label={'Documento: ' + (verDoc.titulo || 'PDF')}>
            <div className="er-dlg-cab">
              <b>{verDoc.titulo || 'Documento'}</b>
              <span className="er-sp" />
              <a className="er-b" href={verDoc.url} target="_blank" rel="noopener noreferrer">Abrir en otra pestaña</a>
              <button type="button" className="er-b" autoFocus onClick={() => setVerDoc(null)}>Cerrar</button>
            </div>
            <iframe className="er-doc-marco" title={'Documento: ' + (verDoc.titulo || 'PDF')} src={verDoc.url + '#view=FitH'} />
          </div>
        </div>
      )}
      {bancoAbierto && <SelectorBancoFotos onCancelar={() => setBancoAbierto(false)} onElegir={(url) => { setDlgImg(url); setDlgEnf({ x: 50, y: 50 }); setImgNat(null); setBancoAbierto(false) }} />}
    </div>,
    document.body
  )
}
