// Versiones del agente de los diseñadores: la coordinación publica y el Claude de cada persona se actualiza solo. Migración 080. Bajo /api/agente.
//   GET  /version                     → la publicada (sin sus archivos). Quien diseña o la coordinación
//   POST /version/codigo              → { codigo }: vale 10 minutos, para que el actualizador del equipo descargue sin tener la sesión
//   GET  /paquete/:codigo             → los archivos (sin sesión: el código es el permiso)
//   GET  /versiones                   → historial. Coordinación (diseno.asignar)
//   POST /version/archivo[?revisar=1] → el .zip en bruto, con la nota en X-Notas. Con revisar=1 solo dice qué cambiaría. Coordinación
import { randomInt } from 'node:crypto'
import express, { Router } from 'express'
import { ipKeyGenerator, rateLimit } from 'express-rate-limit'
import { conTransaccion, sinUsuario } from '../db.js'
import { exigirAlguno, exigirPermiso, exigirSesion } from '../seguridad.js'
import { PaqueteNoValido, comparar, comprimir, leerPaquete } from './paquete.js'

const MINUTOS = 10, USOS = 3, GUARDADOS = 3, MAX_MB = 25
const LETRAS = 'abcdefghjkmnpqrstuvwxyz23456789'
const CAMPOS = 'numero, notas, publicada_nombre AS por, publicada_en AS desde, (SELECT count(*)::int FROM jsonb_object_keys(manifiesto)) AS archivos'
const limite = (n, clave) => rateLimit({ windowMs: 10 * 60 * 1000, limit: n, keyGenerator: clave, standardHeaders: true, legacyHeaders: false, message: { error: 'Demasiados intentos: espere unos minutos.' } })
const porPersona = (req) => req.usuario.id, porEquipo = (req) => ipKeyGenerator(req.ip)

export function crearRutasVersiones() {
  const r = Router(), codigos = new Map() // código → { numero, vence, usos }
  const disena = [exigirSesion, exigirAlguno('recursos.generar', 'plantillas.subir', 'diseno.asignar')], publica = [exigirSesion, exigirPermiso('diseno.asignar')]
  const hacer = (f) => async (req, res, next) => {
    try { res.set('Cache-Control', 'no-store'); await f(req, res) } catch (e) {
      if (e instanceof PaqueteNoValido) return res.status(422).json({ error: e.message })
      if (e && e.code === '42P01') return res.status(503).json({ error: 'Las versiones del agente aún no están activas en este servidor.' })
      next(e)
    }
  }
  const actual = async (campos = CAMPOS) => (await sinUsuario(`SELECT ${campos} FROM agente_versiones ORDER BY numero DESC LIMIT 1`)).rows[0]

  r.get('/version', ...disena, hacer(async (req, res) => res.json((await actual()) || { numero: 0 })))

  r.post('/version/codigo', ...disena, limite(20, porPersona), hacer(async (req, res) => {
    const v = await actual('numero')
    if (!v) return res.status(404).json({ error: 'Todavía no hay ninguna versión publicada' })
    for (const [k, x] of codigos) if (x.vence < Date.now()) codigos.delete(k)
    const codigo = Array.from({ length: 12 }, () => LETRAS[randomInt(LETRAS.length)]).join('')
    codigos.set(codigo, { numero: v.numero, vence: Date.now() + MINUTOS * 60000, usos: USOS })
    res.json({ codigo, numero: v.numero, minutos: MINUTOS })
  }))

  r.get('/paquete/:codigo', limite(60, porEquipo), hacer(async (req, res) => {
    const c = codigos.get(req.params.codigo)
    if (!c || c.vence < Date.now() || c.usos-- <= 0) return res.status(404).json({ error: 'Ese código ya no sirve: pida otro' })
    const p = (await sinUsuario('SELECT paquete FROM agente_versiones WHERE numero = $1', [c.numero])).rows[0]
    if (!p || !p.paquete) return res.status(404).json({ error: 'Esa versión ya no está disponible: pida otro código' })
    res.type('application/octet-stream').send(p.paquete)
  }))

  r.get('/versiones', ...publica, hacer(async (req, res) => res.json({ versiones: (await sinUsuario(`SELECT ${CAMPOS} FROM agente_versiones ORDER BY numero DESC LIMIT 50`)).rows })))

  r.post('/version/archivo', ...publica, limite(40, porPersona), express.raw({ type: 'application/octet-stream', limit: MAX_MB + 'mb' }), hacer(async (req, res) => {
    if (!Buffer.isBuffer(req.body) || !req.body.length) return res.status(400).json({ error: 'El archivo llegó vacío.' })
    const p = await leerPaquete(req.body), v = await actual('numero, huella, manifiesto')
    if (v && v.huella === p.huella) return res.status(409).json({ error: 'Es igual a la versión ' + v.numero + ', que ya está publicada: no hay nada que cambiar.' })
    const cambios = comparar(v && v.manifiesto, p.manifiesto)
    // Un .zip a medias dejaría a los diseñadores sin el agente
    if (v && cambios.salen > Object.keys(v.manifiesto).length / 2) return res.status(422).json({ error: 'A este .zip le falta más de la mitad de los archivos de la versión ' + v.numero + '. Descárguelo otra vez, completo.' })
    if (req.query.revisar) return res.json({ cambios, actual: v ? v.numero : 0 })
    let notas = ''
    try { notas = decodeURIComponent(req.get('x-notas') || '').replace(/\s+/g, ' ').trim() } catch { /* sin nota */ }
    if (notas.length < 5 || notas.length > 600) return res.status(400).json({ error: 'Escriba qué cambió, en una frase.' })
    const numero = await conTransaccion(async (c) => {
      await c.query('LOCK TABLE agente_versiones IN SHARE ROW EXCLUSIVE MODE') // dos publicaciones a la vez no toman el mismo número
      const n = (await c.query('SELECT coalesce(max(numero), 0)::int + 1 AS n FROM agente_versiones')).rows[0].n
      await c.query('INSERT INTO agente_versiones (numero, notas, huella, manifiesto, paquete, publicada_por, publicada_nombre) VALUES ($1,$2,$3,$4,$5,$6,$7)',
        [n, notas, p.huella, p.manifiesto, await comprimir(n, p.contenido), req.usuario.id, req.usuario.nombre])
      await c.query('UPDATE agente_versiones SET paquete = NULL WHERE numero <= $1 AND paquete IS NOT NULL', [n - GUARDADOS])
      return n
    })
    res.status(201).json({ numero, cambios })
  }))
  return r
}

export const rutasVersiones = crearRutasVersiones()
