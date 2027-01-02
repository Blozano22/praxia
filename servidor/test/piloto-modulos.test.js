// «Curso piloto» con cursos por MÓDULOS (diplomados). Curso sintético armado en memoria con el formato del diplomado de supervisión contractual (1-1-2027).
// Sin red ni base de datos. Comando: node --test test/piloto-modulos.test.js
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

process.env.DATABASE_URL ||= 'postgres://prueba:prueba@127.0.0.1:1/prueba'
process.env.JWT_SECRET ||= 'p'.repeat(40)

const FX = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'piloto')
const { bloquesDeHtml } = await import('../src/piloto/documento.js')
const { aNumero, carpetaDeGuiones, numeroDeTitulo } = await import('../src/piloto/numeros.js')
const { leerSyllabus } = await import('../src/piloto/syllabus.js')
const { leerUnidad } = await import('../src/piloto/unidad.js')
const { leerGuion, nombreDeGuion } = await import('../src/piloto/guion.js')
const { emparejarSyllabus } = await import('../src/piloto/asociar.js')
const { analizarCarpeta } = await import('../src/piloto/analisis.js')

const p = (...t) => t.map((x) => '<p><span>' + x + '</span></p>').join('')
const tabla = (...filas) => '<table><tbody>' + filas.map((f) => '<tr>' + f.map((c) => '<td>' + p(c) + '</td>').join('') + '</tr>').join('') + '</tbody></table>'
const doc = (...partes) => '<html><body>' + partes.join('') + '</body></html>'
const bloques = (...partes) => bloquesDeHtml(doc(...partes))

// Documento de módulo: nombre en la tabla, presentación en un párrafo, tema con su tabla y EVALUACIONES solo con la sumativa.
const documento = ({ palabra = 'MÓDULO', numero = 1, nombre = 'Fundamentos', presentacion = ['Recurso Educativo Digital (RED): Infografía de introducción al módulo I, donde se ven los mapas.'], temas = [['Tema 1: La supervisión', [['1. Uno', 'Acordeón', 'Título A', 'Toma de decisiones: elija.']]]], evaluacion = [['Sumativa', 'Medir', 'Cuestionario', 'Cuestionario', 'Al finalizar todos los temas', '25 %']] }) => doc(
  p('ESTRUCTURA METODOLÓGICA – ' + palabra + ' ' + numero),
  tabla(['Nombre del módulo:', nombre], ['Horas del módulo:', '45']),
  p('VIDEO DE BIENVENIDA', 'Recurso Educativo Digital (RED): Video de bienvenida al diplomado', 'PRESENTACIÓN DEL MÓDULO', ...presentacion),
  ...temas.map(([t, filas]) => p(t) + tabla(['Subtemas', 'Recurso Educativo Digital (RED)', 'Título del recurso', 'Actividad de autoaprendizaje'], ...filas)),
  p('EVALUACIONES'), tabla(['Tipo de evaluación', 'Objetivo', 'Estrategias evaluativas', 'Mecanismo', 'Momento de aplicación', 'Porcentaje'], ...evaluacion)
)
const guion = ({ unidad = 1, pres = 'U1-PRES · G-14-C', codigo = 'U1-T1-R1 · G-09-A' } = {}) => doc(
  p('Información general'), tabla(['Programa', 'Diplomado de prueba'], ['Modalidad', 'Virtual'], ['Módulo ' + unidad, 'Fundamentos'], ['Tema', '1']),
  pres ? p('Infografía de presentación de la unidad') + tabla(['Código del recurso', pres], ['Título del recurso', 'Bienvenida']) : '',
  p('Acordeón'), tabla(['Código del recurso', codigo], ['Título del recurso', 'Título A'], ['Panel 1', 'La unidad policial pide el contrato.']),
  p('Actividad de autoaprendizaje'), tabla(['Elemento', 'Descripción'], ['Tipo de la actividad', 'Toma de decisiones'], ['Indicación', 'Elija una opción.'])
)
const SYLLABUS = doc(
  tabla(['Nivel de formación', 'Tecnológico']),
  tabla(['Unidad Nro. 1', 'Electiva: Contratación'], ['Unidad Nro. 2', 'Fundamentos'])
)

// Carpeta de Drive en memoria: { carpeta o '': { nombre de documento: html } }
function fuente(carpetas) {
  const catalogo = (f) => fs.readFileSync(path.join(FX, '_catalogo', f), 'utf8')
  const docs = (c) => Object.keys(carpetas[c] || {}).map((n) => ({ id: c + '/' + n, nombre: n, tipo: 'doc' }))
  return {
    nombre: 'memoria',
    listar: async (id) => ({ nombre: 'Diplomado', entradas: id === 'raiz' ? [...docs(''), ...Object.keys(carpetas).filter(Boolean).map((c) => ({ id: c, nombre: c, tipo: 'carpeta' }))] : docs(id) }),
    leerDocHtml: async (e) => { const i = e.id.lastIndexOf('/'); return carpetas[e.id.slice(0, i)][e.id.slice(i + 1)] },
    leerCatalogoRecursos: async () => catalogo('recursos.csv'), leerCatalogoActividades: async () => catalogo('actividades.csv')
  }
}
const json = JSON.parse(fs.readFileSync(path.join(FX, '_plantillas.json'), 'utf8'))
const plantillas = async () => ({ tipoDe: new Map(Object.entries(json.tipoDe)), formDe: json.formDe, variantesDe: json.variantesDe })
const analizar = (carpetas) => analizarCarpeta({ carpetaId: 'raiz', fuente: fuente(carpetas), plantillas, pruebas: async () => false })
const modulo = (r, n) => r.unidades.find((u) => u.numero === n)

test('números: romanos, carpetas y títulos de unidad o de módulo', () => {
  assert.deepEqual(['1', '04', 'I', 'iv', 'IX', 'XIV'].map(aNumero), [1, 4, 1, 4, 9, 14])
  for (const t of ['', '0x', 'IIII', 'VX', 'MI', 'uno', null]) assert.equal(aNumero(t), null, String(t))
  const c = (n) => { const x = carpetaDeGuiones(n); return x && x.palabra + ' ' + x.numero }
  assert.deepEqual(['Guiones U1 - Fundamentos - 2026-11-20 10-00', 'GUIONES U 12', 'Guiones Unidad 2', 'Guiones Módulo IV', 'Guiones del módulo 5', 'Guiones Modulo Nro. 3', 'Guiones M2'].map(c), ['unidad 1', 'unidad 12', 'unidad 2', 'modulo 4', 'modulo 5', 'modulo 3', 'modulo 2'])
  for (const n of ['Guiones', 'Guiones mi curso', 'Guiones Módulo', 'Guiones Módulo IIII', 'Guiones V', 'Evaluaciones Módulo I', 'Módulo I']) assert.equal(carpetaDeGuiones(n), null, n)
  assert.deepEqual(numeroDeTitulo('ESTRUCTURA METODOLÓGICA – MÓDULO 1'), { numero: 1, palabra: 'modulo' })
  assert.deepEqual(numeroDeTitulo('ESTRUCTURA METODOLÓGICA - Módulo IV. Cierre'), { numero: 4, palabra: 'modulo' })
  assert.deepEqual(numeroDeTitulo('ESTRUCTURA METODOLÓGICA – UNIDAD 3'), { numero: 3, palabra: 'unidad' })
  assert.equal(numeroDeTitulo('ESTRUCTURA METODOLÓGICA – MÓDULO Introducción'), null)
  assert.deepEqual(nombreDeGuion('Guion_M2_T14'), { unidad: 2, tema: 14 })
  assert.equal(nombreDeGuion('Guion maestro T1'), null)
})

test('leerSyllabus: las filas también pueden decir «Módulo»', () => {
  const s = leerSyllabus(bloques(tabla(['Módulo I', 'Fundamentos'], ['Módulo Nro. 2', 'Cierre'], ['Módulo de inglés', 'No es una parte del curso'])))
  assert.deepEqual(s.unidades, [{ numero: 1, nombre: 'Fundamentos' }, { numero: 2, nombre: 'Cierre' }])
})

test('leerUnidad: nombre, presentación en un párrafo y actividades sin nota', () => {
  const u = leerUnidad(bloquesDeHtml(documento({})))
  assert.deepEqual([u.numero, u.palabra, u.nombre, u.temas.length], [1, 'modulo', 'Fundamentos', 1])
  assert.deepEqual(u.presentacion, { formato: 'Infografía' }) // ni el video de bienvenida ni los mapas que menciona la descripción
  assert.equal(u.sin_calificable, true)
  // el formato en el párrafo siguiente («Recurso Educativo Digital (RED):» solo)
  assert.deepEqual(leerUnidad(bloquesDeHtml(documento({ presentacion: ['Recurso Educativo Digital (RED):', 'Pantalla interactiva de introducción al segundo módulo: recorre los temas.'] }))).presentacion, { formato: 'Pantalla interactiva' })
  assert.equal(leerUnidad(bloquesDeHtml(documento({ presentacion: [] }))).presentacion, null)
  // por unidades, EVALUACIONES sin la actividad sigue siendo algo por corregir; sin la tabla no se supone nada
  assert.equal(leerUnidad(bloquesDeHtml(documento({ palabra: 'UNIDAD' }))).sin_calificable, false)
  assert.equal(leerUnidad(bloques(p('ESTRUCTURA METODOLÓGICA – MÓDULO 1'))).sin_calificable, false)
  assert.equal(leerUnidad(bloquesDeHtml(documento({ evaluacion: [['Actividad de autoaprendizaje', 'x', 'y', 'Toma de decisiones. Descripción: z', 'tema: 1', '10 %']] }))).sin_calificable, false)
})

test('leerGuion: Guion_M#_T#, actividad titulada en un párrafo y código de la presentación', () => {
  const g = leerGuion(bloquesDeHtml(guion()), 'Guion_M1_T1')
  assert.deepEqual([g.unidad, g.tema, g.tiene_presentacion, g.discrepancias], [1, 1, true, []])
  assert.deepEqual(g.estructurado.info, { programa: 'Diplomado de prueba' })
  assert.equal(g.estructurado.presentacion.id, 'U1-PRES')
  assert.equal(g.estructurado.recursos[0].actividad, 'Tipo de la actividad: Toma de decisiones\nIndicación: Elija una opción.')
  // una tabla «Elemento | …» que no viene debajo del título de la actividad no es la actividad
  const otra = leerGuion(bloques(tabla(['Código del recurso', 'U1-T1-R1 · G-09-A']), p('Otra cosa'), tabla(['Elemento', 'Descripción'], ['a', 'b'])), 'Guion_M1_T1')
  assert.equal(otra.estructurado.recursos[0].actividad, null)
  assert.match(leerGuion(bloquesDeHtml(guion({ pres: 'U3-PRES · G-14-C' })), 'Guion_M1_T1').discrepancias.join(), /U3-PRES y debe ser U1-PRES/)
})

test('emparejarSyllabus: por el nombre, solo si todos casan uno a uno', () => {
  const filas = [{ numero: 1, nombre: 'Electiva: X' }, { numero: 2, nombre: 'Fundamentos' }, { numero: 3, nombre: 'Cierre' }]
  const r = emparejarSyllabus(filas, [{ numero: 1, nombre: 'FUNDAMENTOS' }, { numero: 2, nombre: 'Cierre' }, { numero: 3, nombre: 'Electiva: X' }])
  assert.equal(r.movidas, true)
  assert.deepEqual(r.filas.map((x) => [x.numero, x.nombre, x.numero_syllabus]), [[1, 'Fundamentos', 2], [2, 'Cierre', 3], [3, 'Electiva: X', 1]])
  // falta el documento de una: la fila que sobra toma el número que queda
  assert.deepEqual(emparejarSyllabus(filas, [{ numero: 1, nombre: 'Fundamentos' }, { numero: 2, nombre: 'Cierre' }]).filas.map((x) => x.numero_syllabus), [2, 3, 1])
  // mismo orden, un nombre que no está, dos documentos con el mismo nombre o dos filas iguales: se deja como viene
  for (const docs of [[{ numero: 2, nombre: 'Fundamentos' }], [{ numero: 1, nombre: 'Fundamentos' }, { numero: 2, nombre: 'Otro' }], [{ numero: 1, nombre: 'Cierre' }, { numero: 2, nombre: 'Cierre' }], []]) assert.deepEqual(emparejarSyllabus(filas, docs), { filas, movidas: false })
  const iguales = [{ numero: 1, nombre: 'Cierre' }, { numero: 2, nombre: 'Cierre' }]
  assert.equal(emparejarSyllabus(iguales, [{ numero: 2, nombre: 'Cierre' }]).movidas, false)
})

test('analizarCarpeta: un diplomado por módulos queda completo, con el orden de sus carpetas y la palabra «módulo»', async () => {
  const r = await analizar({
    '': { 'Syllabus del diplomado': SYLLABUS, 'Módulo I Fundamentos': documento({}), 'Módulo II Electiva': documento({ numero: 2, nombre: 'Electiva: Contratación', presentacion: [] }) },
    'Guiones Módulo I': { Guion_M1_T1: guion() },
    'Guiones Módulo II': { Guion_M2_T1: guion({ unidad: 2, pres: '', codigo: 'U2-T1-R1 · G-09-A' }) },
    Evaluaciones: {}
  })
  assert.equal(r.agrupacion, 'modulo')
  assert.deepEqual(r.unidades.map((u) => [u.numero, u.nombre, u.en_syllabus, u.guiones.length]), [[1, 'Fundamentos', true, 1], [2, 'Electiva: Contratación', true, 1]])
  const m1 = modulo(r, 1)
  assert.equal(m1.estado, 'completa')
  assert.equal(m1.presentacion.categoria, 'G-14')
  assert.equal(m1.actividades[0].calificable, false)
  assert.equal(m1.actividades[0].variante.plantilla, 'decision-p1') // de práctica
  assert.match(m1.avisos.join(), /Ninguna actividad lleva nota/)
  assert.match(r.avisos.join(), /El Syllabus numera los módulos en otro orden \(pone primero «Electiva: Contratación»\)/)
  assert.deepEqual(r.otras_carpetas.map((c) => c.nombre), ['Evaluaciones'])
  assert.match(m1.guiones[0].estructurado.recursos[0].contenido[0].texto, /La unidad policial/) // lo que dicen los documentos no se toca
})

test('analizarCarpeta: los mensajes de un curso por módulos nombran su carpeta y dicen «módulo»', async () => {
  const r = await analizar({
    '': { 'Syllabus del diplomado': SYLLABUS, 'Módulo I Fundamentos': documento({}) },
    'Guiones Módulo I': { Guion_M1_T1: guion({ pres: '' }) },
    'Guiones Módulo II': { Guion_M2_T1: guion({ unidad: 2, pres: '', codigo: 'U2-T1-R1 · G-09-A' }) }
  })
  const m = (n) => modulo(r, n).problemas.map((x) => x.mensaje).join(' | ')
  assert.match(m(1), /Ningún guion trae la presentación del módulo \(U1-PRES · Infografía\)/)
  assert.match(m(2), /No se encontró el documento del módulo 2/)
  const textos = JSON.stringify([r.problemas, r.avisos, r.diferencias_con_sistema_real, r.unidades.map((u) => [u.problemas.map((x) => x.mensaje), u.avisos, u.no_reconocidos.map((x) => x.motivo)])])
  assert.equal(/\bunidad(?:es)?\b/i.test(textos), false)
})

test('analizarCarpeta: el mismo curso por unidades no cambia (actividades sin decidir y mensajes con «unidad»)', async () => {
  const r = await analizar({
    '': { Syllabus: doc(tabla(['Nivel de formación', 'Tecnológico']), tabla(['Unidad Nro. 1', 'Fundamentos'])), 'Unidad 1': documento({ palabra: 'UNIDAD' }) },
    'Guiones U1': { Guion_U1_T1: guion({ pres: '' }) }
  })
  assert.equal(r.agrupacion, 'unidad')
  assert.deepEqual(r.avisos, [])
  const u = modulo(r, 1)
  assert.equal(u.actividades[0].motivo, 'calificable_indeterminada')
  assert.deepEqual(u.problemas.map((x) => x.mensaje), ['La tabla EVALUACIONES no trae una fila «Actividad de autoaprendizaje». No se asigna ninguna actividad de la unidad.'])
})
