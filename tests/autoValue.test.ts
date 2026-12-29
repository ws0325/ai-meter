import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { mergePrices } from '../server/priceUpdates'
import test from 'node:test'
import assert from 'node:assert/strict'
import { builtFX, builtPrices, pricing, links } from '../shared/pricing'
import { paidUsage, billName } from '../shared/plans'
import { labelName, displayModel } from '../shared/modelNames'
import { parseCatalog } from '../server/priceCatalog'
import { exportRow } from '../server/syncRows'
import { planAccumulator } from '../shared/planValue'
import type { Usage, Expense } from '../shared/types'
import type { View } from '../src/core'
const catalog = parseCatalog(
  {
    google: {
      models: {
        'gemini-3.5-flash': { cost: { input: 1.5, output: 7.5, cache_read: 0.15 } },
        'gemini-3.8-flash': { cost: { input: 9, output: 9, cache_read: 9 } },
        'gemini-4-hydrogen': { cost: { input: 1.5, output: 7.5, cache_read: 0.075 } },
        'gemini-4-carbon': { cost: { input: 4, output: 20, cache_read: 0.2 } },
        'gemini-4-neon': { cost: { input: 3, output: 15, cache_read: 0.15 } },
        'gemini-4-argon': { cost: { input: 4, output: 20, cache_read: 0.2 } },
        'free-or-unknown': { cost: { input: 0, output: 0 } },
      },
    },
    anthropic: {
      models: { 'claude-sonnet-4-6': { cost: { input: 3, output: 15, cache_read: 0.3, cache_write: 3.75 } } },
    },
    reseller: { models: { 'gemini-9': { cost: { input: 1, output: 1 } } } },
  },
  '2026-12-29',
)
const u = (model?: string): Usage => ({
  id: 'fixture',
  platform: 'Gemini · Antigravity',
  client: 'Gemini · Antigravity',
  device: 'local',
  source: 'antigravity',
  confidence: '记录',
  model,
  timestamp: Date.parse('2026-12-20T08:00Z'),
  input: 100000,
  output: 2000,
  read: 50000,
  cached: 50000,
  write: 0,
  total: 102000,
})
test('internal names and efforts reach a price, official first', () => {
  const c = pricing([...builtPrices, ...catalog], builtFX, 'USD')
  const expect: Record<string, number> = {
    'gemini-3.8-flash': 0.04875,
    'gemini-pro-agent': 0.134,
    'gemini-3.1-pro': 0.134,
    'gemini-3-flash-agent': 0.0975,
    'gemini-3.5-flash-high': 0.0975,
    'gemini-flash-worker-agy': 0.09375,
    'gemini-pro-orchestrator': 0.25,
    'gemini-pro-orchestrator-neon': 0.1875,
    'gemini-pro-orchestrator-g1-pro': 0.25,
    'gemini-4-carbon': 0.25,
    'claude-sonnet-4.6-thinking': 0.195,
  }
  for (const [m, v] of Object.entries(expect)) assert.equal(+(c.quote(u(m))?.value ?? -1).toFixed(6), v, m)
  for (const m of [undefined, 'gemini-default', 'gemini-9', 'free-or-unknown', 'gemini-5-pro'])
    assert.equal(c.quote(u(m)), undefined, m)
})
test('a published future price starts on its own day', () => {
  const c = pricing(builtPrices, [], 'USD')
  for (const [day, input] of [
    ['2026-12-10', 0.75],
    ['2026-12-20', 0.75],
    ['2026-12-29', 0.75],
    ['2026-12-31', 0.75],
    ['2027-01-01', 1.5],
  ] as const)
    for (const model of ['gemini-3.8-flash', 'gemini-3.6-flash'])
      assert.equal(c.match(model, day)?.price.input, input, model + day)
})
test('labels', () => {
  assert.equal(labelName('Gemini 4 Hydrogen (High)'), 'gemini-4-hydrogen')
  assert.equal(labelName('Fast'), undefined)
})
test('typed bill names', () => {
  const g = ['Gemini · Antigravity', 'Gemini CLI']
  for (const [n, e] of [
    ['ChatGPT Plus', ['Codex']],
    ['chatgpt', ['Codex']],
    ['OpenAI', ['Codex']],
    ['Claude Pro', ['Claude Code']],
    ['Google AI Pro', g],
    ['Google One', g],
    ['Gemini Advanced', g],
    ['Z.ai', ['ZCode']],
    ['Kimi 会员', ['Kimi Code']],
    ['Cursor', ['Cursor']],
    ['OpenAI API', ['OpenAI API']],
    ['Google Cloud', ['Google Cloud']],
  ] as const)
    assert.deepEqual(paidUsage({ platform: n }), e, n)
})

test('模型标签只保留单个公开标识，不能用备注、路径或提示词兜底', () => {
  for (const label of [
    'Gemini 4 01234567890123456789',
    'Gemini 4 please draft a letter',
    'Gemini 4 Hydrogen (High)\n',
    'Gemini 4 (ask a question)',
    'Gemini 4 me@example.org',
    'Gemini 4 ../private',
    'Gemini Chat with me',
    'Gemini 4 Hydrogen (a)',
    'GPT 4 ' + 'a'.repeat(128),
  ])
    assert.equal(labelName(label), undefined, label)
  const price = pricing([...builtPrices, ...catalog], [], 'USD')
  assert.equal(price.match('future', undefined, 'gemini-4-hydrogen')?.price.model, 'gemini-4-hydrogen')
  assert.equal(price.match('future', undefined, 'Gemini 4 Hydrogen (High)')?.translated, true)
  assert.equal(
    price.match('gemini-pro-agent', undefined, 'gemini-4-hydrogen')?.price.model,
    'gemini-3.1-pro-preview',
  )
  assert.equal(price.match('gemini-pro-agent')?.translated, true)
  assert.equal(
    price.quote({ ...u('future'), modelLabel: 'gemini-4-hydrogen', timestamp: Date.parse('2026-12-31') })
      ?.approx,
    true,
  )
})

test('型号原名、手动价和官方名优先级明确，标签不抢已有报价', () => {
  const manual = {
    ...builtPrices[0],
    id: 'manual',
    model: 'gemini-pro-agent',
    reference: false,
    from: '2026-12-19',
    input: 5,
  }
  const price = pricing([...builtPrices, ...catalog, manual], [], 'USD')
  assert.equal(price.match('gemini-pro-agent')?.price, manual)
  assert.equal(price.match('Models/GEMINI-3-FLASH-AGENT-extra-low')?.price.model, 'gemini-3.5-flash')
  assert.equal(price.match('gemini-3-flash-agent-extra-low-20261220')?.price.model, 'gemini-3.5-flash')
  assert.equal(price.match('gemini-3-flash-agent-20260229'), undefined)
  assert.equal(price.match('claude-sonnet-4.6-thinking')?.price.model, 'claude-sonnet-4-6')
  assert.equal(price.match('gemini-default')?.price.model, undefined)
})

test('只有内部名的 Gemini 用量能给 Google AI Pro 算出倍数，导出、同步和原始数据不改名', async (t) => {
  const row: Usage = {
    ...u('gemini-pro-agent'),
    platform: 'Gemini · Antigravity',
    client: 'Gemini · Antigravity',
    modelLabel: 'gemini-4-hydrogen',
  }
  const bill: Expense = {
    day: '2026-12-01',
    platform: 'Gemini',
    plan: 'AI Pro',
    kind: '订阅',
    amount: 20,
    id: 'bill',
    currency: 'USD',
  }
  const original = structuredClone({ bill, row })
  const period = '2026-12-20'
  const ctx = pricing(builtPrices, [], 'USD')
  const acc = planAccumulator([bill], period, (x) => x.amount)!
  acc.add(row, period, ctx.quote(row)?.value)
  assert.equal(acc.value()?.multiple.toFixed(5), '0.00670')
  assert.equal(displayModel(row.model), 'gemini-3.1-pro-preview')
  assert.equal(displayModel('gemini-default'), 'gemini-default')
  assert.equal(billName(bill), 'Google AI Pro')
  assert.deepEqual({ bill, row }, original)
  // The real exporter writes either to a native message bridge or to a browser download.
  const folder = mkdtempSync(join(tmpdir(), 'value-export-'))
  t.after(() => rmSync(folder, { force: true, recursive: true }))
  let result: { platform: string; model?: string; modelLabel?: string; plan?: string }[] = []
  const download = {
    postMessage: ({ body }: { body: string }) => {
      const file = join(folder, 'report.json')
      writeFileSync(file, body)
      result = JSON.parse(readFileSync(file, 'utf8'))
    },
  }
  for (const [k, value] of Object.entries({
    location: { hash: '', origin: 'http://localhost' },
    sessionStorage: { getItem: () => null },
    window: { webkit: { messageHandlers: { download } } },
  })) {
    const desc = Object.getOwnPropertyDescriptor(globalThis, k)
    Object.defineProperty(globalThis, k, { value, configurable: true })
    t.after(() => {
      if (desc) Object.defineProperty(globalThis, k, desc)
      else Reflect.deleteProperty(globalThis, k)
    })
  }
  const { exportReport } = await import('../src/report')
  for (const current of [undefined, row.modelLabel]) {
    const raw = { ...row, modelLabel: current }
    const view = {
      ctx,
      rows: [raw],
      expenses: [bill],
      state: { prefs: { currency: 'USD' } },
    } as unknown as View
    exportReport(view, '用量明细', 'json')
    for (const item of [result[0], exportRow(raw, 0)]) {
      assert.equal(item.platform, 'Gemini · Antigravity')
      assert.equal(item.model, 'gemini-pro-agent')
      assert.equal('modelLabel' in item, false)
    }
    exportReport(view, '账单明细', 'json')
    assert.equal(result[0].platform, 'Gemini')
    assert.equal(result[0].plan, 'AI Pro')
  }
})

test('历史公开库报价跟随版本日期，官网补价后历史也改用官网，同日手工价不丢失', () => {
  const model = 'new-model'
  const one = { ...catalog[0], id: 'catalog-new-model', model, from: '2026-12-10', input: 1 }
  const two = { ...one, id: 'catalog-new-model-2', from: '2026-12-24', input: 2 }
  const dated = pricing([two, one], [], 'USD')
  assert.equal(dated.match(model, '2026-12-01')?.price, one)
  assert.equal(dated.match(model, '2026-12-20')?.price, one)
  assert.equal(dated.match(model, '2026-12-25')?.price, two)
  const api = { ...two, id: 'official', source: links.google, reference: undefined, input: 5 }
  assert.equal(pricing([one, two, api], [], 'USD').match(model, '2026-12-01')?.price, api)
  const manual = { ...one, id: 'catalog-new-model', reference: false, input: 3 }
  assert.equal(pricing([manual, two, api], [], 'USD').match(model, '2026-12-25')?.price, manual)
})

test('跨年后首次核实官网价，不能用新价格倒算上一年 Gemini Flash 的促销期', () => {
  for (const model of ['gemini-3.8-flash', 'gemini-3.6-flash']) {
    const fetched = {
      ...builtPrices.find((p) => p.model === model)!,
      id: 'fresh',
      reference: undefined,
      from: '2027-01-02',
      input: 1.5,
      output: 7.5,
      read: 0.15,
    }
    const ctx = pricing([fetched, ...builtPrices], [], 'USD')
    for (const day of ['2026-12-10', '2026-12-20', '2026-12-29', '2026-12-31', '2027-01-01', '2027-01-02']) {
      assert.equal(ctx.match(model, day)?.price.input, day < '2027-01-01' ? 0.75 : 1.5, model + ' ' + day)
    }
  }
})

test('官网和公开价格库首日连续更正，用最终价格补历史，不用首日已被纠正的旧报价', () => {
  for (const p of [
    catalog[0],
    { ...catalog[0], id: 'provider', source: links.google, reference: undefined },
  ]) {
    const merged = mergePrices([p], [{ ...p, input: 4 }])
    const ctx = pricing(merged.prices, [], 'USD')
    for (const day of ['2026-12-20', '2026-12-29']) assert.equal(ctx.match(p.model, day)?.price.input, 4)
  }
})

test('官网报价优先于同一价格期内的内置参考价，已公布的跨期价格仍在生效日切换', () => {
  const first = builtPrices.find((p) => p.model === 'glm-5.3-flashx')!
  const official = { ...first, id: 'fetched-glm', input: 0.39, reference: undefined, from: '2026-12-29' }
  const ctx = pricing([first, official], [], 'USD')
  for (const day of ['2026-12-20', '2026-12-28', '2026-12-29'])
    assert.equal(ctx.match(first.model, day)?.price.input, 0.39)
  const early = { ...official, model: 'gemini-3.6-flash', source: links.google, input: 0.75 }
  assert.equal(pricing([early, ...builtPrices], [], 'USD').match(early.model, '2027-01-01')?.price.input, 1.5)
})
