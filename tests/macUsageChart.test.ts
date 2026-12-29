import test from 'node:test'
import assert from 'node:assert/strict'
import {
  cells,
  scale,
  plotPoints,
  selection,
  share,
  slotDate,
  currentSlot,
  smallAmount,
} from '../src/macUsageChart'

test('Signal meter apportions complete cells, including the smallest tools', () => {
  assert.deepEqual(cells([0, 0], 36), [0, 0])
  assert.deepEqual(cells([1, 2, 3, 4, 5], 1e6), [1, 1, 1, 1, 1])
  assert.deepEqual(cells([998, 1, 1], 1000), [34, 1, 1])
  assert.deepEqual(cells([10], 10), [36])
  assert.deepEqual(cells([1000000, 1000000], 2), [18, 18])
  assert.deepEqual(cells([13.8, 2.7, 1.1], 36), [14, 3, 1])
  for (let i = 1; i <= 500; i++) {
    const values = [i / 5, i % 11, i % 4, 0.002, i % 2]
    const sum = values.reduce((a, b) => a + b)
    const top = scale(sum, false) * 3
    const result = cells(values, top)
    const count = result.reduce((a, b) => a + b)
    const raw = (sum / top) * 36
    assert.equal(count, Math.max(Math.round(raw), values.filter(Boolean).length))
    assert.ok(count <= 36 && result.every((v, j) => Number.isInteger(v) && (values[j] ? v >= 1 : v === 0)))
    if (raw >= values.filter(Boolean).length) assert.ok(Math.abs(count - raw) <= 0.500001)
  }
})

const first = '2026-12-28'
const clock = (n: number) => String(n).padStart(2, '0') + ':00'
const rows = [
  { day: first, timestamp: 1, total: 100, requests: 2, equiv: 5 },
  { day: first, timestamp: 2, total: 15, requests: 1, equiv: undefined },
  { day: '2026-12-29', timestamp: 3, total: 3, requests: 5, equiv: 0 },
]
test('Day and tool selections share the same sums. Missing, partial and free have distinct costs', () => {
  const a = plotPoints(rows, first, false, 2, 1, clock)
  const b = plotPoints([{ ...rows[1], day: '2026-12-29' }], first, false, 2, 1, clock)
  assert.deepEqual(selection([a, b], 1).values, [18, 6, 0])
  assert.deepEqual(selection([a]).values, [118, 8, 5])
  assert.deepEqual(selection([a], 0), { values: [115, 3, 5], partial: true })
  assert.deepEqual(selection([b], 1), { values: [15, 1, undefined], partial: false })
  assert.deepEqual(selection([a], 1), { values: [3, 5, 0], partial: false })
  assert.equal(selection([a, b], 1).partial, true)
  assert.equal(share(undefined, 5), '—')
  assert.equal(share(10, 0), '—')
  assert.equal(share(0, 100), '0%')
  assert.equal(share(0.99, 100), '<1%')
})
test('Date-only usage stays in the denominator but never falls into an invented hour', () => {
  const items = [rows[0], { ...rows[0], recordedDay: first, total: 300 }]
  const hour = plotPoints(items, first, true, 24, 1, clock)
  assert.deepEqual(selection([hour], 1).values, [100, 2, 5])
  const day = plotPoints(items, first, false, 1, 1, clock)
  assert.equal(share(selection([hour]).values[0], selection([day]).values[0]), '25%')
  assert.equal(currentSlot(first, first, first, 18), 18)
  assert.equal(currentSlot(first, '2026-12-31', '2026-12-29', 15), 1)
  assert.equal(currentSlot(first, first, '2026-12-29', 0), -1)
  assert.match(slotDate(first, first, undefined, 'zh-Hans'), /12月28日.*周一/)
  assert.match(slotDate(first, '2026-12-30', undefined, 'en'), /28.*30/)
})

test('Compact money labels do not leak conversion decimals into the scale', () => {
  assert.equal(smallAmount('RM', 579.3076), 'RM579')
  assert.equal(smallAmount('RM', 0.856), 'RM.86')
  assert.equal(smallAmount('¥', 0.002), '¥<.01')
  assert.equal(smallAmount('$', 0), '$0')
})
