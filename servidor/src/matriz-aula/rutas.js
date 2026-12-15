// «Matriz del aula»: API bajo /api/matriz-aula (montada en app.js con exigirCabecera). Solo lectura; el archivo no se guarda en disco ni en la base.
//   GET /proyectos/:id/resumen   → { nombre, conteo: { unidades, temas, subtemas }, pendientes: [string], auditoria: { diferencias, detalle } }
//   GET /proyectos/:id/estructura → vista visual: { nombre, nivel, programa, asignatura, presentacionCurso, unidades, estadisticas } (mismo modelo de filas que el xlsx)
//   GET /proyectos/:id/descargar → .xlsx «Arquitectura del aula - <curso>.xlsx»
// Sesión + permiso proyectos.ver_propios; el proyecto se lee con RLS (solo los del propio usuario): si no es suyo, 404.
import { Router } from 'express'
import { z } from 'zod'
import { conUsuario } from '../db.js'
import { Q } from '../consultas.js'
import { exigirPermiso, exigirSesion } from '../seguridad.js'
import { generarEstructura, generarMatriz } from './generador.js'

const Id = z.object({ id: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/) })
const MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

export const rutasMatrizAula = Router()
rutasMatrizAula.use(exigirSesion, exigirPermiso('proyectos.ver_propios'))

async function generar(req, res, next, armar = generarMatriz) {
  try {
    const p = Id.safeParse(req.params)
    if (!p.success) return res.status(400).json({ error: 'Identificador no válido' })
    const fila = await conUsuario(req.usuario, async (c) => (await c.query(Q.pipeProyectoDatos, [req.usuario.id, p.data.id])).rows[0])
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
