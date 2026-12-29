import test from 'node:test'
import assert from 'node:assert/strict'
import { activePlans, covers, planAccumulator, suggestedPlan } from '../shared/planValue'
import { spending } from '../shared/spending'
import { pricing } from '../shared/pricing'
import type { Expense, Usage } from '../shared/types'
import {
  paidFor,
  recordedPlan,
  planName,
  billName,
  familyOf,
  usageName,
  quotaName,
  billPlatforms,
} from '../shared/plans'
import { openStore, defaults } from '../server/store'
import { statusProvider } from '../server/status'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const today = '2026-12-29'
const gpt: Expense = {
  id: 'g',
  kind: '订阅',
  platform: 'ChatGPT',
  plan: 'Pro 100',
  day: '2026-12-16',
  renew: '2027-01-16',
  currency: 'CNY',
  amount: 622.86,
}
const cla: Expense = {
  id: 'c',
  kind: '订阅',
  platform: 'Claude Code',
  plan: 'Pro',
  day: '2026-12-08',
  renew: '2027-01-08',
  currency: 'CNY',
  amount: 133.47,
}
const gem: Expense = {
  id: 'm',
  kind: '订阅',
  platform: 'Gemini',
  client: 'Gemini CLI',
  plan: 'AI Pro',
  day: '2026-12-20',
  renew: '2027-01-20',
  currency: 'CNY',
  amount: 160,
}
const row = (n: string) => ({ client: n, platform: n })
test('Bill aliases, client overrides and the combined value', () => {
  assert.ok(covers(gpt, row('Codex'), today))
  assert.ok(!covers(gpt, row('Claude Code'), today))
  assert.ok(covers({ ...gpt, client: 'OpenCode' }, row('OpenCode'), today))
  assert.ok(!covers({ ...gpt, client: 'OpenCode' }, row('Codex'), today))
  assert.ok(covers(gem, row('Gemini · Antigravity'), today))
  assert.ok(covers(gem, row('Gemini CLI'), today))
  assert.ok(paidFor(gpt, 'Codex'))
  const v = planAccumulator([gpt, cla], today, (x) => x.amount)!
  v.add(row('Codex'), '2026-12-20', 12881.18)
  v.add(row('Claude Code'), '2026-12-20', 6539.85)
  assert.equal(v.value()!.multiple.toFixed(2), '25.68')
})
test('A subscription is active through the day before expiry, with a month-end default', () => {
  assert.deepEqual(
    activePlans([gpt, cla], '2026-12-16', today).map((x) => x.id),
    ['g', 'c'],
  )
  assert.deepEqual(
    activePlans(
      [cla, { ...cla, id: 'old', day: '2026-11-08', renew: '2026-12-08' }],
      '2026-12-08',
      today,
    ).map((x) => x.id),
    ['c'],
  )
  assert.deepEqual(activePlans([{ ...cla, renew: undefined, day: '2026-10-08' }], '2026-12-16', today), [])
})
test('Only paid tiers without active bills prompt for a payment amount', () => {
  assert.equal(suggestedPlan('Kimi', 'Allegretto', today, [])?.plan, 'Allegretto')
  for (const raw of ['AI Pro', 'Google AI Pro', 'AI Plus', 'AI Ultra']) {
    const x = suggestedPlan('Gemini · Antigravity', raw, today, [])!
    assert.equal(x.plan, raw.replace('Google ', ''))
    assert.equal(x.amount, undefined)
  }
  assert.equal(suggestedPlan('Gemini · Antigravity', 'Free', today, []), undefined)
  assert.equal(suggestedPlan('Gemini · Antigravity', 'AI Pro', today, [gem]), undefined)
  assert.equal(suggestedPlan('Codex', 'prolite', today, [gpt]), undefined)
})

test('Matching families, deliberate links and account constraints share a single key', () => {
  for (const [bill, tool] of [
    ['智谱', 'ZCode'],
    ['百炼', 'Qwen Code'],
    ['Kimi', 'Kimi Code'],
    ['Claude', 'Claude Code'],
    ['other', 'other'],
  ]) {
    assert.ok(covers({ ...gpt, platform: bill }, row(tool), today))
  }
  for (const platform of ['Gemini', 'Google AI', 'Gemini CLI', 'Antigravity', 'Gemini · Antigravity']) {
    for (const target of ['Gemini CLI', 'Gemini · Antigravity']) {
      assert.ok(covers({ ...gem, platform, client: undefined }, row(target), today))
      assert.ok(covers({ ...gem, platform }, row(target), today))
    }
    assert.equal(recordedPlan([{ ...gem, platform, client: undefined }], 'gemini', today), 'AI Pro')
  }
  assert.equal(recordedPlan([{ ...gpt, renew: today }], 'codex', today), undefined)
  assert.equal(recordedPlan([{ ...cla, day: '2026-10-08', renew: undefined }], 'claude', today), undefined)
  assert.equal(recordedPlan([{ ...gpt, client: 'OpenCode' }], 'codex', today), undefined)
  assert.equal(paidFor({ ...gpt, client: 'OpenCode' }, 'Codex'), false)
  assert.equal(covers({ ...gpt, account: 'a' }, { ...row('Codex'), account: 'b' }, today), false)
  assert.equal(covers({ ...gpt, account: 'a' }, { ...row('Codex'), account: 'a' }, today), true)
  assert.equal(activePlans([gpt, { ...gpt, client: 'Codex', day: today }], today, today).length, 1)
  assert.equal(activePlans([gpt, { ...gpt, client: 'OpenCode' }], today, today).length, 2)
  assert.equal(planName('prolite'), 'Pro 100')
  assert.equal(suggestedPlan('Codex', 'prolite', today, [])?.amount, undefined)
  assert.equal(suggestedPlan('Codex', 'plus', today, [gpt]), undefined)
  assert.equal(
    suggestedPlan('Gemini · Antigravity', 'AI Plus', today, [{ ...gem, renew: today }])?.plan,
    'AI Plus',
  )
})

test('12/16–29: island subscription amount and savings equal the dashboard, with or without client', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'billing-status-'))
  const db = openStore(root)
  t.after(() => {
    db.db.close()
    rmSync(root, { recursive: true, force: true })
  })
  db.set('prefs', { ...defaults, zone: 'UTC', currency: 'CNY' })
  db.set(
    'prices',
    [12881.18, 6539.85].map((input, i) => ({
      id: 'price' + i,
      model: 'example' + i,
      source: 'fixture',
      currency: 'CNY',
      from: '2026-12-01',
      input,
      output: 0,
      read: 0,
    })),
  )
  for (const [i, name] of ['Codex', 'Claude Code'].entries()) {
    const usage: Usage = {
      id: 'row' + i,
      ...row(name),
      model: 'example' + i,
      input: 1e6,
      read: 0,
      output: 0,
      total: 1e6,
      device: 'local',
      confidence: '记录',
      source: 'demo',
      timestamp: Date.parse('2026-12-20'),
    }
    db.write(usage)
  }
  const status = statusProvider(db, true)
  for (const bill of [gpt, { ...gpt, client: 'Codex' }]) {
    db.set('expenses', [bill, cla, { ...cla, id: 'nov', day: '2026-11-08', renew: '2026-12-08' }])
    const result = status(Date.parse(today))
    assert.equal(result.planValue?.multiple.toFixed(2), '25.68')
    assert.equal(result.planValue?.saved.toFixed(2), '18664.70')
    assert.equal(result.periods[2].amount?.toFixed(2), '19421.03')
  }
})

test('Period spending and payments, outside bills, credits, detail amounts and missing FX', () => {
  const state = { expenses: [gpt, cla] }
  const ctx = pricing([], [], 'CNY')
  const run = (platform = '全部平台', from = '2026-12-16', paid?: number) =>
    spending({ state, ctx, from, to: today, platform }, { paid })
  for (const x of [gpt, { ...gpt, client: 'Codex' }]) {
    state.expenses = [x, cla]
    const v = run()
    assert.deepEqual([v.total, v.cash, v.inside.length, v.plans.length], [756.33, 622.86, 1, 2])
    assert.deepEqual(v.inside, [x])
    assert.deepEqual(v.outside, [cla])
    assert.equal(run('Codex').total, 622.86)
    assert.deepEqual([run('Claude Code').total, run('Claude Code').cash], [133.47, undefined])
    const month = run('全部平台', '2026-12-01')
    assert.deepEqual([month.total, month.cash, month.outside.length], [756.33, 756.33, 0])
  }
  state.expenses.push(
    { ...cla, id: 'nov', day: '2026-11-08', renew: '2026-12-08' },
    { ...cla, id: 'oct', day: '2026-10-08', renew: undefined },
  )
  assert.equal(run().total, 756.33)
  assert.deepEqual(
    run().outside.map((x) => x.id),
    ['c', 'nov', 'oct'],
  )
  state.expenses.push(
    { ...gpt, id: 'credit', kind: '抵扣', amount: 10 },
    { ...gpt, id: 'deposit', kind: '充值', amount: 200 },
  )
  assert.equal(run('全部平台', '2026-12-16', 5).total, 751.33)
  state.expenses = [gpt, { ...cla, currency: 'USD' }]
  assert.equal(run().missing, true)
})

test('九个平台选项、官方套餐、旧名称和手动链接均不改写原值', () => {
  const expected: Record<string, string[]> = {
    ChatGPT: ['Codex'],
    Claude: ['Claude Code'],
    'Google AI': ['Gemini · Antigravity', 'Gemini CLI'],
    'GLM Coding Plan': ['ZCode'],
    Kimi: ['Kimi Code'],
    阿里云百炼: ['Qwen Code'],
    OpenCode: ['OpenCode'],
    Cursor: [],
    'GitHub Copilot': [],
  }
  assert.deepEqual(
    billPlatforms.map((p) => p.name),
    Object.keys(expected),
  )
  for (const [platform, tools] of Object.entries(expected)) {
    assert.deepEqual(familyOf(platform)?.usage, tools)
    for (const tool of Object.values(expected).flat())
      assert.equal(covers({ ...gpt, platform }, row(tool), today), tools.includes(tool))
  }
  for (const [platform, plan, title] of [
    ['ChatGPT', 'prolite', 'ChatGPT Pro 100'],
    ['Codex', 'pro', 'ChatGPT Pro 200'],
    ['OpenAI', 'promax', 'ChatGPT Pro 500'],
    ['Claude Code', 'Max 5x', 'Claude Max 5x'],
    ['Claude Code', 'pro', 'Claude Pro'],
    ['Gemini', 'AI Pro', 'Google AI Pro'],
    ['Google AI', 'Google AI Pro', 'Google AI Pro'],
    ['智谱', 'Lite', 'GLM Coding Plan Lite'],
    ['Kimi', 'Allegretto', 'Kimi Allegretto'],
    ['Kimi', 'allegretto', 'Kimi allegretto'],
  ]) {
    const x = { ...gpt, platform, plan }
    assert.equal(billName(x), title)
    assert.deepEqual(x, { ...gpt, platform, plan })
  }
  assert.equal(planName('Pro', 'Claude Code'), 'Pro')
  assert.equal(usageName('Gemini · Antigravity'), 'Antigravity')
  assert.equal(quotaName('Gemini · Antigravity'), 'Gemini')
  for (const n of [
    'Google Cloud',
    'AnthropicAPI',
    'openai_API',
    'Azure Codex',
    'Claude via Bedrock',
    'Qwen Console',
    'Vertex Gemini',
    'Google OpenAI',
    'Codex plus Kimi',
    'GitHub Copilot Claude',
    'Cursor Google',
  ])
    assert.equal(familyOf(n), undefined, n)
  assert.equal(familyOf('chatgpt plus')?.name, 'ChatGPT')
  assert.equal(familyOf('Google One')?.name, 'Google AI')
  assert.ok(covers({ ...gpt, platform: 'Kimi', plan: 'Allegretto' }, row('Kimi Code'), today))
  assert.ok(!covers({ ...gpt, platform: 'Cursor' }, row('Cursor'), today))
  assert.ok(covers({ ...gpt, platform: 'Cursor', client: 'Claude Code' }, row('Claude Code'), today))
})

test('¥600 订阅、¥1200 等效、第二笔 ¥150 缺价，实付 ¥750，整体 2×，部分有价标下限', () => {
  const paid = { ...gpt, amount: 600 },
    missing = { ...cla, amount: 150 }
  const expenses = [paid, missing]
  const a = planAccumulator(expenses, today, (x) => x.amount)!
  a.add({ ...row('Codex'), total: 100 }, today, 1200)
  a.add({ ...row('Claude Code'), total: 25 }, today)
  a.add({ ...row('Claude Code'), total: 0 }, today, 0)
  assert.deepEqual(a.value(), { multiple: 2, saved: 600, excluded: 1 })
  const state = { expenses }
  assert.equal(spending({ state, from: today, to: today, ctx: pricing([], [], 'CNY') }, {}).total, 750)
  a.add({ ...row('Codex'), total: 100 }, today)
  assert.deepEqual(a.value(), { multiple: 2, saved: 600, excluded: 1, partial: true })
  a.add({ ...row('Claude Code'), total: 25 }, today, 300)
  assert.deepEqual(a.value(), { multiple: 2, saved: 750, partial: true })
})

test('自由输入的厂商归属只用于订阅，不改 API 消费的原名或筛选归属', () => {
  const api: Expense = { ...gpt, platform: 'OpenAI', kind: 'API 消费', plan: undefined, amount: 10 }
  assert.equal(paidFor(api, 'OpenAI'), true)
  assert.equal(paidFor(api, 'Codex'), false)
  assert.equal(billName(api), 'OpenAI')
  assert.equal(billName({ ...api, platform: 'Claude Code' }), 'Claude Code')
  assert.equal(billName({ platform: 'chatgpt' }), 'ChatGPT')
  assert.equal(billName({ platform: 'Kimi', plan: 'education' }), 'Kimi education')
  assert.equal(billName({ platform: 'Kimi', plan: 'unknown' }), 'Kimi unknown')
})
