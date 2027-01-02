// «Cambio de URLs»: API bajo /api/cambio-urls (montada en app.js con exigirCabecera). Permiso urls.cambiar (migración 082, solo administración).
//   GET  /syllabus               → { items, n8n }  todos los syllabus de Praxia; n8n = ya hay dirección para aplicar
//   GET  /syllabus/:clave/urls   → { guiones: [{ documentoId, url, nombre, error? }], urls: [{ clave, url, apariciones }] }
//   POST /comparativa            → lee la matriz url_vieja → url_nueva (archivo subido o enlace de una hoja de Google) y marca cada fila. No cambia nada.
//   POST /comparar               → el documento que abre hoy un enlace (PDF tal cual; lo demás, explicado) y si es el mismo archivo que el nuevo.
//                                  Con ver: false responde solo eso último, sin mandar el PDF.
//   POST /aplicar                → UN documento de un syllabus. Praxia vuelve a leerlo y decide qué cambiar; n8n lo cambia; Praxia lo relee y verifica.
//   GET  /historial, POST /deshacer, POST /excel
// Praxia no tiene credenciales de Google: la escritura la hace el flujo n8n/reemplazar-urls.json. No se toca bib_fuentes ni se borra ningún dato.
import { randomUUID } from 'node:crypto'
import { Router } from 'express'
import { z } from 'zod'
import { conUsuario, sinUsuario } from '../db.js'
import { Q } from '../consultas.js'
import { exigirPermiso, exigirSesion } from '../seguridad.js'
import { publicar } from '../guiones/rutas.js'
import { listarSyllabus } from '../matriz-aula/rutas.js'
import { armarReporte } from '../matriz-aula/reporte.js'
import { ErrorGoogle, exportarDocHtml } from '../piloto/google.js'
import { analizar, ErrorArchivo, leerArchivo, MAX_FILAS, syllabusEnArchivo, unirCopias } from './comparativa.js'
import { comprobarUrl } from './comprobar.js'
import { apariciones, contar, huella, leerGuion } from './guion.js'
import { leerHoja } from './hoja.js'
import { clave } from './normalizar.js'
import { claseDe, mismoArchivo, traerDocumento } from './original.js'

export const CLAVE_REEMPLAZAR = 'n8n.reemplazar_urls'
// Se sustituyen solo en las pruebas (sin Google, sin n8n y sin internet).
export const deps = { leerDoc: exportarDocHtml, publicar, comprobar: comprobarUrl, leerHoja, traer: traerDocumento }

const MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
const A_LA_VEZ = 4
const PROBAR = 12 // enlaces nuevos que se prueban a la vez: con la matriz completa son cientos, y nginx corta a los 60 s
const BLOQUEO = /perfdrive\.com|captcha|botmanager/i // páginas con las que un sitio frena a los programas: no son la fuente
const RE_DOC = /^https:\/\/docs\.google\.com\/document\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]{10,100})/
const IdSyllabus = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}~[A-Za-z0-9_-]{1,64}$/i)
const lector = (u) => ({ id: u.id, permisos: new Set([...u.permisos, 'proyectos.ver_todos']) })

async function enTandas(lista, hacer, aLaVez = A_LA_VEZ) {
  const salida = new Array(lista.length)
  let sig = 0
  await Promise.all(Array.from({ length: aLaVez }, async () => { while (sig < lista.length) { const i = sig++; salida[i] = await hacer(lista[i]) } }))
  return salida
}

// Los guiones de un syllabus: los guardados en el curso y el enlace de cada recurso. Uno por documento.
async function guionesDe(usuario, idSyllabus) {
  const [dueno, id] = idSyllabus.split('~')
  const datos = await conUsuario(lector(usuario), async (c) => {
    const p = (await c.query(Q.pipeProyectoDatos, [dueno, id])).rows[0]
    return p && { datos: p.datos || {}, recursos: (await c.query(Q.urlsGuionesRecursos, [dueno, id])).rows }
  })
  if (!datos) return null
  const porDoc = new Map()
  const poner = (url, unidad, nombre) => {
    const u = String(url || '').trim()
    if (!u) return
    const m = RE_DOC.exec(u)
    const k = m ? m[1] : u
    if (!porDoc.has(k)) porDoc.set(k, { documentoId: m ? m[1] : null, url: u, nombre: String(nombre || '').slice(0, 300), unidad: unidad ?? null })
  }
  for (const [unidad, g] of Object.entries(datos.datos.guionesUnidad || {})) for (const a of (g && g.archivos) || []) poner(a && a.url, Number(unidad) || null, a && a.nombre)
  for (const r of datos.recursos) poner(r.url, r.unidad, r.unidad ? 'Guion de la unidad ' + r.unidad : 'Guion')
  return { dueno, id, guiones: [...porDoc.values()] }
}

async function leer(documentoId) {
  try { return { bloques: leerGuion(await deps.leerDoc(documentoId)) } } catch (e) {
    if (!(e instanceof ErrorGoogle)) console.error('[urls] no se pudo leer un guion', e && e.message)
    return { error: 'No se pudo leer: el documento debe estar compartido con «cualquiera con el enlace» (lector).' }
  }
}

const urlN8n = async () => ((await sinUsuario(Q.configLeer, [[CLAVE_REEMPLAZAR]])).rows[0] || {}).valor || ''
const enCurso = new Set() // documentos con un cambio en marcha: nunca dos a la vez sobre el mismo

// Lo que «Bibliografía» ya tiene leído de este syllabus: la lectura enlazada al curso y, si no hay, la que coincide con sus guiones.
async function referenciasDe(usuario, dueno, id, enGuiones) {
  return conUsuario(lector(usuario), async (c) => {
    const lecturas = (await c.query(Q.bibInformeLecturas)).rows // de la más reciente a la más antigua
    let propias = lecturas.filter((t) => t.proyecto_id === id && t.propietario_id === dueno)
    if (!propias.length && enGuiones.length) {
      // Lectura sin curso enlazado: la que tenga en los guiones al menos 3 de sus direcciones y la mitad de ellas.
      const mejor = (await c.query(Q.urlsLecturaPorGuiones, [enGuiones])).rows[0]
      if (mejor) propias = lecturas.filter((t) => t.id === mejor.trabajo_id)
    }
    const lectura = propias.find((t) => t.estado === 'listo') || propias[0]
    return lectura ? (await c.query(Q.bibInformeFuentes, [[lectura.id]])).rows : null
  })
}

// Pide a n8n los cambios de un documento, lo relee y devuelve el resultado de cada uno. `antes` = lectura previa.
async function cambiar({ usuario, ip, destino, documentoId, proyecto, antes, cambios, deshace = null }) {
  const lote = randomUUID()
  const filas = []
  for (const c of cambios) {
    const reversible = contar(antes, c.claveNueva) === 0 && cambios.filter((o) => o.claveNueva === c.claveNueva).length === 1
    const n = contar(antes, c.claveVieja)
    const r = await sinUsuario(Q.urlsCambioCrear, [lote, proyecto.dueno, proyecto.id, documentoId, c.vieja, c.nueva, usuario.id, n, reversible, deshace])
    filas.push({ ...c, id: r.rows[0].id, apariciones: n, previas: contar(antes, c.claveNueva), reversible })
  }
  let falloN8n = '', sinRespuesta = false
  try {
    const r = await deps.publicar(destino, { documentoId, cambios: cambios.map(({ vieja, nueva }) => ({ vieja, nueva })) }, 1)
    let j = null
    try { j = JSON.parse(r.texto) } catch { /* se informa abajo */ }
    if (r.estado < 200 || r.estado >= 300) falloN8n = 'n8n respondió con el error ' + r.estado + '.'
    else if (!j || j.ok !== true) falloN8n = 'n8n no confirmó el cambio' + (j && j.error ? ': ' + String(j.error).slice(0, 200) : '.')
  } catch { falloN8n = 'n8n no respondió.'; sinRespuesta = true }

  // Pase lo que pase con n8n, manda lo que dice el documento.
  const despues = await leer(documentoId)
  const mapa = new Map(cambios.map((c) => [c.claveVieja, c.nueva]))
  const soloEso = !despues.error && huella(antes, mapa) === huella(despues.bloques, mapa)
  const salida = []
  for (const f of filas) {
    let resultado, detalle
    if (despues.error) [resultado, detalle] = ['sin_verificar', 'No se pudo volver a abrir el guion para comprobar el cambio. ' + falloN8n]
    else {
      const viejas = contar(despues.bloques, f.claveVieja), nuevas = contar(despues.bloques, f.claveNueva)
      // Varias URL viejas pueden ir a la misma nueva: se esperan todas sumadas.
      const esperadas = filas.filter((o) => o.claveNueva === f.claveNueva).reduce((s, o) => s + o.apariciones, f.previas)
      if (viejas === 0 && nuevas === esperadas && soloEso) [resultado, detalle] = ['aplicado', 'Comprobado en el documento.']
      else if (viejas === f.apariciones && nuevas === f.previas) [resultado, detalle] = ['sin_cambios', sinRespuesta ? 'n8n no respondió. Por ahora el guion sigue igual: espere unos minutos y vuelva a leerlo antes de intentarlo otra vez.' : falloN8n || 'El guion sigue igual.']
      else [resultado, detalle] = ['revisar', 'El guion no quedó exactamente como se esperaba: ábralo y revíselo (en Google Docs, historial de versiones). ' + falloN8n]
    }
    await sinUsuario(Q.urlsCambioResultado, [f.id, resultado, detalle.trim().slice(0, 500)])
    salida.push({ id: f.id, vieja: f.vieja, nueva: f.nueva, apariciones: f.apariciones, resultado, detalle: detalle.trim() })
  }
  await sinUsuario(Q.auditoriaRegistrar, [usuario.id, deshace ? 'urls_deshacer' : 'urls_cambiar', 'proyecto', proyecto.id, ip || null]).catch(() => {})
  return salida
}

export const rutasCambioUrls = Router()
rutasCambioUrls.use(exigirSesion, exigirPermiso('urls.cambiar'))
const ruta = (hacer) => async (req, res, next) => { try { res.set('Cache-Control', 'no-store'); await hacer(req, res) } catch (e) { next(e) } }
const no = (res, estado, error) => res.status(estado).json({ error })

rutasCambioUrls.get('/syllabus', ruta(async (req, res) => {
  const [proyectos, extra] = await conUsuario(lector(req.usuario), async (c) => [(await c.query(Q.bibInformeProyectos)).rows, (await c.query(Q.matrizProyectosExtra)).rows])
  res.json({ items: listarSyllabus(proyectos, extra), n8n: !!(await urlN8n()) })
}))

rutasCambioUrls.get('/syllabus/:clave/urls', ruta(async (req, res) => {
  const p = IdSyllabus.safeParse(req.params.clave)
  if (!p.success) return no(res, 400, 'Identificador no válido')
  const s = await guionesDe(req.usuario, p.data)
  if (!s) return no(res, 404, 'No encontrado')
  const urls = new Map()
  const guiones = await enTandas(s.guiones, async (g) => {
    if (!g.documentoId) return { ...g, error: 'No es un documento de Google Docs: no se puede revisar ni cambiar.' }
    const l = await leer(g.documentoId)
    return l.error ? { ...g, error: l.error } : { ...g, apariciones: apariciones(l.bloques) }
  })
  for (const g of guiones) {
    for (const { clave: k, url, ...a } of g.apariciones || []) {
      if (!urls.has(k)) urls.set(k, { clave: k, url, apariciones: [] })
      urls.get(k).apariciones.push({ documentoId: g.documentoId, ...a })
    }
    delete g.apariciones
  }
  // Cada dirección de la bibliografía leída se junta con la del guion (misma URL exacta) o se lista como ausente de los guiones.
  const fuentes = await referenciasDe(req.usuario, s.dueno, s.id, [...urls.values()].map((u) => u.url))
  for (const f of fuentes || []) {
    const referencia = String(f.referencia_apa || f.entrada_cruda || '').replace(/\*/g, '')
    for (const url of [f.url, f.url_final]) {
      if (!url || BLOQUEO.test(url)) continue
      const k = clave(url)
      if (!urls.has(k)) urls.set(k, { clave: k, url, apariciones: [] })
      urls.get(k).referencia ||= referencia
    }
  }
  res.json({ guiones, urls: [...urls.values()], lectura: !!fuentes })
}))

const Syllabus = z.string().max(600).optional()
const Matriz = z.union([
  z.object({ nombre: z.string().max(300), contenido: z.string().max(7_000_000), syllabus: Syllabus }).strict(), // archivo subido
  z.object({ enlace: z.string().max(2000), syllabus: Syllabus }).strict() // hoja de Google: se lee de nuevo cada vez
])
rutasCambioUrls.post('/comparativa', ruta(async (req, res) => {
  const p = Matriz.safeParse(req.body || {})
  if (!p.success) return no(res, 400, 'Archivo no válido (máximo 5 MB).')
  let leido, nombre = p.data.nombre
  try {
    if (p.data.enlace === undefined) leido = await leerArchivo(nombre, Buffer.from(p.data.contenido, 'base64'))
    else { const h = await deps.leerHoja(p.data.enlace); nombre = h.nombre || 'Hoja de Google'; leido = await leerArchivo('hoja.xlsx', h.datos) }
  } catch (e) {
    if (e instanceof ErrorArchivo) return no(res, 422, e.message)
    throw e
  }
  // Si el archivo dice de qué syllabus es cada fila, la URL nueva sale SOLO de la fila de ese syllabus. Sin uno elegido,
  // una URL vieja con reemplazos distintos queda en conflicto: nunca se toma la de otra fila.
  const porFila = leido.filas.some((f) => f.syllabus)
  const suyo = porFila && p.data.syllabus ? syllabusEnArchivo(leido.nombres, p.data.syllabus) : null
  const esSuya = (k) => !!suyo.clave && k === suyo.clave
  const propias = suyo ? leido.filas.filter((f) => esSuya(f.syllabus)) : leido.filas
  const filas = porFila && !suyo ? analizar(propias) : await unirCopias(propias, deps.comprobar)
  const listas = filas.filter((f) => f.estado === 'lista')
  const respuestas = new Map()
  await enTandas([...new Set(listas.map((f) => f.nueva))], async (u) => respuestas.set(u, await deps.comprobar(u)), PROBAR)
  for (const f of listas) { const r = respuestas.get(f.nueva); if (!r.ok) Object.assign(f, { estado: 'sin_respuesta', detalle: r.detalle }) }
  // syllabus: el nombre del archivo cuyas filas se usaron ('' si no está, y «nombres» dice cuáles trae); parecidos: los posibles cuando hay más de uno.
  res.json({ nombre, ...(suyo && !suyo.clave ? { nombres: [...leido.nombres.values()].slice(0, 100) } : {}), filas, sinNueva: suyo ? leido.vacias.filter(esSuya).length : leido.sinNueva, porSyllabus: !!suyo, syllabus: suyo ? suyo.nombre : '', parecidos: suyo ? suyo.parecidos : [] })
}))

const Par = z.object({ vieja: z.string().max(2100), nueva: z.string().max(2100), ver: z.boolean().optional() }).strict()
rutasCambioUrls.post('/comparar', ruta(async (req, res) => {
  const p = Par.safeParse(req.body || {})
  if (!p.success || !clave(p.data.vieja) || !clave(p.data.nueva)) return no(res, 400, 'Datos no válidos')
  const [{ datos, aparte, ...hoy }, n] = await Promise.all([deps.traer(p.data.vieja), deps.comprobar(p.data.nueva)])
  const ficha = { hoy, nuevo: n.ok ? { clase: claseDe(n.tipo, p.data.nueva) } : { clase: 'no_abre', detalle: n.detalle }, iguales: (datos || aparte) && n.ok ? mismoArchivo(datos || aparte, n.huella) : null }
  if (!datos || p.data.ver === false) return res.json(ficha)
  // El PDF va tal cual en el cuerpo y la ficha (corta) en una cabecera: así no se guarda nada en el servidor.
  res.set({ 'Content-Type': 'application/pdf', 'Content-Length': String(datos.length), 'X-Praxia-Ficha': encodeURIComponent(JSON.stringify(ficha)) }).end(datos)
}))

const Cambios = z.array(z.object({ vieja: z.string().max(2100), nueva: z.string().max(2100) }).strict()).min(1).max(MAX_FILAS)
const Aplicar = z.object({ clave: IdSyllabus, documentoId: z.string().regex(/^[A-Za-z0-9_-]{10,100}$/), cambios: Cambios, seleccion: z.array(z.string().max(6000)).max(MAX_FILAS).optional(), confirmar: z.literal(true) }).strict()
rutasCambioUrls.post('/aplicar', ruta(async (req, res) => {
  const p = Aplicar.safeParse(req.body || {})
  if (!p.success) return no(res, 400, 'Datos no válidos (el cambio requiere confirmación).')
  const { documentoId, cambios, seleccion } = p.data
  const destino = await urlN8n()
  if (!destino) return no(res, 409, 'Falta la dirección «Reemplazar URL en los guiones» en «Conexión n8n».')
  const s = await guionesDe(req.usuario, p.data.clave)
  if (!s || !s.guiones.some((g) => g.documentoId === documentoId)) return no(res, 404, 'Ese guion no pertenece al syllabus.')
  if (enCurso.has(documentoId)) return no(res, 409, 'Ese documento ya tiene un cambio en marcha.')
  enCurso.add(documentoId)
  try {
    const antes = await leer(documentoId)
    if (antes.error) return no(res, 422, antes.error)
    // Los conflictos se deciden con el archivo completo, no solo con lo elegido.
    const elegidas = seleccion && new Set(seleccion)
    const aqui = analizar(cambios).filter((c) => c.estado === 'lista' && (!elegidas || elegidas.has(c.claveVieja)) && contar(antes.bloques, c.claveVieja) > 0)
    const respuestas = await enTandas(aqui, (c) => deps.comprobar(c.nueva))
    const omitidos = aqui.flatMap((c, i) => (respuestas[i].ok ? [] : [{ vieja: c.vieja, nueva: c.nueva, resultado: 'omitido', detalle: respuestas[i].detalle }]))
    const validos = aqui.filter((_, i) => respuestas[i].ok)
    const hechos = validos.length ? await cambiar({ usuario: req.usuario, ip: req.ip, destino, documentoId, proyecto: s, antes: antes.bloques, cambios: validos }) : []
    res.json({ documentoId, cambios: [...hechos, ...omitidos] })
  } finally { enCurso.delete(documentoId) }
}))

rutasCambioUrls.get('/historial', ruta(async (req, res) => {
  // Como quien administra: sin eso la base no deja ver el nombre de los cursos.
  res.json({ items: (await conUsuario(lector(req.usuario), (c) => c.query(Q.urlsCambiosListar))).rows })
}))

rutasCambioUrls.post('/deshacer', ruta(async (req, res) => {
  const p = z.object({ id: z.number().int().positive(), confirmar: z.literal(true) }).strict().safeParse(req.body || {})
  if (!p.success) return no(res, 400, 'Datos no válidos (deshacer requiere confirmación).')
  const destino = await urlN8n()
  if (!destino) return no(res, 409, 'Falta la dirección «Reemplazar URL en los guiones» en «Conexión n8n».')
  const f = (await sinUsuario(Q.urlsCambioObtener, [p.data.id])).rows[0]
  if (!f) return no(res, 404, 'No encontrado')
  if (!f.puedeDeshacer) return no(res, 409, 'Ese cambio no se puede deshacer desde aquí (ya se deshizo, no cambió nada o el enlace nuevo ya estaba en el guion). Use el historial de versiones de Google Docs.')
  if (enCurso.has(f.documentoId)) return no(res, 409, 'Ese documento ya tiene un cambio en marcha.')
  enCurso.add(f.documentoId)
  try {
    const antes = await leer(f.documentoId)
    if (antes.error) return no(res, 422, antes.error)
    const inverso = { vieja: f.nueva, nueva: f.vieja, claveVieja: clave(f.nueva), claveNueva: clave(f.vieja) }
    if (contar(antes.bloques, inverso.claveVieja) !== f.apariciones || contar(antes.bloques, inverso.claveNueva) !== 0) return no(res, 409, 'El guion cambió después: deshacer podría tocar otros enlaces. Use el historial de versiones de Google Docs.')
    const [r] = await cambiar({ usuario: req.usuario, ip: req.ip, destino, documentoId: f.documentoId, proyecto: { dueno: f.propietario_id, id: f.proyecto_id }, antes: antes.bloques, cambios: [inverso], deshace: p.data.id })
    res.json(r)
  } finally { enCurso.delete(f.documentoId) }
}))

export const COLUMNAS_URLS = [
  ['syllabus', 'Syllabus', 40], ['referencia', 'Referencia', 70], ['guion', 'Guion', 40], ['ubicacion', 'Ubicación', 20], ['url_vieja', 'url_vieja', 70], ['url_nueva', 'url_nueva', 70], ['guion_url', 'Enlace del guion', 60]
]
const Fila = z.object(Object.fromEntries(COLUMNAS_URLS.map(([c]) => [c, z.string().max(2100).optional()])))
rutasCambioUrls.post('/excel', ruta(async (req, res) => {
  const p = z.object({ filas: z.array(Fila).min(1).max(20000) }).safeParse(req.body || {})
  if (!p.success) return no(res, 400, 'Datos del reporte no válidos')
  res.set({ 'Content-Type': MIME, 'Content-Disposition': 'attachment; filename="URL de los guiones.xlsx"' }).send(await armarReporte(p.data.filas, { columnas: COLUMNAS_URLS, hoja: 'URL' }))
}))
