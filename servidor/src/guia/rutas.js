// «Guía de la asignatura»: API bajo /api/guia (montada en app.js con exigirCabecera). Permiso guia.generar (migración 051).
//   GET  /syllabus                      → { todos, items } syllabus elegibles (misma lista que «Matriz del aula» y «Sustento»)
//   POST /generar { proyecto } | { syllabus, urls } → { curso, datos, avisos, niveles, html, drive } (niveles: paletas para recolorear en el cliente)
//     drive = { estado, url?, detalle? }: copia en la carpeta de Drive del curso (ver drive.js); el archivo lleva los colores originales
// Del curso de Praxia se toman el syllabus (datos.syllabusUrl) y los documentos de unidad (datos.syllabus.documentos);
// fuera de Praxia se pegan el enlace del syllabus y los de las unidades. OpenAI lee todo en un solo pedido (≈1 min).
import { Router } from 'express'
import { z } from 'zod'
import { config } from '../config.js'
import { conUsuario } from '../db.js'
import { Q } from '../consultas.js'
import { exigirPermiso, exigirSesion } from '../seguridad.js'
import { descargarDocumento, idDeDocumento, mensajeDocumento } from '../matriz-aula/documento-unidad.js'
import { listarSyllabus } from '../matriz-aula/rutas.js'
import { generarGuia, seccionEvaluaciones } from './agente.js'
import { armarGuia } from './html.js'
import { nivelDe } from '../sustento/html.js'
import { PALETAS, cssPaleta } from './paletas.js'
import { guardarResultado } from '../resultados/guardar.js'
import { guardarEnDrive } from './drive.js'
import { trazar } from '../trazabilidad/registro.js'

const Clave = z.string().regex(/^[A-Za-z0-9_~-]{1,140}$/)
const Url = z.string().trim().min(1).max(600)
const Cuerpo = z.union([z.object({ proyecto: Clave }), z.object({ syllabus: Url, urls: z.array(Url).min(1).max(10) })])
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const lector = (u) => (u.permisos.has('bibliografia.ver_todas') ? { id: u.id, permisos: new Set([...u.permisos, 'proyectos.ver_todos']) } : u)
const EN_CURSO = new Set() // usuarios con una guía generándose (una a la vez por persona: cada una gasta API)

class ErrorPeticion extends Error { constructor(estado, msg) { super(msg); this.estado = estado } }

// → { curso, syllabusUrl, urls: [url por unidad, en orden], dueno?, id? } (dueno e id solo si es un curso de Praxia)
async function fuentes(usuario, cuerpo) {
  if (!cuerpo.proyecto) return { curso: '', syllabusUrl: cuerpo.syllabus, urls: cuerpo.urls }
  const [dueno, id] = cuerpo.proyecto.includes('~') ? cuerpo.proyecto.split('~') : [usuario.id, cuerpo.proyecto]
  if (!UUID.test(dueno) || !/^[A-Za-z0-9_-]{1,64}$/.test(id || '')) throw new ErrorPeticion(400, 'Identificador no válido')
  const fila = await conUsuario(lector(usuario), async (c) => (await c.query(Q.pipeProyectoDatos, [dueno, id])).rows[0])
  if (!fila) throw new ErrorPeticion(404, 'No se encontró ese syllabus.')
  const datos = fila.datos || {}
  const docs = (((datos.syllabus || {}).documentos) || []).filter((d) => d && Number.isFinite(Number(d.unidad))).sort((a, b) => a.unidad - b.unidad)
  if (!docs.length) throw new ErrorPeticion(422, 'Ese syllabus aún no tiene documentos de unidad (se crean en «Unidades»).')
  return { curso: String(datos.curso || '').trim(), syllabusUrl: String(datos.syllabusUrl || ''), urls: docs.map((d) => String(d.url ?? d.enlace ?? '')), dueno, id }
}

export function crearRutasGuia({ generar = generarGuia, descargar = descargarDocumento, guardar = guardarResultado, aDrive = guardarEnDrive } = {}) {
  const r = Router()
  r.use(exigirSesion, exigirPermiso('guia.generar'))

  r.get('/syllabus', async (req, res, next) => {
    try {
      const lec = lector(req.usuario)
      const [proyectos, extra] = await conUsuario(lec, async (c) => [(await c.query(Q.bibInformeProyectos)).rows, (await c.query(Q.matrizProyectosExtra)).rows])
      res.set('Cache-Control', 'no-store').json({ todos: lec.permisos.has('proyectos.ver_todos'), items: listarSyllabus(proyectos, extra) })
    } catch (e) { next(e) }
  })

  r.post('/generar', async (req, res, next) => {
    const yo = req.usuario.id
    let mio = false // solo quien marcó EN_CURSO lo libera (un 409 no debe soltar el pedido que sigue en marcha)
    try {
      const p = Cuerpo.safeParse(req.body || {})
      if (!p.success) throw new ErrorPeticion(400, 'Datos no válidos')
      if (!config.openaiApiKey) { console.error('[guia] falta OPENAI_API_KEY'); throw new ErrorPeticion(503, 'El agente no está activo en este servidor: avise a la administración de la plataforma.') }
      if (EN_CURSO.has(yo)) throw new ErrorPeticion(409, 'Ya tiene una guía generándose; espere a que termine.')
      EN_CURSO.add(yo); mio = true
      const { curso, syllabusUrl, urls, dueno, id } = await fuentes(req.usuario, p.data)
      if (!idDeDocumento(syllabusUrl)) throw new ErrorPeticion(422, 'El syllabus no tiene un enlace de Google Docs (docs.google.com/document/d/…).')
      const [s, ...us] = await Promise.all([syllabusUrl, ...urls].map((u) => descargar(u)))
      if (s.error) throw new ErrorPeticion(422, s.error === 'sin_acceso' ? 'El syllabus no se puede leer: compártalo como «Cualquier persona con el enlace».' : 'El syllabus no se pudo leer ahora (reintente).')
      const avisos = []
      const evaluaciones = us.map((x, k) => {
        if (x.error) { avisos.push(mensajeDocumento(x.error, k + 1)); return { n: k + 1, texto: '' } }
        const texto = seccionEvaluaciones(x.texto)
        if (!texto) avisos.push(`Documento de la unidad ${k + 1}: no tiene la tabla «EVALUACIONES»`)
        return { n: k + 1, texto }
      })
      const g = await generar({ curso, syllabus: s.texto, evaluaciones })
      const guia = { curso: g.datos.asignatura || curso, datos: g.datos, avisos: [...avisos, ...g.avisos], nivel: nivelDe(g.datos.nivel) || 'tecnologico', niveles: PALETAS.map((p) => ({ id: p.id, nombre: p.nombre, css: cssPaleta(p.id) })), html: armarGuia(g.datos) }
      await guardar(yo, 'guia', guia.curso || 'Guía de la asignatura', guia) // aunque la persona ya haya cerrado la página, queda guardada
      // nunca lanza: un fallo de Drive no hace fallar la generación
      const drive = await aDrive({ usuario: req.usuario, lector: lector(req.usuario), dueno, id, curso: curso || guia.curso, html: guia.html, ip: req.ip })
      if (id) trazar(dueno, id, 'guia_generada', yo, { datos: drive && drive.estado === 'guardado' ? { drive: true } : {} })
      res.set('Cache-Control', 'no-store').json({ ...guia, drive })
    } catch (e) {
      if (e instanceof ErrorPeticion) res.status(e.estado).json({ error: e.message })
      else if (/^OpenAI/.test(e.message)) res.status(502).json({ error: e.message })
      else next(e)
    } finally { if (mio) EN_CURSO.delete(yo) }
  })
  return r
}

export const rutasGuia = crearRutasGuia()
