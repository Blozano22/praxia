// «Matriz del aula»: lee, SIN inventar nada, la estructura que Praxia guardó del curso (proyectos.datos).
// Fuentes (en este orden de prioridad para el nombre de un tema):
//   datos.temas[unidad][tema].nombre            (lo que la persona editó)
//   datos.syllabus.documentos[].temas[{n,nombre}] (lo que devolvió n8n)
//   datos.guionesUnidad[unidad].archivos[{tema,nombre_tema}] (guiones)
// Subtemas: una lista `subtemas` explícita en el tema, o los renglones «Subtema» de los recursos del guion (agrupados por su texto). Nunca se deducen.
// Recursos y actividades: solo los del guion (guion.recursos), en su orden. El nombre de archivo lo da la función canónica de descargas (pipeline/entregables.js).
import { esEntregable, nombreArchivo as nombreDescarga } from '../pipeline/entregables.js'

const texto = (v) => (typeof v === 'string' || typeof v === 'number' ? String(v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '').trim() : '')
const objeto = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {})
const lista = (v) => (Array.isArray(v) ? v : [])
const entero = (v) => { const n = Number.parseInt(v, 10); return Number.isFinite(n) && n > 0 && n < 1000 ? n : null }
// Solo se quita la numeración inicial («1. Concepto» → «Concepto»); el resto del texto queda literal.
export const sinNumero = (v) => texto(v).replace(/^\d+\s*[.)]\s+/, '')
const nombreSub = (s) => sinNumero(typeof s === 'string' ? s : objeto(s).nombre)

// Singular/plural y tildes no cuentan al emparejar «Boletín técnico especializado» con «Boletines técnicos especializados».
const raiz = (w) => { if (w.length <= 3) return w; if (/[nrldz]es$/.test(w)) return w.slice(0, -2); return /[^s]s$/.test(w) ? w.slice(0, -1) : w }
const palabras = (s) => texto(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).map(raiz)
// Nombre de la plantilla que corresponde al formato del guion, o '' si no hay (con `prefijo` basta que el formato empiece por el nombre: «Diapositivas de presentación de la unidad»).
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

const cortar = (s) => (s.length > 140 ? s.slice(0, 139) + '…' : s)
const resumen = (xs, max = 4) => (xs.length <= max ? xs.join(', ') : xs.slice(0, max).join(', ') + ' y ' + (xs.length - max) + ' más')

// URL de visualización: el primer http(s) del texto del renglón «Enlace de visualización» (hasta espacio o salto de línea), sin puntuación final. Literal: no se transforma. '' si no hay.
export function urlEnlace(contenido) {
  const c = lista(contenido).map(objeto).find((x) => texto(x.rotulo).toLowerCase() === 'enlace de visualización')
  const u = (/https?:\/\/[^\s]+/i.exec(texto(objeto(c).texto)) || [''])[0].replace(/[.,;:!?)\]}'"»]+$/, '')
  try { return /^https?:$/.test(new URL(u).protocol) ? u : '' } catch { return '' }
}

function leerRecurso(r, catalogo, desconocidos, sinEnlace) {
  const formato = texto(r.formato)
  const tipo = emparejarTipo(formato, catalogo) || formato
  if (formato && !emparejarTipo(formato, catalogo)) desconocidos.add(formato)
  const a = texto(r.actividad)
  const archivo = nombreDescarga({ codigo: texto(r.id), titulo: texto(r.titulo) })
  const url = urlEnlace(r.contenido)
  if (!url) sinEnlace.push(texto(r.id))
  let actividad = null
  if (a) {
    const m = /^\s*Tipo de actividad\s*:\s*(.+)$/im.exec(a)
    const plantilla = texto(r.actividad_plantilla)
    const categoria = plantilla ? (esEntregable(plantilla) ? 'Entregable' : 'Actividad') : ''
    actividad = {
      tipo: m ? texto(m[1]) : '', categoria,
      archivo: !categoria ? '' : url || (categoria === 'Entregable' ? nombreDescarga({ codigo: texto(r.id) }, true) + '.html' : archivo + '.h5p')
    }
  }
  return { id: texto(r.id), titulo: texto(r.titulo), formato, tipo, archivo: url || archivo + '.h5p', esUrl: !!url, actividad }
}

export function extraerEstructura(datosCrudos, { correo = '', tiposPlantilla = [] } = {}) {
  const d = objeto(datosCrudos)
  const docs = lista(objeto(d.syllabus).documentos).map(objeto)
  const temasGuardados = objeto(d.temas)
  const guiones = objeto(d.guionesUnidad)
  const desconocidos = new Set()
  const sinEnlace = []
  const sinUnidad = []; const sinTema = []; const sinSubtemas = []
  let sinSubtemaRecursos = 0; let sinCategoria = 0

  const numeros = new Set()
  for (const x of docs) { const n = entero(x.unidad); if (n) numeros.add(n) }
  for (const k of [...Object.keys(temasGuardados), ...Object.keys(guiones)]) { const n = entero(k); if (n) numeros.add(n) }

  const unidades = [...numeros].sort((a, b) => a - b).map((numero) => {
    const doc = docs.find((x) => entero(x.unidad) === numero) || {}
    const archivos = lista(objeto(guiones[numero]).archivos).map(objeto)
    const porTema = new Map() // número de tema → { nombre, subtemas: [{nombre, recursos}] }
    const tema = (n) => { if (!porTema.has(n)) porTema.set(n, { nombre: '', subtemas: [] }); return porTema.get(n) }
    const poner = (n, nombre, subs) => { if (!n) return; const t = tema(n); if (!t.nombre) t.nombre = sinNumero(nombre); if (!t.subtemas.length) t.subtemas = subs.filter(Boolean).map((s) => ({ nombre: s, recursos: [] })) }
    const explicitos = (t) => lista(objeto(t).subtemas).map(nombreSub)
    for (const [k, v] of Object.entries(objeto(temasGuardados[numero]))) poner(entero(k), objeto(v).nombre, explicitos(v))
    for (const t of lista(doc.temas).map(objeto)) poner(entero(t.n ?? t.numero), t.nombre, explicitos(t))
    for (const a of archivos) poner(entero(a.tema), a.nombre_tema, explicitos(a))
    // Recursos del guion de cada tema, agrupados por su renglón «Subtema» (en el orden del guion)
    let presentacion = null
    for (const a of archivos) {
      const g = objeto(a.guion).recursos ? objeto(a.guion) : objeto(a.estructurado)
      const n = entero(a.tema)
      if (!presentacion && g.presentacion && texto(objeto(g.presentacion).id)) {
        const p = objeto(g.presentacion); const f = texto(p.formato)
        const tipo = emparejarTipo(f, tiposPlantilla, { prefijo: true })
        if (f && !tipo) desconocidos.add(f)
        const url = urlEnlace(p.contenido)
        if (!url) sinEnlace.push(texto(p.id))
        presentacion = { id: texto(p.id), titulo: texto(p.titulo), tipo: tipo || f, archivo: url || nombreDescarga({ codigo: texto(p.id), titulo: texto(p.titulo) }) + '.html', esUrl: !!url }
      }
      if (!n) continue
      const t = tema(n)
      for (const r of lista(g.recursos).map(objeto)) {
        const sub = nombreSub(lista(r.contenido).map(objeto).find((c) => texto(c.rotulo).toLowerCase() === 'subtema')?.texto)
        let s = t.subtemas.find((x) => x.nombre === sub)
        if (!s) { s = { nombre: sub, recursos: [] }; t.subtemas.push(s) }
        if (!sub) sinSubtemaRecursos++
        const rec = leerRecurso(r, tiposPlantilla, desconocidos, sinEnlace)
        if (rec.actividad && !rec.actividad.categoria) sinCategoria++
        s.recursos.push(rec)
      }
    }
    const temas = [...porTema.entries()].sort((a, b) => a[0] - b[0]).map(([n, t]) => ({ numero: n, nombre: t.nombre, subtemas: t.subtemas }))
    const nombre = texto(doc.nombre)
    if (!nombre) sinUnidad.push('U' + numero)
    if (!temas.length) sinTema.push('U' + numero + ' (sin temas)')
    for (const t of temas) {
      if (!t.nombre) sinTema.push(`U${numero}-T${t.numero}`)
      if (!t.subtemas.length) sinSubtemas.push(`U${numero}-T${t.numero}`)
    }
    return { numero, nombre, presentacion, temas }
  })

  // Nivel, programa y asignatura salen de la información del guion; «Sin programa» no es un valor real.
  let nivel = ''; let programa = ''; let asignatura = ''
  for (const g of Object.values(guiones)) for (const a of lista(objeto(g).archivos)) {
    const i = objeto(objeto(a).info)
    nivel = nivel || texto(i.nivel) || texto(i.nivel_de_formacion)
    programa = programa || texto(i.programa)
    asignatura = asignatura || texto(i.asignatura)
  }
  nivel = nivel || texto(d.nivel)
  const prog = texto(d.programa)
  programa = programa || (/^sin programa$/i.test(prog) ? '' : prog)
  asignatura = asignatura || texto(d.curso)

  const pendientes = []
  if (!asignatura) pendientes.push('Asignatura')
  if (!programa) pendientes.push('Programa')
  if (!nivel) pendientes.push('Nivel de formación')
  if (!unidades.length) pendientes.push('Unidades (el curso no tiene estructura guardada)')
  if (sinUnidad.length) pendientes.push('Nombre de la unidad: ' + resumen(sinUnidad))
  if (sinTema.length) pendientes.push('Nombre o lista de temas: ' + resumen(sinTema))
  if (sinSubtemas.length) pendientes.push('Subtemas ausentes en los datos: ' + resumen(sinSubtemas))
  if (sinSubtemaRecursos) pendientes.push(`${sinSubtemaRecursos} recursos del guion sin renglón «Subtema»: bloque sin nombre`)
  if (sinCategoria) pendientes.push(`Actividad o entregable sin definir (falta la plantilla de la actividad): ${sinCategoria}`)
  if (sinEnlace.length) pendientes.push('Enlace de visualización ausente (se puso el nombre de archivo): ' + resumen(sinEnlace))
  if (desconocidos.size) pendientes.push('Tipo de recurso sin equivalente en la plantilla (se escribió el del guion): ' + resumen([...desconocidos], 3))
  pendientes.push(
    'Banner y Banner Asignatura (C3, D3)',
    'Presentación del curso: nombres de archivo, estado y responsable',
    'Evaluaciones: rúbricas, bancos y formatos de preguntas (nombres según la plantilla: 2 formativas y 1 sumativa por unidad)',
    'Enlaces de banners, pantallas intro y evaluaciones; responsables, observaciones y estados'
  )

  const todos = unidades.flatMap((u) => u.temas.flatMap((t) => t.subtemas.flatMap((s) => s.recursos)))
  return {
    nivel, programa, asignatura, correo: texto(correo), unidades, pendientes: ['Celdas en amarillo: por completar', ...pendientes].map(cortar).slice(0, 12),
    conteo: {
      unidades: unidades.length,
      temas: unidades.reduce((n, u) => n + u.temas.length, 0),
      subtemas: unidades.reduce((n, u) => n + u.temas.reduce((m, t) => m + t.subtemas.length, 0), 0),
      recursos: todos.length,
      actividades: todos.filter((r) => r.actividad).length
    }
  }
}
