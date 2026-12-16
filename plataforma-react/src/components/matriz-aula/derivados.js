// Derivados del tablero de «Matriz del aula»: todo sale de /estructura y /resumen, sin inventar cifras.
import { IcoAlerta, IcoLista, IcoPresentacion, IcoEvaluacion, IcoEnlaceG, IcoActividad, IcoBanner, IcoTema } from './iconos.jsx'
import { lista, norm, txt } from './util.js'

export const esUrl = (a) => /^https?:\/\//i.test(txt(a).trim())
export const pct = (llenas, total) => (total > 0 ? Math.round((llenas / total) * 100) : null)
const esTema = (it) => it && it.clase !== 'evaluacion'
const p = (x) => !!x.pendiente
const bloque = (cs) => { const pend = cs.filter(Boolean).length; return { total: cs.length, pend, llenas: cs.length - pend, pct: pct(cs.length - pend, cs.length) } }

// Videos y audio: únicos tipos de recurso de la tarjeta del tablero (se comparan sin mayúsculas, tildes ni plural).
const raizTipo = (s) => norm(s).split(/[^a-z0-9]+/).filter(Boolean).map((w) => w.replace(/s$/, '')).join(' ')
export const TIPOS_VIDEO_AUDIO = ['Microlearning', 'Video académico', 'Podcast']
export const esVideoAudio = (tipo) => TIPOS_VIDEO_AUDIO.some((t) => raizTipo(t) === raizTipo(tipo))

export function tableroDe(est) {
  if (!est) return null
  const us = lista(est.unidades)
  const items = us.flatMap((u) => lista(u.items))
  const temas = items.filter(esTema)
  const subs = temas.flatMap((t) => lista(t.subtemas))
  const filasT = subs.flatMap((s) => lista(s.filas))
  const filasE = items.filter((i) => !esTema(i)).flatMap((e) => lista(e.filas))
  const filas = [...filasT, ...filasE]
  const clase = (c) => filasT.filter((f) => f.clase === c)
  const curso = lista(est.presentacionCurso)
  const fmt = (f) => norm(f.formato)
  const marcado = clase('recurso').some((f) => 'videoAudio' in f)
  return {
    avance: {
      unidades: bloque([...us.flatMap((u) => [u.banner, u.presentacion].filter(Boolean)), ...curso].map(p)),
      temas: bloque(temas.map((t) => t.intro).filter(Boolean).map(p)),
      subtemas: bloque(subs.map((s) => lista(s.filas).some(p))),
      recursos: bloque(clase('recurso').map(p)),
      actividades: bloque(clase('actividad').map(p)),
      entregables: bloque(clase('entregable').map(p)),
      evaluaciones: bloque(filasE.map(p))
    },
    // El servidor marca cada recurso con `videoAudio` (según el catálogo G-05/G-06/G-07, igual que el Excel); sin ese campo se compara por nombre.
    videoAudio: TIPOS_VIDEO_AUDIO.map((t) => [t, clase('recurso').filter((f) => (marcado ? f.videoAudio === t : raizTipo(f.tipo) === raizTipo(t))).length]),
    tiposVideoAudio: [...new Set(clase('recurso').filter((f) => (marcado ? f.videoAudio : esVideoAudio(f.tipo))).map((f) => txt(f.tipo)))],
    h5p: filas.filter((f) => fmt(f) === 'h5p').length,
    html: filas.filter((f) => fmt(f) === 'html').length,
    conUrl: filas.filter((f) => esUrl(f.archivo)).length,
    pendientes: {
      presentacion: curso.filter(p).length,
      evaluaciones: filasE.filter(p).length,
      actividades: clase('actividad').filter(p).length
    }
  }
}

const CATS = [[/presentaci/, 'azul', IcoPresentacion], [/evaluaci/, 'ambar', IcoEvaluacion], [/enlace|url/, 'rosa', IcoEnlaceG], [/actividad/, 'naranja', IcoActividad], [/banner|imagen/, 'agua', IcoBanner], [/introduc/, 'verde', IcoTema]]

// Feed de pendientes: texto del resumen y, si el resumen falló, un respaldo por unidad desde la estructura.
export function feedDe(res, porUnidad) {
  const pend = lista(res?.pendientes).map(String)
  if (pend.length) {
    return pend.map((t) => {
      const c = CATS.find(([r]) => r.test(norm(t))) || [0, 'nav', IcoLista]
      const u = /^\s*(Unidad\s*\d+)/i.exec(t)
      return { texto: t, tono: c[1], Ico: c[2], chip: u ? u[1] : 'General' }
    })
  }
  if (res) return []
  return lista(porUnidad).filter((u) => u.pend > 0).map((u) => ({ texto: u.pend + (u.pend === 1 ? ' celda' : ' celdas') + ' por completar en «' + txt(u.nombre) + '»', tono: 'ambar', Ico: IcoAlerta, chip: 'Unidad ' + u.numero }))
}
