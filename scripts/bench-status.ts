// Reproducible component benchmark. Never open the user's database, desktop app or HTTP service.
// Run with node --expose-gc --import tsx scripts/bench-status.ts
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { strict as assert } from 'node:assert'
import { openStore, defaults } from '../server/store'
import { statusProvider } from '../server/status'
import { builtPrices, builtFX } from '../shared/pricing'
import { performance } from 'node:perf_hooks'
const dir = mkdtempSync(join(tmpdir(), 'argus-summary-bench-'))
const store = openStore(dir)
const now = Date.parse('2026-12-24T12:30:00Z')
const records = 12000
const polls = 500
const snapshot = statusProvider(store)
function run() {
  const baseline = process.cpuUsage()
  const since = performance.now()
  for (let i = 0; i < polls; i++) {
    const status = snapshot(now + i)
    assert.equal(status.periods[2].rows, records)
    assert.equal(status.periods[2].tokens, records * 3000)
    assert.ok(JSON.stringify(status).length > 100)
  }
  const elapsed = performance.now() - since
  const { user, system } = process.cpuUsage(baseline)
  return {
    elapsedMs: elapsed,
    cpuUsPerPoll: (user + system) / polls,
    heapMiB: process.memoryUsage().heapUsed / 1048576,
    rssMiB: process.memoryUsage().rss / 1048576,
  }
}
try {
  store.tx(() => {
    store.set('prefs', { ...defaults, zone: 'UTC' })
    store.set('prices', builtPrices)
    store.set('fx', builtFX)
    for (let i = 0; i < records; i++) {
      const [platform, model, source] =
        i % 2 ? ['Codex', 'gpt-6.2-sol', 'codex'] : ['Claude Code', 'claude-sonnet-5-6', 'claude']
      store.write({
        id: 'sample-' + i,
        source,
        platform,
        client: platform,
        model,
        device: 'fixture',
        timestamp: now - i * 110000,
        total: 3000,
        input: 2750,
        read: 1000,
        output: 250,
        confidence: '记录',
      })
    }
  })
  const initial = snapshot(now)
  assert.equal(initial.periods[2].rows, records)
  for (let i = 0; i < 10; i++) snapshot(now + i)
  global.gc?.()
  const runs = Array.from({ length: 5 }, () => run())
  global.gc?.()
  const median = [...runs].sort((a, b) => a.cpuUsPerPoll - b.cpuUsPerPoll)[Math.floor(runs.length / 2)]
  console.log(
    JSON.stringify({
      runtime: process.version,
      arch: process.arch,
      records,
      polls,
      runs,
      median,
      retainedHeapMiB: process.memoryUsage().heapUsed / 1048576,
    }),
  )
} finally {
  store.db.close()
  rmSync(dir, { recursive: true, force: true })
}
