// Orden del S3: pasa las imágenes y audios de cada recurso a su carpeta (Cursos/<Programa>/<Curso>/Unidad-N/Tema-M/Imagenes|Audios, ver carpetas-s3.js), sin espacios ni
// tildes, y deja el recurso apuntando a las direcciones nuevas. Corre solo antes de publicar cada recurso (lanzarPublicar), así que «Volver a publicar lo aprobado» ordena el
// curso; scripts/ordenar-s3.js informa o lo hace por fuera. La copia la hace el servicio de plantillas (POST /almacen/ordenar), que es quien tiene las claves.
// Los archivos originales NO se borran: lo ya montado en Moodle los sigue usando. Los videos no se tocan aquí: su página lleva la dirección por dentro y la rehace su servicio.
import { config } from './config.js'
import { carpetaCurso, carpetaRecurso } from './carpetas-s3.js'

// Admite paréntesis en parejas: hay carpetas como «… Ok. (1)».
const RE_URL = /https:\/\/diepo\.sfo3\.(?:cdn\.)?digitaloceanspaces\.com\/(?:[^\s"'<>()\\?#&]|\([^\s"'<>()\\?#&]*\))+/g
const RE_BASE = /^https:\/\/diepo\.sfo3\.(?:cdn\.)?digitaloceanspaces\.com\//
const BASE = 'https://diepo.sfo3.digitaloceanspaces.com/'
const LIMPIA = /^[A-Za-z0-9._/-]+$/
const LOTE = 40
export const CARPETA_BANCO = BASE + 'Banco%20Imagenes%20DIEPO/'
const COLUMNAS = { imagen_url: 'text', contenido: 'jsonb', actividad: 'jsonb', actividad_guion: 'jsonb', bibliografia: 'jsonb', voz: 'jsonb' }
// imagenes_publicadas no se cambia a propósito: guarda las direcciones que ya están en Moodle y con ella Praxia sabe que no debe borrarlas.

// Carpetas de la raíz que no hace ningún proceso conocido (Roger, 23-12-2026: no se tocan).
const AJENA = /^(moodle|syllabus|Bienvenida_Fundamentos|Recursos Bancos de preguntas|Tecnologia_en_Gestion_del_Servicio_de_Policia|Videos)\//i
const DE_PRAXIA = /(^|\/)(Imagenes|Audiovisuales|Audios)\/|^sin-clasificar\//

// Ruta dentro del S3 de una dirección (sin %20 y compañía), o null si no es del S3 de la DIEPO.
export const claveS3 = (url) => { try { return RE_BASE.test(url) ? decodeURIComponent(url.replace(RE_BASE, '').replace(/[?#].*$/, '')) : null } catch { return null } }
export const esAjena = (clave) => AJENA.test(clave)

export const urlsDe = (texto) => [...new Set((String(texto || '').match(RE_URL) || []).map((u) => u.replace(/[.,;:!]+$/, '')))]
export const cambiarUrls = (texto, mapa) => String(texto).replace(RE_URL, (m) => { const u = m.replace(/[.,;:!]+$/, ''); return (mapa.get(u) || u) + m.slice(u.length) })

// A dónde debe ir una dirección del recurso cuya carpeta es `carpeta`: null (ya está bien o no se toca) o { url, carpeta? } como lo pide el servicio.
export function destinoUrl(url, carpeta) {
  let clave
  try { clave = decodeURIComponent(url.replace(RE_BASE, '')) } catch { return null }
  if (AJENA.test(clave)) return null
  const limpia = BASE + url.replace(RE_BASE, '')
  if (/^Banco[ -]Imagenes[ -]DIEPO\//.test(clave)) return LIMPIA.test(clave) ? null : { url: limpia } // el banco es de todos los cursos: misma carpeta, sin espacios
  if (!DE_PRAXIA.test(clave)) return null
  const tipo = /\.(jpe?g|png|webp|gif|svg)$/i.test(clave) ? 'Imagenes' : /\.mp3$/i.test(clave) ? 'Audios' : null
  if (!tipo) return null
  const destino = carpeta + '/' + tipo
  return clave.startsWith(destino + '/') && !clave.slice(destino.length + 1).includes('/') && LIMPIA.test(clave) ? null : { url: limpia, carpeta: destino }
}

// Pide al servicio de plantillas las copias. simular: solo dice qué haría.
export async function pedirCopias(urls, { simular = false, tiempoMs = 45000 } = {}) {
  const r = await fetch(config.servicioPlantillasUrl + '/almacen/ordenar', { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': config.servicioPlantillasClave }, body: JSON.stringify({ urls, simular }), signal: AbortSignal.timeout(tiempoMs) })
  if (r.status === 404) throw new Error('el servicio de plantillas todavía no tiene esta función: hay que subir su versión nueva primero')
  const d = await r.json().catch(() => null)
  if (!r.ok || !d || !Array.isArray(d.resultado)) throw new Error('el servicio respondió ' + r.status + (d && d.error ? ': ' + d.error : ''))
  return d.resultado
}

// Pide las direcciones nuevas por lotes. Un lote que falla se intenta otra vez (lo ya copiado no se repite) y, si no, esas quedan como error.
export async function resolver(pedidos, pedir, { avance = () => {}, espera = 3000, intentos = 3 } = {}) {
  const salida = []
  for (let k = 0; k < pedidos.length; k += LOTE) {
    const lote = pedidos.slice(k, k + LOTE)
    let r = null; let fallo = ''
    for (let i = 0; i < intentos && !r; i++) { try { r = await pedir(lote) } catch (e) { fallo = String((e && e.message) || e); if (i < intentos - 1) await new Promise((ok) => setTimeout(ok, espera)) } }
    salida.push(...(r || lote.map((x) => ({ url: x.url, nueva: null, estado: 'error', motivo: fallo.slice(0, 160) }))))
    avance(salida.length, pedidos.length)
  }
  return salida
}

const TEXTOS = Object.keys(COLUMNAS).map((c) => `${c}::text AS ${c}`).join(', ')
const DONDE = 'propietario_id = $1 AND proyecto_id = $2 AND id = $3'

// Cambia varias columnas de un recurso solo si siguen igual que cuando se leyeron y no se está generando. Mueve actualizado_en 1 ms: quien lo tenga abierto en el editor recibe
// «cambió desde que lo abrió» en vez de devolver las direcciones viejas. La actividad conserva su fecha de cambio: el disparador (sql/054) la pondría en «ahora» y el
// recurso saldría «sin aprobar», con lo que «Volver a publicar lo aprobado» lo dejaría por fuera. Devuelve los textos guardados, o null si no se cambió.
async function guardar(cliente, clave, antes, despues) {
  const cols = Object.keys(despues)
  const v = [...clave, ...cols.map((c) => despues[c]), ...cols.map((c) => antes[c])]
  const f = (await cliente.query(`SELECT actividad_cambiada_en::text AS f FROM pipeline_recursos WHERE ${DONDE} FOR UPDATE`, clave)).rows[0]
  if (!f) return null
  const r = (await cliente.query(`UPDATE pipeline_recursos SET ${cols.map((c, i) => `${c} = $${i + 4}::${COLUMNAS[c]}`).join(', ')}, actualizado_en = actualizado_en + interval '1 millisecond'
    WHERE ${DONDE} AND estado <> 'EN_PROCESO' AND ${cols.map((c, i) => `${c}::text = $${i + 4 + cols.length}`).join(' AND ')} RETURNING ${TEXTOS}`, v)).rows[0]
  if (!r) return null
  if (cols.includes('actividad')) await cliente.query(`UPDATE pipeline_recursos SET actividad_cambiada_en = $4::timestamptz WHERE ${DONDE}`, [...clave, f.f])
  return Object.fromEntries(cols.map((c) => [c, r[c]]))
}

// Ordena UN recurso. consulta(sql, valores); transaccion(trabajo(cliente)); pedir(lista) → resultado del servicio; anotar(linea): respaldo, antes de confirmar.
// Devuelve { pendientes, movidas, lista, cambiado }. Con simular no cambia la base.
export async function ordenarRecurso({ consulta, transaccion, pedir, clave, rutaCurso, simular = false, anotar = () => {}, opciones }) {
  const f = (await consulta(`SELECT codigo, unidad, estado, ${TEXTOS} FROM pipeline_recursos WHERE ${DONDE}`, clave)).rows[0]
  const nada = { pendientes: 0, movidas: 0, lista: [], cambiado: false }
  if (!f || f.estado === 'EN_PROCESO') return nada
  const carpeta = carpetaRecurso(rutaCurso, f.codigo, f.unidad)
  const pedidos = new Map() // dirección como está escrita → lo que se pide
  for (const c of Object.keys(COLUMNAS)) for (const u of urlsDe(f[c])) { const d = destinoUrl(u, carpeta); if (d) pedidos.set(u, d) }
  if (!pedidos.size) return nada
  const lista = await resolver([...new Map([...pedidos.values()].map((d) => [d.url, d])).values()], pedir, opciones)
  const nuevas = new Map(lista.filter((x) => x.nueva).map((x) => [x.url, x.nueva]))
  const mapa = new Map([...pedidos].filter(([, d]) => nuevas.has(d.url)).map(([u, d]) => [u, nuevas.get(d.url)]))
  if (simular || !mapa.size) return { ...nada, pendientes: pedidos.size, lista }
  const antes = {}, despues = {}
  for (const c of Object.keys(COLUMNAS)) if (f[c]) { const t = cambiarUrls(f[c], mapa); if (t !== f[c]) { antes[c] = f[c]; despues[c] = t } }
  if (!Object.keys(despues).length) return { ...nada, pendientes: pedidos.size, lista }
  const cambiado = await transaccion(async (cliente) => {
    const g = await guardar(cliente, clave, antes, despues)
    if (g) anotar({ clave, antes, despues: g })
    return !!g
  })
  return { pendientes: pedidos.size, movidas: cambiado ? mapa.size : 0, lista, cambiado }
}

// Lo que llama lanzarPublicar. Nunca impide publicar: si algo falla, esas imágenes salen con su dirección de siempre (que sigue sirviendo).
export async function ordenarAntesDePublicar({ consulta, transaccion, propietarioId, proyectoId, recursoId, datos }) {
  if (!config.servicioPlantillasClave) return null
  try {
    const { ruta } = await carpetaCurso(consulta, propietarioId, proyectoId, datos)
    const r = await ordenarRecurso({ consulta, transaccion, pedir: pedirCopias, clave: [propietarioId, proyectoId, recursoId], rutaCurso: ruta, opciones: { intentos: 1 } })
    const malas = r.lista.filter((x) => !x.nueva)
    if (malas.length) console.warn('[orden-s3] ' + proyectoId + ' ' + recursoId + ': ' + malas.length + ' sin mover (' + malas[0].motivo + ')')
    return r
  } catch (e) { console.warn('[orden-s3] ' + proyectoId + ' ' + recursoId + ': ' + ((e && e.message) || e)); return null }
}

// Vuelve atrás con el respaldo del comando: solo los recursos que siguen como quedaron.
export async function deshacer(transaccion, lineas) {
  let hechas = 0
  for (const l of [...lineas].reverse()) if (await transaccion((cliente) => guardar(cliente, l.clave, l.despues, l.antes))) hechas++
  return { hechas, distintas: lineas.length - hechas }
}
