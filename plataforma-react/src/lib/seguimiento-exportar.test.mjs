// «Exportar» de Seguimiento: los archivos se abren aquí como los abriría Excel o un lector de PDF. Prueba también pdf.js y xlsx.js.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import zlib from 'node:zlib'
import { crearPdf, limpio, medir, renglones } from './pdf.js'
import { exportarCurso, exportarLista } from './seguimiento-exportar.js'
import { crearXlsx, letra, serie } from './xlsx.js'

const AHORA = new Date(2026, 11, 28, 15, 0)
const hace = (d, h = 0) => new Date(AHORA.getTime() - d * 86400000 - h * 3600000).toISOString()

// ---------------------------------------------------------------- abrir los archivos
const sinXml = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&')
// → { hojas: { nombre: [[celdas de cada fila]] } (desde la fila 4, la de los títulos), todo: el texto de todos los archivos }
async function abrirXlsx(blob) {
  const b = Buffer.from(await blob.arrayBuffer()), fin = b.length - 22, f = {}
  for (let i = b.readUInt32LE(fin + 16); i < fin;) { const pesa = b.readUInt32LE(i + 20), n = b.readUInt16LE(i + 28), l = b.readUInt32LE(i + 42); f[b.subarray(i + 46, i + 46 + n).toString()] = zlib.inflateRawSync(b.subarray(l + 30 + n, l + 30 + n + pesa)).toString(); i += 46 + n }
  const valor = (c) => { const v = c.match(/<v>(.*?)<\/v>/), t = c.match(/<t[^>]*>([^]*?)<\/t>/); return v ? Number(v[1]) : t ? sinXml(t[1]) : null }
  const filas = (xml) => [...xml.matchAll(/<row r="(\d+)"[^>]*>([^]*?)<\/row>/g)].filter((m) => Number(m[1]) >= 4).map((m) => [...m[2].matchAll(/<c [^>]*?(?:\/>|>[^]*?<\/c>)/g)].map((c) => valor(c[0])))
  return { archivos: f, todo: Object.values(f).join('\n'), hojas: Object.fromEntries([...f['xl/workbook.xml'].matchAll(/<sheet name="([^"]*)"/g)].map((m, i) => [sinXml(m[1]), filas(f['xl/worksheets/sheet' + (i + 1) + '.xml'])])) }
}
// Cada fila de una hoja con los títulos de sus columnas: [{ Curso: …, Programa: … }]
const conTitulos = ([titulos, ...filas]) => filas.map((f) => Object.fromEntries(titulos.map((t, i) => [t, f[i]])))
async function abrirPdf(blob) {
  const b = Buffer.from(await blob.arrayBuffer()), s = b.toString('latin1'), lee = new TextDecoder('windows-1252')
  const indice = Number(s.match(/startxref\n(\d+)/)[1]), lugares = [...s.slice(indice).matchAll(/(\d{10}) 00000 n /g)].map((m) => Number(m[1]))
  const paginas = [...s.matchAll(/\/Length (\d+) \/Filter \/FlateDecode >>\nstream\n/g)].map((m) => zlib.inflateSync(b.subarray(m.index + m[0].length, m.index + m[0].length + Number(m[1]))).toString())
  return { s, indice, lugares, paginas, texto: paginas.map((p) => [...p.matchAll(/<([0-9a-f]+)> Tj/g)].map((m) => lee.decode(Buffer.from(m[1], 'hex'))).join(' ')).join(' ').replace(/\u00a0/g, ' ') }
}

// Los textos de una página que una raya atraviesa. En el PDF la «y» crece hacia arriba y la de un texto es la de su renglón de base.
function tachados(pagina) {
  const lee = new TextDecoder('windows-1252'), rayas = [...pagina.matchAll(/([\d.]+) ([\d.]+) m ([\d.]+) ([\d.]+) l S/g)].map((m) => m.slice(1).map(Number)).filter((r) => r[1] === r[3])
  return [...pagina.matchAll(/BT \/F(\d) ([\d.]+) Tf .*?1 0 0 1 ([\d.]+) ([\d.]+) Tm <([0-9a-f]+)> Tj/g)].map((m) => ({ t: lee.decode(Buffer.from(m[5], 'hex')), b: m[1] === '2', tam: Number(m[2]), x: Number(m[3]), y: Number(m[4]) }))
    .filter((q) => rayas.some((r) => r[1] > q.y - q.tam * 0.18 && r[1] < q.y + q.tam * 0.7 && r[0] < q.x + medir(q.t, q.tam, q.b) && r[2] > q.x)).map((q) => q.t)
}

// ---------------------------------------------------------------- un curso de muestra, con lo que alguien escribió en cada sitio donde puede venir
const ESCRITO = 'Ojo: la tabla quedó mal'
const persona = (id, nombre, mas = {}) => ({ id, nombre, correo: id + '@correo.co', ...mas }), asignada = (id, nombre, d) => persona(id, nombre, { desde: hace(d), asignado_en: hace(d), asignado_por: 'Coco Díaz' })
const fase = (clave, estado, mas = {}) => ({ clave, estado, hechos: estado === 'hecha' ? 1 : 0, total: 1, desde: estado === 'pendiente' ? null : hace(20), hasta: estado === 'hecha' ? hace(12) : null, aprox: false, ...mas })
const nadie = { estado: 'falta', total: 0, aprobados: 0, correcciones: 0, por: null, en: null }
const paso = (id, tipo, d, actor, mas = {}) => ({ id, tipo, nivel: null, unidad: null, temas: null, codigo: null, actor_id: actor ? actor.split(' ')[0].toLowerCase() : null, actor, datos: {}, creado_en: hace(d), ...mas })
const HISTORIAL = [
  paso('9', 'recurso_descargado', 0.5, 'Gala Restrepo', { nivel: 2, codigo: 'U1-T1-R1', datos: { partes: ['recurso'] } }),
  paso('8', 'aud_comentario', 1, 'Dina Rojas', { nivel: 2, codigo: 'U1-T1-R1', unidad: 1, temas: [1], texto: ESCRITO }),
  paso('7', 'aud_correccion', 2, 'Gala Restrepo', { nivel: 2, codigo: 'U1-T1-R1', unidad: 1, temas: [1], texto: ESCRITO, datos: { parte: 'bibliografia' } }),
  paso('6', 'temas_a_calidad', 3, 'Aura Mejía', { nivel: 2, unidad: 1, temas: [1], texto: ESCRITO }),
  paso('5', 'temas_enviados', 6, 'Dina Rojas', { nivel: 1, unidad: 1, temas: [1], texto: ESCRITO }),
  paso('4', 'recursos_listos', 8, null, { datos: { generados: 2, errores: 0 } }),
  paso('3', 'disenador_quitado', 10, 'Roger Pérez', { datos: { persona: 'Laura Quintero', eliminado: true } }),
  paso('2', 'enviado_diseno', 12, 'Ana Torres'),
  paso('1', 'curso_creado', 20, 'Ana Torres')
]
const CURSO = {
  propietario_id: 'ana', id: 'c1', curso: 'Ética: «paz» & <vida>', programa: '=SUMA(A1)', nivel: 'Doctorado', creado_en: hace(20), desde: hace(40), aprobado: null, enviado_por: null, reservadas: 0,
  personas: { docente: persona('ana', 'Ana Torres'), disenadores: [asignada('dina', 'Dina Rojas', 10)], auditores: [asignada('aura', 'Aura Mejía', 10)], calidad: [{ ...asignada('gala', 'Gala Restrepo', 3), asignado: true, reviso: true }],
    otros: { diseno: [persona('laura', 'Laura Quintero', { asignado: true, desde: hace(11), hasta: hace(10), quitado_por: 'Roger Pérez', eliminado: true })], pedagogica: [] } },
  fases: [fase('unidades', 'hecha'), fase('guiones', 'hecha', { aprox: true }), fase('diseno', 'en_curso', { desde: hace(12), espera_hasta: hace(10), sin_asignar: false, total: 2, hechos: 1 }), fase('pedagogica', 'espera', { desde: hace(6), sin_asignar: false }), fase('calidad', 'en_curso', { desde: hace(3), total: 2 })],
  tiene: [{ rol: 'disenador', fase: 'diseno', motivo: 'correcciones', personas: [{ id: 'dina', nombre: 'Dina Rojas' }] }, { rol: 'calidad', fase: 'calidad', motivo: null, personas: [{ id: 'gala', nombre: 'Gala Restrepo' }] }],
  cifras: { unidades: 1, guiones: 2, temas: 2, recursos: 2, recursos_aprobados: 1, correcciones: { docente: 0, pedagogica: 0, calidad: 1 } },
  unidades: [{ unidad: 1, nombre: 'Qué es la ética', aprobada: false, documento: { estado: 'aprobado', por: 'Ana Torres', en: hace(18) }, temas: [
    { tema: 1, nombre: 'Orígenes', presentacion: true, videos: { total: 1, listos: 1 }, guion: { estado: 'aprobado', por: 'Ana Torres', en: hace(13) }, recursos: { total: 2, aprobados: 1, por: 'Dina Rojas', en: hace(7) },
      pedagogica: { ...nadie, estado: 'aprobado', por: 'Aura Mejía', en: hace(3) }, calidad: { ...nadie, estado: 'correccion', total: 2, correcciones: 1, por: 'Aura Mejía', en: hace(3) },
      lista: [
        { id: 'U1-T1-R1', codigo: 'U1-T1-R1', titulo: 'Línea de tiempo', formato: 'Infografía', video: null, actividad: false, generado: { por: 'Dina Rojas', en: hace(8) }, estado: 'GENERADO', aprobado: true, sin_aprobar: false, por: 'Dina Rojas', en: hace(7), pedagogica: { estado: 'aprobado', correcciones: 0, por: 'Aura Mejía', en: hace(4) }, calidad: { estado: 'correccion', correcciones: 1, por: null, en: null } },
        { id: 'U1-T1-R2', codigo: 'U1-T1-R2', titulo: 'Qué dijo Kant', formato: 'Video', video: { estado: 'listo', por: 'Dina Rojas', en: hace(8), listo_en: hace(7), aprobado: null, eliminado: null }, actividad: true, generado: { por: 'Dina Rojas', en: hace(8) }, estado: 'POR_REVISAR', aprobado: false, sin_aprobar: false, por: null, en: null, pedagogica: null, calidad: null }
      ] },
    { tema: 2, nombre: null, presentacion: false, videos: null, guion: { estado: 'por_aprobar', por: null, en: null }, recursos: { total: 0, aprobados: 0, por: null, en: null }, pedagogica: nadie, calidad: nadie, lista: [] }
  ] }],
  conversaciones: [{ clave: 'r2-U1-T1-R1', fase: 'calidad', tipo: 'recurso', codigo: 'U1-T1-R1', estado: 'correccion', mensajes: [{ id: '1', texto: ESCRITO, autor: 'Gala Restrepo', creado_en: hace(2) }] }],
  historial: HISTORIAL
}
const LISTA = { ...CURSO, ultimo: HISTORIAL[1], unidades: undefined, historial: undefined, conversaciones: undefined }
const NUEVO = { ...CURSO, id: 'c2', curso: 'Recién creado', programa: '', nivel: null, creado_en: hace(0, 2), personas: { docente: persona('ana', 'Ana Torres'), disenadores: [], auditores: [], calidad: [], otros: { diseno: [], pedagogica: [] } },
  fases: [fase('unidades', 'en_curso', { desde: hace(0, 2), total: 0 }), ...['guiones', 'diseno', 'pedagogica', 'calidad'].map((k) => fase(k, 'pendiente'))], tiene: [{ rol: 'docente', fase: 'unidades', motivo: null, personas: [{ id: 'ana', nombre: 'Ana Torres' }] }],
  cifras: { unidades: 0, guiones: 0, temas: 0, recursos: 0, recursos_aprobados: 0, correcciones: { docente: 0, pedagogica: 0, calidad: 0 } }, unidades: [], conversaciones: [], historial: [paso('1', 'curso_creado', 0.08, 'Ana Torres')] }
const MALO = /undefined|NaN|\bnull\b|\[object|Invalid Date/

// ---------------------------------------------------------------- lo que se exporta
test('un curso en Excel: seis hojas, con quién y cuándo de cada cosa', async () => {
  const { blob, nombre } = await exportarCurso(CURSO, { formato: 'excel', ahora: AHORA }), { hojas, todo } = await abrirXlsx(blob)
  assert.equal(nombre, 'Seguimiento - Ética «paz» & vida - 2026-12-28.xlsx')
  assert.deepEqual(Object.keys(hojas), ['Resumen', 'Fases', 'Personas', 'Temas', 'Recursos', 'Historial'])
  for (const [k, filas] of Object.entries(hojas)) { if (k !== 'Resumen') assert.equal(new Set(filas[0]).size, filas[0].length, k + ': hay títulos repetidos'); for (const f of filas) assert.equal(f.length, filas[0].length, k) }
  const r = Object.fromEntries(hojas.Resumen)
  assert.deepEqual([r.Curso, r['En qué va'], r['Lo tiene'], r['Correcciones por atender'], r['Días desde que se creó'], r['Qué fue'], r['Último movimiento']], [CURSO.curso, 'En diseño y auditoría de calidad', 'Dina Rojas, Gala Restrepo', '1 (1 de la auditoría de calidad)', 20, 'Dina Rojas comentó en U1-T1-R1', serie(new Date(hace(1)))]) // descargar no cuenta como movimiento
  assert.equal(r['Qué está haciendo o qué falta'], 'Dina Rojas: Con correcciones por atender\nGala Restrepo: Hace la auditoría de calidad')
  assert.deepEqual(conTitulos(hojas.Fases).map((f) => [f.Fase, f.Estado, f['Días']]), [['Unidades', 'Terminada', 8], ['Guiones', 'Terminada', 8], ['Diseño', 'En curso', 12], ['Auditoría pedagógica', 'Esperando más temas', 6], ['Auditoría de calidad', 'En curso', 3]])
  assert.deepEqual(conTitulos(hojas.Fases).slice(1, 3).map((f) => f.Nota), ['La fecha en que terminó es aproximada', 'Los primeros 2 días esperó a que se asignara diseñador'])
  assert.deepEqual(conTitulos(hojas.Personas).map((p) => [p['Participa en'], p.Persona, p['Situación'], p.Movimientos]), [['Generó el curso', 'Ana Torres', 'Docente del curso', 2], ['Diseño', 'Dina Rojas', 'Tiene el curso asignado', 2], ['Diseño', 'Laura Quintero', 'Ya no tiene el curso · Roger Pérez eliminó la cuenta', 0], ['Auditoría pedagógica', 'Aura Mejía', 'Tiene el curso asignado', 1], ['Auditoría de calidad', 'Gala Restrepo', 'Tiene el curso asignado', 2]])
  assert.deepEqual(conTitulos(hojas.Temas).map((t) => [t['Código'], t.Guion, t['Auditoría pedagógica'], t['Auditoría de calidad'], t['Envió o aprobó (calidad)']]), [['U1-T1', 'Aprobado', 'Aprobado', '1 corrección', 'Aura Mejía'], ['U1-T2', 'Por aprobar', 'Sin enviar', 'Sin enviar', null]])
  assert.deepEqual(conTitulos(hojas.Recursos).map((x) => [x['Código'], x['Qué es'], x.Estado, x['Auditoría de calidad'], x['Correcciones pedidas']]), [['U1-T1-R1', 'Infografía', 'Aprobado', 'Por corregir', 1], ['U1-T1-R2', 'Video', 'Listo', 'No pasa por auditoría', null], ['U1-T1-R2', 'Actividad del video', 'Por aprobar', 'Sin enviar', 0]]) // el video y su actividad, aparte
  const h = conTitulos(hojas.Historial)
  assert.equal(h.length, HISTORIAL.length)
  assert.deepEqual([h[2].Persona, h[2]['Qué hizo'], h[2].Fase, h[2].Temas, h[2].Fecha], ['Gala Restrepo', 'Pidió corregir la bibliografía de U1-T1-R1', 'Auditoría de calidad', 1, serie(new Date(hace(2)))])
  assert.deepEqual([h[5].Persona, h[5]['Qué hizo']], [null, 'Se generaron 2 recursos']) // lo que hizo Praxia, sin persona
  assert.doesNotMatch(todo, MALO)
})

test('la lista en Excel: los cursos que se ven, con los filtros y quién es de verdad su auditor de calidad', async () => {
  const sinTomar = { ...LISTA, id: 'c3', curso: 'Sin tomar', personas: { ...LISTA.personas, calidad: [persona('gala', 'Gala Restrepo', { asignado: false }), persona('luz', 'Luz Vega', { asignado: false })] } }
  const listo = { ...LISTA, id: 'c4', curso: 'Listo', fases: LISTA.fases.map((f) => ({ ...f, estado: 'hecha', hasta: hace(1) })), tiene: [], aprobado: { en: hace(1), por: 'Gala Restrepo' } }
  const sinDiseno = { ...NUEVO, ultimo: NUEVO.historial[0], fases: [fase('unidades', 'hecha'), fase('guiones', 'hecha'), fase('diseno', 'en_curso', { desde: hace(9), sin_asignar: true }), fase('pedagogica', 'pendiente'), fase('calidad', 'pendiente')], tiene: [{ rol: 'coordinacion', fase: 'diseno', motivo: 'asignar_disenador', personas: [] }] }
  const { blob, nombre } = await exportarLista([LISTA, sinTomar, listo, sinDiseno], { formato: 'excel', filtros: [['Fase', 'Diseño'], ['Búsqueda', '«a/b»']], total: 9, ahora: AHORA }), { hojas, todo, archivos } = await abrirXlsx(blob)
  assert.equal(nombre, 'Seguimiento de cursos - Diseño, «a b» - 2026-12-28.xlsx')
  assert.match(todo, /4 de 9 cursos · Datos del 28 de diciembre de 2026, 3:00.p\..m\. · Filtros: Fase: Diseño, Búsqueda: «a\/b»/)
  const c = conTitulos(hojas.Cursos)
  assert.deepEqual(c.map((x) => [x.Curso, x['En qué va'], x['Días en eso'], x['Lo tiene'], x['Diseñadores'], x['Auditores de calidad']]), [
    [CURSO.curso, 'En diseño y auditoría de calidad', 12, 'Dina Rojas, Gala Restrepo', 'Dina Rojas', 'Gala Restrepo'], ['Sin tomar', 'En diseño y auditoría de calidad', 12, 'Dina Rojas, Gala Restrepo', 'Dina Rojas', 'Sin asignar'],
    ['Listo', 'Curso aprobado', null, 'Terminado', 'Dina Rojas', 'Gala Restrepo'], ['Recién creado', 'En diseño', 9, 'Coordinación', 'Sin asignar', null]])
  assert.equal(c[0].Programa, '=SUMA(A1)'); assert.doesNotMatch(todo, /<f>/) // va como texto: no se ejecuta
  assert.equal(hojas.Fases.length - 1, 20) // cinco fases por curso
  assert.match(archivos['xl/worksheets/sheet1.xml'], /<autoFilter ref="A4:W8"\/>/)
  assert.doesNotMatch(todo, MALO)
  // un servidor sin reiniciar no dice quién está asignado: la columna queda vacía, no con todos los que podrían tomarlo
  const viejo = await abrirXlsx((await exportarLista([{ ...LISTA, personas: { ...LISTA.personas, calidad: [persona('gala', 'Gala Restrepo')] } }], { formato: 'excel', ahora: AHORA })).blob)
  assert.equal(conTitulos(viejo.hojas.Cursos)[0]['Auditores de calidad'], null)
})

test('en PDF: el curso y la lista traen a todos y dicen de cuándo son los datos', async () => {
  const uno = await exportarCurso(CURSO, { formato: 'pdf', ahora: AHORA }), a = await abrirPdf(uno.blob)
  assert.equal(uno.nombre, 'Seguimiento - Ética «paz» & vida - 2026-12-28.pdf'); assert.equal(uno.blob.type, 'application/pdf')
  for (const t of [CURSO.curso, 'Ana Torres', 'Dina Rojas', 'Laura Quintero', 'Aura Mejía', 'Gala Restrepo', '28 de diciembre de 2026, 3:00 p. m.', 'U1-T1-R2', 'Lo tiene ahora', 'Recorrido', 'Quién participa', 'Quién hizo qué', 'Historial', 'Página 1 de ' + a.paginas.length]) assert.ok(a.texto.includes(t), 'falta «' + t + '»')
  const varios = await exportarLista([LISTA, { ...LISTA, curso: 'Otro' }], { formato: 'pdf', filtros: [['Persona', 'Dina Rojas']], total: 5, ahora: AHORA }), b = await abrirPdf(varios.blob)
  assert.equal(varios.nombre, 'Seguimiento de cursos - Dina Rojas - 2026-12-28.pdf')
  for (const t of ['2 de 5 cursos', 'Filtros: ', 'Persona: Dina Rojas', 'Otro', '1 por corregir', 'Página 1 de 1']) assert.ok(b.texto.includes(t), 'falta «' + t + '»')
  for (const x of [a, b]) assert.doesNotMatch(x.texto, MALO)
})

test('en PDF, lo que sigue en otra página repite su rótulo y ninguna raya lo tacha', async () => {
  const muchos = [...Array(9).keys()].map((i) => asignada('d' + i, 'Diseñador ' + i, 10)), sigue = { dia: 0, rol: 0 }
  const fases = CURSO.fases.map((f) => (f.clave === 'guiones' ? { ...f, desde: hace(12, 0.5) } : f)) // «Aprox. menos de 1 h»: el texto más largo del recorrido
  for (let n = 1; n <= 36; n++) { // en alguno de estos largos queda un solo renglón del día, o una sola persona, en la página siguiente
    const unDia = [...Array(n).keys()].map((i) => paso('x' + i, 'aud_comentario', 1, 'Dina Rojas', { nivel: 2, codigo: 'U1-T1-R' + i }))
    const { paginas, texto } = await abrirPdf((await exportarCurso({ ...CURSO, fases, personas: { ...CURSO.personas, auditores: muchos.slice(0, n % 10), disenadores: muchos }, historial: [...unDia, ...HISTORIAL.slice(3)] }, { formato: 'pdf', ahora: AHORA })).blob)
    sigue.dia += texto.split('Domingo (sigue)').length - 1; sigue.rol += texto.split(/Auditoría\s+pedagógica\s+\(sigue\)|Diseño \(sigue\)/).length - 1
    paginas.forEach((p, i) => assert.deepEqual(tachados(p), [], n + ' pasos, página ' + (i + 1)))
  }
  assert.ok(sigue.dia > 5 && sigue.rol > 2, JSON.stringify(sigue)) // la prueba sí pasó por esos casos
})

test('lo que las personas escribieron no va en ningún archivo', async () => {
  const palabra = /tabla|quedó mal/
  for (const formato of ['excel', 'pdf']) for (const { blob } of [await exportarCurso(CURSO, { formato, ahora: AHORA }), await exportarLista([LISTA], { formato, ahora: AHORA })]) {
    const { todo, texto } = formato === 'excel' ? await abrirXlsx(blob) : await abrirPdf(blob)
    assert.doesNotMatch(todo || texto, palabra); assert.doesNotMatch(todo || texto, /@correo\.co/) // tampoco los correos
  }
})

test('un curso recién creado, sin unidades ni nadie asignado, también se exporta', async () => {
  const { hojas, todo } = await abrirXlsx((await exportarCurso(NUEVO, { formato: 'excel', ahora: AHORA })).blob)
  assert.deepEqual([hojas.Temas[1], hojas.Recursos[1]], [['Todavía no hay unidades.'], ['Todavía no hay recursos.']])
  assert.deepEqual(conTitulos(hojas.Personas).slice(1).map((p) => [p.Persona, p['Situación']]), [['Sin asignar', 'Aún no se envía a diseño'], ['Sin asignar', 'Lo asigna la coordinación'], ['Sin asignar', 'Nadie tiene este rol todavía']])
  const { texto } = await abrirPdf((await exportarCurso(NUEVO, { formato: 'pdf', ahora: AHORA })).blob)
  assert.ok(texto.includes('Todavía no hay unidades.'))
  for (const x of [todo, texto]) assert.doesNotMatch(x, MALO)
})

test('un curso por módulos lo dice en sus archivos; en la lista, cada renglón con su palabra', async () => {
  const enUnidades = (c) => ({ ...c, fases: [fase('unidades', 'en_curso', { total: 3, hechos: 1 }), ...['guiones', 'diseno', 'pedagogica', 'calidad'].map((k) => fase(k, 'pendiente'))], tiene: [{ rol: 'docente', fase: 'unidades', motivo: null, personas: [{ id: 'ana', nombre: 'Ana Torres' }] }] })
  const modulos = { ...CURSO, curso: 'Diplomado', agrupacion: 'modulo', historial: [paso('1', 'guiones_generados', 3, 'Ana Torres', { unidad: 1 }), ...HISTORIAL.slice(3)], unidades: [{ ...CURSO.unidades[0], nombre: 'Fundamentos', aprobada: true }] }
  const { hojas, todo } = await abrirXlsx((await exportarCurso(modulos, { formato: 'excel', ahora: AHORA })).blob)
  assert.equal(hojas.Fases[1][0], 'Módulos'); assert.equal(Object.fromEntries(hojas.Resumen)['Módulos'], 1)
  assert.equal(conTitulos(hojas.Historial)[0]['Qué hizo'], 'Generó los guiones del Módulo 1'); assert.doesNotMatch(todo, /unidad/i)
  const { texto } = await abrirPdf((await exportarCurso(modulos, { formato: 'pdf', ahora: AHORA })).blob)
  for (const t of ['Módulo 1', 'Módulo aprobado', 'Módulos']) assert.ok(texto.includes(t), 'falta «' + t + '»')
  assert.doesNotMatch(texto, /unidad/i)
  const normal = await abrirPdf((await exportarCurso({ ...CURSO, unidades: [{ ...CURSO.unidades[0], aprobada: true }] }, { formato: 'pdf', ahora: AHORA })).blob)
  assert.ok(normal.texto.includes('Unidad aprobada')); assert.doesNotMatch(normal.texto, /módulo/i)
  const lista = [enUnidades({ ...LISTA, ultimo: modulos.historial[0] }), enUnidades({ ...LISTA, curso: 'Diplomado', agrupacion: 'modulo', ultimo: modulos.historial[0] })]
  const c = conTitulos((await abrirXlsx((await exportarLista(lista, { formato: 'excel', ahora: AHORA })).blob)).hojas.Cursos)
  assert.deepEqual(c.map((x) => [x['En qué va'], x['Último movimiento: qué fue'] ?? x['Qué fue']]), [['En unidades', 'Ana Torres generó los guiones de la Unidad 1'], ['En módulos', 'Ana Torres generó los guiones del Módulo 1']])
  const b = (await abrirPdf((await exportarLista(lista, { formato: 'pdf', ahora: AHORA })).blob)).texto
  for (const t of ['En unidades', 'En módulos', 'Crea y aprueba las unidades', 'Crea y aprueba los módulos']) assert.ok(b.replace(/\s+/g, ' ').includes(t), 'falta «' + t + '»')
})

// ---------------------------------------------------------------- xlsx.js
test('xlsx: columnas, fechas y números de verdad; los textos, tal cual', async () => {
  assert.deepEqual([0, 25, 26, 701, 702].map(letra), ['A', 'Z', 'AA', 'ZZ', 'AAA'])
  assert.equal(serie(new Date(2026, 11, 31, 12, 0)), 46387.5)
  const columnas = [{ t: 'Uno', ancho: 20 }, { t: 'Dos', ancho: 20, tipo: 'num' }, { t: 'Tres', ancho: 20, tipo: 'dia' }]
  const { hojas, archivos } = await abrirXlsx(await crearXlsx([{ nombre: "L'hoja", titulo: 'T', apoyo: 'a', columnas, filas: [['<b>&"\u0007 ñ', 3, AHORA], [{ v: 'Mal', e: 'corregir' }, 0, null], ['dos\nrenglones', false, undefined]] }, { nombre: 'Nada', titulo: 'T', apoyo: '', columnas, filas: [], vacia: 'No hay.' }]))
  assert.deepEqual(hojas["L'hoja"], [['Uno', 'Dos', 'Tres'], ['<b>&" ñ', 3, serie(AHORA)], ['Mal', 0, null], ['dos\nrenglones', null, null]])
  assert.deepEqual(hojas.Nada.slice(1), [['No hay.']])
  const altos = [...archivos['xl/worksheets/sheet1.xml'].matchAll(/<row r="[567]" ht="(\d+)"/g)].map((m) => Number(m[1]))
  assert.deepEqual(altos, [22, 22, 37]) // la de dos renglones, más alta
  assert.match(archivos['xl/workbook.xml'], /'L''hoja'!\$A\$4:\$C\$7/)
})

// ---------------------------------------------------------------- pdf.js
test('pdf: mide como Helvetica, parte los renglones y cambia lo que esa letra no trae', () => {
  assert.deepEqual([medir('A', 1000), medir('A', 1000, true), medir('ñ', 1000), medir('1 ', 1000)], [667, 722, 556, 834])
  assert.equal(limpio('ő → “ñ” 🎓 Ж\u202f1'), 'o – “ñ”  ?\u00a01')
  const r = renglones('uno dos tres cuatro', medir('uno dos', 10) + 0.1, 10).map((l) => l.map((q) => q.t).join(''))
  assert.deepEqual(r, ['uno dos', 'tres', 'cuatro'])
  assert.deepEqual(renglones('20\u00a0días', 20, 10).length > 1, true) // no cabe ni partido por el espacio duro: se parte por letras
  assert.deepEqual(renglones('a 20\u00a0días', medir('20 días', 10) + 1, 10).map((l) => l.map((q) => q.t).join('')), ['a', '20\u00a0días'])
  const [corto] = renglones('un texto bastante largo que no cabe', 60, 10, 1), t = corto.map((q) => q.t).join('')
  assert.ok(t.endsWith('…') && medir(t, 10) <= 60, t)
  const mezcla = renglones([{ t: 'Ana ', b: true }, { t: 'publicó ' }, { t: 'U1', b: true }, { t: ', y ya' }], 500, 10)[0]
  assert.deepEqual(mezcla.map((q) => [q.t, Boolean(q.b)]), [['Ana', true], [' publicó', false], [' U1', true], [', y ya', false]])
})

test('pdf: el índice apunta a cada objeto y cada página trae su contenido', async () => {
  const pdf = crearPdf({ ancho: 200, alto: 100, titulo: 'Ñandú 🎓', fecha: AHORA })
  for (const t of ['una (1)', 'dos \\ <2>']) { pdf.pagina(); pdf.caja(0, 0, 10, 10, '#ff0000', 3); pdf.linea(0, 0, 9, 9, '#000000'); pdf.trazo('M0 0h5v5H0zm1 1c1 1 2 2 3 3s1 1 2 2z', '#00ff00'); pdf.texto(t, 10, 50) }
  const { s, indice, lugares, paginas, texto } = await abrirPdf(await pdf.cerrar())
  assert.ok(s.startsWith('%PDF-1.7\n') && s.endsWith('%%EOF\n')); assert.equal(s.slice(indice, indice + 4), 'xref')
  lugares.forEach((l, i) => assert.ok(s.startsWith(i + 1 + ' 0 obj', l), 'objeto ' + (i + 1)))
  assert.equal(lugares.length, 9); assert.match(s, /\/Type \/Pages \/Count 2 /); assert.equal(paginas.length, 2)
  assert.equal(texto, 'una (1) dos \\ <2>'); paginas.forEach((p) => assert.doesNotMatch(p, /NaN|undefined/))
})
