// Cambiar la variante de plantilla de un recurso ya asignado (también de los ya generados) y «usar las variantes de los guiones» de una unidad.
//   GET  /api/proyectos/:id/pipeline/variantes/:codigo        opciones: variantes elegibles de la categoría del recurso, cuáles usa ya otro recurso de la unidad
//   POST /api/proyectos/:id/pipeline/variantes/cambiar        { codigo, plantilla }
//   POST /api/proyectos/:id/pipeline/variantes/desde-guiones  { unidad }
// Los cambios se validan y se aplican juntos, bajo el mismo candado que reparte variantes (asign:<persona>:<curso>), validando el ESTADO FINAL de la unidad (un intercambio
// entre dos recursos es válido aunque uno a uno chocaría). Lo que ya estaba generado se manda a regenerar COMPLETO con la plantilla nueva (ver «plantilla_pendiente» en
// sql/035 y lanzarH5p): la hoja de la matriz sigue con la variante vieja hasta que n8n la reescribe.
// La ACTIVIDAD de un recurso (código U1-T1-A2 ↔ recurso U1-T1-R2) también se cambia, con sus propias reglas: ver «cambiarVarianteActividad».
// En un curso que pasa sin plantillas (sin-plantillas.js) es también como se ELIGE el diseño de cada recurso, y elegirlo lo genera: ver «filaDeMatriz» y «elegirActividad».
import { z } from 'zod'
import { conTransaccion, sinUsuario } from '../db.js'
import { Q } from '../consultas.js'
import * as correcciones from '../correcciones.js'
import { exportarDocHtml } from '../piloto/google.js'
import { bloquesDeHtml } from '../piloto/documento.js'
import { guionEstructurado } from '../piloto/guion.js'
import { conActividadDeVideo } from './actividad-video.js'
import { completarDelNombre, elegibles } from './asignaciones.js'
import { lanzarH5p, leerCurso } from './lanzar.js'
import { modoPruebasPlantillas } from './preparacion.js'
import { excepcionDe } from './sin-plantillas.js'

const RE_PLANTILLA = /^[a-z0-9-]{1,80}$/
const RE_ACTIVIDAD = /^U\d{1,3}-T\d{1,3}-A\d{1,3}$/
export const RE_CODIGO_VARIANTE = /^U\d{1,3}-(?:PRES|T\d{1,3}-[RA]\d{1,3})$/
export const EsquemaCambiarVariante = z.object({ codigo: z.string().regex(RE_CODIGO_VARIANTE), plantilla: z.string().regex(RE_PLANTILLA) }).strict()
export const EsquemaVariantesGuiones = z.object({ unidad: z.number().int().min(1).max(200) }).strict()

const falla = (codigo, error, extra = {}) => ({ codigo, cuerpo: { error, ...extra } })
const MENSAJES = {
  no_existe: () => 'Este recurso no tiene una variante asignada en el curso.',
  tipo_sin_reconocer: () => 'La matriz no reconoció de qué tipo es este recurso: revise el formato en su guion y vuelva a generar la matriz.',
  sin_actividad: () => 'Este recurso no lleva actividad según su matriz.',
  actividad_sin_asignar: () => 'Esta actividad no tiene una variante asignada. Use «Actualizar actividades asignadas» en su unidad.',
  sin_generar: () => 'El recurso todavía no está generado: genérelo primero y después cambie la variante de su actividad.',
  categoria_no_cambiable: () => 'La categoría de este recurso ya no existe o no es de recursos.',
  plantilla_inexistente: () => 'Esa plantilla no existe.',
  otra_categoria: (x) => 'Esa plantilla no es de la misma categoría del recurso' + (x.categoria ? ' (' + x.categoria + ')' : '') + '.',
  no_elegible: () => 'Esa plantilla no está disponible para este curso (no está aprobada o es de otra formación).',
  repetida: (x) => 'Esa variante ya la usa ' + (x.usadaPor || 'otro recurso') + ' en esta unidad.',
  en_proceso: () => 'El recurso se está generando: espere a que termine.',
  en_cola: () => 'El recurso espera en la cola de regenerar: quítelo de la cola o espere.',
  publicandose: () => 'El recurso se está publicando: espere a que termine.',
  correccion_abierta: () => 'El recurso tiene una corrección pendiente del docente.',
  guion_sin_plantilla: () => 'El guion de este recurso no indica una plantilla.'
}
const ESTADO_HTTP = { no_existe: 404, actividad_sin_asignar: 404, sin_actividad: 404, tipo_sin_reconocer: 400, categoria_no_cambiable: 400, plantilla_inexistente: 400, otra_categoria: 400, no_elegible: 400 } // el resto, 409
const mensajeDe = (motivo, extra = {}) => (MENSAJES[motivo] || (() => 'No se pudo cambiar la variante.'))(extra)
const ESTADOS_REGENERABLES = ['POR_REVISAR', 'GENERADO', 'ERROR']
const mismaUnidad = (a, b) => (a ?? -1) === (b ?? -1)
// La variante asignada no es la que el recurso tiene generada y hay que poder pedirla: se eligió pero no salió (p. ej. falló el envío a n8n),
// o el recurso sigue con una plantilla que ya no está entre las vigentes de la categoría (se eliminó y después se repartió otra). En un curso sin plantillas, también el que nunca se generó.
const faltaGenerar = (fila, plantilla, vars, excepcion) => !!fila && ((ESTADOS_REGENERABLES.includes(fila.estado) &&
  (fila.pendiente === plantilla || (!!fila.plantilla && fila.plantilla !== plantilla && !vars.some((v) => v.nombre === fila.plantilla)))) || seEstrena(fila, excepcion))
const seEstrena = (fila, excepcion) => !!excepcion && !!fila && fila.estado === 'PENDIENTE'
// Curso sin plantillas: nadie le repartió variantes, así que lo que dice la asignación de un recurso («ID base» = su categoría) sale de la fila de la matriz hasta que se le elige diseño.
const filaDeMatriz = (codigo, f, excepcion) => (excepcion && f && f.idBase ? { codigo, unidad: f.unidad, id_catalogo: [f.idBase, f.variante].filter(Boolean).join('-'), id_base: f.idBase, categoria: f.idBase,
  formacion: excepcion.formacion, plantilla: null, plantilla_anterior: null, estado: 'pendiente', motivo: 'sin_variantes_de_la_formacion', repetida: false, nueva: true } : null)
const categoriaMala = (tipos, f, excepcion) => (tipos.get(f.categoria) === 'recurso' ? null : excepcion && !tipos.has(f.categoria) ? 'tipo_sin_reconocer' : 'categoria_no_cambiable')

// Qué impide tocar hoy cada recurso (se lee ANTES de la transacción: son otras tablas): en proceso, en la cola, publicándose o con corrección abierta.
async function bloqueosDe(propietarioId, proyectoId, codigos) {
  const bloqueos = new Map()
  const filas = new Map((await sinUsuario(Q.varRecursosDe, [propietarioId, proyectoId, codigos])).rows.map((f) => [f.codigo, f]))
  let cola = new Set()
  try { cola = new Set((await sinUsuario(Q.colaListar, [propietarioId, proyectoId])).rows.map((x) => x.codigo)) } catch { /* sin la tabla de la cola (migración pendiente) */ }
  for (const c of codigos) {
    const f = filas.get(c)
    if (f && f.enProceso) bloqueos.set(c, 'en_proceso')
    else if (cola.has(c)) bloqueos.set(c, 'en_cola')
    else if (f && f.publicando) bloqueos.set(c, 'publicandose')
    else if (await correcciones.bloqueaRegenerar(propietarioId, proyectoId, [c])) bloqueos.set(c, 'correccion_abierta')
  }
  return { bloqueos, filas }
}

export async function opcionesVariante({ propietarioId, proyectoId, codigo }) {
  const excepcion = await excepcionDe(propietarioId, proyectoId)
  if (RE_ACTIVIDAD.test(codigo)) return opcionesActividad({ propietarioId, proyectoId, codigo, excepcion })
  const todas = (await sinUsuario(Q.asignConsultar, [propietarioId, proyectoId, null, null])).rows
  const { bloqueos, filas } = await bloqueosDe(propietarioId, proyectoId, [codigo])
  const ex = todas.find((f) => f.codigo === codigo) || filaDeMatriz(codigo, filas.get(codigo), excepcion)
  if (!ex) return falla(404, mensajeDe('no_existe'), { motivo: 'no_existe' })
  const categorias = (await sinUsuario(Q.categoriasListar)).rows
  const mala = categoriaMala(new Map(categorias.map((k) => [k.id, k.tipo])), ex, excepcion)
  if (mala) return falla(400, mensajeDe(mala), { motivo: mala })
  const formaciones = (await sinUsuario(Q.formacionesListar)).rows.filter((x) => x.categoria === ex.categoria).map((x) => x.formacion)
  const pruebas = await modoPruebasPlantillas()
  const vars = (await sinUsuario(Q.asignElegibles, [ex.categoria])).rows
  const { lista, motivo } = elegibles(vars, ex.formacion, formaciones, true, pruebas)
  const usadas = new Map() // plantilla → código que la tiene en esta unidad (solo las originales: las repetidas no bloquean)
  for (const f of todas) if (f.plantilla && !f.repetida && f.categoria === ex.categoria && mismaUnidad(f.unidad, ex.unidad)) usadas.set(f.plantilla, f.codigo)
  const porGenerar = (nombre) => nombre === ex.plantilla && faltaGenerar(filas.get(codigo), nombre, vars, excepcion)
  const bloqueo = bloqueos.get(codigo) || null
  return { codigo: 200, cuerpo: {
    codigo, categoria: ex.categoria, categoriaNombre: categorias.find((k) => k.id === ex.categoria).nombre, unidad: ex.unidad, formacion: ex.formacion, plantillaActual: ex.plantilla || null, ...(pruebas ? { modoPruebas: true } : {}),
    ...(excepcion ? { sinPlantillas: excepcion.nombre, estrena: seEstrena(filas.get(codigo), excepcion) } : {}),
    ...(motivo ? { motivo } : {}), bloqueo: bloqueo ? { motivo: bloqueo, mensaje: mensajeDe(bloqueo) } : null,
    opciones: lista.map((v) => ({ plantilla: v.nombre, formacion: v.formacion || null, actual: v.nombre === ex.plantilla && !porGenerar(v.nombre), ...(porGenerar(v.nombre) ? { porGenerar: true } : {}), usadaPor: usadas.get(v.nombre) && usadas.get(v.nombre) !== codigo ? usadas.get(v.nombre) : null })) } }
}

// Aplica varios cambios {codigo, plantilla} de un mismo curso a la vez. Devuelve { resultados (en el orden pedido), regeneracion, pendientes } o { error: {codigo, cuerpo} }.
// resultado: 'cambiada' | 'igual' | 'omitida' (+ motivo y mensaje). «pendientes»: cambiadas cuyo recurso aún no se generó (solo cambian; la hoja sigue con la variante anterior).
export async function aplicarCambios({ usuario, propietarioId, proyectoId, pedidos, pedidoPor = null, publicarFn }) {
  const unicos = [...new Map(pedidos.map((p) => [p.codigo, p])).values()]
  const codigos = unicos.map((p) => p.codigo)
  const { bloqueos, filas } = await bloqueosDe(propietarioId, proyectoId, codigos)
  const excepcion = await excepcionDe(propietarioId, proyectoId)
  const pruebas = await modoPruebasPlantillas()
  const resultados = new Map()
  const omitir = (codigo, motivo, extra = {}) => resultados.set(codigo, { codigo, resultado: 'omitida', motivo, mensaje: mensajeDe(motivo, extra), ...extra })
  let cambios
  try {
    cambios = await conTransaccion(async (c) => {
      await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['asign:' + propietarioId + ':' + proyectoId])
      const tipos = new Map((await c.query(Q.categoriasListar)).rows.map((k) => [k.id, k.tipo]))
      const formDe = {}
      for (const x of (await c.query(Q.formacionesListar)).rows) (formDe[x.categoria] ||= []).push(x.formacion)
      const todas = (await c.query(Q.asignConsultar, [propietarioId, proyectoId, null, null])).rows
      for (const p of unicos) { const nueva = !todas.some((f) => f.codigo === p.codigo) && filaDeMatriz(p.codigo, filas.get(p.codigo), excepcion); if (nueva) todas.push(nueva) }
      const ex = new Map(todas.map((f) => [f.codigo, f]))
      const varsDe = new Map()
      const cargar = async (cat) => { if (!varsDe.has(cat)) varsDe.set(cat, (await c.query(Q.asignElegibles, [cat])).rows); return varsDe.get(cat) }
      const aceptados = new Map() // código → plantilla nueva
      const reintentos = [] // misma variante, aún sin generar: la asignación no se toca, solo se marca y se vuelve a lanzar
      for (const p of unicos) {
        const f = ex.get(p.codigo)
        if (!f) { omitir(p.codigo, 'no_existe'); continue }
        const mala = categoriaMala(tipos, f, excepcion)
        if (mala) { omitir(p.codigo, mala); continue }
        const vars = await cargar(f.categoria)
        if (!vars.some((v) => v.nombre === p.plantilla)) {
          const existe = (await c.query(Q.subidaDueno, [p.plantilla])).rows.length > 0
          omitir(p.codigo, existe ? 'otra_categoria' : 'plantilla_inexistente', { categoria: f.categoria, plantilla: p.plantilla }); continue
        }
        const { lista } = elegibles(vars, f.formacion, formDe[f.categoria] || [], true, pruebas)
        if (!lista.some((v) => v.nombre === p.plantilla)) { omitir(p.codigo, 'no_elegible', { plantilla: p.plantilla }); continue }
        if (f.estado === 'asignada' && f.plantilla === p.plantilla) {
          if (faltaGenerar(filas.get(p.codigo), p.plantilla, vars, excepcion) && !bloqueos.has(p.codigo)) reintentos.push({ codigo: p.codigo, desde: f.plantilla_anterior || null, hasta: p.plantilla })
          else resultados.set(p.codigo, { codigo: p.codigo, resultado: 'igual', plantilla: p.plantilla })
          continue
        }
        if (bloqueos.has(p.codigo)) { omitir(p.codigo, bloqueos.get(p.codigo)); continue }
        aceptados.set(p.codigo, p.plantilla)
      }
      // Estado final de cada unidad y categoría: ninguna variante en dos recursos originales (las repetidas no cuentan, como en la base). Si hay choque, el cambio
      // que choca se descarta y se vuelve a calcular (un descarte puede liberar o provocar otro choque).
      for (;;) {
        const grupos = new Map()
        for (const f of todas) {
          const pl = aceptados.has(f.codigo) ? aceptados.get(f.codigo) : (f.repetida ? null : f.plantilla)
          if (!pl) continue
          const k = (f.unidad ?? -1) + '|' + f.categoria + '|' + pl
          ;(grupos.get(k) || grupos.set(k, []).get(k)).push(f.codigo)
        }
        let hubo = false
        for (const lista of grupos.values()) {
          if (lista.length < 2) continue
          const fijos = lista.filter((x) => !aceptados.has(x))
          const nuevos = lista.filter((x) => aceptados.has(x))
          for (const x of (fijos.length ? nuevos : nuevos.slice(1))) {
            omitir(x, 'repetida', { usadaPor: fijos[0] || nuevos[0], plantilla: aceptados.get(x) })
            aceptados.delete(x); hubo = true
          }
        }
        if (!hubo) break
      }
      const lista = [...aceptados].map(([codigo, hasta]) => ({ codigo, desde: ex.get(codigo).plantilla || null, hasta }))
      if (lista.length) {
        for (const f of lista.map((x) => ex.get(x.codigo)).filter((x) => x.nueva)) await c.query(Q.asignGuardar, [propietarioId, proyectoId, f.codigo, f.unidad, f.id_catalogo, f.id_base, f.categoria, f.formacion, null, null, f.estado, f.motivo, null, false])
        // En dos pasos: la unicidad por unidad no es diferible, así que un intercambio exige liberar las variantes antes de asignarlas.
        await c.query(Q.varLiberar, [propietarioId, proyectoId, lista.map((x) => x.codigo)])
        for (const x of lista) await c.query(Q.varAsignar, [propietarioId, proyectoId, x.codigo, x.hasta])
      }
      const todos = [...lista, ...reintentos]
      for (const x of todos) if (filas.has(x.codigo)) await c.query(Q.varMarcar, [propietarioId, proyectoId, x.codigo, x.hasta])
      return todos
    })
  } catch (e) {
    if (e && e.code === '23505') return { error: falla(409, 'Otra petición cambió variantes a la vez; repita la acción.', { motivo: 'conflicto_concurrente' }) }
    throw e
  }
  const regenerables = cambios.filter((x) => ESTADOS_REGENERABLES.includes((filas.get(x.codigo) || {}).estado) || seEstrena(filas.get(x.codigo), excepcion)).map((x) => x.codigo)
  const pendientes = cambios.filter((x) => !regenerables.includes(x.codigo)).map((x) => x.codigo)
  let regeneracion = null
  if (regenerables.length) {
    const r = await lanzarH5p({ usuario, proyectoId, regenerar: regenerables, encolar: true, pedidoPor, ...(publicarFn ? { publicarFn } : {}) })
    regeneracion = r.codigo === 202
      ? { lanzada: true, codigos: regenerables, ...(r.cuerpo.encolado ? { encolado: true, en_cola: r.cuerpo.en_cola } : { trabajo_id: r.cuerpo.trabajo_id }) }
      : { lanzada: false, codigos: regenerables, estado: r.codigo, error: r.cuerpo.error }
  }
  for (const x of cambios) resultados.set(x.codigo, { codigo: x.codigo, resultado: 'cambiada', desde: x.desde, hasta: x.hasta, ...(excepcion && !x.desde ? { primera: true } : {}), regenerando: !!(regeneracion && regeneracion.lanzada && regenerables.includes(x.codigo)) })
  return { resultados: codigos.map((c) => resultados.get(c)), regeneracion, pendientes }
}

// ---- La variante de la ACTIVIDAD de un recurso
// Reglas: misma categoría (el tipo de actividad lo decide el guion), misma formación y mismo uso que la actual (una calificable no pasa a práctica ni al revés). Puede
// repetirse en la unidad, como al repartirlas. Se regenera SOLO la actividad: el texto, las imágenes y la bibliografía del recurso no se tocan.
const recursoDe = (codigo) => codigo.replace(/-A(\d+)$/, '-R$1')
function opcionesDeActividad(ex, vars, formaciones, pruebas) {
  const todas = vars.map(completarDelNombre)
  const nombre = ex.plantilla || ex.plantilla_anterior
  const actual = nombre ? todas.find((v) => v.nombre === nombre) || completarDelNombre({ nombre }) : {}
  const delUso = typeof actual.calificable === 'boolean' ? todas.filter((v) => v.calificable === actual.calificable) : todas
  return { ...elegibles(delUso, ex.formacion, formaciones, true, pruebas), calificable: actual.calificable === true }
}
const actividadPorGenerar = (fila, plantilla) => !!fila && !!plantilla && ESTADOS_REGENERABLES.includes(fila.estado) && fila.actividadPlantilla !== plantilla
// La unidad ya tiene esa variante en otra actividad (la original: es la que bloquea en la base).
const usadaEn = (todas, ex, plantilla) => { const f = todas.find((x) => x.codigo !== ex.codigo && x.plantilla === plantilla && !x.repetida && x.categoria === ex.categoria && mismaUnidad(x.unidad, ex.unidad)); return f ? recursoDe(f.codigo) : null }

async function opcionesActividad({ propietarioId, proyectoId, codigo, excepcion }) {
  const todas = (await sinUsuario(Q.asignConsultar, [propietarioId, proyectoId, null, null])).rows
  const ex = todas.find((f) => f.codigo === codigo)
  if (excepcion) return actividadesPorElegir({ propietarioId, proyectoId, codigo, excepcion, todas, ex })
  if (!ex) return falla(404, mensajeDe('actividad_sin_asignar'), { motivo: 'actividad_sin_asignar' })
  const tipos = new Map((await sinUsuario(Q.categoriasListar)).rows.map((k) => [k.id, k.tipo]))
  if (tipos.get(ex.categoria) !== 'actividad') return falla(400, mensajeDe('categoria_no_cambiable'), { motivo: 'categoria_no_cambiable' })
  const formaciones = (await sinUsuario(Q.formacionesListar)).rows.filter((x) => x.categoria === ex.categoria).map((x) => x.formacion)
  const pruebas = await modoPruebasPlantillas()
  const { lista, motivo, calificable } = opcionesDeActividad(ex, (await sinUsuario(Q.asignElegibles, [ex.categoria])).rows, formaciones, pruebas)
  const recurso = recursoDe(codigo)
  const { bloqueos, filas } = await bloqueosDe(propietarioId, proyectoId, [recurso])
  const fila = filas.get(recurso)
  const bloqueo = bloqueos.get(recurso) || (fila && ESTADOS_REGENERABLES.includes(fila.estado) ? null : 'sin_generar')
  return { codigo: 200, cuerpo: {
    codigo, recurso, deActividad: true, calificable, categoria: ex.categoria, unidad: ex.unidad, formacion: ex.formacion, plantillaActual: ex.plantilla || null, plantillaGenerada: (fila && fila.actividadPlantilla) || null,
    ...(pruebas ? { modoPruebas: true } : {}), ...(motivo ? { motivo } : {}), bloqueo: bloqueo ? { motivo: bloqueo, mensaje: mensajeDe(bloqueo) } : null,
    opciones: lista.map((v) => {
      const falta = v.nombre === ex.plantilla && actividadPorGenerar(fila, v.nombre)
      return { plantilla: v.nombre, formacion: v.formacion || null, actual: v.nombre === ex.plantilla && !falta, ...(falta ? { porGenerar: true } : {}), usadaPor: null, tambienEn: usadaEn(todas, ex, v.nombre) }
    }) } }
}

export async function cambiarVarianteActividad({ usuario, propietarioId, proyectoId, codigo, plantilla, pedidoPor = null, publicarFn }) {
  const excepcion = await excepcionDe(propietarioId, proyectoId)
  if (excepcion) return elegirActividad({ usuario, propietarioId, proyectoId, codigo, plantilla, pedidoPor, publicarFn, excepcion })
  const recurso = recursoDe(codigo)
  const { bloqueos, filas } = await bloqueosDe(propietarioId, proyectoId, [recurso])
  const fila = filas.get(recurso)
  const pruebas = await modoPruebasPlantillas()
  const no = (motivo, extra = {}) => ({ error: falla(ESTADO_HTTP[motivo] || 409, mensajeDe(motivo, extra), { motivo }) })
  let r
  try {
    r = await conTransaccion(async (c) => {
      await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['asign:' + propietarioId + ':' + proyectoId])
      const todas = (await c.query(Q.asignConsultar, [propietarioId, proyectoId, null, null])).rows
      const ex = todas.find((f) => f.codigo === codigo)
      if (!ex) return no('actividad_sin_asignar')
      if (((await c.query(Q.categoriasListar)).rows.find((k) => k.id === ex.categoria) || {}).tipo !== 'actividad') return no('categoria_no_cambiable')
      const vars = (await c.query(Q.asignElegibles, [ex.categoria])).rows
      if (!vars.some((v) => v.nombre === plantilla)) return no((await c.query(Q.subidaDueno, [plantilla])).rows.length ? 'otra_categoria' : 'plantilla_inexistente', { categoria: ex.categoria })
      const formaciones = (await c.query(Q.formacionesListar)).rows.filter((x) => x.categoria === ex.categoria).map((x) => x.formacion)
      const { lista, calificable } = opcionesDeActividad(ex, vars, formaciones, pruebas)
      if (!lista.some((v) => v.nombre === plantilla)) return no('no_elegible')
      const misma = ex.estado === 'asignada' && ex.plantilla === plantilla
      if (misma && !actividadPorGenerar(fila, plantilla)) return { igual: true }
      if (bloqueos.has(recurso)) return no(bloqueos.get(recurso))
      if (!fila || !ESTADOS_REGENERABLES.includes(fila.estado)) return no('sin_generar')
      if (!misma) {
        const repetida = !!usadaEn(todas, ex, plantilla)
        await c.query(Q.varAsignarActividad, [propietarioId, proyectoId, codigo, plantilla, repetida, repetida ? (calificable ? 'calificable_repetida' : 'variante_repetida') : null])
      }
      return { desde: (misma ? ex.plantilla_anterior : ex.plantilla) || null }
    })
  } catch (e) {
    if (e && e.code === '23505') return falla(409, 'Otra petición cambió variantes a la vez; repita la acción.', { motivo: 'conflicto_concurrente' })
    throw e
  }
  if (r.error) return r.error
  if (r.igual) return { codigo: 200, cuerpo: { ok: true, codigo, recurso, resultado: 'igual', plantilla, regeneracion: null, pendiente: false } }
  const regeneracion = await generarActividad({ usuario, proyectoId, recurso, fila, pedidoPor, publicarFn })
  return { codigo: 200, cuerpo: { ok: true, codigo, recurso, resultado: 'cambiada', desde: r.desde, hasta: plantilla, regenerando: regeneracion.lanzada, pendiente: false, regeneracion } }
}
async function generarActividad({ usuario, proyectoId, recurso, fila, pedidoPor, publicarFn }) {
  // Sin contenido del recurso (falló al generarse) no hay nada que conservar: sale completo; la plantilla de la actividad la agrega lanzarH5p desde lo asignado.
  const item = fila.conContenido || conActividadDeVideo({ ...fila, codigo: recurso }) ? { codigo: recurso, partes: ['actividad'] } : recurso
  const l = await lanzarH5p({ usuario, proyectoId, regenerar: [item], encolar: true, pedidoPor, ...(publicarFn ? { publicarFn } : {}) })
  const lanzada = l.codigo === 202
  return lanzada
    ? { lanzada, codigos: [recurso], ...(l.cuerpo.encolado ? { encolado: true, en_cola: l.cuerpo.en_cola } : { trabajo_id: l.cuerpo.trabajo_id }) }
    : { lanzada, codigos: [recurso], estado: l.codigo, error: l.cuerpo.error }
}

// ---- La actividad en un curso sin plantillas: nadie leyó de la estructura de qué tipo es, así que se elige entre todas las de la formación. Si su recurso todavía no se ha
// generado solo queda elegida (saldrá con él); la de un video, o la de un recurso ya generado, se genera enseguida.
const yaSeGenera = (fila, recurso) => ESTADOS_REGENERABLES.includes(fila.estado) || conActividadDeVideo({ ...fila, codigo: recurso })
const deLaFormacion = async (consulta, excepcion, pruebas) => {
  const vars = (await consulta(Q.asignElegiblesActividad, [excepcion.formacion])).rows.map(completarDelNombre), lista = pruebas ? vars : vars.filter((v) => v.ultimo === 'aprobada')
  return { lista, motivo: lista.length ? null : vars.length ? 'sin_variantes_aprobadas' : 'sin_variantes_de_la_formacion' }
}
async function actividadesPorElegir({ propietarioId, proyectoId, codigo, excepcion, todas, ex }) {
  const recurso = recursoDe(codigo)
  const { bloqueos, filas } = await bloqueosDe(propietarioId, proyectoId, [recurso])
  const fila = filas.get(recurso), bloqueo = bloqueos.get(recurso) || null
  if (!fila || !fila.conActividad) return falla(404, mensajeDe('sin_actividad'), { motivo: 'sin_actividad' })
  const pruebas = await modoPruebasPlantillas(), { lista, motivo } = await deLaFormacion(sinUsuario, excepcion, pruebas)
  const elegida = (ex && ex.estado === 'asignada' && ex.plantilla) || null, genera = yaSeGenera(fila, recurso)
  return { codigo: 200, cuerpo: {
    codigo, recurso, deActividad: true, unidad: fila.unidad, formacion: excepcion.formacion, plantillaActual: elegida, plantillaGenerada: fila.actividadPlantilla || null, ...(pruebas ? { modoPruebas: true } : {}),
    sinPlantillas: excepcion.nombre, estrena: !fila.actividadPlantilla, conSuRecurso: !genera, ...(motivo ? { motivo } : {}), bloqueo: bloqueo ? { motivo: bloqueo, mensaje: mensajeDe(bloqueo) } : null,
    opciones: lista.map((v) => {
      const falta = v.nombre === elegida && genera && fila.actividadPlantilla !== elegida
      return { plantilla: v.nombre, formacion: v.formacion, tipo: v.categoriaNombre, calificable: v.calificable === true, actual: v.nombre === elegida && !falta, ...(falta ? { porGenerar: true } : {}), usadaPor: null,
        tambienEn: usadaEn(todas, { codigo, categoria: v.categoria, unidad: fila.unidad }, v.nombre) }
    }) } }
}
async function elegirActividad({ usuario, propietarioId, proyectoId, codigo, plantilla, pedidoPor, publicarFn, excepcion }) {
  const recurso = recursoDe(codigo)
  const { bloqueos, filas } = await bloqueosDe(propietarioId, proyectoId, [recurso])
  const fila = filas.get(recurso), pruebas = await modoPruebasPlantillas()
  const no = (motivo) => ({ error: falla(ESTADO_HTTP[motivo] || 409, mensajeDe(motivo), { motivo }) })
  if (!fila || !fila.conActividad) return no('sin_actividad').error
  const genera = yaSeGenera(fila, recurso)
  const r = await conTransaccion(async (c) => {
    await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['asign:' + propietarioId + ':' + proyectoId])
    const todas = (await c.query(Q.asignConsultar, [propietarioId, proyectoId, null, null])).rows, ex = todas.find((f) => f.codigo === codigo)
    const v = (await deLaFormacion((q, p) => c.query(q, p), excepcion, pruebas)).lista.find((x) => x.nombre === plantilla)
    if (!v) return no((await c.query(Q.subidaDueno, [plantilla])).rows.length ? 'no_elegible' : 'plantilla_inexistente')
    const antes = (ex && ex.plantilla) || null
    if (antes === plantilla && !(genera && fila.actividadPlantilla !== plantilla)) return { igual: true }
    if (bloqueos.has(recurso)) return no(bloqueos.get(recurso))
    if (antes !== plantilla) {
      const repetida = !!usadaEn(todas, { codigo, categoria: v.categoria, unidad: fila.unidad }, plantilla)
      await c.query(Q.asignGuardar, [propietarioId, proyectoId, codigo, fila.unidad, v.categoria, v.categoria, v.categoria, excepcion.formacion, plantilla, antes, 'asignada', repetida ? (v.calificable ? 'calificable_repetida' : 'variante_repetida') : null, null, repetida])
    }
    return { desde: antes }
  })
  if (r.error) return r.error
  if (r.igual) return { codigo: 200, cuerpo: { ok: true, codigo, recurso, resultado: 'igual', plantilla, regeneracion: null, pendiente: false } }
  const regeneracion = genera ? await generarActividad({ usuario, proyectoId, recurso, fila, pedidoPor, publicarFn }) : null
  return { codigo: 200, cuerpo: { ok: true, codigo, recurso, resultado: 'cambiada', desde: r.desde, hasta: plantilla, ...(r.desde ? {} : { primera: true }), regenerando: Boolean(regeneracion && regeneracion.lanzada), pendiente: !genera, regeneracion } }
}

export async function cambiarVariante({ usuario, propietarioId, proyectoId, codigo, plantilla, pedidoPor, publicarFn }) {
  if (RE_ACTIVIDAD.test(codigo)) return cambiarVarianteActividad({ usuario, propietarioId, proyectoId, codigo, plantilla, pedidoPor, publicarFn })
  const r = await aplicarCambios({ usuario, propietarioId, proyectoId, pedidos: [{ codigo, plantilla }], pedidoPor, publicarFn })
  if (r.error) return r.error
  const x = r.resultados[0]
  if (x.resultado === 'omitida') return falla(ESTADO_HTTP[x.motivo] || 409, x.mensaje, { motivo: x.motivo, ...(x.usadaPor ? { usadaPor: x.usadaPor } : {}) })
  return { codigo: 200, cuerpo: { ok: true, ...x, pendiente: r.pendientes.includes(codigo), regeneracion: r.regeneracion } }
}

// ---- Variantes que indican los guiones de la unidad
const RE_DOC = /\/document\/d\/([A-Za-z0-9_-]{10,100})/
export const leerGuionGoogle = async (id) => guionEstructurado(bloquesDeHtml(await exportarDocHtml(id)))
const normalizarCodigo = (t) => {
  const m = /^U0*(\d+)(?:-T0*(\d+)-R0*(\d+)|-(PRES))$/.exec(String(t || '').trim())
  return m ? (m[4] ? 'U' + m[1] + '-PRES' : 'U' + m[1] + '-T' + m[2] + '-R' + m[3]) : null
}

// «leerGuion(id)» (inyectable en las pruebas) devuelve lo que produce guionEstructurado: { presentacion, recursos[] } con la plantilla de cada uno.
export async function usarVariantesDeGuiones({ usuario, propietarioId, proyectoId, unidad, pedidoPor, leerGuion = leerGuionGoogle, publicarFn }) {
  const curso = await leerCurso(usuario, proyectoId)
  if (curso.codigo) return curso
  const archivos = ((((curso.datos || {}).guionesUnidad || {})[unidad] || {}).archivos) || []
  const docs = []
  for (const a of (Array.isArray(archivos) ? archivos : []).slice(0, 60)) {
    const id = RE_DOC.exec(String((a && a.url) || ''))
    if (id) docs.push({ id: id[1], nombre: String(a.nombre || '').slice(0, 200), tema: Number.parseInt(a.tema, 10) || null })
  }
  if (!docs.length) return falla(409, 'La unidad ' + unidad + ' no tiene guiones generados con enlace a un documento de Google.')
  const delGuion = new Map() // código → plantilla que dice el guion (null = el guion no la indica)
  const guiones = []
  for (let i = 0; i < docs.length; i += 4) {
    await Promise.all(docs.slice(i, i + 4).map(async (d) => {
      try {
        const est = (await leerGuion(d.id)) || {}
        guiones.push({ nombre: d.nombre, tema: d.tema, leido: true, _est: est })
      } catch (e) { guiones.push({ nombre: d.nombre, tema: d.tema, leido: false, motivo: (e && e.codigo) || 'error' }) }
    }))
  }
  guiones.sort((a, b) => (a.tema ?? 0) - (b.tema ?? 0) || a.nombre.localeCompare(b.nombre))
  for (const g of guiones) {
    const est = g._est; delete g._est
    if (!est) continue
    for (const it of [est.presentacion, ...(est.recursos || [])].filter(Boolean)) {
      const codigo = normalizarCodigo(it.id)
      if (!codigo || !codigo.startsWith('U' + unidad + '-')) continue
      const pl = typeof it.plantilla === 'string' && RE_PLANTILLA.test(it.plantilla) ? it.plantilla : null
      if (!delGuion.has(codigo) || (!delGuion.get(codigo) && pl)) delGuion.set(codigo, pl)
    }
  }
  if (!guiones.some((g) => g.leido)) return falla(502, 'No se pudo leer ningún guion de la unidad ' + unidad + ' (¿el documento es público?).', { guiones })
  const pedidos = [...delGuion].filter(([, pl]) => pl).map(([codigo, plantilla]) => ({ codigo, plantilla }))
  const sinPlantilla = [...delGuion].filter(([, pl]) => !pl).map(([codigo]) => ({ codigo, resultado: 'omitida', motivo: 'guion_sin_plantilla', mensaje: mensajeDe('guion_sin_plantilla') }))
  let aplicado = { resultados: [], regeneracion: null, pendientes: [] }
  if (pedidos.length) {
    aplicado = await aplicarCambios({ usuario, propietarioId, proyectoId, pedidos, pedidoPor, publicarFn })
    if (aplicado.error) return aplicado.error
  }
  const resultados = [...aplicado.resultados, ...sinPlantilla].sort((a, b) => a.codigo.localeCompare(b.codigo, undefined, { numeric: true }))
  const cuenta = (x) => resultados.filter((r) => r.resultado === x).length
  return { codigo: 200, cuerpo: { ok: true, unidad, guiones, resultados, resumen: { cambiadas: cuenta('cambiada'), iguales: cuenta('igual'), omitidas: cuenta('omitida') }, regeneracion: aplicado.regeneracion, pendientes: aplicado.pendientes } }
}
