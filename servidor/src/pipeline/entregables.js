// Actividades «entregables»: se publican y descargan aparte (HTML); el recurso queda con recurso + bibliografía.
// Fuente: matriz «Matriz_IDs_recursos», hoja ACTIVIDADES_AUTOAPRENDIZAJE, columna «Actividad / Entregable». Praxia la lee en vivo
// (cargarEntregables, cada 5 minutos como máximo); esta lista (copiada el 2026-12-17) es solo el respaldo si la hoja no responde.
export const CATEGORIAS_ENTREGABLES = new Set([
  'ACT-G-02', 'ACT-G-07', 'ACT-G-08', 'ACT-G-09', 'ACT-G-10', 'ACT-G-11', 'ACT-G-12',
  'ACT-E-09-TEC', 'ACT-E-10-TEC',
  'ACT-E-01-PRO', 'ACT-E-02-PRO', 'ACT-E-03-PRO', 'ACT-E-04-PRO', 'ACT-E-05-PRO', 'ACT-E-06-PRO', 'ACT-E-07-PRO',
  'ACT-E-09-PRO', 'ACT-E-10-PRO', 'ACT-E-11-PRO', 'ACT-E-12-PRO',
  'ACT-E-04-ESP', 'ACT-E-05-ESP', 'ACT-E-06-ESP', 'ACT-E-07-ESP', 'ACT-E-08-ESP', 'ACT-E-09-ESP', 'ACT-E-10-ESP',
  'ACT-E-11-ESP', 'ACT-E-12-ESP', 'ACT-E-13-ESP',
  'ACT-E-01-DOC', 'ACT-E-02-DOC', 'ACT-E-03-DOC', 'ACT-E-04-DOC', 'ACT-E-05-DOC', 'ACT-E-06-DOC', 'ACT-E-07-DOC',
  'ACT-E-08-DOC', 'ACT-E-09-DOC', 'ACT-E-10-DOC', 'ACT-E-11-DOC', 'ACT-E-12-DOC', 'ACT-E-13-DOC'
])

const FORMACION = { tec: 'TEC', pro: 'PRO', pre: 'PRO', esp: 'ESP', doc: 'DOC', edc: 'EDC' }

// Categoría de la matriz a partir del nombre de la plantilla de actividad:
//   act-g-08-tec-c-v1 → ACT-G-08 (las generales no distinguen formación) · act-e-01-pro-c-v1 → ACT-E-01-PRO
export function categoriaActividad(plantilla) {
  const m = /^act-([ge])-(\d{2})(?:-([a-z]{3}))?(?:-|$)/.exec(String(plantilla || '').toLowerCase().trim())
  if (!m) return null
  if (m[1] === 'g') return 'ACT-G-' + m[2]
  const f = FORMACION[m[3]]
  return f ? 'ACT-E-' + m[2] + '-' + f : null
}

// ---------- lectura en vivo de la matriz ----------
// Hoja pública exportada como CSV. MATRIZ_ENTREGABLES_URL la cambia; vacía = no leer la hoja (solo la lista de respaldo).
// En las pruebas (node --test) no se lee la hoja salvo que se pida con fuente explícita.
const URL_HOJA = 'https://docs.google.com/spreadsheets/d/1w8OsZQHtlLcJ0whtl6NeVGcilFkORbhQ_L81ihlaZFw/export?format=csv&gid=893160965'
const VIGENCIA_MS = 5 * 60 * 1000
let vivo = { conjunto: null, intentoEn: 0, error: null }
let leyendo = null

function urlHoja() {
  if (process.env.MATRIZ_ENTREGABLES_URL !== undefined) return process.env.MATRIZ_ENTREGABLES_URL.trim()
  return process.env.NODE_TEST_CONTEXT ? '' : URL_HOJA
}

// CSV con comillas (RFC 4180) → filas de celdas.
function leerCsv(texto) {
  const t = String(texto || '').replace(/^\uFEFF/, '')
  const filas = []; let fila = [], celda = '', comillas = false
  for (let i = 0; i < t.length; i++) {
    const ch = t[i]
    if (comillas) { if (ch === '"') { if (t[i + 1] === '"') { celda += '"'; i++ } else comillas = false } else celda += ch }
    else if (ch === '"') comillas = true
    else if (ch === ',') { fila.push(celda); celda = '' }
    else if (ch === '\n') { fila.push(celda); filas.push(fila); fila = []; celda = '' }
    else if (ch !== '\r') celda += ch
  }
  if (celda || fila.length) { fila.push(celda); filas.push(fila) }
  return filas
}

const normal = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
const RE_ID = /^ACT-(?:G-\d{2}|E-\d{2}-(?:TEC|PRO|ESP|DOC|EDC))$/

// Del CSV de la hoja: categorías marcadas «Entregable». Lanza error si la hoja no tiene la forma esperada (no se adivina).
export function entregablesDeCsv(texto) {
  const filas = leerCsv(texto)
  const iCab = filas.findIndex((f) => f.some((c) => normal(c) === 'id de la actividad') && f.some((c) => normal(c) === 'actividad entregable'))
  if (iCab < 0) throw new Error('la hoja no trae las columnas «ID de la actividad» y «Actividad / Entregable»')
  const iId = filas[iCab].findIndex((c) => normal(c) === 'id de la actividad')
  const iTipo = filas[iCab].findIndex((c) => normal(c) === 'actividad entregable')
  const conjunto = new Set()
  let validas = 0
  for (const f of filas.slice(iCab + 1)) {
    const id = String(f[iId] || '').trim().toUpperCase()
    if (!RE_ID.test(id)) continue
    validas++
    if (normal(f[iTipo]) === 'entregable') conjunto.add(id)
  }
  if (validas < 5) throw new Error('la hoja trae muy pocas actividades (' + validas + ')')
  return conjunto
}

// Lee la hoja si la copia tiene más de 5 minutos (o si forzar). Si falla, sigue con la última copia buena o con la lista de respaldo.
// Devuelve { conjunto, origen: 'hoja'|'copia'|'respaldo', error? }. Nunca lanza.
export async function cargarEntregables({ forzar = false, fetchFn = fetch, url = urlHoja() } = {}) {
  if (!url) return { conjunto: CATEGORIAS_ENTREGABLES, origen: 'respaldo' }
  // Tras un fallo se reintenta al minuto (no en cada petición: la hoja caída no debe frenar cada pantalla).
  if (!forzar && vivo.intentoEn && Date.now() - vivo.intentoEn < (vivo.error ? 60 * 1000 : VIGENCIA_MS)) return estado()
  if (!leyendo) {
    leyendo = (async () => {
      try {
        const r = await fetchFn(url, { signal: AbortSignal.timeout(8000), redirect: 'follow' })
        if (!r.ok) throw new Error('la hoja respondió ' + r.status)
        vivo = { conjunto: entregablesDeCsv(await r.text()), intentoEn: Date.now(), error: null }
      } catch (e) {
        vivo = { ...vivo, intentoEn: Date.now(), error: String((e && e.message) || e).slice(0, 200) }
        console.warn('[entregables] no se pudo leer la matriz: ' + vivo.error)
      } finally { leyendo = null }
    })()
  }
  await leyendo
  return estado()
}
function estado() {
  if (vivo.conjunto && !vivo.error) return { conjunto: vivo.conjunto, origen: 'hoja' }
  return { conjunto: vivo.conjunto || CATEGORIAS_ENTREGABLES, origen: vivo.conjunto ? 'copia' : 'respaldo', error: vivo.error }
}

// Solo para pruebas.
export function reiniciarEntregables() { vivo = { conjunto: null, intentoEn: 0, error: null }; leyendo = null }

// Con la última lectura de la hoja (o la lista de respaldo). Llamar antes a cargarEntregables() para tenerla al día.
export function esEntregable(plantillaActividad, conjunto = vivo.conjunto || CATEGORIAS_ENTREGABLES) {
  const c = categoriaActividad(plantillaActividad)
  return !!c && conjunto.has(c)
}

// ¿La actividad sale separada (HTML/H5P aparte)? Lo marcado a mano manda (true = dividida, false = unida); sin marca (null) sigue la matriz.
export function actividadSeparada(separadaManual, plantillaActividad, conjunto) {
  if (separadaManual === true) return true
  if (separadaManual === false) return false
  return conjunto ? esEntregable(plantillaActividad, conjunto) : esEntregable(plantillaActividad)
}

// Nombre de archivo ordenable (igual que en Drive): U1-T1-R1-Titulo_del_recurso y su entregable U1-T1-R1.1-ENTREGABLE (queda debajo al ordenar).
// «entregable» puede ser el rótulo del archivo aparte: la actividad de un video que no es entregable sale como U1-T1-R3.1-ACTIVIDAD.
const slug = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60)
export function nombreArchivo({ codigo, id, titulo }, entregable = false) {
  const cod = String(codigo || id || 'recurso').replace(/[^A-Za-z0-9_-]+/g, '_').slice(0, 40) || 'recurso'
  return entregable ? cod + '.1-' + (entregable === true ? 'ENTREGABLE' : entregable) : [cod, slug(titulo)].filter(Boolean).join('-')
}
