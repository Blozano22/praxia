// Correcciones sobre capturas: el auditor marca y comenta una captura de lo que vio; no depende del recurso, así que sigue ahí aunque se regenere.
// Todo va en píxeles de la captura. Formas: lapiz/marcador { pts }, linea/flecha { x1, y1, x2, y2 }, rect/elipse { x, y, w, h }, texto { x, y, texto, tam }; todas { id, tipo, color, g }.
// Comentarios: { id, x, y (null = de toda la captura), texto, estado, hilo }. Estados: nuevo → pendiente → hecho → cerrado; «reabierto» = el auditor lo devuelve y aún no lo envía.

export const COLORES = [['Rojo', '#e11d48'], ['Naranja', '#f97316'], ['Amarillo', '#facc15'], ['Verde', '#16a34a'], ['Azul', '#2563eb'], ['Azul oscuro', '#13235b'], ['Blanco', '#ffffff']]
export const GROSORES = [['Fino', 2.5], ['Medio', 5], ['Grueso', 9]]
export const nuevoId = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 7)
export const unidad = (c) => c.w / 1000 // los grosores y letras se ven igual en una captura pequeña o grande

const ALTO_LINEA = 1.25
export const lineas = (f) => String(f.texto || '').split('\n')
export const altoTexto = (f) => lineas(f).length * f.tam * ALTO_LINEA

// medir(texto, tam) → ancho; lo da el navegador (canvas). Sin él se estima.
export function cajaDe(f, medir = (t, tam) => t.length * tam * 0.58) {
  if (f.pts) {
    const xs = f.pts.map((p) => p[0]), ys = f.pts.map((p) => p[1]), x = Math.min(...xs), y = Math.min(...ys)
    return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y }
  }
  if (f.x1 !== undefined) return { x: Math.min(f.x1, f.x2), y: Math.min(f.y1, f.y2), w: Math.abs(f.x2 - f.x1), h: Math.abs(f.y2 - f.y1) }
  if (f.tipo === 'texto') return { x: f.x, y: f.y, w: Math.max(f.tam, ...lineas(f).map((t) => medir(t, f.tam))), h: altoTexto(f) }
  return { x: f.x, y: f.y, w: f.w, h: f.h }
}

export function mover(f, dx, dy) {
  if (f.pts) return { ...f, pts: f.pts.map(([x, y]) => [x + dx, y + dy]) }
  if (f.x1 !== undefined) return { ...f, x1: f.x1 + dx, y1: f.y1 + dy, x2: f.x2 + dx, y2: f.y2 + dy }
  return { ...f, x: f.x + dx, y: f.y + dy }
}

// Cambia el tamaño arrastrando una esquina («no», «ne», «so», «se»): la opuesta se queda quieta.
export function ajustar(f, esquina, px, py, medir) {
  const a = cajaDe(f, medir), izq = esquina[1] === 'o', arr = esquina[0] === 'n'
  const fx = izq ? a.x + a.w : a.x, fy = arr ? a.y + a.h : a.y, MIN = 4
  let w = Math.max(MIN, izq ? fx - px : px - fx), h = Math.max(MIN, arr ? fy - py : py - fy)
  if (f.tipo === 'texto') {
    const s = Math.max(8 / f.tam, w / a.w)
    w = a.w * s; h = a.h * s
    return { ...f, tam: f.tam * s, x: izq ? fx - w : fx, y: arr ? fy - h : fy }
  }
  const x = izq ? fx - w : fx, y = arr ? fy - h : fy
  if (f.pts) return { ...f, pts: f.pts.map(([p, q]) => [x + (a.w ? ((p - a.x) / a.w) * w : 0), y + (a.h ? ((q - a.y) / a.h) * h : 0)]) }
  return { ...f, x, y, w, h }
}

// Con Mayús: líneas a 0°, 45° o 90° y figuras iguales de ancho y alto.
export function recto(x0, y0, x, y, figura) {
  const dx = x - x0, dy = y - y0
  if (figura) { const l = Math.max(Math.abs(dx), Math.abs(dy)); return [x0 + Math.sign(dx || 1) * l, y0 + Math.sign(dy || 1) * l] }
  const a = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4), l = Math.hypot(dx, dy)
  return [x0 + Math.cos(a) * l, y0 + Math.sin(a) * l]
}

const n1 = (v) => Math.round(v * 10) / 10
// Trazo a mano alzada suavizado: curvas por los puntos medios.
export function camino(pts) {
  if (!pts.length) return ''
  if (pts.length < 3) return 'M' + pts.map((p) => n1(p[0]) + ' ' + n1(p[1])).join('L') + (pts.length === 1 ? 'l.1 0' : '')
  let d = 'M' + n1(pts[0][0]) + ' ' + n1(pts[0][1])
  for (let i = 1; i < pts.length - 1; i++) d += 'Q' + n1(pts[i][0]) + ' ' + n1(pts[i][1]) + ' ' + n1((pts[i][0] + pts[i + 1][0]) / 2) + ' ' + n1((pts[i][1] + pts[i + 1][1]) / 2)
  const u = pts[pts.length - 1]
  return d + 'L' + n1(u[0]) + ' ' + n1(u[1])
}
export function sumarPunto(pts, p, min) {
  const u = pts[pts.length - 1]
  return u && Math.hypot(p[0] - u[0], p[1] - u[1]) < min ? pts : [...pts, p]
}

// Punta de la flecha y hasta dónde llega la línea (para que no asome por la punta).
export function flecha(f) {
  const a = Math.atan2(f.y2 - f.y1, f.x2 - f.x1), largo = Math.hypot(f.x2 - f.x1, f.y2 - f.y1), t = Math.min(f.g * 4.2, Math.max(largo * 0.6, f.g * 2))
  const p = (ang, l) => [f.x2 - Math.cos(ang) * l, f.y2 - Math.sin(ang) * l], [ax, ay] = p(a - 0.46, t), [bx, by] = p(a + 0.46, t), [lx, ly] = p(a, t * 0.7)
  return { x: lx, y: ly, d: 'M' + n1(f.x2) + ' ' + n1(f.y2) + 'L' + n1(ax) + ' ' + n1(ay) + 'L' + n1(bx) + ' ' + n1(by) + 'Z' }
}

// ¿Quedó algo dibujado o fue un clic sin arrastrar?
export const seVe = (f, min) => (f.pts ? f.pts.length > 1 : f.tipo === 'texto' ? !!f.texto.trim() : f.x1 !== undefined ? Math.hypot(f.x2 - f.x1, f.y2 - f.y1) > min : f.w > min && f.h > min)

// El número corre por toda la revisión y se fija al crear el comentario (n): «la 3» sigue siendo la 3 aunque después se agreguen otras.
export function numerar(capturas) {
  const m = new Map()
  capturas.forEach((c) => c.comentarios.forEach((x) => m.set(x.id, x.n || m.size + 1)))
  return m
}
export const siguienteNumero = (capturas) => Math.max(0, ...numerar(capturas).values()) + 1
export const todos = (capturas) => capturas.flatMap((c) => c.comentarios.map((x) => ({ ...x, captura: c.id })))
export const cuantos = (capturas, ...estados) => todos(capturas).filter((x) => estados.includes(x.estado)).length

// Dónde va el número de cada comentario sobre la imagen. Los de toda la captura no tienen punto: si es el único comentario y hay dibujos, va junto al primero; si no, en la esquina, uno al lado del otro.
// esc: píxeles de pantalla por píxel de la captura (el número siempre mide 32 en pantalla).
export function ubicar(captura, esc, medir) {
  const cs = captura.comentarios, fila = Math.max(1, Math.floor((captura.w * esc - 12) / 42)), f = cs.length === 1 && captura.formas[0]
  let i = 0
  return cs.map((c) => {
    if (c.x !== null) return c
    if (f) { const b = cajaDe(f, medir), aire = (f.g || 0) / 2 + 4 / esc; return { ...c, x: Math.max(0, Math.min(b.x + b.w + aire, captura.w - 34 / esc)), y: Math.min(captura.h, Math.max(b.y - aire, 34 / esc)) } }
    const n = i++
    return { ...c, x: (12 + (n % fila) * 42) / esc, y: (44 + Math.floor(n / fila) * 42) / esc }
  })
}

// Por qué todavía no se puede enviar ('' = ya se puede).
export function faltaParaDevolver(capturas) {
  const i = capturas.findIndex((c) => !c.comentarios.length)
  if (i >= 0) return 'La captura ' + (i + 1) + ' no tiene comentarios: diga qué hay que cambiar o quítela.'
  const h = cuantos(capturas, 'hecho', 'pendiente') // «pendiente» en manos del auditor: diseño lo devolvió por el chat sin marcarlas
  if (h) return h === 1 ? 'Falta revisar 1 corrección que diseño ya hizo.' : 'Falta revisar ' + h + ' correcciones que diseño ya hizo.'
  if (!cuantos(capturas, 'nuevo', 'reabierto')) return 'Agregue al menos una corrección.'
  return ''
}
export function faltaParaEntregar(capturas) {
  const p = cuantos(capturas, 'pendiente')
  return p ? (p === 1 ? 'Falta 1 corrección por marcar como hecha.' : 'Faltan ' + p + ' correcciones por marcar como hechas.') : ''
}
export const puedeAprobar = (capturas) => todos(capturas).every((x) => x.estado === 'cerrado')
export const cambiarComentario = (capturas, id, f) => capturas.map((c) => (c.comentarios.some((x) => x.id === id) ? { ...c, comentarios: c.comentarios.map((x) => (x.id === id ? { ...x, ...(typeof f === 'function' ? f(x) : f) } : x)) } : c))
// Dos personas (o dos pestañas) cambiaron a la vez: a lo guardado por la otra (suyas) se le suma lo que cambié yo desde lo último que vi (base).
const orden = (k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v) // la base de datos devuelve los campos en otro orden
const igual = (a, b) => JSON.stringify(a, orden) === JSON.stringify(b, orden)
function unir(base, mias, suyas, juntar) {
  const b = new Map(base.map((x) => [x.id, x])), m = new Map(mias.map((x) => [x.id, x])), s = new Set(suyas.map((x) => x.id))
  return [...suyas.flatMap((x) => { const mia = m.get(x.id), era = b.get(x.id); return mia ? [igual(mia, era) ? x : igual(x, era) ? mia : juntar(era || x, mia, x)] : era && igual(era, x) ? [] : [x] }), ...mias.filter((x) => !s.has(x.id) && (!b.has(x.id) || !igual(b.get(x.id), x)))]
}
export function mezclar(base, mias, suyas) {
  const l = unir(base, mias, suyas, (era, mia, suya) => ({ ...suya, parte: mia.parte === era.parte ? suya.parte : mia.parte, formas: unir(era.formas, mia.formas, suya.formas, (_, f) => f), comentarios: unir(era.comentarios, mia.comentarios, suya.comentarios, (_, c) => c) }))
  const suyos = new Set(todos(suyas).map((x) => x.id)), usados = new Set(todos(l).filter((x) => suyos.has(x.id)).map((x) => x.n))
  let n = Math.max(0, ...todos(l).map((x) => x.n || 0)) // si los dos usaron el mismo número, el mío pasa al siguiente
  return l.map((c) => ({ ...c, comentarios: c.comentarios.map((x) => (suyos.has(x.id) || !usados.has(x.n) ? x : { ...x, n: ++n })) }))
}
// Lo que ve diseño: nada de lo que el auditor todavía no ha enviado.
export const paraDiseno = (capturas) => capturas.map((c) => ({ ...c, comentarios: c.comentarios.filter((x) => x.estado !== 'nuevo').map((x) => (x.estado === 'reabierto' ? { ...x, estado: 'hecho', hilo: x.hilo.slice(0, -1) } : x)) })).filter((c) => c.comentarios.length)
// El mensaje con que se pide la corrección de cada parte → [{ parte, mensaje }]. Queda también en la conversación.
export function resumenPorParte(capturas) {
  const m = new Map(), num = numerar(capturas)
  for (const c of capturas) for (const x of c.comentarios) {
    if (!['nuevo', 'reabierto'].includes(x.estado)) continue
    const texto = x.estado === 'reabierto' && x.hilo.length ? x.hilo[x.hilo.length - 1].texto : x.texto
    m.set(c.parte, [...(m.get(c.parte) || []), num.get(x.id) + '. ' + texto])
  }
  return [...m].map(([parte, l]) => ({ parte, mensaje: ('Marcado en las capturas:\n' + l.join('\n')).slice(0, 4000) }))
}
export const devolver = (capturas) => capturas.map((c) => ({ ...c, comentarios: c.comentarios.map((x) => (['nuevo', 'reabierto'].includes(x.estado) ? { ...x, estado: 'pendiente' } : x)) }))
