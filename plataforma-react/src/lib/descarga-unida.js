// El recurso, su actividad y su bibliografía en UN solo archivo HTML, con una pestaña por parte (como el .h5p). Lo descargan los auditores.
// Cada parte es una página completa: va en su propio marco para que sus estilos y su código no se mezclen. Las fotos siguen siendo enlaces: para verlas hace falta internet.
import { abiertoPorModulos } from './agrupacion.js'

const esc = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
const enGuion = (o) => JSON.stringify(o).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029') // dentro de un <script>

const CSS = `*{box-sizing:border-box}
html,body{height:100%;margin:0}
body{display:flex;flex-direction:column;background:#eef2f1;color:#13235b;font-family:"Segoe UI",system-ui,Arial,sans-serif}
header{flex:none;display:flex;flex-wrap:wrap;align-items:center;gap:12px 24px;padding:14px 20px;background:#fff;border-bottom:1px solid #dfe5ee}
h1{flex:1 1 260px;min-width:0;margin:0;font-size:1rem;line-height:1.4;overflow-wrap:anywhere}
h1 small{display:block;color:#4a5672;font-size:.82rem;font-weight:600}
nav{display:flex;flex-wrap:wrap;gap:8px}
button{min-height:44px;padding:0 18px;border:1px solid #c3ccdc;border-radius:11px;background:#fff;color:#13235b;font:inherit;font-size:.92rem;font-weight:700;cursor:pointer}
button:hover{border-color:#13235b}
button[aria-selected=true]{border-color:#13235b;background:#13235b;color:#fff}
button:focus-visible{outline:3px solid #0a6b5c;outline-offset:2px}
main{flex:1;min-height:0}
section{height:100%}
section[hidden]{display:none}
iframe{display:block;width:100%;height:100%;border:0;background:#fff}
@media(max-width:560px){header{padding:12px}nav{flex:1 1 100%}button{flex:1 1 auto;padding:0 10px}}`

// Se guarda tal cual dentro del archivo. Una parte se carga la primera vez que se abre, y conserva lo hecho al cambiar de pestaña.
const CODIGO = `(function () {
  var paginas = JSON.parse(document.getElementById('paginas').textContent)
  var botones = [].slice.call(document.querySelectorAll('[role=tab]')), paneles = [].slice.call(document.querySelectorAll('section'))
  function abrir(i, foco) {
    paneles.forEach(function (p, j) {
      p.hidden = i !== j
      if (botones[j]) { botones[j].setAttribute('aria-selected', String(i === j)); botones[j].tabIndex = i === j ? 0 : -1 }
    })
    var marco = paneles[i].querySelector('iframe')
    if (!marco.hasAttribute('srcdoc')) marco.srcdoc = paginas[i]
    if (foco) botones[i].focus()
  }
  botones.forEach(function (b, i) {
    b.addEventListener('click', function () { abrir(i) })
    b.addEventListener('keydown', function (e) {
      var n = botones.length, a = { ArrowRight: (i + 1) % n, ArrowLeft: (i + n - 1) % n, Home: 0, End: n - 1 }[e.key]
      if (a !== undefined) { e.preventDefault(); abrir(a, true) }
    })
  })
  abrir(0)
})()`

// partes: [{ clave, nombre, html }] en el orden en que se muestran.
export function unirPartes({ codigo, titulo, partes }) {
  const varias = partes.length > 1, rotulo = [codigo, titulo].filter(Boolean).join(' · ')
  return `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(rotulo || 'Recurso')}</title>
<style>${CSS}</style>
</head>
<body>
<header><h1>${codigo && titulo ? `<small>${esc(codigo)}</small>` : ''}${esc(titulo || codigo || 'Recurso')}</h1>${varias ? `<nav role="tablist" aria-label="Partes del recurso">${partes.map((p) => `<button type="button" role="tab" id="t-${esc(p.clave)}" aria-controls="p-${esc(p.clave)}">${esc(p.nombre)}</button>`).join('')}</nav>` : ''}</header>
<main>${partes.map((p) => `<section id="p-${esc(p.clave)}"${varias ? ` role="tabpanel" aria-labelledby="t-${esc(p.clave)}"` : ''} hidden><iframe title="${esc(p.nombre)}" allow="fullscreen"></iframe></section>`).join('')}</main>
<script type="application/json" id="paginas">${enGuion(partes.map((p) => p.html))}</script>
<script>${CODIGO}</script>
</body>
</html>
`
}

// U1-T1-R1-Titulo_del_recurso.html, igual que los archivos de Drive (servidor: pipeline/entregables.js).
export function nombreDescarga({ codigo, id, titulo }) {
  const cod = String(codigo || id || 'recurso').replace(/[^A-Za-z0-9_-]+/g, '_').slice(0, 40)
  const t = String(titulo || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60)
  return [cod, t].filter(Boolean).join('-') + '.html'
}

// El .zip de una unidad: «Curso - Unidad 1/Tema 1/U1-T1-R1-Titulo.html» («Modulo 1» en un curso por módulos, sin tilde como lo demás); lo que no es de un tema, en «Presentacion».
export const carpetaUnidad = (curso, unidad) => [String(curso || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9-]+/g, ' ').trim().slice(0, 60).trim(), (abiertoPorModulos() ? 'Modulo ' : 'Unidad ') + unidad].filter(Boolean).join(' - ')
export const rutaEnZip = (carpeta, r) => carpeta + '/' + (r.tema ? 'Tema ' + r.tema : 'Presentacion') + '/' + nombreDescarga(r)
export function bajarArchivo(blob, nombre) {
  const url = URL.createObjectURL(blob), a = document.createElement('a')
  a.href = url; a.download = nombre
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 10000)
}
