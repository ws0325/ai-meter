// Launch two real desktop services in isolated profiles. No credentials or existing cloud folders.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createInterface } from 'node:readline'
import { symlinkSync, mkdirSync, mkdtempSync, writeFileSync, rmSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
const root = mkdtempSync(join(tmpdir(), 'meter-pair-')),
  folder = join(root, 'OneDrive')
mkdirSync(folder)
const children = []
const timestamp = new Date().toISOString()
const log = (id, n) =>
  JSON.stringify({
    type: 'assistant',
    timestamp,
    requestId: id,
    message: { id: 'msg-' + id, model: 'claude-opus-5-6', usage: { input_tokens: n, output_tokens: 2 } },
  })
async function device(id, amount) {
  const home = join(root, id),
    path = join(home, '.claude', 'projects', 'fixture')
  mkdirSync(path, { recursive: true })
  if (process.platform !== 'win32') symlinkSync(folder, join(home, 'OneDrive'))
  writeFileSync(join(path, 'history.jsonl'), [log('same', 100), log(id, amount)].join('\n'))
  const p = spawn(process.execPath, [process.argv[2] || 'dist/server.mjs'], {
    env: {
      ...process.env,
      USERPROFILE: home,
      HOME: home,
      APPDATA: home,
      LOCALAPPDATA: home,
      OneDrive: folder,
      OneDriveConsumer: folder,
      ARGUS_OFFLINE_PRICES: '1', AI_METER_HOME: join(home, 'db'),
      AIMETER_PARENT: String(process.pid),
      AIMETER_DESKTOP: '1',
    },
    stdio: ['pipe', 'pipe', 'inherit'],
  })
  children.push(p)
  const lines = createInterface({ input: p.stdout })
  const address = new URL((await once(lines, 'line'))[0])
  const post = async (op, body = {}) => {
    const r = await fetch(address.origin + '/api/' + op, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + address.hash.slice(1) },
      body: JSON.stringify(body),
    })
    if (!r.ok) throw Error(op + ' ' + (await r.json()).error)
    return r.json()
  }
  for (let i = 0; i < 200; i++) {
    const state = await post('state')
    if (!state.busy) {
      assert.equal(state.events.length, 2)
      assert.equal(state.firstScan.count, 1)
      assert.equal(state.deviceSync.enabled, false)
      return post
    }
    await new Promise((r) => setTimeout(r, 50))
  }
  throw Error('First scan timed out')
}
try {
  const pair = await Promise.all([device('a', 10), device('b', 20)])
  assert.deepEqual(readdirSync(folder), [])
  await Promise.all(pair.map((post) => post('device-configure', { enabled: true, service: 'onedrive' })))
  async function check(total) {
    const results = []
    for (const post of pair) {
      await post('device-refresh')
      const s = await post('state'),
        bar = await post('status')
      assert.equal(s.events.length, 3)
      assert.equal(s.rawRecords, 4)
      assert.equal(
        s.events.reduce((v, r) => v + r.total, 0),
        total,
      )
      assert.equal(bar.deviceCount, 2)
      assert.equal(bar.periods[0].tokens, total)
      assert.equal((await post('state', { version: s.version, epoch: s.epoch })).events.length, 0)
      assert.equal((await post('backup')).events.length, 2)
      results.push(bar.periods[0].amount)
    }
    assert.ok(Math.abs(results[0] - results[1]) < 1e-8)
    console.log('Two independent profiles agree:', total, 'tokens, 4 records, 3 unique.')
    return results[0]
  }
  const initial = await check(136)
  const update = await pair[1]('import', { content: log('same', 30), format: 'claude-jsonl', commit: true })
  assert.equal(update.updated, 1)
  await pair[1]('device-refresh')
  assert.ok((await check(66)) < initial)
  // No refresh or manual scan below. Exercise the real worker, publisher,
  // filesystem watcher and both dashboard/status caches in opposite directions.
  for (const [writer, expected] of [
    [0, 78],
    [1, 100],
  ]) {
    const start = performance.now()
    await pair[writer]('import', {
      content: log('live-' + writer, (writer + 1) * 10),
      format: 'claude-jsonl',
      commit: true,
    })
    while (true) {
      const bars = await Promise.all(pair.map((post) => post('status')))
      if (bars.every((b) => b.periods[0].tokens === expected)) break
      if (performance.now() - start > 24000) {
        const details = await Promise.all(
          pair.map(async (post, i) => {
            const { deviceSync } = await post('state')
            return {
              tokens: bars[i].periods[0].tokens,
              checked: deviceSync?.checked,
              savedAt: deviceSync?.savedAt,
              hasError: Boolean(deviceSync?.error),
            }
          }),
        )
        throw Error(`Automatic peer update timed out: ${JSON.stringify({ writer, expected, details })}`)
      }
      await new Promise((r) => setTimeout(r, 150))
    }
    for (const post of pair) {
      const s = await post('state')
      assert.equal(
        s.events.reduce((n, r) => n + r.total, 0),
        expected,
      )
    }
    console.log(
      'Automatic delivery',
      writer,
      '→',
      1 - writer,
      expected,
      'tokens in',
      Math.round(performance.now() - start),
      'ms',
    )
  }
  await pair[0]('device-configure', { enabled: false })
  assert.equal((await pair[0]('status')).periods[0].tokens, 126)
  assert.equal((await pair[0]('state')).events.length, 3)
  console.log('Disconnect restores local-only totals.')
} finally {
  await Promise.all(
    children.map(async (p) => {
      if (p.exitCode === null) {
        const done = once(p, 'exit')
        p.stdin.end()
        await done
      }
    }),
  )
  rmSync(root, { recursive: true, force: true })
}
