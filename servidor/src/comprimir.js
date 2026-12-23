// Comprime con gzip las respuestas JSON grandes (nginx solo comprime el HTML). Envuelve res.send para que Express siga calculando el ETag y
// respondiendo 304 sobre lo que de verdad sale.
import zlib from 'node:zlib'

const MINIMO = 2048

export function comprimirJson(req, res, next) {
  const enviar = res.send
  res.send = function (cuerpo) {
    if (req.method !== 'HEAD' && typeof cuerpo === 'string' && /^application\/json\b/i.test(String(res.get('Content-Type') || '')) && !res.get('Content-Encoding') && Buffer.byteLength(cuerpo) > MINIMO) {
      res.vary('Accept-Encoding')
      if (req.acceptsEncodings('gzip')) {
        try {
          const comprimido = zlib.gzipSync(cuerpo, { level: 5 })
          res.set('Content-Encoding', 'gzip')
          cuerpo = comprimido
        } catch { /* sin comprimir */ }
      }
    }
    return enviar.call(this, cuerpo)
  }
  next()
}
