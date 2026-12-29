// «Galería → Imágenes»: añadir fotos al banco de la DIEPO, revisarlas y guardarlas, y corregir o quitar las que ya están (sql/070).
//   La foto entra por archivo (POST /subidas/:id/archivo) o desde una carpeta pública de Drive (POST /drive/explorar y /drive/subir). El servicio de plantillas la
//   endereza, la reduce, la convierte si es HEIC y la describe; queda «lista» hasta que quien la subió la revisa y la guarda. Las claves del S3 y de la IA las tiene
//   solo el servicio (su proxy no deja pasar más de unos 2 MB por petición: el archivo se le manda por partes).
// Permisos: banco_fotos.subir (diseñadores: añadir, y corregir o quitar las suyas) y banco_fotos.administrar (administración: cualquiera). Ver la galería: con sesión.
import { Router, raw } from 'express'
import rateLimit, { ipKeyGenerator } from 'express-rate-limit'
import { z } from 'zod'
import { sinUsuario } from './db.js'
import { Q } from './consultas.js'
import { config } from './config.js'
import { exigirAlguno, exigirPermiso, exigirSesion } from './seguridad.js'
import { ErrorGoogle, listarCarpetaPublica } from './piloto/google.js'

export const SUBIR = 'banco_fotos.subir'
export const ADMINISTRAR = 'banco_fotos.administrar'
export const MAX_POR_TANDA = 50
const MAX_MB = 25
const TROZO = 1024 * 1024
const EN_MEMORIA = 8 // archivos de una persona esperando turno; la pantalla los manda de a pocos
const ES_FOTO = /\.(jpe?g|png|webp|avif|hei[cf])$/i
const LIMITES_DRIVE = { carpetas: 80, niveles: 6, fotos: 1000 }
const corto = (s, n = 300) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n)
const sinMigrar = (e) => e && (e.code === '42P01' || e.code === '42703')

// ---------- servicio de plantillas ----------
export class ErrorServicio extends Error {}
const FUERA = 'El servicio que analiza las fotos no responde. Espere un minuto e inténtelo de nuevo.'
async function servicio(metodo, ruta, cuerpo, { tiempo = 60000, cabeceras = {} } = {}) {
  if (!config.servicioPlantillasClave) { console.error('[banco-fotos] falta SERVICIO_PLANTILLAS_CLAVE'); throw new ErrorServicio('El servicio de plantillas no está activo en este servidor: avise a la administración de la plataforma.') }
  const crudo = Buffer.isBuffer(cuerpo)
  let r
  try {
    r = await fetch(config.servicioPlantillasUrl + ruta, {
      method: metodo, signal: AbortSignal.timeout(tiempo),
      headers: { 'x-api-key': config.servicioPlantillasClave, ...(cuerpo === undefined ? {} : { 'content-type': crudo ? 'application/octet-stream' : 'application/json' }), ...cabeceras },
      body: cuerpo === undefined ? undefined : crudo ? cuerpo : JSON.stringify(cuerpo)
    })
  } catch (e) { throw new ErrorServicio(FUERA, { cause: e }) }
  const j = await r.json().catch(() => null)
  if (r.ok && j && j.ok !== false) return j
  if (r.status === 422 && j && j.error) throw new ErrorServicio(corto(j.error)) // ya viene escrito para la persona
  console.error('[banco-fotos]', metodo, ruta.replace(/[0-9a-f-]{36}/, ':id'), r.status, corto(j && j.error, 200))
  throw new ErrorServicio(r.status === 404 ? 'El servicio de plantillas todavía no tiene la subida de fotos: falta actualizarlo.' : FUERA)
}

// ---------- análisis en segundo plano ----------
const pausa = (ms) => new Promise((res) => setTimeout(res, ms))
export const tiempos = { sondeo: 1500, tope: 6 * 60000, reintento: 1500 } // las pruebas los acortan
const SIMULTANEAS = 4
const cola = []
const enMemoria = new Map() // persona → archivos suyos que esperan turno
let corriendo = 0
const memoria = (u, n) => { const v = (enMemoria.get(u) || 0) + n; if (v > 0) enMemoria.set(u, v); else enMemoria.delete(u) }

async function insistir(fn, veces = 3) {
  for (let i = 1; ; i++) { try { return await fn() } catch (e) { if (i >= veces || !(e.cause)) throw e; await pausa(tiempos.reintento * i) } } // solo si no hubo respuesta
}
async function analizar({ id, driveId, nombre, datos, usuarioId }) {
  let fin
  try {
    if (datos) {
      const de = Math.ceil(datos.length / TROZO)
      for (let n = 0; n < de; n++) await insistir(() => servicio('POST', '/banco/fotos/' + id + '/partes/' + (n + 1) + '?de=' + de, datos.subarray(n * TROZO, (n + 1) * TROZO), { cabeceras: { 'x-nombre': encodeURIComponent(nombre) } }))
    } else if (driveId) await insistir(() => servicio('POST', '/banco/fotos/' + id, { drive: driveId, nombre }))
    datos = null
    const limite = Date.now() + tiempos.tope
    for (let fallos = 0; ;) {
      let e
      try { e = await servicio('GET', '/banco/fotos/' + id); fallos = 0 } catch (x) { if (++fallos > 5) throw x; e = { estado: 'analizando' } }
      if (e.estado === 'lista' || e.estado === 'error') { fin = e; break }
      if (e.estado === 'desconocido' || e.estado === 'recibiendo') throw new ErrorServicio('El análisis se interrumpió. Vuelva a subir la foto.')
      if (Date.now() > limite) throw new ErrorServicio('El análisis tardó demasiado. Inténtelo de nuevo.')
      await pausa(tiempos.sondeo)
    }
  } catch (e) {
    if (!(e instanceof ErrorServicio)) console.error('[banco-fotos] analizar', e && e.message)
    fin = { estado: 'error', error: e instanceof ErrorServicio ? e.message : 'No se pudo analizar la foto. Inténtelo de nuevo.' }
  }
  const r = fin.resultado || {}
  let estado = fin.estado === 'lista' && r.repetida ? 'repetida' : fin.estado
  if (estado === 'lista') { // la misma foto dos veces en la tanda de esta persona
    const otra = (await sinUsuario(Q.bancoFotoMismaHuella, [usuarioId, id, r.huella])).rows[0]
    if (otra) { estado = 'repetida'; r.repetida = { url: r.url, tanda: true, nombre: otra.nombre } }
  }
  const { rowCount } = await sinUsuario(Q.bancoFotoAnalizada, [id, estado, estado === 'error' ? corto(fin.error) : null, JSON.stringify(r)])
  if (!rowCount && estado === 'lista') descartarEnServicio([id]) // la quitó mientras se analizaba
}
function seguir() {
  while (corriendo < SIMULTANEAS && cola.length) {
    const t = cola.shift()
    corriendo++
    analizar(t).catch((e) => console.error('[banco-fotos]', e && e.message)).finally(() => { corriendo--; if (t.datos) memoria(t.usuarioId, -1); seguir() })
  }
}
const encolar = (t) => { if (t.datos) memoria(t.usuarioId, 1); cola.push(t); seguir() }
const descartarEnServicio = (envios) => { if (envios.length) servicio('POST', '/banco/descartar', { envios }).catch(() => {}) } // si no se pudo, queda un archivo suelto que nadie usa

// Al arrancar: lo de Drive se vuelve a pedir; lo de archivo sigue si el servicio ya lo tenía completo (si no, queda «vuelva a subirla»).
export async function recuperarFotos() {
  const filas = await sinUsuario(Q.bancoFotosEnMarcha, []).then((r) => r.rows, (e) => { if (sinMigrar(e)) return []; throw e })
  for (const f of filas) encolar({ id: f.id, driveId: f.drive_id, nombre: f.nombre, usuarioId: f.usuario_id })
}

// ---------- Drive: las fotos de una carpeta pública y sus subcarpetas ----------
export function leerEnlaceCarpeta(url) {
  let u
  try { u = new URL(String(url || '').trim()) } catch { return null }
  if (u.protocol !== 'https:' || u.hostname !== 'drive.google.com') return null
  const id = (/^\/drive\/(?:u\/\d+\/)?folders\/([A-Za-z0-9_-]{10,100})\/?$/.exec(u.pathname) || [])[1] || (u.pathname === '/open' ? u.searchParams.get('id') : null)
  return id && /^[A-Za-z0-9_-]{10,100}$/.test(id) ? { id, clave: u.searchParams.get('resourcekey') || '' } : null
}
export async function explorarDrive({ id, clave }, listar = listarCarpetaPublica) {
  const raiz = await listar(id, clave)
  const nombre = corto(raiz.nombre.replace(/ - Google Drive$/i, ''), 200) || 'Carpeta de Drive'
  const carpetas = [], vistas = new Set([id])
  let otros = 0, total = 0, recortado = false, sinAbrir = 0
  let nivel = [{ ruta: [], listado: raiz }]
  for (let n = 0; nivel.length; n++) {
    const hijas = []
    for (const { ruta, listado } of nivel) {
      const fotos = []
      for (const e of listado.entradas) {
        if (e.tipo === 'carpeta') { if (vistas.has(e.id)) continue; if (vistas.size >= LIMITES_DRIVE.carpetas || n >= LIMITES_DRIVE.niveles) { recortado = true; continue } vistas.add(e.id); hijas.push({ id: e.id, ruta: [...ruta, e.nombre] }) }
        else if (ES_FOTO.test(e.nombre)) { if (total < LIMITES_DRIVE.fotos) { fotos.push({ id: e.id, nombre: e.nombre }); total++ } else recortado = true }
        else otros++
      }
      if (fotos.length) carpetas.push({ ruta: ruta.join(' / '), fotos })
    }
    nivel = []
    for (let i = 0; i < hijas.length; i += 4) {
      nivel.push(...(await Promise.all(hijas.slice(i, i + 4).map(async (h) => { try { return { ruta: h.ruta, listado: await listar(h.id) } } catch { sinAbrir++; return null } }))).filter(Boolean))
    }
  }
  return { nombre, carpetas, total, otros, recortado, sinAbrir }
}
const PRIVADA = 'Praxia no puede abrir esa carpeta porque es privada. En Drive: clic derecho en la carpeta → Compartir → Acceso general → «Cualquier persona con el enlace», y vuelva a intentarlo.'
const errorDrive = (e) => ({ carpeta_no_publica: PRIVADA, no_publico: PRIVADA, host_no_permitido: PRIVADA, carpeta_demasiado_grande: 'Esa carpeta tiene más de 500 archivos sueltos. Repártalos en subcarpetas o pegue el enlace de una más pequeña.', tiempo: 'Drive no respondió a tiempo. Inténtelo de nuevo.' })[e.codigo] || 'No se pudo leer la carpeta de Drive. Inténtelo de nuevo en unos minutos.'

// ---------- rutas ----------
const Uuid = z.string().uuid()
const IdFoto = z.string().regex(/^IMG-\d{4,6}$/)
const Texto = {
  descripcion: z.string().trim().min(3, 'La descripción no puede quedar vacía.').max(600, 'La descripción es demasiado larga (máximo 600 letras).'),
  etiquetas: z.array(z.string().trim().min(1).max(40)).max(14, 'Máximo 14 etiquetas.'),
  uniformados: z.boolean()
}
const Edicion = z.object(Texto).partial().refine((x) => Object.keys(x).length > 0, 'Nada que cambiar')
const Ids = z.object({ ids: z.array(Uuid).min(1).max(MAX_POR_TANDA) })
const FotosDrive = z.object({ fotos: z.array(z.object({ id: z.string().regex(/^[A-Za-z0-9_-]{10,100}$/), nombre: z.string().trim().max(300) })).min(1).max(MAX_POR_TANDA, 'Se pueden traer hasta ' + MAX_POR_TANDA + ' fotos a la vez.') })
const leer = (esquema, valor, res) => { const r = esquema.safeParse(valor); if (r.success) return r.data; const m = r.error.issues[0].message; res.status(400).json({ error: /^(La|Máximo|Nada|Se) /.test(m) ? m : 'Datos no válidos.' }); return null }
const porPersona = (req) => (req.usuario ? 'u:' + req.usuario.id : ipKeyGenerator(req.ip))
const limite = (n) => rateLimit({ windowMs: 60 * 1000, limit: n, keyGenerator: porPersona, standardHeaders: true, legacyHeaders: false, message: { error: 'Demasiadas peticiones seguidas: espere un minuto y vuelva a intentarlo.' } })
const auditar = (req, accion, id) => sinUsuario(Q.auditoriaRegistrar, [req.usuario.id, accion, 'banco_foto', String(id).slice(0, 100), String(req.ip || '').slice(0, 64)]).catch(() => {})
const vista = (f) => ({ id: f.id, nombre: f.nombre, origen: f.origen, estado: f.estado, error: f.error || '', creadoEn: f.creado_en, ...(({ url, ancho, alto, descripcion, etiquetas, uniformados, personas, calidad, texto_visible: textoVisible, repetida }) => ({ url, ancho, alto, descripcion, etiquetas, uniformados, personas, calidad, textoVisible, repetida }))(f.datos || {}) })

export function crearRutasSubirFotos({ catalogo, vaciar, listar = listarCarpetaPublica }) {
  const r = Router()
  r.use(exigirSesion)
  const subir = exigirPermiso(SUBIR)
  // Las fallas del servicio llegan a la pantalla con su explicación; una base sin la migración 070 también se explica.
  const ruta = (fn) => async (req, res, next) => {
    try { await fn(req, res) } catch (e) {
      if (e instanceof ErrorServicio) return res.status(502).json({ error: e.message })
      if (e instanceof ErrorGoogle) return res.status(422).json({ error: errorDrive(e) })
      if (sinMigrar(e)) return res.status(503).json({ error: 'Falta actualizar la base de datos de Praxia para añadir fotos (migración 070).' })
      next(e)
    }
  }
  const mias = async (req) => (await sinUsuario(Q.bancoFotosMias, [req.usuario.id])).rows
  const cabe = async (req, res, cuantas) => {
    const hay = (await mias(req)).length
    if (hay + cuantas <= MAX_POR_TANDA) return true
    res.status(409).json({ error: hay ? 'Ya tiene ' + hay + ' fotos por revisar y el máximo es ' + MAX_POR_TANDA + '. Guarde o quite algunas antes de añadir más.' : 'Se pueden añadir hasta ' + MAX_POR_TANDA + ' fotos a la vez.' })
    return false
  }

  // Todas las fotos del banco, con quién subió cada una. Las quitadas solo las ve quien puede reponerlas.
  r.get('/galeria', ruta(async (req, res) => {
    const { permisos, id: yo } = req.usuario
    const administra = permisos.has(ADMINISTRAR), sube = permisos.has(SUBIR)
    let fotos
    try { fotos = await catalogo() } catch { return res.status(502).json({ error: 'No se pudo cargar el banco de fotos. Intente de nuevo en unos minutos.' }) }
    const tolerar = (e) => { if (sinMigrar(e)) return { rows: [] }; throw e }
    const [q, p] = await Promise.all([sinUsuario(Q.bancoFotosAutores, []).catch(tolerar), sube ? sinUsuario(Q.bancoFotosMias, [yo]).catch(tolerar) : { rows: [] }])
    const de = new Map(q.rows.map((x) => [x.foto_id, x]))
    const items = []
    for (const f of fotos) {
      const a = de.get(f.id), mia = !!a && a.usuario_id === yo, puede = administra || (sube && mia)
      if (f.oculta && !puede) continue
      items.push({ id: f.id, url: f.url, descripcion: f.descripcion, etiquetas: f.etiquetas, ancho: f.ancho, alto: f.alto, uniformados: f.uniformados, oculta: f.oculta, mia, puede, subidaPor: a ? a.nombre : '', subidaEn: a ? a.guardado_en : null })
    }
    items.sort((a, b) => b.id.localeCompare(a.id, 'es', { numeric: true })) // las últimas primero
    res.json({ items, puedeSubir: sube, administra, porRevisar: p.rows.length })
  }))

  r.get('/subidas', subir, limite(240), ruta(async (req, res) => res.json({ items: (await mias(req)).map(vista), maximo: MAX_POR_TANDA })))

  // Un archivo del computador: cuerpo en bruto, con el nombre en X-Nombre. El id lo pone la pantalla: repetir el envío no duplica.
  r.post('/subidas/:id/archivo', subir, limite(150), raw({ type: 'application/octet-stream', limit: MAX_MB + 'mb' }), ruta(async (req, res) => {
    const id = leer(Uuid, req.params.id, res); if (!id) return
    if (!Buffer.isBuffer(req.body) || !req.body.length) return res.status(400).json({ error: 'El archivo llegó vacío.' })
    let nombre = 'foto'
    try { nombre = corto(decodeURIComponent(req.get('x-nombre') || ''), 200) || 'foto' } catch { /* sin nombre */ }
    if ((enMemoria.get(req.usuario.id) || 0) >= EN_MEMORIA) return res.status(429).json({ error: 'Espere a que terminen las fotos que se están analizando.', espere: true })
    if (!(await cabe(req, res, 1))) return
    const { rowCount } = await sinUsuario(Q.bancoFotoCrear, [id, req.usuario.id, req.usuario.nombre, 'archivo', null, nombre])
    if (rowCount) encolar({ id, nombre, datos: req.body, usuarioId: req.usuario.id })
    res.status(202).json({ id })
  }))

  r.post('/drive/explorar', subir, limite(12), ruta(async (req, res) => {
    const c = leerEnlaceCarpeta(req.body && req.body.url)
    if (!c) return res.status(400).json({ error: /\/file\/d\//.test(String(req.body && req.body.url)) ? 'Ese enlace es de un solo archivo. Pegue el de la carpeta donde están las fotos (drive.google.com/drive/folders/…).' : 'Pegue el enlace de una carpeta de Google Drive (drive.google.com/drive/folders/…).' })
    const d = await explorarDrive(c, listar)
    const ids = d.carpetas.flatMap((x) => x.fotos.map((f) => f.id))
    const ya = new Set((await sinUsuario(Q.bancoFotosDrive, [ids])).rows.map((x) => x.drive_id))
    for (const x of d.carpetas) for (const f of x.fotos) if (ya.has(f.id)) f.ya = true
    res.json(d)
  }))
  r.post('/drive/subir', subir, limite(20), ruta(async (req, res) => {
    const d = leer(FotosDrive, req.body, res); if (!d) return
    const fotos = [...new Map(d.fotos.map((f) => [f.id, f])).values()]
    if (!(await cabe(req, res, fotos.length))) return
    const filas = []
    for (const f of fotos) {
      const id = crypto.randomUUID()
      await sinUsuario(Q.bancoFotoCrear, [id, req.usuario.id, req.usuario.nombre, 'drive', f.id, corto(f.nombre, 200) || 'foto'])
      filas.push({ id, driveId: f.id, nombre: f.nombre, usuarioId: req.usuario.id })
    }
    filas.forEach(encolar)
    res.status(202).json({ ids: filas.map((x) => x.id) })
  }))

  r.post('/subidas/:id/editar', subir, limite(240), ruta(async (req, res) => {
    const id = leer(Uuid, req.params.id, res); if (!id) return
    const d = leer(Edicion, req.body, res); if (!d) return
    const f = (await sinUsuario(Q.bancoFotoEditar, [id, req.usuario.id, JSON.stringify(d)])).rows[0]
    if (!f) return res.status(404).json({ error: 'Esa foto ya no está por revisar.' })
    res.json(vista(f))
  }))
  // Solo las de Drive: un archivo del computador lo vuelve a mandar la pantalla.
  r.post('/subidas/:id/reintentar', subir, limite(60), ruta(async (req, res) => {
    const id = leer(Uuid, req.params.id, res); if (!id) return
    const f = (await sinUsuario(Q.bancoFotoReintentar, [id, req.usuario.id])).rows[0]
    if (!f) return res.status(409).json({ error: 'Vuelva a elegir la foto para subirla otra vez.' })
    encolar({ id, driveId: f.drive_id, nombre: f.nombre, usuarioId: req.usuario.id })
    res.status(202).json({ id })
  }))
  r.post('/subidas/descartar', subir, limite(120), ruta(async (req, res) => {
    const d = leer(Ids, req.body, res); if (!d) return
    const { rows } = await sinUsuario(Q.bancoFotosDescartar, [d.ids, req.usuario.id])
    descartarEnServicio(rows.map((x) => x.id))
    res.json({ quitadas: rows.length })
  }))

  r.post('/subidas/guardar', subir, limite(20), ruta(async (req, res) => {
    const d = leer(Ids, req.body, res); if (!d) return
    const filas = (await sinUsuario(Q.bancoFotosParaGuardar, [d.ids, req.usuario.id])).rows
    if (!filas.length) return res.status(409).json({ error: 'Esas fotos ya no están por revisar. Actualice la página.' })
    const sinTexto = filas.filter((f) => !corto(f.datos.descripcion))
    if (sinTexto.length) return res.status(409).json({ error: 'Falta la descripción de ' + sinTexto.length + (sinTexto.length === 1 ? ' foto.' : ' fotos.') })
    let r2
    try { r2 = await servicio('POST', '/banco/guardar', { fotos: filas.map((f) => ({ ...f.datos, url: undefined, envio: f.id })) }, { tiempo: 170000 }) } finally { vaciar() }
    const cuenta = { guardadas: 0, repetidas: 0, fallidas: 0 }
    for (const x of r2.resultado || []) {
      if (x.id) { await sinUsuario(Q.bancoFotoGuardada, [x.envio, x.id]); await auditar(req, 'banco_fotos.guardar', x.id); cuenta.guardadas++ }
      else if (x.repetida) { await sinUsuario(Q.bancoFotoRepetida, [x.envio, JSON.stringify(x.repetida)]); cuenta.repetidas++ }
      else { await sinUsuario(Q.bancoFotoFallo, [x.envio, corto(x.error)]); cuenta.fallidas++ }
    }
    res.json(cuenta)
  }))

  // Corregir, quitar o reponer una foto que ya está en el banco: la suya, o cualquiera si administra.
  const cambiar = (accion, cambios) => [exigirAlguno(SUBIR, ADMINISTRAR), limite(60), ruta(async (req, res) => {
    const id = leer(IdFoto, req.params.id, res); if (!id) return
    if (!req.usuario.permisos.has(ADMINISTRAR)) {
      const a = (await sinUsuario(Q.bancoFotoAutor, [id])).rows[0]
      if (!a || a.usuario_id !== req.usuario.id) return res.status(403).json({ error: 'Solo quien subió la foto o la administración puede cambiarla.' })
    }
    const c = cambios(req, res); if (!c) return
    let j
    try { j = await servicio('POST', '/banco/cambiar', { id, ...c }) } finally { vaciar() }
    await auditar(req, accion, id)
    const f = j.foto || {}
    res.json({ id, descripcion: f.descripcion, etiquetas: f.etiquetas, uniformados: f.uniformados, oculta: f.oculta === true })
  })]
  r.post('/fotos/:id/corregir', ...cambiar('banco_fotos.corregir', (req, res) => leer(Edicion, req.body, res)))
  r.post('/fotos/:id/quitar', ...cambiar('banco_fotos.quitar', () => ({ oculta: true })))
  r.post('/fotos/:id/reponer', ...cambiar('banco_fotos.reponer', () => ({ oculta: false })))
  return r
}
