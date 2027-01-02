// «Cambio de URL»: los textos cortos de la pantalla (plataforma-react/src/lib/cambioUrls.js). Funciones puras, sin navegador.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { agruparHistorial, corta, cuantos, marcaDe, nombreCorto, partirReferencia, repartir, sinDirecciones, veredicto } from '../../plataforma-react/src/lib/cambioUrls.js'

test('referencia APA: título por un lado, autor y año por otro; sin direcciones', () => {
  const casos = [
    ['Pimienta Lastra, R. (2000). Encuestas probabilísticas vs. no probabilísticas. Política y Cultura, (13), 263-276. https://www.redalyc.org/pdf/267/26701313.pdf', 'Encuestas probabilísticas vs. no probabilísticas', 'Pimienta Lastra, R. · 2000'],
    ['Comité Internacional de la Cruz Roja [CICR]. (2025b). Retos humanitarios 2025: Colombia. CICR. PDF: https://icrc.org/a.pdf', 'Retos humanitarios 2025: Colombia', 'Comité Internacional de la Cruz Roja [CICR] · 2025b'],
    ['Ministerio de Salud. (1993, 4 de octubre). Resolución 8430 de 1993, por la cual se establecen las normas científicas. Recuperado de https://x.co/r.pdf', 'Resolución 8430 de 1993, por la cual se establecen las normas científicas', 'Ministerio de Salud · 1993'],
    ['Day, R. A. (2005). Cómo escribir y publicar. 2. Cómo escribir un artículo. Organización Panamericana de la Salud.', 'Cómo escribir y publicar. 2. Cómo escribir un artículo', 'Day, R. A. · 2005'],
    ['Una nota que no sigue el formato', 'Una nota que no sigue el formato', ''],
    ['', '', '']
  ]
  for (const [texto, titulo, autor] of casos) assert.deepEqual(partirReferencia(texto), { titulo, autor }, texto.slice(0, 40))
  assert.equal(sinDirecciones('Libro. PDF: https://a.co/x.pdf'), 'Libro.')
})

test('un enlace en corto: el sitio y el archivo; si el archivo no dice nada, se le llama por el sitio', () => {
  assert.deepEqual(corta('https://www.redalyc.org/pdf/267/26701313.pdf'), { sitio: 'redalyc.org', archivo: '26701313.pdf', s3: false })
  assert.deepEqual(corta('https://diepo.sfo3.digitaloceanspaces.com/syllabus/a/Lema_%20Carlos%20(2010).pdf'), { sitio: 'S3 de DIEPO', archivo: 'Lema_ Carlos (2010).pdf', s3: true })
  assert.deepEqual(corta('no es una dirección'), { sitio: '', archivo: 'no es una dirección', s3: false })
  assert.equal(corta('https://a.co/mal%ZZ.pdf').archivo, 'mal%ZZ.pdf')
  // Solo el S3 de DIEPO se puede ver dentro de la página.
  for (const [u, s3] of [['https://diepo.sfo3.cdn.digitaloceanspaces.com/a.pdf', true], ['https://diepo.sfo3.digitaloceanspaces.com.malo.co/a.pdf', false], ['https://otro.nyc3.digitaloceanspaces.com/a.pdf', false]]) assert.equal(corta(u).s3, s3, u)
  for (const [u, n] of [['https://drive.google.com/file/d/1/view', 'drive.google.com'], ['https://revista.co/article/250', 'revista.co'], ['https://revista.co/', 'revista.co'], ['https://a.co/met-ECSC.pdf', 'met-ECSC.pdf']]) assert.equal(nombreCorto(u), n)
  assert.deepEqual([cuantos(1, 'guion', 'guiones'), cuantos(3, 'guion', 'guiones')], ['1 guion', '3 guiones'])
})

test('lo que se dice al comparar: nunca «mismo archivo» sin comprobarlo, y «puede cambiarlo» solo si falta cambiarlo', () => {
  const pdf = { clase: 'pdf' }
  const casos = [
    [{ hoy: pdf, nuevo: pdf, iguales: true }, 'ok', /mismo archivo/i], [{ hoy: pdf, nuevo: pdf, iguales: false }, 'ojo', /No son idénticos/], [{ hoy: pdf, nuevo: pdf, iguales: null }, 'ojo', /Compárelos/],
    [{ hoy: { clase: 'pagina' }, nuevo: pdf, iguales: null }, 'ojo', /página web/], [{ hoy: { clase: 'bloqueado' }, nuevo: pdf, iguales: null }, 'ojo', /no se puede mostrar/],
    [{ hoy: { clase: 'no_abre', detalle: 'Ese sitio ya no existe.' }, nuevo: pdf, iguales: null }, 'ojo', /no abrió/], [{ hoy: { clase: 'tarde' }, nuevo: pdf, iguales: null }, 'ojo', /tardó demasiado/], [{ hoy: pdf, nuevo: { clase: 'no_abre', detalle: 'Error 404.' }, iguales: null }, 'mal', /nuevo no abre/]
  ]
  for (const [f, tono, titulo] of casos) {
    const v = veredicto(f)
    assert.equal(v.tono, tono, titulo); assert.match(v.titulo, titulo)
    assert.equal(marcaDe(f).tono, tono)
    assert.equal(/Mismo archivo/.test(marcaDe(f).texto), f.iguales === true)
  }
  // Un sitio lento no se da por dañado.
  assert.deepEqual([marcaDe({ hoy: { clase: 'no_abre' }, nuevo: pdf, iguales: null }).texto, marcaDe({ hoy: { clase: 'tarde' }, nuevo: pdf, iguales: null }).texto], ['El de hoy no abrió', 'Compárelo usted'])
  const igual = { hoy: { clase: 'pdf', dePagina: true }, nuevo: pdf, iguales: true }
  assert.match(veredicto(igual).texto, /página de hoy\. Puede cambiarlo\.$/)
  assert.match(veredicto(igual, 'ya_cambiada').texto, /página de antes\.$/)
  assert.doesNotMatch(veredicto(igual, 'no_encontrada').texto, /Puede cambiarlo/)
})

test('cómo salió un cambio: lo que pudo quedar hecho nunca va con lo que no se hizo', () => {
  const { bien, duda, no } = repartir(['aplicado', 'sin_cambios', 'sin_saber', 'revisar', 'omitido', 'sin_verificar', 'error', 'pendiente'].map((resultado) => ({ resultado })))
  assert.deepEqual([bien, duda, no].map((l) => l.map((h) => h.resultado)), [['aplicado'], ['sin_saber', 'revisar', 'sin_verificar', 'pendiente'], ['sin_cambios', 'omitido', 'error']])
})

test('historial por tandas: misma persona, mismo curso y seguido; dentro, un renglón por enlace', () => {
  const h = (id, minuto, x = {}) => ({ id, quien: 'Ada', proyecto: 'u~1', curso: 'Uno', deshace: null, vieja: 'a', nueva: 'A', creado: new Date(Date.UTC(2027, 0, 1, 10, minuto)).toISOString(), ...x })
  // Como llega del servidor: lo más nuevo primero. Cada uno está a menos de 5 minutos del anterior aunque la tanda dure más.
  const t = agruparHistorial([h(9, 40, { deshace: 8 }), h(8, 39), h(7, 35, { vieja: 'b', nueva: 'B' }), h(6, 31), h(5, 20), h(4, 19, { proyecto: 'u~2', curso: 'Dos' }), h(3, 18, { quien: 'Bo', proyecto: 'u~2', curso: 'Dos' })])
  assert.deepEqual(t.map((x) => x.filas.map((f) => f.id)), [[9], [8, 7, 6], [5], [4], [3]])
  assert.deepEqual(t[1].enlaces.map((e) => [e.vieja, e.nueva, e.filas.map((f) => f.id)]), [['a', 'A', [8, 6]], ['b', 'B', [7]]])
  assert.deepEqual(t.map((x) => x.deshizo), [true, false, false, false, false])
  // Un intento que no cambió nada y que enseguida salió bien no se repite; el que nunca salió sí se ve.
  const r = (id, resultado, documentoId = 'd1') => h(id, id, { resultado, documentoId })
  assert.deepEqual(agruparHistorial([r(3, 'aplicado'), r(2, 'sin_cambios', 'd2'), r(1, 'sin_cambios')]).map((x) => x.filas.map((f) => f.id)), [[3, 2]])
  // Dos cursos quitados de Praxia (sin nombre) no se mezclan.
  assert.equal(agruparHistorial([h(2, 1, { curso: null }), h(1, 0, { curso: null, proyecto: 'u~9' })]).length, 2)
  assert.deepEqual(agruparHistorial([]), [])
})
