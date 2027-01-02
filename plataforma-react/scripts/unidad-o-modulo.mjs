// Los cursos por MÓDULOS (diplomados) usan las mismas pantallas que los demás, pero dicen «módulo» donde los otros dicen «unidad» (ver src/lib/agrupacion.js).
// En vez de tocar cientos de textos a mano, al compilar se dejan las dos palabras en los archivos de ARCHIVOS: 'La unidad 2 quedó aprobada' pasa a
// (porModulos ? 'El módulo 2 quedó aprobado' : 'La unidad 2 quedó aprobada'), según el curso que esté abierto. El código fuente se escribe como siempre, con «unidad».
//   · Solo cambia textos escritos en el código (nunca lo que dicen los documentos) y solo si se leen en pantalla: no toca className, claves, direcciones ni comparaciones.
//   · Un texto partido («La unidad {n} quedó aprobada») se mira completo para que concuerde.
//   · Las constantes escritas fuera de una función se leen una sola vez, antes de abrir un curso: ahí se usa textoDelCurso(…) al mostrarlas.
// Para ver todos los textos que cambian:  node scripts/unidad-o-modulo.mjs [parte del nombre del archivo]
// Si algo no se puede analizar, el archivo queda como estaba: nunca impide compilar.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { cambiosAModulos } from '../src/lib/agrupacion.js'

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src')
// Pantallas de un solo curso. Las que muestran varios (listas, avisos, exportaciones) usan segunCurso(…) curso por curso.
export const ARCHIVOS = [
  'AuditoriaUnidades', 'CambiarVariante', 'Conversacion', 'CursoPiloto', 'DisenoCurso', 'Documentos', 'EditorRecurso', 'ElegirPlantilla', 'EstadoAuditoria', 'Evaluaciones', 'Guiones', 'MatricesH5P', 'PaginaVideos',
  'PanelAuditoria', 'Revision', 'SinPlantillas', 'TrazaConversaciones', 'TrazaUnidades', 'Unidades', 'Workspace'
].map((n) => 'components/' + n + '.jsx')

const MARCA = '__porModulos'
const NO_SE_LEEN = /^(?:className|key|id|htmlFor|href|name|type|role|style|value|defaultValue|src|d|viewBox|ref|target|rel|method|data-.+)$/ // atributos que no son texto
const COMPARAN = new Set('includes startsWith endsWith indexOf lastIndexOf split replace replaceAll test match matchAll localeCompare getItem setItem removeItem querySelector querySelectorAll closest getElementById addEventListener removeEventListener'.split(' '))
const CONDICION = new Set(['===', '!==', '==', '!=', 'in', 'instanceof', '<', '>', '<=', '>='])
const ENTIDADES = { nbsp: '\u00a0', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }

const sinEntidades = (t) => t.replace(/&(\w+);/g, (x, n) => ENTIDADES[n] ?? x)
// El texto de JSX tal como lo entiende React: sin la sangría ni los saltos de línea.
function textoJsx(crudo) {
  const lineas = crudo.split(/\r\n|\n|\r/)
  let ultima = 0
  lineas.forEach((l, i) => { if (/[^ \t]/.test(l)) ultima = i })
  let s = ''
  lineas.forEach((l, i) => {
    let t = l.replace(/\t/g, ' ')
    if (i > 0) t = t.replace(/^ +/, '')
    if (i < lineas.length - 1) t = t.replace(/ +$/, '')
    if (t) s += t + (i !== ultima ? ' ' : '')
  })
  return sinEntidades(s)
}

// Las partes de un texto: hojas { n, t }, huecos (algo que se calcula) y opciones { ramas }. En `sueltos` queda lo que hay que seguir recorriendo aparte.
function partes(n, sueltos) {
  switch (n.type) {
    case 'Literal': return typeof n.value === 'string' ? [{ n, t: n.value }] : [{ hueco: true }]
    case 'ParenthesizedExpression': return partes(n.expression, sueltos)
    case 'TemplateLiteral': return n.quasis.flatMap((q, i) => [{ n: q, t: q.value.cooked ?? '' }, ...(n.expressions[i] ? partes(n.expressions[i], sueltos) : [])])
    case 'ConditionalExpression': sueltos.push(n.test); return [{ ramas: [partes(n.consequent, sueltos), partes(n.alternate, sueltos)] }]
    case 'LogicalExpression':
      if (n.operator === '&&') { sueltos.push(n.left); return [{ ramas: [[], partes(n.right, sueltos)] }] }
      return [{ ramas: [partes(n.left, sueltos), partes(n.right, sueltos)] }]
    case 'BinaryExpression': if (n.operator === '+') return [...partes(n.left, sueltos), ...partes(n.right, sueltos)] // si no, es un hueco
    // falls through
    default: sueltos.push(n); return [{ hueco: true }]
  }
}
const esTexto = (n) => (n.type === 'Literal' ? typeof n.value === 'string' : n.type === 'ParenthesizedExpression' ? esTexto(n.expression) : n.type === 'BinaryExpression' ? n.operator === '+' : ['TemplateLiteral', 'ConditionalExpression', 'LogicalExpression'].includes(n.type))

// Una línea por cada opción («{n === 1 ? 'unidad' : 'unidades'}»), con las demás partes en su forma más larga.
const largo = (ps) => ps.reduce((s, p) => s + (p.ramas ? Math.max(...p.ramas.map(largo)) : p.hueco ? 1 : p.t.length), 0)
const porDefecto = (ps) => ps.flatMap((p) => (p.ramas ? porDefecto([...p.ramas].sort((a, b) => largo(b) - largo(a))[0]) : [p]))
function lineas(ps) {
  const salida = [porDefecto(ps)]
  ps.forEach((p, i) => { if (p.ramas) for (const r of p.ramas) for (const l of lineas(r)) salida.push([...porDefecto(ps.slice(0, i)), ...l, ...porDefecto(ps.slice(i + 1))]) })
  return salida
}

// Decide el texto nuevo de cada hoja. `enPantalla`: está dentro de un elemento (ahí vale también la palabra sola, «unidad»).
function resolver(ps, enPantalla, hojas) {
  for (const linea of lineas(ps)) {
    let t = ''
    const inicio = linea.map((p) => { const i = t.length; t += p.hueco ? (!t || /\s$/.test(t) ? '0' : '·') : p.t; return i })
    if (!/unidad/i.test(t)) continue
    const seLee = enPantalla || /\s/.test(t.trim())
    const cambios = cambiosAModulos(t).filter(([i, f]) => seLee || /^\p{Lu}/u.test(t.slice(i, f)))
    linea.forEach((p, k) => {
      if (p.hueco || hojas.has(p.n)) return
      const [a, b] = [inicio[k], inicio[k] + p.t.length]
      let nuevo = ''
      let pos = a
      for (const [i, f, por] of cambios) {
        if (f <= a || i >= b) continue
        nuevo += t.slice(pos, Math.max(pos, i)) + (i >= a ? por : '') // un cambio que empieza en una hoja y sigue en la otra se escribe completo en la primera
        pos = Math.min(b, f)
      }
      nuevo += t.slice(pos, b)
      if (nuevo !== p.t) hojas.set(p.n, { viejo: p.t, nuevo, linea: t })
    })
  }
}

// Recorre el archivo y devuelve { codigo, cambios: [{ linea, viejo, nuevo, contexto, suelta }] }; suelta = constante fuera de función (no se cambia, solo se informa).
export function convertir(codigo, programa, ruta) {
  const hojas = new Map() // nodo → { viejo, nuevo, linea }
  const info = new Map() // nodo → { jsxAtributo, suelta }
  const texto = (n, ctx, enPantalla) => {
    const sueltos = []
    const ps = partes(n, sueltos)
    const antes = new Set(hojas.keys())
    resolver(ps, enPantalla, hojas)
    for (const h of hojas.keys()) if (!antes.has(h)) info.set(h, { atributo: ctx.atributo === h, suelta: !ctx.fn })
    for (const s of sueltos) andar(s, { ...ctx, atributo: null })
  }
  function andar(n, ctx) {
    if (!n || typeof n !== 'object') return
    if (Array.isArray(n)) { for (const x of n) andar(x, ctx); return }
    if (typeof n.type !== 'string') return
    const t = n.type
    if (t === 'ImportDeclaration' || t === 'ExportAllDeclaration') return
    if (/Function/.test(t)) ctx = { ...ctx, fn: true }
    if (t === 'JSXElement' || t === 'JSXFragment') {
      if (n.openingElement) andar(n.openingElement.attributes, ctx)
      const sueltos = []
      const ps = []
      for (const h of n.children) {
        if (h.type === 'JSXText') { const x = textoJsx(h.raw ?? h.value); if (x) ps.push({ n: h, t: x }) } else if (h.type === 'JSXExpressionContainer' && h.expression.type !== 'JSXEmptyExpression') ps.push(...partes(h.expression, sueltos))
        else if (h.type !== 'JSXExpressionContainer') { ps.push({ hueco: true }); sueltos.push(h) }
      }
      const antes = new Set(hojas.keys())
      resolver(ps, true, hojas)
      for (const h of hojas.keys()) if (!antes.has(h)) info.set(h, { suelta: !ctx.fn })
      for (const s of sueltos) andar(s, ctx)
      return
    }
    if (t === 'JSXAttribute') {
      if (!n.value || NO_SE_LEEN.test(n.name.name || '')) return
      if (n.value.type === 'Literal') texto({ ...n.value, value: sinEntidades(String(n.value.value)) , original: n.value }, { ...ctx, atributo: true }, false)
      else andar(n.value, ctx)
      return
    }
    if (t === 'BinaryExpression' && CONDICION.has(n.operator)) { for (const x of [n.left, n.right]) if (!(x.type === 'Literal')) andar(x, ctx); return }
    if (t === 'SwitchCase') { if (n.test && n.test.type !== 'Literal') andar(n.test, ctx); andar(n.consequent, ctx); return }
    if (t === 'CallExpression') {
      andar(n.callee, ctx)
      const nombre = n.callee.type === 'MemberExpression' && !n.callee.computed ? n.callee.property.name : ''
      for (const a of n.arguments) if (!(COMPARAN.has(nombre) && a.type === 'Literal')) andar(a, ctx)
      return
    }
    if (t === 'TaggedTemplateExpression') return
    if ((t === 'Property' || t === 'MemberExpression') && !n.computed) { andar(t === 'Property' ? n.value : n.object, ctx); return }
    if (esTexto(n)) { texto(n, ctx, false); return }
    for (const k of Object.keys(n)) if (!['type', 'start', 'end', 'loc', 'range', 'parent'].includes(k)) andar(n[k], ctx)
  }
  andar(programa.body, { fn: false })

  const cambios = []
  const ediciones = []
  for (const [n, c] of hojas) {
    const real = n.original || n
    const i = info.get(n) || {}
    cambios.push({ pos: real.start, linea: codigo.slice(0, real.start).split('\n').length, viejo: c.viejo, nuevo: c.nuevo, contexto: c.linea, suelta: !!i.suelta })
    if (i.suelta) continue
    const expr = MARCA + '()?' + JSON.stringify(c.nuevo) + ':' + JSON.stringify(c.viejo)
    if (real.type === 'JSXText') ediciones.push([real.start, real.end, '{' + '\n'.repeat(codigo.slice(real.start, real.end).split('\n').length - 1) + expr + '}'])
    else if (real.type === 'TemplateElement') {
      const s = [real.start, real.start + 1].find((x) => codigo.startsWith(real.value.raw, x))
      if (s !== undefined) ediciones.push([s, s + real.value.raw.length, '${' + expr + '}'])
    } else ediciones.push([real.start, real.end, n.original ? '{' + expr + '}' : '(' + expr + ')'])
  }
  if (!ediciones.length) return { codigo, cambios }
  let salida = codigo
  for (const [i, f, x] of ediciones.sort((a, b) => b[0] - a[0])) salida = salida.slice(0, i) + x + salida.slice(f)
  let de = path.relative(path.dirname(ruta), path.join(SRC, 'lib/agrupacion.js')).replace(/\\/g, '/')
  if (!de.startsWith('.')) de = './' + de
  return { codigo: 'import { abiertoPorModulos as ' + MARCA + ' } from ' + JSON.stringify(de) + '; ' + salida, cambios: cambios.sort((a, b) => a.pos - b.pos) }
}

export function unidadOModulo() {
  const marcados = new Set(ARCHIVOS.map((a) => path.join(SRC, a).replace(/\\/g, '/')))
  return {
    name: 'unidad-o-modulo',
    enforce: 'pre', // antes de que React convierta los textos
    buildStart() { for (const a of ARCHIVOS) if (!fs.existsSync(path.join(SRC, a))) this.warn('scripts/unidad-o-modulo.mjs: no existe src/' + a + ' (¿cambió de nombre?)') },
    transform(codigo, id) {
      const ruta = id.split('?')[0].replace(/\\/g, '/')
      if (!marcados.has(ruta) || !/unidad/i.test(codigo)) return null
      try { return { code: convertir(codigo, this.parse(codigo, { lang: 'jsx' }), ruta).codigo, map: null } } catch (e) { this.warn('scripts/unidad-o-modulo.mjs: ' + path.basename(ruta) + ' se dejó con «unidad» (' + e.message + ')'); return null }
    }
  }
}

// node scripts/unidad-o-modulo.mjs [parte del nombre] [--todos]: lista los textos que cambian, para revisarlos.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { parseSync } = await import('vite')
  const filtro = process.argv.slice(2).find((a) => !a.startsWith('--')) || ''
  const todos = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? todos(path.join(dir, d.name)) : /\.jsx?$/.test(d.name) ? [path.join(dir, d.name)] : []))
  const lista = process.argv.includes('--todos') ? todos(SRC) : ARCHIVOS.map((a) => path.join(SRC, a))
  let n = 0
  for (const f of lista.filter((x) => x.replace(/\\/g, '/').includes(filtro))) {
    const codigo = fs.readFileSync(f, 'utf8')
    if (!/unidad/i.test(codigo)) continue
    const r = parseSync(f, codigo, { lang: 'jsx' })
    const { cambios } = convertir(codigo, r.program, f)
    if (!cambios.length) continue
    console.log('\n## ' + path.relative(SRC, f).replace(/\\/g, '/') + ' · ' + cambios.length)
    for (const c of cambios) { n++; console.log(String(c.linea).padStart(5) + (c.suelta ? ' (CONSTANTE) ' : '  ') + JSON.stringify(c.viejo).slice(1, -1) + '  →  ' + JSON.stringify(c.nuevo).slice(1, -1)) }
  }
  console.log('\n' + n + ' textos')
}
