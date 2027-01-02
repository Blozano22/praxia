// «Cambio de URLs»: coincidencias exactas, archivo comparativo, anti-SSRF y el código del flujo de n8n (contra un documento de Google simulado).
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { clave, localizar } from '../src/urls/normalizar.js'
import { apariciones, huella, leerGuion } from '../src/urls/guion.js'
import { analizar, claveSyllabus, ErrorArchivo, leerArchivo, syllabusEnArchivo, unirCopias } from '../src/urls/comparativa.js'
import { comprobarUrl } from '../src/urls/comprobar.js'
import { idDeHoja, leerHoja } from '../src/urls/hoja.js'
import { claseDe, mismoArchivo, traerDocumento } from '../src/urls/original.js'
import { ErrorGoogle } from '../src/piloto/google.js'
import { armarReporte } from '../src/matriz-aula/reporte.js'
import { COLUMNAS_URLS } from '../src/urls/rutas.js'
import { calcularEnFlujo, aplicarSolicitudes, documentoDe, plano } from './fixtures/urls-docs.js'

const aqui = path.dirname(fileURLToPath(import.meta.url))

test('comparar: mismo enlace escrito de otra forma sí; parecido o prefijo no', () => {
  const k = clave('https://Ejemplo.co:443/a%2db/x%c3%b1')
  assert.equal(clave('https://ejemplo.co/a-b/xñ.'), k)
  assert.equal(clave('https://www.google.com/url?q=https://ejemplo.co/a-b/x%25C3%25B1&sa=D&ust=1'), k)
  assert.equal(clave('https://es.wikipedia.org/wiki/A_(b)).'), 'https://es.wikipedia.org/wiki/A_(b)')
  for (const otra of ['http://ejemplo.co/a-b/xñ', 'https://ejemplo.co/a-b/xñ/', 'https://ejemplo.co/A-b/xñ', 'https://ejemplo.co/a-b/x', 'https://www.ejemplo.co/a-b/xñ', 'https://ejemplo.co/a-b/xñ?v=1']) assert.notEqual(clave(otra), k, otra)
  assert.equal(clave('mailto:a@b.co'), '')
  const [h] = localizar("Ver https://x.co/l'eau/doc.", [])
  assert.equal(h.url, "https://x.co/l'eau/doc")
  // texto partido: lo escrito es un prefijo del destino, así que no cuenta como la dirección corta
  const t = 'https://x.co/abc'
  assert.deepEqual(localizar(t, Array(t.length).fill('https://x.co/abcdef')).map((x) => [x.clave, x.enTexto]), [['https://x.co/abcdef', false]])
})

const html = `<html><body>
<p><span>Introducción con </span><a href="https://www.google.com/url?q=https://viejo.co/a&amp;sa=D">este recurso</a></p>
<h2>Referencias</h2>
<p><span>Autor, A. (2020). Obra. </span><span>https://vie</span><span>jo.co/a</span><span>.</span></p>
<p>Otra. https://viejo.co/a/completa</p>
<table><tr><td><p>Referencias</p></td><td><p><a href="https://www.google.com/url?q=https://viejo.co/a&amp;sa=D">https://viejo.co/a</a></p></td></tr></table>
<div><p><a href="#cmnt_ref1" id="cmnt1">[a]</a> https://viejo.co/a comentario</p></div>
</body></html>`

test('guion: direcciones con su referencia, en la bibliografía o en otra parte; los comentarios no cuentan', () => {
  const a = apariciones(leerGuion(html))
  assert.deepEqual(a.map((x) => [x.url, x.bibliografia, x.enTexto]), [
    ['https://viejo.co/a', false, false], ['https://viejo.co/a', true, true], ['https://viejo.co/a/completa', true, true], ['https://viejo.co/a', true, true]
  ])
  assert.equal(a[1].referencia, 'Autor, A. (2020). Obra. https://viejo.co/a.')
  const mapa = new Map([['https://viejo.co/a', 'https://nuevo.co/n']])
  const esperado = html.replaceAll('https://viejo.co/a&amp;', 'https://nuevo.co/n&amp;').replace('<span>https://vie</span><span>jo.co/a</span>', 'https://nuevo.co/n').replace('>https://viejo.co/a</a>', '>https://nuevo.co/n</a>')
  assert.equal(huella(leerGuion(html), mapa), huella(leerGuion(esperado), mapa))
  assert.notEqual(huella(leerGuion(html), mapa), huella(leerGuion(esperado.replace('Obra.', '')), mapa))
})

test('archivo: csv con ; o , y xlsx; lo dudoso no se aplica', async () => {
  const csv = '﻿url_vieja;url_nueva\nhttps://a.co/1;https://n.co/1\nhttps://a.co/1.;https://n.co/1\nhttps://a.co/2;https://n.co/2\nhttps://a.co/2;https://n.co/otro\nhttps://a.co/3;https://a.co/4\nhttps://a.co/4;https://n.co/4\nhttps://a.co/5;no es url\nhttps://a.co/6;\n'
  const { filas, sinNueva } = await leerArchivo('c.csv', Buffer.from(csv))
  assert.equal(sinNueva, 1)
  assert.deepEqual(analizar(filas).map((f) => f.estado), ['lista', 'conflicto', 'conflicto', 'conflicto', 'conflicto', 'invalida'])
  const coma = await leerArchivo('c.csv', Buffer.from('URL Vieja,URL Nueva\n"https://a.co/a,b",https://n.co/x\nhttps://a.co/c,d,https://n.co/y\n'))
  assert.deepEqual(analizar(coma.filas).map((f) => [f.estado, f.vieja]), [['lista', 'https://a.co/a,b'], ['invalida', 'https://a.co/c']])
  // el Excel que se descarga de la pantalla se puede volver a subir
  const libro = await armarReporte([{ url_vieja: 'https://a.co/1?x=1&y=2', url_nueva: 'https://n.co/1' }, { url_vieja: 'https://a.co/2' }], { columnas: COLUMNAS_URLS, hoja: 'URL' })
  const x = await leerArchivo('u.xlsx', libro)
  assert.deepEqual([x.filas.map((f) => [f.vieja, f.nueva]), x.sinNueva], [[['https://a.co/1?x=1&y=2', 'https://n.co/1']], 1])
  await assert.rejects(() => leerArchivo('c.csv', Buffer.from('id;url_publica\n1;https://a.co')), /url_vieja/)
})

test('URL nueva: solo 2xx y nunca direcciones internas, tampoco tras redirigir', async () => {
  for (const u of ['http://127.0.0.1/x', 'http://169.254.169.254/latest', 'http://localhost:3001/api', 'http://[::1]/']) assert.deepEqual(await comprobarUrl(u), { ok: false, detalle: 'El enlace nuevo apunta a una dirección no permitida.' }, u)
  const pedir = async (u) => (u.hostname === '93.184.216.34' ? { status: 302, headers: new Headers({ location: 'http://10.0.0.1/' }) } : { status: 200, headers: new Headers() })
  assert.equal((await comprobarUrl('http://93.184.216.34/', { pedir })).ok, false)
  assert.equal((await comprobarUrl('http://93.184.216.34/', { pedir: async () => ({ status: 403, headers: new Headers() }) })).detalle, 'El enlace nuevo responde con el error 403.')
  assert.equal((await comprobarUrl('http://93.184.216.34/', { pedir: async () => ({ status: 200, headers: new Headers() }) })).ok, true)
})

test('flujo n8n: lleva la misma comparación que Praxia y no trae credenciales', () => {
  const texto = fs.readFileSync(path.join(aqui, '..', '..', 'n8n', 'reemplazar-urls.json'), 'utf8')
  const flujo = JSON.parse(texto)
  const codigo = flujo.nodes.find((n) => n.name === 'Calcular cambios').parameters.jsCode
  const fuente = fs.readFileSync(path.join(aqui, '..', 'src', 'urls', 'normalizar.js'), 'utf8').replace(/\r/g, '').replace(/^export /gm, '')
  assert.ok(codigo.includes(fuente), 'normalizar.js cambió: hay que volver a copiarlo en el nodo «Calcular cambios»')
  assert.ok(flujo.nodes.every((n) => !n.credentials))
})

test('flujo n8n: cambia texto e hipervínculo (también en tablas, pestañas y notas) y no toca nada más', () => {
  const doc = documentoDe({
    body: [
      [['Intro '], ['este recurso', 'https://viejo.co/a']],
      [['Autor (2020). '], ['https://vie', 'https://viejo.co/a'], ['jo.co/a', 'https://viejo.co/a'], ['. Fin']],
      { tabla: [[[['Referencias']], [['https://viejo.co/a/completa', 'https://viejo.co/a/completa']]], [[['dos: https://viejo.co/a y https://viejo.co/b']], [['www.viejo.co/c', 'http://www.viejo.co/c']]]] }
    ],
    footnote: [[['https://viejo.co/a']]]
  })
  const cambios = [{ vieja: 'https://viejo.co/a', nueva: 'https://nuevo.co/una-direccion-mas-larga' }, { vieja: 'https://viejo.co/b.', nueva: 'https://n.co/b' }, { vieja: 'http://www.viejo.co/c', nueva: 'https://n.co/c' }]
  const r = calcularEnFlujo(doc, cambios)
  assert.equal(r.reemplazos, 6)
  assert.equal(r.cuerpo.writeControl.requiredRevisionId, 'rev-1')
  const N = 'https://nuevo.co/una-direccion-mas-larga'
  assert.deepEqual(plano(aplicarSolicitudes(doc, r.solicitudes)), [
    ['t1', '', [['Intro ', ''], ['este recurso', N], ['\n', '']]],
    ['t1', '', [['Autor (2020). ', ''], [N, N], ['. Fin\n', '']]],
    ['t1', '', [['Referencias\n', '']]],
    ['t1', '', [['https://viejo.co/a/completa', 'https://viejo.co/a/completa'], ['\n', '']]],
    ['t1', '', [['dos: ' + N + ' y https://n.co/b\n', '']]], // lo escrito sin enlace sigue sin enlace
    ['t1', '', [['https://n.co/c', 'https://n.co/c'], ['\n', '']]],
    ['t1', 'nota1', [[N + '\n', '']]]
  ])
  assert.equal(calcularEnFlujo(doc, [{ vieja: 'https://viejo.co', nueva: 'https://n.co' }]).solicitudes.length, 0)
})

test('excel de DIEPO: columnas «Enlace» y «DIEPO S3», y copias idénticas no son conflicto', async () => {
  const { filas } = await leerArchivo('d.csv', Buffer.from('Enlace;DIEPO S3\nhttps://a.co/x.pdf;https://s3.co/1/x.pdf\nhttps://a.co/x.pdf;https://s3.co/2/x.pdf\n'))
  const igual = await unirCopias(filas, async () => ({ ok: true, huella: 'e|10' }))
  assert.deepEqual(igual.map((f) => [f.estado, f.nueva]), [['lista', 'https://s3.co/1/x.pdf']])
  const distinta = await unirCopias(filas, async (u) => ({ ok: true, huella: u }))
  assert.ok(distinta.every((f) => f.estado === 'conflicto'))
})

test('las plantillas de Praxia nunca se cambian', () => {
  const [f] = analizar([{ n: 2, vieja: 'https://proyectos.americana.edu.co/plantillas/ver/g-13', nueva: 'https://s3.co/x.pdf' }])
  assert.equal(f.estado, 'invalida')
  assert.match(f.detalle, /plantilla/)
})

test('cada fila es de su syllabus (celda combinada) y una celda vacía al frente no cambia nada', async () => {
  const csv = 'Syllabus (lectura);Enlace;DIEPO S3\n1. Ética 05/12/2026, 10:54;https://a.co/x;https://s3.co/uno\n;https://a.co/y;\n2. Otro;https://a.co/x;https://s3.co/dos\n'
  const { filas, vacias } = await leerArchivo('d.csv', Buffer.from(csv))
  assert.deepEqual(filas.map((f) => [f.syllabus, f.nueva]), [[claveSyllabus('1. Etica'), 'https://s3.co/uno'], ['2otro', 'https://s3.co/dos']])
  assert.deepEqual(vacias, ['1etica'])
})

test('el syllabus se reconoce aunque el archivo lo llame por el título del documento; con dos posibles no se adivina', async () => {
  // Nombres reales: a la izquierda el archivo, a la derecha el curso en Praxia.
  const pares = [
    ['7. Syllabus - Seminario Investigacion II - Google Docs', '7. Syllabus - Seminario Investigacion II'],
    ['10. Syllabus - Seminario de Investigacion III - Google Docs', '10. Syllabus - Seminario de Investigacion III'],
    ['6. Syllabus - Cibercrimen y Ciberdelito Ok. (2) - Google Docs', '6. Syllabus - Cibercrimen y Ciberdelito'],
    ['13. Syllabus - Normatividad Organismos Inspeccion Laboratorios Forenses Ok..docx - Google Docs', '13. Syllabus - Normatividad Organismos Inspeccion Laboratorios Forenses Ok.'],
    ['15. Syllabus - Jurisprudencia en la Investigación de Delitos Transnacionales, DIDH y DIH Ok..DOC - Google Docs', '15. Syllabus - Jurisprudencia en la Investigación de Delitos Transnacionales, DIDH y DIH'],
    ['11. Syllabus - Convivencia prevencion y gestion de la paz .docx - Google Docs', '11. Syllabus - Convivencia prevencion y gestion de la paz'],
    ['1. Syllabus_Laboratorio diálogo Estado – Comunidad_27102026 - Google Docs', '1. Syllabus Laboratorio diálogo Estado – Comunidad'],
    ['Syllabus Derecho Penal y Actuaciones de Policia Judicial - Google Docs', '16. Syllabus Derecho Penal y Actuaciones de Policia Judicial - Google Docs'],
    ['5. Syllabus Preparación física y bienestar emocional_271026 (2) - Google Docs', 'Syllabus Preparación física y bienestar emocional_271026 (2)'],
    ['Syllabus Fundamentos Administración.', 'Syllabus Fundamentos Administración.'],
    ['Syllabus - Educación Mediada por TIC Ok. - Google Docs', 'Syllabus - Educación Mediada por TIC Ok. (versión 2)'], // «(versión 2)» lo añade Praxia al curso repetido
    ['1. Syllabus - Metodologia de la Investigacion Ok. - Google Docs', '1. Syllabus - Metodologia de la Investigacion Ok.'],
    ['Syllabus - Metodología de la Investigación', 'Syllabus - Metodología de la Investigación'],
    ['Syllabus - Gestion y desarrollo interdisciplinario del territorio Doctorado Ok. - Google Docs', 'Syllabus - Gestion y desarrollo interdisciplinario del territorio Doctorado'],
    ['1. Syllabus - Gestion y desarrollo interdisciplinario del territorio - Google Docs', 'Syllabus - Gestion y desarrollo interdisciplinario del territorio']
  ]
  const csv = 'Syllabus (lectura);Enlace;DIEPO S3\n' + pares.map(([a], i) => `"${a}\n05/12/2026, 10:54";https://a.co/${i};https://s3.co/${i}`).join('\n')
  const { nombres } = await leerArchivo('d.csv', Buffer.from(csv))
  for (const [archivo, curso] of pares) assert.deepEqual(syllabusEnArchivo(nombres, curso), { clave: claveSyllabus(archivo), nombre: archivo, parecidos: [] }, curso)
  // El curso de prueba, montado con copias de Google, usa las filas del original.
  for (const n of ['Copia de 7. Syllabus - Seminario Investigacion II', 'Copy of Copia de 7. Syllabus - Seminario Investigacion II (1)']) assert.equal(syllabusEnArchivo(nombres, n).nombre, '7. Syllabus - Seminario Investigacion II - Google Docs', n)
  // Parecido no es igual: otro número romano, otro curso o un nombre a medias no se toman.
  for (const n of ['4. Syllabus - Seminario Investigacion I', 'Syllabus - Seminario', 'Syllabus - Normatividad Aeronaútica', 'Syllabus', '']) assert.deepEqual(syllabusEnArchivo(nombres, n), { clave: '', nombre: '', parecidos: [] }, n)
  assert.deepEqual(syllabusEnArchivo(nombres, '9. Syllabus - Metodología de la Investigación (1)').parecidos.length, 2)
  assert.equal(syllabusEnArchivo(nombres, '9. Syllabus - Metodología de la Investigación (1)').clave, '')
})

// ---- «Comparar»: el documento de hoy al lado del que está en el S3
const PDF = Buffer.from('%PDF-1.4 contenido')
const sitio = (paginas) => async (url) => { const r = paginas[url]; if (!r) throw Object.assign(new Error('fetch failed'), { cause: { code: 'ENOTFOUND' } }); if (r instanceof Error) throw r; return { url, estado: 200, tipo: 'text/html; charset=utf-8', ...r, datos: Buffer.from(r.datos) } }

test('comparar: el PDF se entrega tal cual, aunque el sitio lo llame de otra forma', async () => {
  const d = await traerDocumento('https://a.co/x', { descargar: sitio({ 'https://a.co/x': { tipo: 'application/octet-stream', datos: PDF } }) })
  assert.equal(d.clase, 'pdf')
  assert.ok(d.datos.equals(PDF))
})

test('comparar: de una página se trae su propio PDF; uno cualquiera enlazado en ella no cuenta', async () => {
  const revista = '<html><head><title>Artículo</title><meta name="citation_pdf_url" content="https://r.co/article/download/250"></head><body><p>Resumen del artículo</p></body></html>'
  const d = await traerDocumento('https://r.co/article/view/250', { descargar: sitio({ 'https://r.co/article/view/250': { datos: revista }, 'https://r.co/article/download/250': { tipo: 'application/pdf', datos: PDF } }) })
  assert.deepEqual([d.clase, d.dePagina, d.titulo], ['pdf', true, 'Artículo'])
  // El PDF que declara no abre: se enseña el texto de la página.
  const sin = await traerDocumento('https://r.co/article/view/250', { descargar: sitio({ 'https://r.co/article/view/250': { datos: revista } }) })
  assert.deepEqual([sin.clase, sin.texto], ['pagina', 'Resumen del artículo'])
  const otra = await traerDocumento('https://b.co/', { descargar: sitio({ 'https://b.co/': { datos: '<title>Blog</title><p>Entrada</p><a href="https://b.co/folleto.pdf">folleto</a>' }, 'https://b.co/folleto.pdf': { tipo: 'application/pdf', datos: PDF } }) })
  assert.deepEqual([otra.clase, otra.titulo, otra.texto], ['pagina', 'Blog', 'Entrada'])
})

test('comparar: de una página solo sale texto, nunca su código, y una muy larga se corta', async () => {
  const d = await traerDocumento('https://a.co/', { descargar: sitio({ 'https://a.co/': { datos: '<title>T</title><script>robar()</script><p>Hola <img src=x onerror=robar()>mundo</p>' + '<p>párrafo de relleno con tildes</p>'.repeat(20000) } }) })
  assert.equal(d.clase, 'pagina')
  assert.match(d.texto, /^Hola mundo/)
  assert.doesNotMatch(d.texto, /robar|<|>/)
  assert.deepEqual([d.texto.length <= 9000, d.cortado], [true, true])
  // Un título larguísimo que se corta en medio de un emoji: la cabecera de la respuesta no lo admitiría.
  const { titulo } = await traerDocumento('https://a.co/', { descargar: sitio({ 'https://a.co/': { datos: '<title>' + 'á'.repeat(199) + '😀</title><p>x</p>' } }) })
  assert.equal(decodeURIComponent(encodeURIComponent(titulo)), 'á'.repeat(199))
})

test('comparar: lo que no se puede traer se explica sin nombres técnicos', async () => {
  const con = async (r) => { const { datos, ...d } = await traerDocumento('https://a.co/x', { descargar: sitio(r ? { 'https://a.co/x': r } : {}) }); assert.equal(datos, undefined); return d }
  assert.deepEqual(await con({ estado: 403, datos: '<p>Forbidden</p>' }), { clase: 'bloqueado' })
  assert.deepEqual(await con({ datos: '<title>Just a moment...</title><script src="/cdn-cgi/x"></script>' }), { clase: 'bloqueado' })
  assert.deepEqual(await con({ datos: '<title></title><script src="https://validate.perfdrive.com/x"></script>' }), { clase: 'bloqueado' })
  assert.deepEqual(await con({ estado: 404, datos: '<p>No está</p>' }), { clase: 'no_abre', detalle: 'El sitio respondió con el código 404.' })
  assert.deepEqual(await con(null), { clase: 'no_abre', detalle: 'Ese sitio ya no existe.' })
  assert.deepEqual(await con(Object.assign(new Error('x'), { name: 'TimeoutError' })), { clase: 'tarde' }) // un sitio lento no es un enlace dañado
  assert.deepEqual(await con(new Error('El archivo es demasiado grande')), { clase: 'grande' })
  const word = Buffer.from([0xd0, 0xcf, 0x11, 0xe0]) // no se ve en pantalla, pero sí se puede saber si es el mismo
  assert.deepEqual(await con({ tipo: 'application/msword', datos: word }), { clase: 'word', aparte: word })
  // Los de Office nuevos dicen «…openxmlformats…»: llevan «xml» en el nombre y no son una página.
  const nuevo = Buffer.from('PK\u0003\u0004[Content_Types].xml'), office = 'application/vnd.openxmlformats-officedocument.'
  assert.deepEqual(await con({ tipo: office + 'wordprocessingml.document', datos: nuevo }), { clase: 'word', aparte: nuevo })
  assert.deepEqual(await con({ tipo: office + 'presentationml.presentation', datos: nuevo }), { clase: 'otro', aparte: nuevo })
  for (const tipo of ['application/xhtml+xml', 'text/xml; charset=utf-8']) assert.equal((await con({ tipo, datos: '<html><body><p>Hola</p></body></html>' })).clase, 'pagina', tipo)
  // Con la descarga de verdad: una dirección interna no se abre.
  assert.deepEqual(await traerDocumento('http://169.254.169.254/latest/meta-data'), { clase: 'no_abre', detalle: 'Esa dirección no se puede abrir desde Praxia.' })
})

test('comparar: tres a la vez como mucho; quien no alcanza el tiempo lo dice, sin culpar al enlace', async () => {
  let ahora = 0, mas = 0
  const descargar = async () => { mas = Math.max(mas, ++ahora); await new Promise((r) => setTimeout(r, 15)); ahora--; return { url: 'https://a.co', estado: 200, tipo: 'application/pdf', datos: PDF } }
  const todos = await Promise.all(Array.from({ length: 9 }, () => traerDocumento('https://a.co', { descargar })))
  assert.deepEqual([mas, todos.every((d) => d.clase === 'pdf')], [3, true])
  assert.deepEqual(await traerDocumento('https://a.co', { descargar: () => new Promise(() => {}), tope: 20 }), { clase: 'tarde' })
  assert.equal((await traerDocumento('https://a.co', { descargar })).clase, 'pdf') // el que se colgó soltó su puesto
  // La espera del turno también cuenta: con los tres puestos ocupados, el cuarto responde a tiempo y ya no baja nada.
  let bajadas = 0
  const lento = () => { bajadas++; return new Promise((r) => setTimeout(r, 90, { url: 'https://a.co', estado: 200, tipo: 'application/pdf', datos: PDF })) }
  const tres = Array.from({ length: 3 }, () => traerDocumento('https://a.co', { descargar: lento }))
  assert.deepEqual(await traerDocumento('https://a.co', { descargar: lento, tope: 30 }), { clase: 'tarde' })
  assert.ok((await Promise.all(tres)).every((d) => d.clase === 'pdf'))
  await new Promise((r) => setTimeout(r, 20))
  assert.equal(bajadas, 3)
})

test('mismo archivo: por la marca del S3, entera o por partes; si no se puede saber, no se dice que sí', () => {
  const md5 = (b) => createHash('md5').update(b).digest()
  assert.equal(mismoArchivo(PDF, '"' + md5(PDF).toString('hex') + '"|' + PDF.length), true)
  assert.equal(mismoArchivo(PDF, '"' + md5(Buffer.from('otro')).toString('hex') + '"|' + PDF.length), false)
  assert.equal(mismoArchivo(PDF, '"' + md5(PDF).toString('hex') + '"|99'), false)
  const grande = Buffer.alloc(9 * 1024 * 1024, 7), parte = 8 * 1024 * 1024
  const marca = md5(Buffer.concat([md5(grande.subarray(0, parte)), md5(grande.subarray(parte))])).toString('hex') + '-2'
  assert.equal(mismoArchivo(grande, '"' + marca + '"|' + grande.length), true)
  assert.equal(mismoArchivo(grande, '"' + marca.replace(/^./, (c) => (c === '0' ? '1' : '0')) + '"|' + grande.length), null) // pudo subirse en partes de otro tamaño
  for (const h of ['', undefined, '"abc"|' + PDF.length, 'W/"x-9"|' + PDF.length]) assert.equal(mismoArchivo(PDF, h), null)
  assert.deepEqual([claseDe('application/pdf', 'https://a.co/x'), claseDe('application/rtf', 'https://a.co/x'), claseDe('application/octet-stream', 'https://a.co/x.docx'), claseDe('text/html', 'https://a.co/'), claseDe('application/octet-stream', 'https://a.co/x.pdf')], ['pdf', 'word', 'word', 'pagina', 'otro'])
})

// ---- la matriz en una hoja de Google
const HOJA = '1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789'

test('hoja de Google: se reconoce el enlace en sus formas y nada más', () => {
  for (const u of ['https://docs.google.com/spreadsheets/d/' + HOJA + '/edit?usp=sharing#gid=0', ' https://docs.google.com/spreadsheets/u/1/d/' + HOJA + ' ', 'https://drive.google.com/file/d/' + HOJA + '/view', 'https://drive.google.com/open?id=' + HOJA]) assert.equal(idDeHoja(u), HOJA, u)
  for (const u of ['', 'hola', 'https://docs.google.com/document/d/' + HOJA + '/edit', 'https://docs.google.com.malo.co/spreadsheets/d/' + HOJA, 'http://docs.google.com/spreadsheets/d/' + HOJA, 'https://docs.google.com/spreadsheets/d/../../x']) assert.equal(idDeHoja(u), null, u)
})

test('hoja de Google: se lee como Excel, también un .xlsx subido a Drive, y si no se puede se dice qué hacer', async () => {
  const pedidas = []
  const con = (...r) => ({ descargar: async (u) => { pedidas.push(u); const x = r.shift(); if (x instanceof Error) throw x; return { estado: 200, nombre: '', ...x } } })
  const enlace = 'https://docs.google.com/spreadsheets/d/' + HOJA + '/edit'
  assert.deepEqual(await leerHoja(enlace, con({ nombre: 'Matriz DIEPO.xlsx', datos: Buffer.from('PK...') })), { nombre: 'Matriz DIEPO', datos: Buffer.from('PK...') })
  assert.equal(pedidas.length, 1)
  assert.equal((await leerHoja(enlace, con({ estado: 400, datos: Buffer.from('<html>') }, { nombre: 'B.xlsx', datos: Buffer.from('PK') }))).nombre, 'B')
  assert.ok(pedidas.every((u) => u.startsWith('https://docs.google.com/spreadsheets/d/' + HOJA + '/export') || u === 'https://drive.google.com/uc?export=download&id=' + HOJA))
  const falla = (deps, patron) => assert.rejects(() => leerHoja(enlace, deps), (e) => e instanceof ErrorArchivo && patron.test(e.message))
  await falla(con({ datos: Buffer.from('<html>entrar') }, { estado: 404, datos: Buffer.from('') }), /Cualquier persona con el enlace/)
  await falla(con(new ErrorGoogle('demasiado_grande'), { datos: Buffer.from('<html>') }), /5 MB/)
  await falla(con(new ErrorGoogle('tiempo'), new ErrorGoogle('tiempo')), /no respondió/)
  await assert.rejects(() => leerHoja('https://ejemplo.co/x', con()), /no es de una hoja de Google/)
})
