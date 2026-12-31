import assert from 'node:assert/strict'
import test from 'node:test'
import JSZip from 'jszip'
import { armarReporte, COLUMNAS } from '../src/matriz-aula/reporte.js'
import { listarSyllabus } from '../src/matriz-aula/rutas.js'

test('reporte: encabezados, cifras numéricas, carpeta como enlace y sin fórmulas', async () => {
  const zip = await JSZip.loadAsync(await armarReporte([
    { curso: '=1+1 <Curso>', carpeta: 'https://drive.google.com/drive/folders/abc', unidades: 2, recursos: 48, temas: 8 },
    { curso: 'Otro', carpeta: 'javascript:alert(1)' }
  ]))
  const hoja = await zip.file('xl/worksheets/sheet1.xml').async('string')
  for (const [, titulo] of COLUMNAS) assert.ok(hoja.includes(`>${titulo}<`), titulo)
  assert.match(hoja, />=1\+1 &lt;Curso&gt;</)
  assert.ok(!hoja.includes('<f>'))
  assert.match(hoja, /<c r="F2"><v>2<\/v><\/c>/); assert.match(hoja, /<c r="I2"><v>48<\/v><\/c>/)
  assert.ok(!/Completitud|Celdas llenas|Por completar/.test(hoja))
  assert.equal((hoja.match(/<hyperlink /g) || []).length, 1)
  assert.match(await zip.file('xl/worksheets/_rels/sheet1.xml.rels').async('string'), /Target="https:\/\/drive\.google\.com\/drive\/folders\/abc"/)
})

test('lista de cursos: trae la carpeta del curso', () => {
  const p = { propietario_id: 'u', id: 'p', curso: 'C', guiones: 0 }
  const [x] = listarSyllabus([p], [{ propietario_id: 'u', id: 'p', unidades: 1, carpeta: ' https://drive.google.com/drive/folders/z ' }])
  assert.equal(x.carpeta, 'https://drive.google.com/drive/folders/z')
})
