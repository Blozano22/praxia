// Encuadre de imágenes («punto de enfoque»): la plantilla muestra la imagen con object-fit: cover; el punto de enfoque dice qué parte queda visible.
// Se guarda en el FRAGMENTO del enlace, sin tocar la imagen: https://…/foto.jpg#enfoque=X,Y  (X, Y enteros 0-100 = object-position en %; 50,50 = centro = sin fragmento).
// Módulo puro (sin DOM salvo el texto de SCRIPT_ENFOQUE). Ver docs/ENFOQUE-IMAGEN.md.

const RE_ENFOQUE = /[#&]enfoque=(\d{1,3}),(\d{1,3})/
const RE_ENFOQUE_TODOS = /(^|[#&])enfoque=\d{1,3},\d{1,3}/g

const limitar = (n) => Math.max(0, Math.min(100, Math.round(Number(n))))

// {x, y} (0-100) o null si el enlace no trae enfoque. Acepta otros fragmentos de la plantilla («…#enfoque=50,30#escena»).
export function leerEnfoque(url) {
  const i = typeof url === 'string' ? url.indexOf('#') : -1
  if (i < 0) return null
  const m = RE_ENFOQUE.exec(url.slice(i))
  return m ? { x: limitar(m[1]), y: limitar(m[2]) } : null
}

// El enlace sin el token enfoque; si el fragmento queda vacío, sin «#». Conserva el resto del fragmento.
export function quitarEnfoque(url) {
  if (typeof url !== 'string') return ''
  const i = url.indexOf('#')
  if (i < 0) return url
  const frag = url.slice(i + 1).replace(RE_ENFOQUE_TODOS, '$1').replace(/[#&]{2,}/g, (t) => t[0]).replace(/^[#&]+|[#&]+$/g, '')
  return url.slice(0, i) + (frag ? '#' + frag : '')
}

// Pone (o reemplaza) el enfoque. (50,50) = centro: no deja fragmento. Si ya había otro fragmento, se une con «&».
export function ponerEnfoque(url, x, y) {
  const base = quitarEnfoque(url)
  const nx = limitar(x), ny = limitar(y)
  if (!base || (nx === 50 && ny === 50)) return base
  const tok = 'enfoque=' + nx + ',' + ny
  return base.indexOf('#') < 0 ? base + '#' + tok : base + '&' + tok
}

// Script (ES5, autocontenido) que se inyecta antes de </body> en la vista previa de Praxia y, al publicar, en el HTML del servicio H5P.
// Hace dos cosas: (1) aplica el enfoque (object-position / background-position) a las imágenes cuyo enlace lleva «enfoque=» y
// (2) al pulsar una imagen avisa al padre del tamaño en pantalla de su cuadro, para que el editor dibuje el marco con esa forma.
export const SCRIPT_ENFOQUE = `(function () {
  'use strict';
  var RE = /[#&]enfoque=(\\d{1,3}),(\\d{1,3})/;
  var RE_URL = /url\\((['"]?)(.*?)\\1\\)/;

  // «enfoque=X,Y» dentro de un enlace → 'X% Y%' (limitado a 0-100) o ''.
  function posDe(url) {
    var i = url ? String(url).indexOf('#') : -1;
    if (i < 0) return '';
    var m = RE.exec(String(url).slice(i));
    if (!m) return '';
    return Math.min(100, +m[1]) + '% ' + Math.min(100, +m[2]) + '%';
  }

  // Primer url(...) de un valor de background-image.
  function urlDeFondo(bg) {
    var m = bg && bg !== 'none' ? RE_URL.exec(bg) : null;
    return m ? m[2] : '';
  }

  function fondoDe(el) {
    var d = urlDeFondo(el.style && el.style.backgroundImage);
    if (d) return d;
    try { return urlDeFondo(window.getComputedStyle(el).backgroundImage); } catch (e) { return ''; }
  }

  function aplicar() {
    var imgs = document.getElementsByTagName('img');
    var i, p;
    for (i = 0; i < imgs.length; i++) {
      p = posDe(imgs[i].currentSrc) || posDe(imgs[i].getAttribute('src'));
      if (p && imgs[i].style.objectPosition !== p) imgs[i].style.objectPosition = p;
    }
    var todos = document.body ? document.body.getElementsByTagName('*') : [];
    for (i = 0; i < todos.length; i++) {
      var el = todos[i];
      if (el.tagName === 'IMG' || el.tagName === 'SCRIPT' || el.tagName === 'STYLE') continue;
      var u = fondoDe(el);
      if (!u) continue;
      p = posDe(u);
      if (p && el.style.backgroundPosition !== p) el.style.backgroundPosition = p;
    }
  }

  // Las plantillas pintan con JS: se reaplica ante cambios, con rebote para no trabajar de más.
  var tmr = 0;
  function pronto() {
    if (tmr) clearTimeout(tmr);
    tmr = setTimeout(function () { tmr = 0; aplicar(); }, 50);
  }
  function iniciar() {
    aplicar();
    if (window.MutationObserver && document.body) {
      new MutationObserver(pronto).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['src', 'style'] });
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar); else iniciar();
  window.addEventListener('load', pronto);

  // Al pulsar una imagen (img o elemento con background-image) se avisa al editor del tamaño de su cuadro. Fase de captura: se ve antes que los manejadores de la plantilla.
  window.addEventListener('pointerdown', function (e) {
    var el = e.target;
    if (!el || el.nodeType !== 1) return;
    if (el.tagName !== 'IMG') {
      var n = el;
      while (n && n.nodeType === 1 && !fondoDe(n)) n = n.parentNode;
      if (n && n.nodeType === 1) el = n;
      else {
        // Muchas plantillas ponen capas encima de la imagen (foco, puntos, rótulos): se busca la imagen que hay DEBAJO del punto pulsado.
        el = null;
        var pila = document.elementsFromPoint ? document.elementsFromPoint(e.clientX, e.clientY) : [];
        for (var i = 0; i < pila.length && !el; i++) if (pila[i].tagName === 'IMG' || fondoDe(pila[i])) el = pila[i];
        if (!el) return;
      }
    }
    var r = el.getBoundingClientRect();
    if (!r.width || !r.height) return;
    try { window.parent.postMessage({ tipo: 'imagen_caja', ancho: Math.round(r.width), alto: Math.round(r.height) }, '*'); } catch (x) { /* sin padre */ }
  }, true);
})();`
