// «Cambio de URLs»: qué es «la misma dirección» y dónde aparece en un párrafo. Funciones puras, sin imports ni el objeto URL:
// este archivo se copia TAL CUAL (sin «export») en el nodo «Calcular cambios» del flujo n8n/reemplazar-urls.json, así lo que Praxia
// muestra en la vista previa y lo que n8n cambia en el documento salen del mismo código. Una prueba verifica que no se separen.
// Solo coincidencias exactas: nunca por parecido ni por prefijo.

// Google, al exportar un documento, envuelve los enlaces en google.com/url?q=…
export function desenvolver(u) {
  const texto = String(u || '').trim()
  const m = /^https?:\/\/(?:www\.)?google\.com\/url\?([^#]*)/i.exec(texto)
  if (!m) return texto
  const q = /(?:^|&)(?:q|url)=([^&]*)/.exec(m[1])
  if (!q) return texto
  try { return decodeURIComponent(q[1]) } catch { return texto }
}

// Puntuación que queda pegada al final al escribir una referencia. Un paréntesis o corchete que sí abre dentro de la dirección se conserva.
export function recortar(u) {
  let s = String(u || '')
  const PARES = { ')': '(', ']': '[', '}': '{' }
  for (;;) {
    const c = s.slice(-1)
    if (c && '.,;:!?…\'’\u200b\u200c\u200d\ufeff'.indexOf(c) >= 0) s = s.slice(0, -1)
    else if (PARES[c] && s.split(c).length > s.split(PARES[c]).length) s = s.slice(0, -1)
    else return s
  }
}

// Forma canónica para comparar ('' si no es http/https): esquema y dominio en minúsculas, sin el puerto por defecto y la
// codificación %XX unificada. La ruta, las mayúsculas, la barra final, «www.» y el # se respetan.
export function clave(u) {
  const m = /^(https?):\/\/([^/?#]+)([\s\S]*)$/i.exec(recortar(desenvolver(u)))
  if (!m) return ''
  const esquema = m[1].toLowerCase()
  const dominio = m[2].toLowerCase().replace(esquema === 'http' ? /:80$/ : /:443$/, '')
  let resto = m[3]
    .replace(/%([0-9a-fA-F]{2})/g, (_, h) => { const c = String.fromCharCode(parseInt(h, 16)); return /[A-Za-z0-9._~-]/.test(c) ? c : '%' + h.toUpperCase() })
    .replace(/(?:[^\x21-\x7e]|["<>`{}|\\^])+/g, (s) => { try { return encodeURIComponent(s) } catch { return s } })
  if (resto.charAt(0) !== '/') resto = '/' + resto
  return esquema + '://' + dominio + resto
}

// Apariciones de direcciones en UN párrafo. texto: lo que se ve; enlaces[i]: destino del hipervínculo del carácter i ('' si no tiene).
// → [{ ini, fin, url, clave, enTexto, enlazado, anexo }]  (enTexto: la dirección está escrita; enlazado: hay un hipervínculo hacia ella;
//   anexo: resto del hipervínculo pegado a una dirección ya contada). La imagen enlazada va como el carácter \ufffc.
export function localizar(texto, enlaces) {
  const salida = []
  const usados = []
  const re = /https?:\/\/[^\s<>"«»“”\ufffc]+/gi
  let m
  while ((m = re.exec(texto))) {
    const url = recortar(m[0])
    const k = clave(url)
    if (!k) continue
    const ini = m.index
    const fin = ini + url.length
    const destinos = []
    for (let i = ini; i < fin; i++) { if (enlaces[i]) destinos.push(clave(enlaces[i])) }
    // Si el hipervínculo lleva a una dirección más larga que empieza igual, lo escrito está partido: no es esta dirección.
    if (destinos.some((d) => d !== k && d.indexOf(k) === 0)) continue
    for (let i = ini; i < fin; i++) usados[i] = k
    salida.push({ ini, fin, url, clave: k, enTexto: true, enlazado: destinos.indexOf(k) >= 0, anexo: false })
  }
  let i = 0
  while (i < texto.length) {
    const k = !usados[i] && texto[i] !== '\n' && enlaces[i] ? clave(enlaces[i]) : ''
    if (!k) { i++; continue }
    let j = i + 1
    while (j < texto.length && !usados[j] && texto[j] !== '\n' && enlaces[j] && clave(enlaces[j]) === k) j++
    const visto = texto.slice(i, j)
    // «www.sitio.co/x» escrito sin https:// y enlazado a esa misma dirección: también se cambia lo escrito.
    const sinEsquema = /^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(visto) && clave(k.split('://')[0] + '://' + visto) === k
    salida.push({ ini: i, fin: j, url: desenvolver(enlaces[i]), clave: k, enTexto: sinEsquema, enlazado: true, anexo: usados[i - 1] === k || usados[j] === k })
    i = j
  }
  return salida.sort((a, b) => a.ini - b.ini)
}
