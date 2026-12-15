// Utilidades de la vista «Matriz del aula»: normalización tolerante de /estructura, estadísticas con respaldo y filtros.
export const aviso = (s) => (s === 401 ? 'La sesión venció: vuelva a iniciar sesión.' : s === 403 ? 'No tiene permiso para ver este syllabus.' : s === 404 ? 'El proyecto no existe.' : s === 400 ? 'Identificador de syllabus no válido.' : 'No se pudo completar la operación (error ' + s + ').')
// Reintentar solo tiene sentido si el fallo no es de permisos/identificador.
export const reintentable = (s) => !s || s >= 500

export const txt = (v) => (v == null ? '' : String(v))
export const norm = (s) => txt(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
export const lista = (v) => (Array.isArray(v) ? v : [])
export const num = (v) => (Number.isFinite(Number(v)) && v != null && v !== '' ? Number(v) : null)

const esTema = (it) => it && it.clase !== 'evaluacion'
const filasDeItem = (it) => (it.clase === 'evaluacion' ? lista(it.filas) : lista(it.subtemas).flatMap((s) => lista(s.filas)))

// Todas las celdas «con estado» de una unidad (true = por completar), en el orden del Excel.
export function celdasUnidad(u) {
  const c = []
  if (u.banner) c.push(!!u.banner.pendiente)
  if (u.presentacion) c.push(!!u.presentacion.pendiente)
  lista(u.items).forEach((it) => {
    if (esTema(it) && it.intro) c.push(!!it.intro.pendiente)
    filasDeItem(it).forEach((f) => c.push(!!f.pendiente))
  })
  return c
}

const cuenta = (arr, f) => {
  const m = new Map()
  arr.forEach((x) => { const k = f(x) || 'Sin dato'; m.set(k, (m.get(k) || 0) + 1) })
  return [...m].map(([k, n]) => [k, n])
}

// Estadísticas: lo que trae el servidor y, si falta, lo calculado de la propia estructura.
export function estadisticasDe(est) {
  if (!est) return null
  const us = lista(est.unidades)
  const items = us.flatMap((u) => lista(u.items))
  const temas = items.filter(esTema)
  const filas = temas.flatMap(filasDeItem)
  const porClase = (c) => filas.filter((f) => f.clase === c)
  const e = est.estadisticas || {}
  const calc = {
    unidades: us.length,
    temas: temas.length,
    subtemas: temas.reduce((a, t) => a + lista(t.subtemas).length, 0),
    recursos: porClase('recurso').length,
    actividades: porClase('actividad').length,
    entregables: porClase('entregable').length,
    evaluaciones: items.length - temas.length
  }
  const totales = { ...calc, ...Object.fromEntries(Object.entries(e.totales || {}).filter(([, v]) => num(v) != null)) }
  const porUnidad = us.map((u) => {
    const c = celdasUnidad(u)
    const pend = c.filter(Boolean).length
    return { numero: u.numero, nombre: u.nombre, llenas: c.length - pend, pend, total: c.length }
  })
  const cursoPend = lista(est.presentacionCurso).filter((p) => p.pendiente).length
  const sumaPend = porUnidad.reduce((a, u) => a + u.pend, 0) + cursoPend
  const sumaTot = porUnidad.reduce((a, u) => a + u.total, 0) + lista(est.presentacionCurso).length
  const comp = e.completitud && num(e.completitud.llenas) != null && num(e.completitud.porCompletar) != null
    ? { llenas: Number(e.completitud.llenas), porCompletar: Number(e.completitud.porCompletar) }
    : { llenas: sumaTot - sumaPend, porCompletar: sumaPend }
  const par = (arr) => lista(arr).map((x) => [txt(x.tipo ?? x.formato) || 'Sin dato', Number(x.n) || 0])
  const porTipo = (lista(e.porTipo).length ? par(e.porTipo) : cuenta(porClase('recurso'), (f) => txt(f.tipo))).sort((a, b) => b[1] - a[1])
  const porFormato = (lista(e.porFormato).length ? par(e.porFormato) : cuenta(filas.filter((f) => txt(f.formato)), (f) => txt(f.formato))).sort((a, b) => b[1] - a[1])
  const porTema = lista(e.porTema).length
    ? e.porTema.map((t) => ({ unidad: t.unidad, tema: t.tema, nombre: txt(t.nombre), recursos: Number(t.recursos) || 0, actividades: Number(t.actividades) || 0, entregables: Number(t.entregables) || 0 }))
    : us.flatMap((u) => lista(u.items).filter(esTema).map((t) => {
      const fs = filasDeItem(t)
      const n = (c) => fs.filter((f) => f.clase === c).length
      return { unidad: u.numero, tema: t.numero, nombre: txt(t.nombre), recursos: n('recurso'), actividades: n('actividad'), entregables: n('entregable') }
    }))
  return { totales, porTipo, porFormato, porTema, porUnidad, completitud: comp }
}

// Poda la estructura según el texto buscado y «solo por completar». Devuelve las unidades con solo lo que coincide.
export function filtrar(unidades, q, solo) {
  const t = norm(q).trim()
  if (!t && !solo) return unidades
  const coincide = (ctx, ...campos) => !t || norm([ctx, ...campos].join(' ')).includes(t)
  const bien = (o, ctx, campos) => o && (!solo || o.pendiente) && coincide(ctx, ...campos)
  return unidades.map((u) => {
    const cu = txt(u.numero) + ' ' + txt(u.nombre)
    const banner = bien(u.banner, cu, ['banner', u.banner?.formato]) ? u.banner : null
    const presentacion = bien(u.presentacion, cu, ['presentacion', u.presentacion?.tipo, u.presentacion?.formato, u.presentacion?.archivo]) ? u.presentacion : null
    const items = lista(u.items).map((it) => {
      if (it.clase === 'evaluacion') {
        const ctx = cu + ' ' + txt(it.rotulo) + ' ' + txt(it.nombre)
        const filas = lista(it.filas).filter((f) => bien(f, ctx, [f.rotulo, f.formato]))
        return filas.length ? { ...it, filas } : null
      }
      const ct = cu + ' ' + txt(it.numero) + ' ' + txt(it.nombre)
      const intro = bien(it.intro, ct, ['introduccion', it.intro?.tipo, it.intro?.formato]) ? it.intro : null
      const subtemas = lista(it.subtemas).map((s) => {
        const cs = ct + ' ' + txt(s.numero) + ' ' + txt(s.nombre)
        const filas = lista(s.filas).filter((f) => bien(f, cs, [f.clase, f.codigo, f.titulo, f.tipo, f.formato, f.archivo]))
        return filas.length ? { ...s, filas } : null
      }).filter(Boolean)
      return intro || subtemas.length ? { ...it, intro, subtemas } : null
    }).filter(Boolean)
    return banner || presentacion || items.length ? { ...u, banner, presentacion, items } : null
  }).filter(Boolean)
}
