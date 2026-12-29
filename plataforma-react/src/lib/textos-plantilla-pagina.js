/* Textos propios de la plantilla que una persona cambió en UN recurso («Siguiente», «Secciones consultadas»…). Corre DENTRO de la página del recurso.
 * El MISMO código está en el servicio de plantillas (src/textos_plantilla.mjs): la vista previa y lo publicado deben verse igual. Si cambia aquí, cambia allá.
 * cambios: { clave: texto nuevo }. La clave es el texto original sin espacios de más y con cada número como «#» («# de # consultadas»): así vale para un
 * contador en cualquier momento, y los números los sigue poniendo la plantilla. Vigila la página porque muchos textos aparecen después (mensajes, pasos). */
function praxiaTextos(cambios) {
  var NUM = /\d+(?:[.,]\d+)*/g, ATR = ['aria-label', 'title', 'placeholder'], SALTA = /^(SCRIPT|STYLE|TEMPLATE|NOSCRIPT|TEXTAREA|TITLE)$/;
  var textos = Object.assign({}, cambios), nodos = new WeakMap(), atributos = new WeakMap();
  function limpio(t) { return String(t == null ? '' : t).replace(/\s+/g, ' ').trim(); }
  function clave(t) { return limpio(t).replace(NUM, '#'); }
  function nuevo(original) {
    var t = limpio(original), k = clave(t); if (!k || !Object.prototype.hasOwnProperty.call(textos, k)) return null;
    var n = t.match(NUM) || [], i = 0;
    return String(textos[k]).replace(/#/g, function () { var x = n[i++]; return x == null ? '' : x; });
  }
  function suyo(n) { var r = nodos.get(n); return r && r.puesto === n.nodeValue ? r.original : n.nodeValue; }
  // Título animado palabra por palabra (<span class="w"> por cada una): se lee y se cambia como una sola frase.
  function palabras(n) {
    var w = n.parentElement && n.parentElement.closest('.w'), l = [];
    if (w) Array.prototype.forEach.call(w.parentElement.children, function (x) {
      if (!x.classList.contains('w')) return;
      var t = document.createTreeWalker(x, 4, null), a = t.nextNode(); if (a && !t.nextNode()) l.push(a);
    });
    return l.length > 1 && l.indexOf(n) >= 0 ? l : null;
  }
  function original(n) { var l = palabras(n); return l ? l.map(suyo).join(' ') : suyo(n); }
  function poner(n, de, x) {
    if (x === de) nodos.delete(n); else nodos.set(n, { original: de, puesto: x });
    if (x !== n.nodeValue) n.nodeValue = x;
  }
  function nodo(n) {
    var p = n.parentElement; if (!p || SALTA.test(p.tagName) || p.closest('[id^="praxia-editor"]')) return;
    var l = palabras(n);
    if (l) {   // las palabras de más van en la última; las que sobran quedan vacías
      var des = l.map(suyo), f = nuevo(des.join(' ')), ps = f === null ? des : f.split(' ');
      l.forEach(function (a, i) { poner(a, des[i], f !== null && i === l.length - 1 ? ps.slice(i).join(' ') : ps[i] || ''); });
      return;
    }
    var de = suyo(n), t = nuevo(de); poner(n, de, t === null ? de : /^\s*/.exec(de)[0] + t + /\s*$/.exec(de)[0]);
  }
  function elemento(e) {
    if (e.closest('[id^="praxia-editor"]')) return;
    var r = atributos.get(e) || {}, hay = false;
    ATR.forEach(function (a) {
      var v = e.getAttribute(a); if (v === null) return;
      var de = r[a] && r[a].puesto === v ? r[a].original : v, t = nuevo(de), x = t === null || t === '' ? de : t;
      if (x === de) delete r[a]; else { r[a] = { original: de, puesto: x }; hay = true; }
      if (x !== v) e.setAttribute(a, x);
    });
    if (hay) atributos.set(e, r); else atributos.delete(e);
  }
  function recorrer(raiz) {
    if (raiz.nodeType === 3) { nodo(raiz); return; }
    if (raiz.nodeType !== 1) return;
    elemento(raiz);
    var w = document.createTreeWalker(raiz, 5, null);   // 5 = elementos y textos
    for (var n = w.nextNode(); n; n = w.nextNode()) { if (n.nodeType === 3) nodo(n); else elemento(n); }
  }
  function todo() { recorrer(document.documentElement); }
  todo();
  new MutationObserver(function (l) {
    l.forEach(function (m) {
      if (m.type === 'characterData') nodo(m.target);
      else if (m.type === 'attributes') elemento(m.target);
      else Array.prototype.forEach.call(m.addedNodes, recorrer);
    });
  }).observe(document, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATR });
  return {
    clave: clave, original: original,
    cambiar: function (k, v) { if (v === null || v === k) delete textos[k]; else textos[k] = v; todo(); }
  };
}
