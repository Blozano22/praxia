// Documento de Google SIMULADO para probar el flujo n8n/reemplazar-urls.json: la forma de documents.get, la aplicación de las solicitudes
// de batchUpdate (insertText, deleteContentRange, updateTextStyle) y el HTML que exportaría. Los índices son UTF-16, como en la API.
import fs from 'node:fs'

const flujo = JSON.parse(fs.readFileSync(new URL('../../../n8n/reemplazar-urls.json', import.meta.url), 'utf8'))

export function calcularEnFlujo(documento, cambios) {
  const codigo = flujo.nodes.find((n) => n.name === 'Calcular cambios').parameters.jsCode
  const correr = new Function('$input', '$', codigo)
  return correr({ first: () => ({ json: documento }) }, () => ({ first: () => ({ json: { documentoId: 'doc', cambios } }) }))[0].json
}

// párrafo = [[texto, enlace?]…]; { tabla: [[celda, celda], …] } con celda = párrafo
export function documentoDe({ body, footnote = [] }) {
  const seccion = (bloques, inicio) => {
    let i = inicio
    const parrafo = (trozos) => {
      const elements = [...trozos, ['\n']].map(([content, url]) => {
        const e = { startIndex: i, endIndex: i + content.length, textRun: { content, textStyle: url ? { link: { url } } : {} } }
        i = e.endIndex
        return e
      })
      return { paragraph: { elements } }
    }
    return bloques.map((b) => {
      if (!b.tabla) return parrafo(b)
      i += 1
      const tableRows = b.tabla.map((fila) => { i += 1; return { tableCells: fila.map((celda) => { i += 1; return { content: [parrafo(celda)] } }) } })
      return { table: { tableRows } }
    })
  }
  return { revisionId: 'rev-1', tabs: [{ tabProperties: { tabId: 't1' }, documentTab: { body: { content: seccion(body, 1) }, footnotes: { nota1: { content: seccion(footnote, 0) } } } }] }
}

function parrafos(documento) {
  const salida = []
  const recorrer = (contenido, tabId, segmentId) => {
    for (const el of contenido) {
      if (el.paragraph) salida.push({ tabId, segmentId, p: el.paragraph })
      else for (const f of el.table.tableRows) for (const c of f.tableCells) recorrer(c.content, tabId, segmentId)
    }
  }
  for (const t of documento.tabs) {
    recorrer(t.documentTab.body.content, t.tabProperties.tabId, '')
    for (const [id, s] of Object.entries(t.documentTab.footnotes || {})) recorrer(s.content, t.tabProperties.tabId, id)
  }
  return salida
}

const caracteres = (p) => p.elements.flatMap((e) => e.textRun.content.split('').map((c) => ({ c, url: e.textRun.textStyle.link?.url || '' })))

export function aplicarSolicitudes(documento, solicitudes) {
  // cada sección es una lista de «huecos» por índice: los de la estructura de las tablas quedan vacíos
  const secciones = new Map()
  const orden = parrafos(documento).map((x) => {
    const k = x.tabId + '|' + (x.segmentId || '')
    if (!secciones.has(k)) secciones.set(k, [])
    const s = secciones.get(k)
    let i = x.p.elements[0].startIndex
    while (s.length < i) s.push(null)
    for (const car of caracteres(x.p)) s[i++] = car
    return { ...x, k, marca: s[i - 1] } // el salto de línea final identifica el párrafo
  })
  for (const q of solicitudes) {
    const [tipo, d] = Object.entries(q)[0]
    const donde = d.location || d.range
    const s = secciones.get(donde.tabId + '|' + (donde.segmentId || ''))
    if (tipo === 'insertText') s.splice(d.location.index, 0, ...d.text.split('').map((c) => ({ c, url: s[d.location.index - 1]?.url || '' })))
    else {
      const trozo = s.slice(d.range.startIndex, d.range.endIndex)
      if (trozo.length !== d.range.endIndex - d.range.startIndex || trozo.some((x) => !x || x.c === '\n')) throw new Error('rango fuera del párrafo')
      if (tipo === 'deleteContentRange') s.splice(d.range.startIndex, d.range.endIndex - d.range.startIndex)
      else for (const x of trozo) x.url = d.textStyle.link.url
    }
  }
  return orden.map((x) => {
    const s = secciones.get(x.k)
    const fin = s.indexOf(x.marca)
    let ini = fin
    while (ini > 0 && s[ini - 1] && s[ini - 1].c !== '\n') ini--
    return { tabId: x.tabId, segmentId: x.segmentId, caracteres: s.slice(ini, fin + 1) }
  })
}

// → [[tabId, segmentId, [[texto, enlace]…]]] por párrafo
export function plano(lista) {
  return lista.map(({ tabId, segmentId, caracteres: cs }) => [tabId, segmentId, cs.reduce((m, { c, url }) => {
    if (m.length && m[m.length - 1][1] === url) m[m.length - 1][0] += c
    else m.push([c, url])
    return m
  }, [])])
}

const x = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;')
export const htmlDe = (lista) => '<html><body>' + plano(lista).map(([, , trozos]) => '<p>' + trozos.map(([t, url]) => {
  const texto = x(t.replace(/\n$/, ''))
  return url ? '<a href="https://www.google.com/url?q=' + encodeURIComponent(url) + '&amp;sa=D">' + texto + '</a>' : '<span>' + texto + '</span>'
}).join('') + '</p>').join('') + '</body></html>'
