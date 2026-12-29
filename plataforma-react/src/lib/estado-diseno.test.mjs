import test from 'node:test'
import assert from 'node:assert/strict'
import { cuentasDe, devueltos, etiquetaAuditoria, ordenar, parteDevuelta, pedidos, situacion } from './estado-diseno.js'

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

test('devueltos, la parte por la que se abren y lo que pidieron', () => {
  const r = { id: 'a', auditoria: { estado: 'correccion', nivel: 1, ronda: ['2', '3'], mensajes: [{ id: '1', texto: 'vieja' }, { id: '2', parte: 'bibliografia', texto: 'Falta una fuente' }, { id: '3', parte: 'actividad', texto: 'Ortografía' }] } }
  assert.deepEqual(devueltos([r, { id: 'b' }, { id: 'c', auditoria: { estado: 'corregido' } }]).map((x) => x.id), ['a'])
  assert.equal(parteDevuelta(r), 'actividad')
  assert.equal(parteDevuelta({ auditoria: { estado: 'correccion', ronda: [], mensajes: [] } }), 'recurso')
  assert.deepEqual(pedidos(r), [{ parte: 'bibliografia', texto: 'Falta una fuente' }, { parte: 'actividad', texto: 'Ortografía' }])
})
