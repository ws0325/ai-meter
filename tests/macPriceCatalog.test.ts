import assert from 'node:assert/strict'
import test from 'node:test'
import type { Price } from '../shared/types'
import { priceCatalog, searchCatalog } from '../src/mac/priceCatalog'
import { mergePrices } from '../server/priceUpdates'

const base: Price = {
  id: 'flash',
  model: 'deepseek-v4.1-flash',
  currency: 'USD',
  input: 0.15,
  output: 0.6,
  from: '2026-12-25',
  source: 'https://example.org',
}
const manual = { ...base, id: 'manual', input: 1, reference: false }
const free = { ...base, id: 'free', model: 'big-pickle', input: 0, output: 0, read: 0 }
const clock = Date.UTC(2026, 11, 28)
const use = (model: string) => ({ model, timestamp: clock })

test('Catalog counts actual model names, not versions, unidentified requests or missing token splits', () => {
  const rows = [
    base.model,
    'DeepSeek-V4.1-Flash-1017',
    'not-priced',
    'NOT-PRICED',
    'codex-auto-review',
    free.model,
  ].map(use)
  const input = [base, manual, free]
  const catalog = priceCatalog([...rows, { timestamp: clock }], input, '2026-12-28')
  assert.equal(catalog.priced, 3)
  assert.equal(catalog.missing, 1)
  assert.deepEqual(catalog.rows[0], { kind: 'missing', model: 'not-priced', from: '2026-12-28' })
  assert.equal(catalog.rows.find((r) => r.model === 'codex-auto-review')?.kind, 'unpublished')
  const dated = catalog.rows.find((r) => r.model === 'DeepSeek-V4.1-Flash-1017')
  assert.ok(dated?.kind === 'estimate')
  assert.equal(dated.price, manual)
  assert.equal(catalog.rows.filter((r) => r.model === base.model).length, 1)
  assert.deepEqual(catalog.rows.find((r) => r.model === base.model)?.history, [base])
  assert.equal(
    priceCatalog(rows, [...input, { ...manual, id: 'review', model: 'codex-auto-review' }], '2026-12-28')
      .priced,
    4,
  )
})

test('Filling in a missing price starts on the first unpriced UTC day', () => {
  const events = [use(base.model), { model: base.model, timestamp: Date.UTC(2026, 9, 15) }]
  const catalog = priceCatalog(events, [manual], '2026-12-24')
  assert.equal(catalog.missing, 1)
  assert.equal(catalog.priced, 0)
  assert.deepEqual(catalog.rows[0], {
    kind: 'missing',
    model: base.model,
    from: '2026-10-15',
    history: [manual],
  })
  assert.equal(priceCatalog(events, [manual], '2026-12-25').priced, 1)
})

test('Same-day public corrections preserve previous versions, partial failures change nothing else', () => {
  const old = [manual, base, free]
  const corrected = { ...base, output: 2 }
  const next = mergePrices(old, [corrected])
  assert.equal(next.updated, 1)
  assert.equal(next.prices.length, 4)
  assert.deepEqual(next.prices.slice(1), old)
  assert.equal(next.prices[0].output, 2)
  assert.equal(mergePrices(next.prices, [corrected]).updated, 0)
  assert.deepEqual(mergePrices(old, []), { prices: old, updated: 0, checked: 0 })
  assert.deepEqual(mergePrices(old, [{ ...corrected, id: manual.id }]), {
    prices: old,
    updated: 0,
    checked: 1,
  })
})

test('每个型号一行，今日生效的手动版本排在官网版本和未来版本前，累计用量决定顺序', () => {
  const future = { ...manual, from: '2027-01-01', id: 'future' }
  const old = { ...base, from: '2026-10-18', source: 'https://previous.example', id: 'old' }
  const unused = { ...base, model: 'model-zero', id: 'unused' }
  const duplicate = { ...base, from: '2026-10-19', id: 'duplicate' }
  const withTokens = (name: string, total: number) => ({ ...use(name), total })
  const events = [
    withTokens(free.model, 8),
    withTokens(base.model, 6),
    withTokens('codex-auto-review', 7),
    withTokens('DEEPSEEK-V4.1-FLASH', 4),
    withTokens('need-quote', 1),
  ]
  const catalog = priceCatalog(events, [future, old, unused, free, duplicate, base, manual], '2026-12-28')
  assert.equal(catalog.priced, 2)
  assert.equal(catalog.missing, 1)
  assert.deepEqual(
    catalog.rows.map((r) => r.model),
    ['need-quote', base.model, free.model, 'codex-auto-review'],
  )
  assert.deepEqual(
    catalog.unused.map((r) => r.model),
    ['model-zero'],
  )
  const model = catalog.rows[1]
  assert.ok(model.kind === 'version')
  assert.equal(model.price, manual)
  assert.deepEqual(model.history, [future, base, duplicate, old])
})

test('搜索穿透未用分组和历史版本，按日期、来源、型号或币种找到完整分组', () => {
  const old = {
    ...base,
    from: '2026-10-18',
    source: 'https://previous.example',
    id: 'old',
    currency: 'MYR' as const,
  }
  const catalog = priceCatalog([use(free.model)], [base, free, old], '2026-12-28')
  for (const term of ['2026-10', 'PREVIOUS.EXAMPLE', ' DeepSeek ', 'MYR']) {
    const match = searchCatalog(catalog, term)
    assert.deepEqual(match.rows, [])
    assert.equal(match.unused.length, 1)
    assert.deepEqual(match.unused[0].history, [old])
  }
  assert.equal(searchCatalog(catalog, 'big-pickle').rows.length, 1)
  assert.equal(searchCatalog(catalog, ' ').unused.length, 1)
})
