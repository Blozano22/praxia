import test from 'node:test'
import assert from 'node:assert/strict'
import { cuentasDe, devueltos, etiquetaAuditoria, faltaPublicar, ordenar, parteDevuelta, porPublicar, POR_QUE_FALTA, situacion } from './estado-diseno.js'

const con = (auditoria, mas = {}) => ({ estado: 'asignado', auditoria, ...mas })
const tema = (estado, mas = {}) => ({ estado, total: 3, aprobados: 0, correcciones: 0, corregidos: 0, ...mas })

test('situacion: lo devuelto manda sobre todo lo demás', () => {
  const s = situacion(con({ temas: 4, con_auditor: 1, con_general: 1, aprobados: 1, cambiados: 0, devueltos: 1, correcciones: 1, general_correcciones: 2, corregidos: 1 }))
  assert.deepEqual([s.grupo, s.texto, s.porCorregir], ['devuelto', 'Devuelto para corregir', 3])
  assert.deepEqual(s.detalle, ['3 recursos por corregir', '1 corregido espera al auditor'])
  assert.deepEqual(s.temas, { total: 4, aprobados: 1, devueltos: 1, cambiados: 0, revision: 1, sin: 1 })
})

test('situacion: revisión, aprobado, diseño y con el docente', () => {
  const t = (a, mas) => { const s = situacion(con(a, mas)); return [s.grupo, s.texto] }
  assert.deepEqual(t({ temas: 3, con_auditor: 1 }), ['revision', 'Con el auditor pedagógico'])
  assert.deepEqual(t({ temas: 3, con_general: 1 }), ['revision', 'Con el auditor de calidad'])
  assert.deepEqual(t({ temas: 3, con_auditor: 1, con_general: 1 }), ['revision', 'Con los dos auditores'])
  assert.deepEqual(t({ temas: 3, aprobados: 3 }), ['aprobado', 'Temas aprobados'])
  assert.deepEqual(t({ temas: 3, aprobados: 3, curso_aprobado: true }), ['aprobado', 'Curso aprobado'])
  assert.deepEqual(t({ temas: 3, aprobados: 2, cambiados: 1 }), ['diseno', 'Por enviar de nuevo'])
  assert.deepEqual(t({ temas: 3, aprobados: 1 }), ['diseno', 'En diseño'])
  assert.deepEqual(t({ temas: 0 }), ['diseno', 'En diseño'])
  assert.deepEqual(t(null), ['diseno', 'En diseño']) // sin la migración
  assert.deepEqual(t({ temas: 3 }, { estado: 'en_revision_docente' }), ['revision', 'Con el docente'])
})

test('cuentasDe da lo mismo que trae la lista de cursos', () => {
  const c = cuentasDe({ curso: null, unidades: [{ temas: [tema('con_auditor', { correcciones: 1 }), tema(null)] }, { temas: [tema('con_general', { correcciones: 2, corregidos: 1 }), tema('aprobado', { aprobados: 3 }), tema('aprobado', { aprobados: 2 })] }] })
  assert.deepEqual(c, { temas: 5, con_auditor: 1, con_general: 1, aprobados: 1, cambiados: 1, devueltos: 2, correcciones: 1, general_correcciones: 2, corregidos: 0, general_corregidos: 1, curso_aprobado: false })
  assert.equal(cuentasDe({ curso: { aprobado_en: 'x' }, unidades: [] }).curso_aprobado, true)
})

test('ordenar: devueltos, guiones listos, en diseño, en revisión y aprobados; entre iguales se respeta el orden', () => {
  const l = [con({ temas: 1, aprobados: 1 }, { id: 'apr' }), con({ temas: 2, con_auditor: 1 }, { id: 'rev' }), con({ temas: 2 }, { id: 'dis1' }), con({ temas: 2 }, { id: 'dis2' }), con({ temas: 2 }, { id: 'guion', correcciones_listas: 1 }), con({ temas: 2, correcciones: 1 }, { id: 'dev' })]
  assert.deepEqual(ordenar(l).map((x) => x.id), ['dev', 'guion', 'dis1', 'dis2', 'rev', 'apr'])
})

test('etiquetaAuditoria: el recurso devuelto ya no se lee como aprobado', () => {
  const de = (a, mas) => { const e = etiquetaAuditoria({ estado: 'GENERADO', auditoria: a, ...mas }); return e && [e.k, e.texto] }
  assert.deepEqual(de({ estado: 'correccion', nivel: 1 }), ['dev', 'Por corregir'])
  assert.deepEqual(de({ estado: 'corregido', nivel: 1 }), ['azul', 'Corregido'])
  assert.deepEqual(de({ estado: 'aprobado', nivel: 2 }), ['ok', 'Aprobado'])
  assert.deepEqual(de({ estado: 'aprobado', nivel: 2, cambio: true }), ['dev', 'Cambió después'])
  assert.deepEqual(de({ estado: 'sin_revisar', nivel: 1 }), ['aud', 'Con el pedagógico'])
  assert.deepEqual(de({ estado: 'sin_revisar', nivel: 2 }), ['aud', 'En calidad'])
  assert.equal(de(undefined), null)
  assert.equal(de({ estado: 'correccion', nivel: 1 }, { estado: 'POR_REVISAR' }), null) // manda lo que se está haciendo con él
  assert.equal(etiquetaAuditoria({ estado: 'GENERADO', auditoria: { estado: 'correccion' } }, true), null)
})

test('«Cursos asignados a mí»: lo que falta publicar se dice y va antes que lo que solo espera', () => {
  const f = (id, auditoria, mas) => ({ id, estado: 'en_diseno', auditoria: { temas: 2, con_auditor: 2, ...auditoria }, ...mas })
  const s = situacion(f('a', { por_publicar: 2 }))
  assert.deepEqual([s.grupo, s.porSubir, s.detalle], ['revision', 2, ['2 recursos por publicar']])
  assert.equal(situacion(f('b', {})).porSubir, 0)
  assert.equal(situacion({ estado: 'en_diseno', auditoria: null }).porSubir, 0)
  assert.deepEqual(ordenar([f('espera', {}), f('falta', { por_publicar: 1 }), f('devuelto', { devueltos: 1, correcciones: 1 })]).map((x) => x.id), ['devuelto', 'falta', 'espera'])
})

test('faltaPublicar: lo que cambió después de publicarlo, lo que no tuvo respuesta y el entregable que falló', () => {
  const de = (mas) => faltaPublicar({ estado: 'GENERADO', ...mas })
  assert.equal(de({}), null)
  assert.equal(de({ cambiosSinAprobar: true }), 'cambios')
  assert.equal(de({ publicando: true, publicandoSinRespuesta: true }), 'respuesta')
  assert.equal(de({ entregable: true, entregableEstado: 'ERROR' }), 'entregable')
  assert.equal(de({ entregable: true, entregableEstado: 'EN_PROCESO', entregableSinRespuesta: true }), 'respuesta')
  assert.equal(de({ entregable: false, entregableEstado: 'ERROR' }), null) // ya no va aparte: su estado viejo no cuenta
  // mientras se publica (él o su entregable) no falta nada: está en camino
  assert.equal(de({ cambiosSinAprobar: true, publicando: true }), null)
  assert.equal(de({ cambiosSinAprobar: true, entregable: true, entregableEstado: 'EN_PROCESO' }), null)
  // lo que tiene otra persona u otro proceso
  assert.equal(de({ cambiosSinAprobar: true, auditoria: { estado: 'sin_revisar', editado: true } }), null) // lo corrigió el auditor: se publica cuando él aprueba
  for (const x of [{ enCola: true }, { enColaRegenerar: true }, { correccion: { estado: 'abierta' } }, { estado: 'POR_REVISAR' }, { estado: 'EN_PROCESO' }]) assert.equal(de({ cambiosSinAprobar: true, ...x }), null)
  for (const k of ['cambios', 'respuesta', 'entregable']) assert.ok(POR_QUE_FALTA[k])
})

test('«Falta publicar» manda sobre lo que dijo el auditor, menos si le devolvió algo', () => {
  const r = (auditoria, mas) => ({ estado: 'GENERADO', cambiosSinAprobar: true, auditoria, ...mas })
  const falta = { k: 'prev', texto: 'Falta publicar' }
  for (const a of [undefined, { estado: 'sin_revisar', nivel: 1 }, { estado: 'corregido', nivel: 1 }, { estado: 'aprobado', nivel: 2, cambio: true }]) { // U1-T2-R6: corregido y editado después
    assert.deepEqual(etiquetaAuditoria(r(a)), falta)
    assert.equal(porPublicar(r(a)), true)
  }
  assert.deepEqual(etiquetaAuditoria(r({ estado: 'correccion', nivel: 1 })), { k: 'dev', texto: 'Por corregir' }) // se publica solo al devolverlo
  assert.equal(porPublicar(r({ estado: 'correccion', nivel: 1 })), false)
  assert.deepEqual(etiquetaAuditoria(r({ estado: 'corregido', nivel: 1, editado: true })), { k: 'azul', texto: 'Corregido' })
  assert.deepEqual(etiquetaAuditoria(r({ estado: 'corregido', nivel: 1 }, { cambiosSinAprobar: false })), { k: 'azul', texto: 'Corregido' }) // ya publicado otra vez
  assert.equal(etiquetaAuditoria(r({ estado: 'corregido', nivel: 1 }), true), null)
})

test('devueltos, la parte por la que se abren y lo que pidieron', () => {
  const r = { id: 'a', auditoria: { estado: 'correccion', nivel: 1, ronda: ['2', '3'], mensajes: [{ id: '1', texto: 'vieja' }, { id: '2', parte: 'bibliografia', texto: 'Falta una fuente' }, { id: '3', parte: 'actividad', texto: 'Ortografía' }] } }
  assert.deepEqual(devueltos([r, { id: 'b' }, { id: 'c', auditoria: { estado: 'corregido' } }]).map((x) => x.id), ['a'])
  assert.equal(parteDevuelta(r), 'actividad')
  assert.equal(parteDevuelta({ auditoria: { estado: 'correccion', ronda: [], mensajes: [] } }), 'recurso')
})
