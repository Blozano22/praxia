// «Matriz del aula»: arma el .xlsx partiendo de la plantilla oficial (jszip). No se reconstruye el libro: solo se reescribe
// xl/worksheets/sheet1.xml (filas y combinaciones) y se quitan los enlaces de ejemplo de la hoja (sus relaciones en sheet1.xml.rels).
// Además se añade a xl/styles.xml UN relleno amarillo suave y, por cada estilo base de una celda pendiente, un xf clonado con ese relleno.
// Todas las demás partes del zip (textos compartidos, dibujo, tema, libro…) quedan byte a byte iguales.
// Los rótulos se copian de las filas prototipo de la plantilla (celdas con su texto compartido original); solo los valores nuevos
// se escriben como texto en línea. Lo que no viene de los datos queda vacío (la celda conserva su estilo).
import JSZip from 'jszip'

const HOJA = 'xl/worksheets/sheet1.xml'
const RELS = 'xl/worksheets/_rels/sheet1.xml.rels'
const ESTILOS = 'xl/styles.xml'
const AMARILLO = 'FFFFF2CC' // celdas vacías que el curso debe completar
const LETRAS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J']

// Columna «Configuración»: nueva E de la tabla (desde la fila 12). Lo de E en adelante se corre una columna a la derecha al ensamblar la hoja;
// el modelo (y la vista) siguen con las letras de la plantilla. Anchos: la nueva E mide 16 y las demás conservan los suyos.
const COLS = '<cols><col customWidth="1" min="1" max="1" width="22.13"/><col customWidth="1" min="2" max="2" width="49.88"/><col customWidth="1" min="3" max="3" width="21.63"/><col customWidth="1" min="4" max="4" width="29.88"/><col customWidth="1" min="5" max="5" width="16"/><col customWidth="1" min="7" max="7" width="35.25"/><col customWidth="1" min="8" max="9" width="29.88"/><col customWidth="1" min="10" max="10" width="22"/></cols>'
const conCols = (cabeza) => cabeza.replace(/<cols>[\s\S]*?<\/cols>/, COLS)
const letra = (n) => (n > 26 ? letra(Math.floor((n - 1) / 26)) : '') + String.fromCharCode(65 + ((n - 1) % 26))
// «… calificable» solo si el documento le da porcentaje; sin él es de práctica (sin nota)
const baseConfig = (f) => (f.meta?.clase === 'entregable' ? 'Entregable' : f.meta?.clase === 'actividad' && f.meta.categoria ? 'Actividad' : '')
export const configDe = (f) => { const b = baseConfig(f); return b && f.meta.calificable ? b + ' calificable' : b }
function conConfiguracion(f, texto) {
  const d = f.celdas.find((c) => c.col === 'D')
  const celdas = f.celdas.map((c) => (numCol(c.col) >= 5 ? { ...c, col: letra(numCol(c.col) + 1) } : c))
  if (d && d.s !== undefined) celdas.push({ col: 'E', s: d.s, texto }) // mismo estilo que la D de su fila (sin amarillo)
  return { ...f, celdas }
}

const decodificar = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')
const codificar = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const numCol = (c) => [...c].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0)

// Parte la hoja en { cabeza, filas: Map(n → [celdas]), atrib: Map(n → atributos de la fila), cola }. Cada celda: { col, s, t, interior }.
function partirHoja(xml) {
  const i = xml.indexOf('<sheetData>'); const f = xml.indexOf('</sheetData>')
  const filas = new Map(); const atrib = new Map()
  for (const m of xml.slice(i + 11, f).matchAll(/<row r="(\d+)"([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const celdas = []
    atrib.set(Number(m[1]), m[2])
    for (const c of (m[3] || '').matchAll(/<c r="([A-Z]+)\d+"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      celdas.push({ col: c[1], s: (/ s="(\d+)"/.exec(c[2]) || [])[1], t: (/ t="(\w+)"/.exec(c[2]) || [])[1], interior: c[3] || '' })
    }
    filas.set(Number(m[1]), celdas)
  }
  return { cabeza: xml.slice(0, i + 11), filas, atrib, cola: xml.slice(f) }
}

// Una celda pendiente lleva el marcador «Y<estilo base>», que armarXlsx cambia al índice del xf amarillo clonado.
const xmlCelda = (n, c) => {
  const ref = c.col + n; const s = c.s !== undefined ? ` s="${c.amarilla ? 'Y' : ''}${c.s}"` : ''
  if (c.numero !== undefined) return `<c r="${ref}"${s}><v>${c.numero}</v></c>`
  if (c.texto !== undefined) return c.texto === '' ? `<c r="${ref}"${s}/>` : `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${codificar(c.texto)}</t></is></c>`
  return c.interior === '' ? `<c r="${ref}"${s}${c.t ? ` t="${c.t}"` : ''}/>` : `<c r="${ref}"${s}${c.t ? ` t="${c.t}"` : ''}>${c.interior}</c>`
}
const xmlFila = (n, celdas, atrib = '') => `<row r="${n}"${atrib}>${[...celdas].sort((a, b) => numCol(a.col) - numCol(b.col)).map((c) => xmlCelda(n, c)).join('')}</row>`

// Copia la fila prototipo `proto` como fila `n` (con sus atributos: altura, etc.): conserva las columnas de `conservar` ('todo' o lista), vacía las demás y escribe `poner`.
// `ab`: fila de la que se toman las celdas A y B (su estilo depende de la posición dentro del bloque combinado: primera, intermedia o última).
// Un valor de `poner` puede ser { texto, amarilla: true }: celda con valor provisional (p. ej. nombre de archivo sin enlace) que igual se pinta.
// `amar`: columnas que, si quedan VACÍAS y tienen estilo, se pintan de amarillo (nunca se pinta una celda con valor).
function copiarFila(filas, atrib, proto, n, conservar, poner = {}, ab = proto, amar = []) {
  const esAB = (c) => c.col === 'A' || c.col === 'B'
  const base = [...(filas.get(ab) || []).filter(esAB), ...(filas.get(proto) || []).filter((c) => !esAB(c))]
  const celdas = base.map((c) => {
    if (c.col in poner) { const p = poner[c.col]; const forzada = typeof p === 'object'; const t = forzada ? p.texto : p; return { col: c.col, s: c.s, texto: t, amarilla: c.s !== undefined && (forzada || (amar.includes(c.col) && t === '')) } }
    const d = conservar === 'todo' || conservar.includes(c.col) ? c : { col: c.col, s: c.s, interior: '' }
    return amar.includes(c.col) && d.interior === '' && d.s !== undefined ? { ...d, amarilla: true } : d
  })
  for (const [col, texto] of Object.entries(poner)) if (!celdas.some((c) => c.col === col)) celdas.push({ col, texto: typeof texto === 'object' ? texto.texto : texto })
  return { n, celdas, atrib: atrib.get(proto) || '' }
}

const seccion = (x, nombre) => new RegExp(`<${nombre} count="\\d+">[\\s\\S]*?</${nombre}>`).exec(x)[0]
// un <xf> puede traer hijos (<alignment/>): hay que llevarse hasta su </xf>, no cortar en el primer «/>»
const xfsDe = (sec) => sec.match(/<xf\b[^>]*?\/>|<xf\b[^>]*?>[\s\S]*?<\/xf>/g)
const clonAmarillo = (xf, fill) => xf.replace(/fillId="\d+"/, `fillId="${fill}"`).replace(/ applyFill="\d"/, '').replace(/ applyFont=/, ' applyFill="1" applyFont=')

// Añade el relleno amarillo y un xf clonado por cada estilo base (en el orden dado). Devuelve el xml nuevo.
function estilosConAmarillo(xml, bases) {
  const fills = seccion(xml, 'fills'); const nf = Number(/count="(\d+)"/.exec(fills)[1])
  const cx = seccion(xml, 'cellXfs'); const xfs = xfsDe(cx)
  const nuevos = bases.map((b) => clonAmarillo(xfs[b], nf))
  return xml
    .replace(fills, fills.replace(/count="\d+"/, `count="${nf + 1}"`).replace('</fills>', `<fill><patternFill patternType="solid"><fgColor rgb="${AMARILLO}"/><bgColor rgb="${AMARILLO}"/></patternFill></fill></fills>`))
    .replace(cx, cx.replace(/count="\d+"/, `count="${xfs.length + nuevos.length}"`).replace('</cellXfs>', nuevos.join('') + '</cellXfs>'))
}

// Modelo de filas de la hoja (lo comparten el xlsx y la vista de estructura): [{ n, atrib, celdas, meta }]; `meta` marca el papel estructural de cada fila.
function construirFilas(filas, atrib, est) {
  const salida = []
  const combinadas = ['A5:A11'] // la única combinación fija de la plantilla fuera de la tabla de unidades

  // Filas 1–12: se reescriben desde la plantilla; solo cambian los valores que traen los datos.
  const fijas = [
    copiarFila(filas, atrib, 1, 1, ['A'], { B: est.nivel }),
    copiarFila(filas, atrib, 2, 2, ['A'], { B: est.programa }),
    copiarFila(filas, atrib, 3, 3, ['A', 'C', 'D'], { B: est.asignatura, E: est.correo }),
    copiarFila(filas, atrib, 4, 4, 'todo')
  ]
  for (let n = 5; n <= 11; n++) fijas.push({ ...copiarFila(filas, atrib, n, n, ['A', 'B'], {}, n, ['C']), meta: { k: 'presentacionCurso' } })
  fijas.push(copiarFila(filas, atrib, 12, 12, 'todo'))
  // Cuadro «videos y audio» en celdas libres de las filas 1–2 (G–J): títulos con el estilo del encabezado de la tabla (D12) y cuentas con el de B1; sin amarillo.
  const sH = filas.get(12).find((c) => c.col === 'D').s; const sN = filas.get(1).find((c) => c.col === 'B').s
  const cuentas = est.videoAudio
  ;[...cuentas.map(([t]) => t), 'Total videos y audio'].forEach((t, i) => fijas[0].celdas.push({ col: 'GHIJ'[i], s: sH, texto: t }))
  ;[...cuentas.map(([, n]) => n), cuentas.reduce((a, [, n]) => a + n, 0)].forEach((n, i) => fijas[1].celdas.push({ col: 'GHIJ'[i], s: sN, numero: n, texto: String(n) }))

  let n = 13
  const fila = (proto, conservar, poner, ab, amar, meta) => { salida.push({ ...copiarFila(filas, atrib, proto, n, conservar, poner, ab, amar), meta }); return n++ }
  const bloque = (r, alto) => { if (alto > 1) combinadas.push(`A${r}:A${r + alto - 1}`, `B${r}:B${r + alto - 1}`) }
  // La columna «Enlace» (F del modelo) va siempre vacía y sin amarillo: no se escribe ninguna URL. Solo quedan pendientes (amarillo) las celdas E por completar de banco y formatos de preguntas.
  const Fp = []; const EF = ['E']
  // Bloques de evaluación (los que trae la tabla de evaluaciones del documento): el nombre (B) sigue el patrón de la plantilla: «Formativa 1 U1», «Sumativa U1».
  // El porcentaje va en Observaciones (H) de la fila de la rúbrica.
  const evaluacion = (e, u) => {
    const sum = e.tipo === 'Sumativa'; const obs = e.porcentaje ? { H: e.porcentaje } : {}
    const b = sum ? fila(68, ['A', 'C', 'E'], { B: 'Sumativa U' + u + (e.n > 1 ? ' (' + e.n + ')' : '') }, undefined, Fp, { k: 'evaluacion', ini: true }) : fila(37, ['C', 'E'], { A: 'Evaluación formativa ' + e.n, B: `Formativa ${e.n} U${u}` }, undefined, Fp, { k: 'evaluacion', ini: true })
    const p = sum ? 68 : 37
    fila(p + 1, ['C', 'E'], obs, undefined, Fp, { k: 'evaluacion' }); fila(p + 2, ['C', 'E'], {}, undefined, EF, { k: 'evaluacion' }); fila(p + 3, ['C', 'E'], {}, undefined, EF, { k: 'evaluacion' }); bloque(b, 4)
  }
  // Bloque del subtema: una fila por recurso y una más por su actividad; A/B combinadas. Estilo de A/B según la posición (17 primera, 18 intermedia, 19 última).
  const subtema = (s, k) => {
    const SIN = { id: '', titulo: '' }; const lista0 = (v) => (Array.isArray(v) ? v : [])
    const lineas = [...s.recursos.flatMap((r) => [{ r }, ...(r.actividad ? [{ a: r.actividad, r }] : []), ...(r.actividad?.calificable ? [{ rub: true, r }] : [])]),
      ...lista0(s.extras).flatMap((a) => [{ a, r: SIN }, ...(a.calificable ? [{ rub: true, r: SIN }] : [])])]
    const alto = Math.max(1, lineas.length); const inicio = n
    for (let i = 0; i < alto; i++) {
      const ab = i === 0 ? 17 : i === alto - 1 ? 19 : 18
      const l = lineas[i] || {}
      const poner = i === 0 ? { A: 'Subtema ' + k, B: s.nombre } : {}
      const meta = { k: 'subtema', ini: i === 0, numero: k, rec: l.r || { id: '', titulo: '' } }
      // rúbrica de la actividad calificable: rótulos fijos de la plantilla (fila 46); F (enlace) vacía
      if (l.rub) fila(46, [], { ...poner, D: 'Rúbica de actividad calificable', E: 'html' }, ab, [], { ...meta, rubrica: true, clase: 'rubrica' })
      else if (l.a) fila(l.a.categoria === 'Entregable' ? 22 : 19, [], { ...poner, C: l.a.tipo, D: l.a.categoria ? l.a.categoria + (l.a.calificable ? ' Calificable' : '') : '', ...(l.a.porcentaje ? { H: l.a.porcentaje } : {}), E: l.a.categoria === 'Entregable' ? 'html' : l.a.categoria ? 'h5p' : '' }, ab, l.a.categoria ? [] : ['D', 'E'], { ...meta, calificable: !!l.a.calificable, categoria: l.a.categoria, clase: l.a.categoria === 'Entregable' ? 'entregable' : 'actividad' })
      else if (l.r) fila(18, [], { ...poner, C: l.r.titulo, D: l.r.tipo, E: l.r.formatoMatriz || 'h5p' }, ab, undefined, { ...meta, clase: 'recurso' })
      else fila(17, [], poner, ab, undefined, meta)
    }
    bloque(inicio, alto)
  }
  for (const u of est.unidades) {
    const r = fila(13, ['C', 'E'], { A: 'Unidad ' + u.numero, B: u.nombre }, undefined, Fp, { k: 'unidad', numero: u.numero })
    fila(14, ['C', 'E'], u.presentacion ? { D: u.presentacion.tipo } : {}, undefined, Fp, { k: 'unidadPres' }); bloque(r, 2)
    // Las evaluaciones van tras el tema que cita el documento («Después de abordar…», el último); sin tema o «Al finalizar todos los temas»: al final de la unidad.
    const evs = u.evaluaciones || []; const numeros = u.temas.map((t) => t.numero)
    u.temas.forEach((t) => {
      fila(15, ['C', 'D', 'E'], { A: 'Tema ' + t.numero, B: t.nombre }, undefined, Fp, { k: 'tema', numero: t.numero })
      fila(16, ['A', 'D', 'E'], { F: 'Tema ' + t.numero })
      t.subtemas.forEach((s, k) => subtema(s, k + 1))
      evs.filter((e) => e.despues === t.numero).forEach((e) => evaluacion(e, u.numero))
    })
    evs.filter((e) => e.despues == null || !numeros.includes(e.despues)).forEach((e) => evaluacion(e, u.numero))
  }
  fila(131, ['A'])
  return { fijas, salida, combinadas, ultima: n - 1 }
}

export async function armarXlsx(plantilla, est) {
  const zip = await JSZip.loadAsync(plantilla)
  const { cabeza, filas, atrib, cola } = partirHoja(await zip.file(HOJA).async('string'))
  const { fijas, salida, combinadas, ultima } = construirFilas(filas, atrib, est)

  const hojaFilas = [...fijas.map((f) => (f.n === 12 ? conConfiguracion(f, 'Configuración') : f)), ...salida.map((f) => conConfiguracion(f, configDe(f)))].map((f) => xmlFila(f.n, f.celdas, f.atrib)).join('')
  // el rango de la validación se ajusta solo en la parte fija (cola), nunca sobre los textos del usuario
  // marcadores «Y<base>» → índices de los xf amarillos (orden de primera aparición: determinista)
  const st = await zip.file(ESTILOS).async('string')
  const nBase = xfsDe(seccion(st, 'cellXfs')).length
  const bases = []
  const filasXml = hojaFilas.replace(/ s="Y(\d+)"/g, (_, b) => { if (!bases.includes(b)) bases.push(b); return ` s="${nBase + bases.indexOf(b)}"` })
  let xml = conCols(cabeza) + filasXml + cola.replace(/I13:I\d+/, 'J13:J' + ultima)
  xml = xml.replace(/<mergeCells count="\d+">[\s\S]*?<\/mergeCells>/, `<mergeCells count="${combinadas.length}">${combinadas.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>`)
    .replace(/<hyperlinks>[\s\S]*?<\/hyperlinks>/, '') // apuntaban a archivos de ejemplo en celdas que ya no tienen esos datos
  zip.file(HOJA, xml, { date: zip.file(HOJA).date, createFolders: false })
  zip.file(ESTILOS, estilosConAmarillo(st, bases.map(Number)), { date: zip.file(ESTILOS).date, createFolders: false })
  const rels = await zip.file(RELS).async('string')
  zip.file(RELS, rels.replace(/<Relationship [^>]*\/relationships\/hyperlink"[^>]*\/>/g, ''), { date: zip.file(RELS).date, createFolders: false })
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 6 } })
}

async function textosCompartidos(zip) {
  const f = zip.file('xl/sharedStrings.xml')
  if (!f) return []
  return [...(await f.async('string')).matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => decodificar([...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((x) => x[1]).join('')))
}

function valorInterior(t, dentro, ss) {
  if (t === 's') return ss[Number((/<v>(\d+)<\/v>/.exec(dentro) || [])[1])] ?? ''
  if (t === 'inlineStr') return decodificar([...dentro.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((x) => x[1]).join(''))
  return decodificar((/<v>([\s\S]*?)<\/v>/.exec(dentro) || [])[1] || '')
}

// Todas las celdas con valor de «Hoja 1»: [{ ref, col, fila, valor }].
export async function leerCeldas(buffer) {
  const zip = await JSZip.loadAsync(buffer)
  const ss = await textosCompartidos(zip)
  const xml = await zip.file(HOJA).async('string')
  const out = []
  for (const m of xml.slice(xml.indexOf('<sheetData>'), xml.indexOf('</sheetData>')).matchAll(/<c r="([A-Z]+)(\d+)"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
    const valor = valorInterior((/ t="(\w+)"/.exec(m[3]) || [])[1], m[4] || '', ss)
    if (valor !== '') out.push({ ref: m[1] + m[2], col: m[1], fila: Number(m[2]), valor })
  }
  return out
}

const TAMANO_BLOQUE = [[/^Unidad \d+$/, 2], [/^Evaluación /, 4]] // el bloque de un subtema mide lo que sus recursos: llega hasta el siguiente rótulo de la columna A
const normal = (v) => v.replace(/\d+$/, '1')

// styles.xml solo puede ser la plantilla más UN relleno amarillo y xf clonados de los originales con ese relleno (originales intactos y en su orden).
function problemasEstilos(pt, gn) {
  try {
    if (pt === gn) return []
    const fp = seccion(pt, 'fills'); const fg = seccion(gn, 'fills'); const cp = seccion(pt, 'cellXfs'); const cg = seccion(gn, 'cellXfs')
    const nf = Number(/count="(\d+)"/.exec(fp)[1]); const xp = xfsDe(cp); const xg = xfsDe(cg)
    const fillsOk = fg === fp.replace(/count="\d+"/, `count="${nf + 1}"`).replace('</fills>', `<fill><patternFill patternType="solid"><fgColor rgb="${AMARILLO}"/><bgColor rgb="${AMARILLO}"/></patternFill></fill></fills>`)
    const extra = xg.slice(xp.length)
    const xfOk = Number(/count="(\d+)"/.exec(cg)[1]) === xg.length && xg.slice(0, xp.length).every((x, i) => x === xp[i]) && extra.every((x) => xp.some((o) => clonAmarillo(o, nf) === x))
    const resto = gn.replace(fg, fp).replace(cg, cp) === pt // fonts, borders, estilos de celda, dxfs y demás: idénticos
    return fillsOk && xfOk && resto ? [] : ['Parte alterada: ' + ESTILOS + ' (no es la plantilla más el relleno amarillo).']
  } catch { return ['Parte alterada: ' + ESTILOS + ' (ilegible).'] }
}

// Celdas de la hoja pintadas con el relleno amarillo (los xf añadidos al final de cellXfs).
export async function contarAmarillas(buffer) {
  const zip = await JSZip.loadAsync(buffer)
  const st = await zip.file(ESTILOS).async('string')
  const rellenos = seccion(st, 'fills').split('<fill>').slice(1).map((f) => f.includes(AMARILLO))
  const amarillo = new Set(xfsDe(seccion(st, 'cellXfs')).flatMap((x, i) => (rellenos[Number(/fillId="(\d+)"/.exec(x)[1])] ? [String(i)] : [])))
  const xml = await zip.file(HOJA).async('string')
  return [...xml.matchAll(/<c r="[A-Z]+\d+" s="(\d+)"/g)].filter((m) => amarillo.has(m[1])).length
}

// Compara lo generado contra la plantilla: partes del zip, rótulos fijos, etiquetas estructurales y combinaciones.
export async function auditarXlsx(plantilla, generado) {
  const detalle = []
  const pt = await JSZip.loadAsync(plantilla); const gn = await JSZip.loadAsync(generado)
  const nombres = (z) => Object.keys(z.files).sort().join('|')
  if (nombres(pt) !== nombres(gn)) detalle.push('Las partes del archivo no coinciden con las de la plantilla.')
  for (const n of Object.keys(pt.files)) {
    if (n === HOJA || n === RELS || n === ESTILOS || !gn.file(n)) continue
    const a = Buffer.from(await pt.file(n).async('uint8array')); const b = Buffer.from(await gn.file(n).async('uint8array'))
    if (!a.equals(b)) detalle.push('Parte alterada: ' + n)
  }
  detalle.push(...problemasEstilos(await pt.file(ESTILOS).async('string'), await gn.file(ESTILOS).async('string')))
  const hp = await pt.file(HOJA).async('string'); const hg = await gn.file(HOJA).async('string')
  if (conCols(hp.slice(0, hp.indexOf('<sheetData>'))) !== hg.slice(0, hg.indexOf('<sheetData>'))) detalle.push('Cambió la cabecera de la hoja (columnas, vista o formato).')
  if (!hg.includes('<drawing r:id="rId66"/>')) detalle.push('Falta el dibujo de la hoja.')
  const relsNoEnlace = (s) => (s.match(/<Relationship [^>]*>/g) || []).filter((r) => !/\/hyperlink"/.test(r)).join('')
  if (relsNoEnlace(await pt.file(RELS).async('string')) !== relsNoEnlace(await gn.file(RELS).async('string'))) detalle.push('Cambiaron las relaciones de la hoja.')

  const cp = await leerCeldas(plantilla); const cg = await leerCeldas(generado)
  const vp = new Map(cp.map((c) => [c.ref, c.valor])); const vg = new Map(cg.map((c) => [c.ref, c.valor]))
  const fijas = ['A1', 'A2', 'A3', 'C3', 'D3', 'A4', 'B4', 'F4', 'A5', ...Array.from({ length: 7 }, (_, i) => 'B' + (5 + i))]
  for (const r of fijas) if (vp.get(r) !== vg.get(r)) detalle.push(`Rótulo distinto en ${r}: «${vg.get(r) ?? ''}» en vez de «${vp.get(r) ?? ''}».`)
  // encabezado de la tabla: el de la plantilla con «Configuración» insertada como E (lo de E en adelante, una columna a la derecha)
  for (const l of LETRAS) { const g = numCol(l) >= 5 ? letra(numCol(l) + 1) : l; if (vp.get(l + '12') !== vg.get(g + '12')) detalle.push(`Rótulo distinto en ${g}12: «${vg.get(g + '12') ?? ''}» en vez de «${vp.get(l + '12') ?? ''}».`) }
  const cab = ['Microlearning', 'Video académico', 'Podcast', 'Total videos y audio']
  cab.forEach((t, i) => { if (vg.get('GHIJ'[i] + '1') !== t) detalle.push(`Cuadro de videos y audio: falta el título «${t}» en ${'GHIJ'[i]}1.`) })
  const cu = ['G', 'H', 'I', 'J'].map((l) => Number(vg.get(l + '2')))
  if (!cu.every((n) => Number.isInteger(n) && n >= 0) || cu[0] + cu[1] + cu[2] !== cu[3]) detalle.push('Cuadro de videos y audio: cuentas no válidas en G2:J2.')
  if (vg.get('E12') !== 'Configuración') detalle.push('Falta el encabezado «Configuración» en E12.')
  const conocidos = new Set(cp.map((c) => c.valor))
  // Filas con datos de los guiones (recursos, actividades y presentación de la unidad): C, D y F son literales de los datos; el resto (A y E) sí debe ser de la plantilla.
  const filasA = cg.filter((c) => c.col === 'A' && c.fila >= 13).sort((a, b) => a.fila - b.fila)
  const datosDe = new Set()
  let dentro = false
  for (let f = 13; f <= Math.max(13, ...cg.map((c) => c.fila)); f++) {
    const a = vg.get('A' + f)
    if (a) dentro = /^Subtema \d+$/.test(a)
    if (dentro || vg.get('C' + f) === 'Presentación de la unidad') datosDe.add(f)
  }
  for (const c0 of cg.filter((x) => x.fila >= 13)) {
    if (c0.col === 'B') continue // nombres de unidad, tema y subtema: literales de los datos
    if (c0.col === 'E') { if (!/^(Actividad|Entregable)( calificable)?$/.test(c0.valor)) detalle.push(`Configuración inesperada en ${c0.ref}: «${c0.valor}».`); continue }
    const c = numCol(c0.col) > 5 ? { ...c0, col: letra(numCol(c0.col) - 1), ref: c0.ref } : c0 // las demás columnas, con su letra de la plantilla
    if (c.col === 'H' && /^\d+(,\d+)? %$/.test(c.valor)) continue // porcentaje en Observaciones (H del modelo)
    if (!['A', 'C', 'D', 'E', 'F'].includes(c.col)) detalle.push(`Valor inesperado en ${c.ref}: «${c.valor}».`)
    else if (datosDe.has(c.fila) && ['C', 'D', 'F'].includes(c.col)) continue
    else if (datosDe.has(c.fila) && c.col === 'E' && ['Video', 'Audio', 'HTML'].includes(c.valor)) continue // formato de un recurso: tipo de producción del catálogo
    else if (!conocidos.has(['A', 'F'].includes(c.col) ? normal(c.valor) : c.valor)) detalle.push(`Etiqueta que no está en la plantilla en ${c.ref}: «${c.valor}».`)
  }
  const combinadas = [...hg.matchAll(/<mergeCell ref="([^"]+)"/g)].map((m) => m[1])
  if (!combinadas.includes('A5:A11')) detalle.push('Falta la combinación A5:A11 de la presentación del curso.')
  for (const m of combinadas) {
    const x = /^([AB])(\d+):([AB])(\d+)$/.exec(m)
    if (m === 'A5:A11') continue
    if (!x || x[1] !== x[3]) { detalle.push('Combinación fuera del patrón de la plantilla: ' + m); continue }
    const etiqueta = vg.get('A' + x[2]) || ''; const alto = Number(x[4]) - Number(x[2]) + 1
    const sig = filasA.find((c) => c.fila > Number(x[2]))
    const esperado = /^Subtema \d+$/.test(etiqueta) ? (sig ? sig.fila - Number(x[2]) : alto) : (TAMANO_BLOQUE.find(([re]) => re.test(etiqueta)) || [])[1]
    if (esperado !== alto) detalle.push(`Combinación ${m} no corresponde al bloque «${etiqueta}».`)
    if (!combinadas.includes((x[1] === 'A' ? 'B' : 'A') + x[2] + ':' + (x[1] === 'A' ? 'B' : 'A') + x[4])) detalle.push(`Combinación ${m} sin su pareja A/B.`)
  }
  return { diferencias: detalle.length, detalle }
}

// Vista de la matriz para la plataforma: sale del MISMO modelo de filas que el xlsx (construirFilas), así que cada texto y cada «pendiente» (celda en amarillo) coinciden con el archivo.
// `pendiente` de una fila = alguna de sus celdas C, E o F va en amarillo (en las filas de banner, intro y evaluación es el enlace, que siempre falta).
export async function estructuraVisual(plantilla, est) {
  const zip = await JSZip.loadAsync(plantilla)
  const ss = await textosCompartidos(zip)
  const { filas, atrib } = partirHoja(await zip.file(HOJA).async('string'))
  const { fijas, salida } = construirFilas(filas, atrib, est)
  const v = (f, col) => { const c = f.celdas.find((x) => x.col === col); return !c ? '' : c.texto !== undefined ? c.texto : valorInterior(c.t, c.interior, ss) }
  const pend = (f) => f.celdas.some((c) => c.amarilla && ['C', 'E', 'F'].includes(c.col))

  const unidades = []; let u = null; let t = null; let s = null
  for (const f of salida) {
    const m = f.meta || {}
    if (m.k === 'unidad') { u = { numero: m.numero, nombre: v(f, 'B'), banner: { configuracion: '', formato: v(f, 'E'), pendiente: pend(f) }, presentacion: null, items: [] }; unidades.push(u); t = s = null }
    else if (m.k === 'unidadPres') u.presentacion = { tipo: v(f, 'D'), configuracion: '', formato: v(f, 'E'), archivo: v(f, 'F'), esUrl: !!m.esUrl, pendiente: pend(f) }
    else if (m.k === 'tema') { t = { clase: 'tema', numero: m.numero, nombre: v(f, 'B'), intro: { tipo: v(f, 'C'), configuracion: '', formato: v(f, 'E'), pendiente: pend(f) }, subtemas: [] }; u.items.push(t); s = null }
    else if (m.k === 'subtema') {
      if (m.ini) { s = { numero: m.numero, nombre: v(f, 'B'), filas: [] }; t.subtemas.push(s) }
      if (m.clase) s.filas.push({ clase: m.clase, codigo: m.rubrica ? '' : m.rec.id, titulo: m.rubrica ? '' : m.rec.titulo, tipo: m.clase === 'recurso' || m.rubrica ? v(f, 'D') : v(f, 'D') || v(f, 'C'), configuracion: configDe(f), formato: v(f, 'E'), archivo: v(f, 'F'), esUrl: !!m.esUrl, pendiente: pend(f), porcentaje: v(f, 'H'), ...(m.clase === 'recurso' ? { videoAudio: m.rec.videoAudio || '' } : {}), ...(m.clase === 'actividad' || m.clase === 'entregable' ? { calificable: !!m.calificable, tipoActividad: v(f, 'C') } : {}) })
    } else if (m.k === 'evaluacion') {
      if (m.ini) u.items.push({ clase: 'evaluacion', rotulo: v(f, 'A'), nombre: v(f, 'B'), filas: [] })
      u.items[u.items.length - 1].filas.push({ rotulo: v(f, 'C'), configuracion: '', formato: v(f, 'E'), porcentaje: v(f, 'H'), pendiente: pend(f) })
    }
  }
  const todas = unidades.flatMap((x) => x.items.filter((i) => i.clase === 'tema').flatMap((i) => i.subtemas.flatMap((y) => y.filas)))
  const n = (clase, xs = todas) => xs.filter((r) => r.clase === clase).length
  const contar = (xs, k) => [...xs.reduce((mp, x) => mp.set(x, (mp.get(x) || 0) + 1), new Map())].map(([a, c]) => ({ [k]: a, n: c })).sort((a, b) => b.n - a.n || a[k].localeCompare(b[k], 'es'))
  const celdas = [...fijas, ...salida].flatMap((f) => f.celdas.map((c) => ({ ...c, valor: v(f, c.col) })))
  return {
    nombre: est.asignatura, nivel: est.nivel, programa: est.programa, asignatura: est.asignatura,
    presentacionCurso: fijas.filter((f) => f.meta?.k === 'presentacionCurso').map((f) => ({ nombre: v(f, 'B'), archivo: v(f, 'C'), pendiente: pend(f) })),
    unidades,
    estadisticas: {
      totales: {
        unidades: unidades.length, temas: unidades.reduce((a, x) => a + x.items.filter((i) => i.clase === 'tema').length, 0),
        subtemas: unidades.reduce((a, x) => a + x.items.reduce((b, i) => b + (i.subtemas?.length || 0), 0), 0),
        recursos: n('recurso'), actividades: n('actividad'), entregables: n('entregable'), evaluaciones: unidades.reduce((a, x) => a + x.items.filter((i) => i.clase === 'evaluacion').length, 0)
      },
      porTipo: contar(todas.filter((r) => r.clase === 'recurso' && r.tipo).map((r) => r.tipo), 'tipo'),
      porFormato: contar(todas.map((r) => r.formato).filter(Boolean), 'formato'),
      porTema: unidades.flatMap((x) => x.items.filter((i) => i.clase === 'tema').map((i) => { const fs = i.subtemas.flatMap((y) => y.filas); return { unidad: x.numero, tema: i.numero, nombre: i.nombre, recursos: n('recurso', fs), actividades: n('actividad', fs), entregables: n('entregable', fs) } })),
      completitud: { llenas: celdas.filter((c) => c.valor !== '').length, porCompletar: celdas.filter((c) => c.amarilla).length }
    }
  }
}
