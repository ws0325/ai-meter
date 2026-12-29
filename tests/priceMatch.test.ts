import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as rates from '../shared/pricing'
import { defaults, openStore } from '../server/store'
import { statusProvider } from '../server/status'
import type { Price, Usage } from '../shared/types'

const now = Date.parse('2026-12-28T12:00:00Z')
const usd = rates.pricing(rates.builtPrices, [], 'USD')
function usage(model: string, input = 1_000_000, output = 0): Usage {
  return {
    id: 'row',
    timestamp: now,
    platform: 'test',
    client: 'test',
    device: 'test',
    confidence: '记录',
    source: 'test',
    read: 0,
    model,
    input,
    output,
    total: input + output,
  }
}
function close(a: number | undefined, b: number) {
  assert.ok(a != null && Math.abs(a - b) < 1e-10, a + ' ≠ ' + b)
}

test('日期后缀只接受有效日历日期，只回退一次，命中后注明估算来源', () => {
  const base = 'deepseek-v4.1-flash'
  for (const suffix of ['1017', '20240229', '2024-02-29', '0229']) {
    const quote = usd.quote(usage(base + '-' + suffix))
    close(quote?.amount, 0.15)
    assert.equal(quote?.estimatedFrom, base)
    assert.equal(quote?.approx, true)
  }
  for (const suffix of [
    '0000',
    '0001',
    '0132',
    '0230',
    '0431',
    '1301',
    '20250229',
    '1900-02-29',
    '0000-02-29',
    '2026-1017',
    '2026-1-01',
    '1017-1018',
    '1017-preview',
  ]) {
    assert.equal(usd.quote(usage(base + '-' + suffix)), undefined, suffix)
  }
  assert.equal(usd.quote(usage('deepseek-v4.1-flashx-1017')), undefined)
  assert.equal(usd.quote(usage('mimo-v2.6-pro-ultraspeed')), undefined)
  assert.equal(usd.quote(usage('GLM-5.3-Flash'))?.price.input, 0.15)
  assert.equal(usd.quote(usage('glm-5.3-flashx'))?.price.input, 0.37)
})

test('已生效手动价高于后来官网价，日期型号精确匹配优先，未来手动价不回算', () => {
  const model = 'deepseek-v4.1-flash'
  const manual: Price = {
    id: 'custom',
    currency: 'USD',
    model,
    source: rates.links.deep,
    reference: false,
    input: 5,
    output: 10,
    from: '2026-12-20',
  }
  const exact = { ...manual, id: 'snapshot', model: model + '-1017', input: 4, reference: undefined }
  const next = { ...manual, id: 'future', input: 6, from: '2026-12-29' }
  const api = { ...manual, id: 'official', input: 9, reference: undefined, from: '2026-12-28' }
  const ctx = rates.pricing([api, manual, next, exact, ...rates.builtPrices], [], 'USD')
  assert.equal(ctx.quote(usage(model))?.amount, 5)
  assert.equal(ctx.quote(usage(model + '-1214'))?.amount, 5)
  assert.equal(ctx.quote(usage(exact.model))?.amount, 4)
  assert.equal(ctx.match(exact.model)?.estimatedFrom, undefined)
  assert.equal(ctx.match(model, '2026-12-29')?.price.id, next.id)
  assert.equal(rates.pricing([next], [], 'USD').quote(usage(model)), undefined)
})

test('Haiku 5.5 单次超过 100000 输入时，输入、两种写入、读取与输出一起翻五倍', () => {
  for (const input of [100000, 100001]) {
    const q = usd.quote({
      ...usage('claude-haiku-5-5', input, 800),
      read: 10000,
      write: 3000,
      writeLong: 1000,
    })
    const factor = input > 100000 ? 5 : 1
    assert.equal(q?.long, factor === 5)
    close(q?.input, ((input - 13000) * 0.1 * factor) / 1e6)
    close(q?.read, (10000 * 0.01 * factor) / 1e6)
    close(q?.write, ((2000 * 0.125 + 1000 * 0.2) * factor) / 1e6)
    close(q?.output, (800 * 0.5 * factor) / 1e6)
  }
})

test('跨厂商计价独立，区域、缓存和高峰按对应型号计算', () => {
  const fable = usd.quote({ ...usage('claude-fable-5-2', 400, 20), read: 100, write: 200, writeLong: 100 })
  close(fable?.amount, (8 * 100 + 0.2 * 100 + 10 * 100 + 16 * 100 + 40 * 20) / 1e6)
  close(
    usd.quote({ ...usage('glm-5.3-flashx', 40, 10), read: 20 })?.amount,
    (20 * 0.37 + 20 * 0.075 + 10 * 1.25) / 1e6,
  )
  close(
    usd.quote({ ...usage('mimo-v2.6-pro', 40, 10), read: 20, write: 10 })?.amount,
    (10 * 0.435 + 20 * 0.0036 + 10 * 0.87) / 1e6,
  )
  const deep = { ...usage('deepseek-v4-flash-vision-exp', 100, 10), read: 20 }
  const value = (80 * 0.15 + 20 * 0.003 + 10 * 0.6) / 1e6
  close(usd.quote(deep)?.amount, value)
  close(usd.quote({ ...deep, timestamp: Date.parse('2026-12-28T02:00:00Z') })?.amount, value * 2)
  for (const input of [256000, 256001]) {
    const q = usd.quote({ ...usage('qwen3.7-plus', input, 500), read: 1000, write: 500 })
    assert.equal(q?.price.reference, true)
    close(
      q?.amount,
      (((input - 1500) * 0.4 + 1000 * 0.08 + 500 * 0.5 + 500 * 1.6) * (input > 256000 ? 3 : 1)) / 1e6,
    )
  }
})

test('免费、参考免费、没有公开价格和未知型号相互独立', () => {
  for (const name of ['big-pickle', 'hy4-flash-free', 'mimo-v2.5-free']) {
    const q = usd.quote({ ...usage(name), read: 200, write: 200, writeLong: 100 })
    assert.equal(q?.amount, 0)
    assert.equal(rates.isFreePrice(q!.price), true)
    if (name === 'mimo-v2.5-free') assert.equal(q?.price.reference, true)
  }
  assert.equal(usd.quote(usage('other-free')), undefined)
  assert.equal(usd.quote(usage('codex-auto-review')), undefined)
  assert.equal(rates.hasNoPublicPrice('codex-auto-review'), true)
  assert.equal(rates.hasNoPublicPrice('private-model'), false)
})

test('旧账本只补新增内置价，保留曾经删除的旧型号及原自定义版本，主窗口和灵动岛一起回算', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'argus-price-'))
  const store = openStore(dir)
  t.after(() => {
    store.db.close()
    rmSync(dir, { force: true, recursive: true })
  })
  store.set('prefs', { ...defaults, zone: 'UTC' })
  const old = rates.builtPrices.filter((p) => p.model === 'claude-opus-5-5')
  const custom: Price = {
    id: 'manual',
    from: '2026-12-20',
    model: 'private',
    currency: 'USD',
    source: 'test',
    input: 2,
    output: 4,
    reference: false,
  }
  store.set('prices', [...old, custom])
  const row = { ...usage('claude-fable-5-2'), timestamp: Date.parse('2026-12-17T12:00:00Z') }
  store.write(row)
  const initial = store.data().prices
  assert.equal(
    initial.some((p) => p.model === 'GLM-5.3'),
    false,
  )
  assert.equal(
    initial.some((p) => p.id === custom.id),
    true,
  )
  assert.equal(initial.filter((p) => p.model === row.model).length, 1)
  const status = statusProvider(store)
  const cost = () => rates.pricing(store.data().prices, [], 'USD').quote(row)?.value
  assert.equal(cost(), 8)
  assert.equal(status(now).periods[2].amount, 8)
  store.set('prices', [...initial, { ...custom, id: 'override', model: row.model, from: '2026-12-01' }])
  assert.equal(cost(), 2)
  assert.equal(status(now).periods[2].amount, 2)
  assert.equal(store.data().prices.filter((p) => p.model === row.model).length, 2)
  assert.deepEqual(store.all(), [row])
})

test('旧用量早于首次官网报价时按最早的官网价格回算并标参考', () => {
  const first: Price = {
    id: 'first',
    from: '2027-01-01',
    model: 'new',
    currency: 'USD',
    source: rates.links.claude,
    input: 2,
    output: 4,
  }
  const future = { ...first, id: 'latest', from: '2027-01-02', input: 3 }
  const q = rates.pricing([future, first], [], 'USD').quote(usage(first.model))
  assert.equal(q?.amount, 2)
  assert.equal(q?.reference, true)
})

test('旧内置 deepseek-v4.1-flash-free 依 OpenCode 免费表修正，不碰手动价', () => {
  const model = 'deepseek-v4.1-flash-free'
  close(usd.quote(usage(model))?.amount, 0)
  const wrong: Price = {
    id: 'base-' + model,
    from: '2026-12-24',
    model,
    source: rates.links.deep,
    currency: 'USD',
    reference: true,
    input: 0.15,
    output: 0.6,
    read: 0.003,
    peak: true,
  }
  const user = { ...wrong, id: 'custom', input: 2, reference: false }
  const fixed = rates.withBuiltPrices([wrong, user])
  assert.equal(fixed.find((p) => p.id === wrong.id)?.source, rates.links.opencode)
  assert.equal(fixed.find((p) => p.id === wrong.id)?.input, 0)
  assert.equal(
    fixed.find((p) => p.id === user.id),
    user,
  )
  assert.equal(rates.pricing(fixed, [], 'USD').quote(usage(model))?.amount, 2)
  assert.equal(
    rates.withBuiltPrices([]).some((p) => p.model === model),
    false,
  )
})

test('同天抓取的官网报价优先于内置参考价，先前的历史用量也使用该官网报价', () => {
  const model = 'glm-5.3-flashx'
  const fetched: Price = {
    id: 'official',
    model,
    from: '2026-12-28',
    input: 0.39,
    output: 1.3,
    currency: 'USD',
    source: rates.links.glm,
  }
  const q = rates.pricing([fetched, ...rates.builtPrices], [], 'USD')
  assert.equal(q.match(model, '2026-12-20')?.price.id, fetched.id)
  assert.equal(q.match(model, '2026-12-28')?.price.id, fetched.id)
  close(q.quote({ ...usage(model), timestamp: Date.parse('2026-12-20') })?.amount, 0.39)
})

test('免费模型不需要汇率，非免费模型仍需提供汇率', () => {
  const ctx = rates.pricing(rates.builtPrices, [], 'CNY')
  assert.equal(ctx.quote(usage('big-pickle'))?.value, 0)
  assert.equal(ctx.quote(usage('claude-fable-5-2'))?.value, undefined)
})

test('Antigravity 正确使用 Google 文本价，缺失型号和无法定价的缓存写入保留未计价状态', () => {
  const row = {
    ...usage('gemini-3.8-flash', 1_000_000, 100_000),
    platform: 'Gemini · Antigravity',
    read: 100_000,
  }
  close(usd.quote(row)?.amount, 0.9 * 0.75 + 0.1 * 0.075 + 0.1 * 3.75)
  assert.equal(usd.quote({ ...row, model: 'gemini-3.8-flash-experimental' }), undefined)
  assert.equal(usd.quote({ ...row, model: undefined }), undefined)
  assert.equal(usd.quote({ ...row, write: 1 }), undefined)
  assert.equal(row.total, 1_100_000)
})

test('首次打开旧账本落盘纠正两款 Gemini Flash 的生效日，重开不改手动报价', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'gemini-price-upgrade-'))
  let store = openStore(dir)
  t.after(() => {
    store.db.close()
    rmSync(dir, { force: true, recursive: true })
  })
  const models = ['gemini-3.8-flash', 'gemini-3.6-flash']
  const old = rates.builtPrices
    .filter((p) => models.includes(p.model))
    .map((p) => ({ ...p, from: '2026-12-28' }))
  assert.equal(old.length, 4)
  const manual = models.map((model) => ({
    ...old.find((p) => p.model === model && p.input === 1.5)!,
    id: 'manual-' + model,
    from: '2027-01-02',
    input: 3,
    reference: false,
  }))
  store.set('prices', [...old, ...manual])
  const savedManual = store.get<Price[]>('prices', []).filter((p) => p.reference === false)
  store.db.close()
  store = openStore(dir)
  const persisted = store.get<Price[]>('prices', [])
  const ctx = rates.pricing(persisted, [], 'USD')
  for (const model of models) {
    assert.equal(persisted.find((p) => p.id === 'base-' + model + '-2027')?.from, '2027-01-01')
    for (const [when, expected] of [
      ['2026-12-10', 0.75],
      ['2026-12-20', 0.75],
      ['2026-12-29', 0.75],
      ['2026-12-31T23:59:59.999Z', 0.75],
      ['2027-01-01T00:00:00.000Z', 1.5],
      ['2027-01-02', 3],
    ] as const)
      close(ctx.quote({ ...usage(model), timestamp: Date.parse(when) })?.value, expected)
  }
  assert.deepEqual(
    persisted.filter((p) => p.reference === false),
    savedManual,
  )
  store.db.close()
  store = openStore(dir)
  assert.deepEqual(store.get('prices', []), persisted)
})
