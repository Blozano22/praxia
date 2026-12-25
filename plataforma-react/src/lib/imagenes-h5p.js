// Imágenes en la vista previa del editor, con las MISMAS reglas que la librería del .h5p (servicio de plantillas: src/h5p.mjs e imagenes_rutas.mjs).
// Módulo puro (sin DOM) para probarlo con node. Si cambian las reglas del servicio, hay que cambiarlas aquí también.
//
// Plantilla con imágenes PROPIAS (campos *_url, imagen.src o ilustraciones que pinta): en el .h5p la imagen principal del recurso NO rellena los campos vacíos;
// un campo vacío se ve como la imagen de ejemplo con el rótulo «Imagen pendiente». Plantilla MIXTA (campos propios + figuras que usan la principal): la
// principal va solo en esas figuras y los campos vacíos quedan «Imagen pendiente». Antes la vista previa rellenaba cualquier hueco con la principal:
// en Praxia se veía una foto que no estaba en el campo, y al elegir otra se cambiaba la principal en vez del campo.

export const RE_IMAGEN_EJEMPLO = /((?:var|let|const)\s+IMAGEN_EJEMPLO\s*=\s*)(?:'([^'\n]*)'|"([^"\n]*)")/
const RE_IMG_SERVICIO = /((?:var|let|const)\s+IMAGEN_EJEMPLO\s*=\s*)(?:'[^'\n]*'|"[^"\n]*")/
const STEM_IMG = /(img|imagen|foto|figura)/i

const esObj = (x) => x && typeof x === 'object' && !Array.isArray(x)
const ultimo = (p) => { const m = /([A-Za-z0-9_]+)(?:\[\d+\])*$/.exec(p); return m ? m[1].toLowerCase() : '' }
const padreDe = (p) => p.replace(/(?:\.)?[A-Za-z0-9_]+$/, '')
const padreRuta = (p) => p.replace(/(?:\.)?[A-Za-z0-9_]+(?:\[\d+\])*$/, '')
const leer = (o, p) => p.replace(/\[(\d+)\]/g, '.$1').split('.').filter(Boolean).reduce((a, k) => (a == null ? a : a[k]), o)
function recorrer(v, p, f) { f(p, v); if (Array.isArray(v)) v.forEach((x, i) => recorrer(x, p + '[' + i + ']', f)); else if (esObj(v)) Object.keys(v).forEach((k) => recorrer(v[k], p ? p + '.' + k : k, f)) }
function unir(a, b) {
  const r = { ...a }
  for (const k of Object.keys(b)) {
    if (r[k] === undefined) r[k] = b[k]
    else if (esObj(r[k]) && esObj(b[k])) r[k] = unir(r[k], b[k])
    else if (Array.isArray(r[k]) && Array.isArray(b[k]) && esObj(r[k][0]) && esObj(b[k][0])) r[k] = [unir(r[k][0], b[k][0])]
  }
  return r
}
// Forma vacía del ejemplo (une las claves de todos los elementos de cada lista).
export function vacio(v) {
  if (typeof v === 'string') return ''
  if (typeof v === 'number') return 0
  if (typeof v === 'boolean') return false
  if (Array.isArray(v)) { let m = {}; v.forEach((x) => { if (esObj(x)) m = unir(m, vacio(x)) }); return [Object.keys(m).length ? m : vacio(v[0] === undefined ? '' : v[0])] }
  if (esObj(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, vacio(x)]))
  return ''
}

// Código que se ejecuta: sin comentarios y sin funciones que nadie llama. Los comentarios HTML (la ficha) tampoco son código:
// la ficha nombra «imagen_url» aunque la variante no dibuje esa imagen (G-11 DOC/ESP, G-12 DOC/PRE). Igual que el servicio.
export function codigoVivo(html) {
  let t = String(html || '').replace(/<!--[\s\S]*?-->/g, '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"\\])\/\/[^\n]*/g, '$1')
  const cuerpo = (txt, m) => {
    const a = txt.indexOf('{', m.index); if (a < 0) return null
    let n = 0, i = a
    for (; i < txt.length; i++) { if (txt[i] === '{') n++; else if (txt[i] === '}' && --n === 0) break }
    return [m.index, i + 1]
  }
  for (let vuelta = 0; vuelta < 20; vuelta++) {
    const re = /function\s+([A-Za-z_$][\w$]*)\s*\(/g
    let m, quitado = false
    const defs = []
    while ((m = re.exec(t))) { const r = cuerpo(t, m); if (r) defs.push({ nombre: m[1], r }) }
    for (const d of defs.reverse()) {
      const fuera = t.slice(0, d.r[0]) + ' ' + t.slice(d.r[1])
      if (!new RegExp('(^|[^\\w$])' + d.nombre.replace(/\$/g, '\\$') + '(?![\\w$])').test(fuera)) { t = fuera; quitado = true; break }
    }
    if (!quitado) break
  }
  return t
}
function sinFunciones(t, nombres) {
  for (const f of nombres) {
    const ini = new RegExp('function\\s+' + f + '\\s*\\(', 'g')
    let m
    while ((m = ini.exec(t))) {
      const a = t.indexOf('{', m.index); if (a < 0) break
      let n = 0, i = a
      for (; i < t.length; i++) { if (t[i] === '{') n++; else if (t[i] === '}' && --n === 0) break }
      t = t.slice(0, m.index) + t.slice(i + 1); ini.lastIndex = m.index
    }
  }
  return t
}
export function usoDirectoPrincipal(html) {
  const s = String(html || '')
  if (!RE_IMG_SERVICIO.test(s)) return false
  const t = sinFunciones(codigoVivo(s.replace(/<!--[\s\S]*?-->/g, '')).replace(RE_IMG_SERVICIO, ''), ['imagenEjemplo', 'urlImagen'])
    .replace(/(?:[!=]==?|\|\|)\s*IMAGEN_EJEMPLO\b/g, '').replace(/\bIMAGEN_EJEMPLO\s*[!=]==?/g, '')
  if (/\bIMAGEN_EJEMPLO\b/.test(t)) return true
  const re = /\bimagenEjemplo\s*\(/g
  let m
  while ((m = re.exec(t))) {
    let n = 1, i = m.index + m[0].length
    for (; i < t.length && n > 0; i++) { if (t[i] === '(') n++; else if (t[i] === ')') n-- }
    if (!/\b(?:url|src)\b/.test(t.slice(m.index + m[0].length, i))) return true
  }
  return false
}
export function identidadDe(html) {
  const m = /<script[^>]*id="identidad"[^>]*>([\s\S]*?)<\/script>/.exec(String(html || ''))
  if (!m) return null
  try { return JSON.parse(m[1]) } catch { return null }
}
// Condiciones que hacen opcional la figura: «IDENT.imagen» o «if (!desc …) return» (sin descripción no dibuja nada, no queda hueco: ACT-E-13 TEC P-V2).
const CONDICION = /(^|[^!\w$.])IDENT\.imagen\b|\bif\s*\(\s*!\s*desc\b[^{}]*\breturn\b/
// ¿La llamada que empieza en i está condicionada (misma instrucción, una anterior o el bloque que la contiene)? Entonces no cuenta.
const tras = (t, i) => {
  let n = 0, seg = ''
  for (let k = i - 1; k >= 0; k--) {
    const c = t[k]
    if (c === '}') { n++; seg = '' } else if (n) { if (c === '{') n-- } else if (c === ';' || c === '{') { if (CONDICION.test(seg)) return true; seg = '' } else seg = c + seg
  }
  return CONDICION.test(seg)
}
// Igual que identidadImagen del servicio: si declara «imagen: false» pero dibuja una figura por su cuenta (ACT-G-05 y ACT-G-02 TEC P-V2), la declaración no vale (null).
// ponerImagenActividad es la función común que sí respeta la declaración: no cuenta.
function identidadImagen(html) {
  const ident = identidadDe(html)
  if (!ident || ident.imagen !== false || !RE_IMG_SERVICIO.test(html)) return ident
  const t = sinFunciones(codigoVivo(html), ['imagenEjemplo', 'urlImagen', 'ponerImagenActividad'])
  return [...t.matchAll(/\bimagenEjemplo\s*\(/g)].some((m) => !tras(t, m.index)) ? null : ident
}
const esIlustracion = (v) => esObj(v) && typeof v.descripcion === 'string' && typeof v.imagen_url === 'string'
const pintaIlustraciones = (html) => /(^|[^\w$.])pintarIlustracion\s*\(/.test(sinFunciones(codigoVivo(html), ['pintarIlustracion']))

// Campos de imagen que la plantilla pinta, en un contenido CONCRETO: [{ ruta (donde va la URL), desc (ruta del texto que la describe o null) }].
// vivo / ilus: código vivo y «pinta ilustraciones» ya calculados (son lo caro).
function camposDe(contenido, html, vivo, ilus) {
  const ident = identidadImagen(html)
  if (ident && ident.imagen === false) return []
  const lee = (nom) => new RegExp('(^|[^\\w$])' + nom + '(?![\\w$])').test(vivo)
  const objIlus = new Set()
  if (ilus) recorrer(contenido, '', (p, v) => { if (p && esIlustracion(v)) objIlus.add(p) })
  const salida = []
  recorrer(contenido, '', (p, v) => {
    if (!p) return
    if (ilus && esIlustracion(v)) { salida.push({ ruta: p + '.imagen_url', desc: p + '.descripcion' }); return }
    if (typeof v !== 'string' || /\]$/.test(p)) return
    const nom = ultimo(p)
    if (nom === 'imagen_url' && objIlus.has(padreDe(p))) return
    const mu = /^(.*)_url$/.exec(nom)
    if (mu && STEM_IMG.test(mu[1]) && lee(nom)) {
      const base = padreDe(p) ? padreDe(p) + '.' + mu[1] : mu[1]
      salida.push({ ruta: p, desc: typeof leer(contenido, base) === 'string' ? base : null })
    } else if (nom === 'src' && lee('src')) {
      const po = leer(contenido, padreDe(p))
      if (STEM_IMG.test(ultimo(padreDe(p))) || (esObj(po) && (typeof po.alt === 'string' || typeof po.icono === 'string'))) salida.push({ ruta: p, desc: esObj(po) && typeof po.alt === 'string' ? padreDe(p) + '.alt' : null })
    }
  })
  return salida
}

// Igual que transformarMixta del servicio: en una plantilla MIXTA el respaldo de los campos propios pasa de IMAGEN_EJEMPLO a IMAGEN_PENDIENTE
// (mismo valor que la de ejemplo original), así la principal solo sustituye las figuras que la usan directamente.
export function transformarMixta(html) {
  const s = String(html || ''), mo = RE_IMG_SERVICIO.exec(s)
  if (!mo) return { ok: false }
  const lit = /('[^'\n]*'|"[^"\n]*")$/.exec(mo[0])[1]
  const rangos = []
  for (const f of ['urlImagen', 'imagenEjemplo']) {
    const fi = new RegExp('function\\s+' + f + '\\s*\\(').exec(s)
    if (!fi) continue
    const a = s.indexOf('{', fi.index); let n = 0, i = a
    for (; i < s.length; i++) { if (s[i] === '{') n++; else if (s[i] === '}' && --n === 0) break }
    rangos.push([f, a, i + 1])
  }
  const url = rangos.find((r) => r[0] === 'urlImagen')
  const orden = rangos.slice().sort((p, q) => p[1] - q[1])
  let t = '', pos = 0, cambios = 0, directos = 0
  for (const r of orden.concat([['fin', s.length, s.length]])) {
    t += s.slice(pos, r[1]).replace(/(\|\|\s*(?:\(\s*)?)IMAGEN_EJEMPLO\b/g, (m, pre) => { cambios++; return pre + 'IMAGEN_PENDIENTE' })
    if (r[0] === 'urlImagen') t += s.slice(r[1], r[2]).replace(/\bIMAGEN_EJEMPLO\b/g, () => { cambios++; return '(directo ? IMAGEN_EJEMPLO : IMAGEN_PENDIENTE)' })
    else if (r[0] === 'imagenEjemplo') t += s.slice(r[1], r[2]).replace(/\burlImagen\(\s*(opciones\.\w+(?:\s*\|\|\s*opciones\.\w+)?)\s*\)/g, (m, a) => { directos++; return 'urlImagen(' + a + ', opciones.url === undefined && opciones.src === undefined)' })
    else t += s.slice(r[1], r[2])
    pos = r[2]
  }
  if (!url && !cambios) return { ok: false }
  if (!cambios) return { ok: false }
  if (url) {
    if (!directos) return { ok: false }
    t = t.replace(/(function\s+urlImagen\s*\(\s*[\w$]+)\s*\)/, '$1, directo)')
  }
  const mo2 = RE_IMG_SERVICIO.exec(t), fin = mo2.index + mo2[0].length
  return { ok: true, html: t.slice(0, fin) + ';var IMAGEN_PENDIENTE = ' + lit + t.slice(fin) }
}

// Ejemplo de la plantilla (bloque /*CONTENIDO*/…/*FIN-CONTENIDO*/); null si no se puede leer.
function ejemploDe(html) {
  const m = /\/\*CONTENIDO\*\/([\s\S]*?)\/\*FIN-CONTENIDO\*\//.exec(String(html || ''))
  if (!m) return null
  try { return JSON.parse(m[1]) } catch { return null }
}

// Cómo trata el .h5p las imágenes de una plantilla. { propias, mixta, html } — html: la plantilla como la usa la librería (transformada si es mixta).
// La forma sale del ejemplo de la plantilla (bloque /*CONTENIDO*/…/*FIN-CONTENIDO*/) o, si el esqueleto publicado no lo trae (el de /plantillas-html no lo
// trae), del contenido del recurso: el servicio genera el contenido con todos los campos de esa forma.
const cacheModo = new Map()
export function modoPlantilla(esqueleto, contenido) {
  const s = String(esqueleto || '')
  const ej = ejemploDe(s) || (contenido && typeof contenido === 'object' ? contenido : null)
  const forma = ej ? vacio(ej) : null
  let hs = 2166136261
  for (let i = 0; i < s.length; i++) { hs ^= s.charCodeAt(i); hs = Math.imul(hs, 16777619) }
  const clave = s.length + ':' + (hs >>> 0) + '|' + JSON.stringify(forma)
  if (cacheModo.has(clave)) return cacheModo.get(clave)
  let r = { propias: false, mixta: false, html: s, vivo: '', ilus: false }
  try {
    const ident = identidadImagen(s)
    if (!(ident && ident.imagen === false) && forma) {
      const vivo = codigoVivo(s), ilus = pintaIlustraciones(s)
      const poblar = (v) => (Array.isArray(v) ? [poblar(v[0])] : esObj(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, poblar(x)])) : v)
      if (camposDe(poblar(forma), s, vivo, ilus).length) {
        const t = usoDirectoPrincipal(s) ? transformarMixta(s) : null
        r = { propias: true, mixta: !!(t && t.ok), html: t && t.ok ? t.html : s, vivo, ilus }
      }
    }
  } catch { r = { propias: false, mixta: false, html: s, vivo: '', ilus: false } }
  if (cacheModo.size > 20) cacheModo.clear()
  cacheModo.set(clave, r)
  return r
}

// ¿La plantilla de una sola imagen la dibuja de verdad? Muchas declaran IMAGEN_EJEMPLO y nunca la pintan (G-11). Igual que modoImagenes del servicio: con identidad manda
// «imagen: true» más el campo «imagen» en el contenido; sin identidad, que el código que se ejecuta la use.
function pintaPrincipal(html, contenido) {
  const ident = identidadImagen(html)
  if (ident) return ident.imagen === true && esObj(contenido) && 'imagen' in contenido
  const t = sinFunciones(codigoVivo(html).replace(RE_IMG_SERVICIO, ''), ['imagenEjemplo', 'urlImagen'])
  return /\bimagenEjemplo\s*\(/.test(t) || /\bIMAGEN_EJEMPLO\b/.test(t)
}

// ¿La imagen principal hace falta en este recurso (o en esta actividad)? No, si la plantilla no la dibuja; tampoco si solo usa imágenes propias y el contenido ya trae todos esos campos. Si el contenido es viejo y le
// falta alguno que la plantilla dibuja, sí: el servicio toma «la principal» como «cree y genere los campos que no están».
export function pidePrincipal(esqueleto, contenido) {
  if (!RE_IMG_SERVICIO.test(String(esqueleto || ''))) return false
  const m = modoPlantilla(esqueleto, contenido)
  if (!m.propias) return pintaPrincipal(String(esqueleto), contenido)
  if (m.mixta) return true
  const hay = new Set()
  recorrer(contenido, '', (p) => { if (p) hay.add(ultimo(p)) })
  // solo nombres propios de un campo (imagen_proposito_url): «imagen_url» a secas suele ser un nombre alternativo que la plantilla acepta, no un campo que falte
  return (m.vivo.match(/\b(?:imagen|img|foto|figura)_[A-Za-z0-9_]+_url\b/gi) || []).some((n) => !hay.has(n.toLowerCase()))
}

// Campos de imagen propios que están VACÍOS en el contenido (los que en el .h5p salen como «Imagen pendiente»): [{ ruta, texto }] (texto = su descripción).
export function camposVacios(esqueleto, contenido) {
  const m = modoPlantilla(esqueleto, contenido)
  if (!m.propias || !contenido || typeof contenido !== 'object') return []
  return camposDe(contenido, m.html, m.vivo, m.ilus)
    .filter((c) => { const v = leer(contenido, c.ruta); return typeof v === 'string' && !v.trim() })
    .map((c) => { const d = c.desc ? leer(contenido, c.desc) : ''; const pa = leer(contenido, padreRuta(c.ruta)); const tit = esObj(pa) ? (pa.titulo || pa.nombre || '') : ''; return { ruta: c.ruta, texto: String((typeof d === 'string' && d.trim()) || tit || '').slice(0, 120) } })
}

const ponerEn = (o, p, v) => { const ks = p.replace(/\[(\d+)\]/g, '.$1').split('.').filter(Boolean); let a = o; for (const k of ks.slice(0, -1)) a = a[k]; a[ks[ks.length - 1]] = v }

// Campos de imagen que la plantilla tiene en su esquema ([{ ruta: 'nodos[].imagen_url', tipo: 'texto' }]) y a este contenido le FALTAN (se generó sin ellos):
// [{ ruta, desc }] (desc: su descripción, si también falta). Solo en objetos y elementos que ya existen. Sin ellos la vista creía que la plantilla era de una sola
// imagen y mostraba la principal en cada hueco, pero el .h5p salía con «Imagen pendiente» (U2-T1-R4, ACT-G-02). «imagen_url» de primer nivel es la principal: no cuenta.
export function camposQueFaltan(esqueleto, contenido, esquema) {
  if (!esObj(contenido) || !Array.isArray(esquema) || !RE_IMG_SERVICIO.test(String(esqueleto || ''))) return []
  const textos = new Set(esquema.filter((x) => x && x.tipo === 'texto').map((x) => String(x.ruta)))
  const lista = []
  const baja = (o, ks, pre, generica) => {
    if (!esObj(o)) return
    const [k, ...resto] = ks
    if (!resto.length) {
      if (o[k] !== undefined) return
      const base = k.replace(/_url$/, '')
      lista.push({ ruta: pre + k, desc: textos.has(generica.replace(/_url$/, '')) && o[base] === undefined ? pre + base : null })
      return
    }
    const n = k.replace(/\[\]$/, '')
    if (n === k) baja(o[n], resto, pre + n + '.', generica)
    else if (Array.isArray(o[n])) o[n].forEach((x, i) => baja(x, resto, pre + n + '[' + i + '].', generica))
  }
  for (const g of textos) { const m = /^(.*)_url$/.exec(ultimo(g)); if (m && g !== 'imagen_url' && STEM_IMG.test(m[1])) baja(contenido, g.split('.'), '', g) }
  if (!lista.length) return []
  const lleno = conCampos(contenido, lista), modo = modoPlantilla(esqueleto, lleno)
  if (!modo.propias) return []
  const lee = new Set(camposDe(lleno, modo.html, modo.vivo, modo.ilus).map((c) => c.ruta))
  return lista.filter((c) => lee.has(c.ruta))
}
// Copia del contenido con esos campos puestos. valor(i): lo que va en el campo i (vacío si no se da); texto: lo que va en las descripciones que falten.
export function conCampos(contenido, campos, valor = () => '', texto = '') {
  const c = JSON.parse(JSON.stringify(contenido))
  campos.forEach((x, i) => { ponerEn(c, x.ruta, valor(i)); if (x.desc) ponerEn(c, x.desc, texto) })
  return c
}

// ¿La plantilla lleva foto en ese lugar? Lo dice su contenido de EJEMPLO. Un recurso hecho con una versión anterior conserva campos de foto que la plantilla ya no tiene, y el
// servicio les pone a todos los elementos de una lista los campos de cualquiera de ellos: quedaban vacíos para siempre y «Generar imágenes que faltan» los contaba y los generaba
// sin que se vieran (U1-PRES, G-13: 8 en vez de 3). No la lleva si (a) ningún elemento del ejemplo tiene ese campo, o (b) la lista es de posiciones fijas (el mismo largo, y unos
// elementos lo tienen y otros no) y el de esa posición no lo tiene. Sin ejemplo, o ante la duda, sí la lleva (se cuenta como siempre).
export function llevaFoto(ruta, ejemplo, contenido) {
  if (!esObj(ejemplo)) return true
  const pasos = String(ruta).replace(/\[(\d+)\]/g, '.$1').split('.').filter(Boolean)
  const tiene = (v, i) => {
    if (i === pasos.length) return v !== undefined
    if (Array.isArray(v)) return v.some((x) => tiene(x, i + 1))
    return esObj(v) && tiene(v[pasos[i]], i + 1)
  }
  if (!tiene(ejemplo, 0)) return false
  let e = ejemplo, c = contenido
  for (let i = 0; i < pasos.length; i++) {
    if (Array.isArray(e)) {
      if (!Array.isArray(c) || c.length !== e.length) return true
      if (!tiene(e[pasos[i]], i + 1)) return false
    }
    e = e == null ? undefined : e[pasos[i]]; c = c == null ? undefined : c[pasos[i]]
  }
  return true
}

// Que un campo esté en el esquema no quiere decir que la plantilla lo dibuje (entrega.imagen_url de ACT-G-02) ni que se note su falta. Se comprueba pintando la página
// dos veces en un marco oculto: tal cual y con una dirección de marca en cada campo. Los campos que ya existen vacíos llevan otra marca para que no cuenten.
export const MARCA_DIBUJO = 'https://praxia-comprobacion.invalid/'
export function contenidosDePrueba(esqueleto, contenido, faltan) {
  const lleno = conCampos(contenido, faltan), modo = modoPlantilla(esqueleto, lleno), nuevos = new Set(faltan.map((c) => c.ruta))
  const vacios = camposDe(lleno, modo.html, modo.vivo, modo.ilus).filter((c) => { const v = leer(lleno, c.ruta); return !nuevos.has(c.ruta) && typeof v === 'string' && !v.trim() })
  const base = conCampos(contenido, vacios.map((c) => ({ ruta: c.ruta })), () => MARCA_DIBUJO + 'vacio.png')
  return { antes: base, despues: conCampos(base, faltan, (i) => MARCA_DIBUJO + 'c' + i + '.png', 'Imagen') }
}
// antes / despues: { ejemplo: cuántas veces se ve la imagen de ejemplo, marcas: [i…] } de cada página; null = no respondió (no se agrega nada).
export function conHueco(faltan, antes, despues) {
  if (!antes || !despues || !(antes.ejemplo > 0) || !(despues.ejemplo < antes.ejemplo)) return []
  return faltan.filter((c, i) => despues.marcas.includes(i))
}
// Código que corre en la página de prueba: dice qué marcas y cuántas veces la imagen de ejemplo hay en lo que se dibuja. Mira varias veces y se queda con la primera cuenta:
// hay plantillas que, cuando una foto no abre (y las marcas no abren), la cambian enseguida por la de ejemplo.
export const SONDA_DIBUJO = function sondaDibujo(orig, marca, n, token) {
  var vistas = {}, ejemplo = null
  function mirar() {
    var c = document.documentElement.cloneNode(true)
    c.querySelectorAll('script,style,template,noscript').forEach(function (x) { x.remove() })
    var t = c.outerHTML.split('&amp;').join('&'), hay = orig ? t.split(orig).length - 1 : 0
    for (var i = 0; i < n; i++) if (t.indexOf(marca + 'c' + i + '.png') >= 0) vistas[i] = 1
    if (ejemplo === null && (hay || Object.keys(vistas).length)) ejemplo = hay
  }
  function fin() { mirar(); parent.postMessage({ fuente: 'praxia-dibujo', token: token, ejemplo: ejemplo || 0, marcas: Object.keys(vistas).map(Number) }, '*') }
  mirar()
  document.addEventListener('DOMContentLoaded', mirar)
  window.addEventListener('load', function () { mirar(); setTimeout(fin, 400) })
}.toString()

// Código que corre en la página (copia de guardiaRotulo del servicio): figura cuyo <img> es la imagen de ejemplo original → «Imagen pendiente».
export const GUARDIA_ROTULO = function guardiaRotulo(orig, pendiente) {
  function ok(img) {
    var s = img.getAttribute('src') || ''
    if (!s || s === orig || img.src === orig) return false
    if (img.classList.contains('sin-imagen')) return false
    if (img.complete && img.naturalWidth === 0 && img.getAttribute('src')) return false
    return true
  }
  function revisar() {
    var ms = document.querySelectorAll('.figura-marca')
    for (var i = 0; i < ms.length; i++) {
      var f = ms[i].closest('figure, .figura'), img = f && f.querySelector('img')
      var hay = img && ok(img)
      if (pendiente && img && !hay && (img.getAttribute('src') || '') === orig) {
        if (f && !f.classList.contains('sin-imagen')) f.classList.add('sin-imagen')
        if (ms[i].textContent !== 'Imagen pendiente') ms[i].textContent = 'Imagen pendiente'
      }
      ms[i].style.display = hay ? 'none' : ''
    }
    if (!pendiente) return
    var is = document.querySelectorAll('img')
    for (var j = 0; j < is.length; j++) {
      if ((is[j].getAttribute('src') || '') !== orig) continue
      var g = is[j].closest('figure, .figura')
      if (!g) continue
      if (!g.classList.contains('sin-imagen')) g.classList.add('sin-imagen')
      var mk = g.querySelector('.figura-marca')
      if (!mk) { mk = document.createElement('span'); mk.className = 'figura-marca'; g.appendChild(mk) }
      if (mk.textContent !== 'Imagen pendiente') mk.textContent = 'Imagen pendiente'
      mk.style.display = ''
    }
  }
  var pend = 0
  function pronto() { if (!pend) pend = setTimeout(function () { pend = 0; revisar() }, 30) }
  document.addEventListener('DOMContentLoaded', revisar)
  window.addEventListener('load', revisar)
  document.addEventListener('load', pronto, true)
  document.addEventListener('error', pronto, true)
  new MutationObserver(pronto).observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['src', 'class'] })
  revisar()
}.toString()
