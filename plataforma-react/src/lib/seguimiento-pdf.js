// El PDF de Seguimiento: la lista de cursos (hoja apaisada) y un curso completo (hoja vertical), con los colores y las palabras de la pantalla. Medidas en puntos; hoja carta.
import { conAgrupacion, textoDelCurso } from './agrupacion.js'
import { CURVA, RECTO } from './marca.js'
import { crearPdf, medir, renglones } from './pdf.js'
import { ESTADO_FASE, FASES, ORDEN_FASES, PARADO, avanceFase, diasParado, desdeCuando, duracion, duracionFase, enFase, escala, estadoAuditoria, estadoDocumento, estadoGuion, estadoRecurso, estadoRecursos, estadoRevision, estadoVideo, faseEvento, fechaCorta as fechaDe, fechaLarga, hora as horaDe, mayuscula, movimientos, nombreDeFase, nombresLargos, participantes, porCorregir, porDias, queHace, salida, textoEvento, textoLinea, titular, tramos, ultimoMovimiento } from './trazabilidad.js'

const C = { nav: '#13235b', brand: '#0a6b5c', lima: '#d7ff1e', brandLuz: '#71a9a0', tinta: '#112054', apagado: '#556189', linea: '#dee0e8', linea2: '#c6cad8', fondo: '#f3f5f9', vacia: '#e2e8f1', gris: '#a9b2c6', blanco: '#ffffff', claro: '#c5cee6', raya: '#3e4b79',
  ok: '#1f7a4d', okf: '#dff3e8', okt: '#1a6039', cor: '#c96f0a', corf: '#ffe8cd', cort: '#7d3f00', azul: '#2c6cb8', azult: '#14498c', morado: '#563189', ambar: '#ecc97c' }
const TEXTO = { aprobado: C.okt, corregido: C.azult, correccion: C.cort, cambio: C.morado, revision: C.brand, por_aprobar: C.brand, falta: C.apagado }
const PUNTO = { aprobado: C.ok, corregido: C.azul, correccion: C.cor, cambio: C.morado, revision: C.brandLuz, por_aprobar: C.brandLuz }
const TONO = { hito: C.nav, aprobado: C.ok, corregir: C.cor, corregido: C.azul, publicado: C.brand, persona: C.brandLuz, trabajo: C.gris, mensaje: C.gris }
// Una hora, una fecha, «Unidad 3» o «Tema 2» no se parten en dos renglones.
const entero = (t) => t.replace(/\s/g, '\u00a0'), hora = (v) => entero(horaDe(v)), fechaCorta = (v, ahora) => entero(fechaDe(v, ahora))
const sinPartir = (t) => String(t).replace(/(Unidad|Tema) (\d)/g, '$1\u00a0$2')
const dura = (f, ahora) => mayuscula(duracionFase(f, ahora).replace('≈ ', 'aprox. ').replace('de 1 h', entero('de 1 h')))
// Los códigos de recurso (U1-T2-R1) van en negrita dentro de la frase, como en la pantalla.
const conCodigos = (t) => sinPartir(t).split(/(U\d+-[A-Z0-9]+(?:-[A-Z0-9]+)*)/).map((x, i) => (i % 2 ? { t: x, b: true, c: C.nav } : { t: x }))
const frase = (actor, texto) => [...(actor ? [{ t: actor + ' ', b: true, c: C.nav }] : []), ...conCodigos(texto)]

// ---------------------------------------------------------------- piezas
function logo(pdf, x, y, alto) {
  const s = alto / 140, X = (v) => x + (v - 14) * s, Y = (v) => y + (v - 24) * s, letras = { tam: 122 * s, b: true, c: C.blanco }
  pdf.texto('Pra', X(26), Y(154), { ...letras, cabe: 207 * s }); pdf.texto('ia', X(365), Y(154), { ...letras, cabe: 94 * s })
  pdf.trazo(CURVA, C.lima, { x: X(228), y: Y(27), ex: 0.79 * s }); pdf.trazo(RECTO, C.brandLuz, { x: X(228), y: Y(27), ex: 0.79 * s })
}
// La franja de arriba de la primera página, con las ondas de «Ahora». Verde si el curso ya está aprobado.
function banda(pdf, h, verde) {
  const onda = { x: pdf.ancho * 0.52, ex: (pdf.ancho * 0.48) / 420, ey: h / 200 }
  pdf.caja(0, 0, pdf.ancho, h, verde ? C.brand : C.nav)
  pdf.trazo('M420 40C320 60 300 150 170 160S40 190 0 200h420z', verde ? '#0b5f5b' : '#12345b', onda)
  pdf.trazo('M420 90c-90 10-120 70-210 82S90 194 60 200h360z', verde ? '#16695a' : '#1c4460', onda)
}
// Cada fase en un tramo, lleno según lo que lleva.
function pista(pdf, x, y, w, c) {
  const hueco = 3.5, a = (w - hueco * 4) / 5
  c.fases.forEach((f, i) => {
    const X = x + i * (a + hueco), p = f.estado === 'hecha' ? 1 : f.estado === 'pendiente' ? 0 : Math.max(0.14, f.hechos / (f.total || 1))
    pdf.caja(X, y, a, 5, f.sin_asignar ? C.ambar : C.vacia, 2.5)
    if (p && !f.sin_asignar) pdf.caja(X, y, a * Math.min(1, p), 5, c.aprobado ? C.ok : f.estado === 'hecha' ? C.nav : f.estado === 'espera' ? C.brandLuz : C.brand, 2.5)
  })
}

// Una celda es una lista de bloques: un párrafo { t, tam, b, c, max, antes, punto, mete, fondo } o un dibujo { h, pinta(x, y, w) }. mete: alineado con el texto que va después de un punto.
const ALTO = 1.32, SANGRIA = 10.5
const margen = (q) => (q.punto || q.mete ? SANGRIA : q.fondo ? 7 : 0)
function preparar(bloques, w) {
  return bloques.filter(Boolean).map((q) => {
    if (q.pinta) return { antes: 0, ...q }
    const l = renglones((Array.isArray(q.t) ? q.t : [{ t: q.t }]).map((z) => ({ ...z, b: z.b ?? q.b, c: z.c || q.c || C.tinta })), w - margen(q) * (q.fondo ? 2 : 1), q.tam, q.max), paso = q.tam * ALTO
    return { antes: 0, ...q, l, paso, h: l.length * paso + (q.fondo ? 5 : 0) }
  })
}
const altura = (celda) => celda.reduce((s, q) => s + q.antes + q.h, 0)
function pintar(pdf, celda, x, y, w) {
  for (const q of celda) {
    y += q.antes
    if (q.pinta) q.pinta(x, y, w)
    else {
      const X = x + margen(q), Y = y + (q.fondo ? 2.5 : 0)
      if (q.fondo) pdf.caja(x, y, Math.max(...q.l.map((r) => r.reduce((s, z) => s + medir(z.t, q.tam, z.b), 0))) + 14, q.h, q.fondo, q.h / 2)
      if (q.punto) { const color = PUNTO[q.punto] || TONO[q.punto]; pdf.caja(x, y + q.paso / 2 - 3, 6, 6, color || C.linea2, 3); if (!color) pdf.caja(x + 1.2, y + q.paso / 2 - 1.8, 3.6, 3.6, C.blanco, 1.8) }
      q.l.forEach((r, i) => pdf.texto(r, q.al === 'der' ? x + w : X, Y + i * q.paso + q.paso / 2 + q.tam * 0.35, { tam: q.tam, al: q.al }))
    }
    y += q.h
  }
}

// La hoja en la que se va escribiendo: y es por dónde va; «cabe» pasa a la página siguiente si no alcanza y devuelve si pasó.
function crearHoja(pdf, izq, arriba, abajo) {
  const h = { pdf, x: izq, w: pdf.ancho - izq * 2, y: arriba, cabe(n) { if (h.y + n <= pdf.alto - abajo) return false; pdf.pagina(); h.y = arriba; return true } }
  return h
}
// Un renglón de tabla. cols: los anchos. aire: lo que se deja arriba y abajo. Si no cabe, pasa de página y repite el encabezado.
function renglon(h, cols, celdas, { aire = 7, hueco = 14, encabezado, raya = C.linea, sangria = 0 } = {}) {
  const anchos = cols.map((w, i) => w - (i < cols.length - 1 ? hueco : 0) - (i ? 0 : sangria)), listas = celdas.map((c, i) => preparar(c, anchos[i])), alto = Math.max(...listas.map(altura)) + aire * 2
  if (h.cabe(alto) && encabezado) encabezado()
  let x = h.x + sangria
  listas.forEach((c, i) => { pintar(h.pdf, c, x, h.y + aire, anchos[i]); x = h.x + cols.slice(0, i + 1).reduce((s, w) => s + w, 0) })
  h.y += alto
  if (raya) h.pdf.linea(h.x, h.y, h.x + h.w, h.y, raya)
}
// Varios renglones con un rótulo a la izquierda (el día, el papel de cada persona). Si pasan de página, el rótulo se repite con «(sigue)». Puede ser más alto que su renglón: lo que viene después va debajo de él.
function grupo(h, ancho, aire, rotulo, cuantos, pone) {
  let fin = 0
  const pinta = (sigue) => { const q = preparar(rotulo(sigue), ancho); pintar(h.pdf, q, h.x, h.y + aire, ancho); fin = h.y + altura(q) + aire * 2 }
  h.cabe(altura(preparar(rotulo(), ancho)) + aire * 2)
  for (let i = 0; i < cuantos; i++) pone(i, i ? [] : [{ h: 0, pinta: () => pinta() }], () => { if (i) pinta(true) })
  h.y = Math.max(h.y, fin)
}
function rotulos(h, cols, textos, al = []) {
  let x = h.x
  textos.forEach((t, i) => { h.pdf.texto(t, al[i] === 'der' ? x + cols[i] : x, h.y + 10, { tam: 8, b: true, c: C.apagado, al: al[i] }); x += cols[i] })
  h.y += 17; h.pdf.linea(h.x, h.y, h.x + h.w, h.y, C.linea2, 0.9)
}
function pies(pdf, izq, texto) {
  for (let i = 1; i <= pdf.total; i++) {
    pdf.irA(i)
    const y = pdf.alto - 22, [l] = renglones(texto, pdf.ancho - izq * 2 - 90, 7.5, 1)
    pdf.texto(l, izq, y, { tam: 7.5, c: C.apagado }); pdf.texto('Página ' + i + ' de ' + pdf.total, pdf.ancho - izq, y, { tam: 7.5, c: C.apagado, al: 'der' })
  }
}

// ---------------------------------------------------------------- la lista
export async function pdfLista(cursos, { cuantos, filtros, ahora }) {
  const pdf = crearPdf({ ancho: 792, alto: 612, titulo: 'Seguimiento de cursos', fecha: ahora }), h = crearHoja(pdf, 36, 36, 46), { x, w } = h
  pdf.pagina(); banda(pdf, 98); logo(pdf, pdf.ancho - 36 - 84, 32, 25)
  pdf.texto('Seguimiento de cursos', x, 52, { tam: 23, b: true, c: C.blanco })
  pdf.texto(cuantos + ' · Datos del ' + fechaLarga(ahora), x, 73, { tam: 10, c: C.claro })
  h.y = 98 + 16
  if (filtros.length) { const q = preparar([{ t: [{ t: 'Filtros: ', b: true, c: C.nav }, { t: filtros.map(([k, v]) => k + ': ' + v).join(' · ') }], tam: 9, max: 2 }], w); pintar(pdf, q, x, h.y, w); h.y += altura(q) + 10 }
  // Cuántos cursos hay en cada fase.
  const a = (w - 50) / 6
  ;[...ORDEN_FASES, 'aprobado'].forEach((k, i) => {
    const X = x + i * (a + 10), fin = k === 'aprobado', n = cursos.filter((c) => enFase(c, k)).length
    pdf.caja(X, h.y, a, 52, fin ? C.okf : C.fondo, 10)
    pdf.texto(String(n), X + 13, h.y + 25, { tam: 19, b: true, c: n ? (fin ? C.okt : C.nav) : C.gris })
    pdf.texto(fin ? 'Aprobados' : FASES[k].nombre, X + 13, h.y + 41, { tam: 8.5, c: fin ? C.okt : C.apagado })
  })
  h.y += 64
  pdf.texto('Un curso puede estar en varias fases a la vez: los temas avanzan por separado. Las cinco barras de cada curso son esas fases, en el mismo orden.', x, h.y + 4, { tam: 8, c: C.apagado }); h.y += 20

  const cols = [214, 178, 158, 170], encabezado = () => rotulos(h, cols, ['Curso', 'En qué va', 'Lo tiene', 'Último movimiento'])
  encabezado()
  for (const c of cursos) {
    const dice = (f) => conAgrupacion(c, f) // con la palabra de ese curso («unidades» o «módulos»)
    const parado = diasParado(c, ahora), corregir = porCorregir(c), u = c.ultimo, gente = [...new Map(c.tiene.flatMap((t) => t.personas).map((p) => [p.id, p])).values()], fases = new Set(c.tiene.map((t) => t.fase)).size
    const lleva = c.aprobado ? 'en ' + duracion(new Date(c.aprobado.en) - new Date(c.creado_en)) : duracion(ahora - new Date(desdeCuando(c)))
    renglon(h, cols, [
      [{ t: c.curso, tam: 10, b: true, c: C.nav, max: 4 }, c.programa && { t: c.programa, tam: 8, c: C.apagado, antes: 2.5, max: 2 }],
      [{ h: 5, antes: 4, pinta: (X, Y, W) => pista(pdf, X, Y, W, c) }, { t: [{ t: dice(() => titular(c)), b: true, c: c.aprobado ? C.okt : C.nav }, { t: ' · ' + entero(lleva), c: C.apagado }], tam: 9, antes: 6 }, corregir > 0 && { t: corregir + ' por corregir', tam: 7.5, b: true, c: C.cort, fondo: C.corf, antes: 5 }],
      c.aprobado
        ? [{ t: 'Terminado', tam: 9, b: true, c: C.okt }, { t: 'Lo aprobó ' + (c.aprobado.por || 'el auditor de calidad') + ' · ' + fechaCorta(c.aprobado.en, ahora), tam: 8, c: C.apagado, antes: 2 }]
        : [{ t: gente.length ? nombresLargos(gente) : c.tiene.length ? 'Coordinación' : '—', tam: 9, b: true, c: gente.length ? C.nav : C.cort }, c.tiene.length > 0 && { t: fases > 1 ? 'Trabajan en ' + fases + ' fases a la vez' : dice(() => queHace(c.tiene.find((t) => t.motivo) || c.tiene[0])), tam: 8, c: C.apagado, antes: 2 }],
      [{ t: mayuscula(fechaCorta(ultimoMovimiento(c), ahora)) + ', ' + hora(ultimoMovimiento(c)), tam: 9, b: true, c: C.nav }, parado >= PARADO && { t: parado + ' días sin movimiento', tam: 8, b: true, c: C.cort, antes: 2 }, u && { t: frase('', (u.actor ? u.actor + ' ' : '') + dice(() => textoEvento(u)).texto), tam: 8, c: C.apagado, antes: 2, max: 3 }]
    ], { aire: 10, hueco: 20, encabezado })
  }
  pies(pdf, 36, 'Praxia · Seguimiento de cursos · Datos del ' + fechaLarga(ahora))
  return pdf.cerrar()
}

// ---------------------------------------------------------------- un curso
function seccion(h, titulo, apoyo, sigue = 60) {
  h.y += 26; h.cabe(46 + sigue)
  h.pdf.texto(titulo, h.x, h.y + 13, { tam: 15, b: true, c: C.nav }); h.y += 20
  const q = preparar([{ t: apoyo, tam: 9, c: C.apagado }], h.w); pintar(h.pdf, q, h.x, h.y, h.w); h.y += altura(q) + 10
}

// La franja con el título, en qué va y las cifras que más se preguntan.
function portada(h, d, ahora) {
  const { pdf, x, w } = h, parado = diasParado(d, ahora), corregir = porCorregir(d), u = d.ultimo, cc = d.cifras.correcciones
  const titulo = preparar([{ t: d.curso, tam: 20, b: true, c: C.blanco, max: 5 }, { t: [d.programa, d.nivel].filter(Boolean).join(' · ') || 'Sin programa', tam: 10, c: C.claro, antes: 5 }], w)
  const dato = (rotulo, valor, sub) => [{ t: rotulo, tam: 8, c: C.claro }, { t: valor, tam: 12.5, b: true, c: C.blanco, antes: 4 }, sub && { t: sub, tam: 8, c: C.claro, antes: 3, max: 4 }]
  const cols = [160, 106, 156, 110], cifras = [
    dato(d.aprobado ? 'Terminado' : 'En qué va', titular(d), d.aprobado ? 'Lo aprobó ' + (d.aprobado.por || 'el auditor de calidad') + ' el ' + fechaCorta(d.aprobado.en, ahora) : ''),
    dato(d.aprobado ? 'De principio a fin' : 'Desde que se creó', mayuscula(duracion(new Date(d.aprobado ? d.aprobado.en : ahora) - new Date(d.creado_en))), 'Se creó el ' + fechaCorta(d.creado_en, ahora)),
    dato(parado >= PARADO ? 'Sin movimiento' : 'Último movimiento', parado >= PARADO ? parado + ' días' : mayuscula(fechaCorta(ultimoMovimiento(d), ahora)) + ', ' + hora(ultimoMovimiento(d)), (parado >= PARADO ? 'El ' + fechaCorta(ultimoMovimiento(d), ahora) + ': ' : '') + (u ? (u.actor ? u.actor + ' ' : '') + sinPartir(textoEvento(u).texto) : '')),
    dato('Correcciones por atender', String(corregir || 'Ninguna'), corregir ? [['docente', 'al docente'], ['pedagogica', 'pedagógica'], ['calidad', 'de calidad']].filter(([k]) => cc[k]).map(([k, t]) => cc[k] + ' ' + t).join(', ') : '')
  ].map((c, i) => preparar(c, cols[i] - 14))
  const arriba = 56, medio = arriba + altura(titulo) + 17, alto = medio + 15 + Math.max(...cifras.map(altura)) + 22
  pdf.pagina(); banda(pdf, alto, d.aprobado); logo(pdf, pdf.ancho - 40 - 64, 27, 19)
  pdf.texto([{ t: 'Seguimiento del curso', b: true, c: C.lima }, { t: '  ·  ' + fechaLarga(ahora), c: C.claro }], x, 41, { tam: 9 })
  pintar(pdf, titulo, x, arriba, w)
  pdf.linea(x, medio, x + w, medio, d.aprobado ? '#3b897d' : C.raya)
  let X = x; cifras.forEach((c, i) => { pintar(pdf, c, X, medio + 15, cols[i] - 14); X += cols[i] })
  h.y = alto
  if (d.aprobado || !d.tiene.length) return
  // Quién lo tiene, en una tarjeta clara debajo.
  const a = (w - 32) / d.tiene.length, partes = d.tiene.map((t) => preparar([{ t: t.personas.length ? nombresLargos(t.personas) : 'Coordinación', tam: 10.5, b: true, c: t.personas.length ? C.nav : C.cort }, { t: queHace(t), tam: 8.5, c: C.apagado, antes: 2 }], a - 14))
  const caja = Math.max(...partes.map(altura)) + 43
  h.y += 16; pdf.caja(x, h.y, w, caja, C.fondo, 12)
  pdf.texto('Lo tiene ahora', x + 16, h.y + 20, { tam: 8, c: C.apagado })
  partes.forEach((q, i) => pintar(pdf, q, x + 16 + i * a, h.y + 28, a - 14))
  h.y += caja
}

// Cada fase en su renglón sobre el mismo calendario, como en la pantalla. Las rayitas son los movimientos de esa fase.
function recorrido(h, d, ahora) {
  const { pdf, x, w } = h, fin = d.aprobado ? d.aprobado.en : ahora, izq = 166, der = 88, X = x + izq, W = w - izq - der
  const ancho = medir(fechaCorta(d.creado_en, ahora), 7.5) + 16, { pos, marcas } = escala(d.creado_en, fin, ahora, Math.max(2, Math.floor(W / ancho) - 1))
  const COLOR = { hecha: C.nav, curso: C.brand, espera: C.brandLuz, sin: C.ambar }
  const hay = (e) => d.fases.some((f) => f.estado === e && !f.sin_asignar)
  const leyenda = [hay('hecha') && ['hecha', 'Terminada'], hay('en_curso') && ['curso', 'En curso'], hay('espera') && ['espera', 'Esperando más temas'], d.fases.some((f) => f.sin_asignar || tramos(f, ahora).some((t) => t.tono === 'sin')) && ['sin', 'Esperando que se asigne']].filter(Boolean)
  // Cada renglón crece con su texto («Aprox. menos de 1 h» va en dos).
  const filas = d.fases.map((f) => {
    const pend = f.estado === 'pendiente', nombre = preparar([{ t: nombreDeFase(f.clave), tam: 9.5, b: true, c: pend ? C.apagado : C.nav }, { t: avanceFase(f), tam: 7.5, c: f.sin_asignar ? C.cort : C.apagado, antes: 1, max: 2 }], izq - 12)
    const tiempo = pend ? [] : preparar([{ t: dura(f, ahora), tam: 9.5, b: true, c: C.nav, al: 'der' }, { t: f.sin_asignar ? 'Sin asignar' : ESTADO_FASE[f.estado], tam: 7.5, c: f.sin_asignar ? C.cort : C.apagado, al: 'der', antes: 1, max: 2 }], der - 10)
    return { f, pend, nombre, tiempo, alto: Math.max(37, Math.max(altura(nombre), altura(tiempo)) + 12) }
  }), alto = filas.reduce((n, q) => n + q.alto, 0)
  seccion(h, 'Recorrido', 'Cuánto tiempo ha pasado en cada fase.', alto + 20)
  let lx = x + w
  for (const [k, t] of [...leyenda].reverse()) { lx -= medir(t, 7.5); pdf.texto(t, lx, h.y - 12, { tam: 7.5, c: C.apagado }); lx -= 12; pdf.caja(lx, h.y - 18, 8, 7, COLOR[k], 2); lx -= 12 }
  h.y += 4
  const arriba = h.y + 14
  const final = d.aprobado ? 'Aprobado' : 'Hoy', tope = X + W - medir(final, 7.5, true) - 8
  for (const m of marcas) { const a = X + (W * m.x) / 100; if (a + medir(m.texto, 7.5) < tope) { pdf.linea(a, arriba, a, arriba + alto, C.linea, 0.5); pdf.texto(m.texto, a, h.y + 7, { tam: 7.5, c: C.apagado }) } } // la que no cabe antes de «Hoy» no va
  pdf.linea(X + W, arriba, X + W, arriba + alto, C.brandLuz, 0.9); pdf.texto(final, X + W, h.y + 7, { tam: 7.5, b: true, c: C.brand, al: 'der' })
  let y = arriba
  filas.forEach(({ f, pend, nombre, tiempo, alto: suyo }, i) => {
    const ts = tramos(f, ahora)
    if (i) pdf.linea(x, y, x + w, y, C.linea, 0.5)
    pintar(pdf, nombre, x, y + 6, izq - 12)
    ts.forEach((t) => { const a = X + (W * pos(t.desde)) / 100, b = X + (W * pos(t.hasta)) / 100; pdf.caja(Math.min(a, X + W - 3), y + 10, Math.max(3, b - a - (t === ts[ts.length - 1] ? 0 : 1)), 11, COLOR[t.tono], 3) })
    if (ts.length) for (const v of new Set(d.historial.filter((e) => faseEvento(e) === f.clave).map((e) => Math.round(pos(e.creado_en) * 2) / 2))) { const a = X + (W * v) / 100; pdf.linea(a, y + 24.5, a, y + 29, C.gris, 0.7) }
    if (pend) pdf.texto('—', x + w, y + 21, { tam: 9, c: C.gris, al: 'der' })
    else pintar(pdf, tiempo, x + w - der + 10, y + 6, der - 10)
    y += suyo
  })
  h.y = y; pdf.linea(x, h.y, x + w, h.y, C.linea, 0.5)
  const nota = ['Las rayitas son los movimientos de cada fase.', d.fases.some((f) => f.aprox) && 'Aprox.: la fecha en que terminó esa fase no se guardaba antes; se toma la del paso siguiente.'].filter(Boolean).join(' ')
  const q = preparar([{ t: nota, tam: 7.5, c: C.apagado }], w); h.y += 8; pintar(pdf, q, x, h.y, w); h.y += altura(q)
}

function gente(h, d, ahora) {
  const mov = movimientos(d.historial), cols = [116, 138, 178, 100]
  seccion(h, 'Quién participa', 'Cada persona, desde cuándo tiene el curso y cuántos pasos ha dado en él.')
  h.pdf.linea(h.x, h.y, h.x + h.w, h.y, C.linea2, 0.9)
  for (const caja of participantes(d, mov, ahora)) {
    const filas = [...caja.gente.map((p) => [p, caja.sub(p)]), ...caja.otros.map((p) => [p, salida(p, ahora), true])]
    grupo(h, cols[0] - 14, 8, (sigue) => [{ t: caja.titulo + (sigue ? ' (sigue)' : ''), tam: 9, b: true, c: C.brand }], Math.max(1, filas.length), (i, rotulo, encabezado) => {
      if (!filas.length) return renglon(h, [cols[0], h.w - cols[0]], [rotulo, [{ t: 'Sin asignar', tam: 9.5, b: true, c: C.cort }, { t: caja.falta, tam: 8, c: C.apagado, antes: 1 }]], { aire: 8, raya: null })
      const [p, sub, fuera] = filas[i], m = mov.get(p.id)
      renglon(h, cols, [rotulo, [{ t: p.nombre, tam: 9.5, b: true, c: fuera ? C.apagado : C.nav }, p.eliminado && { t: 'Cuenta eliminada', tam: 7.5, c: C.apagado, antes: 1 }],
        [fuera && { t: 'Ya no tiene el curso', tam: 8, b: true, c: C.apagado }, ...sub.map((s) => ({ t: s, tam: 8, c: C.apagado }))],
        [{ t: m ? m.n + (m.n === 1 ? ' movimiento' : ' movimientos') : 'Sin movimientos', tam: 8.5, b: Boolean(m), c: m ? C.nav : C.gris, al: 'der' }, m && { t: 'El último, ' + fechaCorta(m.ultimo, ahora), tam: 7.5, c: C.apagado, al: 'der', antes: 1 }]
      ], { aire: 8, raya: null, encabezado })
      if (i < filas.length - 1) h.pdf.linea(h.x + cols[0], h.y, h.x + h.w, h.y, C.linea, 0.5)
    })
    h.pdf.linea(h.x, h.y, h.x + h.w, h.y, C.linea2)
  }
}

const junto = (s) => s.replace(/(\d+) de (\d+)/, '$1\u00a0de\u00a0$2')
const estado = (e, por, en, ahora, { verbo = '', nota = '', sinFecha } = {}) => [{ t: junto(e.texto), tam: 8, b: e.estado !== 'falta', c: TEXTO[e.estado], punto: e.estado },
  ...(nota ? [nota] : [por && verbo + por, en ? fechaCorta(en, ahora) : !por && sinFecha && 'Sin fecha registrada']).filter(Boolean).map((s) => ({ t: s, tam: 7.2, c: C.apagado, mete: true, max: 3 }))]
const auditoria = (r, siguiente, ahora) => { const e = estadoAuditoria(r); return estado(e, r.por, r.en, ahora, { verbo: r.estado !== 'aprobado' && r.por ? 'Envió ' : '', nota: e.completo ? siguiente : '' }) }

// Por unidad: cada tema con su guion, sus recursos y las dos auditorías, y debajo recurso por recurso.
function unidades(h, d, ahora) {
  const cols = [176, 89, 89, 89, 89], deRecurso = [265, 89, 89, 89], { pdf, w } = h
  seccion(h, 'Quién hizo qué', 'Cada tema con sus recursos: quién los generó, quién los aprobó y cómo van en las dos auditorías.', 110)
  if (!d.unidades.length) { renglon(h, [w], [[{ t: textoDelCurso('Todavía no hay unidades.'), tam: 9, c: C.apagado }]], { raya: null }); return }
  const genero = (g) => g && g.por && { t: 'Generó ' + g.por + (g.en ? ' · ' + fechaCorta(g.en, ahora) : ''), tam: 7.2, c: C.apagado, antes: 1, max: 2 }
  d.unidades.forEach((u, i) => {
    if (i) h.y += 20
    h.cabe(120)
    const doc = estadoDocumento(u.documento), x = h.x, lado = u.aprobada ? 110 : 0, cual = textoDelCurso('Unidad ' + u.unidad)
    const nombre = preparar([{ t: u.nombre || cual, tam: 12, b: true, c: C.nav, max: 3 }, { t: cual + ' · ' + doc.texto + (u.documento.estado !== 'aprobado' ? '' : u.documento.en ? ' por ' + (u.documento.por || 'el docente') + ' · ' + fechaCorta(u.documento.en, ahora) : ' · sin fecha registrada'), tam: 8.5, c: C.apagado, antes: 2 }], w - 40 - lado)
    pdf.caja(x, h.y, 28, 28, C.nav, 8); pdf.texto(String(u.unidad), x + 14, h.y + 19, { tam: 14, b: true, c: C.blanco, al: 'centro' })
    pintar(pdf, nombre, x + 40, h.y, w - 40 - lado)
    if (u.aprobada) { const t = textoDelCurso('Unidad aprobada'), a = medir(t, 8, true) + 18; pdf.caja(x + w - a, h.y + 2, a, 17, C.okf, 8.5); pdf.texto(t, x + w - a + 9, h.y + 13.4, { tam: 8, b: true, c: C.okt }) }
    h.y += Math.max(28, altura(nombre)) + 12
    if (!u.temas.length) { renglon(h, [w], [[{ t: 'Todavía no tiene guiones ni recursos.', tam: 9, c: C.apagado }]], { raya: null }); return }
    const encabezado = () => rotulos(h, cols, ['Tema y recursos', 'Guion', 'Recursos', 'Pedagógica', 'Calidad'])
    encabezado()
    for (const t of u.temas) {
      // El tema lleva fondo; su alto se sabe antes de pintarlo.
      const celdas = [
        [{ t: 'Tema ' + t.tema, tam: 9.5, b: true, c: C.nav }, { t: (t.nombre || 'Sin nombre') + (t.presentacion ? ' · con la presentación' : ''), tam: 8, c: C.tinta, antes: 1, max: 3 }, t.videos && { t: t.videos.listos + ' de ' + t.videos.total + (t.videos.total === 1 ? ' video listo' : ' videos listos'), tam: 7.2, c: C.apagado, antes: 1 }],
        estado(estadoGuion(t.guion), t.guion.por, t.guion.en || t.guion.generado_en, ahora, { sinFecha: t.guion.estado === 'aprobado' }), estado(estadoRecursos(t.recursos), t.recursos.por, t.recursos.en, ahora),
        auditoria(t.pedagogica, 'Falta enviarlo a calidad', ahora), auditoria(t.calidad, textoDelCurso('Falta aprobar la unidad'), ahora)
      ]
      const alto = Math.max(...celdas.map((c, k) => altura(preparar(c, cols[k] - (k < 4 ? 6 : 0) - (k ? 0 : 8))))) + 14
      if (h.cabe(alto + (t.lista.length ? 46 : 0))) encabezado()
      pdf.caja(h.x, h.y, w, alto, C.fondo)
      renglon(h, cols, celdas, { hueco: 6, sangria: 8 })
      for (const r of t.lista) {
        const v = r.video, quien = v && (v.eliminado || v.aprobado)
        if (v) renglon(h, deRecurso, [[{ t: [{ t: r.codigo, b: true, c: C.nav }, { t: '  Video · ' + (r.titulo || 'Sin título') }], tam: 8, max: 2 }, genero(v)], estado(estadoVideo(v), quien && quien.por, quien ? quien.en : v.listo_en, ahora, { verbo: quien ? (v.eliminado ? 'Eliminó ' : 'Aprobó ') : '' }), [{ t: 'No pasa por auditoría', tam: 7.2, c: C.apagado, max: 2 }], []], { aire: 5, hueco: 6, sangria: 20, encabezado })
        if (!v || r.actividad) renglon(h, deRecurso, [[{ t: [{ t: r.codigo, b: true, c: C.nav }, { t: '  ' + (r.actividad ? 'Actividad del video' : r.titulo || 'Sin título') }], tam: 8, max: 2 }, genero(r.generado)], estado(estadoRecurso(r), r.por, r.en, ahora, { sinFecha: r.aprobado }),
          estado(estadoRevision(r.pedagogica), (r.pedagogica || {}).por, (r.pedagogica || {}).en, ahora), estado(estadoRevision(r.calidad), (r.calidad || {}).por, (r.calidad || {}).en, ahora)], { aire: 5, hueco: 6, sangria: 20, encabezado })
      }
    }
  })
}

const PAUSA = 3 // días seguidos sin nada desde los que se marca la pausa, como en la pantalla
function historial(h, d, ahora) {
  const { pdf, x } = h, cols = [100, 57, 321, 54], parado = diasParado(d, ahora), texto = x + cols[0] + cols[1]
  seccion(h, 'Historial', 'Paso a paso, del más nuevo al más viejo. Lo que se escribió en las conversaciones no va en este archivo.')
  const pausa = (n, t) => { h.cabe(29); const largo = n >= PARADO; pdf.caja(texto, h.y + 2, medir(t, 8, true) + 22, 17, largo ? C.corf : C.fondo, 8.5); pdf.texto(t, texto + 11, h.y + 13.4, { tam: 8, b: true, c: largo ? C.cort : C.apagado }); h.y += 27 }
  if (parado >= PAUSA) pausa(parado, 'Lleva ' + parado + ' días sin movimiento')
  for (const dia of porDias(d.historial)) {
    const v = new Date(dia.dia), este = v.getFullYear() === ahora.getFullYear()
    const rotulo = (sigue) => [{ t: entero(v.toLocaleDateString('es', { day: 'numeric', month: 'long' })), tam: 9, b: true, c: C.nav }, { t: mayuscula(v.toLocaleDateString('es', { weekday: 'long' })) + (este ? '' : ', ' + v.getFullYear()) + (sigue ? ' (sigue)' : ''), tam: 8, c: C.apagado, antes: 0.5 }]
    grupo(h, cols[0] - 14, 4.5, rotulo, dia.lineas.length, (i, izq, encabezado) => {
      const l = dia.lineas[i], t = textoLinea(l)
      renglon(h, cols, [izq, [{ t: hora(l.creado_en), tam: 8, c: C.apagado, antes: 0.8 }],
        [{ t: [...frase(l.actor, t.texto), ...(t.aparte ? [{ t: ' · ' + t.aparte, c: C.apagado }] : [])], tam: 9, punto: t.tono }, t.codigos.length > 0 && { t: t.codigos.join(', '), tam: 7.5, c: C.apagado, antes: 1, mete: true }, l.falta && { t: t.codigos.length ? 'Falta devolverlos al auditor' : 'Falta devolverlo al auditor', tam: 7.5, b: true, c: C.cort, antes: 1, mete: true }],
        [{ t: nombreDeFase(t.fase, 'corto'), tam: 7.5, c: C.apagado, al: 'der', antes: 1 }]], { aire: 4.5, raya: null, encabezado })
    })
    h.y += 3; pdf.linea(x, h.y, x + h.w, h.y, C.linea); h.y += 3
    if (dia.pausa >= PAUSA) { pausa(dia.pausa, dia.pausa + ' días sin movimiento'); pdf.linea(x, h.y - 3, x + h.w, h.y - 3, C.linea) }
  }
}

export async function pdfCurso(d, { ahora }) {
  const pdf = crearPdf({ ancho: 612, alto: 792, titulo: 'Seguimiento de ' + d.curso, fecha: ahora }), h = crearHoja(pdf, 40, 40, 48)
  portada(h, d, ahora); recorrido(h, d, ahora); gente(h, d, ahora); unidades(h, d, ahora); historial(h, d, ahora)
  if (d.desde && new Date(d.creado_en) < new Date(d.desde)) {
    const q = preparar([{ t: 'Praxia guarda cada paso con su persona desde el ' + fechaLarga(d.desde).split(',')[0] + '. Lo anterior se reconstruyó con lo que estaba guardado: donde no se sabe quién o cuándo, se dice.', tam: 8, c: C.apagado }], h.w)
    h.y += 10; h.cabe(altura(q)); pintar(pdf, q, h.x, h.y, h.w)
  }
  pies(pdf, 40, 'Praxia · Seguimiento · ' + d.curso)
  return pdf.cerrar()
}
