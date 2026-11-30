// Etapa «Evaluaciones» del curso: Praxia envía al flujo de n8n «DIEPO - Banco de evaluaciones por unidad» las direcciones del syllabus, del documento
// de la unidad y de sus guiones, y n8n crea los bancos (Formativa 1, Formativa 2, Sumativa e informe) como Google Docs en la carpeta «Evaluaciones»
// del curso. n8n responde enseguida y, al terminar (de 10 a 30 minutos), AVISA a Praxia con los enlaces.
//   GET  /api/evaluaciones/proyectos/:id                 → { configurada, unidades: [{ unidad, estado, documentos, carpeta_url, error, … }] }
//   POST /api/evaluaciones/proyectos/:id/unidades/:u     { evaluaciones?: ['F1','F2','S'] }  → 202 { trabajo_id }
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
import { exigirSesion } from '../seguridad.js'

export const CLAVE_EVALUACIONES = 'n8n.evaluaciones'
export const WEBHOOK_EVALUACIONES_DEFECTO = 'https://n8n.americana.edu.co/webhook/banco-evaluaciones'
const PRAXIA_PRODUCCION = 'https://proyectos.americana.edu.co/praxia'
const TIEMPO_LANZAR_MS = 45 * 1000
const RE_DOC = /^https:\/\/docs\.google\.com\/document\/d\/[A-Za-z0-9_-]{20,}/
const RE_CARPETA = /^https:\/\/drive\.google\.com\/drive\/(?:u\/\d+\/)?folders\/[A-Za-z0-9_-]{10,}/
const UrlGoogle = z.string().max(600).regex(/^https:\/\/(docs|drive)\.google\.com\//)

const IdProyecto = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/)
const ParamsLanzar = z.object({ id: IdProyecto, u: z.coerce.number().int().min(1).max(200) })
const CuerpoLanzar = z.object({ evaluaciones: z.array(z.enum(['F1', 'F2', 'S'])).min(1).max(3).optional() }).strict()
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
const sinTabla = (e, res) => { if (e && e.code === '42P01') { res.status(503).json({ error: 'Falta aplicar la migración 033_evaluaciones.sql en la base de datos (npm run db:migrar).' }); return true } return false }
const enlace = (v, re) => { const s = texto(v, 600); return re.test(s) ? s : '' }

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

export function crearRutasEvaluaciones({ direccion = urlEvaluaciones, llamar = fetch, acceso = pipelineCurso('proyectos.ver_propios', false), auditar = (usuarioId, accion, id, ip) => sinUsuario(Q.auditoriaRegistrar, [usuarioId, accion, 'proyecto', id, ip]).catch(() => {}) } = {}) {
  const r = Router()
  const porPersona = (req) => (req.usuario ? 'u:' + req.usuario.id : ipKeyGenerator(req.ip))
  const limite = (n) => rateLimit({ windowMs: 60 * 1000, limit: n, keyGenerator: porPersona, standardHeaders: true, legacyHeaders: false })

  r.get('/proyectos/:id', exigirSesion, limite(240), acceso, async (req, res, next) => {
    try {
      const p = IdProyecto.safeParse(req.params.id)
      if (!p.success) return res.status(400).json({ error: 'Datos no válidos' })
      const filas = (await sinUsuario(Q.evalListar, [req.pipe.propietarioId, p.data])).rows
      const unidades = filas.map((f) => ({ unidad: f.unidad, trabajo_id: f.trabajo_id, estado: f.vencido ? 'error' : f.estado, evaluaciones: f.evaluaciones, documentos: f.documentos || [], carpeta_url: f.carpeta_url, error: f.vencido ? 'La generación no avisó a tiempo (más de 2 horas). Revise la ejecución en n8n o vuelva a generar.' : f.error, pedido_en: f.pedido_en, actualizado_en: f.actualizado_en }))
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
      if (!url) return res.status(503).json({ error: 'La generación de evaluaciones no está configurada: falta la dirección del flujo en «Conexión n8n».' })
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
      if (!ok) return res.status(409).json({ error: 'Ya se están generando las evaluaciones de la Unidad ' + u + '. Espere el aviso de n8n.' })
      const base = config.praxiaUrlPublica || PRAXIA_PRODUCCION
      const cuerpo = { trabajo_id: trabajoId, proyecto_id: id, unidad: u, evaluaciones, ...pedido, carpeta: pedido.carpeta_url, aviso_url: base + '/api/evaluaciones-aviso/' + trabajoId, aviso_token: token }
      try {
        const resp = await llamar(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(cuerpo), signal: AbortSignal.timeout(TIEMPO_LANZAR_MS), redirect: 'error' })
        if (!resp.ok) throw new Error('codigo ' + resp.status)
      } catch (e) {
        await sinUsuario(Q.evalFallar, [trabajoId, 'n8n no aceptó el pedido. Verifique que el flujo esté publicado.'])
        return res.status(502).json({ error: 'No hubo conexión con el flujo de evaluaciones de n8n. Verifique que esté publicado.' })
      }
      auditar(req.usuario.id, 'evaluaciones.generar', id, String(req.ip || '').slice(0, 64))
      res.status(202).json({ trabajo_id: trabajoId })
    } catch (e) { if (!sinTabla(e, res)) next(e) }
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
      const fila = (await sinUsuario(Q.evalPorTrabajo, [t.data])).rows[0]
      if (!fila || !iguales(sha(token), fila.token_hash)) return res.status(401).json({ error: 'No autorizado' })
      const b = CuerpoAviso.safeParse(req.body)
      if (!b.success) return res.status(400).json({ error: 'Aviso no válido' })
      if (fila.estado !== 'generando') return res.status(200).json({ ok: true, repetido: true })
      const { estado, documentos, carpeta_url: carpeta, error } = b.data
      const final = estado === 'listo' && documentos.length ? 'listo' : 'error'
      await sinUsuario(Q.evalTerminar, [t.data, final, JSON.stringify(documentos), carpeta || null, final === 'error' ? (error || 'n8n terminó sin entregar documentos.') : null])
      res.json({ ok: true })
    } catch (e) { next(e) }
  })
  return r
}

export const rutasEvaluaciones = crearRutasEvaluaciones()
export const rutasAvisoEvaluaciones = crearRutasAvisoEvaluaciones()
