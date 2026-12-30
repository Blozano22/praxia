// Turnos para publicar. Las órdenes de publicación salen separadas por una pausa, las pida quien las pida (la pantalla, los auditores, «Volver a publicar» o el
// Claude Code de los diseñadores): decenas a la vez en n8n, cada una con su .h5p en memoria, dejaban recursos en ERROR o en «Publicando…» (30-dic-2026: 34 en error).
// La petición espera su turno; si hay demasiadas delante se responde 429 con los segundos que faltan, sin tocar el recurso, para no agotar el tiempo del navegador.
// En memoria: el servidor corre en un solo proceso (pm2) y, si se reinicia, lo que esperaba falla a la vista de quien lo pidió.
const numero = (v, d) => { const n = Number(v); return v !== undefined && v !== '' && Number.isFinite(n) && n >= 0 ? n : d }
export const PAUSA_MS = numero(process.env.PUBLICAR_PAUSA_MS, process.env.NODE_TEST_CONTEXT ? 0 : 4000) // en las pruebas no se espera
const ESPERA_MAX_MS = 24000
const MARGEN_MS = 1000

export function crearTurnos({ pausa = PAUSA_MS, maximo = ESPERA_MAX_MS, ahora = Date.now, dormir = (ms) => new Promise((ok) => setTimeout(ok, ms)) } = {}) {
  let libre = 0 // cuándo puede salir la siguiente orden
  // Devuelve null cuando ya es su turno, o los segundos que faltan si la fila es demasiado larga. sinLimite: tareas en segundo plano, que pueden esperar lo que sea.
  return async function esperarTurno({ sinLimite = false } = {}) {
    const falta = Math.max(0, libre - ahora())
    if (!sinLimite && falta > maximo) return Math.ceil((falta - maximo + MARGEN_MS) / 1000)
    libre = Math.max(libre, ahora()) + pausa
    if (falta) await dormir(falta)
    return null
  }
}
export const esperarTurno = crearTurnos()
