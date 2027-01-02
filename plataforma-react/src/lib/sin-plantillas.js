// Un curso que PASA SIN PLANTILLAS (la excepción de Educación continua; el servidor la explica en servidor/src/pipeline/sin-plantillas.js): cada recurso espera a que se le
// elija la suya y entonces se genera. Solo en esos cursos el servidor manda en cada recurso sinPlantilla, sinPlantillaActividad, plantillaElegida y actividadElegida.
// Sin React: se prueba con node --test (sin-plantillas.test.mjs).
import { enEditor } from './actividad-video.js'
import { mensajeDelCurso } from './agrupacion.js'

export const pasaSinPlantillas = (r) => !!r && r.sinPlantilla !== undefined
const enCamino = (r) => !!r.enCola || !!r.enColaRegenerar || (!!r.publicando && !r.publicandoSinRespuesta) || (r.estado === 'EN_PROCESO' && !r.sinRespuesta)

// Espera su plantilla: «Generar H5P» no lo incluye y en la lista dice «Sin plantilla».
export const espera = (r) => !!(r && r.sinPlantilla) && !enCamino(r)
// Se generó y su actividad quedó por fuera porque nadie le ha elegido plantilla.
export const sinSuActividad = (r) => !!r && !!r.conContenido && !!r.sinPlantillaActividad

// El botón para elegirle plantilla, o null: { texto, deActividad }. De lo ya generado solo sale el de la actividad que le falta: lo demás se cambia en el editor.
export function botonElegir(r) {
  if (!pasaSinPlantillas(r) || !enEditor(r) || enCamino(r)) return null
  if (r.conContenido) return r.conActividad && !r.tieneActividad && !r.actividadVideo ? { texto: r.actividadElegida ? 'Cambiar actividad' : 'Elegir actividad', deActividad: true } : null
  if (!['PENDIENTE', 'ERROR'].includes(r.estado) && !r.sinRespuesta) return null
  return { texto: r.plantillaElegida ? 'Cambiar plantilla' : 'Elegir plantilla', deActividad: !!r.actividadVideo }
}

// Nunca se ha generado: se abre «Elegir plantilla» y no «Cambiar variante», que avisa de lo que se pierde.
export const seEstrena = (r, deActividad = false) => pasaSinPlantillas(r) && (deActividad ? !r.tieneActividad : r.estado === 'PENDIENTE')

// Qué decirle a la persona después de elegir, según lo que respondió el servidor (x): { tipo: 'ok' | 'warn', texto }.
export function avisoElegida(r, deActividad, x) {
  const g = (x && x.regeneracion) || null
  const cual = (deActividad ? 'la actividad de ' : '') + r.codigo, Cual = cual[0].toUpperCase() + cual.slice(1)
  if (g && !g.lanzada) return { tipo: 'warn', texto: 'La plantilla quedó elegida, pero no se pudo empezar a generar ' + cual + ': ' + String(mensajeDelCurso(g.error) || 'no hubo respuesta').replace(/\.$/, '') + '. Vuelva a intentarlo con «' + (deActividad && !r.actividadVideo ? 'Cambiar actividad' : 'Cambiar plantilla') + '».' }
  if (g) return { tipo: 'ok', texto: g.encolado ? Cual + ' quedó en cola: se genera apenas termine lo que está en marcha.' : 'Generando ' + cual + '… aparecerá como «Por revisar» cuando termine.' }
  return { tipo: 'ok', texto: x && x.resultado === 'igual' ? Cual + ' ya tenía esa plantilla.' : 'Plantilla elegida para ' + cual + ': se usará al generarse el recurso.' }
}

const limpio = (v) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim()

// El tipo de actividad que pide el guion («Emparejamiento»), para ayudar a elegirla: la matriz no lo trae. '' si el guion no lo dice.
export function actividadDelGuion(curso, codigo) {
  const cod = String(codigo || '').replace(/-A(\d+)$/, '-R$1')
  const deUnidad = ((curso && curso.guionesUnidad) || {})[(/^U(\d+)-/.exec(cod) || [])[1]] || {}
  for (const a of Array.isArray(deUnidad.archivos) ? deUnidad.archivos : []) {
    const lista = ((a && a.guion) || {}).recursos
    const r = Array.isArray(lista) && lista.find((x) => x && limpio(x.id) === cod)
    if (!r) continue
    const tipo = typeof r.actividad === 'string' ? (/^\s*Tipo de (?:la )?actividad\s*:\s*(.+)$/im.exec(r.actividad) || [])[1] : (r.actividad || {}).tipo
    return limpio(tipo).replace(/\.$/, '').slice(0, 120)
  }
  return ''
}
