// «Matriz del aula»: une extracción literal + plantilla oficial + auditoría. Puro y determinista: sin IA, sin disco de salida, sin base de datos.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { extraerEstructura } from './estructura.js'
import { armarXlsx, auditarXlsx, contarAmarillas, estructuraVisual, leerCeldas } from './xlsx.js'

export const RUTA_PLANTILLA = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'recursos', 'matriz-aula', 'plantilla.xlsx')

// «Arquitectura del aula - <curso>.xlsx» sin caracteres que un sistema de archivos o una cabecera HTTP no admitan.
export function nombreArchivo(curso) {
  const limpio = String(curso ?? '').replace(/[\u0000-\u001F\u007F\\/:*?"<>|]+/g, ' ').replace(/\.{2,}/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100).trim()
  return 'Arquitectura del aula - ' + (limpio || 'curso') + '.xlsx'
}

// datos: lo guardado del proyecto; correo: el del usuario que genera la matriz; plantilla: Buffer (por defecto, la oficial del servidor).
// Nombres de «Tipo de recurso» que usa la plantilla (columna D de la tabla), sin los rótulos de actividad, entregable, pantalla, banner ni rúbrica.
export async function tiposDePlantilla(plantilla) {
  const norm = (v) => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  return [...new Set((await leerCeldas(plantilla)).filter((c) => c.col === 'D' && c.fila >= 13 && !/^(actividad|entregable|pantalla|banner|rubica)/.test(norm(c.valor))).map((c) => c.valor))]
}

export async function generarMatriz({ datos, correo, plantilla = fs.readFileSync(RUTA_PLANTILLA) }) {
  const est = extraerEstructura(datos, { correo, tiposPlantilla: await tiposDePlantilla(plantilla) })
  const archivo = await armarXlsx(plantilla, est)
  return { archivo, nombre: nombreArchivo(est.asignatura), pendientes: est.pendientes, conteo: { ...est.conteo, amarillas: await contarAmarillas(archivo) }, auditoria: await auditarXlsx(plantilla, archivo) }
}

// Estructura completa para la vista visual de la plataforma, del mismo modelo de filas que el xlsx (sin armar el archivo). Sin datos crudos ni correo.
export async function generarEstructura({ datos, plantilla = fs.readFileSync(RUTA_PLANTILLA) }) {
  const est = extraerEstructura(datos, { tiposPlantilla: await tiposDePlantilla(plantilla) })
  return estructuraVisual(plantilla, est)
}
