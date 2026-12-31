// «Reporte de cursos»: un .xlsx con una fila por curso (datos del curso, carpeta de Drive y cifras de la Matriz del aula).
// Libro mínimo armado con jszip. Los textos van en línea (nunca como fórmula) y la carpeta como hipervínculo externo.
import JSZip from 'jszip'
import { urlDeDrive } from '../guia/drive.js'

// [clave, encabezado, ancho]
export const COLUMNAS = [
  ['curso', 'Curso', 48], ['programa', 'Programa', 38], ['nivel', 'Nivel', 20], ['responsable', 'Responsable', 26], ['carpeta', 'Carpeta del curso', 62],
  ['unidades', 'Unidades', 11], ['temas', 'Temas', 9], ['subtemas', 'Subtemas', 11], ['recursos', 'Recursos', 11], ['actividades', 'Actividades', 13],
  ['entregables', 'Entregables', 13], ['evaluaciones', 'Evaluaciones', 14],
  ['observacion', 'Observación', 44]
]

const x = (s) => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const letra = (i) => String.fromCharCode(65 + i)
const celda = (ref, v, estilo = 0) => {
  const s = estilo ? ` s="${estilo}"` : ''
  if (typeof v === 'number' && Number.isFinite(v)) return `<c r="${ref}"${s}><v>${v}</v></c>`
  return v === null || v === undefined || v === '' ? `<c r="${ref}"${s}/>` : `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${x(v)}</t></is></c>`
}

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
const NS = 'http://schemas.openxmlformats.org'
const REL = NS + '/officeDocument/2006/relationships'
const TIPO = 'application/vnd.openxmlformats-officedocument.spreadsheetml'
const ESTILOS = `${XML}<styleSheet xmlns="${NS}/spreadsheetml/2006/main"><fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font><font><u/><sz val="11"/><color rgb="FF0563C1"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF142749"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="3"><xf/><xf fontId="1" fillId="2" applyFont="1" applyFill="1"/><xf fontId="2" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`

export async function armarReporte(filas, { columnas = COLUMNAS, hoja: nombreHoja = 'Cursos' } = {}) {
  const enlaces = []
  const cuerpo = filas.map((f, k) => `<row r="${k + 2}">${columnas.map(([c], i) => {
    const ref = letra(i) + (k + 2)
    const enlace = c === 'carpeta' && urlDeDrive(f[c])
    if (enlace) enlaces.push({ ref, url: f[c] })
    return celda(ref, f[c], enlace ? 2 : 0)
  }).join('')}</row>`).join('')
  const rango = `A1:${letra(columnas.length - 1)}${filas.length + 1}`
  const hoja = `${XML}<worksheet xmlns="${NS}/spreadsheetml/2006/main" xmlns:r="${REL}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${columnas.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c[2]}" customWidth="1"/>`).join('')}</cols><sheetData><row r="1">${columnas.map((c, i) => celda(letra(i) + '1', c[1], 1)).join('')}</row>${cuerpo}</sheetData><autoFilter ref="${rango}"/>${enlaces.length ? `<hyperlinks>${enlaces.map((e, i) => `<hyperlink ref="${e.ref}" r:id="h${i + 1}"/>`).join('')}</hyperlinks>` : ''}</worksheet>`

  const zip = new JSZip()
  zip.file('[Content_Types].xml', `${XML}<Types xmlns="${NS}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${TIPO}.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${TIPO}.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="${TIPO}.styles+xml"/></Types>`)
  zip.file('_rels/.rels', `${XML}<Relationships xmlns="${NS}/package/2006/relationships"><Relationship Id="r1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`)
  zip.file('xl/workbook.xml', `${XML}<workbook xmlns="${NS}/spreadsheetml/2006/main" xmlns:r="${REL}"><sheets><sheet name="${x(nombreHoja)}" sheetId="1" r:id="r1"/></sheets></workbook>`)
  zip.file('xl/_rels/workbook.xml.rels', `${XML}<Relationships xmlns="${NS}/package/2006/relationships"><Relationship Id="r1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="r2" Type="${REL}/styles" Target="styles.xml"/></Relationships>`)
  zip.file('xl/styles.xml', ESTILOS)
  zip.file('xl/worksheets/sheet1.xml', hoja)
  if (enlaces.length) zip.file('xl/worksheets/_rels/sheet1.xml.rels', `${XML}<Relationships xmlns="${NS}/package/2006/relationships">${enlaces.map((e, i) => `<Relationship Id="h${i + 1}" Type="${REL}/hyperlink" Target="${x(e.url)}" TargetMode="External"/>`).join('')}</Relationships>`)
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
}
