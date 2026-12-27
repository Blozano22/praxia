// «Presentación de tema» con la estructura nueva (2 pantallas, 3 tarjetas): plantilla-tema.html sale de los ejemplos de Tecnología y los
// demás niveles solo cambian los colores. El generador de la estructura anterior (generador.js) no se toca. Ver docs/ESPEC-PRESENTACION-TEMA.md.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import JSZip from 'jszip'
import { iconoPara } from './iconos.js'
import { nombreBase } from './generador.js'

export const NIVELES_TEMA = {
  tecnologico: { nombre: 'Tecnológico', navy: '#142749', teal: '#00665F', acento: '#CBFF01', acentoRgb: '203,255,1', fondo: '#142749 0%, #00665F 100%' },
  profesional: { nombre: 'Profesional', navy: '#151B3B', teal: '#1C45B4', acento: '#FFFFFF', acentoRgb: '255,255,255', fondo: '#151B3B 0%, #1C45B4 100%' },
  especializacion: {
    nombre: 'Especialización', navy: '#22335D', teal: '#08A6CB', acento: '#FFFFFF', acentoRgb: '255,255,255', fondo: '#151B3B 0%, #22335D 42%, #08A6CB 125%',
    css: '    .mp-presentation .mp-glass, .mp-presentation .mp-card-front { background-color: rgba(21,27,59,.34); }\n'
  },
  doctorado: { nombre: 'Doctorado', navy: '#151B3B', teal: '#22335D', acento: '#FFFFFF', acentoRgb: '255,255,255', fondo: '#151B3B 0%, #22335D 52%, #151B3B 100%' }
}
const ARRANQUES = ['Encontrarás', 'Luego', 'Finalmente']

const DIR = path.dirname(fileURLToPath(import.meta.url))
const cache = new Map()
const leer = (f) => { if (!cache.has(f)) cache.set(f, fs.readFileSync(path.join(DIR, f), 'utf8')); return cache.get(f) }
const escapar = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
const limpiar = (s) => String(s ?? '').replace(/^\uFEFF/, '').replace(/\s+/g, ' ').trim()

// Tema del documento (parsearTemas) + textos escritos en Praxia → tema de la estructura nueva. Lo que no tiene fuente queda vacío y en «faltan».
export function armarTema(origen, c = {}) {
  const txt = (v, antes) => limpiar(v === undefined ? antes : v)
  const nuevo = origen.nuevo // formato nuevo del documento (ver parser.js)
  const delDoc = nuevo ? nuevo.tarjetas.map((x) => x.frente) : origen.subtemas || []
  const subtemas = [0, 1, 2].map((i) => {
    const n = c.subtemas?.[i] || {}
    return { titulo: txt(n.titulo, limpiar(delDoc[i]).replace(/\.$/, '')), reverso: txt(n.reverso, nuevo?.tarjetas[i]?.reverso) }
  })
  const t = {
    clave: origen.clave, unidad: origen.unidad, tema: origen.tema,
    titulo: txt(c.titulo, origen.titulo), intro: txt(c.intro, origen.intro), subtemas,
    estrategia: txt(c.estrategia, nuevo?.estrategia), pasos: [0, 1, 2].map((i) => txt(c.pasos?.[i], nuevo?.pasos[i])), aplicacion: txt(c.aplicacion, nuevo?.aplicacion)
  }
  const faltan = []
  if (t.tema == null) faltan.push('Número de tema')
  if (!t.titulo) faltan.push('Título')
  if (!t.intro) faltan.push('Introducción')
  // con más de 3 subtemas en el documento, la persona debe elegir: escribir los 3 títulos
  if (delDoc.length > 3 && ![0, 1, 2].every((i) => limpiar(c.subtemas?.[i]?.titulo))) faltan.push(`Subtemas (el documento trae ${delDoc.length} y deben ser 3: escriba los tres títulos)`)
  subtemas.forEach((s, i) => {
    if (!s.titulo) faltan.push(`Subtema ${i + 1} (título)`)
    if (!s.reverso) faltan.push(`Subtema ${i + 1} (reverso)`)
  })
  if (!t.estrategia) faltan.push('Estrategia de aprendizaje')
  t.pasos.forEach((p, i) => { if (!p) faltan.push(`Paso ${i + 1} («${ARRANQUES[i]}…»)`) })
  return { ...t, eligeSubtemas: delDoc.length > 3, faltan, estado: faltan.length ? 'incompleto' : 'listo' }
}

export const avisosTema = (t) => t.pasos.flatMap((p, i) => (p && !p.startsWith(ARRANQUES[i]) ? [`El paso ${i + 1} debería empezar por «${ARRANQUES[i]}».`] : []))

function tarjetas(t, v) {
  const usados = new Set()
  return t.subtemas.map((s, i) => {
    let icono = iconoPara(s.titulo, `t${i + 1}`)
    for (let k = 0; usados.has(icono) && k < 32; k++) icono = iconoPara('', `${s.titulo}|${i}|${k}`)
    usados.add(icono)
    const titulo = v(s.titulo, `Subtema ${i + 1} (título)`)
    return `          <button class="mp-flip-card" type="button" data-mp-flip aria-pressed="false" aria-label="Ver más sobre ${titulo}">
            <span class="mp-flip-inner">
              <span class="mp-card-face mp-card-front"><span class="mp-card-icon-wrap"><svg class="mp-card-icon" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icono}</svg></span>
                <span class="mp-card-title">${titulo}</span>
                <span class="mp-card-hint">Toque para ver más</span>
                <span class="mp-card-action" aria-hidden="true">+</span>
              </span>
              <span class="mp-card-face mp-card-back"><span class="mp-card-copy">${v(s.reverso, `Subtema ${i + 1} (reverso)`)}</span>
                <span class="mp-card-action mp-rotate" aria-hidden="true">↻</span>
              </span>
            </span>
          </button>`
  }).join('\n\n')
}

// Devuelve el fragmento para Moodle; con vistaPrevia, un documento completo (para srcDoc) que marca lo que falta como [FALTA: …].
export function armarHtmlTema(t, nivelId, { vistaPrevia = false } = {}) {
  if (!Object.hasOwn(NIVELES_TEMA, nivelId)) throw new Error('Nivel no válido')
  if (t.estado !== 'listo' && !vistaPrevia) throw new Error(`Tema incompleto: faltan ${t.faltan.join(', ')}`)
  const n = NIVELES_TEMA[nivelId]
  const v = (x, nombre) => escapar(x || (vistaPrevia ? `[FALTA: ${nombre}]` : ''))
  const valores = {
    NIVEL_NOMBRE: n.nombre, NAVY: n.navy, TEAL: n.teal, ACENTO: n.acento, ACENTO_RGB: n.acentoRgb, FONDO: n.fondo,
    UNIDAD: escapar(t.unidad), TEMA_NUM: escapar(t.tema ?? '?'), TITULO: v(t.titulo, 'Título'), INTRO: v(t.intro, 'Introducción'),
    CSS_APLICACION: (t.aplicacion ? leer('plantilla-tema-aplicacion.css') : '') + (n.css || ''),
    TARJETAS: tarjetas(t, v),
    APLICACION: t.aplicacion ? `        <p class="mp-apply"><strong>Aplicación al servicio:</strong> ${escapar(t.aplicacion)}</p>\n` : '',
    ESTRATEGIA: v(t.estrategia, 'Estrategia de aprendizaje'),
    PASOS: t.pasos.map((p, i) => `          <li class="mp-glass"><span class="mp-topic-number">${i + 1}</span><span class="mp-topic-text">${v(p, `Paso ${i + 1} («${ARRANQUES[i]}…»)`)}</span></li>`).join('\n')
  }
  // una sola pasada: un texto escrito con «{{…}}» no se vuelve a reemplazar
  const html = leer('plantilla-tema.html').replace(/\{\{([A-Z0-9_]+)\}\}/g, (m, k) => { if (!(k in valores)) throw new Error(`Marca desconocida en la plantilla: ${m}`); return valores[k] })
  if (!vistaPrevia) return html
  return `<!doctype html>\n<html lang="es">\n<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Vista previa</title><style>body{margin:0;padding:8px}</style></head>\n<body>\n${html}\n</body>\n</html>`
}

export async function armarZipTemas(temas, nivelId) {
  const listos = temas.filter((t) => t.estado === 'listo')
  if (!listos.length) throw new Error('No hay temas completos para generar')
  const zip = new JSZip()
  for (const t of listos) zip.file(`Unidad-${t.unidad}/Tema-${t.tema}/HTML/${nombreBase(t)}-Presentacion.html`, armarHtmlTema(t, nivelId))
  return zip.generateAsync({ type: 'nodebuffer' })
}
