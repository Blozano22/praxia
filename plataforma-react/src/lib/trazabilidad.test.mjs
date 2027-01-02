import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cuando, TIPOS, avanceFase, conCorrecciones, desdeCuando, diasParado, duracion, duracionFase, enFase, escala, estadoAuditoria, estadoDocumento, estadoGuion, estadoRecurso, estadoRecursos, estadoRevision, estadoVideo, haceCuanto, movimientos, mueve, ordenar, participantes, porDias, queHace, salida, textoEvento, textoLinea, titular, tramos } from './trazabilidad.js'

const AHORA = new Date(2026, 11, 28, 15, 0)
const hace = (d, h = 0) => new Date(AHORA.getTime() - d * 86400000 - h * 3600000).toISOString()
const fase = (clave, estado, mas = {}) => ({ clave, estado, hechos: 0, total: 3, desde: estado === 'pendiente' ? null : hace(10), hasta: estado === 'hecha' ? hace(5) : null, aprox: false, ...mas })
const curso = (estados, mas = {}) => ({ curso: 'X', creado_en: hace(40), aprobado: null, ultimo: null, fases: ['unidades', 'guiones', 'diseno', 'pedagogica', 'calidad'].map((k, i) => fase(k, estados[i])), ...mas })

test('el titular nombra todas las fases abiertas', () => {
  assert.equal(titular(curso(['en_curso', 'pendiente', 'pendiente', 'pendiente', 'pendiente'])), 'En unidades')
  assert.equal(titular(curso(['hecha', 'hecha', 'en_curso', 'en_curso', 'pendiente'])), 'En diseño y auditoría pedagógica')
  assert.equal(titular(curso(['hecha', 'hecha', 'en_curso', 'en_curso', 'en_curso'])), 'En diseño, auditoría pedagógica y de calidad')
  assert.equal(titular(curso(['hecha', 'hecha', 'hecha', 'espera', 'en_curso'])), 'En auditoría de calidad')
  assert.equal(titular(curso(Array(5).fill('hecha'), { aprobado: { en: hace(1), por: 'Gala' } })), 'Curso aprobado')
})

test('avance y duración de cada fase', () => {
  assert.equal(avanceFase(fase('unidades', 'en_curso', { hechos: 1 })), '1 de 3 unidades aprobadas')
  assert.equal(avanceFase(fase('unidades', 'hecha', { hechos: 1, total: 1 })), '1 unidad aprobada')
  assert.equal(avanceFase(fase('diseno', 'en_curso', { sin_asignar: true })), 'Falta asignar diseñador')
  assert.equal(avanceFase(fase('diseno', 'en_curso', { total: 0 })), 'Todavía sin recursos')
  assert.equal(avanceFase(fase('calidad', 'en_curso', { listo: true })), 'Todo aprobado: falta aprobar el curso')
  assert.equal(avanceFase(fase('calidad', 'pendiente')), 'Sin empezar')
  assert.deepEqual([duracion(60000), duracion(5 * 3600000), duracion(26 * 3600000), duracion(12 * 86400000)], ['menos de 1 h', '5 h', '1 día', '12 días'])
  assert.deepEqual([duracionFase(fase('guiones', 'hecha', { aprox: true }), AHORA), duracionFase(fase('diseno', 'en_curso'), AHORA), duracionFase(fase('calidad', 'pendiente'), AHORA)], ['≈ 5 días', '10 días', ''])
  assert.equal(queHace({ fase: 'guiones', motivo: 'enviar' }), 'Falta enviarlo a diseño')
  assert.equal(queHace({ fase: 'diseno', motivo: null }), 'Arma y aprueba los recursos')
  assert.equal(queHace({ fase: 'diseno', personas: [{}, {}] }), 'Arman y aprueban los recursos')
  assert.deepEqual(['pedagogica', 'calidad'].map((f) => queHace({ fase: f, personas: [{}] })), ['Hace la auditoría pedagógica', 'Hace la auditoría de calidad'])
})

test('la línea de tiempo: un solo eje, sin marcas encima de «Hoy», y la espera de diseñador aparte', () => {
  const e = escala(hace(38), AHORA, AHORA)
  assert.equal(e.pos(hace(38)), 0); assert.equal(e.pos(AHORA), 100); assert.equal(Math.round(e.pos(hace(19))), 50); assert.equal(e.pos(hace(90)), 0)
  assert.ok(e.marcas.length >= 4 && e.marcas.length <= 8, String(e.marcas.length))
  assert.ok(e.marcas.every((m, i) => m.x <= 92 && (!i || m.x - e.marcas[i - 1].x > 5)))
  assert.deepEqual(escala(AHORA, AHORA, AHORA).marcas.length, 1) // curso recién creado
  assert.ok(escala(hace(900), AHORA, AHORA).marcas.length <= 8)
  const d = fase('diseno', 'en_curso', { espera_hasta: hace(7) })
  assert.deepEqual(tramos(d, AHORA).map((t) => [t.tono, t.desde, t.hasta]), [['sin', hace(10), hace(7)], ['curso', hace(7), AHORA.toISOString()]])
  assert.deepEqual(tramos(fase('diseno', 'en_curso', { sin_asignar: true }), AHORA).map((t) => t.tono), ['sin'])
  assert.deepEqual(tramos(fase('diseno', 'en_curso', { espera_hasta: hace(10) }), AHORA).map((t) => t.tono), ['curso']) // la asignaron enseguida
  assert.deepEqual(tramos(fase('calidad', 'pendiente'), AHORA), [])
})

test('lista: filtro por fase, tiempo sin movimiento y orden', () => {
  const a = curso(['hecha', 'hecha', 'en_curso', 'en_curso', 'pendiente'], { curso: 'A', ultimo: { creado_en: hace(9) } }), b = curso(['en_curso', 'pendiente', 'pendiente', 'pendiente', 'pendiente'], { curso: 'B', ultimo: { creado_en: hace(1) } })
  const c = curso(Array(5).fill('hecha'), { curso: 'C', creado_en: hace(80), aprobado: { en: hace(20) }, ultimo: { creado_en: hace(20) } })
  assert.deepEqual([enFase(a, 'diseno'), enFase(a, 'pedagogica'), enFase(a, 'unidades'), enFase(c, 'calidad'), enFase(c, 'aprobado')], [true, true, false, false, true])
  assert.deepEqual([diasParado(a, AHORA), diasParado(b, AHORA), diasParado(c, AHORA)], [9, 1, 0]) // uno aprobado no está detenido
  assert.deepEqual(['reciente', 'parado', 'antiguo', 'curso'].map((o) => ordenar([c, a, b], o).map((x) => x.curso).join('')), ['BAC', 'ABC', 'CAB', 'ABC'])
  assert.equal(desdeCuando(a), hace(10))
  assert.deepEqual([haceCuanto(AHORA, AHORA), haceCuanto(hace(0, 3), AHORA), haceCuanto(hace(1), AHORA), haceCuanto(hace(45), AHORA)], ['ahora mismo', 'hace 3 h', 'ayer', 'hace 45 días'])
})

test('quién participa: primero quien más ha trabajado, desde cuándo lo tiene y quiénes ya no están', () => {
  const p = (id, nombre, mas = {}) => ({ id, nombre, asignado: true, desde: hace(9), asignado_en: hace(9), asignado_por: 'Coco', ...mas })
  const mov = movimientos([{ actor_id: 'b', actor: 'Beto', creado_en: hace(1) }, { actor_id: null, actor: null, creado_en: hace(2) }, { actor_id: 'b', actor: 'Beto', creado_en: hace(3) }, { actor_id: 'a', actor: 'Ana', creado_en: hace(4) }])
  assert.deepEqual([...mov], [['b', { n: 2, ultimo: hace(1), nombre: 'Beto' }], ['a', { n: 1, ultimo: hace(4), nombre: 'Ana' }]]) // lo que hizo Praxia no es de nadie
  const d = { creado_en: hace(40), fases: [fase('diseno', 'en_curso')], personas: { docente: { id: 'd', nombre: 'Doc' }, disenadores: [p('c', 'Caro'), p('a', 'Ana'), p('b', 'Beto')], auditores: [], calidad: [p('g', 'Gala', { asignado: false }), p('h', 'Hugo', { asignado: false, reviso: true }), p('i', 'Inés')], otros: { diseno: [p('z', 'Zoe')] } } }
  const [docente, diseno, pedagogica, calidad] = participantes(d, mov, AHORA), nombres = (l) => l.map((x) => x.nombre)
  assert.deepEqual([docente.titulo, nombres(docente.gente), docente.sub()], ['Generó el curso', ['Doc'], ['Lo creó el 18 nov', 'Lo envió a diseño el 18 dic']])
  assert.deepEqual([nombres(diseno.gente), nombres(diseno.otros), diseno.sub(diseno.gente[0])], [['Beto', 'Ana', 'Caro'], ['Zoe'], ['Desde el 19 dic', 'Asignó Coco']])
  assert.deepEqual([pedagogica.gente, pedagogica.otros, pedagogica.falta], [[], [], 'Lo asigna la coordinación'])
  assert.deepEqual(calidad.gente.map((x) => calidad.sub(x)), [['Puede asignárselo'], ['Revisa este curso'], ['Desde el 19 dic', 'Asignó Coco']])
  const [sin, falta] = participantes({ ...d, fases: [fase('diseno', 'pendiente')] }, mov, AHORA)
  assert.deepEqual([sin.sub()[1], falta.falta], ['Aún no lo envía a diseño', 'Aún no se envía a diseño'])
  const fuera = (mas) => salida({ asignado: true, desde: hace(9), hasta: hace(4), quitado_por: 'Roger', ...mas }, AHORA)
  assert.deepEqual([fuera(), fuera({ eliminado: true, desde: null }), fuera({ quitado_por: null }), fuera({ asignado: false })], [['Del 19 dic al 24 dic', 'Roger retiró la asignación'], ['Hasta el 24 dic', 'Roger eliminó la cuenta'], ['Del 19 dic al 24 dic'], ['Sin asignación registrada']])
})

test('quién hizo qué: lo que se lee de cada documento, guion, recurso, video y auditoría, y el estado que le da el color', () => {
  const de = (f, ...l) => l.map((x) => { const e = f(x); return e.estado + ': ' + e.texto })
  assert.deepEqual(de(estadoDocumento, { estado: 'falta' }, { estado: 'por_aprobar' }, { estado: 'aprobado' }), ['falta: Todavía sin documento', 'por_aprobar: Documento por aprobar', 'aprobado: Documento aprobado'])
  assert.deepEqual(de(estadoGuion, { estado: 'falta' }, { estado: 'por_aprobar' }, { estado: 'aprobado' }), ['falta: Sin guion', 'por_aprobar: Por aprobar', 'aprobado: Aprobado'])
  assert.deepEqual(de(estadoRecurso, { aprobado: true, estado: 'GENERADO' }, { estado: 'ERROR' }, { estado: 'PENDIENTE' }, { estado: 'EN_PROCESO' }, { estado: 'POR_REVISAR' }, { estado: 'GENERADO', sin_aprobar: true }, { estado: 'UNO_NUEVO' }),
    ['aprobado: Aprobado', 'correccion: Con error', 'falta: Sin generar', 'por_aprobar: Generándose', 'por_aprobar: Por aprobar', 'por_aprobar: Falta publicar', 'por_aprobar: Por aprobar'])
  assert.deepEqual(de(estadoVideo, { estado: 'listo' }, { estado: 'revision' }, { estado: 'error' }, { estado: 'eliminado' }, { estado: 'uno_nuevo' }), ['aprobado: Listo', 'por_aprobar: Por aprobar', 'correccion: Con error', 'falta: Eliminado', 'falta: Sin generar'])
  assert.deepEqual(de(estadoRevision, null, { estado: 'revision' }, { estado: 'corregido' }, { estado: 'cambio' }, { estado: 'correccion' }), ['falta: Sin enviar', 'revision: En revisión', 'corregido: Corregido', 'cambio: Cambió después', 'correccion: Por corregir'])
  assert.deepEqual(de(estadoRecursos, { total: 0, aprobados: 0 }, { total: 3, aprobados: 1 }, { total: 3, aprobados: 3 }), ['falta: Sin recursos', 'por_aprobar: 1 de 3 listos', 'aprobado: 3 de 3 aprobados'])
  const x = (estado, total, aprobados, correcciones = 0) => ({ estado, total, aprobados, correcciones })
  assert.deepEqual(de(estadoAuditoria, x('falta', 0, 0), x('revision', 3, 1), x('revision', 3, 3), x('correccion', 3, 1, 1), x('correccion', 3, 1, 2), x('aprobado', 3, 3)), ['falta: Sin enviar', 'revision: En revisión · 1 de 3', 'revision: 3 de 3 aprobados', 'correccion: 1 corrección', 'correccion: 2 correcciones', 'aprobado: Aprobado'])
  assert.deepEqual([x('revision', 3, 3), x('revision', 3, 1), x('aprobado', 3, 3)].map((y) => estadoAuditoria(y).completo), [true, false, false]) // todo aprobado, pero falta el paso que lo cierra
})

test('lo que hace un auditor con los textos se lee en su fase', () => {
  const e = { tipo: 'recurso_editado', actor: 'Aura', codigo: 'U1-T1-R1', datos: { partes: ['recurso'] } }
  assert.deepEqual([textoEvento(e).texto, textoEvento(e).fase], ['editó U1-T1-R1', 'diseno'])
  assert.deepEqual([textoEvento({ ...e, nivel: 2 }).texto, textoEvento({ ...e, nivel: 2 }).fase], ['corrigió textos de U1-T1-R1', 'calidad'])
  const ok = { tipo: 'auditoria_aprobado', actor: 'Aura', actor_id: 'a', nivel: 1, codigo: 'U1-T1-R1', creado_en: hace(1), datos: { publicado: true } }
  assert.equal(textoEvento(ok).texto, 'aprobó con sus cambios y publicó U1-T1-R1 en auditoría pedagógica')
  assert.equal(porDias([ok, { ...ok, codigo: 'U1-T1-R2', datos: {} }])[0].lineas.length, 2) // no se juntan: uno se publicó y el otro no
})

test('cada tipo de paso se puede leer, con y sin persona, y aunque falten datos', () => {
  const parte = (p, codigo, h) => ({ tipo: 'auditoria_parte', actor: 'Aura', actor_id: 'a', nivel: 1, codigo, creado_en: hace(h), datos: { partes: [p] } })
  assert.equal(textoEvento(parte('actividad', 'U1-T1-R1', 1)).texto, 'aprobó la actividad de U1-T1-R1 en auditoría pedagógica')
  const juntas = { ...parte('bibliografia', 'U1-T1-R1', 1), juntos: [parte('bibliografia', 'U1-T1-R1', 1), parte('recurso', 'U1-T1-R1', 2)] }
  assert.equal(textoLinea(juntas).texto, 'aprobó el recurso y la bibliografía de U1-T1-R1 en auditoría pedagógica')
  for (const tipo of [...TIPOS, 'uno_nuevo']) for (const e of [{ tipo, actor: 'Ana', datos: {} }, { tipo, actor: null, datos: {} }, { tipo, actor: 'Ana', unidad: 2, temas: [1, 2], codigo: 'U2-T1-R1', nivel: 2, datos: { unidades: [1, 2], persona: 'Dina', codigos: ['U2-T1-R1'], cuantos: 3 } }]) {
    const t = textoEvento(e)
    assert.ok(t.texto && t.tono && t.icono && t.fase, tipo)
    assert.doesNotMatch(t.texto + t.aparte, /undefined|null|NaN|\s{2}|\s$/, tipo + ': ' + t.texto)
    if (!e.actor) assert.match(t.texto, /^[A-ZÁÉÍÓÚÑ]/)
  }
  const t = (e) => textoEvento({ actor: 'Ana', datos: {}, ...e }).texto
  assert.equal(t({ tipo: 'unidades_aprobadas', datos: { unidades: [1, 2, 3] } }), 'aprobó las unidades 1, 2 y 3')
  assert.equal(t({ tipo: 'guiones_aprobados', unidad: 1, temas: [2] }), 'aprobó el guion del Tema 2 de la Unidad 1')
  assert.equal(t({ tipo: 'temas_enviados', nivel: 1, unidad: 1, temas: [1, 2] }), 'envió los temas 1 y 2 de la Unidad 1 a auditoría pedagógica')
  assert.equal(t({ tipo: 'temas_a_calidad', nivel: 2, unidad: 1, temas: [1] }), 'aprobó el Tema 1 de la Unidad 1 y lo envió a auditoría de calidad')
  assert.equal(t({ tipo: 'aud_correccion', nivel: 1, codigo: 'U1-T1-R1', datos: { parte: 'actividad' } }), 'pidió corregir la actividad de U1-T1-R1')
  assert.equal(textoEvento({ tipo: 'sin_plantillas', actor: 'Gala', datos: { activo: true } }).texto, 'dejó que el curso pase sin plantillas')
  assert.equal(textoEvento({ tipo: 'sin_plantillas', actor: 'Gala', datos: { activo: false } }).texto, 'quitó la excepción de pasar sin plantillas')
  assert.deepEqual([{ primera: true }, {}].map((datos) => textoEvento({ tipo: 'variante_cambiada', actor: 'Dina', codigo: 'U1-T1-R1', datos }).texto), ['eligió la plantilla de U1-T1-R1', 'cambió la plantilla de U1-T1-R1'])
  assert.equal(t({ tipo: 'variante_cambiada', codigo: 'U1-T8-A1', datos: { primera: true } }), 'eligió la plantilla de la actividad de U1-T8-R1') // su código interno (A1) no se muestra
  assert.equal(textoEvento({ tipo: 'matrices_listas', datos: { unidades: [1], errores: [2] } }).texto, 'Quedaron listas las matrices de la Unidad 1; no se pudieron generar las de la Unidad 2')
  assert.equal(textoEvento({ tipo: 'recurso_editado', actor: 'Ana', codigo: 'U1-T1-R1', datos: { veces: 3 } }).aparte, '3 veces')
})

test('historial: se agrupa por día, lo repetido va junto y se ven las pausas', () => {
  const e = (d, tipo, mas = {}) => ({ id: Math.random(), tipo, actor: 'Dina', actor_id: 'd', nivel: null, datos: {}, creado_en: hace(d), ...mas })
  const dias = porDias([
    e(0, 'recurso_aprobado', { codigo: 'R3' }), e(0, 'recurso_aprobado', { codigo: 'R2', creado_en: hace(0, 1) }), e(0, 'recurso_aprobado', { codigo: 'R1', creado_en: hace(0, 8) }),
    e(6, 'recurso_aprobado', { codigo: 'R0', actor: 'Darío', actor_id: 'x' }), e(6, 'recurso_aprobado', { codigo: 'R9', creado_en: hace(6, 1) }), e(7, 'recurso_editado')
  ])
  assert.deepEqual(dias.map((d) => [d.pausa, d.lineas.map((l) => l.juntos.map((x) => x.codigo))]), [[5, [['R3', 'R2'], ['R1']]], [0, [['R0'], ['R9']]], [0, [[undefined]]]])
  assert.equal(textoLinea(dias[0].lineas[0]).texto, 'publicó 2 recursos')
  // el mismo recurso dos veces es uno solo
  const [u] = porDias([e(0, 'recurso_aprobado', { codigo: 'R1' }), e(0, 'recurso_aprobado', { codigo: 'R1', creado_en: hace(0, 1) })])[0].lineas
  assert.deepEqual([textoLinea(u).texto, textoLinea(u).aparte, textoLinea(u).codigos], ['publicó R1', '2 veces', []])
  const [v] = porDias([e(0, 'recurso_editado', { codigo: 'R1', datos: { partes: ['imagen'], veces: 2 } }), e(0, 'recurso_editado', { codigo: 'R1', creado_en: hace(0, 1), datos: { partes: ['recurso'] } })])[0].lineas
  assert.deepEqual([textoLinea(v).texto, textoLinea(v).aparte], ['editó R1', '3 veces'])
  assert.equal(textoEvento(e(0, 'recurso_editado', { codigo: 'R1', datos: { partes: ['imagen'] } })).texto, 'cambió la imagen de R1')
})

test('historial: los videos dicen cuáles son y quién hizo qué con ellos', () => {
  const e = (tipo, mas = {}) => ({ id: Math.random(), tipo, actor: 'Dina', actor_id: 'd', nivel: null, datos: {}, creado_en: hace(0), ...mas }), linea = (...l) => textoLinea(porDias(l)[0].lineas[0])
  const pedido = linea(e('videos_pedidos', { datos: { cuantos: 2, codigos: ['U1-T1-R2', 'U1-T1-R5'] } }))
  assert.deepEqual([pedido.texto, pedido.codigos], ['mandó a generar 2 videos', ['U1-T1-R2', 'U1-T1-R5']])
  assert.deepEqual(linea(e('videos_pedidos', { codigo: 'U1-T1-R2', datos: { cuantos: 1, codigos: ['U1-T1-R2'] } })).codigos, [])
  const auto = { actor: null, actor_id: null }
  const listos = linea(e('video_listo', { ...auto, codigo: 'U1-T1-R2' }), e('video_listo', { ...auto, codigo: 'U1-T1-R5' }))
  assert.deepEqual([listos.texto, listos.codigos], ['Quedaron listos 2 videos', ['U1-T1-R2', 'U1-T1-R5']])
  assert.equal(textoEvento(e('video_fallo', { ...auto, codigo: 'U1-T1-R2', datos: { motivo: 'No se pudo leer el guion.' } })).texto, 'Falló el video de U1-T1-R2: No se pudo leer el guion')
  assert.equal(textoEvento(e('video_eliminado', { codigo: 'U1-T1-R2' })).texto, 'eliminó el video de U1-T1-R2')
  assert.equal(textoEvento(e('video_editables', { codigo: 'U1-T1-R2' })).texto, 'pidió los archivos editables del video de U1-T1-R2')
  assert.equal(textoEvento(e('curso_cambiado', { datos: { campos: ['nombre', 'carpeta'] } })).texto, 'cambió el nombre y la carpeta de Drive del curso')
  assert.match(textoEvento({ tipo: 'recurso_descargado', actor: 'a', nivel: 1, datos: { unidad: 2, cuantos: 12 } }).texto, /^descargó los HTML de la Unidad 2 \(12 recursos\)$/)
  assert.deepEqual([mueve(e('recurso_descargado')), mueve(e('video_listo'))], [false, true])
})

test('historial: la plantilla de un recurso y la de su actividad son un solo recurso', () => {
  const e = (codigo, min, mas = {}) => ({ id: codigo + min, tipo: 'variante_cambiada', codigo, actor: 'Dina', actor_id: 'd', nivel: null, datos: { primera: true }, creado_en: new Date(Date.now() - min * 60000).toISOString(), ...mas })
  const linea = (...l) => textoLinea(porDias(l)[0].lineas[0])
  assert.deepEqual([linea(e('U1-T1-R1', 1), e('U1-T1-A1', 1))].map((x) => [x.texto, x.aparte, x.codigos]), [['eligió la plantilla de U1-T1-R1 y la de su actividad', '', []]])
  assert.deepEqual([linea(e('U1-T1-A1', 1))].map((x) => [x.texto, x.codigos]), [['eligió la plantilla de la actividad de U1-T1-R1', []]])
  assert.deepEqual([linea(e('U1-T1-A1', 1), e('U1-T1-A1', 2))].map((x) => [x.texto, x.aparte]), [['eligió la plantilla de la actividad de U1-T1-R1', '2 veces']])
  assert.deepEqual([linea(e('U1-T1-R1', 1), e('U1-T1-A1', 1), e('U1-T2-R1', 2))].map((x) => [x.texto, x.codigos]), [['eligió la plantilla de 2 recursos', ['U1-T1-R1', 'U1-T2-R1']]])
  // cambiar la de la actividad también responde a la corrección que el auditor pidió en ese recurso
  const h = [e('U1-T1-A1', 1, { datos: {} }), { tipo: 'aud_correccion', nivel: 1, codigo: 'U1-T1-R1', datos: {}, creado_en: e('x', 5).creado_en }]
  assert.equal(conCorrecciones(h)[0].corrige, true)
})

test('historial: se ve qué se hizo por una corrección y si falta devolverla al auditor', () => {
  let i = 0
  const e = (tipo, codigo, mas = {}) => ({ id: ++i, tipo, codigo, actor: 'Dina', actor_id: 'd', nivel: null, datos: {}, creado_en: hace(0, 10 - i / 10), ...mas })
  const h = [e('recurso_editado', 'R1'), e('aud_correccion', 'R1', { nivel: 1 }), e('aud_correccion', 'R2', { nivel: 1 }), e('recurso_editado', 'R1'), e('recurso_aprobado', 'R1'), e('recurso_aprobado', 'R2'), e('aud_corregido', 'R2', { nivel: 1 }), e('recurso_editado', 'R2'),
    e('recursos_pedidos', undefined, { datos: { modo: 'regenerar', codigos: ['R1', 'R2'] } }), e('recurso_aprobado', 'R3')]
  assert.deepEqual(conCorrecciones([...h].reverse()).reverse().map((x) => (x.falta ? 'falta' : x.corrige ? 'corrige' : '')), ['', '', '', 'corrige', 'falta', 'corrige', '', '', '', ''])
  assert.equal(textoEvento({ ...h[3], corrige: true }).aparte, 'por la corrección pedida')
  // pedida otra vez: lo de la vuelta anterior ya se devolvió
  const otra = [...h.slice(0, 7), e('aud_correccion', 'R2', { nivel: 1 })]
  assert.equal(conCorrecciones([...otra].reverse()).reverse()[5].falta, undefined)
})

test('historial: un curso devuelto sin pedir correcciones dice cuántos temas eran, y lo que pedía el pedagógico deja de estar pendiente', () => {
  const e = { tipo: 'curso_devuelto', actor: 'Aura', nivel: 1, datos: { temas: [{ unidad: 1, temas: [1, 2] }, { unidad: 2, temas: [1] }] } }
  assert.deepEqual(textoEvento(e), { tono: 'hito', icono: 'volver', fase: 'pedagogica', texto: 'devolvió el curso a diseño, sin pedir correcciones', aparte: '3 temas' })
  assert.equal(textoEvento({ ...e, datos: { temas: [{ unidad: 1, temas: [2] }], parcial: true } }).texto, 'devolvió a diseño los temas que estaba revisando, sin pedir correcciones')
  const pide = (codigo, nivel) => ({ tipo: 'aud_correccion', codigo, nivel, datos: {} }), publica = (codigo) => ({ tipo: 'recurso_aprobado', codigo, datos: {} })
  const h = [pide('R1', 1), pide('R2', 2), publica('R1'), publica('R2'), e, publica('R1'), publica('R2')] // R2 lo pidió calidad: sigue pendiente
  assert.deepEqual(conCorrecciones([...h].reverse()).reverse().map((x) => (x.falta ? 'falta' : x.corrige ? 'corrige' : '')), ['', '', 'corrige', 'falta', '', '', 'falta'])
})

test('cuándo se envió un tema: hoy, ayer o la fecha, con la hora', () => {
  const ahora = new Date(2026, 11, 30, 9, 0), en = (...a) => cuando(new Date(...a), ahora).replace(/\s/g, ' ')
  assert.equal(en(2026, 11, 30, 8, 5), 'hoy, 8:05 a. m.'); assert.equal(en(2026, 11, 29, 23, 50), 'ayer, 11:50 p. m.')
  assert.equal(en(2026, 11, 20, 14, 20), '20 dic, 2:20 p. m.'); assert.match(en(2025, 11, 20, 14, 20), /2025, 2:20/)
})
