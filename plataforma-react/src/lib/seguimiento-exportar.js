// «Exportar» de Seguimiento: la lista (los cursos que se están viendo) o un curso completo, en Excel o en PDF (seguimiento-pdf.js). Se arma en el navegador con los mismos textos de la pantalla.
// Lo que las personas escribieron (correcciones, comentarios, chats) no va en los archivos: solo quién hizo cada cosa y cuándo.
import { conAgrupacion, textoDelCurso } from './agrupacion.js'
import { ESTADO_FASE, PARADO, avanceFase, conCorrecciones, deRecurso, desdeCuando, diasParado, estadoAuditoria, estadoDocumento, estadoGuion, estadoRecurso, estadoRevision, estadoVideo, faseEvento, fechaLarga, mayuscula, movimientos, mueve, nombreDeFase, participantes, porCorregir, queHace, textoEvento, titular, ultimoMovimiento } from './trazabilidad.js'
import { pdfCurso, pdfLista } from './seguimiento-pdf.js'
import { crearXlsx } from './xlsx.js'

const DIA = 86400000
const fecha = (v) => (v ? new Date(v) : null)
const dias = (a, b) => Math.max(0, Math.floor((new Date(b) - new Date(a)) / DIA))
const nombres = (l) => (l || []).map((p) => p.nombre).join(', ')
const enviadoADiseno = (c) => c.fases.find((f) => f.clave === 'diseno').desde

// El color de cada estado en las celdas de Excel (estilos de xlsx.js).
const COLOR = { aprobado: 'aprobado', corregido: 'azul', correccion: 'corregir', cambio: 'cambio', revision: 'verde', por_aprobar: 'verde', falta: 'apagado' }
const estado = ({ estado: e, texto }) => ({ v: texto, e: COLOR[e] })
const SIN = { v: 'Sin asignar', e: 'corregir' }

// Cada columna: [título, ancho, tipo, valor(x, ahora)]. Así el título y el dato que lleva van siempre juntos.
const hoja = (nombre, titulo, apoyo, columnas, lista, ahora, vacia) => ({ nombre, titulo, apoyo, vacia: textoDelCurso(vacia), columnas: columnas.map(([t, ancho, tipo]) => ({ t: textoDelCurso(t), ancho, tipo })), filas: lista.map((x) => columnas.map((c) => c[3](x, ahora))) })

// En la lista hay cursos por unidades y por módulos: cada renglón, con la palabra del suyo. cursoDe(x): el curso de ese renglón.
const porCurso = (columnas, cursoDe = (x) => x) => columnas.map(([t, ancho, tipo, valor]) => [t, ancho, tipo, (x, ahora) => conAgrupacion(cursoDe(x), () => valor(x, ahora))])

// Quién tiene el curso y qué hace. Con varios a la vez, una línea por cada uno.
export const loTiene = (c) => (c.aprobado ? 'Terminado' : [...new Set(c.tiene.flatMap((t) => (t.personas.length ? t.personas.map((p) => p.nombre) : ['Coordinación'])))].join(', '))
const quePasa = (c) => c.tiene.map((t) => (c.tiene.length > 1 ? (nombres(t.personas) || 'Coordinación') + ': ' : '') + queHace(t)).join('\n')
// «Dina Rojas publicó U1-T1-R1»: el último paso que hizo avanzar el curso.
export const queFue = (u) => (u ? mayuscula((u.actor ? u.actor + ' ' : '') + textoEvento(u).texto) : '')
// Mientras nadie de calidad lo tenga, la lista trae a todos los que podrían tomarlo: esos no son sus auditores.
const deCalidad = (c) => { const l = c.personas.calidad || [], suyos = l.filter((p) => p.asignado); return suyos.length ? nombres(suyos) : l.some((p) => p.asignado === false) && c.fases[4].estado !== 'pendiente' ? SIN : '' }

const CURSOS = [
  ['Curso', 46, 'fuerte', (c) => c.curso],
  ['Programa', 34, '', (c) => c.programa],
  ['Formación', 18, '', (c) => c.nivel],
  ['En qué va', 32, '', (c) => ({ v: titular(c), e: c.aprobado ? 'aprobado' : 'fuerte' })],
  ['Días en eso', 11, 'num', (c, ahora) => (c.aprobado ? null : dias(desdeCuando(c), ahora))],
  ['Lo tiene', 32, '', loTiene],
  ['Qué está haciendo o qué falta', 46, '', quePasa],
  ['Correcciones por atender', 15, 'num', (c) => { const n = porCorregir(c); return n ? { v: n, e: 'corregirNum' } : n }],
  ['Último movimiento', 22, 'hora', (c) => fecha(ultimoMovimiento(c))],
  ['Días sin movimiento', 13, 'num', (c, ahora) => { const n = diasParado(c, ahora); return c.aprobado ? null : n >= PARADO ? { v: n, e: 'corregirNum' } : n }],
  ['Qué fue', 48, '', (c) => queFue(c.ultimo)],
  ['Docente', 28, '', (c) => c.personas.docente.nombre],
  ['Diseñadores', 34, '', (c) => (c.fases[2].sin_asignar ? SIN : nombres(c.personas.disenadores))],
  ['Auditores pedagógicos', 34, '', (c) => (c.fases[3].sin_asignar ? SIN : nombres(c.personas.auditores))],
  ['Auditores de calidad', 34, '', deCalidad],
  ['Unidades', 11, 'num', (c) => c.cifras.unidades],
  ['Temas', 10, 'num', (c) => c.cifras.temas],
  ['Recursos (sin los videos)', 13, 'num', (c) => c.cifras.recursos],
  ['Recursos publicados', 13, 'num', (c) => c.cifras.recursos_aprobados],
  ['Creado', 13, 'dia', (c) => fecha(c.creado_en)],
  ['Enviado a diseño', 13, 'dia', (c) => fecha(enviadoADiseno(c))],
  ['Aprobado', 13, 'dia', (c) => fecha(c.aprobado && c.aprobado.en)],
  ['Lo aprobó', 28, '', (c) => c.aprobado && c.aprobado.por]
]

const espera = (f) => { const n = f.espera_hasta ? dias(f.desde, f.espera_hasta) : 0; return !n ? '' : (n === 1 ? 'El primer día' : 'Los primeros ' + n + ' días') + ' esperó a que se asignara diseñador' }
const FASE = [
  ['Fase', 24, 'fuerte', ({ f }) => nombreDeFase(f.clave)],
  ['Estado', 24, '', ({ f }) => (f.sin_asignar ? SIN : { v: ESTADO_FASE[f.estado], e: { hecha: 'aprobado', en_curso: 'verde', espera: 'azul', pendiente: 'apagado' }[f.estado] })],
  ['Avance', 42, '', ({ f }) => (f.estado === 'pendiente' ? '' : avanceFase(f))],
  ['Desde', 13, 'dia', ({ f }) => fecha(f.estado === 'pendiente' ? null : f.desde)],
  ['Hasta', 13, 'dia', ({ f }) => fecha(f.hasta)],
  ['Días', 9, 'num', ({ f }, ahora) => (f.estado === 'pendiente' ? null : dias(f.desde, f.hasta || ahora))],
  ['Nota', 52, '', ({ f }) => [f.aprox ? 'La fecha en que terminó es aproximada' : '', espera(f)].filter(Boolean).join('. ')]
]

const PERSONAS = [
  ['Participa en', 24, 'fuerte', (x) => x.caja.titulo],
  ['Persona', 32, '', (x) => (x.p ? x.p.nombre : SIN)],
  ['Situación', 58, '', ({ caja, p, fuera }) => (!p ? caja.falta : [fuera ? (p.asignado ? 'Ya no tiene el curso' : 'Participó, sin asignación registrada') : caja.clave === 'docente' ? 'Docente del curso' : p.asignado || caja.clave !== 'calidad' ? 'Tiene el curso asignado' : caja.sub(p)[0], p.quitado_por ? p.quitado_por + (p.eliminado ? ' eliminó la cuenta' : ' retiró la asignación') : p.eliminado ? 'cuenta eliminada' : ''].filter(Boolean).join(' · '))],
  ['Desde', 13, 'dia', ({ caja, p, d }) => fecha(!p ? null : caja.clave === 'docente' ? d.creado_en : p.asignado_en || p.desde)],
  ['Hasta', 13, 'dia', ({ p }) => fecha(p && p.hasta)],
  ['Lo asignó', 28, '', ({ p }) => p && p.asignado_por],
  ['Movimientos', 14, 'num', ({ p, mov }) => (p ? (mov.get(p.id) || { n: 0 }).n : null)],
  ['Último movimiento', 22, 'hora', ({ p, mov }) => fecha(p && (mov.get(p.id) || {}).ultimo)]
]

// Quién y cuándo, de las dos auditorías de un tema: si no está aprobado, la persona es quien lo envió.
const TEMAS = [
  ['Código', 11, 'fuerte', ({ u, t }) => 'U' + u.unidad + (t ? '-T' + t.tema : '')],
  ['Unidad', 10, 'num', ({ u }) => u.unidad],
  ['Nombre de la unidad', 38, '', ({ u }) => u.nombre],
  ['Tema', 9, 'num', ({ t }) => t && t.tema],
  ['Nombre del tema', 42, '', ({ t }) => t && t.nombre],
  ['Documento de la unidad', 24, '', ({ u }) => estado(estadoDocumento(u.documento))],
  ['Aprobó el documento', 26, '', ({ u }) => u.documento.por],
  ['Fecha del documento', 14, 'dia', ({ u }) => fecha(u.documento.en)],
  ['Guion', 15, '', ({ t }) => t && estado(estadoGuion(t.guion))],
  ['Aprobó el guion', 26, '', ({ t }) => t && t.guion.por],
  ['Fecha del guion', 13, 'dia', ({ t }) => fecha(t && t.guion.en)],
  ['Recursos', 11, 'num', ({ t }) => t && t.recursos.total],
  ['Recursos aprobados', 13, 'num', ({ t }) => t && t.recursos.aprobados],
  ['Videos', 9, 'num', ({ t }) => t && (t.videos ? t.videos.total : 0)],
  ['Videos listos', 9, 'num', ({ t }) => t && (t.videos ? t.videos.listos : 0)],
  ['Auditoría pedagógica', 24, '', ({ t }) => t && estado(estadoAuditoria(t.pedagogica))],
  ['Envió o aprobó (pedagógica)', 26, '', ({ t }) => t && t.pedagogica.por],
  ['Fecha (pedagógica)', 15, 'dia', ({ t }) => fecha(t && t.pedagogica.en)],
  ['Auditoría de calidad', 24, '', ({ t }) => t && estado(estadoAuditoria(t.calidad))],
  ['Envió o aprobó (calidad)', 26, '', ({ t }) => t && t.calidad.por],
  ['Fecha (calidad)', 13, 'dia', ({ t }) => fecha(t && t.calidad.en)]
]

// Un video y su actividad van en renglones aparte, como en la pantalla: los auditores revisan la actividad, no el video.
const firmaVideo = (v) => v.eliminado || v.aprobado || (v.listo_en ? { en: v.listo_en } : {})
const firma = (x) => (x.video ? firmaVideo(x.r.video) : x.r), genero = (x) => (x.video ? x.r.video : x.r.generado) || {}
const noPasa = { v: 'No pasa por auditoría', e: 'apagado' }
const RECURSOS = [
  ['Código', 14, 'fuerte', ({ r }) => r.codigo],
  ['Título', 46, '', ({ r }) => r.titulo],
  ['Qué es', 20, '', ({ r, video }) => (video ? 'Video' : r.actividad ? 'Actividad del video' : r.formato || 'Recurso')],
  ['Unidad', 10, 'num', ({ u }) => u.unidad],
  ['Tema', 9, 'num', ({ t }) => t.tema],
  ['Lo generó', 26, '', (x) => genero(x).por],
  ['Generado el', 13, 'dia', (x) => fecha(genero(x).en)],
  ['Estado', 18, '', ({ r, video }) => estado(video ? estadoVideo(r.video) : estadoRecurso(r))],
  ['Quién (estado)', 26, '', (x) => firma(x).por],
  ['Fecha (estado)', 13, 'dia', (x) => fecha(firma(x).en)],
  ['Auditoría pedagógica', 22, '', ({ r, video }) => (video ? noPasa : estado(estadoRevision(r.pedagogica)))],
  ['Aprobó (pedagógica)', 26, '', ({ r, video }) => !video && r.pedagogica && r.pedagogica.por],
  ['Fecha (pedagógica)', 15, 'dia', ({ r, video }) => fecha(!video && r.pedagogica && r.pedagogica.en)],
  ['Auditoría de calidad', 22, '', ({ r, video }) => (video ? noPasa : estado(estadoRevision(r.calidad)))],
  ['Aprobó (calidad)', 26, '', ({ r, video }) => !video && r.calidad && r.calidad.por],
  ['Fecha (calidad)', 13, 'dia', ({ r, video }) => fecha(!video && r.calidad && r.calidad.en)],
  ['Correcciones pedidas', 14, 'num', ({ r, video }) => (video ? null : ((r.pedagogica || {}).correcciones || 0) + ((r.calidad || {}).correcciones || 0))]
]

const codigosDe = (e) => (e.codigo ? [deRecurso(e.codigo)] : (e.datos && e.datos.codigos) || [])
const HISTORIAL = [
  ['Fecha', 22, 'hora', (e) => fecha(e.creado_en)],
  ['Persona', 30, 'fuerte', (e) => e.actor],
  ['Qué hizo', 62, '', (e) => mayuscula(textoEvento(e).texto)],
  ['Fase', 24, '', (e) => nombreDeFase(faseEvento(e))],
  ['Unidad', 10, 'num', (e) => e.unidad],
  ['Temas', 11, 'num', (e) => { const l = e.temas || []; return l.length === 1 ? l[0] : l.length ? { v: l.join(', '), e: 'num' } : null }],
  ['Recursos', 34, '', (e) => codigosDe(e).join(', ')],
  ['Detalle', 36, '', (e) => [textoEvento(e).aparte, e.falta ? 'falta devolverlo al auditor' : ''].filter(Boolean).join(' · ')]
]

// Lo principal de un curso, en dos columnas.
function resumen(d, ahora) {
  const c = d.cifras.correcciones, pide = [['docente', 'al docente'], ['pedagogica', 'de la auditoría pedagógica'], ['calidad', 'de la auditoría de calidad']].filter(([k]) => c[k]).map(([k, t]) => c[k] + ' ' + t).join(', ')
  return [['Curso', d.curso], ['Programa', d.programa || 'Sin programa'], ['Formación', d.nivel || 'Sin definir'], ['En qué va', { v: titular(d), e: d.aprobado ? 'aprobado' : 'fuerte' }],
    ...(d.aprobado ? [['Lo aprobó', d.aprobado.por || 'El auditor de calidad'], ['Aprobado el', fecha(d.aprobado.en)]] : [['Lo tiene', loTiene(d)], ['Qué está haciendo o qué falta', quePasa(d)]]),
    ['Creado el', fecha(d.creado_en)], ['Enviado a diseño el', fecha(enviadoADiseno(d)) || 'Todavía no'], [d.aprobado ? 'Días de principio a fin' : 'Días desde que se creó', dias(d.creado_en, d.aprobado ? d.aprobado.en : ahora)],
    ['Último movimiento', fecha(ultimoMovimiento(d))], ['Qué fue', queFue(d.ultimo)], ...(d.aprobado ? [] : [['Días sin movimiento', diasParado(d, ahora)]]),
    ['Correcciones por atender', porCorregir(d) ? { v: porCorregir(d) + ' (' + pide + ')', e: 'corregir' } : 'Ninguna'], [textoDelCurso('Unidades'), d.cifras.unidades], ['Temas', d.cifras.temas], ['Recursos (sin los videos)', d.cifras.recursos], ['Recursos publicados', d.cifras.recursos_aprobados]]
}

// «Seguimiento - Convivencia y paz - 2026-12-31.xlsx»: con sus tildes, sin lo que Windows no admite en un nombre.
const nombreArchivo = (partes, ahora, ext) => [...partes, [ahora.getFullYear(), ahora.getMonth() + 1, ahora.getDate()].map((n) => String(n).padStart(2, '0')).join('-')].map((t) => String(t).replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 90).trim()).filter(Boolean).join(' - ') + '.' + ext
const datosDel = (ahora) => 'Datos del ' + fechaLarga(ahora)

// cursos: los que se están viendo, en ese orden. filtros: [[nombre, valor]]. total: cuántos hay sin filtrar. formato: excel | pdf → { blob, nombre }
export async function exportarLista(cursos, { formato, filtros = [], total = cursos.length, ahora = new Date() }) {
  const cuantos = (filtros.length ? cursos.length + ' de ' : '') + total + (total === 1 ? ' curso' : ' cursos'), nombre = (ext) => nombreArchivo(['Seguimiento de cursos', filtros.map(([, v]) => v).join(', ')], ahora, ext) // los filtros van en el nombre: dos listas del mismo día no se confunden
  if (formato === 'pdf') return { blob: await pdfLista(cursos, { cuantos, filtros, ahora }), nombre: nombre('pdf') }
  const apoyo = [cuantos, datosDel(ahora), filtros.length ? 'Filtros: ' + filtros.map(([k, v]) => k + ': ' + v).join(', ') : ''].filter(Boolean).join(' · ')
  return { blob: await crearXlsx([
    hoja('Cursos', 'Seguimiento de cursos', apoyo, porCurso(CURSOS), cursos, ahora),
    hoja('Fases', 'Cuánto tiempo lleva cada curso en cada fase', apoyo, porCurso([['Curso', 46, 'fuerte', (x) => x.c.curso], ['Programa', 34, '', (x) => x.c.programa], ...FASE.map(([t, a, tipo, v]) => [t, a, t === 'Fase' ? '' : tipo, v])], (x) => x.c), cursos.flatMap((c) => c.fases.map((f) => ({ c, f }))), ahora)
  ], ahora), nombre: nombre('xlsx') }
}

// curso: lo que responde GET /api/trazabilidad/:propietario/:id. → { blob, nombre }. Los textos se arman antes de la primera espera, así que todos salen con la palabra de ese curso.
export const exportarCurso = (curso, opciones) => conAgrupacion(curso, () => archivoDe(curso, opciones))
async function archivoDe(curso, { formato, ahora = new Date() }) {
  const historial = conCorrecciones(curso.historial), d = { ...curso, historial, ultimo: historial.find(mueve) || null }, nombre = (ext) => nombreArchivo(['Seguimiento', d.curso], ahora, ext)
  if (formato === 'pdf') return { blob: await pdfCurso(d, { ahora }), nombre: nombre('pdf') }
  const mov = movimientos(historial), apoyo = [d.curso, datosDel(ahora)].join(' · ')
  const personas = participantes(d, mov, ahora).flatMap((caja) => { const l = [...caja.gente.map((p) => ({ caja, p })), ...caja.otros.map((p) => ({ caja, p, fuera: true }))]; return (l.length ? l : [{ caja }]).map((x) => ({ ...x, d, mov })) })
  const temas = d.unidades.flatMap((u) => (u.temas.length ? u.temas.map((t) => ({ u, t })) : [{ u, t: null }]))
  const recursos = temas.filter((x) => x.t).flatMap(({ u, t }) => t.lista.flatMap((r) => [r.video && { u, t, r, video: true }, (!r.video || r.actividad) && { u, t, r }].filter(Boolean)))
  return { blob: await crearXlsx([
    { nombre: 'Resumen', titulo: d.curso, apoyo: ['Seguimiento del curso', datosDel(ahora)].join(' · '), sinCabecera: true, columnas: [{ ancho: 34, tipo: 'fuerte' }, { ancho: 96, tipo: 'dato' }], filas: resumen(d, ahora) },
    hoja('Fases', 'Cuánto tiempo ha pasado en cada fase', apoyo, FASE, d.fases.map((f) => ({ f })), ahora),
    hoja('Personas', 'Quién participa', apoyo, PERSONAS, personas, ahora),
    hoja('Temas', 'Cómo va cada tema', apoyo, TEMAS, temas, ahora, 'Todavía no hay unidades.'),
    hoja('Recursos', 'Quién hizo y quién revisó cada recurso', apoyo, RECURSOS, recursos, ahora, 'Todavía no hay recursos.'),
    hoja('Historial', 'Paso a paso, del más nuevo al más viejo', apoyo + ' · Lo que se escribió en las conversaciones no va en este archivo', HISTORIAL, historial, ahora)
  ], ahora), nombre: nombre('xlsx') }
}
