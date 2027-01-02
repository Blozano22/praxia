// Cursos por módulos: la palabra «módulo» con su concordancia. Comando: node --test src/lib/agrupacion.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { abiertoPorModulos, adjetivo, adjetivoDelCurso, agrupacionDe, cambiosAModulos, conAgrupacion, enModulos, enTodo, esPorModulos, fijarAgrupacion, mensajeDelCurso, mensajeEnModulos, segunCurso, soltarAgrupacion, textoDelCurso } from './agrupacion.js'

const casos = (pares) => { for (const [de, a] of pares) assert.equal(enModulos(de), a, de) }

test('enModulos: el nombre y lo que va antes', () => {
  casos([
    ['Unidad 1', 'Módulo 1'], ['Unidades', 'Módulos'], ['UNIDAD 2', 'MÓDULO 2'], [' unidades', ' módulos'], ['3 de 5 unidades', '3 de 5 módulos'],
    ['Documento de la unidad', 'Documento del módulo'], ['la matriz de la Unidad ', 'la matriz del Módulo '], ['Agréguelo a la unidad 3', 'Agréguelo al módulo 3'],
    ['PASO 1 DE LA UNIDAD', 'PASO 1 DEL MÓDULO'], ['la Unidad 2 y la Unidad 3', 'el Módulo 2 y el Módulo 3'], ['¿De qué unidad son?', '¿De qué módulo son?'], ['＋ Otra unidad', '＋ Otro módulo'],
    ['Ninguna unidad tiene matriz todavía.', 'Ningún módulo tiene matriz todavía.'], ['Estas unidades aún no tienen matriz.', 'Estos módulos aún no tienen matriz.'],
    ['las demás unidades se pueden pedir', 'los demás módulos se pueden pedir'], ['las 2 unidades', 'los 2 módulos'], ['toda la unidad', 'todo el módulo'], ['la primera unidad', 'el primer módulo'],
    ['Un documento por unidad', 'Un documento por módulo'], ['una sola unidad', 'un solo módulo'], ['¿Quitar esta unidad?', '¿Quitar este módulo?']
  ])
})

test('enModulos: lo que va después concuerda solo cuando habla de la unidad', () => {
  casos([
    ['Unidad aprobada', 'Módulo aprobado'], ['Curso con unidades ya creadas', 'Curso con módulos ya creados'], ['Sin unidad asignada', 'Sin módulo asignado'],
    ['Todas las unidades quedaron aprobadas.', 'Todos los módulos quedaron aprobados.'], ['Podrá aprobarlo cuando todas las unidades estén aprobadas.', 'Podrá aprobarlo cuando todos los módulos estén aprobados.'],
    ['La unidad 2 quedó aprobada.', 'El módulo 2 quedó aprobado.'], ['Estas unidades no existen o no están aprobadas: 3.', 'Estos módulos no existen o no están aprobados: 3.'],
    // aquí lo aprobado o creado no es la unidad
    ['Las matrices de las unidades están creadas', 'Las matrices de los módulos están creadas'], ['La matriz de la unidad quedó creada.', 'La matriz del módulo quedó creada.'],
    ['Los guiones de la unidad están aprobados', 'Los guiones del módulo están aprobados'], ['Cada unidad necesita su matriz; con ella se generan los recursos.', 'Cada módulo necesita su matriz; con ella se generan los recursos.'],
    ['Revise el documento de cada unidad y apruébelo. Al aprobarlas todas se habilitan los guiones.', 'Revise el documento de cada módulo y apruébelo. Al aprobarlos todos se habilitan los guiones.']
  ])
})

test('enModulos: no toca direcciones, nombres de estilos ni palabras parecidas', () => {
  for (const t of ['/proyectos/1/unidades/2', 'https://n8n.americana.edu.co/webhook/unidad-a-guiones', 'aud-unidad', 'comunidad', 'oportunidades', 'unidad_ambigua', 'U1-T1-R1', '', 'sin la palabra']) assert.equal(enModulos(t), t)
  for (const v of [null, undefined, 3]) assert.equal(enModulos(v), v)
})

test('el curso dice cómo se agrupa: solo «modulo» cambia la palabra', () => {
  assert.equal(agrupacionDe({ agrupacion: 'modulo' }), 'modulo')
  for (const c of [null, undefined, {}, { agrupacion: 'unidad' }, { agrupacion: 'otra' }, '']) { assert.equal(agrupacionDe(c), null); assert.equal(esPorModulos(c), false) }
  assert.equal(esPorModulos('modulo'), true) // también con el valor suelto (columna de una lista)
  assert.equal(segunCurso({ agrupacion: 'modulo' }, 'Unidad 1'), 'Módulo 1')
  assert.equal(segunCurso({}, 'Unidad 1'), 'Unidad 1')
})

test('textoDelCurso: sigue al curso abierto y conAgrupacion lo repone aunque falle', () => {
  fijarAgrupacion(null)
  assert.equal(textoDelCurso('la unidad'), 'la unidad')
  fijarAgrupacion({ agrupacion: 'modulo' })
  assert.equal(textoDelCurso('la unidad'), 'el módulo')
  assert.equal(conAgrupacion({}, () => textoDelCurso('la unidad')), 'la unidad') // el curso de otra persona, por unidades
  assert.throws(() => conAgrupacion({}, () => { throw new Error('x') }), /x/)
  assert.equal(textoDelCurso('la unidad'), 'el módulo')
  fijarAgrupacion({})
  assert.equal(textoDelCurso('la unidad'), 'la unidad')
})

test('mensajes del servidor: lo que va entre «…» es el nombre de algo y queda tal cual', () => {
  assert.equal(mensajeEnModulos('El guion «Unidad 2 - Tema 1» no es de la unidad 3.'), 'El guion «Unidad 2 - Tema 1» no es del módulo 3.')
  assert.equal(enModulos('la carpeta «Evaluaciones / Unidad 2» del curso'), 'la carpeta «Evaluaciones / Unidad 2» del curso') // así se llama en Drive, en todos los cursos
  for (const v of [null, undefined, 3, { a: 1 }]) assert.equal(mensajeEnModulos(v), v)
  fijarAgrupacion(null); assert.equal(mensajeDelCurso('la unidad 1'), 'la unidad 1')
  assert.equal(conAgrupacion({ agrupacion: 'modulo' }, () => mensajeDelCurso('la unidad 1')), 'el módulo 1')
})

test('adjetivo: lo que habla de la unidad sin nombrarla', () => {
  const m = { agrupacion: 'modulo' }
  for (const [de, a] of [['Aprobada', 'Aprobado'], ['completas', 'completos'], ['Completa', 'Completo'], ['En curso', 'En curso'], ['', '']]) { assert.equal(adjetivo(m, de), a); assert.equal(adjetivo({}, de), de) }
  fijarAgrupacion(m); assert.equal(adjetivoDelCurso('aprobada'), 'aprobado')
  fijarAgrupacion(null); assert.equal(adjetivoDelCurso('aprobada'), 'aprobada')
})

test('cada pantalla suelta solo la palabra que ella puso', () => {
  fijarAgrupacion({ agrupacion: 'modulo' }, 'a')
  soltarAgrupacion('b'); assert.equal(abiertoPorModulos(), true) // otra pantalla que se cierra no se la quita
  fijarAgrupacion({}, 'b'); soltarAgrupacion('a'); assert.equal(abiertoPorModulos(), false)
  fijarAgrupacion({ agrupacion: 'modulo' }, 'b'); soltarAgrupacion('b'); assert.equal(abiertoPorModulos(), false)
})

test('cambiosAModulos: por posiciones, en orden y sin pisarse', () => {
  const t = 'Los guiones de la unidad 1 y todas las unidades aprobadas'
  let pos = 0
  for (const [i, f, nuevo] of cambiosAModulos(t)) { assert.ok(i >= pos && f > i, JSON.stringify([i, f, nuevo])); pos = f }
  assert.equal(enModulos(t), 'Los guiones del módulo 1 y todos los módulos aprobados')
})

test('enTodo: cambia los textos de una estructura menos los campos que se le dicen', () => {
  const d = { mensaje: 'La unidad 1 no tiene guion', n: 2, lista: ['unidad', { nombre: 'Unidad ejecutora', motivo: null }] }
  assert.deepEqual(enTodo(d, ['nombre']), { mensaje: 'El módulo 1 no tiene guion', n: 2, lista: ['módulo', { nombre: 'Unidad ejecutora', motivo: null }] })
  assert.equal(d.mensaje, 'La unidad 1 no tiene guion') // no modifica lo que recibe
})
