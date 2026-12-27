import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import fs, { appendFileSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { EventEmitter } from 'node:events'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { LocalActivity } from '../server/activity'
import { files, scanAll, scanSource } from '../server/scan'
import { openStore } from '../server/store'
import { watchSources } from '../server/watch'

function fixture(t: TestContext, key: 'claude' | 'codex' | 'gemini' | 'qwen' | 'kimi' = 'claude') {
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
  const at = Date.now() - 1500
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

test('Gemini、Qwen、Kimi 无用量的输出片段也按写入心跳从思考到流式，静默 3.2 秒结束', (t) => {
  for (const key of ['gemini', 'qwen', 'kimi'] as const) {
    const { at, append, scan, sessions } = fixture(t, key)
    append(key === 'kimi' ? { time: at, message: { type: 'TurnBegin' } } : start(at))
    scan()
    assert.equal(sessions(at)[0].state, 'thinking')
    append(
      key === 'kimi'
        ? { time: at + 250, message: { type: 'ContentPart' } }
        : { timestamp: at + 250, type: key === 'qwen' ? 'assistant' : 'gemini', sessionId: 'private-id' },
    )
    scan()
    assert.deepEqual(
      sessions(at + 3449).map((s) => s.state),
      ['streaming'],
    )
    assert.equal(sessions(at + 3450)[0].state, 'completed')
    assert.equal(sessions(at + 11_450)[0].state, 'waiting')
    assert.deepEqual(sessions(at + 363_450), [])
    assert.deepEqual(scan(true), [])
  }
})

test('Codex 半行结束信号等待完整落盘，工具执行中不套用流式 3.2 秒超时', (t) => {
  const { at, append, scan, sessions, file } = fixture(t, 'codex')
  const event = (elapsed: number, type: string) => ({
    timestamp: at + elapsed,
    type: 'event_msg',
    payload: { type },
  })
  append(event(0, 'task_started'), event(100, 'exec_command_begin'), event(200, 'agent_message_delta'))
  scan()
  assert.equal(sessions(at + 4500)[0].state, 'thinking')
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
  push({ type: 'gemini', timestamp: at + 300 })
  assert.equal(sessions(at + 300)[0].state, 'streaming')
  assert.deepEqual(push({ type: 'info', timestamp: at + 600 }), [])
  assert.equal(sessions(at + 3500)[0].state, 'completed')
})

function syntheticWatcher(t: TestContext) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() })
  const listener = new EventEmitter()
  const mock = t.mock.method(fs, 'watch', (_dir: unknown, _options: unknown, fn: () => void) => {
    listener.on('change', fn)
    return Object.assign(listener, { close: () => listener.removeAllListeners() })
  })
  syncBuiltinESMExports()
  t.after(() => {
    mock.mock.restore()
    syncBuiltinESMExports()
  })
  return () => listener.emit('change', 'change', 'private-file.jsonl')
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
