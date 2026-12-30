// «Sustento epistemológico»: API bajo /api/sustento (montada en app.js con exigirCabecera). Permiso sustento.generar (migraciones 049 y 050).
// Un curso se abre de dos formas: un syllabus de Praxia ({ proyecto: clave de la lista }) o un curso fuera de Praxia ({ urls, curso? }).
//   GET  /syllabus           → { todos, items } syllabus elegibles (misma lista que «Matriz del aula»)
//   GET  /guardados          → [{ proyecto, curso, unidades, actualizadoEn }] cursos con sustentos guardados por mí
//   POST /abrir     { proyecto } | { urls, curso? }             → { clave, curso, unidades: [{ n, nombre, url, error, temas, sustento, avisos, actualizadoEn }] }
//   POST /generar   { ...lo mismo, unidades: [n] }              → 202 { id } arranca el agente; al terminar guarda cada unidad (tabla sustentos)
//   GET  /trabajo/:id        → { estado: en_curso|listo|error, progreso, error? }
//   POST /docx      { clave, unidades? }                         → Word con lo guardado
//   POST /html      { clave, unidad, nivel? }                          → HTML acordeón de esa unidad (para ver y descargar)
// Cursos fuera de Praxia: clave «ext~<id del Google Doc de la unidad 1>»; sus URL viajan con cada petición y se guardan en el resultado.
// El progreso vive en memoria; lo generado queda en la base.
import crypto from 'node:crypto'
import { Router } from 'express'
import { z } from 'zod'
import { config } from '../config.js'
import { conUsuario, sinUsuario } from '../db.js'
import { Q } from '../consultas.js'
import { trazar } from '../trazabilidad/registro.js'
import { exigirPermiso, exigirSesion } from '../seguridad.js'
import { cargarDocumentos, descargarDocumento, idDeDocumento, mensajeDocumento, parsearDocumento } from '../matriz-aula/documento-unidad.js'
import { listarSyllabus } from '../matriz-aula/rutas.js'
import { generarSustento } from './agente.js'
import { armarDocx } from './docx.js'
import { armarHtml, NIVELES, nivelDe } from './html.js'

const VIDA_MS = 6 * 60 * 60 * 1000
export const TRABAJOS = new Map() // id → { id, propietario, estado, progreso, error, creado }

const Clave = z.string().regex(/^[A-Za-z0-9_~-]{1,140}$/)
const Curso = z.union([
  z.object({ proyecto: Clave }),
  z.object({ urls: z.array(z.string().trim().min(1).max(600)).min(1).max(10), curso: z.string().trim().max(200).optional() })
])
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
// Quien ve la bibliografía de todos lee los syllabus ajenos, como en «Matriz del aula».
const lector = (u) => (u.permisos.has('bibliografia.ver_todas') ? { id: u.id, permisos: new Set([...u.permisos, 'proyectos.ver_todos']) } : u)

class ErrorPeticion extends Error { constructor(estado, msg) { super(msg); this.estado = estado } }

// Documentos de las unidades del curso → { clave, curso, docs: [{ n, nombre, url, error, doc }] }
async function resolver(usuario, cuerpo, { descargar = descargarDocumento } = {}) {
  if (cuerpo.proyecto && cuerpo.proyecto.startsWith('ext~')) {
    // Curso fuera de Praxia reabierto desde «Cursos trabajados»: sus URL están en lo guardado (una unidad sin guardar queda sin enlace).
    const filas = (await sinUsuario(Q.sustentoListar, [usuario.id, cuerpo.proyecto])).rows
    if (!filas.length) throw new ErrorPeticion(404, 'No hay sustentos guardados de ese curso.')
    const urls = Array.from({ length: Math.max(...filas.map((f) => f.unidad)) }, (_, k) => (filas.find((f) => f.unidad === k + 1)?.resultado.url) || '-')
    const curso = (await sinUsuario(Q.sustentoProyectos, [usuario.id])).rows.find((x) => x.proyecto === cuerpo.proyecto)?.curso
    return { ...(await resolver(usuario, { urls, curso }, { descargar })), clave: cuerpo.proyecto }
  }
  if (cuerpo.proyecto) {
    const [dueno, id] = cuerpo.proyecto.includes('~') ? cuerpo.proyecto.split('~') : [usuario.id, cuerpo.proyecto]
    if (!UUID.test(dueno) || !/^[A-Za-z0-9_-]{1,64}$/.test(id || '')) throw new ErrorPeticion(400, 'Identificador no válido')
    const fila = await conUsuario(lector(usuario), async (c) => (await c.query(Q.pipeProyectoDatos, [dueno, id])).rows[0])
    if (!fila) throw new ErrorPeticion(404, 'No se encontró ese syllabus.')
    const lista = await cargarDocumentos(fila.datos)
    if (!lista.length) throw new ErrorPeticion(422, 'Ese syllabus aún no tiene documentos de unidad (se crean en «Unidades»).')
    return {
      clave: dueno + '~' + id, curso: String((fila.datos || {}).curso || '').trim() || 'Curso',
      docs: lista.map((d) => ({ n: d.unidad, nombre: (d.doc && d.doc.unidad.nombre) || d.nombre || `Unidad ${d.unidad}`, url: d.url, error: d.error ? mensajeDocumento(d.error, d.unidad) : '', doc: d.doc }))
    }
  }
  const idUno = cuerpo.urls.map(idDeDocumento).find(Boolean)
  if (!idUno) throw new ErrorPeticion(400, 'Ningún enlace es de un Google Doc (docs.google.com/document/d/…).')
  const leidos = await Promise.all(cuerpo.urls.map((u) => (idDeDocumento(u) ? descargar(u) : { error: 'sin_url' })))
  const docs = leidos.map((r, k) => {
    const doc = r.error ? null : parsearDocumento(r.texto)
    const error = r.error ? mensajeDocumento(r.error, k + 1) : !doc.temas.length ? mensajeDocumento('vacio', k + 1) : ''
    return { n: k + 1, nombre: (doc && doc.unidad.nombre) || `Unidad ${k + 1}`, url: cuerpo.urls[k], error, doc: error ? null : doc }
  })
  const primero = docs.find((d) => d.doc)
  return { clave: 'ext~' + idUno, curso: cuerpo.curso || (primero && primero.doc.info.asignatura) || 'Curso', docs }
}

const temasDe = (doc) => doc.temas.map((t) => ({ n: t.n, nombre: t.nombre, subtemas: t.subtemas.map((s) => ({ n: s.n, nombre: s.nombre })) }))

export function crearRutasSustento({ generar = generarSustento, descargar = descargarDocumento } = {}) {
  const r = Router()
  r.use(exigirSesion, exigirPermiso('sustento.generar'))
  const envolver = (f) => async (req, res, next) => {
    try { await f(req, res) } catch (e) { if (e instanceof ErrorPeticion) res.status(e.estado).json({ error: e.message }); else next(e) }
  }
  const leerCuerpo = (req, extra = {}) => {
    const p = z.intersection(Curso, z.object(extra)).safeParse(req.body || {})
    if (!p.success) throw new ErrorPeticion(400, 'Datos no válidos')
    return p.data
  }

  r.get('/syllabus', envolver(async (req, res) => {
    const lec = lector(req.usuario)
    const [proyectos, extra] = await conUsuario(lec, async (c) => [(await c.query(Q.bibInformeProyectos)).rows, (await c.query(Q.matrizProyectosExtra)).rows])
    res.set('Cache-Control', 'no-store').json({ todos: lec.permisos.has('proyectos.ver_todos'), items: listarSyllabus(proyectos, extra) })
  }))

  r.get('/guardados', envolver(async (req, res) => {
    res.set('Cache-Control', 'no-store').json((await sinUsuario(Q.sustentoProyectos, [req.usuario.id])).rows)
  }))

  r.post('/abrir', envolver(async (req, res) => {
    const cuerpo = leerCuerpo(req)
    const { clave, curso, docs } = await resolver(req.usuario, cuerpo, { descargar })
    const guardados = new Map((await sinUsuario(Q.sustentoListar, [req.usuario.id, clave])).rows.map((x) => [x.unidad, x]))
    const enCurso = [...TRABAJOS.values()].find((t) => t.propietario === req.usuario.id && t.clave === clave && t.estado === 'en_curso')
    const nivel = docs.map((d) => d.doc && nivelDe(d.doc.info.nivel)).find(Boolean) || ''
    res.set('Cache-Control', 'no-store').json({
      clave, curso, nivel, niveles: NIVELES, trabajo: enCurso ? enCurso.id : null,
      unidades: docs.map((d) => {
        const g = guardados.get(d.n)
        return { n: d.n, nombre: d.nombre, url: d.url, error: d.error, temas: d.doc ? temasDe(d.doc) : [], sustento: g ? g.resultado : null, avisos: g ? g.avisos : [], actualizadoEn: g ? g.actualizadoEn : null }
      })
    })
  }))

  r.post('/generar', envolver(async (req, res) => {
    const cuerpo = leerCuerpo(req, { unidades: z.array(z.number().int().min(1).max(50)).min(1).max(20) })
    if (!config.anthropicApiKey || !config.openaiApiKey) { console.error('[sustento] falta ANTHROPIC_API_KEY u OPENAI_API_KEY'); throw new ErrorPeticion(503, 'El agente no está activo en este servidor: avise a la administración de la plataforma.') }
    const yo = req.usuario.id
    if ([...TRABAJOS.values()].some((t) => t.propietario === yo && t.estado === 'en_curso')) throw new ErrorPeticion(409, 'Ya tiene un sustento generándose; espere a que termine.')
    const { clave, curso, docs } = await resolver(req.usuario, cuerpo, { descargar })
    const elegidas = docs.filter((d) => cuerpo.unidades.includes(d.n))
    const malas = elegidas.filter((d) => !d.doc)
    if (!elegidas.length) throw new ErrorPeticion(422, 'Esas unidades no están en el curso.')
    if (malas.length) throw new ErrorPeticion(422, malas.map((d) => d.error).join(' · '))
    for (const [id, t] of TRABAJOS) if (t.estado !== 'en_curso' && Date.now() - t.creado > VIDA_MS) TRABAJOS.delete(id)
    const t = { id: crypto.randomUUID(), propietario: yo, clave, estado: 'en_curso', progreso: { paso: 'Iniciando', hecho: 0, total: 1 }, error: '', creado: Date.now() }
    TRABAJOS.set(t.id, t)
    const unidades = elegidas.map((d) => ({ n: d.n, nombre: d.nombre, presentacion: d.doc.unidad.presentacion, temas: temasDe(d.doc) }))
    const guardarUnidad = (u, avisos) => sinUsuario(Q.sustentoGuardar, [yo, clave, u.n, curso, JSON.stringify({ ...u, url: elegidas.find((d) => d.n === u.n).url }), JSON.stringify(avisos)])
    generar({ curso, unidades }, { progreso: (x) => { t.progreso = x }, alUnidad: guardarUnidad })
      .then(() => {
        t.estado = 'listo'
        const [dueno, id] = clave.split('~')
        if (UUID.test(dueno)) trazar(dueno, id, 'sustento_generado', yo, { datos: { unidades: elegidas.map((d) => d.n) } }) // «ext~…»: no es un curso de Praxia
      })
      .catch((e) => { t.error = 'El agente falló: ' + e.message + ' (las unidades ya terminadas quedaron guardadas)'; t.estado = 'error'; console.error('[sustento]', e) })
    res.status(202).json({ id: t.id })
  }))

  r.get('/trabajo/:id', (req, res) => {
    const t = TRABAJOS.get(String(req.params.id))
    if (!t || t.propietario !== req.usuario.id) return res.status(404).json({ error: 'No existe ese trabajo (pudo reiniciarse el servidor).' })
    res.json({ id: t.id, clave: t.clave, estado: t.estado, progreso: t.progreso, error: t.error })
  })

  r.post('/docx', envolver(async (req, res) => {
    const p = z.object({ clave: Clave, unidades: z.array(z.number().int()).optional() }).safeParse(req.body || {})
    if (!p.success) throw new ErrorPeticion(400, 'Datos no válidos')
    const filas = (await sinUsuario(Q.sustentoListar, [req.usuario.id, p.data.clave])).rows.filter((x) => !p.data.unidades || p.data.unidades.includes(x.unidad))
    if (!filas.length) throw new ErrorPeticion(404, 'No hay sustentos guardados de ese curso.')
    const curso = (await sinUsuario(Q.sustentoProyectos, [req.usuario.id])).rows.find((x) => x.proyecto === p.data.clave)?.curso || 'Curso'
    const buf = await armarDocx({ curso, unidades: filas.map((x) => x.resultado) })
    const nombre = 'sustento-epistemologico-' + (curso.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'curso') + '.docx'
    res.set({ 'content-type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'content-disposition': `attachment; filename="${nombre}"` }).send(buf)
  }))
  r.post('/html', envolver(async (req, res) => {
    const p = z.object({ clave: Clave, unidad: z.number().int().min(1).max(50), nivel: z.enum(NIVELES.map((n) => n.id)).optional() }).safeParse(req.body || {})
    if (!p.success) throw new ErrorPeticion(400, 'Datos no válidos')
    const fila = (await sinUsuario(Q.sustentoListar, [req.usuario.id, p.data.clave])).rows.find((x) => x.unidad === p.data.unidad)
    if (!fila) throw new ErrorPeticion(404, 'Esa unidad aún no tiene sustento guardado.')
    const curso = (await sinUsuario(Q.sustentoProyectos, [req.usuario.id])).rows.find((x) => x.proyecto === p.data.clave)?.curso || ''
    res.set({ 'content-type': 'text/html; charset=utf-8', 'content-disposition': `attachment; filename="sustento-unidad-${p.data.unidad}.html"`, 'cache-control': 'no-store' })
      .send(armarHtml({ curso, unidad: fila.resultado, avisos: fila.avisos, nivel: p.data.nivel }))
  }))
  return r
}

export const rutasSustento = crearRutasSustento()
