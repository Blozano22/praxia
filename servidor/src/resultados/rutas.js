// Resultados guardados: API bajo /api/resultados (montada en app.js con exigirCabecera). Cada persona ve y borra SOLO los suyos.
//   GET    /?tipo=rubrica|guia → [{ id, tipo, titulo, creadoEn, datos }] los 30 últimos (en la guía, «datos» sin el html)
//   GET    /:id                → el mismo objeto con «datos» completo
//   DELETE /:id
import { Router } from 'express'
import { z } from 'zod'
import { sinUsuario } from '../db.js'
import { Q } from '../consultas.js'
import { exigirSesion } from '../seguridad.js'

const Tipo = z.enum(['rubrica', 'guia'])
const Id = z.string().uuid()
const sinTabla = (e) => e && e.code === '42P01' // migración 058 pendiente
const noEsta = (res) => res.status(404).json({ error: 'No se encontró ese resultado.' })

export const rutasResultados = Router()
rutasResultados.use(exigirSesion, (req, res, next) => { res.set('Cache-Control', 'no-store'); next() })

rutasResultados.get('/', async (req, res, next) => {
  try {
    const tipo = Tipo.safeParse(req.query.tipo)
    if (!tipo.success) return res.status(400).json({ error: 'Datos no válidos' })
    res.json((await sinUsuario(Q.resultadosListar, [req.usuario.id, tipo.data])).rows)
  } catch (e) { if (sinTabla(e)) return res.json([]); next(e) }
})

rutasResultados.get('/:id', async (req, res, next) => {
  try {
    const f = Id.safeParse(req.params.id).success && (await sinUsuario(Q.resultadoLeer, [req.usuario.id, req.params.id])).rows[0]
    if (!f) return noEsta(res)
    res.json(f)
  } catch (e) { if (sinTabla(e)) return noEsta(res); next(e) }
})

rutasResultados.delete('/:id', async (req, res, next) => {
  try {
    const n = Id.safeParse(req.params.id).success && (await sinUsuario(Q.resultadoBorrar, [req.usuario.id, req.params.id])).rowCount
    if (!n) return noEsta(res)
    res.json({ ok: true })
  } catch (e) { if (sinTabla(e)) return noEsta(res); next(e) }
})
