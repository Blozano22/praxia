// «Matriz del aula»: estructura literal desde los datos del curso, xlsx armado sobre la plantilla oficial (sin IA, sin inventar),
// auditoría contra la plantilla y rutas de resumen/descarga (sesión, permiso, RLS).
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import JSZip from 'jszip'
import EmbeddedPostgres from 'embedded-postgres'
import pg from 'pg'
import { extraerEstructura, emparejarTipo, urlEnlace } from '../src/matriz-aula/estructura.js'
import { armarXlsx, auditarXlsx, leerCeldas } from '../src/matriz-aula/xlsx.js'
import { generarEstructura, generarMatriz, nombreArchivo, RUTA_PLANTILLA } from '../src/matriz-aula/generador.js'

const aqui = path.dirname(fileURLToPath(import.meta.url))
const MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
const referencia = path.join(aqui, '..', '..', '.claude', 'agents', 'referencia', 'Arquitectura del aula - plantilla.xlsx')
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex')
const plantilla = () => fs.readFileSync(RUTA_PLANTILLA)

const datos = () => ({
  id: 'c1', curso: 'Fundamentos de Administración', programa: 'Gestión del Servicio de Policía',
  syllabus: { documentos: [
    { unidad: 1, nombre: 'Fundamentos administrativos', url: 'https://docs.google.com/document/d/x', temas: [{ n: 1, nombre: 'Administración pública' }, { n: 2, nombre: 'Proceso administrativo' }] },
    { unidad: 2, nombre: 'Administración estratégica', url: '', temas: [] }
  ] },
  temas: { 2: { 1: { nombre: 'Diagnóstico estratégico', info: {} } } },
  guionesUnidad: { 1: { archivos: [{ tema: 1, nombre_tema: 'Administración y gestión', info: { nivel: 'Tecnología' } }] } }
})
const rotulos = (celdas) => celdas.filter((c) => c.valor !== '')
const col = (celdas, letra) => celdas.filter((c) => c.col === letra && c.fila >= 13).map((c) => c.valor)

test('la plantilla de servidor/recursos es idéntica (hash) a la de referencia del subagente', { skip: !fs.existsSync(referencia) && '.claude/ no se versiona: la copia de referencia solo existe en la máquina local' }, () => {
  assert.equal(sha(plantilla()), sha(fs.readFileSync(referencia)))
})

test('estructura: nombres literales, el tema editado manda y no se inventan subtemas', () => {
  const e = extraerEstructura(datos(), { correo: 'ana@u.co' })
  assert.deepEqual(e.unidades.map((u) => [u.numero, u.nombre]), [[1, 'Fundamentos administrativos'], [2, 'Administración estratégica']])
  assert.deepEqual(e.unidades[0].temas.map((t) => [t.numero, t.nombre]), [[1, 'Administración pública'], [2, 'Proceso administrativo']])
  assert.equal(e.unidades[1].temas[0].nombre, 'Diagnóstico estratégico') // solo estaba en datos.temas
  assert.ok(e.unidades.every((u) => u.temas.every((t) => t.subtemas.length === 0)))
  assert.deepEqual(e.conteo, { unidades: 2, temas: 3, subtemas: 0, recursos: 0, actividades: 0 })
  assert.equal(e.nivel, 'Tecnología'); assert.equal(e.asignatura, 'Fundamentos de Administración')
  assert.ok(e.pendientes.some((p) => /subtemas/i.test(p)))
})

test('estructura: subtemas solo si vienen explícitos; entrada vacía o rara no rompe', () => {
  const d = datos(); d.syllabus.documentos[0].temas[0].subtemas = ['Concepto', { nombre: 'Finalidad' }, '', null]
  const e = extraerEstructura(d, {})
  assert.deepEqual(e.unidades[0].temas[0].subtemas.map((x) => x.nombre), ['Concepto', 'Finalidad'])
  assert.equal(e.conteo.subtemas, 2)
  for (const raro of [null, undefined, {}, 5, { syllabus: { documentos: 'x' }, temas: [], guionesUnidad: 7 }]) {
    const v = extraerEstructura(raro, {}); assert.equal(v.conteo.unidades, 0); assert.ok(v.pendientes.length > 0)
  }
})

test('xlsx: conserva los rótulos exactos de la plantilla (faltas y espacios finales) y la hoja «Hoja 1»', async () => {
  const { archivo } = await generarMatriz({ datos: datos(), correo: 'ana@u.co', plantilla: plantilla() })
  const z = await JSZip.loadAsync(archivo)
  assert.match(await z.file('xl/workbook.xml').async('string'), /name="Hoja 1"/)
  const c = await leerCeldas(archivo)
  const v = (ref) => (c.find((x) => x.ref === ref) || {}).valor
  assert.equal(v('A1'), 'Nivel '); assert.equal(v('A4'), 'Crapeta del curso '); assert.equal(v('B4'), 'Piloto '); assert.equal(v('F4'), 'Estado')
  assert.equal(v('B5'), 'Miniatura'); assert.equal(v('B9'), 'Presentación del experto '); assert.equal(v('B10'), 'Foro de presentación ')
  assert.deepEqual(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'].map((l) => v(l + '12')),
    ['Concepto', 'Nombre', 'Recurso', 'Tipo de recurso', 'Formato', 'Enlace', 'Responsable', 'Observaciones', 'Estado ', 'Responsable'])
  assert.equal(v('B1'), 'Tecnología'); assert.equal(v('B2'), 'Gestión del Servicio de Policía'); assert.equal(v('B3'), 'Fundamentos de Administración')
  assert.equal(v('E3'), 'ana@u.co') // correo del usuario que genera
})

test('xlsx: sin datos de ejemplo de la plantilla (nada de «Cargado», responsables ni enlaces) y sin subtemas inventados', async () => {
  const { archivo } = await generarMatriz({ datos: datos(), correo: 'ana@u.co', plantilla: plantilla() })
  const c = rotulos(await leerCeldas(archivo))
  const texto = c.map((x) => x.valor).join('\n')
  for (const ajeno of ['Cargado', 'Erick', 'rmorales', 'drive.google.com', 'MINIATURA.png', 'Banco de preguntas ·']) assert.ok(!texto.includes(ajeno), ajeno)
  assert.ok(!c.some((x) => /^Subtema \d+$/.test(x.valor))) // los datos no traen subtemas
  assert.deepEqual(col(c, 'A').filter((x) => /^(Unidad|Tema) \d+$/.test(x)), ['Unidad 1', 'Tema 1', 'Tema 2', 'Unidad 2', 'Tema 1'])
  assert.ok(col(c, 'B').includes('Fundamentos administrativos')); assert.ok(col(c, 'B').includes('Diagnóstico estratégico'))
})

test('xlsx: un subtema explícito sin recursos ocupa una fila (sin combinar); con recursos, su bloque A/B va combinado', async () => {
  const d = datos(); d.syllabus.documentos[0].temas[0].subtemas = ['Concepto', 'Finalidad']
  const { archivo, conteo } = await generarMatriz({ datos: d, correo: 'a@b.co', plantilla: plantilla() })
  assert.equal(conteo.subtemas, 2)
  const z = await JSZip.loadAsync(archivo)
  const xml = await z.file('xl/worksheets/sheet1.xml').async('string')
  const celdas = await leerCeldas(archivo)
  const filas = celdas.filter((x) => /^Subtema \d+$/.test(x.valor)).map((x) => x.fila)
  assert.equal(filas.length, 2)
  for (const f of filas) assert.ok(!xml.includes(`<mergeCell ref="A${f}:`)) // una sola fila: no se combina
  assert.ok(xml.includes('<mergeCell ref="A5:A11"/>'))
})

test('preserva el zip: todas las partes salvo la hoja (y sus relaciones) quedan byte a byte idénticas', async () => {
  const { archivo } = await generarMatriz({ datos: datos(), correo: 'a@b.co', plantilla: plantilla() })
  const a = await JSZip.loadAsync(plantilla()); const b = await JSZip.loadAsync(archivo)
  assert.deepEqual(Object.keys(b.files).sort(), Object.keys(a.files).sort())
  for (const n of Object.keys(a.files)) {
    if (n === 'xl/worksheets/sheet1.xml' || n === 'xl/worksheets/_rels/sheet1.xml.rels' || n === 'xl/styles.xml') continue
    assert.ok(Buffer.from(await a.file(n).async('uint8array')).equals(Buffer.from(await b.file(n).async('uint8array'))), n)
  }
  const rels = await b.file('xl/worksheets/_rels/sheet1.xml.rels').async('string')
  assert.ok(rels.includes('drawing1.xml')); assert.ok(!rels.includes('drive.google.com')) // el dibujo se conserva; los enlaces de ejemplo no
})

test('generación determinista: misma entrada, mismo archivo', async () => {
  const x = await generarMatriz({ datos: datos(), correo: 'a@b.co', plantilla: plantilla() })
  const y = await generarMatriz({ datos: datos(), correo: 'a@b.co', plantilla: plantilla() })
  assert.equal(sha(x.archivo), sha(y.archivo))
})

test('auditoría: cero diferencias en lo generado y detecta rótulos cambiados, partes alteradas y combinaciones raras', async () => {
  const bueno = await generarMatriz({ datos: datos(), correo: 'a@b.co', plantilla: plantilla() })
  assert.deepEqual(bueno.auditoria, { diferencias: 0, detalle: [] })
  const z = await JSZip.loadAsync(bueno.archivo)
  let xml = await z.file('xl/worksheets/sheet1.xml').async('string')
  const hojaMala = async (nuevo, otras = {}) => { const m = await JSZip.loadAsync(bueno.archivo); m.file('xl/worksheets/sheet1.xml', nuevo); for (const [k, v] of Object.entries(otras)) m.file(k, v); return m.generateAsync({ type: 'nodebuffer' }) }
  const ss = (await z.file('xl/sharedStrings.xml').async('string'))
  // rótulo de encabezado corregido «por error»: «Estado » sin el espacio final
  const mal1 = await auditarXlsx(plantilla(), await hojaMala(xml, { 'xl/sharedStrings.xml': ss.replace('Estado </t>', 'Estado</t>') }))
  assert.ok(mal1.diferencias > 0); assert.ok(mal1.detalle.some((d) => /sharedStrings|Estado/.test(d)))
  // combinación inesperada
  const mal2 = await auditarXlsx(plantilla(), await hojaMala(xml.replace('<mergeCells count="', '<mergeCells count="1').replace('</mergeCells>', '<mergeCell ref="C20:C22"/></mergeCells>')))
  assert.ok(mal2.diferencias > 0)
  // parte del zip alterada
  const mal3 = await auditarXlsx(plantilla(), await hojaMala(xml, { 'xl/styles.xml': 'x' }))
  assert.ok(mal3.detalle.some((d) => /styles/.test(d)))
})

test('nombre de archivo saneado', () => {
  assert.equal(nombreArchivo('Fundamentos de Administración'), 'Arquitectura del aula - Fundamentos de Administración.xlsx')
  const n = nombreArchivo('../..\\evil/"a":b*c?<d>|\r\n  x ')
  assert.ok(!/[\\/:*?"<>|\r\n]/.test(n)); assert.ok(n.startsWith('Arquitectura del aula - ') && n.endsWith('.xlsx')); assert.ok(!n.includes('..'))
  assert.equal(nombreArchivo(''), 'Arquitectura del aula - curso.xlsx'); assert.equal(nombreArchivo(null), 'Arquitectura del aula - curso.xlsx')
  assert.ok(nombreArchivo('x'.repeat(500)).length < 140)
})

test('armarXlsx con estructura vacía no rompe y deja la hoja legible', async () => {
  const buf = await armarXlsx(plantilla(), extraerEstructura({}, {}))
  assert.equal((await auditarXlsx(plantilla(), buf)).diferencias, 0)
  assert.ok((await leerCeldas(buf)).some((c) => c.valor === 'Concepto'))
})

// ---------------- datos reales de guiones: subtemas, recursos, actividades ----------------
const rec = (id, titulo, formato, subtema, actividad = null, extra = {}) => ({ id, titulo, formato, actividad, contenido: [{ rotulo: 'Subtema', texto: subtema }, { rotulo: 'Texto', texto: 'x' }, { rotulo: 'Enlace de visualización', texto: 'https://proyectos.americana.edu.co/plantillas/ver/' + id + '\nNota: Este enlace muestra una plantilla preliminar.' }], ...extra })
const info = { nivel: 'Tecnológico', programa: 'Tecnología en Gestión del Servicio de Policía', asignatura: 'Fundamentos de Administración' }
const archivo = (u, t, nombre_tema, recursos, pres = true) => ({ tema: t, nombre_tema, nombre: `Guion_U${u}_T${t}`, info, guion: { presentacion: pres ? { id: `U${u}-PRES`, titulo: 'Presentación U' + u, formato: 'Diapositivas de presentación de la unidad', contenido: [{ rotulo: 'Enlace de visualización', texto: `https://proyectos.americana.edu.co/plantillas/ver/pres-${u} Nota: preliminar.` }] } : null, recursos } })
const datosGuion = () => ({
  id: 'g1', curso: 'Syllabus Fundamentos Administración.', programa: 'Sin programa', info: { nivel: 'Especialización' },
  syllabus: { documentos: [{ unidad: 1, nombre: 'Fundamentos administrativos' }, { unidad: 2, nombre: 'Estrategia' }] },
  guionesUnidad: {
    1: { archivos: [
      archivo(1, 1, '1. Administración y gestión del servicio público', [
        rec('U1-T1-R1', 'Fundamentos y características de la administración pública', 'Boletín técnico especializado', '1. Concepto, finalidad y características'),
        rec('U1-T1-R2', 'Componentes de la administración', 'Infografía interactiva', '1. Concepto, finalidad y características', 'Tipo de actividad: Análisis de una noticia\nIndicación: lee', { actividad_plantilla: 'act-g-01-tec-c-v1' }),
        rec('U1-T1-R3', 'Función administrativa y valor público', 'Acordeón', '2. Relación entre función y servicio', 'Tipo de actividad: Estudio de caso\nIndicación: x', { actividad_plantilla: 'act-g-08-tec-c-v1' }),
        rec('U1-T1-R4', 'Ficha raro', 'Formato inexistente', '2. Relación entre función y servicio')
      ]),
      archivo(1, 2, '2. Proceso administrativo', [rec('U1-T2-R1', 'Planeación', 'Lectura fundamental diagramada', '1. Planeación', 'Tipo de actividad: Emparejamiento')], false),
      archivo(1, 3, '3. Organización', []), archivo(1, 4, '4. Recursos', [rec('U1-T4-R1', 'Humanos', 'Ficha técnica interactiva', '1. Humanos')])
    ] }
  }
})
const celdasDe = async (d) => { const g = await generarMatriz({ datos: d, correo: 'a@b.co', plantilla: plantilla() }); return { g, celdas: await leerCeldas(g.archivo), xml: await (await JSZip.loadAsync(g.archivo)).file('xl/worksheets/sheet1.xml').async('string') } }
const val = (celdas, ref) => (celdas.find((c) => c.ref === ref) || {}).valor

test('estructura real: nivel/programa/asignatura de los guiones, nunca «Sin programa»; numeración quitada; recursos agrupados por subtema', () => {
  const e = extraerEstructura(datosGuion(), { tiposPlantilla: ['Boletines técnicos especializados', 'Infografías interactivas', 'Acordeones', 'Lecturas fundamentales diagramadas', 'Ficha técnicas interactivas', 'Diapositivas de presentación', 'Infografía'] })
  assert.deepEqual([e.nivel, e.programa, e.asignatura], ['Tecnológico', 'Tecnología en Gestión del Servicio de Policía', 'Fundamentos de Administración'])
  const t1 = e.unidades[0].temas[0]
  assert.equal(t1.nombre, 'Administración y gestión del servicio público')
  assert.deepEqual(t1.subtemas.map((s) => [s.nombre, s.recursos.length]), [['Concepto, finalidad y características', 2], ['Relación entre función y servicio', 2]])
  assert.deepEqual(t1.subtemas[0].recursos.map((r) => r.tipo), ['Boletines técnicos especializados', 'Infografías interactivas'])
  assert.equal(t1.subtemas[1].recursos[1].tipo, 'Formato inexistente') // sin equivalente: literal del guion
  assert.equal(t1.subtemas[0].recursos[0].archivo, 'https://proyectos.americana.edu.co/plantillas/ver/U1-T1-R1') // URL del guion; sin ella, la función canónica de descargas
  assert.deepEqual(t1.subtemas[0].recursos[1].actividad, { tipo: 'Análisis de una noticia', categoria: 'Actividad', archivo: 'https://proyectos.americana.edu.co/plantillas/ver/U1-T1-R2' })
  assert.deepEqual(t1.subtemas[1].recursos[0].actividad, { tipo: 'Estudio de caso', categoria: 'Entregable', archivo: 'https://proyectos.americana.edu.co/plantillas/ver/U1-T1-R3' })
  assert.equal(e.unidades[0].presentacion.tipo, 'Diapositivas de presentación'); assert.equal(e.unidades[0].presentacion.archivo, 'https://proyectos.americana.edu.co/plantillas/ver/pres-1')
  assert.deepEqual(e.conteo, { unidades: 2, temas: 4, subtemas: 4, recursos: 6, actividades: 3 })
  assert.equal(e.unidades[0].temas[1].subtemas[0].recursos[0].actividad.categoria, '') // sin plantilla de actividad no se decide
})

test('emparejarTipo: singular/plural y tildes; prefijo solo si se pide; sin coincidencia = vacío', () => {
  const cat = ['Boletines técnicos especializados', 'Acordeones', 'Infografía', 'Diapositivas de presentación']
  assert.equal(emparejarTipo('Boletín técnico especializado', cat), 'Boletines técnicos especializados')
  assert.equal(emparejarTipo('acordeón', cat), 'Acordeones')
  assert.equal(emparejarTipo('Infografía animada', cat), '') // no es la misma cosa
  assert.equal(emparejarTipo('Diapositivas de presentación de la unidad', cat), '')
  assert.equal(emparejarTipo('Diapositivas de presentación de la unidad', cat, { prefijo: true }), 'Diapositivas de presentación')
  assert.equal(emparejarTipo('', cat), ''); assert.equal(emparejarTipo(null, cat), '')
})

test('pendientes: compactos (≤12 ítems de ≤140 caracteres), agrupados y sin repetir por fila', () => {
  const e = extraerEstructura(datosGuion(), {})
  assert.ok(e.pendientes.length <= 12 && e.pendientes.every((p) => p.length <= 140))
  assert.ok(e.pendientes.some((p) => /Subtemas ausentes.*U1-T3/.test(p)))
  assert.equal(e.pendientes.filter((p) => /Subtemas ausentes/.test(p)).length, 1)
  const grande = datosGuion(); grande.guionesUnidad[1].archivos = Array.from({ length: 40 }, (_, i) => archivo(1, i + 1, 'T' + i, [rec('U1-T' + (i + 1) + '-R1', 't', 'Raro ' + i, '1. s')]))
  const g = extraerEstructura(grande, {})
  assert.ok(g.pendientes.length <= 12 && g.pendientes.every((p) => p.length <= 140))
})

test('xlsx con guiones: bloques del tamaño real, columnas C/D/E/F y evaluación formativa 1 tras ⌈n/2⌉ temas', async () => {
  const { g, celdas, xml } = await celdasDe(datosGuion())
  assert.deepEqual(g.auditoria, { diferencias: 0, detalle: [] })
  assert.equal(val(celdas, 'B1'), 'Tecnológico'); assert.equal(val(celdas, 'B2'), 'Tecnología en Gestión del Servicio de Policía'); assert.equal(val(celdas, 'B3'), 'Fundamentos de Administración')
  assert.ok(!celdas.some((c) => c.valor === 'Sin programa'))
  assert.equal(g.nombre, 'Arquitectura del aula - Fundamentos de Administración.xlsx')
  const fila = (a) => celdas.find((c) => c.col === 'A' && c.valor === a)
  const s1 = fila('Subtema 1').fila // U1-T1 subtema 1: boletín, infografía, actividad = 3 filas
  assert.deepEqual(['B', 'C', 'D', 'E'].map((l) => val(celdas, l + s1)), ['Concepto, finalidad y características', undefined, 'Boletines técnicos especializados', 'h5p'])
  assert.equal(val(celdas, 'F' + s1), 'https://proyectos.americana.edu.co/plantillas/ver/U1-T1-R1')
  assert.deepEqual(['C', 'D', 'E', 'F'].map((l) => val(celdas, l + (s1 + 2))), ['Análisis de una noticia', 'Actividad', 'h5p', 'https://proyectos.americana.edu.co/plantillas/ver/U1-T1-R2'])
  assert.ok(xml.includes(`<mergeCell ref="A${s1}:A${s1 + 2}"/>`) && xml.includes(`<mergeCell ref="B${s1}:B${s1 + 2}"/>`))
  const s2 = s1 + 3 // 2 filas: acordeón + entregable + ficha raro = 3 filas (acordeón, entregable, raro)
  assert.deepEqual(['C', 'D', 'E'].map((l) => val(celdas, l + (s2 + 1))), ['Estudio de caso', 'Entregable', 'html'])
  assert.equal(val(celdas, 'F' + (s2 + 1)), 'https://proyectos.americana.edu.co/plantillas/ver/U1-T1-R3')
  assert.equal(val(celdas, 'D' + (s2 + 2)), 'Formato inexistente')
  // 4 temas en U1: formativa 1 después del tema 2 y antes del tema 3
  const orden = celdas.filter((c) => c.col === 'A' && /^(Unidad|Tema|Evaluación)/.test(c.valor)).map((c) => c.valor).slice(0, 10)
  assert.deepEqual(orden, ['Unidad 1', 'Tema 1', 'Tema 2', 'Evaluación formativa 1', 'Tema 3', 'Tema 4', 'Evaluación formativa 2', 'Evaluación Sumativa 1', 'Unidad 2', 'Evaluación formativa 1'])
  assert.equal(val(celdas, 'D' + (fila('Unidad 1').fila + 1)), 'Diapositivas de presentación'); assert.equal(val(celdas, 'E' + (fila('Unidad 1').fila + 1)), 'html')
  assert.deepEqual({ ...g.conteo, amarillas: 0 }, { unidades: 2, temas: 4, subtemas: 4, recursos: 6, actividades: 3, amarillas: 0 }); assert.ok(g.conteo.amarillas > 0)
})

test('xlsx con guiones: ninguna celda sin estilo y cada fila copia el estilo del prototipo equivalente de la plantilla', async () => {
  const { xml } = await celdasDe(datosGuion())
  const pl = await (await JSZip.loadAsync(plantilla())).file('xl/worksheets/sheet1.xml').async('string')
  assert.ok(![...xml.matchAll(/<c r="[A-Z]+\d+"([^>]*)>/g)].some((m) => !/ s="\d+"/.test(m[1])))
  const estilos = (x, n) => [...new RegExp(`<row r="${n}"[^>]*>([\\s\\S]*?)</row>`).exec(x)[1].matchAll(/<c r="([A-Z]+)\d+" s="(\d+)"/g)].map((m) => m[1] + m[2]).join(' ')
  const filaDe = (ref) => Number(/\d+/.exec(ref)[0])
  const celdas = [...xml.matchAll(/<c r="(A\d+)"[^>]*t="inlineStr"><is><t[^>]*>Subtema 1</g)].map((m) => filaDe(m[1]))
  // primera fila de un subtema = fila 17 de la plantilla (A,B con ajuste de texto: B22), salvo el contenido C-F que sigue la fila 18
  const primera = estilos(xml, celdas[0]).split(' ')
  assert.deepEqual(primera.slice(0, 2), ['A9', 'B22'])
  assert.equal(estilos(xml, celdas[0]).slice(estilos(xml, celdas[0]).indexOf('C')), estilos(pl, 18).slice(estilos(pl, 18).indexOf('C')))
  // la última fila del bloque usa los estilos A/B de la fila 19 y su actividad el estilo de la fila 19 (C con estilo 23)
  assert.equal(estilos(xml, celdas[0] + 2), estilos(pl, 19))
  assert.ok(!/<row [^>]*(ht|customHeight)=/.test(xml) || /<row [^>]*(ht|customHeight)=/.test(pl)) // la plantilla no trae alturas propias: no se inventan
})

test('xlsx con guiones: los datos del guion con caracteres especiales se escapan y la hoja sigue legible', async () => {
  const d = datosGuion(); d.guionesUnidad[1].archivos[0].guion.recursos[0].contenido[0].texto = '1. Tarifas <&> "A" 😀'
  const { celdas, g } = await celdasDe(d)
  assert.ok(celdas.some((c) => c.valor === 'Tarifas <&> "A" 😀')); assert.equal(g.auditoria.diferencias, 0)
})

// ---------------- evaluaciones con nombre y celdas pendientes en amarillo ----------------
const pintadas = async (buf) => {
  const z = await JSZip.loadAsync(buf); const st = await z.file('xl/styles.xml').async('string'); const xml = await z.file('xl/worksheets/sheet1.xml').async('string')
  const rellenos = st.match(/<fills[\s\S]*?<\/fills>/)[0].split('<fill>').slice(1).map((f) => f.includes('FFFFF2CC'))
  const xfs = st.match(/<cellXfs[\s\S]*?<\/cellXfs>/)[0].match(/<xf [\s\S]*?(?:\/>|<\/xf>)/g)
  const amar = new Set(xfs.flatMap((x, i) => (rellenos[Number(/fillId="(\d+)"/.exec(x)[1])] ? [String(i)] : [])))
  return [...xml.matchAll(/<c r="([A-Z]+\d+)" s="(\d+)"/g)].filter((m) => amar.has(m[2])).map((m) => m[1])
}

test('evaluaciones: la columna B lleva el nombre estructural («Formativa 1 U1», «Sumativa U2»…) y ya no es una caja vacía', async () => {
  const { celdas } = await celdasDe(datosGuion())
  const evals = celdas.filter((c) => c.col === 'A' && /^Evaluación /.test(c.valor)).map((c) => [c.valor, val(celdas, 'B' + c.fila)])
  assert.deepEqual(evals, [['Evaluación formativa 1', 'Formativa 1 U1'], ['Evaluación formativa 2', 'Formativa 2 U1'], ['Evaluación Sumativa 1', 'Sumativa U1'],
    ['Evaluación formativa 1', 'Formativa 1 U2'], ['Evaluación formativa 2', 'Formativa 2 U2'], ['Evaluación Sumativa 1', 'Sumativa U2']])
  assert.ok(!celdas.some((c) => /U 1/.test(c.valor)))
})

test('amarillo: solo celdas VACÍAS por completar (enlaces, presentación del curso, banco y formatos), nunca G–J, rótulos ni celdas con valor', async () => {
  const { g, celdas, xml } = await celdasDe(datosGuion())
  const p = await pintadas(g.archivo)
  assert.equal(p.length, g.conteo.amarillas)
  const llenas = new Set(celdas.map((c) => c.ref))
  assert.ok(p.every((r) => !llenas.has(r))) // ninguna con valor (rótulos incluidos)
  assert.ok(p.every((r) => ['C', 'E', 'F'].includes(/[A-Z]+/.exec(r)[0]))) // nunca A, B, D, G–J
  for (const f of [5, 6, 7, 8, 9, 10, 11]) assert.ok(p.includes('C' + f)) // archivos de la presentación del curso
  assert.ok(!p.includes('C3') && !p.includes('D3') && !p.includes('F4'))
  const filaDe = (t) => celdas.filter((c) => c.col === 'C' && c.valor === t).map((c) => c.fila)
  for (const f of filaDe('Banner')) if (f > 12) assert.ok(p.includes('F' + f), 'F' + f)
  for (const f of filaDe('Rúbrica')) assert.ok(p.includes('F' + f))
  for (const f of [...filaDe('Banco de preguntas'), ...filaDe('Formatos de preguntas')]) assert.ok(p.includes('E' + f) && p.includes('F' + f))
  assert.equal(filaDe('Banco de preguntas').length, 6)
  for (const f of celdas.filter((c) => c.col === 'A' && c.valor.startsWith('Unidad')).map((c) => c.fila)) assert.ok(p.includes('F' + f))
  for (const f of celdas.filter((c) => c.col === 'C' && c.valor === 'Pantalla intro tema').map((c) => c.fila)) assert.ok(p.includes('F' + f))
  // recursos con enlace y la presentación de U1 (con archivo): sin pintar
  for (const f of celdas.filter((c) => c.col === 'F' && /^https:/.test(c.valor)).map((c) => c.fila)) assert.ok(!p.includes('F' + f))
  assert.ok(!p.includes('F14')) // U1 sí trae presentación: F14 ya tiene archivo
  assert.ok(p.includes('F' + (filaDe('Presentación de la unidad')[1]))) // U2 no la trae
  assert.ok(!p.some((r) => /^[GHIJ]/.test(r)) && !xml.includes('s="Y'))
})

test('amarillo: styles.xml = plantilla + un relleno + xf clonados (contadores e índices válidos); la auditoría rechaza otros cambios', async () => {
  const { g } = await celdasDe(datosGuion())
  assert.deepEqual(g.auditoria, { diferencias: 0, detalle: [] })
  const a = await (await JSZip.loadAsync(plantilla())).file('xl/styles.xml').async('string')
  const z = await JSZip.loadAsync(g.archivo); const b = await z.file('xl/styles.xml').async('string')
  const sec = (x, n) => x.match(new RegExp('<' + n + ' count="(\\d+)"[\\s\\S]*?</' + n + '>'))
  for (const n of ['fonts', 'borders', 'cellStyleXfs', 'cellStyles']) assert.equal(sec(b, n)[0], sec(a, n)[0])
  assert.match(b, /<dxfs count="0"\/>/)
  const fb = sec(b, 'fills'); assert.equal(fb[1], '6'); assert.equal((fb[0].match(/<fill>/g) || []).length, 6)
  assert.ok(fb[0].startsWith(sec(a, 'fills')[0].replace('count="5"', 'count="6"').replace('</fills>', '')))
  const xa = sec(a, 'cellXfs')[0].match(/<xf [\s\S]*?(?:\/>|<\/xf>)/g); const xb = sec(b, 'cellXfs')[0].match(/<xf [\s\S]*?(?:\/>|<\/xf>)/g)
  assert.equal(Number(sec(b, 'cellXfs')[1]), xb.length); assert.deepEqual(xb.slice(0, xa.length), xa)
  assert.ok(xb.length > xa.length && xb.slice(xa.length).every((x) => /fillId="5"/.test(x) && /applyFill="1"/.test(x)))
  const hoja = await z.file('xl/worksheets/sheet1.xml').async('string')
  assert.ok([...hoja.matchAll(/ s="(\d+)"/g)].every((m) => Number(m[1]) < xb.length))
  // alteraciones ajenas a lo añadido: la auditoría las detecta
  const mod = async (nuevo) => { const m = await JSZip.loadAsync(g.archivo); m.file('xl/styles.xml', nuevo); return auditarXlsx(plantilla(), await m.generateAsync({ type: 'nodebuffer' })) }
  assert.ok((await mod(b.replace('<fonts count="14">', '<fonts count="15">'))).detalle.some((d) => /styles/.test(d)))
  assert.ok((await mod(b.replace('FFFFF2CC', 'FFFF0000'))).detalle.some((d) => /styles/.test(d)))
  assert.ok((await mod(b.replace('<dxfs count="0"/>', '<dxfs count="1"><dxf/></dxfs>'))).detalle.some((d) => /styles/.test(d)))
})

test('pendientes: explican el amarillo y ya no listan los nombres de evaluación', () => {
  const e = extraerEstructura(datosGuion(), {})
  assert.equal(e.pendientes[0], 'Celdas en amarillo: por completar')
  assert.ok(!e.pendientes.some((p) => /nombres,/.test(p)) && e.pendientes.some((p) => /Evaluaciones: rúbricas, bancos y formatos/.test(p)))
})

// ---------------- columna F: URL del guion («Enlace de visualización») ----------------
const enlaceDe = (texto) => [{ rotulo: 'Enlace de visualización', texto }]
test('enlace: primera URL del renglón (nota en la misma línea, salto de línea, Drive, puntuación final); sin renglón o sin URL = vacío', () => {
  assert.equal(urlEnlace(enlaceDe('https://p.co/ver/g-02-tec-v02\nNota: Este enlace muestra https://otra.co')), 'https://p.co/ver/g-02-tec-v02')
  assert.equal(urlEnlace(enlaceDe('https://p.co/ver/g-02 Nota: preliminar.')), 'https://p.co/ver/g-02')
  assert.equal(urlEnlace(enlaceDe('https://drive.google.com/file/d/AbC_1-2/view')), 'https://drive.google.com/file/d/AbC_1-2/view')
  assert.equal(urlEnlace(enlaceDe('(https://p.co/ver/x).')), 'https://p.co/ver/x')
  assert.equal(urlEnlace(enlaceDe('Ver https://p.co/ver/x?a=1&b=2,')), 'https://p.co/ver/x?a=1&b=2')
  assert.equal(urlEnlace(enlaceDe('Nota: sin enlace aún')), '')
  assert.equal(urlEnlace(enlaceDe('ftp://p.co/x')), '')
  assert.equal(urlEnlace([{ rotulo: 'Texto', texto: 'https://p.co' }]), ''); assert.equal(urlEnlace(null), '')
})

test('enlace: F de recurso, actividad, entregable y presentación = la URL del guion; sin enlace cae al nombre de archivo, en amarillo y con pendiente', async () => {
  const d = datosGuion(); const rs = d.guionesUnidad[1].archivos[0].guion.recursos
  rs[0].contenido.find((c) => c.rotulo === 'Enlace de visualización').texto = 'https://drive.google.com/file/d/X1/view'
  rs[1].contenido.find((c) => c.rotulo === 'Enlace de visualización').texto = 'https://p.co/ver/a-1 Nota: preliminar'
  rs[2].contenido = rs[2].contenido.filter((c) => c.rotulo !== 'Enlace de visualización') // recurso con entregable, sin enlace
  const { g, celdas, xml } = await celdasDe(d)
  assert.deepEqual(g.auditoria, { diferencias: 0, detalle: [] })
  const s1 = celdas.find((c) => c.col === 'A' && c.valor === 'Subtema 1').fila
  assert.equal(val(celdas, 'F' + s1), 'https://drive.google.com/file/d/X1/view')
  assert.equal(val(celdas, 'F' + (s1 + 1)), 'https://p.co/ver/a-1'); assert.equal(val(celdas, 'F' + (s1 + 2)), 'https://p.co/ver/a-1') // la actividad hereda la URL de su recurso
  assert.equal(val(celdas, 'F' + (s1 + 3)), 'U1-T1-R3-Funcion_administrativa_y_valor_publico.h5p'); assert.equal(val(celdas, 'F' + (s1 + 4)), 'U1-T1-R3.1-ENTREGABLE.html')
  assert.equal(val(celdas, 'F' + (celdas.find((c) => c.col === 'A' && c.valor === 'Unidad 1').fila + 1)), 'https://proyectos.americana.edu.co/plantillas/ver/pres-1') // presentación de la unidad
  const p = await pintadas(g.archivo)
  assert.ok(p.includes('F' + (s1 + 3)) && p.includes('F' + (s1 + 4)) && !p.includes('F' + s1) && !p.includes('F' + (s1 + 2)))
  assert.ok(g.pendientes.some((x) => /Enlace de visualización ausente.*U1-T1-R3/.test(x)) && !g.pendientes.some((x) => /ausente.*U1-T1-R1/.test(x)))
  assert.ok(!/<f>|<hyperlink/.test(xml))
  // la vista coincide con el xlsx y marca cuáles son URL
  const v = await generarEstructura({ datos: d })
  const filas = v.unidades[0].items[0].subtemas[0].filas
  assert.deepEqual(filas.map((f) => [f.archivo, f.esUrl, f.pendiente]).slice(0, 3), [['https://drive.google.com/file/d/X1/view', true, false], ['https://p.co/ver/a-1', true, false], ['https://p.co/ver/a-1', true, false]])
  const f2 = v.unidades[0].items[0].subtemas[1].filas
  assert.deepEqual(f2.slice(0, 2).map((f) => [/\.(h5p|html)$/.test(f.archivo), f.esUrl, f.pendiente]), [[true, false, true], [true, false, true]])
  assert.equal(v.unidades[0].presentacion.esUrl, true); assert.equal(v.unidades[1].presentacion.esUrl, false)
})

test('enlace: URL con caracteres XML se escapa, el xml sigue bien formado y no hay hipervínculos', async () => {
  const d = datosGuion(); d.guionesUnidad[1].archivos[0].guion.recursos[0].contenido.find((c) => c.rotulo === 'Enlace de visualización').texto = 'https://p.co/v?a=1&b=<2>"x"'
  const { g, celdas } = await celdasDe(d)
  const s1 = celdas.find((c) => c.col === 'A' && c.valor === 'Subtema 1').fila
  assert.equal(val(celdas, 'F' + s1), 'https://p.co/v?a=1&b=<2>"x')
  assert.deepEqual(g.auditoria, { diferencias: 0, detalle: [] })
  const z = await JSZip.loadAsync(g.archivo)
  assert.ok(!/hyperlink/.test(await z.file('xl/worksheets/sheet1.xml').async('string')) && !/hyperlink/.test(await z.file('xl/worksheets/_rels/sheet1.xml.rels').async('string')))
})

// ---------------- vista de estructura: mismo modelo que el xlsx ----------------
const aplanar = (v) => v.unidades.flatMap((u) => [['unidad', u.numero, u.nombre, u.banner.formato, u.banner.pendiente], ['pres', u.presentacion.tipo, u.presentacion.formato, u.presentacion.archivo, u.presentacion.pendiente],
  ...u.items.flatMap((i) => i.clase === 'tema'
    ? [['tema', i.numero, i.nombre, i.intro.tipo, i.intro.formato, i.intro.pendiente], ...i.subtemas.flatMap((s) => [['sub', s.numero, s.nombre], ...s.filas.map((f) => [f.clase, f.tipo, f.formato, f.archivo, f.pendiente, f.esUrl])])]
    : [['eval', i.rotulo, i.nombre], ...i.filas.map((f) => [f.rotulo, f.formato, f.pendiente])])])

test('estructura visual: coincide celda a celda con el xlsx (nombres, orden, tipos, archivos y amarillos)', async () => {
  const g = await generarMatriz({ datos: datosGuion(), correo: 'a@b.co', plantilla: plantilla() })
  const celdas = await leerCeldas(g.archivo); const amar = new Set(await pintadas(g.archivo))
  const v = await generarEstructura({ datos: datosGuion() })
  const cel = (ref) => val(celdas, ref) ?? ''; const pe = (...r) => r.some((x) => amar.has(x))
  // recorre el xlsx fila a fila y reconstruye lo mismo que la vista
  const filasA = celdas.filter((c) => c.col === 'A' && c.fila >= 13)
  const esperado = []; let ev = 0
  for (const { valor: a, fila: f } of filasA) {
    if (/^Unidad \d+$/.test(a)) esperado.push(['unidad', Number(a.slice(7)), cel('B' + f), cel('E' + f), pe('C' + f, 'E' + f, 'F' + f)], ['pres', cel('D' + (f + 1)), cel('E' + (f + 1)), cel('F' + (f + 1)), pe('C' + (f + 1), 'E' + (f + 1), 'F' + (f + 1))])
    else if (/^Tema \d+$/.test(a)) esperado.push(['tema', Number(a.slice(5)), cel('B' + f), cel('C' + f), cel('E' + f), pe('C' + f, 'E' + f, 'F' + f)])
    else if (/^Subtema \d+$/.test(a)) {
      esperado.push(['sub', Number(a.slice(8)), cel('B' + f)])
      const sig = filasA.find((x) => x.fila > f); const fin = sig ? sig.fila : f + 1
      for (let r = f; r < fin; r++) {
        const D = cel('D' + r); const fila = [cel('C' + r), cel('E' + r), cel('F' + r), pe('C' + r, 'E' + r, 'F' + r), /^https:/.test(cel('F' + r))]
        if (D === 'Actividad' || D === 'Entregable') esperado.push([D.toLowerCase(), ...fila])
        else if (D) esperado.push(['recurso', D, fila[1], fila[2], fila[3], fila[4]])
        else if (fila[0]) esperado.push(['actividad', ...fila]) // actividad sin categoría
      }
    } else if (/^Evaluación /.test(a)) { ev++; esperado.push(['eval', a, cel('B' + f)], ...[0, 1, 2, 3].map((k) => [cel('C' + (f + k)), cel('E' + (f + k)), pe('C' + (f + k), 'E' + (f + k), 'F' + (f + k))])) }
  }
  assert.deepEqual(aplanar(v), esperado)
  assert.equal(ev, 6)
  assert.deepEqual([v.nivel, v.programa, v.asignatura], [cel('B1'), cel('B2'), cel('B3')])
  assert.deepEqual(v.presentacionCurso.map((x) => x.nombre), [5, 6, 7, 8, 9, 10, 11].map((f) => cel('B' + f)))
  assert.ok(v.presentacionCurso.length === 7 && v.presentacionCurso.every((x, i) => x.pendiente === amar.has('C' + (5 + i)) && x.archivo === ''))
  // orden de los ítems de U1 (formativa 1 tras el tema 2) y clases
  assert.deepEqual(v.unidades[0].items.map((i) => i.clase === 'tema' ? 'T' + i.numero : i.rotulo), ['T1', 'T2', 'Evaluación formativa 1', 'T3', 'T4', 'Evaluación formativa 2', 'Evaluación Sumativa 1'])
  assert.deepEqual(v.unidades[0].items[2].filas.map((f) => f.rotulo), ['Banner', 'Rúbrica', 'Banco de preguntas', 'Formatos de preguntas'])
  const f0 = v.unidades[0].items[0].subtemas[0].filas
  assert.deepEqual(f0.map((f) => [f.clase, f.codigo]), [['recurso', 'U1-T1-R1'], ['recurso', 'U1-T1-R2'], ['actividad', 'U1-T1-R2']])
  assert.equal(f0[0].titulo, 'Fundamentos y características de la administración pública')
  assert.equal(v.unidades[0].items[0].subtemas[1].filas[1].clase, 'entregable')
})

test('estructura visual: totales y estadísticas coherentes con el resumen', async () => {
  const g = await generarMatriz({ datos: datosGuion(), correo: 'a@b.co', plantilla: plantilla() })
  const celdas = await leerCeldas(g.archivo)
  const { estadisticas: e } = await generarEstructura({ datos: datosGuion() })
  assert.deepEqual(e.totales, { unidades: 2, temas: 4, subtemas: 4, recursos: 6, actividades: 2, entregables: 1, evaluaciones: 6 })
  assert.equal(e.totales.actividades + e.totales.entregables, g.conteo.actividades)
  assert.equal(e.porTipo.reduce((a, x) => a + x.n, 0), 6)
  assert.ok(e.porTipo.every((x, i, xs) => !i || xs[i - 1].n >= x.n))
  assert.deepEqual(e.porFormato, [{ formato: 'h5p', n: 7 }, { formato: 'html', n: 1 }])
  assert.deepEqual(e.porTema.map((t) => [t.unidad, t.tema, t.recursos, t.actividades, t.entregables]), [[1, 1, 4, 1, 1], [1, 2, 1, 1, 0], [1, 3, 0, 0, 0], [1, 4, 1, 0, 0], [2, 1, 0, 0, 0]].slice(0, e.porTema.length))
  assert.deepEqual(e.completitud, { llenas: celdas.length - 1 /* sin el correo de E3, que la vista no expone */, porCompletar: g.conteo.amarillas })
})

test('estructura visual: curso vacío o sin guiones no rompe y trae la forma completa', async () => {
  for (const d of [{}, null, datos()]) {
    const v = await generarEstructura({ datos: d })
    assert.deepEqual(Object.keys(v), ['nombre', 'nivel', 'programa', 'asignatura', 'presentacionCurso', 'unidades', 'estadisticas'])
    assert.equal(v.presentacionCurso.length, 7)
    assert.deepEqual(Object.keys(v.estadisticas), ['totales', 'porTipo', 'porFormato', 'porTema', 'completitud'])
    assert.ok(v.unidades.every((u) => u.items.every((i) => i.clase === 'tema' ? Array.isArray(i.subtemas) : i.filas.length === 4)))
  }
  const sin = await generarEstructura({ datos: {} })
  assert.equal(sin.unidades.length, 0); assert.equal(sin.estadisticas.totales.unidades, 0)
})

// ---------------- rutas con PostgreSQL embebido ----------------
const PUERTO_PG = 54777
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ova-pg-matriz-'))
const servidorPg = new EmbeddedPostgres({ databaseDir: dir, user: 'postgres', password: 'duenio', port: PUERTO_PG, persistent: false, initdbFlags: ['--encoding=UTF8', '--locale=C'] })
const CLAVE = 'ClaveSegura123'
let servidor, base, pool

before(async () => {
  await servidorPg.initialise(); await servidorPg.start(); await servidorPg.createDatabase('ova')
  const duenio = new pg.Client({ connectionString: `postgres://postgres:duenio@localhost:${PUERTO_PG}/ova` })
  await duenio.connect()
  await duenio.query("CREATE ROLE ova_app LOGIN PASSWORD 'appclave' NOSUPERUSER NOBYPASSRLS")
  for (const f of ['001_esquema.sql', '002_bibliografia.sql', '005_asignacion_variantes.sql', '007_pipeline_plantilla.sql', '008_pipeline_contenido.sql', '009_pipeline_contenido_editado.sql', '010_pipeline_aprobacion.sql', '011_plantilla_archivo.sql', '012_banco_iconos.sql', '013_asignacion_por_unidad.sql', '014_tipo_bibliografia.sql', '015_imagen_consumo_recurso.sql', '017_partes_recurso.sql', '018_estado_previo.sql', '019_actividad_tipos.sql', '020_alerta_actividad.sql', '021_matriz_actualizada.sql', '024_curso_diseno.sql', '045_curso_disenadores.sql', '025_asignar_diseno.sql', '026_correcciones.sql', '027_cola_regenerar.sql', '028_cola_partes.sql', '029_permiso_h5p.sql', '030_plantilla_reemplazada.sql', '031_disenador_sin_categorias.sql', '040_formato_archivo.sql', '041_imagenes_publicadas.sql', '042_entregable_formato_archivo.sql']) await duenio.query(fs.readFileSync(path.join(aqui, '..', 'sql', f), 'utf8'))
  await duenio.end()
  process.env.DATABASE_URL = `postgres://ova_app:appclave@localhost:${PUERTO_PG}/ova`
  process.env.JWT_SECRET = crypto.randomBytes(48).toString('hex')
  process.env.LIMITE_LOGIN = '1000'
  const { crearApp } = await import('../src/app.js')
  const db = await import('../src/db.js')
  const { hashClave } = await import('../src/seguridad.js')
  const { Q } = await import('../src/consultas.js')
  pool = db.pool
  await pool.query(Q.usuarioCrear, ['Ana', 'ana@u.co', await hashClave(CLAVE), ['docente']])
  await pool.query(Q.usuarioCrear, ['Beto', 'beto@u.co', await hashClave(CLAVE), ['docente']])
  servidor = crearApp().listen(0)
  base = 'http://127.0.0.1:' + servidor.address().port
})

after(async () => {
  servidor && servidor.close(); pool && (await pool.end()); await servidorPg.stop(); fs.rmSync(dir, { recursive: true, force: true })
})

async function entrar(correo) {
  const r = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-ova': '1' }, body: JSON.stringify({ correo, clave: CLAVE }) })
  const cookie = (r.headers.get('set-cookie') || '').split(';')[0]
  return (ruta, metodo = 'GET') => fetch(base + '/api' + ruta, { method: metodo, headers: { cookie, 'x-ova': '1' } })
}
const crear = async (correo, d) => {
  const r = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-ova': '1' }, body: JSON.stringify({ correo, clave: CLAVE }) })
  const cookie = (r.headers.get('set-cookie') || '').split(';')[0]
  const p = await fetch(base + '/api/proyectos/' + d.id, { method: 'PUT', headers: { cookie, 'x-ova': '1', 'content-type': 'application/json' }, body: JSON.stringify({ creado: 1, ...d }) })
  assert.equal(p.status, 200)
}

test('rutas: resumen y descarga del proyecto propio; correo de E3 = el del usuario; MIME y nombre saneado', async () => {
  await crear('ana@u.co', { ...datos(), id: 'curso-ana', curso: 'Admin: "básica"/1' })
  const ana = await entrar('ana@u.co')
  const r = await ana('/matriz-aula/proyectos/curso-ana/resumen')
  assert.equal(r.status, 200)
  const j = await r.json()
  assert.equal(j.nombre, 'Admin: "básica"/1')
  assert.deepEqual({ ...j.conteo, amarillas: 0 }, { unidades: 2, temas: 3, subtemas: 0, recursos: 0, actividades: 0, amarillas: 0 }); assert.ok(j.conteo.amarillas > 0)
  assert.ok(Array.isArray(j.pendientes) && j.pendientes.length > 0)
  assert.deepEqual(j.auditoria, { diferencias: 0, detalle: [] })
  const d = await ana('/matriz-aula/proyectos/curso-ana/descargar')
  assert.equal(d.status, 200)
  assert.equal(d.headers.get('content-type'), MIME)
  const disp = d.headers.get('content-disposition')
  assert.match(disp, /^attachment; filename="[^"\\/:*?<>|]+\.xlsx"; filename\*=UTF-8''/)
  assert.equal(decodeURIComponent(disp.split("filename*=UTF-8''")[1]), 'Arquitectura del aula - Admin básica 1.xlsx')
  const buf = Buffer.from(await d.arrayBuffer())
  assert.equal(buf.subarray(0, 2).toString(), 'PK')
  assert.equal((await leerCeldas(buf)).find((c) => c.ref === 'E3').valor, 'ana@u.co')
})

test('rutas: proyecto ajeno o inexistente = 404; id raro = 400; sin sesión = 401', async () => {
  const beto = await entrar('beto@u.co')
  for (const f of ['resumen', 'descargar']) {
    assert.equal((await beto('/matriz-aula/proyectos/curso-ana/' + f)).status, 404)
    assert.equal((await beto('/matriz-aula/proyectos/no-existe/' + f)).status, 404)
    assert.equal((await beto('/matriz-aula/proyectos/' + encodeURIComponent("x'; DROP TABLE proyectos;--") + '/' + f)).status, 400)
    assert.equal((await fetch(base + '/api/matriz-aula/proyectos/curso-ana/' + f)).status, 401)
  }
})

test('rutas: estructura del proyecto propio (forma, no-store, sin correo ni datos crudos) y 401/404/400', async () => {
  await crear('ana@u.co', { ...datosGuion(), id: 'curso-guion', secreto: 'DATO-CRUDO-XYZ' })
  const ana = await entrar('ana@u.co')
  const r = await ana('/matriz-aula/proyectos/curso-guion/estructura')
  assert.equal(r.status, 200); assert.equal(r.headers.get('cache-control'), 'no-store')
  const txt = await r.text(); const j = JSON.parse(txt)
  assert.ok(!txt.includes('ana@u.co') && !txt.includes('DATO-CRUDO-XYZ') && !txt.includes('correo'))
  assert.equal(j.nombre, 'Syllabus Fundamentos Administración.'); assert.equal(j.unidades.length, 2); assert.equal(j.estadisticas.totales.recursos, 6)
  const mismo = await generarEstructura({ datos: datosGuion() })
  assert.deepEqual({ ...j, nombre: '' }, { ...mismo, nombre: '' })
  const beto = await entrar('beto@u.co')
  assert.equal((await beto('/matriz-aula/proyectos/curso-guion/estructura')).status, 404)
  assert.equal((await beto('/matriz-aula/proyectos/no-existe/estructura')).status, 404)
  assert.equal((await beto('/matriz-aula/proyectos/' + encodeURIComponent("x'; --") + '/estructura')).status, 400)
  assert.equal((await fetch(base + '/api/matriz-aula/proyectos/curso-guion/estructura')).status, 401)
})

// Excel «recupera» el libro y borra TODOS los estilos si una parte XML está mal cerrada (pasó con un <xf> clonado sin su </xf>).
// Sin parser XML en el servidor: se comprueba que cada parte tenga las etiquetas bien anidadas y cerradas.
function xmlBienFormado(texto) {
  const pila = []
  for (const m of texto.matchAll(/<(\/?)([A-Za-z_][\w:.-]*)((?:\s+[^<>]*?)?)(\/?)>/g)) {
    const [, cierra, nombre, , autocierra] = m
    if (autocierra) continue
    if (!cierra) { pila.push(nombre); continue }
    if (pila.pop() !== nombre) return `etiqueta </${nombre}> sin su apertura`
  }
  return pila.length ? `etiqueta <${pila.pop()}> sin cerrar` : null
}
test('el .xlsx generado tiene todas sus partes XML bien formadas y los contadores de estilos al día', async () => {
  const { g } = await celdasDe(datosGuion())
  const zip = await JSZip.loadAsync(g.archivo)
  for (const n of Object.keys(zip.files).filter((f) => /\.(xml|rels)$/.test(f))) {
    const t = (await zip.file(n).async('string')).replace(/<\?xml[^>]*\?>|<!--[\s\S]*?-->/g, '')
    assert.equal(xmlBienFormado(t), null, n)
  }
  const st = await zip.file('xl/styles.xml').async('string')
  const cuenta = (sec, hijo) => { const s = new RegExp(`<${sec} count="(\\d+)">([\\s\\S]*?)</${sec}>`).exec(st); return [Number(s[1]), (s[2].match(new RegExp(`<${hijo}[\\s>/]`, 'g')) || []).length] }
  for (const [sec, hijo] of [['fills', 'fill'], ['cellXfs', 'xf'], ['fonts', 'font'], ['borders', 'border']]) { const [declarado, real] = cuenta(sec, hijo); assert.equal(declarado, real, sec) }
})

// ---------------- lista de syllabus elegibles (mismos filtros que el Excel de bibliografía) ----------------
test('syllabus: ver todos lista lo de varios usuarios; sin permiso solo lo propio; filtros, unicidad, versiones y clave', async () => {
  const db = await import('../src/db.js'); const { hashClave } = await import('../src/seguridad.js'); const { Q } = await import('../src/consultas.js')
  await pool.query(Q.usuarioCrear, ['Coord', 'coord@u.co', await hashClave(CLAVE), ['coordinador']])
  const sinGuion = { ...datos(), guionesUnidad: {} }
  await crear('ana@u.co', { ...datos(), id: 'l-a1', curso: 'Lista Alfa' })
  await crear('ana@u.co', { ...datos(), id: 'l-a2', curso: 'Lista Alfa' })            // mismo documento que l-a1
  await crear('ana@u.co', { ...sinGuion, id: 'l-sg', curso: 'Lista Sin Guiones' })
  await crear('ana@u.co', { ...datos(), id: 'l-sn', curso: '  ' })
  await crear('beto@u.co', { ...datos(), id: 'l-b1', curso: 'Lista Alfa', secreto: 'DATO-CRUDO-XYZ' })   // mismo nombre, otro documento
  const coord = await entrar('coord@u.co'), ana = await entrar('ana@u.co')
  const claveDe = async (f, id) => { const j = await (await f('/matriz-aula/syllabus')).json(); return (j.items.find((i) => i.clave.endsWith('~' + id)) || {}).clave }
  const ida = (await (await ana('/matriz-aula/syllabus')).json()).items.find((i) => i.clave.endsWith('~l-a1')).clave.split('~')[0]
  await db.conUsuario({ id: ida, permisos: new Set() }, async (c) => {
    for (const id of ['l-a1', 'l-a2']) await c.query(Q.enlaceInsertar, [ida, id, 'syllabus', null, 'Syllabus', 'https://docs.google.com/document/d/mismo'])
  })
  const lista = async (f) => { const r = await f('/matriz-aula/syllabus'); assert.equal(r.status, 200); const t = await r.text(); return { t, ...JSON.parse(t) } }
  const todos = await lista(coord)
  assert.equal(todos.todos, true)
  assert.deepEqual(todos.items.filter((i) => i.nombre.startsWith('Lista ')).map((i) => [i.nombre, i.version]), [['Lista Alfa', 1], ['Lista Alfa (versión 2)', 2], ['Lista Alfa (versión 3)', 3], ['Lista Sin Guiones', 1]]) // solo sin nombre queda fuera; nada se agrupa
  const mios = todos.items.filter((i) => /^Lista Alfa/.test(i.nombre))
  assert.deepEqual(mios.map((i) => i.responsable).sort(), ['Ana', 'Ana', 'Beto'])
  for (const i of mios) { assert.match(i.clave, /^[A-Za-z0-9_~-]{1,140}$/); assert.equal(i.guiones, 1); assert.equal(i.unidades, 2); assert.deepEqual(Object.keys(i).sort(), ['clave', 'guiones', 'nombre', 'programa', 'responsable', 'unidades', 'version']) }
  assert.ok(!todos.t.includes('@u.co') && !todos.t.includes('DATO-CRUDO-XYZ'))
  const propias = await lista(ana)
  assert.equal(propias.todos, false)
  assert.deepEqual(propias.items.filter((i) => i.nombre.startsWith('Lista ')).map((i) => [i.nombre, i.responsable]), [['Lista Alfa', 'Ana'], ['Lista Alfa (versión 2)', 'Ana'], ['Lista Sin Guiones', 'Ana']])
  assert.equal((await fetch(base + '/api/matriz-aula/syllabus')).status, 401)
  // lectura de proyecto ajeno: con permiso 200 (correo de E3 = el de quien descarga), sin permiso 404, clave mal formada 400
  const kb = await claveDe(coord, 'l-b1'), beto = await entrar('beto@u.co')
  for (const f of ['resumen', 'estructura']) {
    assert.equal((await coord('/matriz-aula/proyectos/' + kb + '/' + f)).status, 200)
    assert.equal((await ana('/matriz-aula/proyectos/' + kb + '/' + f)).status, 404)
  }
  const d = await coord('/matriz-aula/proyectos/' + kb + '/descargar'); assert.equal(d.status, 200)
  assert.equal((await leerCeldas(Buffer.from(await d.arrayBuffer()))).find((c) => c.ref === 'E3').valor, 'coord@u.co')
  assert.equal((await beto('/matriz-aula/proyectos/' + kb + '/resumen')).status, 200) // su propia clave
  assert.equal((await ana('/matriz-aula/proyectos/' + ida + '~l-a1/resumen')).status, 200)
  assert.equal((await coord('/matriz-aula/proyectos/' + ida + '~no-existe/resumen')).status, 404)
  for (const raro of ['x~y', encodeURIComponent("x'~y"), 'a'.repeat(141)]) assert.equal((await coord('/matriz-aula/proyectos/' + raro + '/resumen')).status, 400)
})
