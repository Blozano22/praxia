// «Galería → Imágenes»: reglas de la pantalla para elegir fotos (sin React, con pruebas en fotosSubir.test.mjs). El servidor las vuelve a comprobar.
export const MAX_TANDA = 50
export const MAX_MB = 25
export const ACEPTA = 'image/jpeg,image/png,image/webp,image/avif,.heic,.heif'
const EXTENSION = /\.(jpe?g|png|webp|avif|hei[cf])$/i
const TIPO = /^image\/(jpeg|png|webp|avif|hei[cf])$/i
const BASURA = /^(\.|thumbs\.db$|desktop\.ini$)/i // lo que ponen Windows y Mac en las carpetas

// Separa lo que se puede subir de lo que no. hueco: cuántas caben todavía en la tanda.
export function revisarArchivos(archivos, hueco) {
  const aceptadas = [], rechazadas = []
  const vistas = new Set()
  for (const f of archivos) {
    const nombre = String(f.name || 'foto')
    if (BASURA.test(nombre)) continue
    const clave = nombre + '|' + f.size + '|' + f.lastModified
    if (vistas.has(clave)) continue
    vistas.add(clave)
    if (!EXTENSION.test(nombre) && !TIPO.test(f.type || '')) rechazadas.push({ nombre, motivo: 'no es una foto JPG, PNG, WebP o HEIC' })
    else if (!f.size) rechazadas.push({ nombre, motivo: 'está vacía' })
    else if (f.size > MAX_MB * 1024 * 1024) rechazadas.push({ nombre, motivo: 'pesa más de ' + MAX_MB + ' MB' })
    else if (aceptadas.length >= hueco) rechazadas.push({ nombre, motivo: 'cupo' })
    else aceptadas.push(f)
  }
  return { aceptadas, rechazadas }
}

// Lo rechazado, en frases: primero lo que pasó del cupo (sin listar nombres) y luego cada archivo.
export function avisoRechazadas(rechazadas) {
  if (!rechazadas.length) return ''
  const cupo = rechazadas.filter((x) => x.motivo === 'cupo').length, otras = rechazadas.filter((x) => x.motivo !== 'cupo')
  const partes = []
  if (cupo) partes.push((cupo === 1 ? 'Quedó 1 foto por fuera' : 'Quedaron ' + cupo + ' fotos por fuera') + ': se pueden revisar hasta ' + MAX_TANDA + ' a la vez. Guarde estas y añada las demás después.')
  if (otras.length) partes.push('No se ' + (otras.length === 1 ? 'añadió ' : 'añadieron ') + otras.slice(0, 3).map((x) => '«' + x.nombre + '» (' + x.motivo + ')').join(', ') + (otras.length > 3 ? ' y ' + (otras.length - 3) + ' más' : '') + '.')
  return partes.join(' ')
}

// Archivos soltados sobre la página, también los de dentro de una carpeta. Las entradas se toman enseguida: después del evento el navegador las vacía.
export async function leerSoltado(dt, tope = 500) {
  const entradas = [...((dt && dt.items) || [])].map((i) => (i.kind === 'file' && i.webkitGetAsEntry ? i.webkitGetAsEntry() : null)).filter(Boolean)
  if (!entradas.length) return [...((dt && dt.files) || [])]
  const salida = []
  const leer = async (e) => {
    if (salida.length >= tope) return
    if (e.isFile) { const f = await new Promise((ok) => e.file(ok, () => ok(null))); if (f) salida.push(f); return }
    if (!e.isDirectory) return
    const lector = e.createReader()
    for (;;) { // el navegador entrega la carpeta de a 100
      const grupo = await new Promise((ok) => lector.readEntries(ok, () => ok([])))
      if (!grupo.length) break
      for (const x of grupo) await leer(x)
    }
  }
  for (const e of entradas) await leer(e)
  return salida
}

// Las que vienen marcadas al abrir una carpeta de Drive: todas menos las que ya se guardaron antes, hasta donde quepan.
export function eleccionInicial(carpetas, hueco) {
  const ids = []
  for (const c of carpetas) for (const f of c.fotos) if (!f.ya && ids.length < hueco) ids.push(f.id)
  return new Set(ids)
}
// Marcar o desmarcar una carpeta entera sin pasarse del cupo.
export function alternarCarpeta(elegidas, fotos, hueco) {
  const s = new Set(elegidas), libres = fotos.filter((f) => !f.ya)
  const marcables = libres.length ? libres : fotos
  if (marcables.every((f) => s.has(f.id))) marcables.forEach((f) => s.delete(f.id))
  else for (const f of marcables) if (s.size < hueco) s.add(f.id)
  return s
}

const plano = (s) => String(s || '').normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase()
export const FILTROS = [
  ['todas', 'Todas', (f) => !f.oculta],
  ['con', 'Con uniformados', (f) => !f.oculta && f.uniformados],
  ['sin', 'Sin uniformados', (f) => !f.oculta && !f.uniformados],
  ['mias', 'Subidas por mí', (f) => !f.oculta && f.mia],
  ['quitadas', 'Quitadas', (f) => f.oculta]
]
export function contarFiltros(items) { const c = {}; for (const [k, , f] of FILTROS) c[k] = items.filter(f).length; return c }
// Todas las palabras de la búsqueda, en cualquier orden, sin tildes ni mayúsculas.
export function filtrarFotos(items, filtro, busqueda) {
  const f = (FILTROS.find((x) => x[0] === filtro) || FILTROS[0])[2], palabras = plano(busqueda).split(/\s+/).filter(Boolean)
  return items.filter((x) => { if (!f(x)) return false; if (!palabras.length) return true; const t = plano([x.descripcion, (x.etiquetas || []).join(' '), x.id, x.subidaPor].join(' ')); return palabras.every((p) => t.includes(p)) })
}

// Etiquetas escritas a mano: con coma o Enter; sin repetir y en minúscula, como las guarda el banco.
export function sumarEtiquetas(actuales, texto) {
  const s = [...actuales]
  for (const e of String(texto).split(/[,;\n]/)) { const x = e.replace(/\s+/g, ' ').trim().toLowerCase().slice(0, 40); if (x && !s.includes(x) && s.length < 14) s.push(x) }
  return s
}
export const plural = (n, uno, varios) => n + ' ' + (n === 1 ? uno : varios)
