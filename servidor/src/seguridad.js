import { randomUUID } from 'node:crypto'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import { config } from './config.js'
import { sinUsuario } from './db.js'
import { Q } from './consultas.js'

export const COOKIE = 'ova_sesion'
const COSTO = 12
// Hash de relleno: así el login tarda lo mismo exista o no el correo.
const RELLENO = bcrypt.hashSync('relleno-para-igualar-tiempos', COSTO)

export const hashClave = (clave) => bcrypt.hash(clave, COSTO)
export const compararClave = (clave, hash) => bcrypt.compare(clave, hash || RELLENO)

export function claveValida(clave) {
  return typeof clave === 'string' && clave.length >= 10 && clave.length <= 100 &&
    /[a-z]/.test(clave) && /[A-Z]/.test(clave) && /\d/.test(clave)
}

const DIA = 24 * 3600
// `ini` es el instante (en segundos) en que la persona inició sesión: se conserva al renovar para poder aplicar el tope máximo.
// `sid` identifica la sesión de ese equipo y también se conserva: así cerrarla no toca las demás de la misma cuenta.
export function emitirSesion(res, usuario, version, ini = Math.floor(Date.now() / 1000), sid = randomUUID()) {
  const segundos = Math.max(60, Math.min(config.diasInactividad * DIA, ini + config.diasSesionMaximo * DIA - Math.floor(Date.now() / 1000)))
  const token = jwt.sign({ sub: usuario.id, v: version, ini, sid }, config.secretoJwt, { algorithm: 'HS256', expiresIn: segundos })
  res.cookie(COOKIE, token, {
    httpOnly: true, sameSite: 'strict', secure: config.cookieSegura, maxAge: segundos * 1000, path: config.rutaBase
  })
}

// Identifica al usuario en cada petición. Vuelve a leer en la base de datos: si lo desactivaron,
// le cambiaron el rol o cerró sesión, el token anterior deja de servir de inmediato.
const sinTabla = (e) => { if (e && e.code === '42P01') return null; throw e } // migración 069 pendiente
// Termina solo la sesión de esta petición. Se guarda hasta el tope máximo, por si el token se renovó entretanto.
export async function cerrarSesion(req) {
  const { id, ini } = req.sesion
  await sinUsuario(Q.sesionesCerradasLimpiar, []).catch(sinTabla)
  await sinUsuario(Q.sesionCerrar, [id, ini + config.diasSesionMaximo * DIA]).catch(sinTabla)
}
export async function exigirSesion(req, res, next) {
  try {
    const token = req.cookies && req.cookies[COOKIE]
    if (!token) return res.status(401).json({ error: 'Inicie sesión' })
    let datos
    try { datos = jwt.verify(token, config.secretoJwt, { algorithms: ['HS256'] }) } catch { return res.status(401).json({ error: 'Sesión vencida' }) }
    const f = (await sinUsuario(Q.usuarioParaSesion, [datos.sub])).rows[0]
    if (!f || !f.activo || f.version_token !== datos.v) return res.status(401).json({ error: 'Sesión vencida' })
    const ini = datos.ini || datos.iat || Math.floor(Date.now() / 1000)
    const sid = datos.sid || datos.sub + ':' + ini // las sesiones abiertas antes de tener identificador
    const cerrada = await sinUsuario(Q.sesionCerrada, [sid]).catch(sinTabla)
    if (cerrada && cerrada.rowCount) return res.status(401).json({ error: 'Sesión vencida' })
    req.sesion = { id: sid, ini }
    const permisos = new Set((await sinUsuario(Q.permisosDelUsuario, [f.id])).rows.map((x) => x.codigo))
    req.usuario = { id: f.id, nombre: f.nombre, correo: f.correo, roles: f.roles, permisos }
    // Sesión deslizante: al usarla se renueva (cuando ya pasó la mitad de su vigencia), sin pasar del tope desde el inicio de sesión.
    const ahora = Math.floor(Date.now() / 1000)
    if (ahora > ini + config.diasSesionMaximo * DIA) return res.status(401).json({ error: 'Sesión vencida' })
    if (datos.exp - ahora < (config.diasInactividad * DIA) / 2 && ini + config.diasSesionMaximo * DIA - ahora > 60) emitirSesion(res, f, f.version_token, ini, sid)
    next()
  } catch (e) { next(e) }
}

export const exigirPermiso = (codigo) => (req, res, next) =>
  req.usuario && req.usuario.permisos.has(codigo) ? next() : res.status(403).json({ error: 'No tiene permiso para esto' })

// Basta con tener uno de los permisos.
export const exigirAlguno = (...codigos) => (req, res, next) =>
  req.usuario && codigos.some((c) => req.usuario.permisos.has(c)) ? next() : res.status(403).json({ error: 'No tiene permiso para esto' })

// Protección contra peticiones enviadas desde otras páginas: toda escritura debe traer este encabezado
// (un formulario ajeno no puede añadirlo) y viajar como JSON.
export function exigirCabecera(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next()
  const conCuerpo = Number(req.get('content-length') || 0) > 0
  // Únicas excepciones: un documento para una fuente de la bibliografía, una foto para el banco y el .zip del agente (archivos en bruto); siguen exigiendo x-ova.
  const subida = req.is('application/octet-stream') && /\/(?:(?:bibliografia\/fuentes|banco-fotos\/subidas)\/[0-9a-f-]{36}|agente\/version)\/archivo$/i.test(req.originalUrl.split('?')[0])
  if (req.get('x-ova') !== '1' || (conCuerpo && !req.is('application/json') && !subida)) return res.status(400).json({ error: 'Petición no válida' })
  next()
}
