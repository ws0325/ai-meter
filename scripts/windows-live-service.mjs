// Run the packaged Windows pipe service, with only synthetic usage and a
// throwaway profile. No network, linked account or installed app is required.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { appendFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

const server = resolve(process.argv[2] || fileURLToPath(new URL('../dist/server.mjs', import.meta.url)))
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
    // Wait for a real directory notification and a service change, without a
    // manual scan or an unconditional sleep that could conceal lost updates.
    event('task_started')
    for (;;) {
      assert.equal(await line('Codex task_started file notification'), 'changed')
      if ((await request('status')).live) break
    }
    await active(request, ['Codex'])
    await delay(20)
    event('task_complete')
    await request('sync')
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
    assert.equal((await request('status')).liveSessions, undefined)
    await request('windows-live', { enabled: false })
    assert.deepEqual((await request('state')).liveSessions, [])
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
    await request('sync')
    await idle(request)
    write(log, row('reopened'))
    await request('sync')
    await active(request, ['Claude Code'])
  })
  await withPipe(root, async (request) => {
    await request('sync')
    const state = await request('state')
    assert.equal(state.windowsLive, true)
    assert.equal(state.events.length, 5)
    await idle(request)
  })
  console.log(
    'Verified Windows live pipe: automatic activation, task completion, imports, opt-out, restart and resume',
  )
}
if (process.platform === 'win32') {
  const root = mkdtempSync(join(tmpdir(), 'Argus live 测试 '))
  try {
    await exercise(root)
  } finally {
    rmSync(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 })
  }
} else console.log('Windows live service test skipped on ' + process.platform)
