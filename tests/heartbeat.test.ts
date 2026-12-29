import test from 'node:test'
import assert from 'node:assert/strict'
import childProcess from 'node:child_process'
import type { Usage } from '../shared/types'
import { LocalActivity } from '../server/activity'

const enabled = () => true
const usage: Usage = {
  id: 'one',
  timestamp: 0,
  platform: 'Codex',
  client: 'Codex',
  device: 'local',
  source: 'codex',
  model: 'gpt-5.4',
  input: 100,
  output: 40,
  total: 140,
  confidence: '记录',
}

test('心跳独立于最近一分钟统计：思考等满 25 秒，输出停写 3.5 秒转为终态且计时冻结', () => {
  const at = Date.now()
  for (const key of ['claude', 'codex', 'zcode', 'opencode', 'gemini', 'qwen', 'kimi'] as const) {
    for (const state of ['thinking', 'streaming'] as const) {
      const live = new LocalActivity(at)
      live.record({ key, session: 'one', at, state, ended: false })
      const completes = ['gemini', 'qwen', 'kimi'].includes(key) || state === 'streaming'
      const ms = state === 'streaming' ? 3500 : 25_000
      const deadline = at + ms
      const lease = deadline + (completes ? 360_000 : 180_000)
      const [running] = live.liveSessions(enabled, deadline - 1)
      assert.equal(running.until, deadline)
      assert.equal(running.activeUntil, deadline)
      assert.equal(running.leaseUntil, lease)
      assert.equal(running.state, state)
      const [ended] = live.liveSessions(enabled, deadline)
      assert.deepEqual(
        [ended.state, ended.elapsedSeconds, ended.updatedAt, ended.until],
        [completes ? 'completed' : 'stopped', ms / 1000, deadline, lease],
      )
      assert.deepEqual(live.liveSessions(enabled, deadline + 7999), [ended])
      const cooled = completes ? { ...ended, state: 'waiting' } : ended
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
  assert.equal(tool.state, 'executing')
  assert.equal(tool.until, at + 600_100)
  emit(4200, 'function_call_output', 'response_item')
  emit(4300, 'agent_message')
  const [streaming] = live.liveSessions(enabled, at + 4500)
  assert.equal(streaming.state, 'streaming')
  assert.equal(streaming.until, at + 7800)
  emit(4700, 'turn_complete')
  emit(4900, 'agent_reasoning')
  emit(5200, 'exec_command_begin')
  const [done] = live.liveSessions(enabled, at + 6100)
  assert.deepEqual([done.state, done.elapsedSeconds, done.until], ['completed', 4.7, at + 364_700])
})

test('Codex 推理事件只算思考，只有回答正文才算生成', () => {
  const at = Date.now() - 1000
  const live = new LocalActivity(at)
  for (const [ms, type, state] of [
    [0, 'turn_started', 'thinking'],
    [100, 'agent_reasoning_delta', 'thinking'],
    [200, 'agent_reasoning', 'thinking'],
    [300, 'agent_message_delta', 'streaming'],
    [400, 'agent_reasoning_delta', 'thinking'],
    [500, 'agent_message', 'streaming'],
    [600, 'turn_complete', 'completed'],
  ] as const) {
    live.codex(
      'one',
      JSON.stringify({ timestamp: at + ms, type: 'event_msg', payload: { type, delta: 'private' } }),
    )
    assert.equal(live.liveSessions(enabled, at + ms)[0].state, state, type)
  }
})

// Codex 0.180 has no agent_* events. It writes each finished item once, with
// the usage of a step after the output of the tool that step called.
test('Codex 整条落盘的新格式：推理算思考、工具算执行、记账不抢状态，回答算生成，回合未结束不提前完成', () => {
  const at = Date.now() - 50_000
  const live = new LocalActivity(at)
  const item = (ms: number, payload: object, type = 'response_item') =>
    live.codex(
      'one',
      JSON.stringify({ timestamp: new Date(at + ms).toISOString(), ordinal: 7, type, payload }).slice(0, 240),
    )
  const message = (ms: number, role: string) =>
    item(ms, {
      type: 'message',
      ...(role === 'assistant' && { status: 'completed' }),
      id: 'msg_' + 'a'.repeat(50),
      role,
      content: [{ type: 'output_text', text: 'private "role":"assistant" private' }],
    })
  const tokens = (ms: number, id: string) =>
    live.committed({ ...usage, id, session: 'one', timestamp: at + ms, output: 40, reasoning: 10 })
  const seen = (ms: number) => {
    const [s] = live.liveSessions(enabled, at + ms)
    return [s.state, s.activeUntil - at]
  }
  item(0, { type: 'task_started', turn_id: 'private' }, 'event_msg')
  item(1000, { type: 'reasoning', id: 'rs_1', summary: [], encrypted_content: 'private' })
  assert.deepEqual(seen(1000), ['thinking', 601_000])
  message(2000, 'assistant')
  assert.deepEqual(seen(2000), ['streaming', 602_000])
  assert.deepEqual(seen(5499), ['streaming', 602_000])
  // The answer item is already whole. Silence after it means the next step.
  assert.deepEqual(seen(5500), ['thinking', 602_000])
  item(6000, { type: 'custom_tool_call', status: 'completed', id: 'ctc_1', name: 'exec' })
  assert.deepEqual(seen(40_000), ['executing', 606_000])
  item(41_000, { type: 'custom_tool_call_output', call_id: 'call_1', output: 'private' })
  tokens(41_001, 'step-1')
  assert.deepEqual(seen(41_001), ['thinking', 641_001])
  // Only 6.001 seconds of model work so far. The tool ran from 6s to 41s.
  assert.equal(live.liveSessions(enabled, at + 41_001)[0].tokensPerSecond, 40_000 / 6001)
  message(42_000, 'developer')
  message(42_100, 'user')
  item(42_200, { type: 'agent_message', id: 'am_1', author: 'private', recipient: 'private' })
  assert.deepEqual(seen(42_200), ['thinking', 641_001])
  message(43_000, 'assistant')
  tokens(43_001, 'step-2')
  assert.deepEqual(seen(43_001), ['streaming', 643_001])
  item(43_100, { type: 'task_complete', turn_id: 'private' }, 'event_msg')
  const [done] = live.liveSessions(enabled, at + 43_100)
  assert.equal(done.tokensPerSecond, 80_000 / 8001)
  assert.deepEqual(
    [done.state, done.elapsedSeconds, done.sessionTokens, done.activeUntil - at],
    ['completed', 43.1, 280, 43_100],
  )
  assert.deepEqual(live.liveSessions(enabled, at + 51_099), [done])
  assert.deepEqual(live.liveSessions(enabled, at + 51_100), [{ ...done, state: 'waiting' }])
  assert.deepEqual(live.liveSessions(enabled, at + 403_099), [{ ...done, state: 'waiting' }])
  assert.deepEqual(live.liveSessions(enabled, at + 403_100), [])
})

test('旧版 Codex 只有用量时，可见输出算生成，纯推理和刚付清的工具调用仍算思考', () => {
  const at = Date.now() - 9000
  const live = new LocalActivity(at)
  const event = (ms: number, type: string, kind = 'event_msg') =>
    live.codex('one', JSON.stringify({ timestamp: at + ms, type: kind, payload: { type } }))
  const tokens = (ms: number, output: number, reasoning: number) =>
    live.committed({ ...usage, id: 'r' + ms, session: 'one', timestamp: at + ms, output, reasoning })
  const state = (ms: number) => live.liveSessions(enabled, at + ms)[0].state
  event(0, 'turn_started')
  tokens(1000, 30, 30)
  assert.equal(state(1000), 'thinking')
  tokens(2000, 30, 10)
  assert.equal(state(2000), 'streaming')
  event(3000, 'function_call', 'response_item')
  event(4000, 'function_call_output', 'response_item')
  tokens(4001, 30, 10)
  assert.equal(state(4001), 'thinking')
  event(5000, 'agent_message')
  tokens(5001, 30, 10)
  assert.equal(state(5001), 'streaming')
  assert.equal(state(8501), 'completed')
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

test('长时间阅读后同一会话续期，保留模型，Token、耗时和速度每轮重新起算，并隔离不同会话', () => {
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
  assert.equal(done.sessionTokens, 120)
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
  assert.equal(first.sessionTokens, 0)
  assert.ok(first.leaseUntil >= next + 45_000)
  live.record(
    {
      ...base,
      at: next + 500,
      ended: true,
      // A client may reuse an identifier. A fresh turn has no previous counters.
      sample: { id: 'r1', total: 30, generated: 5 },
    },
    next + 500,
  )
  const [second] = live.liveSessions(enabled, next + 500)
  assert.equal(second.sessionKey, done.sessionKey)
  assert.equal(second.leaseUntil, next + 500 + 360_000)
  assert.equal(second.tokensPerSecond, 10)
  assert.equal(second.sessionTokens, 30)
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

test('delayed Codex end frames still retire an open task on wake without reviving history', (t) => {
  const at = Date.now()
  let now = at
  t.mock.method(Date, 'now', () => now)
  for (const type of ['task_complete', 'turn_aborted']) {
    now = at
    const main = new LocalActivity(at)
    const worker = new LocalActivity(at)
    const send = (session: string, type: string, offset: number) =>
      worker.codex(session, JSON.stringify({
        timestamp: new Date(at + offset).toISOString(), type: 'event_msg', payload: { type },
      }))
    const sync = () => {
      for (const e of worker.drain()) main.record(e)
      return main.liveSessions(enabled, now)
    }
    send('open', 'task_started', 0)
    assert.equal(sync()[0].state, 'thinking')
    now += 62_000
    send('open', type, 1000)
    send('other', type, 1000)
    const result = sync()
    assert.equal(result.length, 1)
    assert.equal(result[0].state, type === 'task_complete' ? 'waiting' : 'stopped')
    assert.equal(result[0].activeUntil, at + 1000)
  }
})

test('an explicit Codex task keeps a quiet thought visible, never renewed by reads', (t) => {
  const at = Date.now()
  let clock = at
  t.mock.method(Date, 'now', () => clock)
  for (const end of ['task_complete', 'turn_aborted', undefined]) {
    const live = new LocalActivity(at)
    const msg = (ms: number, type: string) => {
      clock = at + ms
      live.codex(
        'one',
        JSON.stringify({ timestamp: new Date(at + ms).toISOString(), type: 'event_msg', payload: { type } }),
      )
    }
    msg(0, 'task_started')
    const state = (ms: number) => live.liveSessions(enabled, at + ms)[0]
    assert.equal(state(120000).state, 'thinking')
    assert.equal(state(120000).activeUntil, at + 600000)
    if (end) {
      msg(125000, end)
      assert.equal(state(125000).state, end === 'task_complete' ? 'completed' : 'stopped')
      msg(126000, 'turn_started')
      assert.equal(state(126000).activeUntil, at + 151000)
    } else {
      assert.equal(state(599999).state, 'thinking')
      assert.equal(state(600000).state, 'stopped')
    }
  }
})
