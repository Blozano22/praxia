// Trazabilidad de los cursos, lectura (pantalla «Seguimiento»; permiso cursos.trazabilidad), en /api/trazabilidad:
//   GET / → todos los cursos resumidos · GET /:propietario/:id → un curso completo: fases, quién lo tiene, unidades, conversaciones e historial.
import { Router } from 'express'
import { z } from 'zod'
import { sinUsuario } from '../db.js'
import { Q } from '../consultas.js'
import { exigirPermiso, exigirSesion } from '../seguridad.js'
import { leerProyectos } from '../asignar-diseno.js'
import { PERMISO_AUDITAR, PERMISO_GENERAL, cargarAuditoria } from '../auditoria-unidades.js'
import { deCalidad, soloPedagogicos } from '../auditoria-dobles.js'
import { esVideo } from '../videos/servicio.js'
import { formacionDeCurso } from '../pipeline/preparacion.js'
import { esperanDiseno, excepcionDe, puedeIrSinPlantillas } from '../pipeline/sin-plantillas.js'
import { archivos, documentos, orden, sinMigrar } from './registro.js'
import { FASES, fasesDe, quienLoTiene } from './fases.js'

export const PERMISO_TRAZABILIDAD = 'cursos.trazabilidad'

const clave = (x) => x.propietario_id + '/' + x.proyecto_id
const porCurso = (filas) => { const m = new Map(); for (const f of filas) m.set(clave(f), [...(m.get(clave(f)) || []), f]); return m }
// Las fechas de los pasos que marcan las fases: { tipo: { min, max } }.
const hitosDe = (filas) => Object.fromEntries((filas || []).map((h) => [h.tipo, { min: h.min, max: h.max }]))
async function tolerante(consulta, valores, falta = []) { try { return (await sinUsuario(consulta, valores)).rows } catch (e) { if (sinMigrar(e)) return falta; throw e } }

const curso = (f) => ({ propietario_id: f.propietario_id, id: f.id, curso: f.curso, programa: f.programa, nivel: f.nivel || null, ...(f.agrupacion ? { agrupacion: f.agrupacion } : {}), creado_en: f.creado_en })
const personasDe = (f, calidad) => ({ docente: { id: f.docente_id, nombre: f.docente, correo: f.docente_correo }, disenadores: f.disenadores || [], auditores: f.auditores || [], calidad })
const cifrasDe = (f) => ({ unidades: f.unidades, guiones: f.guiones, recursos: f.recursos, recursos_aprobados: f.recursos_aprobados, temas: f.temas,
  correcciones: { docente: f.corr_docente, pedagogica: f.correcciones, calidad: f.general_correcciones } }) // por atender ahora mismo

// Por qué se devolvió un curso lo escribió el auditor pedagógico: va como lo escrito en ese paso, y solo para quien puede leer esa conversación.
export const conMotivo = (eventos, oculto) => eventos.map((e) => {
  if (e.tipo !== 'curso_devuelto') return e
  const { motivo, ...datos } = e.datos || {}
  return { ...e, datos, ...(motivo && !oculto ? { texto: motivo } : {}) }
})

export async function listar(usuario, ahora = new Date()) {
  const [dobles, filas, hitos, ultimos, calidad, asignados] = await Promise.all([soloPedagogicos(), leerProyectos(usuario, Q.trazaListar, [null, null]), tolerante(Q.trazaHitos, [null, null]), tolerante(Q.trazaUltimos, []), tolerante(Q.audGenerales, []), tolerante(Q.audCalidadAsignados, [null, null])])
  const h = porCurso(hitos), u = new Map(conMotivo(ultimos, true).map((x) => [clave(x), x])), suyos = porCurso(asignados)
  return filas.map((f) => {
    const k = f.propietario_id + '/' + f.id, lo = suyos.get(k) // asignado: lo tiene esa persona; sin nadie asignado van todos los que pueden tomarlo
    const personas = personasDe(f, (lo || deCalidad(calidad, dobles, f.propietario_id, f.id)).map(({ id, nombre }) => ({ id, nombre, asignado: Boolean(lo) })))
    const fases = fasesDe(f, hitosDe(h.get(k)), ahora), { propietario_id: _p, proyecto_id: _c, ...ultimo } = u.get(k) || {}
    return { ...curso(f), personas, fases, aprobado: f.aprobado_en ? { en: f.aprobado_en, por: f.aprobado_por } : null, tiene: quienLoTiene(f, fases, personas), cifras: cifrasDe(f), ultimo: ultimo.tipo ? ultimo : null }
  })
}

const extracto = (t) => { const s = String(t || '').replace(/\s+/g, ' ').trim(); return s.length > 320 ? s.slice(0, 319) + '…' : s }
const cerca = (a, b) => Math.abs(new Date(a) - new Date(b)) < 5000

// Historial: los eventos guardados y los mensajes de las tres conversaciones, del más nuevo al más viejo. El mensaje que acompañó a un paso (la nota de un envío, el motivo de una corrección) va dentro de ese paso.
export function armarHistorial(eventos, { correcciones, mensajes, charlas }, recursos) {
  const rec = new Map(recursos.map((r) => [r.id, r])), salida = eventos.map((e) => ({ ...e, actor: e.actor || null }))
  const poner = (m, mas) => salida.push({ id: 'm' + m.id, creado_en: m.creado_en, actor: m.autor, actor_id: m.autor_id || null, texto: extracto(m.texto), datos: {}, ...mas })
  const delRecurso = (id, codigo) => { const r = rec.get(id); return { recurso_id: id, codigo: codigo || (r && r.codigo) || id, unidad: r ? r.unidad : null, temas: r && r.unidad != null ? [Number(r.tema) || 1] : null } }
  for (const c of correcciones) for (const m of c.mensajes) {
    const paso = salida.find((e) => e.datos && e.datos.correccion_id === c.id && !e.texto && e.actor === m.autor && cerca(e.creado_en, m.creado_en))
    if (paso) paso.texto = extracto(m.texto)
    else poner(m, { tipo: 'correccion_mensaje', ...delRecurso(c.recurso_id, c.codigo), datos: { correccion_id: c.id } })
  }
  for (const m of mensajes) poner(m, { tipo: 'aud_' + m.tipo, nivel: m.nivel, ...delRecurso(m.recurso_id), datos: { ...(m.parte ? { parte: m.parte } : {}), rol: m.rol } })
  for (const m of charlas) {
    const paso = m.temas && salida.find((e) => /^temas_/.test(e.tipo) && e.nivel === m.nivel && e.unidad === m.unidad && !e.texto && cerca(e.creado_en, m.creado_en))
    if (paso) { paso.texto = extracto(m.texto); if (m.enlace) paso.enlace = m.enlace }
    else poner(m, { tipo: 'aud_chat', nivel: m.nivel, unidad: m.unidad, temas: m.temas, ...(m.enlace ? { enlace: m.enlace } : {}), datos: { rol: m.rol } })
  }
  return salida.sort((a, b) => new Date(b.creado_en) - new Date(a.creado_en) || String(b.id).localeCompare(String(a.id), 'es', { numeric: true }))
}

// Las conversaciones completas: { clave, fase, tipo: correccion | recurso | chat, unidad, codigo, titulo, estado, mensajes }, la más reciente primero.
export function armarConversaciones({ correcciones, mensajes, charlas }, recursos, porRecurso) {
  const rec = new Map(recursos.map((r) => [r.id, r])), hilos = new Map()
  const hilo = (k, nuevo) => { if (!hilos.has(k)) hilos.set(k, { clave: k, ...nuevo, mensajes: [] }); return hilos.get(k) }
  const fase = (nivel) => (nivel === 2 ? 'calidad' : 'pedagogica')
  for (const c of correcciones) hilo('c-' + c.id, { fase: 'diseno', tipo: 'correccion', unidad: c.unidad, codigo: c.codigo || c.recurso_id, titulo: c.titulo, estado: c.estado }).mensajes = c.mensajes
  for (const m of mensajes) {
    const r = rec.get(m.recurso_id), a = porRecurso && porRecurso.get(m.recurso_id)
    // El estado del recurso es el de quien lo tiene ahora: si ya pasó a calidad, la conversación pedagógica quedó cerrada con el recurso aprobado.
    hilo('r' + m.nivel + '-' + m.recurso_id, { fase: fase(m.nivel), tipo: 'recurso', unidad: r ? r.unidad : null, codigo: (r && r.codigo) || m.recurso_id, titulo: r ? r.titulo : null,
      estado: !a ? null : a.nivel > m.nivel ? 'aprobado' : a.estado }).mensajes.push(m)
  }
  for (const m of charlas) hilo('u' + m.nivel + '-' + m.unidad, { fase: fase(m.nivel), tipo: 'chat', unidad: m.unidad, codigo: null, titulo: null, estado: null }).mensajes.push(m)
  const fin = (h) => (h.mensajes.length ? new Date(h.mensajes[h.mensajes.length - 1].creado_en).getTime() : 0)
  return [...hilos.values()].filter((h) => h.mensajes.length).sort((a, b) => fin(b) - fin(a))
}

const porCodigo = (l) => [...new Set(l)].sort((a, b) => a.localeCompare(b, 'es', { numeric: true }))
// Un pedido de videos anterior a la 068 no guardaba cuáles eran: se toman de los pedidos que hizo esa persona en ese momento.
export const conCodigosDeVideo = (eventos, videos) => eventos.map((e) => {
  if (e.tipo !== 'videos_pedidos' || e.codigo || (e.datos && e.datos.codigos)) return e
  const codigos = porCodigo(videos.filter((v) => v.codigo && v.pedido_por === e.actor_id && Math.abs(new Date(v.pedido_en) - new Date(e.creado_en)) < 60000).map((v) => v.codigo))
  return codigos.length ? { ...e, ...(codigos.length === 1 ? { codigo: codigos[0] } : {}), datos: { ...e.datos, cuantos: codigos.length, codigos } } : e
})

// Quién mandó a generar un recurso → { por, en } o null. El último pedido con su código manda. Los de toda la unidad no dicen qué recursos salieron de cada uno:
// si los hizo una sola persona es suya; si fueron varias, no se adivina (los pedidos están todos en el historial).
export function quienGenero(r, unidad, eventos) {
  const suyo = eventos.find((e) => (e.tipo === 'recursos_pedidos' || e.tipo === 'variante_cambiada') && (e.codigo === r.codigo || ((e.datos && e.datos.codigos) || []).includes(r.codigo)))
  if (suyo) return { por: suyo.actor || null, en: suyo.creado_en }
  const deTodos = eventos.filter((e) => e.tipo === 'recursos_pedidos' && !e.codigo && e.datos && !e.datos.codigos && (!e.datos.modo || e.datos.modo === 'reintentar') && (!e.datos.unidades || e.datos.unidades.includes(unidad)))
  return deTodos.length && new Set(deTodos.map((e) => e.actor_id || e.actor)).size === 1 ? { por: deTodos[0].actor || null, ...(deTodos.length === 1 ? { en: deTodos[0].creado_en } : {}) } : null
}

// En qué va un video, quién lo generó y quién lo aprobó → { estado: sin | en_curso | revision | listo | error | cancelado | eliminado, por, en, … }.
const VIDEO = { enviando: 'en_curso', en_cola: 'en_curso', procesando: 'en_curso', en_revision: 'revision', subido: 'listo', error: 'error', error_drive: 'error', fallo_envio: 'error', rechazada: 'error', cancelado: 'cancelado', borrada: 'sin' }
export function estadoVideo(r, videos, eventos) {
  const deEste = (e) => e.recurso_id === r.id || (r.codigo && (e.codigo === r.codigo || ((e.datos && e.datos.codigos) || []).includes(r.codigo)))
  const v = videos.find((x) => x.recurso_id === r.id), ult = (tipo) => { const e = eventos.find((x) => x.tipo === tipo && deEste(x)); return e ? { por: e.actor || null, en: e.creado_en } : null }
  const pedido = v ? { por: v.por || null, en: v.pedido_en } : ult('videos_pedidos'), quitado = ult('video_eliminado')
  const despues = (x) => (x && pedido && new Date(x.en) >= new Date(pedido.en) ? x : null)
  if (!v && !pedido && !quitado) return { estado: 'sin' }
  if (!v && quitado) return { estado: 'eliminado', ...(pedido || {}), eliminado: quitado }
  const listo = despues(ult('video_listo')), aprobado = despues(ult('video_aprobado'))
  return { estado: v ? VIDEO[v.estado] || 'en_curso' : 'sin', ...pedido, ...(listo ? { listo_en: listo.en } : {}), ...(aprobado ? { aprobado } : {}) }
}

// Quién y cuándo aprobó cada cosa: unidad → tema → recursos. Lo que se aprobó antes de la migración 068 puede no tener persona o fecha: va en null.
export function armarUnidades(datos, recursos, aud, eventos, videos = []) {
  const nombres = new Map(documentos(datos).map((d) => [Number(d.unidad), d]))
  const numeros = orden([...nombres.keys(), ...recursos.filter((r) => r.unidad != null).map((r) => r.unidad)])
  const marca = (e) => (e ? { por: e.actor || null, en: e.creado_en } : null)
  const ultimo = (cumple) => marca(eventos.find(cumple)) // vienen del más nuevo al más viejo
  return numeros.map((n) => {
    const doc = nombres.get(n) || {}, u = aud && aud.unidades.find((x) => x.unidad === n)
    const suyos = recursos.filter((r) => r.unidad === n), guiones = archivos(datos, n)
    const temas = orden([...guiones.map((g) => Number(g.tema) || 0), ...suyos.map((r) => Number(r.tema) || 1)].filter(Boolean)).map((t) => {
      const gs = guiones.filter((g) => Number(g.tema) === t), at = u && u.temas.find((x) => x.tema === t)
      const deTema = (e) => e.unidad === n && (e.temas || []).includes(t)
      const guion = !gs.length ? { estado: 'falta' } : gs.every((g) => g.aprobado === true)
        ? { estado: 'aprobado', ...ultimo((e) => e.tipo === 'guiones_aprobados' && deTema(e)) }
        : { estado: 'por_aprobar', generado_en: (eventos.find((e) => e.tipo === 'guiones_generados' && e.unidad === n) || {}).creado_en || null }
      const lista = suyos.filter((r) => (Number(r.tema) || 1) === t).map((r) => {
        const a = aud && aud.porRecurso.get(r.id), sinAprobar = Boolean(r.cambiosSinAprobar && !(a && a.editado)) // los textos que corrige un auditor se publican cuando él aprueba: el diseñador no tiene nada pendiente
        const aprobado = r.estado === 'GENERADO' && !sinAprobar, quien = ultimo((e) => e.tipo === 'recurso_aprobado' && e.recurso_id === r.id)
        const revision = (nivel) => {
          if (!a || a.nivel < nivel) return null
          const ok = ultimo((e) => e.tipo === 'auditoria_aprobado' && e.nivel === nivel && e.recurso_id === r.id)
          const pedidas = a.mensajes.filter((m) => m.nivel === nivel && m.tipo === 'correccion').length
          return { estado: a.nivel > nivel ? 'aprobado' : a.cambio ? 'cambio' : ['correccion', 'corregido', 'aprobado'].includes(a.estado) ? a.estado : 'revision', correcciones: pedidas, ...((a.nivel > nivel || a.estado === 'aprobado') && ok ? ok : {}) }
        }
        return { id: r.id, codigo: r.codigo || r.id, titulo: r.titulo, formato: r.formato, generador: r.generador, video: esVideo(r) ? estadoVideo(r, videos, eventos) : null, actividad: Boolean(r.actividadVideo), generado: r.estado === 'PENDIENTE' ? null : quienGenero(r, n, eventos), estado: r.estado, aprobado, sin_aprobar: sinAprobar,
          ...(aprobado ? quien || { por: null, en: r.aprobadoEn } : {}), pedagogica: revision(1), calidad: revision(2) }
      })
      const h5p = lista.filter((r) => String(r.generador || '').toUpperCase() === 'H5P'), fin = h5p.filter((r) => r.aprobado && r.en).sort((a, b) => new Date(b.en) - new Date(a.en))[0]
      const vs = lista.filter((r) => r.video)
      return { tema: t, videos: vs.length ? { total: vs.length, listos: vs.filter((r) => r.video.estado === 'listo').length } : null, nombre: (gs[0] && (gs[0].nombre_tema || gs[0].nombre)) || '', presentacion: Boolean(at && at.presentacion), guion,
        recursos: { total: h5p.length, aprobados: h5p.filter((r) => r.aprobado).length, ...(fin ? { por: fin.por, en: fin.en } : {}) },
        pedagogica: !at || !at.estado ? { estado: 'falta' } : at.estado === 'con_auditor'
          ? { estado: at.correcciones ? 'correccion' : at.corregidos ? 'corregido' : 'revision', total: at.total, aprobados: at.aprobados, correcciones: at.correcciones, por: at.enviada_por, en: at.enviada_en }
          : { estado: 'aprobado', ...(ultimo((e) => e.tipo === 'temas_a_calidad' && deTema(e)) || { por: at.general_por, en: at.general_en }) },
        calidad: !at || !['con_general', 'aprobado'].includes(at.estado) ? { estado: 'falta' } : at.estado === 'con_general'
          ? { estado: at.correcciones ? 'correccion' : at.corregidos ? 'corregido' : 'revision', total: at.total, aprobados: at.aprobados, correcciones: at.correcciones, por: at.general_por, en: at.general_en }
          : { estado: at.aprobados === at.total ? 'aprobado' : 'cambio', por: at.aprobada_por, en: at.aprobada_en },
        lista }
    })
    const ok = eventos.find((e) => e.tipo === 'unidades_aprobadas' && ((e.datos && e.datos.unidades) || []).includes(n))
    return { unidad: n, nombre: doc.nombre || '', documento: { estado: doc.aprobado === true ? 'aprobado' : doc.url ? 'por_aprobar' : 'falta', ...(doc.aprobado === true ? marca(ok) : {}) }, aprobada: Boolean(u && u.aprobada), temas }
  })
}

// Lo que hace un diseñador en un curso (sin las descargas).
const HACE_DISENO = ['matrices_pedidas', 'actividades_actualizadas', 'recursos_pedidos', 'cola_quitada', 'recurso_editado', 'recurso_aprobado', 'curso_republicado', 'variante_cambiada', 'variantes_guiones', 'actividad_separada', 'actividad_unida',
  'videos_pedidos', 'video_a_auditoria', 'video_corregido', 'video_aprobado', 'video_cancelado', 'video_reintentado', 'video_editables', 'video_eliminado']

// Quienes trabajaron en una fase y ya no están asignados: nadie desaparece del curso porque se le quite o se elimine su cuenta.
// eventos: del más nuevo al más viejo; hizo: [id, nombre] de quienes hicieron algo en la fase. Sin asignación registrada, desde y hasta van en null. Lo de nivel 2 es el reparto de calidad, que va aparte.
export function participaron(eventos, clase, actuales, hizo = []) {
  const fuera = new Map(), estan = new Set(actuales)
  for (const e of eventos.filter((x) => (x.tipo === clase + '_quitado' || x.tipo === clase + '_asignado') && x.nivel !== 2).reverse()) {
    const id = e.datos && e.datos.persona_id
    if (!id || estan.has(id)) continue
    const p = fuera.get(id) || { id, desde: null, asignado_por: null }
    fuera.set(id, e.tipo === clase + '_asignado' ? { ...p, nombre: e.datos.persona, asignado: true, desde: e.creado_en, asignado_por: e.actor, hasta: null, quitado_por: null } : { ...p, nombre: e.datos.persona, asignado: true, hasta: e.creado_en, quitado_por: e.actor })
  }
  for (const [id, nombre] of hizo) if (id && !estan.has(id) && !fuera.has(id)) fuera.set(id, { id, nombre, asignado: false, desde: null, hasta: null })
  return [...fuera.values()]
}

// Las conversaciones de los dos auditores son separadas también aquí. Las ven todas la administración, la coordinación y quien diseña el curso; un auditor, solo la suya.
// Devuelve los niveles que no puede leer: del historial quedan los pasos (quién pidió o corrigió algo y cuándo), sin lo que se escribió.
export function nivelesOcultos(usuario, f, dobles) {
  const tiene = (x) => usuario.permisos.has(x), esta = (l) => (l || []).some((x) => x.id === usuario.id)
  if (usuario.roles.includes('admin') || tiene('proyectos.ver_todos') || esta(f.disenadores) || !(tiene(PERMISO_AUDITAR) || tiene(PERMISO_GENERAL))) return []
  return [1, 2].filter((n) => !(n === 1 ? tiene(PERMISO_AUDITAR) && esta(f.auditores) : tiene(PERMISO_GENERAL) && !dobles.some((x) => x.usuario_id === usuario.id)))
}

// «Pasar sin plantillas» (pipeline/sin-plantillas.js) la pone la administración, que no siempre puede abrir el contenido de un curso ajeno: por esta página llega a cualquiera.
// Se ofrece mientras le falte la matriz de alguna unidad o haya recursos por generar sin diseño. null: no hay nada que ofrecerle a esta persona.
async function sinPlantillasDe(usuario, f, datos, recursos) {
  if (!usuario.permisos.has('usuarios.gestionar') || f.aprobado_en) return null
  if (await excepcionDe(f.propietario_id, f.id)) return { activo: true }
  if (!puedeIrSinPlantillas(formacionDeCurso(datos))) return null
  const faltan = documentos(datos).some((x) => !recursos.some((r) => r.unidad === Number(x.unidad)))
  return faltan || (await esperanDiseno(f.propietario_id, f.id)) ? { activo: false } : null
}

export async function detalle(usuario, propietarioId, proyectoId, ahora = new Date()) {
  const p = [propietarioId, String(proyectoId)]
  const f = (await leerProyectos(usuario, Q.trazaListar, p))[0]
  if (!f) return null
  const [dobles, datos, { recursos, aud }, eventos, hitos, correcciones, mensajes, charlas, desde] = await Promise.all([
    soloPedagogicos(...p), leerProyectos(usuario, Q.pipeProyectoDatos, p).then((l) => (l[0] || {}).datos || {}), cargarAuditoria(...p), tolerante(Q.trazaEventos, p), tolerante(Q.trazaHitos, p),
    tolerante(Q.corrLista, [...p, true]), tolerante(Q.audMensajes, p), tolerante(Q.trazaCharlas, p), tolerante(Q.trazaDesde, [])])
  const charla = { correcciones: correcciones.map((c) => ({ ...c, mensajes: c.mensajes || [] })), mensajes, charlas }
  const [generales, asignados, videos] = await Promise.all([tolerante(Q.audGenerales, []), tolerante(Q.audCalidadAsignados, p), tolerante(Q.trazaVideos, p)])
  const ocultos = nivelesOcultos(usuario, f, dobles), suya = (m) => !ocultos.includes(m.nivel)
  const visible = { ...charla, mensajes: mensajes.filter(suya), charlas: charlas.filter(suya) }
  const pasos = { ...visible, mensajes: mensajes.filter((m) => suya(m) || m.tipo !== 'comentario').map((m) => (suya(m) ? m : { ...m, texto: '' })) }
  // De calidad: a quienes se les asignó el curso y quienes ya hicieron algo en él o, si nadie, todos los que tienen el rol. Un mensaje con temas es la nota con que el pedagógico se los envió.
  const hizo = new Map([...eventos.filter((e) => e.nivel === 2 && /^(auditoria_parte|auditoria_aprobado|unidad_calidad|curso_aprobado)$/.test(e.tipo)).map((e) => [e.actor_id, e.actor]), ...[...mensajes, ...charlas].filter((m) => m.nivel === 2 && m.rol === 'auditor' && !m.temas).map((m) => [m.autor_id, m.autor])].filter(([id]) => id))
  const suyos = asignados.map((x) => ({ id: x.id, nombre: x.nombre, correo: x.correo, desde: x.desde, asignado: true, ...(hizo.has(x.id) ? { reviso: true } : {}) }))
  for (const x of suyos) hizo.delete(x.id)
  const personas = personasDe(f, suyos.length + hizo.size ? [...suyos, ...[...hizo].map(([id, nombre]) => ({ id, nombre, reviso: true }))] : deCalidad(generales, dobles, ...p).map(({ id, nombre }) => ({ id, nombre })))
  const asignado = (tipo, id, nivel = null) => { const e = eventos.find((x) => x.tipo === tipo && (x.nivel || null) === nivel && x.datos && x.datos.persona_id === id); return e ? { asignado_por: e.actor || null, asignado_en: e.creado_en } : {} }
  personas.disenadores = personas.disenadores.map((x) => ({ ...x, ...asignado('disenador_asignado', x.id) }))
  personas.auditores = personas.auditores.map((x) => ({ ...x, ...asignado('auditor_asignado', x.id, 1) }))
  personas.calidad = personas.calidad.map((x) => (x.asignado ? { ...x, ...asignado('auditor_asignado', x.id, 2) } : x))
  const trabajo = (nivel, tipos) => eventos.filter((e) => (e.nivel || null) === nivel && tipos.includes(e.tipo)).map((e) => [e.actor_id, e.actor])
  const delCurso = (l) => l.map((x) => x.id)
  personas.otros = {
    diseno: participaron(eventos, 'disenador', [f.docente_id, ...delCurso(personas.disenadores)], [...trabajo(null, HACE_DISENO), ...videos.map((v) => [v.pedido_por, v.por])]),
    pedagogica: participaron(eventos, 'auditor', delCurso(personas.auditores), [...trabajo(1, ['auditoria_parte', 'auditoria_aprobado', 'recurso_editado', 'curso_devuelto']), ...[...mensajes, ...charlas].filter((m) => m.nivel === 1 && m.rol === 'auditor').map((m) => [m.autor_id, m.autor])])
  }
  const todas = [personas.docente, ...personas.calidad, ...personas.otros.diseno, ...personas.otros.pedagogica]
  const eliminadas = new Set((await sinUsuario(Q.usuariosEliminados, [delCurso(todas)])).rows.map((x) => x.id))
  for (const x of todas) if (eliminadas.has(x.id)) x.eliminado = true
  const fases = fasesDe(f, hitosDe(hitos), ahora)
  return { ...curso(f), personas, enviado_por: f.enviado_por, fases, aprobado: aud && aud.curso ? { en: aud.curso.aprobado_en, por: aud.curso.aprobado_por } : null, tiene: quienLoTiene(f, fases, personas), cifras: cifrasDe(f), sinPlantillas: await sinPlantillasDe(usuario, f, datos, recursos),
    unidades: armarUnidades(datos, recursos, aud, eventos, videos), reservadas: ocultos.map((n) => (n === 2 ? 'calidad' : 'pedagogica')), conversaciones: armarConversaciones(visible, recursos, aud && aud.porRecurso), historial: armarHistorial(conMotivo(conCodigosDeVideo(eventos, videos), ocultos.includes(1)), pasos, recursos), desde: (desde[0] || {}).desde || null }
}

export const rutasTrazabilidad = Router()
rutasTrazabilidad.use(exigirSesion, exigirPermiso(PERMISO_TRAZABILIDAD))
rutasTrazabilidad.get('/', async (req, res, next) => {
  try { res.set('Cache-Control', 'no-store').json({ fases: FASES, cursos: await listar(req.usuario) }) } catch (e) { next(e) }
})
const Params = z.object({ propietario: z.string().uuid().transform((v) => v.toLowerCase()), id: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/) })
rutasTrazabilidad.get('/:propietario/:id', async (req, res, next) => {
  try {
    const p = Params.safeParse(req.params)
    if (!p.success) return res.status(400).json({ error: 'Datos no válidos' })
    const d = await detalle(req.usuario, p.data.propietario, p.data.id)
    if (!d) return res.status(404).json({ error: 'Ese curso ya no existe.' })
    res.set('Cache-Control', 'no-store').json(d)
  } catch (e) { next(e) }
})
