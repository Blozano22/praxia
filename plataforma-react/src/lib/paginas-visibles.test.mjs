import { test } from 'node:test'
import assert from 'node:assert/strict'
import { paginasVisibles } from './paginas-visibles.js'

test('si caben todas, salen todas', () => {
  assert.deepEqual(paginasVisibles(2, 23, 23), Array.from({ length: 23 }, (_, i) => i + 1))
  assert.deepEqual(paginasVisibles(1, 3, 15), [1, 2, 3])
})

test('si no caben, se usan todas las casillas, sin repetir y con la actual a la vista', () => {
  for (const total of [8, 23, 60]) for (let cupo = 5; cupo < total; cupo++) for (let a = 1; a <= total; a++) {
    const r = paginasVisibles(a, total, cupo), nums = r.filter((x) => typeof x === 'number')
    assert.equal(r.length, cupo); assert.equal(new Set(r).size, cupo)
    assert.ok(nums.includes(a) && nums[0] === 1 && nums.at(-1) === total)
    assert.deepEqual(nums, [...nums].sort((x, y) => x - y))
    // un hueco siempre esconde al menos una página
    r.forEach((x, i) => { if (typeof x === 'string') assert.ok(r[i + 1] - r[i - 1] > 1); else if (i && typeof r[i - 1] === 'number') assert.equal(x - r[i - 1], 1) })
  }
})
