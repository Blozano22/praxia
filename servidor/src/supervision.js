// Supervisión: el rol «supervisor» ve TODOS los cursos (con su docente y su diseñador) solo para consultar. Nada de esto escribe.
// La lectura de filas ajenas usa la política de «ver_todos» únicamente dentro de estas consultas; el rol no recibe proyectos.ver_todos.
import { Router } from 'express'
import { z } from 'zod'
import { conUsuario, sinUsuario } from './db.js'
import { Q } from './consultas.js'
import { exigirPermiso, exigirSesion } from './seguridad.js'

const comoLector = (usuario) => ({ id: usuario.id, permisos: new Set([...usuario.permisos, 'proyectos.ver_todos']) })
const leer = (usuario, consulta, valores = []) => conUsuario(comoLector(usuario), async (c) => (await c.query(consulta, valores)).rows)

export const listarCursos = (usuario) => leer(usuario, Q.supervisionCursos)
export async function cursoSupervisado(usuario, propietarioId, proyectoId) {
  return (await leer(usuario, Q.supervisionCurso, [propietarioId, String(proyectoId)]))[0] || null
}

export const rutasSupervision = Router()
const Params = z.object({ propietario: z.string().uuid(), id: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/) })

rutasSupervision.get('/cursos', exigirSesion, exigirPermiso('supervision.ver'), async (req, res, next) => {
  try { res.set('Cache-Control', 'no-store').json(await listarCursos(req.usuario)) } catch (e) { next(e) }
})

rutasSupervision.get('/cursos/:propietario/:id', exigirSesion, exigirPermiso('supervision.ver'), async (req, res, next) => {
  try {
    const p = Params.safeParse(req.params)
    if (!p.success) return res.status(400).json({ error: 'Datos no válidos' })
    const fila = await cursoSupervisado(req.usuario, p.data.propietario.toLowerCase(), p.data.id)
    if (!fila) return res.status(404).json({ error: 'No encontrado' })
    res.set('Cache-Control', 'no-store').json(fila)
  } catch (e) { next(e) }
})
