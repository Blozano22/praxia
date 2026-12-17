// HTML independiente (un archivo, sin dependencias) con el sustento de UNA unidad: enfoque, acordeón por tema (<details> nativo:
// teclado y lector de pantalla sin JS) y referencias APA. El JS solo agrega «Expandir/Contraer todo» y abre todo al imprimir.
// Paleta por nivel de formación: base y oscuro de plataforma-react/src/lib/formaciones.js; «tinta» es la base oscurecida donde no llega a 4.5:1
// sobre blanco (texto). Educación continua no está en formaciones.js: su color sale de su fondo en «Presentación de tema».
export const NIVELES = [
  { id: 'tecnologico', nombre: 'Tecnológico', base: '#00665F', tinta: '#00665F', oscuro: '#142749' },
  { id: 'profesional', nombre: 'Profesional', base: '#1C45B4', tinta: '#1C45B4', oscuro: '#151B3B' },
  { id: 'especializacion', nombre: 'Especialización', base: '#08A6CB', tinta: '#06758F', oscuro: '#151B3B' },
  { id: 'doctorado', nombre: 'Doctorado', base: '#22335D', tinta: '#22335D', oscuro: '#151B3B' },
  { id: 'educacion-continua', nombre: 'Educación continua', base: '#128C8A', tinta: '#0E6E72', oscuro: '#0F3B4F' }
]
// Texto libre del documento («Nivel de formación») → id de NIVELES; '' si no se reconoce.
export const nivelDe = (t) => { const x = String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); return /continua/.test(x) ? 'educacion-continua' : /tecnolog/.test(x) ? 'tecnologico' : /especializ/.test(x) ? 'especializacion' : /doctor/.test(x) ? 'doctorado' : /profesional|licenciatura|pregrado/.test(x) ? 'profesional' : '' }

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
// Sin enlace propio (teoría sin verificar): búsqueda de la referencia en Google Académico, para llegar a la obra de origen.
export const buscarFuente = (s) => 'https://scholar.google.com/scholar?q=' + encodeURIComponent(s.referencia || `${s.teoria} ${s.cita}`)
const seguro = (u) => (/^https?:\/\//i.test(String(u || '')) ? String(u) : '')

const CSS = `
*{--brand-claro:color-mix(in srgb,var(--base) 13%,#fff)}
:root{--tinta:#1c2333;--suave:#55607a;--linea:#dfe4ec;--fondo:#f5f7f6;--ambar:#fff1cc;--ambar-t:#6b4a00;--ok:#e2f3ea;--ok-t:#0a5a2c}
*{box-sizing:border-box}
body{margin:0;background:var(--fondo);color:var(--tinta);font:16px/1.6 "Segoe UI",system-ui,-apple-system,Roboto,Arial,sans-serif}
.pag{max-width:880px;margin:0 auto;padding:32px 20px 48px}
.kick{margin:0;font-size:.78rem;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:var(--brand)}
h1{margin:6px 0 2px;font-size:clamp(1.5rem,3.4vw,2.1rem);line-height:1.2;color:var(--nav)}
.curso{margin:0;color:var(--suave)}
.enfoque{margin:22px 0;padding:16px 20px;border-left:4px solid var(--base);background:#fff;border-radius:0 12px 12px 0;box-shadow:0 1px 2px rgba(19,35,91,.06)}
.enfoque h2{margin:0 0 4px;font-size:.8rem;letter-spacing:.08em;text-transform:uppercase;color:var(--brand)}
.enfoque p{margin:0}
.avisos{margin:0 0 18px;padding:12px 16px;border-radius:10px;background:var(--ambar);color:var(--ambar-t);font-size:.9rem}
.avisos ul{margin:4px 0 0;padding-left:20px}
.barra{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;margin:28px 0 10px}
.barra h2{margin:0;font-size:1.1rem;color:var(--nav)}
.cifras{margin:0;color:var(--suave);font-size:.88rem}
.acc{display:flex;gap:8px}
button{min-height:36px;padding:6px 14px;border:1px solid var(--linea);border-radius:8px;background:#fff;color:var(--nav);font:inherit;font-size:.86rem;font-weight:600;cursor:pointer}
button:hover{border-color:var(--nav)}
:focus-visible{outline:3px solid var(--brand);outline-offset:2px}
button{transition-property:transform,border-color,background-color,color;transition-duration:.15s;transition-timing-function:ease-out}
button:active{transform:scale(.96)}
/* barra pegada arriba: progreso de lectura, expandir/contraer e índice de temas */
.herr{position:sticky;top:0;z-index:5;margin:0 -20px 14px;padding:10px 20px 8px;background:color-mix(in srgb,var(--fondo) 88%,transparent);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);border-bottom:1px solid transparent;transition:border-color .2s ease,box-shadow .2s ease}
.herr.pegada{border-bottom-color:var(--linea);box-shadow:0 6px 16px -12px rgba(19,35,91,.35)}
.prog{position:absolute;left:0;right:0;top:0;height:3px;background:transparent}
.prog span{display:block;height:100%;width:100%;background:var(--base);transform:scaleX(var(--p,0));transform-origin:left;transition:transform .1s linear}
.fila{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
.indice{display:flex;gap:6px;margin:8px 0 0;padding:0 0 2px;list-style:none;overflow-x:auto;scrollbar-width:thin}
.indice button{min-height:32px;padding:3px 10px;border-radius:999px;font:700 .78rem/1 ui-monospace,Consolas,monospace;font-variant-numeric:tabular-nums;white-space:nowrap;color:var(--brand)}
.indice button:hover{background:var(--brand-claro);border-color:var(--base)}
.indice button[aria-current=true]{background:var(--brand);border-color:var(--brand);color:#fff}
.indice button:disabled{opacity:.4;cursor:default;transform:none}
details{margin:0 0 10px;background:#fff;border:1px solid var(--linea);border-radius:12px;scroll-margin-top:calc(var(--herr,0px) + 8px);transition:border-color .2s ease,box-shadow .2s ease}
details:hover{border-color:color-mix(in srgb,var(--base) 45%,var(--linea))}
details[open]{border-color:var(--base);box-shadow:0 4px 18px -8px color-mix(in srgb,var(--base) 45%,transparent)}
summary{display:grid;grid-template-columns:auto 1fr auto;gap:4px 14px;align-items:center;padding:14px 18px;cursor:pointer;list-style:none;border-radius:11px;transition:background-color .2s ease,color .2s ease,box-shadow .2s ease}
summary::-webkit-details-marker{display:none}
summary:hover{background:var(--brand-claro)}
summary:active{background:color-mix(in srgb,var(--base) 22%,#fff)}
/* tema abierto: su encabezado toma el color del nivel y se queda pegado arriba mientras se recorren sus subtemas */
details[open]>summary{position:sticky;top:var(--herr,0px);z-index:3;background:var(--brand);color:#fff;border-radius:11px 11px 0 0}
details[open]>summary .tt{color:#fff}
details[open]>summary .meta{color:rgba(255,255,255,.88)}
details[open]>summary .num{background:#fff;color:var(--brand)}
details[open]>summary .vb{background:rgba(255,255,255,.3)}
details[open]>summary .vb i{background:#fff}
details[open]>summary.pegado{border-radius:0 0 10px 10px;box-shadow:0 8px 18px -10px rgba(0,0,0,.45)}
.num{font:700 .82rem/1 ui-monospace,Consolas,monospace;color:var(--brand);background:var(--brand-claro);padding:6px 8px;border-radius:6px;font-variant-numeric:tabular-nums;transition:background-color .2s ease,color .2s ease}
.tt{font-weight:650;color:var(--nav);text-wrap:balance}
.meta{grid-column:2;display:flex;align-items:center;gap:8px;font-size:.82rem;color:var(--suave);font-variant-numeric:tabular-nums}
.vb{display:inline-block;width:56px;height:5px;border-radius:9px;background:var(--linea);overflow:hidden}
.vb i{display:block;height:100%;background:var(--base);border-radius:9px}
.chev{grid-row:1/span 2;grid-column:3;width:22px;height:22px}
details[open] .chev{transform:rotate(180deg)}
.subs{list-style:none;margin:0;padding:0 0 8px}
.sub{position:relative;display:grid;grid-template-columns:4.2rem 1fr;gap:4px 12px;padding:12px 18px;border-top:1px solid var(--linea);transition:background-color .15s ease}
.sub::before{content:"";position:absolute;left:0;top:10px;bottom:10px;width:3px;border-radius:0 3px 3px 0;background:var(--base);transform:scaleY(0);transition:transform .2s cubic-bezier(.2,.7,.2,1)}
.sub:hover,.sub:focus-within{background:color-mix(in srgb,var(--base) 6%,#fff)}
.sub:hover::before,.sub:focus-within::before{transform:scaleY(1)}
.sub[hidden],details[hidden]{display:none}
.sub .n{font:600 .82rem/1.9 ui-monospace,Consolas,monospace;color:var(--suave);font-variant-numeric:tabular-nums}
.sub h3{margin:0;font-size:.95rem;font-weight:600;text-wrap:pretty}
.sub p{margin:2px 0 0;color:var(--tinta);text-wrap:pretty}
.teo{font-weight:600}
.pie{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-top:6px}
.chip{display:inline-block;padding:1px 9px;border-radius:999px;font-size:.76rem;font-weight:700}
.chip.ok{background:var(--ok);color:var(--ok-t)}
.chip.rev{background:var(--ambar);color:var(--ambar-t)}
.chip.no{background:#eef1f5;color:var(--suave)}
a{color:var(--brand);font-weight:600;font-size:.86rem;text-underline-offset:3px}
a:hover{text-decoration-thickness:2px}
.copiar{min-height:28px;padding:2px 10px;font-size:.78rem;border-radius:999px;color:var(--brand);opacity:.75}
.sub:hover .copiar,.copiar:focus-visible{opacity:1}
.copiar:hover{border-color:var(--base);background:var(--brand-claro)}
.refs{margin-top:24px}
.refs ol{margin:0;padding:4px 18px 6px;list-style:none;border-top:1px solid var(--linea)}
.refs li:first-child{margin-top:10px}
.refs li{padding-left:2em;text-indent:-2em;margin:0 0 8px}
.refs .acc{padding:0 18px 14px}
.toast{position:fixed;left:50%;bottom:20px;z-index:9;padding:9px 16px;border-radius:10px;background:var(--nav);color:#fff;font-size:.88rem;font-weight:600;box-shadow:0 10px 30px -10px rgba(0,0,0,.5);opacity:0;transform:translate(-50%,8px);transition:opacity .15s ease,transform .15s ease;pointer-events:none}
.toast.ver{opacity:1;transform:translate(-50%,0);transition-duration:.2s}
@media (max-width:560px){.pag{padding:20px 14px 36px}.herr{margin:0 -14px 12px;padding:8px 14px}.sub{grid-template-columns:1fr;padding:12px 14px}summary{padding:12px 14px}}
/* abrir y cerrar se deslizan (alto + opacidad) en vez de saltar; navegadores sin soporte abren sin animación */
@supports (interpolate-size:allow-keywords){:root{interpolate-size:allow-keywords}details::details-content{block-size:0;overflow:clip;opacity:0;transition:block-size .3s cubic-bezier(.2,.7,.2,1),opacity .2s ease,content-visibility .3s allow-discrete}details[open]::details-content{block-size:auto;opacity:1}}
@media (hover:none){.copiar{opacity:1}}
.auto details::details-content,.auto .chev,.auto summary{transition:none!important}
.chev{transition:transform .3s cubic-bezier(.2,.7,.2,1)}
@media (prefers-reduced-motion:reduce){*,*::before{transition:none!important}details::details-content{transition:none!important}button:active{transform:none}}
@media print{body{background:#fff}.herr,.acc,.copiar,.toast{display:none}details{break-inside:avoid;box-shadow:none}details>summary{position:static!important;background:none!important;color:inherit!important}.chev{display:none}}
`

// Acordeón exclusivo: al abrir un tema se cierran los demás (salvo «Expandir todo» o al imprimir).
// Barra pegada: progreso de lectura e índice de temas que sigue la posición.
// El encabezado del tema abierto queda pegado bajo la barra con el color del nivel. Flechas ↑ ↓ Inicio Fin entre temas.
const JS = `(function(){
var d=document,herr=d.querySelector('.herr'),ds=[].slice.call(d.querySelectorAll('details.tema')),todosD=[].slice.call(d.querySelectorAll('details')),
chips=[].slice.call(d.querySelectorAll('.indice button')),toast=d.getElementById('toast'),masivo=false,porUsuario=false,bloqueo=0,
quieto=matchMedia('(prefers-reduced-motion: reduce)').matches;
function alto(){var h=herr.getBoundingClientRect().height;d.documentElement.style.setProperty('--herr',h+'px');return h}
alto();if(window.ResizeObserver)new ResizeObserver(alto).observe(herr);
function ir(det){det.scrollIntoView({behavior:quieto?'auto':'smooth',block:'start'})}
todosD.forEach(function(det){det.querySelector('summary').addEventListener('click',function(){porUsuario=true;bloqueo=Date.now()+800});
det.addEventListener('toggle',function(){if(det.open&&!masivo){todosD.forEach(function(o){if(o!==det)o.open=false});
if(porUsuario)setTimeout(function(){var t=det.getBoundingClientRect().top;if(t<alto()||t>innerHeight*.6)ir(det)},320)}porUsuario=false;marcar()})});
function todos(a){masivo=true;todosD.forEach(function(x){if(!x.hidden)x.open=a});setTimeout(function(){masivo=false},0)}
d.querySelectorAll('[data-todo]').forEach(function(b){b.addEventListener('click',function(){todos(b.getAttribute('data-todo')==='abrir')})});
chips.forEach(function(c,k){c.addEventListener('click',function(){bloqueo=Date.now()+1000;var det=ds[k];if(!det.open){masivo=false;porUsuario=false;det.open=true}setTimeout(function(){ir(det)},det.open?0:30)})});
var sums=[].slice.call(d.querySelectorAll('details>summary'));
sums.forEach(function(sm){sm.addEventListener('keydown',function(e){var v=sums.filter(function(x){return!x.parentNode.hidden}),i=v.indexOf(sm),n=-1;
if(e.key==='ArrowDown')n=(i+1)%v.length;else if(e.key==='ArrowUp')n=(i+v.length-1)%v.length;else if(e.key==='Home')n=0;else if(e.key==='End')n=v.length-1;
if(n>-1){e.preventDefault();v[n].focus()}})});
function marcar(){var h=alto(),doc=d.documentElement,max=doc.scrollHeight-innerHeight;
herr.style.setProperty('--p',max>0?Math.min(1,scrollY/max):0);herr.classList.toggle('pegada',herr.getBoundingClientRect().top<=0&&scrollY>0);
var act=-1;ds.forEach(function(det,k){if(!det.hidden&&det.getBoundingClientRect().top<=h+40)act=k});
chips.forEach(function(c,k){c.setAttribute('aria-current',k===act?'true':'false')});
var v=unico();if(v&&!masivo&&Date.now()>bloqueo){var i=ds.indexOf(v),r=v.getBoundingClientRect(),smH=v.firstElementChild.offsetHeight;
if(r.bottom<h+smH-1&&sig(i)){cambiar(v,sig(i),true);return}
if(act>-1&&act<i&&!ds[act].open&&r.top>h+40){cambiar(v,ds[act],false);return}}
todosD.forEach(function(det){var sm=det.firstElementChild,r=det.getBoundingClientRect();sm.classList.toggle('pegado',det.open&&r.top<h-1&&r.bottom>h+sm.offsetHeight)})}
// Al recorrer: cuando la cabecera del tema abierto sale por arriba se abre el siguiente y se cierra el anterior; subiendo, al revés.
// Al final de la página (sin espacio para bajar más) lo dispara la rueda, ↓ / AvPág / espacio o deslizar el dedo.
// Sin animación y recolocando la vista: bajando, el tema nuevo queda bajo la barra; subiendo, se ve el final del anterior.
function unico(){var ab=ds.filter(function(x){return x.open&&!x.hidden});return ab.length===1&&!todosD.some(function(x){return x.open&&ds.indexOf(x)<0})?ab[0]:null}
function sig(i){for(var k=i+1;k<ds.length;k++)if(!ds[k].hidden)return ds[k];return null}
function cambiar(viejo,nuevo,baja){var h=alto(),raiz=d.documentElement,t0=viejo.getBoundingClientRect().top;
raiz.classList.add('auto');masivo=true;nuevo.open=true;viejo.open=false;
if(baja)scrollBy(0,nuevo.getBoundingClientRect().top-h);else scrollBy(0,viejo.getBoundingClientRect().top-Math.max(t0,h+nuevo.firstElementChild.offsetHeight+120));
bloqueo=Date.now()+400;setTimeout(function(){masivo=false},60);requestAnimationFrame(function(){requestAnimationFrame(function(){raiz.classList.remove('auto');marcar()})})}
function alFinal(){return scrollY>=d.documentElement.scrollHeight-innerHeight-2}
function avanzar(){var v=unico();if(!v||Date.now()<=bloqueo||!alFinal())return;var s=sig(ds.indexOf(v));if(s)cambiar(v,s,true)}
addEventListener('wheel',function(e){if(e.deltaY>0)avanzar()},{passive:true});
d.addEventListener('keydown',function(e){if((e.key==='ArrowDown'||e.key==='PageDown'||e.key===' ')&&!e.target.closest('summary,button,a,input,textarea'))avanzar()});
var y0=null;addEventListener('touchstart',function(e){y0=e.touches[0].clientY},{passive:true});
addEventListener('touchmove',function(e){if(y0!==null&&y0-e.touches[0].clientY>40){y0=null;avanzar()}},{passive:true});
var pend=false;addEventListener('scroll',function(){if(!pend){pend=true;requestAnimationFrame(function(){pend=false;marcar()})}},{passive:true});addEventListener('resize',marcar);marcar();
var reloj;function avisar(m){toast.textContent=m;toast.classList.add('ver');clearTimeout(reloj);reloj=setTimeout(function(){toast.classList.remove('ver')},1800)}
function copiar(txt){function viejo(){var a=d.createElement('textarea');a.value=txt;a.setAttribute('readonly','');a.style.position='fixed';a.style.opacity='0';d.body.appendChild(a);a.select();var ok=false;try{ok=d.execCommand('copy')}catch(e){}a.remove();return ok}
(navigator.clipboard?navigator.clipboard.writeText(txt).then(function(){return true},viejo):Promise.resolve(viejo())).then(function(ok){avisar(ok?'Referencia copiada':'No se pudo copiar: selecciónela a mano')})}
d.addEventListener('click',function(e){var b=e.target.closest('[data-copiar]');if(b)copiar(b.getAttribute('data-copiar'))});
addEventListener('beforeprint',function(){todos(true)});
})();`

const CHEV = '<svg class="chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>'

// unidad: resultado guardado { n, nombre, enfoque, temas, referencias }; avisos: [string]
export function armarHtml({ curso, unidad, avisos = [], nivel = 'profesional' }) {
  const p = NIVELES.find((n) => n.id === nivel) || NIVELES[1]
  const u = unidad
  const subs = u.temas.flatMap((t) => t.subtemas)
  const conTeoria = subs.filter((s) => s.teoria).length
  const verificadas = subs.filter((s) => s.teoria && s.verificada).length
  const titulo = `Sustento epistemológico - Unidad ${u.n}: ${u.nombre}`
  const temas = u.temas.map((t, i) => {
    const vt = t.subtemas.filter((s) => s.teoria && s.verificada).length
    const items = t.subtemas.map((s) => {
      const enlace = seguro(s.enlace)
      const cuerpo = s.teoria
        ? `<p>Se sustenta en <span class="teo">${esc(s.teoria)}</span> (${esc(s.cita)}).</p>
          <div class="pie">${s.verificada ? '<span class="chip ok">Verificada</span>' : '<span class="chip rev" title="Ninguna búsqueda la confirmó en una fuente primaria">Sin verificar</span>'}${enlace ? ` <a href="${esc(enlace)}" target="_blank" rel="noopener noreferrer">Fuente<span class="sr"> de ${esc(s.cita)} (abre en otra pestaña)</span> ↗</a>` : ` <a href="${esc(buscarFuente(s))}" target="_blank" rel="noopener noreferrer" title="No hay enlace confirmado: busca la obra en Google Académico">Buscar fuente<span class="sr"> de ${esc(s.cita)} en Google Académico (abre en otra pestaña)</span> ↗</a>`}${s.referencia ? ` <button type="button" class="copiar" data-copiar="${esc(s.referencia)}">Copiar APA<span class="sr"> de ${esc(s.cita)}</span></button>` : ''}</div>`
        : '<div class="pie"><span class="chip no">Sin teoría hallada en las búsquedas</span></div>'
      return `<li class="sub" data-estado="${s.teoria ? (s.verificada ? 'ok' : 'rev') : 'no'}"><span class="n">${u.n}.${t.n}.${s.n}</span><div><h3>${esc(s.nombre)}</h3>${cuerpo}</div></li>`
    }).join('')
    const pct = t.subtemas.length ? Math.round((vt / t.subtemas.length) * 100) : 0
    return `<details class="tema"${i === 0 ? ' open' : ''}><summary><span class="num">${u.n}.${t.n}</span><span class="tt">${esc(t.nombre)}</span><span class="meta"><span>${t.subtemas.length} ${t.subtemas.length === 1 ? 'subtema' : 'subtemas'} · ${vt} de ${t.subtemas.length} verificadas</span><span class="vb" aria-hidden="true"><i style="width:${pct}%"></i></span></span>${CHEV}</summary><ol class="subs">${items}</ol></details>`
  }).join('\n')
  return `<!DOCTYPE html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(titulo)}</title><style>:root{--base:${p.base};--brand:${p.tinta};--nav:${p.oscuro}}${CSS}.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}</style></head>
<body><main class="pag">
<header><p class="kick">Sustento epistemológico · Unidad ${u.n}</p><h1>${esc(u.nombre)}</h1><p class="curso">${esc(curso)}</p></header>
<section class="enfoque" aria-labelledby="enf"><h2 id="enf">Enfoque epistemológico</h2><p>${u.enfoque ? esc(u.enfoque) : '<em>Sin redactar.</em>'}</p></section>
${avisos.length ? `<div class="avisos" role="note"><strong>Avisos de la generación:</strong><ul>${avisos.map((a) => `<li>${esc(a)}</li>`).join('')}</ul></div>` : ''}
<div class="barra"><div><h2>Articulación con los contenidos</h2><p class="cifras">${u.temas.length} temas · ${subs.length} subtemas · ${conTeoria} con teoría · ${verificadas} verificadas</p></div>
</div>
<nav class="herr" aria-label="Recorrer los temas"><div class="prog" aria-hidden="true"><span></span></div>
<div class="fila"><div class="acc"><button type="button" data-todo="abrir">Expandir todo</button><button type="button" data-todo="cerrar">Contraer todo</button></div></div>
<ol class="indice" aria-label="Ir al tema">${u.temas.map((t) => `<li><button type="button" title="${esc(t.nombre)}" aria-label="Ir al tema ${u.n}.${t.n}: ${esc(t.nombre)}">${u.n}.${t.n}</button></li>`).join('')}</ol></nav>
${temas}
<details class="refs"><summary><span class="num">APA</span><span class="tt">Referencias base (APA 7)</span><span class="meta">${(u.referencias || []).length} referencias</span>${CHEV}</summary><ol>${(u.referencias || []).map((r) => `<li>${esc(r)}</li>`).join('')}</ol>${(u.referencias || []).length ? `<div class="acc"><button type="button" class="copiar" data-copiar="${esc((u.referencias || []).join('\n'))}">Copiar todas las referencias</button></div>` : ''}</details>
</main><div id="toast" class="toast" role="status" aria-live="polite"></div><script>${JS}</script></body></html>`
}
