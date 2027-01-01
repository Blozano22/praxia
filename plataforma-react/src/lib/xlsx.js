// Arma un .xlsx en el navegador, sin librerías (lo cierra crearZip): varias hojas con su título, encabezado fijo, filtros y fechas y números de verdad, para ordenar y sumar.
// Los textos van en línea, nunca como fórmula: un nombre que empiece por «=» no se ejecuta.
import { renglones } from './pdf.js'
import { crearZip } from './zip.js'

const NS = 'http://schemas.openxmlformats.org', REL = NS + '/officeDocument/2006/relationships', TIPO = 'application/vnd.openxmlformats-officedocument.spreadsheetml'
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
const x = (s) => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
export const letra = (i) => (i >= 26 ? letra(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + (i % 26))
// Excel cuenta días desde el 30 de diciembre de 1899 y no sabe de husos: se guarda la hora que ve la persona en su pantalla.
export const serie = (d) => (Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds()) - Date.UTC(1899, 11, 30)) / 86400000

// ---- estilos: cada uno con su letra, su fondo y su formato. Los de las celdas llevan la línea de abajo.
const LETRA = { base: '<sz val="11"/><color rgb="FF112054"/>', titulo: '<b/><sz val="17"/><color rgb="FF13235B"/>', apoyo: '<sz val="10"/><color rgb="FF556189"/>', cab: '<b/><sz val="11"/><color rgb="FFFFFFFF"/>', fuerte: '<b/><sz val="11"/><color rgb="FF13235B"/>',
  aprobado: '<b/><sz val="11"/><color rgb="FF1A6039"/>', corregir: '<b/><sz val="11"/><color rgb="FF7D3F00"/>', azul: '<b/><sz val="11"/><color rgb="FF14498C"/>', cambio: '<b/><sz val="11"/><color rgb="FF563189"/>', verde: '<b/><sz val="11"/><color rgb="FF0A6B5C"/>', apagado: '<sz val="11"/><color rgb="FF556189"/>' }
const LETRAS = Object.keys(LETRA)
const MEDIO = 'vertical="center" wrapText="1"'
// [letra, fondo, borde, formato de número, alineación]
const ESTILO = { base: ['base', 0, 0, 0, ''], titulo: ['titulo', 0, 0, 0, 'vertical="center"'], apoyo: ['apoyo', 0, 0, 0, 'vertical="center"'], cab: ['cab', 2, 0, 0, 'vertical="center" wrapText="1"'], cabNum: ['cab', 2, 0, 0, 'horizontal="center" vertical="center" wrapText="1"'],
  texto: ['base', 0, 1, 0, MEDIO], num: ['base', 0, 1, 1, 'horizontal="center" vertical="center"'], dia: ['base', 0, 1, 164, 'horizontal="left" vertical="center"'], hora: ['base', 0, 1, 165, 'horizontal="left" vertical="center"'],
  corregirNum: ['corregir', 0, 1, 1, 'horizontal="center" vertical="center"'], dato: ['base', 0, 1, 0, 'horizontal="left" ' + MEDIO],
  ...Object.fromEntries(['fuerte', 'aprobado', 'corregir', 'azul', 'cambio', 'verde', 'apagado'].map((k) => [k, [k, 0, 1, 0, MEDIO]])) }
const ESTILOS = Object.keys(ESTILO)
const HOJA_ESTILOS = `${XML}<styleSheet xmlns="${NS}/spreadsheetml/2006/main"><numFmts count="2"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/><numFmt numFmtId="165" formatCode="dd/mm/yyyy\\ \\ h:mm\\ AM/PM"/></numFmts>`
  + `<fonts count="${LETRAS.length}">${LETRAS.map((k) => `<font>${LETRA[k]}<name val="Calibri"/><family val="2"/></font>`).join('')}</fonts>`
  + '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF13235B"/><bgColor indexed="64"/></patternFill></fill></fills>'
  + '<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top/><bottom style="thin"><color rgb="FFDEE0E8"/></bottom><diagonal/></border></borders>'
  + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
  + `<cellXfs count="${ESTILOS.length}">${ESTILOS.map((k) => { const [l, f, b, nf, al] = ESTILO[k]; return `<xf numFmtId="${nf}" fontId="${LETRAS.indexOf(l)}" fillId="${f}" borderId="${b}" xfId="0" applyFont="1"${f ? ' applyFill="1"' : ''}${b ? ' applyBorder="1"' : ''}${nf ? ' applyNumberFormat="1"' : ''}${al ? ` applyAlignment="1"><alignment ${al}/></xf>` : '/>'}` }).join('')}</cellXfs>`
  + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>'

// Un valor: texto, número, fecha (Date), nada, o { v, e } con un estilo propio. tipo de la columna: 'dia' (la fecha sin hora), 'num' o el nombre de un estilo.
function celda(ref, valor, tipo) {
  const propio = valor && typeof valor === 'object' && !(valor instanceof Date), v = propio ? valor.v : valor
  const estilo = propio && valor.e ? valor.e : v instanceof Date ? (tipo === 'dia' ? 'dia' : 'hora') : typeof v === 'number' && tipo !== 'dato' ? 'num' : ESTILO[tipo] && !['num', 'dia', 'hora'].includes(tipo) ? tipo : 'texto'
  const s = ` s="${ESTILOS.indexOf(estilo)}"`
  if (v === null || v === undefined || v === '' || v === false) return `<c r="${ref}"${s}/>`
  if (v instanceof Date) return `<c r="${ref}"${s}><v>${serie(v)}</v></c>`
  return typeof v === 'number' && Number.isFinite(v) ? `<c r="${ref}"${s}><v>${v}</v></c>` : `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${x(String(v).slice(0, 32000))}</t></is></c>`
}

// El alto de una fila, por la celda que más renglones ocupa. El ancho de una columna va en letras (unos 5,3 puntos) y Calibri es algo más angosta que la letra que mide pdf.js.
function altoFila(f, columnas) {
  const lineas = f.map((valor, i) => { const propio = valor && typeof valor === 'object' && !(valor instanceof Date), v = propio ? valor.v : valor, b = Boolean(propio) || columnas[i].tipo === 'fuerte'; return typeof v === 'string' ? v.split('\n').reduce((s, t) => s + renglones([{ t, b }], columnas[i].ancho * 5.7, 11).length, 0) : 1 })
  return Math.min(400, Math.max(...lineas) * 15 + 7)
}

const CAB = 4 // el encabezado va en la cuarta fila: antes, el título, la línea de apoyo y un renglón de aire
function hojaXml({ titulo, apoyo, columnas, filas, sinCabecera, vacia }, primera) {
  const fila = (r, mas, celdas) => `<row r="${r}"${mas}>${celdas}</row>`, ultima = letra(columnas.length - 1), desde = sinCabecera ? CAB : CAB + 1
  const cuerpo = !filas.length && vacia ? fila(desde, ' ht="24" customHeight="1"', `<c r="A${desde}" s="${ESTILOS.indexOf('apoyo')}" t="inlineStr"><is><t>${x(vacia)}</t></is></c>`) : filas.map((f, k) => fila(desde + k, ` ht="${altoFila(f, columnas)}" customHeight="1"`, columnas.map((c, i) => celda(letra(i) + (desde + k), f[i], c.tipo)).join(''))).join('')
  const fijo = sinCabecera ? '' : `<pane xSplit="1" ySplit="${CAB}" topLeftCell="B${CAB + 1}" activePane="bottomRight" state="frozen"/><selection pane="topRight"/><selection pane="bottomLeft"/><selection pane="bottomRight" activeCell="B${CAB + 1}" sqref="B${CAB + 1}"/>`
  return `${XML}<worksheet xmlns="${NS}/spreadsheetml/2006/main"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView showGridLines="0"${primera ? ' tabSelected="1"' : ''} workbookViewId="0">${fijo}</sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/>`
    + `<cols>${columnas.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.ancho}" customWidth="1"/>`).join('')}</cols><sheetData>`
    + fila(1, ' ht="30" customHeight="1"', `<c r="A1" s="${ESTILOS.indexOf('titulo')}" t="inlineStr"><is><t xml:space="preserve">${x(titulo)}</t></is></c>`)
    + fila(2, ' ht="18" customHeight="1"', `<c r="A2" s="${ESTILOS.indexOf('apoyo')}" t="inlineStr"><is><t xml:space="preserve">${x(apoyo)}</t></is></c>`)
    + (sinCabecera ? '' : fila(CAB, ' ht="36" customHeight="1"', columnas.map((c, i) => `<c r="${letra(i)}${CAB}" s="${ESTILOS.indexOf(c.tipo === 'num' ? 'cabNum' : 'cab')}" t="inlineStr"><is><t xml:space="preserve">${x(c.t)}</t></is></c>`).join('')))
    + `${cuerpo}</sheetData>${sinCabecera ? '' : `<autoFilter ref="A${CAB}:${ultima}${CAB + filas.length}"/>`}<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.7" header="0.3" footer="0.35"/><pageSetup paperSize="1" orientation="landscape" fitToWidth="${Math.max(1, Math.round(columnas.reduce((s, c) => s + c.ancho, 0) / 200))}" fitToHeight="0"/><headerFooter><oddFooter>&amp;L&amp;9&amp;K556189Praxia&amp;R&amp;9&amp;K556189Página &amp;P de &amp;N</oddFooter></headerFooter><ignoredErrors><ignoredError sqref="A1:${ultima}${desde + filas.length}" numberStoredAsText="1"/></ignoredErrors></worksheet>`
}

// hojas: [{ nombre, titulo, apoyo, columnas: [{ t, ancho, tipo }], filas: [[valores]], sinCabecera, vacia }] → Blob. vacia: lo que se lee si no hay filas.
export async function crearXlsx(hojas, fecha = new Date()) {
  const con = hojas.map((h, i) => [h, i]).filter(([h]) => !h.sinCabecera), cita = (h) => `'${h.nombre.replace(/'/g, "''")}'!`
  const nombres = con.map(([h, i]) => `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">${x(cita(h))}$A$${CAB}:$${letra(h.columnas.length - 1)}$${CAB + h.filas.length}</definedName><definedName name="_xlnm.Print_Titles" localSheetId="${i}">${x(cita(h))}$A:$A,${x(cita(h))}$${CAB}:$${CAB}</definedName>`).join('')
  const zip = await crearZip([
    { ruta: '[Content_Types].xml', texto: `${XML}<Types xmlns="${NS}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${TIPO}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${TIPO}.styles+xml"/>${hojas.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${TIPO}.worksheet+xml"/>`).join('')}</Types>` },
    { ruta: '_rels/.rels', texto: `${XML}<Relationships xmlns="${NS}/package/2006/relationships"><Relationship Id="r1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
    { ruta: 'xl/workbook.xml', texto: `${XML}<workbook xmlns="${NS}/spreadsheetml/2006/main" xmlns:r="${REL}"><sheets>${hojas.map((h, i) => `<sheet name="${x(h.nombre)}" sheetId="${i + 1}" r:id="r${i + 1}"/>`).join('')}</sheets>${nombres ? `<definedNames>${nombres}</definedNames>` : ''}</workbook>` },
    { ruta: 'xl/_rels/workbook.xml.rels', texto: `${XML}<Relationships xmlns="${NS}/package/2006/relationships">${hojas.map((_, i) => `<Relationship Id="r${i + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="e1" Type="${REL}/styles" Target="styles.xml"/></Relationships>` },
    { ruta: 'xl/styles.xml', texto: HOJA_ESTILOS },
    ...hojas.map((h, i) => ({ ruta: `xl/worksheets/sheet${i + 1}.xml`, texto: hojaXml(h, !i) }))
  ], fecha)
  return new Blob([zip], { type: TIPO + '.sheet' })
}