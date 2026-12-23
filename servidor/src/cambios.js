// Guardado por cambios del curso (PATCH /proyectos/:id): la página manda solo lo que tocó, como { ruta, valor } o { ruta, quitar: true }.
// La pantalla arma esas rutas en plataforma-react/src/lib/cambios.js; las dos puntas deben entender lo mismo (test/cambios.test.js).
export const MAX_CAMBIOS = 2000
// Con estas claves se podría tocar el prototipo de los objetos en vez de los datos.
const PROHIBIDAS = new Set(['__proto__', 'constructor', 'prototype'])

export class ErrorCambios extends Error { constructor(msg) { super(msg); this.estado = 400 } }
const mal = () => { throw new ErrorCambios('No se pudo aplicar el cambio: vuelva a abrir el curso e inténtelo de nuevo.') }

// La clave tal como se usa dentro de «nodo»: en un arreglo, un índice que ya exista; en un objeto, una clave propia (si debeExistir).
function clave(nodo, k, debeExistir) {
  if (Array.isArray(nodo)) {
    const i = typeof k === 'string' && /^(0|[1-9]\d*)$/.test(k) ? Number(k) : k
    if (!Number.isInteger(i) || i < 0 || i >= nodo.length) mal()
    return i
  }
  if (nodo === null || typeof nodo !== 'object' || (typeof k !== 'string' && typeof k !== 'number')) mal()
  const c = String(k)
  if (PROHIBIDAS.has(c) || (debeExistir && !Object.prototype.hasOwnProperty.call(nodo, c))) mal()
  return c
}

// Devuelve una copia de «datos» con los cambios aplicados en orden; lo que recibe no se toca. Todo o nada: el primer cambio imposible lanza ErrorCambios.
export function aplicar(datos, cambios) {
  if (!Array.isArray(cambios) || cambios.length > MAX_CAMBIOS) mal()
  const salida = structuredClone(datos)
  for (const cambio of cambios) {
    const ruta = cambio && cambio.ruta
    if (!Array.isArray(ruta) || !ruta.length || ruta.some((k) => PROHIBIDAS.has(String(k)))) mal()
    let nodo = salida
    for (const k of ruta.slice(0, -1)) nodo = nodo[clave(nodo, k, true)]
    const ultima = ruta[ruta.length - 1]
    if (cambio.quitar === true) {
      if (Array.isArray(nodo)) mal()
      delete nodo[clave(nodo, ultima, true)]
    } else {
      if (cambio.valor === undefined) mal()
      nodo[clave(nodo, ultima, false)] = structuredClone(cambio.valor)
    }
  }
  return salida
}
