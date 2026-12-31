import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import fs, { appendFileSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { EventEmitter } from 'node:events'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { LocalActivity } from '../server/activity'
import { sessionShowsRate } from '../shared/types'
import { files, scanAll, scanSource } from '../server/scan'
import { openStore } from '../server/store'
import { watchSources } from '../server/watch'

function fixture(
  t: TestContext,
  key: 'claude' | 'codex' | 'gemini' | 'qwen' | 'kimi' = 'claude',
  age = 1500,
) {
  const root = mkdtempSync(join(tmpdir(), 'argus-lifecycle-'))
  const store = openStore(join(root, 'db'))
  const dir = join(root, 'logs')
  const folder =
    key === 'gemini' || key === 'qwen'
      ? join(dir, 'project', 'chats')
      : key === 'kimi'
        ? join(dir, 'project', 'session')
        : dir
  mkdirSync(folder, { recursive: true })
  t.after(() => {
    store.db.close()
    rmSync(root, { recursive: true, force: true })
  })
  const file = join(folder, key === 'kimi' ? 'wire.jsonl' : 'private-file.jsonl')
  const at = Date.now() - age
  const main = new LocalActivity(at - 100)
  function scan(force = false) {
    const worker = new LocalActivity(main.since)
    scanSource(store, { key, dir, enabled: true, exists: true, status: '' }, force, undefined, worker)
    const edges = worker.events()
    const cursors = store.db.prepare('SELECT value FROM cursors').all()
    assert.doesNotMatch(
      JSON.stringify([edges, cursors, store.all()]),
      /private|interrupted|content|tool_result/i,
    )
    for (const edge of structuredClone(edges)) main.record(edge)
    return edges
  }
  const append = (...records: object[]) =>
    appendFileSync(file, records.map((d) => JSON.stringify(d) + '\n').join(''))
  const sessions = (now: number) => main.liveSessions(() => true, now)
  return { at, append, scan, sessions, file, dir, store }
}

const start = (timestamp: number) => ({
  type: 'user',
  timestamp,
  sessionId: 'private-id',
  message: { role: 'user', content: 'private-input' },
})

test('Claude Esc、Ctrl+C 和 API 错误立即停止，后续结束钩子不改变中断结果', (t) => {
  for (const frame of [
    { type: 'user', message: { content: '[Request interrupted by user]' } },
    {
      type: 'user',
      message: { content: [{ type: 'text', text: '[Request interrupted by user for tool use]' }] },
    },
    { type: 'user', isApiErrorMessage: true, message: { content: 'private-error' } },
    { type: 'assistant', isApiErrorMessage: true, message: { model: '<synthetic>' } },
  ]) {
    const { at, append, scan, sessions } = fixture(t)
    append(start(at))
    scan()
    assert.equal(sessions(at)[0].state, 'thinking')
    append({ ...frame, timestamp: at + 400 })
    const edges = scan()
    assert.deepEqual(
      edges.map((e) => [e.state, e.ended, !!e.start]),
      [['stopped', true, false]],
    )
    assert.deepEqual(
      sessions(at + 400).map((s) => s.state),
      ['stopped'],
    )
    append({ type: 'system', subtype: 'stop_hook_summary', timestamp: at + 450 })
    scan()
    const [stop] = sessions(at + 180_399)
    assert.deepEqual([stop.state, stop.updatedAt, stop.elapsedSeconds], ['stopped', at + 400, 0.4])
    assert.deepEqual(sessions(at + 180_400), [])
    assert.deepEqual(scan(true), [])
  }
})

test('Claude 纯系统结束帧与无用量 end_turn 可独立结束，耗时冻结且提醒八秒后待命至六分钟', (t) => {
  for (const frame of [
    { type: 'system', subtype: 'turn_duration' },
    { type: 'system', subtype: 'stop_hook_summary' },
    { type: 'assistant', message: { stop_reason: 'end_turn' } },
  ]) {
    const { at, append, scan, sessions } = fixture(t)
    append(start(at), { type: 'system', subtype: 'turn_duration', timestamp: at + 50, isSidechain: true })
    scan()
    assert.equal(sessions(at + 50)[0].state, 'thinking')
    append({ ...frame, timestamp: at + 500 })
    assert.equal(scan()[0].ended, true)
    const [done] = sessions(at + 500)
    assert.deepEqual([done.state, done.elapsedSeconds], ['completed', 0.5])
    assert.deepEqual(sessions(at + 8499), [done])
    assert.deepEqual(sessions(at + 8500), [{ ...done, state: 'waiting' }])
    assert.deepEqual(sessions(at + 360_499), [{ ...done, state: 'waiting' }])
    assert.deepEqual(sessions(at + 360_500), [])
    assert.deepEqual(scan(true), [])
  }
})

test('Claude 同一时间戳的工具事件、用户标记和用量快照不能覆盖 end_turn', (t) => {
  const { at, append, scan, sessions } = fixture(t)
  const row = (id: string, reason: string) => ({
    type: 'assistant',
    timestamp: at + 500,
    sessionId: 'private-id',
    requestId: id,
    message: { id, stop_reason: reason, usage: { input_tokens: 10, output_tokens: 5 } },
  })
  append(start(at), row('first', 'end_turn'), row('second', 'tool_use'), start(at + 500))
  scan()
  const [done] = sessions(at + 500)
  assert.deepEqual([done.state, done.sessionTokens], ['completed', 30])
  assert.equal(done.elapsedSeconds, 0.5)
  append({
    type: 'user',
    timestamp: at + 500,
    message: { content: [{ type: 'tool_result', content: 'private-tool' }] },
  })
  scan()
  assert.deepEqual(sessions(at + 600), [done])
})

// Claude Code writes one line per block. Every line repeats the usage and the
// stop reason of the whole request, but keeps the time its own block ended.
const block = (timestamp: number, id: string, type: string, stop_reason?: string) => ({
  type: 'assistant',
  timestamp,
  sessionId: 'private-id',
  requestId: id,
  message: {
    id,
    model: 'claude-opus-5-6',
    stop_reason,
    usage: { input_tokens: 100, output_tokens: 400 },
    content: [{ type, text: type === 'text' ? 'private-output' : undefined }],
  },
})
const result = (timestamp: number) => ({
  type: 'user',
  timestamp,
  sessionId: 'private-id',
  message: { role: 'user', content: [{ type: 'tool_result', content: 'private-tool' }] },
})

for (const [mode, split, force, permissionMode] of [
  ['一次写入', false, false],
  ['跨扫描', true, false],
  ['手动刷新时一次写入', false, true],
  ['手动刷新时跨扫描追加', true, true],
  ['跨扫描且附默认模式', true, false, 'default'],
  ['手动刷新时跨扫描且附默认模式', true, true, 'default'],
] as const) {
  test('Claude 同一请求分块' + mode + '，本轮平均速度只在工作中展示', (t) => {
    const { at, append, scan, sessions, store } = fixture(t, 'claude', 30_000)
    const assistant = (second: number, type: string, output: number, reason: string) => {
      const row = block(at + second * 1000, reason, type, reason)
      row.message.usage.output_tokens = output
      return reason === 'end_turn' ? { ...row, permissionMode } : row
    }
    const read = (second: number) => sessions(at + second * 1000)[0]
    append(start(at))
    scan()
    for (const second of [0, 10]) {
      const s = read(second)
      assert.deepEqual([s.state, s.tokensPerSecond, s.sessionTokens], ['thinking', null, 0])
    }
    append(assistant(5, 'text', 1500, 'tool_use'))
    if (split) scan()
    append(assistant(12, 'tool_use', 1500, 'tool_use'))
    scan(force)
    const call = read(12)
    assert.deepEqual([call.state, call.tokensPerSecond, call.sessionTokens], ['executing', 125, 1600])
    assert.ok(sessionShowsRate(call.state))
    append(result(at + 15_000))
    scan()
    const back = read(16)
    assert.deepEqual([back.state, back.tokensPerSecond, back.sessionTokens], ['thinking', 125, 1600])
    assert.ok(sessionShowsRate(back.state))
    append(assistant(20, 'thinking', 1100, 'end_turn'))
    if (split) {
      scan()
      const first = read(20)
      assert.deepEqual(
        [first.state, first.tokensPerSecond, first.sessionTokens, first.elapsedSeconds],
        ['completed', 2600 / 17, 2800, 20],
      )
    }
    append(assistant(26, 'text', 1100, 'end_turn'))
    const ending = scan(force)
    // The 3 seconds of tool time count towards elapsed but not the average.
    for (const second of [26, 33, 57, 366]) {
      const s = read(second)
      assert.deepEqual(
        [s.state, s.tokensPerSecond, s.sessionTokens, s.elapsedSeconds],
        [second < 34 ? 'completed' : 'waiting', 2600 / 23, 2800, 26],
      )
      assert.ok(!sessionShowsRate(s.state))
    }
    assert.equal(store.all().length, 2)
    assert.deepEqual(ending.filter((edge) => edge.ended).map((edge) => edge.at - at), [26_000])
    assert.deepEqual(scan(true), [])
    assert.deepEqual(sessions(at + 386_000), [])
  })
}

for (const force of [false, true]) {
  for (const [reason, state] of [['end_turn', 'completed'], ['max_tokens', 'stopped']] as const) {
    test(`Claude ${force ? '手动刷新' : '普通扫描'}时同毫秒更正 ${reason} 不能延长本轮或吞掉下一轮`, (t) => {
      const { at, file, append, scan, sessions } = fixture(t, 'claude', 30_000)
      const write = (row: { timestamp: number }, second: number) => {
        append({ ...row, timestamp: new Date(row.timestamp).toISOString() })
        const written = new Date(at + second * 1000)
        utimesSync(file, written, written)
        scan(force && second >= 26)
        const [s] = sessions(written.getTime())
        return [s.state, s.tokensPerSecond, s.sessionTokens, s.elapsedSeconds, s.updatedAt - at]
      }
      const request = (second: number, id: string, output: number, stop: string) => {
        const row = block(at + second * 1000, id, stop === 'tool_use' ? 'tool_use' : 'text', stop)
        row.message.usage.output_tokens = output
        return row
      }
      write(start(at), 0)
      write(request(12, 'A', 1500, 'tool_use'), 12)
      write(result(at + 15_000), 15)
      assert.deepEqual(write(request(20, 'B', 1300, reason), 20), [state, 2800 / 17, 3000, 20, 20_000])
      // The log records the correction and the next turn several seconds late.
      const corrected = write(request(20, 'B', 1100, reason), 26)
      const next = write(start(at + 22_000), 27)
      const done = write(request(24, 'C', 200, 'end_turn'), 28)
      assert.deepEqual([corrected, next, done], [
        [state, 2600 / 17, 2800, 20, 20_000],
        ['thinking', null, 0, 0, 22_000],
        ['completed', 100, 300, 2, 24_000],
      ])
    })
  }
}

test('Claude 结束帧附规划模式仍待确认，模式与用量只发一条事件', (t) => {
  const { at, append, scan, sessions } = fixture(t, 'claude', 5_000)
  append(start(at))
  scan()
  append({ ...block(at + 2_000, 'a', 'text', 'end_turn'), permissionMode: 'plan' })
  const edges = scan(true)
  const [wait] = sessions(at + 2_000)
  assert.deepEqual([wait.state, wait.sessionTokens, wait.elapsedSeconds], ['awaiting', 500, 2])
  assert.deepEqual(edges.map((e) => [e.state, e.plan, !!e.sample]), [['completed', true, true]])
})

test('Claude 同批结束块只有首段带规划模式时，最后一段保留待确认', (t) => {
  const { at, append, scan, sessions } = fixture(t, 'claude', 5_000)
  append(
    start(at),
    { ...block(at + 1_000, 'a', 'thinking', 'end_turn'), permissionMode: 'plan' },
    block(at + 2_000, 'a', 'text', 'end_turn'),
  )
  scan()
  const [wait] = sessions(at + 2_000)
  assert.deepEqual([wait.state, wait.sessionTokens, wait.elapsedSeconds], ['awaiting', 500, 2])
})

test('Claude 结束钩子附默认模式不能重开已结束的轮次', (t) => {
  const { at, append, scan, sessions } = fixture(t, 'claude', 5_000)
  append(start(at), block(at + 2_000, 'a', 'text', 'end_turn'))
  scan()
  const done = sessions(at + 2_000)
  assert.equal(done[0].state, 'completed')
  append({ type: 'system', subtype: 'stop_hook_summary', timestamp: at + 3_000, permissionMode: 'default' })
  scan()
  assert.deepEqual(sessions(at + 3_000), done)
})

test('Codex 整段回答落盘 3.5 秒后继续显示本轮平均速度，结束才隐藏', (t) => {
  const { at, append, scan, sessions } = fixture(t, 'codex', 30_000)
  const event = (second: number, type: string, info?: object) => ({
    timestamp: at + second * 1000, type: 'event_msg', payload: { type, info },
  })
  const read = (ms: number) => sessions(at + ms)[0]
  append(event(0, 'task_started'))
  scan()
  assert.equal(read(10_000).tokensPerSecond, null)
  append({
    timestamp: at + 12_000, type: 'response_item', payload: { type: 'message', role: 'assistant' },
  })
  scan()
  assert.equal(read(12_000).tokensPerSecond, null)
  append(event(12, 'token_count', {
    total_token_usage: { input_tokens: 100, output_tokens: 1500, total_tokens: 1600 },
  }))
  scan()
  for (const ms of [12_000, 15_499, 15_500, 25_999]) {
    const s = read(ms)
    assert.equal(s.state, ms < 15_500 ? 'streaming' : 'thinking')
    assert.deepEqual([s.tokensPerSecond, s.sessionTokens], [125, 1600])
    assert.ok(sessionShowsRate(s.state))
  }
  append(event(26, 'task_complete'))
  scan()
  for (const ms of [26_000, 33_000, 57_000, 366_000]) {
    const s = read(ms)
    assert.equal(s.state, ms < 34_000 ? 'completed' : 'waiting')
    assert.deepEqual([s.tokensPerSecond, s.sessionTokens, s.elapsedSeconds], [125, 1600, 26])
    assert.ok(!sessionShowsRate(s.state))
  }
  assert.deepEqual(scan(true), [])
})

test('Claude 提问后思考，工具调用期间执行，出现正文才算生成，全程不丢状态', (t) => {
  const { at, append, scan, sessions } = fixture(t, 'claude', 55_000)
  const state = (ms: number) => sessions(at + ms).map((s) => s.state)
  append(start(at))
  scan()
  assert.deepEqual(state(24_999), ['thinking'])
  append(block(at + 20_000, 'a', 'thinking'))
  scan()
  assert.deepEqual(state(20_000), ['thinking'])
  append(block(at + 21_000, 'a', 'text'))
  scan()
  assert.deepEqual(state(21_000), ['streaming'])
  append(block(at + 22_000, 'a', 'tool_use', 'tool_use'))
  scan()
  assert.deepEqual(state(22_000), ['executing'])
  assert.deepEqual(state(22_000 + 599_999), ['executing'])
  append(result(at + 45_000))
  scan()
  assert.deepEqual(state(45_000 + 24_999), ['thinking'])
  const [waiting] = sessions(at + 45_000)
  assert.deepEqual([waiting.elapsedSeconds, waiting.sessionTokens], [45, 500])
  append(block(at + 48_000, 'b', 'thinking', 'end_turn'), block(at + 52_000, 'b', 'text', 'end_turn'))
  scan()
  const [done] = sessions(at + 52_000)
  assert.deepEqual(
    [done.state, done.elapsedSeconds, done.sessionTokens, done.activeUntil - at],
    ['completed', 52, 1000, 52_000],
  )
  assert.deepEqual(sessions(at + 59_999), [done])
  assert.deepEqual(sessions(at + 60_000), [{ ...done, state: 'waiting' }])
  assert.deepEqual(sessions(at + 411_999), [{ ...done, state: 'waiting' }])
  assert.deepEqual(sessions(at + 412_000), [])
  assert.deepEqual(scan(true), [])
})

test('Claude 并行工具按调用块计数，不论日志合并还是分行，全部返回前保持等待，返回后不残留', (t) => {
  const { at, append, scan, sessions } = fixture(t, 'claude', 55_000)
  const call = { type: 'tool_use', name: 'private' }
  const back = { type: 'tool_result', content: 'private-tool' }
  const window = (ms: number) => {
    scan()
    return sessions(at + ms).map((s) => [s.state, s.activeUntil - at])
  }
  const joined = block(at + 1000, 'a', 'tool_use', 'tool_use')
  append(start(at), { ...joined, message: { ...joined.message, content: [call, call, call] } })
  assert.deepEqual(window(1000), [['executing', 601_000]])
  append(result(at + 2000), result(at + 3000))
  assert.deepEqual(window(3000), [['executing', 603_000]])
  append(result(at + 4000))
  assert.deepEqual(window(4000), [['thinking', 29_000]])
  for (const ms of [6000, 6100, 6200]) append(block(at + ms, 'b', 'tool_use', 'tool_use'))
  append({ ...result(at + 9000), message: { role: 'user', content: [back, back, back] } })
  assert.deepEqual(window(9000), [['thinking', 34_000]])
  append(block(at + 12_000, 'c', 'text'))
  assert.deepEqual(window(12_000), [['streaming', 15_500]])
})

test('Claude 工具运行时间不计入 tok/s，长时间静默后同一轮的耗时和 Token 不归零', (t) => {
  const { at, append, scan, sessions } = fixture(t, 'claude', 55_000)
  append(start(at), block(at + 4000, 'a', 'tool_use', 'tool_use'))
  scan()
  assert.equal(sessions(at + 4000)[0].tokensPerSecond, 100)
  append(result(at + 44_000), block(at + 48_000, 'b', 'tool_use', 'tool_use'))
  scan()
  const [running] = sessions(at + 48_000)
  assert.deepEqual([running.tokensPerSecond, running.sessionTokens, running.elapsedSeconds], [100, 1000, 48])
})

test('Claude 子代理收尾和本地命令不改变主会话，提示类命令仍算提问', (t) => {
  const { at, append, scan, sessions, dir } = fixture(t)
  const command = (timestamp: number, content: string) => ({
    ...start(timestamp),
    message: { role: 'user', content },
  })
  append(
    command(at, '<command-name>/model</command-name>\n<command-args>private</command-args>'),
    command(at + 10, '<local-command-stdout>private</local-command-stdout>'),
  )
  assert.deepEqual(scan(), [])
  append(command(at + 100, '<command-message>private</command-message>\n<command-name>/init</command-name>'))
  scan()
  assert.equal(sessions(at + 100)[0].state, 'thinking')
  append(block(at + 200, 'a', 'tool_use', 'tool_use'))
  scan()
  mkdirSync(join(dir, 'private-id', 'subagents'), { recursive: true })
  writeFileSync(
    join(dir, 'private-id', 'subagents', 'agent-private.jsonl'),
    JSON.stringify({ ...block(at + 900, 'b', 'text', 'end_turn'), isSidechain: true, agentId: 'private' }) +
      '\n',
  )
  scan()
  const [parent] = sessions(at + 900)
  assert.deepEqual([parent.state, parent.sessionTokens], ['executing', 1000])
  assert.equal(sessions(at + 900).length, 1)
})

test('Gemini、Qwen、Kimi 的思考片段算思考，正文片段算生成，停写 3.5 秒结束', (t) => {
  for (const key of ['gemini', 'qwen', 'kimi'] as const) {
    const { at, append, scan, sessions } = fixture(t, key)
    const part = (ms: number, visible: boolean) => {
      const text = { type: visible ? 'text' : 'think', text: 'private-output', thought: !visible }
      return key === 'kimi'
        ? { time: at + ms, message: { type: 'ContentPart', payload: text } }
        : key === 'qwen'
          ? {
              timestamp: at + ms,
              type: 'assistant',
              sessionId: 'private-id',
              message: { role: 'model', parts: [text] },
            }
          : {
              timestamp: at + ms,
              type: 'gemini',
              sessionId: 'private-id',
              content: visible ? 'private-output' : '',
              thoughts: [{ subject: 'private' }],
            }
    }
    append(key === 'kimi' ? { time: at, message: { type: 'TurnBegin' } } : start(at))
    scan()
    assert.equal(sessions(at)[0].state, 'thinking')
    append(part(150, false))
    scan()
    assert.deepEqual(
      sessions(at + 25_149).map((s) => s.state),
      ['thinking'],
      key,
    )
    append(part(250, true))
    scan()
    assert.deepEqual(
      sessions(at + 3749).map((s) => s.state),
      ['streaming'],
      key,
    )
    assert.equal(sessions(at + 3750)[0].state, 'completed')
    assert.equal(sessions(at + 11_750)[0].state, 'waiting')
    assert.deepEqual(sessions(at + 363_750), [])
    assert.deepEqual(scan(true), [])
  }
})

test('Codex 新格式从真实长度的日志行识别回答，全链路为思考、生成、完成 8 秒、待命 6 分钟', (t) => {
  const { at, append, scan, sessions } = fixture(t, 'codex')
  const line = (ms: number, type: string, payload: object) => ({
    timestamp: new Date(at + ms).toISOString(),
    ordinal: 1234,
    type,
    payload,
  })
  append(
    line(0, 'event_msg', { type: 'task_started', turn_id: 'private', model_context_window: 272000 }),
    line(100, 'response_item', { type: 'reasoning', id: 'rs_' + 'a'.repeat(50), summary: [] }),
  )
  scan()
  assert.equal(sessions(at + 100)[0].state, 'thinking')
  append(
    line(500, 'response_item', {
      type: 'message',
      status: 'completed',
      id: 'msg_' + 'a'.repeat(50),
      role: 'assistant',
      content: [{ type: 'output_text', text: 'private-output' }],
      phase: 'final_answer',
    }),
  )
  scan()
  assert.equal(sessions(at + 500)[0].state, 'streaming')
  append(line(900, 'event_msg', { type: 'task_complete', last_agent_message: 'private-output' }))
  scan()
  const [done] = sessions(at + 900)
  assert.deepEqual([done.state, done.elapsedSeconds], ['completed', 0.9])
  assert.deepEqual(sessions(at + 8899), [done])
  assert.deepEqual(sessions(at + 8900), [{ ...done, state: 'waiting' }])
  assert.deepEqual(sessions(at + 360_899), [{ ...done, state: 'waiting' }])
  assert.deepEqual(sessions(at + 360_900), [])
})

test('Codex 半行结束信号等待完整落盘，工具执行中不套用输出停写 3.5 秒的超时', (t) => {
  const { at, append, scan, sessions, file } = fixture(t, 'codex')
  const event = (elapsed: number, type: string) => ({
    timestamp: at + elapsed,
    type: 'event_msg',
    payload: { type },
  })
  append(event(0, 'task_started'), event(100, 'exec_command_begin'), event(200, 'agent_message_delta'))
  scan()
  assert.equal(sessions(at + 4500)[0].state, 'executing')
  append(event(500, 'exec_command_end'), event(600, 'agent_message_delta'))
  scan()
  assert.equal(sessions(at + 600)[0].state, 'streaming')
  const frame = JSON.stringify(event(900, 'turn_aborted')) + '\n'
  appendFileSync(file, frame.slice(0, -3))
  assert.deepEqual(scan(), [])
  assert.equal(sessions(at + 900)[0].state, 'streaming')
  appendFileSync(file, frame.slice(-3))
  assert.equal(scan().length, 1)
  assert.equal(sessions(at + 900)[0].state, 'stopped')
  assert.deepEqual(scan(true), [])
})

test('Gemini 改写整份日志只接受新片段，历史输出不续期', (t) => {
  const { at, file, scan, sessions } = fixture(t, 'gemini')
  const messages: object[] = []
  const push = (record: object) => {
    messages.push(record)
    writeFileSync(file.slice(0, -1), JSON.stringify({ sessionId: 'private-id', messages }))
    return scan()
  }
  push(start(at))
  assert.equal(sessions(at)[0].state, 'thinking')
  push({ type: 'gemini', timestamp: at + 300, content: 'private-output' })
  assert.equal(sessions(at + 300)[0].state, 'streaming')
  assert.deepEqual(push({ type: 'info', timestamp: at + 600 }), [])
  assert.equal(sessions(at + 3800)[0].state, 'completed')
})

function syntheticWatcher(t: TestContext) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() })
  const listeners = new Set<() => void>()
  const mock = t.mock.method(fs, 'watch', (_dir: unknown, _options: unknown, fn: () => void) => {
    listeners.add(fn)
    return Object.assign(new EventEmitter(), { close: () => listeners.delete(fn) })
  })
  syncBuiltinESMExports()
  t.after(() => {
    mock.mock.restore()
    syncBuiltinESMExports()
  })
  return () => {
    for (const notify of [...listeners]) notify()
  }
}

test('Mac 提前探针与派发之间的写入不会丢失，合并窗口内只唤醒一次', (t) => {
  const { at, append, scan, sessions, dir } = fixture(t)
  const notify = syntheticWatcher(t)
  let wakes = 0,
    scans = 0
  const stop = watchSources(
    [{ key: 'claude', dir, enabled: true, exists: true, status: '' }],
    15,
    (_, hot) => {
      assert.equal(hot, undefined)
      scans++
      scan()
    },
    true,
    true,
    undefined,
    () => wakes++,
  )
  t.after(stop)
  // A stale notification produces a negative preflight, then real bytes land.
  notify()
  t.mock.timers.tick(60)
  append(start(at))
  notify()
  t.mock.timers.tick(19)
  assert.deepEqual([wakes, scans], [1, 0])
  t.mock.timers.tick(1)
  assert.deepEqual([wakes, scans, sessions(at)[0].state], [1, 1, 'thinking'])
  // Now a positive preflight must still read a last-moment terminal frame.
  append({ type: 'system', subtype: 'info', timestamp: at + 100 })
  notify()
  t.mock.timers.tick(160)
  append({ type: 'system', subtype: 'turn_duration', timestamp: at + 200 })
  notify()
  t.mock.timers.tick(19)
  assert.deepEqual([wakes, scans], [2, 1])
  t.mock.timers.tick(1)
  assert.deepEqual([wakes, scans, sessions(at + 200)[0].state], [2, 2, 'completed'])
})

test('Mac 定时检查与实时通知同时发现结束帧时保留优先顺序，且只扫描一次', (t) => {
  const { append, file, dir } = fixture(t)
  const notify = syntheticWatcher(t)
  for (let i = 0; i < 127; i++) {
    const old = join(dir, i + '.jsonl')
    writeFileSync(old, '{}\n')
    utimesSync(old, 1, 1)
  }
  const batches: (number[] | undefined)[] = []
  const stop = watchSources(
    [{ key: 'claude', dir, enabled: true, exists: true, status: '' }],
    15,
    (_, hot) => batches.push(hot?.get('claude')),
    true,
    true,
  )
  t.after(stop)
  t.mock.timers.tick(14940)
  append({ type: 'system', subtype: 'turn_duration', timestamp: Date.now() })
  notify()
  t.mock.timers.tick(48)
  t.mock.timers.tick(12)
  t.mock.timers.tick(20)
  assert.deepEqual(batches, [[files('claude', dir).indexOf(file)]])
})

test('Claude 手动核对恰逢新结束帧时只发送新帧，重扫不会再次激活', (t) => {
  const { at, append, scan, sessions } = fixture(t)
  append(start(at))
  scan()
  assert.equal(sessions(at)[0].state, 'thinking')
  append({ type: 'system', subtype: 'turn_duration', timestamp: at + 300 })
  assert.deepEqual(
    scan(true).map((e) => e.state),
    ['completed'],
  )
  assert.equal(sessions(at + 300)[0].state, 'completed')
  assert.deepEqual(scan(true), [])
  assert.deepEqual(scan(), [])
})

for (const key of ['claude', 'codex'] as const) {
  test(key + ' 大目录仅传顺序编号，先提交活跃文件并发送一次，索引失配仍扫描剩余日志', (t) => {
    const { at, append, file, dir, store } = fixture(t, key)
    const src = { key, dir, enabled: true, exists: true, status: '' }
    const sources = () => [src]
    const worker = new LocalActivity(at - 1)
    for (let i = 0; i < 127; i++) {
      const old = join(dir, i + '.jsonl')
      writeFileSync(old, '{}\n')
      utimesSync(old, 1, 1)
    }
    const notify = syntheticWatcher(t)
    let early: unknown
    const stop = watchSources(
      sources(),
      15,
      (keys, hot) => {
        assert.deepEqual(hot?.get(key), [files(key, dir).indexOf(file)])
        scanAll({ ...store, sources }, false, keys, worker, hot, () => {
          early = [
            worker.drain().map((e) => e.state),
            store.db.isTransaction,
            store.version(),
            store.db.prepare('SELECT count(*) AS n FROM cursors').get()?.n,
          ]
        })
      },
      true,
      true,
    )
    t.after(stop)
    if (key === 'claude') {
      append({
        type: 'assistant',
        sessionId: 'private-id',
        timestamp: at,
        message: {
          id: 'private-message',
          stop_reason: 'end_turn',
          usage: { input_tokens: 10, output_tokens: 3 },
        },
      })
    } else {
      append({
        timestamp: at,
        type: 'event_msg',
        payload: {
          type: 'token_count',
          info: { last_token_usage: { input_tokens: 10, output_tokens: 3, total_tokens: 13 } },
        },
      })
    }
    notify()
    t.mock.timers.tick(80)
    assert.deepEqual(early, [[key === 'claude' ? 'completed' : 'streaming'], false, 1, 1])
    assert.deepEqual(worker.events(), [])
    assert.equal(store.get('sync:' + key, { files: 0 }).files, 128)
    // The file list may change after preflight. Invalid or stale positions
    // can affect priority only, never skip a newly inserted record.
    const stale = files(key, dir).indexOf(join(dir, '1.jsonl'))
    append(
      key === 'claude'
        ? { type: 'user', timestamp: at + 100, isApiErrorMessage: true }
        : { timestamp: at + 100, type: 'event_msg', payload: { type: 'turn_aborted' } },
    )
    let publications = 0
    scanSource(store, src, false, undefined, worker, [stale, stale, -1, 129, 0.5], () => publications++)
    assert.equal(publications, 1)
    assert.deepEqual(
      worker.drain().map((e) => e.state),
      ['stopped'],
    )
    assert.equal(store.version(), 1)
  })
}

test('Claude Plan 和工具确认独立于普通完成，等待冻结计时，审批后恢复未返回的工具', (t) => {
  const { at, append, scan, sessions } = fixture(t, 'claude', 50_000)
  const event = (ms: number, d: object) => {
    append({ ...d, timestamp: at + ms, sessionId: 'private-id' })
    scan()
    return sessions(at + ms)[0]
  }
  const call = (name: string, id: string) => ({
    type: 'assistant',
    message: { content: [{ type: 'tool_use', id, name, input: { name: 'private' } }] },
  })
  const reply = (tool_use_id: string) => ({
    type: 'user',
    message: { content: [{ type: 'tool_result', tool_use_id, content: 'private' }] },
  })
  assert.equal(event(0, { ...start(at), permissionMode: 'plan' }).state, 'planning')
  assert.equal(event(100, call('Bash', 'private-a')).state, 'executing')
  assert.equal(event(200, call('AskUserQuestion', 'private-b')).state, 'awaiting')
  assert.equal(event(300, reply('private-unknown')).state, 'awaiting')
  assert.equal(event(20_200, reply('private-b')).state, 'executing')
  const back = event(20_400, reply('private-a'))
  assert.equal(back.state, 'planning')
  assert.equal(back.elapsedSeconds, 0.4)
  const wait = event(21_000, { type: 'assistant', message: { stop_reason: 'end_turn' } })
  assert.equal(wait.state, 'awaiting')
  assert.equal(wait.activeUntil, at + 21_000)
  assert.equal(wait.leaseUntil, at + 381_000)
  assert.equal(wait.elapsedSeconds, 1)
  event(21_100, { type: 'system', subtype: 'stop_hook_summary' })
  assert.deepEqual(sessions(at + 380_999), [wait])
  assert.deepEqual(sessions(at + 381_000), [])
  assert.deepEqual(scan(true), [])
})

test('Claude 规划工具、模式切换、压缩和中断仅识别结构化控制信号', (t) => {
  const { at, append, scan, sessions } = fixture(t)
  const step = (ms: number, d: object, expected: string) => {
    append({ ...d, timestamp: at + ms, sessionId: 'private-id' })
    scan()
    const [s] = sessions(at + ms)
    assert.equal(s.state, expected)
    return s
  }
  step(0, start(at), 'thinking')
  step(50, { type: 'mode', mode: 'plan' }, 'planning')
  step(100, { type: 'system', subtype: 'turn_duration' }, 'awaiting')
  step(120, { ...start(at), permissionMode: 'default' }, 'thinking')
  step(
    200,
    { type: 'assistant', message: { content: [{ type: 'tool_use', name: 'EnterPlanMode' }] } },
    'planning',
  )
  step(220, result(at), 'planning')
  step(
    300,
    { type: 'assistant', message: { content: [{ type: 'tool_use', name: 'ExitPlanMode' }] } },
    'awaiting',
  )
  step(340, { type: 'user', message: { content: '[Request interrupted by user]' } }, 'stopped')
  for (const [index, command] of ['compact', 'autocompact'].entries()) {
    const ms = 400 + index * 300
    const compact = step(
      ms,
      { type: 'user', message: { content: '<command-name>/' + command + '</command-name> private' } },
      'compacting',
    )
    assert.equal(compact.activeUntil, at + ms + 45_000)
    step(
      ms + 50,
      index ? { type: 'user', isCompactSummary: true } : { type: 'system', subtype: 'compact_boundary' },
      'completed',
    )
  }
  step(
    1100,
    { type: 'user', message: { content: 'private <command-name>/compact</command-name> AskUserQuestion' } },
    'thinking',
  )
})

test('Codex 规划完成不跳绿勾，长参数后面的 call_id 也能正确配对，压缩四秒后继续思考', (t) => {
  const { at, append, scan, sessions } = fixture(t, 'codex', 35_000)
  const run = (ms: number, type: string, payload: object) => {
    append({ timestamp: at + ms, type, payload })
    scan()
    return sessions(at + ms)[0].state
  }
  const event = (ms: number, type: string) => run(ms, 'event_msg', { type })
  const item = (ms: number, type: string, name?: string, call_id?: string) =>
    run(ms, 'response_item', { type, name, arguments: 'private'.repeat(1000), call_id })
  event(0, 'task_started')
  assert.equal(run(20, 'turn_context', { collaboration_mode: { mode: 'plan' } }), 'planning')
  assert.equal(item(40, 'reasoning'), 'planning')
  assert.equal(item(80, 'function_call', 'shell', 'private-shell'), 'executing')
  assert.equal(item(90, 'function_call', 'request_user_input_async', 'private-ask'), 'awaiting')
  assert.equal(item(110, 'function_call_output', undefined, 'private-shell'), 'awaiting')
  assert.equal(item(120, 'function_call_output', undefined, 'private-ask'), 'planning')
  assert.equal(event(200, 'task_complete'), 'awaiting')
  assert.equal(sessions(at + 8200)[0].elapsedSeconds, 0.17)
  assert.equal(event(8300, 'task_started'), 'thinking')
  for (const [ms, type] of [
    [8400, 'exec_approval_request'],
    [8500, 'apply_patch_approval_request'],
    [8600, 'request_user_input'],
  ] as const) {
    assert.equal(event(ms, type), 'awaiting')
    assert.equal(event(ms + 20, 'agent_reasoning'), 'thinking')
  }
  assert.equal(run(9000, 'compacted', {}), 'compacting')
  assert.equal(item(9100, 'compaction'), 'compacting')
  assert.equal(event(9200, 'context_compacted'), 'compacting')
  assert.equal(sessions(at + 13_199)[0].state, 'compacting')
  assert.equal(sessions(at + 13_200)[0].state, 'thinking')
  assert.equal(event(14_000, 'turn_complete'), 'completed')
  assert.equal(event(14_200, 'turn_started'), 'thinking')
  assert.equal(item(14_500, 'custom_tool_call', 'update_plan', 'private-plan'), 'planning')
  assert.equal(item(14_600, 'custom_tool_call_output', undefined, 'private-plan'), 'planning')
  assert.equal(event(14_700, 'turn_complete'), 'completed')
})

test('Kimi 工具、审批和压缩在独立扫描间正确配对', (t) => {
  const { at, append, scan, sessions } = fixture(t, 'kimi')
  function send(ms: number, type: string, payload: object = {}) {
    append({ time: at + ms, message: { type, payload } })
    scan()
    return sessions(at + ms)[0].state
  }
  assert.equal(send(0, 'TurnBegin'), 'thinking')
  assert.equal(
    send(100, 'ToolCall', { id: 'private', function: { name: 'shell', arguments: 'private' } }),
    'executing',
  )
  assert.equal(send(120, 'ApprovalRequest', { id: 'private-a' }), 'awaiting')
  assert.equal(send(200, 'ApprovalRequest', { id: 'private-b' }), 'awaiting')
  assert.equal(send(300, 'ApprovalResponse', { request_id: 'private-unknown' }), 'awaiting')
  assert.equal(send(400, 'ApprovalResponse', { request_id: 'private-b' }), 'awaiting')
  assert.equal(send(500, 'ApprovalResponse', { request_id: 'private-a' }), 'executing')
  assert.equal(send(520, 'ToolResult', { tool_call_id: 'private' }), 'thinking')
  assert.equal(send(600, 'CompactionBegin'), 'compacting')
  assert.equal(send(800, 'CompactionEnd'), 'thinking')
  assert.equal(send(900, 'TurnEnd'), 'completed')
})

for (const key of ['gemini', 'qwen'] as const) {
  test(key + ' 跨格式调用，规划和待确认不被普通工具或推理覆盖', (t) => {
    const { at, append, scan, sessions } = fixture(t, key)
    const send = (ms: number, d: object) => {
      append({
        type: key === 'gemini' ? 'gemini' : 'assistant',
        sessionId: 'private-id',
        timestamp: at + ms,
        ...d,
      })
      scan()
      return sessions(at + ms)[0].state
    }
    assert.equal(send(0, start(at)), 'thinking')
    assert.equal(
      send(10, { toolCalls: [{ name: 'mcp__private__update_plan', id: 'private-plan' }] }),
      'planning',
    )
    assert.equal(
      send(50, { type: 'user', content: [{ functionResponse: { id: 'private-plan' } }] }),
      'planning',
    )
    assert.equal(
      send(100, { message: { parts: [{ functionCall: { name: 'shell', id: 'private-tool' } }] } }),
      'executing',
    )
    assert.equal(
      send(150, { content: [{ type: 'tool_use', name: 'ask_user_question', id: 'private-ask' }] }),
      'awaiting',
    )
    assert.equal(
      send(200, { type: 'user', message: { parts: [{ functionResponse: { id: 'private-tool' } }] } }),
      'awaiting',
    )
    assert.equal(
      send(700, { type: 'user', content: [{ type: 'tool_result', tool_use_id: 'private-ask' }] }),
      'planning',
    )
    assert.equal(send(800, { content: [{ type: 'text', text: 'private' }] }), 'streaming')
    assert.equal(sessions(at + 4300)[0].state, 'completed')
  })
}

test('Gemini 原地更新工具结果，时间戳和用量未变也解除等待，重读不续期', (t) => {
  const { file, at, scan, sessions } = fixture(t, 'gemini', 10000)
  const doc = file.slice(0, -1)
  function write(ms: number, status: string) {
    writeFileSync(
      doc,
      JSON.stringify({
        sessionId: 'private-id',
        messages: [
          start(at),
          {
            type: 'gemini',
            timestamp: at + 100,
            id: 'private-message',
            toolCalls: [{ id: 'private-tool', name: 'ask_user', status }],
          },
        ],
      }),
    )
    utimesSync(doc, (at + ms) / 1000, (at + ms) / 1000)
    return scan()
  }
  write(200, 'executing')
  assert.equal(sessions(at + 200)[0].state, 'awaiting')
  write(5000, 'success')
  assert.equal(sessions(at + 5000)[0].state, 'thinking')
  assert.equal(sessions(at + 5000)[0].elapsedSeconds, 0.1)
  assert.deepEqual(write(7000, 'success'), [])
  assert.deepEqual(scan(true), [])
})

test('Claude 独立模式帧跨用户帧保留，ExitPlanMode 返回后不再等待第二次确认', (t) => {
  const { at, append, scan, sessions } = fixture(t)
  append({ type: 'mode', mode: 'plan', timestamp: at, sessionId: 'private-id' }, start(at + 20))
  scan()
  assert.equal(sessions(at + 20)[0].state, 'planning')
  append({
    type: 'assistant',
    timestamp: at + 30,
    message: { content: [{ type: 'tool_use', id: 'private-tool', name: 'ExitPlanMode' }] },
  })
  scan()
  assert.equal(sessions(at + 30)[0].state, 'awaiting')
  append(
    {
      type: 'user',
      timestamp: at + 40,
      message: { content: [{ type: 'tool_result', tool_use_id: 'private-tool' }] },
    },
    { type: 'system', subtype: 'turn_duration', timestamp: at + 50 },
  )
  scan()
  assert.equal(sessions(at + 50)[0].state, 'completed')
})

test('Codex 审批后同一 call_id 开始执行，只匹配一次结果', (t) => {
  const { at, append, scan, sessions } = fixture(t, 'codex')
  function step(ms: number, type: string, event: string) {
    append({
      timestamp: at + ms,
      type,
      payload: { type: event, call_id: 'private-id', name: 'exec_command' },
    })
    scan()
    return sessions(at + ms)[0].state
  }
  assert.equal(step(0, 'event_msg', 'task_started'), 'thinking')
  assert.equal(step(40, 'response_item', 'function_call'), 'executing')
  assert.equal(step(100, 'event_msg', 'exec_approval_request'), 'awaiting')
  assert.equal(step(500, 'event_msg', 'exec_command_begin'), 'executing')
  assert.equal(step(600, 'event_msg', 'exec_command_end'), 'thinking')
  assert.equal(step(700, 'response_item', 'function_call_output'), 'thinking')
})

test('Codex 手动核对碰到同毫秒追加的审批或结束帧，只发送新帧', (t) => {
  const { at, append, scan, sessions } = fixture(t, 'codex')
  const event = (type: string, ms = 0) => append({ timestamp: at + ms, type: 'event_msg', payload: { type } })
  event('task_started')
  scan()
  assert.equal(sessions(at)[0].state, 'thinking')
  event('exec_approval_request')
  assert.deepEqual(
    scan(true).map((e) => e.state),
    ['awaiting'],
  )
  assert.equal(sessions(at)[0].state, 'awaiting')
  assert.deepEqual(scan(true), [])
  event('turn_aborted', 100)
  assert.deepEqual(
    scan(true).map((e) => e.state),
    ['stopped'],
  )
  assert.equal(sessions(at + 100)[0].state, 'stopped')
  assert.deepEqual(scan(), [])
})

test('Codex 跨扫描并发审批只由对应的响应、执行或工具结果解除', (t) => {
  const { at, append, scan, sessions } = fixture(t, 'codex', 30000)
  function step(ms: number, event: string, call_id?: string) {
    const type = event.startsWith('function_') ? 'response_item' : 'event_msg'
    append({ timestamp: at + ms, type, payload: { type: event, call_id, name: 'exec_command' } })
    scan()
    return sessions(at + ms)[0]
  }
  step(0, 'task_started')
  step(300, 'function_call', 'private-a')
  step(450, 'function_call', 'private-b')
  const waiting = step(1000, 'exec_approval_request', 'private-a')
  assert.equal(waiting.state, 'awaiting')
  step(3500, 'function_call_output', 'private-b')
  const later = sessions(at + 9000)[0]
  assert.deepEqual([later.state, later.elapsedSeconds], ['awaiting', waiting.elapsedSeconds])
  assert.equal(step(9100, 'exec_approval_response', 'private-b').state, 'awaiting')
  assert.equal(step(9200, 'exec_command_begin', 'private-a').state, 'executing')
  assert.equal(step(9500, 'exec_command_end', 'private-a').state, 'thinking')
  step(10000, 'function_call', 'private-c')
  step(10100, 'apply_patch_approval_request', 'private-c')
  step(10200, 'exec_approval_request', 'private-d')
  assert.equal(step(10300, 'apply_patch_approval_response', 'private-c').state, 'awaiting')
  assert.equal(step(10400, 'function_call_output', 'private-c').state, 'awaiting')
  assert.equal(step(10500, 'exec_approval_response', 'private-d').state, 'thinking')
  step(11000, 'function_call', 'private-e')
  step(11100, 'exec_approval_request', 'private-e')
  assert.equal(step(11300, 'function_call_output', 'private-e').state, 'thinking')
  assert.equal(step(11400, 'task_complete').state, 'completed')
})
