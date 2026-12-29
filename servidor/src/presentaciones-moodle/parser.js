const limpiar = (s) => String(s ?? '').replace(/^\uFEFF/, '').replace(/\s+/g, ' ').trim()
const norm = (s) => limpiar(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
const es = (s, marca) => norm(s) === marca
const NAVEGACION = new Set(['siguiente →', '← anterior | guia del tema | volver al inicio ↻'])

const nuevoTema = (unidad) => ({
  clave: '', unidad, tema: null, titulo: null, intro: null,
  tarjetas: [{ frente: null, resultado: null, texto: null }, { frente: null, resultado: null, texto: null }],
  estrategias: null, info: [{ titulo: null, texto: null }, { titulo: null, texto: null }],
  subtemas: [], avisos: [], faltan: [], estado: 'incompleto'
})

function completar(t) {
  const faltan = []
  if (t.tema == null) faltan.push('Número de tema')
  if (!t.titulo) faltan.push('Título')
  if (!t.intro) faltan.push('Introducción')
  t.tarjetas.forEach((x, i) => {
    if (!x.frente) faltan.push(`Tarjeta ${i + 1} (cara frontal)`)
    if (!x.resultado) faltan.push(`Tarjeta ${i + 1} (resultado)`)
    if (!x.texto) faltan.push(`Tarjeta ${i + 1} (cara posterior)`)
  })
  if (!t.estrategias) faltan.push('Estrategias de aprendizaje')
  t.info.forEach((x, i) => {
    if (!x.titulo) faltan.push(`Información ${i + 1} (título)`)
    if (!x.texto) faltan.push(`Información ${i + 1} (texto)`)
    else if (!/[.!?:)»”]$/.test(x.texto)) t.avisos.push(`Texto posiblemente cortado en «${x.titulo || `Información ${i + 1}`}»`)
  })
  if (!t.subtemas.length) faltan.push('Subtemas')
  t.clave = `U${t.unidad}-T${t.tema ?? '?'}`
  t.faltan = faltan
  t.estado = faltan.length ? 'incompleto' : 'completo'
  return t
}

// Formato nuevo del documento (3 tarjetas, estrategia y ruta en un párrafo). Se lee aparte, sobre el bloque del tema, y queda en
// «tema.nuevo»; los campos del formato anterior no cambian. Devuelve null si el bloque no es de este formato.
const FIN_PARRAFO = /^(siguiente\b|←|_{3,}$|\d{2}\.?\s|unidad\s+\d+\s*\.|tema\s+\d+\s*(\.|$)|tarjeta\s+\d+$|cara (frontal|posterior)\s*:|aplicacion al servicio\s*:)/
const despuesDeDosPuntos = (l) => limpiar(l.slice(l.indexOf(':') + 1))

function leerNuevo(bloque) {
  const ns = bloque.map(norm)
  if (!ns.some((n) => /^\d{2}\.? ruta de aprendizaje$/.test(n) || n === 'tarjeta 3')) return null
  const parrafo = (i) => { const r = []; for (; i < bloque.length && !FIN_PARRAFO.test(ns[i]); i++) r.push(bloque[i]); return r.join(' ') }
  const r = { tarjetas: [], estrategia: '', pasos: ['', '', ''], aplicacion: '' }
  let tarjeta = null
  ns.forEach((n, i) => {
    const m = /^tarjeta\s+(\d+)$/.exec(n)
    if (m) { tarjeta = r.tarjetas[Number(m[1]) - 1] = { frente: '', reverso: '' }; return }
    const cara = /^cara (frontal|posterior)\s*:/.exec(n)
    if (cara && tarjeta) tarjeta[cara[1] === 'frontal' ? 'frente' : 'reverso'] = [despuesDeDosPuntos(bloque[i]), parrafo(i + 1)].filter(Boolean).join(' ')
    if (/^aplicacion al servicio\s*:/.test(n)) r.aplicacion = [despuesDeDosPuntos(bloque[i]), parrafo(i + 1)].filter(Boolean).join(' ')
    if (n === 'como aprenderas') r.estrategia = parrafo(i + 1)
    if (/^\d{2}\.? ruta de aprendizaje$/.test(n)) r.pasos = partirRuta(parrafo(i + 1))
  })
  r.tarjetas = Array.from(r.tarjetas, (x) => x || { frente: '', reverso: '' })
  return r
}

// Parte el párrafo de la ruta donde una oración empieza por «Luego» y «Finalmente», sin reescribir nada.
// Sin esas marcas, si son exactamente tres oraciones va una por paso; si no, todo queda en el paso 1 para que la persona lo reparta.
function partirRuta(texto) {
  const m = /^(.*?[.;])\s+(Luego\b.*?[.;])\s+(Finalmente\b.*)$/.exec(texto)
  if (m) return [m[1], m[2], m[3]]
  const oraciones = texto.split(/(?<=\.)\s+(?=[A-ZÁÉÍÓÚÑ¿])/)
  return oraciones.length === 3 ? oraciones : [texto, '', '']
}

export function parsearTemas(texto) {
  const lineas = String(texto ?? '').split(/\r?\n/).map(limpiar).filter(Boolean)
  const temas = []; const avisos = []
  let curso = null; let unidad = 1; let actual = null; let pendiente = null; let infoIndice = 0; let tarjeta = null
  let bloque = []
  const cerrar = () => {
    if (!actual) return
    const nuevo = leerNuevo(bloque)
    if (nuevo) {
      actual.nuevo = nuevo
      // falta el encabezado «Unidad N.»: si la numeración de temas vuelve a empezar, es la unidad siguiente
      const antes = temas.at(-1)
      if (antes && actual.unidad === antes.unidad && actual.tema != null && actual.tema <= antes.tema) {
        if (unidad === antes.unidad) unidad = antes.unidad + 1
        actual.unidad = antes.unidad + 1
      }
    }
    temas.push(completar(actual)); actual = null
  }

  for (const linea of lineas) {
    const n = norm(linea)
    const mu = /^unidad\s+(\d+)\s*[.]/.exec(n)
    if (mu) { unidad = Number(mu[1]); if (actual) bloque.push(linea); continue }
    if (NAVEGACION.has(n)) { if (actual) bloque.push(linea); continue }
    if (es(linea, '01. presentacion')) { cerrar(); bloque = []; actual = nuevoTema(unidad); pendiente = 'curso'; infoIndice = 0; tarjeta = null; continue }
    if (!actual) continue
    bloque.push(linea)

    if (pendiente === 'curso') { if (!curso) curso = linea; pendiente = null; continue }
    if (pendiente === 'titulo') { actual.titulo = linea; pendiente = null; continue }

    const mt = /^tema\s+(\d+)$/.exec(n)
    if (mt) { actual.tema = Number(mt[1]); pendiente = 'titulo'; continue }
    if (/^tema\s+\d+\s*[.]/.test(n)) { pendiente = null; continue }
    if (es(linea, 'introduccion')) { pendiente = 'intro'; continue }
    if (es(linea, '¿que aprendera?') || es(linea, '02. ruta y estrategias') || es(linea, 'como aprendera')) { pendiente = null; continue }
    const mTarjeta = /^tarjeta\s+([12])$/.exec(n)
    if (mTarjeta) { tarjeta = Number(mTarjeta[1]) - 1; pendiente = null; continue }
    const frente = /^cara frontal\s*:\s*(.*)$/i.exec(linea)
    if (frente && tarjeta != null) { actual.tarjetas[tarjeta].frente = limpiar(frente[1]) || null; pendiente = null; continue }
    const posterior = /^cara posterior\s*:\s*(.*)$/i.exec(linea)
    if (posterior && tarjeta != null) { actual.tarjetas[tarjeta].resultado = limpiar(posterior[1]) || null; pendiente = 'posterior'; continue }
    if (es(linea, 'estrategias de aprendizaje')) { pendiente = 'estrategias'; continue }
    if (es(linea, 'paso a paso')) { pendiente = null; continue }
    if (es(linea, 'su ruta de aprendizaje')) continue
    if (/^subtema\s+\d+$/.test(n)) { pendiente = 'subtema'; continue }

    if (pendiente === 'intro') { actual.intro = linea; pendiente = null; continue }
    if (pendiente === 'posterior') { actual.tarjetas[tarjeta].texto = linea; pendiente = null; continue }
    if (pendiente === 'estrategias') { actual.estrategias = linea; pendiente = 'infoTitulo'; continue }
    if (pendiente === 'infoTitulo') { actual.info[infoIndice].titulo = linea; pendiente = 'infoTexto'; continue }
    if (pendiente === 'infoTexto') { actual.info[infoIndice].texto = linea; infoIndice++; pendiente = infoIndice < 2 ? 'infoTitulo' : null; continue }
    if (pendiente === 'subtema') { actual.subtemas.push(linea); pendiente = null }
  }
  cerrar()
  const claves = new Set()
  for (const t of temas) {
    if (claves.has(t.clave)) avisos.push(`Clave duplicada: ${t.clave}`)
    claves.add(t.clave)
  }
  return { curso, temas, avisos }
}

// Cambios de texto hechos en Praxia (no tocan el documento): { titulo, intro, estrategias, tarjetas:[{frente,resultado,texto}], info:[{titulo,texto}], subtemas:[] },
// todos opcionales. Texto vacío = el campo queda faltante. Devuelve un tema NUEVO revisado otra vez (faltan, avisos, estado).
export function aplicarCambios(tema, c = {}) {
  const txt = (v, antes) => (v === undefined ? antes : limpiar(v) || null)
  const t = {
    ...tema, avisos: [],
    titulo: txt(c.titulo, tema.titulo), intro: txt(c.intro, tema.intro), estrategias: txt(c.estrategias, tema.estrategias),
    tarjetas: tema.tarjetas.map((x, i) => { const n = (c.tarjetas || [])[i] || {}; return { frente: txt(n.frente, x.frente), resultado: txt(n.resultado, x.resultado), texto: txt(n.texto, x.texto) } }),
    info: tema.info.map((x, i) => { const n = (c.info || [])[i] || {}; return { titulo: txt(n.titulo, x.titulo), texto: txt(n.texto, x.texto) } }),
    subtemas: c.subtemas === undefined ? [...tema.subtemas] : c.subtemas.map(limpiar).filter(Boolean)
  }
  return completar(t)
}
