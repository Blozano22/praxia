// En qué está un curso y cada uno de sus recursos para quien lo diseña: devuelto por un auditor, en revisión, aprobado o todavía en diseño.
// La usan «Para diseñar» (con las cuentas de /diseno/mios) y la vista del curso (con las de su auditoría): así dicen siempre lo mismo.
import { partesPedidas } from './partes-auditoria.js'

const plural = (n, uno, varios) => n + ' ' + (n === 1 ? uno : varios)

// Los grupos de la lista, en el orden en que piden atención.
export const GRUPOS = [
  { id: 'devuelto', uno: 'devuelto', titulo: 'devueltos' },
  { id: 'diseno', uno: 'en diseño', titulo: 'en diseño' },
  { id: 'revision', uno: 'en revisión', titulo: 'en revisión' },
  { id: 'aprobado', uno: 'aprobado', titulo: 'aprobados' }
]

// Cuentas del curso a partir de su auditoría (GET /pipeline), con los mismos nombres que trae /diseno/mios.
export function cuentasDe({ unidades = [], curso = null } = {}) {
  const c = { temas: 0, con_auditor: 0, con_general: 0, aprobados: 0, cambiados: 0, devueltos: 0, correcciones: 0, general_correcciones: 0, corregidos: 0, general_corregidos: 0 }
  for (const t of unidades.flatMap((u) => u.temas)) {
    c.temas++
    if (t.estado === 'con_auditor') c.con_auditor++
    if (t.estado === 'con_general') c.con_general++
    if (t.estado === 'aprobado') { if (t.aprobados === t.total) c.aprobados++; else c.cambiados++ }
    if (t.estado && t.correcciones > 0) c.devueltos++
    const de = t.estado === 'con_auditor' ? '' : 'general_'
    c[de + 'correcciones'] += t.correcciones; c[de + 'corregidos'] += t.corregidos
  }
  return { ...c, curso_aprobado: Boolean(curso) }
}

// f: { estado, auditoria: cuentas | null } → { grupo, texto, detalle: [frases], porCorregir, porSubir (el auditor no los puede abrir hasta que los publique), temas: { aprobados, revision, devueltos, cambiados, sin, total } }
export function situacion(f) {
  const a = f.auditoria || {}, n = (k) => a[k] || 0
  const porCorregir = n('correcciones') + n('general_correcciones'), corregidos = n('corregidos') + n('general_corregidos'), revision = n('con_auditor') + n('con_general'), porSubir = n('por_publicar')
  // Un tema devuelto no cuenta como en revisión: lo tiene el diseñador.
  const temas = { total: n('temas'), aprobados: n('aprobados'), devueltos: Math.min(revision, n('devueltos')), cambiados: n('cambiados') }
  temas.revision = revision - temas.devueltos
  temas.sin = Math.max(0, temas.total - temas.aprobados - revision - temas.cambiados)
  const todo = temas.total > 0 && temas.aprobados === temas.total
  const detalle = []
  if (porCorregir) detalle.push(plural(porCorregir, 'recurso por corregir', 'recursos por corregir'))
  if (porSubir) detalle.push(plural(porSubir, 'recurso por publicar', 'recursos por publicar'))
  if (temas.cambiados) detalle.push(temas.cambiados === 1 ? '1 tema cambió: envíelo otra vez' : temas.cambiados + ' temas cambiaron: envíelos otra vez')
  if (corregidos) detalle.push(plural(corregidos, 'corregido espera al auditor', 'corregidos esperan al auditor'))
  const de = (grupo, texto) => ({ grupo, texto, detalle, porCorregir, porSubir, corregidos, temas })
  if (f.estado === 'en_revision_docente') return de(porCorregir ? 'devuelto' : 'revision', porCorregir ? 'Devuelto para corregir' : 'Con el docente')
  if (porCorregir) return de('devuelto', 'Devuelto para corregir')
  if (a.curso_aprobado || todo) return de('aprobado', a.curso_aprobado ? 'Curso aprobado' : 'Temas aprobados')
  if (temas.cambiados) return de('diseno', 'Por enviar de nuevo')
  if (revision) return de('revision', n('con_auditor') && n('con_general') ? 'Con los dos auditores' : n('con_auditor') ? 'Con el auditor pedagógico' : 'Con el auditor de calidad')
  return de('diseno', 'En diseño')
}

// Primero lo que le toca al diseñador: lo devuelto, lo que le falta publicar y los guiones que el docente ya corrigió.
const peso = (f) => { const { grupo, porSubir } = situacion(f); return grupo === 'devuelto' ? 0 : porSubir > 0 || f.correcciones_listas > 0 ? 1 : grupo === 'diseno' ? 2 : grupo === 'revision' ? 3 : 4 }
export const ordenar = (filas) => filas.map((f, i) => [f, i]).sort((a, b) => peso(a[0]) - peso(b[0]) || a[1] - b[1]).map(([f]) => f)

// ---- recursos
export const devueltos = (recursos) => recursos.filter((r) => r.auditoria && r.auditoria.estado === 'correccion')
// Por dónde se abre un recurso devuelto: la parte que pidieron corregir.
export const parteDevuelta = (r) => partesPedidas(r.auditoria)[0] || 'recurso'

// Publicado, pero lo publicado no es lo último que tiene guardado → 'cambios' (lo editaron después), 'respuesta' (la orden de publicar se quedó sin respuesta), 'entregable' (el suyo falló) o null.
// La usa también el servidor (motivoNoListo, auditoria-unidades.js): así el diseñador y el auditor leen lo mismo. Lo que corrige un auditor se publica cuando él aprueba: no cuenta.
export function faltaPublicar(r) {
  if (r.estado !== 'GENERADO' || r.enCola || r.enColaRegenerar || r.correccion) return null
  const aparte = r.entregable ? r.entregableEstado : null
  if ((r.publicando && !r.publicandoSinRespuesta) || (aparte === 'EN_PROCESO' && !r.entregableSinRespuesta)) return null // se está publicando
  if (r.publicandoSinRespuesta || aparte === 'EN_PROCESO') return 'respuesta'
  if (r.cambiosSinAprobar && !(r.auditoria && r.auditoria.editado)) return 'cambios'
  return aparte === 'ERROR' ? 'entregable' : null
}
export const POR_QUE_FALTA = { cambios: 'Se editó después de publicarlo: publíquelo otra vez para que salgan los cambios', respuesta: 'Se mandó a publicar y no hubo respuesta: publíquelo otra vez', entregable: 'Su entregable no se publicó: publíquelo otra vez' }
// Lo que el diseñador tiene por publicar. Lo que le devolvió un auditor no: eso se publica solo al devolvérselo corregido.
export const porPublicar = (r) => Boolean(faltaPublicar(r)) && !(r.auditoria && r.auditoria.estado === 'correccion')

// La etiqueta de un recurso ya publicado: si le falta publicarse o, si lo tiene un auditor, en qué va → { k, texto }. null: se está generando, publicando o revisando (manda ese estado), o está publicado y no se ha enviado.
export function etiquetaAuditoria(r, ocupado = false) {
  const a = r.auditoria
  if (ocupado || r.estado !== 'GENERADO') return null
  if (a && a.estado === 'correccion') return { k: 'dev', texto: 'Por corregir' }
  if (porPublicar(r)) return { k: 'prev', texto: 'Falta publicar' }
  if (!a) return null
  if (a.estado === 'corregido') return { k: 'azul', texto: 'Corregido' }
  if (a.estado === 'aprobado') return a.cambio ? { k: 'dev', texto: 'Cambió después' } : { k: 'ok', texto: 'Aprobado' }
  return { k: 'aud', texto: a.nivel === 2 ? 'En calidad' : 'Con el pedagógico' }
}
