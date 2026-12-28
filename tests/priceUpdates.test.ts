import assert from 'node:assert/strict'
import test from 'node:test'
import { mergePrices } from '../server/priceUpdates'
import { pricing } from '../shared/pricing'
import type { Price } from '../shared/types'

const prices = (day: number): Price[] =>
  Array.from({ length: 52 }, (_, n) => ({
    id: day + '-' + n,
    model: 'model-' + n,
    currency: 'USD',
    input: n,
    output: 2,
    read: 0.125,
    from: '2026-12-' + day,
    source: 'https://example.org',
  }))

test('52 个型号连续三天不变，第四天仅一条变化，计数和生效日期以实际变更为准', () => {
  const one = mergePrices([], prices(21))
  const two = mergePrices(one.prices, prices(22))
  const three = mergePrices(two.prices, prices(23))
  const fresh = prices(24)
  fresh[7].read = 0.25
  const four = mergePrices(three.prices, fresh)
  assert.deepEqual([one.updated, two.updated, three.updated, four.updated], [52, 0, 0, 1])
  for (const result of [one, two, three, four]) assert.equal(result.checked, 52)
  assert.equal(three.prices, one.prices)
  assert.equal(four.prices.length, 53)
  assert.equal(four.prices[0], fresh[7])
  assert.deepEqual(four.prices.slice(1), one.prices)
  const ctx = pricing(four.prices, [], 'USD')
  assert.equal(ctx.match('model-7', '2026-12-23')?.price.read, 0.125)
  assert.equal(ctx.match('model-7', '2026-12-24')?.price.read, 0.25)
})

test('价格回到原值仍新增版本，旧重复条目不清理，打乱顺序后仍只看最新官网版本', () => {
  const a = prices(21)[3]
  const duplicate = prices(22)[3]
  const b = { ...prices(23)[3], input: 7 }
  const manual = { ...prices(24)[3], input: 0.07, reference: false }
  const built = { ...prices(25)[3], id: 'base-model-3', reference: true }
  const stored = [manual, duplicate, a, built, b]
  const next = mergePrices(stored, [prices(26)[3]])
  assert.equal(next.updated, 1)
  assert.deepEqual(next.prices.slice(1), stored)
  assert.equal(pricing(next.prices, [], 'USD').match(a.model)?.price, manual)
  assert.equal(mergePrices([...next.prices].reverse(), [prices(27)[3]]).updated, 0)
})

test('同日更正 A B A 也保留完整历史，不能覆盖已有标识的价格', () => {
  const a = prices(21)[3]
  const b = { ...a, input: 7 }
  const change = mergePrices([a], [b])
  const rollback = mergePrices(change.prices, [a])
  assert.deepEqual(
    rollback.prices.map((p) => p.input),
    [3, 7, 3],
  )
  assert.equal(new Set(rollback.prices.map((p) => p.id)).size, 3)
  assert.equal(mergePrices(rollback.prices, [a]).updated, 0)
  assert.equal(pricing(rollback.prices, [], 'USD').match(a.model)?.price.input, 3)
})

test('比较所有费率和来源，忽略来源之外的标记、缺省字段和大小写差异', () => {
  const old = prices(21)[0]
  const fresh = { ...prices(22)[0], model: 'MODEL-0', peak: false, write: undefined, reference: true }
  assert.equal(mergePrices([old], [fresh]).updated, 0)
  const changed: Partial<Price> = {
    input: 1,
    output: 3,
    currency: 'CNY',
    read: 0,
    write: 0,
    writeLong: 0,
    source: 'https://other.example',
    longAt: 100000,
    longFactor: 5,
    outFactor: 3,
    peak: true,
  }
  for (const [field, value] of Object.entries(changed))
    assert.equal(mergePrices([old], [{ ...fresh, [field]: value }]).updated, 1, field)
  const reference = { ...old, reference: true }
  assert.equal(mergePrices([reference], [fresh]).updated, 0)
  assert.equal(mergePrices([{ ...reference, id: 'base-model-0' }], [fresh]).updated, 1)
})
