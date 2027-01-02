// «Cambio de URL»: los textos cortos de la pantalla. Funciones puras; se prueban en servidor/test/cambio-urls-textos.test.js.

const DIRECCION = /(?:\b(?:PDF|Recuperado de|Disponible en|Obtenido de)\s*:?\s*)?https?:\/\/\S+/gi
export const sinDirecciones = (t) => String(t || '').replace(DIRECCION, ' ').replace(/\s+/g, ' ').trim()

// Dónde acaba el título: el primer punto seguido de mayúscula que no sea el de un número («publicar. 2. Cómo…») ni el de una inicial («de J. Pérez»).
function finDelTitulo(t) {
  for (const m of t.matchAll(/\.\s+(?=[A-ZÁÉÍÓÚÑÜ¿¡«"“])/g)) if (!/(?:^|\s)(?:\d{1,3}|[A-ZÁÉÍÓÚÑ])$/.test(t.slice(0, m.index))) return m.index
  return t.length
}

// Referencia APA → { titulo, autor: «Pimienta Lastra, R. · 2000» }. La que no sigue ese formato va entera en «titulo».
export function partirReferencia(texto) {
  const t = sinDirecciones(texto)
  const m = /^(.{2,}?)\s*\(((?:19|20)\d{2}[a-z]?|s\.\s?f\.)[^)]*\)\.?\s*(.*)$/.exec(t)
  if (!m || !m[3]) return { titulo: t, autor: '' }
  return { titulo: m[3].slice(0, finDelTitulo(m[3])).replace(/\.$/, ''), autor: m[1].replace(/(\)|[^\s.]{2,})\.$/, '$1') + ' · ' + m[2] }
}

// Una dirección en corto: el sitio y el nombre del archivo.
export function corta(url) {
  let u
  try { u = new URL(url) } catch { return { sitio: '', archivo: String(url || ''), s3: false } }
  let archivo = u.pathname.split('/').filter(Boolean).pop() || ''
  try { archivo = decodeURIComponent(archivo) } catch { /* se deja como está */ }
  const s3 = /^diepo\.sfo3\.(?:cdn\.)?digitaloceanspaces\.com$/.test(u.hostname) // los únicos que Praxia deja ver dentro de la página (app.js)
  return { sitio: s3 ? 'S3 de DIEPO' : u.hostname.replace(/^www\d?\./, ''), archivo, s3 }
}

// Cómo llamar a un enlace que no tiene su referencia: el archivo, o el sitio si el archivo no dice nada («view», «download», «250»).
export function nombreCorto(url) {
  const c = corta(url)
  return /^(?:\d*|view|edit|content|download|full|pdf|index\.\w+)$/i.test(c.archivo) ? c.sitio || c.archivo : c.archivo
}

// El historial por tandas: lo que una persona cambió (o deshizo) de un curso de una sola vez, con menos de 5 minutos entre uno y otro.
// Dentro, un renglón por enlace («enlaces»), cada uno con los guiones donde se cambió. Un intento que no cambió nada y enseguida sí salió no se repite.
export function agruparHistorial(items) {
  const tandas = [], igual = (a, b) => a.documentoId === b.documentoId && a.vieja === b.vieja && a.nueva === b.nueva
  for (const h of items) {
    let t = tandas[tandas.length - 1]
    if (!t || t.quien !== h.quien || t.proyecto !== h.proyecto || t.deshizo !== !!h.deshace || Math.abs(new Date(t.hasta) - new Date(h.creado)) >= 5 * 60000) {
      t = { id: h.id, quien: h.quien, proyecto: h.proyecto, curso: h.curso, deshizo: !!h.deshace, creado: h.creado, filas: [], enlaces: [] }
      tandas.push(t)
    }
    t.hasta = h.creado
    if (h.resultado === 'sin_cambios' && t.filas.some((x) => x.resultado === 'aplicado' && igual(x, h))) continue
    t.filas.push(h)
    const e = t.enlaces.find((x) => x.vieja === h.vieja && x.nueva === h.nueva)
    if (e) e.filas.push(h)
    else t.enlaces.push({ vieja: h.vieja, nueva: h.nueva, filas: [h] })
  }
  return tandas
}

export const cuantos = (n, uno, varios) => n + ' ' + (n === 1 ? uno : varios)

// Lo que salió de un cambio: lo que quedó, lo que hay que mirar en el guion porque pudo quedar hecho, y lo que no se hizo.
const DUDA = new Set(['revisar', 'sin_verificar', 'sin_saber', 'pendiente'])
export const repartir = (l) => ({ bien: l.filter((h) => h.resultado === 'aplicado'), duda: l.filter((h) => DUDA.has(h.resultado)), no: l.filter((h) => h.resultado !== 'aplicado' && !DUDA.has(h.resultado)) })

// La marca corta de un enlace en la lista, después de comparar los dos documentos. tono: 'ok' | 'ojo' | 'mal'.
export function marcaDe({ hoy, nuevo, iguales }) {
  if (nuevo.clase === 'no_abre') return { tono: 'mal', texto: 'El nuevo no abre' }
  if (iguales === true) return { tono: 'ok', texto: 'Mismo archivo' }
  return { tono: 'ojo', texto: hoy.clase === 'no_abre' ? 'El de hoy no abrió' : 'Compárelo usted' }
}

// Lo que se puede decir al comparar el documento de hoy con el del S3. ver: cómo está el enlace ('lista', por cambiar; 'ya_cambiada', el de hoy es el de antes…).
export function veredicto({ hoy, nuevo, iguales }, ver = 'lista') {
  const de = ver === 'ya_cambiada' ? 'de antes' : 'de hoy', falta = ver === 'lista'
  if (nuevo.clase === 'no_abre') return { tono: 'mal', titulo: 'El enlace nuevo no abre', texto: (nuevo.detalle || '') + (falta ? ' No lo cambie hasta corregirlo en la matriz.' : '') }
  if (iguales === true) return { tono: 'ok', titulo: 'Es el mismo archivo', texto: (hoy.dePagina ? 'El de la derecha es idéntico al que ofrece la página ' + de + '.' : 'Los dos son idénticos.') + (falta ? ' Puede cambiarlo.' : '') }
  const mire = 'Mire que sea el mismo documento: el título, los autores y el número de páginas.'
  if (hoy.clase === 'pdf') return iguales === false ? { tono: 'ojo', titulo: 'No son idénticos', texto: 'Puede ser otra edición, o un sitio que arma el PDF cada vez. ' + mire } : { tono: 'ojo', titulo: 'Compárelos', texto: mire }
  if (hoy.clase === 'pagina') return { tono: 'ojo', titulo: 'El enlace ' + de + ' abre una página web', texto: 'A la izquierda está su texto. ' + mire }
  if (hoy.clase === 'no_abre') return { tono: 'ojo', titulo: 'El enlace ' + de + ' no abrió', texto: (hoy.detalle || '') + ' Mire que el de la derecha sea el documento de la referencia.' }
  if (hoy.clase === 'tarde') return { tono: 'ojo', titulo: 'El enlace ' + de + ' tardó demasiado', texto: 'Puede que el sitio esté lento. Vuelva a intentarlo o ábralo en otra pestaña.' }
  return { tono: 'ojo', titulo: 'El ' + de + ' no se puede mostrar aquí', texto: 'Ábralo en otra pestaña y compárelo con el de la derecha.' }
}
