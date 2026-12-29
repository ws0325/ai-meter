import assert from 'node:assert/strict'
import test from 'node:test'
import { builtPrices, pricing } from '../shared/pricing'
import type { Expense, Price, Usage } from '../shared/types'
import { billState } from '../src/billState'
import { applyLanguage, locale } from '../src/i18n'

const bill: Expense = {
  id: 's',
  kind: '订阅',
  platform: 'ChatGPT',
  plan: 'prolite',
  day: '2026-12-16',
  renew: '2027-01-16',
  currency: 'CNY',
  amount: 100,
}
const price: Price = {
  id: 'price',
  model: 'demo',
  source: 'fixture',
  currency: 'CNY',
  input: 132,
  output: 0,
  from: '2026-12-01',
}
const ctx = pricing([price], [], 'CNY')
const day = '2026-12-20'
function row(changes: Partial<Usage> = {}, date = day, context = ctx) {
  const usage: Usage = {
    id: 'r',
    device: 'fixture',
    timestamp: Date.parse(date),
    source: 'codex',
    client: 'Codex',
    platform: 'Codex',
    model: 'demo',
    total: 1e6,
    input: 1e6,
    output: 0,
    confidence: '记录',
    ...changes,
  }
  return { ...usage, day: date, equiv: context.quote(usage)?.value }
}

test('The eight subscription states always give a value or a reason, including after a price check', (t) => {
  const previous = locale
  Object.assign(globalThis, { document: { documentElement: {} } })
  t.after(() => {
    applyLanguage(previous)
    Reflect.deleteProperty(globalThis, 'document')
  })
  applyLanguage('zh-Hans')
  const missing = row({ model: 'future', input: 150, total: 150 })
  const cases = [
    [billState(bill, [row()], ctx), 'priced', '1.32×', undefined],
    [billState(bill, [row(), missing], ctx), 'partial', '1.32×', '另有 150 Token 暂无价格'],
    [
      billState(bill, [missing], ctx, { running: false, due: true }),
      'checking',
      '正在查价格',
      '150 Token · future',
    ],
    [
      billState(bill, [missing], ctx, { running: true, due: false }),
      'checking',
      '正在查价格',
      '150 Token · future',
    ],
    [
      billState(bill, [missing], ctx, { running: false, due: false }),
      'unpriced',
      '暂无公开价格',
      '150 Token · future',
    ],
    [billState(bill, [row({}, '2026-12-15')], ctx), 'empty', '本期还没有用量', '从 2026/12/16 开始统计'],
    [billState(bill, [row({ input: undefined })], ctx), 'unsplit', '缺少 Token 明细', '100万 Token'],
    [billState(bill, [], ctx), 'payment', '只记录付款', '本机没有这个工具的用量'],
    [
      billState({ ...bill, currency: 'USD' }, [row()], ctx),
      'fx',
      '缺少汇率',
      '部分金额缺少汇率，未计入合计。',
    ],
  ] as const
  for (const [value, status, title, note] of cases) {
    assert.deepEqual([value.status, value.multiple, value.note], [status, title, note])
    if (status === 'unpriced') assert.deepEqual(value.price, { model: 'future', from: day })
    else assert.equal(value.price, undefined)
  }
  assert.equal(cases[1][0].tooltip, '至少 1.32×')
})

test('Only two models are shown. The price form uses the most-used recorded ID and its first missing UTC day', () => {
  const rows = [
    row({ model: 'gemini-pro-agent' }),
    row({ model: 'gemini-pro-agent', timestamp: Date.parse('2026-12-17T02:00:00+08:00') }, '2026-12-17'),
    row({ model: 'beta' }),
    row({ model: 'gamma' }),
    row({ model: 'gemini-pro-agent' }, '2026-11-01'),
  ]
  const state = billState(bill, rows, ctx)
  assert.equal(state.status, 'unpriced')
  assert.match(state.note!, /gemini-3\.1-pro-preview.*beta.*3/)
  assert.doesNotMatch(state.note!, /gamma|gemini-pro-agent/)
  assert.match(state.tooltip!, /gemini-pro-agent/)
  assert.deepEqual(state.price, { model: 'gemini-pro-agent', from: '2026-12-16' })
  const unnamed = billState(bill, [row({ model: undefined })], ctx)
  assert.equal(unnamed.status, 'unpriced')
  assert.equal(unnamed.price, undefined)
})

test('Free estimates, missing cache prices, missing conversion rates and invalid token splits stay distinct', () => {
  const free = pricing([{ ...price, input: 0 }], [], 'CNY')
  const fx = pricing([{ ...price, currency: 'USD' }], [], 'CNY')
  assert.equal(billState(bill, [row({}, day, free)], free).multiple, '0×')
  assert.equal(billState(bill, [row({ read: 100 })], ctx).status, 'unpriced')
  assert.equal(billState(bill, [row({}, day, fx)], fx).status, 'fx')
  assert.equal(billState(bill, [row({ input: 3 })], ctx).status, 'unsplit')
  assert.equal(billState({ ...bill, amount: 0 }, [row()], ctx).ratio, undefined)
})

test('Match historical usage through the same account and client as the current billing cycle', () => {
  const old = row({ account: 'a' }, '2026-11-01')
  const scoped = { ...bill, account: 'a' }
  assert.equal(billState(scoped, [old, row({ account: 'b' })], ctx).status, 'empty')
  assert.equal(billState({ ...scoped, client: 'Claude Code' }, [old], ctx).status, 'payment')
  assert.equal(billState({ ...scoped, platform: 'Cursor' }, [old], ctx).status, 'payment')
  assert.equal(billState({ ...scoped, platform: 'Cursor', client: 'Codex' }, [old], ctx).status, 'empty')
  assert.equal(billState(bill, [row({}, bill.renew!)], ctx).status, 'empty')
})

test('A Google AI subscription with only gemini-pro-agent usage needs no manual link or price', () => {
  const gemini = { ...bill, platform: 'Gemini', plan: 'AI Pro', currency: 'USD' as const, amount: 0.1 }
  const usd = pricing(builtPrices, [], 'USD')
  const event = row(
    {
      platform: 'Gemini · Antigravity',
      client: 'Gemini · Antigravity',
      model: 'gemini-pro-agent',
      total: 102000,
      input: 100000,
      output: 2000,
      read: 50000,
    },
    day,
    usd,
  )
  const value = billState(gemini, [event], usd)
  assert.equal(value.multiple, '1.34×')
  assert.equal(value.status, 'priced')
  assert.equal(value.price, undefined)
  assert.equal(event.model, 'gemini-pro-agent')
})
