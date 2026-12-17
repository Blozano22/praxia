// HTML de la guía de la asignatura: misma plantilla, estilos, fuentes e interacción que la guía de referencia (plantilla.html),
// con el cuerpo (5 secciones) armado desde los datos que leyó Haiku. Todo texto pasa por esc().
import fs from 'node:fs'

const PLANTILLA = fs.readFileSync(new URL('./plantilla.html', import.meta.url), 'utf8')
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const dos = (n) => String(n).padStart(2, '0')
const ico = (id) => `<svg viewBox="0 0 24 24" aria-hidden="true"><use href="#i-${id}"></use></svg>`
const ICO_UNIDAD = ['layers', 'target', 'route', 'people', 'grid', 'book', 'chart', 'check']
const ICO_TEMA = ['book', 'route', 'layers', 'grid', 'target', 'people', 'check', 'chart']
const cabeza = (n, titulo, sub = '') => `<div class="section-head"><span class="section-no">${dos(n)}</span>${sub ? `<div><h2>${esc(titulo)}</h2><p>${esc(sub)}</p></div>` : `<h2>${esc(titulo)}</h2>`}</div>`
const parrafos = (t) => String(t || '').split(/\n+/).filter((x) => x.trim()).map((x) => `<p>${esc(x.trim())}</p>`).join('') || '<p>—</p>'
const pct = (x) => (x == null ? '—' : `${String(x).replace('.', ',')}%`)

function datosGenerales(d) {
  const filas = [['book', 'Asignatura', d.asignatura], ['layers', 'Programa', d.programa], ['grid', 'Nivel', d.nivel], ['file', 'Créditos / horas', d.creditos], ['people', 'Docente experto', d.docente || 'Ver «Presentación del experto»']]
  return `<section class="block" id="datos">${cabeza(1, 'Datos generales')}<div class="general-wrap"><table class="general-table" aria-label="Datos generales de la asignatura"><tbody>${filas.map(([i, k, v]) => `<tr><th scope="row"><span class="fact-key">${ico(i)}<span>${k}</span></span></th><td>${esc(v || '—')}</td></tr>`).join('')}</tbody></table></div></section>`
}

function presentacion(d) {
  const acc = (no, i, titulo, cuerpo) => `<details name="presentacion-acordeon" class="academic-accordion"><summary><span class="acc-symbol">${ico(i)}</span><span class="acc-label"><span class="acc-no">${no}</span> ${esc(titulo)}</span><span class="acc-toggle" aria-hidden="true"></span></summary><div class="acc-content">${cuerpo}</div></details>`
  const ol = (xs) => (xs.length ? `<ol class="learning-results">${xs.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>` : '<p>—</p>')
  return `<section class="block" id="proposito">${cabeza(2, 'Presentación de la asignatura')}<div class="accordion-list">${
    acc('2.1', 'target', 'Objetivo general', parrafos(d.objetivo_general)) +
    acc('2.2', 'people', 'Competencias del programa', d.competencias.length > 1 ? ol(d.competencias) : parrafos(d.competencias[0])) +
    acc('2.3', 'route', 'Justificación de la asignatura', parrafos(d.justificacion)) +
    acc('2.4', 'check', 'Resultados de aprendizaje de la asignatura', ol(d.resultados))}</div></section>`
}

function contenidos(d) {
  const tabs = d.unidades.map((u, k) => `<button role="tab" id="tab${k + 1}" aria-controls="unit${k + 1}" aria-selected="${k === 0}" tabindex="${k === 0 ? 0 : -1}"><span class="unit-number"><b>${dos(u.n)}</b><small>UNIDAD</small></span><div class="unit-tile-text"><div class="unit-icon">${ico(ICO_UNIDAD[k % ICO_UNIDAD.length])}</div><strong>${esc(u.nombre)}</strong><small class="unit-sub">${u.temas.length} ${u.temas.length === 1 ? 'tema' : 'temas'} · Evaluaciones</small><span class="unit-action"><span class="state-label">${k === 0 ? 'Unidad seleccionada' : 'Explorar unidad'}</span>${ico('arrow')}</span></div></button>`).join('')
  const panel = (u, k) => {
    const ru = k + 1
    const botones = u.temas.map((t, q) => `<button type="button" class="route-topic" data-step="${q}" aria-pressed="${q === 0}" aria-controls="detail-${ru}-${q + 1}"><span class="route-node">${ico(ICO_TEMA[q % ICO_TEMA.length])}<b>${dos(t.n)}</b></span><span class="route-label"><small>Tema ${t.n}</small><strong>${esc(t.nombre)}</strong></span></button>`).join('')
    const detalles = u.temas.map((t, q) => `<article class="topic-detail" id="detail-${ru}-${q + 1}"${q ? ' hidden' : ''}><div class="detail-icon">${ico(ICO_TEMA[q % ICO_TEMA.length])}</div><div class="topic-copy"><table class="subtopic-table" aria-label="Subtemas del tema ${t.n}, Unidad ${u.n}"><thead><tr><th scope="col">Subtemas</th><th scope="col" aria-label="Horas AD">Horas AD</th><th scope="col" aria-label="Horas EI">Horas EI</th></tr></thead><tbody>${t.subtemas.map((s, j) => `<tr><td><span class="subnum">${j + 1}.</span> ${esc(s.nombre)}</td><td>${esc(s.horas_ad || '—')}</td><td>${esc(s.horas_ei || '—')}</td></tr>`).join('')}</tbody></table></div></article>`).join('')
    return `<div class="unit-panel infographic-panel" id="unit${ru}" role="tabpanel" aria-labelledby="tab${ru}"${k ? ' hidden' : ''}><div class="route-heading"><div><p class="eyebrow">Recorrido de aprendizaje · Unidad ${dos(u.n)}</p><h3>${esc(u.nombre)}</h3></div><span class="route-help">Selecciona un tema</span></div><div class="topic-route" role="group" aria-label="Temas de la unidad ${u.n}">${botones}</div><div class="topic-insight" aria-live="polite">${detalles}</div><div class="route-controls"><button type="button" class="prev-topic" disabled>← Anterior</button><span class="topic-counter">Tema 1 de ${u.temas.length}</span><button type="button" class="next-topic"${u.temas.length > 1 ? '' : ' disabled'}>Siguiente →</button></div><div class="assess"><span>${ico('check')} Evaluaciones de la unidad</span><a href="#evaluacion">Consultar porcentajes →</a></div></div>`
  }
  return `<section class="block" id="contenidos">${cabeza(3, 'Contenidos', 'Elige una unidad y explora los temas de su recorrido de aprendizaje.')}<div class="unit-tabs infographic-tabs" role="tablist" aria-label="Unidades">${tabs}</div>${d.unidades.map(panel).join('')}</section>`
}

const metodologia = (d) => `<section class="block" id="metodologia">${cabeza(4, 'Metodología')}<div class="method-reading">${d.metodologia.map((m) => `<p>${m.nombre ? `<strong>${esc(m.nombre)}:</strong> ` : ''}${esc(m.descripcion)}</p>`).join('') || '<p>—</p>'}</div></section>`

function evaluacion(d) {
  const ev = d.evaluacion
  const filas = [...new Set(ev.flatMap((e) => e.actividades.map((a) => a.actividad)))] // unión de actividades, en el orden en que aparecen
  const celda = (t) => `<td><div class="barcell"><b>${t}</b></div></td>`
  const valor = (e, f) => { const a = e.actividades.find((x) => x.actividad === f); return a ? pct(a.porcentaje) : '—' }
  return `<section class="block" id="evaluacion">${cabeza(5, 'Evaluación')}<table class="eval-table clean-eval"><thead><tr><th scope="col">Actividad</th>${ev.map((e) => `<th scope="col">Unidad ${e.unidad}</th>`).join('')}</tr></thead><tbody>${filas.map((f) => `<tr><td>${esc(f)}</td>${ev.map((e) => celda(valor(e, f))).join('')}</tr>`).join('')}</tbody><tfoot><tr><td>Total por unidad</td>${ev.map((e) => celda(pct(e.total))).join('')}</tr></tfoot></table></section>`
}

export function armarGuia(d) {
  const cuerpo = datosGenerales(d) + presentacion(d) + contenidos(d) + metodologia(d) + evaluacion(d)
  // función de reemplazo: el texto no interpreta «$&» ni similares
  return PLANTILLA.replace('{{TITULO}}', () => esc((d.asignatura || 'Asignatura') + ' · Recurso Moodle')).replace('{{CUERPO}}', () => cuerpo)
}
