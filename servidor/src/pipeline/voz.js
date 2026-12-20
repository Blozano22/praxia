// Voz de ElevenLabs para la «indicación» de las actividades. Se genera SOLO al publicar un recurso (lanzarPublicar): el servicio de plantillas
// (POST {SERVICIO_PLANTILLAS_URL}/voz) crea el mp3, lo sube a S3 y devuelve su enlace; Praxia lo guarda en pipeline_recursos.voz y lo manda
// como contenido.voz_url (en una COPIA del contenido) cuando arma el cuerpo para el servicio. La vista previa de Praxia no lo usa.
//   pipeline_recursos.voz = { recurso?: P, actividad?: P }   P = { url, voz_id, modelo, caracteres, texto_huella, generado_en, error?, error_en? }
// Una variante «tiene voz» si su HTML lee un mp3 propio (new Audio('x.mp3')) o usa speechSynthesis, o si alguien la marcó a mano (plantilla_voz).
import { createHash } from 'node:crypto'
import { config } from '../config.js'
import { sinUsuario } from '../db.js'
import { Q } from '../consultas.js'

export const PARTES_VOZ = ['recurso', 'actividad']
const RE_AUDIO_PROPIO = /new Audio\(\s*['"](?!https?:|data:)[^'"]+\.mp3['"]/
const RE_SINTESIS = /speechSynthesis/
const MAX_TEXTO = 3000
const TIMEOUT_VOZ_MS = 60 * 1000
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

// ¿Qué variantes tienen voz? Mapa nombre → boolean. La marca manual (plantilla_voz) manda; si no hay, se detecta en el HTML (resultado en memoria unos minutos).
const cacheDeteccion = new Map() // nombre → { v, hasta }
export const limpiarCacheVoz = () => cacheDeteccion.clear()
export async function deteccionAuto(nombres) {
  const unicos = [...new Set((nombres || []).filter((n) => typeof n === 'string' && n))]
  const ahora = Date.now()
  const faltan = unicos.filter((n) => !(cacheDeteccion.get(n)?.hasta > ahora))
  if (faltan.length) {
    let filas = []
    try { filas = (await sinUsuario(Q.vozHtmls, [faltan])).rows } catch { /* sin tabla o sin acceso: se trata como sin voz */ }
    const hallados = new Map(filas.map((f) => [f.nombre, htmlTieneVoz(f.html)]))
    for (const n of faltan) cacheDeteccion.set(n, { v: hallados.get(n) === true, hasta: ahora + VIGENCIA_MS })
  }
  return new Map(unicos.map((n) => [n, cacheDeteccion.get(n).v]))
}
export async function marcasVoz(nombres) {
  const unicos = [...new Set((nombres || []).filter((n) => typeof n === 'string' && n))]
  if (!unicos.length) return new Map()
  try { return new Map((await sinUsuario(Q.vozMarcas, [unicos])).rows.map((f) => [f.plantilla, f.con_voz === true])) } catch { return new Map() } // migración 052 pendiente
}
export async function plantillasConVoz(nombres) {
  const [auto, marcas] = await Promise.all([deteccionAuto(nombres), marcasVoz(nombres)])
  return new Map([...auto].map(([n, v]) => [n, marcas.has(n) ? marcas.get(n) : v]))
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
export function conVozUrl(contenido, url) {
  if (!contenido || typeof contenido !== 'object' || Array.isArray(contenido)) return contenido
  const { voz_url: _viejo, ...resto } = contenido
  return typeof url === 'string' && url.length <= 2000 && /^https:\/\/[^\s"'<>]+$/.test(url) ? { ...resto, voz_url: url } : resto
}

const corto = (e, max = 300) => String((e && e.message) || e || 'Error desconocido').replace(/\s+/g, ' ').slice(0, max)
const seguro = (s) => String(s || '').replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80)

// Pide al servicio la voz de UN texto. Lanza Error con un mensaje corto si algo falla.
async function pedirVoz({ texto, vozId, ruta, nombre }) {
  if (!config.servicioPlantillasClave) throw new Error('El servicio de plantillas no está configurado (falta SERVICIO_PLANTILLAS_CLAVE).')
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
  const conVoz = await plantillasConVoz(partes.map((p) => p.plantilla))
  const voz = { ...((fila.voz && typeof fila.voz === 'object') ? fila.voz : {}) }
  const base = curso && curso.programa && curso.curso ? curso.programa + '/' + curso.curso : 'Praxia/' + proyectoId
  const unidad = fila.unidad ?? (/^U(\d+)/i.exec(String(fila.codigo || '')) || [])[1] ?? 'sin unidad' // pipeLeerContenido no trae «unidad»: sale del código (U1-T2-R3)
  const ruta = base + '/Audios/Unidad ' + unidad
  let cambio = false
  for (const p of partes) {
    const texto = textoIndicacion(p.contenido)
    if (!texto || conVoz.get(p.plantilla) !== true) continue
    const previa = voz[p.parte] && typeof voz[p.parte] === 'object' ? voz[p.parte] : null
    const huella = huellaTexto(texto)
    if (previa && previa.url && previa.texto_huella === huella && !previa.error) continue // sin cambios: se reutiliza
    if (previa && previa.url && previa.texto_huella !== huella && !regenerar) continue // cambió, pero se publica con la voz anterior
    try {
      const r = await pedirVoz({ texto, vozId: previa && previa.voz_id, ruta, nombre: seguro((fila.codigo || fila.id) + '-' + p.parte) })
      voz[p.parte] = { url: r.url, voz_id: r.voz_id || (previa && previa.voz_id) || null, modelo: r.modelo || null, caracteres: Number(r.caracteres) || texto.length, texto_huella: huella, generado_en: new Date().toISOString() }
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
