// Script puntual: convierte «Matriz_IDs_recursos.xlsx» en catalogo-recursos.json (el servidor no lee el xlsx en ejecución).
// Uso: node recursos/matriz-aula/generar-catalogo.mjs "C:/ruta/Matriz_IDs_recursos.xlsx"
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import JSZip from 'jszip'

const dec = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')
const zip = await JSZip.loadAsync(fs.readFileSync(process.argv[2]))
const textos = (x) => [...x.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((m) => dec(m[1])).join('')
const ss = [...(await zip.file('xl/sharedStrings.xml').async('string')).matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => textos(m[1]))
async function hoja(n) {
  const filas = new Map()
  for (const m of (await zip.file(`xl/worksheets/sheet${n}.xml`).async('string')).matchAll(/<c r="([A-Z]+)(\d+)"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
    const t = (/ t="(\w+)"/.exec(m[3]) || [])[1]; const dentro = m[4] || ''
    const v = t === 's' ? ss[Number((/<v>(\d+)<\/v>/.exec(dentro) || [])[1])] : t === 'inlineStr' ? textos(dentro) : dec((/<v>([\s\S]*?)<\/v>/.exec(dentro) || [])[1] || '')
    if (String(v).trim() === '') continue
    if (!filas.has(Number(m[2]))) filas.set(Number(m[2]), {})
    filas.get(Number(m[2]))[m[1]] = String(v).trim()
  }
  return [...filas].sort((a, b) => a[0] - b[0]).map(([, f]) => f)
}
const unicos = (xs) => [...new Set(xs.filter(Boolean))]
const recursos = (await hoja(1)).filter((f) => /^(G|PRE|POS)-\d+$/.test(f.A || '')).map((f) => ({
  id: f.A, nombres: unicos([f.I, f.J, f.K, f.L, f.M]), produccion: /^audiovisual/i.test(f.O) ? 'Audiovisual' : 'HTML', alcance: f.D || ''
}))
const actividades = (await hoja(2)).filter((f) => /^ACT-[GE]-/.test(f.A || '')).map((f) => ({
  id: f.A, nombres: unicos([f.D, f.F, f.G, f.H, f.I]), tipo: f.E, ambito: f.B || ''
}))
const salida = path.join(path.dirname(fileURLToPath(import.meta.url)), 'catalogo-recursos.json')
fs.writeFileSync(salida, JSON.stringify({ recursos, actividades }, null, 1) + '\n', 'utf8')
console.log(recursos.length + ' recursos, ' + actividades.length + ' actividades →', salida)
