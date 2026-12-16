// «Matriz del aula»: lee el DOCUMENTO DE LA UNIDAD (el Google Doc por unidad que se aprueba en «Unidades»), no los guiones.
// Las URL están en proyectos.datos.syllabus.documentos[].url (+ .unidad, .nombre, .aprobado). El texto se baja de
// https://docs.google.com/document/d/<ID>/export?format=txt (documento compartido con enlace) y se interpreta SIN inventar nada.
//
// Estructura reconocida del texto (cada celda de la tabla llega como una línea; tabuladores y líneas en blanco no importan):
//   «Programa» / «Nivel de formación» / «Nombre de la asignatura»  → el valor es la línea siguiente
//   «Nombre de la Unidad:»                                          → nombre de la unidad
//   «Presentación de la unidad» + «Recurso Educativo Digital (RED): …»
//   «Tema N: <nombre>» + cabecera de columnas + por subtema «N. <nombre>», [metodología], y grupos de 4 líneas:
//        grupo de recurso · tipo de recurso · título del recurso · «No aplica» | «Nombre: descripción» (actividad de autoaprendizaje)
//   «EVALUACIONES» + filas: tipo (Formativa / Sumativa / Actividad de autoaprendizaje), objetivo, estrategia, «Mecanismo: X. Descripción: …»,
//        momento («Después de abordar los siguientes temas:» + «N. tema»… | «Al finalizar todos los temas»), porcentaje («5%»)
const HOST = 'docs.google.com'
const MAX_BYTES = 2_000_000
const TTL = 10 * 60 * 1000
const CACHE = new Map() // url de exportación → { t, texto }

// ---------- URL e ID (solo https://docs.google.com/document/d/<ID>) ----------
export function idDeDocumento(url) {
  let u
  try { u = new URL(String(url || '').trim()) } catch { return null }
  if (u.protocol !== 'https:' || u.hostname !== HOST || u.username || u.password || (u.port && u.port !== '443')) return null
  const m = /^\/document\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]{10,120})(?:\/|$)/.exec(u.pathname)
  return m ? m[1] : null
}

// Google exporta el texto desde doc-XX-XX-docstext.googleusercontent.com (307 desde docs.google.com): solo ese patrón y docs.google.com.
const hostPermitido = (u) => u.protocol === 'https:' && !u.username && !u.password && !u.port && (u.hostname === HOST || /^doc-[a-z0-9-]+-docstext\.googleusercontent\.com$/.test(u.hostname))

// Descarga el texto. Nunca lanza: { texto } o { error: 'url' | 'sin_acceso' | 'red' | 'grande' }.
// fresco: ignora la copia en caché (el usuario pidió volver a leer el documento); la descarga nueva la reemplaza.
export async function descargarDocumento(url, { fetchFn = fetch, cache = CACHE, ahora = Date.now, fresco = false } = {}) {
  const id = idDeDocumento(url)
  if (!id) return { error: 'url' }
  let destino = `https://${HOST}/document/d/${id}/export?format=txt`
  const clave = destino
  const hit = cache.get(clave)
  if (hit && !fresco && ahora() - hit.t < TTL) return { texto: hit.texto }
  try {
    for (let salto = 0; salto < 4; salto++) {
      const r = await fetchFn(destino, { redirect: 'manual', credentials: 'omit', signal: AbortSignal.timeout(15000), headers: { accept: 'text/plain' } })
      if (r.status >= 300 && r.status < 400) {
        let sig
        try { sig = new URL(r.headers.get('location') || '', destino) } catch { return { error: 'sin_acceso' } }
        if (!hostPermitido(sig)) return { error: 'sin_acceso' } // p. ej. la página de inicio de sesión: no se sigue
        destino = sig.href
        continue
      }
      if (r.status === 401 || r.status === 403 || r.status === 404) return { error: 'sin_acceso' }
      if (!r.ok) return { error: 'red' }
      if (!/text\/plain/i.test(r.headers.get('content-type') || '')) return { error: 'sin_acceso' }
      const texto = await r.text()
      if (texto.length > MAX_BYTES) return { error: 'grande' }
      cache.set(clave, { t: ahora(), texto })
      return { texto }
    }
    return { error: 'red' }
  } catch { return { error: 'red' } }
}

// ---------- interpretación del texto ----------
const sinMarcas = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
const norm = (s) => sinMarcas(s).replace(/[^a-z0-9%]+/g, ' ').trim()
const limpiar = (s) => String(s ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F﻿​]/g, '').replace(/\s+/g, ' ').trim()

const CABECERA = new Set(['subtemas', 'metodologia activa de aprendizaje', 'tecnica pedagogica', 'recurso educativo digital red', 'titulo del recurso', 'actividad de autoaprendizaje'])
const esNoAplica = (s) => /^(no aplica|n\/a|ninguna?|-+|—)\.?$/.test(norm(s)) || norm(s) === 'no aplica'

function dividirActividad(t) {
  const i = t.indexOf(':')
  return i > 0 ? { nombre: limpiar(t.slice(0, i)), texto: limpiar(t.slice(i + 1)) } : { nombre: t, texto: '' }
}

function valorSiguiente(ls, i) { return i + 1 < ls.length ? ls[i + 1] : '' }

// Fila de la tabla de evaluaciones → { tipoEvaluacion, mecanismo, descripcion, temas:[n…]|'todos'|[], porcentaje:number|null }
function filaEvaluacion(tipo, ls) {
  const mec = ls.find((l) => /^mecanismo\s*:/i.test(l)) || ''
  const m = /^mecanismo\s*:\s*(.+?)(?:\.\s*descripci[oó]n\s*:\s*(.*))?$/i.exec(mec)
  const momentoI = ls.findIndex((l) => /^(despues de abordar|al finalizar)/.test(norm(l)))
  let temas = []
  if (momentoI >= 0) {
    if (/^al finalizar/i.test(norm(ls[momentoI]))) temas = 'todos'
    else temas = ls.slice(momentoI + 1).map((l) => /^(\d{1,3})\s*[.)]\s+/.exec(l)).filter(Boolean).map((x) => Number(x[1]))
  }
  const pct = [...ls].reverse().map((l) => /^(\d{1,3}(?:[.,]\d+)?)\s*%$/.exec(l.replace(/\s+/g, ''))).find(Boolean)
  return {
    tipoEvaluacion: tipo, mecanismo: m ? limpiar(m[1]).replace(/\.$/, '') : '', descripcion: m && m[2] ? limpiar(m[2]) : '', temas,
    porcentaje: pct ? Number(pct[1].replace(',', '.')) : null
  }
}

export function parsearDocumento(textoCrudo) {
  const ls = String(textoCrudo ?? '').split(/\r?\n/).map(limpiar).filter(Boolean)
  const info = { programa: '', nivel: '', asignatura: '' }
  const unidad = { nombre: '', presentacion: '', bienvenida: '' }
  const temas = []; const evals = []
  const avisos = []
  let i = 0
  // Antes del primer «Tema N:» y de «EVALUACIONES»: datos generales, nombre de la unidad, bienvenida y presentación
  const reTema = /^tema\s*(\d{1,3})\s*[:\-–—.]\s*(.+)$/i
  const reEval = /^evaluaciones?$/i
  for (; i < ls.length; i++) {
    const l = ls[i]; const n = norm(l)
    if (reTema.test(l) || reEval.test(l)) break
    if (n === 'programa' && !info.programa) info.programa = valorSiguiente(ls, i)
    else if (/^nivel de formacion$/.test(n) && !info.nivel) info.nivel = valorSiguiente(ls, i)
    else if (/^nombre de la asignatura$/.test(n) && !info.asignatura) info.asignatura = valorSiguiente(ls, i)
    else if (/^nombre de la unidad\s*:?$/.test(n) && !unidad.nombre) unidad.nombre = valorSiguiente(ls, i)
    else if (/^nombre de la unidad\s*:\s*\S/i.test(sinMarcas(l)) && !unidad.nombre) unidad.nombre = limpiar(l.slice(l.indexOf(':') + 1))
    else if (/^video de bienvenida/.test(n)) unidad.bienvenida = (ls[i + 1] || '').replace(/^recurso educativo digital\s*\(red\)\s*:\s*/i, '')
    else if (n === 'presentacion de la unidad') unidad.presentacion = (ls[i + 1] || '').replace(/^recurso educativo digital\s*\(red\)\s*:\s*/i, '')
  }
  // Temas con sus subtemas
  while (i < ls.length && !reEval.test(ls[i])) {
    const mt = reTema.exec(ls[i])
    if (!mt) { i++; continue }
    const tema = { n: Number(mt[1]), nombre: limpiar(mt[2]), subtemas: [] }
    temas.push(tema); i++
    const bloque = []
    while (i < ls.length && !reEval.test(ls[i]) && !reTema.test(ls[i])) bloque.push(ls[i++])
    // se quita la cabecera de columnas
    let k = 0
    while (k < bloque.length && CABECERA.has(norm(bloque[k]))) k++
    const cuerpo = bloque.slice(k)
    const inicios = cuerpo.map((l, j) => [l, j]).filter(([l]) => /^\d{1,3}\s*[.)]\s+\S/.test(l)).map(([, j]) => j)
    inicios.forEach((ini, q) => {
      const fin = q + 1 < inicios.length ? inicios[q + 1] : cuerpo.length
      const cab = /^(\d{1,3})\s*[.)]\s+(.+)$/.exec(cuerpo[ini])
      const resto = cuerpo.slice(ini + 1, fin)
      const sub = { n: Number(cab[1]), nombre: limpiar(cab[2]), metodologia: '', recursos: [] }
      if (resto.length % 4 === 1) sub.metodologia = resto.shift() // metodología activa (ABP…): una línea antes de los pares
      else if (resto.length % 4 !== 0) avisos.push(`Tema ${tema.n}, subtema ${sub.n}: ${resto.length} líneas, no se reconoce el patrón de 4 columnas`)
      for (let j = 0; j + 3 < resto.length; j += 4) {
        const [grupo, tipo, titulo, act] = resto.slice(j, j + 4)
        sub.recursos.push({ grupo, tipo, titulo, actividad: esNoAplica(act) ? null : dividirActividad(act) })
      }
      sub.actividad = (sub.recursos.find((r) => r.actividad) || {}).actividad || null
      tema.subtemas.push(sub)
    })
    if (!inicios.length && cuerpo.length) avisos.push(`Tema ${tema.n}: no se reconocieron subtemas numerados`)
  }
  // Tabla de evaluaciones: cada fila arranca con su tipo en una línea sola
  if (i < ls.length && reEval.test(ls[i])) {
    const resto = ls.slice(i + 1)
    const reTipo = /^(formativa|sumativa|actividad de autoaprendizaje)$/
    const idx = resto.map((l, j) => [l, j]).filter(([l]) => reTipo.test(norm(l))).map(([, j]) => j)
    idx.forEach((ini, q) => {
      const fin = q + 1 < idx.length ? idx[q + 1] : resto.length
      const tipo = { formativa: 'Formativa', sumativa: 'Sumativa', 'actividad de autoaprendizaje': 'Actividad de autoaprendizaje' }[norm(resto[ini])]
      evals.push(filaEvaluacion(tipo, resto.slice(ini + 1, fin)))
    })
  }
  return { info, unidad, temas, calificables: evals, avisos }
}

// ---------- todos los documentos de un proyecto ----------
const MENSAJES = {
  url: (n) => `Documento de la unidad ${n}: el enlace no es de un Google Doc (docs.google.com/document/d/…)`,
  sin_url: (n) => `Documento de la unidad ${n} sin enlace`,
  sin_acceso: (n) => `Documento de la unidad ${n} sin acceso (compártelo con enlace)`,
  red: (n) => `Documento de la unidad ${n} no se pudo leer ahora (reintenta)`,
  grande: (n) => `Documento de la unidad ${n} demasiado grande para leerlo`,
  vacio: (n) => `Documento de la unidad ${n}: no se reconoció su estructura (temas)`
}
export const mensajeDocumento = (error, n) => (MENSAJES[error] || MENSAJES.red)(n)

// → [{ unidad, nombre, url, aprobado, doc | null, error | '' }] en el orden de la unidad. Nunca lanza.
export async function cargarDocumentos(datos, deps = {}) {
  const docs = (((datos || {}).syllabus || {}).documentos || []).filter((d) => d && Number.isFinite(Number(d.unidad)))
  return Promise.all(docs.map(async (d) => {
    const base = { unidad: Number(d.unidad), nombre: String(d.nombre ?? ''), url: String(d.url ?? d.enlace ?? ''), aprobado: !!d.aprobado, doc: null, error: '' }
    if (!base.url) return { ...base, error: 'sin_url' }
    const r = await descargarDocumento(base.url, deps)
    if (r.error) return { ...base, error: r.error }
    const doc = parsearDocumento(r.texto)
    return doc.temas.length ? { ...base, doc } : { ...base, error: 'vacio' }
  })).then((xs) => xs.sort((a, b) => a.unidad - b.unidad))
}
