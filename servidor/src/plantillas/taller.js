// «Taller de plantillas»: API bajo /api/taller-plantillas (montada en app.js con exigirCabecera). Cada persona tiene borradores de plantilla que ajusta
// conversando con Claude; se guardan SOLO en plantilla_borradores (migración 045) y nunca tocan las plantillas que ya usan los recursos.
//   GET    /                → { base: [nombre de plantilla subida], borradores: [...] }
//   POST   /                → { nombre, base, recurso?, contenido? } crea un borrador copiando una plantilla subida (con el contenido de un recurso en la vista previa) → { id }
//   GET    /:id             → { id, nombre, base, historial, vista, html }
//   POST   /:id/mensaje     → { texto } Claude propone ediciones; si son válidas se aplican y se guardan → { borrador, aplicado, avisos }
//   POST   /:id/aplicar     → { forzar?, mantenerAprobada? } reemplaza la plantilla de origen por esta versión (la anterior queda en plantilla_versiones);
//                             409 { conflicto } si alguien la reemplazó después de crear el borrador o de aplicarlo
//   PATCH  /:id             → { nombre?, aprobada? } (aprobar = dar por buena la versión actual; un cambio nuevo la quita)
//   DELETE /:id
// Claude no reescribe el archivo: devuelve ediciones {buscar, reemplazar} que deben coincidir UNA sola vez (así no se pierde nada por truncado).
import fs from 'node:fs'
import crypto from 'node:crypto'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Router } from 'express'
import { z } from 'zod'
import { conTransaccion, sinUsuario } from '../db.js'
import { Q } from '../consultas.js'
import { config } from '../config.js'
import { exigirAlguno, exigirSesion } from '../seguridad.js'
import { armarSubida } from './subidas.js'
import { auditar, compararConCategoria, cuerpoConflicto, errorEsquema, prepararReemplazo, reemplazarPlantilla } from '../rutas.js'

const GUIAS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'pipeline', 'skills-diseno')
const guias = () => fs.readdirSync(GUIAS).filter((f) => f.endsWith('.md')).sort().map((f) => fs.readFileSync(path.join(GUIAS, f), 'utf8')).join('\n\n---\n\n')
const ESPECIALISTAS_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'especialistas')
const leerDir = (d, archivos) => archivos.map((f) => fs.readFileSync(path.join(d, f), 'utf8')).join('\n\n---\n\n')
// «Subagentes» de estilo de ECC: cada uno es una llamada aparte con SU guía; todos miran la plantilla a la vez y el diseñador principal integra sus recomendaciones.
// TALLER_ESPECIALISTAS=0 los apaga (una sola llamada, como antes).
const ESPECIALISTAS = [
  { nombre: 'Dirección de diseño', foco: 'jerarquía visual, composición, ritmo, paleta y tipografía con identidad propia; qué información va en tarjetas, pestañas o pasos para no saturar de texto', guia: () => leerDir(GUIAS, ['frontend-design-direction.md']) },
  { nombre: 'Pulido de interfaz', foco: 'detalles que hacen sentir pulida la interfaz: espaciado, bordes, sombras, áreas de toque, estados hover/foco/activo, texto que no se rompe feo', guia: () => leerDir(GUIAS, ['make-interfaces-feel-better.md']) },
  { nombre: 'Accesibilidad', foco: 'WCAG 2.2 AA: contraste, teclado, foco visible, roles y etiquetas, tamaño de toque, lectura con lector de pantalla, reducción de movimiento', guia: () => leerDir(path.join(ESPECIALISTAS_DIR, 'accesibilidad'), ['accessibility.md', 'a11y-architect.md']) },
  { nombre: 'Movimiento', foco: 'microinteracciones y entradas escalonadas cortas (≤350 ms, sin bucles, con prefers-reduced-motion) en HTML/CSS/JS sin librerías; las guías hablan de React: aplica solo los principios', guia: () => leerDir(path.join(ESPECIALISTAS_DIR, 'movimiento'), ['motion-foundations.md', 'motion-patterns.md']) },
  { nombre: 'Sistema de diseño', foco: 'coherencia: tokens (colores, espacios, radios, sombras) reutilizados, nada de valores sueltos repetidos, componentes consistentes', guia: () => leerDir(path.join(ESPECIALISTAS_DIR, 'sistema'), ['design-system.md']) }
]
const ESPECIALISTAS_ACTIVOS = process.env.TALLER_ESPECIALISTAS !== '0'

async function consultarEspecialista(e, html, texto) {
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST', signal: AbortSignal.timeout(180000),
    headers: { 'content-type': 'application/json', 'x-api-key': config.anthropicApiKey, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({
      model: process.env.ANTHROPIC_MODELO_ESPECIALISTAS || config.anthropicModelo, max_tokens: 3000,
      system: [{ type: 'text', text: `Eres el especialista «${e.nombre}» de un equipo que mejora plantillas HTML educativas. Tu foco: ${e.foco}. Responde SIEMPRE en español.\nRecibes la plantilla actual y la petición de la persona. NO edites ni devuelvas código completo: devuelve como máximo 8 recomendaciones concretas, ordenadas por impacto, cada una en una o dos frases, indicando DÓNDE (clase, selector o sección) y QUÉ cambiar. Si algo ya está bien en tu especialidad, dilo en una línea. Solo tu especialidad. ${REGLA_IMAGENES} ${REGLA_EDITABLE} ${REGLA_COLORES}` }, { type: 'text', text: 'Tu guía:\n\n' + e.guia(), cache_control: { type: 'ephemeral' } }],
      messages: [{ role: 'user', content: `<plantilla_html_actual>\n${html}\n</plantilla_html_actual>\n\nPetición: ${texto}` }]
    })
  })
  if (!r.ok) throw new Error('especialista ' + e.nombre + ': ' + r.status)
  const d = await r.json()
  return { nombre: e.nombre, notas: (d.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('').trim() }
}

// Todos a la vez; el que falle se omite (la respuesta principal no depende de ninguno).
async function consultarEspecialistas(html, texto) {
  if (!ESPECIALISTAS_ACTIVOS) return []
  const r = await Promise.allSettled(ESPECIALISTAS.map((e) => consultarEspecialista(e, html, texto)))
  return r.filter((x) => x.status === 'fulfilled' && x.value.notas).map((x) => x.value)
}

const UUID = z.object({ id: z.string().uuid() })
const REGLA_EDITABLE = 'Texto editable (obligatorio): Praxia edita un texto con clic SOLO si un elemento de la página contiene exactamente el valor de un campo del JSON de contenido. Por eso: cada campo se dibuja entero en UN elemento sin hijos (nunca partir un campo en varios elementos, ni poner negrita a su primera frase, ni dividir un título por palabras para animarlo, ni mezclar dos campos en un elemento, ni escribir el número dentro del mismo elemento: el número va aparte); los saltos de línea se conservan con white-space:pre-line, sin separar en varios <p>; todo lo visible nace de un campo (tarjetas, pasos, etiquetas, pestañas) y nada se deriva ni se resume del texto (no frases «destacadas» sacadas de un campo, no recortes con JavaScript); si ocultas texto detrás de «Ver más», una pestaña o una tarjeta que se abre, ese texto sigue en el DOM, completo y con su propio elemento. Cada texto que hoy es editable debe seguir siendo editable después de tu cambio.'
const REGLA_COLORES = 'Colores: NO cambies ningún color (fondos, textos, bordes, sombras, degradados, paleta, variables CSS de color ni el color de los íconos) a menos que la persona lo pida de forma explícita en su mensaje del chat. Si no lo pidió, deja todos los colores exactamente como están, también al reorganizar o crear tarjetas: reutiliza los que ya tiene la plantilla. Si cambias un elemento de lugar, conserva su color.'
const REGLA_IMAGENES = 'Imágenes: NUNCA las dañes. No cambies su tamaño ni su proporción: sin width/height forzados que las estiren o aplasten, sin object-fit:fill, y sin recortarlas con object-fit:cover salvo que ya estuviera así en la plantilla. Si la persona pide usar toda la pantalla o reorganizar, puedes MOVER una imagen a otro lugar, pero se queda en su tamaño natural (usa max-width:100% y height:auto, o conserva exactamente las medidas que ya tenía) y con su proporción original. No cambies sus URL ni la forma en que la plantilla las lee del contenido.'
const MAX_HISTORIAL_A_CLAUDE = 12
const REGLAS = `Eres diseñador de interfaces y front-end de recursos educativos HTML de una universidad. Responde SIEMPRE en español.
Recibes el HTML completo de una plantilla («crudo»: lleva su contenido de ejemplo entre /*CONTENIDO*/ y /*FIN-CONTENIDO*/ y las marcas {{TITULO}}) y una petición de la persona. Ajusta la plantilla con cambios mínimos y pertinentes, apoyándote en las guías de diseño.
Reglas: no cambies ni borres las marcas {{TITULO}}, /*CONTENIDO*/ ni /*FIN-CONTENIDO*/; no cambies los nombres de los campos del JSON de ejemplo salvo que la persona lo pida; mantén el HTML válido y accesible.
No devuelvas el archivo completo. Devuelve SOLO un JSON válido (sin texto alrededor ni bloques de código):
{"respuesta":"qué hiciste o qué preguntas, breve y en lenguaje sencillo","ediciones":[{"buscar":"fragmento EXACTO del HTML actual que aparece una sola vez","reemplazar":"texto nuevo"}]}
${REGLA_IMAGENES}
${REGLA_EDITABLE}
${REGLA_COLORES}
Cada «buscar» debe copiarse literal (con espacios y saltos de línea) e incluir contexto suficiente para ser único. Si la petición es una pregunta o no requiere cambios, deja «ediciones» vacío.
Objetivo de diseño: la persona NO quiere pantallas llenas de texto. Reorganiza la información en piezas pequeñas, claras e interactivas (tarjetas que se abren y cierran, pestañas, tarjetas que se voltean, pasos o carrusel, chips, íconos, barras de progreso), con jerarquía visual fuerte: en pantalla solo un titular corto y una frase por tarjeta, y el resto del texto detrás de una interacción («Ver más», desplegar, voltear). Nunca borres información del contenido: se muestra de otra forma, no se recorta. Mantén los nombres de los campos del JSON para que el contenido siga alimentando la plantilla, y mantén la plantilla accesible (teclado, foco visible, contraste).
Puedes hacer rediseños amplios: cambiar el HTML, el CSS y el JavaScript que dibuja el contenido. Agrupa el trabajo en pocas ediciones, cada una un bloque coherente (un «buscar» que identifique el bloque y un «reemplazar» con el bloque nuevo completo). Si hay que partir el trabajo en pasos, haz primero el cambio que más reduce el texto visible y dile a la persona qué sigue.`

const RE_EJEMPLO = /\/\*CONTENIDO\*\/([\s\S]*?)\/\*FIN-CONTENIDO\*\//
const MAX_CONTENIDO = 400 * 1024
const vistaDe = (crudo) => { const a = armarSubida(crudo); return a.ok ? (a.ejemplo || a.html) : null }

// Aplica ediciones sobre el HTML. Devuelve { html } o { error }. Todo o nada.
export function aplicarEdiciones(html, ediciones) {
  let salida = html
  for (const [i, e] of ediciones.entries()) {
    if (typeof e.buscar !== 'string' || typeof e.reemplazar !== 'string' || !e.buscar) return { error: 'La edición ' + (i + 1) + ' no es válida.' }
    const n = salida.split(e.buscar).length - 1
    if (n !== 1) return { error: 'La edición ' + (i + 1) + ' ' + (n === 0 ? 'no encontró el fragmento en la plantilla.' : 'coincide en ' + n + ' sitios (debe ser uno).') }
    salida = salida.replace(e.buscar, () => e.reemplazar)
  }
  return { html: salida }
}

export async function preguntarAClaude(html, historial, texto, correccion = '') {
  const equipo = correccion ? [] : await consultarEspecialistas(html, texto) // en el reintento no se vuelve a consultar al equipo
  const recomendaciones = equipo.length ? '\n\n<recomendaciones_del_equipo>\n' + equipo.map((x) => `## ${x.nombre}\n${x.notas}`).join('\n\n') + '\n</recomendaciones_del_equipo>\nIntegra lo que sea pertinente de estas recomendaciones (resuelve los choques entre ellas a favor de la petición de la persona) y aplícalo en las ediciones; menciona brevemente en «respuesta» qué tomaste del equipo.' : ''
  const previo = historial.slice(-MAX_HISTORIAL_A_CLAUDE).map((m) => ({ role: m.rol === 'claude' ? 'assistant' : 'user', content: m.texto }))
  while (previo.length && previo[0].role !== 'user') previo.shift()
  const mensajes = [...previo, { role: 'user', content: `<plantilla_html_actual>\n${html}\n</plantilla_html_actual>\n\nPetición: ${texto}${recomendaciones}${correccion}` }]
  // Dos mensajes seguidos del mismo rol no se admiten: se unen.
  const unidos = []
  for (const m of mensajes) { const u = unidos[unidos.length - 1]; if (u && u.role === m.role) u.content += '\n\n' + m.content; else unidos.push({ ...m }) }
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST', signal: AbortSignal.timeout(600000),
    headers: { 'content-type': 'application/json', 'x-api-key': config.anthropicApiKey, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({ model: config.anthropicModelo, max_tokens: 48000, stream: true, system: [{ type: 'text', text: REGLAS }, { type: 'text', text: 'Guías de diseño:\n\n' + guias(), cache_control: { type: 'ephemeral' } }], messages: unidos })
  })
  if (!r.ok) throw Object.assign(new Error('Claude no pudo atender la petición (' + r.status + ').'), { estado: 502 })
  // Respuesta en flujo (SSE): con muchos tokens de salida la API exige streaming. Se junta el texto y se anota por qué terminó.
  let t = ''; const d = { stop_reason: null }
  const dec = new TextDecoder(); let resto = ''
  for await (const trozo of r.body) {
    resto += dec.decode(trozo, { stream: true })
    const lineas = resto.split('\n'); resto = lineas.pop()
    for (const l of lineas) {
      if (!l.startsWith('data:')) continue
      try { const e = JSON.parse(l.slice(5)); if (e.type === 'content_block_delta' && e.delta && e.delta.type === 'text_delta') t += e.delta.text; else if (e.type === 'message_delta' && e.delta && e.delta.stop_reason) d.stop_reason = e.delta.stop_reason; else if (e.type === 'error') d.stop_reason = 'error' } catch { /* línea parcial */ }
    }
  }
  t = t.trim()
  try { const j = JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1)); return { respuesta: String(j.respuesta || ''), ediciones: Array.isArray(j.ediciones) ? j.ediciones : [], consultados: equipo.map((x) => x.nombre) } }
  catch { throw Object.assign(new Error(d.stop_reason === 'max_tokens' ? 'La respuesta de Claude quedó incompleta. Pídale primero una sola parte (por ejemplo, solo las diapositivas).' : 'Claude devolvió una respuesta que no se pudo leer. Intente de nuevo.'), { estado: 502 }) }
}

const huella = (obj) => crypto.createHash('sha256').update(JSON.stringify(obj)).digest('hex')

export const rutasTaller = Router()
rutasTaller.use(exigirSesion, exigirAlguno('plantillas.ver', 'recursos.generar'))

const completo = (f) => ({ id: f.id, nombre: f.nombre, base: f.base, recurso: f.recurso, aprobadaEn: f.aprobadaEn, historial: f.historial, actualizadoEn: f.actualizadoEn, html: f.htmlCrudo, vista: vistaDe(f.htmlCrudo) })
const propio = async (req, res) => {
  const f = (await sinUsuario(Q.borradorLeer, [req.usuario.id, req.params.id])).rows[0]
  if (!f) res.status(404).json({ error: 'No hay un borrador con ese identificador.' })
  return f
}

rutasTaller.get('/', async (req, res, next) => {
  try {
    const [b, n] = await Promise.all([sinUsuario(Q.borradorListar, [req.usuario.id]), sinUsuario(Q.subidasNombres)])
    res.json({ base: n.rows.map((x) => x.nombre), borradores: b.rows, claude: Boolean(config.anthropicApiKey) })
  } catch (err) { next(err) }
})

rutasTaller.post('/', async (req, res, next) => {
  try {
    const p = z.object({ nombre: z.string().trim().min(1).max(80), base: z.string().regex(/^[a-z0-9-]{1,80}$/), recurso: z.string().max(100).optional(), contenido: z.record(z.string(), z.any()).optional(), proyecto: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/).optional(), recursoId: z.string().min(1).max(100).optional(), parte: z.enum(['recurso', 'actividad']).optional(), propietario: z.string().uuid().optional(), version: z.object({ actualizadoEn: z.string().max(64).nullable().optional(), editadoEn: z.string().max(64).nullable().optional() }).strict().optional() }).strict().safeParse(req.body)
    if (!p.success) return res.status(400).json({ error: 'Escriba un nombre y elija la plantilla de partida.' })
    const f = (await sinUsuario(Q.subidaCrudo, [p.data.base])).rows[0]
    if (!f || !f.html_crudo) return res.status(404).json({ error: 'Esa plantilla no está disponible para copiar.' })
    let crudo = f.html_crudo
    if (p.data.contenido) { // abierto desde un recurso: su contenido real reemplaza el ejemplo, para ver ESE recurso en la vista previa
      const cuerpo = JSON.stringify(p.data.contenido, null, 2)
      if (cuerpo.length > MAX_CONTENIDO) return res.status(413).json({ error: 'El contenido del recurso es demasiado grande.' })
      if (!RE_EJEMPLO.test(crudo)) return res.status(400).json({ error: 'Esa plantilla no trae contenido de ejemplo, así que no se puede mostrar el recurso en ella.' })
      crudo = crudo.replace(RE_EJEMPLO, () => '/*CONTENIDO*/' + cuerpo + '/*FIN-CONTENIDO*/')
      if (!armarSubida(crudo).ok) return res.status(400).json({ error: 'No se pudo armar la plantilla con el contenido de este recurso.' })
    }
    const id = (await sinUsuario(Q.borradorCrear, [req.usuario.id, p.data.nombre, p.data.base, crudo, p.data.recurso || null])).rows[0].id
    // De qué recurso del curso salió (para actualizarlo al aprobar). Si falta la migración 053, el borrador funciona igual, solo que sin esa función.
    // Se guarda también la versión del recurso y una huella de su contenido de entonces: al aprobar solo se escribe en el recurso si no cambió desde que se abrió el taller.
    if (p.data.proyecto && p.data.recursoId) {
      const version = { actualizadoEn: p.data.version ? p.data.version.actualizadoEn ?? null : null, editadoEn: p.data.version ? p.data.version.editadoEn ?? null : null, huella: p.data.contenido ? huella(p.data.contenido) : null, conVersion: Boolean(p.data.version),
        // Dueño del curso cuando quien abre el taller es el diseñador asignado (fase 3): sin él, al aprobar se buscaría el recurso entre los cursos del diseñador y no se encontraría.
        ...(p.data.propietario ? { propietario: p.data.propietario.toLowerCase() } : {}) }
      await sinUsuario(Q.borradorRecursoMarcar, [req.usuario.id, id, p.data.proyecto, p.data.recursoId, p.data.parte || 'recurso', JSON.stringify(version)]).catch((e) => { if (e && e.code !== '42703') console.error('[taller] no se pudo marcar el recurso de origen del borrador:', e.message) })
    }
    res.status(201).json({ id })
  } catch (err) { next(err) }
})

rutasTaller.get('/:id', async (req, res, next) => {
  try {
    if (!UUID.safeParse(req.params).success) return res.status(400).json({ error: 'Identificador no válido.' })
    const f = await propio(req, res); if (f) res.json(completo(f))
  } catch (err) { next(err) }
})

rutasTaller.post('/:id/mensaje', async (req, res, next) => {
  try {
    if (!UUID.safeParse(req.params).success) return res.status(400).json({ error: 'Identificador no válido.' })
    if (!config.anthropicApiKey) { console.error('[taller] falta ANTHROPIC_API_KEY'); return res.status(503).json({ error: 'Claude no está activo en este servidor: avise a la administración de la plataforma.' }) }
    const p = z.object({ texto: z.string().trim().min(1).max(4000) }).strict().safeParse(req.body)
    if (!p.success) return res.status(400).json({ error: 'Escriba lo que quiere cambiar (hasta 4000 caracteres).' })
    const f = await propio(req, res); if (!f) return
    let out; let html = f.htmlCrudo; let aplicado = 0; let aviso = ''; let correccion = ''
    for (let intento = 0; intento < 2; intento++) { // si las ediciones no encajan, Claude las rehace una vez con el motivo del fallo
      try { out = await preguntarAClaude(f.htmlCrudo, f.historial, p.data.texto, correccion) } catch (e) { return res.status(e.estado || 504).json({ error: e.estado ? e.message : 'Claude no respondió a tiempo. Intente de nuevo.' }) }
      aviso = ''
      if (!out.ediciones.length) break
      const a = aplicarEdiciones(f.htmlCrudo, out.ediciones)
      if (a.error) { aviso = a.error; correccion = '\n\nTu intento anterior falló: ' + a.error + ' Vuelve a hacerlo copiando cada «buscar» LITERAL desde el HTML actual (corto, con un poco de contexto y único).'; continue }
      const v = armarSubida(a.html)
      if (!v.ok) { aviso = 'Los cambios dejaban la plantilla inválida (' + v.error + ').'; correccion = '\n\nTu intento anterior dejó la plantilla inválida: ' + v.error + ' Hazlo de nuevo con ediciones más pequeñas.'; continue }
      html = a.html; aplicado = out.ediciones.length; break
    }
    // Si no se pudo aplicar, la respuesta de Claude (que diría «ya lo hice») no se muestra: se avisa con claridad.
    if (aviso) out.respuesta = 'No pude aplicar el cambio: ' + aviso + ' No se modificó nada; vuelva a pedirlo (puede ayudar pedir un cambio más pequeño).'
    const hora = new Date().toISOString()
    const historial = [...f.historial, { rol: 'usuario', texto: p.data.texto, hora }, { rol: 'claude', texto: out.respuesta, hora, aplicado, consultados: out.consultados }].slice(-200)
    await sinUsuario(Q.borradorGuardar, [req.usuario.id, req.params.id, html, JSON.stringify(historial)])
    res.json({ borrador: completo({ ...f, htmlCrudo: html, historial, aprobadaEn: aplicado ? null : f.aprobadaEn }), aplicado, aviso: aviso || null })
  } catch (err) { next(err) }
})

// Aprobar: la plantilla que usan los recursos (la «base» del borrador) se reemplaza por esta versión. La anterior NO se elimina: queda en plantilla_versiones.
// Se respetan las mismas reglas que al reemplazar desde «Plantillas HTML» (permiso, y que los campos coincidan con los de su categoría). El contenido de ejemplo
// de la plantilla se conserva (el del borrador era el del recurso); lo demás —estructura, estilos, interacción— es el rediseño.
rutasTaller.post('/:id/aplicar', async (req, res, next) => {
  try {
    if (!UUID.safeParse(req.params).success) return res.status(400).json({ error: 'Identificador no válido.' })
    const u = req.usuario
    const b = z.object({ forzar: z.boolean().optional(), mantenerAprobada: z.boolean().optional() }).safeParse(req.body || {})
    if (!b.success) return res.status(400).json({ error: 'Datos no válidos.' })
    if (b.data.mantenerAprobada && !u.permisos.has('plantillas.revisar')) return res.status(403).json({ error: 'Solo quien revisa plantillas puede mantenerla aprobada.' })
    if (!u.permisos.has('plantillas.revisar') && !u.permisos.has('plantillas.subir')) return res.status(403).json({ error: 'No tiene permiso para reemplazar plantillas.' })
    const f = await propio(req, res); if (!f) return
    if (!f.base) return res.status(400).json({ error: 'Este borrador no tiene plantilla de origen.' })
    if (!f.historial.some((m) => m.rol === 'claude' && m.aplicado > 0)) return res.status(400).json({ error: 'Todavía no hay cambios que aprobar: pídale un ajuste a Claude primero.' })
    const viva = (await sinUsuario(Q.subidaCrudo, [f.base])).rows[0]
    if (!viva || !viva.html_crudo) return res.status(404).json({ error: 'La plantilla de origen ya no existe.' })
    if (!u.permisos.has('plantillas.revisar')) {
      const d = (await sinUsuario(Q.subidaDueno, [f.base])).rows[0]
      if (!d || d.subida_por !== u.id) return res.status(403).json({ error: 'Solo puede cambiar las plantillas que subió usted.' })
    }
    const ejemplo = RE_EJEMPLO.exec(viva.html_crudo)
    const nueva = ejemplo ? f.htmlCrudo.replace(RE_EJEMPLO, () => '/*CONTENIDO*/' + ejemplo[1] + '/*FIN-CONTENIDO*/') : f.htmlCrudo
    const p = await prepararReemplazo(f.base, nueva, {})
    if (p.status) return res.status(p.status).json(p.body)
    const cmp = await compararConCategoria(p.categoria, f.base, p.armada.esquema, p.fo.comparar, p.act.calificable)
    if (cmp && !cmp.coincide) return res.status(409).json(errorEsquema(p.categoria, cmp))
    // Conflicto: alguien la reemplazó después de crear este borrador y de la última vez que se aplicó.
    const desde = new Date(Math.max(new Date(f.creadoEn).getTime(), f.aplicadaEn ? new Date(f.aplicadaEn).getTime() : 0)).toISOString()
    const r = await conTransaccion((c) => reemplazarPlantilla(c, { nombre: f.base, html: nueva, preparado: p, usuario: u, desde, forzar: b.data.forzar, mantener: b.data.mantenerAprobada, borradorId: f.id }))
    if (r.falta) return res.status(404).json({ error: 'La plantilla de origen ya no existe.' })
    if (r.conflicto) return res.status(409).json(cuerpoConflicto(r.conflicto))
    await sinUsuario(Q.borradorAplicado, [u.id, f.id])
    await auditar(u.id, 'plantilla_reemplazar', 'plantilla', f.base, req)
    // Si el borrador salió de un recurso del curso, se devuelve lo que el cliente necesita para actualizarlo (con los permisos del curso, por sus propias rutas):
    // el contenido que quedó en el borrador (con las ediciones de texto de la persona o de Claude) y de qué recurso es. El de la plantilla original ya se restauró arriba.
    let recurso = null
    if (f.proyecto && f.recursoId) {
      const bloque = RE_EJEMPLO.exec(f.htmlCrudo)
      let contenido = null
      if (bloque) { try { const j = JSON.parse(bloque[1].replace(/<\\\//g, '</')); if (j && typeof j === 'object' && !Array.isArray(j)) contenido = j } catch { /* el bloque ya no es JSON: se conserva el contenido guardado en el recurso */ } }
      const v = f.version && typeof f.version === 'object' ? f.version : null
      // Si el contenido es el mismo con el que se abrió el taller, no hay nada que guardar en el recurso (solo se regenera con la plantilla nueva).
      if (contenido && v && v.huella && huella(contenido) === v.huella) contenido = null
      recurso = { proyecto: f.proyecto, propietario: (v && typeof v.propietario === 'string' && v.propietario) || null, id: f.recursoId, codigo: f.recurso, parte: f.parte === 'actividad' ? 'actividad' : 'recurso', contenido, version: v && v.conVersion ? { actualizadoEn: v.actualizadoEn ?? null, editadoEn: v.editadoEn ?? null } : null }
    }
    res.json({ ok: true, plantilla: f.base, recurso, porRevisar: r.porRevisar })
  } catch (err) { next(err) }
})

rutasTaller.patch('/:id', async (req, res, next) => {
  try {
    const p = z.object({ nombre: z.string().trim().min(1).max(80).optional(), aprobada: z.boolean().optional() }).strict().safeParse(req.body)
    if (!UUID.safeParse(req.params).success || !p.success) return res.status(400).json({ error: 'Datos no válidos.' })
    if (p.data.nombre) await sinUsuario(Q.borradorRenombrar, [req.usuario.id, req.params.id, p.data.nombre])
    if (typeof p.data.aprobada === 'boolean') await sinUsuario(Q.borradorAprobar, [req.usuario.id, req.params.id, p.data.aprobada])
    res.json({ ok: true })
  } catch (err) { next(err) }
})

rutasTaller.delete('/:id', async (req, res, next) => {
  try {
    if (!UUID.safeParse(req.params).success) return res.status(400).json({ error: 'Identificador no válido.' })
    await sinUsuario(Q.borradorEliminar, [req.usuario.id, req.params.id])
    res.json({ ok: true })
  } catch (err) { next(err) }
})
