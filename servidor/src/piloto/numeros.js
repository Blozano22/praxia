// «Curso piloto»: número y palabra con que un curso nombra sus partes. La mayoría van por unidades («Guiones U1», «UNIDAD 1»); los diplomados van por módulos
// y suelen numerarlos en romanos («Guiones Módulo IV», «Guion_M4_T1», «MÓDULO 4»). Por dentro es lo mismo: el módulo 4 es la unidad 4 y sus códigos son U4-T1-R1.
import { normCat } from './catalogo.js'

// «4», «04» o romano bien escrito («IV»; «IIII» o «MI» no son un número). null si no lo es.
const ROMANOS = [['x', 10], ['ix', 9], ['v', 5], ['iv', 4], ['i', 1]]
const aRomano = (n) => ROMANOS.reduce((t, [r, v]) => { while (n >= v) { t += r; n -= v } return t }, '')
export function aNumero(texto) {
  const t = String(texto ?? '').trim().toLowerCase()
  if (/^\d{1,3}$/.test(t)) return Number(t)
  if (!/^[ivx]{1,7}$/.test(t)) return null
  let resto = t
  let n = 0
  for (const [r, v] of ROMANOS) while (resto.startsWith(r)) { n += v; resto = resto.slice(r.length) }
  return n > 0 && !resto && aRomano(n) === t ? n : null
}

// Carpeta de una unidad o de un módulo: «Guiones U1 - …», «Guiones Unidad 1», «Guiones Módulo IV», «Guiones del módulo 4», «Guiones M4» → { numero, palabra }.
// Con la letra sola el número va en cifras («Guiones mi curso» no es el módulo I).
const RE_CARPETA = /^guiones (?:de la |del |de )?(?:(u|m) ?(\d{1,3})|(unidad|modulo) (?:n(?:ro|o|umero)? )?(\d{1,3}|[ivx]{1,7}))\b/
export function carpetaDeGuiones(nombre) {
  const m = RE_CARPETA.exec(normCat(nombre))
  const numero = m ? aNumero(m[2] || m[4]) : null
  return numero ? { numero, palabra: (m[1] || m[3])[0] === 'm' ? 'modulo' : 'unidad' } : null
}

// Título del documento: «ESTRUCTURA METODOLÓGICA – UNIDAD 1» o «… – MÓDULO 1» (también «MÓDULO IV»).
const RE_TITULO = /\b(UNIDAD|M[OÓ]DULO)\s+(?:N(?:RO|[°º])?\.?\s*)?(\d{1,3}|[IVX]{1,7})(?![A-Za-zÁÉÍÓÚÑáéíóúñ0-9])/i
export function numeroDeTitulo(texto) {
  const m = RE_TITULO.exec(String(texto ?? ''))
  const numero = m ? aNumero(m[2]) : null
  return numero ? { numero, palabra: /^u/i.test(m[1]) ? 'unidad' : 'modulo' } : null
}
