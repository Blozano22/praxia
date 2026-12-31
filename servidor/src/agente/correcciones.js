// Las correcciones del auditor, para el Claude del diseñador: textos y capturas con sus marcas, sin abrir la pantalla. Solo lectura. Bajo /api/agente.
//   POST /correcciones/codigo/:id?propietario=  → { codigo }: con la sesión del diseñador. Vale para ese curso, HORAS horas
//   GET  /correcciones/:codigo                  → los recursos del curso que tienen correcciones por atender
//   GET  /correcciones/:codigo/:recurso         → lo que pidió el auditor en ese recurso, con las marcas de cada captura en SVG
//   GET  /correcciones/:codigo/:recurso/imagen/:imagen → la captura (jpeg), sin las marcas
//   GET  /correcciones/:codigo/guion/:tema      → el guion de ese tema (U1-T2, U1-T2-R4 o U1-PRES), leído del Google Doc en ese momento y con sus tablas
// El código no da más de lo que esa persona ya ve en el editor, y en cada uso se comprueba otra vez que siga activa y con el curso asignado.
import { randomInt } from 'node:crypto'
import { Router } from 'express'
import { ipKeyGenerator, rateLimit } from 'express-rate-limit'
import { sinUsuario } from '../db.js'
import { Q } from '../consultas.js'
import { exigirSesion } from '../seguridad.js'
import { pipelineCurso } from '../diseno.js'
import { cargarAuditoria } from '../auditoria-unidades.js'
import { leerCapturas, leerImagen } from '../auditoria-capturas.js'
import { ErrorGoogle, exportarDocHtml } from '../piloto/google.js'
import { bloquesDeHtml } from '../piloto/documento.js'
import { idDeDocumento } from '../matriz-aula/documento-unidad.js'
import { camino, flecha, lineas, numerar, ubicar } from '../../../plataforma-react/src/lib/revision-visual.js'

const HORAS = 10, NOTAS = 5
const LETRAS = 'abcdefghjkmnpqrstuvwxyz23456789', RE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const limite = (n, clave) => rateLimit({ windowMs: 10 * 60 * 1000, limit: n, keyGenerator: clave, standardHeaders: true, legacyHeaders: false, message: { error: 'Demasiados intentos: espere unos minutos.' } })
const disena = pipelineCurso('proyectos.crear') // la misma autorización con que el diseñador lee la conversación
const PARTES = { recurso: 'Recurso', actividad: 'Actividad', bibliografia: 'Bibliografía' }

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => '&#' + c.charCodeAt(0) + ';')
// Las mismas marcas que pinta la pantalla (LienzoRevision.jsx), con el número de cada corrección.
export function marcasSvg(c, numeros, pines) {
  const forma = (f) => {
    const t = `fill="none" stroke="${esc(f.color)}" stroke-width="${Number(f.g) || 4}" stroke-linecap="round" stroke-linejoin="round"`
    if (f.tipo === 'lapiz') return `<path d="${camino(f.pts)}" ${t}/>`
    if (f.tipo === 'marcador') return `<path d="${camino(f.pts)}" ${t} opacity=".42" style="mix-blend-mode:multiply"/>`
    if (f.tipo === 'linea') return `<line x1="${f.x1}" y1="${f.y1}" x2="${f.x2}" y2="${f.y2}" ${t}/>`
    if (f.tipo === 'flecha') { const p = flecha({ ...f, g: f.g || 4 }); return `<line x1="${f.x1}" y1="${f.y1}" x2="${p.x}" y2="${p.y}" ${t}/><path d="${p.d}" fill="${esc(f.color)}"/>` }
    if (f.tipo === 'rect') return `<rect x="${f.x}" y="${f.y}" width="${f.w}" height="${f.h}" rx="${Math.min((f.g || 4) * 1.6, f.w / 2, f.h / 2)}" ${t}/>`
    if (f.tipo === 'elipse') return `<ellipse cx="${f.x + f.w / 2}" cy="${f.y + f.h / 2}" rx="${f.w / 2}" ry="${f.h / 2}" ${t}/>`
    const borde = /^#f/i.test(f.color) && f.color.toLowerCase() !== '#f97316' ? '#13235b' : '#fff'
    return `<text font-size="${f.tam}" font-weight="700" font-family="Montserrat,Segoe UI,sans-serif" fill="${esc(f.color)}" stroke="${borde}" stroke-width="${f.tam * 0.2}" stroke-linejoin="round" paint-order="stroke" style="white-space:pre">` + lineas(f).map((x, i) => `<tspan x="${f.x}" y="${f.y + f.tam * (0.98 + i * 1.25)}">${esc(x || ' ')}</tspan>`).join('') + '</text>'
  }
  const r = Math.max(14, c.w / 60)
  const pin = (p) => { // dentro de la imagen aunque la marca esté en el borde
    const x = Math.max(r * 1.1, Math.min(c.w - r * 1.1, p.x + r)), y = Math.max(r * 1.1, Math.min(c.h - r * 1.1, p.y - r))
    return `<g><circle cx="${x}" cy="${y}" r="${r}" fill="#b4530a" stroke="#fff" stroke-width="${r / 6}"/><text x="${x}" y="${y + r * 0.36}" font-size="${r}" font-weight="800" font-family="Segoe UI,sans-serif" fill="#fff" text-anchor="middle">${numeros.get(p.id)}</text></g>`
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${c.w} ${c.h}">` + c.formas.map(forma).join('') + pines.map(pin).join('') + '</svg>'
}

// El guion como lo compara la herramienta del agente: cada fila «| rótulo | texto |» (&#10; = renglón dentro de la celda) y «## » en el nombre del formato que va antes de cada recurso.
export function guionEnTexto(bloques) {
  const deRecurso = (b) => !!b && b.tipo === 'tabla' && /^c[oó]digo del recurso/i.test(String((b.filas[0] || [])[0] || ''))
  return bloques.map((b, i) => (b.tipo === 'parrafo' ? (deRecurso(bloques[i + 1]) ? '## ' : '') + b.texto
    : b.filas.filter((f) => f.some((c) => String(c).trim())).map((f) => '| ' + f.map((c) => String(c).trim().replace(/\n/g, '&#10;')).join(' | ') + ' |').join('\n'))).join('\n\n') + '\n'
}

const abierto = (x) => ['pendiente', 'hecho'].includes(x.estado)
const pendientes = (aud, recursos) => recursos.flatMap((r) => { const e = aud && aud.porRecurso.get(r.id); return e && e.estado === 'correccion' ? [{ r, e }] : [] })
const cabeza = ({ r, e }) => ({ recurso: r.codigo || r.id, titulo: r.titulo || '', unidad: r.unidad, tema: e.tema, auditor: e.nivel === 2 ? 'Auditor de calidad' : 'Auditor pedagógico', partes: Object.fromEntries(Object.entries(e.partes || {}).map(([k, v]) => [PARTES[k], v])) })

export function crearRutasCorrecciones() {
  const r = Router(), codigos = new Map() // código → { usuarioId, version, propietarioId, proyectoId, vence }
  const hacer = (f) => async (req, res, next) => {
    try { res.set('Cache-Control', 'no-store'); await f(req, res, next) } catch (e) {
      if (e && ['42P01', '42703'].includes(e.code)) return res.status(503).json({ error: 'La auditoría aún no está activa en este servidor.' })
      next(e)
    }
  }
  r.post('/correcciones/codigo/:id', exigirSesion, limite(40, (req) => req.usuario.id), disena, hacer(async (req, res) => {
    for (const [k, x] of codigos) if (x.vence < Date.now()) codigos.delete(k)
    const f = (await sinUsuario(Q.usuarioParaSesion, [req.usuario.id])).rows[0]
    const codigo = Array.from({ length: 12 }, () => LETRAS[randomInt(LETRAS.length)]).join('')
    codigos.set(codigo, { usuarioId: req.usuario.id, version: f.version_token, propietarioId: req.pipe.propietarioId, proyectoId: req.params.id, vence: Date.now() + HORAS * 3600000 })
    res.json({ codigo, horas: HORAS })
  }))

  // Vuelve a cargar a la persona y pasa por la misma autorización del curso, como si entrara a la pantalla.
  const conCodigo = [limite(900, (req) => ipKeyGenerator(req.ip)), hacer(async (req, res, next) => {
    const c = codigos.get(req.params.codigo), f = c && c.vence > Date.now() ? (await sinUsuario(Q.usuarioParaSesion, [c.usuarioId])).rows[0] : null
    if (!f || !f.activo || f.version_token !== c.version) { codigos.delete(req.params.codigo); return res.status(404).json({ error: 'Ese código ya no sirve: pida otro en la pestaña de Praxia.' }) }
    req.usuario = { id: f.id, nombre: f.nombre, correo: f.correo, roles: f.roles, permisos: new Set((await sinUsuario(Q.permisosDelUsuario, [f.id])).rows.map((x) => x.codigo)) }
    req.params.id = c.proyectoId
    req.query.propietario = c.propietarioId
    next()
  }), disena]
  const buscar = (recursos, codigo) => { const k = String(codigo).toUpperCase(); return recursos.find((x) => String(x.id).toUpperCase() === k) || recursos.find((x) => String(x.codigo || '').toUpperCase() === k) }

  r.get('/correcciones/:codigo', ...conCodigo, hacer(async (req, res) => {
    const { recursos, aud } = await cargarAuditoria(req.pipe.propietarioId, req.params.id)
    res.json({ recursos: pendientes(aud, recursos).map((x) => ({ ...cabeza(x), correcciones: x.e.ronda.length })) })
  }))

  r.get('/correcciones/:codigo/:recurso', ...conCodigo, hacer(async (req, res) => {
    const p = [req.pipe.propietarioId, req.params.id], { recursos, aud } = await cargarAuditoria(...p)
    const x = buscar(recursos, req.params.recurso), e = x && aud && aud.porRecurso.get(x.id)
    if (!x) return res.status(404).json({ error: 'Ese recurso no está en este curso.' })
    if (!e || e.estado !== 'correccion') return res.json({ recurso: x.codigo || x.id, sinCorrecciones: true, motivo: !e ? 'todavía no se ha enviado al auditor' : e.estado === 'corregido' ? 'ya se le devolvió al auditor' : e.estado === 'aprobado' ? 'el auditor ya lo aprobó' : 'el auditor no ha pedido nada' })
    const suyos = e.mensajes.filter((m) => m.nivel === e.nivel), ronda = suyos.filter((m) => e.ronda.includes(m.id)), desde = ronda.length ? new Date(ronda[0].creado_en) : new Date()
    const caps = await leerCapturas([...p, x.id, e.nivel], 'disenador').then((c) => (c.codigo === 200 ? c.cuerpo.capturas : []), (er) => { if (er.code === '42P01') return []; throw er }), numeros = numerar(caps)
    const chat = await sinUsuario(Q.audChatLeer, [...p, x.unidad, e.nivel]).then((c) => c.rows, (er) => { if (er.code === '42P01') return []; throw er })
    res.json({
      ...cabeza({ r: x, e }),
      correcciones: ronda.map((m) => ({ parte: PARTES[m.parte] || 'Todo el recurso', texto: m.texto || '', pedida: m.creado_en })),
      comentarios: suyos.filter((m) => m.tipo === 'comentario' && m.texto && new Date(m.creado_en) >= desde).map((m) => ({ de: m.rol === 'auditor' ? 'Auditor' : 'Diseñador', texto: m.texto })),
      capturas: caps.filter((c) => c.comentarios.some(abierto)).map((c) => {
        const suyas = { ...c, comentarios: c.comentarios.filter(abierto) }, pines = ubicar(suyas, 1000 / c.w)
        return { imagen: c.img, w: c.w, h: c.h, parte: PARTES[c.parte], marcas: marcasSvg(suyas, numeros, pines),
          correcciones: pines.map((k) => ({ numero: numeros.get(k.id), texto: k.texto, x: Math.round(k.x), y: Math.round(k.y), hecha: k.estado === 'hecho', respuestas: k.hilo.map((h) => h.autor + ': ' + h.texto) })) }
      }),
      notasUnidad: chat.filter((m) => m.rol === 'auditor').slice(-NOTAS).map((m) => ({ fecha: m.creado_en, texto: m.texto || '', enlace: m.enlace || '' }))
    })
  }))

  r.get('/correcciones/:codigo/:recurso/imagen/:imagen', ...conCodigo, hacer(async (req, res) => {
    const p = [req.pipe.propietarioId, req.params.id], { recursos, aud } = await cargarAuditoria(...p), x = buscar(recursos, req.params.recurso), e = x && aud && aud.porRecurso.get(x.id)
    const img = e && RE_UUID.test(req.params.imagen) ? await leerImagen([...p, x.id, e.nivel], 'disenador', req.params.imagen) : null
    if (!img) return res.status(404).json({ error: 'No encontrado' })
    res.set({ 'Content-Type': 'image/jpeg', 'X-Content-Type-Options': 'nosniff' }).send(img)
  }))

  // Solo los guiones que el diseñador ya ve en el editor (el enlace de cada recurso). La dirección no la escribe quien pide: sale del curso.
  r.get('/correcciones/:codigo/guion/:tema', ...conCodigo, limite(40, (req) => req.usuario.id), hacer(async (req, res) => {
    const m = /^U(\d{1,3})-(?:T(\d{1,2})(?:-[A-Z0-9-]+)?|PRES)$/i.exec(req.params.tema)
    if (!m) return res.status(400).json({ error: 'Escriba el tema así: U1-T2.' })
    const { recursos } = await cargarAuditoria(req.pipe.propietarioId, req.params.id), unidad = Number(m[1]), tema = m[2] ? Number(m[2]) : null
    const suyos = recursos.filter((x) => Number(x.unidad) === unidad && (tema === null ? /PRES$/i.test(String(x.codigo || x.id)) : Number(x.tema) === tema))
    if (!suyos.length) return res.status(404).json({ error: 'Praxia todavía no tiene recursos de ' + req.params.tema.toUpperCase() + ' en este curso.' })
    const docs = [...new Set(suyos.map((x) => x.enlaceGuion && idDeDocumento(x.enlaceGuion)).filter(Boolean))]
    if (!docs.length) return res.status(404).json({ error: 'Los recursos de ' + req.params.tema.toUpperCase() + ' no tienen un guion de Google enlazado en Praxia. Pídale el guion a la persona.' })
    try {
      const guiones = []
      for (const id of docs) guiones.push({ documento: 'https://docs.google.com/document/d/' + id + '/edit', texto: guionEnTexto(bloquesDeHtml(await exportarDocHtml(id))) })
      res.json({ unidad, tema, recursos: suyos.map((x) => x.codigo || x.id), guiones })
    } catch (e) {
      if (!(e instanceof ErrorGoogle)) throw e
      res.status(e.codigo === 'no_publico' ? 409 : 502).json({ error: e.codigo === 'no_publico' ? 'El guion de ' + req.params.tema.toUpperCase() + ' no está compartido con «Cualquier persona con el enlace», y Praxia no lo puede leer. Pídale el guion a la persona.' : 'Google no entregó el guion. Vuelva a intentarlo en un momento.' })
    }
  }))
  return r
}

export const rutasCorrecciones = crearRutasCorrecciones()
