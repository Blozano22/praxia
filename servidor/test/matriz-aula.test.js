// «Matriz del aula»: estructura leída de los DOCUMENTOS DE LA UNIDAD (Google Docs; sin red en las pruebas: fixture + fetch simulado), xlsx armado sobre la plantilla oficial (sin IA, sin inventar),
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
import { CATALOGO, recursoDeCatalogo, actividadDeCatalogo, cargarPrefijos, actividadPorPrefijo } from '../src/matriz-aula/catalogo.js'
import { extraerEstructura } from '../src/matriz-aula/estructura.js'
import { idDeDocumento, descargarDocumento, parsearDocumento, cargarDocumentos } from '../src/matriz-aula/documento-unidad.js'
import { armarXlsx, auditarXlsx, leerCeldas } from '../src/matriz-aula/xlsx.js'
import { generarEstructura, generarMatriz, nombreArchivo, RUTA_PLANTILLA } from '../src/matriz-aula/generador.js'

const aqui = path.dirname(fileURLToPath(import.meta.url))
const MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
const referencia = path.join(aqui, '..', '..', '.claude', 'agents', 'referencia', 'Arquitectura del aula - plantilla.xlsx')
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex')
const plantilla = () => fs.readFileSync(RUTA_PLANTILLA)
// El archivo lleva «Configuración» como nueva E desde la fila 12: `descorrer` devuelve las celdas con las letras de la plantilla (sin esa columna) para comparar con el modelo.
const atras = (l) => String.fromCharCode(l.charCodeAt(0) - 1)
const descorrer = (cs) => cs.filter((c) => !(c.fila >= 12 && c.col === 'E')).map((c) => (c.fila >= 12 && c.col > 'E' ? { ...c, col: atras(c.col), ref: atras(c.col) + c.fila } : c))
const rotulos = (celdas) => celdas.filter((c) => c.valor !== '')
const col = (celdas, letra) => celdas.filter((c) => c.col === letra && c.fila >= 13).map((c) => c.valor)
const pintadasCrudas = async (buf) => {
  const z = await JSZip.loadAsync(buf); const st = await z.file('xl/styles.xml').async('string'); const xml = await z.file('xl/worksheets/sheet1.xml').async('string')
  const rellenos = st.match(/<fills[\s\S]*?<\/fills>/)[0].split('<fill>').slice(1).map((f) => f.includes('FFFFF2CC'))
  const xfs = st.match(/<cellXfs[\s\S]*?<\/cellXfs>/)[0].match(/<xf [\s\S]*?(?:\/>|<\/xf>)/g)
  const amar = new Set(xfs.flatMap((x, i) => (rellenos[Number(/fillId="(\d+)"/.exec(x)[1])] ? [String(i)] : [])))
  return [...xml.matchAll(/<c r="([A-Z]+\d+)" s="(\d+)"/g)].filter((m) => amar.has(m[2])).map((m) => m[1])
}
// Amarillas con las letras de la plantilla (sin «Configuración»); `pintadasCrudas` las da tal cual están en el archivo.
const pintadas = async (buf) => { return (await pintadasCrudas(buf)).map((r) => { const [, l, n] = /^([A-Z]+)(\d+)$/.exec(r); return Number(n) >= 12 && l > 'E' ? atras(l) + n : r }) }

test('la plantilla de servidor/recursos es idéntica (hash) a la de referencia del subagente', { skip: !fs.existsSync(referencia) && '.claude/ no se versiona: la copia de referencia solo existe en la máquina local' }, () => {
  assert.equal(sha(plantilla()), sha(fs.readFileSync(referencia)))
})

const TEXTO = fs.readFileSync(path.join(aqui, 'fixtures', 'documento-unidad-ejemplo.txt'), 'utf8')
const URL_DOC = 'https://docs.google.com/document/d/1Z_GS0lhkFDQogiENbTGvK78Qit3BgOJXfNc0WzVDK4s/edit?usp=sharing'
const datos = () => ({ id: 'c1', curso: 'Fundamentos de Administración', programa: 'Gestión del Servicio de Policía', syllabus: { documentos: [{ unidad: 1, nombre: 'U1', url: URL_DOC, aprobado: true }] } })
const docs = (texto = TEXTO) => [{ unidad: 1, nombre: 'U1', url: URL_DOC, doc: parsearDocumento(texto), error: '' }]
const generar = (texto) => generarMatriz({ datos: datos(), correo: 'ana@u.co', plantilla: plantilla(), documentos: docs(texto) })
const resp = (estado, cuerpo = '', tipo = 'text/plain; charset=utf-8', cab = {}) => ({ status: estado, ok: estado >= 200 && estado < 300, headers: { get: (k) => ({ 'content-type': tipo, ...cab })[k.toLowerCase()] ?? null }, text: async () => cuerpo })
const celdasDe = async (texto) => { const g = await generar(texto); const crudas = await leerCeldas(g.archivo); return { g, crudas } }
// filas del cuerpo como { fila, A..K } con las letras del archivo
const filasDe = (crudas) => { const m = new Map(); for (const c of crudas) if (c.fila >= 13 && c.valor !== '') m.set(c.fila, { ...(m.get(c.fila) || { fila: c.fila }), [c.col]: c.valor }); return [...m.values()] }
const RUBICA = 'Rúbica de actividad calificable'
const ID = '1Z_GS0lhkFDQogiENbTGvK78Qit3BgOJXfNc0WzVDK4s'

// ---------------- documento de la unidad: descarga segura ----------------
test('documento: solo https://docs.google.com/document/d/<ID>; otros hosts, http, credenciales o ID raro = sin ID y sin petición (SSRF)', async () => {
  assert.equal(idDeDocumento(URL_DOC), ID)
  assert.equal(idDeDocumento(`https://docs.google.com/document/u/0/d/${ID}/export?format=txt`), ID)
  for (const mala of [`http://docs.google.com/document/d/${ID}`, `https://evil.com/document/d/${ID}`, `https://docs.google.com.evil.com/document/d/${ID}`,
    `https://docs.google.com@evil.com/document/d/${ID}`, `https://user:pw@docs.google.com/document/d/${ID}`, `https://docs.google.com:8080/document/d/${ID}`,
    `https://docs.google.com/spreadsheets/d/${ID}`, 'https://docs.google.com/document/d/corto', 'https://docs.google.com/document/d/../../etc/passwd',
    `https://169.254.169.254/document/d/${ID}`, 'javascript:alert(1)', '', null, undefined, 5]) {
    assert.equal(idDeDocumento(mala), null, String(mala))
    let llamadas = 0
    assert.deepEqual(await descargarDocumento(mala, { fetchFn: async () => { llamadas++; return resp(200, 'x') }, cache: new Map() }), { error: 'url' })
    assert.equal(llamadas, 0)
  }
})

test('documento: descarga la exportación txt sin credenciales ni redirecciones a otro host; 401/403/404 = sin acceso; caché de 10 min', async () => {
  const visto = []
  const ok = async (u, o) => { visto.push([u, o.redirect, o.credentials]); return resp(200, 'hola') }
  const cache = new Map()
  assert.deepEqual(await descargarDocumento(URL_DOC, { fetchFn: ok, cache }), { texto: 'hola' })
  assert.deepEqual(visto[0], [`https://docs.google.com/document/d/${ID}/export?format=txt`, 'manual', 'omit'])
  await descargarDocumento(URL_DOC, { fetchFn: ok, cache }); assert.equal(visto.length, 1) // caché
  await descargarDocumento(URL_DOC, { fetchFn: ok, cache, ahora: () => Date.now() + 11 * 60 * 1000 }); assert.equal(visto.length, 2) // vencida
  for (const e of [401, 403, 404]) assert.deepEqual(await descargarDocumento(URL_DOC, { fetchFn: async () => resp(e), cache: new Map() }), { error: 'sin_acceso' })
  assert.deepEqual(await descargarDocumento(URL_DOC, { fetchFn: async () => resp(500), cache: new Map() }), { error: 'red' })
  assert.deepEqual(await descargarDocumento(URL_DOC, { fetchFn: async () => { throw new Error('caído') }, cache: new Map() }), { error: 'red' })
  // pantalla de inicio de sesión: redirección a otro host (no se sigue) o HTML en vez de texto
  let salidas = 0
  const aLogin = async () => { salidas++; return resp(302, '', 'text/html', { location: 'https://accounts.google.com/ServiceLogin?x=1' }) }
  assert.deepEqual(await descargarDocumento(URL_DOC, { fetchFn: aLogin, cache: new Map() }), { error: 'sin_acceso' }); assert.equal(salidas, 1)
  assert.deepEqual(await descargarDocumento(URL_DOC, { fetchFn: async () => resp(302, '', 'text/html', { location: 'http://127.0.0.1:3001/x' }), cache: new Map() }), { error: 'sin_acceso' })
  assert.deepEqual(await descargarDocumento(URL_DOC, { fetchFn: async () => resp(200, '<html>', 'text/html'), cache: new Map() }), { error: 'sin_acceso' })
  // exportación real: 307 a doc-XX-docstext.googleusercontent.com y luego 200
  const vistos = []
  const aExport = async (u) => { vistos.push(u); return vistos.length === 1 ? resp(307, '', 'text/html', { location: `https://doc-0g-c8-docstext.googleusercontent.com/export/abc/${ID}?format=txt` }) : resp(200, 'desde googleusercontent') }
  assert.deepEqual(await descargarDocumento(URL_DOC, { fetchFn: aExport, cache: new Map() }), { texto: 'desde googleusercontent' }); assert.equal(vistos.length, 2)
  for (const malo of ['https://evil.com/x', 'https://googleusercontent.com/x', 'https://doc-0g-c8-docstext.googleusercontent.com.evil.com/x', 'https://doc-0g-c8-otro.googleusercontent.com/x', 'https://evil-docstext.googleusercontent.com/x',
    'http://doc-0g-c8-docstext.googleusercontent.com/x', 'https://doc-0g-c8-docstext.googleusercontent.com:8443/x', 'https://u:p@doc-0g-c8-docstext.googleusercontent.com/x', 'https://accounts.google.com/ServiceLogin']) {
    let k = 0
    assert.deepEqual(await descargarDocumento(URL_DOC, { fetchFn: async () => { k++; return resp(307, '', 'text/html', { location: malo }) }, cache: new Map() }), { error: 'sin_acceso' }, malo); assert.equal(k, 1)
  }
  // redirección interna a docs.google.com: sí se sigue, con tope de saltos
  let n = 0
  const interna = async () => (n++ === 0 ? resp(307, '', 'text/html', { location: '/otro?format=txt' }) : resp(200, 'final'))
  assert.deepEqual(await descargarDocumento(URL_DOC, { fetchFn: interna, cache: new Map() }), { texto: 'final' })
  assert.deepEqual(await descargarDocumento(URL_DOC, { fetchFn: async () => resp(302, '', 'text/html', { location: '/otra' }), cache: new Map() }), { error: 'red' })
  assert.deepEqual(await descargarDocumento(URL_DOC, { fetchFn: async () => resp(200, 'x'.repeat(2_000_001)), cache: new Map() }), { error: 'grande' })
})

test('documentos del curso: sin enlace, enlace ajeno, sin acceso o ilegible = mensaje claro y la matriz no se rompe', async () => {
  const d = { syllabus: { documentos: [
    { unidad: 1, nombre: 'A', url: URL_DOC }, { unidad: 2, nombre: 'B', url: '' }, { unidad: 3, nombre: 'C', url: `https://evil.com/document/d/${ID}` },
    { unidad: 4, nombre: 'D', url: URL_DOC.replace('1Z_GS', '1Y_GS') }, { unidad: 'x', url: URL_DOC }, null
  ] } }
  const fetchFn = async (u) => (u.includes('1Y_GS') ? resp(200, 'sin estructura alguna') : resp(403))
  const lista = await cargarDocumentos(d, { fetchFn, cache: new Map() })
  assert.deepEqual(lista.map((x) => [x.unidad, x.error]), [[1, 'sin_acceso'], [2, 'sin_url'], [3, 'url'], [4, 'vacio']])
  const e = extraerEstructura(d, { documentos: lista })
  assert.ok(e.pendientes.includes('Documento de la unidad 1 sin acceso (compártelo con enlace)'))
  assert.ok(e.pendientes.some((p) => /unidad 2 sin enlace/.test(p)))
  assert.equal(e.conteo.unidades, 4); assert.equal(e.conteo.temas, 0)
  const g = await generarMatriz({ datos: d, correo: 'a@b.co', plantilla: plantilla(), documentos: lista })
  assert.deepEqual(g.auditoria, { diferencias: 0, detalle: [] })
  assert.ok(g.pendientes.some((p) => /sin acceso/.test(p)))
  assert.deepEqual(await cargarDocumentos({}, { fetchFn }), [])
})

// ---------------- documento de la unidad: lectura ----------------
test('lector: datos generales, unidad, temas, subtemas, recursos, actividades y tabla final con porcentajes (fixture real)', () => {
  const p = parsearDocumento(TEXTO)
  assert.deepEqual(p.info, { programa: 'Doctorado en Seguridad y Convivencia', nivel: 'Doctorado', asignatura: 'Electiva IV: Estrategias de Negociación, Mediación y Diálogo Social' })
  assert.equal(p.unidad.nombre, 'Conceptos fundamentales sobre los conflictos y la gestión de los conflictos')
  assert.match(p.unidad.presentacion, /^Presentación de diapositivas/)
  assert.deepEqual(p.temas.map((t) => [t.n, t.subtemas.length]), [[1, 3], [2, 3], [3, 3], [4, 3]])
  assert.equal(p.temas[0].nombre, 'Dinámicas y elementos del conflicto en Colombia')
  assert.deepEqual(p.temas[0].subtemas.map((s) => s.n), [1, 2, 3])
  const s1 = p.temas[0].subtemas[0]
  assert.match(s1.metodologia, /^Aprendizaje Basado en Problemas/)
  assert.deepEqual(s1.recursos.map((r) => [r.grupo, r.tipo]), [['Recursos de lectura y profundización académica', 'Lecturas fundamentales diagramadas'], ['Representación y organización visual', 'Mapas conceptuales interactivos']])
  assert.ok(s1.recursos[0].titulo.startsWith('Dinámicas históricas')); assert.equal(s1.recursos[0].actividad, null) // «No aplica»
  assert.equal(s1.recursos[1].actividad.nombre, 'Formulación de un problema de investigación'); assert.ok(s1.recursos[1].actividad.texto.length > 10)
  const rs = p.temas.flatMap((t) => t.subtemas.flatMap((s) => s.recursos))
  assert.equal(rs.length, 24); assert.equal(rs.filter((r) => r.actividad).length, 12)
  assert.deepEqual(p.calificables.map((c) => [c.tipoEvaluacion, c.mecanismo, c.temas, c.porcentaje]), [
    ['Formativa', 'Estudio de caso comparativo', [1, 2], 5], ['Formativa', 'Clasificación con criterios técnicos', [3, 4], 5],
    ['Sumativa', 'Producto integrador con contexto profesional', 'todos', 12], ['Actividad de autoaprendizaje', 'Investigación comparativa entre territorios', [3], 3]])
  assert.deepEqual(p.avisos, [])
})

test('lector: tolera CRLF, líneas en blanco, mayúsculas, espacios y «TEMA 1 -»; basura no rompe ni inventa', () => {
  const raro = TEXTO.replace(/\r?\n/g, '\r\n').replace(/\n/g, '\n\n').replace('Tema 1: ', 'TEMA 1 - ').replace('Después de abordar los siguientes temas', 'DESPUES DE ABORDAR LOS SIGUIENTES TEMAS').replace('5%', ' 5 % ')
  const p = parsearDocumento(raro)
  assert.deepEqual(p.temas.map((t) => [t.n, t.subtemas.length]), [[1, 3], [2, 3], [3, 3], [4, 3]]); assert.equal(p.temas[0].nombre, 'Dinámicas y elementos del conflicto en Colombia')
  assert.deepEqual(p.calificables.map((c) => c.porcentaje), [5, 5, 12, 3]); assert.deepEqual(p.calificables[0].temas, [1, 2])
  for (const x of ['', null, undefined, 'solo texto\nsin estructura', '\u0000\u0001', 'Tema 1: x\n1. sub\nuna línea suelta']) {
    const v = parsearDocumento(x); assert.ok(Array.isArray(v.temas) && Array.isArray(v.calificables))
  }
  assert.deepEqual(parsearDocumento('sin nada').temas, [])
})

// ---------------- estructura desde el documento ----------------
test('estructura: unidad → temas → subtemas → recursos y actividades salen SOLO del documento (nada de guiones ni datos del curso)', () => {
  const d = { ...datos(), guionesUnidad: { 1: { archivos: [{ tema: 9, nombre_tema: 'DEL GUION', guion: { recursos: [{ id: 'U1-T9-OVA1', titulo: 'DEL GUION' }] } }] } }, temas: { 1: { 9: { nombre: 'EDITADO' } } } }
  const e = extraerEstructura(d, { correo: 'ana@u.co', documentos: docs() })
  assert.deepEqual(e.conteo, { unidades: 1, temas: 4, subtemas: 12, recursos: 24, actividades: 12, calificables: 1 })
  assert.equal(e.nivel, 'Doctorado'); assert.equal(e.programa, 'Doctorado en Seguridad y Convivencia'); assert.match(e.asignatura, /^Electiva IV/)
  assert.ok(!JSON.stringify(e).includes('DEL GUION') && !JSON.stringify(e).includes('EDITADO'))
  assert.equal(e.unidades[0].nombre, 'Conceptos fundamentales sobre los conflictos y la gestión de los conflictos')
  assert.deepEqual(e.videoAudio, [['Microlearning', 0], ['Video académico', 3], ['Podcast', 2]])
  assert.ok(!e.pendientes.some((p) => /Fuera del catálogo|sin tipo/.test(p)))
  for (const raro of [null, undefined, {}, 5, { syllabus: { documentos: 'x' } }]) { const v = extraerEstructura(raro, {}); assert.equal(v.conteo.unidades, 0); assert.ok(v.pendientes.length > 0) }
})

test('estructura: tipo de recurso literal del documento (catálogo: Video/Audio/HTML) y actividad por el nombre antes de «:»', () => {
  const e = extraerEstructura(datos(), { documentos: docs() })
  const rs = e.unidades[0].temas.flatMap((t) => t.subtemas.flatMap((s) => s.recursos))
  const por = (re) => rs.filter((r) => re.test(r.tipo))
  assert.ok(por(/^Videos acad/).length === 3 && por(/^Videos acad/).every((r) => r.formatoMatriz === 'Video' && r.videoAudio === 'Video académico'))
  assert.ok(por(/^Podcasts?$/).length === 2 && por(/^Podcasts?$/).every((r) => r.formatoMatriz === 'Audio' && r.videoAudio === 'Podcast'))
  assert.ok(por(/^Infograf.as est/).every((r) => r.formatoMatriz === 'HTML' && r.videoAudio === ''))
  const a = rs[1].actividad
  assert.deepEqual([a.tipo, a.categoria, a.catalogo, a.calificable], ['Formulación de un problema de investigación', 'Entregable', 'ACT-E-03-DOC', false])
})

test('estructura: fuera del catálogo (tipo de recurso o actividad) queda literal/vacío, amarillo y contado', async () => {
  const t = TEXTO.replace('Infografías estáticas', 'Holograma imaginario').replace('Elaboración de artículos:', 'Hazaña inexistente:')
  const e = extraerEstructura(datos(), { documentos: docs(t) })
  assert.ok(e.pendientes.includes('Fuera del catálogo: 2')); assert.ok(e.pendientes.includes('Actividades sin tipo: 1 de 12'))
  const { crudas, g } = await celdasDe(t)
  const f = filasDe(crudas)
  const rec = f.find((x) => x.D === 'Holograma imaginario'); assert.ok(rec); assert.equal(rec.F, 'h5p'); assert.equal(rec.G, undefined)
  const act = f.find((x) => x.C === 'Hazaña inexistente'); assert.ok(act); assert.equal(act.D, undefined); assert.equal(act.E, undefined)
  const amarillas = await pintadasCrudas(g.archivo)
  assert.ok(amarillas.includes('D' + act.fila) && amarillas.includes('F' + act.fila)) // D y Formato (F, tras Configuración)
  assert.deepEqual(g.auditoria, { diferencias: 0, detalle: [] })
})

test('calificables: solo lo que la tabla final trae con porcentaje; «Entregable Calificable», % en Observaciones y rúbrica debajo', async () => {
  const { crudas, g } = await celdasDe()
  const f = filasDe(crudas)
  const cal = f.filter((x) => /Calificable$/.test(x.D || ''))
  assert.equal(cal.length, 1)
  assert.deepEqual([cal[0].C, cal[0].D, cal[0].E, cal[0].F, cal[0].G, cal[0].I], ['Investigación comparativa entre territorios', 'Entregable Calificable', 'Entregable calificable', 'html', undefined, '3 %'])
  const sig = f.find((x) => x.fila === cal[0].fila + 1); assert.deepEqual([sig.D, sig.F, sig.G], [RUBICA, 'html', undefined])
  const tema3 = f.find((x) => x.A === 'Tema 3').fila, tema4 = f.find((x) => x.A === 'Tema 4').fila
  assert.ok(cal[0].fila > tema3 && cal[0].fila < tema4) // «Después de abordar el siguiente tema: 3»
  const otras = f.filter((x) => x.E === 'Entregable' && x.fila !== cal[0].fila)
  assert.equal(otras.length, 11); assert.ok(otras.every((x) => x.D === 'Entregable' && x.I === undefined))
  assert.equal(f.filter((x) => x.D === RUBICA).length, 1)
  assert.equal(g.conteo.calificables, 1)
  // evaluaciones: formativa 1 tras el tema 2, formativa 2 tras el tema 4, sumativa al final; % y rúbrica en la fila siguiente
  const ev = f.filter((x) => /^Evaluación /.test(x.A || ''))
  assert.deepEqual(ev.map((x) => x.A), ['Evaluación formativa 1', 'Evaluación formativa 2', 'Evaluación Sumativa 1'])
  assert.ok(ev[0].fila > f.find((x) => x.A === 'Tema 2').fila && ev[0].fila < tema3)
  assert.ok(ev[1].fila > tema4 && ev[1].fila < ev[2].fila)
  const sigs = ev.map((x) => f.find((y) => y.fila === x.fila + 1))
  assert.deepEqual(sigs.map((x) => [x.C, x.I]), [['Rúbrica', '5 %'], ['Rúbrica', '5 %'], ['Rúbrica', '12 %']])
  assert.deepEqual(g.auditoria, { diferencias: 0, detalle: [] })
})

test('calificables: sin porcentaje no hay calificable ni rúbrica de actividad; la formativa sin % no inventa uno', async () => {
  const t = TEXTO.replace(/^\s*3%\s*$/m, '').replace(/^\s*5%\s*$/m, '')
  const { crudas } = await celdasDe(t)
  const f = filasDe(crudas)
  assert.equal(f.filter((x) => /Calificable/.test(x.D || '')).length, 0); assert.equal(f.filter((x) => x.D === RUBICA).length, 0)
  assert.deepEqual(f.filter((x) => /^Evaluación /.test(x.A || '')).map((x) => f.find((y) => y.fila === x.fila + 1).I), [undefined, '5 %', '12 %'])
})

test('cuadro de videos y audio (G1:J2) sale de los tipos del documento; el Enlace va vacío en todas las filas', async () => {
  const { crudas, g } = await celdasDe()
  const v = (ref) => (crudas.find((c) => c.ref === ref) || {}).valor
  assert.deepEqual(['G', 'H', 'I', 'J'].map((l) => v(l + '1')), ['Microlearning', 'Video académico', 'Podcast', 'Total videos y audio'])
  assert.deepEqual(['G', 'H', 'I', 'J'].map((l) => v(l + '2')), ['0', '3', '2', '5'])
  assert.ok(!filasDe(crudas).some((x) => x.G && !/^Tema \d$/.test(x.G)))
  assert.equal(g.conteo.recursos, 24)
})

test('vista: coincide con el xlsx (calificable, porcentaje, rúbrica) y no depende de guiones', async () => {
  const vista = await generarEstructura({ datos: datos(), documentos: docs() })
  const planas = []; const recorrer = (o) => { if (Array.isArray(o)) o.forEach(recorrer); else if (o && typeof o === 'object') { if ('clase' in o) planas.push(o); Object.values(o).forEach(recorrer) } }
  recorrer(vista)
  const cal = planas.filter((x) => x.calificable)
  assert.deepEqual(cal.map((x) => [x.porcentaje, x.configuracion]), [['3 %', 'Entregable calificable']])
  assert.ok(planas.filter((x) => x.configuracion && !x.calificable).every((x) => /^(Actividad|Entregable)$/.test(x.configuracion))) // de práctica: sin «calificable»
  assert.equal(planas.filter((x) => x.clase === 'rubrica').length, 1)
  assert.equal(vista.estadisticas.totales.recursos, 24); assert.equal(vista.estadisticas.totales.evaluaciones, 3)
  assert.deepEqual((await generarEstructura({ datos: {}, documentos: [] })).unidades, [])
})

test('xlsx: conserva los rótulos exactos de la plantilla y la hoja «Hoja 1»; el encabezado sale del documento', async () => {
  const { archivo } = await generar()
  const z = await JSZip.loadAsync(archivo)
  assert.match(await z.file('xl/workbook.xml').async('string'), /name="Hoja 1"/)
  const c = await leerCeldas(archivo)
  const v = (ref) => (c.find((x) => x.ref === ref) || {}).valor
  assert.equal(v('A1'), 'Nivel '); assert.equal(v('A4'), 'Crapeta del curso '); assert.equal(v('B4'), 'Piloto '); assert.equal(v('F4'), 'Estado')
  assert.equal(v('B5'), 'Miniatura'); assert.equal(v('B9'), 'Presentación del experto '); assert.equal(v('B10'), 'Foro de presentación ')
  assert.deepEqual(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K'].map((l) => v(l + '12')),
    ['Concepto', 'Nombre', 'Recurso', 'Tipo de recurso', 'Configuración', 'Formato', 'Enlace', 'Responsable', 'Observaciones', 'Estado ', 'Responsable'])
  assert.equal(v('B1'), 'Doctorado'); assert.equal(v('B2'), 'Doctorado en Seguridad y Convivencia'); assert.match(v('B3'), /^Electiva IV/)
  assert.equal(v('E3'), 'ana@u.co')
  const f = filasDe(c)
  assert.deepEqual(f.filter((x) => /^(Unidad|Tema) \d+$/.test(x.A || '')).map((x) => x.A), ['Unidad 1', 'Tema 1', 'Tema 2', 'Tema 3', 'Tema 4'])
  const texto = c.map((x) => x.valor).join('\n')
  for (const ajeno of ['Cargado', 'Erick', 'rmorales', 'drive.google.com', 'MINIATURA.png']) assert.ok(!texto.includes(ajeno), ajeno)
})

test('xlsx: recursos con C = título y D = tipo del documento; Formato Video/Audio/HTML según el catálogo; bloque A/B combinado por subtema', async () => {
  const { crudas, g } = await celdasDe()
  const f = filasDe(crudas)
  const sub1 = f.find((x) => x.A === 'Subtema 1')
  assert.ok(sub1.C.startsWith('Dinámicas históricas')); assert.equal(sub1.D, 'Lecturas fundamentales diagramadas'); assert.equal(sub1.F, 'HTML')
  assert.equal(f.find((x) => /^Videos acad/.test(x.D || '')).F, 'Video')
  assert.ok(f.filter((x) => /^Podcasts?$/.test(x.D || '')).every((x) => x.F === 'Audio'))
  const xml = await (await JSZip.loadAsync(g.archivo)).file('xl/worksheets/sheet1.xml').async('string')
  assert.ok(xml.includes(`<mergeCell ref="A${sub1.fila}:A${sub1.fila + 2}"/>`))
})

test('preserva el zip: todas las partes salvo la hoja (y sus relaciones) quedan byte a byte idénticas', async () => {
  const { archivo } = await generar()
  const a = await JSZip.loadAsync(plantilla()); const b = await JSZip.loadAsync(archivo)
  assert.deepEqual(Object.keys(b.files).sort(), Object.keys(a.files).sort())
  for (const n of Object.keys(a.files)) {
    if (n === 'xl/worksheets/sheet1.xml' || n === 'xl/worksheets/_rels/sheet1.xml.rels' || n === 'xl/styles.xml') continue
    assert.ok(Buffer.from(await a.file(n).async('uint8array')).equals(Buffer.from(await b.file(n).async('uint8array'))), n)
  }
  const rels = await b.file('xl/worksheets/_rels/sheet1.xml.rels').async('string')
  assert.ok(rels.includes('drawing1.xml')); assert.ok(!rels.includes('drive.google.com'))
})

test('generación determinista: misma entrada, mismo archivo', async () => {
  assert.equal(sha((await generar()).archivo), sha((await generar()).archivo))
})

test('auditoría: cero diferencias en lo generado y detecta rótulos cambiados, partes alteradas y combinaciones raras', async () => {
  const bueno = await generar()
  assert.deepEqual(bueno.auditoria, { diferencias: 0, detalle: [] })
  const z = await JSZip.loadAsync(bueno.archivo)
  const xml = await z.file('xl/worksheets/sheet1.xml').async('string')
  const hojaMala = async (nuevo, otras = {}) => { const m = await JSZip.loadAsync(bueno.archivo); m.file('xl/worksheets/sheet1.xml', nuevo); for (const [k, v] of Object.entries(otras)) m.file(k, v); return m.generateAsync({ type: 'nodebuffer' }) }
  const ss = (await z.file('xl/sharedStrings.xml').async('string'))
  const mal1 = await auditarXlsx(plantilla(), await hojaMala(xml, { 'xl/sharedStrings.xml': ss.replace('Estado </t>', 'Estado</t>') }))
  assert.ok(mal1.diferencias > 0); assert.ok(mal1.detalle.some((d) => /sharedStrings|Estado/.test(d)))
  const mal2 = await auditarXlsx(plantilla(), await hojaMala(xml.replace('<mergeCells count="', '<mergeCells count="1').replace('</mergeCells>', '<mergeCell ref="C20:C22"/></mergeCells>')))
  assert.ok(mal2.diferencias > 0)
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

test('caracteres especiales del documento se escapan y la hoja sigue legible', async () => {
  const t = TEXTO.replace('Infografías estáticas', 'Tipo <b>&"x"</b> 😀').replace('Estrategias para la prevención', 'Título <script>&amp; "q" 😀')
  const { crudas, g } = await celdasDe(t)
  assert.ok(crudas.some((c) => c.valor === 'Tipo <b>&"x"</b> 😀')); assert.ok(crudas.some((c) => c.valor.startsWith('Título <script>&amp; "q" 😀')))
  assert.equal(g.auditoria.diferencias, 0)
})


test('catálogo: JSON versionado con los 38 recursos y todas las actividades de la hoja 2, con texto UTF-8 literal', () => {
  assert.equal(CATALOGO.recursos.length, 38); assert.equal(new Set(CATALOGO.recursos.map((r) => r.id)).size, 38)
  assert.ok(CATALOGO.recursos.every((r) => /^(G|PRE|POS)-\d+$/.test(r.id) && r.nombres.length && ['HTML', 'Audiovisual'].includes(r.produccion) && r.alcance))
  assert.deepEqual(CATALOGO.recursos.filter((r) => r.produccion === 'Audiovisual').map((r) => r.id), ['G-05', 'G-06', 'G-07'])
  assert.equal(CATALOGO.actividades.length, 66); assert.equal(new Set(CATALOGO.actividades.map((a) => a.id)).size, 66)
  assert.ok(CATALOGO.actividades.every((a) => /^ACT-[GE]-\d+/.test(a.id) && a.nombres.length && ['Actividad', 'Entregable'].includes(a.tipo) && a.ambito))
  assert.deepEqual(CATALOGO.recursos.find((r) => r.id === 'G-06').nombres, ['Video de micro-learning'])
  assert.ok(CATALOGO.recursos.some((r) => r.nombres.includes('Presentación multimedia interactiva')) && CATALOGO.actividades.some((a) => a.nombres.includes('Simulación de casos')))
  assert.ok(!/\uFFFD|Ã/.test(JSON.stringify(CATALOGO)))
})

test('catálogo: empareja por nombre sin mayúsculas, tildes ni plural; los 3 audiovisuales; entregable y actividad', () => {
  assert.equal(recursoDeCatalogo('BOLETINES TECNICOS ESPECIALIZADOS').id, 'PRE-03'); assert.equal(recursoDeCatalogo('acordeones').id, 'G-09')
  assert.equal(recursoDeCatalogo('Video académico').id, 'G-05'); assert.equal(recursoDeCatalogo('Videos académicos estructurados').id, 'G-05')
  assert.equal(recursoDeCatalogo('Microlearning').id, 'G-06'); assert.equal(recursoDeCatalogo('video de microlearning').id, 'G-06'); assert.equal(recursoDeCatalogo('Podcasts').id, 'G-07')
  assert.equal(recursoDeCatalogo('Video'), null) // ambiguo (G-05 y G-06): no se inventa
  assert.equal(recursoDeCatalogo('Formato inexistente'), null); assert.equal(recursoDeCatalogo(''), null); assert.equal(recursoDeCatalogo(null), null)
  assert.equal(actividadDeCatalogo('estudio de CASO').tipo, 'Entregable'); assert.equal(actividadDeCatalogo('Tareas').tipo, 'Entregable'); assert.equal(actividadDeCatalogo('Arrastre y Suelte').tipo, 'Actividad')
  assert.equal(actividadDeCatalogo('Cuestionarios con retroalimentación').id, 'ACT-G-06'); assert.equal(actividadDeCatalogo('Algo raro'), null)
})


test('prefijos de título: tabla editable → actividad del catálogo; el tipo sale del catálogo, solo al comienzo y en límite de palabra', () => {
  const tabla = JSON.parse(fs.readFileSync(path.join(aqui, '..', 'recursos', 'matriz-aula', 'prefijos-actividad.json'), 'utf8'))
  assert.deepEqual(tabla.map((x) => [x.prefijo, x.actividad]), [['Problema aplicado', 'Taller aplicado'], ['Caso práctico', 'Estudio de caso'], ['Situación práctica', 'Estudio de caso']])
  assert.equal(actividadPorPrefijo('Caso práctico sobre derechos y responsabilidades como ciudadanos').tipo, 'Entregable')
  assert.equal(actividadPorPrefijo('  «Caso práctico: la ciudad').nombres[0], 'Estudio de caso')
  assert.equal(actividadPorPrefijo('SITUACION PRACTICA sobre el servicio').tipo, 'Entregable')
  assert.equal(actividadPorPrefijo('Problema aplicado: costos').nombres[0], 'Taller aplicado'); assert.equal(actividadPorPrefijo('Problema aplicado sobre costos').tipo, 'Actividad')
  for (const no of ['Análisis de un caso práctico', 'Caso prácticos', 'Casos prácticos sobre x', 'Proyecto aplicado sobre x', '', null]) assert.equal(actividadPorPrefijo(no), null, String(no))
  assert.throws(() => cargarPrefijos([{ prefijo: 'Reto sobre', actividad: 'Actividad que no existe' }]), /«Actividad que no existe».*no existe en la hoja de actividades del catálogo/)
  assert.throws(() => cargarPrefijos([{ actividad: 'Tarea' }]), /no tiene «prefijo»/); assert.throws(() => cargarPrefijos({}), /lista/)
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
const datosLista = () => ({
  id: 'c1', curso: 'Fundamentos de Administración', programa: 'Gestión del Servicio de Policía',
  syllabus: { documentos: [
    { unidad: 1, nombre: 'Fundamentos administrativos', url: 'https://docs.google.com/document/d/x', temas: [{ n: 1, nombre: 'Administración pública' }] },
    { unidad: 2, nombre: 'Administración estratégica', url: '', temas: [] }
  ] },
  guionesUnidad: { 1: { archivos: [{ tema: 1, nombre_tema: 'Administración y gestión', info: { nivel: 'Tecnología' }, guion: { recursos: [] } }] } }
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
  for (const f of ['001_esquema.sql', '002_bibliografia.sql', '005_asignacion_variantes.sql', '007_pipeline_plantilla.sql', '008_pipeline_contenido.sql', '009_pipeline_contenido_editado.sql', '010_pipeline_aprobacion.sql', '011_plantilla_archivo.sql', '012_banco_iconos.sql', '013_asignacion_por_unidad.sql', '014_tipo_bibliografia.sql', '015_imagen_consumo_recurso.sql', '017_partes_recurso.sql', '018_estado_previo.sql', '019_actividad_tipos.sql', '020_alerta_actividad.sql', '021_matriz_actualizada.sql', '024_curso_diseno.sql', '025_asignar_diseno.sql', '026_correcciones.sql', '027_cola_regenerar.sql', '028_cola_partes.sql', '029_permiso_h5p.sql', '030_plantilla_reemplazada.sql', '031_disenador_sin_categorias.sql', '035_plantilla_pendiente.sql', '036_plantillas_rendimiento.sql', '037_entregable.sql', '039_regenerando_partes.sql', '040_formato_archivo.sql', '041_imagenes_publicadas.sql', '042_entregable_formato_archivo.sql', '045_curso_disenadores.sql', '045_plantilla_borradores.sql', '046_imagen_editada.sql', '046_plantilla_versiones.sql', '052_voz_indicacion.sql', '053_borrador_recurso.sql', '054_actividad_cambiada.sql', '055_actividad_separada.sql', '058_resultados.sql', '059_plantilla_versiones_permisos.sql']) await duenio.query(fs.readFileSync(path.join(aqui, '..', 'sql', f), 'utf8'))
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

// Las rutas bajan el documento de Google: en la prueba se intercepta solo docs.google.com y el resto (el propio servidor) pasa.
const fetchReal = globalThis.fetch
let pedidos = []
before(() => { globalThis.fetch = async (u, o) => { if (String(u).startsWith('https://docs.google.com/')) { pedidos.push(String(u)); return resp(200, TEXTO) } return fetchReal(u, o) } })
after(() => { globalThis.fetch = fetchReal })

test('rutas: resumen y descarga del proyecto propio leen el documento de la unidad; correo de E3 = el del usuario; MIME y nombre saneado', async () => {
  await crear('ana@u.co', { ...datos(), id: 'curso-ana', curso: 'Admin: "básica"/1' })
  const ana = await entrar('ana@u.co')
  const r = await ana('/matriz-aula/proyectos/curso-ana/resumen')
  assert.equal(r.status, 200)
  const j = await r.json()
  assert.equal(j.nombre, 'Admin: "básica"/1')
  assert.deepEqual({ ...j.conteo, amarillas: 0 }, { unidades: 1, temas: 4, subtemas: 12, recursos: 24, actividades: 12, calificables: 1, amarillas: 0 })
  assert.ok(pedidos.includes(`https://docs.google.com/document/d/${ID}/export?format=txt`))
  assert.deepEqual(j.auditoria, { diferencias: 0, detalle: [] })
  const d = await ana('/matriz-aula/proyectos/curso-ana/descargar')
  assert.equal(d.status, 200)
  assert.equal(d.headers.get('content-type'), MIME)
  const disp = d.headers.get('content-disposition')
  assert.match(disp, /^attachment; filename="[^"\\/:*?<>|]+\.xlsx"; filename\*=UTF-8''/)
  assert.equal(decodeURIComponent(disp.split("filename*=UTF-8''")[1]), 'Arquitectura del aula - Electiva IV Estrategias de Negociación, Mediación y Diálogo Social.xlsx')
  const buf = Buffer.from(await d.arrayBuffer())
  assert.equal(buf.subarray(0, 2).toString(), 'PK')
  assert.equal((await leerCeldas(buf)).find((c) => c.ref === 'E3').valor, 'ana@u.co')
})

test('rutas: documento sin acceso no rompe: 200 con el pendiente claro', async () => {
  await crear('ana@u.co', { ...datos(), id: 'curso-cerrado', curso: 'Cerrado', syllabus: { documentos: [{ unidad: 1, nombre: 'U1', url: `https://docs.google.com/document/d/${ID.replace('1Z', '2Z')}`, aprobado: true }] } })
  const prev = globalThis.fetch
  globalThis.fetch = async (u, o) => (String(u).includes('/2Z_GS') ? resp(403) : prev(u, o))
  try {
    const j = await (await (await entrar('ana@u.co'))('/matriz-aula/proyectos/curso-cerrado/resumen')).json()
    assert.ok(j.pendientes.includes('Documento de la unidad 1 sin acceso (compártelo con enlace)')); assert.equal(j.conteo.temas, 0)
  } finally { globalThis.fetch = prev }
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
  await crear('ana@u.co', { ...datos(), id: 'curso-doc', secreto: 'DATO-CRUDO-XYZ' })
  const ana = await entrar('ana@u.co')
  const r = await ana('/matriz-aula/proyectos/curso-doc/estructura')
  assert.equal(r.status, 200); assert.equal(r.headers.get('cache-control'), 'no-store')
  const txt = await r.text(); const j = JSON.parse(txt)
  assert.ok(!txt.includes('ana@u.co') && !txt.includes('DATO-CRUDO-XYZ') && !txt.includes('correo'))
  assert.equal(j.unidades.length, 1); assert.equal(j.estadisticas.totales.recursos, 24)
  const mismo = await generarEstructura({ datos: datos(), documentos: docs() })
  assert.deepEqual({ ...j, nombre: '' }, { ...mismo, nombre: '' })
  const beto = await entrar('beto@u.co')
  assert.equal((await beto('/matriz-aula/proyectos/curso-doc/estructura')).status, 404)
  assert.equal((await beto('/matriz-aula/proyectos/no-existe/estructura')).status, 404)
  assert.equal((await beto('/matriz-aula/proyectos/' + encodeURIComponent("x'; --") + '/estructura')).status, 400)
  assert.equal((await fetch(base + '/api/matriz-aula/proyectos/curso-doc/estructura')).status, 401)
})

// ---------------- lista de syllabus elegibles (mismos filtros que el Excel de bibliografía) ----------------
test('syllabus: ver todos lista lo de varios usuarios; sin permiso solo lo propio; filtros, unicidad, versiones y clave', async () => {
  const db = await import('../src/db.js'); const { hashClave } = await import('../src/seguridad.js'); const { Q } = await import('../src/consultas.js')
  await pool.query(Q.usuarioCrear, ['Coord', 'coord@u.co', await hashClave(CLAVE), ['coordinador']])
  const sinGuion = { ...datosLista(), guionesUnidad: {} }
  await crear('ana@u.co', { ...datosLista(), id: 'l-a1', curso: 'Lista Alfa' })
  await crear('ana@u.co', { ...datosLista(), id: 'l-a2', curso: 'Lista Alfa' })            // mismo documento que l-a1
  await crear('ana@u.co', { ...sinGuion, id: 'l-sg', curso: 'Lista Sin Guiones' })
  await crear('ana@u.co', { ...datosLista(), id: 'l-sn', curso: '  ' })
  await crear('beto@u.co', { ...datosLista(), id: 'l-b1', curso: 'Lista Alfa', secreto: 'DATO-CRUDO-XYZ' })   // mismo nombre, otro documento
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
  for (const i of mios) { assert.match(i.clave, /^[A-Za-z0-9_~-]{1,140}$/); assert.equal(i.guiones, 1); assert.equal(i.unidades, 2); assert.deepEqual(Object.keys(i).sort(), ['carpeta', 'clave', 'guiones', 'nombre', 'programa', 'responsable', 'unidades', 'version']) }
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
