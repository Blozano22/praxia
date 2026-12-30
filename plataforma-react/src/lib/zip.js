// Arma un .zip en el navegador, sin librerías: cada archivo comprimido (o tal cual, si el navegador no sabe comprimir) y el índice al final.
const TABLA = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n })
export function crc32(datos) { let c = 0xffffffff; for (let i = 0; i < datos.length; i++) c = TABLA[(c ^ datos[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }
const comprimir = async (datos) => (typeof CompressionStream === 'undefined' ? null : new Uint8Array(await new Response(new Blob([datos]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer()))

// campos: [bytes (2 o 4), valor] → los números del encabezado, en el orden del formato.
const cabecera = (...campos) => {
  const v = new DataView(new ArrayBuffer(campos.reduce((n, [b]) => n + b, 0))); let i = 0
  for (const [b, x] of campos) { if (b === 2) v.setUint16(i, x, true); else v.setUint32(i, x, true); i += b }
  return new Uint8Array(v.buffer)
}

// archivos: [{ ruta: 'Carpeta/archivo.html', texto }] → Blob
export async function crearZip(archivos, fecha = new Date()) {
  const cod = new TextEncoder(), partes = [], indice = []
  const hora = (fecha.getHours() << 11) | (fecha.getMinutes() << 5) | (fecha.getSeconds() >> 1), dia = ((fecha.getFullYear() - 1980) << 9) | ((fecha.getMonth() + 1) << 5) | fecha.getDate()
  let lugar = 0
  for (const { ruta, texto } of archivos) {
    const nombre = cod.encode(ruta), datos = cod.encode(texto), menor = await comprimir(datos), va = menor || datos
    const comun = [[2, 20], [2, 0x800], [2, menor ? 8 : 0], [2, hora], [2, dia], [4, crc32(datos)], [4, va.length], [4, datos.length], [2, nombre.length], [2, 0]] // 0x800: nombres en UTF-8
    const cab = cabecera([4, 0x04034b50], ...comun)
    partes.push(cab, nombre, va)
    indice.push(cabecera([4, 0x02014b50], [2, 20], ...comun, [2, 0], [2, 0], [2, 0], [4, 0], [4, lugar]), nombre)
    lugar += cab.length + nombre.length + va.length
  }
  const largo = indice.reduce((n, x) => n + x.length, 0)
  return new Blob([...partes, ...indice, cabecera([4, 0x06054b50], [2, 0], [2, 0], [2, archivos.length], [2, archivos.length], [4, largo], [4, lugar], [2, 0])], { type: 'application/zip' })
}
