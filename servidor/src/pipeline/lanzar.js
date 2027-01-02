// Fases 2 y 3 del pipeline: lanzar desde Praxia la generación de matrices (A: «las que faltan», B: «volver a generar») y la de H5P.
// El navegador nunca llama a n8n: lo hace el servidor. n8n responde enseguida (ack) y el resultado llega después por avisos firmados
// (src/pipeline/eventos.js), así que aquí solo se valida, se anota el origen del trabajo y se entrega la orden.
//   POST /api/proyectos/:id/pipeline/matrices   { unidades: [1,2], forzar: false }                      →   202 { trabajo_id }
//   POST /api/proyectos/:id/pipeline/h5p        { unidades?: [1], reintentarErrores?: bool }   (maximo es opcional: lo define n8n)  →   202 { trabajo_id, ejecucion_id? }
import { separarTextos } from './textos-plantilla.js'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { config } from '../config.js'
import { conTransaccion, conUsuario, sinUsuario } from '../db.js'
import { Q, QAprobarActividad } from '../consultas.js'
import { publicar } from '../guiones/rutas.js'
import { esUrlImagen } from './eventos.js'
import { cargarEntregables, actividadSeparada } from './entregables.js'
import { asegurarAsignacion, ErrorPropio, urlPreparacion } from './preparacion.js'
import { excepcionDe } from './sin-plantillas.js'
import { conVozUrl, prepararVoces, vozDe } from './voz.js'
import { carpetaCurso } from '../carpetas-s3.js'
import { ordenarAntesDePublicar } from '../orden-s3.js'
import { guardarHtmlS3 } from './html-s3.js'
import { esVideo } from '../videos/servicio.js'
import { actividadesDeVideo, conActividadDeVideo, estadoActividad, itemDeVideo, ordenDeVideo, porGenerarDeVideo, rotuloActividad, soloActividad } from './actividad-video.js'
import { esperarTurno } from './turno-publicar.js'

const RE_CARPETA = /^https:\/\/drive\.google\.com\/drive\/(?:u\/\d+\/)?folders\/[A-Za-z0-9_-]+/
const RE_CODIGO = /^U\d{1,3}-(?:T\d{1,3}-R\d{1,3}|PRES)$/
const LISTAS = ['creada', 'omitida', 'reemplazada', 'actualizada'] // estados de una matriz que ya se puede usar

// Las direcciones de los webhooks las guarda el administrador en «Conexión n8n» (tabla configuracion); si no hay una guardada ahí,
// se usa la del .env (N8N_MATRICES_URL / N8N_H5P_URL). Vacío = esa función queda desactivada.
async function urlConfigurada(clave, respaldo) {
  const f = (await sinUsuario(Q.configLeer, [[clave]])).rows[0]
  return (f && f.valor) || respaldo || ''
}
export const urlMatrices = () => urlConfigurada('n8n.matrices', config.n8nMatricesUrl)
export const urlH5p = () => urlConfigurada('n8n.h5p', config.n8nH5pUrl)
export const urlPublicar = () => urlConfigurada('n8n.publicar', config.n8nPublicarUrl)

const Unidades = z.array(z.number().int().min(1).max(200)).min(1).max(50)
export const EsquemaLanzarMatrices = z.object({ unidades: Unidades, forzar: z.boolean().default(false), conservar: z.boolean().default(false) }).strict()
// Regenerar por partes: ítem objeto {codigo, partes?, imagenes?}. Una ruta es «a.b[2].c», «actividad:a.b[2].c» o IMAGEN_EJEMPLO (la imagen principal).
export const PARTES_REGENERAR = ['recurso', 'imagenes', 'actividad', 'bibliografia']
const RE_RUTA = /^(?:actividad:)?[A-Za-z_][A-Za-z0-9_-]{0,60}(?:\[\d{1,4}\])*(?:\.[A-Za-z_][A-Za-z0-9_-]{0,60}(?:\[\d{1,4}\])*){0,9}$/
const RutaImagen = z.string().max(200).refine((x) => x === 'IMAGEN_EJEMPLO' || RE_RUTA.test(x), 'ruta de imagen no válida')
const ItemRegenerar = z.object({
  codigo: z.string().regex(RE_CODIGO),
  partes: z.array(z.enum(PARTES_REGENERAR)).min(1).max(4).optional(),
  imagenes: z.array(RutaImagen).min(1).max(50).optional()
}).strict().refine((x) => !x.imagenes || (x.partes && x.partes.includes('imagenes')), { message: 'imagenes exige la parte «imagenes»' })
const union = (a, b) => [...new Set([...(a || []), ...(b || [])])]
// Lista de strings/objetos → un ítem por código ({codigo, partes|null (= todo), imagenes|null}); si un código viene repetido se combinan (todo gana; si no, unión).
export function normalizarRegenerar(lista) {
  const m = new Map()
  for (const x of lista || []) {
    const it = typeof x === 'string' ? { codigo: x, partes: null, imagenes: null } : { codigo: x.codigo, partes: x.partes ? [...new Set(x.partes)] : null, imagenes: x.imagenes ? [...new Set(x.imagenes)] : null }
    const a = m.get(it.codigo)
    if (!a) { m.set(it.codigo, it); continue }
    if (!a.partes || !it.partes) { a.partes = null; a.imagenes = null; continue }
    a.partes = union(a.partes, it.partes)
    a.imagenes = a.imagenes && it.imagenes ? union(a.imagenes, it.imagenes) : (a.imagenes || it.imagenes) // «solo las que faltan» + lista: se conserva la lista
  }
  return [...m.values()]
}
export const codigosDeRegenerar = (lista) => (lista || []).map((x) => (typeof x === 'string' ? x : x.codigo))
// ¿La ruta de imagen existe (como texto) en lo vigente de la fila? IMAGEN_EJEMPLO es la imagen principal y siempre es válida (la de la actividad, si hay actividad); «actividad:» mira el contenido de la actividad.
function rutaImagenExiste(f, ruta) {
  if (ruta === 'IMAGEN_EJEMPLO') return true
  const act = ruta.startsWith('actividad:')
  let v = act ? f && f.actividad && f.actividad.contenido : f && f.contenido
  if (ruta === 'actividad:IMAGEN_EJEMPLO') return !!v
  for (const k of (act ? ruta.slice(10) : ruta).replace(/\[(\d+)\]/g, '.$1').split('.').filter(Boolean)) {
    if (v === null || typeof v !== 'object' || !Object.prototype.hasOwnProperty.call(v, k)) return false
    v = v[k]
  }
  return typeof v === 'string'
}
const parteDe = (p) => (p && typeof p === 'object' ? { plantilla: p.plantilla, contenido: separarTextos(p.contenido).resto } : null)

export const EsquemaLanzarH5p = z.object({
  maximo: z.number().int().min(1).max(200).optional(), // opcional: cuántos recursos tiene la corrida como tope. Praxia ya no lo pide; lo define n8n
  unidades: Unidades.optional(),
  reintentarErrores: z.boolean().default(false),
  regenerar: z.array(z.union([z.string().regex(RE_CODIGO), ItemRegenerar])).min(1).max(200).optional() // códigos de posición (o {codigo, partes, imagenes}) de recursos ya creados que se vuelven a generar
}).strict()

export const EsquemaQuitarCola = z.object({ codigos: z.array(z.string().regex(RE_CODIGO)).min(1).max(200) }).strict()

// En pruebas locales (túnel): la dirección pública de esta Praxia, para que n8n le responda a ella y no a producción. Sin ella, no se envía nada.
const enlacePublico = () => (config.praxiaUrlPublica ? { praxia_url: config.praxiaUrlPublica } : {})
const falla = (codigo, error, extra = {}) => ({ codigo, cuerpo: { error, ...extra } })

const texto = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '')
// Lo que n8n necesita de cada unidad para armar su matriz: la formación y los guiones ya generados (de lo que Praxia guardó del flujo de guiones).
// «asignaciones»: las variantes de plantilla que Praxia eligió para los recursos de esta unidad (código «U1-T2-R3» → plantilla), para que la matriz diga qué plantilla usa cada recurso.
// «deExcepcion»: la formación de un curso que pasa sin plantillas; manda sobre la de sus guiones, que pueden traer la que decía el Syllabus.
function detalleUnidad(datos, numero, asignadas = [], deExcepcion = '') {
  const archivos = ((((datos || {}).guionesUnidad || {})[numero] || {}).archivos) || []
  const lista = Array.isArray(archivos) ? archivos : []
  const guiones = []
  for (const a of lista.slice(0, 200)) {
    let url = ''
    try { const u = new URL(texto(a && a.url, 600)); if (u.protocol === 'https:') url = u.href } catch { /* sin enlace */ }
    if (!url) continue
    const tema = Number.parseInt(a.tema, 10)
    guiones.push({ tema: Number.isFinite(tema) ? tema : null, nombre: texto(a.nombre, 300), url })
  }
  const info = (datos && datos.info) || {}
  const delGuion = lista.map((a) => texto(a && a.info && a.info.nivel, 120)).find(Boolean)
  const formacion = deExcepcion || delGuion || texto(info.nivel, 120) || texto(info.nivel_de_formacion, 120)
  const asignaciones = asignadas.filter((f) => f.estado === 'asignada' && f.plantilla).map((f) => ({ codigo: f.codigo, categoria: f.categoria, id_catalogo: f.id_catalogo || null, formacion: f.formacion, plantilla: f.plantilla }))
  return { numero, formacion, guiones, asignaciones }
}

// Valida que el curso sea de la persona y tenga carpeta; devuelve { datos, carpeta } o una falla.
export async function leerCurso(usuario, proyectoId) {
  // El curso se lee con la sesión de la persona: la política de filas (RLS) garantiza que sea suyo.
  const f = (await conUsuario(usuario, (cx) => cx.query(Q.pipeProyectoDatos, [usuario.id, proyectoId]))).rows[0]
  if (!f) return falla(404, 'No se encontró el curso.')
  const datos = f.datos || {}
  const carpeta = String(datos.carpetaUrl || '')
  if (!RE_CARPETA.test(carpeta)) return falla(400, 'El curso no tiene una carpeta de Drive válida.')
  return { datos, carpeta }
}

// Una sola generación a la vez por curso y etapa. La comprobación y el registro del origen van juntos bajo un candado para que dos
// clics seguidos (o dos pestañas) no lancen dos veces. Devuelve el id del trabajo o null si ya había una en curso.
async function reservar({ usuarioId, proyectoId, carpeta, etapa, unidad }) {
  const trabajoId = randomUUID()
  const ocupado = await conTransaccion(async (c) => {
    await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['pipeline-' + etapa + ':' + usuarioId + ':' + proyectoId])
    if ((await c.query(Q.pipeEnCurso, [usuarioId, proyectoId, etapa])).rows.length) return true
    await c.query(Q.pipeOrigenGuardar, [trabajoId, usuarioId, proyectoId, carpeta, etapa, unidad])
    return false
  })
  return ocupado ? null : trabajoId
}

// Matrices: se reserva por UNIDAD (17-12-2026, Roger: varias unidades del mismo curso por separado, sin esperar a que termine la otra).
// Devuelve { trabajoId } o { ocupadas: [n…] } con las pedidas que ya se están generando. El candado de la transacción evita que dos pedidos se crucen.
async function reservarMatrices({ usuarioId, proyectoId, carpeta, unidades }) {
  const trabajoId = randomUUID()
  return conTransaccion(async (c) => {
    await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['pipeline-matrices:' + usuarioId + ':' + proyectoId])
    const filas = (await c.query(Q.pipeMatricesOcupadas, [usuarioId, proyectoId])).rows
    const todas = filas.some((f) => f.unidad == null)
    const ocupadas = todas ? unidades.slice() : unidades.filter((u) => filas.some((f) => Number(f.unidad) === u))
    if (ocupadas.length) return { ocupadas }
    await c.query(Q.pipeOrigenGuardar, [trabajoId, usuarioId, proyectoId, carpeta, 'matrices', unidades.length === 1 ? unidades[0] : null])
    return { trabajoId }
  })
}

// Entrega la orden a n8n. n8n solo confirma que la recibió (o, en H5P, que ya planificó); el resultado llega por avisos.
async function entregar({ url, cuerpo, minutos, trabajoId, publicarFn, nombre }) {
  const olvidar = () => sinUsuario(Q.pipeOrigenBorrar, [trabajoId]).catch(() => {})
  try {
    const r = await publicarFn(url, cuerpo, minutos)
    if (r.estado === 409) { await olvidar(); return falla(409, 'Ya hay una generación en curso (' + nombre + ') en la carpeta de este curso. Espere a que termine.', { ya: true }) }
    if (r.estado === 400) {
      await olvidar()
      let motivo = ''
      // n8n responde { ok:false, errores:[...] } cuando la orden no pasa su validación.
      try { const j = JSON.parse(r.texto); motivo = texto(j.error || j.motivo || j.message || j.mensaje || (Array.isArray(j.errores) ? j.errores.join('; ') : ''), 300) } catch { motivo = texto(String(r.texto || '').replace(/\s+/g, ' '), 300) }
      return falla(400, 'El generador rechazó la orden' + (motivo ? ': ' + motivo : '.'))
    }
    if (r.estado < 200 || r.estado >= 300) { await olvidar(); return falla(502, 'El generador no aceptó la orden (código ' + r.estado + '). Inténtelo de nuevo en unos minutos; si vuelve a fallar, avise a la administración de la plataforma.') }
    let ack = null
    try { ack = JSON.parse(r.texto) } catch { /* el ack puede venir sin cuerpo */ }
    return { codigo: 202, ack }
  } catch (e) {
    await olvidar()
    console.error('[pipeline] n8n no respondió:', (e && (e.code || e.message)) || 'error')
    return falla(502, 'El generador no respondió. Inténtelo de nuevo en unos minutos; si vuelve a fallar, avise a la administración de la plataforma.')
  }
}

// Recursos «con actividad» (id_catalogo …-A) cuya actividad U#-T#-A# no quedó asignada (la preparación la dejó fuera): la matriz saldría sin «Actividad usada».
export function actividadesSinAsignar(filas) {
  const codigos = new Set((filas || []).map((f) => f.codigo))
  return (filas || []).filter((f) => /-R\d+$/.test(f.codigo || '') && /-A$/.test(f.id_catalogo || '') && !codigos.has(f.codigo.replace(/-R(\d+)$/, '-A$1'))).map((f) => f.codigo)
}

// Devuelve { codigo, cuerpo } listo para responder. «publicarFn» solo se cambia en las pruebas.
export async function lanzarMatrices({ usuario, proyectoId, unidades, forzar, conservar = false, alertas: alertasPrevias = [], publicarFn = publicar }) {
  if (conservar) forzar = false // conservar manda: n8n ignora forzar y no toca la matriz existente
  const url = await urlMatrices()
  if (!url) return falla(503, 'La generación de matrices no está configurada en el servidor.')
  const curso = await leerCurso(usuario, proyectoId)
  if (curso.codigo) return curso
  // Reemplazar una matriz con H5P generándose (22-12-2026): la corrida sigue escribiendo en la hoja anterior (ya en la papelera) y la matriz nueva
  // devuelve TODOS los recursos de la unidad a PENDIENTE, también los que esa corrida ya terminó. Se espera a que acabe.
  if (forzar && (await sinUsuario(Q.pipeEnCurso, [usuario.id, proyectoId, 'h5p'])).rows.length) {
    return falla(409, 'Se están generando los recursos H5P de este curso. Espere a que termine para volver a generar la matriz: si la reemplaza ahora, los recursos que se están generando quedan en la matriz anterior y vuelven a «Por generar».', { h5p_en_curso: true })
  }
  const aprobadas = new Set(((curso.datos.syllabus && curso.datos.syllabus.documentos) || []).filter((d) => d && d.aprobado).map((d) => Number(d.unidad)))
  const pedidas = [...new Set(unidades)].sort((a, b) => a - b)
  const sin = pedidas.filter((u) => !aprobadas.has(u))
  if (sin.length) return falla(400, 'Estas unidades no existen o no están aprobadas: ' + sin.join(', ') + '.')
  // Antes de armar la matriz, cada unidad debe tener sus plantillas asignadas: si falta algo, corre la preparación del curso
  // (la misma de «Crear los guiones»). Si no logra asignarlas, no se arma una matriz sin «Plantilla usada» (17-12-2026: un curso
  // cuyos guiones no pasaron por la preparación salía con la matriz incompleta y n8n no generaba ningún H5P). Con «conservar»
  // ya la corrió «Actualizar actividades asignadas».
  // Un curso que pasa sin plantillas (sin-plantillas.js) no se prepara: su matriz se arma igual y no hay actividades «sin asignar» de las que avisar.
  const excepcion = await excepcionDe(usuario.id, proyectoId)
  const alertas = [...alertasPrevias]
  let repreparado = Boolean(excepcion)
  if (!conservar) {
    for (const n of pedidas) {
      // Si hay recursos «con actividad» sin su actividad asignada, la preparación se vuelve a correr (sin forzar: lo asignado no se toca)
      // para que pida las que antes quedaron fuera; si no, solo corre cuando falta alguna plantilla.
      // Una sola vez por pedido: la preparación cubre todas las unidades del curso.
      let siempre = false
      if (!repreparado) try { siempre = actividadesSinAsignar((await sinUsuario(Q.asignConsultar, [usuario.id, proyectoId, n, null])).rows).length > 0 } catch { /* sin la tabla: como antes */ }
      if (siempre) repreparado = true
      try { const a = await asegurarAsignacion({ usuario, proyectoId, unidad: n, siempre, publicarFn }); if (a && a.alertas) alertas.push(...a.alertas); if (a && a.preparo) repreparado = true } catch (e) {
        if (e instanceof ErrorPropio) return falla(409, 'No se generó la matriz: ' + e.message, { preparacion: 'error' })
        throw e
      }
    }
  }
  const detalle = []
  for (const n of pedidas) {
    let filas = []
    try { filas = (await sinUsuario(Q.asignConsultar, [usuario.id, proyectoId, n, null])).rows } catch { /* sin la tabla de asignaciones: la matriz se arma sin plantillas */ }
    detalle.push(detalleUnidad(curso.datos, n, filas, excepcion ? excepcion.nombre : ''))
    const sinAct = excepcion ? [] : actividadesSinAsignar(filas)
    if (sinAct.length) alertas.unshift('Unidad ' + n + ': ' + sinAct.length + (sinAct.length === 1 ? ' recurso con actividad quedó' : ' recursos con actividad quedaron') + ' sin actividad asignada (' + sinAct.slice(0, 8).join(', ') + (sinAct.length > 8 ? '…' : '') + '). Revise el nombre de la actividad en la estructura de la unidad y en la hoja ACTIVIDADES_AUTOAPRENDIZAJE, y use «Actualizar actividades asignadas».')
  }
  const sinGuiones = detalle.filter((d) => !d.guiones.length).map((d) => d.numero)
  if (sinGuiones.length) return falla(400, 'Estas unidades todavía no tienen guiones generados, y la matriz se arma con ellos: ' + sinGuiones.join(', ') + '.')

  const reserva = await reservarMatrices({ usuarioId: usuario.id, proyectoId, carpeta: curso.carpeta, unidades: pedidas })
  if (reserva.ocupadas) return falla(409, 'Ya se está generando ' + (reserva.ocupadas.length === 1 ? 'la matriz de la Unidad ' + reserva.ocupadas[0] : 'las matrices de las unidades ' + reserva.ocupadas.join(', ')) + '. Espere a que termine' + (reserva.ocupadas.length === 1 ? '' : 'n') + '; las demás unidades se pueden pedir.', { ya: true, unidades: reserva.ocupadas })
  const trabajoId = reserva.trabajoId
  // Dos minutos son de sobra para que n8n confirme que recibió la orden.
  const r = await entregar({ url, minutos: 2, trabajoId, publicarFn, nombre: 'matrices',
    cuerpo: { trabajo_id: trabajoId, proyecto_id: proyectoId, carpeta_raiz: curso.carpeta, unidades: pedidas, unidades_detalle: detalle, forzar, ...(conservar ? { conservar: true } : {}), ...enlacePublico() } })
  if (r.codigo !== 202) return r
  const ejecucion = r.ack && typeof r.ack.ejecucion_id === 'string' ? r.ack.ejecucion_id.slice(0, 100) : undefined
  return { codigo: 202, cuerpo: { trabajo_id: trabajoId, unidades: pedidas, forzar, conservar, ...(ejecucion ? { ejecucion_id: ejecucion } : {}), ...(alertas.length ? { avisos: [...new Set(alertas)].slice(0, 12) } : {}) } }
}

export async function lanzarH5p({ usuario, proyectoId, maximo, unidades, reintentarErrores, regenerar, encolar = false, pedidoPor = null, publicarFn = publicar }) {
  const url = await urlH5p()
  if (!url) return falla(503, 'La generación de H5P no está configurada en el servidor.')
  const curso = await leerCurso(usuario, proyectoId)
  if (curso.codigo) return curso
  const excepcion = await excepcionDe(usuario.id, proyectoId)

  // Regenerar: solo filas ya creadas del curso, por revisar / generadas / con error y con plantilla asignada (la plantilla nunca cambia). La actividad de un video
  // (actividad-video.js) se pide siempre por aquí, también la primera vez: vale pendiente y sin plantilla del recurso. En un curso sin plantillas, también el recurso al que se
  // le acaba de elegir su diseño: la hoja no lo tiene y una corrida normal lo saltaría.
  let codigosReg = null
  let filasReg = []
  let itemsReg = []
  const deVideo = new Map() // código → fila de video cuya actividad se pide
  if (regenerar && regenerar.length) {
    itemsReg = normalizarRegenerar(regenerar)
    codigosReg = itemsReg.map((x) => x.codigo)
    filasReg = (await sinUsuario(Q.pipeRegenerarLeer, [usuario.id, proyectoId, codigosReg])).rows
    const porCodigo = new Map(filasReg.map((f) => [f.codigo, f]))
    for (const f of filasReg) if (conActividadDeVideo(f)) deVideo.set(f.codigo, f)
    const elegido = (f) => Boolean(excepcion && f.plantillaPendiente && (['PENDIENTE', 'ERROR'].includes(f.estado) || f.vencida))
    const sePuede = (f) => (deVideo.has(f.codigo) ? estadoActividad(f) !== 'EN_PROCESO' || f.vencida : elegido(f) || ((['POR_REVISAR', 'GENERADO', 'ERROR'].includes(f.estado) || f.vencida) && f.plantilla))
    const invalidos = codigosReg.filter((c) => { const f = porCodigo.get(c); return !f || !sePuede(f) })
    if (invalidos.length) return falla(409, 'No se pueden regenerar estos recursos (no existen en el curso, siguen pendientes o en proceso, o no tienen plantilla): ' + invalidos.join(', ') + '.', { invalidos })
    // Variante cambiada (plantilla_pendiente): la hoja aún tiene la anterior, así que el ítem va COMPLETO y con la plantilla ({codigo, plantilla}): con otra plantilla cambia la estructura
    // del contenido, no se puede regenerar por partes ni conservar contenido o imágenes. Vale también para lo que venía por partes o desde la cola.
    const pendiente = new Map(filasReg.filter((f) => f.plantillaPendiente).map((f) => [f.codigo, f.plantillaPendiente]))
    if (pendiente.size) itemsReg = itemsReg.map((x) => (pendiente.has(x.codigo) ? { codigo: x.codigo, partes: null, imagenes: null, plantilla: pendiente.get(x.codigo) } : x))
    if (deVideo.size) {
      itemsReg = itemsReg.map((x) => (deVideo.has(x.codigo) ? itemDeVideo(x) : x))
      const sinElegir = itemsReg.filter((x) => deVideo.has(x.codigo) && x.partes[0] === 'imagenes' && !x.imagenes).map((x) => x.codigo)
      if (sinElegir.length) return falla(400, 'Elija cuáles imágenes de la actividad se vuelven a generar: ' + sinElegir.join(', ') + '.')
    }
    const conImg = itemsReg.filter((x) => x.imagenes)
    if (conImg.length) {
      const vig = new Map((await sinUsuario(Q.pipeRegenerarActual, [usuario.id, proyectoId, conImg.map((x) => x.codigo)])).rows.map((f) => [f.codigo, f]))
      const malas = conImg.flatMap((x) => x.imagenes.filter((r) => !rutaImagenExiste(vig.get(x.codigo), r)).map((r) => x.codigo + ': ' + r))
      if (malas.length) return falla(400, 'Estas imágenes no existen en el contenido vigente: ' + malas.slice(0, 5).join(', ') + '.')
    }
    unidades = [...new Set(filasReg.map((f) => f.unidad).filter((u) => Number.isInteger(u)))].sort((a, b) => a - b)
    if (!unidades.length) unidades = undefined
  }

  // Solo se puede generar H5P de unidades que ya tienen su matriz.
  const listas = new Set((await sinUsuario(Q.pipeLeerMatrices, [usuario.id, proyectoId])).rows.filter((m) => LISTAS.includes(m.estado)).map((m) => m.unidad))
  if (!listas.size) return falla(409, 'Primero genere las matrices del curso: todavía no hay ninguna lista.')
  let pedidas = null
  if (unidades) {
    pedidas = [...new Set(unidades)].sort((a, b) => a - b)
    const sin = pedidas.filter((u) => !listas.has(u))
    if (sin.length) return falla(400, 'Estas unidades no tienen una matriz lista: ' + sin.join(', ') + '.')
  }

  // «Generar» incluye las actividades de los videos de esas unidades. n8n solo las hace por «regenerar»: esperan en la cola a que termine esta corrida y, si ya no
  // queda ningún H5P por generar, salen de una vez.
  let actividades = []
  if (!codigosReg) {
    const deUnidades = pedidas || [...listas]
    actividades = (await actividadesDeVideo(usuario.id, proyectoId, deUnidades)).filter((f) => porGenerarDeVideo(f, reintentarErrores) && (!excepcion || f.actividadAsignada)).map((f) => f.codigo)
    if (excepcion) { // sin plantillas: solo lo que ya tiene su diseño elegido, y por «regenerar»
      const elegidos = [...(await sinUsuario(Q.sinPlantillasPorGenerar, [usuario.id, proyectoId, deUnidades, reintentarErrores === true])).rows.map((f) => f.codigo), ...actividades]
      if (!elegidos.length) return falla(409, 'Este curso pasa sin plantillas: cada recurso se genera cuando se le elige la suya, y ahora no hay ninguno por generar con la plantilla elegida.', { sin_diseno: true })
      return lanzarH5p({ usuario, proyectoId, regenerar: elegidos, encolar: true, pedidoPor, publicarFn })
    }
    if (actividades.length && !(await sinUsuario(Q.actVideoHayH5p, [usuario.id, proyectoId, deUnidades, reintentarErrores === true])).rows[0].hay) {
      return lanzarH5p({ usuario, proyectoId, regenerar: actividades, encolar: true, pedidoPor, publicarFn })
    }
  }

  // Con una corrida en curso: pedir «regenerar» (encolar) no falla, deja los códigos esperando al aviso h5p_fin.
  const ocupado = async () => {
    if (!(codigosReg && encolar)) return falla(409, 'Ya se están generando los recursos H5P de este curso. Espere a que termine.', { ya: true })
    await sinUsuario(Q.colaAgregar, [usuario.id, proyectoId, JSON.stringify(itemsReg), pedidoPor || usuario.id])
    const n = (await sinUsuario(Q.colaListar, [usuario.id, proyectoId])).rows.length
    return { codigo: 202, cuerpo: { encolado: true, en_cola: n, regenerar: codigosReg } }
  }
  const trabajoId = await reservar({ usuarioId: usuario.id, proyectoId, carpeta: curso.carpeta, etapa: 'h5p', unidad: pedidas && pedidas.length === 1 ? pedidas[0] : null })
  if (!trabajoId) return ocupado()
  // Regenerar: las filas pasan a EN_PROCESO sin perder enlace, imagen, consumo ni contenido hasta que llegue el aviso nuevo.
  let ordenReg = null
  if (codigosReg) {
    const ids = filasReg.map((f) => f.id)
    // Ítems con partes: se manda lo vigente en Praxia (contenido editado incluido) para que n8n regenere solo esas partes; sin partes, el código como texto.
    const conPartes = itemsReg.filter((x) => x.partes).map((x) => x.codigo)
    const actuales = new Map(conPartes.length ? (await sinUsuario(Q.pipeRegenerarActual, [usuario.id, proyectoId, conPartes])).rows.map((f) => [f.codigo, f]) : [])
    const asignadaDe = new Map(filasReg.map((f) => [f.codigo, f.actividadAsignada]))
    ordenReg = itemsReg.map((x) => {
      if (deVideo.has(x.codigo)) return ordenDeVideo(x, deVideo.get(x.codigo).actividadAsignada, (actuales.get(x.codigo) || {}).actividad)
      // La actividad sale con la variante ASIGNADA en Praxia: la columna «Actividad usada» de la hoja puede tener la anterior (se cambió después de armar la matriz).
      // Si solo se rehacen imágenes u otra parte, manda la plantilla con la que está hecha la actividad vigente.
      const f = actuales.get(x.codigo) || {}
      const rehace = !x.partes || x.plantilla || x.partes.includes('actividad')
      const act = rehace ? asignadaDe.get(x.codigo) : f.actividad && f.actividad.plantilla
      const conAct = act ? { actividad_plantilla: act } : {}
      if (x.plantilla) return { codigo: x.codigo, plantilla: x.plantilla, ...conAct }
      if (!x.partes) return act ? { codigo: x.codigo, ...conAct } : x.codigo
      return { codigo: x.codigo, partes: x.partes, ...conAct, ...(x.imagenes ? { imagenes: x.imagenes } : {}),
        actual: { contenido: separarTextos(f.contenido).resto ?? null, actividad: parteDe(f.actividad), bibliografia: parteDe(f.bibliografia), imagen_url: f.imagenUrl || null, imagen_url_actividad: (f.actividad && f.actividad.imagen_url) || null } }
    })
    const idsVideo = [...deVideo.values()].map((f) => f.id)
    if (idsVideo.length) await sinUsuario(Q.actVideoMarcar, [usuario.id, proyectoId, idsVideo])
    if (idsVideo.length < ids.length) await sinUsuario(Q.pipeRegenerarMarcar, [usuario.id, proyectoId, ids.filter((id) => !idsVideo.includes(id))])
    // Para la pantalla: qué partes se regeneran (p. ej. solo la actividad entregable no debe verse como «regenerando el recurso»).
    const partesDe = new Map(itemsReg.map((x) => [x.codigo, x.partes && !x.plantilla ? x.partes : null]))
    await sinUsuario(Q.pipeRegenerarPartes, [usuario.id, proyectoId, ids, filasReg.map((f) => JSON.stringify(partesDe.get(f.codigo) ?? null))]).catch(() => { /* sin la columna (migración 039 pendiente) */ })
  }
  // El orquestador responde después de planificar (lee las matrices): se le da más margen que a una simple confirmación.
  // programa y curso: los de la carpeta del curso en el S3 (carpetas-s3.js); n8n solo los usa para la ruta de las imágenes.
  const s3 = await carpetaCurso(sinUsuario, usuario.id, proyectoId, curso.datos)
  const r = await entregar({ url, minutos: 5, trabajoId, publicarFn, nombre: 'recursos H5P',
    cuerpo: { trabajo_id: trabajoId, proyecto_id: proyectoId, carpeta_raiz: curso.carpeta, programa: s3.programa, curso: s3.curso, ...(maximo ? { maximo } : {}), ...(pedidas && !codigosReg ? { unidades: pedidas } : {}), ...(ordenReg ? { regenerar: ordenReg } : {}), reintentar_errores: reintentarErrores, ...enlacePublico() } })
  if (r.codigo !== 202) {
    if (codigosReg) await sinUsuario(Q.pipeRegenerarRevertir, [usuario.id, proyectoId, filasReg.map((f) => f.id), filasReg.map((f) => f.estado), filasReg.map((f) => f.actualizadoEn)]).catch(() => {})
    if (r.codigo === 409 && r.cuerpo.ya && codigosReg && encolar) return ocupado() // n8n tiene su propio bloqueo por carpeta
    return r
  }
  if (actividades.length) {
    try { await sinUsuario(Q.colaAgregar, [usuario.id, proyectoId, JSON.stringify(actividades.map((codigo) => ({ codigo, partes: ['actividad'] }))), pedidoPor || usuario.id]) } catch (e) {
      console.error('[cola-regenerar] ' + proyectoId + ': no se encolaron las actividades de los videos: ' + ((e && e.message) || e))
      actividades = [] // la corrida ya salió: quedan pendientes y se piden aparte
    }
  }
  const ejecucion = r.ack && typeof r.ack.ejecucion_id === 'string' ? r.ack.ejecucion_id.slice(0, 100) : undefined
  return { codigo: 202, cuerpo: { trabajo_id: trabajoId, ...(actividades.length ? { actividadesVideo: actividades.length } : {}), ...(maximo ? { maximo } : {}), ...(pedidas && !codigosReg ? { unidades: pedidas } : {}), ...(codigosReg ? { regenerar: codigosReg } : {}), reintentarErrores, ...(ejecucion ? { ejecucion_id: ejecucion } : {}) } }
}

// Revisión periódica (index.js, cada 5 minutos): la cola de un curso solo se lanzaba con el aviso h5p_fin; si la corrida se cortó (n8n se cayó
// a mitad de corrida, 21-12-2026) ese aviso nunca llega y la cola quedaba esperando para siempre. Aquí, cada curso con algo en cola y SIN corrida
// activa en Praxia (mismo criterio que al pedir: un evento en los últimos 15 min o una orden de los últimos 3 min) se drena como si hubiera llegado
// el aviso. Si n8n sigue ocupado (su propio bloqueo por carpeta) responde 409 y los códigos vuelven a la cola para la próxima revisión.
export async function revisarColasRegenerar({ publicarFn = publicar } = {}) {
  let cursos = []
  try { cursos = (await sinUsuario(Q.colaCursos)).rows } catch (e) { console.error('[cola-regenerar] no se pudo revisar la cola: ' + ((e && e.message) || e)); return 0 }
  let lanzados = 0
  for (const { propietarioId, proyectoId } of cursos) {
    try {
      if ((await sinUsuario(Q.pipeEnCurso, [propietarioId, proyectoId, 'h5p'])).rows.length) continue
      await drenarColaRegenerar({ propietarioId, proyectoId, publicarFn })
      lanzados++
    } catch (e) { console.error('[cola-regenerar] ' + proyectoId + ': ' + ((e && e.message) || e)) }
  }
  return lanzados
}

// Al terminar una corrida H5P (aviso h5p_fin): lanza una corrida nueva de «regenerar» con lo que esperaba en la cola (todos los códigos en cola; n8n los hace por lotes, uno tras otro, en la misma corrida).
// Nunca lanza errores: si falla, los códigos siguen en la cola y se registra.
export async function drenarColaRegenerar({ propietarioId, proyectoId, publicarFn = publicar }) {
  try {
    const cola = (await sinUsuario(Q.colaListar, [propietarioId, proyectoId])).rows
    if (!cola.length) return
    const usuario = { id: propietarioId, permisos: new Set(['proyectos.ver_propios']), roles: [] }
    let lote = []
    const vig = new Map((await sinUsuario(Q.pipeRegenerarActual, [propietarioId, proyectoId, cola.filter((e) => e.imagenes).map((e) => e.codigo)])).rows.map((f) => [f.codigo, f]))
    for (const e of cola) {
      const c = e.codigo
      if ((await sinUsuario(Q.corrAbiertasDeCodigos, [propietarioId, proyectoId, [c]])).rows.length) { await sinUsuario(Q.colaQuitar, [propietarioId, proyectoId, [c]]); continue } // corrección abierta: no se regenera
      if (e.partes && Array.isArray(e.imagenes)) { // rutas de imagen que ya no existen (el contenido cambió mientras esperaba): se descartan
        const ok = e.imagenes.filter((r) => rutaImagenExiste(vig.get(c), r))
        if (ok.length !== e.imagenes.length) console.error('[cola-regenerar] ' + c + ': se descartan rutas de imagen que ya no existen: ' + e.imagenes.filter((r) => !ok.includes(r)).join(', '))
        if (!ok.length) {
          const resto = e.partes.filter((x) => x !== 'imagenes')
          if (!resto.length) { await sinUsuario(Q.colaQuitar, [propietarioId, proyectoId, [c]]); continue }
          lote.push({ codigo: c, partes: resto }); continue
        }
        e.imagenes = ok
      }
      lote.push(e.partes ? { codigo: c, partes: e.partes, ...(e.imagenes ? { imagenes: e.imagenes } : {}) } : c) // el «actual» se arma al enviar
    }
    // Se reclaman los códigos de forma atómica (DELETE ... RETURNING): lo que alguien quitó de la cola mientras tanto ya no se lanza,
    // y quien intente cancelar después recibe «noEstaban». Si el lanzamiento falla, lo reclamado vuelve a la cola.
    const cod = (x) => (typeof x === 'string' ? x : x.codigo)
    const reclamados = new Set((await sinUsuario(Q.colaReclamar, [propietarioId, proyectoId, lote.map(cod)])).rows.map((f) => f.codigo))
    lote = lote.filter((x) => reclamados.has(cod(x)))
    const devolver = async (items) => { if (items.length) await sinUsuario(Q.colaAgregar, [propietarioId, proyectoId, JSON.stringify(items.map((x) => (typeof x === 'string' ? { codigo: x } : x))), propietarioId]).catch(() => {}) }
    for (let intento = 0; intento < 2 && lote.length; intento++) {
      const r = await lanzarH5p({ usuario, proyectoId, regenerar: lote, reintentarErrores: false, publicarFn })
      if (r.codigo === 202) return
      const invalidos = r.codigo === 409 && Array.isArray(r.cuerpo.invalidos) ? r.cuerpo.invalidos : null
      if (!invalidos) { console.error('[cola-regenerar] no se pudo lanzar (' + r.codigo + '): ' + (r.cuerpo.error || '')); await devolver(lote); return }
      lote = lote.filter((x) => !invalidos.includes(cod(x))) // los inválidos ya no se pueden regenerar (cambiaron de estado): se descartan
    }
    await devolver(lote)
  } catch (e) { console.error('[cola-regenerar] error: ' + ((e && e.message) || e)) }
}

// Cuerpo que entiende el servicio de plantillas (publicar y descargar): plantilla y contenido, imagen principal si es válida y las partes guardadas.
// El enlace de la voz de la indicación (fila.voz, ver voz.js) va como contenido.voz_url en una COPIA del contenido de cada parte (la bibliografía nunca lleva voz).
export function cuerpoServicioH5p(f) {
  return {
    plantilla: f.plantilla, contenido: conVozUrl(f.contenido, ...vozDe(f.voz, 'recurso')),
    ...(esUrlImagen(f.imagenUrl) ? { imagen_url: f.imagenUrl } : {}),
    ...(f.actividad ? { actividad: { plantilla: f.actividad.plantilla, contenido: conVozUrl(f.actividad.contenido, ...vozDe(f.voz, 'actividad')), ...(esUrlImagen(f.actividad.imagen_url) ? { imagen_url: f.actividad.imagen_url } : {}) } } : {}),
    ...(f.bibliografia ? { bibliografia: { plantilla: f.bibliografia.plantilla, contenido: f.bibliografia.contenido } } : {}) }
}

// Etapa 2 del H5P: la persona aprobó el contenido de un recurso y n8n debe armar el .h5p y publicarlo en Drive (si ya había un archivo, reemplaza el contenido del mismo archivo).
// Devuelve { codigo, cuerpo }. El resultado llega después por un aviso h5p_recurso (GENERADO con el enlace, o ERROR); mientras tanto «aprobado_en» marca que se está publicando.
// enFondo: true = tarea sin nadie esperando la respuesta («Volver a publicar lo aprobado»): espera su turno lo que haga falta.
// regenerarVoz: true = si el texto de la indicación cambió, se pide una voz nueva a ElevenLabs; false = se publica con la voz anterior (la que falta sí se genera).
export async function lanzarPublicar({ usuario, proyectoId, recursoId, publicarFn = publicar, regenerarVoz = false, enFondo = false }) {
  const url = await urlPublicar()
  if (!url) return falla(503, 'La publicación de recursos H5P no está configurada en el servidor.')
  const curso = await leerCurso(usuario, proyectoId)
  if (curso.codigo) return curso
  // Su turno, antes de leer el recurso: así se comprueba y se publica como esté en ese momento (ver turno-publicar.js).
  const espere = await esperarTurno({ sinLimite: enFondo })
  if (espere) return falla(429, 'Hay muchas publicaciones en fila. Este recurso no se publicó todavía: inténtelo de nuevo en ' + espere + (espere === 1 ? ' segundo.' : ' segundos.'), { espere })
  const previo = (await sinUsuario(Q.pipeLeerContenido, [usuario.id, proyectoId, recursoId])).rows[0]
  if (!previo) return falla(404, 'No hay un recurso con ese identificador en este curso.')
  const deVideo = esVideo(previo) // la fila es la actividad de un video (actividad-video.js): se publica solo ella, como archivo aparte
  if (deVideo ? !(previo.actividad && previo.actividad.contenido) : !previo.contenido) return falla(409, deVideo ? 'La actividad de este video todavía no se ha generado.' : 'Este recurso todavía no tiene contenido para aprobar.')
  if (!deVideo && !previo.plantilla) return falla(409, 'Este recurso no tiene plantilla registrada.')
  if (!['POR_REVISAR', 'GENERADO', 'ERROR'].includes(previo.estado)) return falla(409, 'Este recurso todavía se está generando: espere a que quede por revisar.')
  // La fila quedó con la plantilla de su actividad/bibliografía (aviso del entregable mal aplicado): se busca la del recurso en su asignación.
  if (!deVideo && /^(act|bib)-/.test(previo.plantilla)) {
    const asig = previo.codigo ? (await sinUsuario(Q.pipePlantillaAsignada, [usuario.id, proyectoId, previo.codigo])).rows[0] : null
    if (!asig) return falla(409, `La plantilla guardada de este recurso es la de su actividad (${previo.plantilla}) y no se encontró la del recurso. Regenere el recurso o reasigne su variante.`)
    await sinUsuario(Q.pipePlantillaCorregir, [usuario.id, proyectoId, recursoId, asig.plantilla])
  }
  // Antes de aprobar: sus imágenes y audios pasan a la carpeta ordenada del curso y el recurso queda con las direcciones nuevas (si falla, se publica con las de siempre).
  await ordenarAntesDePublicar({ consulta: sinUsuario, transaccion: conTransaccion, propietarioId: usuario.id, proyectoId, recursoId, datos: curso.datos })
  let marcado = (await sinUsuario(deVideo ? QAprobarActividad : Q.pipeAprobar, [usuario.id, proyectoId, recursoId])).rows[0]
  if (!marcado) return falla(409, 'Este recurso ya se está publicando. Espere a que termine.', { ya: true })
  if (deVideo) marcado = soloActividad(marcado)
  // Si la orden no sale (n8n no la acepta o algo falla antes), vuelve la aprobación que tenía: sin ella, todo lo editado alguna vez quedaría «sin aprobar».
  const revertir = () => sinUsuario(Q.pipeAprobarRevertir, [usuario.id, proyectoId, recursoId, marcado.aprobadoAntes]).catch(() => {})
  const trabajoId = randomUUID()
  const act = marcado.actividad
  const reemplazar = /^https:\/\/(?:drive|docs)\.google\.com\//.test(marcado.enlaceRecurso || '')
  // La actividad como archivo aparte: la entregable de un recurso (segunda orden) o la de un video (la única).
  const enviarActividad = async () => {
    let enlace = null, formato = null
    try { const fe = (await sinUsuario(Q.pipeEntregableEnlace, [usuario.id, proyectoId, recursoId])).rows[0]; enlace = fe?.enlace || null; formato = fe?.formato || null } catch { /* sin la columna (migración 037 pendiente) */ }
    const reemplazarEnt = /^https:\/\/(?:drive|docs)\.google\.com\//.test(enlace || '')
    const trabajoEnt = randomUUID()
    await sinUsuario(Q.pipeOrigenGuardarPublicar, [trabajoEnt, usuario.id, proyectoId, curso.carpeta, 'h5p', marcado.unidad ?? null])
    const re = await entregar({ url, minutos: 2, trabajoId: trabajoEnt, publicarFn, nombre: deVideo ? 'la publicación de la actividad' : 'la publicación del entregable',
      cuerpo: { trabajo_id: trabajoEnt, proyecto_id: proyectoId, carpeta_raiz: curso.carpeta, id: marcado.id, codigo: marcado.codigo || null, unidad: marcado.unidad ?? null, parte: 'entregable',
        plantilla: act.plantilla, contenido: conVozUrl(act.contenido, ...vozDe(marcado.voz, 'actividad')), ...(esUrlImagen(act.imagen_url) ? { imagen_url: act.imagen_url } : {}),
        enlace_recurso: reemplazarEnt ? enlace : null, reemplazar: reemplazarEnt, ...(marcado.rotulo ? { rotulo: marcado.rotulo } : {}),
        ...(reemplazarEnt && formato === 'html' ? { enlace_es_html: true } : {}) } })
    if (re.codigo === 202) await sinUsuario(Q.pipeEntregableEnCurso, [usuario.id, proyectoId, recursoId]).catch(() => {})
    return { ...re, trabajoEnt, reemplazarEnt }
  }
  const voces = async (ruta) => { try { await prepararVoces({ fila: marcado, carpeta: ruta, usuarioId: usuario.id, proyectoId, regenerar: regenerarVoz === true }) } catch (e) { console.error('[voz] ' + proyectoId + ' ' + recursoId + ': ' + ((e && e.message) || e)) } }
  const alS3 = (ruta, conActividad) => guardarHtmlS3({ fila: marcado, rutaCurso: ruta, entregable: conActividad, usuarioId: usuario.id, proyectoId }).catch((e) => console.error('[html-s3] ' + proyectoId + ' ' + recursoId + ': ' + ((e && e.message) || e))) // la misma pieza, también al S3; no se espera
  let entregable, r, rutaCurso
  if (deVideo) {
    try {
      await cargarEntregables()
      marcado.rotulo = rotuloActividad(act.plantilla) // el archivo: U1-T2-R3.1-ACTIVIDAD.h5p o U1-T2-R3.1-ENTREGABLE.html
      rutaCurso = (await carpetaCurso(sinUsuario, usuario.id, proyectoId, curso.datos)).ruta
      await voces(rutaCurso)
      r = await enviarActividad()
    } catch (e) { await revertir(); throw e }
    if (r.codigo !== 202) { await revertir(); return { codigo: r.codigo, cuerpo: r.cuerpo } }
    if (marcado.rotulo === 'ENTREGABLE') alS3(rutaCurso, true) // la que no es entregable sale como .h5p: no hay HTML que guardar
    return { codigo: 202, cuerpo: { trabajo_id: r.trabajoEnt, id: marcado.id, reemplazar: r.reemplazarEnt } }
  }
  try {
    await sinUsuario(Q.pipeOrigenGuardarPublicar, [trabajoId, usuario.id, proyectoId, curso.carpeta, 'h5p', marcado.unidad ?? null])
    // Actividad entregable: el recurso se publica sin ella (recurso + bibliografía) y la actividad sale en un segundo H5P (orden con parte «entregable»).
    if (act && act.contenido) await cargarEntregables() // la columna «Actividad / Entregable» de la matriz, al día
    entregable = !!(act && act.contenido && actividadSeparada(marcado.separadaManual ?? null, act.plantilla))
    rutaCurso = (await carpetaCurso(sinUsuario, usuario.id, proyectoId, curso.datos)).ruta
    // Voz de la indicación: se genera aquí (solo si falta o se pidió regenerar). Un fallo no impide publicar: queda anotado y se sigue con la voz anterior, si había.
    await voces(rutaCurso)
    const cuerpoRecurso = cuerpoServicioH5p(marcado)
    if (entregable) delete cuerpoRecurso.actividad
    r = await entregar({ url, minutos: 2, trabajoId, publicarFn, nombre: 'la publicación del H5P',
      cuerpo: { trabajo_id: trabajoId, proyecto_id: proyectoId, carpeta_raiz: curso.carpeta, id: marcado.id, codigo: marcado.codigo || null, unidad: marcado.unidad ?? null,
        ...cuerpoRecurso, enlace_recurso: reemplazar ? marcado.enlaceRecurso : null, reemplazar,
        ...(reemplazar && marcado.formatoArchivo === 'html' ? { enlace_es_html: true } : {}) } }) // solo cuando el enlace enviado apunta a un .html
  } catch (e) { await revertir(); throw e }
  if (r.codigo !== 202) { await revertir(); return r }
  alS3(rutaCurso, entregable)
  if (entregable) await esperarTurno({ sinLimite: true }) // es otra orden: también espera la pausa
  const entregableEnviado = entregable ? (await enviarActividad()).codigo === 202 : false
  return { codigo: 202, cuerpo: { trabajo_id: trabajoId, id: marcado.id, reemplazar, ...(entregable ? { entregable: entregableEnviado } : {}) } }
}

// «Actualizar actividades asignadas» de una unidad: (1) el flujo de preparación (sin forzar) pide y guarda las actividades nuevas o corregidas de la estructura sin tocar lo ya asignado;
// (2) la orden de matrices con conservar:true escribe «Actividad usada» sin tocar estados ni enlaces. Si la preparación falla o deja pendientes, no se lanza la matriz.
export const EsquemaActualizarActividades = z.object({ unidad: z.number().int().min(1).max(200) }).strict()
export async function actualizarActividades({ usuario, proyectoId, unidad, publicarFn = publicar }) {
  if (!(await urlPreparacion())) return falla(503, 'La preparación del curso no está configurada en el servidor.')
  let prep
  try { prep = await asegurarAsignacion({ usuario, proyectoId, unidad, reasignar: false, siempre: true, publicarFn }) } catch (e) {
    if (e instanceof ErrorPropio) return falla(409, e.message, { preparacion: 'error' })
    throw e
  }
  const asignadas = prep ? prep.asignaciones.length : 0
  const r = await lanzarMatrices({ usuario, proyectoId, unidades: [unidad], forzar: false, conservar: true, alertas: (prep && prep.alertas) || [], publicarFn })
  if (r.codigo !== 202) return { codigo: r.codigo, cuerpo: { ...r.cuerpo, preparacion: { asignadas } } }
  return { codigo: 202, cuerpo: { preparacion: { asignadas }, matrices: r.cuerpo } }
}
