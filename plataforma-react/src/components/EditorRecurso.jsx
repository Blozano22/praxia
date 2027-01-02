import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import CargaRecurso from './CargaRecurso.jsx'
import { adjetivoDelCurso, mensajeDelCurso } from '../lib/agrupacion.js'
import { api as apiBase, conPropietario, RUTA_API } from '../lib/api.js'
import { vistaGuion } from '../lib/guion.js'
import { tokensDe, costoDe, imagenesDe, usd, miles, esUrlImagen } from '../lib/consumo.js'
import codigoEditor from '../lib/editor-campos.js?raw'
import codigoTextos from '../lib/textos-plantilla-pagina.js?raw'
import { CLAVE as TEXTOS_PLANTILLA, esDePlantilla, leerTexto, ponerTexto, sinTextos, textosDePlantilla } from '../lib/textos-plantilla.js'
import { avisoActividad, noRegenerado } from '../lib/avisos-h5p.js'
import { listasDe, agregarElemento, quitarElemento, moverElemento } from '../lib/listas-contenido.js'
import { imagenesDelContenido, imagenesVaciasDelContenido } from './RegenerarPartes.jsx'
import { conArticulo, nombres, partesPedidas, porPartes, yaEnviado } from '../lib/partes-auditoria.js'
import { avisar, listaTemas } from '../lib/notificaciones.js'
import { devueltos, etiquetaAuditoria, faltaPublicar, porPublicar, POR_QUE_FALTA } from '../lib/estado-diseno.js'
import PanelAuditoria, { DEVOLVER, PartesAud, estadoAud, porDevolver, porQueNoAbre, preguntaDevolver, siguientePorRevisar, sinMandar, sinPublicar } from './PanelAuditoria.jsx'
import PanelCorreccion from './PanelCorreccion.jsx'
import CambiarVariante from './CambiarVariante.jsx'
import ElegirPlantilla from './ElegirPlantilla.jsx'
import { RecursoSinPlantilla } from './SinPlantillas.jsx'
import { avisoElegida, botonElegir, pasaSinPlantillas, seEstrena, sinSuActividad } from '../lib/sin-plantillas.js'
import FormacionCurso from './FormacionCurso.jsx'
import SelectorBancoFotos from './SelectorBancoFotos.jsx'
import { ChipVideo, EtiquetaVideo, IconoVideo, LineaVideo, SinActividadVideo } from './ActividadVideo.jsx'
import { formatoDe } from '../lib/actividad-video.js'
import { esFotoBanco } from '../lib/fotosBanco.js'
import { rutaDeImagen, rutaLegible, mismaUrl } from '../lib/ruta-imagen.js'
import { llevaFoto, modoPlantilla, camposVacios, pidePrincipal, GUARDIA_ROTULO, camposQueFaltan, conCampos, contenidosDePrueba, conHueco, MARCA_DIBUJO, SONDA_DIBUJO } from '../lib/imagenes-h5p.js'
import { leerEnfoque, quitarEnfoque, ponerEnfoque, SCRIPT_ENFOQUE } from '../lib/enfoque-imagen.js'
import { antesDelCierre } from '../lib/cierre-pagina.js'
import { bajarArchivo, carpetaUnidad, nombreDescarga, rutaEnZip, unirPartes } from '../lib/descarga-unida.js'
import { crearZip } from '../lib/zip.js'
import { useConfirmar } from './Confirmar.jsx'
import { ponerHash } from '../lib/hashEstado.js'
import { textosCambiados, leerDistribucion, pasaFiltro, porRevisar, filtroVigente, coincide, temaDe, vecinos, esMasNueva, conImagenesDe } from '../lib/editor-estado.js'
import { useFocoDialogo, FOCO } from '../lib/foco.js'
import './editor-recurso.css'
import './editor-unidad.css'

// Editor de un recurso H5P ya generado: se pinta la plantilla con el contenido (JSON) que guardó el flujo, dentro de un iframe aislado (sandbox sin
// allow-same-origin: sus scripts no pueden usar la sesión de Praxia), y con un clic en un texto se edita ese campo del JSON. Solo se cambian textos:
// el servidor rechaza cualquier cambio de estructura. «Descargar .h5p» lo arma el servidor con el servicio de plantillas (la clave no llega al navegador).
// La actividad de un video (actividadVideo: true) se abre sin su video: su única parte es «actividad», se descarga y se publica como .h5p (en HTML solo si es entregable) y la pantalla dice en qué va el video.
// Listas del contenido (agregar, quitar y reordenar elementos): lógica y límites min/max en src/lib/listas-contenido.js; aquí, cambiarLista (comprobación del
// repintado y reversión si la plantilla falla) y la API para el panel: listasContenido (lista de listas con límites) + agregarEnLista / quitarDeLista / moverEnLista.
// Todo cambio del contenido pasa por cambiarTexto / cambiarContenido (historia para «Deshacer» y marca de «sin guardar»); lo escrito y aún sin aplicar
// (caja de la vista o campo del panel) se aplica con confirmarBorradores antes de cualquier acción: nunca se pierde texto.
// El módulo del iframe (src/lib/editor-campos.js) viene del servicio de H5P; habla con esta pantalla por postMessage ({ fuente: 'praxia-editor', … }).

const NIVEL = { tecnologico: 'tecnologia', profesional: 'profesional', especializacion: 'especializacion', doctorado: 'doctorado', 'educacion-continua': 'educacion-continua' }
const esc = (t) => String(t).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]))
const json = (o) => JSON.stringify(o).replace(/<\//g, '<\\/').replace(/<!--/g, '\\u003c!--') // dentro de un <script> (\u003c vale tanto en JSON como en JS)
let secToken = 0 // identificador de cada pintado (vista y mapa): los mensajes del iframe que no lo traigan vigente se ignoran

function leerRuta(obj, r) {
  if (esDePlantilla(r)) return leerTexto(obj, r)
  let a = obj
  for (const k of r.replace(/\[(\d+)\]/g, '.$1').split('.').filter(Boolean)) { a = a == null ? a : a[k] }
  return a
}
function ponerRuta(obj, ruta, valor) {
  if (esDePlantilla(ruta)) return ponerTexto(obj, ruta, valor)
  const ks = ruta.replace(/\[(\d+)\]/g, '.$1').split('.').filter(Boolean)
  let a = obj
  for (let i = 0; i < ks.length - 1; i++) { a = a == null ? a : a[ks[i]]; if (a == null) return false }
  if (a == null) return false
  a[ks[ks.length - 1]] = valor
  return true
}
// Estado de lo que está abierto. partes: { plantilla, contenido, guardado (JSON tal como está en el servidor), esqueleto, titulo }; historia y posiciones van por parte.
const refVacio = (activo, parte) => ({ partes: {}, parte, formacion: null, activo, sucias: new Set(), historia: {}, posiciones: {}, porEnviar: new Map(), mapas: {}, vistaLista: false, pendiente: null, eco: null })
const CAJA_CERRADA = { abierta: false, ruta: '', valor: '', cambio: false }
const cambiaParrafos = (a, b) => a.split('\n').length !== b.split('\n').length || !a.trim() !== !b.trim() // cambia cuántos párrafos pinta la plantilla
const MSG_SESION = 'Su sesión se venció. Abra Praxia en otra pestaña, inicie sesión y vuelva aquí a pulsar «Guardar cambios»: lo que escribió sigue en esta pantalla.'
const textoError = (e, porDefecto) => (e && e.estado === 401 ? MSG_SESION : e instanceof TypeError && /fetch|network|load failed/i.test(e.message) ? 'No hay conexión con Praxia. Revise su internet e inténtelo de nuevo.' : (e && e.message) || porDefecto)
const CLAVE_DISTRIBUCION = 'praxia.editor.distribucion'
const partePropia = (r) => (r.actividadVideo ? 'actividad' : 'recurso') // con la que se abre: de un video solo hay actividad
const NOMBRE_PARTE = { recurso: 'Recurso', actividad: 'Actividad', bibliografia: 'Bibliografía' }
// Imagen principal («imagen_url» de primer nivel): la del recurso en el servidor no cambia hasta «Guardar cambios»; principalGuardada recuerda la última guardada.
const urlPrincipal = (contenido) => (contenido && typeof contenido.imagen_url === 'string' ? contenido.imagen_url : undefined)
const principalSinGuardar = (p) => urlPrincipal(p.contenido) !== undefined && urlPrincipal(p.contenido) !== p.principalGuardada
const parteLimpia = (p) => JSON.stringify(p.contenido) === p.guardado && !principalSinGuardar(p)
// La imagen que se le pasa a la vista: la del contenido si se cambió y no se ha guardado (también si quedó vacía); si no, la guardada de la parte.
const imagenVista = (k, p, delRecurso) => (principalSinGuardar(p) ? (esUrlImagen(p.contenido.imagen_url) ? p.contenido.imagen_url : '') : k === 'recurso' ? delRecurso : p.imagenUrl)

// Pinta una página en un marco oculto y aislado y espera lo que diga su sonda; null si no responde.
const sondear = (html, token) => new Promise((listo) => {
  const f = document.createElement('iframe')
  let reloj = 0
  const fin = (d) => { clearTimeout(reloj); window.removeEventListener('message', oir); f.remove(); listo(d) }
  const oir = (e) => { if (e.source === f.contentWindow && e.data && e.data.fuente === 'praxia-dibujo' && e.data.token === token) fin({ ejemplo: Number(e.data.ejemplo) || 0, marcas: Array.isArray(e.data.marcas) ? e.data.marcas : [] }) }
  f.setAttribute('sandbox', 'allow-scripts'); f.setAttribute('aria-hidden', 'true'); f.tabIndex = -1
  f.style.cssText = 'position:absolute;left:-10000px;top:0;width:1024px;height:768px;border:0;visibility:hidden;pointer-events:none'
  window.addEventListener('message', oir); reloj = setTimeout(() => fin(null), 6000)
  f.srcdoc = html; document.body.appendChild(f)
})
// Contenido generado sin los campos de foto que su plantilla tiene: se le agregan vacíos los que dejan un hueco, y así la vista muestra «Imagen pendiente» igual que el .h5p
// y se puede elegir una foto para cada uno. Devuelve { contenido, agregados }; ante cualquier duda, el mismo contenido.
async function completarFotos(esqueleto, contenido, esquema, titulo, formacion) {
  const igual = { contenido, agregados: 0 }
  try {
    const faltan = camposQueFaltan(esqueleto, contenido, esquema)
    if (!faltan.length) return igual
    const { antes, despues } = contenidosDePrueba(esqueleto, contenido, faltan)
    const probar = (c, sonda) => { const t = 'd' + (++secToken); return sondear(armarPagina(esqueleto, c, titulo, formacion, false, '', { sonda }, t), t) }
    const poner = conHueco(faltan, ...(await Promise.all([probar(antes, 0), probar(despues, faltan.length)])))
    return poner.length ? { contenido: conCampos(contenido, poner), agregados: poner.length } : igual
  } catch { return igual }
}

// Ventana del editor que encierra el foco (ver lib/foco.js).
function DialogoFoco({ como: Como = 'div', children, ...props }) {
  const caja = useRef(null)
  useFocoDialogo(caja)
  return <Como ref={caja} {...props}>{children}</Como>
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
// marcado: { rutas } → página para el iframe oculto (contenido ya marcado); calcula el mapa ruta → posición en el DOM y lo envía al padre. { suelta } → la página para descargar, sin el editor.
function armarPagina(esqueleto, contenido, titulo, formacion, activo, imagenUrl, marcado, token, restaurar) {
  const marca = NIVEL[formacion] ? '<script>window.__NIVEL=' + JSON.stringify(NIVEL[formacion]) + '</script>' : ''
  // Plantilla con imágenes propias: como en el .h5p, la principal no rellena los campos vacíos (salen «Imagen pendiente»); si es mixta, solo va en las figuras que la usan.
  const modo = modoPlantilla(esqueleto, contenido)
  const base = modo.html
  const m = RE_IMAGEN_EJEMPLO.exec(base)
  const original = m ? (m[2] ?? m[3]) : undefined // undefined: la plantilla no declara IMAGEN_EJEMPLO; la vista queda como el .h5p (sin la imagen principal)
  const usar = esUrlImagen(imagenUrl) && (!modo.propias || modo.mixta) ? imagenUrl : ''
  let h = usar && original !== undefined ? base.replace(RE_IMAGEN_EJEMPLO, (_m, pre) => pre + JSON.stringify(usar)) : base
  // Contenido como en la librería: el bloque /*CONTENIDO*/…/*FIN-CONTENIDO*/ si lo hay; si no, la marca sola.
  const datos = json(sinTextos(contenido))
  h = h.replace('{{TITULO}}', () => esc(titulo || 'Recurso')).replace(/\/\*CONTENIDO\*\/[\s\S]*?\/\*FIN-CONTENIDO\*\//, () => datos).replace('/*CONTENIDO*/', () => datos)
  const imagenes = [usar, original].filter((u) => u)
  { const leyendas = '<style>figure figcaption{display:none!important}</style>'; h = /<head(?:\s[^>]*)?>/i.test(h) ? h.replace(/<head(?:\s[^>]*)?>/i, (m) => m + leyendas) : leyendas + h } // las leyendas no se ven (igual que en la librería H5P)
  if (usar && original !== undefined && !modo.propias) { const est = '<style>.figura-marca{display:none !important}</style>'; h = /<\/head>/i.test(h) ? h.replace(/<\/head>/i,() => est + '</head>') : est + h } // con imagen reemplazada no se muestra el rótulo «Imagen de ejemplo»
  if (modo.propias && original) { const g = '<script>(' + GUARDIA_ROTULO + ')(' + JSON.stringify(original).split('</').join('<\\/') + ',true)</script>'; h = antesDelCierre(h, g) } // campo de imagen vacío → «Imagen pendiente», como en el .h5p
  if (marca) h = /<head[^>]*>/i.test(h) ? h.replace(/<head[^>]*>/i, (m) => m + marca) : marca + h
  if (marcado && marcado.sonda !== undefined) { // página de prueba de completarFotos
    const sonda = '<script>(' + SONDA_DIBUJO + ')(' + json(original || '') + ',' + json(MARCA_DIBUJO) + ',' + marcado.sonda + ',' + json(token) + ')</script>'
    return antesDelCierre(h, sonda)
  }
  if (marcado && !marcado.suelta) {
    const err = '<script>window.__praxiaErr=0;window.addEventListener("error",function(){window.__praxiaErr++});window.addEventListener("unhandledrejection",function(){window.__praxiaErr++})</script>'
    h = /<head[^>]*>/i.test(h) ? h.replace(/<head[^>]*>/i, (m) => m + err) : err + h
    const mapeo = '<script>' + codigoEditor + '</script><script>PraxiaEditor.mapear({ rutas: ' + json(marcado.rutas) + ', token: ' + json(token || '') + ' })</script>'
    return antesDelCierre(h, mapeo)
  }
  // El encuadre (#enfoque=X,Y) se aplica en la vista previa con el mismo script que usa el servicio H5P al publicar (docs/ENFOQUE-IMAGEN.md).
  // Los textos de la plantilla que se cambiaron en este recurso, con el mismo código que lleva lo publicado.
  const cambios = '<script>' + codigoTextos + '\nwindow.__praxiaTextos=praxiaTextos(' + json((contenido && contenido[TEXTOS_PLANTILLA]) || {}) + ')</script>'
  h = /<head(?:\s[^>]*)?>/i.test(h) ? h.replace(/<head(?:\s[^>]*)?>/i, (m) => m + cambios) : cambios + h
  if (marcado) return antesDelCierre(h, '<script>' + SCRIPT_ENFOQUE + '</script>')
  const suyos = textosDePlantilla(esqueleto)
  const editor = '<script>' + SCRIPT_ENFOQUE + '</script><script>' + codigoEditor + '</script><script>PraxiaEditor.iniciar({ contenido: ' + json(contenido) + ', fuente: ' + json(suyos.fuente) + ', sueltos: ' + json(suyos.sueltos) + ', activo: ' + (activo ? 'true' : 'false') + ', imagenes: ' + json(imagenes) + ', imagenNueva: ' + json(usar) + ', imagenOriginal: ' + json(original || '') + ', token: ' + json(token || '') + ', restaurar: ' + json(restaurar || null) + ' })</script>'
  return antesDelCierre(h, editor)
}

// Auditores: todos los HTML de una unidad en un .zip, por carpetas de tema. Cada archivo es el mismo de «Descargar HTML», con lo que está guardado en el servidor.
// recursos: los de la unidad que le enviaron. Los que se están cambiando o fallan no detienen la descarga: se dice cuáles faltaron. antes(): guarda lo pendiente; false = no seguir.
const rutaPlantillas = () => RUTA_API.replace(/\/api$/, '') + '/plantillas-html/'
async function htmlGuardado(proyecto, propietario, r, plantilla) {
  const c = await apiBase('GET', conPropietario('/proyectos/' + encodeURIComponent(proyecto) + '/pipeline/recursos/' + encodeURIComponent(r.id) + '/contenido', propietario))
  const fuentes = [...(c.actividadVideo ? [] : [['recurso', c, c.imagenUrl]]), ...['actividad', 'bibliografia'].filter((k) => c[k] && c[k].plantilla && c[k].contenido).map((k) => [k, c[k], c[k].imagen_url || c[k].contenido.imagen_url])]
  const partes = await Promise.all(fuentes.map(async ([k, x, imagen]) => ({ clave: k, nombre: NOMBRE_PARTE[k], html: armarPagina(await plantilla(x.plantilla), x.contenido, x.contenido.titulo || c.titulo, c.formacion || null, false, imagen || '', { suelta: true }) })))
  return unirPartes({ codigo: r.codigo || r.id, titulo: r.titulo, partes })
}
export function DescargarUnidad({ nivel, proyecto, propietario, curso, unidad, recursos, antes, texto, className }) {
  const [van, setVan] = useState(null)
  const conHtml = recursos.filter((r) => (r.actividadVideo ? r.tieneActividad : r.conContenido)), listos = conHtml.filter((r) => !r.auditoria || r.auditoria.listo)
  const bajar = async () => {
    setVan(0)
    try {
      if (antes && (await antes()) === false) return
      const plantillas = new Map(), carpeta = carpetaUnidad(curso, unidad), hechos = new Map(), cola = [...listos]
      const plantilla = (n) => { if (!plantillas.has(n)) plantillas.set(n, fetch(rutaPlantillas() + encodeURIComponent(n) + '.html').then((x) => { if (!x.ok) throw new Error('plantilla'); return x.text() })); return plantillas.get(n) }
      let sesion = null
      const turno = async () => { for (let r = cola.shift(); r && !sesion; r = cola.shift()) { try { hechos.set(r.id, { ruta: rutaEnZip(carpeta, r), texto: await htmlGuardado(proyecto, propietario, r, plantilla) }) } catch (e) { if (e && e.estado === 401) sesion = e } setVan((n) => n + 1) } }
      await Promise.all([turno(), turno(), turno()])
      if (sesion || !hechos.size) return avisar({ tono: 'naranja', titulo: 'No se descargó la Unidad ' + unidad, texto: sesion ? 'Su sesión se venció: vuelva a iniciar sesión.' : 'No se pudo armar ningún HTML. Inténtelo de nuevo.' })
      bajarArchivo(await crearZip(listos.filter((r) => hechos.has(r.id)).map((r) => hechos.get(r.id))), carpeta + '.zip')
      const faltan = conHtml.filter((r) => !hechos.has(r.id)).map((r) => r.codigo || r.id)
      avisar({ tono: faltan.length ? 'naranja' : 'verde', titulo: 'Unidad ' + unidad + ' descargada', texto: (hechos.size === 1 ? '1 recurso' : hechos.size + ' recursos') + (faltan.length ? '. ' + (faltan.length === 1 ? 'Faltó 1' : 'Faltaron ' + faltan.length) + ' (en cambios o con error): ' + faltan.join(', ') + '.' : ', por carpetas de tema.') })
      apiBase('POST', '/auditoria-unidades/' + (nivel === 2 ? 'general/' : 'cursos/') + encodeURIComponent(propietario) + '/' + encodeURIComponent(proyecto) + '/unidades/' + unidad + '/descargada', { cuantos: hechos.size }).catch(() => { /* el archivo ya se descargó */ })
    } catch { avisar({ tono: 'naranja', titulo: 'No se descargó la Unidad ' + unidad, texto: 'No se pudo armar el .zip. Inténtelo de nuevo.' }) } finally { setVan(null) }
  }
  if (!conHtml.length) return null
  return <button type="button" className={className} disabled={van !== null || !listos.length} aria-busy={van !== null} title={'Descarga los HTML de la Unidad ' + unidad + ' en un .zip, por carpetas de tema'} onClick={bajar}><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 4v11M7 11l5 5 5-5M4 20h16" /></svg>{van === null ? texto : 'Preparando ' + Math.min(van + 1, listos.length) + ' de ' + listos.length + '…'}</button>
}

// Lista de recursos del curso (lado izquierdo del editor): los generados, los que se están generando y los que esperan revisión, agrupados por unidad,
// con un botón rápido para aprobar cada uno y otro para aprobar todos los de una unidad. Solo lee `recursos` (ya vienen de la pantalla de Matrices y H5P).
// El guion (Google Doc) se muestra incrustado para leerlo y compararlo con el recurso; si no es un Doc de Google no se incrusta.
// Para leerlo no se usa la sesión de Google de la persona (iframe «credentialless»: los guiones están compartidos con enlace). Con ella, Google a veces desvía a renovarla
// en accounts.google.com y el panel quedaba en gris. Editar sí la necesita.
// Solo lectura = /preview (formato fiel y Ctrl+F; Google no deja copiar ahí). Probados y descartados: /mobilebasic (pierde formato, actividades y búsqueda) y /view?rm=minimal (deja editar).
const CLAVE_MODO_GUION = 'praxia.guion.modo'
const ORDEN_ESTADO = { POR_REVISAR: 0, ERROR: 1, EN_PROCESO: 2, GENERADO: 3, PENDIENTE: 4 }
const TEXTO_ESTADO = { POR_REVISAR: 'Por revisar', ERROR: 'Con error', EN_PROCESO: 'Generando', GENERADO: 'Aprobado', PENDIENTE: 'Por generar' }

// Ícono de voz (barras) que reemplaza al del estado en la lista cuando el recurso tiene botón de voz detectado: toma el color del estado (amarillo, blanco sobre verde o rojo).
const IconoVoz = () => <svg className="er-rec-voz" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true"><path d="M3 10.5v3M6.5 7v10M10 3.5v17M13.5 8v8M17 6v12M20.5 10v4" /></svg>
const textoVozLista = (v) => (v.error ? 'Voz con error' : v.cambio ? 'Voz desactualizada' : v.pendiente ? 'Voz pendiente (se genera al publicar)' : 'Voz lista')
// Para un auditor, `unidades` trae los botones para pasar de una a otra (una unidad por editor) y `revisa`, los temas ya enviados a calidad que abrió con «Revisar tema».
function ListaRecursos({ auditor = false, unidad = null, unidades = [], onUnidad, revisa = {}, onRevisar, conAuditoria = false, devuelve = false, recursos, actualId, parteActual, puedePublicar, sucio, onElegir, onAprobar, onRegenerarVarios, onQuitarCola, antesDeLanzar, revisandoVoz = null, filtro, onFiltro, busqueda, onBusqueda }) {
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
      if (porRevisar(r)) c.revisar++
      else if (r.estado === 'EN_PROCESO') c.generando++
      else if (r.estado === 'GENERADO') c.generados++
      else if (r.estado === 'ERROR') c.errores++
      else if (r.enCola) c.enCola++
      else c.pendientes++
    })
    return c
  }, [recursos])
  const buscando = !!busqueda.trim() // al buscar, los grupos se muestran abiertos
  const listaRef = useRef(null)
  // El recurso abierto queda a la vista: solo al montar la lista o al cambiar de recurso o de parte (no cuando la lista se refresca).
  useLayoutEffect(() => {
    const caja = listaRef.current, el = caja && caja.querySelector('li.er-rec.on')
    if (!el) return // filtrado o en un grupo cerrado
    const c = caja.getBoundingClientRect(), f = el.getBoundingClientRect()
    const cab = el.closest('.er-un').querySelector('.er-un-cab')
    const tapa = cab && getComputedStyle(cab).position === 'sticky' ? cab.offsetHeight : 0 // la cabecera fija de la unidad no lo debe tapar
    const arriba = f.top - c.top - tapa, abajo = f.bottom - c.bottom
    const salto = arriba < 0 ? arriba : abajo > 0 ? Math.min(abajo, arriba) : 0
    if (salto) caja.scrollBy({ top: salto, behavior: 'instant' })
  }, [actualId, parteActual])
  const grupos = useMemo(() => {
    const m = new Map()
    recursos.filter((r) => pasaFiltro(r, auditor ? 'todos' : filtro) && coincide(r, busqueda)).forEach((r) => { const u = r.unidad == null ? 0 : r.unidad; const t = yaEnviado(r.auditoria, auditor) ? r.auditoria.tema : temaDe(r); if (!m.has(u)) m.set(u, new Map()); const mt = m.get(u); if (!mt.has(t)) mt.set(t, []); mt.get(t).push(r) })
    // Para el auditor van siempre por código: que el diseñador regenere uno no lo cambia de sitio.
    const dev = (r) => (porDevolver(r) ? 0 : 1) // lo devuelto por el auditor, primero
    const orden = (a, b) => (auditor ? 0 : dev(a) - dev(b) || (ORDEN_ESTADO[a.estado] ?? 9) - (ORDEN_ESTADO[b.estado] ?? 9)) || String(a.codigo || a.id).localeCompare(String(b.codigo || b.id), undefined, { numeric: true })
    return [...m.entries()].sort((a, b) => a[0] - b[0]).map(([u, mt]) => [u, [...mt.entries()].sort((a, b) => a[0] - b[0]).map(([t, l]) => [t, l.sort(orden)])])
  }, [recursos, filtro, busqueda, auditor])
  // El auditor lo ve en la lista mientras el diseñador lo cambia, pero no lo puede abrir.
  const cerrado = (r) => !!auditor && !!r.auditoria && !r.auditoria.listo && r.id !== actualId
  const porQue = (r) => (cerrado(r) ? (yaEnviado(r.auditoria, auditor) ? 'Se está actualizando: podrá abrirlo cuando termine' : porQueNoAbre(r.auditoria)) : undefined)
  const aprobable = (r) => puedePublicar && onAprobar && !r.correccion && r.conContenido && (porPublicar(r) || (!r.publicando && !r.enCola && (r.estado === 'POR_REVISAR' || r.estado === 'ERROR')))

  // Misma regla que el botón «Regenerar» individual: con plantilla, no publicándose ni en cola, ya generado (o sin avisos), sin regeneración en cola ni corrección abierta.
  // La actividad de un video no tiene plantilla de recurso y se pide por aquí también la primera vez.
  const regenerable = (r) => !!onRegenerarVarios && (!!r.plantilla || !!r.actividadVideo) && !r.sinPlantilla && !r.publicando && !r.enCola && !r.enColaRegenerar && r.estado !== 'EN_PROCESO' && (r.estado !== 'PENDIENTE' || !!r.actividadVideo) && (['POR_REVISAR', 'GENERADO', 'ERROR', 'PENDIENTE'].includes(r.estado) || !!r.sinRespuesta) && !(r.correccion && r.correccion.estado === 'abierta')
  const quitable = (r) => !!onQuitarCola && !!r.enColaRegenerar && !r.publicando && !!r.codigo // espera en la cola de regenerar (los EN_PROCESO no se cancelan)
  const marcable = (r) => regenerable(r) || quitable(r)
  const alternar = (ids, poner) => setSel((s0) => { const n = new Set(s0); ids.forEach((i) => (poner ? n.add(i) : n.delete(i))); return n })
  const salirSel = () => { setModoSel(false); setSel(new Set()) }
  const casillaGrupo = (lista, etiqueta) => {
    const ids = lista.filter(marcable).map((r) => r.id)
    if (!ids.length) return null
    const n = ids.filter((i) => sel.has(i)).length
    return <input type="checkbox" className="er-sel-ck" aria-label={'Marcar todos los regenerables o en cola ' + etiqueta} checked={n === ids.length} ref={(el) => { if (el) el.indeterminate = n > 0 && n < ids.length }} onChange={(e) => alternar(ids, e.target.checked)} />
  }
  const regenerarSel = async () => {
    const lista = recursos.filter((r) => sel.has(r.id) && regenerable(r))
    if (!lista.length) return
    if (sucio && lista.some((r) => r.id === actualId) && antesDeLanzar && !(await antesDeLanzar('regenerar'))) return
    const n = lista.length, nVid = lista.filter((r) => r.actividadVideo).length
    if (!(await confirmar({ titulo: '¿Regenerar ' + n + (n === 1 ? ' recurso?' : ' recursos?'), texto: 'Se regenerarán ' + n + (n === 1 ? ' recurso' : ' recursos') + ' con su actividad y su bibliografía (si la tienen).' + (nVid ? '\nDe los videos se genera solo su actividad (' + nVid + '); el video no se toca.' : '') + '\nSe perderán las ediciones hechas a mano; cada archivo .h5p publicado se reemplazará solo cuando usted vuelva a aprobarlo.', tono: 'peligro', textoConfirmar: 'Regenerar' }))) return
    setEnviando(true); setAviso(null)
    try { const r = await onRegenerarVarios(lista.map((x) => x.codigo || x.id)); if (r !== false) salirSel() }
    catch (e) { setAviso({ tipo: 'bad', texto: textoError(e, 'No se pudo regenerar.') }) }
    setEnviando(false)
  }
  const nSel = recursos.filter((r) => sel.has(r.id) && regenerable(r)).length
  const enColaSel = recursos.filter((r) => sel.has(r.id) && quitable(r))
  const quitarSel = async () => {
    if (!enColaSel.length) return
    setEnviando(true); setAviso(null)
    try { const ok = await onQuitarCola(enColaSel.map((x) => x.codigo)); if (ok !== false) salirSel() }
    catch (e) { setAviso({ tipo: 'bad', texto: textoError(e, 'No se pudo quitar de la cola.') }) }
    setEnviando(false)
  }

  const aprobarUno = async (r) => {
    if (sucio && r.id === actualId) { setAviso({ tipo: 'warn', texto: 'Guarde o descarte los cambios del recurso abierto antes de aprobarlo.' }); return }
    // Sin alerta, la pregunta la hace onAprobar (y es esa sola).
    if (r.alertaActividad && !(await confirmar({ titulo: '¿Aprobar y publicar ' + (r.codigo || r.id) + '?', texto: (r.actividadVideo ? 'Se publica solo la actividad, no el video: se arma su ' + formatoDe(r) + ' y se sube a Drive.' : 'Se arma el H5P y se sube a Drive.') + '\n' + r.alertaActividad, tono: 'aviso', textoConfirmar: 'Aprobar y publicar' }))) return
    setOcupados((o) => ({ ...o, [r.id]: true })); setAviso(null)
    try { await onAprobar(r, { confirmado: !!r.alertaActividad }) } catch (e) { setAviso({ tipo: 'bad', texto: (r.codigo || r.id) + ': ' + textoError(e, 'No se pudo aprobar.') }) }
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
    const corregidos = devuelve ? por.filter(porDevolver) : []
    let devolver = false
    if (corregidos.length) {
      const dec = await confirmar(corregidos.length === 1 ? preguntaDevolver(corregidos[0]) : { titulo: '¿Ya quedaron corregidos estos ' + corregidos.length + '?', texto: 'El auditor pidió cambios en ' + corregidos.map((r) => r.codigo || r.id).join(', ') + '. Si ya están, se publican y se le devuelven para que los revise.', icono: DEVOLVER, textoConfirmar: 'Publicar y devolver', textoSecundario: 'Solo publicar', secundarioSuave: true })
      if (!dec) return
      devolver = dec === true
    }
    setUnidadBusy(u); setAviso(null)
    let hechos = 0
    const fallos = []
    for (const r of por) {
      try { const ok = await onAprobar(r, { devolver }); if (ok !== false) hechos++ } catch (e) { fallos.push((r.codigo || r.id) + ' (' + textoError(e, 'error') + ')') }
    }
    setUnidadBusy(null)
    setAviso(fallos.length ? { tipo: 'warn', texto: 'Se aprobaron ' + hechos + ' de ' + por.length + '. Con problema: ' + fallos.join('; ') } : { tipo: 'ok', texto: (hechos === 1 ? 'Se aprobó 1 recurso' : 'Se aprobaron los ' + hechos + ' recursos') + ' de la Unidad ' + u + '. Se ' + (hechos === 1 ? 'está' : 'están') + ' publicando en Drive.' })
  }

  const cuantos = (f) => recursos.filter((r) => pasaFiltro(r, f)).length, nDev = devueltos(recursos).length
  const enviado = recursos.some((r) => r.auditoria), nCon = cuantos('con') // con algo ya enviado al auditor, los filtros son los de la auditoría; «Disponibles» solo si no es lo mismo que «Todos»
  const filtros = enviado
    ? [['todos', 'Todos', conteo.total], ['devueltos', 'Devueltos', nDev], ['revisar', 'Por revisar', conteo.revisar], ['auditoria', 'Con auditor', cuantos('auditoria')], ['aprobados', 'Aprobados', cuantos('aprobados')], ...(nCon < conteo.total ? [['con', 'Disponibles', nCon]] : [])]
    : [['con', 'Disponibles', nCon], ['revisar', 'Por revisar', conteo.revisar], ['todos', 'Todos', conteo.total]]
  const activo = filtros.some(([k]) => k === filtro) ? filtro : 'todos'
  return (
    <nav className={'er-nav' + (auditor ? ' una' : '')} aria-label={auditor ? 'Recursos de la unidad' : 'Recursos del curso'}>
      {dialogo}
      {auditor && unidades.length > 1 && (
        <div className="er-unis" role="group" aria-label="Cambiar de unidad">
          <span aria-hidden="true">Unidad</span>
          {unidades.map((x) => <button key={x.unidad} type="button" className={x.hecha ? 'hecha' : ''} aria-current={x.unidad === unidad.unidad ? 'true' : undefined} aria-label={'Unidad ' + x.unidad + (x.hecha ? ', ' + adjetivoDelCurso('aprobada') : '')} title={'Unidad ' + x.unidad + (x.nombre ? ': ' + x.nombre : '') + (x.hecha ? ' · ' + adjetivoDelCurso('aprobada') : '')} onClick={() => onUnidad(x.unidad)}>{x.unidad}{x.hecha && <i aria-hidden="true"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7" /></svg></i>}</button>)}
        </div>
      )}
      {auditor ? <div className="er-nav-cab"><b>{unidad.nombre || 'Unidad ' + unidad.unidad}</b><span>{unidad.nombre ? 'Unidad ' + unidad.unidad + ' · ' : ''}{recursos.length} {recursos.length === 1 ? 'recurso' : 'recursos'}</span></div> : <div className="er-nav-cab">
        <b>Recursos del curso</b>
        {onRegenerarVarios && !modoSel && (
          <button type="button" className="er-sel-tog" onClick={() => setModoSel(true)} title="Seleccionar recursos para regenerarlos" aria-label="Seleccionar para regenerar">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="3" /><path d="M8.5 12.5l2.5 2.5 4.5-5" /></svg>Seleccionar
          </button>
        )}
        {!auditor && <span>{enviado ? '' : (conteo.revisar > 0 ? conteo.revisar + (conteo.revisar === 1 ? ' por revisar' : ' por revisar') : 'Nada por revisar') + ' · '}{enviado && !conteo.generando ? '' : conteo.generando + ' generándose'}{conteo.enCola > 0 ? (enviado && !conteo.generando ? '' : ' · ') + conteo.enCola + ' en cola' : ''}{enviado && !conteo.generando && !conteo.enCola ? '' : ' · '}{conteo.generados} de {conteo.total} publicados</span>}
      </div>}
      <input type="search" className="er-nav-busca" placeholder="Buscar por código o título…" aria-label="Buscar recursos" value={busqueda} onChange={(e) => onBusqueda(e.target.value)} />
      {!auditor && <div className={'er-nav-filtros' + (enviado ? ' aud' : '')} role="tablist" aria-label="Filtrar">
        {filtros.map(([k, t, n]) => <button key={k} type="button" role="tab" aria-selected={activo === k} className={(activo === k ? 'on ' : '') + (k === 'revisar' && n > 0 ? 'prev' : k === 'devueltos' && n > 0 ? 'dev' : '')} onClick={() => onFiltro(k)}>{t} <b>{n}</b></button>)}
      </div>}
      {aviso && <p className={'er-nav-aviso ' + aviso.tipo} role="status">{aviso.texto}<button type="button" aria-label="Cerrar aviso" onClick={() => setAviso(null)}>×</button></p>}
      <div className="er-nav-lista" ref={listaRef}>
        {grupos.length === 0 && <p className="er-vacio">{buscando ? 'Ningún recurso coincide con la búsqueda.' : filtro === 'revisar' ? 'No hay recursos por revisar.' : filtro === 'devueltos' ? 'No le queda nada por corregir.' : filtro === 'auditoria' ? 'Ningún recurso está con un auditor.' : filtro === 'aprobados' ? 'Todavía no hay recursos aprobados por un auditor.' : 'Todavía no hay recursos con contenido.'}</p>}
        {grupos.map(([u, temas]) => {
          const lista = temas.flatMap(([, l]) => l)
          const nRev = lista.filter((r) => r.estado === 'POR_REVISAR' && aprobable(r)).length
          const cerrada = !buscando && !!cerradas[u]
          return (
            <section key={u} className="er-un">
              {!auditor && <header className="er-un-cab">
                <button type="button" className="er-un-t" aria-expanded={!cerrada} onClick={() => setCerradas((c) => ({ ...c, [u]: !c[u] }))}>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ transform: cerrada ? 'rotate(-90deg)' : 'none', transition: 'transform .15s' }}><path d="M6 9l6 6 6-6" /></svg>
                  <b>{u === 0 ? 'Sin unidad' : 'Unidad ' + u}</b>
                  <span>{lista.length}</span>{cerrada && !auditor && devueltos(lista).length > 0 && <em className="er-dev">{devueltos(lista).length} por corregir</em>}
                </button>
                {modoSel && casillaGrupo(lista, u === 0 ? 'de «Sin unidad»' : 'de la unidad ' + u)}
                {puedePublicar && nRev > 0 && (
                  <button type="button" className="er-un-ok" disabled={unidadBusy !== null} onClick={() => aprobarUnidad(u, lista)} title={'Aprobar y publicar los ' + nRev + ' recursos por revisar de esta unidad'}>
                    {unidadBusy === u ? <><i className="er-gira" aria-hidden="true" />Aprobando…</> : <>Aprobar la unidad <em>{nRev}</em></>}
                  </button>
                )}
              </header>}
              {!cerrada && temas.map(([t, sub]) => {
                const kT = u + ':' + t
                // Un tema ya enviado a calidad va recogido hasta que pulsa «Revisar tema» (o si es el del recurso abierto).
                const env = yaEnviado(sub[0].auditoria, auditor), abreEnv = env && (revisa[t] !== undefined ? revisa[t] : sub.some((x) => x.id === actualId))
                const cT = !buscando && (env ? !abreEnv : !!cerradas[kT])
                const nRevT = auditor ? 0 : sub.filter(porRevisar).length // al auditor no: esos los tiene el diseñador
                return (
                <div key={kT} className={'er-tm' + (env ? ' er-env' : '')}>
                  {env ? (
                    <div className="er-tm-env">
                      <i aria-hidden="true"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7" /></svg></i>
                      <div><b>Tema {t}</b><span>Tema aprobado</span></div>
                      {!buscando && <button type="button" aria-expanded={abreEnv} aria-label={(abreEnv ? 'Ocultar el Tema ' : 'Revisar el Tema ') + t} onClick={() => onRevisar(t, !abreEnv)}>{abreEnv ? 'Ocultar' : 'Revisar tema'}</button>}
                    </div>
                  ) : <div className="er-tm-fila">
                  <button type="button" className="er-tm-t" aria-expanded={!cT} onClick={() => setCerradas((c) => ({ ...c, [kT]: !c[kT] }))}>
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ transform: cT ? 'rotate(-90deg)' : 'none', transition: 'transform .15s' }}><path d="M6 9l6 6 6-6" /></svg>
                    <b>{t === 0 ? (auditor ? 'Presentación de la unidad' : 'Sin tema') : 'Tema ' + t}</b><span>{sub.length}</span>{!auditor && devueltos(sub).length > 0 && <em className="er-dev">{devueltos(sub).length} por corregir</em>}{nRevT > 0 && <em>{nRevT} por revisar</em>}
                  </button>
                  {modoSel && casillaGrupo(sub, t === 0 ? 'de «Sin tema»' : 'del tema ' + t)}
                  </div>}
                  {!cT && (
                <ul>
                  {sub.map((r) => {
                    const pub = !!r.publicando && !r.publicandoSinRespuesta
                    const sin = !!r.sinRespuesta && !pub // lleva mucho sin avisos: no es «generando», es un aviso que no llegó
                    const cr = !!r.enColaRegenerar && !pub
                    // Regenerando solo la actividad entregable: el recurso conserva su estado anterior y el entregable dice «Regenerando…».
                    const soloAct = r.estado === 'EN_PROCESO' && !sin && !!r.entregable && Array.isArray(r.regenerandoPartes) && r.regenerandoPartes.length > 0 && r.regenerandoPartes.every((p) => p === 'actividad')
                    const est = soloAct ? (r.estadoPrevio || 'POR_REVISAR') : r.estado
                    // Lo que ya tiene el auditor dice en qué va con él: «Aprobado» es solo lo que aprobó un auditor; lo demás está «Publicado».
                    const etq = auditor ? null : etiquetaAuditoria({ ...r, estado: est }, pub || sin || cr || !!r.enCola), publicado = conAuditoria && !auditor && est === 'GENERADO' && !pub && !sin && !cr && !r.enCola
                    const k = etq ? etq.k : publicado ? 'pub' : auditor && r.auditoria ? { aprobado: 'ok', correccion: 'prev', cambio: 'prev', corregido: 'azul' }[estadoAud(r.auditoria, auditor).clase] || 'pe' : cr ? 'en' : sin ? 'er' : pub || est === 'EN_PROCESO' ? 'en' : est === 'POR_REVISAR' ? 'prev' : est === 'GENERADO' ? 'ok' : est === 'ERROR' ? 'er' : 'pe'
                    const enActEnt = !!r.entregable && r.id === actualId && parteActual === 'actividad'
                    // Entregable ya publicado pero su actividad cambió después (regenerada o editada): falta volver a publicarlo.
                    const actCambio = r.entregableEstado === 'GENERADO' && !!r.actividadSinPublicar
                    const pedidas = partesPedidas(r.auditoria), audPend = pedidas.length > 0 && r.auditoria.estado === 'correccion'
                    // Para el auditor, el entregable lleva el estado del recurso, salvo que la corrección sea de otra parte.
                    const separadas = auditor ? porPartes(r, auditor) : [], deAct = separadas.find((x) => x.p === 'actividad') // cada parte con su estado propio
                    const kA = deAct ? { aprobado: 'ok', correccion: 'prev', cambio: 'prev', corregido: 'azul' }[deAct.clase] || 'pe' : auditor && pedidas.length && !pedidas.includes('actividad') ? 'pe' : k
                    // Lo que piden corregir, o lo que falta publicar, puede ser solo del recurso: el entregable sigue publicado.
                    const etqE = etq && ((etq.k === 'dev' && porDevolver(r) && pedidas.length > 0 && !pedidas.includes('actividad')) || (etq.k === 'prev' && !actCambio)) ? null : etq
                    const kE = auditor ? kA : soloAct ? 'en' : r.entregableEstado === 'EN_PROCESO' ? (r.entregableSinRespuesta ? 'er' : 'en') : r.entregableEstado === 'ERROR' ? 'er' : r.entregableEstado === 'GENERADO' ? (actCambio ? 'prev' : etqE ? etqE.k : conAuditoria ? 'pub' : 'ok') : k
                    const etE = auditor ? (!r.auditoria ? '' : deAct ? deAct.texto : kA !== k ? 'Por revisar' : estadoAud(r.auditoria, auditor).corto || estadoAud(r.auditoria, auditor).texto) : soloAct ? 'Regenerando…' : r.entregableEstado === 'EN_PROCESO' ? (r.entregableSinRespuesta ? 'Sin respuesta' : 'Publicando…') : r.entregableEstado === 'ERROR' ? 'Error' : r.entregableEstado === 'GENERADO' ? (actCambio ? (etqE && etqE.k === 'prev' ? etqE.texto : 'Por revisar') : etqE ? etqE.texto : conAuditoria ? 'Publicado' : 'Aprobado') : pub ? 'Publicando…' : etq && etq.k === 'prev' ? etq.texto : TEXTO_ESTADO[r.estado] || r.estado
                    return (
                      <Fragment key={r.id}>
                      <li className={'er-rec ' + k + (r.actividadVideo ? ' vid' : '') + (r.id === actualId && !enActEnt ? ' on' : '')}>
                        {modoSel && <label className="er-sel-fila"><input type="checkbox" className="er-sel-ck" disabled={!marcable(r) || enviando} checked={sel.has(r.id) && marcable(r)} onChange={(e) => alternar([r.id], e.target.checked)} aria-label={'Seleccionar ' + (r.codigo || r.id)} title={marcable(r) ? undefined : 'No se puede regenerar ahora (en proceso, sin generar o con corrección abierta)'} /></label>}
                        <button type="button" className="er-rec-btn" disabled={cerrado(r) || (!r.conContenido && r.estado !== 'ERROR' && !r.actividadVideo && !pasaSinPlantillas(r) && r.id !== actualId)} title={porQue(r)} aria-current={r.id === actualId && !enActEnt ? 'true' : undefined} onClick={() => onElegir(r, partePropia(r))}>
                          {(() => { const av = !!r.actividadVideo, vz = !av && !r.entregable && r.voz && r.voz.aplica && !cr && k !== 'en', rv = revisandoVoz === r.id && !r.entregable; return <span className={'er-rec-ic ' + k + (av ? ' av' : '') + (vz ? ' voz' : '') + (rv ? ' revisa' : '')} aria-hidden="true" title={rv ? 'Revisando si tiene voz…' : vz ? textoVozLista(r.voz) : undefined}>{rv ? <i className="er-gira" /> : cr ? '⏳' : k === 'en' ? <i className="er-gira" /> : av ? <IconoVideo /> : vz ? <IconoVoz /> : ['ok', 'pub', 'azul'].includes(k) ? '✓' : k === 'er' || k === 'dev' ? '!' : ''}</span> })()}
                          <span className="er-rec-tx"><b>{r.codigo || r.id}</b><small title={r.titulo || 'Sin título'}>{r.titulo || 'Sin título'}</small>{r.actividadVideo && <LineaVideo r={r} />}{env && cerrado(r) && <small>Se está actualizando</small>}{separadas.length > 0 && <small className="er-rec-sep"><PartesAud r={r} vista={auditor} /></small>}{!separadas.length && !r.actividadVideo && (r.tieneActividad || r.tieneBibliografia) && (() => { const t = [r.tieneActividad && (r.entregable ? 'Con entregable' : 'Con actividad'), r.tieneBibliografia && 'Con bibliografía'].filter(Boolean).join(' · '); return <small className="er-rec-partes" title={t}>{t}</small> })()}{!auditor && r.alertaActividad && <small className="er-rec-alerta" title={r.alertaActividad}>Alerta de actividad</small>}{auditor && r.auditoria && r.auditoria.sinEnviar > 0 && <small className="er-rec-alerta">{sinMandar(r.auditoria.sinEnviar)}</small>}{auditor && audPend && !separadas.length && <small className="er-rec-alerta">Corregir: {nombres(pedidas)}</small>}{!auditor && r.auditoria && r.auditoria.estado === 'correccion' && <small className="er-rec-alerta dev" title={estadoAud(r.auditoria).texto}>{(r.auditoria.nivel === 2 ? 'Calidad' : 'Pedagógico') + ' pide ' + (pedidas.length ? 'cambiar ' + conArticulo(pedidas) : 'un cambio')}</small>}</span>
                          <span className={'er-rec-et ' + k} title={etq && etq.k === 'prev' ? POR_QUE_FALTA[faltaPublicar(r)] : undefined}>{auditor && r.auditoria ? estadoAud(r.auditoria, auditor).corto || estadoAud(r.auditoria, auditor).texto : pub ? 'Publicando…' : cr ? (!r.conContenido && (r.actividadVideo || pasaSinPlantillas(r)) ? 'En cola para generar' : 'En cola para regenerar') : sin ? 'Sin avisos' : r.enCola ? (r.regenera ? 'Se regenerará' : 'En cola') : etq ? etq.texto : publicado ? 'Publicado' : r.sinPlantilla ? 'Sin plantilla' : TEXTO_ESTADO[est] || est}</span>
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
                          <button type="button" className="er-rec-btn" disabled={cerrado(r) || (!r.conContenido && r.id !== actualId)} title={porQue(r)} aria-current={enActEnt ? 'true' : undefined} onClick={() => onElegir(r, 'actividad')}>
                            {(() => { const vz = r.voz && r.voz.aplica && kE !== 'en', rv = revisandoVoz === r.id; return <span className={'er-rec-ic ' + kE + (vz ? ' voz' : '') + (rv ? ' revisa' : '')} aria-hidden="true" title={rv ? 'Revisando si tiene voz…' : vz ? textoVozLista(r.voz) : undefined}>{rv || kE === 'en' ? <i className="er-gira" /> : vz ? <IconoVoz /> : ['ok', 'pub', 'azul'].includes(kE) ? '✓' : kE === 'er' || kE === 'dev' ? '!' : ''}</span> })()}
                            <span className="er-rec-tx"><b>{(r.codigo || r.id) + '.1'}</b><small title={'Entregable · ' + ((r.actividadGuion && r.actividadGuion.nombre) || r.tipoActividad || 'Actividad de autoaprendizaje')}>{'Entregable · ' + ((r.actividadGuion && r.actividadGuion.nombre) || r.tipoActividad || 'Actividad de autoaprendizaje')}</small></span>
                            {etE && <span className={'er-rec-et ' + kE}>{etE}</span>}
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
      {!auditor && <p className="er-nav-pie">{conteo.pendientes > 0 ? conteo.pendientes + (conteo.pendientes === 1 ? ' recurso espera' : ' recursos esperan') + ' su generación.' : 'Todos los recursos ya se generaron.'}</p>}
    </nav>
  )
}

// Panel «Todos los textos»: cajón sobre la vista previa con todos los campos de la parte activa (lista que envía el iframe). Edita por el mismo camino que el clic.
const CLAVE_TEXTOS = 'praxia.editor.textos'
const CLAVE_LADO = 'praxia.editor.lado'
function CampoTexto({ c, soloLectura, onGuardar, onVer, onBorrador, onEnfocar }) {
  const [v, setV] = useState(c.valor)
  const [foco, setFoco] = useState(false)
  const ta = useRef(null)
  useEffect(() => { if (!foco) setV(c.valor) }, [c.valor, foco])
  useEffect(() => { setV(c.valor) }, [c.valor]) // cambió desde fuera (deshacer, caja de la vista) aunque el campo tenga el foco
  useEffect(() => { const t = ta.current; if (t) { t.style.height = 'auto'; t.style.height = Math.min(t.scrollHeight + 2, 260) + 'px' } }, [v])
  const confirmar = () => { if (soloLectura) return; if (v !== c.valor) onGuardar(c.ruta, v); onBorrador(c.ruta, null) }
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
      <textarea id={'er-tx-' + c.ruta} ref={ta} rows={1} value={v} disabled={soloLectura} onChange={(e) => { const nv = e.target.value; setV(nv); onBorrador(c.ruta, nv === c.valor ? null : nv) }}
        onFocus={() => { setFoco(true); onEnfocar(); if (c.enPantalla) onVer(c.ruta) }}
        onBlur={() => { setFoco(false); confirmar() }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); e.currentTarget.blur() }
          else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setV(c.valor); onBorrador(c.ruta, null); const t = e.currentTarget; setTimeout(() => t.blur(), 0) }
        }} />
      <small className="er-tx-cnt">{v.length} caracteres · {pal} {pal === 1 ? 'palabra' : 'palabras'}</small>
      {!soloLectura && c.original !== undefined && c.valor !== c.original && <button type="button" className="er-tx-orig" onMouseDown={(e) => e.preventDefault()} onClick={() => { setV(c.original); onBorrador(c.ruta, null); onGuardar(c.ruta, c.original) }} title={'Vuelve a decir «' + c.original + '»'}>Volver al original</button>}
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
function ListasEditables({ listas, campos, soloLectura, onGuardar, onVer, onBorrador, onEnfocar, onAgregar, onQuitar, onMover, aviso, colapsadas, onColapsar }) {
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
                lleno={lleno} enMin={enMin} colapsada={!!colapsadas[l.ruta + '|' + i]} onColapsar={() => onColapsar(l.ruta + '|' + i)} soloLectura={soloLectura} onGuardar={onGuardar} onVer={onVer} onBorrador={onBorrador} onEnfocar={onEnfocar}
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
function ElementoLista({ l, i, cs, es, pide, lleno, enMin, colapsada, onColapsar, soloLectura, onGuardar, onVer, onBorrador, onEnfocar, onListo, onPedir, onNo, onQuitar, onMover, onAgregar }) {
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
      {!colapsada && cs.map((c) => <CampoTexto key={c.ruta} c={c} soloLectura={soloLectura} onGuardar={onGuardar} onVer={onVer} onBorrador={onBorrador} onEnfocar={onEnfocar} />)}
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
function CuerpoTextos({ campos, activo = true, soloLectura, onGuardar, onVer, onBorrador, onEnfocar, listas = [], onAgregar, onQuitar, onMover, aviso, estado, cabeza }) {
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
        {conListas && <ListasEditables listas={listas} campos={campos} soloLectura={soloLectura} onGuardar={onGuardar} onVer={onVer} onBorrador={onBorrador} onEnfocar={onEnfocar} aviso={aviso} onAgregar={alAgregar} onQuitar={alQuitar} onMover={alMover} colapsadas={colapsadas} onColapsar={(k) => setColapsadas((p) => ({ ...p, [k]: !p[k] }))} />}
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
              {!cerrada && lista[0].original !== undefined && <p className="er-tx-nota">Son los letreros de la plantilla. El cambio vale solo para este recurso.{lista.some((c) => c.original.includes('#')) && ' El # es un número que pone la plantilla.'}</p>}
              {!cerrada && lista.map((c) => <CampoTexto key={c.ruta} c={c} soloLectura={soloLectura} onGuardar={onGuardar} onVer={onVer} onBorrador={onBorrador} onEnfocar={onEnfocar} />)}
            </section>
          )
  }
}
// Botón de la barra de herramientas que abre el cajón de textos
function BotonTextos({ n, onAbrir }) {
  return (
    <button type="button" className="er-tx-tab" onClick={onAbrir} aria-expanded="false" aria-controls="er-tx-panel" title="Ver y editar todos los textos del recurso">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h10" /></svg>
      Textos ({n})
    </button>
  )
}
// Cajón superpuesto sobre la vista previa
function PanelTextos({ abierto, onCerrar, ...resto }) {
  return (
    <>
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
      <button ref={boton} type="button" aria-label="Más acciones" title="Más acciones" className={'er-b er-mas-btn' + (abierto ? ' on' : '')} aria-haspopup="menu" aria-expanded={abierto} onClick={() => setAbierto(!abierto)}>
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

// Cierra la entrada de «Atrás» que puso el editor, si sigue ahí.
function retirarEntrada() {
  if (!(window.history.state && window.history.state.praxiaEditor)) return
  setTimeout(() => { // primero se desmonta el editor (sus iframes también dejan entradas en el historial)
    if (!(window.history.state && window.history.state.praxiaEditor)) return
    window.addEventListener('popstate', () => ponerHash({ r: '', parte: '', u: '' }), { once: true })
    window.history.back()
  }, 50)
}

// El editor de una unidad sin ningún recurso abierto: el auditor pedagógico ya envió todos sus temas (los vuelve a ver con «Revisar tema») o el diseñador los está cambiando todos.
export function EditorUnidad({ auditor, formacion, unidad, unidades, onUnidad, revisa, onRevisar, onElegir, onCerrar }) {
  const caja = useRef(null)
  useLayoutEffect(() => { caja.current.focus({ preventScroll: true }) }, []) // el foco entra a la ventana sin marcar «Volver»
  useFocoDialogo(caja)
  const [nav, setNav] = useState(() => window.innerWidth > 860)
  const [busqueda, setBusqueda] = useState('')
  const alCerrar = useRef(onCerrar)
  alCerrar.current = onCerrar
  const cerrar = () => { alCerrar.current(); retirarEntrada() }
  useEffect(() => {
    const o = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const tecla = (e) => { if (e.key === 'Escape' && !e.defaultPrevented && !/^(INPUT|TEXTAREA)$/.test((document.activeElement || {}).tagName)) cerrar() }
    const atras = () => { if (!(window.history.state && window.history.state.praxiaEditor)) alCerrar.current() }
    if (!(window.history.state && window.history.state.praxiaEditor)) window.history.pushState({ ...window.history.state, praxiaEditor: true }, '', location.href)
    window.addEventListener('keydown', tecla); window.addEventListener('popstate', atras)
    return () => { document.body.style.overflow = o; window.removeEventListener('keydown', tecla); window.removeEventListener('popstate', atras) }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const enviados = unidad.temas.filter((t) => auditor === 1 && t.estado !== 'con_auditor'), todos = enviados.length === unidad.temas.length
  const ver = (t) => { const abrir = !revisa[t]; onRevisar(t, abrir); if (abrir) setNav(true) }
  return createPortal(
    <div className="er-fondo" ref={caja} tabIndex={-1} role="dialog" aria-modal="true" aria-label={'Unidad ' + unidad.unidad}>
      <div className="er-caja">
        <header className="er-cab">
          <button type="button" className="er-volver" onClick={cerrar} aria-label="Volver a las unidades" title="Volver a las unidades"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M19 12H5M11 6l-6 6 6 6" /></svg><span>Volver</span></button>
          <button type="button" className={'er-navbtn' + (nav ? ' on' : '')} aria-expanded={nav} aria-label="Recursos" title="Recursos de la unidad" onClick={() => setNav(!nav)}><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h10" /></svg><span>Recursos</span></button>
          <div className="er-tt"><b>Unidad {unidad.unidad}</b><span title={unidad.nombre}>{unidad.nombre || 'Unidad ' + unidad.unidad}</span></div>
          <FormacionCurso formacion={formacion} />
        </header>
        <div className={'er-cols' + (nav ? ' nav' : '')}>
          {nav && <ListaRecursos auditor={auditor} unidad={unidad} unidades={unidades} onUnidad={(n) => { if (n !== unidad.unidad) onUnidad(n) }} revisa={revisa} onRevisar={onRevisar} recursos={unidad.recursos} actualId="" filtro="todos" busqueda={busqueda} onBusqueda={setBusqueda} onElegir={onElegir} />}
          <div className="er-main er-uni">
            <section className={'er-uni-caja' + (todos ? ' lista' : '')}>
              <span className="er-uni-ic" aria-hidden="true">{todos ? <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.500L19 7" /></svg> : <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 20l4-1L19 8l-3-3L5 16z" /></svg>}</span>
              <h2>{todos ? (unidad.porLlegar.length ? 'Ya aprobó los temas que le llegaron' : 'Ya aprobó todos los temas de esta unidad') : 'Por ahora no hay recursos para abrir'}</h2>
              <p>{todos ? (unidad.porLlegar.length ? 'Todavía no le ha' + (unidad.porLlegar.length > 1 ? 'n' : '') + ' llegado ' + listaTemas(unidad.porLlegar) + '. ' : '') + 'Si quiere volver a mirar un tema, ábralo y elija el recurso en la lista.' : unidad.recursos.some((r) => sinPublicar(r.auditoria)) ? 'El diseñador los está modificando o le falta publicarlos. Podrá abrirlos cuando termine.' : 'El diseñador los está modificando. Podrá abrirlos cuando termine.'}</p>
              {enviados.length > 0 && (
                <ul>{enviados.map((t) => (
                  <li key={t.tema}>
                    <div><b>Tema {t.tema}</b><span>{t.total} {t.total === 1 ? 'recurso' : 'recursos'}</span></div>
                    <button type="button" className="er-b" aria-expanded={!!revisa[t.tema]} aria-label={(revisa[t.tema] ? 'Ocultar el Tema ' : 'Revisar el Tema ') + t.tema} onClick={() => ver(t.tema)}>{revisa[t.tema] ? 'Ocultar' : 'Revisar tema'}</button>
                  </li>
                ))}</ul>
              )}
            </section>
          </div>
        </div>
      </div>
    </div>,
    document.body
  )
}

// `auditor`: lo abre un auditor (1 = pedagógico, 2 = de calidad). La misma vista, con el guion al lado, pero solo puede corregir textos (con `soloLectura`, ni eso): sin imágenes, listas, menú de acciones ni modo «Editar» del guion; descarga todo en un solo HTML (nunca .h5p); aprueba o pide correcciones en la franja de PanelAuditoria.
// Un auditor abre una unidad a la vez: `unidad` es la abierta; `unidades`, las que tiene; onUnidad(n) pasa a otra, y `revisa` y onRevisar(tema, abrir) son los temas ya enviados que volvió a abrir.
export default function EditorRecurso({ curso = '', unidad = null, unidades = [], onUnidad, revisa, onRevisar, auditor = false, formacion = null, respondeAuditor = false, conAuditoria = false, filtroInicial = '', proyecto, propietario, soloLectura = false, recurso, recursos = [], puedePublicar, onAprobar, onRegenerar, onRegenerarVarios, onQuitarCola, actividadPedida, parteInicial = '', onParte, onElegir, onCerrar, onActualizar }) {
  const [confirmarBase, dialogo] = useConfirmar()
  const preguntando = useRef(false) // no se abre una segunda confirmación encima de otra: dejaría la primera sin respuesta
  const confirmar = useCallback(async (opciones) => {
    if (preguntando.current) return false
    preguntando.current = true
    try { return await confirmarBase(opciones) } finally { preguntando.current = false }
  }, [confirmarBase])
  const [veGestion, setVeGestion] = useState(false) // quien ve «Plantillas HTML» abre la plantilla ahí; el resto, la vista pública
  const [puedeGenerar, setPuedeGenerar] = useState(false) // permiso recursos.generar: regenerar y generar lo que falta lo exigen en el servidor
  useEffect(() => { apiBase('GET', '/auth/yo').then((y) => { setVeGestion(!!(y && y.permisos && y.permisos.includes('plantillas.ver'))); setPuedeGenerar(!!(y && y.permisos && y.permisos.includes('recursos.generar'))) }).catch(() => {}) }, [])
  const raiz = useRef(null)
  const actual = recursos.find((x) => x.id === recurso.id) || recurso
  const actualRef = useRef(actual)
  actualRef.current = actual
  const actVideo = !!actual.actividadVideo // la actividad de un video: sin recurso ni bibliografía
  const publicandoAhora = !!actual.publicando && !actual.publicandoSinRespuesta
  const sinGenerar = pasaSinPlantillas(actual) && !actVideo && actual.estado === 'PENDIENTE' && !actual.publicando // curso que pasa sin plantillas: espera la suya
  // Quién puede cambiar la variante de este recurso (sin mirar su estado): lo usan el menú y los avisos.
  const puedeVariante = puedePublicar && puedeGenerar && !!onActualizar && !soloLectura && !actVideo && /-(PRES|T\d+-R\d+)$/.test(actual.codigo || '')
  const puedeVarianteAct = puedePublicar && puedeGenerar && !!onActualizar && !soloLectura && !!(actual.tieneActividad || actual.aplicaActividad || actual.sinPlantillaActividad) && /-T\d+-R\d+$/.test(actual.codigo || '')
  // En un curso que pasa sin plantillas se elige aquí mismo la del recurso, o la de su actividad.
  const puedeElegir = puedePublicar && puedeGenerar && !!onActualizar && !soloLectura && pasaSinPlantillas(actual)
  // Mientras se regenera, espera en la cola o se publica, el contenido cambiará o ya está en manos de n8n: no se edita ni se guarda (el servidor también lo rechaza).
  const bloqueado = actual.estado === 'EN_PROCESO' || !!actual.enColaRegenerar || publicandoAhora
  const porSubir = !auditor && !soloLectura && !!faltaPublicar(actual) // lo guardado no es lo que está publicado
  const lecturaRef = useRef(false)
  lecturaRef.current = soloLectura || bloqueado
  const api = useCallback((metodo, ruta, cuerpo) => apiBase(metodo, conPropietario(ruta, propietario), cuerpo), [propietario])
  const [estado, setEstado] = useState('cargando') // cargando | listo | error
  const [error, setError] = useState('')
  const [pagina, setPagina] = useState(null) // { html, token } de la vista; cada página nueva va en un iframe nuevo
  const [activo, setActivo] = useState(!soloLectura || !!auditor)
  const [sucio, setSucio] = useState(false)
  const [msg, setMsg] = useState(null) // { tipo: 'ok' | 'bad' | 'warn', texto }
  const textoMsg = msg ? (puedeVariante && msg.textoConPermiso) || msg.texto : '' // los permisos pueden llegar después del aviso
  const [sinPlantilla, setSinPlantilla] = useState('') // nombre de la plantilla del recurso cuando no se pudo pintar nada porque ya no existe (404)
  useEffect(() => { // los avisos de éxito (flotantes) se cierran solos; los de alerta o error se quedan hasta cerrarlos
    if (!msg || msg.tipo !== 'ok') return undefined
    const t = setTimeout(() => setMsg((m) => (m === msg ? null : m)), 8000)
    return () => clearTimeout(t)
  }, [msg])
  const [ocupado, setOcupado] = useState('')
  const [navAbierta, setNavAbierta] = useState(() => typeof window === 'undefined' || window.innerWidth > 860) // en pantallas angostas la lista de recursos se abre a demanda
  // Filtro y búsqueda de la lista viven aquí: se conservan al ocultarla y los usan «anterior / siguiente».
  const [filtroPuesto, setFiltro] = useState(() => filtroInicial || (recursos.some((r) => r.estado !== 'PENDIENTE' || r.enCola) ? 'con' : 'todos')) // con = los que ya tienen algo que ver; revisar; todos; devueltos, auditoria y aprobados, con lo enviado al auditor
  const filtro = filtroVigente(recursos, filtroPuesto)
  const [busqueda, setBusqueda] = useState('')
  const [parte, setParte] = useState(() => partePropia(actual)) // parte abierta: recurso | actividad | bibliografia
  const [partesDisp, setPartesDisp] = useState(() => [partePropia(actual)])
  const ref = useRef(refVacio(!soloLectura, partePropia(actual)))
  const [partesCargando, setPartesCargando] = useState([]) // pestañas cuya plantilla todavía no llega
  const cajaRef = useRef(CAJA_CERRADA) // caja de la vista: el iframe avisa en cada tecla, así Praxia siempre tiene el texto
  const panelRef = useRef(null) // { parte, ruta, valor }: lo que se escribe en un campo del panel y todavía no se aplicó
  const [borrador, setBorrador] = useState(false)
  const hayPendiente = () => ref.current.sucias.size > 0 || (cajaRef.current.abierta && cajaRef.current.cambio) || !!panelRef.current
  const verBorrador = () => setBorrador((cajaRef.current.abierta && cajaRef.current.cambio) || !!panelRef.current)
  const [, setVersionListas] = useState(0) // repinta lo que se lee de ref (listas, historia)
  // Plantilla de la pestaña abierta (para «Abrir la plantilla usada»): la del recurso o la de su actividad / bibliografía.
  const plantillaVista = parte === 'recurso' ? actual.plantilla : ((ref.current.partes || {})[parte] || {}).plantilla || null
  const marco = useRef(null)
  const devolverFoco = useRef(false) // el foco estaba en la vista al repintar: pasa al iframe nuevo
  const [campos, setCampos] = useState([]) // lista de textos de la parte activa (la envía el iframe)
  const [textosAbierto, setTextosAbierto] = useState(() => { try { return localStorage.getItem(CLAVE_TEXTOS) === '1' } catch { return false } })
  const estadoTextos = useEstadoTextos()
  const [ladoVista, setLadoVista] = useState(() => { try { return localStorage.getItem(CLAVE_LADO) === 'textos' ? 'textos' : 'guion' } catch { return 'guion' } })
  const cambiarLado = (v) => { setLadoVista(v); try { localStorage.setItem(CLAVE_LADO, v) } catch { /* sin almacenamiento */ } }
  const abrirTextos = (v) => { setTextosAbierto(v); try { localStorage.setItem(CLAVE_TEXTOS, v ? '1' : '0') } catch { /* sin almacenamiento */ } }
  const marcoMapa = useRef(null) // iframe oculto con el contenido marcado
  const marcadaRef = useRef(null)
  const ediciones = useRef({}) // contador de ediciones por parte: un cambio de lista no se revierte solo si hubo ediciones después
  const versiones = useRef({ actualizadoEn: '', partes: {} }) // versión que se cargó o se guardó por última vez (control de versión del PUT)
  const reloj = useRef(null) // repintado programado
  const relojMapa = useRef(null) // respaldo para armar el mapa si la vista no avisa que está lista
  const colaImg = useRef(Promise.resolve()) // los PUT de la imagen principal van en orden
  const guardando = useRef(null) // promesa del guardado en curso
  const huellaGuardada = useRef(null) // del último guardado de un auditor
  const msgAlCargar = useRef(null)
  const cargadoId = useRef(null) // recurso cuyo contenido ya se cargó
  const [marcada, setMarcada] = useState(null) // { parte, html, token } de la página marcada que se está mapeando
  const parteDeseada = useRef(parteInicial) // parte a abrir al terminar de cargar (la de la dirección, o la que se tenía al recargar la versión nueva)
  const versionCargada = useRef(null) // { id, fecha } del recurso que se cargó (para detectar una regeneración nueva)
  const [recarga, setRecarga] = useState(0)
  const [hayNueva, setHayNueva] = useState(false) // hay una versión nueva del recurso y la persona tiene cambios sin guardar
  const hayNuevaRef = useRef(false)
  hayNuevaRef.current = hayNueva
  const sinAntes = useRef({ id: null, valor: false })
  const [, setSinTick] = useState(0)
  // Con el contenido ya cargado no se descarga aunque la lista cambie. Si no lo tenía y se está generando (la lista lo marca por adelantado), sigue «sin contenido».
  const sinContenido = cargadoId.current !== recurso.id && (actual.conContenido === false || (sinAntes.current.id === recurso.id && sinAntes.current.valor && actual.estado === 'EN_PROCESO'))
  sinAntes.current = { id: recurso.id, valor: sinContenido }
  const imgUrlRef = useRef('') // imagen guardada del recurso (la vista previa la usa en lugar de IMAGEN_EJEMPLO)
  const pintadaImg = useRef('')
  const [imgHayNueva, setImgHayNueva] = useState(false)
  const [imgEstado, setImgEstado0] = useState(null)
  const setImgEstado = (items, hay) => { setImgEstado0(items); if (hay !== undefined) setImgHayNueva(hay) }
  // // items que reporta la vista previa sobre la carga de sus imágenes (null = aún sin reporte)
  const [dlgImg, setDlgImg] = useState(null) // null = cerrado; texto = enlace que se está escribiendo
  const [dlgImgRuta, setDlgImgRuta] = useState('') // '' = imagen principal del recurso; si no, ruta del campo del contenido cuya imagen se cambia
  const [dlgImgOpciones, setDlgImgOpciones] = useState([]) // campos de imagen vacíos entre los que elegir (clic en una «Imagen pendiente»): [{ ruta, texto }]
  const [dlgEnf, setDlgEnf] = useState({ x: 50, y: 50 }) // punto de enfoque (% de object-position) de la imagen del diálogo; 50,50 = centro
  const [verDoc, setVerDoc] = useState(null) // { url, titulo }: PDF que la vista previa pidió mostrar (mensaje «ver_documento»)
  const [cajaImg, setCajaImg] = useState(null) // { ancho, alto } del último cuadro de imagen pulsado en la vista (mensaje «imagen_caja»); da la forma del marco de encuadre
  const [imgNat, setImgNat] = useState(null) // tamaño natural de la imagen del diálogo
  const marcoEnc = useRef(null)
  const arrEnc = useRef(null)
  // Abre el diálogo de imagen: el campo muestra el enlace sin el token #enfoque y el enfoque va aparte.
  const dlgInicial = useRef(null) // cómo estaba el diálogo al abrirlo: { img, x, y }
  const abrirDlgImg = (url) => { const u = typeof url === 'string' ? url : ''; const enf = leerEnfoque(u) || { x: 50, y: 50 }; dlgInicial.current = { img: quitarEnfoque(u), x: enf.x, y: enf.y }; setDlgEnf(enf); setImgNat(null); setDlgImg(quitarEnfoque(u)) }
  const [bancoAbierto, setBancoAbierto] = useState(false) // selector de fotos del banco sobre el panel de la imagen
  const ruta = '/proyectos/' + encodeURIComponent(proyecto) + '/pipeline/recursos/' + encodeURIComponent(recurso.id) + '/contenido'

  // Imágenes con dirección que ya no abre (las revisa el servidor): cuentan como faltantes. Si no se puede saber, no se dice nada.
  const [rotas, setRotas] = useState(() => new Set())
  useEffect(() => {
    let vivo = true
    setRotas(new Set())
    if (estado === 'listo') api('GET', ruta.replace(/contenido$/, 'imagenes-rotas')).then((r) => { if (vivo && r && Array.isArray(r.rotas)) setRotas(new Set(r.rotas)) }).catch(() => {})
    return () => { vivo = false }
  }, [estado, ruta, recarga])

  const enviar = useCallback((m) => { try { marco.current && marco.current.contentWindow.postMessage({ fuente: 'praxia-editor', ...m }, '*') } catch { /* iframe aún sin cargar */ } }, [])
  const tocar = useCallback((k) => { ediciones.current[k] = (ediciones.current[k] || 0) + 1 }, [])
  const anotar = useCallback((k, entrada) => { const h = ref.current.historia[k] || (ref.current.historia[k] = []); h.push(entrada); if (h.length > 100) h.shift() }, [])
  // Una parte está «sucia» si es distinta de lo guardado (deshacer hasta el principio la deja limpia).
  const marcarCambio = useCallback((k) => {
    const r = ref.current; tocar(k)
    if (parteLimpia(r.partes[k])) r.sucias.delete(k); else r.sucias.add(k)
    setSucio(r.sucias.size > 0); setVersionListas((n) => n + 1)
  }, [tocar])
  const cambiarTexto = useCallback((k, rutaCampo, valor) => { // true si el texto quedó (o ya estaba) con ese valor
    const r = ref.current, p = r.partes[k]
    if (!p) return false
    const antes = leerRuta(p.contenido, rutaCampo)
    if (antes === valor) return true
    if (typeof antes !== 'string' || !ponerRuta(p.contenido, rutaCampo, valor)) return false
    if (cambiaParrafos(antes, valor) && r.mapas[k]) r.mapas[k] = undefined // el mapa se recalcula al repintar
    anotar(k, { tipo: 'texto', ruta: rutaCampo, antes }); marcarCambio(k)
    return true
  }, [anotar, marcarCambio])
  const cambiarContenido = (k, hacer, extra) => {
    const p = ref.current.partes[k]
    const entrada = { tipo: 'todo', antes: JSON.stringify(p.contenido), ...extra }
    hacer(p)
    if (JSON.stringify(p.contenido) !== entrada.antes) anotar(k, entrada)
    marcarCambio(k)
    return entrada
  }
  const refrescarCampos = useCallback(() => {
    const p = ref.current.partes[ref.current.parte]
    if (!p) return
    setCampos((l) => l.filter((c) => typeof leerRuta(p.contenido, c.ruta) === 'string').map((c) => { const v = leerRuta(p.contenido, c.ruta); return v === c.valor ? c : { ...c, valor: v, largo: v.length } }))
  }, [])
  const mandarTexto = useCallback((rutaCampo, valor) => {
    if (ref.current.vistaLista) enviar({ tipo: 'actualizar', ruta: rutaCampo, valor })
    else ref.current.porEnviar.set(rutaCampo, valor)
  }, [enviar])
  // Mapa exacto de textos en un iframe oculto: una sola vez por parte (no cambia al editar textos).
  const armarMapa = useCallback(() => {
    clearTimeout(relojMapa.current)
    const r = ref.current
    const p = r.partes[r.parte]
    if (!p) return
    const url = imagenVista(r.parte, p, imgUrlRef.current)
    const enCurso = !!(marcadaRef.current && marcadaRef.current.parte === r.parte)
    // undefined = nunca; null = pendiente (si al volver a esta parte no hay un mapeo en curso, se recalcula); false = la plantilla dio error de JS (no se reintenta); array = listo
    if (r.mapas[r.parte] === undefined || (r.mapas[r.parte] === null && !enCurso)) {
      r.mapas[r.parte] = null
      try {
        const mk = editorMarcas() && editorMarcas().marcar(p.contenido)
        if (mk && mk.rutas.length) { const tm = 'm' + (++secToken); setMarcada({ parte: r.parte, token: tm, html: armarPagina(p.esqueleto, mk.contenido, p.titulo, r.formacion, false, url, { rutas: mk.rutas }, tm) }) }
        else { r.mapas[r.parte] = false; r.pendiente = null } // sin marcas no hay comprobación del repintado
      } catch { r.mapas[r.parte] = false; r.pendiente = null /* sin mapa: queda la comparación por texto */ }
    }
  }, [])
  // Una parte tal como está ahora, sin editor: es lo que se compara con las capturas del auditor. Cambia de identidad cada vez que se repinta.
  const paginaSola = useCallback((k) => { const r = ref.current, p = r.partes[k]; return p ? armarPagina(p.esqueleto, p.contenido, p.titulo, r.formacion, false, imagenVista(k, p, imgUrlRef.current), null, 'capturas') : '' }, [pagina, partesDisp, partesCargando]) // eslint-disable-line react-hooks/exhaustive-deps
  // conservar: es la misma parte (no se vacía la lista de textos). remapear: cambió la estructura y el mapa por marcas se calcula de nuevo.
  const pintar = useCallback((activoAhora, { remapear = false, conservar = false } = {}) => {
    const r = ref.current
    const p = r.partes[r.parte]
    if (!p) return
    clearTimeout(reloj.current)
    const caja = cajaRef.current
    if (caja.abierta && caja.cambio) cambiarTexto(r.parte, caja.ruta, caja.valor) // la página se reemplaza: lo escrito en la caja pasa antes al JSON
    cajaRef.current = CAJA_CERRADA
    verBorrador()
    const url = imagenVista(r.parte, p, imgUrlRef.current)
    pintadaImg.current = url
    setImgEstado(null)
    if (!conservar) setCampos([]) // la lista de textos es de la parte que se pinta: la de la parte anterior no debe verse
    r.vistaLista = false; r.porEnviar.clear(); r.eco = null
    r.tokenVista = 't' + (++secToken)
    devolverFoco.current = !!marco.current && document.activeElement === marco.current
    setPagina({ token: r.tokenVista, html: armarPagina(p.esqueleto, p.contenido, p.titulo, r.formacion, activoAhora, url, null, r.tokenVista, r.posiciones[r.parte] || null) })
    if (remapear) {
      r.mapas[r.parte] = undefined
      if (marcadaRef.current && marcadaRef.current.parte === r.parte) { marcadaRef.current = null; setMarcada(null) }
    }
    clearTimeout(relojMapa.current)
    relojMapa.current = setTimeout(armarMapa, 2500) // normalmente se arma al decir «listo» la vista visible: así no compiten al abrir
  }, [armarMapa, cambiarTexto]) // eslint-disable-line react-hooks/exhaustive-deps
  const programarPintado = useCallback((ms) => {
    clearTimeout(reloj.current)
    reloj.current = setTimeout(() => {
      if (cajaRef.current.abierta) { programarPintado(Math.max(ms, 400)); return } // nunca se repinta debajo de una caja abierta
      pintar(ref.current.activo, { conservar: true })
    }, ms)
  }, [pintar]) // eslint-disable-line react-hooks/exhaustive-deps
  // Aplica al JSON lo escrito y aún sin aplicar (caja de la vista y campo del panel). Es síncrono: no espera respuesta del iframe.
  const confirmarBorradores = useCallback(() => {
    const r = ref.current
    const caja = cajaRef.current, panel = panelRef.current
    cajaRef.current = CAJA_CERRADA; panelRef.current = null
    if (caja.abierta) {
      if (caja.cambio) { cambiarTexto(r.parte, caja.ruta, caja.valor); r.eco = { ruta: caja.ruta, valor: caja.valor } } // el iframe responderá con este valor: es un eco, no un cambio nuevo
      enviar({ tipo: 'confirmar_caja' })
    }
    if (panel) { cambiarTexto(panel.parte, panel.ruta, panel.valor); if (panel.parte === r.parte) mandarTexto(panel.ruta, panel.valor) }
    setBorrador(false)
    refrescarCampos()
  }, [cambiarTexto, enviar, mandarTexto, refrescarCampos])
  useEffect(() => () => { clearTimeout(reloj.current); clearTimeout(relojMapa.current) }, [])

  useEffect(() => {
    let vivo = true
    if (!parteDeseada.current) parteDeseada.current = parteInicial // al elegir desde el hijo «Entregable» llega 'actividad'
    const propia = partePropia(actualRef.current)
    setEstado('cargando'); setError(''); setSucio(false); setMsg(null); setPagina(null); setParte(propia); setPartesDisp([propia]); setPartesCargando([]); setHayNueva(false); setSinPlantilla('')
    setMarcada(null); setCampos([]); setBorrador(false)
    clearTimeout(reloj.current); clearTimeout(relojMapa.current)
    ref.current = refVacio(!soloLectura && (auditor ? activo : ref.current.activo), propia) // nada del recurso anterior debe seguir vivo; conserva «Editar con clic»
    ediciones.current = {}; cajaRef.current = CAJA_CERRADA; panelRef.current = null; marcadaRef.current = null; versionCargada.current = null
    if (sinContenido) { setEstado('sinContenido'); return () => { vivo = false } }
    ;(async () => {
      try {
        const base = RUTA_API.replace(/\/api$/, '') + '/plantillas-html/'
        const noExiste = new Set() // plantillas que el servidor respondió 404
        const bajar = (nombre) => fetch(base + encodeURIComponent(nombre) + '.html').then((r) => { if (r.status === 404) noExiste.add(nombre); return r.ok ? r.text() : null }).catch(() => null)
        const bajarEsquema = (nombre) => fetch(base + encodeURIComponent(nombre) + '.schema.json?ejemplo=1', { signal: AbortSignal.timeout(5000) }).then((r) => (r.ok ? r.json() : null)).catch(() => null) // sin esquema publicado: null
        const prevista = actualRef.current[propia === 'actividad' ? 'actividadPlantilla' : 'plantilla']
        const previa = prevista ? bajar(prevista) : null // la plantilla se pide a la vez que el contenido
        const c = await api('GET', ruta)
        if (!vivo) return
        const fuentes = c.actividadVideo ? {} : { recurso: c }
        for (const k of ['actividad', 'bibliografia']) if (c[k] && c[k].plantilla && c[k].contenido) fuentes[k] = c[k]
        let disp = Object.keys(fuentes)
        const primera = disp[0], plantilla = primera && fuentes[primera].plantilla // la que manda: la del recurso o, de un video, la de su actividad
        if (!plantilla) throw new Error((c.actividadVideo ? 'La actividad de este video' : 'Este recurso') + ' no tiene plantilla registrada.')
        const faltan = []
        let pintado = false
        versionCargada.current = { id: recurso.id, fecha: String(c.actualizadoEn || '') }
        versiones.current = { actualizadoEn: c.actualizadoEn || '', partes: { recurso: c.editadoEn || '', actividad: c.actividadEditadoEn || '', bibliografia: c.bibliografiaEditadoEn || '' } }
        ref.current.formacion = c.formacion || null
        ref.current.parte = fuentes[parteDeseada.current] ? parteDeseada.current : primera
        parteDeseada.current = ''
        setParte(ref.current.parte); setPartesDisp(disp); setPartesCargando(disp)
        const llego = (k, html, fotos, ejemplo) => {
          if (!vivo) return
          const r = ref.current, x = fotos ? { ...fuentes[k], contenido: fotos.contenido } : fuentes[k]
          if (html === null) {
            disp = disp.filter((y) => y !== k)
            faltan.push(k === 'recurso' ? 'del recurso' : k === 'actividad' ? 'de la actividad' : 'de la bibliografía')
          } else {
            r.partes[k] = { plantilla: x.plantilla, contenido: x.contenido, guardado: JSON.stringify(x.contenido), principalGuardada: urlPrincipal(x.contenido), esqueleto: html, titulo: (x.contenido && x.contenido.titulo) || c.titulo, fotosAgregadas: (fotos && fotos.agregados) || 0, ejemplo: ejemplo || null }
            if (k !== 'recurso') r.partes[k].imagenUrl = typeof x.imagen_url === 'string' ? x.imagen_url : (x.contenido && x.contenido.imagen_url) || ''
          }
          setPartesDisp(disp); setPartesCargando((l) => l.filter((y) => y !== k))
          if (!pintado && html === null && r.parte === k && disp.length) r.parte = disp[0]
          if (!pintado && r.partes[r.parte]) {
            pintado = true; cargadoId.current = recurso.id
            setParte(r.parte); if (onParte) onParte(r.parte)
            pintar(r.activo)
            setEstado('listo')
            if (msgAlCargar.current) { setMsg(msgAlCargar.current); msgAlCargar.current = null }
          } else if (pintado && k === parteDeseada.current && r.partes[k]) { parteDeseada.current = ''; cambiarParte(k) } // se pidió antes de que llegara
        }
        const principal = async () => (previa && plantilla === prevista ? await previa : null) ?? (await bajar(plantilla))
        await Promise.all(disp.map(async (k) => {
          const x = fuentes[k]
          const [html, publicado] = await Promise.all([k === primera ? principal() : bajar(x.plantilla), k === 'bibliografia' ? null : bajarEsquema(x.plantilla)])
          const esquema = publicado && publicado.esquema
          llego(k, html, vivo && html !== null && esquema && !auditor ? await completarFotos(html, x.contenido, esquema, (x.contenido && x.contenido.titulo) || c.titulo, c.formacion) : null, publicado && publicado.ejemplo)
        }))
        if (!vivo) return
        if (!pintado) throw Object.assign(new Error('No se pudo cargar la plantilla ' + plantilla.toUpperCase() + '. Revise la conexión y vuelva a abrir el recurso.'), noExiste.has(plantilla) ? { sinPlantilla: plantilla } : {})
        if (faltan.length) setMsg({ tipo: 'warn', texto: 'No se encontró la plantilla ' + faltan.join(' ni ') + ': esa parte no se puede editar aquí.',
          ...(faltan.length === 1 && faltan[0] === 'del recurso' && noExiste.has(c.plantilla) ? { textoConPermiso: 'La plantilla del recurso (' + c.plantilla.toUpperCase() + ') ya no existe: esa parte no se puede ver aquí. Use «Más acciones › Cambiar variante» para elegir otra.' } : {}) })
      } catch (e) {
        if (!vivo) return
        if (e && e.estado === 404 && actualRef.current.estado === 'EN_PROCESO') { sinAntes.current = { id: recurso.id, valor: true }; setSinTick((n) => n + 1); return }
        setSinPlantilla((e && e.sinPlantilla) || '')
        setError(textoError(e, 'No se pudo abrir el editor')); setEstado('error')
      }
    })()
    return () => { vivo = false }
  }, [ruta, pintar, sinContenido, recarga]) // eslint-disable-line react-hooks/exhaustive-deps

  marcadaRef.current = marcada
  useLayoutEffect(() => {
    if (!devolverFoco.current || !marco.current) return
    devolverFoco.current = false
    marco.current.focus({ preventScroll: true })
  }, [pagina])
  const enviarMapa = () => {
    const m = ref.current.mapas[ref.current.parte]
    if (m) enviar({ tipo: 'mapa', entradas: m, token: ref.current.tokenVista })
  }
  const enviarModo = () => enviar({ tipo: 'modo', activo: !!ref.current.activo && !lecturaRef.current, soloTextos: !!auditor })
  // Si la edición se desactiva, primero se aplica lo escrito (antes de mandar el modo apagado).
  useEffect(() => { if (lecturaRef.current) confirmarBorradores(); else if (auditor) ref.current.activo = activo; enviarModo() }, [bloqueado, soloLectura]) // eslint-disable-line react-hooks/exhaustive-deps
  const deshacerRef = useRef(() => {})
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
            confirmarBorradores() // lo que se esté escribiendo cuenta como edición posterior
            if ((ediciones.current[k] || 0) !== pen.edicion) { // hubo ediciones después de la operación: revertir devolvería el contenido anterior y pisaría esos textos
              setMsg({ tipo: 'warn', texto: 'Esta plantilla no admite esa cantidad de elementos. No se deshizo el cambio automáticamente (hay textos editados después): ajuste la lista a mano antes de guardar.' })
              return
            }
            r.partes[k].contenido = JSON.parse(pen.entrada.antes)
            const h = r.historia[k] || [], i = h.indexOf(pen.entrada)
            if (i >= 0) h.splice(i, 1)
            marcarCambio(k)
            setMsg({ tipo: 'warn', texto: 'Esta plantilla no admite esa cantidad. Se deshizo el cambio.' })
            if (k === r.parte) { refrescarCampos(); pintar(r.activo, { remapear: true, conservar: true }) }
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
      const r = ref.current, pv = r.partes[r.parte]
      if (d.tipo === 'edicion') {
        cajaRef.current = d.abierta ? { abierta: true, ruta: String(d.ruta || ''), valor: String(d.valor ?? ''), cambio: !!d.cambio } : CAJA_CERRADA
        if (d.abierta && !d.cambio) r.eco = null // caja recién abierta
        verBorrador()
        return
      }
      if ((d.tipo === 'listo' || d.tipo === 'lista') && Array.isArray(d.campos)) {
        setCampos(d.campos.filter((c) => c && typeof c.ruta === 'string').map((c) => { const v = pv ? leerRuta(pv.contenido, c.ruta) : undefined; return typeof v === 'string' ? { ...c, valor: v, largo: v.length } : c })) // los valores salen del JSON de Praxia
      }
      if (d.tipo === 'listo') {
        r.vistaLista = true
        for (const rc of r.porEnviar.keys()) { const v = pv ? leerRuta(pv.contenido, rc) : undefined; if (typeof v === 'string') enviar({ tipo: 'actualizar', ruta: rc, valor: v }) }
        r.porEnviar.clear()
        enviarMapa(); enviarModo(); armarMapa(); return
      }
      if (d.tipo === 'lista') return
      if (d.tipo === 'posicion') { if (Array.isArray(d.puntos) && Array.isArray(d.clics)) r.posiciones[r.parte] = { puntos: d.puntos, clics: d.clics }; return }
      if (d.tipo === 'deshacer') { deshacerRef.current(); return }
      if (d.tipo === 'repintar') { programarPintado(0); return } // la plantilla repite el texto en otro lugar y ahí quedó el viejo
      if ((lecturaRef.current || auditor) && d.tipo === 'imagen_clic') return
      if (d.tipo === 'campo' && typeof d.ruta === 'string' && typeof d.valor === 'string') {
        if (!pv) return
        if (d.origen !== 'panel') { // «panel» es la respuesta a un «actualizar»: puede traer un valor viejo y no se escribe
          if (r.eco && r.eco.ruta === d.ruta && r.eco.valor === d.valor) r.eco = null // ya lo aplicó confirmarBorradores (y quizá ya se deshizo)
          else {
            if (lecturaRef.current && leerRuta(pv.contenido, d.ruta) !== d.valor) return
            if (!cambiarTexto(r.parte, d.ruta, d.valor)) return
            refrescarCampos(); setMsg(null)
          }
        }
        if (!d.parchado) programarPintado(d.origen === 'panel' ? 800 : 150) // no se pudo cambiar en pantalla: se vuelve a pintar con el JSON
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
      } else if (d.tipo === 'sin_campo') setMsg({ tipo: 'warn', texto: 'Ese texto no se puede cambiar por separado: la plantilla lo arma con otros datos del recurso.' })
    }
    window.addEventListener('message', alMensaje)
    return () => window.removeEventListener('message', alMensaje)
  }, [pintar])

  // Edición desde el panel: mismo camino que el clic (JSON de la parte + marca de cambios sin guardar); se avisa al iframe para que lo cambie en pantalla.
  const editarCampo = (rutaCampo, valor) => {
    if (lecturaRef.current) return
    if (panelRef.current && panelRef.current.ruta === rutaCampo) panelRef.current = null
    if (!cambiarTexto(ref.current.parte, rutaCampo, valor)) return
    setMsg(null); refrescarCampos(); mandarTexto(rutaCampo, valor); verBorrador()
  }
  const anotarBorrador = (rutaCampo, valor) => {
    const k = ref.current.parte, p = panelRef.current
    if (valor === null) { if (p && p.ruta === rutaCampo) panelRef.current = null }
    else {
      if (p && (p.ruta !== rutaCampo || p.parte !== k)) cambiarTexto(p.parte, p.ruta, p.valor) // quedó de otro campo: no se pisa
      panelRef.current = { parte: k, ruta: rutaCampo, valor }
    }
    verBorrador()
  }
  const alEnfocarCampo = () => { if (cajaRef.current.abierta || panelRef.current) confirmarBorradores() } // lo de la caja se aplica antes de escribir en el panel
  const resaltarCampo = (rutaCampo) => enviar({ tipo: 'resaltar', ruta: rutaCampo })
  // ---- Listas del contenido. Cada operación trabaja sobre una copia; si es válida reemplaza el JSON de la parte activa, marca sucio y repinta con el mapa
  // recalculado. Ese cálculo (iframe oculto) cuenta los errores de JS de la plantilla: si hay y antes no los había, se restaura el JSON anterior y se avisa.
  const cambiarLista = (op) => {
    if (lecturaRef.current || !ref.current.partes[ref.current.parte]) return { ok: false, error: 'No se puede editar.' }
    confirmarBorradores()
    const r = ref.current, k = r.parte
    const copia = JSON.parse(JSON.stringify(r.partes[k].contenido))
    const res = op(copia, { esEditable: editorMarcas() && editorMarcas().esEditable })
    if (!res.ok) { setMsg({ tipo: 'warn', texto: res.error }); return res }
    const mapaOk = Array.isArray(r.mapas[k])
    const entrada = cambiarContenido(k, (x) => { x.contenido = copia })
    r.pendiente = { parte: k, entrada, edicion: ediciones.current[k] || 0, mapaOk }
    setMsg(null); refrescarCampos()
    pintar(r.activo, { remapear: true, conservar: true })
    return res
  }
  // API para el panel: listasContenido (cada una { ruta, etiqueta, n, min, max, tipo, plantillaElemento }), agregarEnLista(ruta, indice?), quitarDeLista(ruta, indice), moverEnLista(ruta, indice, delta)
  const parteActual = ref.current.partes[ref.current.parte]
  const listasContenido = estado === 'listo' && parteActual && !auditor ? listasDe(parteActual.contenido, { esEditable: editorMarcas() && editorMarcas().esEditable }) : []
  const agregarEnLista = (rutaLista, indice) => cambiarLista((c, o) => agregarElemento(c, rutaLista, indice, o))
  const quitarDeLista = (rutaLista, indice) => cambiarLista((c, o) => quitarElemento(c, rutaLista, indice, o))
  const moverEnLista = (rutaLista, indice, delta) => cambiarLista((c, o) => moverElemento(c, rutaLista, indice, delta, o))
  const cambiarParte = (k) => {
    if (k === ref.current.parte || !ref.current.partes[k]) return
    confirmarBorradores()
    parteDeseada.current = ''
    ref.current.parte = k; setParte(k); if (onParte) onParte(k); pintar(ref.current.activo)
  }
  const cambiarModo = (v) => {
    if (!v) confirmarBorradores()
    ref.current.activo = v; setActivo(v)
    enviar({ tipo: 'modo', activo: v, soloTextos: !!auditor })
  }
  // La imagen principal se guarda aparte (al publicar se manda la del recurso): se iguala a la del contenido.
  const igualarPrincipal = (parteImg, id, valor, r = ref.current) => {
    colaImg.current = colaImg.current.catch(() => {}).then(() => api('PUT', '/proyectos/' + encodeURIComponent(proyecto) + '/pipeline/recursos/imagen', { recursoId: id, imagenUrl: valor, parte: parteImg }))
      .then(() => { if (parteImg === 'actividad') { if (r.partes.actividad) r.partes.actividad.imagenUrl = valor } else setImgGuardada((g) => ({ ...g, [id]: valor })) })
    return colaImg.current
  }
  const deshacer = () => {
    if (lecturaRef.current) return
    const aMedias = (cajaRef.current.abierta && cajaRef.current.cambio) || !!panelRef.current
    confirmarBorradores()
    if (aMedias) { setMsg({ tipo: 'ok', texto: 'Se aplicó lo que estaba escribiendo. Para quitarlo, pulse «Deshacer» otra vez.' }); return } // si no, lo recién escrito desaparecería
    const r = ref.current, k = r.parte, p = r.partes[k]
    const e = p && r.historia[k] && r.historia[k].pop()
    if (!e) return
    r.pendiente = null
    if (e.tipo === 'texto') {
      const ahora = leerRuta(p.contenido, e.ruta)
      if (ponerRuta(p.contenido, e.ruta, e.antes)) {
        if (typeof ahora === 'string' && cambiaParrafos(ahora, e.antes) && r.mapas[k]) r.mapas[k] = undefined
        marcarCambio(k); refrescarCampos(); mandarTexto(e.ruta, e.antes)
      }
    } else {
      p.contenido = JSON.parse(e.antes); marcarCambio(k); refrescarCampos()
      pintar(r.activo, { remapear: true, conservar: true })
    }
    setMsg(null)
  }
  deshacerRef.current = deshacer
  const descartar = async () => {
    if (!(await confirmar({ titulo: '¿Descartar los cambios?', texto: 'El recurso vuelve a como estaba la última vez que se guardó. Se pierden los textos, las listas y las imágenes cambiadas desde entonces.', tono: 'peligro', textoConfirmar: 'Descartar cambios' }))) return
    if (guardando.current) await guardando.current
    const r = ref.current
    enviar({ tipo: 'cancelar_caja' }); cajaRef.current = CAJA_CERRADA; panelRef.current = null; setBorrador(false)
    for (const k of r.sucias) { const p = r.partes[k]; p.contenido = JSON.parse(p.guardado); p.principalGuardada = urlPrincipal(p.contenido); tocar(k) }
    r.historia = {}; r.sucias = new Set(); r.pendiente = null; r.mapas = {}
    marcadaRef.current = null; setMarcada(null)
    setSucio(false); setMsg(null); setVersionListas((n) => n + 1)
    refrescarCampos()
    pintar(r.activo, { remapear: true, conservar: true })
  }


  // Guarda las partes con cambios. Cada PUT lleva la versión que se tenía (el servidor responde 409 si el recurso cambió o se está regenerando) y devuelve la nueva.
  // Una parte solo queda limpia si su contenido sigue siendo el que se envió. Devuelve true solo si ya no queda nada sin guardar.
  const hacerGuardado = async () => {
    // Se fijan antes del primer await: la persona puede cambiar de recurso mientras va el guardado.
    const r = ref.current, v = versiones.current, dir = ruta, id = actual.id
    if (!r.sucias.size) return true
    if (versionCargada.current && versionCargada.current.id !== recurso.id) return false // pantalla vieja: esos textos son de otro recurso
    let forzar = false
    if (hayNuevaRef.current) {
      if (!(await confirmar({ titulo: '¿Guardar sobre la versión nueva?', texto: 'Hay una versión nueva de este recurso (se regeneró o alguien la cambió). Si guarda ahora, sus cambios reemplazarán esa versión nueva.', tono: 'aviso', textoConfirmar: 'Guardar y reemplazar' }))) return false
      forzar = true
    }
    setOcupado('guardar'); setMsg(null)
    const estructura = 'La versión nueva tiene otra estructura y no se puede reemplazar con estos textos. Use «Copiar mis cambios» y cargue la versión nueva.'
    try {
      let nueva = null, sinImagen = ''
      if (forzar) { // las fechas de la versión nueva se piden ahora: las de la lista no sirven
        nueva = await api('GET', dir)
        for (const k of r.sucias) if ((k === 'recurso' ? nueva.plantilla : nueva[k] && nueva[k].plantilla) !== r.partes[k].plantilla) throw new Error(estructura)
      }
      for (const k of [...r.sucias]) {
        const p = r.partes[k]
        const texto = JSON.stringify(p.contenido)
        const antes = r.historia[k] || [], ultima = antes[antes.length - 1]
        // Al reemplazar mandan los textos de la persona; las imágenes que no cambió son las de la versión nueva (las anteriores ya se borraron).
        const base = forzar ? JSON.parse(p.guardado) : null, suyo = forzar ? (k === 'recurso' ? nueva : nueva[k]).contenido : null
        const conSusImagenes = (c) => (forzar ? conImagenesDe(c, base, suyo) : c)
        const contenido = conSusImagenes(JSON.parse(texto))
        const cuerpo = { contenido, ...(k === 'recurso' ? {} : { parte: k }) }
        if (forzar) { cuerpo.actualizadoEn = String(nueva.actualizadoEn || ''); cuerpo.editadoEn = nueva[k === 'recurso' ? 'editadoEn' : k + 'EditadoEn'] || '' }
        else { cuerpo.editadoEn = v.partes[k] || ''; if (v.actualizadoEn) cuerpo.actualizadoEn = String(v.actualizadoEn) }
        const resp = await api('PUT', auditor ? dir + '?auditor=' + auditor : dir, cuerpo)
        if (auditor) huellaGuardada.current = (resp && resp.huella) || null
        if (resp && resp.editadoEn !== undefined) v.partes[k] = resp.editadoEn || ''
        if (forzar) p.contenido = conSusImagenes(p.contenido) // el de este momento: puede haber algo escrito mientras tanto
        p.guardado = JSON.stringify(contenido); p.fotosAgregadas = 0
        const h = r.historia[k], i = h && ultima ? h.indexOf(ultima) : -1 // lo anotado hasta el envío ya no se deshace
        if (i >= 0) r.historia[k] = h.slice(i + 1)
        const u = urlPrincipal(contenido)
        if (forzar && u === urlPrincipal(suyo)) p.principalGuardada = u // no eligió otra: la del recurso ya es la de la versión nueva
        else if (k !== 'bibliografia' && u !== undefined && (forzar || u !== p.principalGuardada)) { // la imagen del recurso se iguala solo con el contenido ya guardado
          try { await igualarPrincipal(k, id, esUrlImagen(u) ? u : '', r); p.principalGuardada = u }
          catch (e) { sinImagen = textoError(e, 'error').replace(/\.$/, '') }
        }
        if (parteLimpia(p)) r.sucias.delete(k); else r.sucias.add(k)
      }
      const quedan = r.sucias.size > 0
      if (ref.current === r) {
        setSucio(quedan); setVozTick((n) => n + 1); setVersionListas((n) => n + 1)
        const ok = sinImagen ? { tipo: 'bad', texto: 'Los cambios se guardaron, pero no la imagen principal: ' + sinImagen + '. Pulse «Guardar cambios» otra vez.' } : quedan ? { tipo: 'warn', texto: 'Se guardó, pero hubo cambios mientras se guardaba: quedan cambios sin guardar.' } : { tipo: 'ok', texto: forzar ? 'Cambios guardados sobre la versión nueva.' : auditor ? 'Cambios guardados. Se publican cuando apruebe el recurso.' : 'Cambios guardados.' + faltaSubir }
        setMsg(ok)
        if (forzar) {
          v.actualizadoEn = nueva.actualizadoEn || v.actualizadoEn
          if (versionCargada.current) versionCargada.current.fecha = String(v.actualizadoEn)
          hayNuevaRef.current = false; setHayNueva(false)
          if (!hayPendiente()) { msgAlCargar.current = ok; cargarNueva() } // con algo escrito mientras tanto no se recarga: se perdería
        }
      }
      if (onActualizar) { const alDia = onActualizar(); if (auditor) await alDia } // para que la lista y la franja digan ya que falta publicarlo; al diseñador no se le hace esperar
      return !quedan
    } catch (e) {
      if (ref.current === r) {
        setSucio(r.sucias.size > 0)
        if (e && e.estado === 409 && e.datos && e.datos.version) setHayNueva(true) // otra persona o una regeneración cambió el recurso: se ofrece cargar la versión nueva
        setMsg({ tipo: 'bad', texto: forzar && e && e.estado === 400 && /estructura/i.test(e.message || '') ? estructura : textoError(e, 'No se pudo guardar.') })
      }
      return false
    } finally { setOcupado('') }
  }
  // Lo que se guarda en algo ya publicado no sale hasta publicarlo otra vez: se dice al guardar.
  const faltaSubir = auditor || actual.estado !== 'GENERADO' ? '' : porDevolver(actual) ? ' Se publica al devolverlo corregido.' : ' Falta volver a publicarlo.'
  // Generar imágenes se pide por ruta y el servidor las busca en lo guardado: los campos de foto agregados al abrir se guardan primero aunque no haya otro cambio.
  const guardarParaImagenes = async () => {
    confirmarBorradores()
    const r = ref.current
    for (const k of Object.keys(r.partes)) if (r.partes[k].fotosAgregadas) r.sucias.add(k)
    return r.sucias.size || hayPendiente() ? guardar() : true
  }
  const guardar = async () => {
    confirmarBorradores()
    if (guardando.current) { while (guardando.current) await guardando.current; if (!ref.current.sucias.size) return true }
    const p = hacerGuardado(); guardando.current = p
    try { return await p } finally { if (guardando.current === p) guardando.current = null }
  }

  // El auditor aprueba (y el diseñador devuelve corregido) con lo que tenga escrito: primero se guarda. false = no se pudo guardar; si guardó algo, la huella del contenido que quedó.
  const guardarParaAprobar = async () => {
    if (guardando.current) await guardando.current
    confirmarBorradores()
    if (!ref.current.sucias.size) return undefined
    huellaGuardada.current = null
    if (!(await guardar())) return false
    setMsg(null) // «se publican cuando apruebe» sobra: es lo que está haciendo
    return huellaGuardada.current || undefined
  }

  const esPres = /^U\d+-PRES$/.test(String(recurso.codigo || ''))
  const enHtml = esPres || formatoDe(actual) === 'HTML' // se arman como HTML, no como .h5p
  // moodle: la pieza (presentación o entregable) como fragmento HTML para pegar en el editor de Moodle (Parámetros HTML de DIEPO).
  const descargar = async (parteEnt, moodle = false) => {
    const ent = parteEnt === 'entregable'
    const q = [ent && 'parte=entregable', moodle && 'formato=moodle'].filter(Boolean).join('&')
    confirmarBorradores()
    if (hayPendiente() && !(await guardar())) return
    setOcupado('h5p'); setMsg(null)
    try {
      const r = await fetch(RUTA_API + conPropietario('/proyectos/' + encodeURIComponent(proyecto) + '/pipeline/recursos/' + encodeURIComponent(recurso.id) + '/h5p' + (q ? '?' + q : ''), propietario), { method: 'POST', credentials: 'same-origin', headers: { 'x-ova': '1' } })
      if (!r.ok) { let d = null; try { d = await r.json() } catch { /* sin cuerpo */ } throw Object.assign(new Error((d && mensajeDelCurso(d.error)) || 'No se pudo armar el H5P (' + r.status + ').'), { estado: r.status }) }
      const sin = r.headers.get('x-iconos-sin-resolver')
      const url = URL.createObjectURL(await r.blob())
      const a = document.createElement('a')
      const delServidor = /filename="([^"]+)"/.exec(r.headers.get('content-disposition') || '') // U1-T1-R1-Titulo[-ENTREGABLE].h5p, armado en el servidor
      a.href = url; a.download = delServidor ? delServidor[1] : ((recurso.codigo || recurso.id) + '').replace(/[^A-Za-z0-9_-]+/g, '_') + (ent ? '.1-ENTREGABLE' : '') + (enHtml || ent ? '.html' : '.h5p')
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 10000)
      setMsg(sin ? { tipo: 'warn', texto: 'Descargado, pero no se pudieron resolver estos íconos: ' + sin } : { tipo: 'ok', texto: (moodle ? 'HTML para Moodle' : enHtml || ent ? 'HTML' : 'H5P') + ' descargado con los cambios.' })
    } catch (e) { setMsg({ tipo: 'bad', texto: textoError(e, 'No se pudo armar el H5P.') }) }
    finally { setOcupado('') }
  }

  // Auditores: el recurso, su actividad y su bibliografía en un solo HTML (lib/descarga-unida.js). Se arma aquí con lo que se está viendo; el servidor solo lo anota en Seguimiento.
  const descargarUnido = async () => {
    confirmarBorradores()
    if (hayPendiente() && !(await guardar())) return
    try {
      const r = ref.current, claves = ['recurso', 'actividad', 'bibliografia'].filter((k) => r.partes[k])
      const faltan = [actual.conContenido && 'recurso', actual.tieneActividad && 'actividad', actual.tieneBibliografia && 'bibliografia'].filter((k) => k && !r.partes[k])
      const partes = claves.map((k) => { const p = r.partes[k]; return { clave: k, nombre: NOMBRE_PARTE[k], html: armarPagina(p.esqueleto, p.contenido, p.titulo, r.formacion, false, imagenVista(k, p, imgUrlRef.current), { suelta: true }) } })
      bajarArchivo(new Blob([unirPartes({ codigo: recurso.codigo || recurso.id, titulo: recurso.titulo, partes })], { type: 'text/html;charset=utf-8' }), nombreDescarga(recurso))
      setMsg(faltan.length ? { tipo: 'warn', texto: 'HTML descargado sin ' + nombres(faltan) + ': no se encontró su plantilla.' } : { tipo: 'ok', texto: 'HTML descargado' + (claves.length > 1 ? ' con ' + nombres(claves) : '') + '.' })
      api('POST', '/auditoria-unidades/' + (auditor === 2 ? 'general/' : 'cursos/') + encodeURIComponent(propietario) + '/' + encodeURIComponent(proyecto) + '/recursos/' + encodeURIComponent(recurso.id) + '/descargado', { partes: claves }).catch(() => { /* el archivo ya se descargó */ })
    } catch { setMsg({ tipo: 'bad', texto: 'No se pudo armar el HTML. Inténtelo de nuevo.' }) }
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
    if (auditor) return undefined
    api('GET', '/proyectos/' + encodeURIComponent(proyecto) + '/pipeline/recursos/' + encodeURIComponent(actual.id) + '/voz').then((r) => { if (vivo) setVozEstado(r) }).catch(() => {})
    return () => { vivo = false }
  }, [proyecto, actual.id, vozTick, actual.estado, !!actual.publicando, actual.actualizadoEn]) // al aprobar (desde el editor o la lista) la voz se genera: se vuelve a consultar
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
    } catch (e) { setMsg({ tipo: 'bad', texto: textoError(e, 'No se pudo revisar la plantilla.') }) }
    finally { setOcupado('') }
  }
  const aprobarYPublicar = async () => {
    confirmarBorradores()
    if (actual.alertaActividad) {
      const dec = await confirmar({ titulo: actVideo ? 'Esta actividad tiene una alerta' : 'Este recurso tiene una alerta', texto: actual.alertaActividad + (actVideo ? '\nSi la aprueba ahora, se publicará la actividad que ya tenía.' : '\nSi lo aprueba ahora, se publicará sin actividad.') + ' Lo recomendable es pedir la corrección al docente.', tono: 'aviso', textoConfirmar: puedePedirCorr ? 'Pedir corrección al docente' : 'Aprobar de todas formas', textoSecundario: puedePedirCorr ? 'Aprobar de todas formas' : undefined })
      if (!dec) return
      if (dec === true && puedePedirCorr) { pedirCorr(); return }
    }
    if (hayPendiente() && !(await guardar())) return
    setOcupado('aprobar'); setMsg(null)
    try { const hecho = await onAprobar(actual, { confirmado: !!actual.alertaActividad }); if (hecho) setMsg({ tipo: 'ok', texto: (hecho === 'devuelto' ? 'Enviado a publicar y devuelto al auditor. Puede' : 'Enviado a publicar. Puede') + ' seguir revisando otros recursos mientras se publica.' }) }
    catch (e) { setMsg({ tipo: 'bad', texto: textoError(e, 'No se pudo aprobar el recurso.') }) }
    finally { setOcupado(''); setVozTick((n) => n + 1) }
  }


  // ---- Salir con cambios: true = se puede seguir.
  const resolviendo = useRef(false) // un solo turno: dos salidas a la vez seguirían las dos tras el mismo guardado
  const resolverPendientes = async (que, explicacion) => {
    if (preguntando.current || resolviendo.current) return false
    resolviendo.current = true
    try { return await pendientesResueltos(que, explicacion) } finally { resolviendo.current = false }
  }
  const pendientesResueltos = async (que, explicacion) => {
    if (guardando.current) await guardando.current
    confirmarBorradores()
    if (!ref.current.sucias.size) return true
    const puede = !lecturaRef.current && !hayNuevaRef.current
    const dec = await confirmar({
      titulo: 'Hay cambios sin guardar', tono: 'aviso',
      texto: puede ? explicacion || '¿Guardarlos antes de ' + que + '?' : 'Ahora no se pueden guardar (' + (hayNuevaRef.current ? 'hay una versión nueva del recurso' : 'la edición está desactivada') + '). Si continúa, se pierden.' + (hayNuevaRef.current ? ' Puede cancelar y usar «Copiar mis cambios» para no perderlos.' : ''),
      textoConfirmar: puede ? 'Guardar y continuar' : 'Continuar sin guardar', textoSecundario: puede ? 'Continuar sin guardar' : undefined,
    })
    if (!dec) return false
    return !puede || dec === 'otro' ? true : guardar()
  }
  // Cierra y, si la entrada de «Atrás» que puso el editor sigue ahí, la retira.
  const cerrando = useRef(false)
  const cerrarYa = () => {
    if (cerrando.current) return
    cerrando.current = true
    onCerrar()
    retirarEntrada()
  }
  const cerrar = async () => { if (await resolverPendientes('volver')) cerrarYa() }
  const dlgCambiadoRef = useRef(false)
  // Los oyentes de la ventana se registran una vez y llaman a lo vigente por referencia.
  const escRef = useRef(() => {}), atrasRef = useRef(() => {})
  escRef.current = () => { if (!ocupado && !hayPendiente()) cerrarYa() }
  atrasRef.current = () => {
    if (window.history.state && window.history.state.praxiaEditor) return
    if (!hayPendiente() && !guardando.current && !dlgCambiadoRef.current && !preguntando.current) { onCerrar(); return }
    window.history.pushState({ ...window.history.state, praxiaEditor: true }, '', location.href) // hay algo por resolver: el editor se queda
    ponerHash(recurso.esperando ? { r: '', parte: '' } : { r: recurso.codigo || recurso.id, parte: parte !== 'recurso' ? parte : '' })
    if (dlgCambiadoRef.current) cerrarDlg(); else cerrar()
  }
  useEffect(() => {
    const hayVentana = () => !!document.querySelector('.cf-fondo, .er-dlg-fondo, .er-var-fondo, .er-drw-fondo')
    const enFoco = (sel) => { const a = document.activeElement; return !!(a && a.closest && a.closest(sel)) }
    const tecla = (e) => {
      if (e.defaultPrevented) return
      if (e.key === 'Escape') {
        if (!enFoco('input, textarea, select, [contenteditable="true"], [role="menu"]') && !hayVentana()) escRef.current()
      } else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'z') {
        if (enFoco('input:not([type="checkbox"]):not([type="radio"]), textarea, [contenteditable="true"]') || hayVentana()) return
        e.preventDefault(); deshacerRef.current()
      }
    }
    const atras = () => atrasRef.current()
    const salir = (e) => { if (hayPendiente() || guardando.current || dlgCambiadoRef.current) { e.preventDefault(); e.returnValue = '' } }
    if (!(window.history.state && window.history.state.praxiaEditor)) window.history.pushState({ ...window.history.state, praxiaEditor: true }, '', location.href)
    window.addEventListener('keydown', tecla); window.addEventListener('popstate', atras); window.addEventListener('beforeunload', salir)
    return () => { window.removeEventListener('keydown', tecla); window.removeEventListener('popstate', atras); window.removeEventListener('beforeunload', salir) }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  // Foco: entra al editor y al cerrar vuelve a donde estaba.
  const [focoPrevio] = useState(() => document.activeElement)
  useEffect(() => {
    if (raiz.current) raiz.current.focus({ preventScroll: true })
    return () => { if (focoPrevio && focoPrevio.isConnected && focoPrevio.focus) focoPrevio.focus() }
  }, [focoPrevio])
  const enfocarExtremo = (i) => { // centinelas: Tab no sale a la pantalla de atrás
    const l = [...raiz.current.querySelectorAll(FOCO + ',iframe')].filter((el) => !el.classList.contains('er-foco') && el.tabIndex !== -1 && !el.closest('[aria-hidden="true"]') && el.getClientRects().length > 0)
    if (l.length) l.at(i).focus()
  }


  // ---- Distribución de la pantalla (solo aspecto): dividida, panel flotante o solo recurso. El iframe NO cambia de sitio en el árbol: solo cambian clases y medidas,
  // así no se recarga ni pierde su estado.
  const [inicial] = useState(() => { try { return leerDistribucion(localStorage.getItem(CLAVE_DISTRIBUCION)) } catch { return leerDistribucion(null) } })
  const [modo, setModo] = useState(inicial.modo) // dividida | flotante | recurso
  const [orient, setOrient] = useState(inicial.orient) // h = lado a lado, v = arriba/abajo
  const [invertido, setInvertido] = useState(inicial.invertido) // el panel de textos va primero
  const [frac, setFrac] = useState(inicial.frac) // parte del espacio para la vista del recurso
  const [flota, setFlota] = useState(inicial.flota)
  const [arrastre, setArrastre] = useState(null)
  const cuerpo = useRef(null)
  useEffect(() => { // se recuerda al terminar cada cambio, no en cada movimiento del arrastre
    if (arrastre) return
    try { localStorage.setItem(CLAVE_DISTRIBUCION, JSON.stringify({ modo, orient, invertido, frac, flota })) } catch { /* sin almacenamiento */ }
  }, [arrastre, modo, orient, invertido, frac, flota])
  // Arrastre con pointer events: el elemento captura el puntero, así no se pierde al salir del área ni sobre el iframe, y siempre se suelta.
  const empezar = (tipo, e) => {
    if (e.button !== undefined && e.button !== 0) return
    e.preventDefault()
    try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* sin captura */ }
    const r = cuerpo.current ? cuerpo.current.getBoundingClientRect() : { width: 900, height: 600 }
    let visible = { ...flota }
    if (tipo !== 'divisor') { // se parte de lo que se ve: el panel puede estar recortado por los topes del CSS
      const panel = e.currentTarget.closest('.er-lado').getBoundingClientRect()
      visible = { ...flota, x: panel.left - r.left, y: panel.top - r.top, w: panel.width, h: flota.min ? flota.h : panel.height }
    }
    setArrastre({ tipo, x0: e.clientX, y0: e.clientY, w: r.width, h: r.height, frac, flota: visible })
  }
  const mover = (e) => {
    if (!arrastre) return
    const dx = e.clientX - arrastre.x0, dy = e.clientY - arrastre.y0
    if (arrastre.tipo === 'divisor') {
      const total = (orient === 'h' ? arrastre.w : arrastre.h) - 12
      const base = invertido ? 1 - arrastre.frac : arrastre.frac
      const nf = Math.min(0.85, Math.max(0.2, base + (orient === 'h' ? dx : dy) / total))
      arrastre.nueva = invertido ? 1 - nf : nf // se mueve en el elemento; el estado recibe el valor al soltar
      cuerpo.current.style.setProperty('--f', arrastre.nueva)
    } else if (arrastre.tipo === 'mover') {
      setFlota((f) => ({ ...f, x: Math.min(arrastre.w - 120, Math.max(0, arrastre.flota.x + dx)), y: Math.min(arrastre.h - 44, Math.max(0, arrastre.flota.y + dy)) }))
    } else if (arrastre.tipo === 'redim') {
      setFlota((f) => ({ ...f, x: arrastre.flota.x, y: arrastre.flota.y, w: Math.min(arrastre.w - arrastre.flota.x, Math.max(280, arrastre.flota.w + dx)), h: Math.min(arrastre.h - arrastre.flota.y, Math.max(200, arrastre.flota.h + dy)) }))
    }
  }
  const terminar = () => { if (arrastre && arrastre.nueva != null) setFrac(arrastre.nueva); setArrastre(null) }
  const soltar = (e) => { try { if (e && e.currentTarget && e.currentTarget.hasPointerCapture && e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId) } catch { /* ya soltado */ } terminar() }
  useEffect(() => {
    if (!arrastre) return undefined
    const fin = () => terminar()
    window.addEventListener('pointerup', fin); window.addEventListener('pointercancel', fin); window.addEventListener('blur', fin)
    return () => { window.removeEventListener('pointerup', fin); window.removeEventListener('pointercancel', fin); window.removeEventListener('blur', fin) }
  }, [arrastre])
  const ptr = { onPointerMove: mover, onPointerUp: soltar, onPointerCancel: soltar, onLostPointerCapture: terminar }
  const pesos = [['Vista 30%', 0.3], ['50 / 50', 0.5], ['Vista 70%', 0.7]]
  const estiloLado = modo === 'flotante' ? { left: 'min(' + flota.x + 'px, calc(100% - 120px))', top: 'min(' + flota.y + 'px, calc(100% - 44px))', width: 'min(' + flota.w + 'px, 100%)', height: 'min(' + (flota.min ? 64 : flota.h) + 'px, 100%)' } : undefined
  // Lo que le falta a este recurso (mismas reglas que el servidor): actividad asignada sin actividad; bibliografía en todo salvo PRES y VI.
  const faltantes = actVideo ? [] : [!actual.tieneBibliografia && !/-(PRES|VI)$/.test(actual.codigo || '') && 'bibliografia', !actual.tieneActividad && actual.aplicaActividad && 'actividad'].filter(Boolean)
  const textoFalta = faltantes.length === 2 ? 'Generar bibliografía y actividad' : faltantes[0] === 'actividad' ? 'Generar actividad' : 'Generar bibliografía'
  // Regenerar usa lo GUARDADO en el servidor: con cambios sin guardar se pregunta si se guardan antes (true = seguir).
  const antesDeLanzar = (que) => resolverPendientes(que, 'Para ' + que + ' se usa la versión guardada del recurso. ¿Guardar sus cambios antes de continuar?')
  // «Dividir actividad» / «Unir actividad»: se marca a mano si la actividad sale en un HTML aparte (la matriz solo es el valor por defecto). No publica nada.
  const cambiarSeparacion = async (accion) => {
    const dividir = accion === 'dividir'
    if (!(await antesDeLanzar(dividir ? 'dividir la actividad' : 'unir la actividad'))) return
    setOcupado(accion); setMsg(null)
    try {
      const r = await api('POST', '/proyectos/' + encodeURIComponent(proyecto) + '/pipeline/recursos/' + encodeURIComponent(actual.id) + '/' + accion)
      setMsg({ tipo: 'ok', texto: (r && mensajeDelCurso(r.mensaje)) || 'Listo.' })
      if (onActualizar) onActualizar()
    } catch (e) { setMsg({ tipo: 'bad', texto: textoError(e, dividir ? 'No se pudo dividir la actividad.' : 'No se pudo unir la actividad.') }) }
    finally { setOcupado('') }
  }
  const dividirActividad = () => cambiarSeparacion('dividir')
  const unirActividad = () => cambiarSeparacion('unir')
  const generarFalta = async () => {
    if (!(await confirmar({ titulo: textoFalta + '?', texto: 'Se generará solo lo que falta; el texto y las imágenes no se tocan. El recurso volverá a «Por revisar».', tono: 'aviso', textoConfirmar: 'Generar' }))) return
    if (!(await antesDeLanzar('generar lo que falta'))) return
    setOcupado('regenerar'); setMsg(null)
    try { const hecho = await onRegenerar(actual, { partes: faltantes }); if (hecho) setMsg({ tipo: 'ok', texto: 'Generando lo que falta… el recurso aparecerá como «Por revisar».' }) }
    catch (e) { setMsg({ tipo: 'bad', texto: textoError(e, 'No se pudo generar lo que falta.') }) }
    finally { setOcupado('') }
  }
  // Imágenes vacías (elementos nuevos): se piden por ruta; el servidor arma lo vigente desde lo guardado, así que primero se guardan los cambios.
  const generarImagenesFaltan = async () => {
    if (!(await confirmar({ titulo: '¿Poner fotos del banco en las que faltan (' + rutasVacias.length + ')?', texto: 'Se pondrá una foto del banco solo en las imágenes vacías' + (rutasRotas.length ? ' y las que ya no abren' : '') + (hayPendiente() ? ' (antes se guardan los cambios)' : '') + '; las demás no se tocan. El recurso volverá a «Por revisar».', tono: 'aviso', textoConfirmar: 'Poner fotos' }))) return
    if (!(await guardarParaImagenes())) return
    setOcupado('regenerar'); setMsg(null)
    try { const hecho = await onRegenerar(actual, { partes: ['imagenes'], imagenes: rutasVacias }); if (hecho) setMsg({ tipo: 'ok', texto: 'Buscando fotos en el banco… el recurso aparecerá como «Por revisar».' }) }
    catch (e) { setMsg({ tipo: 'bad', texto: textoError(e, 'No se pudieron poner las fotos del banco.') }) }
    finally { setOcupado('') }
  }
  // Cambiar variante: el servidor regenera el recurso completo con la plantilla nueva (no usa lo guardado, así que no hace falta guardar antes; las ediciones se pierden).
  // «actividad»: se cambia solo la de su actividad y se regenera solo ella.
  const [varAbierto, setVarAbierto] = useState(false)
  const varHecho = (r) => {
    const deAct = varAbierto === 'actividad'
    setVarAbierto(false)
    const g = r && r.regeneracion
    if (seEstrena(actual, deAct)) setMsg(avisoElegida(actual, deAct, r))
    else if (r && r.resultado === 'igual') setMsg({ tipo: 'warn', texto: (deAct ? 'La actividad' : 'El recurso') + ' ya tenía esa variante.' })
    else if (g && g.lanzada) setMsg({ tipo: g.encolado ? 'warn' : 'ok', texto: g.encolado ? 'Variante cambiada. El recurso quedó en cola para regenerarse apenas termine la corrida en curso.' : deAct ? 'Variante cambiada. Generando la actividad con la plantilla nueva… el recurso aparecerá como «Por revisar».' : 'Variante cambiada. Regenerando el recurso con la plantilla nueva… aparecerá como «Por revisar».' })
    else if (g) setMsg({ tipo: 'warn', texto: 'Variante cambiada, pero no se pudo lanzar la regeneración: ' + String(mensajeDelCurso(g.error) || 'error').replace(/\.$/, '') + '. ' + (deAct || estado === 'error' ? 'Vuelva a intentarlo con «Cambiar variante' + (deAct ? ' de la actividad' : '') + '».' : 'Use «Regenerar» para reintentarlo; usará la plantilla nueva.') })
    else setMsg({ tipo: 'ok', texto: 'Variante cambiada. El recurso aún no está generado: se usará la nueva al generarlo.' })
    if (onActualizar) onActualizar()
  }
  const regenerarEste = async () => {
    if (!(await antesDeLanzar('regenerar'))) return
    setOcupado('regenerar'); setMsg(null)
    const primeraVez = actVideo && !actual.conContenido
    try { const hecho = await onRegenerar(actual, undefined, parte); if (hecho) { setMsg({ tipo: 'ok', texto: primeraVez ? 'Se pidió la actividad: aparecerá como «Por revisar» cuando termine.' : 'Regenerando… el borrador nuevo aparecerá como «Por revisar».' }) } }
    catch (e) { setMsg({ tipo: 'bad', texto: textoError(e, 'No se pudo regenerar el recurso.') }) }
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
    } catch (e) { setMsg({ tipo: 'bad', texto: textoError(e, 'No se pudo quitar de la cola.') }); return false }
    finally { setOcupado('') }
  }
  const puedePedirCorr = !!propietario && !soloLectura && !auditor && !actual.correccion
  const [guionEdita, setGuionEdita] = useState(() => { try { return !auditor && localStorage.getItem(CLAVE_MODO_GUION) === 'editar' } catch { return false } })
  const cambiarModoGuion = (v) => { setGuionEdita(v); try { localStorage.setItem(CLAVE_MODO_GUION, v ? 'editar' : 'leer') } catch { /* sin almacenamiento */ } }
  const urlGuion = vistaGuion(actual.enlaceGuion, guionEdita)
  // Si el recurso se regeneró (la lista del curso trae una fecha nueva y ya no está en proceso): sin cambios sin guardar se recarga solo; con cambios se avisa.
  const vc = versionCargada.current
  const mismaCargada = (estado === 'listo' || (estado === 'error' && !!sinPlantilla)) && !!vc && vc.id === recurso.id && actual.id === recurso.id
  const nuevaVersion = mismaCargada && actual.estado !== 'EN_PROCESO' && esMasNueva(actual.actualizadoEn, vc.fecha)
  const listaVieja = mismaCargada && esMasNueva(vc.fecha, actual.actualizadoEn)
  useEffect(() => { // la lista quedó atrás de lo cargado: se refresca una sola vez
    if (!listaVieja || !versionCargada.current || versionCargada.current.avisado) return
    versionCargada.current.avisado = true
    if (onActualizar) onActualizar()
  }, [listaVieja]) // eslint-disable-line react-hooks/exhaustive-deps
  const cargarNueva = () => { parteDeseada.current = ref.current.parte; setRecarga((n) => n + 1) }
  const pedirNueva = async () => {
    if (guardando.current) await guardando.current
    if (hayPendiente() && !(await confirmar({ titulo: '¿Cargar la versión nueva?', texto: 'Se perderán los cambios sin guardar de este recurso.', tono: 'peligro', textoConfirmar: 'Cargar la versión nueva' }))) return
    cargarNueva()
  }
  // Copia como texto plano lo que difiere de lo guardado, para no perderlo al cargar la versión nueva.
  const copiarCambios = async () => {
    confirmarBorradores()
    const bloques = []
    for (const [k, p] of Object.entries(ref.current.partes)) {
      for (const t of textosCambiados(JSON.parse(p.guardado), p.contenido)) {
        const campo = k === ref.current.parte && campos.find((c) => c.ruta === t.ruta)
        bloques.push((k === 'recurso' ? '' : NOMBRE_PARTE[k] + ' · ') + ((campo && campo.etiqueta) || rutaLegible(t.ruta)) + ':\n' + t.ahora)
      }
    }
    const texto = bloques.join('\n\n')
    let ok = false
    try { await navigator.clipboard.writeText(texto); ok = true } catch {
      const ta = document.createElement('textarea'), antes = document.activeElement
      ta.value = texto; raiz.current.appendChild(ta); ta.select()
      try { ok = document.execCommand('copy') } catch { /* sin portapapeles */ }
      ta.remove(); if (antes && antes.focus) antes.focus()
    }
    setMsg(ok ? { tipo: 'ok', texto: bloques.length === 1 ? 'Se copió 1 texto.' : 'Se copiaron ' + bloques.length + ' textos.' } : { tipo: 'bad', texto: 'No se pudo copiar al portapapeles.' })
  }
  useEffect(() => {
    if (!nuevaVersion) return
    // Sin cambios sin guardar se recarga sola, salvo que la persona esté escribiendo (campo del panel, caja de edición de la vista) o haya un diálogo abierto: entonces, el aviso de siempre.
    const ae = document.activeElement
    const escribiendo = !!(ae && raiz.current && raiz.current.contains(ae) && /^(TEXTAREA|INPUT)$/.test(ae.tagName) && !/^(checkbox|radio|search)$/.test(ae.type)) || cajaRef.current.abierta || !!dialogo || dlgImg !== null
    if (hayPendiente() || guardando.current || escribiendo) setHayNueva(true)
    else cargarNueva()
  }, [nuevaVersion, actual.actualizadoEn]) // eslint-disable-line react-hooks/exhaustive-deps
  // Imagen del recurso: se cambia con un clic sobre ella en la vista previa (enlace https; cadena vacía = quitarla).
  const [imgGuardada, setImgGuardada] = useState({}) // id → URL guardada en esta sesión (hasta que la lista del curso se refresque)
  const imgActual = actual.id in imgGuardada ? imgGuardada[actual.id] : actual.imagenUrl || ''
  imgUrlRef.current = esUrlImagen(imgActual) ? imgActual : ''
  // La imagen principal (del recurso o de la actividad) también cuenta como faltante si la plantilla la dibuja y no hay una que abra: la vista muestra la de ejemplo.
  const faltaPrincipal = (k) => { const x = ref.current.partes[k], u = x && imagenVista(k, x, imgUrlRef.current); return !!x && (!esUrlImagen(u) || (rotas.has(u) && !esFotoBanco(u))) && pidePrincipal(x.esqueleto, x.contenido) }
  const rutasRotas = estado === 'listo' && rotas.size ? ['recurso', 'actividad'].flatMap((k) => (ref.current.partes[k] ? imagenesDelContenido(ref.current.partes[k].contenido, k === 'actividad' ? 'actividad:' : '') : [])).filter((x) => rotas.has(x.url) && !esFotoBanco(x.url)).map((x) => x.ruta) : []
  // Los espacios de foto que la plantilla no lleva (contenido de una versión anterior) no se cuentan ni se piden: se generarían sin verse.
  const vaciasDe = (k) => { const x = ref.current.partes[k]; return x ? imagenesVaciasDelContenido(x.contenido).filter((y) => llevaFoto(y.ruta, x.ejemplo, x.contenido)).map((y) => (k === 'actividad' ? 'actividad:' : '') + y.ruta) : [] }
  const rutasVacias = estado === 'listo' ? [...(faltaPrincipal('recurso') ? ['IMAGEN_EJEMPLO'] : []), ...(faltaPrincipal('actividad') ? ['actividad:IMAGEN_EJEMPLO'] : []), ...vaciasDe('recurso'), ...vaciasDe('actividad'), ...rutasRotas] : []
  const imgDlgValida = dlgImg !== null && (dlgImg.trim() === '' || esUrlImagen(dlgImg.trim()))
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
      confirmarBorradores()
      const r = ref.current, k = r.parte
      let puesto = false
      cambiarContenido(k, (x) => { puesto = ponerRuta(x.contenido, dlgImgRuta, v) })
      if (!puesto) { setMsg({ tipo: 'bad', texto: 'No se pudo cambiar la imagen en ese campo.' }); return }
      setDlgImg(null); setDlgImgRuta('')
      setMsg({ tipo: 'ok', texto: 'Imagen cambiada. Pulse «Guardar cambios» para conservarla.' })
      pintar(r.activo, { conservar: true })
      return
    }
    const parte = ref.current.parte === 'actividad' ? 'actividad' : 'recurso', id = actual.id // se toman antes del await: la persona puede cambiar de parte o de recurso mientras se guarda
    setOcupado('imagen'); setMsg(null)
    try {
      await api('PUT', '/proyectos/' + encodeURIComponent(proyecto) + '/pipeline/recursos/imagen', { recursoId: id, imagenUrl: v, parte })
      if (parte === 'actividad') { if (ref.current.partes.actividad) { ref.current.partes.actividad.imagenUrl = v; if (ref.current.parte === 'actividad') pintar(ref.current.activo, { conservar: true }) } } else setImgGuardada((g) => ({ ...g, [id]: v })); setDlgImg(null); setMsg({ tipo: 'ok', texto: v ? 'Imagen guardada.' + (faltaSubir || ' Se usará al publicar.') : 'Imagen quitada.' + faltaSubir })
      if (onActualizar) onActualizar()
    } catch (e) { setMsg({ tipo: 'bad', texto: textoError(e, 'No se pudo guardar la imagen.') }) }
    finally { setOcupado('') }
  }
  // Al guardar otro enlace, la vista previa se vuelve a armar con la imagen nueva (el texto editado sin guardar se conserva en memoria).
  useEffect(() => {
    const k = ref.current.parte, p = ref.current.partes[k]
    if (estado === 'listo' && p && pintadaImg.current !== imagenVista(k, p, imgUrlRef.current)) programarPintado(0)
  }, [imgActual, estado, programarPintado])
  useEffect(() => { setDlgImg(null) }, [recurso.id])
  const dlgAbierto = dlgImg !== null
  // Clic fuera y Esc preguntan si se escribió algo; «Cancelar» cierra sin preguntar.
  dlgCambiadoRef.current = dlgAbierto && !!dlgInicial.current && (dlgImg !== dlgInicial.current.img || dlgEnf.x !== dlgInicial.current.x || dlgEnf.y !== dlgInicial.current.y)
  const cerrarDlg = async () => {
    if (dlgCambiadoRef.current && !(await confirmar({ titulo: '¿Cerrar sin guardar?', texto: 'Se perderá lo que escribió en este cuadro.', tono: 'aviso', textoConfirmar: 'Cerrar sin guardar' }))) return
    setDlgImg(null); setDlgImgRuta('')
  }
  useEffect(() => { setImgGuardada({}) }, [actual.imagenUrl, actual.actualizadoEn, recarga]) // la lista ya trae lo vigente (una versión nueva o una imagen distinta): lo guardado en esta sesión deja de valer
  const elegirRecurso = async (r, p = partePropia(r)) => {
    if (r.id === recurso.id) { // mismo recurso: solo cambia de parte (Recurso / Actividad); si aún no llega, se abre al llegar
      if (estado === 'listo' && ref.current.partes[p]) cambiarParte(p)
      else if (estado === 'cargando' || partesCargando.includes(p)) parteDeseada.current = p
      return
    }
    if (!onElegir) return
    if (!(await resolverPendientes('pasar a otro recurso'))) return
    parteDeseada.current = ''
    onElegir(r, p)
    if (typeof window !== 'undefined' && window.innerWidth <= 860) setNavAbierta(false)
  }
  const cambiarUnidad = async (n) => {
    if (n === recurso.unidad || !(await resolverPendientes('cambiar de unidad'))) return
    parteDeseada.current = ''
    onUnidad(n)
  }
  // Las flechas no meten al auditor en un tema ya enviado que tiene recogido, ni lo sacan del que está consultando.
  const enSuTema = (r) => (yaEnviado(actual.auditoria, auditor) ? yaEnviado(r.auditoria, auditor) && r.auditoria.tema === actual.auditoria.tema : !yaEnviado(r.auditoria, auditor))
  const { anterior, siguiente } = vecinos(auditor ? recursos.filter((r) => r.id === recurso.id || ((!r.auditoria || r.auditoria.listo) && enSuTema(r))) : recursos, recurso.id, auditor ? 'todos' : filtro, busqueda)
  const hayHistoria = !!(ref.current.historia[parte] || []).length
  // Página completa: el resto de la pantalla no se desplaza detrás
  useEffect(() => { const o = document.body.style.overflow; document.body.style.overflow = 'hidden'; return () => { document.body.style.overflow = o } }, [])

  // Se pinta en <body>: así ocupa toda la ventana aunque la pantalla de abajo tenga transformaciones o se haya desplazado
  return createPortal(
    <div className="er-fondo" ref={raiz} tabIndex={-1} role="dialog" aria-modal="true" aria-label={'Editar ' + (recurso.codigo || recurso.id)}>
      <span className="er-foco" tabIndex={0} onFocus={(e) => enfocarExtremo(e.relatedTarget === raiz.current ? 0 : -1)} />
      {dialogo}
      {varAbierto && (seEstrena(actual, varAbierto === 'actividad')
        ? <ElegirPlantilla proyecto={proyecto} recurso={actual} deActividad={varAbierto === 'actividad'} pide={actividadPedida ? actividadPedida(actual) : ''} api={api} onCerrar={() => setVarAbierto(false)} onHecho={varHecho} />
        : <CambiarVariante proyecto={proyecto} recurso={actual} deActividad={varAbierto === 'actividad'} api={api} confirmar={confirmar} onCerrar={() => setVarAbierto(false)} onHecho={varHecho} />)}
      <div className="er-caja">
        <header className="er-cab">
          <button type="button" className="er-volver" onClick={cerrar} aria-label={auditor ? 'Volver a las unidades' : 'Volver a Matrices y H5P'} title={auditor ? 'Volver a las unidades' : 'Volver a Matrices y H5P'}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M19 12H5M11 6l-6 6 6 6" /></svg><span>Volver</span></button>
          {recursos.length > 0 && <button type="button" className={'er-navbtn' + (navAbierta ? ' on' : '')} aria-expanded={navAbierta} aria-label="Recursos" title={auditor ? 'Recursos de la unidad' : 'Recursos del curso'} onClick={() => setNavAbierta(!navAbierta)}><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h10" /></svg><span>Recursos</span></button>}
          {recursos.length > 0 && (
            <div className="er-vecinos">
              {[[anterior, 'Recurso anterior', 'M15 6l-6 6 6 6'], [siguiente, 'Recurso siguiente', 'M9 6l6 6-6 6']].map(([x, t, d]) => {
                const rotulo = x ? t + ': ' + (x.codigo || x.id) : t
                return (
                  <button key={t} type="button" className="er-vec" disabled={!x} aria-label={rotulo} title={rotulo} onClick={() => elegirRecurso(x)}>
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
                  </button>
                )
              })}
            </div>
          )}
          <div className="er-tt"><b>{recurso.codigo || recurso.id}</b><span title={recurso.titulo || 'Sin título'}>{recurso.titulo || 'Sin título'}</span><div className="er-tt-chips">{actVideo && <><EtiquetaVideo r={actual} /><ChipVideo r={actual} /></>}{vozChip && <small className="er-cons" style={{ color: vozEstado.resumen.error ? '#a32020' : vozEstado.resumen.cambio ? '#8a5a00' : '#15703b' }} title={vozAyuda}>{vozChip}</small>}{estado === 'listo' && rutasRotas.length > 0 ? <small className="er-cons" style={{ color: '#92400e' }} title="Su enlace ya no funciona. Use «Más acciones › Generar imágenes que faltan».">{rutasRotas.length === 1 ? '1 imagen no abre' : rutasRotas.length + ' imágenes no abren'}</small> : estado === 'listo' && imgEstado && (() => {
            const ok = imgEstado.some((x) => x.ok), mal = imgEstado.filter((x) => x.error)
            if (!imgEstado.length) return <small className="er-cons" style={{ color: '#4b5563' }} title="Esta plantilla no muestra imagen">Sin imagen</small>
            const ej = imgEstado.find((x) => x.esEjemplo), src = (ej || imgEstado[0]).src
            if (ok) return ej && imgHayNueva
              ? <small className="er-cons" style={{ color: '#92400e' }} title={'Cargó, pero es la IMAGEN DE EJEMPLO (no se reemplazó): ' + src}>Imagen de ejemplo</small>
              : <small className="er-cons" style={{ color: '#166534' }} title={'Cargó · ' + (ej ? 'es la imagen de ejemplo' : 'es la imagen del recurso/actividad') + ': ' + src}>{ej ? 'Imagen de ejemplo' : 'Imagen OK'}</small>
            if (mal.length) { const u = mal[0].src; return <small className="er-cons" style={{ color: '#92400e' }} title={'No cargó: haga clic en la imagen para revisar el enlace (' + u + ')'}>Imagen no cargó</small> }
            return null
          })()}{actual.consumo && /* el servidor solo envía el consumo a administradores */ <small className="er-cons" title="Consumo de la generación de este recurso">{miles(tokensDe(actual.consumo))} tokens · {imagenesDe(actual.consumo)} img · {usd(costoDe(actual.consumo))}{actual.consumo.costo_parcial ? ' (parcial)' : ''}</small>}</div></div>
          {auditor && <FormacionCurso formacion={formacion} />}
          {estado === 'listo' && (
            <div className="er-cab-acc">
              {!soloLectura && (sucio || borrador) && <button type="button" className="er-b pri" onClick={guardar} disabled={!!ocupado || bloqueado} title={bloqueado ? 'No se puede guardar mientras el recurso se regenera, espera en la cola o se publica' : undefined}>{ocupado === 'guardar' ? <><i className="er-gira" aria-hidden="true" />Guardando…</> : 'Guardar cambios'}</button>}
              {puedePublicar && onAprobar && !actual.correccion && ['POR_REVISAR', 'GENERADO', 'ERROR'].includes(actual.estado) && <button type="button" className="er-b ok" onClick={aprobarYPublicar} disabled={!!ocupado || publicandoAhora} title={actVideo ? 'Aprobar la actividad: se arma su ' + formatoDe(actual) + ' y se sube a Drive. El video no se toca.' : 'Aprobar este contenido: se arma el H5P y se sube a Drive'}>{ocupado === 'aprobar' ? 'Enviando…' : publicandoAhora ? 'Publicando…' : actual.estado === 'GENERADO' ? 'Aprobar y volver a publicar' : 'Aprobar y publicar'}</button>}
              {auditor && <button type="button" className="er-b" onClick={descargarUnido} disabled={!!ocupado || partesCargando.length > 0} title={partesDisp.length > 1 ? 'Descarga ' + nombres(partesDisp) + ' en un solo archivo HTML' : 'Descarga lo que está viendo como un archivo HTML'}><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 4v11M7 11l5 5 5-5M4 20h16" /></svg>Descargar HTML</button>}
              {auditor && unidad && <DescargarUnidad nivel={auditor} proyecto={proyecto} propietario={propietario} curso={curso} unidad={unidad.unidad} recursos={recursos} texto="Toda la unidad (.zip)" className="er-b" antes={async () => { confirmarBorradores(); return !hayPendiente() || guardar() }} />}
              <MenuAcciones items={auditor ? [] : [
                puedePublicar && puedeGenerar && onRegenerar && (['POR_REVISAR', 'GENERADO', 'ERROR'].includes(actual.estado) || actual.sinRespuesta) && { k: 'reg', texto: ocupado === 'regenerar' ? 'Regenerando…' : actual.enColaRegenerar ? 'En cola para regenerar' : 'Regenerar', icono: 'M20 11a8 8 0 10-2.3 5.7M20 4v7h-7', onClick: regenerarEste, deshab: !!ocupado || publicandoAhora || !!actual.enColaRegenerar || (actual.correccion && actual.correccion.estado === 'abierta'), titulo: 'Crear de nuevo con la misma plantilla' },
                puedePublicar && puedeGenerar && onRegenerar && faltantes.length > 0 && (['POR_REVISAR', 'GENERADO', 'ERROR'].includes(actual.estado) || actual.sinRespuesta) && { k: 'falta', texto: textoFalta, icono: 'M12 5v14M5 12h14', onClick: generarFalta, deshab: !!ocupado || publicandoAhora || !!actual.enColaRegenerar || (actual.correccion && actual.correccion.estado === 'abierta'), titulo: 'Genera solo lo que le falta a este recurso, sin abrir el popup' },
                puedePublicar && puedeGenerar && onRegenerar && rutasVacias.length > 0 && (['POR_REVISAR', 'GENERADO', 'ERROR'].includes(actual.estado) || actual.sinRespuesta) && { k: 'imgfalta', texto: 'Poner fotos en las que faltan (' + rutasVacias.length + ')', icono: 'M4 5h16v14H4zM8 11l3 3 2-2 4 4', onClick: generarImagenesFaltan, deshab: !!ocupado || publicandoAhora || !!actual.enColaRegenerar || (actual.correccion && actual.correccion.estado === 'abierta'), titulo: 'Busca en el banco una foto para cada imagen vacía, sin tocar las demás' },
                puedeVariante && (['POR_REVISAR', 'GENERADO', 'ERROR'].includes(actual.estado) || actual.sinRespuesta) && { k: 'var', texto: puedeVarianteAct ? 'Cambiar variante del recurso' : 'Cambiar variante', icono: 'M4 7h12M4 12h8M4 17h12M19 5v14', onClick: () => setVarAbierto(true), deshab: !!ocupado || publicandoAhora || !!actual.enColaRegenerar || (actual.correccion && actual.correccion.estado === 'abierta'), titulo: 'Elegir otra variante de plantilla de la misma categoría y regenerar el recurso completo con ella' },
                puedeVarianteAct && (['POR_REVISAR', 'GENERADO', 'ERROR'].includes(actual.estado) || actual.sinRespuesta) && { k: 'varact', texto: seEstrena(actual, true) ? 'Elegir la actividad' : 'Cambiar variante de la actividad', icono: 'M4 7h12M4 12h8M4 17h12M19 5v14', onClick: () => setVarAbierto('actividad'), deshab: !!ocupado || publicandoAhora || !!actual.enColaRegenerar || (actual.correccion && actual.correccion.estado === 'abierta'), titulo: pasaSinPlantillas(actual) ? 'Elegir la plantilla de la actividad y generar solo la actividad; el recurso no se toca' : 'Elegir otra variante del mismo tipo de actividad y generar solo la actividad con ella; el recurso no se toca' },
                puedePedirCorr && !actual.alertaActividad && { k: 'corr', texto: 'Pedir corrección al docente', icono: 'M21 15a2 2 0 01-2 2H7l-4 4V5a2 2 0 012-2h14a2 2 0 012 2z', onClick: pedirCorr, deshab: !!ocupado, titulo: 'El problema depende del guion: se lo envía al docente y este recurso queda bloqueado hasta que lo resuelva' },
                plantillaVista && { k: 'plant', texto: parte === 'actividad' ? 'Abrir la plantilla de la actividad' : parte === 'bibliografia' ? 'Abrir la plantilla de la bibliografía' : 'Abrir la plantilla usada', icono: 'M14 3h7v7M21 3l-9 9M10 5H5a2 2 0 00-2 2v12a2 2 0 002 2h12a2 2 0 002-2v-5', onClick: () => {
                  // La plantilla de la pestaña abierta (recurso, actividad o bibliografía). Categoría: en el recurso «g-08» del nombre; en actividad y bibliografía, el nombre sin la versión («act-g-01-v02» → «ACT-G-01»).
                  const v = String(plantillaVista).toLowerCase(); const m = parte === 'recurso' ? v.match(/^([a-z]-\d+)/i) : v.match(/^(.+?)-v\d+$/i)
                  window.open(veGestion ? location.origin + location.pathname + location.search + '#/plantillas?' + (m ? 'categoria=' + encodeURIComponent(m[1].toUpperCase()) + '&' : '') + 'variante=' + encodeURIComponent(v) : RUTA_API.replace(/[/]api$/, '') + '/plantillas-html/ver/' + encodeURIComponent(plantillaVista), '_blank', 'noopener')
                }, titulo: 'Abre en otra pestaña la variante con la que se generó ' + (parte === 'actividad' ? 'esta actividad' : parte === 'bibliografia' ? 'esta bibliografía' : 'este recurso') },
                puedePublicar && onAprobar && !soloLectura && !actVideo && actual.tieneActividad && !actual.entregable && { k: 'div', texto: ocupado === 'dividir' ? 'Dividiendo…' : 'Dividir actividad', icono: 'M4 6h16M4 12h7M13 12h7M4 18h16', onClick: dividirActividad, deshab: !!ocupado || publicandoAhora, titulo: 'Separa la actividad del recurso en un HTML aparte (no publica nada hasta que usted apruebe y publique).' },
                puedePublicar && onAprobar && !soloLectura && actual.tieneActividad && actual.entregable && { k: 'uni', texto: ocupado === 'unir' ? 'Uniendo…' : 'Unir actividad', icono: 'M4 6h16M4 12h16M4 18h16', onClick: unirActividad, deshab: !!ocupado || publicandoAhora, titulo: 'Vuelve a juntar la actividad con el recurso (no publica nada hasta que usted apruebe y publique).' },
                ...(puedeGenerar && !soloLectura && vozEstado && vozEstado.partes ? (() => {
                  const conIndic = ['actividad', 'recurso'].filter((pt) => vozEstado.partes[pt] && vozEstado.partes[pt].indicacion)
                  return conIndic.map((pt) => ({ k: 'vozrev-' + pt, texto: ocupado === 'voz' ? 'Revisando la plantilla… (puede tardar hasta un minuto)' : 'Revisar si tiene voz' + (conIndic.length > 1 ? (pt === 'recurso' ? ' (recurso)' : ' (actividad)') : ''), icono: 'M11 5L6 9H3v6h3l5 4zM15.5 8.5a5 5 0 010 7', onClick: () => revisarVoz(pt), deshab: !!ocupado || publicandoAhora, titulo: 'El servicio abre la plantilla (' + vozEstado.partes[pt].plantilla + ') en Chrome y comprueba si tiene un botón que lea la indicación. No gasta créditos de ElevenLabs.' }))
                })() : []),
                { k: 'h5p', texto: ocupado === 'h5p' ? (enHtml ? 'Armando el HTML…' : 'Armando el H5P…') : enHtml ? 'Descargar .html' : 'Descargar .h5p', icono: 'M12 4v11M7 11l5 5 5-5M4 20h16', onClick: () => descargar(), deshab: !!ocupado },
                esPres && { k: 'moodle', texto: 'Descargar para Moodle (.html)', icono: 'M12 4v11M7 11l5 5 5-5M4 20h16', onClick: () => descargar('', true), deshab: !!ocupado, titulo: 'La presentación como fragmento HTML para pegar en el editor de Moodle (vista de código)' },
                actual.entregable && { k: 'ent', texto: 'Descargar entregable (.html)', icono: 'M12 4v11M7 11l5 5 5-5M4 20h16', onClick: () => descargar('entregable'), deshab: !!ocupado, titulo: 'Descarga solo la actividad como un .html aparte' }
              ].filter(Boolean)} />
            </div>
          )}
        </header>

        <div className={'er-cols' + (navAbierta ? ' nav' : '')}>
        {recursos.length > 0 && navAbierta && <ListaRecursos auditor={auditor} unidad={unidad} unidades={unidades} onUnidad={cambiarUnidad} revisa={revisa} onRevisar={onRevisar} conAuditoria={conAuditoria} devuelve={respondeAuditor && !soloLectura} recursos={recursos} actualId={recurso.id} parteActual={parte} puedePublicar={puedePublicar} sucio={sucio || borrador} filtro={filtro} onFiltro={setFiltro} busqueda={busqueda} onBusqueda={setBusqueda} onElegir={elegirRecurso} onAprobar={onAprobar} onRegenerarVarios={!soloLectura && puedePublicar && puedeGenerar && onRegenerarVarios ? regenerarVarios : undefined} onQuitarCola={!soloLectura && puedePublicar && puedeGenerar && onQuitarCola ? quitarCola : undefined} antesDeLanzar={antesDeLanzar} revisandoVoz={ocupado === 'voz' ? actual.id : null} />}
        <div className="er-main">
        <div className="er-toasts">
          {msg && (
            <div className={'er-toast ' + msg.tipo} role={msg.tipo === 'bad' ? 'alert' : 'status'}>
              <i className="er-toast-ic" aria-hidden="true">{msg.tipo === 'ok'
                ? <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
                : <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M12 7v6M12 17h.01" /></svg>}</i>
              <p className="er-toast-tx">{textoMsg}</p>
              <button type="button" className="er-toast-x" aria-label="Cerrar aviso" onClick={() => setMsg(null)}>×</button>
            </div>
          )}
          {ocupado === 'voz' && <div className="er-toast info" role="status"><i className="er-toast-ic" aria-hidden="true"><span className="er-gira" /></i><p className="er-toast-tx">Revisando si la plantilla tiene un botón para escuchar la indicación: se abre en el servidor y se prueban sus botones. Puede tardar hasta un minuto.</p></div>}
          {publicandoAhora && <div className="er-toast info" role="status"><i className="er-toast-ic" aria-hidden="true"><span className="er-gira" /></i><p className="er-toast-tx">Publicando en Drive. Este aviso se quita solo al terminar; puede seguir revisando otros recursos mientras tanto.</p></div>}
          {bloqueado && estado === 'listo' && <div className="er-toast info" role="status"><i className="er-toast-ic" aria-hidden="true"><span className="er-gira" /></i><p className="er-toast-tx">{publicandoAhora ? 'Se está publicando' : actual.enColaRegenerar ? 'En cola para regenerar' : 'Generando'}: la edición está desactivada hasta que termine.</p>{!publicandoAhora && !!actual.enColaRegenerar && !soloLectura && puedeGenerar && onQuitarCola && <button type="button" className="er-toast-b" disabled={!!ocupado} onClick={() => quitarCola([actual.codigo])}>Quitar de la cola</button>}</div>}
          {hayNueva && (
            <div className="er-toast warn" role="status">
              <i className="er-toast-ic" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M12 7v6M12 17h.01" /></svg></i>
              <div className="er-toast-tx"><b>Hay una versión nueva de este recurso.</b>{(sucio || borrador) && <span> Se perderán los cambios sin guardar; si guarda, pisará la versión nueva.</span>}
                <div className="er-toast-acc"><button type="button" className="er-b" onClick={pedirNueva}>Cargar la versión nueva</button>{(sucio || borrador) && <button type="button" className="er-b" onClick={copiarCambios}>Copiar mis cambios</button>}</div></div>
            </div>
          )}
          {ocupado === 'h5p' && <div className="er-toast info" role="status"><i className="er-toast-ic" aria-hidden="true"><span className="er-gira" /></i><p className="er-toast-tx">Armando el {enHtml ? 'HTML' : 'H5P'} con los cambios. Suele tardar unos 3 segundos; en algunos casos hasta 90. No cierre esta ventana.</p></div>}
        </div>

        {propietario && !soloLectura && !auditor && <PanelCorreccion proyecto={proyecto} propietario={propietario} recurso={actual} onCambio={onActualizar} senal={senalCorr} />}
        <PanelAuditoria proyecto={proyecto} propietario={propietario} recurso={actual} parte={parte} disponibles={estado === 'listo' ? partesDisp : undefined} onParte={(p) => elegirRecurso(actual, p)} rol={auditor ? 'auditor' : respondeAuditor && !soloLectura ? 'disenador' : ''} nivel={auditor || 0} listo={estado === 'listo' && !hayNueva && !nuevaVersion && !ocupado} onCambio={onActualizar} pendiente={sucio || borrador} guardarAntes={guardarParaAprobar} pagina={paginaSola}
          siguiente={auditor ? siguientePorRevisar(recursos.filter((r) => r.unidad === recurso.unidad), recurso.id, auditor) : null} onSiguiente={elegirRecurso} />
        {!auditor && !actVideo && noRegenerado(actual) && (
          <div className="er-alerta-act ver" role="status">
            <div className="er-alerta-fila">
              <svg className="er-alerta-ic" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3l10 18H2zM12 10v5M12 18v.01" /></svg>
              <span className="er-alerta-res">{noRegenerado(actual)}</span>
            </div>
          </div>
        )}
        {!auditor && actual.alertaActividad && (() => {
          const ver = alertaVer === actual.id, aviso = avisoActividad(actual.alertaActividad, !!actual.tieneActividad || !!actual.actividadVideo)
          return (
            <div className={'er-alerta-act' + (ver ? ' ver' : '')} role="alert">
              <div className="er-alerta-fila">
                <svg className="er-alerta-ic" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3l10 18H2zM12 10v5M12 18v.01" /></svg>
                <b>Alerta de actividad</b>
                <span className="er-alerta-res" title={ver ? undefined : aviso.texto + ' ' + aviso.hacer}>{aviso.texto}</span>
                <button type="button" className="er-alerta-mas" aria-expanded={ver} onClick={() => setAlertaVer(ver ? null : actual.id)}>{ver ? 'ver menos' : 'ver más'}</button>
                {puedePedirCorr && <button type="button" className="er-alerta-btn" onClick={pedirCorr} title="El problema depende del guion: se lo envía al docente y este recurso queda bloqueado hasta que lo resuelva">Pedir corrección al docente</button>}
              </div>
              {ver && <small className="er-alerta-pie">{aviso.hacer}</small>}
            </div>
          )
        })()}
        {!auditor && sinSuActividad(actual) && (
          <div className="er-alerta-act ver" role="status">
            <div className="er-alerta-fila">
              <svg className="er-alerta-ic" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3l10 18H2zM12 10v5M12 18v.01" /></svg>
              <span className="er-alerta-res">Este recurso lleva actividad y todavía no se le ha elegido plantilla.</span>
              {puedeElegir && botonElegir(actual) && <button type="button" className="er-alerta-btn" disabled={!!ocupado} onClick={() => setVarAbierto('actividad')}>{botonElegir(actual).texto}</button>}
            </div>
          </div>
        )}

        <div className="er-herr">
        {estado === 'listo' && partesDisp.length > 1 && (
          <div className="er-partes" role="tablist" aria-label="Partes del recurso">
            {partesDisp.map((k) => <button key={k} type="button" role="tab" aria-selected={parte === k} className={parte === k ? 'on' : ''} disabled={partesCargando.includes(k)} title={partesCargando.includes(k) ? 'Cargando…' : undefined} onClick={() => cambiarParte(k)}>{NOMBRE_PARTE[k]}{(() => { const x = auditor && porPartes(actual, auditor).find((y) => y.p === k); return x && ['aprobada', 'cambio'].includes(x.estado) && <i className={'er-parte-aud' + (x.estado === 'aprobada' ? ' verde' : '')}>{x.texto}</i> })()}{partesPedidas(actual.auditoria).includes(k) && (actual.auditoria.estado === 'correccion' ? <i className="er-parte-aud">{auditor ? 'En corrección' : 'Por corregir'}</i> : <i className="er-parte-aud azul">Corregida</i>)}</button>)}
          </div>
        )}

        {estado === 'listo' && (
          <div className="er-barra">
              <div className="er-modos" role="tablist" aria-label="Distribución">
                {[['dividida', 'Dividida', 'M3 5h18v14H3zM12 5v14'], ['flotante', 'Panel flotante', 'M3 5h18v14H3zM11 11h8v6h-8z'], ['recurso', 'Solo recurso', 'M4 5h16v14H4zM4 9h16']].map(([k, t, d]) => (
                  <button key={k} type="button" role="tab" aria-selected={modo === k} aria-label={t} title={t} className={'er-modo-' + k + (modo === k ? ' on' : '')} onClick={() => setModo(k)}>
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg><span>{t}</span>
                  </button>
                ))}
              </div>
              {modo === 'dividida' && (
                <div className="er-opc">
                  <div className="er-pesos" role="group" aria-label="Proporción">
                    {pesos.map(([t, v]) => <button key={t} type="button" aria-label={t} title={t} className={Math.abs(frac - v) < 0.02 ? 'on' : ''} onClick={() => setFrac(v)}>{Math.round(v * 100)}</button>)}
                  </div>
                  <button type="button" className="er-op" onClick={() => setOrient(orient === 'h' ? 'v' : 'h')} aria-label={orient === 'h' ? 'Arriba / abajo' : 'Lado a lado'} title={orient === 'h' ? 'Arriba / abajo' : 'Lado a lado'}>
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={orient === 'h' ? 'M4 4h16v16H4zM4 12h16' : 'M4 4h16v16H4zM12 4v16'} /></svg>
                  </button>
                  <button type="button" className="er-op" onClick={() => setInvertido(!invertido)} aria-label="Intercambiar de lado" title="Intercambiar de lado">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M7 7h13l-4-4M17 17H4l4 4" /></svg>
                  </button>
                </div>
              )}
              <span className="er-sp" />
              {!(ladoVista === 'textos' && modo !== 'recurso') && !textosAbierto && <BotonTextos n={campos.length} onAbrir={() => abrirTextos(true)} />}
              {!soloLectura && <label className={'er-modo er-modo-barra' + (activo ? ' on' : '')} title="Con esto activo, un clic en cualquier texto del recurso lo abre para editarlo">
                <input type="checkbox" checked={activo} onChange={(e) => cambiarModo(e.target.checked)} />
                <i className="er-sw" aria-hidden="true" />
                Editar con clic
              </label>}
            </div>
        )}
        </div>

            <div ref={cuerpo} className={'er-cuerpo er-m-' + (modo === 'recurso' && estado === 'sinContenido' && pasaSinPlantillas(actual) ? 'dividida' : modo) /* sin recurso que ver, al menos su guion */ + ' er-o-' + orient + (invertido ? ' er-inv' : '')} style={{ '--f': frac }}>
              <div className="er-vista">
                {estado === 'listo' && marcada && <iframe key={marcada.token} ref={marcoMapa} title="Mapa de textos" aria-hidden="true" tabIndex={-1} sandbox="allow-scripts" srcDoc={marcada.html} style={{ position: 'absolute', left: -10000, top: 0, width: 1024, height: 768, border: 0, visibility: 'hidden', pointerEvents: 'none' }} />}
                {estado === 'listo' && pagina && <iframe key={pagina.token} ref={marco} className="er-marco" title="Vista del recurso" sandbox="allow-scripts" srcDoc={pagina.html} />}
                {estado === 'listo' && !(ladoVista === 'textos' && modo !== 'recurso') && <PanelTextos abierto={textosAbierto} onCerrar={() => abrirTextos(false)} campos={campos} soloLectura={soloLectura || bloqueado} onGuardar={editarCampo} onVer={resaltarCampo} onBorrador={anotarBorrador} onEnfocar={alEnfocarCampo} listas={listasContenido} onAgregar={agregarEnLista} onQuitar={quitarDeLista} onMover={moverEnLista} aviso={msg && msg.tipo === 'warn' ? textoMsg : null} estado={estadoTextos} />}
                {estado === 'sinContenido' && actVideo && <SinActividadVideo r={actual} ocupado={!!ocupado} onGenerar={puedePublicar && puedeGenerar && !soloLectura && onRegenerar ? regenerarEste : undefined} onQuitar={!soloLectura && puedeGenerar && onQuitarCola ? () => quitarCola([actual.codigo]) : undefined} onElegir={puedeElegir ? () => setVarAbierto('actividad') : undefined} />}
                {estado === 'sinContenido' && sinGenerar && <RecursoSinPlantilla r={actual} ocupado={!!ocupado} onElegir={puedeElegir ? () => setVarAbierto(true) : undefined} />}
                {estado === 'sinContenido' && !actVideo && !sinGenerar && <div className="er-estado">{actual.esperando || actual.estado === 'EN_PROCESO' || actual.publicando ? <CargaRecurso tam="grande" /> : <i className="er-estado-ic info" aria-hidden="true">{actual.estado === 'PENDIENTE' ? '…' : 'i'}</i>}<b>{actual.esperando ? 'Los recursos se están generando' : actual.publicando ? 'Este recurso se está publicando' : actual.estado === 'EN_PROCESO' ? 'Este recurso se está generando' : actual.estado === 'PENDIENTE' ? 'Este recurso todavía no se genera' : actual.estado === 'ERROR' ? 'La generación de este recurso falló' : 'Este recurso no se puede editar aquí'}</b><span>{actual.esperando ? 'Se irán habilitando en la lista a medida que se generen; el primero se abrirá solo.' : actual.publicando ? 'Se está armando el H5P y subiéndolo a Drive. Cuando termine, el recurso aparecerá como «Aprobado».' : actual.estado === 'EN_PROCESO' || actual.estado === 'PENDIENTE' ? 'Cuando termine, aparecerá en la lista como «Por revisar» y podrá abrirlo para corregir sus textos.' : actual.estado === 'ERROR' ? (actual.observaciones ? actual.observaciones + ' ' : '') + 'No hay contenido que mostrar. Si el error se repite con esta variante, use «Cambiar variante» para generarlo con otra.' : 'Se generó antes de que Praxia guardara su contenido, así que sus textos no se pueden corregir desde esta pantalla.'}</span>{actual.estado === 'ERROR' && !actual.esperando && !actual.publicando && puedePublicar && puedeGenerar && !soloLectura && (onActualizar || onRegenerar) && (() => {
                  // Recurso con error y sin contenido: la barra de acciones no se muestra (depende del contenido), así que las dos salidas van aquí.
                  const deshab = !!ocupado || !!actual.enColaRegenerar || (actual.correccion && actual.correccion.estado === 'abierta')
                  return <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap', marginTop: 14 }}>
                    {puedeVariante && <button type="button" className="er-b pri" onClick={() => setVarAbierto(true)} disabled={deshab}>Cambiar variante</button>}
                    {onRegenerar && <button type="button" className="er-b" onClick={regenerarEste} disabled={deshab}>{ocupado === 'regenerar' ? 'Regenerando…' : actual.enColaRegenerar ? 'En cola para regenerar' : 'Regenerar con la misma variante'}</button>}
                  </div>
                })()}</div>}
                {estado === 'cargando' && <div className="er-estado"><CargaRecurso tam="grande" etiqueta="Abriendo el recurso" /><b>Abriendo el recurso…</b><span>Se está preparando la plantilla con su contenido.</span></div>}
                {estado === 'error' && (sinPlantilla && (actual.enColaRegenerar || (actual.estado === 'EN_PROCESO' && !actual.sinRespuesta))
                  ? <div className="er-estado" role="status"><CargaRecurso tam="grande" /><b>{actual.enColaRegenerar ? 'Este recurso está en cola para regenerarse' : 'Este recurso se está generando'}</b><span>Cuando termine, se abrirá aquí con la plantilla nueva.</span></div>
                  : <div className="er-estado mal" role="alert"><i className="er-estado-ic" aria-hidden="true">!</i><b>{sinPlantilla ? 'La plantilla de ' + (actVideo ? 'esta actividad' : 'este recurso') + ' ya no existe' : 'No se pudo abrir el editor'}</b>{sinPlantilla && actual.observaciones && (actual.estado === 'ERROR' || actual.observaciones.startsWith('No se regeneró')) && <span>{actual.observaciones}</span>}<span>{sinPlantilla
                    ? 'Se generó con ' + sinPlantilla.toUpperCase() + ', que ya no está en Praxia. ' + (puedeVariante ? 'Elija otra de su categoría y el recurso se generará de nuevo con ella.' : 'Avise a diseño para que elija otra.')
                    : error}</span>{sinPlantilla && puedeVariante && <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap', marginTop: 14 }}>
                      <button type="button" className="er-b pri" onClick={() => setVarAbierto(true)} disabled={!!ocupado || publicandoAhora || !!actual.enColaRegenerar || (actual.correccion && actual.correccion.estado === 'abierta')}>Cambiar variante</button>
                    </div>}</div>)}
              </div>
              <div className={'er-asa' + (arrastre && arrastre.tipo === 'divisor' ? ' act' : '')} role="separator" aria-label="Repartir el espacio entre la vista y el guion" onPointerDown={(e) => empezar('divisor', e)} {...ptr}><i /></div>
              <aside className={'er-lado' + (flota.min && modo === 'flotante' ? ' min' : '')} style={estiloLado} aria-label="Guion del recurso">
                <div className="er-lado-cab" onPointerDown={modo === 'flotante' ? (e) => { if (!e.target.closest('button') && !e.target.closest('a')) empezar('mover', e) } : undefined} {...(modo === 'flotante' ? ptr : {})}>
                  <div className="er-lado-tt" title={modo === 'flotante' ? 'Arrastre desde aquí para mover el panel; cambie su tamaño desde la esquina' : undefined}>
                    <b>{actVideo ? 'Guion del video' : 'Guion del recurso'}</b>
                    <span>{urlGuion ? 'Para leerlo y compararlo con ' + (actVideo ? 'la actividad' : 'el recurso') : 'Sin guion para mostrar'}</span>
                  </div>
                  <div className="er-lado-sel" role="tablist" aria-label="Contenido del panel">
                    <button type="button" role="tab" aria-selected={ladoVista === 'guion'} className={ladoVista === 'guion' ? 'on' : ''} onClick={() => cambiarLado('guion')}>Guion</button>
                    <button type="button" role="tab" aria-selected={ladoVista === 'textos'} className={ladoVista === 'textos' ? 'on' : ''} onClick={() => cambiarLado('textos')}>Textos</button>
                  </div>
                  {urlGuion && !auditor && ladoVista === 'guion' && <div className="er-guion-modo" role="group" aria-label="Modo del guion">
                    <button type="button" className={guionEdita ? '' : 'on'} aria-pressed={!guionEdita} onClick={() => cambiarModoGuion(false)}>Solo lectura</button>
                    <button type="button" className={guionEdita ? 'on' : ''} aria-pressed={guionEdita} onClick={() => cambiarModoGuion(true)}>Editar</button>
                  </div>}
                  {ladoVista === 'guion' && actual.enlaceGuion && <a className="er-link" href={actual.enlaceGuion} target="_blank" rel="noopener noreferrer" aria-label="Abrir en otra pestaña" title="Abrir en otra pestaña"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M14 3h7v7M21 3l-9 9M10 5H5a2 2 0 00-2 2v12a2 2 0 002 2h12a2 2 0 002-2v-5" /></svg></a>}
                  {modo === 'flotante' && <button type="button" className="er-mini" aria-label={flota.min ? 'Expandir el panel' : 'Minimizar el panel'} onClick={() => setFlota((f) => ({ ...f, min: !f.min }))}><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true"><path d={flota.min ? 'M5 12h14M12 5v14' : 'M5 12h14'} /></svg></button>}
                </div>
                {ladoVista === 'guion' && urlGuion && guionEdita && <p className="er-guion-nota">Edita el documento original. Necesita sesión de Google con permiso de edición. Si no se ve, ábralo con el botón de arriba.</p>}
                {ladoVista === 'textos' && <div className="er-lado-cuerpo er-lado-textos">{estado === 'listo' ? <CuerpoTextos campos={campos} soloLectura={soloLectura || bloqueado} onGuardar={editarCampo} onVer={resaltarCampo} onBorrador={anotarBorrador} onEnfocar={alEnfocarCampo} listas={listasContenido} onAgregar={agregarEnLista} onQuitar={quitarDeLista} onMover={moverEnLista} aviso={msg && msg.tipo === 'warn' ? textoMsg : null} estado={estadoTextos} /> : <p className="er-vacio">Los textos estarán disponibles cuando se abra el recurso.</p>}</div>}
                {ladoVista === 'guion' && <div className="er-lado-cuerpo guion">
                  {urlGuion
                    ? <iframe key={urlGuion} className="er-guion-marco" title="Guion del recurso" credentialless={!guionEdita} src={urlGuion} sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox" />
                    : <p className="er-vacio">{actual.enlaceGuion ? 'El guion de este recurso no es un documento de Google que se pueda mostrar aquí. Ábralo con el enlace de arriba.' : 'Este recurso no tiene enlace al guion todavía.'}</p>}
                </div>}
                {modo === 'flotante' && !flota.min && <span className="er-redim" aria-hidden="true" onPointerDown={(e) => empezar('redim', e)} {...ptr}><svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M11 1L1 11M11 6L6 11" /></svg></span>}
              </aside>
              {arrastre && <div className={'er-capa ' + arrastre.tipo} onPointerMove={mover} onPointerUp={soltar} onPointerCancel={soltar} />}
            </div>

        {estado === 'listo' && !(auditor && soloLectura) && (
            <footer className={'er-estadobar' + (sucio || borrador || porSubir ? ' sucio' : '')}>
              <span className="er-punto" aria-hidden="true" />
              <b>{sucio || borrador ? 'Cambios sin guardar' : porSubir ? (porDevolver(actual) ? 'Guardado, se publica al devolverlo' : 'Guardado, falta publicar') : msg && msg.tipo === 'ok' ? 'Guardado' : 'Sin cambios pendientes'}</b>
              {!soloLectura && (sucio || borrador) && <>
                <button type="button" className="er-b er-b-s er-deshacer" onMouseDown={(e) => e.preventDefault()} onClick={deshacer} disabled={bloqueado || !hayHistoria} title="Deshacer el último cambio (Ctrl + Z)">Deshacer</button>
                <button type="button" className="er-b er-b-s er-descartar" onClick={descartar} disabled={ocupado === 'guardar'}>Descartar cambios</button>
              </>}
              <span className="er-sp" />
              {!soloLectura && <span className="er-ayuda" title="Clic en un texto para editarlo · en botones y pestañas, use el lápiz · Ctrl + Enter aplica · Esc cancela">Clic en un texto para editarlo · en botones y pestañas, use el lápiz · Ctrl + Enter aplica · Esc cancela</span>}
            </footer>
        )}
        </div>
        </div>
      </div>
      {dlgImg !== null && (
        <div className="er-dlg-fondo" onMouseDown={(e) => { if (e.target === e.currentTarget && !ocupado) { e.preventDefault(); cerrarDlg() } }}>
          <DialogoFoco como="form" className="er-dlg" role="dialog" aria-modal="true" aria-label={dlgImgRuta ? 'Imagen · ' + rutaLegible(dlgImgRuta) : 'Enlace de la imagen'} onSubmit={(e) => { e.preventDefault(); if (imgDlgValida && !ocupado) guardarImagen(ponerEnfoque(dlgImg.trim(), dlgEnf.x, dlgEnf.y)) }} onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (!ocupado) cerrarDlg() } }}>
            <div className="er-dlg-cab">
              <b>{dlgImgRuta ? 'Imagen · ' + rutaLegible(dlgImgRuta) : actVideo ? 'Imagen principal de la actividad' : 'Imagen principal del recurso'}</b>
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
                  <small className="er-cons">Arrastre la imagen para elegir qué parte se ve en el cuadro</small>
                  <button type="button" className="er-b" onClick={() => setDlgEnf({ x: 50, y: 50 })} disabled={dlgEnf.x === 50 && dlgEnf.y === 50}>Centrar</button>
                </div>
              </div>
            ) : <small className="er-cons">Este espacio aún no tiene imagen: elija una foto del banco.</small>}
            <section className="er-dlg-sec">
              <span className="er-enc-tit">Cambiar la imagen</span>
              <div className="er-dlg-acc">
                <button type="button" className="er-b pri" autoFocus onClick={() => setBancoAbierto(true)} disabled={!!ocupado}>Elegir del banco</button>
                <button type="button" className="er-b" onClick={() => guardarImagen('')} disabled={!!ocupado || (!dlgImgRuta && !imgActual)}>Quitar imagen</button>
              </div>
              <small className="er-cons">O pegue el enlace de otra imagen</small>
              <input type="url" aria-label="Enlace de otra imagen" value={dlgImg} maxLength={2000} placeholder="https://…" onChange={(e) => { setDlgImg(e.target.value); setDlgEnf({ x: 50, y: 50 }); setImgNat(null) }} aria-invalid={!imgDlgValida} />
              {!imgDlgValida && <small className="mal">Debe empezar con https:// y no llevar espacios ni comillas.</small>}
            </section>
            </div>
            <div className="er-dlg-acc er-dlg-pie">
              <span className="er-sp" />
              <button type="button" className="er-b" onClick={() => setDlgImg(null)} disabled={!!ocupado}>Cancelar</button>
              <button type="submit" className="er-b pri" disabled={!!ocupado || !imgDlgValida}>{ocupado === 'imagen' ? 'Guardando…' : 'Guardar'}</button>
            </div>
          </DialogoFoco>
        </div>
      )}
      {verDoc && (
        <div className="er-dlg-fondo" onMouseDown={(e) => { if (e.target === e.currentTarget) setVerDoc(null) }} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setVerDoc(null) } }}>
          <DialogoFoco className="er-dlg er-doc" role="dialog" aria-modal="true" aria-label={'Documento: ' + (verDoc.titulo || 'PDF')}>
            <div className="er-dlg-cab">
              <b>{verDoc.titulo || 'Documento'}</b>
              <span className="er-sp" />
              <a className="er-b" href={verDoc.url} target="_blank" rel="noopener noreferrer">Abrir en otra pestaña</a>
              <button type="button" className="er-b" autoFocus onClick={() => setVerDoc(null)}>Cerrar</button>
            </div>
            <iframe className="er-doc-marco" title={'Documento: ' + (verDoc.titulo || 'PDF')} src={verDoc.url + '#view=FitH'} />
          </DialogoFoco>
        </div>
      )}
      {bancoAbierto && <SelectorBancoFotos onCancelar={() => setBancoAbierto(false)} onElegir={(url) => { setDlgImg(url); setDlgEnf({ x: 50, y: 50 }); setImgNat(null); setBancoAbierto(false) }} />}
      <span className="er-foco" tabIndex={0} onFocus={() => enfocarExtremo(0)} />
    </div>,
    document.body
  )
}
