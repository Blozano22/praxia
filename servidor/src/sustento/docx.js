// Word (.docx) del sustento epistemológico, con el formato corto para el guion. Se arma a mano con jszip (WordprocessingML mínimo):
// sin numeración de Word, las viñetas son texto con sangría, así no hace falta numbering.xml.
import JSZip from 'jszip'

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const run = (t, { b = false, color = '', size = 22 } = {}) =>
  `<w:r><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/>${b ? '<w:b/>' : ''}${color ? `<w:color w:val="${color}"/>` : ''}<w:sz w:val="${size}"/></w:rPr><w:t xml:space="preserve">${esc(t)}</w:t></w:r>`
// nivel 0 = párrafo; 1..3 = viñeta con sangría
const par = (runs, nivel = 0, despues = 80) => {
  const ind = nivel ? `<w:ind w:left="${360 * nivel + 200}" w:hanging="200"/>` : ''
  const vin = nivel ? run(['', '•', '◦', '▪'][nivel] + ' ') : ''
  return `<w:p><w:pPr><w:spacing w:after="${despues}"/>${ind}</w:pPr>${vin}${runs}</w:p>`
}

export function cuerpoDocumento({ curso, unidades }) {
  const ps = [par(run(`Sustento epistemológico · ${curso}`, { b: true, size: 30, color: '1F3A68' }), 0, 200)]
  for (const u of unidades) {
    ps.push(par(run(`Sustento epistemológico - Unidad ${u.n}: ${u.nombre}`, { b: true, size: 26, color: '1F3A68' }), 0, 120))
    ps.push(par(run('Enfoque epistemológico: ', { b: true }) + run(u.enfoque || '[Por redactar]'), 1))
    ps.push(par(run('Articulación con los contenidos:', { b: true }), 1))
    for (const t of u.temas) {
      ps.push(par(run(`Tema ${u.n}.${t.n} ${t.nombre}`, { b: true }), 2))
      for (const s of t.subtemas) {
        ps.push(par(run(`Subtema ${u.n}.${t.n}.${s.n}: `, { b: true }) + run(s.teoria ? `se sustenta en ${s.teoria} (${s.cita}).` : 'sin teoría hallada en las búsquedas.'), 3))
      }
    }
    ps.push(par(run('Referencias base (APA 7):', { b: true }), 1))
    for (const r of u.referencias) ps.push(par(run(r), 2))
    ps.push(par('', 0, 240))
  }
  return ps.join('')
}

export async function armarDocx(sustento) {
  const z = new JSZip()
  z.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>')
  z.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>')
  z.file('word/document.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${cuerpoDocumento(sustento)}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>`)
  return z.generateAsync({ type: 'nodebuffer' })
}
