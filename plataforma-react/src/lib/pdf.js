// Arma un .pdf en el navegador, sin librerías: páginas con textos, figuras y trazos. La letra es Helvetica, la que trae todo lector de PDF, así que no va dentro del archivo.
// Medidas en puntos (72 por pulgada) desde la esquina de arriba a la izquierda; la «y» de un texto es la de su renglón de base.
const LETRAS = new Map() // letra → su código (WinAnsi, el juego de letras del español y de Europa occidental)
const lee = new TextDecoder('windows-1252')
for (let i = 32; i < 256; i++) { const c = lee.decode(Uint8Array.of(i)); if (!/[\u0000-\u001f\u007f-\u009f]/.test(c)) LETRAS.set(c, i) }
// Ancho de cada letra, en milésimas del tamaño, del código 32 al 255.
const NORMAL = '278 278 355 556 556 889 667 191 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 278 278 584 584 584 556 1015 667 667 722 722 667 611 778 722 278 500 667 556 833 722 778 667 778 722 667 611 722 667 944 667 667 611 278 278 278 469 556 333 556 556 500 556 556 278 556 556 222 222 500 222 833 556 556 556 556 333 500 278 556 500 722 500 500 500 334 260 334 584 0 556 0 222 556 333 1000 556 556 333 1000 667 333 1000 0 611 0 0 222 222 333 333 350 556 1000 333 1000 500 333 944 0 500 667 278 333 556 556 556 556 260 556 333 737 370 556 584 333 737 333 400 584 333 333 333 556 537 278 333 333 365 556 834 834 834 611 667 667 667 667 667 667 1000 722 667 667 667 667 278 278 278 278 722 722 778 778 778 778 778 584 778 722 722 722 722 667 667 611 556 556 556 556 556 556 889 500 556 556 556 556 278 278 278 278 556 556 556 556 556 556 556 549 611 556 556 556 556 500 556 500'.split(' ').map(Number)
const NEGRITA = '278 333 474 556 556 889 722 238 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 333 333 584 584 584 611 975 722 722 722 722 667 611 778 722 278 556 722 611 833 722 778 667 778 722 667 611 722 667 944 667 667 611 333 278 333 584 556 333 556 611 556 611 556 333 611 611 278 278 556 278 889 611 611 611 611 389 556 333 611 556 778 556 556 500 389 280 389 584 0 556 0 278 556 500 1000 556 556 333 1000 667 333 1000 0 611 0 0 278 278 500 500 350 556 1000 333 1000 556 333 944 0 500 667 278 333 556 556 556 556 280 556 333 737 370 556 584 333 737 333 400 584 333 333 333 611 556 278 333 333 365 556 834 834 834 611 722 722 722 722 722 722 1000 722 667 667 667 667 278 278 278 278 722 722 778 778 778 778 778 584 778 722 722 722 722 667 667 611 556 556 556 556 556 556 889 556 556 556 556 556 278 278 278 278 611 611 611 611 611 611 611 549 611 611 611 611 611 556 611 556'.split(' ').map(Number)

// Lo que Helvetica no trae se cambia por lo más parecido (ő → o, → → –); una letra de otro alfabeto queda en «?» y un emoji se quita.
const PARECIDO = { '→': '–', '≈': '~', '−': '-', '\u2011': '-', '\u202f': '\u00a0' }
export const limpio = (s) => [...String(s ?? '').normalize('NFC')].map((c) => {
  if (LETRAS.has(c)) return c
  if (PARECIDO[c]) return PARECIDO[c]
  if (/\s/.test(c)) return ' '
  const base = c.normalize('NFD')[0]
  return LETRAS.has(base) ? base : /[\p{L}\p{N}]/u.test(c) ? '?' : ''
}).join('')
const mide = (s, tam, b) => { const a = b ? NEGRITA : NORMAL; let n = 0; for (const c of s) n += a[LETRAS.get(c) - 32]; return (n * tam) / 1000 }
export const medir = (s, tam, b) => mide(limpio(s), tam, b)

const junta = (linea, q) => { const u = linea[linea.length - 1]; if (u && !u.b === !q.b && u.c === q.c) u.t += q.t; else linea.push({ ...q }) }
// trozos: un texto o [{ t, b, c }] (negrita y color de cada trozo) → los renglones que caben en «ancho». Si pasan de «max», el último termina en «…». El espacio duro no parte.
export function renglones(trozos, ancho, tam, max = Infinity) {
  const palabras = []; let pega = false
  for (const z of Array.isArray(trozos) ? trozos : [{ t: trozos }]) {
    const partes = limpio(z.t).split(' ')
    if (partes.length === 1 && !partes[0]) continue
    partes.forEach((t, i) => { if (!t) return; if (!i && pega) palabras[palabras.length - 1].push({ ...z, t }); else palabras.push([{ ...z, t }]) })
    pega = partes[partes.length - 1] !== ''
  }
  const lineas = [[]], espacio = mide(' ', tam); let x = 0
  const baja = () => { lineas.push([]); x = 0 }
  for (const p of palabras) {
    const w = p.reduce((s, q) => s + mide(q.t, tam, q.b), 0)
    if (x && x + espacio + w > ancho) baja()
    const aca = () => lineas[lineas.length - 1]
    if (w <= ancho) { p.forEach((q, i) => junta(aca(), x && !i ? { ...q, t: ' ' + q.t } : q)); x += (x ? espacio : 0) + w; continue }
    for (const q of p) for (const t of q.t) { const a = mide(t, tam, q.b); if (x && x + a > ancho) baja(); junta(aca(), { ...q, t }); x += a } // una palabra más larga que el renglón
  }
  if (lineas.length <= max) return lineas
  const corte = lineas.slice(0, max), ult = corte[max - 1], tope = ancho - mide('…', tam, true)
  while (ult.length && ult.reduce((s, q) => s + mide(q.t, tam, q.b), 0) > tope) { const q = ult[ult.length - 1]; q.t = q.t.slice(0, -1); if (!q.t) ult.pop() }
  junta(ult, { ...(ult[ult.length - 1] || {}), t: '…' })
  return corte
}

const n = (v) => String(Math.round(v * 100) / 100)
const tinta = (h) => [1, 3, 5].map((i) => String(Math.round((parseInt(h.slice(i, i + 2), 16) / 255) * 1000) / 1000)).join(' ')
const hex = (s) => [...s].map((c) => LETRAS.get(c).toString(16).padStart(2, '0')).join('')
const hex16 = (s) => 'FEFF' + [...Array(String(s).length).keys()].map((i) => String(s).charCodeAt(i).toString(16).padStart(4, '0')).join('')

// Un «path» de SVG (M L H V C S Z, absolutos o relativos) → los operadores del PDF. p(x, y): dónde cae ese punto en la página.
function trazado(d, p) {
  const f = d.match(/[a-z]|-?\d*\.?\d+/gi), s = []
  let i = 0, k = '', x = 0, y = 0, x0 = 0, y0 = 0, cx = 0, cy = 0
  while (i < f.length) {
    if (/[a-z]/i.test(f[i])) k = f[i++]
    const r = k === k.toLowerCase(), de = k.toLowerCase(), X = () => (r ? x : 0) + Number(f[i++]), Y = () => (r ? y : 0) + Number(f[i++])
    if (de === 'z') { x = x0; y = y0; s.push('h'); continue }
    if (de === 'm') { const a = X(), b = Y(); x = x0 = a; y = y0 = b; s.push(p(x, y) + ' m'); k = r ? 'l' : 'L' }
    else if (de === 'l') { const a = X(), b = Y(); x = a; y = b; s.push(p(x, y) + ' l') }
    else if (de === 'h') { x = X(); s.push(p(x, y) + ' l') }
    else if (de === 'v') { y = Y(); s.push(p(x, y) + ' l') }
    else if (de === 'c' || de === 's') {
      const a = de === 'c' ? X() : 2 * x - cx, b = de === 'c' ? Y() : 2 * y - cy, a2 = X(), b2 = Y(), a3 = X(), b3 = Y()
      s.push([p(a, b), p(a2, b2), p(a3, b3), 'c'].join(' ')); cx = a2; cy = b2; x = a3; y = b3; continue
    } else throw new Error('Trazo no admitido: ' + k)
    cx = x; cy = y
  }
  return s.join('\n')
}

const comprimir = async (datos) => (typeof CompressionStream === 'undefined' ? null : new Uint8Array(await new Response(new Blob([datos]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer()))
const CURVA = 0.5523 // qué tanto se abre la curva de una esquina redonda

export function crearPdf({ ancho, alto, titulo = '', fecha = new Date() }) {
  const paginas = []; let hoja = null
  const p = (x, y) => n(x) + ' ' + n(alto - y)
  return {
    ancho, alto,
    get total() { return paginas.length },
    pagina() { paginas.push(hoja = []) },
    irA(i) { hoja = paginas[i - 1] }, // para escribir los pies al final, cuando ya se sabe cuántas páginas son
    caja(x, y, w, h, color, radio = 0) {
      const r = Math.min(radio, w / 2, h / 2), q = r * (1 - CURVA)
      if (w <= 0 || h <= 0) return
      if (r < 0.1) return void hoja.push(`${tinta(color)} rg ${p(x, y + h)} ${n(w)} ${n(h)} re f`)
      hoja.push([tinta(color) + ' rg', p(x + r, y) + ' m', p(x + w - r, y) + ' l', [p(x + w - q, y), p(x + w, y + q), p(x + w, y + r), 'c'].join(' '), p(x + w, y + h - r) + ' l', [p(x + w, y + h - q), p(x + w - q, y + h), p(x + w - r, y + h), 'c'].join(' '),
        p(x + r, y + h) + ' l', [p(x + q, y + h), p(x, y + h - q), p(x, y + h - r), 'c'].join(' '), p(x, y + r) + ' l', [p(x, y + q), p(x + q, y), p(x + r, y), 'c'].join(' '), 'h f'].join('\n'))
    },
    linea(x1, y1, x2, y2, color, grueso = 0.6) { hoja.push(`${tinta(color)} RG ${n(grueso)} w ${p(x1, y1)} m ${p(x2, y2)} l S`) },
    trazo(d, color, { x = 0, y = 0, ex = 1, ey = ex } = {}) { hoja.push(tinta(color) + ' rg\n' + trazado(d, (a, b) => p(x + a * ex, y + b * ey)) + '\nf') },
    // t: un texto o un renglón de «renglones». al: izq, centro o der. cabe: el ancho exacto que debe ocupar (se estira o se encoge). → lo que ocupó
    texto(t, x, y, { tam = 9, b = false, c = '#000000', al = 'izq', sep = 0, cabe = 0 } = {}) {
      const trozos = (Array.isArray(t) ? t : [{ t }]).map((q) => ({ b, c, ...Object.fromEntries(Object.entries(q).filter(([, v]) => v !== undefined)), t: limpio(q.t) })).filter((q) => q.t)
      const anchos = trozos.map((q) => mide(q.t, tam, q.b) + sep * q.t.length), total = anchos.reduce((s, w) => s + w, 0), va = cabe || total
      let a = x - (al === 'der' ? va : al === 'centro' ? va / 2 : 0)
      trozos.forEach((q, i) => {
        hoja.push(`BT /${q.b ? 'F2' : 'F1'} ${n(tam)} Tf ${tinta(q.c)} rg ${sep ? n(sep) + ' Tc ' : ''}${cabe ? n((100 * cabe) / total) + ' Tz ' : ''}1 0 0 1 ${p(a, y)} Tm <${hex(q.t)}> Tj${sep ? ' 0 Tc' : ''}${cabe ? ' 100 Tz' : ''} ET`)
        a += cabe ? (anchos[i] * cabe) / total : anchos[i]
      })
      return va
    },
    // → Blob
    async cerrar() {
      const cod = new TextEncoder(), partes = [], lugar = []; let largo = 0
      const pone = (x) => { const b = typeof x === 'string' ? cod.encode(x) : x; partes.push(b); largo += b.length }
      const objeto = (i, ...x) => { lugar[i] = largo; pone(i + ' 0 obj\n'); x.forEach(pone); pone('\nendobj\n') }
      const huso = -fecha.getTimezoneOffset(), dos = (v) => String(Math.floor(v)).padStart(2, '0')
      const cuando = `${fecha.getFullYear()}${dos(fecha.getMonth() + 1)}${dos(fecha.getDate())}${dos(fecha.getHours())}${dos(fecha.getMinutes())}${dos(fecha.getSeconds())}${huso < 0 ? '-' : '+'}${dos(Math.abs(huso) / 60)}'${dos(Math.abs(huso) % 60)}'`
      pone('%PDF-1.7\n'); pone(Uint8Array.of(37, 226, 227, 207, 211, 10)) // la segunda línea avisa que el archivo no es solo texto
      objeto(1, '<< /Type /Catalog /Pages 2 0 R /Lang (es-CO) /ViewerPreferences << /DisplayDocTitle true >> >>')
      objeto(2, `<< /Type /Pages /Count ${paginas.length} /Kids [${paginas.map((_, i) => 6 + i * 2 + ' 0 R').join(' ')}] >>`)
      objeto(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>')
      objeto(4, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>')
      objeto(5, `<< /Title <${hex16(titulo)}> /Creator (Praxia) /CreationDate (D:${cuando}) >>`)
      for (const [i, ops] of paginas.entries()) {
        const datos = cod.encode(ops.join('\n')), menor = await comprimir(datos), va = menor || datos
        objeto(6 + i * 2, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${n(ancho)} ${n(alto)}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${7 + i * 2} 0 R >>`)
        objeto(7 + i * 2, `<< /Length ${va.length}${menor ? ' /Filter /FlateDecode' : ''} >>\nstream\n`, va, '\nendstream')
      }
      const indice = largo
      pone(`xref\n0 ${lugar.length}\n0000000000 65535 f \n${lugar.slice(1).map((x) => String(x).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${lugar.length} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${indice}\n%%EOF\n`)
      return new Blob(partes, { type: 'application/pdf' })
    }
  }
}