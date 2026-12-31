// «Matriz del aula»: API bajo /api/matriz-aula (montada en app.js con exigirCabecera). Solo lectura; el archivo no se guarda en disco ni en la base.
//   GET /syllabus → { todos, items: [{ clave, nombre, programa, responsable, guiones, unidades, version }] } (mismos filtros que el Excel de bibliografía)
//   GET /proyectos/:id/resumen   → { nombre, conteo: { unidades, temas, subtemas }, pendientes: [string], auditoria: { diferencias, detalle } }
//   GET /proyectos/:id/estructura → vista visual: { nombre, nivel, programa, asignatura, presentacionCurso, unidades, estadisticas } (mismo modelo de filas que el xlsx)
//   GET /proyectos/:id/descargar → .xlsx «Arquitectura del aula - <curso>.xlsx»
// Sesión + permiso proyectos.ver_propios. :id = id propio o la «clave» de la lista (propietarioId~proyectoId). El proyecto se lee con RLS:
// con proyectos.ver_todos / bibliografia.ver_todas se leen los ajenos (solo lectura); sin ellos, uno ajeno es 404.
import { Router } from 'express'
import { z } from 'zod'
import { conUsuario } from '../db.js'
import { Q } from '../consultas.js'
import { exigirPermiso, exigirSesion } from '../seguridad.js'
import { generarEstructura, generarMatriz } from './generador.js'

const Id = z.object({ id: z.string().regex(/^[A-Za-z0-9_~-]{1,140}$/) })
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

export const rutasMatrizAula = Router()
rutasMatrizAula.use(exigirSesion, exigirPermiso('proyectos.ver_propios'))

// Todos los syllabus de la plataforma (con nombre), de todos los usuarios si hay permiso. Nombres repetidos: «(versión n)».
// Quien tiene permiso de ver la bibliografía de todos se trata como quien ve todos los proyectos (misma regla que bibliografía; copiada para no tocar ese módulo).
const lector = (u) => (u.permisos.has('bibliografia.ver_todas') ? { id: u.id, permisos: new Set([...u.permisos, 'proyectos.ver_todos']) } : u)

export function listarSyllabus(proyectos, extra) {
  const ex = new Map(extra.map((e) => [e.propietario_id + '~' + e.id, e]))
  const vivos = proyectos.filter((p) => String(p.curso || '').trim())
    .map((p) => ({ p, e: ex.get(p.propietario_id + '~' + p.id) || {} }))
  const mejor = (a, b) => b.p.guiones - a.p.guiones || new Date(b.e.actualizado || 0) - new Date(a.e.actualizado || 0)
  const unicos = new Map()
  for (const x of vivos) {
    const k = x.p.propietario_id + '~' + x.p.id
    const a = unicos.get(k); if (!a || mejor(x, a) < 0) unicos.set(k, x)
  }
  const vistos = new Map()
  return [...unicos.values()].sort((a, b) => a.p.curso.trim().localeCompare(b.p.curso.trim(), 'es') || mejor(a, b)).map(({ p, e }) => {
    const nombre = p.curso.trim(), version = (vistos.get(nombre) || 0) + 1; vistos.set(nombre, version)
    return { clave: p.propietario_id + '~' + p.id, nombre: version > 1 ? `${nombre} (versión ${version})` : nombre, programa: p.programa || '', responsable: p.responsable || '', guiones: p.guiones, unidades: e.unidades || 0, version, carpeta: String(e.carpeta || '').trim() }
  })
}

rutasMatrizAula.get('/syllabus', async (req, res, next) => {
  try {
    const lec = lector(req.usuario)
    const [proyectos, extra] = await conUsuario(lec, async (c) => [(await c.query(Q.bibInformeProyectos)).rows, (await c.query(Q.matrizProyectosExtra)).rows])
    res.set('Cache-Control', 'no-store').json({ todos: lec.permisos.has('proyectos.ver_todos'), items: listarSyllabus(proyectos, extra) })
  } catch (e) { next(e) }
})

async function generar(req, res, next, armar = generarMatriz) {
  try {
    const p = Id.safeParse(req.params)
    if (!p.success) return res.status(400).json({ error: 'Identificador no válido' })
    const [dueno, id] = p.data.id.includes('~') ? p.data.id.split('~') : [req.usuario.id, p.data.id]
    if (!UUID.test(dueno) || !/^[A-Za-z0-9_-]{1,64}$/.test(id || '')) return res.status(400).json({ error: 'Identificador no válido' })
    const fila = await conUsuario(lector(req.usuario), async (c) => (await c.query(Q.pipeProyectoDatos, [dueno, id])).rows[0])
    if (!fila) return res.status(404).json({ error: 'No encontrado' })
    return { curso: String((fila.datos || {}).curso ?? ''), ...(await armar({ datos: fila.datos, correo: req.usuario.correo })) }
  } catch (e) { next(e) }
}

rutasMatrizAula.get('/proyectos/:id/resumen', async (req, res, next) => {
  const m = await generar(req, res, next)
  if (m && !res.headersSent) res.json({ nombre: m.curso, conteo: m.conteo, pendientes: m.pendientes, auditoria: m.auditoria })
})

rutasMatrizAula.get('/proyectos/:id/estructura', async (req, res, next) => {
  const m = await generar(req, res, next, async (a) => ({ vista: await generarEstructura(a) }))
  if (m && !res.headersSent) res.set('Cache-Control', 'no-store').json({ ...m.vista, nombre: m.curso })
})

rutasMatrizAula.get('/proyectos/:id/descargar', async (req, res, next) => {
  const m = await generar(req, res, next)
  if (!m || res.headersSent) return
  const ascii = m.nombre.replace(/[^\x20-\x7E]/g, '_')
  res.set({ 'Content-Type': MIME, 'Content-Disposition': `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(m.nombre).replace(/['()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase())}`, 'Cache-Control': 'no-store' }).send(m.archivo)
})
