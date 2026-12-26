import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { accountManager, migrateAccounts, visibleWindows, due, nextCheck } from '../server/accounts'
import { claudeLimits, decodeAuth } from '../server/claude'
import { statusProvider } from '../server/status'
import { openStore } from '../server/store'
import type { WindowInfo, AccountReading } from '../shared/types'

const instant = Date.parse('2026-12-25T03:24:00Z')
const report = [
  'Current session: 67% used · resets Dec 25 at 6:50am (UTC)',
  'Current week (all models): 94% used · resets Dec 26 at 7pm (UTC)',
  '  99%  private-skill-name',
  'Usage: 0 input, 0 output, 0 cache read, 0 cache write',
].join('\n')

test('官方 /usage 按原日期和时区还原两组额度，忽略用量建议和当前空会话', () => {
  const auth = decodeAuth(
    '{"loggedIn":true,"authMethod":"claude.ai","subscriptionType":"pro","email":"private"}',
    '/',
  )
  const rows = claudeLimits(report, instant, auth.plan)
  assert.deepEqual(
    rows.map((w) => [w.minutes, w.percent, w.reset, w.plan, w.origin]),
    [
      [300, 67, Date.parse('2026-12-25T14:50:00+08:00'), 'pro', '账号'],
      [10080, 94, Date.parse('2026-12-27T03:00:00+08:00'), 'pro', '账号'],
    ],
  )
  assert.doesNotMatch(JSON.stringify([rows, auth]), /private/)
  assert.equal(claudeLimits(report, Date.parse('2026-12-25T06:50:00Z')).length, 1)
})
test('未给出日期、额度异常、未知时区、过期和无效日期均不产生窗口', () => {
  for (const row of [
    'Current session: 34% used · resets 2:50pm (UTC)',
    'Current session: 101% used · resets Dec 25 at 8pm (UTC)',
    'Current week: 13% used · resets Dec 25 at 8pm (PST)',
    'Current week: 50% used · resets Dec 24 at 8pm (UTC)',
    '1% used',
    'Current week: 22% used · resets Dec 25 at 7:77am (UTC)',
    'Current session: 26% used · resets Dec 25 at 11am (UTC) extra',
  ])
    assert.deepEqual(claudeLimits(row, instant), [])
  assert.deepEqual(
    claudeLimits('Current week: 2% used · resets Feb 30 at 8pm (UTC)', Date.UTC(2026, 1, 28)),
    [],
  )
})
test('跨年、正午、午夜、分模型、重复和合法零值', () => {
  const a = claudeLimits(
    [
      'Current session: 0% used · resets Jan 1 at 12am (UTC)',
      'Current week (Sonnet only): 32% left · resets Jan 2 at 12pm (UTC)',
      'Current week (all models): 98% used · resets Jan 2 at 12pm (UTC)',
      'Current week (all models): 100% used · resets Jan 2 at 12pm (UTC)',
    ].join('\r\n'),
    Date.UTC(2026, 11, 31, 23),
  )
  assert.deepEqual(
    a.map((r) => [r.name, r.percent, r.reset]),
    [
      ['Claude Code', 0, Date.UTC(2027, 0, 1)],
      ['Sonnet', 68, Date.UTC(2027, 0, 2, 12)],
      ['Claude Code', 100, Date.UTC(2027, 0, 2, 12)],
    ],
  )
})
const reading = (windows: WindowInfo[]): AccountReading => ({
  linked: true,
  verified: true,
  windows,
  checked: instant,
  message: '',
})
test('自动刷新遵守手动模式和间隔，跨过官方重置时立即重新核实', () => {
  const r = reading(claudeLimits(report, instant))
  assert(!due(r, 5, instant + 299999))
  assert(due(r, 5, instant + 300000))
  const reset = r.windows[0].reset
  const before = { ...r, checked: reset - 1000 }
  assert.equal(nextCheck(undefined, 5, instant), Infinity)
  assert.equal(nextCheck(before, 0, instant), Infinity)
  assert.equal(nextCheck({ ...r, linked: false }, 5, instant), Infinity)
  assert.equal(nextCheck(r, 5, instant), instant + 300000)
  assert.equal(nextCheck(r, 5, instant - 50), instant - 50)
  assert.equal(nextCheck(before, 30, reset - 1000), reset)
  assert.equal(nextCheck({ ...before, verified: false }, 30, reset - 1000), before.checked + 1800000)
  assert(!due(before, 0, reset + 300000))
  assert(due(before, 30, reset))
  assert(!due({ ...before, verified: false }, 30, reset))
  assert(!due({ ...before, linked: false }, 5, reset + 300000))
})
function setup(t: any) {
  const dir = mkdtempSync(join(tmpdir(), 'argus-ai-usage-official-')),
    s = openStore(dir)
  t.after(() => {
    s.db.close()
    rmSync(dir, { recursive: true, force: true })
  })
  return s
}
test('升级保留历史和连接意愿，旧 Orca 快照不会显示成官方查询', (t) => {
  const store = setup(t),
    old = claudeLimits(report, instant).map((w) => ({ ...w, origin: 'Orca' as const }))
  store.set('src:orcaClaude', { enabled: true })
  store.set('windows', old)
  store.set('accounts', { claude: reading(old) })
  migrateAccounts(store)
  const a = accountManager(store).links()
  assert.equal(a.claude?.linked, true)
  assert.equal(a.claude?.verified, false)
  assert.equal(a.claude?.windows.length, 2)
  assert.deepEqual(visibleWindows(old, a), [])
  assert.deepEqual(visibleWindows(old, {}), [])
  assert.equal(store.sources().find((s) => s.key === 'orcaClaude')?.enabled, false)
  assert.equal(store.data(0).windows.length, 2)
  store.set('src:orcaClaude', { enabled: true })
  migrateAccounts(store)
  assert.equal(store.sources().find((s) => s.key === 'orcaClaude')?.enabled, true)
})
test('手动及自动并发合并，断开后不会被在途查询重新连接', async (t) => {
  const store = setup(t)
  let calls = 0,
    finish!: (rows: WindowInfo[]) => void
  const m = accountManager(
    store,
    () =>
      new Promise((resolve) => {
        calls++
        finish = resolve
      }),
  )
  const a = m.check('claude'),
    b = m.check('claude')
  assert.equal(a, b)
  assert.equal(calls, 1)
  m.disconnect('claude')
  finish(claudeLimits(report, instant))
  await a
  assert.equal(m.links().claude, undefined)
  assert.deepEqual(await m.refresh(), [])
})
test('故障只保留历史，菜单栏不沿用旧百分比，失败信息不暴露命令输出', async (t) => {
  const store = setup(t)
  const windows = claudeLimits(report, instant).map((w) => ({ ...w, reset: Date.now() + 600000 }))
  let ok = true
  const m = accountManager(store, async () => {
    if (ok) return windows
    throw Error('private')
  })
  await m.check('claude')
  const summary = statusProvider(store)
  assert.equal(summary().windows.length, 2)
  assert.deepEqual(await m.refresh(true), [])
  ok = false
  const failed = await m.check('claude')
  assert.equal(failed.verified, false)
  assert.equal(failed.windows.length, 2)
  assert.deepEqual(summary().windows, [])
  assert.doesNotMatch(JSON.stringify(m.links()), /private/)
  ok = true
  await m.check('claude')
  assert.equal(summary().windows.length, 2)
})
