import { mensajeDelCurso } from './agrupacion.js'

// La plataforma puede estar en la raíz del sitio o en una subcarpeta (p. ej. /praxia/): la API siempre cuelga de la misma carpeta que la página.
export const RUTA_API = location.pathname.replace(/\/[^/]*$/, '') + '/api'

// Cliente de la API. La sesión viaja en una cookie httpOnly (el código de la página nunca ve el token).
export class ErrorApi extends Error {
  constructor(estado, mensaje, datos = null) {
    super(mensaje)
    this.estado = estado // 0: no hubo respuesta (sin red o límite de tiempo)
    this.datos = datos // cuerpo de la respuesta de error, por si trae más datos (p. ej. el id de un trabajo ya en curso)
  }
}

const SIN_RED = 'No hay conexión con Praxia. Revise su internet e inténtelo de nuevo.'
const CAIDO = 'Praxia no está disponible en este momento. Espere un minuto e inténtelo de nuevo.'
const TARDO = 'Praxia tardó demasiado en responder. Inténtelo de nuevo.'
const TARDO_AL_ESCRIBIR = 'Praxia tardó demasiado en responder y no se sabe si el cambio quedó hecho. Recargue la página para comprobarlo.'

const sinRespuesta = (e, escribe) => new ErrorApi(0, e && e.name === 'TimeoutError' ? (escribe ? TARDO_AL_ESCRIBIR : TARDO) : SIN_RED)

// Error de una respuesta que no fue bien. El 401 fuera del ingreso avisa a App para que pida entrar sin perder la pantalla.
function falla(ruta, estado, datos) {
  if (estado === 401 && !ruta.startsWith('/auth/')) window.dispatchEvent(new Event('praxia:sesion-vencida'))
  const mensaje = (datos && datos.error) // los 502/503 propios del servidor explican qué falta: se respeta su mensaje
    || (estado >= 500 ? CAIDO : estado === 429 ? 'Demasiadas peticiones seguidas: espere un minuto y vuelva a intentarlo.' : 'No se pudo completar la petición (código ' + estado + ').')
  return new ErrorApi(estado, mensajeDelCurso(mensaje), datos) // en un curso por módulos, «módulo»
}

// Si el servidor dice que hay fila (429 con «espere», en segundos: publicar va por turnos y no se hizo nada), espera ese tiempo y lo intenta de nuevo sin molestar a la persona.
const INTENTOS_FILA = 6
export async function api(metodo, ruta, cuerpo, opciones = {}) {
  for (let i = 1; ; i++) {
    try { return await pedir(metodo, ruta, cuerpo, opciones) } catch (e) {
      const s = e.estado === 429 && e.datos && e.datos.espere
      if (typeof s !== 'number' || i >= INTENTOS_FILA) throw e
      await new Promise((ok) => setTimeout(ok, Math.min(s, 60) * 1000))
    }
  }
}
async function pedir(metodo, ruta, cuerpo, { espera } = {}) {
  const escribe = metodo !== 'GET'
  let r, texto
  try {
    r = await fetch(RUTA_API + ruta, {
      method: metodo,
      credentials: 'same-origin',
      headers: { 'x-ova': '1', ...(cuerpo !== undefined ? { 'content-type': 'application/json' } : {}) },
      body: cuerpo !== undefined ? JSON.stringify(cuerpo) : undefined,
      signal: AbortSignal.timeout(espera || (escribe ? 5 * 60000 : 60000))
    })
    texto = await r.text()
  } catch (e) { throw sinRespuesta(e, escribe) }
  let datos = null
  try { datos = JSON.parse(texto) } catch { /* sin cuerpo */ }
  if (!r.ok) throw falla(ruta, r.status, datos)
  return datos
}

// Sube un archivo tal cual (p. ej. una foto al banco); el nombre va en una cabecera porque el cuerpo es solo el archivo.
export async function apiSubir(ruta, archivo, nombre, { espera = 10 * 60000, cabeceras = {} } = {}) {
  let r, datos = null
  try {
    r = await fetch(RUTA_API + ruta, {
      method: 'POST', credentials: 'same-origin',
      headers: { 'x-ova': '1', 'content-type': 'application/octet-stream', 'x-nombre': encodeURIComponent(nombre), ...cabeceras },
      body: archivo,
      signal: AbortSignal.timeout(espera)
    })
    const texto = await r.text()
    try { datos = JSON.parse(texto) } catch { /* sin cuerpo */ }
  } catch (e) { throw sinRespuesta(e, false) }
  if (!r.ok) throw falla(ruta, r.status, datos)
  return datos
}

// Fase 3: el diseñador opera el curso de otra persona; se añade el propietario a la ruta del pipeline.
export const conPropietario = (ruta, propietario) => (propietario ? ruta + (ruta.includes('?') ? '&' : '?') + 'propietario=' + encodeURIComponent(propietario) : ruta)

// Descarga un archivo (p. ej. un Google Doc convertido a Word por el servidor) y devuelve su contenido binario.
// conCabeceras: devuelve { contenido, cabeceras }, para quien necesita saber además qué dijo el servidor del archivo.
export async function apiArchivo(ruta, cuerpo, { espera = 5 * 60000, conCabeceras = false } = {}) {
  let r, contenido
  try {
    r = await fetch(RUTA_API + ruta, {
      method: 'POST', credentials: 'same-origin',
      headers: { 'x-ova': '1', 'content-type': 'application/json' },
      body: JSON.stringify(cuerpo),
      signal: AbortSignal.timeout(espera)
    })
    contenido = await r.arrayBuffer()
  } catch (e) { throw sinRespuesta(e, false) }
  if (!r.ok) {
    let d = null
    try { d = JSON.parse(new TextDecoder().decode(contenido)) } catch { /* sin cuerpo */ }
    const error = falla(ruta, r.status, d)
    if (r.status === 400 && !(d && d.error)) error.message = 'Pegue un enlace válido de Google Docs.'
    throw error
  }
  return conCabeceras ? { contenido, cabeceras: r.headers } : contenido
}
