import test from 'node:test'
import assert from 'node:assert/strict'
import { monthlyBudgets } from '../shared/budgets'
import { budget } from '../server/import'
import { builtPrices, builtFX } from '../shared/pricing'
test('项目月预算只按当月有报价的 API 等效费用计算，月初重置，保留缺价计数', () => {
  const b = budget.parse({ id: 'p', currency: 'USD', amount: 5 })
  const r = {
    id: '1',
    source: 'test',
    device: 'd',
    confidence: '记录' as const,
    platform: 'Claude Code',
    client: 'Claude Code',
    project: 'p',
    day: '2026-12-23',
    timestamp: Date.parse('2026-12-23'),
    model: 'claude-opus-5-6',
    input: 1000000,
    output: 0,
    total: 1000000,
    actual: 20,
  }
  const calc = (today: string) =>
    monthlyBudgets(
      [b],
      [r, { ...r, project: 'p2' }, { ...r, day: '2026-11-30' }, { ...r, model: 'no-price' }],
      today,
      builtPrices,
      builtFX,
      75,
    )[0]
  assert.equal(calc('2026-12-24').spent, 4)
  assert.equal(calc('2026-12-24').missing, 1)
  assert.equal(calc('2026-12-24').alert, true)
  assert.equal(calc('2027-01-01').spent, 0)
  assert.equal(calc('2027-01-01').alert, false)
  assert.throws(() => budget.parse({ ...b, amount: 0 }))
})
