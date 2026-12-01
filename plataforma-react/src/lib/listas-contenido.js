// Listas (arrays) editables del contenido JSON de un recurso H5P y sus operaciones: agregar, quitar y mover elementos. Funciones puras: trabajan sobre el
// objeto que se les da (el llamador pasa una copia) y devuelven { ok, error? }.
//
// Qué es una lista editable: un arreglo no vacío cuyos elementos son (a) textos con contenido editable o (b) objetos que tienen algún texto editable
// (a cualquier profundidad). Las listas de íconos, colores, ids o enlaces no cuentan: «editable» lo decide el mismo criterio que usa el editor por clic
// (PraxiaEditor.esEditable, que se pasa como parámetro).
//
// Límites min/max: el esquema de la plantilla (plantilla_subidas.esquema) solo guarda rutas y tipos, no cantidades, y ni la ficha ni las plantillas declaran
// «elementos [min, max]». Por eso NO se inventan: salen de lo que el propio contenido declare en `meta.limites` ({ "bloques": [4, 6] }, clave = ruta
// genérica con «[]»; max puede ser null) o del parámetro `limites` con el mismo formato (para cuando el servicio de plantillas los entregue). Sin dato:
// min = 1 (la estructura guardada exige que la lista no quede vacía) y sin máximo. Quien llama debe además comprobar que la plantilla siga pintando.
//
// Agregar clona la forma del elemento indicado (por defecto el último): los textos editables se reemplazan por TEXTO_NUEVO (un texto vacío no sería
// editable en el panel ni en el mapa de marcas), lo demás (íconos, tipo, números) se conserva y los campos «id» reciben un valor nuevo único entre los hermanos.

export const TEXTO_NUEVO = 'Texto nuevo'

// Campos de imagen (misma regla que RegenerarPartes.imagenesDelContenido). Un elemento nuevo no hereda la imagen del que se clonó: la URL https o el marcador
// np_N de estos campos se vacían (''), que es el estado «imagen sin generar» (la plantilla muestra su figura vacía y «Generar imágenes que faltan» la completa).
// El campo de descripción (p. ej. `imagen` con texto) es un texto editable normal y queda en TEXTO_NUEVO.
const RE_CLAVE_IMG = /(^|_)(url|src|imagen|image)$|(Url|Src)$/
const esImagenFuente = (clave, v) => RE_CLAVE_IMG.test(clave || '') && (/^https?:\/\//i.test(v) || /^np_\d+$/.test(v))

const partes = (ruta) => ruta.replace(/\[(\d+)\]/g, '.$1').split('.').filter(Boolean)
export function leerRuta(obj, ruta) { return partes(ruta).reduce((a, k) => (a == null ? a : a[k]), obj) }
const generica = (ruta) => ruta.replace(/\[\d+\]/g, '[]')
export const etiquetaLista = (ruta) => ruta.replace(/\[(\d+)\]/g, (_, n) => ' ' + (Number(n) + 1)).replace(/\./g, ' · ').replace(/_/g, ' ')
const esObjeto = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)

function tieneTexto(v, ruta, esEditable) {
  if (typeof v === 'string') return esEditable(ruta, v)
  if (Array.isArray(v)) return v.some((x, i) => tieneTexto(x, ruta + '[' + i + ']', esEditable))
  if (esObjeto(v)) return Object.keys(v).some((k) => tieneTexto(v[k], ruta ? ruta + '.' + k : k, esEditable))
  return false
}

export function limitesDe(contenido, ruta, extra) {
  const g = generica(ruta)
  const d = (contenido && contenido.meta && contenido.meta.limites && contenido.meta.limites[g]) || (extra && extra[g])
  let min = 1, max = null
  if (Array.isArray(d)) {
    if (Number.isInteger(d[0]) && d[0] >= 1) min = d[0]
    if (Number.isInteger(d[1]) && d[1] >= min) max = d[1]
  }
  return { min, max, declarado: Array.isArray(d) }
}

// Todas las listas editables: [{ ruta, etiqueta, n, min, max, plantillaElemento, tipo: 'texto' | 'objeto' }]
export function listasDe(contenido, { esEditable, limites } = {}) {
  const out = []
  if (typeof esEditable !== 'function') return out
  const ir = (v, ruta) => {
    if (Array.isArray(v)) {
      if (ruta && v.length && (v.every((x) => typeof x === 'string') || v.every(esObjeto)) && v.some((x, i) => tieneTexto(x, ruta + '[' + i + ']', esEditable))) {
        const l = limitesDe(contenido, ruta, limites)
        out.push({ ruta, etiqueta: etiquetaLista(ruta), n: v.length, min: l.min, max: l.max, tipo: typeof v[0] === 'string' ? 'texto' : 'objeto', plantillaElemento: clonarVacio(v[v.length - 1], ruta + '[' + (v.length - 1) + ']', esEditable, v, v.length - 1) })
      }
      v.forEach((x, i) => ir(x, ruta + '[' + i + ']'))
    } else if (esObjeto(v)) Object.keys(v).forEach((k) => ir(v[k], ruta ? ruta + '.' + k : k))
  }
  ir(contenido, '')
  return out
}

// id único entre los hermanos de la lista (el campo «id» del elemento que se clona)
function idNuevo(valor, hermanos, clave) {
  const usados = new Set(hermanos.filter(esObjeto).map((h) => h[clave]))
  if (typeof valor === 'number') { let n = Math.max(0, ...[...usados].filter((x) => typeof x === 'number')) + 1; while (usados.has(n)) n++; return n }
  const base = String(valor).replace(/\d+$/, '')
  const num = Math.max(0, ...[...usados].map((x) => { const m = /(\d+)$/.exec(String(x)); return m ? Number(m[1]) : 0 })) + 1
  let n = num, cand = base + n
  while (usados.has(cand)) cand = base + (++n)
  return cand
}
function clonarVacio(v, ruta, esEditable, hermanos, indice) {
  if (typeof v === 'string') return esImagenFuente(ruta.split('.').pop().replace(/\[\d+\]/g, ''), v) ? '' : esEditable(ruta, v) ? TEXTO_NUEVO : v
  if (Array.isArray(v)) return v.map((x, i) => clonarVacio(x, ruta + '[' + i + ']', esEditable, v, i))
  if (esObjeto(v)) {
    const o = {}
    Object.keys(v).forEach((k) => {
      if (k === 'id' && (typeof v[k] === 'string' || typeof v[k] === 'number') && Array.isArray(hermanos) && ruta.endsWith(']')) o[k] = idNuevo(v[k], hermanos, 'id')
      else o[k] = clonarVacio(v[k], ruta ? ruta + '.' + k : k, esEditable, null, 0)
    })
    return o
  }
  return v
}

// Completa `destino` con los campos de `origen` que le faltan (vacíos según clonarVacio), a cualquier profundidad. Así el esquema del servidor
// (arrays colapsados a ruta[]) no pierde rutas que solo tenía algún elemento de la lista.
function completarFaltantes(destino, origen, ruta, esEditable) {
  if (esObjeto(destino) && esObjeto(origen)) {
    Object.keys(origen).forEach((k) => {
      const r = ruta ? ruta + '.' + k : k
      if (!(k in destino)) destino[k] = clonarVacio(JSON.parse(JSON.stringify(origen[k])), r, esEditable, null, 0)
      else completarFaltantes(destino[k], origen[k], r, esEditable)
    })
  } else if (Array.isArray(destino) && Array.isArray(origen)) {
    if (!destino.length && origen.length) origen.forEach((x, i) => destino.push(clonarVacio(JSON.parse(JSON.stringify(x)), ruta + '[' + i + ']', esEditable, null, 0)))
    else if (destino.length) origen.forEach((x, i) => completarFaltantes(destino[0], x, ruta + '[0]', esEditable))
  }
}

function lista(contenido, ruta, o) {
  const l = leerRuta(contenido, ruta)
  if (!Array.isArray(l) || !l.length) return { error: 'No se encontró esa lista.' }
  if (!listasDe(contenido, o).some((x) => x.ruta === ruta)) return { error: 'Esa lista no se puede editar.' }
  return { l, lim: limitesDe(contenido, ruta, o && o.limites) }
}

// Agrega un elemento después de `indice` (por defecto al final). Devuelve { ok, indice } con la posición del nuevo.
export function agregarElemento(contenido, ruta, indice, o) {
  const x = lista(contenido, ruta, o); if (x.error) return { ok: false, error: x.error }
  const { l, lim } = x
  if (lim.max != null && l.length >= lim.max) return { ok: false, error: 'Esta lista admite como máximo ' + lim.max + ' elementos.' }
  const despues = Number.isInteger(indice) && indice >= 0 && indice < l.length ? indice : l.length - 1
  const base = l.length - 1 // se clona el último (su forma es la más reciente)
  const nuevo = clonarVacio(JSON.parse(JSON.stringify(l[base])), ruta + '[' + base + ']', o.esEditable, l, base)
  l.forEach((otro, i) => { if (i !== base) completarFaltantes(nuevo, otro, ruta + '[' + base + ']', o.esEditable) }) // unión de campos de todos los elementos
  l.splice(despues + 1, 0, nuevo)
  return { ok: true, indice: despues + 1 }
}
export function quitarElemento(contenido, ruta, indice, o) {
  const x = lista(contenido, ruta, o); if (x.error) return { ok: false, error: x.error }
  const { l, lim } = x
  if (!Number.isInteger(indice) || indice < 0 || indice >= l.length) return { ok: false, error: 'Ese elemento no existe.' }
  if (l.length <= lim.min) return { ok: false, error: 'Esta lista necesita al menos ' + lim.min + (lim.min === 1 ? ' elemento.' : ' elementos.') }
  // Las rutas que solo tenía el elemento quitado pasan (vacías) a otro, para que el esquema de la plantilla no pierda campos.
  const vecino = indice > 0 ? l[indice - 1] : l[indice + 1]
  completarFaltantes(vecino, l[indice], ruta + '[' + (indice > 0 ? indice - 1 : 1) + ']', o.esEditable)
  l.splice(indice, 1)
  return { ok: true }
}
export function moverElemento(contenido, ruta, indice, delta, o) {
  const x = lista(contenido, ruta, o); if (x.error) return { ok: false, error: x.error }
  const { l } = x
  const j = indice + delta
  if (!Number.isInteger(indice) || !Number.isInteger(delta) || indice < 0 || indice >= l.length || j < 0 || j >= l.length) return { ok: false, error: 'No se puede mover más en esa dirección.' }
  const [e] = l.splice(indice, 1)
  l.splice(j, 0, e)
  return { ok: true, indice: j }
}
