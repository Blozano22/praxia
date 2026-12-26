import test from 'node:test'
import assert from 'node:assert/strict'
import { antesDelCierre } from './cierre-pagina.js'

test('antesDelCierre: usa el último </body>; el que va dentro de un script de la plantilla no se toca', () => {
  const script = "<script>var doc = '<html><body>x</body></html>';</script>"
  assert.equal(antesDelCierre('<body>' + script + '</body></html>', '<i>$&</i>'), '<body>' + script + '<i>$&</i></body></html>')
  assert.equal(antesDelCierre('<BODY>a</BODY>', '-'), '<BODY>a-</BODY>')
  assert.equal(antesDelCierre('sin cierre', '-'), 'sin cierre-')
})
