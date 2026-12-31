// Lee el HTML que exporta Google Docs de un guion: cada párrafo con sus direcciones (escritas o enlazadas) y si está en la bibliografía.
// Funciones puras.
import * as cheerio from 'cheerio'
import { TITULO_BIBLIOGRAFIA } from '../bibliografia/entrada.js'
import { clave, desenvolver, localizar } from './normalizar.js'

const BLOQUES = 'p,li,h1,h2,h3,h4,h5,h6'
const REFERENCIA_APA = /\((?:(?:19|20)\d{2}[a-z]?|s\.\s?f\.)(?:,[^)]{1,30})?\)\./
const ROTULO_BIB = /^\s*(referencias|bibliograf[ií]a|fuentes de consulta|webgraf[ií]a)\b.{0,40}$/i
const FIN_SECCION = /^\s*(unidad\s*\d|tema\s*\d|c[oó]digo del recurso|recurso\s*\d|actividad\b|evaluaci[oó]n\b|conclusi[oó]n|s[ií]ntesis)/i

// Texto de un bloque y, por cada carácter, el destino de su hipervínculo.
function contenido($, el) {
  let texto = ''
  const enlaces = []
  const poner = (t, href) => { for (let i = 0; i < t.length; i++) enlaces.push(href); texto += t }
  const recorrer = (nodo, href) => {
    for (const h of nodo.children || []) {
      if (h.type === 'text') { poner(h.data.replace(/[\r\n\t]/g, ' '), href); continue }
      if (h.type !== 'tag') continue
      if (h.name === 'br') { poner('\n', ''); continue }
      if (h.name === 'img') { if (href) poner('\ufffc', href); continue }
      if (h.name === 'sup' && $(h).find('a[id^="cmnt_ref"]').length) continue // marca de un comentario
      const destino = h.name === 'a' ? desenvolver($(h).attr('href')) : ''
      recorrer(h, /^https?:\/\//i.test(destino) ? destino : href)
    }
  }
  recorrer(el, '')
  return { texto, enlaces }
}

// → [{ texto, enlaces, bibliografia, hallazgos }] en el orden del documento.
export function leerGuion(html) {
  const $ = cheerio.load(String(html ?? ''))
  $('a[id^="cmnt"]').filter((_, a) => /^cmnt\d+$/.test($(a).attr('id'))).closest('div').remove() // los comentarios no son parte del guion
  const bloques = []
  let enSeccion = false
  $('body').find(BLOQUES).each((_, el) => {
    if ($(el).find(BLOQUES).length) return // un <li> con párrafos: cuentan los párrafos
    const { texto, enlaces } = contenido($, el)
    const limpio = texto.replace(/\s+/g, ' ').trim()
    if (!limpio) return
    const fila = $(el).closest('tr')
    const rotulo = fila.length ? fila.children('td,th').first().text().replace(/\s+/g, ' ').trim() : ''
    if (limpio.length < 100 && TITULO_BIBLIOGRAFIA.test(limpio)) enSeccion = true
    else if ((limpio.length < 100 && /^h[1-6]$/.test(el.name)) || FIN_SECCION.test(limpio) || FIN_SECCION.test(rotulo)) enSeccion = false
    const bibliografia = enSeccion || ROTULO_BIB.test(rotulo) || REFERENCIA_APA.test(limpio)
    bloques.push({ texto, enlaces, bibliografia, hallazgos: localizar(texto, enlaces) })
  })
  return bloques
}

// Todas las apariciones (sin los anexos), con el párrafo como referencia.
export function apariciones(bloques) {
  return bloques.flatMap((b) => b.hallazgos.filter((h) => !h.anexo).map((h) => ({
    clave: h.clave, url: h.url, enTexto: h.enTexto, enlazado: h.enlazado, bibliografia: b.bibliografia, referencia: b.texto.replace(/[\s\ufffc]+/g, ' ').trim().slice(0, 900)
  })))
}

export const contar = (bloques, k) => apariciones(bloques).filter((a) => a.clave === k).length

// Comprobación de «solo cambiaron esas direcciones»: el documento de antes, con las direcciones sustituidas, debe ser igual al de después
// (mismo texto párrafo a párrafo y los mismos destinos de hipervínculo).
export function huella(bloques, mapa = new Map()) {
  return JSON.stringify(bloques.map((b) => {
    let texto = b.texto
    for (const h of [...b.hallazgos].reverse()) {
      if (!h.enTexto) continue
      const nueva = mapa.get(h.clave)
      texto = texto.slice(0, h.ini) + (nueva ? clave(nueva) : h.clave) + texto.slice(h.fin)
    }
    const destinos = b.enlaces.filter(Boolean).map((e) => { const k = clave(e); return mapa.has(k) ? clave(mapa.get(k)) : k })
    return [texto.replace(/\s+/g, ' ').trim(), [...new Set(destinos)].sort()]
  }))
}
