// Orden del S3: pasa los archivos de los recursos y videos a carpetas y nombres sin espacios ni tildes y deja Praxia apuntando a las direcciones nuevas.
// La copia la hace el servicio de plantillas (POST /almacen/ordenar), que es quien tiene las claves: aquí solo se buscan las direcciones y se cambian en la base.
// Los archivos originales NO se borran (lo ya montado en Moodle los sigue usando). Lo usa scripts/ordenar-s3.js.
const RE_URL = /https:\/\/diepo\.sfo3\.(?:cdn\.)?digitaloceanspaces\.com\/[^\s"'<>()\\?#&]+/g
const SUCIA = /%(?!2D|2E|5F)|[^\x21-\x7e]/i // la dirección limpia no lleva nada codificado
const LOTE = 40
const LOTE_PESADO = 4 // videos y paquetes de edición
const PESADO = /\.(mp4|webm|zip|html?|json)$/i
export const CARPETA_BANCO = 'https://diepo.sfo3.digitaloceanspaces.com/Banco%20Imagenes%20DIEPO/'

const TABLAS = [
  { tabla: 'pipeline_recursos', pk: ['propietario_id', 'proyecto_id', 'id'], cols: { imagen_url: 'text', contenido: 'jsonb', actividad: 'jsonb', actividad_guion: 'jsonb', bibliografia: 'jsonb', voz: 'jsonb' } },
  { tabla: 'videos_trabajos', pk: ['id'], cols: { archivos: 'jsonb' } }
]
// imagenes_publicadas no se cambia a propósito: guarda las direcciones que ya están en Moodle y con ella Praxia sabe que no debe borrarlas.

export const urlsSucias = (texto) => [...new Set((String(texto || '').match(RE_URL) || []).map((u) => u.replace(/[.,;:!]+$/, '')).filter((u) => SUCIA.test(u)))]
export const cambiarUrls = (texto, mapa) => String(texto).replace(RE_URL, (m) => { const u = m.replace(/[.,;:!]+$/, ''); return (mapa.get(u) || u) + m.slice(u.length) })

// Todas las celdas de la base con direcciones por arreglar: [{ tabla, pk, valores, col, tipo, antes, proyecto }]
export async function buscarCeldas(consulta, curso = null) {
  const celdas = []
  for (const { tabla, pk, cols } of TABLAS) {
    for (const [col, tipo] of Object.entries(cols)) {
      const filas = (await consulta(`SELECT ${pk.map((k) => k + '::text AS "' + k + '"').join(', ')}, proyecto_id AS proyecto, ${col}::text AS valor FROM ${tabla}
        WHERE ${col}::text LIKE '%digitaloceanspaces.com/%' AND ($1::text IS NULL OR proyecto_id = $1)`, [curso])).rows
      for (const f of filas) if (urlsSucias(f.valor).length) celdas.push({ tabla, pk, valores: pk.map((k) => f[k]), col, tipo, antes: f.valor, proyecto: f.proyecto })
    }
  }
  return celdas
}

// Pide al servicio las direcciones nuevas, por lotes. pedir(urls) → [{ url, nueva, estado, motivo }]. Un lote que falla se intenta 3 veces (lo ya copiado no se repite) y, si no, esas quedan como error.
export async function resolver(urls, pedir, { avance = () => {}, espera = 3000 } = {}) {
  const lotes = []
  for (const [lista, n] of [[urls.filter((u) => !PESADO.test(u)), LOTE], [urls.filter((u) => PESADO.test(u)), LOTE_PESADO]]) for (let i = 0; i < lista.length; i += n) lotes.push(lista.slice(i, i + n))
  const salida = []
  for (const lote of lotes) {
    let r = null; let fallo = ''
    for (let i = 0; i < 3 && !r; i++) { try { r = await pedir(lote) } catch (e) { fallo = String((e && e.message) || e); if (i < 2) await new Promise((ok) => setTimeout(ok, espera)) } }
    salida.push(...(r || lote.map((url) => ({ url, nueva: null, estado: 'error', motivo: fallo.slice(0, 160) }))))
    avance(salida.length, urls.length)
  }
  return salida
}

// Cambia una celda solo si sigue igual que cuando se leyó (si alguien la editó mientras tanto no se toca y se arregla al repetir). La actividad conserva su fecha de
// cambio: el disparador la pondría en «ahora» y el recurso saldría «sin aprobar», con lo que «Volver a publicar lo aprobado» lo dejaría por fuera.
export async function guardarCelda(cliente, c, de, a) {
  const donde = c.pk.map((k, i) => `${k}::text = $${i + 3}`).join(' AND ')
  const deActividad = c.tabla === 'pipeline_recursos' && c.col === 'actividad'
  await cliente.query('BEGIN')
  try {
    const previa = deActividad ? (await cliente.query(`SELECT actividad_cambiada_en::text AS f FROM pipeline_recursos WHERE ${c.pk.map((k, i) => `${k}::text = $${i + 1}`).join(' AND ')} FOR UPDATE`, c.valores)).rows[0] : null
    const n = (await cliente.query(`UPDATE ${c.tabla} SET ${c.col} = $1::${c.tipo} WHERE ${c.col}::text = $2 AND ${donde}`, [a, de, ...c.valores])).rowCount
    if (n && deActividad) await cliente.query(`UPDATE pipeline_recursos SET actividad_cambiada_en = $1::timestamptz WHERE ${c.pk.map((k, i) => `${k}::text = $${i + 2}`).join(' AND ')}`, [previa.f, ...c.valores])
    await cliente.query('COMMIT')
    return n > 0
  } catch (e) { await cliente.query('ROLLBACK').catch(() => {}); throw e }
}

// Cambia todas las celdas con las direcciones ya copiadas. anotar(linea) recibe el respaldo de cada celda ANTES de cambiarla.
export async function aplicar(cliente, celdas, mapa, anotar) {
  const r = { cambiadas: 0, editadas: 0, sinCambio: 0, proyectos: new Set() }
  for (const c of celdas) {
    const despues = cambiarUrls(c.antes, mapa)
    if (despues === c.antes) { r.sinCambio++; continue }
    // Lo que queda en la base es la forma que le da PostgreSQL (jsonb ordena y espacia): se guarda esa para poder deshacer.
    const guardado = (await cliente.query(`SELECT $1::${c.tipo}::text AS v`, [despues])).rows[0].v
    anotar({ ...c, despues: guardado })
    if (await guardarCelda(cliente, c, c.antes, despues)) { r.cambiadas++; if (c.tabla === 'pipeline_recursos') r.proyectos.add(c.proyecto) } else r.editadas++
  }
  return r
}

// Vuelve atrás con el respaldo: solo las celdas que siguen como las dejó «aplicar».
export async function deshacer(cliente, lineas) {
  let hechas = 0
  for (const c of [...lineas].reverse()) if (await guardarCelda(cliente, c, c.despues, c.antes)) hechas++
  return { hechas, distintas: lineas.length - hechas }
}
