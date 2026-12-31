// Memoria compartida del agente de los diseñadores: API bajo /api/agente (montada en app.js con exigirCabecera). Migración 079.
// La usa el Claude de cada persona desde el navegador, con la sesión de Praxia de esa persona.
//   GET  /lecciones?formacion=&categoria=   → { reglas, lecciones, resumen } solo las vigentes que aplican (sin filtros, todas)
//   GET  /lecciones/historial               → todo lo guardado, también lo que no entró o se retiró, con su motivo
//   POST /lecciones { lecciones: [1 a 10] } → { resultados } qué pasó con cada una
//   POST /lecciones/:id/retirar { motivo }  → quien la guardó o la coordinación
import { Router } from 'express'
import { z } from 'zod'
import { conTransaccion, sinUsuario } from '../db.js'
import { exigirAlguno, exigirSesion } from '../seguridad.js'
import { FIJAS, impedimento, revisarCoherencia } from './coherencia.js'

const MAX_DIA = 60 // lecciones por persona en 24 horas
const TEMAS = ['diseno', 'lectura', 'fotos', 'mapas', 'actividades', 'bibliografia', 'celular', 'praxia']
const FORMACIONES = ['tecnologico', 'profesional', 'especializacion', 'doctorado', 'educacion-continua']
const Categoria = z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{2,20}$/)
const limpio = (min, max) => z.string().transform((s) => s.replace(/\s+/g, ' ').trim()).pipe(z.string().min(min).max(max))
const Leccion = z.object({
  texto: limpio(15, 500), caso: limpio(0, 400).default(''), tema: z.enum(TEMAS), fuente: z.enum(['auditor', 'diepo', 'equipo', 'prueba']),
  formacion: z.enum(FORMACIONES).nullish(), categoria: Categoria.nullish()
}).strict()
const Filtro = z.object({ formacion: z.enum(FORMACIONES).optional(), categoria: Categoria.optional() })
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const VISTA = 'id, numero::int AS numero, texto, caso, tema, formacion, categoria, fuente, veces, autor_nombre AS autor, creada_en AS desde'

export function crearRutasAgente({ revisar = revisarCoherencia } = {}) {
  const r = Router()
  r.use(exigirSesion, exigirAlguno('recursos.generar', 'plantillas.subir'))
  const hacer = (f) => async (req, res, next) => {
    try { res.set('Cache-Control', 'no-store'); await f(req, res) } catch (e) {
      if (e && e.code === '42P01') return res.status(503).json({ error: 'La memoria del agente aún no está activa en este servidor.' })
      next(e)
    }
  }

  // Una revisión a la vez: dos lecciones que se contradicen y llegan juntas no pueden entrar las dos.
  let fila = Promise.resolve()
  const enFila = (f) => { const p = fila.then(f); fila = p.catch(() => {}); return p }
  const revisarUna = (id) => enFila(async () => {
    const l = (await sinUsuario('SELECT * FROM agente_lecciones WHERE id = $1', [id])).rows[0]
    if (!l || l.estado !== 'por_revisar') return
    const vigentes = (await sinUsuario("SELECT id, texto, caso, formacion, categoria FROM agente_lecciones WHERE estado = 'vigente' ORDER BY numero")).rows
    const v = await revisar(l, vigentes)
    await conTransaccion(async (c) => {
      const u = await c.query("UPDATE agente_lecciones SET estado = $2, motivo = $3, relacionada = $4, revisada_en = now() WHERE id = $1 AND estado = 'por_revisar'", [id, v.estado, v.motivo, v.relacionada])
      if (u.rowCount && v.estado === 'repetida') await c.query('UPDATE agente_lecciones SET veces = veces + 1 WHERE id = $1', [v.relacionada])
    })
  })
  // Las que quedaron sin revisar porque la IA no respondió se intentan otra vez cuando alguien consulta la memoria (sin hacerle esperar).
  let repaso = 0
  const repasar = () => {
    if (Date.now() - repaso < 60000) return
    repaso = Date.now()
    sinUsuario("SELECT id FROM agente_lecciones WHERE estado = 'por_revisar' AND creada_en < now() - interval '1 minute' ORDER BY numero LIMIT 10").then(async (q) => {
      for (const x of q.rows) await revisarUna(x.id)
    }).catch((e) => { if (e.code !== '42P01') console.error('[agente] repaso:', e.message) })
  }

  r.get('/lecciones', hacer(async (req, res) => {
    const f = Filtro.safeParse(req.query)
    if (!f.success) return res.status(400).json({ error: 'Formación o categoría no válida' })
    const { formacion = null, categoria = null } = f.data
    const [q, s] = await Promise.all([
      sinUsuario(`SELECT ${VISTA} FROM agente_lecciones WHERE estado = 'vigente' AND ($1::text IS NULL OR formacion IS NULL OR formacion = $1) AND ($2::text IS NULL OR categoria IS NULL OR categoria = $2) ORDER BY tema, veces DESC, numero`, [formacion, categoria]),
      sinUsuario(`SELECT count(*) FILTER (WHERE estado = 'vigente')::int AS vigentes, count(*) FILTER (WHERE estado = 'vigente' AND clave IS NULL)::int AS aprendidas_en_praxia,
        count(*) FILTER (WHERE estado = 'vigente' AND clave IS NULL AND creada_en > now() - interval '7 days')::int AS ultimos_7_dias, count(*) FILTER (WHERE estado = 'por_revisar')::int AS por_revisar FROM agente_lecciones`)
    ])
    repasar()
    res.json({ reglas: FIJAS, lecciones: q.rows, resumen: s.rows[0] })
  }))

  r.get('/lecciones/historial', hacer(async (req, res) => {
    res.json({ lecciones: (await sinUsuario(`SELECT ${VISTA}, estado, motivo, (SELECT o.numero::int FROM agente_lecciones o WHERE o.id = l.relacionada) AS relacionada FROM agente_lecciones l ORDER BY numero DESC LIMIT 500`)).rows })
  }))

  r.post('/lecciones', hacer(async (req, res) => {
    const p = z.object({ lecciones: z.array(Leccion).min(1).max(10) }).strict().safeParse(req.body)
    if (!p.success) return res.status(400).json({ error: 'Lección no válida: ' + p.error.issues.slice(0, 3).map((i) => i.path.join('.') + ' ' + i.message).join('; ') })
    const yo = req.usuario, hoy = (await sinUsuario("SELECT count(*)::int AS n FROM agente_lecciones WHERE creada_por = $1 AND creada_en > now() - interval '1 day'", [yo.id])).rows[0].n
    if (hoy + p.data.lecciones.length > MAX_DIA) return res.status(429).json({ error: 'Ya guardó muchas lecciones hoy: junte las parecidas en una sola.' })
    const guardadas = []
    for (const l of p.data.lecciones) {
      const no = impedimento(l)
      const x = no ? null : (await sinUsuario('INSERT INTO agente_lecciones (texto, caso, tema, formacion, categoria, fuente, creada_por, autor_nombre) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id',
        [l.texto, l.caso, l.tema, l.formacion || null, l.categoria || null, l.fuente, yo.id, yo.nombre])).rows[0]
      guardadas.push({ texto: l.texto, no, id: x && x.id })
    }
    const resultados = []
    let sinIA = false // si la revisión no responde, las demás no la esperan: quedan por revisar y se intentan después
    for (const g of guardadas) {
      if (g.no) { resultados.push({ texto: g.texto, estado: 'no_entra', motivo: g.no }); continue }
      if (!sinIA) try { await revisarUna(g.id) } catch (e) { sinIA = true; console.error('[agente] coherencia:', e.message) }
      resultados.push((await sinUsuario(`SELECT l.id, l.numero::int AS numero, l.texto, l.estado, l.motivo, o.numero::int AS relacionada, o.texto AS relacionada_texto FROM agente_lecciones l LEFT JOIN agente_lecciones o ON o.id = l.relacionada WHERE l.id = $1`, [g.id])).rows[0])
    }
    res.json({ resultados })
  }))

  r.post('/lecciones/:id/retirar', hacer(async (req, res) => {
    const p = z.object({ motivo: limpio(5, 300) }).strict().safeParse(req.body)
    if (!UUID.test(req.params.id) || !p.success) return res.status(400).json({ error: 'Diga por qué se retira (5 letras o más)' })
    const l = (await sinUsuario('SELECT estado, creada_por FROM agente_lecciones WHERE id = $1', [req.params.id])).rows[0]
    if (!l) return res.status(404).json({ error: 'No se encontró esa lección' })
    if (l.creada_por !== req.usuario.id && !req.usuario.permisos.has('diseno.asignar')) return res.status(403).json({ error: 'Solo la retira quien la guardó o la coordinación' })
    const u = await sinUsuario("UPDATE agente_lecciones SET estado = 'retirada', motivo = $2, retirada_por = $3, revisada_en = now() WHERE id = $1 AND estado IN ('vigente','por_revisar')", [req.params.id, p.data.motivo, req.usuario.id])
    if (!u.rowCount) return res.status(409).json({ error: 'Esa lección ya no está vigente' })
    res.json({ ok: true })
  }))
  return r
}

export const rutasAgente = crearRutasAgente()
