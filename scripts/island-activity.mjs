// Exercise the packaged server's push path, including fresh scans and task completion.
// Uses a disposable home, never the developer's usage or account files.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createInterface } from 'node:readline'
import { mkdtempSync, mkdirSync, writeFileSync, appendFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'
const home = mkdtempSync(join(tmpdir(), 'meter-live-'))
const code = join(home, '.codex', 'sessions'),
  claude = join(home, '.claude', 'projects')
for (const dir of [code, claude]) mkdirSync(dir, { recursive: true })
const log = (id, n) =>
  JSON.stringify({
    type: 'assistant',
    timestamp: new Date().toISOString(),
    requestId: id,
    message: { id, model: 'claude-opus-5-6', usage: { input_tokens: n, output_tokens: 2 } },
  }) + '\n'
const task = (type) =>
  JSON.stringify({ timestamp: new Date().toISOString(), type: 'event_msg', payload: { type } }) + '\n'
const session = join(code, 'live.jsonl')
writeFileSync(join(claude, 'usage.jsonl'), log('old', 7))
const p = spawn(process.execPath, [process.argv[2] || 'dist/server.mjs'], {
  env: {
    HOME: home,
    PATH: '/usr/bin:/bin',
    AI_METER_HOME: join(home, 'db'),
    AIMETER_PARENT: String(process.pid),
    AIMETER_DESKTOP: '1',
    AIMETER_ISLAND: '1',
  },
  stdio: ['pipe', 'pipe', 'inherit'],
})
const timer = setTimeout(() => p.kill(), 45000)
try {
  const lines = createInterface({ input: p.stdout })
  const url = new URL((await once(lines, 'line'))[0])
  const post = async (op, b = {}) => {
    const r = await fetch(url.origin + '/api/' + op, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + url.hash.slice(1) },
      body: JSON.stringify(b),
    })
    assert.equal(r.status, 200)
    return r.json()
  }
  async function waitFor(tools, timeout = 9000) {
    const start = Date.now()
    while (Date.now() - start < timeout) {
      const s = await post('status')
      if (
        !s.busy &&
        s.periods[0].rows &&
        JSON.stringify(s.activeTools?.map((a) => a.platform).sort()) === JSON.stringify(tools)
      ) {
        assert.ok((s.activeTools || []).every((a) => Object.keys(a).length === 2 && a.until > Date.now()))
        console.log('Activity', tools ?? 'disabled', 'in', Date.now() - start, 'ms')
        return s
      }
      await delay(100)
    }
    throw Error('Did not receive expected activity: ' + String(tools))
  }
  await waitFor([])
  writeFileSync(session, task('task_started'))
  await waitFor(['Codex'])
  appendFileSync(join(claude, 'usage.jsonl'), log('new', 10))
  assert.equal((await waitFor(['Claude Code', 'Codex'])).periods[0].tokens, 21)
  appendFileSync(session, task('task_complete'))
  await waitFor(['Claude Code'])
  await post('island', { enabled: false })
  await waitFor(undefined)
  await post('island', { enabled: true })
  await waitFor([])
  await post('sync')
  await waitFor([])
  console.log('Live activity and unchanged historical data verified')
} finally {
  clearTimeout(timer)
  p.stdin.end()
  if (p.exitCode === null) await once(p, 'exit')
  rmSync(home, { recursive: true, force: true })
}
