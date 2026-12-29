import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { openStore, defaults } from '../server/store'
import { statusProvider } from '../server/status'
import { activePlans, covers, cycleEnd, planAccumulator, suggestedPlan } from '../shared/planValue'
import { type Expense, type Usage } from '../shared/types'
import { spending } from '../shared/spending'
import { rhythm, heatLayout, shareData, heatOpacities, type RhythmRow } from '../src/macRhythm'

const today = '2026-12-10'
const plan: Expense = {
  id: 'b',
  kind: '订阅',
  day: '2026-11-29',
  renew: '2026-12-29',
  plan: 'Plus',
  platform: 'Codex',
  currency: 'USD',
  amount: 20,
}
const metered: Expense = { ...plan, id: 'm', kind: 'API 消费', amount: 960 }
const row = (day = today, extra: Partial<RhythmRow> = {}): RhythmRow => ({
  day,
  timestamp: Date.parse(day),
  device: 'private-device',
  client: 'Codex',
  platform: 'Codex',
  session: 'private-session',
  total: 10,
  requests: 1,
  model: '/private-path/gpt-5.4',
  equiv: 20,
  ...extra,
})

test('Only subscription payments and in-cycle matching API estimates count, once per usage', () => {
  assert.equal(
    planAccumulator([metered], today, (x) => x.amount),
    undefined,
  )
  assert.equal(cycleEnd({ ...plan, renew: undefined }), '2026-12-01')
  assert.equal(cycleEnd({ ...plan, day: today, renew: undefined }), '2027-01-01')
  assert.equal(covers(plan, row(), '2026-12-29'), false)
  assert.equal(covers(plan, row(), '2026-11-29'), true)
  assert.equal(covers({ ...plan, account: 'secret' }, row(), today), false)
  assert.equal(covers({ ...plan, client: 'Other' }, row(), today), false)
  const b = planAccumulator(
    [metered, plan, { ...plan, id: 'old', day: '2026-11-28', renew: '2026-12-01' }],
    today,
    (x) => x.amount,
  )!
  assert.equal(b.from, plan.day)
  b.add(row(), '2026-11-28', 999)
  b.add(row(), '2026-12-11', 999)
  b.add({ ...row(), platform: 'Other' }, today, 999)
  b.add(row(), today, undefined)
  assert.equal(b.value(), undefined)
  b.add(row(), plan.day, 5)
  assert.deepEqual(b.value(), { multiple: 0.25, saved: 0, partial: true })
  b.add(row(), today, 35)
  assert.deepEqual(b.value(), { multiple: 2, saved: 20, partial: true })
  const overlapping = planAccumulator([plan, { ...plan, plan: 'Pro', id: '2' }], today, (x) => x.amount)!
  overlapping.add(row(), today, 60)
  assert.deepEqual(overlapping.value(), { multiple: 1.5, saved: 20 })
  assert.equal(
    planAccumulator([plan], today, () => undefined),
    undefined,
  )
  assert.equal(
    planAccumulator([plan], plan.renew!, (x) => x.amount),
    undefined,
  )
})

test('Incremental island value invalidates on bill changes, price changes and rollover, no private fields', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'argus-plan-'))
  const db = openStore(dir)
  t.after(() => {
    db.db.close()
    rmSync(dir, { recursive: true, force: true })
  })
  db.set('prefs', { ...defaults, zone: 'UTC', currency: 'USD' })
  const quote = (input: number) =>
    db.set('prices', [
      {
        id: 'p',
        model: 'demo',
        input,
        output: 10,
        read: 0,
        source: 'test',
        from: '2026-10-01',
        currency: 'USD',
      },
    ])
  quote(15)
  const usage: Usage = {
    id: '1',
    device: 'private',
    account: 'private',
    session: 'private',
    model: 'demo',
    timestamp: Date.parse('2026-11-29'),
    client: 'Codex',
    platform: 'Codex',
    source: 'codex',
    total: 1e6,
    input: 1e6,
    output: 0,
    read: 0,
    confidence: '记录',
  }
  db.write(usage)
  const status = statusProvider(db)
  const read = () => status(Date.parse(today)).planValue
  db.set('expenses', [metered])
  assert.equal(read(), undefined)
  db.set('expenses', [metered, { ...plan, account: 'private' }])
  assert.deepEqual(read(), { multiple: 0.75, saved: 0 })
  assert.equal(status(Date.parse(today)).periods[2].rows, 0)
  db.write({ ...usage, id: '2', timestamp: Date.parse(today) })
  db.write({ ...usage, id: '3', timestamp: Date.parse(today), account: 'other' })
  assert.deepEqual(read(), { multiple: 1.5, saved: 10 })
  assert.deepEqual(read(), { multiple: 1.5, saved: 10 })
  quote(20)
  assert.deepEqual(read(), { multiple: 2, saved: 20 })
  assert.equal(status(Date.parse(plan.renew!)).planValue, undefined)
  db.set('expenses', [])
  assert.equal(read(), undefined)
})

test('Paid account suggestions never supply a list price or assume a billing currency', () => {
  for (const [platform, name] of [
    ['Claude Code', 'pro'],
    ['Codex', 'plus'],
  ]) {
    const x = suggestedPlan(platform, name, today, [metered])!
    assert.equal(x.amount, undefined)
    assert.equal(x.day, '2026-12-01')
    assert.equal(x.kind, '订阅')
    assert.equal('currency' in x, false)
    assert.equal(x.client, platform)
  }
  assert.equal(suggestedPlan('Codex', 'plus', today, [plan]), undefined)
  assert.equal(
    suggestedPlan('Codex', 'pro', today, [{ ...plan, day: today, platform: 'ChatGPT' }]),
    undefined,
  )
  for (const raw of ['prolite', 'pro_lite', 'Pro Lite', 'Pro', 'Max 5x', 'Max 20x', 'Team']) {
    const x = suggestedPlan('Codex', raw, today, [])
    assert.ok(x?.plan)
    assert.equal(x.amount, undefined)
  }
  for (const raw of ['free', 'trial', 'unknown', undefined, ''])
    assert.equal(suggestedPlan('Codex', raw, today, []), undefined)
})

test('53 calendar weeks with no future cells, rolling streaks, four quantiles and distinct sessions', () => {
  const first = '2025-12-08'
  const rows = [
    row(first),
    row('2025-12-07'),
    row('2026-12-11'),
    row('2026-12-08', { total: 20 }),
    row('2026-12-09', { total: 30 }),
    row(),
    row(),
    row(today, { session: 'another' }),
    row(today, { device: 'another', platform: 'Claude Code', client: 'Claude Code', total: 90 }),
    row(today, { device: 'later', timestamp: Date.parse(today) + 60000 }),
    row(today, { recordedDay: today, device: 'aggregate' }),
  ]
  const result = rhythm(rows, today)
  assert.equal(result.days.length, 52 * 7 + 4)
  assert.equal(result.days[0].day, first)
  assert.equal(result.days.at(-1)?.day, today)
  assert.equal(result.peak.tokens, 140)
  assert.equal(result.peak.main, 'Claude Code')
  assert.equal(result.peak.amount, 120)
  assert.deepEqual([result.current, result.best, result.parallel], [3, 3, 3])
  assert.deepEqual(
    result.days.filter((x) => x.tokens).map((x) => x.level),
    [1, 2, 3, 4],
  )
  assert.equal(result.days[1].level, 0)
  assert.deepEqual(heatOpacities, [0.05, 0.22, 0.44, 0.68, 0.94])
  assert.equal(rhythm(rows, '2026-12-13').current, 0)
  assert.equal(rhythm([], today).parallel, 0)
})

test('Activity starts on Monday across a leap year and ends on the local day of this week', () => {
  for (let weekday = 0; weekday < 7; weekday++) {
    const local = new Date(Date.UTC(2025, 0, 6 + weekday)).toISOString().slice(0, 10)
    const { days } = rhythm([row('2024-02-29')], local)
    assert.equal(days.at(-1)?.day, local)
    assert.equal(days.length, 52 * 7 + weekday + 1)
    assert.equal(new Date(days[0].day).getUTCDay(), 1)
    assert.equal(days.find((d) => d.day === '2024-02-29')?.tokens, 10)
  }
})

test('Activity uses 53 whole columns at most and never squeezes or crops a cell to fit', () => {
  for (const [width, weeks, cell] of [
    [450, 30, 11],
    [766, 52, 11],
    [767, 53, 11],
    [819, 53, 11],
    [820, 53, 12],
    [872, 53, 12],
    [873, 53, 13],
    [1200, 53, 13],
  ]) {
    assert.deepEqual(heatLayout(width), { weeks, cell })
    assert.ok(28 + weeks * cell + (weeks - 1) * 3 <= width)
  }
})

test('Share projection by date range never forwards labels, money is opt-in', () => {
  const secret = {
    ...row(),
    account: 'private-account',
    projectName: 'private-project',
    platform: 'private-label',
  }
  const rows = [secret, row('2026-12-01'), row('2026-11-11'), row('2026-11-10'), row('2026-12-11')]
  for (const [range, count] of [
    ['week', 1],
    ['month', 2],
    ['30d', 3],
  ] as const) {
    const report = shareData(rows, today, range)
    assert.equal(report.tokens, count * 10)
    assert.equal(report.requests, count)
    assert.equal(report.streak, 1)
    assert.equal('money' in report, false)
    assert.doesNotMatch(JSON.stringify(report), /private|amount|multiple|equiv|saved|[¥$×]/)
    assert.deepEqual(report.models, [{ name: 'GPT-5', share: 1 }])
    const priced = shareData(rows, today, range, { plan: { multiple: 3, saved: 40 } })
    assert.deepEqual(priced.money, { multiple: 3, amount: count * 20 })
    assert.doesNotMatch(JSON.stringify(priced), /private/)
  }
  const unknown = shareData([row(today, { model: 'private-model' })], today, 'week')
  assert.equal(unknown.models[0].name, 'other')
})

test('parallel subscriptions are separate, including when renewed together or slightly early', () => {
  const plans = ['a', 'b', 'c'].map((id) => ({ ...plan, id }))
  const total = spending(
    { state: { expenses: plans }, from: '2026-12-01', to: today, ctx: { convert: (x) => x } },
    {},
  )
  assert.equal(total.total, 60)
  const v = planAccumulator(plans, today, (x) => x.amount)!
  v.add(row(), today, 120)
  assert.deepEqual(v.value(), { multiple: 2, saved: 60 })
  for (const [start, count] of [
    ['29', 1],
    ['27', 1],
    ['22', 1],
    ['21', 2],
  ] as const) {
    const next = { ...plan, id: 'next', day: '2026-12-' + start, renew: '2027-01-29' }
    assert.equal(activePlans([next, plan], plan.day, next.day).length, count)
    assert.equal(
      activePlans([...plans.map((p) => ({ ...next, id: 'new-' + p.id })), ...plans], plan.day, next.day)
        .length,
      3 * count,
    )
  }
})
