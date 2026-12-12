// Informe de la bibliografía leída por Praxia: TODAS las lecturas que aparecen en «Lecturas por syllabus», con las URL de sus referencias (una por fila).
// Funciones puras: sin base de datos; las consultas están en consultas.js (bibInforme*).
const ESTADO_LECTURA = { pendiente: 'Pendiente', procesando: 'En proceso', listo: 'Terminada', error: 'Con error' }
const ESTADO_FUENTE = { pendiente: 'Pendiente', resuelta: 'Con texto', parcial: 'Parcial', sin_acceso: 'Sin acceso', error: 'Error' }
// Enlace de una referencia: el de la página realmente leída (url_final), si no el del syllabus, si no el DOI.
const enlaceDe = f => f.url_final || f.url || (f.doi ? 'https://doi.org/' + f.doi : '')
const BLOQUEO = /perfdrive\.com|captcha|botmanager/i   // páginas con las que un sitio frena a los programas: el enlace «leído» no es la fuente
const CATEGORIA = { basica: 'Básica', complementaria: 'Complementaria' }
const cuando = d => (d ? new Intl.DateTimeFormat('es-CO', { timeZone: 'America/Bogota', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(d)) : '')

// Una fila por LECTURA (como la pantalla, de la más reciente a la más antigua) y una fila por cada enlace de sus referencias.
// El nombre sale como en la pantalla: curso vinculado, si no el nombre del documento del syllabus, si no «Sin syllabus vinculado».
export function armarInforme(proyectos, lecturas, fuentes) {
  const porTrabajo = new Map()
  fuentes.forEach(f => { if (!porTrabajo.has(f.trabajo_id)) porTrabajo.set(f.trabajo_id, []); porTrabajo.get(f.trabajo_id).push(f) })
  const proyecto = new Map(proyectos.map(p => [p.propietario_id + '|' + p.id, p]))
  const docUrl = d => (d ? 'https://docs.google.com/document/d/' + d : '')
  // Una lectura puede venir repetida (sirve a dos syllabus): se toma una vez, con el syllabus que la tiene guardada en su ficha.
  const unicas = new Map()
  lecturas.forEach(t => { const a = unicas.get(t.id); if (!a || (t.vinculada_app && !a.vinculada_app)) unicas.set(t.id, t) })
  const orden = [...unicas.values()].sort((a, b) => new Date(b.creado) - new Date(a.creado))
  const resumen = [], referencias = [], enlaces = []
  for (const t of orden) {
    const p = t.proyecto_id ? proyecto.get(t.propietario_id + '|' + t.proyecto_id) : null
    const nombre = (p && p.curso) || t.syllabus_titulo || 'Sin syllabus vinculado'
    const fecha = cuando(t.creado)
    const etiqueta = nombre + '\n' + fecha   // la fecha distingue lecturas del mismo syllabus
    const fs_ = porTrabajo.get(t.id) || []
    const cuenta = pred => fs_.filter(pred).length
    const base = { syllabus: etiqueta, nombre, fecha, responsable: t.responsable || '', programa: (p && p.programa) || '', syllabus_url: (p && p.syllabus_url) || docUrl(t.syllabus_doc) }
    resumen.push({ ...base, lectura: ESTADO_LECTURA[t.estado] || t.estado, total: fs_.length,
      basicas: cuenta(f => f.categoria === 'basica'), complementarias: cuenta(f => f.categoria === 'complementaria'),
      leidas: cuenta(f => f.estado === 'resuelta'), sin_acceso: cuenta(f => f.estado === 'sin_acceso'), con_error: cuenta(f => f.estado === 'error'),
      con_enlace: cuenta(f => enlaceDe(f)), sin_enlace: cuenta(f => !enlaceDe(f)) })
    const vistos = new Set()
    fs_.forEach(f => {
      // Una fila por cada enlace distinto de la referencia: el escrito en el syllabus, el de la página realmente leída (si cambió) y el DOI.
      const fila = (tipo, enlace) => { const k = tipo + '\u0000' + enlace; if (enlace && !vistos.has(k)) { vistos.add(k); enlaces.push({ ...base, n: f.orden + 1, tipo_enlace: tipo, enlace }) } }
      fila('Escrito en el syllabus', f.url)
      fila(BLOQUEO.test(f.url_final || '') ? 'Página de bloqueo del sitio (no es la fuente)' : 'Realmente leído', f.url_final)
      fila('DOI', f.doi ? 'https://doi.org/' + f.doi : '')
      referencias.push({ ...base, n: f.orden + 1, unidad: f.unidad || '', categoria: CATEGORIA[f.categoria] || '', tipo: f.tipo || '',
        referencia: f.referencia_apa || f.entrada_cruda || '', anio: f.anio || '', estado: ESTADO_FUENTE[f.estado] || f.estado,
        enlace: enlaceDe(f), url_syllabus: f.url || '', url_leida: f.url_final || '', doi: f.doi ? 'https://doi.org/' + f.doi : '' })
    })
  }
  // Syllabus distintos: lecturas con las mismas referencias son el mismo syllabus (cada nueva lectura crea una fila más).
  const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9áéíóúñ]+/g, ' ').trim().slice(0, 80)
  const grupos = new Map()
  orden.forEach((t, i) => {   // de la más reciente a la más antigua; resumen va en el mismo orden
    const fs_ = porTrabajo.get(t.id) || []
    const clave = fs_.map(f => norm(f.entrada_cruda || f.referencia_apa)).sort().join('|')
    const g = grupos.get(clave) || { nombre: '', lecturas: 0, referencias: fs_.length }
    if (!g.nombre || g.nombre === 'Sin syllabus vinculado') g.nombre = resumen[i].nombre
    g.lecturas++
    grupos.set(clave, g)
  })
  const vistosNombre = new Map()
  const syllabus = [...grupos.values()].map(g => {
    const n = (vistosNombre.get(g.nombre) || 0) + 1; vistosNombre.set(g.nombre, n)
    return { syllabus: n > 1 ? g.nombre + ' (versión ' + n + ')' : g.nombre, lecturas: g.lecturas, referencias: g.referencias }
  }).sort((a, b) => b.lecturas - a.lecturas)
  return { resumen, referencias, enlaces, syllabus }
}

const xml = v => String(v ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

// fusionar = nombre del campo de la 1.ª columna: las filas seguidas con el mismo valor se combinan en una celda centrada (un solo nombre por syllabus).
// Con celdas combinadas el filtro automático de Excel no sirve (mostraría solo la primera fila de cada grupo), por eso esa hoja va sin filtro.
function hoja(nombre, columnas, filas, fusionar) {
  const grupos = []   // [índice de fila, largo]
  if (fusionar) filas.forEach((f, i) => { const g = grupos[grupos.length - 1]; if (g && filas[g[0]][fusionar] === f[fusionar]) g[1]++; else grupos.push([i, 1]) })
  const inicio = new Map(grupos), dentro = new Set()
  grupos.forEach(([i, n]) => { for (let k = 1; k < n; k++) dentro.add(i + k) })
  const celda = (v, num, ajuste) => '<Cell' + (ajuste ? ' ss:StyleID="w"' : '') + '><Data ss:Type="' + (num ? 'Number' : 'String') + '">' + xml(v) + '</Data></Cell>'
  return '<Worksheet ss:Name="' + xml(nombre) + '"><Table>' + columnas.map(c => '<Column ss:Width="' + c.ancho + '"/>').join('') +
    '<Row ss:StyleID="h">' + columnas.map(c => celda(c.titulo)).join('') + '</Row>' +
    filas.map((f, i) => '<Row>' + columnas.map((c, j) => {
      if (fusionar && j === 0) {
        if (dentro.has(i)) return ''
        const n = inicio.get(i)
        return '<Cell ss:StyleID="c"' + (n > 1 ? ' ss:MergeDown="' + (n - 1) + '"' : '') + '><Data ss:Type="String">' + xml(f[c.campo]) + '</Data></Cell>'
      }
      const c1 = celda(f[c.campo], c.num && f[c.campo] !== '', c.ajuste)
      return fusionar && j === 1 && dentro.has(i) ? c1.replace('<Cell', '<Cell ss:Index="2"') : c1
    }).join('') + '</Row>').join('') +
    '</Table><WorksheetOptions xmlns="urn:schemas-microsoft-com:office:excel"><FreezePanes/><SplitHorizontal>1</SplitHorizontal><TopRowBottomPane>1</TopRowBottomPane></WorksheetOptions>' +
    (fusionar ? '' : '<AutoFilter x:Range="R1C1:R' + (filas.length + 1) + 'C' + columnas.length + '" xmlns="urn:schemas-microsoft-com:office:excel"/>') + '</Worksheet>'
}

// Excel 2003 XML (lo abre Excel sin dependencias nuevas; puede avisar del formato al abrir: aceptar).
// Hoja 1: cada enlace en su fila bajo el nombre de su lectura (celda combinada y centrada). Hoja 2: una fila por lectura. Hoja 3: detalle por referencia.
export function libroExcel({ resumen, referencias, enlaces, syllabus }) {
  const S = [['Syllabus', 'syllabus', 380], ['Lecturas', 'lecturas', 70, 1], ['Referencias', 'referencias', 80, 1]]
  const E = [['Syllabus (lectura)', 'syllabus', 320], ['Montado por', 'responsable', 130], ['Nº', 'n', 35, 1], ['Tipo de enlace', 'tipo_enlace', 190], ['Enlace', 'enlace', 650]]
  const R = [['Syllabus', 'nombre', 300], ['Fecha de la lectura', 'fecha', 120], ['Montado por', 'responsable', 130], ['Lectura', 'lectura', 90], ['Total referencias', 'total', 80, 1], ['Básicas', 'basicas', 60, 1], ['Complementarias', 'complementarias', 90, 1],
    ['Leídas', 'leidas', 60, 1], ['Sin acceso', 'sin_acceso', 70, 1], ['Con error', 'con_error', 60, 1], ['Con enlace', 'con_enlace', 60, 1], ['Sin enlace', 'sin_enlace', 60, 1], ['Programa', 'programa', 140], ['Syllabus (enlace)', 'syllabus_url', 300]]
  const D = [['Syllabus', 'nombre', 260], ['Fecha de la lectura', 'fecha', 120], ['Nº', 'n', 35, 1], ['Unidad', 'unidad', 50, 1], ['Categoría', 'categoria', 90], ['Tipo', 'tipo', 70], ['Referencia (APA)', 'referencia', 420], ['Año', 'anio', 45],
    ['Estado', 'estado', 80], ['Enlace usado', 'enlace', 260], ['Enlace en el syllabus', 'url_syllabus', 260], ['Enlace realmente leído', 'url_leida', 260], ['DOI', 'doi', 200]]
  const col = a => a.map(([titulo, campo, ancho, num]) => ({ titulo, campo, ancho, num }))
  return '<?xml version="1.0" encoding="UTF-8"?>\n<?mso-application progid="Excel.Sheet"?>\n' +
    '<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet" xmlns:x="urn:schemas-microsoft-com:office:excel">' +
    '<Styles><Style ss:ID="c"><Alignment ss:Horizontal="Center" ss:Vertical="Center" ss:WrapText="1"/><Font ss:Bold="1"/></Style><Style ss:ID="w"><Alignment ss:Vertical="Top" ss:WrapText="1"/></Style><Style ss:ID="h"><Font ss:Bold="1" ss:Color="#FFFFFF"/><Interior ss:Color="#1C4162" ss:Pattern="Solid"/></Style></Styles>' +
    hoja('Syllabus', col(S), syllabus) + hoja('Enlaces por syllabus', col(E), enlaces, 'syllabus') + hoja('Lecturas', col(R), resumen) + hoja('Referencias', col(D), referencias) + '</Workbook>'
}
