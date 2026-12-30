// «Presentación de tema para Moodle»: API bajo /api/presentaciones-moodle (montada en app.js con exigirCabecera). Sin base de datos:
// todo se arma desde el Google Doc «Temas» (compartido con enlace) cada vez; el texto se cachea 10 min en descargarDocumento.
//   POST /analizar     { url, fresco? }                              → { curso, avisos, niveles, temas: [tema completo del parser] }
//   POST /vista-previa { url, nivel, clave, cambios? }        → { html, estado, faltan, avisos } (los faltantes se ven como [FALTA: …])
//   POST /descargar    { url, nivel, clave, formato, cambios? } → U1_T1.html | U1_T1_Moodle.txt (solo temas completos)
//   POST /zip          { url, nivel, cambios? }               → .zip con HTML + TXT de cada tema completo; cambios = { 'U1-T2': {…} }
// Estructura nueva (generador-tema.js), dentro del curso: POST /curso/:id/{analizar,vista-previa,zip,drive}?propietario= (ver más abajo).
// «cambios» = textos corregidos en Praxia (p. ej. un párrafo cortado); no se guardan ni tocan el documento (ver aplicarCambios).
// Sesión + permiso presentaciones.crear (rol «Presentación de tema», Diseñador y administración; migración 047).
import { Router } from 'express'
import { z } from 'zod'
import { exigirPermiso, exigirSesion } from '../seguridad.js'
import { descargarDocumento } from '../matriz-aula/documento-unidad.js'
import { parsearTemas, aplicarCambios } from './parser.js'
import { NIVELES, nombreBase, armarHtml, armarMoodle, armarZip } from './generador.js'
import { NIVELES_TEMA, armarTema, avisosTema, armarHtmlTema, armarZipTemas } from './generador-tema.js'
import { pipelineCurso } from '../diseno.js'
import { formacionDeCurso, formacionDeSyllabus } from '../pipeline/preparacion.js'
import { conUsuario } from '../db.js'
import { guardarVariosEnDrive, limpiarNombre } from '../guia/drive.js'
import { Q } from '../consultas.js'
import { trazar } from '../trazabilidad/registro.js'

const Url = z.string().trim().min(1).max(600)
const Nivel = z.enum(NIVELES.map((n) => n.id))
const Clave = z.string().regex(/^U\d{1,2}-T\d{1,2}$/)
const T = z.string().max(3000)
const Cambio = z.object({
  titulo: T, intro: T, estrategias: T,
  tarjetas: z.array(z.object({ frente: T, resultado: z.string().max(200), texto: T }).partial()).max(2),
  info: z.array(z.object({ titulo: z.string().max(200), texto: T }).partial()).max(2),
  subtemas: z.array(z.string().max(600)).max(8)
}).partial()
const ERRORES = {
  url: [400, 'Pegue un enlace válido de Google Docs.'],
  sin_acceso: [422, 'No se pudo abrir el documento: compártalo como «Cualquier persona con el enlace».'],
  grande: [413, 'El documento es demasiado grande.'],
  red: [502, 'No se pudo leer el documento ahora. Vuelva a intentarlo.']
}

export const rutasPresentacionesMoodle = Router()
// ---------- estructura nueva, dentro del curso (pestaña «Presentación de tema»). No guarda nada en Praxia. ----------
// Van ANTES del permiso «presentaciones.crear»: aquí manda el acceso al curso (dueño, diseñador asignado o administración).
const IdCurso = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/)
const CambioTema = z.object({
  titulo: T, intro: T, estrategia: T, aplicacion: T,
  subtemas: z.array(z.object({ titulo: T, reverso: T }).partial()).max(3),
  pasos: z.array(T).max(3)
}).partial()
const NivelTema = z.enum(Object.keys(NIVELES_TEMA))
const accesoCurso = [exigirSesion, pipelineCurso('proyectos.ver_propios', false)]

// Comprueba que el curso exista (con los permisos del curso efectivo) y devuelve sus datos, o null si ya respondió.
async function datosCurso(req, res) {
  const id = IdCurso.safeParse(req.params.id)
  if (!id.success) { res.status(400).json({ error: 'Datos no válidos' }); return null }
  const fila = (await conUsuario(req.pipe.usuario, (c) => c.query(Q.pipeProyectoDatos, [req.pipe.propietarioId, id.data]))).rows[0]
  if (!fila) { res.status(404).json({ error: 'No se encontró el curso.' }); return null }
  return fila.datos || {}
}

// Nivel sugerido según lo que dice el curso, su syllabus o sus guiones; null si no se reconoce o si la pieza aún no tiene diseño para él (educación continua).
async function nivelSugerido(datos) {
  const deGuiones = Object.values(datos.guionesUnidad || {}).flatMap((u) => u?.archivos || []).map((a) => a?.info?.nivel).find(Boolean)
  const nivel = formacionDeCurso(datos) || (await formacionDeSyllabus(datos.syllabusUrl)) || formacionDeCurso({ info: { nivel: deGuiones } })
  return nivel && Object.hasOwn(NIVELES_TEMA, nivel) ? nivel : null
}

rutasPresentacionesMoodle.post('/curso/:id/analizar', accesoCurso, async (req, res, next) => {
  try {
    const datos = await datosCurso(req, res); if (!datos) return
    const l = await leer(req, res, { url: Url, fresco: z.boolean().optional() }); if (!l) return
    res.set('Cache-Control', 'no-store').json({
      curso: l.doc.curso || datos.curso || '', nivel: await nivelSugerido(datos), avisos: l.doc.avisos,
      temas: l.doc.temas.map((t) => armarTema(t))
    })
  } catch (e) { next(e) }
})

rutasPresentacionesMoodle.post('/curso/:id/vista-previa', accesoCurso, async (req, res, next) => {
  try {
    if (!await datosCurso(req, res)) return
    const l = await leer(req, res, { url: Url, nivel: NivelTema, clave: Clave, cambios: z.record(Clave, CambioTema).optional() }); if (!l) return
    const o = temaDe(l.doc, l.datos.clave, res); if (!o) return
    const t = armarTema(o, l.datos.cambios?.[o.clave])
    res.set('Cache-Control', 'no-store').json({ html: armarHtmlTema(t, l.datos.nivel, { vistaPrevia: true }), faltan: t.faltan, estado: t.estado, avisos: avisosTema(t) })
  } catch (e) { next(e) }
})

// Cuerpo común de «Descargar ZIP» y «Guardar en Drive»: los temas del documento con sus textos; null si ya respondió.
async function temasCurso(req, res) {
  const datos = await datosCurso(req, res); if (!datos) return null
  const l = await leer(req, res, { url: Url, nivel: NivelTema, cambios: z.record(Clave, CambioTema).optional() }); if (!l) return null
  const temas = l.doc.temas.map((t) => armarTema(t, l.datos.cambios?.[t.clave]))
  if (!temas.some((t) => t.estado === 'listo')) { res.status(409).json({ error: 'No hay temas completos para generar.' }); return null }
  return { temas, nivel: l.datos.nivel, curso: l.doc.curso || datos.curso || 'curso' }
}

rutasPresentacionesMoodle.post('/curso/:id/zip', accesoCurso, async (req, res, next) => {
  try {
    const o = await temasCurso(req, res); if (!o) return
    adjunto(res, `Presentaciones de tema - ${o.curso.slice(0, 80)}.zip`, 'application/zip', await armarZipTemas(o.temas, o.nivel))
    trazar(req.pipe.propietarioId, req.params.id, 'presentaciones_tema', req.usuario.id, { datos: { cuantas: o.temas.filter((t) => t.estado === 'listo').length } })
  } catch (e) { next(e) }
})

rutasPresentacionesMoodle.post('/curso/:id/drive', accesoCurso, async (req, res, next) => {
  try {
    const o = await temasCurso(req, res); if (!o) return
    const archivos = o.temas.filter((t) => t.estado === 'listo').map((t) => ({ nombre: `${t.clave} - ${limpiarNombre(t.titulo) || 'Tema'}.html`, html: armarHtmlTema(t, o.nivel) }))
    // nunca lanza: un fallo de Drive se informa en la respuesta
    const r = await guardarVariosEnDrive({ usuario: req.usuario, lector: req.pipe.usuario, dueno: req.pipe.propietarioId, id: req.params.id, subcarpeta: 'Presentación de tema', accion: 'presentacion_tema_drive', archivos, ip: req.ip })
    if (r.guardados) trazar(req.pipe.propietarioId, req.params.id, 'presentaciones_tema', req.usuario.id, { datos: { cuantas: r.guardados, drive: true } })
    res.set('Cache-Control', 'no-store').json(r)
  } catch (e) { next(e) }
})

rutasPresentacionesMoodle.use(exigirSesion, exigirPermiso('presentaciones.crear'))

// Valida el cuerpo, baja y lee el doc. Devuelve { datos, doc } o null si ya respondió con el error.
async function leer(req, res, forma) {
  const p = z.object(forma).safeParse(req.body || {})
  if (!p.success) { res.status(400).json({ error: 'Datos no válidos' }); return null }
  const r = await descargarDocumento(p.data.url, { fresco: p.data.fresco === true })
  if (r.error) { const [s, m] = ERRORES[r.error] || ERRORES.red; res.status(s).json({ error: m }); return null }
  const doc = parsearTemas(r.texto)
  if (!doc.temas.length) { res.status(422).json({ error: 'No se reconocieron temas en el documento (falta «01. Presentación»).' }); return null }
  return { datos: p.data, doc }
}

const temaDe = (doc, clave, res) => {
  const t = doc.temas.find((x) => x.clave === clave)
  if (!t) res.status(404).json({ error: 'Ese tema no está en el documento.' })
  return t
}

// Errores del generador (tema incompleto, validación del envoltorio) son del contenido, no del servidor.
const enviar = (res, next, fn) => { try { fn() } catch (e) { if (e instanceof Error && !res.headersSent) res.status(422).json({ error: e.message }); else next(e) } }

const adjunto = (res, nombre, tipo, cuerpo) => {
  const ascii = nombre.replace(/[^\x20-\x7E]/g, '_').replace(/["\\]/g, '_')
  res.set({ 'Content-Type': tipo, 'Content-Disposition': `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(nombre)}`, 'Cache-Control': 'no-store' }).send(cuerpo)
}

rutasPresentacionesMoodle.post('/analizar', async (req, res, next) => {
  try {
    const l = await leer(req, res, { url: Url, fresco: z.boolean().optional() }); if (!l) return
    const { curso, avisos, temas } = l.doc
    res.set('Cache-Control', 'no-store').json({
      curso, avisos, niveles: NIVELES,
      temas
    })
  } catch (e) { next(e) }
})

rutasPresentacionesMoodle.post('/vista-previa', async (req, res, next) => {
  try {
    const l = await leer(req, res, { url: Url, nivel: Nivel, clave: Clave, cambios: Cambio.optional() }); if (!l) return
    const o = temaDe(l.doc, l.datos.clave, res); if (!o) return
    const t = aplicarCambios(o, l.datos.cambios)
    enviar(res, next, () => res.set('Cache-Control', 'no-store').json({ html: armarHtml(t, l.datos.nivel, { vistaPrevia: true }), estado: t.estado, faltan: t.faltan, avisos: t.avisos }))
  } catch (e) { next(e) }
})

rutasPresentacionesMoodle.post('/descargar', async (req, res, next) => {
  try {
    const l = await leer(req, res, { url: Url, nivel: Nivel, clave: Clave, formato: z.enum(['html', 'txt']), cambios: Cambio.optional() }); if (!l) return
    const o = temaDe(l.doc, l.datos.clave, res); if (!o) return
    const t = aplicarCambios(o, l.datos.cambios)
    enviar(res, next, () => {
      const html = armarHtml(t, l.datos.nivel)
      if (l.datos.formato === 'html') adjunto(res, nombreBase(t) + '.html', 'text/html; charset=utf-8', html)
      else adjunto(res, nombreBase(t) + '_Moodle.txt', 'text/plain; charset=utf-8', armarMoodle(html))
    })
  } catch (e) { next(e) }
})

rutasPresentacionesMoodle.post('/zip', async (req, res, next) => {
  try {
    const l = await leer(req, res, { url: Url, nivel: Nivel, cambios: z.record(Clave, Cambio).optional() }); if (!l) return
    const cambios = l.datos.cambios || {}
    let zip
    try { zip = await armarZip(l.doc.temas.map((t) => aplicarCambios(t, cambios[t.clave])), l.datos.nivel) } catch (e) { return res.status(422).json({ error: e.message }) }
    adjunto(res, `Presentaciones - ${(l.doc.curso || 'curso').slice(0, 80)}.zip`, 'application/zip', zip)
  } catch (e) { next(e) }
})
