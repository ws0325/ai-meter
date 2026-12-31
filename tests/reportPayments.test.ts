import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Expense } from '../shared/types'
import type { View } from '../src/core'

test('按平台报告包括只有付款的平台，按关联工具分配订阅，Gemini 两个来源只计一次', async (t) => {
  Object.assign(globalThis, { location: { hash: '' }, sessionStorage: { getItem: () => null } })
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'location')
    Reflect.deleteProperty(globalThis, 'sessionStorage')
  })
  const { reportRows } = await import('../src/report')
  const day = '2026-12-01'
  const bill = (platform: string, amount: number, client?: string): Expense => ({
    id: platform,
    day,
    platform,
    client,
    amount,
    currency: 'USD',
    kind: '订阅',
  })
  const row = (platform: string) => ({ platform, client: platform, day, total: 110 })
  const view = {
    rows: [row('Codex')],
    expenses: [bill('ChatGPT', 20, 'Codex'), bill('Claude Code', 30)],
    ctx: { convert: (n: number, c: string) => (c === 'USD' ? n : undefined) },
    state: { prefs: { currency: 'USD' } },
  } as unknown as View
  const byPlatform = () => Object.fromEntries(reportRows(view, '平台').map((r) => [r.group, r.actual]))
  assert.equal(reportRows(view, '每日')[0].actual, 50)
  assert.deepEqual(byPlatform(), { Codex: 20, 'Claude Code': 30 })
  const gemini = bill('Google AI', 40, 'Gemini CLI')
  const sources = ['Gemini CLI', 'Gemini · Antigravity']
  const both = { ...view, rows: sources.map(row), expenses: [gemini] } as unknown as View
  assert.equal(reportRows(both, '平台').find((r) => r.group === 'Gemini CLI')?.actual, 40)
  assert.equal(
    reportRows(both, '平台').reduce((total, r) => total + (r.actual ?? 0), 0),
    40,
  )
  const filtered = { ...both, rows: both.rows.slice(1), platform: sources[1] }
  assert.deepEqual(
    reportRows(filtered, '平台').map((r) => [r.group, r.actual]),
    [[sources[1], 40]],
  )
  view.expenses = [
    bill('ChatGPT', 20, 'OpenCode'),
    bill('Kimi', 0),
    { ...bill('Claude', 45), currency: 'CNY' },
  ]
  assert.deepEqual(byPlatform(), { Codex: undefined, OpenCode: 20, 'Kimi Code': 0, 'Claude Code': undefined })
})
