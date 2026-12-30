/* Editor de textos por clic para las plantillas HTML de Praxia (módulo autónomo, sin dependencias).
 *
 * Se inyecta DENTRO de la página de la plantilla ya pintada (iframe srcdoc propio de Praxia). Con el modo de edición activo, al hacer clic en un texto
 * que viene del JSON de contenido se abre un cuadro para editarlo; al aplicar avisa a la página padre por postMessage. No modifica la plantilla:
 * asocia lo que se ve con el campo del JSON de dos maneras: (1) MAPA EXACTO por marcas: la pantalla padre pinta una vez la plantilla en un iframe oculto con
 * el contenido «marcado» (cada texto editable lleva delante un centinela invisible de caracteres de ancho cero que codifica su índice; ver marcar y mapear),
 * recorre el DOM y envía el mapa { ruta, camino DOM, nodo de texto o atributo }; (2) respaldo: comparar textos (igualdad y contención, sin tildes ni
 * mayúsculas ni signos) para lo que el mapa no cubre o cuando el mapa ya no coincide con el DOM (plantillas que repintan pestañas/diapositivas).
 *
 * Uso (dentro del iframe, después de pintar la plantilla):
 *   PraxiaEditor.iniciar({ contenido: <objeto JSON final>, activo: false });   // activo: modo de edición al arrancar
 *     restaurar: { puntos, clics } | null   (lo que mandó «posicion»): vuelve a bajar hasta donde estaba y a abrir las pestañas/acordeones abiertos
 *
 * Salir del cuadro (otro clic, apagar el modo, confirmar_caja) APLICA lo escrito; solo Esc y «Cancelar» lo descartan.
 * Los botones y pestañas de la plantilla funcionan con el modo encendido: su texto se edita con el lápiz que aparece al pasar por encima.
 *
 * Mensajes del iframe al padre (event.data), todos con fuente: 'praxia-editor':
 *   { tipo: 'listo', campos: [...] }                                   al iniciar (lista de respaldo, ver listaCampos)
 *   { tipo: 'campo', ruta, valor, anterior, parchado, ambiguo, origen } cambió un texto (parchado: ya se cambió en pantalla; si es false, recargar con el JSON nuevo)
 *        origen: 'caja' (se aplicó desde el cuadro) o 'panel' (respuesta a un 'actualizar' del padre)
 *   { tipo: 'sin_campo', texto }                                       clic en un texto que no se pudo asociar a un campo
 *   { tipo: 'lista', campos: [...] }                                   respuesta a { tipo: 'lista' } (y se reenvía sola cuando llega el mapa)
 *        cada campo: { ruta, etiqueta (legible), seccion (primer nivel de la ruta), valor, largo, enPantalla, mapeado }
 *        enPantalla: hay un elemento visible con ese texto (por mapa o, si no hay, por comparación de textos); mapeado: tiene entrada exacta en el mapa
 *   { tipo: 'resaltado', ruta, encontrado }                            respuesta a { tipo: 'resaltar' }
 *   { tipo: 'mapa', entradas: [...], error }                           (solo del iframe oculto de marcas; el padre lo reenvía al visible)
 * Todos los mensajes del iframe llevan además `token`: el identificador de pintado que el padre puso en iniciar({ token }) o mapear({ token }); el padre
 * ignora los que no son del pintado vigente (un srcdoc anterior puede seguir enviando mensajes un instante).
 *   { tipo: 'edicion', abierta, ruta, valor, cambio }                  al abrir el cuadro y en cada tecla (cambio: difiere de lo que tenía al abrirse); al cerrarlo solo { abierta: false }
 *   { tipo: 'posicion', puntos: [{ camino, x, y }], clics: [camino] }  hasta dónde bajó (camino null = el documento) y qué controles pulsó la persona
 *   { tipo: 'repintar' }                                               tras un cambio, la plantilla sigue mostrando en otro lugar el texto viejo: hay que volver a pintar
 *   { tipo: 'deshacer' }                                               Ctrl/Cmd+Z en la vista con el cuadro cerrado
 * Mensajes del padre al iframe (event.source debe ser window.parent):
 *   { fuente: 'praxia-editor', tipo: 'modo', activo: true|false }
 *   { fuente: 'praxia-editor', tipo: 'actualizar', ruta, valor }       cambia un campo (por ejemplo desde un formulario de respaldo)
 *   { fuente: 'praxia-editor', tipo: 'lista' }                         pide la lista de campos
 *   { fuente: 'praxia-editor', tipo: 'resaltar', ruta }                hace scroll y resalta en la vista el elemento de ese campo si está visible
 *   { fuente: 'praxia-editor', tipo: 'mapa', entradas: [...] }         mapa exacto calculado por el iframe oculto (lo envía el padre)
 *   { fuente: 'praxia-editor', tipo: 'confirmar_caja' }                aplica lo escrito en el cuadro (si cambió) y lo cierra
 *   { fuente: 'praxia-editor', tipo: 'cancelar_caja' }                 cierra el cuadro sin aplicar
 * Iframe oculto de marcas: PraxiaEditor.marcar(contenido) → { contenido: copia marcada, rutas: [...] } (se usa en el padre) y
 *   PraxiaEditor.mapear({ rutas }) dentro de la página marcada (espera a que la plantilla termine de pintar y envía { tipo: 'mapa' }).
 * Panel «Todos los textos» (padre): usar 'lista' para pintar los campos, 'actualizar' para editar, 'resaltar' al pasar el cursor o enfocar un campo.
 */
(function (global) {
  'use strict';
  var FUENTE = 'praxia-editor';
  // Datos internos que nunca son texto del guion (por nombre de clave), y claves que a veces son un valor cerrado y a veces texto (se decide por contenido).
  var INTERNOS = /^(icono|id|codigo|variante|plantilla|nombre_plantilla|altura|nivel|imagen_url|url|enlace|color|colores)$/;
  var SEGUN_CONTENIDO = /^(encabezado|nombre|tipo)$/;
  var RE_ENLACE = /^(?:[a-z][a-z0-9+.-]*:\/\/|\/\/|data:|mailto:)/i, RE_COLOR = /^(?:#[0-9a-f]{3,8}|(?:rgb|hsl)a?\(.*\))$/i;
  // Textos del encabezado de la plantilla: claves de primer nivel (rótulo «INFOGRAFÍA», título, subtema, instrucción…). Siempre editables aunque tengan una sola palabra.
  var ENCABEZADO = /^(titulo|subtitulo|subtema|kicker|tipo|tipo_recurso|encabezado|rotulo|instruccion|instrucciones|indicacion|descripcion|intro|unidad)$/;
  // Claves que no son texto aunque estén vacías (misma regla de imágenes/enlaces/colores de las listas): URL, src, imagen, color, href…
  var RE_CLAVE_NO_TEXTO = /(^|_)(url|src|imagen|image|href|link|enlace|color|colores|fondo|icono|id|codigo)$|(Url|Src|Href|Color)$/i;
  function esEncabezado(ruta) { return ENCABEZADO.test(ruta); }
  function esEditable(ruta, v) {
    var m = /([^.\[\]]+)(?:\[\d+\])*$/.exec(ruta), clave = m ? m[1] : '', t = String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
    // Vacío: es un texto que se dejó en blanco solo si la ruta es de texto (no URL/imagen/enlace/color/id/valor cerrado); así sigue en el panel para volver a escribirlo.
    if (t === '') return !INTERNOS.test(clave) && !RE_CLAVE_NO_TEXTO.test(clave) && !/(^|\.)meta(\.|\[|$)/.test(ruta) && (esEncabezado(ruta) ? clave !== 'tipo' : !SEGUN_CONTENIDO.test(clave));
    if (esEncabezado(ruta)) return /\p{L}/u.test(t) && !RE_ENLACE.test(t) && !RE_COLOR.test(t);
    if (t.length < 2 || /^np_[0-9]+$/.test(t) || INTERNOS.test(clave) || RE_ENLACE.test(t) || RE_COLOR.test(t)) return false;
    if (SEGUN_CONTENIDO.test(clave)) return t.split(' ').length >= 2 && /\p{L}{2}/u.test(t);   // valor cerrado («tipo»: «reto») no; texto del guion (≥2 palabras) sí
    return true;
  }
  // ---------- textos propios de la plantilla (textos-plantilla.js) ----------
  // Lo que se ve y no viene del contenido lo escribió la plantilla: se cambia solo en este recurso. Para el editor es un campo más, con la ruta PRE + original.
  var PRE = 'textos_plantilla:', RAIZ = 'textos_plantilla';
  function esFija(ruta) { return String(ruta).indexOf(PRE) === 0; }
  function cambiados() { return est.contenido[RAIZ] || {}; }
  function leerFijo(ruta) { var k = ruta.slice(PRE.length), t = cambiados(); return Object.prototype.hasOwnProperty.call(t, k) ? t[k] : k; }
  function ponerFijo(ruta, v) {
    var k = ruta.slice(PRE.length), t = Object.assign({}, cambiados());
    if (v === k) delete t[k]; else t[k] = v;
    if (Object.keys(t).length) est.contenido[RAIZ] = t; else delete est.contenido[RAIZ];
    global.__praxiaTextos.cambiar(k, v);
  }
  function enFuente(t) {                          // ¿la plantilla trae ese texto, como palabras completas? Sin mirar mayúsculas: a veces las pone al pintar
    t = t.toLowerCase();
    for (var i = est.fuente.indexOf(t); i >= 0; i = est.fuente.indexOf(t, i + 1)) {
      if (!/\p{L}/u.test(est.fuente.charAt(i - 1)) && !/\p{L}/u.test(est.fuente.charAt(i + t.length))) return true;
    }
    return false;
  }
  // La clave de un nodo de texto de la plantilla, o null. suyos: nodos que el mapa ya asoció con un campo del contenido.
  function fijo(n, suyos) {
    var p = n.parentElement, tx = global.__praxiaTextos;
    if (!est.fuente || !tx || !p || /^(SCRIPT|STYLE|TEMPLATE|NOSCRIPT|TEXTAREA)$/.test(p.tagName) || p.closest(PROPIO) || suyos.indexOf(n) >= 0) return null;
    var o = norm(tx.original(n)); if (o.length < 2 || o.length > 300 || o.indexOf('#') >= 0) return null;
    var k = tx.clave(o);
    if (Object.prototype.hasOwnProperty.call(cambiados(), k)) return k;
    if (est.hojas.some(function (h) { return h.plano === plano(o); })) return null;   // un texto del contenido manda
    for (var a = p, i = 0; a && i < 3 && a !== document.body; a = a.parentElement, i++) {   // una palabra resaltada dentro de un párrafo del contenido también es del contenido
      var q = plano(a.textContent); if (q.length > plano(o).length + 8 && q.length < 3000 && est.hojas.some(function (h) { return h.plano.indexOf(q) >= 0; })) return null;
    }
    if (est.fijos[k] === undefined) {
      var trozos = k.replace(/ [IVX]{1,4}$/, ' ').split(/[#:;·•|–—.,()%\/…]+/).map(norm)   /* «Tema IV»: el número lo pone la plantilla aparte */.filter(function (x) { return /\p{L}/u.test(x); });
      est.fijos[k] = trozos.some(function (x) { return x.length > 1; }) && trozos.every(enFuente);
    }
    return est.fijos[k] && !k.split(/[#:;·•|–—.,()%\/…]+/).some(function (x) { var q = plano(x); return q.length > 3 && est.hojas.some(function (h) { return h.plano === q; }); }) ? k : null;
  }
  function nodosMapeados() { est.mapa.forEach(enlazar); return est.mapa.filter(function (x) { return x.ok && x.nd; }).map(function (x) { return x.nd; }); }
  function textosDentro(a) { var w = document.createTreeWalker(a, NodeFilter.SHOW_TEXT, null), l = []; for (var n = w.nextNode(); n; n = w.nextNode()) if (norm(n.nodeValue)) l.push(n); return l; }
  function campoFijo(k) { var r = PRE + k; return { ruta: r, valor: leerFijo(r), plano: plano(leerFijo(r)) }; }
  function resolverFijo(el, ev) {
    if (!est.fuente || !el || el.nodeType !== 1 || el.closest(PROPIO)) return null;
    var l = Array.prototype.filter.call(el.childNodes, function (n) { return n.nodeType === 3 && norm(n.nodeValue); }), suyos = nodosMapeados(), n = l[0];
    if (!l.length && el.querySelector(':scope > .w')) l = textosDentro(el).slice(0, 1);   // título palabra por palabra
    else if (!l.length && el.childElementCount && el.childElementCount < 6) { l = textosDentro(el); if (l.length !== 1) return null; n = l[0]; }   // botón con ícono y letrero
    if (!n) return null;
    if (l.length > 1 && ev && document.caretRangeFromPoint) { var rg = document.caretRangeFromPoint(ev.clientX, ev.clientY); if (rg && l.indexOf(rg.startContainer) >= 0) n = rg.startContainer; }
    var k = fijo(n, suyos); if (k === null) return null;
    var w = n.parentElement.closest('.w');
    return { elemento: w ? w.parentElement : n.parentElement, hoja: campoFijo(k), tipo: 'plantilla', ambiguo: false };
  }
  function listaFijos() {
    if (!est.fuente || !global.__praxiaTextos) return [];
    var vistos = {}, suyos = nodosMapeados(), orden = [];
    textosDentro(document.body).forEach(function (n) {
      var k = fijo(n, suyos); if (k === null) return;
      if (!(k in vistos)) { vistos[k] = false; orden.push(k); }
      if (!vistos[k] && visible(n.parentElement)) vistos[k] = true;
    });
    // Los que todavía no salen (mensajes, avisos) y los cambiados que no están ahora en la página.
    Object.keys(cambiados()).concat(est.sueltos).forEach(function (k) { if (!(k in vistos) && !est.hojas.some(function (h) { return h.plano === plano(k); })) { vistos[k] = null; orden.push(k); } });
    return orden.map(function (k) {
      return { ruta: PRE + k, etiqueta: k, seccion: vistos[k] === null ? 'De la plantilla: salen al usar el recurso' : 'De la plantilla', valor: leerFijo(PRE + k), largo: false, enPantalla: vistos[k] === true, mapeado: true, original: k };
    });
  }
  var est = { fuente: '', sueltos: [], fijos: {}, mapa: [], imagenes: [], contenido: {}, hojas: [], activo: false, elemento: null, hoja: null, resalte: null, caja: null, listo: false, token: '',
    inicial: '', lapiz: null, lapizRes: null, imgCursor: null, puntos: [], clics: [], muchos: false, restaurando: false, ultimoLabel: null, viejos: [], vigia: null, tViejo: 0 };
  var PROPIO = '#praxia-editor-caja,#praxia-editor-lapiz';
  var CONTROLES = 'button,summary,select,input,textarea,option,label,[role="tab"],[role="button"],[role="switch"],[role="checkbox"],[role="radio"],[role="option"],[role="menuitem"],[aria-expanded],[aria-controls],[onclick]';
  // Controles que no se repiten al restaurar: harían sonar, descargar o imprimir algo sin que nadie lo pida.
  var RE_NO_REPETIR = /escuch|audio|voz|reproduc|sonido|play|descarg|imprim|print|pdf|compart|pantalla completa|fullscreen/i;

  function norm(s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); }
  function plano(s) { return norm(s).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ''); }
  function palabras(s) { return norm(s).split(' ').filter(Boolean).length; }

  // ---------- hojas de texto del JSON ----------
  function recoger(v, ruta, salida) {
    if (typeof v === 'string') {
      if (esEditable(ruta, v)) salida.push({ ruta: ruta, valor: v, plano: plano(v) });
    } else if (Array.isArray(v)) { v.forEach(function (x, i) { recoger(x, ruta + '[' + i + ']', salida); }); }
    else if (v && typeof v === 'object') { Object.keys(v).forEach(function (k) { if (ruta || k !== RAIZ) recoger(v[k], ruta ? ruta + '.' + k : k, salida); }); }
    return salida;
  }
  function indexar() { est.hojas = recoger(est.contenido, '', []); }
  function leer(ruta) { if (esFija(ruta)) return leerFijo(ruta); return ruta.replace(/\[(\d+)\]/g, '.$1').split('.').filter(Boolean).reduce(function (a, k) { return a == null ? a : a[k]; }, est.contenido); }
  function poner(ruta, valor) {
    var ks = ruta.replace(/\[(\d+)\]/g, '.$1').split('.').filter(Boolean), a = est.contenido;
    for (var i = 0; i < ks.length - 1; i++) { a = a[ks[i]]; if (a == null) return false; }
    a[ks[ks.length - 1]] = valor; return true;
  }

  // ---------- asociar un texto visible con su campo ----------
  function buscarCampo(texto) {
    var p = plano(texto);
    if (p.length < 2) return null;
    var iguales = est.hojas.filter(function (h) { return h.plano === p; });
    if (iguales.length) return { hoja: iguales[0], tipo: 'exacto', ambiguo: iguales.length > 1, iguales: iguales };
    var dentro = est.hojas.filter(function (h) { return h.plano.length >= 10 && p.indexOf(h.plano) >= 0 && h.plano.length >= p.length * 0.6; });   // el texto de la página envuelve al valor (y el valor es la mayor parte de él: un grupo grande con muchos textos no es el campo)
    if (dentro.length) { dentro.sort(function (a, b) { return b.plano.length - a.plano.length; }); return { hoja: dentro[0], tipo: 'contiene', ambiguo: false }; }
    return null;
  }
  function buscarExacto(texto) {
    var p = plano(texto); if (p.length < 2 || p.length > 20000) return null;
    var iguales = est.hojas.filter(function (h) { return h.plano === p; });
    return iguales.length ? { hoja: iguales[0], tipo: 'exacto', ambiguo: iguales.length > 1 } : null;
  }
  function textoPropio(el) { return norm(Array.prototype.filter.call(el.childNodes, function (n) { return n.nodeType === 3; }).map(function (n) { return n.textContent; }).join(' ')); }
  // ---------- mapa exacto (marcas) ----------
  var DIG = ['\u200B', '\u200C', '\u200D'], RE_MARCA = /\u2060([\u200B\u200C\u200D]+)\u2060/g, ATRIBUTOS = ['alt', 'title', 'aria-label', 'placeholder', 'value'];
  function centinela(i) { var d = ''; do { d = DIG[i % 3] + d; i = Math.floor(i / 3); } while (i > 0); return '\u2060' + d + '\u2060'; }
  function decodificar(d) { var n = 0; for (var i = 0; i < d.length; i++) n = n * 3 + DIG.indexOf(d.charAt(i)); return n; }
  // Copia del contenido con un centinela invisible delante de cada texto editable. rutas[i] es la ruta del centinela i.
  function marcar(contenido) {
    var rutas = [];
    function ir(v, ruta) {
      if (typeof v === 'string') { if (v.trim() !== '' && esEditable(ruta, v)) { rutas.push(ruta); return centinela(rutas.length - 1) + v; } return v; }
      if (Array.isArray(v)) return v.map(function (x, i) { return ir(x, ruta + '[' + i + ']'); });
      if (v && typeof v === 'object') { var o = {}; Object.keys(v).forEach(function (k) { if (ruta || k !== RAIZ) o[k] = ir(v[k], ruta ? ruta + '.' + k : k); }); return o; }
      return v;
    }
    return { contenido: ir(contenido, ''), rutas: rutas };
  }
  // Los hijos sin los elementos del editor (que pueden estar en <body> o dentro de una ventana de la plantilla): así no corren las posiciones.
  function hijos(a) { return est.caja && est.caja.parentElement === a ? Array.prototype.filter.call(a.children, function (h) { return h !== est.caja && h !== est.lapiz && h !== est.resalte; }) : a.children; }
  function caminoDe(el) { var c = []; for (var a = el; a && a !== document.body; a = a.parentElement) { if (!a.parentElement) return null; c.unshift(Array.prototype.indexOf.call(hijos(a.parentElement), a)); } return c; }
  // En la página marcada: recorre el DOM ya pintado y envía el mapa. Si la plantilla dio error de JS no hay mapa (el visible usa el respaldo por texto).
  function mapear(op) {
    var rutas = (op && op.rutas) || [], hecho = false;
    est.token = (op && typeof op.token === 'string') ? op.token : '';
    function recorrer() {
      var ent = [], w = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, null);
      for (var n = w.nextNode(); n; n = w.nextNode()) {
        var host = n.nodeType === 3 ? n.parentElement : n;
        if (!host || /^(SCRIPT|STYLE|TEMPLATE|NOSCRIPT)$/.test(host.tagName)) continue;
        var camino = caminoDe(host); if (!camino) continue;
        if (n.nodeType === 3) {
          var t = n.nodeValue, m, quitado = 0, nodo = Array.prototype.indexOf.call(host.childNodes, n); RE_MARCA.lastIndex = 0;
          while ((m = RE_MARCA.exec(t))) { var r = rutas[decodificar(m[1])]; if (r) ent.push({ ruta: r, camino: camino, nodo: nodo, attr: null, desde: m.index - quitado }); quitado += m[0].length; }
        } else {
          for (var i = 0; i < ATRIBUTOS.length; i++) {
            var v = n.getAttribute(ATRIBUTOS[i]); RE_MARCA.lastIndex = 0; var m2 = v ? RE_MARCA.exec(v) : null;
            if (m2 && rutas[decodificar(m2[1])]) ent.push({ ruta: rutas[decodificar(m2[1])], camino: camino, nodo: -1, attr: ATRIBUTOS[i], desde: 0 });
          }
        }
      }
      return ent;
    }
    function fin() {
      if (hecho) return; hecho = true;
      var error = !!(global.__praxiaErr > 0), ent = [];
      if (!error) { try { ent = recorrer(); } catch (e) { error = true; } }
      emitir({ tipo: 'mapa', error: error, entradas: ent.slice(0, 5000) });
    }
    function esperar() {                       // espera a que la plantilla termine de pintar: DOM quieto 350 ms (máximo 4 s)
      var t = setTimeout(fin, 600), mo = global.MutationObserver ? new MutationObserver(function () { clearTimeout(t); t = setTimeout(fin, 350); }) : null;
      if (mo) mo.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true });
    }
    setTimeout(fin, 4000);                     // tope de 4 s: corre aunque nunca llegue «load»
    if (document.readyState === 'complete') esperar(); else global.addEventListener('load', esperar);
  }
  function hojaDe(ruta) { for (var i = 0; i < est.hojas.length; i++) if (est.hojas[i].ruta === ruta) return est.hojas[i]; return null; }
  function enlazar(en) {                         // resuelve el elemento/nodo de la entrada en el DOM actual y comprueba que sigue siendo ese texto
    var a = document.body, h = hojaDe(en.ruta);
    en.ok = false; en.el = null; en.nd = null;
    for (var i = 0; a && i < en.camino.length; i++) a = hijos(a)[en.camino[i]];
    if (!a || !h) return false;
    en.el = a;
    var p = plano(h.valor).slice(0, 12), actual;
    if (en.attr) actual = a.getAttribute(en.attr); else { en.nd = a.childNodes[en.nodo]; actual = en.nd && en.nd.nodeType === 3 ? en.nd.nodeValue : null; }
    if (actual == null) return false;
    en.ok = p.length < 2 || plano(actual).indexOf(p) >= 0;
    return en.ok;
  }
  // Un nombre para lectores de pantalla (aria-label…) en un contenedor no es el texto que se ve dentro: solo vale en un control o si el elemento no tiene texto o lo muestra.
  function seVe(en) { if (!en.attr || en.el.matches('button,a,summary,[role=button],[role=tab]')) return true; var t = plano(en.el.textContent), h = hojaDe(en.ruta); return !t || (!!h && !!h.plano && t.length <= h.plano.length + 40 && t.indexOf(h.plano) >= 0); }
  function resolverMapa(target, ev) {
    if (!est.mapa.length) return null;
    est.mapa.forEach(enlazar);
    for (var a = target; a && a !== document.body && a !== document.documentElement; a = a.parentElement) {
      if (a.closest && a.closest(PROPIO)) return null;
      var aqui = est.mapa.filter(function (en) { return en.ok && en.el === a && seVe(en); });
      if (!aqui.length) continue;
      aqui.sort(function (x, y) { return (x.attr ? 1 : 0) - (y.attr ? 1 : 0); });
      var en = aqui[0];
      if (ev && aqui.length > 1 && document.caretRangeFromPoint) {      // varios campos en el mismo nodo de texto: el más cercano al clic
        var rg = document.caretRangeFromPoint(ev.clientX, ev.clientY);
        if (rg) { var mismos = aqui.filter(function (x) { return x.nd === rg.startContainer; }); mismos.forEach(function (x) { if (x.desde <= rg.startOffset) en = x; }); if (mismos.length && mismos.indexOf(en) < 0) en = mismos[0]; }
      }
      return { elemento: a, hoja: hojaDe(en.ruta), tipo: 'mapa', ambiguo: false, entrada: en };
    }
    return null;
  }
  function parcharEntrada(en, anterior, nuevo) {   // cambia solo la parte del valor dentro del nodo (conserva numeración/etiquetas que agregó la plantilla)
    try {
      if (!enlazar(en)) return false;
      var texto = String(nuevo);
      if (en.attr) { en.el.setAttribute(en.attr, texto); return true; }
      var t = en.nd.nodeValue, i = t.indexOf(anterior);
      if (anterior === '' && norm(t) !== '') return false;   // campo que estaba vacío: solo se parcha un nodo vacío; si no, se repinta
      if (i < 0) { if (norm(t) !== norm(anterior)) return false; en.nd.nodeValue = texto; return true; }
      en.nd.nodeValue = t.slice(0, i) + texto + t.slice(i + anterior.length);
      var delta = texto.length - anterior.length;
      est.mapa.forEach(function (x) { if (x !== en && x.camino.join() === en.camino.join() && x.nodo === en.nodo && x.desde > en.desde) x.desde += delta; });
      return true;
    } catch (e) { return false; }
  }
  function recibirMapa(entradas) {
    est.mapa = (Array.isArray(entradas) ? entradas : []).filter(function (x) { return x && typeof x.ruta === 'string' && Array.isArray(x.camino); })
      .map(function (x) { return { ruta: x.ruta, camino: x.camino.map(Number), nodo: Number(x.nodo), attr: typeof x.attr === 'string' ? x.attr : null, desde: Number(x.desde) || 0 }; });
    emitir({ tipo: 'lista', campos: listaCampos() });
  }
  function visible(el) {
    try { return !!(el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden'); } catch (e) { return false; }
  }
  function elementoDe(ruta) {                      // elemento visible del campo: por mapa y, si no, por comparación de textos
    if (esFija(ruta)) {
      var suyos = nodosMapeados(), de = textosDentro(document.body).filter(function (n) { return visible(n.parentElement) && PRE + fijo(n, suyos) === ruta; })[0];
      return de ? de.parentElement : null;
    }
    est.mapa.forEach(enlazar);
    var cand = est.mapa.filter(function (x) { return x.ok && x.ruta === ruta && seVe(x); }).map(function (x) { return x.el; });
    if (!cand.length) {
      var h = hojaDe(ruta), todos = document.body.querySelectorAll('*');
      for (var i = 0; h && i < todos.length; i++) {
        var e = todos[i]; if (/^(SCRIPT|STYLE)$/.test(e.tagName) || e.closest(PROPIO)) continue;
        var pr = textoPropio(e), r = pr ? buscarCampo(pr) : null;
        if (!r && pr && h.plano.indexOf(plano(pr)) >= 0) { r = resolverPartes(e); if (r) e = r.elemento; }
        if (r && r.hoja.ruta === ruta) cand.push(e);
      }
    }
    for (var j = 0; j < cand.length; j++) if (visible(cand[j])) return cand[j];
    return null;
  }
  function resaltarRuta(ruta) {
    var el = elementoDe(ruta);
    if (el) { try { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) { el.scrollIntoView(); } if (!est.elemento) { resaltar(el); clearTimeout(est.tResalte); est.tResalte = setTimeout(function () { if (!est.elemento) resaltar(null); }, 2500); } }
    emitir({ tipo: 'resaltado', ruta: ruta, encontrado: !!el });
  }

  // Texto que la plantilla reparte en varios elementos (párrafos, etiquetas, pasos): el campo es aquel cuyos pedazos forman la mayor parte del bloque.
  // Vale el bloque más pequeño alrededor del clic en el que aparece casi todo el campo; se edita el campo entero.
  function pedazos(a, menos) {
    var w = document.createTreeWalker(a, NodeFilter.SHOW_TEXT, null), l = [];
    for (var n = w.nextNode(); n; n = w.nextNode()) {
      var h = n.parentElement; if (!h || /^(SCRIPT|STYLE|TEMPLATE|NOSCRIPT)$/.test(h.tagName) || h.closest(PROPIO) || h === menos) continue;
      var p = plano(n.nodeValue); if (p) l.push(p);
    }
    return l;
  }
  // Un rótulo fijo («Caso», «Ejemplo») cuya palabra también está en el texto no es un pedazo: los demás elementos ya muestran esa parte.
  function esRotulo(p, h, a, el) {
    var queda = h.plano;
    pedazos(a, el).sort(function (x, y) { return y.length - x.length; }).forEach(function (x) { queda = queda.replace(x, '|'); });
    return queda.indexOf(p) < 0;
  }
  function resolverPartes(el) {
    var p = plano(textoPropio(el)), cand = est.hojas.filter(function (h) { return h.plano.length >= 25 && (!p || h.plano.indexOf(p) >= 0); });
    if (!cand.length || p.length === 1) return null;
    var minimo = p ? 0.7 : 0.9;                  // clic en el espacio entre pedazos: solo si el bloque es claramente ese campo
    for (var i = 0, a = el; a && a !== document.body && i < 8; i++, a = a.parentElement) {
      if (a.closest(PROPIO)) return null;
      if (a.textContent.length > 20000) return null;
      var l = pedazos(a), total = l.reduce(function (s, x) { return s + x.length; }, 0), mejor = null, cubre = 0, empate = false;
      if (l.length < 2) continue;
      cand.forEach(function (h) {
        var c = l.reduce(function (s, x) { return s + (h.plano.indexOf(x) >= 0 ? x.length : 0); }, 0);
        if (c < h.plano.length * minimo || c < total * minimo) return;
        if (c > cubre) { mejor = h; cubre = c; empate = false; } else if (c === cubre) empate = true;
      });
      if (mejor && p && esRotulo(p, mejor, a, el)) return null;
      if (mejor) return { elemento: a, hoja: mejor, tipo: 'partes', ambiguo: empate };
    }
    return null;
  }
  // Un botón cuyos letreros no reciben el clic: el texto que está bajo el cursor.
  function bajoElCursor(el, ev) {
    if (!ev || !el || !el.matches || !el.matches('button,a,summary,[role=button],[role=tab]')) return el;
    var l = textosDentro(el); if (l.length < 2 || l.length > 60) return el;
    for (var i = 0; i < l.length; i++) {
      var g = document.createRange(); g.selectNodeContents(l[i]);
      if (visible(l[i].parentElement) && Array.prototype.some.call(g.getClientRects(), function (r) { return ev.clientX >= r.left - 2 && ev.clientX <= r.right + 2 && ev.clientY >= r.top - 2 && ev.clientY <= r.bottom + 2; })) return l[i].parentElement;
    }
    return el;
  }
  function resolver(el, ev) {
    el = bajoElCursor(el, ev);
    var deLaPlantilla = resolverFijo(el, ev); if (deLaPlantilla) return deLaPlantilla;
    var viaMapa = resolverMapa(el, ev); if (viaMapa) return viaMapa;
    for (var i = 0, a = el; a && a !== document.body && i < 6; i++, a = a.parentElement) {
      if (a.closest && a.closest(PROPIO)) return null;
      var r = null, propio = textoPropio(a);
      if (propio) r = buscarCampo(propio);
      if (!r) r = buscarExacto(a.textContent);   // contenedor: solo si su texto completo ES el campo (nunca un grupo que contiene varios textos)
      if (r && r.ambiguo && r.iguales) {      // el mismo texto está en varios campos: se elige por el orden de aparición en la página (el JSON y la página suelen seguir el mismo orden)
        var mismos = Array.prototype.filter.call(document.body.querySelectorAll('*'), function (e) { return plano(textoPropio(e)) === plano(propio); });
        var k = mismos.indexOf(a); if (k >= 0 && k < r.iguales.length) r = { hoja: r.iguales[k], tipo: 'exacto', ambiguo: mismos.length !== r.iguales.length };
      }
      if (r) return { elemento: a, hoja: r.hoja, tipo: r.tipo, ambiguo: r.ambiguo };
    }
    return resolverPartes(el) || resolverComienzo(el) || resolverTrozo(el);
  }
  // Un trozo de un texto más largo (una frase suelta, un resumen con «…», un párrafo con palabras resaltadas): vale si solo un campo lo contiene, y se edita el campo entero.
  function resolverTrozo(el) {
    var nodos = Array.prototype.filter.call(el.childNodes, function (n) { return n.nodeType === 3; }).map(function (n) { return n.nodeValue; }).sort(function (a, b) { return b.length - a.length; });
    if (!nodos.length || !norm(nodos.join(''))) return null;
    var l = [textoPropio(el), el.textContent].concat(nodos);
    for (var i = 0; i < l.length; i++) {
      var p = plano(l[i]); if (p.length < 20) continue;
      var h = est.hojas.filter(function (x) { return x.plano.indexOf(p) >= 0; });
      if (h.length) return h.length === 1 ? { elemento: el, hoja: h[0], tipo: 'trozo', ambiguo: false } : null;
    }
    return null;
  }
  // La plantilla muestra solo el comienzo del campo (una referencia sin su enlace, un título recortado): vale si un único campo empieza así.
  function resolverComienzo(el) {
    var p = plano(textoPropio(el)).replace(/[\s.…]+$/, ''); if (p.length < 20) return null;
    var l = est.hojas.filter(function (h) { return h.plano.indexOf(p) === 0; });
    return l.length === 1 ? { elemento: el, hoja: l[0], tipo: 'comienzo', ambiguo: false } : null;
  }

  // ---------- resalte y cuadro de edición ----------
  function css() {
    if (document.getElementById('praxia-editor-estilo')) return;
    var s = document.createElement('style'); s.id = 'praxia-editor-estilo';
    s.textContent = '#praxia-editor-resalte{position:fixed;inset:auto;margin:0;padding:0;overflow:visible;box-sizing:border-box;z-index:2147483646;pointer-events:none;border:2px dashed #00A6A0;border-radius:4px;background:rgba(0,166,160,.08);display:none}' +
      '#praxia-editor-caja{position:fixed;inset:auto;margin:0;height:auto;max-width:none;max-height:none;overflow:visible;text-align:left;z-index:2147483647;background:#fff;color:#142749;border:1px solid #C8C8C8;border-radius:8px;box-shadow:0 8px 28px rgba(0,0,0,.25);padding:10px;font:14px/1.4 system-ui,sans-serif;display:none}' +
      '#praxia-editor-caja small{display:block;color:#5b6b85;margin-bottom:6px;overflow-wrap:anywhere}' +
      '#praxia-editor-caja textarea{width:100%;box-sizing:border-box;min-height:90px;font:inherit;border:1px solid #9fb0c8;border-radius:6px;padding:8px;resize:vertical;outline:none;box-shadow:none}' +
      '#praxia-editor-caja textarea:focus{outline:none;box-shadow:none;border-color:#00665F}' +
      '#praxia-editor-caja .acciones{display:flex;gap:8px;justify-content:flex-end;margin-top:8px}' +
      '#praxia-editor-caja button{font:inherit;padding:6px 14px;border-radius:6px;border:1px solid #00665F;background:#fff;color:#00665F;cursor:pointer}' +
      '#praxia-editor-caja button.guardar{background:#00665F;color:#fff}' +
      '#praxia-editor-caja .acciones{flex-wrap:wrap}#praxia-editor-caja .original{margin-right:auto;padding-left:0!important;padding-right:0!important;border-color:transparent!important;background:none!important;white-space:nowrap;text-decoration:underline}#praxia-editor-caja .original[hidden]{display:none}' +
      '#praxia-editor-caja .ayuda{font-size:12px;color:#5b6b85;margin-top:4px}' +
      '#praxia-editor-lapiz{position:fixed;inset:auto;z-index:2147483647;display:none;align-items:center;justify-content:center;box-sizing:border-box;width:28px;height:28px;min-width:0;min-height:0;margin:0;padding:0;border:1px solid #fff;border-radius:6px;background:#00665F;color:#fff;box-shadow:0 2px 8px rgba(0,0,0,.3);cursor:pointer}' +
      '#praxia-editor-lapiz svg{width:16px;height:16px;fill:none;stroke:#fff;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}' +
      '#praxia-editor-caja button:focus-visible,#praxia-editor-lapiz:focus-visible{outline:3px solid #142749;outline-offset:2px}';
    document.head.appendChild(s);
  }
  function crearUI() {
    css();
    est.resalte = document.createElement('div'); est.resalte.id = 'praxia-editor-resalte'; document.body.appendChild(est.resalte);
    var c = document.createElement('div'); c.id = 'praxia-editor-caja'; c.setAttribute('role', 'dialog'); c.setAttribute('aria-label', 'Editar texto');
    c.innerHTML = '<small></small><textarea aria-label="Texto"></textarea><div class="ayuda">Ctrl + Enter aplica · Esc cancela</div><div class="acciones"><button type="button" class="original">Volver al original</button><button type="button" class="cancelar">Cancelar</button><button type="button" class="guardar" title="Cambia el texto en la vista. Para conservarlo use «Guardar cambios»">Aplicar</button></div>';
    document.body.appendChild(c); est.caja = c;
    c.querySelector('.cancelar').addEventListener('click', cerrar);
    c.querySelector('.guardar').addEventListener('click', guardar);
    c.querySelector('.original').addEventListener('click', function () { c.querySelector('textarea').value = est.hoja.hoja.ruta.slice(PRE.length); guardar(); });
    c.querySelector('textarea').addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); guardar(); }
    });
    c.querySelector('textarea').addEventListener('input', avisarEdicion);
    var l = document.createElement('button'); l.type = 'button'; l.id = 'praxia-editor-lapiz'; l.setAttribute('aria-label', 'Editar este texto'); l.title = 'Editar este texto';
    l.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>';
    document.body.appendChild(l); est.lapiz = l;
    // Dentro de una ventana, lo que se hace en el cuadro no debe llegarle a ella (se cerraría o cambiaría de pestaña).
    ['click', 'mousedown', 'pointerdown', 'keydown', 'keyup'].forEach(function (n) { [c, l].forEach(function (x) { x.addEventListener(n, function (e) { e.stopPropagation(); }); }); });
    l.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); var res = est.lapizRes; if (res && res.elemento.isConnected) abrir(res); else ocultarLapiz(); });
  }
  // Ventanas de la plantilla (<dialog> modal, popover, aria-modal, pantalla completa): lo que está fuera de ellas queda tapado y sin poder recibir el foco.
  // El editor se pasa DENTRO de la ventana del texto y se muestra como popover, para que no lo recorten ni lo muevan sus estilos; fuera de ellas vive en <body>.
  function ventanaDe(el) {
    for (var a = el; a && a !== document.body; a = a.parentElement) {
      if (a === document.fullscreenElement || (a.tagName === 'DIALOG' && a.open) || a.getAttribute('aria-modal') === 'true') return a;
      try { if (a.matches(':popover-open')) return a; } catch (e) { /* navegador sin popover */ }
    }
    return document.body;
  }
  function hospedar(el) {
    var v = ventanaDe(el); if (est.caja.parentElement === v) return;
    [est.resalte, est.lapiz, est.caja].forEach(function (x) { x.removeAttribute('popover'); v.appendChild(x); if (v !== document.body && x.showPopover) x.setAttribute('popover', 'manual'); });
  }
  function alFrente(x) {                          // vuelve a ponerlo encima: una ventana que se cierra y se abre otra vez lo taparía
    if (!x.hasAttribute('popover')) return;
    try { if (x.matches(':popover-open')) x.hidePopover(); x.showPopover(); } catch (e) { /* se queda como está */ }
  }
  function mostrarLapiz(res) { var otro = !est.lapizRes || est.lapizRes.elemento !== res.elemento; est.lapizRes = res; hospedar(res.elemento); if (otro) alFrente(est.lapiz); colocarLapiz(); }
  function ocultarLapiz() { est.lapizRes = null; if (est.lapiz) est.lapiz.style.display = 'none'; }
  function colocarLapiz() {                       // montado en la esquina superior derecha del resalte, solapándolo para llegar a él sin salirse
    var res = est.lapizRes; if (!res) return;
    var r = res.elemento.getBoundingClientRect();
    if (!res.elemento.isConnected || (!r.width && !r.height)) { ocultarLapiz(); return; }
    var ancho = document.documentElement.clientWidth || window.innerWidth, alto = document.documentElement.clientHeight || window.innerHeight;
    est.lapiz.style.left = Math.max(0, Math.min(r.right - 19, ancho - 28)) + 'px';
    est.lapiz.style.top = Math.max(0, Math.min(r.top - 11, alto - 28)) + 'px';
    est.lapiz.style.display = 'flex';
  }
  function resaltar(el) {
    if (est.lapizRes && est.lapizRes.elemento !== el) ocultarLapiz();
    if (!el) { est.resalte.style.display = 'none'; est.resalteEl = null; return; }
    hospedar(el); if (est.resalteEl !== el) alFrente(est.resalte);
    est.resalteEl = el;
    var r = el.getBoundingClientRect();
    est.resalte.style.cssText = 'display:block;left:' + (r.left - 3) + 'px;top:' + (r.top - 3) + 'px;width:' + (r.width + 6) + 'px;height:' + (r.height + 6) + 'px';
  }
  function colocarCaja() {                        // el cuadro va junto al elemento elegido; se recalcula al desplazar la página
    var c = est.caja, el = est.elemento; if (!c || !el) return;
    var r = el.getBoundingClientRect(), ancho = Math.min(Math.max(r.width, 320), window.innerWidth - 16);
    c.style.width = ancho + 'px';
    c.style.left = Math.max(8, Math.min(r.left, window.innerWidth - ancho - 8)) + 'px';
    var alto = c.offsetHeight, top = r.bottom + 8; if (top + alto > window.innerHeight - 8) top = Math.max(8, r.top - alto - 8);
    c.style.top = top + 'px';
  }
  function abrir(res) {
    if (est.elemento) guardar();
    ocultarLapiz(); quitarCursorImagen();
    est.elemento = res.elemento; est.hoja = res; resaltar(res.elemento);
    var c = est.caja;
    var fija = esFija(res.hoja.ruta);
    c.querySelector('small').textContent = fija ? 'Texto de la plantilla: cambia solo en este recurso.' + (res.hoja.ruta.indexOf('#') >= 0 ? ' El # es un número que pone la plantilla.' : '') : etiqueta(res.hoja.ruta) + (res.ambiguo ? ' (el mismo texto aparece en más de un campo)' : '');
    c.querySelector('.original').hidden = !fija || leerFijo(res.hoja.ruta) === res.hoja.ruta.slice(PRE.length);
    var ta = c.querySelector('textarea'); if (fija) ta.maxLength = 600; else ta.removeAttribute('maxlength'); ta.value = leer(res.hoja.ruta);
    est.inicial = ta.value;                      // ya normalizado por el navegador (\r\n → \n): así no cuenta como cambio
    c.style.display = 'block'; alFrente(c); colocarCaja(); ta.focus(); ta.select();
    avisarEdicion();
  }
  function avisarEdicion() {
    if (!est.hoja) return;
    var v = est.caja.querySelector('textarea').value;
    emitir({ tipo: 'edicion', abierta: true, ruta: est.hoja.hoja.ruta, valor: v, cambio: v !== est.inicial });
  }
  function alDesplazar() { if (est.elemento) { resaltar(est.elemento); colocarCaja(); } else if (est.resalteEl) { resaltar(est.resalteEl); colocarLapiz(); } }
  function cerrar() { var estaba = !!est.elemento; if (est.caja) est.caja.style.display = 'none'; est.elemento = null; est.hoja = null; if (est.resalte) resaltar(null); if (estaba) emitir({ tipo: 'edicion', abierta: false }); }

  // ---------- aplicar el cambio ----------
  function parchar(el, viejo, nuevo) {            // cambia el texto en pantalla sin recargar, solo si es seguro (un elemento con solo texto)
    try {
      if (!el || el.children.length) return false;
      if (plano(el.textContent) !== plano(viejo)) return false;
      el.textContent = String(nuevo);
      return true;
    } catch (e) { return false; }
  }
  function mostrarProvisional(el, viejo, nuevo) { // mientras Praxia vuelve a pintar: que no parezca que el cambio se perdió
    try {
      if (viejo === '' || Array.prototype.some.call(el.children, function (h) { return h.tagName !== 'BR'; })) return;
      if (plano(el.textContent) !== plano(viejo)) return;
      el.textContent = String(nuevo); el.style.whiteSpace = 'pre-line';
    } catch (e) { /* sin vista provisional */ }
  }
  function aplicar(ruta, valor, elemento, ambiguo) {
    var anterior = leer(ruta);
    if (esFija(ruta)) {
      ponerFijo(ruta, norm(valor));
      emitir({ tipo: 'campo', ruta: ruta, valor: norm(valor), anterior: anterior, parchado: true, ambiguo: false, origen: elemento ? 'caja' : 'panel' });
      return true;
    }
    if (typeof anterior !== 'string' || !poner(ruta, valor)) return false;
    var ents = est.mapa.filter(function (x) { return x.ruta === ruta; }), parchado = false;
    // Con saltos de línea (antes o ahora) no se cambia en pantalla: la plantilla arma párrafos con ellos y solo se ven bien al volver a pintar.
    var saltos = /\n/.test(String(valor).trim()) || /\n/.test(String(anterior).trim());
    if (ents.length && !saltos) { est.mapa.forEach(enlazar); parchado = ents.every(function (x) { return x.ok && parcharEntrada(x, anterior, valor); }); }
    if (!parchado && !saltos && elemento && !ents.length && anterior !== '') parchado = parchar(elemento, anterior, valor);
    if (!parchado && elemento) mostrarProvisional(elemento, anterior, valor);
    var tag = document.getElementById('contenido'); if (tag) { try { tag.textContent = JSON.stringify(est.contenido); } catch (e) { /* sin etiqueta de contenido */ } }
    indexar();
    if (parchado) vigilarViejo(anterior, valor);
    emitir({ tipo: 'campo', ruta: ruta, valor: valor, anterior: anterior, parchado: parchado, ambiguo: !!ambiguo, origen: elemento ? 'caja' : 'panel' });
    return true;
  }
  // Una plantilla que muestra el mismo texto en otro lugar (la lista y el detalle) lo dibuja con los datos con que abrió: saldría el viejo, que ya no es de ningún campo y no se
  // dejaría editar. Tras un cambio hecho en pantalla se vigila: si el texto viejo sigue o reaparece, se le pide a Praxia volver a pintar (conserva la posición).
  function vigilarViejo(viejo, nuevo) {
    var v = plano(viejo), n = plano(nuevo);
    est.viejos = est.viejos.filter(function (x) { return x !== n && x !== v; });
    if (v.length >= 4 && v !== n) est.viejos.push(v);
    if (!est.viejos.length) return;
    if (!est.vigia && global.MutationObserver) {
      est.vigia = new MutationObserver(function () { if (est.viejos.length) pedirRevision(); });
      est.vigia.observe(document.body, { childList: true, subtree: true, characterData: true });
    }
    pedirRevision();
  }
  function pedirRevision() { if (!est.tViejo) est.tViejo = setTimeout(function () { est.tViejo = 0; if (quedaViejo()) { est.viejos = []; emitir({ tipo: 'repintar' }); } }, 300); }   // después de «posicion» (160 ms)
  function quedaViejo() {
    var vistos = [];
    return textosDentro(document.body).some(function (nd) {
      var e = nd.parentElement; if (!e || /^(SCRIPT|STYLE|TEMPLATE|NOSCRIPT)$/.test(e.tagName) || e.closest(PROPIO) || vistos.indexOf(e) >= 0) return false;
      vistos.push(e);
      var p = plano(textoPropio(e));
      return est.viejos.some(function (v) { return p === v || (v.length >= 10 && p.indexOf(v) >= 0 && v.length >= p.length * 0.6); }) && !est.hojas.some(function (h) { return h.plano.indexOf(p) >= 0; });
    });
  }
  function guardar() {
    if (!est.hoja) return;
    var nuevo = est.caja.querySelector('textarea').value;
    var el = est.elemento, h = est.hoja, cambio = nuevo !== est.inicial;
    cerrar();
    if (cambio && nuevo !== leer(h.hoja.ruta)) aplicar(h.hoja.ruta, nuevo, el, h.ambiguo);
  }
  function emitir(m) { try { global.parent.postMessage(Object.assign({ fuente: FUENTE, token: est.token }, m), '*'); } catch (e) { /* sin padre */ } }

  // ---------- lista de campos de respaldo y cobertura ----------
  function etiqueta(ruta) {
    return ruta.replace(/\[(\d+)\]/g, function (_, n) { return ' ' + (Number(n) + 1); }).replace(/\./g, ' · ').replace(/_/g, ' ');
  }
  function listaCampos() {
    est.mapa.forEach(enlazar);
    var visibles = coberturaDom();
    return est.hojas.map(function (h) {
      var mapeado = est.mapa.some(function (x) { return x.ruta === h.ruta && x.ok; });
      return { ruta: h.ruta, etiqueta: etiqueta(h.ruta), seccion: esEncabezado(h.ruta) ? 'Encabezado' : h.ruta.split(/[.\[]/)[0], valor: leer(h.ruta), largo: palabras(h.valor) > 25, enPantalla: mapeado ? !!elementoDe(h.ruta) : !!visibles[h.ruta], mapeado: mapeado };
    }).concat(listaFijos());
  }
  function coberturaDom() {                      // qué campos tienen un texto equivalente en algún lugar de la página (visible u oculto)
    var vistos = {}, w = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT, null);
    for (var el = w.nextNode(); el; el = w.nextNode()) {
      if (el.closest(PROPIO) || /^(SCRIPT|STYLE)$/.test(el.tagName)) continue;
      var propio = textoPropio(el), r = propio ? buscarCampo(propio) : null;
      if (!r && el.children.length >= 2) r = buscarExacto(el.textContent);                       // campo de varios párrafos dentro de un contenedor
      if (!r && propio) r = resolverPartes(el);
      if (r) vistos[r.hoja.ruta] = true;
    }
    return vistos;
  }

  // ---------- eventos ----------
  // Imagen principal: un <img> o un elemento con fondo cuya URL sea una de las dadas en iniciar({ imagenes: [...] }) (la guardada o la IMAGEN_EJEMPLO de la plantilla).
  function sinEsc(u) { return String(u).replace(/&amp;/g, '&'); }
  // Variantes de una URL (tal cual, sin &amp;, decodificada y recodificada): el navegador normaliza el src (%20, acentos) y la URL guardada puede venir de cualquiera de las dos formas.
  function variantes(u) {
    var base = sinEsc(u), v = [String(u), base], d = '';
    try { d = decodeURI(base); } catch (e) { d = ''; }
    if (d) { v.push(d); try { v.push(encodeURI(d)); } catch (e) { /* sin variante */ } }
    return v;
  }
  function contiene(s, o) {
    var v = variantes(o), t = String(s), td = '';
    try { td = decodeURI(t); } catch (e) { td = ''; }
    for (var i = 0; i < v.length; i++) if (v[i] && (t.indexOf(v[i]) >= 0 || (td && td.indexOf(v[i]) >= 0))) return true;
    return false;
  }
  function esImagen(el) {
    if (!est.imagenes.length || !el || el.nodeType !== 1) return null;
    var u = '';
    if (el.tagName === 'IMG') u = el.currentSrc || el.src || '';
    else { try { u = getComputedStyle(el).backgroundImage || ''; } catch (e) { u = ''; } }
    if (!u || u === 'none') return null;
    for (var i = 0; i < est.imagenes.length; i++) if (contiene(u, est.imagenes[i])) return est.imagenes[i];
    return null;
  }
  // Contenedor de imagen de la plantilla (aunque su <img> esté oculto por un error de carga): el clic sigue valiendo.
  function esFigura(el) {
    if (!est.imagenes.length || !el || el.nodeType !== 1 || !el.closest) return null;
    return el.closest('figure[data-imagen-ejemplo], figure.sin-imagen, figure.figura, .figura-vacia, .figura-marca') ? (el.closest('figure') || el.closest('.figura-vacia, .figura-marca')) : null;
  }
  // Cualquier <img> o fondo con imagen (no solo la principal): su URL actual, para que Praxia busque a qué campo del contenido pertenece.
  function urlDeImagen(el) {
    if (!el || el.nodeType !== 1) return '';
    if (el.tagName === 'IMG') return el.currentSrc || el.src || el.getAttribute('src') || '';
    var b = '';
    try { b = getComputedStyle(el).backgroundImage || ''; } catch (x) { b = ''; }
    var m = /url\((['"]?)(.*?)\1\)/.exec(b);
    if (!m || /^data:/i.test(m[2])) return '';
    return m[2].replace(/\\(["'()])/g, '$1');
  }
  function imagenEn(e) {
    var pila = document.elementsFromPoint ? document.elementsFromPoint(e.clientX, e.clientY) : [e.target];
    for (var i = 0; i < pila.length; i++) {
      if (pila[i].closest && pila[i].closest(PROPIO)) return null;
      if (pila[i] === document.body || pila[i] === document.documentElement) continue;
      var u = esImagen(pila[i]) || urlDeImagen(pila[i]), f = null;
      if (!u) { f = esFigura(pila[i]); if (f) { u = est.imagenes[0]; } }
      if (!u) continue;
      var el = f || pila[i], cont = (el.closest && el.closest('figure')) || el.parentElement || el;
      // Un texto con campo editable que está encima y NO forma parte del mismo contenedor de la imagen sigue mandando; si está dentro de él (pie, rótulo superpuesto) manda la imagen.
      for (var j = 0; j < i; j++) {
        if (pila[j] === document.body || pila[j] === document.documentElement || cont.contains(pila[j]) || pila[j].contains(el)) continue;
        var t = textoPropio(pila[j]);
        if (t && (buscarCampo(t) || resolverFijo(pila[j]))) return null;
      }
      return { el: el, url: u };
    }
    return null;
  }
  // ¿La URL s empieza por o (en cualquiera de sus variantes)? Para reconocer la imagen de ejemplo de la plantilla.
  // La imagen principal NO se cambia aquí en el DOM: la pone la pantalla padre en la declaración IMAGEN_EJEMPLO con la misma regla que la librería del
  // .h5p, para que la vista muestre lo mismo que el .h5p (un reemplazo en el DOM pisaba las imágenes propias de los campos con la principal).
  function empiezaPor(s, o) {
    if (!(o && s)) return false;
    var v = variantes(o), t = String(s), td = '';
    try { td = decodeURI(t); } catch (e) { td = ''; }
    for (var i = 0; i < v.length; i++) if (v[i] && (t.indexOf(v[i]) === 0 || (td && td.indexOf(v[i]) === 0))) return true;
    return false;
  }
  // Oculta el rótulo «Imagen de ejemplo» de las figuras cuya imagen cargada ya no es la de ejemplo.
  function ocultarMarcas() {
    try {
      var o = est.imagenOriginal, COMUN = 'id=1oqZTfJsT6CfNgBByHyRh05cUuJKtCErR';
      var figs = document.querySelectorAll('figure');
      for (var i = 0; i < figs.length; i++) {
        var im = figs[i].querySelector('img'); if (!im) continue;
        var s = String(im.currentSrc || im.src || im.getAttribute('src') || '');
        if (!(im.complete && im.naturalWidth > 0)) continue;
        var esEj = o ? empiezaPor(s, o) : s.indexOf(COMUN) >= 0;
        if (esEj) continue;
        var ms = figs[i].querySelectorAll('.figura-marca');
        for (var j = 0; j < ms.length; j++) ms[j].style.display = 'none';
      }
    } catch (e) { /* sin efecto */ }
  }
  function vigilarMarcas() {
    var correr = function () { ocultarMarcas(); };
    correr(); [500, 2000, 6000].forEach(function (t) { setTimeout(correr, t); });
    global.addEventListener('load', correr);
    if (global.MutationObserver && document.body) {
      var mo = new MutationObserver(correr);
      mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] });
      setTimeout(function () { mo.disconnect(); }, 30000);
    }
  }
  // Diagnóstico: qué imágenes de la plantilla cargaron (items vacío = la plantilla no muestra imagen).
  function reportarImagenes() {
    try {
      var items = [], vistos = [];
      var lista = document.querySelectorAll('figure img, [data-imagen-ejemplo] img');
      for (var i = 0; i < lista.length; i++) {
        var im = lista[i]; if (vistos.indexOf(im) >= 0) continue; vistos.push(im);
        var fig = im.closest && im.closest('figure');
        var ok = !!(im.complete && im.naturalWidth > 0);
        var error = !!((fig && fig.classList.contains('sin-imagen')) || (im.complete && im.naturalWidth === 0));
        var s = String(im.currentSrc || im.src || im.getAttribute('src') || '');
        items.push({ src: s.slice(0, 1000), ok: ok, error: error && !ok, esEjemplo: empiezaPor(s, est.imagenOriginal), figuras: document.querySelectorAll('figure').length });
      }
      emitir({ tipo: 'imagenes_estado', items: items, hayNueva: !!est.imagenNueva });
    } catch (e) { emitir({ tipo: 'imagenes_estado', items: [] }); }
  }
  function esPropio(el) { return !!(el && el.closest && el.closest(PROPIO)); }
  // Control de la plantilla que debe recibir el clic (botón, pestaña, tarjeta que reacciona); null si es texto corriente.
  function controlDe(el) {
    if (!el || !el.closest) return null;
    var enlace = el.closest('a[href]');          // un enlace hacia fuera se trata como texto, y así no navega
    if (enlace && !/^\s*(#|javascript:)/i.test(enlace.getAttribute('href')) && !/^(button|tab)$/.test(enlace.getAttribute('role') || '')) return null;
    var c = el.closest(CONTROLES);
    if (c && c !== document.body && c !== document.documentElement) return c;
    var alto = null;
    for (var a = el; a && a !== document.body && a !== document.documentElement; a = a.parentElement) {
      if (getComputedStyle(a).cursor !== 'pointer') break;
      alto = a;
    }
    return alto || enlace;                      // los enlaces internos o «javascript:» son controles aunque no muestren la mano
  }
  // Un control encima de una imagen (flechas de un carrusel) manda sobre ella; con la imagen dentro del control (tarjeta con foto) manda la imagen.
  // Con «solo textos» (los auditores) las imágenes no se tocan: el clic pasa al texto que haya.
  function imagenBajo(e, c) { var im = est.soloTextos ? null : imagenEn(e); return im && c && c !== im.el && !c.contains(im.el) ? null : im; }
  // El cursor de «imagen» va en la propia imagen: en <html> se heredaría y todo parecería un control para controlDe.
  function ponerCursorImagen(el) { quitarCursorImagen(); est.imgCursor = { el: el, antes: el.style.cursor }; el.style.cursor = 'pointer'; }
  function quitarCursorImagen() { if (est.imgCursor) { est.imgCursor.el.style.cursor = est.imgCursor.antes; est.imgCursor = null; } }
  function alMover(e) {
    if (!est.activo || est.elemento || (est.lapiz && est.lapiz.contains(e.target))) return;
    clearTimeout(est.tResalte);
    quitarCursorImagen();
    document.documentElement.style.cursor = 'text';
    var c = controlDe(e.target), im = imagenBajo(e, c);
    if (im) { ocultarLapiz(); resaltar(im.el); im.el.title = 'Clic para cambiar el enlace de la imagen'; ponerCursorImagen(im.el); return; }
    var r = resolver(e.target, e); resaltar(r ? r.elemento : null);
    if (r && c) mostrarLapiz(r); else ocultarLapiz();
  }
  function alClic(e) {
    if (!e.isTrusted || esPropio(e.target)) return;   // no confiables: los que hace la plantilla o la restauración
    quitarCursorImagen();                        // se hereda: la imagen y lo que tiene dentro parecerían un control
    var c = controlDe(e.target);
    if (!est.activo) { if (c) anotarClic(c); return; }
    if (!c && e.target.closest && e.target.closest('a[href]')) e.preventDefault();   // con el modo encendido un enlace nunca saca de la vista
    var habia = !!est.elemento;
    if (habia) guardar();
    var im = e.detail === 0 ? null : imagenBajo(e, c);   // clic de teclado: llega en 0,0, no señala ninguna imagen
    if (im) { e.preventDefault(); e.stopPropagation(); emitir({ tipo: 'imagen_clic', url: im.url }); return; }
    if (c) { anotarClic(c); return; }
    var r = resolver(e.target, e);
    if (!r) { var t = e.target ? textoPropio(e.target).slice(0, 120) : ''; /* espacio en blanco junto a un texto: sin aviso */ if (t && !habia) emitir({ tipo: 'sin_campo', texto: t }); return; }
    e.preventDefault(); e.stopPropagation(); abrir(r);
  }
  function alEsc(e) {                             // Esc en el cuadro solo cierra el cuadro: va antes que la plantilla, que con esa tecla cerraría su ventana
    if (e.key !== 'Escape' || !est.elemento || !esPropio(e.target)) return;
    e.preventDefault(); e.stopImmediatePropagation(); cerrar();
  }
  function alTecla(e) {
    if (!e.isTrusted || est.elemento || !(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || String(e.key).toLowerCase() !== 'z') return;
    var t = e.target;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA)$/.test(t.tagName))) return;
    e.preventDefault(); emitir({ tipo: 'deshacer' });
  }

  // ---------- posición (para dejar la vista igual después de repintar) ----------
  function porCamino(camino) { var a = document.body; for (var i = 0; a && i < camino.length; i++) a = hijos(a)[camino[i]]; return a || null; }
  function anunciarPosicion() {
    clearTimeout(est.tPos);
    if (est.restaurando) return;
    est.tPos = setTimeout(function () { if (!est.restaurando) emitir({ tipo: 'posicion', puntos: est.puntos, clics: est.muchos ? [] : est.clics }); }, 160);
  }
  function anotarScroll(e) {
    var t = e.target;
    if (est.restaurando || esPropio(t)) return;
    var doc = t === document, camino = doc ? null : caminoDe(t);
    if (!doc && !camino) return;
    var clave = JSON.stringify(camino);
    est.puntos = est.puntos.filter(function (p) { return JSON.stringify(p.camino) !== clave; });
    est.puntos.push({ camino: camino, x: doc ? global.pageXOffset : t.scrollLeft, y: doc ? global.pageYOffset : t.scrollTop });
    if (est.puntos.length > 6) est.puntos.shift();
    anunciarPosicion();
  }
  function anotarClic(c) {
    clearTimeout(est.tLista);                    // al abrir o cerrar una sección cambian los textos que están a la vista
    est.tLista = setTimeout(function () { if (!est.restaurando) emitir({ tipo: 'lista', campos: listaCampos() }); }, 700);
    var ahora = Date.now(), previo = est.ultimoLabel;
    est.ultimoLabel = c.tagName === 'LABEL' ? { control: c.control, t: ahora } : null;
    if (previo && previo.control === c && ahora - previo.t < 60) return;   // el clic en un <label> dispara otro en su control: cuenta uno
    if (RE_NO_REPETIR.test([c.textContent, c.getAttribute('aria-label'), c.getAttribute('title')].join(' '))) return;
    var camino = caminoDe(c); if (!camino) return;
    if (est.clics.length >= 60) est.muchos = true; else est.clics.push(camino);
    anunciarPosicion();
  }
  function restaurar(op) {
    var puntos = (op && Array.isArray(op.puntos) ? op.puntos : []).filter(function (p) { return p && (p.camino === null || Array.isArray(p.camino)); }).slice(-6);
    var clics = (op && Array.isArray(op.clics) ? op.clics : []).filter(Array.isArray).slice(0, 60);
    est.puntos = puntos.slice(); est.clics = clics.slice(); est.muchos = false;
    if (!puntos.length && !clics.length) return;
    var hechos = 0, esperas = [], fin = false, SUYOS = ['wheel', 'pointerdown', 'keydown'];
    est.restaurando = true;
    function luego(f, ms) { esperas.push(setTimeout(f, ms)); }
    function colocar() {
      puntos.forEach(function (p) {
        try {
          var donde = p.camino ? porCamino(p.camino) : global;
          if (donde) donde.scrollTo({ left: Number(p.x) || 0, top: Number(p.y) || 0, behavior: 'instant' });
        } catch (e) { /* ese elemento ya no se desplaza */ }
      });
    }
    function terminar() {
      if (fin) return; fin = true;
      esperas.forEach(clearTimeout);
      SUYOS.forEach(function (n) { global.removeEventListener(n, alTocar, true); });
      global.removeEventListener('load', alCargar);
      est.restaurando = false;
      est.clics = clics.slice(0, hechos);         // si la persona lo interrumpió, solo cuentan los que alcanzaron a repetirse
      if (hechos) emitir({ tipo: 'lista', campos: listaCampos() });
      anunciarPosicion();
    }
    function alTocar(e) { if (e.isTrusted) terminar(); }
    function repetir() {
      if (hechos >= clics.length) { colocar(); luego(colocar, 250); luego(function () { colocar(); terminar(); }, 800); return; }
      try { var el = porCamino(clics[hechos]); if (el && controlDe(el)) el.click(); } catch (e) { /* ese control ya no responde */ }
      hechos++;
      luego(repetir, 30);
    }
    function alCargar() { luego(repetir, 0); }
    SUYOS.forEach(function (n) { global.addEventListener(n, alTocar, true); });
    colocar();
    if (document.readyState === 'complete') alCargar(); else global.addEventListener('load', alCargar);
  }
  function alMensaje(e) {
    if (e.source !== global.parent) return;     // la propia ventana no se envía mensajes: solo vale lo que viene del padre
    var d = e.data; if (!d || d.fuente !== FUENTE) return;
    if (d.tipo === 'modo') { est.soloTextos = d.soloTextos === true; modo(!!d.activo); }
    else if (d.tipo === 'actualizar') { if (typeof d.ruta === 'string' && typeof d.valor === 'string') aplicar(d.ruta, d.valor, null, false); }
    else if (d.tipo === 'mapa') { if (d.token === undefined || d.token === est.token) recibirMapa(d.entradas); }
    else if (d.tipo === 'resaltar') { if (typeof d.ruta === 'string') resaltarRuta(d.ruta); }
    else if (d.tipo === 'lista') emitir({ tipo: 'lista', campos: listaCampos() });
    else if (d.tipo === 'confirmar_caja') guardar();
    else if (d.tipo === 'cancelar_caja') cerrar();
  }
  function modo(activo) { est.activo = !!activo; if (!est.activo) { guardar(); cerrar(); ocultarLapiz(); quitarCursorImagen(); } document.documentElement.style.cursor = est.activo ? 'text' : ''; }

  // En una vista srcdoc, un «#ancla» que la plantilla no intercepte reemplaza la vista por la página de Praxia: aquí solo se baja, sin navegar.
  function alAncla(e) {
    if (e.defaultPrevented) return;
    var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
    var href = a ? a.getAttribute('href') : '';
    if (!href || href.charAt(0) !== '#') return;
    e.preventDefault();
    var id = href.slice(1);
    try { id = decodeURIComponent(id); } catch (err) { /* se usa como viene */ }
    var destino = id ? document.getElementById(id) || document.getElementsByName(id)[0] : null;
    if (destino) destino.scrollIntoView(); else if (!id || id === 'top') global.scrollTo(0, 0);
  }

  function iniciar(op) {
    op = op || {};
    var c = op.contenido;
    if (!c) { try { var t = document.getElementById('contenido').textContent; c = JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1)); } catch (e) { c = {}; } }
    est.token = typeof op.token === 'string' ? op.token : '';
    est.contenido = JSON.parse(JSON.stringify(c)); indexar();
    est.fuente = typeof op.fuente === 'string' ? op.fuente.toLowerCase() : ''; est.sueltos = Array.isArray(op.sueltos) ? op.sueltos : []; est.fijos = {};
    est.imagenes = (op.imagenes || []).filter(function (u) { return typeof u === 'string' && u; });
    est.imagenNueva = typeof op.imagenNueva === 'string' && /^https:\/\//i.test(op.imagenNueva) ? op.imagenNueva : '';
    est.imagenOriginal = typeof op.imagenOriginal === 'string' ? op.imagenOriginal : '';
    if (!est.listo) {
      crearUI();
      vigilarMarcas();
      document.addEventListener('mousemove', alMover, true);
      document.addEventListener('click', alClic, true);
      global.addEventListener('keydown', alEsc, true);
      document.addEventListener('keydown', alTecla, true);
      document.addEventListener('scroll', anotarScroll, true);
      global.addEventListener('scroll', alDesplazar, true);
      global.addEventListener('resize', alDesplazar);
      global.addEventListener('message', alMensaje);
      global.addEventListener('click', alAncla);
      est.listo = true;
      var rep = function () { reportarImagenes(); setTimeout(reportarImagenes, 2000); setTimeout(reportarImagenes, 6000); };
      if (document.readyState === 'complete') rep(); else global.addEventListener('load', rep);
    }
    modo(op.activo === true);
    emitir({ tipo: 'listo', campos: listaCampos() });
    restaurar(op.restaurar);
  }

  global.PraxiaEditor = {
    iniciar: iniciar, marcar: marcar, mapear: mapear, esEditable: esEditable, resaltarRuta: resaltarRuta, modo: modo, listaCampos: listaCampos, aplicar: function (r, v) { return aplicar(r, v, null, false); },
    contenido: function () { return JSON.parse(JSON.stringify(est.contenido)); },
    _cobertura: function () {
      var v = coberturaDom(), cuerpo = plano(document.body.textContent), cubiertos = {};
      est.hojas.forEach(function (h) { if (v[h.ruta]) cubiertos[h.plano] = true; });
      est.hojas.forEach(function (h) { if (!v[h.ruta] && cubiertos[h.plano]) v[h.ruta] = true; });     // texto repetido en varios campos: cuenta como cubierto
      return { total: est.hojas.length, enPantalla: est.hojas.filter(function (h) { return v[h.ruta]; }).length,
        sinAsociar: est.hojas.filter(function (h) { return !v[h.ruta]; }).map(function (h) { return h.ruta; }),
        enTextoDeLaPagina: est.hojas.filter(function (h) { return cuerpo.indexOf(h.plano) >= 0; }).length };
    },
    _resolver: resolver
  };
})(window);
