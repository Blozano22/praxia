// Etapa «Evaluaciones» del curso: Praxia envía al flujo de n8n «DIEPO - Banco de evaluaciones por unidad» las direcciones del syllabus, del documento
// de la unidad y de sus guiones, y n8n crea los bancos (Formativa 1, Formativa 2, Sumativa e informe) como Google Docs en la carpeta «Evaluaciones»
// del curso. n8n responde enseguida y, al terminar (de 10 a 30 minutos), AVISA a Praxia con los enlaces.
//   GET  /api/evaluaciones/proyectos/:id                 → { configurada, unidades: [{ unidad, estado, documentos, carpeta_url, error, … }] }
//   POST /api/evaluaciones/proyectos/:id/unidades/:u     { evaluaciones?: ['F1','F2','S'] }  → 202 { trabajo_id }
//   GET  /api/evaluaciones/pedidos                       → { configurada, pedidos: [...] }   pantalla «Generar evaluaciones» (pedidos propios)
//   POST /api/evaluaciones/pedidos                       { curso, unidad, syllabus_url, guiones_url, estructura_url?, salida_url?, evaluaciones? } → 202 { trabajo_id }
//        Para la unidad de otro curso (p. ej. de un compañero): se dan el syllabus y la carpeta de los guiones; n8n crea
//        «Evaluaciones - <carpeta del guion> - <syllabus>» junto a la carpeta de los guiones (o en salida_url).
//   POST /api/evaluaciones-aviso/:trabajo                (lo llama n8n; sin sesión ni x-ova) cabecera x-praxia-token  { estado, documentos, carpeta_url?, error? }
// El navegador nunca llama a n8n. El aviso se autentica con un token aleatorio de un solo uso: Praxia guarda solo su hash (SHA-256) y lo compara en tiempo constante.
import crypto from 'node:crypto'
import { Router } from 'express'
import rateLimit, { ipKeyGenerator } from 'express-rate-limit'
import { z } from 'zod'
import { config } from '../config.js'
import { conUsuario, sinUsuario } from '../db.js'
import { Q } from '../consultas.js'
import { pipelineCurso } from '../diseno.js'
import { exigirPermiso, exigirSesion } from '../seguridad.js'
import { CLAVE_EXPLORAR, WEBHOOK_EXPLORAR_DEFECTO, ErrorExplorar, clasificarCarpetaCurso, confirmarExploracion, idDeCarpeta, listarConN8n, listarPublica } from './explorar.js'
import { trazar } from '../trazabilidad/registro.js'

export const CLAVE_EVALUACIONES = 'n8n.evaluaciones'
export const WEBHOOK_EVALUACIONES_DEFECTO = 'https://n8n.americana.edu.co/webhook/banco-evaluaciones'
const PRAXIA_PRODUCCION = 'https://proyectos.americana.edu.co/praxia'
const TIEMPO_LANZAR_MS = 45 * 1000
const RE_DOC = /^https:\/\/docs\.google\.com\/document\/d\/[A-Za-z0-9_-]{20,}/
const RE_CARPETA = /^https:\/\/drive\.google\.com\/drive\/(?:u\/\d+\/)?folders\/[A-Za-z0-9_-]{10,}/
const UrlGoogle = z.string().max(600).regex(/^https:\/\/(docs|drive)\.google\.com\//)

const IdProyecto = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/)
const ParamsLanzar = z.object({ id: IdProyecto, u: z.coerce.number().int().min(1).max(200) })
const Evals = z.array(z.enum(['F1', 'F2', 'S'])).min(1).max(3)
const CuerpoLanzar = z.object({ evaluaciones: Evals.optional() }).strict()
const opcional = (re) => z.string().trim().max(600).refine((s) => !s || re.test(s)).optional().transform((s) => s || '')
const CuerpoPedido = z.object({
  curso: z.string().trim().min(2).max(200),
  unidad: z.coerce.number().int().min(1).max(200),
  syllabus_url: z.string().trim().max(600).regex(RE_DOC),
  guiones_url: z.string().trim().max(600).regex(RE_CARPETA),
  estructura_url: opcional(RE_DOC),
  salida_url: opcional(RE_CARPETA),
  evaluaciones: Evals.optional(),
  // modo «carpeta del curso»: los guiones elegidos (Google Docs de la carpeta de guiones). Si no llegan, n8n toma todos los de la carpeta.
  guiones: z.array(z.object({ url: z.string().trim().max(600).regex(RE_DOC), nombre: z.string().trim().max(200).default(''), tema: z.coerce.number().int().min(1).max(99).optional() }).strict()).max(30).optional()
}).strict()
const MAX_PEDIDOS_EN_CURSO = 3
const PERMISO_PEDIDOS = 'proyectos.ver_propios' // docentes (y quien tenga cursos propios)
const CuerpoAviso = z.object({
  estado: z.enum(['listo', 'error']),
  documentos: z.array(z.object({
    tipo: z.enum(['banco', 'informe']).catch('banco'),
    ev: z.string().max(4).catch(''),
    nombre: z.string().transform((s) => s.slice(0, 300)),
    url: UrlGoogle
  })).max(10).default([]),
  carpeta_url: UrlGoogle.nullish(),
  error: z.string().transform((s) => s.slice(0, 1000)).nullish()
})

const sha = (t) => crypto.createHash('sha256').update(String(t)).digest('hex')
const iguales = (a, b) => { const x = Buffer.from(String(a), 'hex'); const y = Buffer.from(String(b), 'hex'); return x.length === 32 && x.length === y.length && crypto.timingSafeEqual(x, y) }
const texto = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '')
// Sin la tabla (migración 033 pendiente) se explica qué falta en lugar de un «Error interno».
const sinTabla = (e, res) => { if (e && e.code === '42P01') { res.status(503).json({ error: 'Faltan las migraciones de evaluaciones (033_evaluaciones.sql y 034_evaluaciones_pedidos.sql) en la base de datos (npm run db:migrar).' }); return true } return false }
const enlace = (v, re) => { const s = texto(v, 600); return re.test(s) ? s : '' }

export async function urlExplorar() {
  const f = (await sinUsuario(Q.configLeer, [[CLAVE_EXPLORAR]])).rows[0]
  return (f && f.valor) || process.env.N8N_EXPLORAR_URL || WEBHOOK_EXPLORAR_DEFECTO
}

export async function urlEvaluaciones() {
  const f = (await sinUsuario(Q.configLeer, [[CLAVE_EVALUACIONES]])).rows[0]
  return (f && f.valor) || process.env.N8N_EVALUACIONES_URL || WEBHOOK_EVALUACIONES_DEFECTO
}

// Lo que n8n necesita de la unidad, tomado de lo que Praxia guardó del curso. Nunca se inventa: lo que no esté queda fuera.
export function armarPedido(datos, unidad) {
  const d = datos || {}
  const docs = ((d.syllabus || {}).documentos) || []
  const docUnidad = Array.isArray(docs) ? docs.find((x) => Number(x && x.unidad) === unidad) : null
  const archivos = (((d.guionesUnidad || {})[unidad] || {}).archivos) || []
  const guiones = (Array.isArray(archivos) ? archivos : []).slice(0, 20).map((a) => ({ tema: Number.parseInt(a && a.tema, 10), url: enlace(a && a.url, RE_DOC), nombre: texto(a && a.nombre, 200), aprobado: Boolean(a && a.aprobado) }))
    .filter((g) => g.url).map((g) => ({ ...g, tema: Number.isFinite(g.tema) ? g.tema : null }))
  return {
    curso: texto(d.curso, 200),
    syllabus_url: enlace(d.syllabusUrl, RE_DOC),
    carpeta_url: enlace(d.carpetaUrl, RE_CARPETA),
    estructura_url: enlace(docUnidad && docUnidad.url, RE_DOC),
    nombre_unidad: texto(docUnidad && docUnidad.nombre, 200),
    guiones
  }
}

export function crearRutasEvaluaciones({ direccion = urlEvaluaciones, direccionExplorar = urlExplorar, listarPublicaFn = listarPublica, llamar = fetch, acceso = pipelineCurso('proyectos.ver_propios', false), auditar = (usuarioId, accion, id, ip) => sinUsuario(Q.auditoriaRegistrar, [usuarioId, accion, 'proyecto', id, ip]).catch(() => {}) } = {}) {
  const r = Router()
  const porPersona = (req) => (req.usuario ? 'u:' + req.usuario.id : ipKeyGenerator(req.ip))
  const limite = (n) => rateLimit({ windowMs: 60 * 1000, limit: n, keyGenerator: porPersona, standardHeaders: true, legacyHeaders: false })

  r.get('/proyectos/:id', exigirSesion, limite(240), acceso, async (req, res, next) => {
    try {
      const p = IdProyecto.safeParse(req.params.id)
      if (!p.success) return res.status(400).json({ error: 'Datos no válidos' })
      const filas = (await sinUsuario(Q.evalListar, [req.pipe.propietarioId, p.data])).rows
      const unidades = filas.map((f) => ({ unidad: f.unidad, trabajo_id: f.trabajo_id, estado: f.vencido ? 'error' : f.estado, evaluaciones: f.evaluaciones, documentos: f.documentos || [], carpeta_url: f.carpeta_url, error: f.vencido ? 'La generación no avisó a tiempo (más de 2 horas). Revise la carpeta del curso en Drive o vuelva a generar.' : f.error, pedido_en: f.pedido_en, actualizado_en: f.actualizado_en }))
      res.set('Cache-Control', 'no-store').json({ configurada: Boolean(await direccion()), unidades })
    } catch (e) { if (!sinTabla(e, res)) next(e) }
  })

  r.post('/proyectos/:id/unidades/:u', exigirSesion, limite(10), acceso, async (req, res, next) => {
    try {
      const p = ParamsLanzar.safeParse(req.params)
      const b = CuerpoLanzar.safeParse(req.body || {})
      if (!p.success || !b.success) return res.status(400).json({ error: 'Datos no válidos' })
      const { id, u } = p.data
      const url = await direccion()
      if (!url) return res.status(503).json({ error: 'La generación de evaluaciones no está activa: avise a la administración de la plataforma (se conecta en «Conexión n8n»).' })
      const fila = (await conUsuario(req.pipe.usuario, (c) => c.query(Q.pipeProyectoDatos, [req.pipe.propietarioId, id]))).rows[0]
      if (!fila) return res.status(404).json({ error: 'No existe ese curso.' })
      const pedido = armarPedido(fila.datos, u)
      if (!pedido.syllabus_url) return res.status(400).json({ error: 'El curso no tiene el enlace del syllabus (Google Doc).' })
      if (!pedido.carpeta_url) return res.status(400).json({ error: 'El curso no tiene la carpeta de destino en Drive: allí se crea la carpeta «Evaluaciones».' })
      if (!pedido.guiones.length && !pedido.estructura_url) return res.status(400).json({ error: 'La Unidad ' + u + ' no tiene guiones ni documento de unidad con enlace.' })
      const evaluaciones = b.data.evaluaciones ? [...new Set(b.data.evaluaciones)] : ['F1', 'F2', 'S']
      const trabajoId = crypto.randomUUID()
      const token = crypto.randomBytes(32).toString('hex')
      const ok = (await sinUsuario(Q.evalIniciar, [req.pipe.propietarioId, id, u, trabajoId, sha(token), evaluaciones, req.usuario.id])).rowCount
      if (!ok) return res.status(409).json({ error: 'Ya se están generando las evaluaciones de la Unidad ' + u + '. Espere a que terminen.' })
      const base = config.praxiaUrlPublica || PRAXIA_PRODUCCION
      const cuerpo = { trabajo_id: trabajoId, proyecto_id: id, unidad: u, evaluaciones, ...pedido, carpeta: pedido.carpeta_url, aviso_url: base + '/api/evaluaciones-aviso/' + trabajoId, aviso_token: token }
      try {
        const resp = await llamar(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(cuerpo), signal: AbortSignal.timeout(TIEMPO_LANZAR_MS), redirect: 'error' })
        if (!resp.ok) throw new Error('codigo ' + resp.status)
      } catch (e) {
        console.error('[evaluaciones] n8n no aceptó el pedido:', e && e.message)
        await sinUsuario(Q.evalFallar, [trabajoId, 'El servicio que crea las evaluaciones no respondió. Inténtelo de nuevo en unos minutos; si vuelve a fallar, avise a la administración de la plataforma.'])
        return res.status(502).json({ error: 'El servicio que crea las evaluaciones no respondió. Inténtelo de nuevo en unos minutos; si vuelve a fallar, avise a la administración de la plataforma.' })
      }
      auditar(req.usuario.id, 'evaluaciones.generar', id, String(req.ip || '').slice(0, 64))
      trazar(req.pipe.propietarioId, id, 'evaluaciones_pedidas', req.usuario.id, { unidad: u, datos: { evaluaciones } })
      res.status(202).json({ trabajo_id: trabajoId })
    } catch (e) { if (!sinTabla(e, res)) next(e) }
  })

  // ---- pantalla «Generar evaluaciones»: pedidos sueltos (la unidad no es de un curso propio en Praxia) ----
  const puedePedir = exigirPermiso(PERMISO_PEDIDOS)
  r.get('/pedidos', exigirSesion, limite(240), puedePedir, async (req, res, next) => {
    try {
      const filas = (await sinUsuario(Q.evalPedListar, [req.usuario.id])).rows
      const pedidos = filas.map((f) => ({
        trabajo_id: f.trabajo_id, curso: f.curso, unidad: f.unidad, syllabus_url: f.syllabus_url, guiones_url: f.guiones_url, estructura_url: f.estructura_url, salida_url: f.salida_url,
        estado: f.vencido ? 'error' : f.estado, evaluaciones: f.evaluaciones, documentos: f.documentos || [], carpeta_url: f.carpeta_url,
        error: f.vencido ? 'La generación no avisó a tiempo (más de 2 horas). Revise la carpeta o vuelva a pedirla.' : f.error, pedido_en: f.pedido_en, actualizado_en: f.actualizado_en
      }))
      res.set('Cache-Control', 'no-store').json({ configurada: Boolean(await direccion()), pedidos })
    } catch (e) { if (!sinTabla(e, res)) next(e) }
  })

  r.post('/pedidos', exigirSesion, limite(10), puedePedir, async (req, res, next) => {
    try {
      const b = CuerpoPedido.safeParse(req.body || {})
      if (!b.success) {
        const campo = String((b.error.issues[0] || {}).path || '')
        const motivo = { syllabus_url: 'El syllabus debe ser el enlace de un Google Doc (docs.google.com/document/d/…).', guiones_url: 'La carpeta de los guiones debe ser el enlace de una carpeta de Drive (drive.google.com/drive/folders/…).', estructura_url: 'El documento de la unidad debe ser el enlace de un Google Doc.', salida_url: 'La carpeta de destino debe ser el enlace de una carpeta de Drive.', curso: 'Escriba el nombre del curso.', unidad: 'Indique el número de la unidad.' }[campo]
        return res.status(400).json({ error: motivo || 'Datos no válidos' })
      }
      const url = await direccion()
      if (!url) return res.status(503).json({ error: 'La generación de evaluaciones no está activa: avise a la administración de la plataforma (se conecta en «Conexión n8n»).' })
      if ((await sinUsuario(Q.evalPedEnCurso, [req.usuario.id])).rows[0].n >= MAX_PEDIDOS_EN_CURSO) return res.status(429).json({ error: 'Ya tiene ' + MAX_PEDIDOS_EN_CURSO + ' generaciones en curso. Espere a que termine alguna.' })
      const d = b.data
      const evaluaciones = d.evaluaciones ? [...new Set(d.evaluaciones)] : ['F1', 'F2', 'S']
      const trabajoId = crypto.randomUUID()
      const token = crypto.randomBytes(32).toString('hex')
      await sinUsuario(Q.evalPedCrear, [trabajoId, req.usuario.id, d.curso, d.unidad, d.syllabus_url, d.guiones_url, d.estructura_url || null, d.salida_url || null, sha(token), evaluaciones])
      const base = config.praxiaUrlPublica || PRAXIA_PRODUCCION
      const cuerpo = {
        trabajo_id: trabajoId, origen: 'pedido', curso: d.curso, unidad: d.unidad, evaluaciones,
        syllabus_url: d.syllabus_url, estructura_url: d.estructura_url,
        guiones: (d.guiones || []).map((g, k) => ({ url: g.url, nombre: g.nombre, tema: g.tema || k + 1 })),
        carpeta: d.guiones_url, carpeta_guiones: d.guiones_url, carpeta_salida: d.salida_url,
        aviso_url: base + '/api/evaluaciones-aviso/' + trabajoId, aviso_token: token
      }
      try {
        const resp = await llamar(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(cuerpo), signal: AbortSignal.timeout(TIEMPO_LANZAR_MS), redirect: 'error' })
        if (!resp.ok) throw new Error('codigo ' + resp.status)
      } catch (e) {
        console.error('[evaluaciones] n8n no aceptó el pedido:', e && e.message)
        await sinUsuario(Q.evalPedFallar, [trabajoId, 'El servicio que crea las evaluaciones no respondió. Inténtelo de nuevo en unos minutos; si vuelve a fallar, avise a la administración de la plataforma.'])
        return res.status(502).json({ error: 'El servicio que crea las evaluaciones no respondió. Inténtelo de nuevo en unos minutos; si vuelve a fallar, avise a la administración de la plataforma.' })
      }
      auditar(req.usuario.id, 'evaluaciones.pedir', trabajoId, String(req.ip || '').slice(0, 64))
      res.status(202).json({ trabajo_id: trabajoId })
    } catch (e) { if (!sinTabla(e, res)) next(e) }
  })

  // ---- modo «carpeta del curso»: se pega la carpeta y Praxia devuelve el syllabus y las carpetas de guiones para elegir ----
  r.post('/explorar', exigirSesion, limite(20), puedePedir, async (req, res, next) => {
    try {
      const b = z.object({ carpeta_url: z.string().trim().max(600) }).strict().safeParse(req.body || {})
      const c = b.success ? idDeCarpeta(b.data.carpeta_url) : null
      if (!c) return res.status(400).json({ error: 'Pegue el enlace de la carpeta del curso (drive.google.com/drive/folders/…).' })
      let listado = null
      let fuente = 'n8n'
      try {
        listado = await listarConN8n({ url: await direccionExplorar(), carpetaId: c.id, base: config.praxiaUrlPublica || PRAXIA_PRODUCCION, llamar })
      } catch (e) {
        if (e instanceof ErrorExplorar && e.codigo === 'sin_acceso') return res.status(404).json({ error: 'La cuenta de automatización no puede abrir esa carpeta. Compártala (con sus subcarpetas) como Editor con la cuenta de automatización.' })
        try { listado = await listarPublicaFn({ carpetaId: c.id, resourcekey: c.resourcekey }); fuente = 'publica' } catch {
          return res.status(502).json({ error: 'No se pudo leer la carpeta: el servicio que la abre no respondió y la carpeta no es pública. Inténtelo de nuevo en unos minutos o pegue los enlaces a mano.' })
        }
      }
      res.set('Cache-Control', 'no-store').json({ ...clasificarCarpetaCurso(listado, c.id), fuente })
    } catch (e) { next(e) }
  })
  return r
}

// Lo llama n8n («Explorar carpeta de curso») antes de listar: sin sesión ni x-ova; cabecera x-praxia-token (un solo uso, 3 minutos).
export function crearRutasConfirmarExploracion() {
  const r = Router()
  r.use(rateLimit({ windowMs: 60 * 1000, limit: 60, keyGenerator: (req) => ipKeyGenerator(req.ip), standardHeaders: true, legacyHeaders: false }))
  r.get('/:id', (req, res) => {
    const id = z.string().uuid().safeParse(req.params.id)
    const carpeta = id.success ? confirmarExploracion(id.data, String(req.get('x-praxia-token') || '')) : null
    if (!carpeta) return res.status(401).json({ error: 'No autorizado' })
    res.set('Cache-Control', 'no-store').json({ carpeta_id: carpeta })
  })
  return r
}

// Aviso de n8n al terminar. Sin sesión ni cabecera x-ova: lo autentica el token de un solo uso del pedido (después de usarlo, el pedido deja de estar «generando»).
export function crearRutasAvisoEvaluaciones() {
  const r = Router()
  r.use(rateLimit({ windowMs: 60 * 1000, limit: 60, keyGenerator: (req) => ipKeyGenerator(req.ip), standardHeaders: true, legacyHeaders: false }))
  r.post('/:trabajo', async (req, res, next) => {
    try {
      const t = z.string().uuid().safeParse(req.params.trabajo)
      const token = String(req.get('x-praxia-token') || '')
      if (!t.success || !/^[0-9a-f]{64}$/.test(token)) return res.status(401).json({ error: 'No autorizado' })
      // El trabajo es de la etapa del curso (evaluaciones_unidad) o de la pantalla «Generar evaluaciones» (evaluaciones_pedidos).
      let fila = (await sinUsuario(Q.evalPorTrabajo, [t.data])).rows[0]
      let terminar = Q.evalTerminar
      if (!fila) {
        try { fila = (await sinUsuario(Q.evalPedPorTrabajo, [t.data])).rows[0] } catch (e) { if (!e || e.code !== '42P01') throw e }
        terminar = Q.evalPedTerminar
      }
      if (!fila || !iguales(sha(token), fila.token_hash)) return res.status(401).json({ error: 'No autorizado' })
      const b = CuerpoAviso.safeParse(req.body)
      if (!b.success) return res.status(400).json({ error: 'Aviso no válido' })
      if (fila.estado !== 'generando') return res.status(200).json({ ok: true, repetido: true })
      const { estado, documentos, carpeta_url: carpeta, error } = b.data
      const final = estado === 'listo' && documentos.length ? 'listo' : 'error'
      await sinUsuario(terminar, [t.data, final, JSON.stringify(documentos), carpeta || null, final === 'error' ? (error || 'La generación terminó sin entregar documentos.') : null])
      if (terminar === Q.evalTerminar) trazar(fila.propietario_id, fila.proyecto_id, 'evaluaciones_listas', null, { unidad: fila.unidad, datos: final === 'error' ? { error: true } : { cuantas: documentos.length } })
      res.json({ ok: true })
    } catch (e) { next(e) }
  })
  return r
}

export const rutasEvaluaciones = crearRutasEvaluaciones()
export const rutasAvisoEvaluaciones = crearRutasAvisoEvaluaciones()
export const rutasConfirmarExploracion = crearRutasConfirmarExploracion()
