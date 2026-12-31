// «Reporte de cursos»: API bajo /api/reporte-cursos (montada en app.js con exigirCabecera). Permiso reportes.cursos (migración 081). Solo lectura.
//   GET /cursos      → { items: [{ clave, nombre, programa, responsable, carpeta, … }] } TODOS los cursos de Praxia
//   GET /cursos/:id  → { curso, programa, nivel, unidades, temas, subtemas, recursos, actividades, entregables, evaluaciones } (mismas cifras que «Matriz del aula»)
//   POST /excel      → .xlsx con las filas que muestra la pantalla
// Quien tiene el permiso lee los cursos de todas las personas aquí, y solo aquí: el resto de Praxia sigue con sus permisos de siempre.
import { Router } from 'express'
import { z } from 'zod'
import { conUsuario } from '../db.js'
import { Q } from '../consultas.js'
import { exigirPermiso, exigirSesion } from '../seguridad.js'
import { generarEstructura } from './generador.js'
import { listarSyllabus } from './rutas.js'
import { armarReporte, COLUMNAS } from './reporte.js'

const MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
const Id = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}~[A-Za-z0-9_-]{1,64}$/i)
const lector = (u) => ({ id: u.id, permisos: new Set([...u.permisos, 'proyectos.ver_todos']) })

export const rutasReporteCursos = Router()
rutasReporteCursos.use(exigirSesion, exigirPermiso('reportes.cursos'))

rutasReporteCursos.get('/cursos', async (req, res, next) => {
  try {
    const [proyectos, extra] = await conUsuario(lector(req.usuario), async (c) => [(await c.query(Q.bibInformeProyectos)).rows, (await c.query(Q.matrizProyectosExtra)).rows])
    res.set('Cache-Control', 'no-store').json({ items: listarSyllabus(proyectos, extra) })
  } catch (e) { next(e) }
})

rutasReporteCursos.get('/cursos/:id', async (req, res, next) => {
  try {
    const p = Id.safeParse(req.params.id)
    if (!p.success) return res.status(400).json({ error: 'Identificador no válido' })
    const [dueno, id] = p.data.split('~')
    const fila = await conUsuario(lector(req.usuario), async (c) => (await c.query(Q.pipeProyectoDatos, [dueno, id])).rows[0])
    if (!fila) return res.status(404).json({ error: 'No encontrado' })
    const e = await generarEstructura({ datos: fila.datos })
    res.set('Cache-Control', 'no-store').json({ curso: String(e.asignatura || ''), programa: String(e.programa || ''), nivel: String(e.nivel || ''), ...e.estadisticas.totales })
  } catch (e) { next(e) }
})

const Celda = z.union([z.string().max(1000), z.number().finite()])
const Reporte = z.object({ filas: z.array(z.object(Object.fromEntries(COLUMNAS.map(([c]) => [c, Celda.optional()])))).min(1).max(5000) })
rutasReporteCursos.post('/excel', async (req, res, next) => {
  try {
    const p = Reporte.safeParse(req.body || {})
    if (!p.success) return res.status(400).json({ error: 'Datos del reporte no válidos' })
    res.set({ 'Content-Type': MIME, 'Content-Disposition': 'attachment; filename="Reporte de cursos.xlsx"', 'Cache-Control': 'no-store' }).send(await armarReporte(p.data.filas))
  } catch (e) { next(e) }
})
