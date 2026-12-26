// Pasa los videos ya hechos a la carpeta de su curso en el S3 (…/Unidad-N/Tema-M/Videos y /Editables). La copia, la página del video y la de Drive las rehace el servicio
// de videos (POST /publicados/ordenar), uno por llamada y sin volver a producirlos; aquí solo se eligen y se guardan las direcciones nuevas en videos_trabajos.archivos.
// Los archivos viejos no se borran. Lo usa scripts/ordenar-s3.js --videos. Con --bibliografia (POST /publicados/bibliografia) la página queda además con su pestaña
// «Bibliografía»: el servicio lee las referencias en el guion del recurso (Praxia no las guarda por video). Los videos nuevos ya salen con ella.
import { carpetaRecurso } from './carpetas-s3.js'
import { claveS3, esAjena } from './orden-s3.js'
import { codigoBase, destinoDe, seReintenta, soloArchivos, tienePreparando } from './videos/servicio.js'

const de = (a, junto, separado) => a[junto] || a[separado] || ''
const unicos = (l) => [...new Set(l.filter(Boolean))]

// Los videos entregados del curso: el último de cada recurso, y solo si no hay otro más nuevo produciéndose (ese ya saldrá en su carpeta).
export const SQL_VIDEOS = `
  SELECT v.id, v.codigo, v.titulo, v.archivos, v.archivos::text AS texto, r.unidad, r.tema, r.enlace_guion AS guion
    FROM videos_trabajos v
    LEFT JOIN pipeline_recursos r ON r.propietario_id = v.propietario_id AND r.proyecto_id = v.proyecto_id AND r.id = v.recurso_id
   WHERE v.propietario_id = $1 AND v.proyecto_id = $2 AND v.estado = 'subido'
     AND NOT EXISTS (SELECT 1 FROM videos_trabajos n WHERE n.propietario_id = v.propietario_id AND n.proyecto_id = v.proyecto_id AND n.recurso_id = v.recurso_id
                     AND n.estado NOT IN ('error', 'cancelado', 'rechazada', 'borrada', 'fallo_envio') AND (n.pedido_en, n.id::text) > (v.pedido_en, v.id::text))
   ORDER BY v.codigo, v.id`

// Qué se le pide al servicio por un video: { pedido } o { omitido: motivo } o {} (ya está en su sitio). Con `bibliografia` se piden todos, también los que ya están.
export function pedidoVideo(fila, rutaCurso, bibliografia = false) {
  const l = soloArchivos(fila.archivos)
  if (tienePreparando(fila.archivos) || seReintenta(fila.archivos)) return { omitido: 'todavía se están preparando sus archivos' }
  const videos = unicos(l.map((a) => de(a, 'videoUrl', 'video_url'))), paginas = unicos(l.map((a) => de(a, 'paginaUrl', 'pagina_url'))), zips = unicos(l.map((a) => a.editablesUrl))
  if (!videos.length && !paginas.length) return { omitido: 'no tiene copia en el S3' }
  if (videos.length > 1 || paginas.length > 1 || zips.length > 1) return { omitido: 'tiene varios archivos del mismo tipo' }
  const claves = [...videos, ...paginas, ...zips].map(claveS3)
  if (claves.includes(null)) return { omitido: 'su dirección no es del S3 de la DIEPO' }
  if (claves.some(esAjena)) return { omitido: 'está en una carpeta que no se toca' }
  const carpeta = carpetaRecurso(rutaCurso, fila.codigo, fila.unidad)
  if (bibliografia && !/^https?:\/\//.test(fila.guion || '')) return { omitido: 'su recurso no tiene guion' }
  if (!bibliografia && paginas.length && claves.every((k) => k.startsWith(carpeta + '/'))) return {}
  const principal = l.find((a) => de(a, 'paginaUrl', 'pagina_url')) || l.find((a) => de(a, 'videoUrl', 'video_url'))
  return { pedido: { carpeta_s3: carpeta, destino: destinoDe(fila), video_url: videos[0] || null, pagina_url: paginas[0] || null, editables_url: zips[0] || null, enlace_drive: principal.enlace || null,
    ...(bibliografia ? { guion_url: fila.guion, codigo: codigoBase(fila.codigo) } : {}) } }
}

// Lo que respondió el servicio solo se acepta si trae todo lo que había y quedó en la carpeta pedida.
function comprobar(r, pedido) {
  for (const c of ['video_url', 'pagina_url', 'editables_url']) {
    if (!r[c]) { if (pedido[c]) throw new Error('el servicio no devolvió ' + c); continue }
    const k = claveS3(r[c])
    if (!k || !k.startsWith(pedido.carpeta_s3 + '/')) throw new Error('el servicio devolvió ' + c + ' en otra carpeta')
  }
}

function conNuevas(archivos, r) {
  const conPagina = archivos.some((a) => a && de(a, 'paginaUrl', 'pagina_url'))
  return archivos.map((a) => {
    if (!a || typeof a !== 'object') return a
    const n = { ...a }
    if (r.video_url && de(a, 'videoUrl', 'video_url')) { delete n.video_url; n.videoUrl = r.video_url }
    if (r.pagina_url && (de(a, 'paginaUrl', 'pagina_url') || (!conPagina && de(a, 'videoUrl', 'video_url')))) { delete n.pagina_url; n.paginaUrl = r.pagina_url }
    if (r.editables_url && a.editablesUrl) n.editablesUrl = r.editables_url
    return n
  })
}

// Solo si la fila sigue como se leyó: si regeneraron el video o rehicieron sus editables mientras tanto, no se pisa. No mueve la fecha (la galería ordena por ella).
const cambiar = async (consulta, id, antes, despues) => (await consulta("UPDATE videos_trabajos SET archivos = $2::jsonb WHERE id = $1 AND estado = 'subido' AND archivos::text = $3 RETURNING archivos::text AS texto", [id, despues, antes])).rows[0]

// Ordena los videos de un curso, de a uno. pedir(pedido) → respuesta del servicio. Devuelve [{ codigo, estado, motivo?, antes?, despues?, mb? }].
// estado: en_su_sitio | omitido | pendiente (simular) | ordenado | cambio (se editó mientras tanto) | sin_bibliografia | error
export async function ordenarVideos({ consulta, pedir, clave, rutaCurso, simular = false, bibliografia = false, anotar = () => {}, avance = () => {} }) {
  const salida = []
  for (const f of (await consulta(SQL_VIDEOS, clave)).rows) {
    const { pedido, omitido } = pedidoVideo(f, rutaCurso, bibliografia)
    const x = { codigo: f.codigo || f.titulo || f.id, estado: omitido ? 'omitido' : pedido ? 'pendiente' : 'en_su_sitio', motivo: omitido }
    if (pedido) {
      try {
        const r = await pedir({ ...pedido, simular })
        if (bibliografia && r.estado === 'sin_bibliografia') { x.estado = 'sin_bibliografia'; x.motivo = 'su guion no trae referencias'; salida.push(x); avance(x); continue }
        if (r.referencias) x.referencias = r.referencias
        x.mb = Number(r.mb) || 0; x.antes = pedido.pagina_url || pedido.video_url; x.despues = r.pagina_url || r.video_url
        if (simular && bibliografia && r.estado === 'ya_estaba' && x.antes === x.despues) x.estado = 'en_su_sitio' // ya la tiene
        if (!simular) {
          comprobar(r, pedido)
          if (bibliografia && r.estado === 'ya_estaba' && x.antes === x.despues) { x.estado = 'en_su_sitio'; salida.push(x); avance(x); continue }
          const g = await cambiar(consulta, f.id, f.texto, JSON.stringify(conNuevas(f.archivos, r)))
          if (g) anotar({ video: f.id, antes: f.texto, despues: g.texto })
          x.estado = g ? 'ordenado' : 'cambio'
          if (['no_esta', 'sin_enlace'].includes(r.drive)) x.motivo = 'su página no está en Drive: solo se cambió la del S3'
        }
      } catch (e) {
        if (/no reconoce esta acción|respondió 404/.test((e && e.message) || '')) throw new Error('El servicio de videos todavía no tiene esta función: hay que subir su versión nueva primero.')
        x.estado = 'error'; x.motivo = String((e && e.message) || e).slice(0, 200)
      }
    }
    salida.push(x); avance(x)
  }
  return salida
}

// Vuelve atrás con el respaldo: solo los que siguen como quedaron (la página de Drive queda con las direcciones nuevas, que siguen sirviendo).
export async function deshacerVideos(consulta, lineas) {
  let hechas = 0
  for (const l of [...lineas].reverse()) if (await cambiar(consulta, l.video, l.despues, l.antes)) hechas++
  return { hechas, distintas: lineas.length - hechas }
}
