// Los cursos por módulos en las pantallas, el seguimiento y los avisos: la misma información con la palabra «módulo», y los demás cursos, igual que siempre.
// Comando: node --test src/lib/por-modulos.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { parseSync } from 'vite'
import { ARCHIVOS, convertir } from '../../scripts/unidad-o-modulo.mjs'
import { conAgrupacion, fijarAgrupacion } from './agrupacion.js'
import { carpetaUnidad } from './descarga-unida.js'
import { motivoEnvioDe } from './envio-diseno.js'
import { avanceFase, nombreDeFase, queHace, textoEvento, titular } from './trazabilidad.js'

globalThis.location ||= { pathname: '/praxia/' } // lo lee api.js al cargarse
const { textoNota } = await import('./notificaciones.js')

const SRC = path.resolve(import.meta.dirname, '..')
const MODULOS = { agrupacion: 'modulo' }
const leer = (codigo, nombre = 'x.jsx') => { const r = parseSync(nombre, codigo, { lang: 'jsx' }); assert.deepEqual(r.errors, [], nombre); return r.program }
const pares = (codigo) => convertir(codigo, leer(codigo), path.join(SRC, 'components/x.jsx')).cambios.map((c) => [c.viejo, c.nuevo])
// Concordancias que nunca deben quedar: «la módulo», «de el módulo», «módulo aprobada».
const MAL = /\b(?:la|las|una|unas|esta|estas|esa|esas|otra|otras|toda|todas|ninguna|alguna|primera|última|nueva|varias|ambas)\s+(?:\d+\s+)?m[óÓ]dulos?\b|\b(?:de|a) el m[óÓ]dulo|m[óÓ]dulos?\s+(?:ya\s+)?(?:está\s+|están\s+|quedó\s+)?(?:aprobad|cread|generad|enviad|cerrad|abiert|list|complet)as?\b/i

test('al compilar quedan las dos palabras: el texto partido se mira completo y concuerda', () => {
  assert.deepEqual(pares(`function X({ n, ok }) { return <p>La unidad {n} quedó aprobada</p> }`), [['La unidad ', 'El módulo '], [' quedó aprobada', ' quedó aprobado']])
  assert.deepEqual(pares(`const f = (n) => 'los recursos de la Unidad ' + n`), [['los recursos de la Unidad ', 'los recursos del Módulo ']])
  assert.deepEqual(pares('const f = (n) => `Faltan ${n} unidades`'), [[' unidades', ' módulos']])
  assert.deepEqual(pares(`const f = (n) => <b>{n} {n === 1 ? 'unidad' : 'unidades'}</b>`), [['unidad', 'módulo'], ['unidades', 'módulos']])
  assert.deepEqual(pares(`function X() { return <button title="Quitar la unidad" aria-label="Unidad 1">×</button> }`), [['Quitar la unidad', 'Quitar el módulo'], ['Unidad 1', 'Módulo 1']])
})

test('al compilar no toca lo que no se lee: clases, direcciones, claves ni comparaciones', () => {
  const nada = `function X({ u, tipo }) {
    if (tipo === 'unidad' || u.clave.startsWith('unidad ')) return api('GET', '/proyectos/1/unidades/2')
    const filtro = { unidad: 1, 'unidad-x': 2 }
    return <p className="aud unidad" key={'unidad ' + u.n} data-unidad="una unidad" id="unidad 1">{u.unidad}{filtro.unidad}</p>
  }`
  assert.deepEqual(pares(nada), [])
  const { codigo, cambios } = convertir(`const TITULO = 'Una unidad por tarjeta'\nexport default () => TITULO`, leer(`const TITULO = 'Una unidad por tarjeta'\nexport default () => TITULO`), path.join(SRC, 'components/x.jsx'))
  assert.match(codigo, /const TITULO = 'Una unidad por tarjeta'/) // una constante se lee antes de abrir un curso: solo se informa
  assert.equal(cambios[0].suelta, true)
})

test('las pantallas de la lista existen, se pueden convertir y sus textos concuerdan', () => {
  let total = 0
  for (const a of ARCHIVOS) {
    const ruta = path.join(SRC, a), codigo = fs.readFileSync(ruta, 'utf8')
    const { codigo: nuevo, cambios } = convertir(codigo, leer(codigo, ruta), ruta)
    leer(nuevo, ruta) // sigue siendo código válido
    assert.ok(cambios.length, a + ' no tiene textos con «unidad»: sobra en la lista')
    assert.equal(nuevo.split('\n').length, codigo.split('\n').length, a + ': cambió el número de líneas')
    for (const c of cambios) { total++; if (!c.suelta) assert.doesNotMatch(c.nuevo.replace(/«[^»]*»/g, ''), MAL, a + ':' + c.linea) }
  }
  assert.ok(total > 200, String(total))
})

test('seguimiento: cada curso con su palabra', () => {
  const c = { aprobado: null, fases: [{ clave: 'unidades', estado: 'en_curso', hechos: 1, total: 3 }, { clave: 'guiones', estado: 'en_curso', hechos: 1, total: 3 }] }
  const ve = () => [titular(c), nombreDeFase('unidades'), ...c.fases.map(avanceFase), queHace({ fase: 'unidades', personas: [{}] })]
  const unidades = ['En unidades y guiones', 'Unidades', '1 de 3 unidades aprobadas', '1 de 3 unidades con guiones aprobados', 'Crea y aprueba las unidades']
  fijarAgrupacion(null)
  assert.deepEqual(ve(), unidades)
  assert.deepEqual(conAgrupacion(MODULOS, ve), ['En módulos y guiones', 'Módulos', '1 de 3 módulos aprobados', '1 de 3 módulos con guiones aprobados', 'Crea y aprueba los módulos'])
  assert.deepEqual(ve(), unidades) // el curso de al lado, sin cambios
})

test('seguimiento: lo que hizo cada quien', () => {
  const ev = (tipo, mas = {}) => ({ id: '1', tipo, nivel: null, unidad: null, temas: null, codigo: null, actor: 'Ana', datos: {}, creado_en: '2026-12-28T15:00:00Z', ...mas })
  const casos = [
    [ev('unidades_aprobadas', { datos: { unidades: [1, 2] } }), 'aprobó las unidades 1 y 2', 'aprobó los módulos 1 y 2'],
    [ev('unidades_aprobadas', { datos: { unidades: [2] } }), 'aprobó la Unidad 2', 'aprobó el Módulo 2'],
    [ev('unidades_creadas', { datos: { unidades: [1] } }), 'creó el documento de la Unidad 1', 'creó el documento del Módulo 1'],
    [ev('guiones_generados', { unidad: 3 }), 'generó los guiones de la Unidad 3', 'generó los guiones del Módulo 3'],
    [ev('temas_enviados', { unidad: 1, temas: [1, 2], nivel: 1 }), 'envió los temas 1 y 2 de la Unidad 1 a auditoría pedagógica', 'envió los temas 1 y 2 del Módulo 1 a auditoría pedagógica'],
    [ev('unidad_calidad', { unidad: 2, nivel: 2 }), 'aprobó la Unidad 2 en auditoría de calidad', 'aprobó el Módulo 2 en auditoría de calidad']
  ]
  fijarAgrupacion(null)
  for (const [e, unidad, modulo] of casos) { assert.equal(textoEvento(e).texto, unidad); assert.equal(conAgrupacion(MODULOS, () => textoEvento(e).texto), modulo) }
})

test('notificaciones: cada una con la palabra de su curso', () => {
  const n = (tipo, mas) => ({ tipo, autor: 'Aura', unidad: 2, temas: [1], codigo: 'U2-T1-R1', ...mas })
  for (const [tipo, unidad, modulo] of [['temas_enviados', 'Aura le envió el Tema 1 de la Unidad 2', 'Aura le envió el Tema 1 del Módulo 2'], ['unidad_aprobada', 'Aura aprobó la Unidad 2', 'Aura aprobó el Módulo 2'], ['chat', 'Aura escribió en el chat de la Unidad 2', 'Aura escribió en el chat del Módulo 2']]) {
    assert.equal(textoNota(n(tipo)).titulo, unidad); assert.equal(textoNota(n(tipo, MODULOS)).titulo, modulo)
  }
  assert.equal(textoNota(n('correccion', MODULOS)).titulo, 'Aura pide un cambio en U2-T1-R1') // los códigos no cambian
})

test('lo que falta para enviar a diseño y el nombre del .zip', () => {
  const curso = { sinFormacion: false, unidades: [1, 2, 3], faltan: false, guionesOk: true, envio: { matricesListas: [1, 3], matricesGenerando: [] } }, varias = { ...curso, envio: { matricesListas: [1], matricesGenerando: [2, 3] } }
  fijarAgrupacion(null)
  const unidad = [motivoEnvioDe(curso), motivoEnvioDe(varias), motivoEnvioDe({ ...curso, faltan: true })], zip = carpetaUnidad('Gerencia de la supervisión', 2)
  fijarAgrupacion(MODULOS)
  const modulo = [motivoEnvioDe(curso), motivoEnvioDe(varias), motivoEnvioDe({ ...curso, faltan: true })], zipModulo = carpetaUnidad('Gerencia de la supervisión', 2)
  fijarAgrupacion(null)
  assert.deepEqual(unidad, ['Genere la matriz de la Unidad 2.', 'Espere a que termine la matriz de las Unidades 2 y 3.', 'Apruebe todas las unidades.'])
  assert.deepEqual(modulo, ['Genere la matriz del Módulo 2.', 'Espere a que termine la matriz de los Módulos 2 y 3.', 'Apruebe todos los módulos.'])
  assert.deepEqual([zip, zipModulo], ['Gerencia de la supervision - Unidad 2', 'Gerencia de la supervision - Modulo 2'])
})
