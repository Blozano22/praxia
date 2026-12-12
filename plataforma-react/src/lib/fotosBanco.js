// Banco de fotos del curso (S3): sus imágenes no se regeneran ni se borran.
const CARPETA = 'https://diepo.sfo3.digitaloceanspaces.com/Banco%20Imagenes%20DIEPO/'
const CARPETA_DECOD = 'https://diepo.sfo3.digitaloceanspaces.com/Banco Imagenes DIEPO/'

export function esFotoBanco(url) {
  if (typeof url !== 'string') return false
  const u = url.trim().toLowerCase()
  if (!u) return false
  return u.startsWith(CARPETA.toLowerCase()) || u.startsWith(CARPETA_DECOD.toLowerCase())
}

// El catálogo se pide una sola vez por sesión del navegador (si falla, el siguiente intento vuelve a pedirlo).
let promesa = null
export function cargarCatalogoBanco(api) {
  if (!promesa) promesa = api('GET', '/banco-fotos/catalogo').catch((e) => { promesa = null; throw e })
  return promesa
}

const sinAcentos = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
export const textoBusquedaFoto = (f) => sinAcentos([f.descripcion, (f.etiquetas || []).join(' '), f.id].join(' '))
export const normalizarBusqueda = sinAcentos
