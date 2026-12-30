// Run the packaged Windows pipe service, with only synthetic usage and a
// throwaway profile. No network, linked account or installed app is required.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

const simulate = process.argv[2] === '--simulate'
let server = resolve(process.argv[2] || fileURLToPath(new URL('../dist/server.mjs', import.meta.url)))
const when = () => new Date().toISOString()
const row = (id, timestamp = when()) => ({
  type: 'assistant',
  timestamp,
  sessionId: 'hidden-session',
  requestId: id,
  message: { id, model: 'hidden-model', usage: { input_tokens: 5, output_tokens: 7 } },
})
function write(file, value) {
  mkdirSync(dirname(file), { recursive: true })
  appendFileSync(file, JSON.stringify(value) + '\r\n')
}
async function withPipe(root, run) {
  const env = {
    USERPROFILE: root,
    HOME: root,
    LOCALAPPDATA: join(root, 'Local'),
    APPDATA: join(root, 'Roaming'),
    ProgramFiles: join(root, 'Programs'),
    TEMP: root,
    TMP: root,
    PATH: root,
    SystemRoot: process.env.SystemRoot,
    WINDIR: process.env.WINDIR,
    AIMETER_LOCALE: 'en',
    AIMETER_PARENT: String(process.pid),
    AIMETER_DESKTOP: '1',
    ARGUS_DESKTOP_PIPE: '1',
    ARGUS_OFFLINE_PRICES: '1',
    AI_METER_HOME: join(root, 'ledger'),
  }
  assert.equal(
    execFileSync(process.execPath, ['-p', 'require("node:os").homedir()'], {
      cwd: root,
      env,
      encoding: 'utf8',
    }).trim(),
    root,
  )
  const child = spawn(process.execPath, [server], { cwd: root, env, stdio: ['pipe', 'pipe', 'inherit'] })
  const closed = once(child, 'close')
  let stage = 'service startup'
  let timedOut = false
  let completed = false
  const timeout = setTimeout(() => {
    timedOut = true
    child.kill()
  }, 45000)
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
  let id = 0
  async function line(waitingFor) {
    if (waitingFor) stage = waitingFor
    const next = await lines.next()
    assert.ok(!next.done, `Live service ${timedOut ? 'timed out after 45s' : 'exited'} during ${stage}`)
    assert.ok(!next.value.startsWith('login '), 'Unexpected authentication request')
    return next.value
  }
  async function request(op, payload = {}) {
    stage = `#${id + 1} ${op}`
    child.stdin.write(JSON.stringify({ id: ++id, op, payload }) + '\n')
    for (;;) {
      const text = await line()
      if (text === 'changed') continue
      const reply = JSON.parse(text)
      assert.equal(reply.id, id)
      assert.equal(reply.error, undefined, op + ' failed: ' + reply.error)
      return reply.result
    }
  }
  try {
    while ((await line()) !== 'argus-ready') {}
    await run(request, line)
    completed = true
  } finally {
    clearTimeout(timeout)
    child.stdin.end()
    const kill = setTimeout(() => child.kill(), 3000)
    const [code, signal] = await closed
    clearTimeout(kill)
    const exit = `Live service after ${stage}: code=${code}, signal=${signal}`
    if (completed) assert.equal(code, 0, exit)
    else console.error(exit)
  }
}
async function exercise(root) {
  const log = join(root, '.claude', 'projects', 'test', 'agent.jsonl')
  const codex = join(root, '.codex', 'sessions', 'rollout-a.jsonl')
  const event = (type) => write(codex, { timestamp: when(), type: 'event_msg', payload: { type } })
  const idle = async (request) => assert.equal((await request('status')).live, undefined)
  const active = async (request, expected) => {
    const { live } = await request('status')
    assert.deepEqual(live?.tools.map((t) => t.platform).sort(), expected)
    assert.doesNotMatch(JSON.stringify(live), /hidden-session|hidden-model|rollout-a|requestId|projects/)
    for (const t of live.tools) assert.equal(t.series.tokens.length, 7)
    return live
  }
  write(log, row('old', '2021-01-01T01:00:00Z'))
  write(codex, { timestamp: '2021-01-01T01:00:00Z', type: 'event_msg', payload: { type: 'task_started' } })
  await withPipe(root, async (request, line) => {
    await request('sync')
    assert.equal((await request('state')).windowsLive, true)
    await idle(request)
    await request('import', { format: 'claude-jsonl', content: JSON.stringify(row('import')), commit: true })
    assert.equal((await request('state')).events.length, 2)
    await idle(request)
    // A demo can be dismissed or superseded by the first real task. It
    // must never enter the ledger, the session list or the user's accounts.
    await request('windows-live-preview', { enabled: true })
    const demo = await request('status')
    assert.equal(demo.live?.demo, true)
    assert.equal(demo.live?.tools.length, 1)
    assert.ok(demo.live.tools[0].until > Date.now() + 20000)
    assert.equal((await request('state')).events.length, 2)
    assert.deepEqual((await request('state')).liveSessions, [])
    await request('windows-live-preview', { enabled: false })
    await idle(request)
    await request('windows-live-preview', { enabled: true })
    // Wait for a real directory notification and a service change, without a
    // manual scan or an unconditional sleep that could conceal lost updates.
    event('task_started')
    for (;;) {
      assert.equal(await line('Codex task_started file notification'), 'changed')
      const current = (await request('status')).live
      if (current && !current.demo) break
    }
    const running = await active(request, ['Codex'])
    assert.equal(running.tools[0].state, 'thinking')
    assert.ok(!(await request('state')).windowsPreviewUntil)
    await request('windows-live-preview', { enabled: true })
    assert.ok(!(await request('status')).live?.demo)
    await delay(20)
    const ended = Date.now()
    event('task_complete')
    for (;;) {
      assert.equal(await line('Codex task_complete file notification'), 'changed')
      if ((await request('status')).live?.tools[0]?.state === 'completed') break
    }
    const latency = Date.now() - ended
    console.log('Synthetic task_complete to pipe reply:', latency, 'ms')
    assert.ok(latency < 1800, 'completion remained live for more than 1.8s')
    const done = await active(request, ['Codex'])
    assert.equal(done.tools[0].state, 'completed')
    assert.equal(done.tools[0].rate, undefined)
    assert.ok(done.tools[0].until <= Date.now() + 8000)
    // Let the real deadline timer wake the host, no scan and no fixed sleep.
    for (;;) {
      assert.equal(await line('completion deadline'), 'changed')
      if (!(await request('status')).live) break
    }
    await idle(request)
    write(log, row('new'))
    await request('sync')
    const live = await active(request, ['Claude Code'])
    assert.ok(live.tools[0].tokens >= 12)
    event('task_started')
    await request('sync')
    await active(request, ['Claude Code', 'Codex'])
    event('exec_approval_request')
    await request('sync')
    const sessions = (await request('state')).liveSessions
    assert.equal(sessions.find((s) => s.provider === 'Codex')?.state, 'awaiting')
    assert.doesNotMatch(JSON.stringify(sessions), /hidden-session|hidden-model|rollout-a|requestId|projects/)
    const status = await request('status')
    assert.equal(status.liveSessions, undefined)
    assert.equal(status.live.tools.find((t) => t.platform === 'Codex')?.state, 'awaiting')
    await request('windows-live', { enabled: false })
    assert.deepEqual((await request('state')).liveSessions, [])
    await idle(request)
    await request('windows-live-preview', { enabled: true })
    await idle(request)
    write(log, row('disabled'))
    await request('sync')
    assert.equal((await request('state')).events.length, 4)
    await idle(request)
  })
  await withPipe(root, async (request) => {
    await request('sync')
    assert.equal((await request('state')).windowsLive, false)
    await idle(request)
    await delay(20)
    await request('windows-live', { enabled: true })
    await request('windows-live-preview', { enabled: true })
    assert.equal((await request('status')).live?.demo, true)
    await request('windows-live', { enabled: false })
    await request('windows-live', { enabled: true })
    await request('sync')
    await idle(request)
    write(log, row('reopened'))
    await request('sync')
    await active(request, ['Claude Code'])
  })
  await withPipe(root, async (request, line) => {
    await request('sync')
    const state = await request('state')
    assert.equal(state.windowsLive, true)
    assert.equal(state.events.length, 5)
    await idle(request)
    if (simulate) {
      await request('windows-live-preview', { enabled: true })
      const demo = (await request('status')).live
      assert.equal(demo?.demo, true)
      const end = demo.tools[0].until
      for (;;) {
        assert.equal(await line('automatic end of the 30s trial'), 'changed')
        if (!(await request('status')).live) break
      }
      assert.ok(Date.now() >= end)
      const restored = await request('state')
      assert.equal(restored.windowsPreviewUntil, undefined)
      assert.equal(restored.events.length, 5)
      assert.deepEqual(restored.liveSessions, [])
      console.log('Preview dismissed automatically with no sample data in the ledger')
    }
  })
  console.log(
    simulate ? 'Simulated Windows pipe on ' + process.platform : 'Verified Windows pipe',
    '· preview, activation, completion timer, approvals, imports, opt-out, restart and resume',
  )
}
if (process.platform === 'win32' || simulate) {
  const root = mkdtempSync(join(tmpdir(), 'Argus live 测试 '))
  try {
    // On another OS, compile only this throwaway test entry with the pipe
    // selected. Keep real fs.watch, workers, stdio and the local filesystem.
    // Never spoof process.platform or add a test switch to the shipped server.
    if (simulate) {
      const { build } = await import('esbuild')
      const entry = fileURLToPath(new URL('../server/index.ts', import.meta.url))
      const source = readFileSync(entry, 'utf8')
      const contents = source
        .replace("const macDesktop = process.platform === 'darwin'", 'const macDesktop = false')
        .replace(/const windowsDesktop =\s*process.platform === 'win32'/, 'const windowsDesktop = true')
      assert.match(contents, /const windowsDesktop = true/)
      assert.match(contents, /const macDesktop = false/)
      server = join(root, 'service.mjs')
      await build({
        stdin: { contents, resolveDir: dirname(entry), loader: 'ts' },
        bundle: true,
        platform: 'node',
        format: 'esm',
        target: 'node22.24',
        outfile: server,
      })
    }
    await exercise(root)
  } finally {
    rmSync(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 })
  }
} else console.log('Windows live service test skipped on ' + process.platform)
