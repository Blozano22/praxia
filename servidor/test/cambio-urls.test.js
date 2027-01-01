// «Cambio de URLs»: coincidencias exactas, archivo comparativo, anti-SSRF y el código del flujo de n8n (contra un documento de Google simulado).
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { clave, localizar } from '../src/urls/normalizar.js'
import { apariciones, huella, leerGuion } from '../src/urls/guion.js'
import { analizar, claveSyllabus, leerArchivo, syllabusEnArchivo, unirCopias } from '../src/urls/comparativa.js'
import { comprobarUrl } from '../src/urls/comprobar.js'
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
  for (const u of ['http://127.0.0.1/x', 'http://169.254.169.254/latest', 'http://localhost:3001/api', 'http://[::1]/']) assert.deepEqual(await comprobarUrl(u), { ok: false, detalle: 'La URL nueva apunta a una dirección no permitida.' }, u)
  const pedir = async (u) => (u.hostname === '93.184.216.34' ? { status: 302, headers: new Headers({ location: 'http://10.0.0.1/' }) } : { status: 200, headers: new Headers() })
  assert.equal((await comprobarUrl('http://93.184.216.34/', { pedir })).ok, false)
  assert.equal((await comprobarUrl('http://93.184.216.34/', { pedir: async () => ({ status: 403, headers: new Headers() }) })).detalle, 'La URL nueva responde con HTTP 403.')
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
