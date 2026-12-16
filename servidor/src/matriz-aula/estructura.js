// «Matriz del aula»: arma, SIN inventar nada, la estructura del curso a partir de los DOCUMENTOS DE LA UNIDAD (documento-unidad.js), no de los guiones.
// Unidades → temas → subtemas → recursos (título, tipo literal del documento) y la actividad de autoaprendizaje de cada subtema («Nombre: descripción»).
// El catálogo (catalogo-recursos.json) dice qué es cada cosa: tipo de recurso (Video / Audio / HTML), actividad o entregable.
// Calificables: SOLO lo que la tabla final de evaluaciones del documento trae con porcentaje.
import { palabras, recursoDeCatalogo, actividadDeCatalogo, actividadEnTexto, configuracionDeCatalogo, VIDEO_AUDIO, TIPOS_VIDEO_AUDIO } from './catalogo.js'
import { mensajeDocumento } from './documento-unidad.js'
export { TIPOS_VIDEO_AUDIO }

const texto = (v) => (typeof v === 'string' || typeof v === 'number' ? String(v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '').trim() : '')
const objeto = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {})
const lista = (v) => (Array.isArray(v) ? v : [])
// Solo se quita la numeración inicial («1. Concepto» → «Concepto»); el resto del texto queda literal.
export const sinNumero = (v) => texto(v).replace(/^\d+\s*[.)]\s+/, '')

// Nombre de la lista que corresponde al texto, o '' si no hay (con `prefijo` basta que el texto empiece por el nombre).
export function emparejarTipo(formato, catalogo, { prefijo = false } = {}) {
  const f = palabras(formato)
  if (!f.length) return ''
  const cat = lista(catalogo).map((n) => [n, palabras(n)])
  const igual = cat.find(([, p]) => p.length === f.length && p.every((w, i) => w === f[i]))
  if (igual) return igual[0]
  if (!prefijo) return ''
  const mejor = cat.filter(([, p]) => p.length && p.length < f.length && p.every((w, i) => w === f[i])).sort((a, b) => b[1].length - a[1].length)[0]
  return mejor ? mejor[0] : ''
}

// Cuadro «videos y audio»: solo Microlearning (G-06), Video académico (G-05) y Podcast (G-07) del catálogo. Devuelve el nombre del cuadro o ''.
export const tipoVideoAudio = (tipo) => VIDEO_AUDIO[(recursoDeCatalogo(tipo) || {}).id] || ''

const cortar = (s) => (s.length > 140 ? s.slice(0, 139) + '…' : s)
const pct = (n) => (n == null ? '' : String(n).replace('.', ',') + ' %')
const junto = (s) => palabras(s).join('')

// Actividad de autoaprendizaje «Nombre: descripción» → su ficha. El tipo (Actividad/Entregable) sale del catálogo por el nombre; sin coincidencia, categoría vacía.
function leerActividad(a, fuera) {
  const e = actividadDeCatalogo(a.nombre) || actividadEnTexto(a.nombre)
  if (!e) fuera.push('actividad')
  return { tipo: a.nombre, categoria: e ? e.tipo : '', catalogo: e ? e.id : '', calificable: false, porcentaje: '', archivo: '' }
}

function leerRecurso(r, fuera) {
  const cat = recursoDeCatalogo(r.tipo)
  if (!cat) fuera.push('recurso')
  return {
    id: '', titulo: texto(r.titulo), formato: texto(r.tipo), tipo: texto(r.tipo),
    formatoMatriz: cat ? configuracionDeCatalogo(cat) : '', videoAudio: VIDEO_AUDIO[(cat || {}).id] || '',
    archivo: '', esUrl: false, actividad: r.actividad ? leerActividad(r.actividad, fuera) : null
  }
}

// Une las filas de evaluación del documento con la estructura: las actividades con % se marcan calificables; Formativa/Sumativa alimentan los bloques de evaluación.
function aplicarEvaluaciones(doc, temas, fuera, avisos, n) {
  const evaluaciones = []; const conteo = { Formativa: 0, Sumativa: 0 }
  const numeros = temas.map((t) => t.numero)
  const ultimo = (e) => { const ts = e.temas === 'todos' || !lista(e.temas).length ? [] : e.temas.filter((x) => numeros.includes(x)); return ts.length ? Math.max(...ts) : null } // null = al final de la unidad
  for (const e of doc.calificables) {
    const despues = ultimo(e)
    if (e.tipoEvaluacion === 'Actividad de autoaprendizaje') {
      if (e.porcentaje == null) continue // sin porcentaje no es calificable
      const citados = e.temas === 'todos' ? temas : temas.filter((t) => lista(e.temas).includes(t.numero))
      const buscar = (ts) => ts.flatMap((t) => t.subtemas.flatMap((s) => s.recursos.map((r) => r.actividad).filter(Boolean)))
      const coincide = (a) => junto(a.tipo) === junto(e.mecanismo)
      const hallada = buscar(citados).find(coincide) || buscar(temas).find(coincide)
      if (hallada) { hallada.calificable = true; hallada.porcentaje = pct(e.porcentaje); continue }
      const destino = temas.find((t) => t.numero === despues && t.subtemas.length) || [...temas].reverse().find((t) => t.subtemas.length)
      if (!destino) { avisos.push(`Unidad ${n}: la actividad calificable «${e.mecanismo}» no tiene subtema donde ubicarla`); continue }
      const a = leerActividad({ nombre: e.mecanismo }, fuera)
      Object.assign(a, { calificable: true, porcentaje: pct(e.porcentaje) })
      destino.subtemas[destino.subtemas.length - 1].extras.push(a)
    } else if (e.tipoEvaluacion === 'Formativa' || e.tipoEvaluacion === 'Sumativa') {
      conteo[e.tipoEvaluacion]++
      evaluaciones.push({ tipo: e.tipoEvaluacion, n: conteo[e.tipoEvaluacion], despues, porcentaje: pct(e.porcentaje), mecanismo: e.mecanismo })
    }
  }
  return evaluaciones
}

export function extraerEstructura(datosCrudos, { correo = '', documentos = [] } = {}) {
  const d = objeto(datosCrudos)
  const fuera = []; const avisos = []; const pendientesDoc = []
  const docs = lista(documentos).map(objeto)
  let nivel = ''; let programa = ''; let asignatura = ''; let sinSubtemas = 0

  const unidades = docs.map((x) => {
    const numero = Number(x.unidad)
    if (!x.doc) { pendientesDoc.push(mensajeDocumento(x.error || 'red', numero)); return { numero, nombre: texto(x.nombre), presentacion: null, temas: [], evaluaciones: [] } }
    const doc = x.doc
    nivel = nivel || texto(doc.info.nivel); programa = programa || texto(doc.info.programa); asignatura = asignatura || texto(doc.info.asignatura)
    for (const a of lista(doc.avisos)) avisos.push(`Unidad ${numero}: ${a}`)
    const temas = doc.temas.map((t) => ({
      numero: t.n, nombre: sinNumero(t.nombre),
      subtemas: t.subtemas.map((s) => ({ numero: s.n, nombre: sinNumero(s.nombre), recursos: s.recursos.map((r) => leerRecurso(r, fuera)), extras: [] }))
    }))
    sinSubtemas += temas.filter((t) => !t.subtemas.length).length
    const evaluaciones = aplicarEvaluaciones(doc, temas, fuera, avisos, numero)
    const pres = texto(doc.unidad.presentacion)
    return {
      numero, nombre: texto(doc.unidad.nombre) || texto(x.nombre),
      presentacion: pres ? { id: '', titulo: '', tipo: /diapositiva/i.test(pres) ? 'Diapositivas de presentación' : '', archivo: '', esUrl: false } : null,
      temas, evaluaciones
    }
  })

  nivel = nivel || texto(d.nivel)
  const prog = texto(d.programa)
  programa = programa || (/^sin programa$/i.test(prog) ? '' : prog)
  asignatura = asignatura || texto(d.curso)

  const todos = unidades.flatMap((u) => u.temas.flatMap((t) => t.subtemas.flatMap((s) => s.recursos)))
  const actividades = [...todos.map((r) => r.actividad).filter(Boolean), ...unidades.flatMap((u) => u.temas.flatMap((t) => t.subtemas.flatMap((s) => s.extras)))]
  const sinTipo = actividades.filter((a) => !a.categoria).length
  const videoAudio = TIPOS_VIDEO_AUDIO.map((t) => [t, todos.filter((r) => r.videoAudio === t).length])

  const pendientes = [...pendientesDoc.slice(0, 3), ...(pendientesDoc.length > 3 ? [`Documentos de otras ${pendientesDoc.length - 3} unidades sin leer`] : []), ...avisos.slice(0, 2)]
  if (!asignatura) pendientes.push('Asignatura')
  if (!programa) pendientes.push('Programa')
  if (!nivel) pendientes.push('Nivel de formación')
  if (!unidades.length) pendientes.push('Unidades (el curso no tiene documentos de unidad)')
  if (sinSubtemas) pendientes.push(`Temas sin subtemas en el documento: ${sinSubtemas}`)
  if (sinTipo) pendientes.push(`Actividades sin tipo: ${sinTipo} de ${actividades.length}`)
  if (fuera.length) pendientes.push('Fuera del catálogo: ' + fuera.length)
  pendientes.push(
    'Banner y Banner Asignatura (C3, D3)',
    'Presentación del curso: nombres de archivo, estado y responsable',
    'Evaluaciones: bancos y formatos de preguntas (los bloques salen de la tabla de evaluaciones del documento)',
    'Responsables, observaciones y estados'
  )
  return {
    nivel, programa, asignatura, correo: texto(correo), unidades, videoAudio, catalogo: { fuera: fuera.length },
    pendientes: ['Celdas en amarillo: por completar', ...pendientes].map(cortar).slice(0, 12),
    conteo: {
      unidades: unidades.length,
      temas: unidades.reduce((n, u) => n + u.temas.length, 0),
      subtemas: unidades.reduce((n, u) => n + u.temas.reduce((m, t) => m + t.subtemas.length, 0), 0),
      recursos: todos.length,
      actividades: actividades.length,
      calificables: actividades.filter((a) => a.calificable).length
    }
  }
}
