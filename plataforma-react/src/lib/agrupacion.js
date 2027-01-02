// Cursos por MÓDULOS (diplomados). Por dentro son iguales a los demás —el módulo 1 es la «unidad 1» y sus códigos siguen siendo U1-T1-R1—; solo cambia la palabra que
// lee la persona. El curso lo dice en datos.agrupacion === 'modulo' (lo pone «Curso piloto» al montarlo); sin ese dato es por unidades, como siempre.
//
// Cómo se cambia la palabra (solo en los textos escritos en Praxia: lo que dicen los documentos —guiones, recursos, nombres de temas— se muestra tal cual):
//   Pantallas de UN curso: no se tocan texto por texto. Están en la lista de scripts/unidad-o-modulo.mjs, que al compilar les deja las dos palabras; cuál se ve depende del
//     curso abierto, que fija la pantalla que lo abre: App.jsx (espacio y editor) o lib/useAgrupacion.js (las que cargan el curso ellas mismas).
//   Listas con cursos de las dos clases, avisos y exportaciones: segunCurso(curso, '3 de 5 unidades') o conAgrupacion(curso, () => …).
//   Textos que se arman por partes o llegan armados: textoDelCurso(…) al texto completo («los guiones de » + cuales), y mensajeDelCurso(…) a los mensajes del servidor.
// Lo usa también el servidor (piloto, avisos): sin dependencias.

export const MODULO = 'modulo'
export const agrupacionDe = (curso) => (curso && typeof curso === 'object' ? curso.agrupacion : curso) === MODULO ? MODULO : null
export const esPorModulos = (curso) => agrupacionDe(curso) === MODULO

// ---- La palabra con su concordancia ------------------------------------------------------------------------------------------
// Lo que puede ir ANTES del nombre (artículos, demostrativos, ordinales…), de femenino a masculino.
const ANTES = {
  la: 'el', las: 'los', una: 'un', unas: 'unos', esta: 'este', estas: 'estos', esa: 'ese', esas: 'esos', aquella: 'aquel', aquellas: 'aquellos', otra: 'otro', otras: 'otros', toda: 'todo', todas: 'todos',
  misma: 'mismo', mismas: 'mismos', ninguna: 'ningún', ningunas: 'ningunos', alguna: 'algún', algunas: 'algunos', primera: 'primer', primeras: 'primeros', segunda: 'segundo', tercera: 'tercer',
  última: 'último', últimas: 'últimos', próxima: 'próximo', nueva: 'nuevo', nuevas: 'nuevos', varias: 'varios', ambas: 'ambos', muchas: 'muchos', pocas: 'pocos', cuántas: 'cuántos', sola: 'solo', única: 'único', propia: 'propio', propias: 'propios',
  cada: 'cada', qué: 'qué', su: 'su', sus: 'sus', demás: 'demás', siguiente: 'siguiente', siguientes: 'siguientes', dos: 'dos', tres: 'tres'
}
// Lo que puede ir DESPUÉS, referido al nombre («unidades ya creadas», «la unidad quedó aprobada»).
const DESPUES = {}
for (const r of 'aprobad,cread,generad,asignad,abiert,cerrad,encontrad,enviad,devuelt,terminad,revisad,seleccionad,repetid,pedid,elegid,complet,incomplet,list,vací,nuev,ambigu,leíd,montad,preparad,guardad,agregad,quitad,ocupad,validad,bloquead,atendid,corregid,eliminad,retirad,trabajad'.split(',')) { DESPUES[r + 'a'] = r + 'o'; DESPUES[r + 'as'] = r + 'os' }
const COPULA = new Set('está están esté estén estaba estaban quedó quedaron queda quedan quedará quedarán quede queden es son sea sean fue fueron sigue siguen'.split(' '))
const ADVERBIO = new Set('ya aún no todavía recién también casi totalmente'.split(' '))
const NOMBRE = /(?<![\p{L}\p{N}_\-/]|\/ )unidad(?:es)?(?![\p{L}\p{N}_\-/])/giu // «/unidades/» y «unidad-a-guiones» son direcciones; «Evaluaciones / Unidad 1», una carpeta de Drive que se llama así en todos los cursos
// Frases en las que la concordancia llega más lejos que la regla general.
const FRASES = [[/Al aprobarlas todas/g, 'Al aprobarlos todos']]

const comoVenia = (original, nuevo) => (original === original.toUpperCase() && original !== original.toLowerCase() && original.length > 1 ? nuevo.toUpperCase() : original[0] !== original[0].toLowerCase() ? nuevo[0].toUpperCase() + nuevo.slice(1) : nuevo)

// Cambios [desde, hasta, texto nuevo] para pasar un texto de unidades a módulos, en orden y sin pisarse. Por posiciones, para poder aplicarlos a un texto partido en trozos
// (lib de compilación: «La unidad {n} quedó aprobada»).
export function cambiosAModulos(texto) {
  const cambios = []
  const poner = (i, original, nuevo) => { const n = comoVenia(original, nuevo); if (n !== original) cambios.push([i, i + original.length, n]) }
  const menciones = [...texto.matchAll(NOMBRE)]
  menciones.forEach((m, k) => {
    // Hacia atrás: palabra por palabra mientras sea un determinante o un número.
    const desde = k ? menciones[k - 1].index + menciones[k - 1][0].length : 0
    const antes = texto.slice(desde, m.index)
    const partes = [...(/(?:(?:\p{L}+|\d+)\s+)*$/u.exec(antes)[0]).matchAll(/[\p{L}\d]+\s+/gu)].map((p) => p[0])
    let i = partes.length
    const palabra = (x) => partes[x].trim()
    while (i > 0 && (Object.hasOwn(ANTES, palabra(i - 1).toLowerCase()) || /^\d+$/.test(palabra(i - 1)))) i--
    let pos = m.index - partes.slice(i).join('').length
    const prep = /(?:^|[^\p{L}\p{N}])(de|a|en|por|con|sin|para|desde|entre)(\s+)$/iu.exec(texto.slice(desde, pos))
    for (let x = i; x < partes.length; x++) {
      const w = palabra(x)
      // «de la unidad» → «del módulo», «a la unidad» → «al módulo».
      if (x === i && prep && w.toLowerCase() === 'la' && /^(?:de|a)$/i.test(prep[1])) cambios.push([pos - prep[2].length, pos + w.length, w === 'LA' ? 'L' : 'l'])
      else if (Object.hasOwn(ANTES, w.toLowerCase())) poner(pos, w, ANTES[w.toLowerCase()])
      pos += partes[x].length
    }
    poner(m.index, m[0], /es$/i.test(m[0]) ? 'módulos' : 'módulo')
    // Hacia adelante, dentro de la misma frase: el adjetivo pegado siempre; el de «quedó/está…» solo si el nombre es el sujeto.
    const sujeto = !prep
    const fin0 = m.index + m[0].length
    const despues = texto.slice(fin0, k + 1 < menciones.length ? menciones[k + 1].index : undefined)
    const corte = despues.search(/[.;:!?()\n]|,\s/)
    let pegado = true
    let copula = false
    for (const p of (corte < 0 ? despues : despues.slice(0, corte)).matchAll(/\S+/g)) {
      const w = (/^\p{L}+/u.exec(p[0]) || [''])[0]
      const c = w.toLowerCase()
      if (Object.hasOwn(DESPUES, c) && (pegado || (copula && sujeto))) { poner(fin0 + p.index, w, DESPUES[c]); continue }
      if (/^\d+$/.test(p[0]) || ADVERBIO.has(c) || c === 'y' || c === 'o') continue
      if (COPULA.has(c)) { copula = true; pegado = false; continue }
      pegado = false
      if (!sujeto) break
    }
  })
  if (menciones.length) for (const [re, nuevo] of FRASES) for (const m of texto.matchAll(re)) cambios.push([m.index, m.index + m[0].length, nuevo])
  return cambios.sort((a, b) => a[0] - b[0])
}

export function enModulos(texto) {
  if (typeof texto !== 'string' || !/unidad/i.test(texto)) return texto
  let salida = ''
  let p = 0
  for (const [i, f, nuevo] of cambiosAModulos(texto)) { salida += texto.slice(p, i) + nuevo; p = f }
  return salida + texto.slice(p)
}

// Un mensaje que llega armado del servidor: lo que va entre «…» es el nombre de un archivo, un botón o un rótulo, y queda tal cual.
export const mensajeEnModulos = (texto) => (typeof texto === 'string' ? texto.split(/(«[^»]*»)/).map((x, i) => (i % 2 ? x : enModulos(x))).join('') : texto)

export const segunCurso = (curso, texto) => (esPorModulos(curso) ? enModulos(texto) : texto)
// Una palabra suelta que se refiere a la unidad y no la nombra («Aprobada», «Completas»): su forma en un curso por módulos.
export const adjetivo = (curso, palabra) => { const n = esPorModulos(curso) && DESPUES[String(palabra).toLowerCase()]; return n ? comoVenia(palabra, n) : palabra }
// Como segunCurso, en todos los textos de una estructura (el resultado del piloto, las filas de una exportación). `salvo`: nombres de campos que no se tocan (lo escrito por personas).
export function enTodo(valor, salvo = []) {
  if (typeof valor === 'string') return enModulos(valor)
  if (Array.isArray(valor)) return valor.map((v) => enTodo(v, salvo))
  if (valor && typeof valor === 'object') return Object.fromEntries(Object.entries(valor).map(([k, v]) => [k, salvo.includes(k) ? v : enTodo(v, salvo)]))
  return valor
}

// ---- El curso que está abierto en la pantalla --------------------------------------------------------------------------------
let abierta = null
let duenio = null
// `quien`: la pantalla que lo fija ('app' o la de lib/useAgrupacion.js). Solo lo suelta quien lo fijó de último: una que se cierra no le quita la palabra a la que se abrió después.
export const fijarAgrupacion = (curso, quien = null) => { abierta = agrupacionDe(curso); duenio = quien }
export const soltarAgrupacion = (quien) => { if (duenio === quien) { abierta = null; duenio = null } }
export const conAgrupacion = (curso, fn) => { const antes = abierta; abierta = agrupacionDe(curso); try { return fn() } finally { abierta = antes } }
export const abiertoPorModulos = () => abierta === MODULO
export const textoDelCurso = (texto) => (abierta === MODULO ? enModulos(texto) : texto)
export const mensajeDelCurso = (texto) => (abierta === MODULO ? mensajeEnModulos(texto) : texto)
export const adjetivoDelCurso = (palabra) => adjetivo(abierta, palabra)
