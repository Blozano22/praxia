// Banco de fotos del curso (S3): sus imágenes no se regeneran ni se borran.
// La carpeta limpia y la de antes, con espacios (los recursos ya hechos pueden seguir usándola).
const CARPETAS = ['Banco-Imagenes-DIEPO', 'Banco%20Imagenes%20DIEPO', 'Banco Imagenes DIEPO'].map((c) => ('https://diepo.sfo3.digitaloceanspaces.com/' + c + '/').toLowerCase())

export function esFotoBanco(url) {
  if (typeof url !== 'string') return false
  const u = url.trim().toLowerCase()
  if (!u) return false
  return CARPETAS.some((c) => u.startsWith(c))
}

// El catálogo se pide una sola vez por sesión del navegador (si falla, el siguiente intento vuelve a pedirlo).
let promesa = null
export function cargarCatalogoBanco(api) {
  if (!promesa) promesa = api('GET', '/banco-fotos/catalogo').catch((e) => { promesa = null; throw e })
  return promesa
}
// Tras añadir, corregir o quitar fotos en la galería: el selector del editor vuelve a pedirlas.
export function olvidarCatalogoBanco() { promesa = null }

const sinAcentos = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
export const textoBusquedaFoto = (f) => sinAcentos([f.descripcion, (f.etiquetas || []).join(' '), f.id].join(' '))
export const normalizarBusqueda = sinAcentos
