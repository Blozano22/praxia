// Receptor de los AVISOS de n8n (pipeline guiones → matrices → H5P). n8n avisa a Praxia cuando ocurren los eventos y Praxia los guarda ligados
// al curso; Praxia no consulta a n8n. Un solo endpoint, sin sesión de persona, protegido por FIRMA:
//   POST /api/n8n/eventos        un aviso, o { "eventos": [ … ] } (hasta 50)
//   cabeceras: X-Praxia-Fecha (segundos)  ·  X-Praxia-Firma = HMAC-SHA256 en hexadecimal de  fecha + "." + cuerpo exacto
// Respuestas: 200 procesado · 202 aviso sin curso conocido (no reintentar) · 400 cuerpo inválido · 401 firma o fecha inválida ·
// 413 demasiado grande · 429 demasiados (reintentar con espera) · 5xx error o caída (REINTENTAR). Se responde 200 solo después de guardar.
import { conservarTextos } from './textos-plantilla.js'
import crypto from 'node:crypto'
import express, { Router } from 'express'
import rateLimit, { ipKeyGenerator } from 'express-rate-limit'
import { z } from 'zod'
import { config } from '../config.js'
import { conTransaccion, sinUsuario } from '../db.js'
import { Q, QConservar } from '../consultas.js'
import { urlsImagenesRecurso, sinFragmento, borrarImagenes, leerImagenesFila, imagenesParaBorrar } from './imagenes-publicadas.js'
import { esVideo } from '../videos/servicio.js'
import { trazar } from '../trazabilidad/registro.js'
import { avisoDeVideo, conActividadDeVideo, esPublicacionDeVideo, notaOmitida } from './actividad-video.js'

const VENTANA_S = 300 // un aviso con más de 5 minutos de diferencia respecto a la hora del servidor se rechaza (evita repeticiones)
const MAX_AVISOS = 50

// El cuerpo se guarda tal como llegó: la firma se calcula sobre esos mismos bytes, no sobre el JSON ya interpretado.
export const analizarCuerpoEventos = express.json({ limit: '2mb', verify: (req, res, buf) => { req.cuerpoCrudo = buf } })
export const rutasEventosN8n = Router()
const limiteAvisos = rateLimit({ windowMs: 60 * 1000, limit: 600, keyGenerator: (req) => ipKeyGenerator(req.ip), standardHeaders: true, legacyHeaders: false })

// ---------------------------------------------------------------- firma
export function firmaValida(req) {
  const fecha = req.get('x-praxia-fecha') || ''
  const firma = req.get('x-praxia-firma') || ''
  if (!/^\d{9,12}$/.test(fecha) || !/^[0-9a-fA-F]{64}$/.test(firma)) return false
  if (Math.abs(Date.now() / 1000 - Number(fecha)) > VENTANA_S) return false
  const crudo = req.cuerpoCrudo || Buffer.alloc(0)
  const recibida = Buffer.from(firma, 'hex')
  // Se aceptan el secreto vigente y el anterior (rotación sin cortes); la comparación es de tiempo constante.
  for (const secreto of [config.n8nEventosSecreto, config.n8nEventosSecretoAnterior]) {
    if (!secreto) continue
    const esperada = crypto.createHmac('sha256', secreto).update(fecha + '.').update(crudo).digest()
    if (esperada.length === recibida.length && crypto.timingSafeEqual(esperada, recibida)) return true
  }
  return false
}

// ---------------------------------------------------------------- forma de los avisos
const texto = (n) => z.string().transform((s) => s.slice(0, n))
const idTexto = z.union([z.string(), z.number()]).transform(String).pipe(z.string().min(1).max(100))
const UrlGoogle = z.string().max(600).regex(/^https:\/\/(docs|drive)\.google\.com\//)
const entero = z.number().int().min(0).max(1e9)
// Imagen del recurso y consumo de IA: un valor inválido (http, con espacios o comillas, demasiado grande) se ignora en vez de rechazar el aviso.
export const esUrlImagen = (v) => {
  if (typeof v !== 'string' || v.length > 2000 || !/^https:\/\/[^\s"'<>]+$/.test(v)) return false
  const sinQuery = v.split(/[?#]/)[0].toLowerCase()
  if (sinQuery.includes('/plantillas-html/') || /\.(html?|json)$/.test(sinQuery)) return false
  if (/^https:\/\/proyectos\.americana\.edu\.co\//.test(sinQuery) && sinQuery.includes('/api/')) return false
  return true
}
const ImagenUrl = z.preprocess((v) => (esUrlImagen(v) ? v : undefined), z.string().optional())
const Consumo = z.preprocess((v) => (v && typeof v === 'object' && !Array.isArray(v) && JSON.stringify(v).length <= 4000 ? v : undefined), z.record(z.string(), z.unknown()).optional())
// n8n arma los avisos con cadenas vacías donde no hay dato (origen_trabajo_id: '', enlace_recurso: ''…): una cadena vacía cuenta como «sin dato»,
// no como un identificador o un enlace mal formados (antes se rechazaban con 400 y el emisor de n8n descarta los 400 sin reintentar).
const sinVacio = (v) => (typeof v === 'string' && v.trim() === '' ? null : v)
const opc = (esquema) => z.preprocess(sinVacio, esquema.nullish())

const Comun = z.object({
  evento_id: z.string().regex(/^[A-Za-z0-9_.:-]{8,100}$/),
  etapa: z.enum(['guiones', 'matrices', 'h5p']),
  trabajo_id: opc(z.string().uuid()),
  origen_trabajo_id: opc(z.string().uuid()),
  proyecto_id: opc(z.string().regex(/^[A-Za-z0-9_-]{1,64}$/)),
  carpeta_raiz: opc(UrlGoogle),
  secuencia: entero.nullish(),
  fecha_evento: z.string().datetime({ offset: true })
})
const ejecucion = z.union([z.string(), z.number()]).transform(String).pipe(z.string().min(1).max(100))

// Tolerante a propósito: un nombre raro nunca debe tumbar el aviso entero (n8n descarta los 400 sin reintentar).
// El contenido final del recurso (el JSON con el que se pintó la plantilla): un objeto, o ese mismo objeto como texto JSON (n8n suele mandarlo así).
// Es tolerante: si no es un objeto o pasa de MAX_CONTENIDO se toma como «sin dato» (un 400 haría que n8n descartara todo el aviso, estado incluido).
const MAX_CONTENIDO = 400 * 1024
const ContenidoAviso = z.preprocess((v) => {
  if (typeof v === 'string') { if (!v.trim()) return null; try { v = JSON.parse(v) } catch { return null } }
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null
  if (JSON.stringify(v).length > MAX_CONTENIDO) { console.warn('[avisos] contenido de recurso demasiado grande: se ignora'); return null }
  return v
}, z.record(z.string(), z.any()).nullish())
const PlantillaAviso = z.string().transform((x) => x.trim().toLowerCase().slice(0, 80))
// Partes extra del H5P (actividad y bibliografía): una parte inválida se IGNORA (null) sin rechazar el aviso.
const MAX_PARTE = 200000
const NOMBRE_PLANTILLA = /^[a-z0-9-]{1,80}$/
const ETIQUETA_PARTE = { recurso: 'texto del recurso', imagenes: 'imágenes', actividad: 'actividad', bibliografia: 'bibliografía' }
const ParteAviso = z.preprocess((v) => {
  if (typeof v === 'string') { try { v = JSON.parse(v) } catch { return null } }
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null
  const plantilla = typeof v.plantilla === 'string' ? v.plantilla.trim().toLowerCase() : ''
  let c = v.contenido
  if (typeof c === 'string') { try { c = JSON.parse(c) } catch { c = null } }
  if (!NOMBRE_PLANTILLA.test(plantilla) || !c || typeof c !== 'object' || Array.isArray(c)) { console.warn('[avisos] parte de recurso inválida: se ignora'); return null }
  if (JSON.stringify(c).length > MAX_PARTE) { console.warn('[avisos] parte de recurso demasiado grande: se ignora'); return null }
  return { plantilla, contenido: c, ...(esUrlImagen(v.imagen_url) ? { imagen_url: v.imagen_url } : {}) }
}, z.object({ plantilla: z.string(), contenido: z.record(z.string(), z.any()), imagen_url: z.string().optional() }).nullish())
const TipoActividad = z.preprocess((v) => (typeof v === 'string' && v.trim() && v.length <= 200 ? v.trim() : null), z.string().nullish())
const ActividadGuion = z.preprocess((v) => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null
  try { if (JSON.stringify(v).length > 4000) return null } catch { return null }
  return v
}, z.record(z.string(), z.any()).nullish())
const Fila = z.object({
  id: idTexto,
  id_base: texto(100).nullish(), variante: texto(100).nullish(), alcance: texto(100).nullish(),
  tema: z.number().int().min(0).max(999).nullish(),
  codigo: texto(100).nullish(), formato: texto(100).nullish(), titulo: texto(500).nullish(),
  con_actividad: z.boolean().nullish(), generador: texto(30).nullish(),
  estado: z.enum(['PENDIENTE', 'EN_PROCESO', 'POR_REVISAR', 'GENERADO', 'ERROR']),
  observaciones: texto(2000).nullish(), enlace_guion: opc(UrlGoogle), enlace_recurso: opc(UrlGoogle),
  plantilla: opc(PlantillaAviso) // nombre de la plantilla de Praxia («g-11-doc-v01»); una cadena vacía cuenta como «sin dato»
})
const Motivo = z.string().regex(/^[a-z0-9_]{1,60}$/)
// Recurso del plan de una corrida. Si n8n no encontró la fila en la matriz, manda solo el código y el id vacío: vale el código (la clave de la fila es el código).
// Antes ese id vacío rechazaba todo el aviso y el recurso se quedaba en «Generando» media hora (U2-T4-R6, 28-12-2026).
const conId = (forma) => z.preprocess((v) => (v && typeof v === 'object' && !Array.isArray(v) && sinVacio(v.id) == null && v.codigo ? { ...v, id: v.codigo } : v), z.object({ id: idTexto, codigo: texto(100).nullish(), ...forma }))
const NO_REGENERADO = { no_encontrado: 'No se regeneró: no se pudo encontrar este recurso en la matriz de su unidad. A veces es una falla momentánea de Google: vuelva a intentarlo en unos minutos.',
  sin_plantilla: 'No se regeneró: el generador no reconoció la plantilla de este recurso. Avise a la administración de la plataforma.' }

const Evento = z.discriminatedUnion('evento', [
  Comun.extend({
    evento: z.literal('guiones_terminados'),
    unidad: z.number().int().min(0).max(99), formacion: texto(60).nullish(), resultado: z.enum(['ok', 'error']), detalle: texto(2000).nullish(),
    guiones: z.array(z.object({ tema: z.number().int().min(0).max(999).nullish(), nombre: texto(300).nullish(), url: UrlGoogle })).max(200).default([])
  }),
  Comun.extend({
    evento: z.literal('matrices_inicio'), ejecucion_id: ejecucion,
    unidades: z.array(z.number().int().min(1).max(99)).min(1).max(100), forzar: z.boolean().default(false), conservar: z.boolean().optional()
  }),
  Comun.extend({
    evento: z.literal('matrices_fin'), ejecucion_id: ejecucion,
    resultados: z.array(z.object({
      unidad: z.number().int().min(1).max(99), formacion: texto(60).nullish(),
      resultado: z.enum(['creada', 'omitida_ya_existe', 'reemplazada', 'actualizada', 'error']),
      matriz: z.object({ id: texto(200).nullish(), url: opc(UrlGoogle), nombre: texto(300).nullish() }).nullish(),
      anterior_id: texto(200).nullish(), detalle: texto(2000).nullish(),
      filas: z.array(Fila).max(2000).nullish()
    })).min(1).max(100)
  }),
  Comun.extend({
    evento: z.literal('h5p_inicio'), ejecucion_id: ejecucion, maximo: z.number().int().min(0).max(100000).nullish(),
    plan: z.object({
      a_generar: z.array(conId({})).max(5000).default([]),
      omitidas: z.array(conId({ motivo: Motivo })).max(5000).default([])
    })
  }),
  Comun.extend({
    evento: z.literal('h5p_recurso'), ejecucion_id: ejecucion,
    unidad: z.number().int().min(0).max(99).nullish(), id: idTexto, codigo: texto(100).nullish(),
    estado: z.enum(['PENDIENTE', 'EN_PROCESO', 'POR_REVISAR', 'GENERADO', 'ERROR']), enlace_recurso: opc(UrlGoogle), observaciones: texto(2000).nullish(),
    formato: z.preprocess((v) => (v === 'h5p' || v === 'html' ? v : null), z.string().nullish()), // formato del archivo publicado; lo inválido se ignora sin rechazar el aviso
    plantilla: opc(PlantillaAviso), contenido: ContenidoAviso, imagen_url: ImagenUrl, consumo: Consumo,
    tipo_actividad: TipoActividad, actividad_guion: ActividadGuion, actividad: ParteAviso, bibliografia: ParteAviso,
    parte: z.preprocess((v) => (v === 'entregable' ? 'entregable' : null), z.string().nullish()), // «entregable»: resultado del H5P aparte de la actividad (no toca el recurso)
    partes_regeneradas: z.preprocess((v) => (Array.isArray(v) ? [...new Set(v.filter((x) => ['recurso', 'imagenes', 'actividad', 'bibliografia'].includes(x)))] : null), z.array(z.string()).nullish()), // lo no válido se ignora
    alerta_actividad: z.preprocess((v) => (typeof v === 'string' ? v.trim().slice(0, 600) : null), z.string().nullish()), // lo que no es texto se ignora sin rechazar el aviso
    revision_pendiente: z.preprocess((v) => (typeof v === 'string' && /^\d{1,4}$/.test(v.trim()) ? Number(v) : (Number.isInteger(v) && v >= 0 && v <= 9999 ? v : null)), z.number().nullish()) // campos que quedaron para revisión humana; lo no válido cuenta como «sin dato»
  }),
  Comun.extend({
    evento: z.literal('h5p_fin'), ejecucion_id: ejecucion,
    resumen: z.object({ generados: entero.default(0), errores: entero.default(0), omitidos: entero.default(0), pendientes_restantes: entero.nullish(), por_revisar: entero.nullish(), sin_matrices: z.boolean().nullish(), mensaje: texto(500).nullish() })
  })
])

// Lo que queda en el registro de avisos: el aviso sin las listas pesadas (se guardan resumidas).
function resumir(ev) {
  const { filas, guiones, resultados, plan, contenido, ...resto } = ev
  const salida = { ...resto }
  if (contenido) salida.contenido = 'objeto (' + Object.keys(contenido).length + ' campos)'
  if (guiones) salida.guiones = guiones.length
  if (resultados) salida.resultados = resultados.map((r) => ({ unidad: r.unidad, resultado: r.resultado, filas: r.filas ? r.filas.length : null }))
  if (plan) salida.plan = { a_generar: plan.a_generar.length, omitidas: plan.omitidas.length }
  return salida
}

// ---------------------------------------------------------------- aplicar un aviso
async function resolverOrigen(c, ev) {
  for (const id of [ev.trabajo_id, ev.origen_trabajo_id]) {
    if (!id) continue
    const f = (await c.query(Q.pipeOrigenObtener, [id])).rows[0]
    if (f) return f
  }
  return null
}

// Clave de la fila a la que se refiere un aviso de H5P: la que se guardó con su código (cuando los ids se repiten) o, si no, su id.
async function claveFila(c, P, Y, id, codigo) {
  if (codigo) {
    const f = (await c.query(Q.pipeFilaPorClave, [P, Y, String(codigo).slice(0, 100)])).rows[0]
    if (f) return f.id
  }
  return String(id)
}

// Devuelve cuántos cambios se hicieron de verdad (0 = el aviso era más antiguo que lo ya guardado) o null si no toca ninguna tabla.
async function aplicar(c, ev, o, fecha, sec, salida = {}) {
  const P = o.propietario_id
  const Y = o.proyecto_id
  const eje = ev.ejecucion_id
  const carpeta = ev.carpeta_raiz || o.carpeta_raiz || null
  const base = [P, Y, ev.etapa, eje, ev.trabajo_id || null, ev.origen_trabajo_id || null, carpeta]
  let n = 0
  switch (ev.evento) {
    case 'guiones_terminados':
      return null // hoy solo queda en el registro de avisos (los guiones ya los guarda el trabajo de guiones al recoger su respuesta)
    case 'matrices_inicio':
      await c.query(Q.pipeEjecucionInicio, [...base, null, null, fecha]) // la corrida se anota siempre; el aviso cuenta como aplicado solo si cambia el estado de alguna matriz
      for (const u of ev.unidades) n += (await c.query(Q.pipeMatrizGuardar, [P, Y, u, null, 'generando', null, null, null, null, null, fecha, sec])).rowCount
      return n
    case 'matrices_fin': {
      const ESTADO = { creada: 'creada', omitida_ya_existe: 'omitida', reemplazada: 'reemplazada', actualizada: 'actualizada', error: 'error' }
      for (const r of ev.resultados) {
        const estado = ESTADO[r.resultado]
        const m = r.matriz || {}
        const g = await c.query(Q.pipeMatrizGuardar, [P, Y, r.unidad, r.formacion || null, estado, m.id || null, m.url || null, m.nombre || null, r.detalle || null, r.filas ? r.filas.length : null, fecha, sec])
        if (!g.rowCount) continue // un aviso más antiguo que lo que ya hay de esa unidad
        n++
        if (r.filas && estado !== 'error') {
          // El «ID del recurso» de la matriz es el del catálogo (G-11-A…) y se repite entre temas Y entre unidades; la fila se distingue por su código de posición
          // (U1-T2-R3), único por curso. Por eso la clave de la fila es SIEMPRE el código cuando viene; sin código, el id (como antes). Las filas guardadas antes con el id
          // como clave siguen funcionando (los avisos de H5P las encuentran por id) y se reemplazan solas cuando se vuelven a generar las matrices de su unidad.
          const repetidos = new Set(r.filas.map((f) => f.id)).size !== r.filas.length
          if (repetidos && r.filas.some((f) => !f.codigo)) console.warn('[avisos] matrices_fin con ids de fila repetidos y filas sin código (unidad ' + r.unidad + '): se perderán filas')
          const claves = r.filas.map((f) => f.codigo || f.id)
          for (const [k, f] of r.filas.entries()) {
            // «actualizada»: n8n conservó la hoja; sus filas no deben degradar lo que Praxia ya tiene (variante «no degradar»)
            // Fila de un video con actividad (actividad-video.js): el estado de la hoja lo escribe el equipo y es el del video, no el de su actividad. Aquí solo empieza pendiente.
            const actVideo = conActividadDeVideo({ ...f, unidad: r.unidad, conActividad: f.con_actividad })
            await c.query(estado === 'actualizada' || (actVideo && estado === 'omitida') ? QConservar : Q.pipeRecursoGuardar, [P, Y, claves[k], r.unidad, f.id_base || null, f.variante || null, f.alcance || null, f.tema ?? null, f.codigo || null, f.formato || null, f.titulo || null,
              f.con_actividad ?? null, f.generador || null, actVideo ? 'PENDIENTE' : f.estado, (!actVideo && f.observaciones) || null, f.enlace_guion || null, f.enlace_recurso || null, null, fecha, sec, f.plantilla || null, null, null, null, null, null, null, null, null, null, false])
          }
          await c.query(Q.pipeRecursosQuitarSobrantes, [P, Y, r.unidad, claves, fecha])
        }
      }
      await c.query(Q.pipeEjecucionFin, [...base, JSON.stringify({ resultados: ev.resultados.map((r) => ({ unidad: r.unidad, resultado: r.resultado })) }), fecha])
      return n
    }
    case 'h5p_inicio':
      await c.query(Q.pipeEjecucionInicio, [...base, ev.maximo ?? null, JSON.stringify(ev.plan), fecha])
      n++
      {
        const aGenerar = new Set()
        for (const g of ev.plan.a_generar) aGenerar.add(await claveFila(c, P, Y, g.id, g.codigo))
        const pedidas = new Set((await c.query(Q.pipeRegenerarPendientes, [P, Y])).rows.map((x) => x.id)) // las que esta orden de «regenerar» marcó en proceso
        const videos = new Set((await c.query(Q.actVideoFilas, [P, Y, null])).rows.filter(conActividadDeVideo).map((x) => x.id))
        for (const om of ev.plan.omitidas) {
          const clave = await claveFila(c, P, Y, om.id, om.codigo)
          // Lo que pasa del tope no se omite: n8n lo hace en el lote siguiente de esta misma corrida (si al final no lo hizo, h5p_fin lo devuelve a lo que era).
          if (om.motivo === 'supera_maximo' && pedidas.has(clave)) continue
          // En una corrida normal n8n salta los videos: eso no es una novedad de su actividad (mover su fecha la haría ver como una versión nueva).
          if (!(videos.has(clave) && om.motivo === 'generador_no_h5p')) n += (await c.query(Q.pipeRecursoOmitir, [P, Y, clave, om.motivo, fecha, sec])).rowCount
          // «regenerar» que n8n omitió: la fila no se va a procesar, vuelve a lo que era
          if (!aGenerar.has(clave)) {
            const nota = videos.has(clave) ? notaOmitida(om.motivo) : NO_REGENERADO[om.motivo] || 'No se regeneró: el generador lo omitió (' + String(om.motivo || '').replace(/_/g, ' ') + ')'
            n += (await c.query(Q.pipeRegenerarRestaurar, [P, Y, [clave], nota, fecha])).rowCount
          }
        }
      }
      return n
    case 'h5p_recurso': {
      const claveR = await claveFila(c, P, Y, ev.id, ev.codigo)
      // Fila de un video: todo aviso habla de su actividad (actividad-video.js). El de publicar anota el archivo Y mueve el estado, que aquí es el de la actividad.
      const video = (await c.query(Q.actVideoFila, [P, Y, claveR])).rows.find(esVideo)
      const enlace = ev.enlace_recurso || null
      // H5P aparte de la actividad entregable: solo sus columnas (migración 037). Red de seguridad: si el aviso no trae «parte» pero es evidentemente del entregable
      // (plantilla de actividad u observaciones propias del entregable), tampoco debe tocar plantilla/enlace/estado del recurso.
      const esAvisoEntregable = video ? esPublicacionDeVideo(ev) : ev.parte === 'entregable' || /^act-/.test(ev.plantilla || '')
        || /^(Entregable |Error al publicar el entregable|Error al generar el H5P del entregable)/.test(ev.observaciones || '')
      if (esAvisoEntregable) {
        const re = await c.query(Q.pipeEntregableGuardar, [P, Y, claveR, ev.estado, enlace, ev.observaciones || null])
        // Formato del archivo del entregable (migración 042): solo si el aviso lo trae junto con un enlace. Sin la columna se ignora.
        // n8n solo lo dice cuando es HTML: la actividad de un video que llega sin formato es un .h5p (también si la vez anterior salió como HTML).
        const formato = ev.formato || (video ? 'h5p' : null)
        if (re.rowCount && formato && enlace) {
          await c.query('SAVEPOINT formato_entregable')
          try { await c.query(Q.pipeEntregableFormatoGuardar, [P, Y, claveR, formato]); await c.query('RELEASE SAVEPOINT formato_entregable') } catch (e) {
            await c.query('ROLLBACK TO SAVEPOINT formato_entregable')
            if (!e || e.code !== '42703') throw e
          }
        }
        if (!video || !['GENERADO', 'ERROR'].includes(ev.estado)) return re.rowCount
      }
      if (video) ev = avisoDeVideo(ev, video.tieneActividad)
      // ¿El aviso REGENERA la imagen? (por revisar con la parte «imagenes», o generación completa: sin partes y con contenido). Solo entonces pisa una imagen elegida a mano.
      const partesR = Array.isArray(ev.partes_regeneradas) ? ev.partes_regeneradas : []
      const regeneraImagen = ev.estado === 'POR_REVISAR' && (partesR.includes('imagenes') || (!partesR.length && Boolean(ev.contenido)))
      // Si el aviso puede cambiar imágenes, se lee lo que la fila usaba antes para borrar del bucket lo que reemplaza (después del commit). Sin la columna (041) se ignora.
      const cambiaImagenes = Boolean(ev.contenido || ev.actividad || ev.bibliografia || ev.imagen_url)
      let imagenesAntes = null
      if (cambiaImagenes) {
        await c.query('SAVEPOINT imagenes_antes')
        try { imagenesAntes = await leerImagenesFila((q, v) => c.query(q, v), P, Y, claveR); await c.query('RELEASE SAVEPOINT imagenes_antes') } catch (e) {
          await c.query('ROLLBACK TO SAVEPOINT imagenes_antes')
          if (!e || e.code !== '42703') throw e
        }
      }
      // Los textos de la plantilla que alguien cambió en este recurso siguen al regenerarlo con la misma plantilla.
      if (ev.contenido || ev.actividad || ev.bibliografia) {
        const a = (await c.query(Q.pipePartesLeer, [P, Y, claveR])).rows[0] || {}
        const parte = (nueva, antes) => (nueva ? { ...nueva, contenido: conservarTextos(nueva.contenido, nueva.plantilla, antes && antes.contenido, antes && antes.plantilla) } : nueva)
        ev = { ...ev, contenido: ev.contenido && conservarTextos(ev.contenido, ev.plantilla, a.contenido, a.plantilla), actividad: parte(ev.actividad, a.actividad), bibliografia: parte(ev.bibliografia, a.bibliografia) }
      }
      const r = await c.query(Q.pipeRecursoGuardar, [P, Y, claveR, ev.unidad ?? null, null, null, null, null, ev.codigo || null, null, null, null, null, ev.estado,
        (ev.partes_regeneradas && ev.partes_regeneradas.length ? ((ev.observaciones ? ev.observaciones + ' ' : '') + 'Regenerado: ' + ev.partes_regeneradas.map((x) => ETIQUETA_PARTE[x]).join(', ') + '.').slice(0, 2000) : ev.observaciones || null), null, ev.enlace_recurso || null, null, fecha, sec, ev.plantilla || null, ev.contenido ? JSON.stringify(ev.contenido) : null, ev.revision_pendiente ?? null, ev.imagen_url || null, ev.consumo ? JSON.stringify(ev.consumo) : null,
        ev.tipo_actividad || null, ev.actividad_guion ? JSON.stringify(ev.actividad_guion) : null, ev.actividad ? JSON.stringify(ev.actividad) : null, ev.bibliografia ? JSON.stringify(ev.bibliografia) : null, ev.alerta_actividad ?? null, regeneraImagen])
      // Imagen regenerada: la marca de «elegida a mano» (migración 046) se limpia; sin la columna se ignora.
      if (r.rowCount && regeneraImagen && ev.imagen_url) {
        await c.query('SAVEPOINT imagen_marca')
        try { await c.query(Q.pipeImagenMarcaLimpiar, [P, Y, claveR]); await c.query('RELEASE SAVEPOINT imagen_marca') } catch (e) {
          await c.query('ROLLBACK TO SAVEPOINT imagen_marca')
          if (!e || e.code !== '42703') throw e
        }
      }
      // Formato del archivo (migración 040): solo si el aviso lo trae junto con un enlace; un aviso sin el campo no lo borra. Sin la columna se ignora.
      if (r.rowCount && ev.formato && ev.enlace_recurso) {
        await c.query('SAVEPOINT formato_archivo')
        try { await c.query(Q.pipeFormatoArchivoGuardar, [P, Y, claveR, ev.formato]); await c.query('RELEASE SAVEPOINT formato_archivo') } catch (e) {
          await c.query('ROLLBACK TO SAVEPOINT formato_archivo')
          if (!e || e.code !== '42703') throw e
        }
      }
      // Imágenes que esta regeneración reemplazó: se borran del bucket si la fila ya no las usa, no están en el archivo publicado y ninguna otra fila las usa.
      if (r.rowCount && imagenesAntes) {
        await c.query('SAVEPOINT imagenes_descartadas')
        try {
          const lista = await imagenesParaBorrar((q, v) => c.query(q, v), P, Y, claveR, imagenesAntes, await leerImagenesFila((q, v) => c.query(q, v), P, Y, claveR))
          if (lista.length) salida.borrar = (salida.borrar || []).concat(lista)
          await c.query('RELEASE SAVEPOINT imagenes_descartadas')
        } catch (e) {
          await c.query('ROLLBACK TO SAVEPOINT imagenes_descartadas')
          if (!e || e.code !== '42703') throw e
        }
      }
      // Publicación terminada (GENERADO con enlace): se SUMAN las imágenes de esta versión a las ya publicadas. Una imagen que estuvo en algo publicado
      // NUNCA se borra del bucket: el .h5p o el HTML solo apuntan a ella y una copia vieja puede seguir montada en Moodle (decisión DIEPO, 21-12-2026).
      // Lo que se reemplaza y nunca se publicó sí se borra (bloque «imagenes_descartadas», arriba). Sin la columna (migración 041 pendiente) se ignora.
      if (r.rowCount && ev.estado === 'GENERADO' && enlace) {
        await c.query('SAVEPOINT imagenes_publicadas')
        try {
          const fr = (await c.query(Q.pipeImagenesLeer, [P, Y, claveR])).rows[0]
          if (fr) {
            const todas = [...new Set([...(Array.isArray(fr.imagenes_publicadas) ? fr.imagenes_publicadas : []), ...urlsImagenesRecurso(fr)].map(sinFragmento))]
            await c.query(Q.pipeImagenesGuardar, [P, Y, claveR, JSON.stringify(todas)])
          }
          await c.query('RELEASE SAVEPOINT imagenes_publicadas')
        } catch (e) {
          await c.query('ROLLBACK TO SAVEPOINT imagenes_publicadas')
          if (!e || e.code !== '42703') throw e
        }
      }
      // «Cambiar variante»: n8n ya confirmó la plantilla elegida (aviso final con esa plantilla): la hoja ya la tiene y se quita la marca. Sin la columna (migración 035 pendiente) se ignora.
      if (r.rowCount && ev.plantilla && (ev.estado === 'POR_REVISAR' || ev.estado === 'GENERADO')) {
        await c.query('SAVEPOINT plantilla_pendiente')
        try { await c.query(Q.varLimpiar, [P, Y, claveR, ev.plantilla]); await c.query('RELEASE SAVEPOINT plantilla_pendiente') } catch (e) {
          await c.query('ROLLBACK TO SAVEPOINT plantilla_pendiente')
          if (!e || e.code !== '42703') throw e
        }
      }
      // Un recurso que termina (GENERADO/ERROR) solo avanza una corrida que ya existe; si no hay corrida es una publicación tras aprobar y no debe aparecer como «generando».
      if (ev.estado === 'GENERADO' || ev.estado === 'ERROR') await c.query(Q.pipeEjecucionTocarExistente, [P, Y, ev.etapa, eje, fecha])
      else await c.query(Q.pipeEjecucionTocar, [...base, fecha])
      return r.rowCount
    }
    case 'h5p_fin': {
      const plan = (await c.query(Q.pipeEjecucionPlan, [P, Y, ev.etapa, eje])).rows[0]?.plan
      await c.query(Q.pipeEjecucionFin, [...base, JSON.stringify(ev.resumen), fecha])
      if (plan && Array.isArray(plan.a_generar)) {
        const aGenerar = new Set()
        for (const g of plan.a_generar) aGenerar.add(await claveFila(c, P, Y, g.id, g.codigo))
        const sobrantes = (await c.query(Q.pipeRegenerarPendientes, [P, Y])).rows.map((f) => f.id).filter((id) => !aGenerar.has(id))
        if (sobrantes.length) await c.query(Q.pipeRegenerarRestaurar, [P, Y, sobrantes, 'No se regeneró: la corrida terminó sin procesarlo', fecha])
      }
      return 1
    }
    default:
      return null
  }
}

// Cada aviso va en su propia transacción: el aviso queda registrado y aplicado, o ninguna de las dos cosas (y n8n reintenta).
async function procesar(ev) {
  const ahora = new Date()
  const f = new Date(ev.fecha_evento)
  const fecha = (f.getTime() > ahora.getTime() + 5 * 60 * 1000 ? ahora : f).toISOString() // un reloj adelantado no puede bloquear los avisos siguientes
  const sec = ev.secuencia ?? 0
  let dueno = null, origen = null
  const salida = {}
  const res = await conTransaccion(async (c) => {
    const o = await resolverOrigen(c, ev)
    let resultado = 'aplicado'
    let motivo = null
    if (!o) { resultado = 'huerfano'; motivo = 'sin_trabajo'; console.warn('[avisos] huérfano: ' + ev.evento + ' sin trabajo conocido (trabajo_id ' + (ev.trabajo_id || '-') + ', origen_trabajo_id ' + (ev.origen_trabajo_id || '-') + ')') }
    else if (ev.proyecto_id && ev.proyecto_id !== o.proyecto_id) { resultado = 'rechazado'; motivo = 'proyecto_distinto' }
    const ins = await c.query(Q.pipeEventoInsertar, [ev.evento_id, ev.evento, ev.etapa, ev.trabajo_id || null, ev.origen_trabajo_id || null, ev.ejecucion_id || null,
      o ? o.propietario_id : null, o ? o.proyecto_id : null, ev.secuencia ?? null, fecha, resultado, motivo, JSON.stringify(resumir(ev))])
    if (!ins.rowCount) return { tipo: 'duplicado' } // ya recibido: un reintento de n8n no cambia nada
    if (resultado !== 'aplicado') return { tipo: resultado, motivo }
    const cambios = await aplicar(c, ev, o, fecha, sec, salida)
    if (cambios === 0) {
      await c.query(Q.pipeEventoResultado, [ev.evento_id, 'ignorado_antiguo', 'mas_antiguo_que_lo_guardado'])
      return { tipo: 'ignorado' }
    }
    origen = o
    if (ev.evento === 'h5p_fin') dueno = { propietarioId: o.propietario_id, proyectoId: o.proyecto_id }
    return { tipo: 'aplicado' }
  })
  // Trazabilidad del curso: cuándo terminó n8n las matrices y cada tanda de recursos.
  if (res.tipo === 'aplicado' && ev.evento === 'matrices_fin') {
    const de = (mal) => ev.resultados.filter((x) => (x.resultado === 'error') === mal).map((x) => x.unidad).sort((a, b) => a - b)
    trazar(origen.propietario_id, origen.proyecto_id, 'matrices_listas', null, { datos: { unidades: de(false), errores: de(true) } })
  }
  if (res.tipo === 'aplicado' && ev.evento === 'h5p_fin' && ev.resumen.generados + ev.resumen.errores > 0) trazar(origen.propietario_id, origen.proyecto_id, 'recursos_listos', null, { datos: { generados: ev.resumen.generados, errores: ev.resumen.errores } })
  // Fuera de la transacción del aviso: si había recursos esperando en la cola de «regenerar», se lanza otra corrida.
  if (dueno && res.tipo === 'aplicado') setImmediate(() => import('./lanzar.js').then((m) => m.drenarColaRegenerar(dueno)).catch((e) => console.error('[cola-regenerar] ' + ((e && e.message) || e))))
  // Imágenes viejas del bucket (solo si el aviso se aplicó y la transacción cerró bien): se piden borrar sin esperar y sin que un fallo afecte al aviso.
  if (res.tipo === 'aplicado' && salida.borrar && salida.borrar.length) setImmediate(() => borrarImagenes(salida.borrar).catch((e) => console.error('[imagenes] ' + ((e && e.message) || e))))
  return res
}

rutasEventosN8n.post('/eventos', limiteAvisos, async (req, res, next) => {
  try {
    if (!config.n8nEventosSecreto) return res.status(503).json({ error: 'El receptor de avisos no está configurado' })
    if (!firmaValida(req)) {
      console.warn('[avisos] rechazado 401: firma o fecha no válidas (cabecera de fecha: ' + (req.get('x-praxia-fecha') || 'ausente') + ', firma: ' + (req.get('x-praxia-firma') ? 'presente' : 'ausente') + ')')
      return res.status(401).json({ error: 'Firma o fecha no válidas' })
    }
    const cuerpo = req.body
    const lista = cuerpo && Array.isArray(cuerpo.eventos) ? cuerpo.eventos : cuerpo && typeof cuerpo === 'object' ? [cuerpo] : []
    if (!lista.length || lista.length > MAX_AVISOS) return res.status(400).json({ error: 'Envíe un aviso o entre 1 y ' + MAX_AVISOS + ' en «eventos»' })
    const avisos = []
    for (const [i, bruto] of lista.entries()) {
      const r = Evento.safeParse(bruto)
      if (!r.success) {
        const problemas = r.error.issues.slice(0, 3).map((x) => x.path.join('.') + ': ' + x.message)
        console.warn('[avisos] rechazado 400: aviso no válido (' + (bruto && bruto.evento) + '): ' + problemas.join(' | '))
        return res.status(400).json({ error: 'Aviso no válido', indice: i, problemas }) // contrato mal armado: no se guarda nada ni conviene reintentar
      }
      avisos.push(r.data)
    }
    const cuenta = { aplicados: 0, duplicados: 0, ignorados: 0, huerfanos: 0 }
    const rechazados = []
    for (const ev of avisos) {
      const r = await procesar(ev)
      if (r.tipo === 'aplicado') cuenta.aplicados++
      else if (r.tipo === 'duplicado') cuenta.duplicados++
      else if (r.tipo === 'ignorado') cuenta.ignorados++
      else if (r.tipo === 'huerfano') cuenta.huerfanos++
      else if (r.tipo === 'rechazado') rechazados.push({ evento_id: ev.evento_id, motivo: r.motivo })
    }
    const soloHuerfanos = cuenta.huerfanos > 0 && cuenta.aplicados + cuenta.duplicados + cuenta.ignorados === 0 && !rechazados.length
    res.status(soloHuerfanos ? 202 : 200).json({ ok: true, ...cuenta, rechazados, ...(soloHuerfanos ? { huerfano: true } : {}) })
  } catch (e) { next(e) }
})

// Origen de un trabajo que Praxia lanza: así cualquier aviso posterior de la cadena (aunque llegue semanas después, cuando el trabajo ya se
// recogió y se borró) se atribuye a la persona y al curso correctos.
export const registrarOrigen = ({ trabajoId, propietarioId, proyectoId, carpeta = null, etapa, unidad = null }) =>
  sinUsuario(Q.pipeOrigenGuardar, [trabajoId, propietarioId, proyectoId, carpeta, etapa, unidad])

export async function limpiarPipeline() {
  await sinUsuario(Q.pipeEventosLimpiar, [])
  await sinUsuario(Q.pipeOrigenLimpiar, [])
}
