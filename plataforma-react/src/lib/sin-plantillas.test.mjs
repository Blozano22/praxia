// node --test src/lib/sin-plantillas.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { actividadDelGuion, avisoElegida, botonElegir, espera, seEstrena, sinSuActividad } from './sin-plantillas.js'
import { conAgrupacion } from './agrupacion.js'

// Como los manda el servidor en un curso que pasa sin plantillas.
const r = (mas = {}) => ({ codigo: 'U1-T1-R1', generador: 'H5P', estado: 'PENDIENTE', conContenido: false, conActividad: true, tieneActividad: false, sinPlantilla: true, sinPlantillaActividad: true, plantillaElegida: null, actividadElegida: null, ...mas })
const video = (mas = {}) => r({ generador: 'Videos', actividadVideo: true, sinPlantillaActividad: false, ...mas })

test('un curso normal no ofrece nada de esto', () => {
  for (const estado of ['PENDIENTE', 'POR_REVISAR', 'GENERADO', 'ERROR']) {
    const n = { codigo: 'U1-T1-R1', generador: 'H5P', estado, conContenido: estado !== 'PENDIENTE', conActividad: true, tieneActividad: false }
    assert.equal(botonElegir(n), null); assert.equal(espera(n), false); assert.equal(sinSuActividad(n), false); assert.equal(seEstrena(n), false); assert.equal(seEstrena(n, true), false)
  }
})

test('lo que nadie ha generado se elige; con plantilla ya elegida, se cambia', () => {
  assert.deepEqual(botonElegir(r()), { texto: 'Elegir plantilla', deActividad: false }); assert.equal(espera(r()), true); assert.equal(seEstrena(r()), true); assert.equal(sinSuActividad(r()), false)
  const puesta = r({ sinPlantilla: false, plantillaElegida: 'g-11-edc-v01' })
  assert.deepEqual(botonElegir(puesta), { texto: 'Cambiar plantilla', deActividad: false }); assert.equal(espera(puesta), false); assert.equal(seEstrena(puesta), true)
  assert.deepEqual(botonElegir({ ...puesta, estado: 'ERROR' }), { texto: 'Cambiar plantilla', deActividad: false }); assert.equal(seEstrena({ ...puesta, estado: 'ERROR' }), false)
  assert.deepEqual(botonElegir({ ...puesta, estado: 'EN_PROCESO', sinRespuesta: true }), { texto: 'Cambiar plantilla', deActividad: false })
})

test('mientras se genera o espera en la cola no se elige nada', () => {
  for (const mas of [{ estado: 'EN_PROCESO' }, { enColaRegenerar: true }, { enCola: true }, { publicando: true }]) { assert.equal(botonElegir(r(mas)), null); assert.equal(espera(r(mas)), false) }
})

test('ya generado: solo la actividad que le falta', () => {
  const hecho = r({ estado: 'POR_REVISAR', conContenido: true, sinPlantilla: false, plantillaElegida: 'g-11-edc-v01' })
  assert.deepEqual(botonElegir(hecho), { texto: 'Elegir actividad', deActividad: true }); assert.equal(sinSuActividad(hecho), true); assert.equal(seEstrena(hecho, true), true); assert.equal(seEstrena(hecho), false)
  const elegida = { ...hecho, sinPlantillaActividad: false, actividadElegida: 'act-g-01-edc-p-v1' } // se eligió y no salió
  assert.deepEqual(botonElegir(elegida), { texto: 'Cambiar actividad', deActividad: true }); assert.equal(sinSuActividad(elegida), false); assert.equal(seEstrena(elegida, true), true)
  const completo = { ...elegida, tieneActividad: true }
  assert.equal(botonElegir(completo), null); assert.equal(seEstrena(completo, true), false)
  assert.equal(botonElegir({ ...hecho, conActividad: false, sinPlantillaActividad: false }), null) // no lleva actividad
})

test('de un video se elige la de su actividad; el que no lleva actividad no sale', () => {
  assert.deepEqual(botonElegir(video()), { texto: 'Elegir plantilla', deActividad: true }); assert.equal(seEstrena(video(), true), true)
  assert.equal(botonElegir(video({ estado: 'POR_REVISAR', conContenido: true, tieneActividad: true, sinPlantilla: false })), null)
  assert.equal(botonElegir(r({ generador: 'Videos', sinPlantilla: false, sinPlantillaActividad: false })), null)
})

test('lo que se le dice después de elegir', () => {
  const de = (x, act = false, quien = r()) => avisoElegida(quien, act, x)
  assert.deepEqual(de({ resultado: 'cambiada', regeneracion: { lanzada: true } }), { tipo: 'ok', texto: 'Generando U1-T1-R1… aparecerá como «Por revisar» cuando termine.' })
  assert.deepEqual(de({ resultado: 'cambiada', regeneracion: { lanzada: true, encolado: true } }, true), { tipo: 'ok', texto: 'La actividad de U1-T1-R1 quedó en cola: se genera apenas termine lo que está en marcha.' })
  assert.deepEqual(de({ resultado: 'igual', regeneracion: null }), { tipo: 'ok', texto: 'U1-T1-R1 ya tenía esa plantilla.' })
  assert.match(de({ resultado: 'cambiada', pendiente: true, regeneracion: null }, true).texto, /^Plantilla elegida para la actividad de U1-T1-R1: /)
  const falla = { resultado: 'cambiada', regeneracion: { lanzada: false, error: 'La unidad 2 no está lista.' } }
  assert.deepEqual(de(falla), { tipo: 'warn', texto: 'La plantilla quedó elegida, pero no se pudo empezar a generar U1-T1-R1: La unidad 2 no está lista. Vuelva a intentarlo con «Cambiar plantilla».' })
  assert.match(de(falla, true).texto, /«Cambiar actividad»\.$/); assert.match(de(falla, true, video()).texto, /«Cambiar plantilla»\.$/)
  assert.match(conAgrupacion({ agrupacion: 'modulo' }, () => de(falla).texto), /: El módulo 2 no está listo\. Vuelva/)
})

test('qué actividad pide el guion: del texto de un curso montado y del que arma Praxia', () => {
  const de = (actividad) => ({ guionesUnidad: { 2: { archivos: [null, { guion: null }, { guion: { recursos: [{ id: 'U2-T1-R1', actividad: 'x' }] } }, { guion: { recursos: [{ id: ' U2-T3-R1 ', actividad }] } }] } } })
  assert.equal(actividadDelGuion(de('Tipo de actividad: Emparejamiento\nIndicación: una los conceptos.'), 'U2-T3-R1'), 'Emparejamiento')
  assert.equal(actividadDelGuion(de('Actividad\r\nTipo de la actividad:  Cuestionario  sobre normas.\r\nPasos'), 'U2-T3-A1'), 'Cuestionario sobre normas')
  assert.equal(actividadDelGuion(de({ tipo: 'Clasificación', pasos: [] }), 'U2-T3-R1'), 'Clasificación')
  assert.equal(actividadDelGuion(de('Lea el caso y responda.'), 'U2-T3-R1'), ''); assert.equal(actividadDelGuion(de(null), 'U2-T3-R1'), '')
  assert.equal(actividadDelGuion(de('Tipo de actividad: Foro'), 'U9-T1-R1'), ''); assert.equal(actividadDelGuion({}, 'U1-PRES'), ''); assert.equal(actividadDelGuion(null, null), '')
})
