// Textos y cuentas de «Seguimiento» (la trazabilidad de cada curso). Los datos llegan de /api/trazabilidad (servidor/src/trazabilidad). Sin React: se prueba en trazabilidad.test.mjs.
import { textoDelCurso } from './agrupacion.js'
import { PARTES, conArticulo, enumerar } from './partes-auditoria.js'

const HORA = 3600000, DIA = 24 * HORA
const ms = (v) => new Date(v).getTime()
const cuantos = (n, uno, varios) => n + ' ' + (n === 1 ? uno : varios)

export const FASES = {
  unidades: { nombre: 'Unidades', corto: 'Unidades', en: 'unidades', que: 'El docente crea y aprueba el documento de cada unidad.' },
  guiones: { nombre: 'Guiones', corto: 'Guiones', en: 'guiones', que: 'El docente genera y aprueba los guiones, y envía el curso a diseño.' },
  diseno: { nombre: 'Diseño', corto: 'Diseño', en: 'diseño', que: 'El diseñador arma y aprueba los recursos, y envía cada tema al auditor.' },
  pedagogica: { nombre: 'Auditoría pedagógica', corto: 'Pedagógica', en: 'auditoría pedagógica', que: 'Primera revisión, tema por tema.' },
  calidad: { nombre: 'Auditoría de calidad', corto: 'Calidad', en: 'auditoría de calidad', que: 'Segunda revisión: cada recurso, cada unidad y el curso completo.' }
}
export const ORDEN_FASES = Object.keys(FASES)
// Los textos de aquí que nombran las unidades siguen al curso abierto (lib/agrupacion.js): en una lista, cada curso con conAgrupacion(curso, () => …). FASES se usa directo solo cuando habla de todos los cursos.
export const nombreDeFase = (k, cual = 'nombre') => textoDelCurso(FASES[k][cual])
export const ROLES = { docente: 'Docente', coordinacion: 'Coordinación', disenador: 'Diseño', auditor: 'Auditoría pedagógica', calidad: 'Auditoría de calidad' }

// ---------------------------------------------------------------- fechas
export const fechaCorta = (v, ahora = new Date()) => {
  const d = new Date(v)
  return d.toLocaleDateString('es', { day: 'numeric', month: 'short', ...(d.getFullYear() === ahora.getFullYear() ? {} : { year: 'numeric' }) }).replace('.', '').replace(/ de /g, ' ')
}
export const hora = (v) => new Date(v).toLocaleTimeString('es', { hour: 'numeric', minute: '2-digit', hour12: true })
export const fechaLarga = (v) => new Date(v).toLocaleDateString('es', { day: 'numeric', month: 'long', year: 'numeric' }) + ', ' + hora(v)
// «hoy, 2:20 p. m.», «ayer, 2:20 p. m.», «28 dic, 2:20 p. m.»
export const cuando = (v, ahora = new Date()) => { const n = diasEntre(v, ahora); return (n === 0 ? 'hoy' : n === 1 ? 'ayer' : fechaCorta(v, ahora)) + ', ' + hora(v) }
export const duracion = (t) => (t < HORA ? 'menos de 1 h' : t < DIA ? Math.floor(t / HORA) + ' h' : cuantos(Math.floor(t / DIA), 'día', 'días'))
const medianoche = (v) => new Date(v).setHours(0, 0, 0, 0)
export const diasEntre = (a, b) => Math.round((medianoche(b) - medianoche(a)) / DIA)
export const haceCuanto = (v, ahora = new Date()) => {
  const min = Math.floor((ms(ahora) - ms(v)) / 60000), dias = diasEntre(v, ahora)
  return min < 1 ? 'ahora mismo' : min < 60 ? 'hace ' + min + ' min' : dias < 1 ? 'hace ' + Math.floor(min / 60) + ' h' : dias === 1 ? 'ayer' : 'hace ' + dias + ' días'
}
const mayuscula = (t) => t.charAt(0).toUpperCase() + t.slice(1)
export { mayuscula }

// ---------------------------------------------------------------- en qué va el curso
export const activas = (c) => c.fases.filter((f) => f.estado === 'en_curso')
// «En diseño, auditoría pedagógica y de calidad»: los temas avanzan por separado, así que puede haber varias fases a la vez.
export function titular(c) {
  if (c.aprobado) return 'Curso aprobado'
  const l = activas(c).map((f) => f.clave)
  if (!l.length) return 'Sin empezar'
  return textoDelCurso('En ' + enumerar(l.map((k) => (k === 'calidad' && l.includes('pedagogica') ? 'de calidad' : FASES[k].en))))
}
export const avanceFase = (f) => textoDelCurso(avance(f))
function avance(f) {
  const de = (que) => (f.hechos >= f.total ? cuantos(f.total, ...que) : f.hechos + ' de ' + cuantos(f.total, ...que))
  if (f.estado === 'pendiente') return 'Sin empezar'
  switch (f.clave) {
    case 'unidades': return !f.total ? 'Todavía sin unidades' : de(['unidad aprobada', 'unidades aprobadas'])
    case 'guiones': return f.listo ? 'Todo aprobado: falta enviarlo a diseño' : !f.total ? 'Todavía sin guiones' : de(['unidad con guiones aprobados', 'unidades con guiones aprobados'])
    case 'diseno': return f.sin_asignar ? 'Falta asignar diseñador' : !f.total ? 'Todavía sin recursos' : de(['tema enviado al auditor', 'temas enviados al auditor'])
    case 'pedagogica': return f.sin_asignar ? 'Falta asignar auditor' : de(['tema aprobado', 'temas aprobados'])
    default: return f.listo ? 'Todo aprobado: falta aprobar el curso' : f.estado === 'hecha' ? 'Curso aprobado' : de(['tema aprobado', 'temas aprobados'])
  }
}
export const ESTADO_FASE = { pendiente: 'Sin empezar', en_curso: 'En curso', espera: 'Esperando más temas', hecha: 'Terminada' }
export const duracionFase = (f, ahora = new Date()) => (f.estado === 'pendiente' ? '' : (f.aprox ? '≈ ' : '') + duracion(ms(f.hasta || ahora) - ms(f.desde)))
// Desde cuándo está en lo que está ahora: la fase abierta que empezó primero.
export const desdeCuando = (c) => { const l = activas(c).map((f) => f.desde).sort((a, b) => ms(a) - ms(b)); return l[0] || c.creado_en }

const MOTIVOS = { enviar: 'Falta enviarlo a diseño', correcciones: 'Con correcciones por atender', asignar_disenador: 'Falta asignar diseñador', asignar_auditor: 'Falta asignar auditor pedagógico', aprobar_curso: 'Auditoría de calidad: falta aprobar el curso' }
const HACE = { unidades: ['Crea y aprueba las unidades', 'Crean y aprueban las unidades'], guiones: ['Genera y aprueba los guiones', 'Generan y aprueban los guiones'], diseno: ['Arma y aprueba los recursos', 'Arman y aprueban los recursos'], pedagogica: ['Hace la auditoría pedagógica', 'Hacen la auditoría pedagógica'], calidad: ['Hace la auditoría de calidad', 'Hacen la auditoría de calidad'] } // [una persona, varias]
export const queHace = (t) => MOTIVOS[t.motivo] || textoDelCurso((HACE[t.fase] || ['', ''])[(t.personas || []).length > 1 ? 1 : 0])

export const PARADO = 7 // días sin movimiento desde los que se avisa
export const ultimoMovimiento = (c) => (c.ultimo ? c.ultimo.creado_en : c.creado_en)
export const diasParado = (c, ahora = new Date()) => (c.aprobado ? 0 : Math.max(0, diasEntre(ultimoMovimiento(c), ahora)))
export const porCorregir = (c) => c.cifras.correcciones.docente + c.cifras.correcciones.pedagogica + c.cifras.correcciones.calidad

// ---------------------------------------------------------------- lista
export const enFase = (c, k) => (k === 'aprobado' ? Boolean(c.aprobado) : c.fases.some((f) => f.clave === k && f.estado === 'en_curso'))
// Con nombre completo mientras quepan; si son muchos, los dos primeros y cuántos más.
export const nombresLargos = (l) => (l.length < 4 ? enumerar(l.map((p) => p.nombre)) : l.slice(0, 2).map((p) => p.nombre).join(', ') + ' y ' + (l.length - 2) + '\u00a0más')
// Todas las personas del curso. Los de calidad no cuentan: sin nadie asignado, serían los mismos en todos.
export const primerNombre = (t) => String(t || '').trim().split(/\s+/)[0]
// «Dina Rojas» · «Dina y Jorge» · «Darío, Sofía y 2 más».
export const nombresCortos = (l) => (l.length === 1 ? l[0].nombre : l.length < 4 ? enumerar(l.map((p) => primerNombre(p.nombre))) : l.slice(0, 2).map((p) => primerNombre(p.nombre)).join(', ') + ' y ' + (l.length - 2) + '\u00a0más')
export const personasDe = (c) => [c.personas.docente, ...c.personas.disenadores, ...c.personas.auditores]
export const ORDENES = { reciente: 'Movimiento más reciente', parado: 'Más tiempo sin movimiento', antiguo: 'Más antiguos primero', curso: 'Nombre del curso' }
export function ordenar(lista, como) {
  const v = { reciente: (a, b) => ms(ultimoMovimiento(b)) - ms(ultimoMovimiento(a)), parado: (a, b) => Boolean(a.aprobado) - Boolean(b.aprobado) || ms(ultimoMovimiento(a)) - ms(ultimoMovimiento(b)),
    antiguo: (a, b) => ms(a.creado_en) - ms(b.creado_en), curso: (a, b) => a.curso.localeCompare(b.curso, 'es', { numeric: true }) }[como]
  return [...lista].sort((a, b) => v(a, b) || a.curso.localeCompare(b.curso, 'es', { numeric: true }))
}

// ---------------------------------------------------------------- quién participa y quién hizo qué (lo leen la pantalla y los archivos que se exportan)
export const asignacion = (p, ahora) => [p.asignado_en || p.desde ? 'Desde el ' + fechaCorta(p.asignado_en || p.desde, ahora) : '', p.asignado_por ? 'Asignó ' + p.asignado_por : ''].filter(Boolean)
export const salida = (p, ahora) => (!p.asignado ? ['Sin asignación registrada'] : [p.desde && p.hasta ? 'Del ' + fechaCorta(p.desde, ahora) + ' al ' + fechaCorta(p.hasta, ahora) : p.hasta ? 'Hasta el ' + fechaCorta(p.hasta, ahora) : '', p.quitado_por ? p.quitado_por + (p.eliminado ? ' eliminó la cuenta' : ' retiró la asignación') : ''].filter(Boolean))
// Cuántos movimientos tiene cada persona en el curso; el historial viene del más nuevo al más viejo. → Map(id → { n, ultimo, nombre })
export function movimientos(historial) {
  const m = new Map()
  for (const e of historial) if (e.actor_id) { const x = m.get(e.actor_id); if (x) x.n++; else m.set(e.actor_id, { n: 1, ultimo: e.creado_en, nombre: e.actor }) }
  return m
}
// Las cuatro partes del curso con su gente (quien más ha trabajado, primero). otros: los que ya no están asignados. sub(p): las líneas que van bajo el nombre.
export function participantes(d, mov, ahora) {
  const { docente, disenadores, auditores, calidad, otros = {} } = d.personas, n = (p) => (mov.get(p.id) || { n: 0 }).n
  const porTrabajo = (l) => [...(l || [])].sort((a, b) => n(b) - n(a)), sub = (p) => asignacion(p, ahora)
  const enviado = d.fases.find((f) => f.clave === 'diseno').desde
  return [
    { clave: 'docente', icono: 'unidades', titulo: 'Generó el curso', gente: [docente], otros: [], sub: () => ['Lo creó el ' + fechaCorta(d.creado_en, ahora), enviado ? 'Lo envió a diseño el ' + fechaCorta(enviado, ahora) : 'Aún no lo envía a diseño'] },
    { clave: 'diseno', icono: 'diseno', titulo: 'Diseño', gente: porTrabajo(disenadores), otros: porTrabajo(otros.diseno), sub, falta: enviado ? 'Lo asigna la coordinación' : 'Aún no se envía a diseño' },
    { clave: 'pedagogica', icono: 'pedagogica', titulo: 'Auditoría pedagógica', gente: porTrabajo(auditores), otros: porTrabajo(otros.pedagogica), sub, falta: 'Lo asigna la coordinación' },
    { clave: 'calidad', icono: 'calidad', titulo: 'Auditoría de calidad', gente: porTrabajo(calidad), otros: [], sub: (p) => (p.asignado ? sub(p) : [p.reviso ? 'Revisa este curso' : 'Puede asignárselo']), falta: 'Nadie tiene este rol todavía' }
  ]
}

const REV = { falta: 'Sin enviar', revision: 'En revisión', corregido: 'Corregido', aprobado: 'Aprobado', cambio: 'Cambió después', correccion: 'Por corregir' }
const REC = { PENDIENTE: 'Sin generar', EN_PROCESO: 'Generándose', POR_REVISAR: 'Por aprobar', GENERADO: 'Por aprobar', ERROR: 'Con error' }
const VID = { sin: ['falta', 'Sin generar'], en_curso: ['por_aprobar', 'Generándose'], revision: ['por_aprobar', 'Por aprobar'], listo: ['aprobado', 'Listo'], error: ['correccion', 'Con error'], cancelado: ['falta', 'Cancelado'], eliminado: ['falta', 'Eliminado'] }
// Cada uno → { estado, texto }: el estado da el color y el icono; el texto es lo que se lee.
export const estadoDocumento = (x) => ({ estado: x.estado, texto: { falta: 'Todavía sin documento', por_aprobar: 'Documento por aprobar', aprobado: 'Documento aprobado' }[x.estado] })
export const estadoGuion = (x) => ({ estado: x.estado, texto: { falta: 'Sin guion', por_aprobar: 'Por aprobar', aprobado: 'Aprobado' }[x.estado] })
export const estadoRecurso = (r) => ({ estado: r.aprobado ? 'aprobado' : r.estado === 'ERROR' ? 'correccion' : r.estado === 'PENDIENTE' ? 'falta' : 'por_aprobar', texto: r.aprobado ? 'Aprobado' : r.sin_aprobar ? 'Falta publicar' : REC[r.estado] || 'Por aprobar' })
export const estadoVideo = (v) => { const [estado, texto] = VID[v.estado] || VID.sin; return { estado, texto } }
export const estadoRevision = (x) => (x ? { estado: x.estado, texto: REV[x.estado] } : { estado: 'falta', texto: REV.falta }) // la de un recurso
export const estadoRecursos = (x) => (!x.total ? { estado: 'falta', texto: 'Sin recursos' } : x.aprobados >= x.total ? { estado: 'aprobado', texto: x.aprobados + ' de ' + x.total + ' aprobados' } : { estado: 'por_aprobar', texto: x.aprobados + ' de ' + x.total + ' listos' }) // los de un tema
// La auditoría de un tema. completo: todo aprobado, pero falta el paso que lo cierra.
export function estadoAuditoria(x) {
  const completo = x.estado === 'revision' && x.total > 0 && x.aprobados >= x.total
  return { estado: x.estado, completo, texto: x.estado === 'correccion' ? cuantos(x.correcciones, 'corrección', 'correcciones') : completo ? x.aprobados + ' de ' + x.total + ' aprobados' : x.estado === 'revision' && x.total ? 'En revisión · ' + x.aprobados + ' de ' + x.total : REV[x.estado] }
}

// ---------------------------------------------------------------- recorrido (línea de tiempo por fases)
const PASOS = [1, 2, 3, 5, 7, 14, 30, 60, 90, 180, 360]
// Un solo eje para todas las fases → { pos(fecha) en %, marcas: [{ x, texto }] }. Las marcas no se acercan al final, donde va «Hoy».
export function escala(desde, hasta, ahora = new Date(), maximo = 7) {
  const ini = ms(desde), fin = Math.max(ms(hasta), ini + HORA), pos = (v) => Math.min(100, Math.max(0, ((ms(v) - ini) / (fin - ini)) * 100))
  const paso = PASOS.find((d) => (fin - ini) / (d * DIA) <= maximo) || 720, marcas = [{ x: 0, texto: fechaCorta(ini, ahora) }]
  const d = new Date(medianoche(ini))
  for (;;) { d.setDate(d.getDate() + paso); const x = pos(d); if (d.getTime() >= fin || x > 92) break; if (x > 6) marcas.push({ x, texto: fechaCorta(d, ahora) }) }
  return { pos, marcas }
}
// Los tramos de una fase: Diseño empieza con la espera hasta que se asigna diseñador.
export function tramos(f, ahora = new Date()) {
  if (f.estado === 'pendiente') return []
  const fin = f.hasta || new Date(ahora).toISOString(), tono = f.estado === 'hecha' ? 'hecha' : f.estado === 'espera' ? 'espera' : 'curso'
  if (f.sin_asignar) return [{ tono: 'sin', desde: f.desde, hasta: fin }]
  if (f.espera_hasta && ms(f.espera_hasta) - ms(f.desde) > HORA && ms(f.espera_hasta) < ms(fin)) return [{ tono: 'sin', desde: f.desde, hasta: f.espera_hasta }, { tono, desde: f.espera_hasta, hasta: fin }]
  return [{ tono, desde: f.desde, hasta: fin }]
}

// ---------------------------------------------------------------- historial
const temasDe = (l) => (l && l.length ? (l.length === 1 ? 'el Tema ' + l[0] : 'los temas ' + enumerar(l)) : '')
const deUnidad = (u) => (u == null ? '' : ' de la Unidad ' + u)
const unidades = (l) => (!l || !l.length ? 'las unidades' : l.length === 1 ? 'la Unidad ' + l[0] : 'las unidades ' + enumerar(l))
const guionesDe = (e) => { const t = temasDe(e.temas); return (!t ? 'los guiones' : e.temas.length === 1 ? 'el guion del Tema ' + e.temas[0] : 'los guiones de ' + t) + deUnidad(e.unidad) }
const auditoria = (e) => (e.nivel === 2 ? 'auditoría de calidad' : 'auditoría pedagógica')
const parte = (p, cod) => (p && p !== 'recurso' && PARTES[p] ? PARTES[p].con + ' de ' + cod : cod)
const temasUnidad = (e) => (temasDe(e.temas) || 'un tema') + deUnidad(e.unidad)

// «el video de U1-T1-R2» · «3 videos» · «un video» (de antes, sin saber cuál).
const video = (e, n = 1) => (n > 1 ? n + ' videos' : e.codigo ? 'el video de ' + e.codigo : 'un video')
const CAMPOS = { nombre: 'el nombre', programa: 'el programa', syllabus: 'el enlace del syllabus', carpeta: 'la carpeta de Drive' }
const MENSAJE = { correccion: 'una corrección que había pedido', corregido: 'su «Ya lo corregí»', comentario: 'un comentario', chat: 'un mensaje del chat' }

// Cada tipo de paso: [tono, icono, fase, frase(e, n)]. La frase sigue al nombre de la persona. n: cuántos recursos reúne la línea (codigos los nombra aparte).
const T = {
  curso_creado: ['hito', 'curso', 'unidades', (e) => (e.datos.montado ? 'montó el curso con lo que ya tenía' : 'creó el curso')],
  curso_cambiado: ['trabajo', 'lapiz', 'unidades', (e) => 'cambió ' + (enumerar((e.datos.campos || []).map((c) => CAMPOS[c]).filter(Boolean)) || 'los datos') + ' del curso'],
  bibliografia_leida: ['trabajo', 'doc', 'unidades', (e) => 'leyó la bibliografía del syllabus' + (e.datos.cuantas ? ' (' + cuantos(e.datos.cuantas, 'referencia', 'referencias') + ')' : '')],
  unidades_pedidas: ['trabajo', 'doc', 'unidades', () => 'mandó a crear los documentos de las unidades'],
  unidades_creadas: ['trabajo', 'doc', 'unidades', (e) => (e.datos.unidades.length === 1 ? 'creó el documento de ' : 'creó los documentos de ') + unidades(e.datos.unidades)],
  unidades_aprobadas: ['aprobado', 'check', 'unidades', (e) => 'aprobó ' + unidades(e.datos.unidades)],
  unidades_reabiertas: ['trabajo', 'volver', 'unidades', (e) => 'quitó la aprobación de ' + unidades(e.datos.unidades)],
  guiones_pedidos: ['trabajo', 'guion', 'guiones', (e) => 'mandó a generar los guiones' + deUnidad(e.unidad)],
  guiones_generados: ['trabajo', 'guion', 'guiones', (e) => (e.datos.otra_vez ? 'volvió a generar' : 'generó') + ' los guiones' + deUnidad(e.unidad)],
  guiones_aprobados: ['aprobado', 'check', 'guiones', (e) => 'aprobó ' + guionesDe(e)],
  guiones_reabiertos: ['trabajo', 'volver', 'guiones', (e) => 'quitó la aprobación de ' + guionesDe(e)],
  guion_cambiado: ['trabajo', 'guion', 'guiones', (e) => 'reemplazó ' + guionesDe(e)],
  guion_actualizado: ['trabajo', 'guion', 'guiones', (e) => 'actualizó ' + guionesDe(e) + ' con los cambios de su documento'],
  evaluaciones_pedidas: ['trabajo', 'guion', 'guiones', (e) => 'mandó a generar las evaluaciones' + deUnidad(e.unidad)],
  evaluaciones_listas: ['trabajo', 'guion', 'guiones', (e) => (e.datos.error ? 'no se pudieron generar' : 'quedaron listas') + ' las evaluaciones' + deUnidad(e.unidad)],
  guia_generada: ['trabajo', 'doc', 'guiones', (e) => 'generó la guía de la asignatura' + (e.datos.drive ? ' y quedó en Drive' : '')],
  sustento_generado: ['trabajo', 'doc', 'guiones', (e) => 'generó el sustento epistemológico de ' + unidades(e.datos.unidades)],
  presentaciones_tema: ['trabajo', 'doc', 'diseno', (e) => (e.datos.drive ? 'guardó en Drive ' : 'descargó ') + (e.datos.cuantas === 1 ? 'una presentación de tema' : e.datos.cuantas ? e.datos.cuantas + ' presentaciones de tema' : 'las presentaciones de tema')],
  enviado_diseno: ['hito', 'enviar', 'diseno', () => 'envió el curso a diseño'],
  disenador_asignado: ['persona', 'persona', 'diseno', (e) => 'asignó a ' + (e.datos.persona || 'una persona') + ' para diseñar el curso'],
  disenador_quitado: ['persona', 'persona', 'diseno', (e) => (e.datos.eliminado ? 'eliminó la cuenta de ' + e.datos.persona + ', que diseñaba el curso' : 'quitó a ' + (e.datos.persona || 'una persona') + ' del diseño del curso')],
  devuelto_diseno: ['hito', 'enviar', 'diseno', () => 'devolvió el curso a diseño'],
  matrices_pedidas: ['trabajo', 'tabla', 'diseno', (e) => ({ regenerar: 'volvió a generar', actualizar: 'actualizó' }[e.datos.modo] || 'mandó a generar') + ' las matrices' + (e.datos.unidades ? ' de ' + unidades(e.datos.unidades) : '')],
  sin_plantillas: ['trabajo', 'tabla', 'diseno', (e) => (e.datos.activo ? 'dejó que el curso pase sin plantillas' : 'quitó la excepción de pasar sin plantillas')],
  matrices_listas: ['trabajo', 'tabla', 'diseno', (e) => { const de = (l) => (l && l.length ? unidades(l) : ''), ok = de(e.datos.unidades), mal = de(e.datos.errores); return (ok ? 'quedaron listas las matrices de ' + ok : '') + (mal ? (ok ? '; ' : '') + 'no se pudieron generar las de ' + mal : '') || 'terminó la generación de matrices' }],
  actividades_actualizadas: ['trabajo', 'tabla', 'diseno', (e) => 'actualizó las actividades de la matriz' + deUnidad(e.unidad)],
  recursos_pedidos: ['trabajo', 'recurso', 'diseno', (e) => {
    const c = e.datos.codigos || [], m = e.datos.modo, us = e.datos.unidades ? ' de ' + unidades(e.datos.unidades) : ''
    if (m === 'regenerar') return 'mandó a generar otra vez ' + (c.length === 1 ? c[0] : c.length ? c.length + ' recursos' : 'recursos')
    return m === 'reintentar' ? 'mandó a generar otra vez los recursos con error' : m === 'completar' ? 'mandó a completar ' + (c.length ? cuantos(c.length, 'recurso', 'recursos') : 'los recursos incompletos') : 'mandó a generar los recursos' + us
  }],
  recursos_listos: ['trabajo', 'recurso', 'diseno', (e) => (e.datos.generados === 1 ? 'se generó 1 recurso' : e.datos.generados ? 'se generaron ' + e.datos.generados + ' recursos' : 'no se generó ningún recurso') + (e.datos.errores ? ' y ' + e.datos.errores + (e.datos.errores === 1 ? ' quedó con error' : ' quedaron con error') : '')],
  cola_quitada: ['trabajo', 'volver', 'diseno', (e) => { const c = e.datos.codigos || []; return 'quitó ' + (e.codigo || (c.length > 1 ? c.length + ' recursos' : c[0] || 'recursos')) + ' de los que esperaban para generarse' }],
  recurso_editado: ['trabajo', 'lapiz', null, (e, n) => n === 1 && String(e.datos.partes) === 'imagen' ? 'cambió la imagen de ' + (e.codigo || 'un recurso') : (e.nivel ? 'corrigió textos de ' : 'editó ') + (n > 1 ? n + ' recursos' : !e.codigo ? 'los recursos' : (e.datos.partes || []).length === 1 ? parte(e.datos.partes[0], e.codigo) : e.codigo)],
  // «Aprobar y publicar» del diseñador. No dice «aprobó»: se confundía con la aprobación de un auditor.
  recurso_aprobado: ['publicado', 'enviar', 'diseno', (e, n) => 'publicó ' + (n > 1 ? n + ' recursos' : e.codigo || 'un recurso')],
  curso_republicado: ['trabajo', 'enviar', 'diseno', (e) => 'volvió a publicar ' + (e.datos.cuantos ? cuantos(e.datos.cuantos, 'recurso aprobado', 'recursos aprobados') : 'los recursos aprobados')],
  variante_cambiada: ['trabajo', 'recurso', 'diseno', (e, n) => { const c = deRecurso(e.codigo), p = e.datos.partes || [parteDeCodigo(e.codigo)]; return (e.datos.primera ? 'eligió' : 'cambió') + ' la plantilla de ' + (n > 1 ? n + ' recursos' : !c ? 'un recurso' : p.length > 1 ? c + ' y la de su actividad' : p[0] === 'actividad' ? 'la actividad de ' + c : c) }],
  variantes_guiones: ['trabajo', 'recurso', 'diseno', (e) => 'aplicó las plantillas que piden los guiones' + deUnidad(e.unidad)],
  actividad_separada: ['trabajo', 'recurso', 'diseno', (e) => 'separó la actividad de ' + (e.codigo || 'un recurso')],
  actividad_unida: ['trabajo', 'recurso', 'diseno', (e) => 'unió la actividad a ' + (e.codigo || 'su recurso')],
  voz_revisada: ['trabajo', 'recurso', 'diseno', (e, n) => 'revisó el botón de audio de ' + (n > 1 ? n + ' recursos' : e.codigo || 'un recurso')],
  recurso_descargado: ['trabajo', 'bajar', null, (e, n) => 'descargó ' + (e.datos.unidad ? 'los HTML de la Unidad ' + e.datos.unidad + ' (' + cuantos(e.datos.cuantos, 'recurso', 'recursos') + ')' : n > 1 ? n + ' recursos' : !e.codigo ? 'recursos' : (e.datos.partes || []).length === 1 ? parte(e.datos.partes[0], e.codigo) : e.codigo)],
  videos_pedidos: ['trabajo', 'video', 'diseno', (e) => 'mandó a generar ' + (e.codigo ? 'el video de ' + e.codigo : e.datos.cuantos > 1 ? e.datos.cuantos + ' videos' : 'videos') + (e.datos.sin_revision ? ', sin revisión ni auditoría' : '')],
  video_listo: ['trabajo', 'video', 'diseno', (e, n) => (n > 1 ? 'quedaron listos ' : 'quedó listo ') + video(e, n)],
  video_fallo: ['corregir', 'video', 'diseno', (e, n) => (n > 1 ? 'fallaron ' : 'falló ') + video(e, n) + (n === 1 && e.datos.motivo ? ': ' + String(e.datos.motivo).replace(/[.\s]+$/, '') : '')],
  video_rechazado: ['corregir', 'video', 'diseno', (e, n) => 'se ' + (n > 1 ? 'rechazaron ' : 'rechazó ') + video(e, n) + ' en su revisión'],
  video_a_auditoria: ['hito', 'enviar', null, (e, n) => 'mandó ' + video(e, n) + ' a ' + auditoria(e)],
  video_correccion: ['corregir', 'lapiz', null, (e, n) => 'pidió ' + (n === 1 && e.datos.cuantas ? cuantos(e.datos.cuantas, 'corrección', 'correcciones') : 'correcciones') + ' en ' + video(e, n)],
  video_corregido: ['corregido', 'check', null, (e, n) => 'corrigió ' + video(e, n) + ' y volvió a ' + auditoria(e)],
  video_auditado: ['aprobado', 'check', null, (e, n) => 'aprobó ' + video(e, n) + ' en ' + auditoria(e)],
  // Los de antes de la auditoría los aprobaba quien los hacía; ahora esto es generar el que ya tiene las dos aprobaciones.
  video_aprobado: ['aprobado', 'video', 'diseno', (e, n) => (e.datos.auditado ? 'mandó a generar ' : 'aprobó ') + video(e, n) + (e.datos.auditado ? (n > 1 ? ' ya aprobados' : ' ya aprobado') : '')],
  video_cancelado: ['trabajo', 'video', 'diseno', (e, n) => 'canceló ' + video(e, n)],
  video_reintentado: ['trabajo', 'video', 'diseno', (e, n) => (e.datos.subir ? 'volvió a subir ' : 'volvió a intentar ') + video(e, n)],
  video_editables: ['trabajo', 'video', 'diseno', (e, n) => 'pidió los archivos editables de' + (n > 1 || !e.codigo ? ' ' + video(e, n) : 'l video de ' + e.codigo)],
  video_eliminado: ['trabajo', 'video', 'diseno', (e, n) => 'eliminó ' + video(e, n)],
  correccion_pedida: ['corregir', 'lapiz', 'diseno', (e) => 'pidió al docente una corrección en ' + (e.codigo || 'un recurso')],
  correccion_corregida: ['corregido', 'check', 'diseno', (e) => 'marcó como corregido ' + (e.codigo || 'un recurso')],
  correccion_cerrada: ['aprobado', 'check', 'diseno', (e) => 'cerró la corrección de ' + (e.codigo || 'un recurso')],
  correccion_reabierta: ['corregir', 'volver', 'diseno', (e) => 'reabrió la corrección de ' + (e.codigo || 'un recurso')],
  correccion_mensaje: ['mensaje', 'chat', 'diseno', (e) => 'escribió sobre la corrección de ' + (e.codigo || 'un recurso')],
  auditor_asignado: ['persona', 'persona', null, (e) => 'asignó a ' + (e.datos.persona || 'una persona') + ' a la ' + auditoria(e)],
  auditor_quitado: ['persona', 'persona', null, (e) => (e.datos.eliminado ? 'eliminó la cuenta de ' + e.datos.persona + ', que hacía la ' + auditoria(e) : 'quitó a ' + (e.datos.persona || 'una persona') + ' de la ' + auditoria(e))],
  temas_enviados: ['hito', 'enviar', null, (e) => 'envió ' + temasUnidad(e) + ' a ' + auditoria(e)],
  temas_reenviados: ['hito', 'enviar', null, (e) => 'envió de nuevo ' + temasUnidad(e) + ' a ' + auditoria(e)],
  curso_devuelto: ['hito', 'volver', 'pedagogica', (e) => (e.datos.parcial ? 'devolvió a diseño los temas que estaba revisando' : 'devolvió el curso a diseño') + ', sin pedir correcciones'],
  temas_a_calidad: ['hito', 'enviar', 'calidad', (e) => 'aprobó ' + temasUnidad(e) + ' y ' + ((e.temas || []).length > 1 ? 'los' : 'lo') + ' envió a auditoría de calidad'],
  auditoria_parte: ['aprobado', 'check', null, (e, n) => 'aprobó ' + (n > 1 ? 'partes de ' + n + ' recursos' : (conArticulo(Object.keys(PARTES).filter((p) => (e.datos.partes || []).includes(p))) || 'una parte') + ' de ' + (e.codigo || 'un recurso')) + ' en ' + auditoria(e)],
  auditoria_aprobado: ['aprobado', 'check', null, (e, n) => (e.datos.publicado ? 'aprobó con sus cambios y publicó ' : 'aprobó ') + (n > 1 ? n + ' recursos' : e.codigo || (e.datos.veces ? cuantos(e.datos.veces, 'recurso', 'recursos') : 'un recurso')) + ' en ' + auditoria(e)],
  unidad_calidad: ['aprobado', 'sello', 'calidad', (e) => 'aprobó ' + (e.unidad == null ? 'una unidad' : 'la Unidad ' + e.unidad) + ' en auditoría de calidad'],
  curso_aprobado: ['aprobado', 'sello', 'calidad', () => 'aprobó el curso completo'],
  capturas_atendidas: ['corregido', 'check', null, (e, n) => 'atendió las correcciones sobre capturas de ' + (n > 1 ? n + ' recursos' : e.codigo || 'un recurso')],
  capturas_revisadas: ['trabajo', 'lapiz', null, (e, n) => 'revisó las correcciones sobre capturas de ' + (n > 1 ? n + ' recursos' : e.codigo || 'un recurso')],
  mensaje_eliminado: ['trabajo', 'chat', null, (e) => 'eliminó ' + (MENSAJE[e.datos.era] || 'un mensaje') + (e.codigo ? ' en ' + e.codigo : deUnidad(e.unidad))],
  aud_correccion: ['corregir', 'lapiz', null, (e) => 'pidió corregir ' + parte(e.datos.parte, e.codigo || 'un recurso')],
  aud_corregido: ['corregido', 'check', null, (e) => 'marcó como corregido ' + (e.codigo || 'un recurso')],
  aud_comentario: ['mensaje', 'chat', null, (e) => 'comentó en ' + (e.codigo || 'un recurso')],
  aud_chat: ['mensaje', 'chat', null, (e) => 'escribió en el chat' + deUnidad(e.unidad)]
}
export const TIPOS = Object.keys(T)
// «variante_cambiada» de una actividad llega con el código de la actividad (U1-T1-A2): para quien lee es la de su recurso (U1-T1-R2).
export const deRecurso = (codigo) => (codigo ? String(codigo).replace(/-A(\d+)$/, '-R$1') : codigo)
const parteDeCodigo = (codigo) => (/-A\d+$/.test(codigo || '') ? 'actividad' : 'recurso')
// Descargar no hace avanzar el curso: está en el historial, pero no cuenta como último movimiento.
export const mueve = (e) => e.tipo !== 'recurso_descargado'
export const faseEvento = (e) => (T[e.tipo] && T[e.tipo][2]) || (e.nivel === 2 ? 'calidad' : e.nivel === 1 ? 'pedagogica' : 'diseno')
const aparte = (e, n) => {
  const l = []
  if (e.tipo === 'guiones_generados' && e.datos.cuantos) l.push(cuantos(e.datos.cuantos, 'guion', 'guiones'))
  if (e.codigo && n === 1 && e.datos.veces > 1) l.push(cuantos(e.datos.veces, 'vez', 'veces'))
  if (e.corrige && !e.falta) l.push('por la corrección pedida')
  if (e.tipo === 'variantes_guiones' && e.datos.cuantas) l.push(cuantos(e.datos.cuantas, 'recurso', 'recursos'))
  if (e.tipo === 'curso_devuelto' && e.datos.temas) l.push(cuantos(e.datos.temas.reduce((s, u) => s + u.temas.length, 0), 'tema', 'temas'))
  return l.join(' · ')
}
// → { tono, icono, fase, texto, aparte }. Sin persona conocida, la frase va sola («Se aprobó…», «Quedaron listas…»).
export function textoEvento(e, n = 1) {
  const ev = { ...e, datos: e.datos || {} }, t = T[e.tipo]
  if (!t) return { tono: 'trabajo', icono: 'recurso', fase: faseEvento(e), texto: ev.actor ? 'hizo un cambio' : 'Hubo un cambio', aparte: '' }
  if (/^unidades_/.test(e.tipo) && !Array.isArray(ev.datos.unidades)) ev.datos = { ...ev.datos, unidades: [] }
  const frase = t[3](ev, n), sola = /^(matrices_listas|recursos_listos|evaluaciones_listas|video_listo|video_fallo|video_rechazado)$/.test(e.tipo) ? mayuscula(frase) : 'Se ' + frase
  return { tono: t[0], icono: t[1], fase: faseEvento(e), texto: textoDelCurso(ev.actor ? frase : sola), aparte: aparte(ev, n) }
}

// Lo repetido va en una sola línea: la misma persona haciendo lo mismo en varios recursos seguidos, con menos de 3 horas entre uno y otro.
const SE_JUNTAN = new Set(['recurso_aprobado', 'recurso_editado', 'auditoria_parte', 'auditoria_aprobado', 'variante_cambiada', 'recurso_descargado', 'voz_revisada', 'video_listo', 'video_fallo', 'video_a_auditoria', 'video_correccion', 'video_corregido', 'video_auditado', 'video_aprobado', 'video_cancelado', 'video_reintentado', 'video_editables', 'video_eliminado'])
// historial (del más nuevo al más viejo) → [{ dia, pausa, lineas: [{ ...evento, juntos: [eventos] }] }]. pausa: días completos sin nada antes de ese día (hacia el más viejo).
export function porDias(historial) {
  const dias = []
  for (const e of historial) {
    const k = medianoche(e.creado_en)
    if (!dias.length || dias[dias.length - 1].dia !== k) dias.push({ dia: k, pausa: 0, lineas: [] })
    const { lineas } = dias[dias.length - 1], u = lineas[lineas.length - 1]
    if (u && e.codigo && u.codigo && SE_JUNTAN.has(e.tipo) && u.tipo === e.tipo && u.actor_id === e.actor_id && u.nivel === e.nivel && !u.corrige === !e.corrige && !u.falta === !e.falta && !(u.datos || {}).publicado === !(e.datos || {}).publicado && !(u.datos || {}).primera === !(e.datos || {}).primera && ms(u.juntos[u.juntos.length - 1].creado_en) - ms(e.creado_en) < 3 * HORA) u.juntos.push(e)
    else lineas.push({ ...e, juntos: [e] })
  }
  dias.forEach((d, i) => { if (dias[i + 1]) d.pausa = Math.max(0, diasEntre(dias[i + 1].dia, d.dia) - 1) })
  return dias
}
// Una línea ya junta: cuántos recursos DISTINTOS reúne y, si es uno solo, cuántas veces se hizo y en qué partes → { ...textoEvento, codigos }.
export function textoLinea(l) {
  if (l.tipo === 'variante_cambiada' && l.codigo) l = { ...l, juntos: l.juntos.map((x) => ({ ...x, codigo: deRecurso(x.codigo), datos: { ...x.datos, partes: [parteDeCodigo(x.codigo)] } })) }
  const codigos = [...new Set(l.juntos.map((x) => x.codigo))].sort((a, b) => String(a).localeCompare(String(b), 'es', { numeric: true })), n = codigos.length
  if (l.juntos.length === 1 && !l.codigo) return { ...textoEvento(l), codigos: ((l.datos || {}).codigos || []).length > 1 ? l.datos.codigos : [] } // un pedido de varios: cuáles
  if (n > 1 || l.juntos.length === 1) return { ...textoEvento(l, n), codigos: n > 1 ? codigos : [] }
  const d = l.juntos.map((x) => x.datos || {}), partes = [...new Set(d.flatMap((x) => x.partes || []))]
  const veces = l.tipo === 'variante_cambiada' ? Math.max(...partes.map((p) => d.filter((x) => x.partes[0] === p).length)) : d.reduce((s, x) => s + (x.veces || 1), 0) // el recurso y su actividad no son dos veces
  return { ...textoEvento({ ...l, datos: { ...l.datos, veces, ...(partes.length ? { partes } : {}) } }), codigos: [] }
}
// Qué hizo el diseñador mientras un auditor tenía pedida una corrección en ese recurso (corrige) y qué publicó sin devolvérselo todavía (falta). Al devolver el curso, lo que pedía el pedagógico deja de estar pendiente.
const RESPONDE = new Set(['recurso_editado', 'recurso_aprobado', 'variante_cambiada', 'recursos_pedidos', 'actividad_separada', 'actividad_unida'])
export function conCorrecciones(historial) {
  const abiertas = new Map(), publicados = []
  const salida = [...historial].reverse().map((e) => {
    if (e.tipo === 'aud_correccion') { if (!abiertas.has(e.codigo)) abiertas.set(e.codigo, { cerrada: false, nivel: e.nivel }) }
    else if (e.tipo === 'curso_devuelto') { for (const [k, x] of abiertas) if (x.nivel === 1) { x.cerrada = true; abiertas.delete(k) } }
    else if ((e.tipo === 'aud_corregido' || e.tipo === 'auditoria_aprobado') && abiertas.has(e.codigo)) { abiertas.get(e.codigo).cerrada = true; abiertas.delete(e.codigo) }
    const cods = e.codigo ? [deRecurso(e.codigo)] : (e.datos && e.datos.codigos) || []
    if (e.nivel || !RESPONDE.has(e.tipo) || !cods.length || !cods.every((c) => abiertas.has(c))) return e
    const x = { ...e, corrige: true }
    if (e.tipo === 'recurso_aprobado') publicados.push([x, abiertas.get(e.codigo)])
    return x
  })
  for (const [x, c] of publicados) if (!c.cerrada) x.falta = true
  return salida.reverse()
}
export const nombreDia = (v, ahora = new Date()) => {
  const n = diasEntre(v, ahora), d = new Date(v)
  return n === 0 ? 'Hoy' : n === 1 ? 'Ayer' : mayuscula(d.toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'long', ...(d.getFullYear() === ahora.getFullYear() ? {} : { year: 'numeric' }) }))
}
