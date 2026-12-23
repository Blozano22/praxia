// Voz de ElevenLabs para la «indicación» de las actividades. Se genera SOLO al publicar un recurso (lanzarPublicar): el servicio de plantillas
// (POST {SERVICIO_PLANTILLAS_URL}/voz) crea el mp3, lo sube a S3 y devuelve su enlace; Praxia lo guarda en pipeline_recursos.voz y lo manda
// como contenido.voz_url (en una COPIA del contenido) cuando arma el cuerpo para el servicio. La vista previa de Praxia no lo usa.
//   pipeline_recursos.voz = { recurso?: P, actividad?: P }   P = { url, voz_id, modelo, caracteres, texto_huella, generado_en, error?, error_en? }
// Si una variante «tiene voz» lo dice su REVISIÓN por comportamiento (plantilla_voz; la hace el servicio de plantillas en Chrome, POST /voz/revisar):
// vale mientras html_huella coincida con el HTML actual y exige voz true Y conectable. Sin revisión vigente se usa la detección por texto del HTML
// (new Audio('x.mp3') propio o speechSynthesis) como «probable»; al publicar se revisa antes de generar.
import { createHash } from 'node:crypto'
import { config } from '../config.js'
import { sinUsuario } from '../db.js'
import { Q } from '../consultas.js'

export const PARTES_VOZ = ['recurso', 'actividad']
const RE_AUDIO_PROPIO = /new Audio\(\s*['"](?!https?:|data:)[^'"]+\.mp3['"]/
const RE_SINTESIS = /speechSynthesis/
const MAX_TEXTO = 3000
const TIMEOUT_VOZ_MS = 60 * 1000
const TIMEOUT_REVISAR_MS = 150 * 1000
const LOTE_REVISAR = 10
const VIGENCIA_MS = 5 * 60 * 1000

export const htmlTieneVoz = (html) => typeof html === 'string' && (RE_AUDIO_PROPIO.test(html) || RE_SINTESIS.test(html))

// Texto que se lee en voz alta: contenido.indicacion sin etiquetas, con entidades básicas decodificadas, sin «¶» y con espacios colapsados.
export function textoIndicacion(contenido) {
  const t = contenido && typeof contenido === 'object' ? contenido.indicacion : null
  if (typeof t !== 'string') return ''
  return t.replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
    .replace(/¶/g, '').replace(/\s+/g, ' ').trim()
}
export const huellaTexto = (t) => createHash('sha256').update(String(t || '')).digest('hex').slice(0, 16)

const unicosDe = (nombres) => [...new Set((nombres || []).filter((n) => typeof n === 'string' && n))]
// Detección por texto del HTML (probable) y huella del HTML actual; en memoria unos minutos.
const cacheDeteccion = new Map() // nombre → { v, huella, hasta }
export const limpiarCacheVoz = () => cacheDeteccion.clear()
export async function deteccionHtml(nombres) {
  const unicos = unicosDe(nombres)
  const ahora = Date.now()
  const faltan = unicos.filter((n) => !(cacheDeteccion.get(n)?.hasta > ahora))
  if (faltan.length) {
    let filas = []
    try { filas = (await sinUsuario(Q.vozHtmls, [faltan])).rows } catch { /* sin acceso: se trata como sin voz */ }
    const hallados = new Map(filas.map((f) => [f.nombre, f]))
    for (const n of faltan) { const f = hallados.get(n); cacheDeteccion.set(n, { v: !!f && htmlTieneVoz(f.html), huella: f ? huellaTexto(f.html) : null, hasta: ahora + VIGENCIA_MS }) }
  }
  return new Map(unicos.map((n) => [n, cacheDeteccion.get(n)]))
}
export async function deteccionAuto(nombres) {
  return new Map([...(await deteccionHtml(nombres))].map(([n, d]) => [n, d.v]))
}
// Revisiones guardadas. «vigente»: coincide con el HTML actual y no falló (con_voz no nulo). Mapa nombre → { ...fila, vigente }.
export async function revisionesVoz(nombres) {
  const unicos = unicosDe(nombres)
  if (!unicos.length) return new Map()
  let filas = []
  try { filas = (await sinUsuario(Q.vozRevisiones, [unicos])).rows } catch { return new Map() } // migración 052 pendiente
  const det = await deteccionHtml(unicos)
  return new Map(filas.map((f) => [f.plantilla, { ...f, vigente: f.con_voz !== null && !!det.get(f.plantilla)?.huella && f.html_huella === det.get(f.plantilla).huella }]))
}
// Por variante: { conVoz, revisada (revisión vigente), probable (detección por texto), revision }. Con revisión vigente manda: voz true Y conectable. Sin llamar al servicio.
export async function infoVozPlantillas(nombres) {
  const unicos = unicosDe(nombres)
  const [det, revs] = await Promise.all([deteccionHtml(unicos), revisionesVoz(unicos)])
  return new Map(unicos.map((n) => {
    const r = revs.get(n)
    const vigente = !!(r && r.vigente)
    return [n, { conVoz: vigente ? r.con_voz === true && r.conectable === true : det.get(n).v, revisada: vigente, probable: det.get(n).v, revision: vigente ? r : null }]
  }))
}
export async function plantillasConVoz(nombres) {
  return new Map([...(await infoVozPlantillas(nombres))].map(([n, i]) => [n, i.conVoz]))
}

// Revisión por comportamiento: el servicio abre cada variante en Chrome (5–40 s por plantilla). Guarda cada resultado con la huella del HTML actual
// (un error también se guarda, con con_voz NULL). Devuelve nombre → { voz, conectable, tipo, ruta, boton, motivo, error? }.
export async function revisarPlantillas(nombres, { forzar = false } = {}) {
  const unicos = unicosDe(nombres)
  const salida = {}
  if (!unicos.length) return salida
  cacheDeteccion.forEach((_v, k) => { if (unicos.includes(k)) cacheDeteccion.delete(k) })
  const det = await deteccionHtml(unicos)
  for (let i = 0; i < unicos.length; i += LOTE_REVISAR) {
    const lote = unicos.slice(i, i + LOTE_REVISAR)
    let resultados = {}, falla = ''
    if (!config.servicioPlantillasClave) { console.error('[voz] falta SERVICIO_PLANTILLAS_CLAVE'); falla = 'El servicio de plantillas no está activo en este servidor: avise a la administración de la plataforma.' }
    else {
      try {
        const r = await fetch(config.servicioPlantillasUrl + '/voz/revisar', { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': config.servicioPlantillasClave },
          body: JSON.stringify({ plantillas: lote, ...(forzar ? { forzar: true } : {}) }), signal: AbortSignal.timeout(TIMEOUT_REVISAR_MS) })
        let cuerpo = null
        try { cuerpo = await r.json() } catch { /* sin JSON */ }
        if (!r.ok || !cuerpo || cuerpo.ok === false) falla = 'El servicio respondió ' + r.status + (cuerpo && cuerpo.error ? ': ' + corto(cuerpo.error, 200) : '.')
        else resultados = cuerpo.resultados && typeof cuerpo.resultados === 'object' ? cuerpo.resultados : {}
      } catch { falla = 'El servicio de revisión no respondió a tiempo.' }
    }
    for (const n of lote) {
      const x = resultados[n]
      const err = falla || (!x ? 'El servicio no devolvió resultado para esta plantilla.' : x.voz === null || x.voz === undefined ? (x.error || 'La revisión no pudo completarse.') : '')
      const res = err
        ? { voz: null, conectable: false, tipo: null, ruta: null, boton: null, motivo: '', error: corto(err) }
        : { voz: x.voz === true, conectable: x.voz === true && x.conectable === true, tipo: ['mp3', 'navegador'].includes(x.tipo) ? x.tipo : null, ruta: typeof x.ruta === 'string' && x.ruta ? x.ruta.slice(0, 300) : null, boton: typeof x.boton === 'string' ? x.boton.slice(0, 200) : null, motivo: typeof x.motivo === 'string' ? x.motivo.slice(0, 500) : '', error: null }
      salida[n] = res
      try { await sinUsuario(Q.vozRevisionGuardar, [n, res.voz, res.conectable, res.tipo, res.ruta, res.boton, res.motivo || null, det.get(n).huella, res.error]) } catch (e) { console.warn('[voz] no se pudo guardar la revisión de ' + n + ': ' + corto(e)) }
    }
  }
  return salida
}

// Las partes de una fila que pueden llevar voz: { parte, plantilla, contenido }.
const partesDe = (fila) => [
  { parte: 'recurso', plantilla: fila && fila.plantilla, contenido: fila && fila.contenido },
  { parte: 'actividad', plantilla: fila && fila.actividad && fila.actividad.plantilla, contenido: fila && fila.actividad && fila.actividad.contenido }
].filter((p) => p.plantilla && p.contenido && typeof p.contenido === 'object')

// Estado por parte y resumen. «conVoz»: Map nombre → boolean de plantillasConVoz. «aplica» exige que la plantilla tenga voz Y que haya texto que leer.
export function estadoVoz(fila, conVoz = new Map()) {
  const voz = (fila && fila.voz && typeof fila.voz === 'object') ? fila.voz : {}
  const partes = {}
  for (const p of partesDe(fila)) {
    const texto = textoIndicacion(p.contenido)
    const v = voz[p.parte] && typeof voz[p.parte] === 'object' ? voz[p.parte] : {}
    const aplica = conVoz.get(p.plantilla) === true && texto !== ''
    const generada = Boolean(v.url)
    partes[p.parte] = { aplica, generada, cambio: aplica && generada && v.texto_huella !== huellaTexto(texto), error: aplica && v.error ? String(v.error) : null, voz_id: v.voz_id || null }
  }
  const lista = Object.values(partes)
  return {
    partes,
    resumen: { aplica: lista.some((p) => p.aplica), pendiente: lista.some((p) => p.aplica && !p.generada), cambio: lista.some((p) => p.cambio), error: lista.some((p) => Boolean(p.error)) }
  }
}
export async function estadoVozFila(fila) {
  const nombres = partesDe(fila).map((p) => p.plantilla)
  return estadoVoz(fila, await plantillasConVoz(nombres))
}

// Resumen de la lista del curso en UNA lectura: id → { aplica, pendiente, cambio, error } (solo recursos con indicación).
export async function resumenVozCurso(propietarioId, proyectoId) {
  let filas = []
  try { filas = (await sinUsuario(Q.pipeVozResumen, [propietarioId, proyectoId])).rows } catch { return new Map() } // sin acceso o migración pendiente
  const conVoz = await plantillasConVoz(filas.flatMap((f) => [f.plantilla, f.actividadPlantilla]))
  const mapa = new Map()
  for (const f of filas) {
    const e = estadoVoz({
      plantilla: f.plantilla, contenido: f.indicacionRecurso == null ? null : { indicacion: f.indicacionRecurso },
      actividad: f.actividadPlantilla ? { plantilla: f.actividadPlantilla, contenido: f.indicacionActividad == null ? null : { indicacion: f.indicacionActividad } } : null, voz: f.voz
    }, conVoz)
    if (e.resumen.aplica) mapa.set(f.id, e.resumen)
  }
  return mapa
}

// Copia del contenido con voz_url (o sin ella si no hay): nunca toca el original ni deja un voz_url viejo que viniera dentro del contenido guardado.
// voz_ruta (la ruta del mp3 de la plantilla que se reemplaza) solo se manda junto con una voz_url válida.
export function conVozUrl(contenido, url, ruta) {
  if (!contenido || typeof contenido !== 'object' || Array.isArray(contenido)) return contenido
  const { voz_url: _viejo, voz_ruta: _rutaVieja, ...resto } = contenido
  if (!(typeof url === 'string' && url.length <= 2000 && /^https:\/\/[^\s"'<>]+$/.test(url))) return resto
  const rutaOk = typeof ruta === 'string' && ruta.length > 0 && ruta.length <= 300 && ruta === ruta.trim() && !/["'<>\\\u0000-\u001f]/.test(ruta)
  return { ...resto, voz_url: url, ...(rutaOk ? { voz_ruta: ruta } : {}) }
}
// Enlace y ruta vigentes de una parte, listos para conVozUrl: conVozUrl(contenido, ...vozDe(fila.voz, 'actividad')).
export const vozDe = (voz, parte) => [voz && voz[parte] && voz[parte].url, voz && voz[parte] && voz[parte].ruta]

const corto = (e, max = 300) => String((e && e.message) || e || 'Error desconocido').replace(/\s+/g, ' ').slice(0, max)
const seguro = (s) => String(s || '').replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80)

// Pide al servicio la voz de UN texto. Lanza Error con un mensaje corto si algo falla.
async function pedirVoz({ texto, vozId, ruta, nombre }) {
  if (!config.servicioPlantillasClave) { console.error('[voz] falta SERVICIO_PLANTILLAS_CLAVE'); throw new Error('El servicio de plantillas no está activo en este servidor: avise a la administración de la plataforma.') }
  let r
  try {
    r = await fetch(config.servicioPlantillasUrl + '/voz', { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': config.servicioPlantillasClave },
      body: JSON.stringify({ texto: texto.slice(0, MAX_TEXTO), ...(vozId ? { voz_id: vozId } : {}), almacenamiento: { ruta, nombre } }), signal: AbortSignal.timeout(TIMEOUT_VOZ_MS) })
  } catch { throw new Error('El servicio de voz no respondió a tiempo.') }
  let cuerpo = null
  try { cuerpo = await r.json() } catch { /* sin JSON */ }
  if (!r.ok || !cuerpo || cuerpo.ok === false) throw new Error('El servicio de voz respondió ' + r.status + (cuerpo && cuerpo.error ? ': ' + corto(cuerpo.error, 200) : '.'))
  if (typeof cuerpo.url !== 'string' || !/^https:\/\//.test(cuerpo.url)) throw new Error('El servicio de voz no devolvió un enlace válido.')
  return cuerpo
}

// Genera o reutiliza la voz de cada parte de la fila que tenga voz y texto. Nunca lanza por fallos del servicio (solo los anota en `error`).
//   fila: lo que devuelve pipeAprobar / pipeLeerContenido (id, codigo, unidad, plantilla, contenido, actividad, voz). Se le actualiza fila.voz.
//   curso: { programa?, curso? } (programaCurso de lanzar.js). regenerar: true = voz nueva si el texto cambió; false = se queda con la anterior.
// Devuelve { recurso?: url, actividad?: url } con lo que quedó vigente.
export async function prepararVoces({ fila, curso, usuarioId, proyectoId, regenerar = false }) {
  const partes = partesDe(fila)
  for (const p of partes) cacheDeteccion.delete(p.plantilla) // al publicar se compara con el HTML vigente (no con el de hace unos minutos): una variante recién reemplazada se revisa de nuevo
  const info = await infoVozPlantillas(partes.map((p) => p.plantilla))
  const revisadas = new Map() // plantilla → resultado de la revisión hecha en esta publicación
  const voz ={ ...((fila.voz && typeof fila.voz === 'object') ? fila.voz : {}) }
  const base = curso && curso.programa && curso.curso ? curso.programa + '/' + curso.curso : 'Praxia/' + proyectoId
  const unidad = fila.unidad ?? (/^U(\d+)/i.exec(String(fila.codigo || '')) || [])[1] ?? 'sin unidad' // pipeLeerContenido no trae «unidad»: sale del código (U1-T2-R3)
  const rutaS3 = base + '/Audios/Unidad ' + unidad
  let cambio = false
  for (const p of partes) {
    const texto = textoIndicacion(p.contenido)
    const inf = info.get(p.plantilla)
    if (!texto || !inf) continue
    // Candidata: la revisión vigente dice voz, o (sin revisión vigente) el HTML lo parece. Sin revisión vigente se revisa ANTES de generar.
    if (!(inf.revisada ? inf.revision.con_voz === true : inf.probable)) continue
    // la revisión guardada (fila de plantilla_voz) usa con_voz; la que devuelve revisarPlantillas usa voz: se lleva todo a la forma { voz, conectable, ruta, error }
    let rev = inf.revisada ? { voz: inf.revision.con_voz, conectable: inf.revision.conectable, ruta: inf.revision.ruta, error: inf.revision.error } : null
    if (!rev) {
      if (!revisadas.has(p.plantilla)) revisadas.set(p.plantilla, (await revisarPlantillas([p.plantilla]))[p.plantilla])
      rev = revisadas.get(p.plantilla)
    }
    const previa = voz[p.parte] && typeof voz[p.parte] === 'object' ? voz[p.parte] : null
    if (!rev || rev.voz === null || rev.voz === undefined) { // la revisión falló: no se genera
      voz[p.parte] = { ...(previa || {}), error: 'No se pudo revisar si la plantilla tiene botón de voz: ' + corto((rev && rev.error) || 'sin resultado', 200), error_en: new Date().toISOString() }
      cambio = true
      continue
    }
    if (rev.voz !== true || rev.conectable !== true) continue // sin botón de voz, o no conectable: no se genera (no es error)
    const rutaPlantilla = typeof rev.ruta === 'string' && rev.ruta ? rev.ruta : null
    const huella = huellaTexto(texto)
    if (previa && previa.url && previa.texto_huella === huella && !previa.error) { // sin cambios: se reutiliza (la ruta se actualiza)
      if ((previa.ruta || null) !== rutaPlantilla) { voz[p.parte] = { ...previa, ruta: rutaPlantilla }; cambio = true }
      continue
    }
    if (previa && previa.url && previa.texto_huella !== huella && !regenerar) { // cambió, pero se publica con la voz anterior
      if ((previa.ruta || null) !== rutaPlantilla) { voz[p.parte] = { ...previa, ruta: rutaPlantilla }; cambio = true }
      continue
    }
    try {
      const r = await pedirVoz({ texto, vozId: previa && previa.voz_id, ruta: rutaS3, nombre: seguro((fila.codigo || fila.id) + '-' + p.parte) })
      voz[p.parte] = { url: r.url, voz_id: r.voz_id || (previa && previa.voz_id) || null, modelo: r.modelo || null, caracteres: Number(r.caracteres) || texto.length, texto_huella: huella, ruta: rutaPlantilla, generado_en: new Date().toISOString() }
    } catch (e) {
      voz[p.parte] = { ...(previa || {}), error: corto(e), error_en: new Date().toISOString() }
      console.warn('[voz] ' + proyectoId + ' ' + (fila.codigo || fila.id) + ' ' + p.parte + ': ' + corto(e))
    }
    cambio = true
  }
  if (cambio) {
    fila.voz = voz
    try { await sinUsuario(Q.vozGuardar, [usuarioId, proyectoId, fila.id, JSON.stringify(voz)]) } catch (e) { console.warn('[voz] no se pudo guardar el estado: ' + corto(e)) } // sin la columna (migración 052 pendiente)
  }
  const urls = {}
  for (const k of PARTES_VOZ) if (voz[k] && voz[k].url) urls[k] = voz[k].url
  return urls
}
