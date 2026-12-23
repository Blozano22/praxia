// Diferencias entre dos versiones de un curso: al guardar se envía solo lo que cambió y, si otra pestaña cambió otra cosa, se unen solas.
// Puro (sin React). Un cambio es { ruta, valor } o { ruta, quitar: true }; las claves raíz que empiezan por «_» son de la pantalla y no viajan.
const esObjeto = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)

export function igual(a, b) {
  if (a === b) return true
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((x, i) => igual(x, b[i]))
  if (!esObjeto(a) || !esObjeto(b)) return false
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].every((k) => igual(a[k], b[k]))
}

export const sinPrivadas = (o) => Object.fromEntries(Object.entries(o).filter(([k]) => !k.startsWith('_')))

export function diferencias(base, nuevo) {
  const salida = []
  const comparar = (a, b, ruta) => {
    if (a === b) return
    if (Array.isArray(a) && Array.isArray(b) && a.length === b.length) { a.forEach((x, i) => comparar(x, b[i], [...ruta, i])); return }
    if (esObjeto(a) && esObjeto(b)) {
      for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
        if (!ruta.length && k.startsWith('_')) continue
        if (b[k] === undefined) { if (a[k] !== undefined) salida.push({ ruta: [...ruta, k], quitar: true }) }
        else if (a[k] === undefined) salida.push({ ruta: [...ruta, k], valor: b[k] })
        else comparar(a[k], b[k], [...ruta, k])
      }
      return
    }
    salida.push({ ruta, valor: b === undefined ? null : b }) // en un arreglo, «undefined» viaja como null
  }
  comparar(base, nuevo, [])
  return salida
}

// Para comparar, un curso sin «guionesUnidad» o «temas» vale como con ellas vacías: dos unidades distintas no chocan por la clave entera.
// Solo para comparar: lo que se envía sigue partiendo de lo que de verdad tiene el servidor (no admite rutas cuyo padre no existe).
const conVacios = (o) => ({ ...o, guionesUnidad: o.guionesUnidad || {}, temas: o.temas || {} })
export const tocado = (base, nuevo) => diferencias(conVacios(base), conVacios(nuevo))

// Copia nueva con los cambios puestos (solo se copian las ramas que cambian; «base» no se toca).
export function aplicar(base, cambios) {
  const poner = (actual, { ruta, valor, quitar }, i) => {
    if (i === ruta.length) return valor
    const k = ruta[i]
    const copia = Array.isArray(actual) ? actual.slice() : esObjeto(actual) ? { ...actual } : typeof k === 'number' ? [] : {}
    if (quitar && i === ruta.length - 1) { if (Array.isArray(copia)) copia.splice(Number(k), 1); else delete copia[k] }
    else copia[k] = poner(copia[k], { ruta, valor, quitar }, i + 1)
    return copia
  }
  return cambios.reduce((r, c) => poner(r, c, 0), Array.isArray(base) ? base.slice() : { ...base })
}

// Claves que dicen QUÉ es un elemento de una lista (un documento, un guion): si cambiaron, lo que el otro aprobó o marcó era otra cosa.
const IDENTIDAD = ['url', 'enlace', 'nombre', 'id', 'guion']

const mismaRuta = (a, b) => a.length === b.length && a.every((k, i) => String(k) === String(b[i]))
const dentroDe = (ruta, rama) => ruta.length >= rama.length && mismaRuta(ruta.slice(0, rama.length), rama)
const mismoCambio = (x, y) => mismaRuta(x.ruta, y.ruta) && !!x.quitar === !!y.quitar && (x.quitar || igual(x.valor, y.valor))
const mismos = (a, b) => a.length === b.length && a.every((x) => b.some((y) => mismoCambio(x, y)))

// Elementos de lista que «uno» volvió otra cosa y que «otro» también tocó (sin que ambos hayan hecho exactamente lo mismo en ellos).
function reemplazados(uno, otro) {
  const salida = []
  for (const { ruta } of uno) {
    ruta.forEach((k, i) => {
      if (typeof k !== 'number' || !IDENTIDAD.includes(ruta[i + 1])) return
      const elemento = ruta.slice(0, i + 1)
      const suyos = otro.filter((c) => dentroDe(c.ruta, elemento))
      if (suyos.length && !mismos(uno.filter((c) => dentroDe(c.ruta, elemento)), suyos)) salida.push(elemento)
    })
  }
  return salida
}

// ¿Tocan lo mismo? Una ruta igual o contenida en la otra (salvo que ambas dejen exactamente lo mismo), o el mismo elemento de una lista
// cuando uno de los dos lo cambió por otro.
export function chocan(a, b) {
  const rutas = a.some((x) => b.some((y) => (dentroDe(x.ruta, y.ruta) || dentroDe(y.ruta, x.ruta)) && !mismoCambio(x, y)))
  return rutas || reemplazados(a, b).length > 0 || reemplazados(b, a).length > 0
}

// «Guardar lo mío de todos modos»: solo mis cambios sobre lo que hay ahora. Donde el elemento es otro (o la lista cambió de largo) va
// el mío entero, para que una aprobación mía no caiga sobre algo que no vi.
export function loMio(confirmado, mio, actual) {
  const mios = tocado(confirmado, mio)
  const suyos = tocado(confirmado, actual)
  const enteros = [...reemplazados(suyos, mios), ...reemplazados(mios, suyos),
    ...suyos.filter((c) => mios.some((m) => m.ruta.length > c.ruta.length && dentroDe(m.ruta, c.ruta))).map((c) => c.ruta)]
  const de = (o, ruta) => ruta.reduce((v, k) => (v == null ? v : v[k]), o)
  let cambios = mios
  for (const ruta of enteros.sort((x, y) => x.length - y.length)) {
    if (cambios.some((c) => dentroDe(ruta, c.ruta))) continue // ya va entero
    const valor = de(mio, ruta)
    cambios = cambios.filter((c) => !dentroDe(c.ruta, ruta))
    cambios.push(valor === undefined ? { ruta, quitar: true } : { ruta, valor })
  }
  return aplicar(actual, cambios)
}
