// node scripts/mac-interactive.mjs <path to the installed Mac executable>
// A disposable ledger for testing the real window without opening the user's profile.
// Only run a build that understands the interactive smoke option.
import { spawnSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, writeFileSync, rmSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { tsImport } from 'tsx/esm/api'
assert.equal(process.platform, 'darwin')
const welcome = process.argv[3] === '--show-welcome'
const island = process.argv[3] === '--island-sequence'
assert.equal(process.argv.length, welcome || island ? 4 : 3)
const binary = resolve(process.argv[2])
assert.ok(binary.endsWith('/QuotaWink.app/Contents/MacOS/QuotaWink'))
process.umask(0o077)
const home = mkdtempSync('/private/tmp/argus-ai-usage-interactive-')
try {
  process.env.HOME = process.env.AI_METER_HOME = home
  const { macState, now } = await import('./fixture.mjs')
  const { openStore } = await tsImport('../server/store.ts', import.meta.url)
  const state = macState('zh-Hans')
  // Enough tools for the real scrolling table, with two outside the rolling
  // week when today's date is late enough in the month.
  for (const [source, platform, model, ago, total] of [
    ['qwen', 'Qwen Code', 'deepseek-v4-flash', 0, 125000000],
    ['kimi', 'Kimi Code', 'kimi-k2', 1, 2300000],
    ['gemini', 'Gemini CLI', 'gemini-3-pro', 2, 1800000],
    ['opencode', 'OpenCode', 'gpt-5.4', 9, 200000000],
    ['zcode', 'ZCode', 'glm-5', 10, 120000000],
  ]) {
    state.events.push({
      ...state.events[0],
      id: 'island-' + source,
      session: 'session-' + source,
      platform,
      client: platform,
      source,
      model,
      input: total - 1200,
      output: 1200,
      total,
      timestamp: now - ago * 86400000 - 600000,
    })
  }
  const store = openStore(home)
  const delta = Date.now() - now
  const day = (value) => new Date(Date.parse(value + 'T12:00:00Z') + delta).toISOString().slice(0, 10)
  store.tx(() => {
    store.set('setup-v1', true)
    store.set('welcome', false)
    store.set('language', 'zh-Hans')
    store.set('prefs', state.prefs)
    store.set('accountSchema', 2)
    store.set('quotaMinutes', 0)
    store.set('names', state.names)
    store.set(
      'expenses',
      state.expenses.map((item) => ({ ...item, day: day(item.day) })),
    )
    store.set(
      'fx',
      state.fx.map((item) => ({ ...item, day: day(item.day) })),
    )
    for (const row of state.events) {
      store.write({ ...row, device: store.device, timestamp: row.timestamp + delta })
    }
  })
  assert.equal(store.version(), state.events.length)
  assert.equal(store.get('accounts', null), null)
  assert.equal(store.get('deviceSync', null), null)
  assert.equal(store.get('quotaMinutes', -1), 0)
  assert.equal(store.db.prepare("SELECT count(*) AS n FROM kv WHERE k LIKE 'src:%'").get().n, 0)
  store.db.close()
  assert.deepEqual(readdirSync(home), ['usage.sqlite'])
  writeFileSync(join(home, '.argus-ui-fixture'), basename(home), { flag: 'wx', mode: 0o600 })
  const { status, error } = spawnSync(
    binary,
    ['--smoke-test', '--interactive', ...(welcome || island ? [process.argv[3]] : [])],
    { stdio: 'inherit', timeout: island ? 45000 : undefined },
  )
  if (error) throw error
  assert.equal(status, 0, 'Interactive test did not close normally')
} finally {
  rmSync(home, { recursive: true, force: true })
}
