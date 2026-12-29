// Las cinco fases de un curso y en cuál va (pantalla «Seguimiento»). Sin base de datos: solo cuentas y fechas.
// Los temas avanzan por separado, así que varias fases pueden estar en curso a la vez (unos temas en diseño y otros ya con un auditor).
export const FASES = ['unidades', 'guiones', 'diseno', 'pedagogica', 'calidad']

const ms = (v) => (v ? new Date(v).getTime() : null)
const iso = (n) => (n == null ? null : new Date(n).toISOString())
const primero = (...l) => { const n = l.map(ms).filter((x) => x != null); return n.length ? Math.min(...n) : null }

// f: la fila de Q.trazaListar. h: { tipo: { min, max } } con las fechas de los pasos guardados.
// → [{ clave, estado, hechos, total, desde, hasta, aprox, … }]. estado: pendiente (no ha empezado) · en_curso · espera (empezó, pero ahora no tiene nada por hacer) · hecha.
//   aprox: el fin no quedó guardado (cursos anteriores a la migración 068) y se toma el del paso siguiente.
export function fasesDe(f, h = {}, ahora = new Date()) {
  const ya = ahora.getTime(), min = (t) => ms(h[t] && h[t].min), max = (t) => ms(h[t] && h[t].max)
  const creado = ms(f.creado_en), enviado = ms(f.enviado_en), aprobado = ms(f.aprobado_en)
  const armar = (clave, estado, desde, hasta, hechos, total, mas = {}) => {
    const ini = estado === 'pendiente' ? null : Math.min(desde ?? hasta ?? ya, ya), fin = estado === 'hecha' ? Math.max(ini, hasta ?? ini) : null
    return { clave, estado, hechos: Math.min(hechos, total), total, desde: iso(ini), hasta: iso(fin), aprox: estado === 'hecha' && Boolean(mas.aprox), ...Object.fromEntries(Object.entries(mas).filter(([k]) => k !== 'aprox')) }
  }
  // 1. Unidades: desde que se crea el curso hasta que el docente aprueba la última.
  const unidadesListas = Boolean(enviado) || (f.unidades > 0 && f.unidades_ok >= f.unidades)
  const finUnidades = max('unidades_aprobadas'), inicioGuiones = min('guiones_generados')
  const u = armar('unidades', unidadesListas ? 'hecha' : 'en_curso', creado, finUnidades ?? primero(h.guiones_generados && h.guiones_generados.min, f.enviado_en) ?? creado, f.unidades_ok, f.unidades, { aprox: finUnidades == null })
  // 2. Guiones: hasta que el curso se envía a diseño. listo: todo aprobado, solo falta enviarlo.
  const empezoGuiones = f.unidades_con_guion > 0 || inicioGuiones != null
  const guionesListos = f.unidades > 0 && f.unidades_guion_ok >= f.unidades && unidadesListas
  const g = armar('guiones', enviado ? 'hecha' : empezoGuiones || unidadesListas ? 'en_curso' : 'pendiente', inicioGuiones ?? (unidadesListas ? ms(u.hasta) : null), enviado, enviado ? f.unidades : f.unidades_guion_ok, f.unidades, { listo: !enviado && guionesListos })
  // 3. Diseño: incluye la espera hasta que se asigna diseñador. Termina cuando el último tema sale hacia el auditor.
  const pasados = f.con_general + f.aprobados + f.cambiados, enviados = f.con_auditor + pasados, sinEnviar = Math.max(0, f.temas - enviados)
  // asignado_en se renueva cada vez que cambia el grupo de diseñadores: la espera termina con la PRIMERA asignación.
  const conDisenador = (f.disenadores || []).length > 0, asignado = Math.max(enviado, primero(h.disenador_asignado && h.disenador_asignado.min, f.asignado_en, ...(f.disenadores || []).map((x) => x.desde)) ?? 0)
  const d = armar('diseno', !enviado ? 'pendiente' : f.temas > 0 && !sinEnviar ? 'hecha' : 'en_curso', enviado, max('temas_enviados') ?? ms(f.ultima_enviada), enviados, f.temas,
    { espera_hasta: enviado ? iso(conDisenador ? asignado : null) : null, sin_asignar: Boolean(enviado) && !conDisenador })
  // 4. Auditoría pedagógica (primera revisión).
  const p = armar('pedagogica', !enviados ? 'pendiente' : f.con_auditor ? 'en_curso' : sinEnviar ? 'espera' : 'hecha', min('temas_enviados') ?? ms(f.primera_enviada), max('temas_a_calidad') ?? ms(f.ultima_general), pasados, f.temas, { sin_asignar: f.con_auditor > 0 && !(f.auditores || []).length })
  // 5. Auditoría de calidad: termina al aprobar el curso. listo: todo aprobado, solo falta aprobar el curso.
  const porCalidad = f.con_general + f.cambiados, todo = f.temas > 0 && f.aprobados >= f.temas
  const c = armar('calidad', aprobado ? 'hecha' : !pasados ? 'pendiente' : porCalidad || todo ? 'en_curso' : 'espera', min('temas_a_calidad') ?? ms(f.primera_general), aprobado, f.aprobados, f.temas, { listo: !aprobado && todo })
  return [u, g, d, p, c]
}

// Quién tiene el curso ahora → [{ rol, personas, fase, motivo }]. rol: docente · coordinacion · disenador · auditor · calidad. Vacío si el curso ya está aprobado.
export function quienLoTiene(f, fases, personas) {
  if (f.aprobado_en) return []
  const de = Object.fromEntries(fases.map((x) => [x.clave, x])), en = (k) => de[k].estado === 'en_curso', salida = []
  const poner = (rol, gente, fase, motivo = null) => { if (!salida.some((x) => x.rol === rol && x.motivo === motivo)) salida.push({ rol, personas: gente.map(({ id, nombre }) => ({ id, nombre })), fase, motivo }) }
  if (en('unidades')) poner('docente', [personas.docente], 'unidades')
  else if (en('guiones')) poner('docente', [personas.docente], 'guiones', de.guiones.listo ? 'enviar' : null)
  if (en('diseno')) de.diseno.sin_asignar ? poner('coordinacion', [], 'diseno', 'asignar_disenador') : poner('disenador', personas.disenadores, 'diseno')
  if (f.corr_docente) poner('docente', [personas.docente], 'diseno', 'correcciones')
  if (en('pedagogica')) de.pedagogica.sin_asignar ? poner('coordinacion', [], 'pedagogica', 'asignar_auditor') : poner('auditor', personas.auditores, 'pedagogica')
  if (en('calidad') && (f.con_general || de.calidad.listo)) poner('calidad', personas.calidad, 'calidad', de.calidad.listo ? 'aprobar_curso' : null)
  if ((f.correcciones || f.general_correcciones || f.cambiados) && !salida.some((x) => x.rol === 'disenador')) poner('disenador', personas.disenadores, f.general_correcciones || f.cambiados ? 'calidad' : 'pedagogica', 'correcciones')
  return salida
}
