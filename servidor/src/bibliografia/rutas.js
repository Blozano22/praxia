// API de la bibliografía. Se monta en /api/bibliografia. Todo exige sesión y el permiso de crear/editar syllabus;
// la lectura de lo ajeno la decide la política de filas de la base (proyectos.ver_todos).
import { Router } from 'express'
import rateLimit, { ipKeyGenerator } from 'express-rate-limit'
import { z } from 'zod'
import { conUsuario } from '../db.js'
import { Q } from '../consultas.js'
import { trazar } from '../trazabilidad/registro.js'
import { exigirAlguno, exigirPermiso, exigirSesion } from '../seguridad.js'
import { extraerEntradas, parseEntrada } from './entrada.js'
import express from 'express'
import { correrTrabajo, esHuerfana, leerArchivoSubido } from './orquestador.js'
import { armarInforme, libroExcel } from './informe.js'
import { aHtml, asignarLetras, citaEnTexto, listaDeReferencias, referencia } from './apa.js'

export const rutasBibliografia = Router()

// Permiso de solo lectura sobre la bibliografía de todas las personas (docentes incluidos): dentro de la consulta se trata como quien ve todo; escribir sigue siendo de quien la montó.
const PERM_BIB = 'bibliografia.ver_todas'
const lector = (u) => (u.permisos.has(PERM_BIB) ? { id: u.id, permisos: new Set([...u.permisos, 'proyectos.ver_todos']) } : u)
rutasBibliografia.use(exigirSesion)

const Id = z.string().uuid()
// Identificador del documento de Google dentro de su enlace.
export const idDoc = (url) => (/\/document\/d\/([A-Za-z0-9_-]+)/.exec(url) || [])[1] || null
// Marca (en estado_detalle) de una referencia que la persona decidió omitir porque no se puede descargar. Sin cambios de esquema.
export const MARCA_OMITIDA = 'Omitida a mano: no se pudo descargar'
const MAX_ENTRADAS = 300
// Cupo por persona (tras iniciar sesión); sin sesión, por dirección IP. Así varios gestores en la misma red no se gastan el cupo entre sí.
const porPersona = (req) => (req.usuario ? 'u:' + req.usuario.id : ipKeyGenerator(req.ip))
const limiteCrear = rateLimit({ windowMs: 60 * 1000, limit: 6, keyGenerator: porPersona, standardHeaders: true, legacyHeaders: false })
const limiteLeer = rateLimit({ windowMs: 60 * 1000, limit: 240, keyGenerator: porPersona, standardHeaders: true, legacyHeaders: false })

const validar = (esquema, origen) => (req, res, next) => {
  const r = esquema.safeParse(req[origen])
  if (!r.success) return res.status(400).json({ error: 'Datos no válidos' })
  req[origen + 'Ok'] = r.data
  next()
}
const conAutores = (fuentes, autores) => fuentes.map((f) => ({ ...f, autores: autores.filter((a) => a.fuente_id === f.id).map(({ apellido, nombres, institucional }) => ({ apellido, nombres, institucional })) }))

// El texto del syllabus llega de tres formas: texto pegado, lista de referencias o un Google Doc (se baja como texto plano
// desde docs.google.com por el ID; la dirección del usuario nunca se usa tal cual).
async function textoDeGoogleDoc(url) {
  const id = url.match(/\/document\/d\/([A-Za-z0-9_-]+)/)[1]
  const r = await fetch('https://docs.google.com/document/d/' + id + '/export?format=txt', { redirect: 'follow', signal: AbortSignal.timeout(20000) })
  if (!r.ok || !/text\/plain/i.test(r.headers.get('content-type') || '')) throw Object.assign(new Error('No se pudo leer el documento. Revise que permita la lectura a cualquier persona con el enlace.'), { estado: 422 })
  const t = await r.text()
  if (t.length > 2 * 1024 * 1024) throw Object.assign(new Error('El documento es demasiado grande'), { estado: 413 })
  return t
}

// Nombre del documento de Google (el título de la pestaña): sirve de nombre del syllabus. Solo se consulta docs.google.com por el ID.
const entidades = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&nbsp;': ' ' }
async function nombreDeGoogleDoc(url) {
  const id = url.match(/\/document\/d\/([A-Za-z0-9_-]+)/)[1]
  const r = await fetch('https://docs.google.com/document/d/' + id + '/edit', { redirect: 'follow', signal: AbortSignal.timeout(15000) })
  if (!r.ok) return ''
  const html = (await r.text()).slice(0, 200000)
  const m = /<title>([^<]{1,400})<\/title>/i.exec(html)
  if (!m) return ''
  return m[1].replace(/&(?:amp|lt|gt|quot|#39|nbsp);/g, (x) => entidades[x]).replace(/\s*[-–]\s*Documentos de Google\s*$/i, '').replace(/\s+/g, ' ').trim().slice(0, 250)
}
rutasBibliografia.get('/documento', limiteLeer, validar(z.object({ url: z.string().max(500).regex(/^https:\/\/docs\.google\.com\/document\/d\/[A-Za-z0-9_-]{10,100}(?:[/?#].*)?$/) }).strict(), 'query'), async (req, res, next) => {
  try { res.json({ nombre: await nombreDeGoogleDoc(req.queryOk.url) }) } catch (e) { if (e.name === 'TimeoutError') return res.json({ nombre: '' }); next(e) }
})

const Crear = z.object({
  proyectoId: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/).optional(),
  texto: z.string().max(500000).optional(),
  entradas: z.array(z.string().min(3).max(2000)).max(MAX_ENTRADAS).optional(),
  syllabusUrl: z.string().max(500).regex(/^https:\/\/docs\.google\.com\/document\/d\/[A-Za-z0-9_-]{10,100}(?:[/?#].*)?$/).optional()
}).strict().refine((d) => [d.texto, d.entradas, d.syllabusUrl].filter((x) => x !== undefined).length === 1, 'Envía solo una fuente: texto, entradas o syllabusUrl')

rutasBibliografia.post('/trabajos', exigirPermiso('proyectos.crear'), limiteCrear, validar(Crear, 'body'), async (req, res, next) => {
  try {
    const d = req.bodyOk
    let entradas
    if (d.entradas) entradas = d.entradas.map(parseEntrada)
    else entradas = extraerEntradas(d.texto !== undefined ? d.texto : await textoDeGoogleDoc(d.syllabusUrl))
    entradas = entradas.slice(0, MAX_ENTRADAS)
    if (!entradas.length) return res.status(422).json({ error: 'No encontré referencias en el texto. Revise que el syllabus tenga una sección de bibliografía.' })
    const uid = req.usuario.id
    const titulo = d.syllabusUrl ? await nombreDeGoogleDoc(d.syllabusUrl).catch(() => '') : ''   // si no se puede leer el nombre, la lectura se crea igual
    const id = await conUsuario(req.usuario, async (cx) => {
      const t = (await cx.query(Q.bibTrabajoCrear, [uid, d.proyectoId || null, entradas.length, d.syllabusUrl ? idDoc(d.syllabusUrl) : null, titulo || null])).rows[0].id
      for (const [i, e] of entradas.entries()) await cx.query(Q.bibFuenteInsertar, [t, uid, i + 1, e.entrada_cruda, e.url || null, e.doi || null, e.unidad || null, e.categoria || null])
      return t
    })
    // El trabajo corre en segundo plano: la persona consulta el avance con GET /trabajos/:id.
    correrTrabajo(req.usuario, id).catch((e) => console.error('[bibliografia]', e && e.message))
    if (d.proyectoId) trazar(uid, d.proyectoId, 'bibliografia_leida', uid, { datos: { cuantas: entradas.length } })
    res.status(202).json({ id, total: entradas.length })
  } catch (e) {
    if (e.estado) return res.status(e.estado).json({ error: e.message })
    if (e.name === 'TimeoutError') return res.status(504).json({ error: 'Google Docs tardó demasiado en responder' })
    next(e)
  }
})

// Todas las lecturas con su responsable y el syllabus al que quedaron vinculadas (solo quien puede ver el trabajo de todos).
rutasBibliografia.get('/resumen', exigirAlguno('proyectos.ver_todos', PERM_BIB), limiteLeer, async (req, res, next) => {
  try {
    const r = await conUsuario(lector(req.usuario), (cx) => cx.query(Q.bibResumenTodos))
    res.json(r.rows)
  } catch (e) { next(e) }
})

// Excel con las referencias de cada syllabus (resumen por syllabus + detalle). Se arma en el momento con lo que hay guardado: siempre refleja los syllabus montados hasta ahora.
rutasBibliografia.get('/informe', exigirAlguno('proyectos.ver_todos', PERM_BIB), limiteLeer, async (req, res, next) => {
  try {
    const { proyectos, lecturas, fuentes, coincidencias } = await conUsuario(lector(req.usuario), async (cx) => {
      const proyectos = (await cx.query(Q.bibInformeProyectos)).rows
      const lecturas = (await cx.query(Q.bibInformeLecturas)).rows
      const fuentes = lecturas.length ? (await cx.query(Q.bibInformeFuentes, [[...new Set(lecturas.map((t) => t.id))]])).rows : []
      const coincidencias = (await cx.query(Q.bibInformeCoincidencias)).rows
      return { proyectos, lecturas, fuentes, coincidencias }
    })
    res.set({ 'Content-Type': 'application/vnd.ms-excel; charset=utf-8', 'Content-Disposition': 'attachment; filename="bibliografia-por-syllabus-' + new Date().toISOString().slice(0, 10) + '.xls"', 'Cache-Control': 'no-store' })
    res.send(libroExcel(armarInforme(proyectos, lecturas, fuentes, { soloConGuiones: true, coincidencias, resaltar: ['Syllabus Fundamentos Administración.'] })))
  } catch (e) { next(e) }
})

// Lo mismo, pero en el contenido de los GUIONES (las citas y enlaces que escribió el flujo o que alguien puso a mano en el documento).
// Devuelve, por guion, los textos que contienen lo buscado y los enlaces que hay en ellos.
rutasBibliografia.get('/buscar-en-guiones', exigirAlguno('proyectos.ver_todos', PERM_BIB), limiteLeer, validar(z.object({ q: z.string().trim().min(2).max(200) }).strict(), 'query'), async (req, res, next) => {
  try {
    const q = req.queryOk.q
    const patron = '%' + q.replace(/[\\%_]/g, '\\$&') + '%'
    const filas = (await conUsuario(lector(req.usuario), (cx) => cx.query(Q.bibGuionesConTexto, [patron]))).rows
    const minus = q.toLowerCase()
    // Solo cuentan las CITAS: textos con el año de APA entre paréntesis, «(2004, 1 de septiembre).», «(2024a).» o «(s. f.).»; no el resto del guion.
    const RE_CITA = /\((?:\d{4}[a-z]?|s\.\s?f\.)(?:,[^)]{1,30})?\)\./
    const textos = (v, salida) => {
      if (typeof v === 'string') { if (RE_CITA.test(v) && v.toLowerCase().includes(minus)) salida.push(v) } else if (Array.isArray(v)) v.forEach((x) => textos(x, salida))
      else if (v && typeof v === 'object') Object.values(v).forEach((x) => textos(x, salida))
      return salida
    }
    // Para comparar enlaces: sin protocolo, sin «www.», sin # ni barra final, en minúsculas.
    const norm = (u) => String(u || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\d*\./, '').replace(/#.*$/, '').replace(/\/+$/, '')
    const salida = []
    for (const f of filas) {
      const enBib = new Set((f.fuentes || []).flatMap((x) => [norm(x.url), norm(x.url_final), x.doi ? norm('doi.org/' + x.doi) : '']).filter(Boolean))
      for (const [unidad, g] of Object.entries(f.guiones || {})) {
        for (const a of (g && g.archivos) || []) {
          const encontrados = textos(a.guion, [])
          if (!encontrados.length) continue
          const fragmentos = encontrados.slice(0, 20).map((t) => {
            const limpio = t.replace(/\s+/g, ' ').trim()
            const urls = [...new Set(limpio.match(/https?:\/\/[^\s"'<>)\]]+/g) || [])].map((u) => u.replace(/[.,;]+$/, ''))
            // En la bibliografía del syllabus: 'si' (algún enlace de la cita está en ella), 'no' (no está), 'sin_enlace' (la cita no trae URL) o 'sin_lectura' (el curso no tiene bibliografía leída).
            const bibliografia = !f.tiene_bibliografia ? 'sin_lectura' : !urls.length ? 'sin_enlace' : urls.some((u) => enBib.has(norm(u))) ? 'si' : 'no'
            return { texto: limpio.slice(0, 800), urls, bibliografia }
          })
          salida.push({ proyecto_id: f.id, curso: f.curso, programa: f.programa, responsable: f.responsable, unidad, guion: a.nombre || '', tema: a.tema ?? null, url_guion: a.url || '', fragmentos })
        }
      }
    }
    res.json(salida.slice(0, 300))
  } catch (e) { next(e) }
})

rutasBibliografia.get('/trabajos', limiteLeer, validar(z.object({ proyectoId: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/).optional() }).strict(), 'query'), async (req, res, next) => {
  try {
    const r = await conUsuario(req.usuario, (cx) => cx.query(Q.bibTrabajosListar, [req.usuario.id, req.queryOk.proyectoId || null]))
    res.json(r.rows)
  } catch (e) { next(e) }
})

// Estado y fuentes del trabajo, con autores y documentos de cada una.
// Retoma la lectura más reciente de un syllabus por su enlace (desde cualquier pestaña o equipo): { id, estado, creado } o 404.
const QueryPorSyllabus = z.object({ url: z.string().max(500).regex(/^https:\/\/docs\.google\.com\/document\/d\/[A-Za-z0-9_-]{10,100}(?:[/?#].*)?$/) }).strict()
rutasBibliografia.get('/trabajos/por-syllabus', limiteLeer, validar(QueryPorSyllabus, 'query'), async (req, res, next) => {
  try {
    const f = await conUsuario(req.usuario, async (cx) => (await cx.query(Q.bibTrabajoPorDoc, [req.usuario.id, idDoc(req.queryOk.url)])).rows[0])
    // Una lectura que quedó a medias porque el servidor se reinició no se retoma: se lee de nuevo.
    if (!f || esHuerfana(f)) return res.status(404).json({ error: 'No encontrado' })
    res.json(f)
  } catch (e) { next(e) }
})

rutasBibliografia.get('/trabajos/:id', limiteLeer, validar(z.object({ id: Id }), 'params'), async (req, res, next) => {
  try {
    const { id } = req.paramsOk
    const salida = await conUsuario(lector(req.usuario), async (cx) => {
      const t = (await cx.query(Q.bibTrabajoObtener, [id])).rows[0]
      if (!t) return null
      const fuentes = (await cx.query(Q.bibFuentesDelTrabajo, [id])).rows
      const autores = (await cx.query(Q.bibAutoresDelTrabajo, [id])).rows
      const lista = conAutores(fuentes, autores)
      for (const f of lista) f.documentos = (await cx.query(Q.bibDocumentosDeFuente, [f.id])).rows
      return { ...t, fuentes: lista }
    })
    if (!salida) return res.status(404).json({ error: 'No encontrado' })
    if (esHuerfana(salida)) { salida.estado = 'error'; salida.detalle = 'La lectura se interrumpió porque el servidor se reinició' }
    res.json(salida)
  } catch (e) { next(e) }
})

// Borra una lectura completa (sus fuentes, documentos y páginas). La suya, o cualquiera si tiene proyectos.ver_todos.
rutasBibliografia.delete('/trabajos/:id', exigirPermiso('proyectos.crear'), limiteLeer, validar(z.object({ id: Id }), 'params'), async (req, res, next) => {
  try {
    const r = await conUsuario(req.usuario, (cx) => cx.query(Q.bibTrabajoBorrar, [req.paramsOk.id]))
    if (!r.rowCount) return res.status(404).json({ error: 'No encontrado' })
    res.json({ ok: true })
  } catch (e) { next(e) }
})

// La bibliografía lista para pegar: ordenada alfabéticamente, con la cita en el texto de cada fuente.
rutasBibliografia.get('/trabajos/:id/referencias', limiteLeer, validar(z.object({ id: Id }), 'params'), async (req, res, next) => {
  try {
    const { id } = req.paramsOk
    const fuentes = await conUsuario(lector(req.usuario), async (cx) => conAutores((await cx.query(Q.bibFuentesDelTrabajo, [id])).rows, (await cx.query(Q.bibAutoresDelTrabajo, [id])).rows))
    if (!fuentes.length) return res.status(404).json({ error: 'No encontrado' })
    const lista = listaDeReferencias(fuentes)
    res.json({ norma: 'APA 7.ª edición', total: lista.length, referencias: lista.map((x) => ({ ...x, html: aHtml(x.referencia) })), texto: lista.map((x) => x.referencia.replace(/\*/g, '')).join('\n\n') })
  } catch (e) { next(e) }
})

// Búsqueda de texto completo en todo lo leído; cada resultado trae la cita con el número de página.
rutasBibliografia.get('/trabajos/:id/buscar', limiteLeer, validar(z.object({ id: Id }), 'params'), validar(z.object({ q: z.string().min(2).max(200) }).strict(), 'query'), async (req, res, next) => {
  try {
    const r = await conUsuario(lector(req.usuario), (cx) => cx.query(Q.bibBuscar, [req.paramsOk.id, req.queryOk.q]))
    res.json(r.rows.map((x) => ({ fuenteId: x.fuente_id, documentoId: x.documento_id, formato: x.formato, pagina: x.numero, fragmento: x.fragmento, relevancia: x.relevancia, cita: x.cita_apa ? x.cita_apa.replace(/\)$/, ', ' + (x.formato === 'pdf' ? 'p. ' : 'bloque ') + x.numero + ')') : null, referencia: x.referencia_apa })))
  } catch (e) { next(e) }
})

// Texto completo de un documento, por rango de páginas.
rutasBibliografia.get('/documentos/:id/paginas', limiteLeer, validar(z.object({ id: Id }), 'params'),
  validar(z.object({ desde: z.coerce.number().int().min(1).default(1), hasta: z.coerce.number().int().min(1).default(20) }).strict(), 'query'), async (req, res, next) => {
    try {
      const { desde, hasta } = req.queryOk
      const r = await conUsuario(lector(req.usuario), (cx) => cx.query(Q.bibPaginasDeDocumento, [req.paramsOk.id, desde, Math.min(hasta, desde + 99)]))
      res.json(r.rows)
    } catch (e) { next(e) }
  })

// Paquete para el flujo de n8n: toda la bibliografía ya leída (metadatos, cita APA 7 y texto por página). Solo con la
// bibliografía completa (todas las fuentes leídas). Cada fuente lleva un ID estable: U1-B1 = unidad 1, básica, la primera.
rutasBibliografia.get('/trabajos/:id/paquete', limiteLeer, validar(z.object({ id: Id }), 'params'),
  validar(z.object({ maxPaginas: z.coerce.number().int().min(1).max(400).default(150), maxCaracteres: z.coerce.number().int().min(200).max(6000).default(2500), unidad: z.coerce.number().int().min(0).max(99).optional() }).strict(), 'query'), async (req, res, next) => {
    try {
      const r = await armarPaquete(req.usuario, req.paramsOk.id, req.queryOk)
      res.status(r.codigo).json(r.cuerpo)
    } catch (e) { next(e) }
  })

// Arma el paquete de una lectura de bibliografía para el flujo de n8n. Devuelve { codigo, cuerpo } (200, 404 o 409).
// Lo usan la ruta de arriba y el servidor al lanzar la generación de guiones.
export async function armarPaquete(usuario, id, { maxPaginas = 150, maxCaracteres = 2500, unidad } = {}) {
  {
    {
      const r = await conUsuario(usuario, async (cx) => {
        const t = (await cx.query(Q.bibTrabajoObtener, [id])).rows[0]
        if (!t) return null
        const fuentes = conAutores((await cx.query(Q.bibFuentesDelTrabajo, [id])).rows, (await cx.query(Q.bibAutoresDelTrabajo, [id])).rows)
        const salida = []
        const contador = {}
        for (const f of fuentes) {
          const cat = f.categoria === 'complementaria' ? 'C' : 'B'
          const clave = (f.unidad || 0) + '-' + cat
          contador[clave] = (contador[clave] || 0) + 1
          const paginas = f.estado === 'resuelta' ? (await cx.query(Q.bibPaginasDeFuente, [f.id, maxPaginas, maxCaracteres])).rows : []
          salida.push({ id: 'U' + (f.unidad || 0) + '-' + cat + contador[clave], fuenteId: f.id, unidad: f.unidad, categoria: f.categoria || 'basica', orden: f.orden,
            entrada_syllabus: f.entrada_cruda, referencia_apa: f.referencia_apa, cita_apa: f.cita_apa, titulo: f.titulo, autores: f.autores, anio: f.anio, tipo: f.tipo,
            doi: f.doi, url: f.url_final || f.url, estado: f.estado, manual: f.estado_detalle === MARCA_OMITIDA, paginas })
        }
        return { trabajo: t, fuentes: salida }
      })
      if (!r) return { codigo: 404, cuerpo: { error: 'No encontrado' } }
      // Se omite (no bloquea ni viaja a n8n) toda referencia sin leer que la persona marcó como imposible de descargar
      // (sitios de pago o con inicio de sesión) o que no trae enlace ni DOI y por tanto no se puede conseguir.
      const omitida = (f) => f.estado !== 'resuelta' && (f.manual || (!f.url && !f.doi))
      const omitidas = r.fuentes.filter(omitida).map((f) => ({ id: f.id, unidad: f.unidad, categoria: f.categoria, referencia: f.referencia_apa || f.entrada_syllabus }))
      // Con ?unidad=N solo viajan las fuentes de esa unidad (y las que no declaran unidad): los guiones se escriben por unidad.
      const fuentes = r.fuentes.filter((f) => !omitida(f) && (unidad === undefined || !f.unidad || f.unidad === unidad))
      const faltan = fuentes.filter((f) => f.estado !== 'resuelta').length
      if (r.trabajo.estado !== 'listo' || faltan) return { codigo: 409, cuerpo: { error: 'La bibliografía aún no está completa: faltan ' + faltan + ' fuente(s) por leer.' } }
      return { codigo: 200, cuerpo: { norma: 'APA 7.ª edición', total: fuentes.length, omitidas, fuentes } }
    }
  }
}

// Omite (o vuelve a incluir) a mano una referencia que no se puede descargar. Solo las que siguen sin leer.
rutasBibliografia.put('/fuentes/:id/omitir', exigirPermiso('proyectos.crear'), limiteLeer, validar(z.object({ id: Id }), 'params'),
  validar(z.object({ omitir: z.boolean() }).strict(), 'body'), async (req, res, next) => {
    try {
      const { id } = req.paramsOk
      const { omitir } = req.bodyOk
      const mia = await conUsuario(req.usuario, (cx) => cx.query(Q.bibFuenteMia, [id, req.usuario.id]))
      const f = mia.rows[0]
      if (!f) return res.status(404).json({ error: 'No encontrado' })
      if (f.estado === 'resuelta') return res.status(409).json({ error: 'Esa referencia ya está leída: no hace falta omitirla.' })
      await conUsuario(req.usuario, (cx) => cx.query(Q.bibFuenteEstado, [id, req.usuario.id, 'sin_acceso', omitir ? MARCA_OMITIDA : 'Pendiente de cargar a mano']))
      res.json({ ok: true, omitida: omitir })
    } catch (e) { next(e) }
  })

// Sube el documento de una fuente (PDF, Word o página guardada). El cuerpo es el archivo; el nombre va en el encabezado x-nombre.
const limiteSubir = rateLimit({ windowMs: 60 * 1000, limit: 20, keyGenerator: porPersona, standardHeaders: true, legacyHeaders: false })
const cuerpoArchivo = express.raw({ type: () => true, limit: '40mb' })
rutasBibliografia.post('/fuentes/:id/archivo', exigirPermiso('proyectos.crear'), limiteSubir, validar(z.object({ id: Id }), 'params'), cuerpoArchivo, async (req, res, next) => {
  try {
    if (!Buffer.isBuffer(req.body) || !req.body.length) return res.status(400).json({ error: 'Suba un archivo' })
    const mia = await conUsuario(req.usuario, (cx) => cx.query(Q.bibFuenteMia, [req.paramsOk.id, req.usuario.id]))
    if (!mia.rows[0]) return res.status(404).json({ error: 'No encontrado' })
    let nombre = 'documento'
    try { nombre = decodeURIComponent(String(req.headers['x-nombre'] || 'documento')).slice(0, 200) } catch { /* nombre sin codificar */ }
    res.json(await leerArchivoSubido(req.usuario, req.paramsOk.id, req.body, nombre))
  } catch (e) {
    if (e.estado) return res.status(e.estado).json({ error: e.message })
    next(e)
  }
})

// Cita en el texto (y referencia) de una fuente, opcionalmente con página: /fuentes/:id/cita?pagina=12
rutasBibliografia.get('/fuentes/:id/cita', limiteLeer, validar(z.object({ id: Id }), 'params'), validar(z.object({ pagina: z.string().regex(/^\d{1,5}(?:[-–]\d{1,5})?$/).optional() }).strict(), 'query'), async (req, res, next) => {
  try {
    const f = await conUsuario(lector(req.usuario), async (cx) => {
      const fuente = (await cx.query(Q.bibFuenteObtener, [req.paramsOk.id])).rows[0]
      if (!fuente) return null
      const todas = conAutores((await cx.query(Q.bibFuentesDelTrabajo, [fuente.trabajo_id])).rows, (await cx.query(Q.bibAutoresDelTrabajo, [fuente.trabajo_id])).rows)
      asignarLetras(todas)
      return todas.find((x) => x.id === fuente.id)
    })
    if (!f) return res.status(404).json({ error: 'No encontrado' })
    res.json({ cita: citaEnTexto(f, req.queryOk.pagina), referencia: referencia(f) })
  } catch (e) { next(e) }
})
