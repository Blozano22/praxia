// Textos propios de la plantilla que una persona cambió en un recurso: `contenido.textos_plantilla` = { texto original: texto nuevo } (ver
// plataforma-react/src/lib/textos-plantilla.js). No es un campo de la plantilla: va aparte al comparar la estructura, no se le manda al que redacta y,
// al regenerar con la misma plantilla, se conserva.
export const CLAVE = 'textos_plantilla'
const esObjeto = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v)

export function separarTextos(contenido) {
  if (!esObjeto(contenido) || !Object.hasOwn(contenido, CLAVE)) return { resto: contenido, textos: undefined }
  const { [CLAVE]: textos, ...resto } = contenido
  return { resto, textos }
}
// Lo que se puede guardar: pocos y cortos. undefined = no hay ninguno.
export const textosValidos = (t) => t === undefined || (esObjeto(t) && Object.keys(t).length > 0 && Object.keys(t).length <= 200
  && Object.entries(t).every(([k, v]) => k.length > 0 && k.length <= 300 && typeof v === 'string' && v.length <= 600 && !/[\r\n]/.test(k + v)))

// El contenido nuevo de una parte con los textos que ya tenía. Con otra plantilla no aplican: cada una trae los suyos.
export function conservarTextos(nuevo, plantilla, antes, plantillaAntes) {
  if (!esObjeto(nuevo)) return nuevo
  const { resto } = separarTextos(nuevo), { textos } = separarTextos(antes)
  return textos !== undefined && textosValidos(textos) && (!plantilla || plantilla === plantillaAntes) ? { ...resto, [CLAVE]: textos } : resto
}
