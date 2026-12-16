// «Matriz del aula»: une extracción literal + plantilla oficial + auditoría. Puro y determinista: sin IA, sin disco de salida, sin base de datos.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { extraerEstructura } from './estructura.js'
import { cargarDocumentos } from './documento-unidad.js'
import { armarXlsx, auditarXlsx, contarAmarillas, estructuraVisual } from './xlsx.js'

export const RUTA_PLANTILLA = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'recursos', 'matriz-aula', 'plantilla.xlsx')

// «Arquitectura del aula - <curso>.xlsx» sin caracteres que un sistema de archivos o una cabecera HTTP no admitan.
export function nombreArchivo(curso) {
  const limpio = String(curso ?? '').replace(/[\u0000-\u001F\u007F\\/:*?"<>|]+/g, ' ').replace(/\.{2,}/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100).trim()
  return 'Arquitectura del aula - ' + (limpio || 'curso') + '.xlsx'
}

// datos: lo guardado del proyecto (de ahí salen solo las URL de los documentos de unidad y datos de respaldo); correo: el del usuario que genera la matriz;
// plantilla: Buffer (por defecto, la oficial del servidor); documentos: ya leídos (cargarDocumentos) o, si no se dan, se bajan de Google Docs.
export async function generarMatriz({ datos, correo, plantilla = fs.readFileSync(RUTA_PLANTILLA), documentos }) {
  const est = extraerEstructura(datos, { correo, documentos: documentos ?? (await cargarDocumentos(datos)) })
  const archivo = await armarXlsx(plantilla, est)
  return { archivo, nombre: nombreArchivo(est.asignatura), pendientes: est.pendientes, conteo: { ...est.conteo, amarillas: await contarAmarillas(archivo) }, auditoria: await auditarXlsx(plantilla, archivo) }
}

// Estructura completa para la vista visual de la plataforma, del mismo modelo de filas que el xlsx (sin armar el archivo). Sin datos crudos ni correo.
export async function generarEstructura({ datos, plantilla = fs.readFileSync(RUTA_PLANTILLA), documentos }) {
  const est = extraerEstructura(datos, { documentos: documentos ?? (await cargarDocumentos(datos)) })
  return estructuraVisual(plantilla, est)
}
