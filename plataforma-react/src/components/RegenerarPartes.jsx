import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { RUTA_API } from '../lib/api.js'
import { esUrlImagen } from '../lib/consumo.js'
import { llevaFoto } from '../lib/imagenes-h5p.js'
import { esFotoBanco } from '../lib/fotosBanco.js'
import { IconoAviso, sinSegundoClic } from './Confirmar.jsx'
import './confirmar.css'
import './regenerar-partes.css'

const FOCO = 'button:not([disabled]),[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])'
const RE_CLAVE_IMG = /(^|_)(url|src|imagen|image)$|(Url|Src)$/

// Recorre un contenido y devuelve las imágenes https con la ruta exacta del campo (a.b[2].c). «prefijo»: 'actividad:' para las de la actividad.
export function imagenesDelContenido(contenido, prefijo = '', excluir = '') {
  const salida = []
  const ir = (v, ruta, clave, prof) => {
    if (prof > 12 || salida.length >= 50) return
    if (typeof v === 'string') { if (ruta && RE_CLAVE_IMG.test(clave) && esUrlImagen(v) && v !== excluir) salida.push({ ruta: prefijo + ruta, url: v }); return }
    if (Array.isArray(v)) { v.forEach((x, i) => ir(x, ruta + '[' + i + ']', clave, prof + 1)); return }
    if (v && typeof v === 'object') for (const k of Object.keys(v)) ir(v[k], ruta ? ruta + '.' + k : k, k, prof + 1)
  }
  ir(contenido, '', '', 0)
  return salida
}

// Campos de imagen vacíos (imagen nueva sin generar). Criterio conservador: un campo vacío cuenta solo si (a) su clave es inequívocamente de imagen
// (imagen_url, image_url, img, img_url, image, imageUrl, imagenUrl) o (b) la misma ruta genérica (a[].b) ya tiene en otro elemento una imagen https real.
// Nunca cuentan url, video_url, enlace_url, link, href ni «imagen» vacía (suele ser la descripción de la imagen, un texto).
const RE_CLAVE_IMG_VACIA = /^(imagen_url|image_url|img_url|imagenUrl|imageUrl|img|image)$/i
const RE_CLAVE_NO_IMG = /^(url|video_url|enlace_url|link|href)$/i
const genericaRuta = (r) => r.replace(/\[\d+\]/g, '[]')
export function imagenesVaciasDelContenido(contenido, prefijo = '') {
  const reales = new Set(imagenesDelContenido(contenido).map((x) => genericaRuta(x.ruta)))
  const salida = []
  const ir = (v, ruta, clave, prof) => {
    if (prof > 12 || salida.length >= 50) return
    if (typeof v === 'string') {
      if (ruta && !v.trim() && !RE_CLAVE_NO_IMG.test(clave) && (RE_CLAVE_IMG_VACIA.test(clave) || (RE_CLAVE_IMG.test(clave) && reales.has(genericaRuta(ruta))))) salida.push({ ruta: prefijo + ruta, url: '', vacia: true })
      return
    }
    if (Array.isArray(v)) { v.forEach((x, i) => ir(x, ruta + '[' + i + ']', clave, prof + 1)); return }
    if (v && typeof v === 'object') for (const k of Object.keys(v)) ir(v[k], ruta ? ruta + '.' + k : k, k, prof + 1)
  }
  ir(contenido, '', '', 0)
  return salida
}

// Lo que el docente puede elegir regenerar del recurso, según lo vigente: contenido (c.contenido), actividad y bibliografía (con su contenido) y la imagen principal.
// ejemplos: { recurso, actividad } = contenido de ejemplo de su plantilla; los espacios de foto que la plantilla no lleva no se ofrecen.
export function imagenesDelRecurso(c, ejemplos = {}) {
  const lista = []
  const principal = c && esUrlImagen(c.imagenUrl) ? c.imagenUrl : ''
  if (principal) lista.push({ ruta: 'IMAGEN_EJEMPLO', url: principal, etiqueta: 'Imagen principal' })
  if (c && c.contenido) lista.push(...imagenesDelContenido(c.contenido, '', principal).map((x, i) => ({ ...x, etiqueta: 'Imagen del recurso ' + (i + 1) })))
  const deAct = c && c.actividad && c.actividad.contenido && esUrlImagen(c.actividad.imagen_url) ? c.actividad.imagen_url : '' // se guarda aparte del contenido
  if (deAct) lista.push({ ruta: 'actividad:IMAGEN_EJEMPLO', url: deAct, etiqueta: 'Imagen principal de la actividad' })
  if (c && c.actividad && c.actividad.contenido) lista.push(...imagenesDelContenido(c.actividad.contenido, 'actividad:', deAct).map((x, i) => ({ ...x, etiqueta: 'Imagen de la actividad ' + (i + 1) })))
  if (c && c.contenido) lista.push(...imagenesVaciasDelContenido(c.contenido).filter((x) => llevaFoto(x.ruta, ejemplos.recurso, c.contenido)).map((x, i) => ({ ...x, etiqueta: 'Imagen sin foto ' + (i + 1) })))
  if (c && c.actividad && c.actividad.contenido) lista.push(...imagenesVaciasDelContenido(c.actividad.contenido, 'actividad:').filter((x) => llevaFoto(x.ruta.slice('actividad:'.length), ejemplos.actividad, c.actividad.contenido)).map((x, i) => ({ ...x, etiqueta: 'Imagen sin foto de la actividad ' + (i + 1) })))
  return lista
}

// Contenido de ejemplo de las plantillas del recurso (solo si hay fotos vacías que comprobar); sin él se cuenta como siempre.
async function ejemplosDe(c) {
  const uno = (p, contenido) => (p && contenido && imagenesVaciasDelContenido(contenido).length
    ? fetch(RUTA_API.replace(/\/api$/, '') + '/plantillas-html/' + encodeURIComponent(p) + '.schema.json?ejemplo=1', { signal: AbortSignal.timeout(5000) }).then((r) => (r.ok ? r.json() : null)).then((j) => (j && j.ejemplo) || null).catch(() => null)
    : null)
  const a = (c && c.actividad) || {}
  const [recurso, actividad] = await Promise.all([uno(c && c.plantilla, c && c.contenido), uno(a.plantilla, a.contenido)])
  return { recurso, actividad }
}

// Ventana para elegir qué regenerar: todo (por defecto) o solo partes (texto, imágenes —las que faltan o las elegidas—, actividad, bibliografía).
// «cargar»: async () => contenido vigente del recurso ({contenido, actividad, bibliografia, imagenUrl}); sirve para listar las miniaturas.
// onConfirmar recibe null (todo) o { partes, imagenes? }.
export default function RegenerarPartes({ recurso, cargar, taller, onConfirmar, onCancelar }) {
  const [vigente, setVigente] = useState(null)
  const [ejemplos, setEjemplos] = useState({})
  const [errorCarga, setErrorCarga] = useState('')
  const [modo, setModo] = useState('todo')
  const faltaAct0 = !!recurso.aplicaActividad && !recurso.tieneActividad
  const faltaBib0 = !/-(PRES|VI)$/.test(recurso.codigo || '') && !recurso.tieneBibliografia
  const [partes, setPartes] = useState({ recurso: false, imagenes: false, actividad: faltaAct0, bibliografia: faltaBib0 })
  const [modoImg, setModoImg] = useState('faltan')
  const [elegidas, setElegidas] = useState({})
  const [noAbren, setNoAbren] = useState({}) // miniaturas cuyo enlace no carga: se marcan solas para rehacerlas
  const caja = useRef(null)
  const principal = useRef(null)
  const cancelarRef = useRef(onCancelar)
  cancelarRef.current = onCancelar

  useEffect(() => {
    let vivo = true
    ;(async () => { try { const c = await cargar(); const e = await ejemplosDe(c); if (vivo) { setEjemplos(e); setVigente(c || {}) } } catch (e) { if (vivo) { setVigente({}); setErrorCarga((e && e.message) || 'No se pudo leer el contenido del recurso.') } } })()
    return () => { vivo = false }
  }, [cargar])

  useEffect(() => {
    const previo = document.activeElement
    if (principal.current) principal.current.focus()
    const tecla = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); cancelarRef.current(); return }
      if (e.key !== 'Tab' || !caja.current) return
      const l = [...caja.current.querySelectorAll(FOCO)]
      if (!l.length) { e.preventDefault(); return }
      const a = document.activeElement
      if (!caja.current.contains(a)) { e.preventDefault(); l[0].focus() }
      else if (e.shiftKey && a === l[0]) { e.preventDefault(); l[l.length - 1].focus() }
      else if (!e.shiftKey && a === l[l.length - 1]) { e.preventDefault(); l[0].focus() }
    }
    document.addEventListener('keydown', tecla, true)
    return () => { document.removeEventListener('keydown', tecla, true); if (previo && previo.focus) previo.focus() }
  }, [])

  const tieneActividad = !!(vigente ? vigente.actividad : recurso.tieneActividad)
  const tieneBibliografia = !!(vigente ? vigente.bibliografia : recurso.tieneBibliografia)
  // Mismas reglas que el servidor: actividad si está asignada o ya existe; bibliografía en todo salvo presentación (PRES) y video (VI).
  const aplicaActividad = tieneActividad || !!recurso.aplicaActividad
  const aplicaBibliografia = tieneBibliografia || !/-(PRES|VI)$/.test(recurso.codigo || '')
  const imagenes = useMemo(() => imagenesDelRecurso(vigente, ejemplos), [vigente, ejemplos])
  // «Solo las que faltan»: sin lista, el servicio genera todo espacio vacío, también los que la plantilla no lleva. Si los hay, se manda la lista de los que sí.
  const sobran = useMemo(() => imagenesDelRecurso(vigente).length > imagenes.length, [vigente, imagenes])
  useEffect(() => { const v = imagenes.filter((x) => x.vacia); if (v.length) setElegidas((e) => (Object.keys(e).length ? e : Object.fromEntries(v.map((x) => [x.ruta, true])))) }, [imagenes]) // preselecciona las que faltan
  const rutasBanco = new Set(imagenes.filter((x) => esFotoBanco(x.url)).map((x) => x.ruta))
  const marcadas = Object.keys(elegidas).filter((k) => elegidas[k] && !rutasBanco.has(k))
  const faltantes = imagenes.filter((x) => !rutasBanco.has(x.ruta) && (x.vacia || noAbren[x.ruta])).map((x) => x.ruta)
  const hayParte = (partes.recurso || partes.imagenes || (partes.actividad && aplicaActividad) || (partes.bibliografia && aplicaBibliografia))
  const faltaImagen = modo === 'partes' && partes.imagenes && modoImg === 'elegir' && !marcadas.length
  const video = !!recurso.actividadVideo // de un video solo hay actividad: se rehace completa o solo algunas de sus imágenes
  const puede = modo === 'todo' || modo === 'claude' || (modo === 'partes' && (video ? marcadas.length > 0 : hayParte && !faltaImagen))

  const confirmar = () => {
    if (!puede) return
    if (modo === 'claude') { onConfirmar({ claude: true }); return }
    if (modo === 'todo') { onConfirmar(null); return }
    if (video) { onConfirmar({ partes: ['imagenes'], imagenes: marcadas }); return }
    const lista = ['recurso', 'imagenes', 'actividad', 'bibliografia'].filter((k) => partes[k] && (k !== 'actividad' || aplicaActividad) && (k !== 'bibliografia' || aplicaBibliografia))
    onConfirmar({ partes: lista, ...(lista.includes('imagenes') && modoImg === 'elegir' ? { imagenes: marcadas } : lista.includes('imagenes') && sobran && faltantes.length ? { imagenes: faltantes } : {}) })
  }
  const marca = (k) => (e) => setPartes((p) => ({ ...p, [k]: e.target.checked }))
  const miniaturas = vigente === null
    ? <small className="rg-nota">Leyendo las imágenes del recurso…</small>
    : imagenes.length === 0
      ? <small className="rg-nota">{errorCarga || 'Este recurso no tiene imágenes para elegir.'}</small>
      : <ul className="rg-miniaturas">
        {imagenes.map((im) => {
          const banco = esFotoBanco(im.url) // las fotos del banco no se regeneran
          return (
          <li key={im.ruta}>
            <label className={'rg-mini' + (!banco && elegidas[im.ruta] ? ' on' : '')} title={banco ? 'Ya es una foto del banco. Para cambiarla, ábrala en el editor.' : im.ruta} style={banco ? { opacity: 0.6, cursor: 'not-allowed' } : undefined}>
              {im.vacia || noAbren[im.ruta] ? <span style={{ display: 'block', padding: '18px 6px', textAlign: 'center', fontSize: 12, color: noAbren[im.ruta] ? '#92400e' : '#6b7280' }}>{noAbren[im.ruta] ? 'No abre' : 'Sin foto'}</span> : <img src={im.url} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => { setNoAbren((x) => ({ ...x, [im.ruta]: true })); if (!banco) setElegidas((x) => (im.ruta in x ? x : { ...x, [im.ruta]: true })) }} />}
              <span className="rg-mini-pie"><input type="checkbox" disabled={banco} checked={!banco && !!elegidas[im.ruta]} onChange={(e) => setElegidas((x) => ({ ...x, [im.ruta]: e.target.checked }))} /><span>{banco ? 'Ya es del banco' : im.etiqueta}</span></span>
            </label>
          </li>
          )
        })}
      </ul>

  return createPortal(
    <div className="cf-fondo" onMouseDownCapture={sinSegundoClic} onClickCapture={sinSegundoClic} onMouseDown={(e) => { if (e.target === e.currentTarget) onCancelar() }}>
      <div className="cf-caja cf-peligro rg-caja" ref={caja} role="dialog" aria-modal="true" aria-labelledby="rg-titulo">
        <div className="cf-icono">{IconoAviso}</div>
        <h2 id="rg-titulo" className="cf-titulo">¿Qué desea regenerar?</h2>
        <div className="cf-texto"><p>{recurso.codigo ? <b>{recurso.codigo}</b> : null}{recurso.codigo && recurso.titulo ? ' · ' : ''}{recurso.titulo || ''}</p></div>
        <fieldset className="rg-grupo">
          <legend className="rg-sr">Alcance</legend>
          <label className={'rg-op' + (modo === 'todo' ? ' on' : '')}><input type="radio" name="rg-modo" ref={principal} checked={modo === 'todo'} onChange={() => setModo('todo')} />{video ? <span><b>Toda la actividad</b><small>Se crea de nuevo con sus textos y fotos del banco. El video no se toca.</small></span> : <span><b>Todo</b><small>Se crea de nuevo con la misma plantilla (texto, fotos del banco{tieneActividad ? ', actividad' : ''}{tieneBibliografia ? ', bibliografía' : ''}).</small></span>}</label>
          <label className={'rg-op' + (modo === 'partes' ? ' on' : '')}><input type="radio" name="rg-modo" checked={modo === 'partes'} onChange={() => setModo('partes')} />{video ? <span><b>Solo algunas imágenes</b><small>Los textos y las demás imágenes se conservan.</small></span> : <span><b>Solo algunas partes</b><small>Lo demás se conserva tal como está.</small></span>}</label>
          {taller && <label className={'rg-op' + (modo === 'claude' ? ' on' : '')}><input type="radio" name="rg-modo" checked={modo === 'claude'} onChange={() => setModo('claude')} /><span><b>Rediseñar con Claude (chat)</b><small>Abre un chat con la vista previa de este recurso: Claude ajusta una copia de la plantilla y usted aprueba o pide más cambios. No toca la plantilla original.</small></span></label>}
        </fieldset>
        {modo === 'partes' && video && <fieldset className="rg-grupo rg-partes"><legend className="rg-sr">Imágenes de la actividad</legend>{miniaturas}</fieldset>}
        {modo === 'partes' && !video && (
          <fieldset className="rg-grupo rg-partes">
            <legend className="rg-sr">Partes</legend>
            <label className="rg-ck"><input type="checkbox" checked={partes.recurso} onChange={marca('recurso')} /><span>Texto del recurso</span></label>
            {partes.recurso && <small className="rg-nota">Se conservan las imágenes actuales; solo se pone una foto del banco en las que falten.</small>}
            <label className="rg-ck"><input type="checkbox" checked={partes.imagenes} onChange={marca('imagenes')} /><span>Imágenes (se ponen fotos del banco)</span></label>
            {partes.imagenes && (
              <div className="rg-sub">
                <label className="rg-ck"><input type="radio" name="rg-img" checked={modoImg === 'faltan'} onChange={() => setModoImg('faltan')} /><span>Solo las que faltan o ya no abren</span></label>
                <label className="rg-ck"><input type="radio" name="rg-img" checked={modoImg === 'elegir'} onChange={() => setModoImg('elegir')} /><span>Elegir imágenes</span></label>
                {modoImg === 'elegir' && miniaturas}
              </div>
            )}
            {aplicaActividad && <label className="rg-ck"><input type="checkbox" checked={partes.actividad} onChange={marca('actividad')} /><span>{tieneActividad ? 'Actividad' : 'Actividad — falta, se generará'}</span></label>}
            {aplicaBibliografia && <label className="rg-ck"><input type="checkbox" checked={partes.bibliografia} onChange={marca('bibliografia')} /><span>{tieneBibliografia ? 'Bibliografía' : 'Bibliografía — falta, se generará'}</span></label>}
          </fieldset>
        )}
        <div className="cf-texto rg-aviso">
          <p>{modo === 'claude' ? 'Se trabaja en un borrador aparte: ni el recurso ni la plantilla original se modifican.' : modo === 'todo' ? 'Se perderán las ediciones hechas a mano en ' + (video ? 'la actividad.' : 'todo el recurso.') : video ? 'Las imágenes elegidas se reemplazarán por fotos del banco.' : 'Se perderán las ediciones hechas a mano solo en las partes elegidas.'}</p>
          {modo !== 'claude' && <p>Si ya estaba publicado, el archivo se reemplazará solo cuando vuelva a aprobarlo.</p>}
        </div>
        <div className="cf-pie">
          <button type="button" className="cf-btn cf-sec" onClick={onCancelar}>Cancelar</button>
          <button type="button" className="cf-btn cf-pri" onClick={confirmar} disabled={!puede}>{modo === 'claude' ? 'Abrir el chat' : 'Regenerar'}</button>
        </div>
      </div>
    </div>,
    document.body
  )
}

// Uso: const [pedir, dialogo] = usePedirRegenerar(); const sel = await pedir(recurso, cargar); if (sel === undefined) return /* canceló */; sel === null = todo.
export function usePedirRegenerar() {
  const [cfg, setCfg] = useState(null)
  const res = useRef(null)
  const pedir = useCallback((recurso, cargar, taller) => new Promise((resolver) => { res.current = resolver; setCfg({ recurso, cargar, taller }) }), [])
  const cerrar = (v) => { const r = res.current; res.current = null; setCfg(null); if (r) r(v) }
  const dialogo = cfg ? <RegenerarPartes recurso={cfg.recurso} cargar={cfg.cargar} taller={cfg.taller} onConfirmar={(v) => cerrar(v)} onCancelar={() => cerrar(undefined)} /> : null
  return [pedir, dialogo]
}

// Ítem para la orden de «regenerar»: el código solo (todo) o { codigo, partes, imagenes? }.
export const itemRegenerar = (codigo, sel) => (sel && sel.partes ? { codigo, partes: sel.partes, ...(sel.imagenes && sel.imagenes.length ? { imagenes: sel.imagenes } : {}) } : codigo)
