// Exercise the packaged server's push path, including fresh scans and task completion.
// Uses a disposable home, never the developer's usage or account files.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createInterface } from 'node:readline'
import {
  readdirSync,
  readFileSync,
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  appendFileSync,
  rmSync,
} from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'
const home = mkdtempSync(join(tmpdir(), 'meter-live-'))
const marker = 'DO-NOT-STORE-THIS-FIXTURE-PROMPT'
const agy = join(home, '.gemini', 'antigravity', 'conversations')
const code = join(home, '.codex', 'sessions'),
  claude = join(home, '.claude', 'projects')
for (const dir of [code, claude, agy]) mkdirSync(dir, { recursive: true })
const log = (id, n) =>
  JSON.stringify({
    type: 'assistant',
    timestamp: new Date().toISOString(),
    requestId: id,
    message: { id, content: marker, model: 'claude-opus-5-6', usage: { input_tokens: n, output_tokens: 2 } },
  }) + '\n'
const task = (type) =>
  JSON.stringify({
    timestamp: new Date().toISOString(),
    type: 'event_msg',
    payload: { type, last_agent_message: marker },
  }) + '\n'
const session = join(code, 'live.jsonl')
writeFileSync(join(claude, 'usage.jsonl'), log('old', 7))
const p = spawn(process.execPath, [process.argv[2] || 'dist/server.mjs'], {
  env: {
    HOME: home,
    PATH: '/usr/bin:/bin',
    ARGUS_OFFLINE_PRICES: '1', AI_METER_HOME: join(home, 'db'),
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
  let pushed = false
  const edits = []
  lines.on('line', (line) => {
    if (line === 'island-changed') pushed = true
    if (line.startsWith('island-preferences ')) edits.push(JSON.parse(line.slice('island-preferences '.length)))
  })
  const post = async (op, b = {}) => {
    const r = await fetch(url.origin + '/api/' + op, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + url.hash.slice(1) },
      body: JSON.stringify(b),
    })
    assert.equal(r.status, 200)
    const text = await r.text()
    assert.ok(!text.includes(marker))
    return JSON.parse(text)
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
  const initial = await waitFor([])
  assert.deepEqual(initial.liveSessions, [])
  assert.ok(initial.accounts.some((a) => a.platform === 'Gemini · Antigravity'))
  const display = { islandStyle: 'status', islandNoNotchPosition: 'center', islandDisplayTarget: 'auto' }
  assert.deepEqual(initial.islandPreferences, {
    ...display,
    islandMode: 'smart',
    islandSlotCount: 2,
    islandPinnedProviders: ['claude', 'codex'],
  })
  // An older client sends only these three fields. Check the full saved profile after reload.
  const selection = { islandMode: 'pinned', islandSlotCount: 1, islandPinnedProviders: ['gemini'] }
  await post('island-preferences', selection)
  const pinned = { ...display, ...selection }
  assert.deepEqual((await post('state')).islandPreferences, pinned)
  assert.deepEqual((await post('status')).islandPreferences, pinned)
  for (let i = 0; !edits.length && i < 25; i++) await delay(20)
  assert.deepEqual(edits, [pinned], 'The Mac should receive the saved style without a full state refresh')
  writeFileSync(session, task('task_started'))
  assert.equal((await waitFor(['Codex'])).liveSessions[0]?.state, 'thinking')
  // Manual refresh and file notifications race on both desktop services.
  // Confirm the same private session is visible, frozen and then resumed.
  appendFileSync(session, task('exec_approval_request'))
  await post('sync')
  const [pending] = (await post('status')).liveSessions
  assert.equal(pending.state, 'awaiting')
  assert.equal(pending.leaseUntil - pending.activeUntil, 360_000)
  assert.deepEqual((await post('state')).liveSessions[0], pending)
  appendFileSync(session, task('exec_approval_response'))
  await post('sync')
  const [resuming] = (await post('status')).liveSessions
  assert.equal(resuming.state, 'thinking')
  assert.equal(resuming.sessionKey, pending.sessionKey)
  assert.equal(resuming.elapsedSeconds, pending.elapsedSeconds)
  const turn =
    JSON.stringify({
      type: 'user',
      timestamp: new Date().toISOString(),
      message: { role: 'user', content: marker },
    }) + '\n'
  await delay(260)
  appendFileSync(join(claude, 'usage.jsonl'), turn + log('new', 10))
  assert.equal((await waitFor(['Claude Code', 'Codex'])).periods[0].tokens, 21)
  appendFileSync(session, task('task_complete'))
  const done = await waitFor(['Claude Code'])
  assert.equal(done.liveSessions.find((s) => s.provider === 'Codex')?.state, 'completed')
  // The ledger also holds an earlier turn of this session. The live card counts
  // this turn only, so its tokens match the elapsed time shown beside them.
  assert.equal(done.liveSessions.find((s) => s.provider === 'Claude Code')?.sessionTokens, 12)
  assert.ok(done.liveSessions.find((s) => s.provider === 'Claude Code')?.tokensPerSecond > 0)
  // No .gemini/tmp, no quota link, no readable conversation payload.
  const opaque = join(agy, 'local-session.db')
  writeFileSync(opaque, marker)
  appendFileSync(opaque + '-wal', marker)
  const active = await waitFor(['Claude Code', 'Gemini CLI'])
  assert.ok(pushed)
  const gemini = active.liveSessions.filter((s) => s.provider === 'Gemini CLI')
  assert.equal(gemini.length, 1)
  assert.equal(gemini[0].tokensPerSecond, null)
  assert.equal(gemini[0].model, '')
  assert.equal(active.periods[0].tokens, 21)
  assert.ok(!JSON.stringify(active).includes('local-session'))
  const dashboard = (await post('state')).liveSessions
  assert.ok(dashboard.some((s) => s.provider === 'Gemini CLI'))
  assert.ok(!JSON.stringify(dashboard).includes('local-session'))
  for (const session of dashboard) {
    assert.ok(active.liveSessions.some((s) => s.sessionKey === session.sessionKey))
    assert.ok(session.leaseUntil >= session.activeUntil + 45_000)
    assert.deepEqual(Object.keys(session).sort(), [
      'activeUntil',
      'elapsedSeconds',
      'leaseUntil',
      'model',
      'provider',
      'sessionKey',
      'sessionTokens',
      'state',
      'tokensPerSecond',
      'until',
      'updatedAt',
    ])
  }
  await post('island', { enabled: false })
  appendFileSync(opaque, marker)
  assert.equal((await waitFor(undefined)).liveSessions, undefined)
  assert.deepEqual((await post('state')).liveSessions, [])
  await post('island', { enabled: true })
  await waitFor([])
  await post('sync')
  await waitFor([])
  assert.deepEqual((await post('status')).islandPreferences, pinned)
  for (const file of readdirSync(join(home, 'db')).filter((n) => n.startsWith('usage.sqlite'))) {
    assert.ok(!readFileSync(join(home, 'db', file)).includes(marker))
  }
  console.log(
    'Verified live activity, Antigravity metadata push, preference round-trip and no fixture text in status or ledger',
  )
} finally {
  clearTimeout(timer)
  p.stdin.end()
  if (p.exitCode === null) await once(p, 'exit')
  rmSync(home, { recursive: true, force: true })
}
