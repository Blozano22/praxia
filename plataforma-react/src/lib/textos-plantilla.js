// Textos propios de la plantilla cambiados en UN recurso. Viajan dentro del contenido, en `textos_plantilla` ({ clave: texto nuevo }), y así llegan solos a
// todo lo publicado; las plantillas no se tocan. Cómo se aplican en la página: textos-plantilla-pagina.js. Para el editor cada uno es un campo más, con una
// ruta propia: «textos_plantilla:» + la clave (el texto original, con «#» donde la plantilla pone un número).
export const CLAVE = 'textos_plantilla'
export const PREFIJO = CLAVE + ':'
export const MAX_TEXTO = 600
export const esDePlantilla = (ruta) => String(ruta).startsWith(PREFIJO)
const propio = (o, k) => Object.prototype.hasOwnProperty.call(o, k)

export function sinTextos(contenido) {
  if (!contenido || typeof contenido !== 'object' || !propio(contenido, CLAVE)) return contenido
  const { [CLAVE]: _t, ...resto } = contenido
  return resto
}
export function leerTexto(contenido, ruta) {
  const k = ruta.slice(PREFIJO.length), t = contenido && contenido[CLAVE]
  return t && propio(t, k) ? t[k] : k
}
// Volver a escribir el original quita el cambio: el contenido queda como si nunca se hubiera tocado.
export function ponerTexto(contenido, ruta, valor) {
  const k = ruta.slice(PREFIJO.length), v = String(valor).replace(/\s+/g, ' ').trim().slice(0, MAX_TEXTO)
  if (!contenido || !k) return false
  const t = { ...contenido[CLAVE] }
  if (v === k) delete t[k]; else t[k] = v
  if (Object.keys(t).length) contenido[CLAVE] = t; else delete contenido[CLAVE]
  return true
}

// ---------- qué textos son de la plantilla ----------
const ENTIDADES = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú', ntilde: 'ñ', Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú', Ntilde: 'Ñ', iquest: '¿', iexcl: '¡', laquo: '«', raquo: '»', middot: '·', hellip: '…', ndash: '–', mdash: '—' }
const decodificar = (s) => s.replace(/\\u\{?([0-9a-f]{4,5})\}?/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/\\n/g, ' ').replace(/\\(['"`/])/g, '$1')
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16) || 32)).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d) || 32)).replace(/&([a-z]+);/gi, (m, n) => ENTIDADES[n] ?? m)

// Las cadenas de texto de un script, sin las de comentarios ni las de errores (que nadie ve en la página).
export function cadenas(js) {
  const out = []
  let i = 0
  while (i < js.length) {
    const c = js[i]
    if (c === '/' && js[i + 1] === '/') { const f = js.indexOf('\n', i); i = f < 0 ? js.length : f; continue }
    if (c === '/' && js[i + 1] === '*') { const f = js.indexOf('*/', i + 2); i = f < 0 ? js.length : f + 2; continue }
    if (c === '/') { // ¿expresión regular? Solo donde no puede haber una división
      const antes = /[=(,:;!&|?{}[\n]\s*$|return\s*$/.test(js.slice(Math.max(0, i - 12), i))
      const m = antes && /^\/(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\\n[])+\/[a-z]*/.exec(js.slice(i, i + 2000))
      i += m ? m[0].length : 1; continue
    }
    if (c === "'" || c === '"' || c === '`') {
      let j = i + 1
      while (j < js.length && js[j] !== c && !(c !== '`' && js[j] === '\n')) j += js[j] === '\\' ? 2 : 1
      if (!/(?:Error|console\.\w+)\s*\(\s*$/.test(js.slice(Math.max(0, i - 24), i))) out.push(js.slice(i + 1, j))
      i = j + 1; continue
    }
    i++
  }
  return out
}

const TECLAS = /^(?:Enter|Escape|Space|Spacebar|Home|End|Delete|Backspace|Array|Object|String|Number|Boolean|Function|Date|Math|Montserrat|Arial|Helvetica|Georgia|Verdana|Microsoft|Google|Element|Document|Window|None|Auto)$/
const PARECE = /^[¡¿«"(]?\p{Lu}[\p{L}\d ,.;:¡!¿?()«»"'…–—%·/-]*$/u
export const pareceTexto = (t) => t.length >= 4 && t.length <= 200 && PARECE.test(t) && /\p{Ll}{2}/u.test(t) && !/\p{Ll}\p{Lu}/u.test(t) && !TECLAS.test(t) && !/^[A-Z][a-z]+(?:-[A-Z])/.test(t)

// esqueleto: el HTML de la plantilla. Devuelve { fuente, sueltos }: fuente = todo su texto en una línea (para saber si algo que se ve en la página lo escribió la
// plantilla); sueltos = los que aparecen al usar el recurso (mensajes, avisos), sacados de su código.
export function textosDePlantilla(esqueleto) {
  const h = String(esqueleto || '').replace(/\/\*CONTENIDO\*\/[\s\S]*?\/\*FIN-CONTENIDO\*\//g, '').replace(/<!--[\s\S]*?-->/g, ' ').replace(/<style[\s\S]*?<\/style\s*>/gi, ' ').replace(/data:[a-z0-9/+.-]+;base64,[A-Za-z0-9+/=]+/gi, ' ')
  const sueltos = new Set()
  for (const m of h.matchAll(/<script([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
    if (/type\s*=\s*["']?application\/(?:ld\+)?json/i.test(m[1])) continue
    for (const cruda of cadenas(m[2])) {
      if (cruda.length > 4000) continue
      for (const x of cruda.replace(/\$\{[^}]*\}/g, '\u0000').split(/<[^>]*>|[<>]/)) {
        const t = decodificar(x)
        // Con un espacio en la orilla (o un dato en medio) es un pedazo de una frase que arma la plantilla: no sale tal cual en la página.
        if (t === t.trim() && !t.includes('\u0000') && pareceTexto(t) && !t.includes('#')) sueltos.add(t.replace(/\s+/g, ' ').replace(/\d+(?:[.,]\d+)*/g, '#'))
      }
    }
  }
  return { fuente: decodificar(h).replace(/\s+/g, ' '), sueltos: [...sueltos] }
}
