// Qué dicen los avisos de la pantalla de H5P. Sin React: se prueba con node --test.

// Recursos que de verdad quedaron sin generar por el tope de la corrida. El resumen final manda: el plan guardado es el del primer lote
// y n8n sigue solo con los demás, así que contar lo omitido en el plan decía «Quedan 18» con todo ya generado.
export function pendientesPorTope(e) {
  if (!e || e.estado === 'en_curso') return 0
  if (e.resumen && e.resumen.pendientes_restantes != null) return Number(e.resumen.pendientes_restantes) || 0
  return ((e.plan && e.plan.omitidas) || []).filter((o) => o.motivo === 'supera_maximo').length
}

// Desactualizados que NO se resuelven con «Completar actividades y bibliografías» (esa tarjeta rehace solo lo que falta).
export function soloDesactualizados(d) {
  const x = d && d.desactualizados
  if (!x || !x.total) return null
  const otra = new Set(((d && d.completar) || []).map((c) => c.codigo))
  const codigos = (x.codigos || []).filter((c) => !otra.has(c))
  // El costo que envía el servidor es el de todos: solo se muestra si siguen siendo todos.
  return codigos.length ? { ...x, codigos, total: codigos.length, costoEstimadoUsd: codigos.length === x.total ? x.costoEstimadoUsd : undefined } : null
}

// Por qué falta la actividad, si el generador lo dijo. Las alertas viejas traen términos técnicos: se resumen.
export function motivoAlerta(alerta) {
  const t = String(alerta || '').replace(/^ALERTA\s+actividad no generada:\s*/i, '').replace(/;\s*regenere el recurso\s*$/i, '').trim()
  if (!t) return ''
  return /render/i.test(t) ? 'se creó, pero no se entregó: al abrirla se veía incompleta' : t
}

// El aviso completo de la pantalla: qué pasó y qué hacer. `conActividad`: el recurso conserva una actividad anterior.
export function avisoActividad(alerta, conActividad = false) {
  const motivo = motivoAlerta(alerta)
  if (!motivo) return { texto: '', hacer: '' }
  const creada = /^se creó, pero no se entregó/i.test(motivo)
  return {
    texto: (conActividad ? 'La actividad nueva no quedó; se conserva la anterior. Motivo: ' : 'Este recurso no tiene actividad. Motivo: ') + motivo.replace(/\.$/, '') + '.',
    hacer: creada
      ? 'Qué hacer: abra «Más acciones» y elija «' + (conActividad ? 'Regenerar' : 'Generar actividad') + '». Si vuelve a salir este aviso, revise que la actividad esté completa en el guion.'
      : 'Qué hacer: revise la actividad en el guion y, cuando esté corregida, abra «Más acciones» y elija «' + (conActividad ? 'Regenerar' : 'Generar actividad') + '».',
  }
}

// Se pidió regenerar y no se hizo (el servidor lo deja anotado y el recurso vuelve a su estado anterior): se avisa aunque esté por revisar o aprobado.
export function noRegenerado(r) {
  if (!r || r.estado === 'EN_PROCESO' || r.enColaRegenerar) return ''
  const t = String(r.observaciones || '')
  return t.startsWith('No se regeneró') ? t : ''
}

// Una línea por recurso: qué falta y qué revisar.
export function detalleFaltantes(completar, recursos) {
  const porCodigo = new Map((recursos || []).map((r) => [r.codigo, r]))
  return (completar || []).map((x) => {
    const falta = x.falta.map((p) => (p === 'bibliografia' ? 'la bibliografía' : p === 'actividad' ? 'la actividad' : p)).join(' y ')
    const motivo = x.falta.includes('actividad') ? motivoAlerta((porCodigo.get(x.codigo) || {}).alertaActividad) : ''
    return { codigo: x.codigo, falta: 'Falta ' + falta + (x.video ? ' de este video' : ''), motivo: motivo && 'Actividad: ' + motivo }
  })
}

// Lo omitido en la corrida. Lo que pasó del tope en el primer lote no cuenta si el resumen dice que ya no queda nada pendiente.
export function omitidasDe(e) {
  const lista = (e && e.plan && e.plan.omitidas) || []
  const sinPendientes = e && e.estado !== 'en_curso' && e.resumen && e.resumen.pendientes_restantes != null && !Number(e.resumen.pendientes_restantes)
  return sinPendientes ? lista.filter((o) => o.motivo !== 'supera_maximo') : lista
}
