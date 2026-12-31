// HTML de la guía de la asignatura: fragmento para Moodle (plantilla.html: estilos bajo #diepo-guide, íconos, menú, pantalla completa,
// secciones en acordeón y script) con las marcas {{…}} llenadas con los datos que leyó Haiku. Todo dato pasa por esc().
import { nivelDe } from '../sustento/html.js'
import { cssPaleta } from './paletas.js'
import fs from 'node:fs'

const PLANTILLA = fs.readFileSync(new URL('./plantilla.html', import.meta.url), 'utf8')
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const dos = (n) => String(n).padStart(2, '0')
const ico = (id) => `<svg viewBox="0 0 24 24" aria-hidden="true"><use href="#i-${id}"></use></svg>`
const ICO_UNIDAD = ['layers', 'target', 'route', 'people', 'grid', 'book', 'chart', 'check']
const ICO_TEMA = ['book', 'route', 'layers', 'grid', 'target', 'people', 'check', 'chart']
const parrafos = (t) => String(t || '').split(/\n+/).filter((x) => x.trim()).map((x) => `<p>${esc(x.trim())}</p>`).join('') || '<p>—</p>'
const lista = (xs) => (xs.length ? `<ol class="learning-results">${xs.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>` : '<p>—</p>')
const pct = (x) => (x == null ? '—' : `${String(x).replace('.', ',')}%`)

const pestana = (u, k) => `<button role="tab" id="tab${k + 1}" aria-controls="unit${k + 1}" aria-selected="${k === 0}" tabindex="${k === 0 ? 0 : -1}"><span class="unit-number"><b>${esc(dos(u.n))}</b><small>UNIDAD</small></span><div class="unit-tile-text"><div class="unit-icon">${ico(ICO_UNIDAD[k % ICO_UNIDAD.length])}</div><strong>${esc(u.nombre)}</strong><small class="unit-sub">${u.temas.length} ${u.temas.length === 1 ? 'tema' : 'temas'} · Evaluaciones</small><span class="unit-action"><span class="state-label">${k === 0 ? 'Unidad seleccionada' : 'Explorar unidad'}</span>${ico('arrow')}</span></div></button>`

function panel(u, k) {
  const ru = k + 1
  const icono = (q) => ico(ICO_TEMA[(k * 4 + q) % ICO_TEMA.length])
  const botones = u.temas.map((t, q) => `<button type="button" class="route-topic" data-step="${q}" aria-pressed="${q === 0}" aria-controls="detail-${ru}-${q + 1}"><span class="route-node">${icono(q)}<b>${esc(dos(t.n))}</b></span><span class="route-label"><small>Tema ${esc(t.n)}</small><strong>${esc(t.nombre)}</strong></span></button>`).join('')
  const detalles = u.temas.map((t, q) => `<article class="topic-detail" id="detail-${ru}-${q + 1}"${q ? ' hidden' : ''}><div class="detail-icon">${icono(q)}</div><div class="topic-copy"><table class="subtopic-table" aria-label="Subtemas del tema ${esc(t.n)}, Unidad ${esc(u.n)}"><thead><tr><th scope="col">Subtemas</th><th scope="col" aria-label="Horas AD">Horas AD</th><th scope="col" aria-label="Horas EI">Horas EI</th></tr></thead><tbody>${t.subtemas.map((s, j) => `<tr><td><span class="subnum">${j + 1}.</span> ${esc(s.nombre)}</td><td>${esc(s.horas_ad || '—')}</td><td>${esc(s.horas_ei || '—')}</td></tr>`).join('')}</tbody></table></div></article>`).join('')
  return `<div class="unit-panel infographic-panel" id="unit${ru}" role="tabpanel" aria-labelledby="tab${ru}"${k ? ' hidden' : ''}><div class="route-heading"><div><p class="eyebrow">Recorrido de aprendizaje · Unidad ${esc(dos(u.n))}</p><h3>${esc(u.nombre)}</h3></div><span class="route-help">Selecciona un tema</span></div><div class="topic-route" role="group" aria-label="Temas de la unidad ${esc(u.n)}">${botones}</div><div class="topic-insight" aria-live="polite">${detalles}</div><div class="route-controls"><button type="button" class="prev-topic" disabled>← Anterior</button><span class="topic-counter">Tema ${u.temas.length ? 1 : 0} de ${u.temas.length}</span><button type="button" class="next-topic"${u.temas.length > 1 ? '' : ' disabled'}>Siguiente →</button></div></div>`
}

// Con 1 o 2 unidades la tabla es la del original; con más, las columnas se reparten y desde 5 se desplaza a lo ancho en pantallas pequeñas.
function evaluacion(ev) {
  const actividades = [...new Set(ev.flatMap((e) => e.actividades.map((a) => a.actividad)))] // unión, en el orden en que aparecen
  const celda = (t) => `<td><div class="barcell"><b>${esc(t)}</b></div></td>`
  const valor = (e, f) => { const a = e.actividades.find((x) => x.actividad === f); return a ? pct(a.porcentaje) : '—' }
  const ancho = ev.length > 2 ? ` style="width:${+(54 / ev.length).toFixed(2)}%"` : ''
  const ancha = ev.length > 4
  return {
    EVAL_ABRE: ancha ? '<div style="overflow-x:auto">' : '',
    EVAL_ESTILO: ancha ? ` style="min-width:${200 + ev.length * 80}px"` : '',
    EVAL_UNIDADES: ev.map((e) => `<th scope="col"${ancho}>Unidad ${esc(e.unidad)}</th>`).join(''),
    EVAL_FILAS: actividades.map((f) => `<tr><td>${esc(f)}</td>${ev.map((e) => celda(valor(e, f))).join('')}</tr>`).join(''),
    EVAL_TOTALES: ev.map((e) => celda(pct(e.total))).join(''),
    EVAL_CIERRA: ancha ? '</div>' : ''
  }
}

export function armarGuia(d, nivel = nivelDe(d.nivel)) {
  const marcas = {
    PALETA: cssPaleta(nivel),
    TITULO: esc((d.asignatura || 'Asignatura') + ' · Recurso Moodle'),
    ASIGNATURA: esc(d.asignatura || '—'), PROGRAMA: esc(d.programa || '—'), NIVEL: esc(d.nivel || '—'), CREDITOS: esc(d.creditos || '—'),
    DOCENTE: esc(d.docente || 'Ver «Presentación del experto»'),
    OBJETIVO: parrafos(d.objetivo_general),
    COMPETENCIAS: d.competencias.length > 1 ? lista(d.competencias) : parrafos(d.competencias[0]),
    JUSTIFICACION: parrafos(d.justificacion),
    RESULTADOS: lista(d.resultados),
    TABS: d.unidades.map(pestana).join(''),
    PANELES: d.unidades.map(panel).join(''),
    METODOLOGIA: d.metodologia.map((m) => `<p>${m.nombre ? `<strong>${esc(m.nombre)}:</strong> ` : ''}${esc(m.descripcion)}</p>`).join('') || '<p>—</p>',
    ...evaluacion(d.evaluacion)
  }
  // una sola pasada: un dato que traiga «{{…}}» o «$&» queda como texto
  return PLANTILLA.replace(/\{\{([A-Z_]+)\}\}/g, (m, k) => marcas[k] ?? m)
}
