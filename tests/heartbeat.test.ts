import test from 'node:test'
import assert from 'node:assert/strict'
import childProcess from 'node:child_process'
import { LocalActivity } from '../server/activity'

const enabled = () => true

test('心跳独立于最近一分钟统计，静默到点转为终态且计时冻结', () => {
  const at = Date.now()
  for (const key of ['claude', 'codex', 'zcode', 'opencode', 'gemini', 'qwen', 'kimi'] as const) {
    for (const state of ['thinking', 'streaming'] as const) {
      const live = new LocalActivity(at)
      live.record({ key, session: 'one', at, state, ended: false })
      const early = ['gemini', 'qwen', 'kimi'].includes(key) || state === 'streaming'
      const ms = early ? 3200 : 18000
      const deadline = at + ms
      const lease = deadline + (early ? 360_000 : 180_000)
      const [running] = live.liveSessions(enabled, deadline - 1)
      assert.equal(running.until, deadline)
      assert.equal(running.activeUntil, deadline)
      assert.equal(running.leaseUntil, lease)
      assert.equal(running.state, state)
      const [ended] = live.liveSessions(enabled, deadline)
      assert.deepEqual(
        [ended.state, ended.elapsedSeconds, ended.updatedAt, ended.until],
        [early ? 'completed' : 'stopped', ms / 1000, deadline, lease],
      )
      assert.deepEqual(live.liveSessions(enabled, deadline + 7999), [ended])
      const cooled = early ? { ...ended, state: 'waiting' } : ended
      assert.deepEqual(live.liveSessions(enabled, deadline + 8000), [cooled])
      assert.equal(live.snapshot(enabled, at + 59999)[0].until, at + 60000)
      assert.deepEqual(live.snapshot(enabled, at + 60000), [])
      assert.deepEqual(live.liveSessions(enabled, lease - 1), [cooled])
      assert.deepEqual(live.liveSessions(enabled, lease), [])
    }
  }
})

test('Codex 工具未返回时不按流式静默提前结束，完成时不接受迟到的进度帧', () => {
  const at = Date.now() - 6100
  const live = new LocalActivity(at)
  const emit = (ms: number, type: string, kind = 'event_msg') =>
    live.codex(
      'private-id',
      JSON.stringify({ timestamp: at + ms, type: kind, payload: { type, message: 'private-body' } }),
    )
  emit(0, 'turn_started')
  emit(50, 'function_call', 'response_item')
  emit(100, 'agent_message')
  assert.doesNotMatch(JSON.stringify(live.events()), /private|message/)
  const [tool] = live.liveSessions(enabled, at + 4150)
  assert.equal(tool.state, 'thinking')
  assert.equal(tool.until, at + 18100)
  emit(4200, 'function_call_output', 'response_item')
  emit(4300, 'agent_message')
  const [streaming] = live.liveSessions(enabled, at + 4500)
  assert.equal(streaming.state, 'streaming')
  assert.equal(streaming.until, at + 7500)
  emit(4700, 'turn_complete')
  emit(4900, 'agent_reasoning')
  emit(5200, 'exec_command_begin')
  const [done] = live.liveSessions(enabled, at + 6100)
  assert.deepEqual([done.state, done.elapsedSeconds, done.until], ['completed', 4.7, at + 364_700])
})

test('Codex 时间戳位于事件类型之后时仍识别结束帧，正文中的结束字样不触发状态', () => {
  const at = Date.now()
  const live = new LocalActivity(at - 2000)
  const emit = (ms: number, payload: object) =>
    live.codex('one', JSON.stringify({ type: 'event_msg', timestamp: new Date(ms).toISOString(), payload }))
  emit(at - 2000, { type: 'turn_started' })
  emit(at - 1000, { type: 'user_message', message: 'turn_aborted' })
  assert.equal(live.liveSessions(enabled, at - 1000)[0].state, 'thinking')
  emit(at, { type: 'turn_complete' })
  assert.equal(live.liveSessions(enabled, at)[0].state, 'completed')
})

test('长时间阅读后同一会话续期，保留模型、累计及上一轮速度并隔离不同会话', () => {
  const at = Date.now()
  const live = new LocalActivity(at)
  const base = { key: 'claude' as const, session: 'private-session-a' }
  live.record({ ...base, at, start: true, ended: false }, at)
  live.record(
    {
      ...base,
      at: at + 1000,
      ended: true,
      model: 'claude-opus-4-6',
      sample: { id: 'r1', total: 120, generated: 20 },
    },
    at + 1000,
  )
  const [done] = live.liveSessions(enabled, at + 1000)
  assert.equal(done.activeUntil, at + 1000)
  assert.equal(done.leaseUntil, at + 361_000)
  assert.equal(done.tokensPerSecond, 20)
  assert.deepEqual(live.snapshot(enabled, at + 120_000), [])
  assert.deepEqual(live.liveSessions(enabled, at + 360_000), [{ ...done, state: 'waiting' }])
  const next = done.leaseUntil - 1
  live.record({ ...base, at: next, start: true, ended: false }, next)
  live.record({ ...base, session: 'private-session-b', at: next, start: true, ended: false }, next)
  const sessions = live.liveSessions(enabled, done.leaseUntil)
  const first = sessions.find((s) => s.sessionKey === done.sessionKey)!
  assert.doesNotMatch(JSON.stringify(sessions), /private-session|r1/)
  assert.equal(new Set(sessions.map((s) => s.sessionKey)).size, 2)
  assert.equal(first.state, 'thinking')
  assert.equal(first.elapsedSeconds, 0)
  assert.equal(first.model, done.model)
  assert.equal(first.sessionTokens, 120)
  assert.ok(first.leaseUntil >= next + 45_000)
  live.record(
    {
      ...base,
      at: next + 500,
      ended: true,
      sample: { id: 'r2', total: 30, generated: 5 },
    },
    next + 500,
  )
  const [second] = live.liveSessions(enabled, next + 500)
  assert.equal(second.sessionKey, done.sessionKey)
  assert.equal(second.leaseUntil, next + 500 + 360_000)
  assert.equal(second.tokensPerSecond, 10)
  assert.equal(second.sessionTokens, 150)
  live.clear('claude')
  assert.deepEqual(live.liveSessions(enabled, next + 500), [])
  live.record({ ...base, at: next + 1000, start: true, ended: false }, next + 1000)
  const [fresh] = live.liveSessions(enabled, next + 1000)
  assert.notEqual(fresh.sessionKey, done.sessionKey)
  assert.equal(fresh.sessionTokens, 0)
})

test('只有明确标注的 CLI 所有者才可关联进程，子命令 PID 不参与判断', () => {
  const at = Date.now()
  const live = new LocalActivity(at)
  live.codex(
    'one',
    JSON.stringify({ timestamp: at, type: 'event_msg', payload: { type: 'turn_started', pid: 17 } }),
  )
  live.codex(
    'one',
    JSON.stringify({
      timestamp: at,
      type: 'event_msg',
      payload: { type: 'exec_command_begin', cli_pid: 18 },
    }),
  )
  live.requested('claude', 'two', at, -19)
  live.requested('gemini', 'three', at, 20)
  assert.ok(live.events().every((edge) => !('pid' in edge)))
})

test(
  'macOS 仅跟踪已确认的本用户 CLI，进程退出立即通知会话停止',
  { skip: process.platform !== 'darwin', timeout: 6000 },
  (t) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() })
    const pid = 9183
    let alive = true
    t.mock.method(childProcess, 'execFile', (...args: unknown[]) => {
      assert.equal(args[0], '/bin/ps')
      assert.deepEqual(args[1], ['-p', String(pid), '-o', 'uid=,ucomm='])
      const complete = args[3] as (error: null, text: string) => void
      complete(null, '  ' + process.getuid!() + ' codex    ')
    })
    const probe = t.mock.method(process, 'kill', (target: number, signal: number) => {
      assert.deepEqual([target, signal], [pid, 0])
      if (!alive) throw Object.assign(Error('exited'), { code: 'ESRCH' })
      return true
    })
    let notified = 0
    const at = Date.now()
    const live = new LocalActivity(at, true, () => notified++)
    live.codex(
      'one',
      JSON.stringify({
        timestamp: at,
        type: 'event_msg',
        payload: { type: 'turn_started', cli_pid: pid },
      }),
    )
    live.requested('claude', 'two', at, pid)
    const sessions = live.liveSessions(enabled)
    assert.deepEqual(
      sessions.map((s) => s.state),
      ['thinking', 'thinking'],
    )
    assert.doesNotMatch(JSON.stringify(sessions), /pid|cli_pid/)
    assert.equal(probe.mock.callCount(), 1)
    alive = false
    t.mock.timers.tick(150)
    assert.equal(notified, 1)
    const after = live.liveSessions(enabled)
    const closed = after.find((s) => s.provider === 'Codex')!
    assert.equal(closed.state, 'stopped')
    assert.equal(closed.activeUntil, at + 150)
    assert.equal(closed.leaseUntil, at + 150 + 12_000)
    assert.equal(live.liveSessions(enabled, closed.leaseUntil - 1).length, 2)
    assert.ok(live.liveSessions(enabled, closed.leaseUntil).every((s) => s.provider !== 'Codex'))
    assert.equal(after.find((s) => s.provider === 'Claude Code')?.state, 'thinking')
    live.stop()
    t.mock.timers.tick(1000)
    assert.equal(probe.mock.callCount(), 2)
  },
)

test(
  'CLI 在已完成、待命或暂停后退出只再保留十二秒，退出不会重启计时或延长原有驻留期',
  { skip: process.platform !== 'darwin', timeout: 6000 },
  (t) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() })
    let alive = true
    const pid = 5198
    t.mock.method(childProcess, 'execFile', (...args: unknown[]) => {
      const complete = args[3] as (error: null, text: string) => void
      complete(null, '  ' + process.getuid!() + ' claude    ')
    })
    t.mock.method(process, 'kill', (target: number, signal: number) => {
      assert.deepEqual([target, signal], [pid, 0])
      if (!alive) throw Object.assign(Error('exited'), { code: 'ESRCH' })
      return true
    })
    for (const [terminal, expected, idle] of [
      ['completed', 'completed', 900],
      ['completed', 'waiting', 9000],
      ['stopped', 'stopped', 9000],
      ['stopped', 'stopped', 174_000],
    ] as const) {
      let notices = 0
      alive = true
      const at = Date.now()
      const live = new LocalActivity(at, true, () => notices++)
      live.requested('claude', 'test', at, pid)
      const [initial] = live.liveSessions(enabled)
      t.mock.timers.tick(400)
      live.record({ key: 'claude', session: 'test', at: Date.now(), state: terminal, ended: true })
      live.liveSessions(enabled)
      t.mock.timers.tick(idle)
      const [before] = live.liveSessions(enabled)
      assert.equal(before.state, expected)
      alive = false
      t.mock.timers.tick(1000)
      const [after] = live.liveSessions(enabled)
      assert.equal(notices, 1)
      assert.equal(after.state, 'stopped')
      assert.equal(after.sessionKey, initial.sessionKey)
      assert.equal(after.elapsedSeconds, 0.4)
      assert.equal(after.leaseUntil, Math.min(before.leaseUntil, after.activeUntil + 12_000))
      assert.deepEqual(live.liveSessions(enabled, after.leaseUntil - 1), [after])
      assert.deepEqual(live.liveSessions(enabled, after.leaseUntil), [])
      live.stop()
    }
  },
)
