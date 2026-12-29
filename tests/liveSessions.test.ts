import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { LocalActivity } from '../server/activity'
import { anon, normalize } from '../server/parse'
import { scanSource } from '../server/scan'
import { openStore } from '../server/store'

const enabled = () => true
const line = (value: unknown) => JSON.stringify(value) + '\n'
function fixture(t: TestContext, key: 'gemini' | 'claude' | 'codex', detailed = true) {
  const root = mkdtempSync(join(tmpdir(), 'argus-live-'))
  const store = openStore(join(root, 'db'))
  const dir = join(root, 'logs')
  const folder = key === 'gemini' ? join(dir, 'private-project', 'chats') : dir
  mkdirSync(folder, { recursive: true })
  t.after(() => {
    store.db.close()
    rmSync(root, { recursive: true, force: true })
  })
  const file = join(folder, 'private-path.jsonl')
  const now = Date.now()
  const main = new LocalActivity(now - 10_000, detailed)
  function scan(force = false) {
    const worker = new LocalActivity(main.since, detailed)
    scanSource(store, { key, dir, enabled: true, exists: true, status: '' }, force, undefined, worker)
    const edges = structuredClone(worker.events())
    assert.doesNotMatch(JSON.stringify(edges), /private|\.jsonl|content|message|account/)
    for (const edge of edges) main.record(edge)
    return edges
  }
  return { now, main, file, scan, store }
}

test('Codex 跨扫描计时，批内按事件时序合并，计数去重，降温后保留本轮速度', (t) => {
  const { now, main, scan, file } = fixture(t, 'codex')
  const event = (at: number, type: string, total?: number) =>
    line({
      timestamp: at,
      type: 'event_msg',
      payload: {
        type,
        info: total
          ? {
              total_token_usage: {
                input_tokens: 100,
                output_tokens: total - 100,
                reasoning_output_tokens: 10,
                total_tokens: total,
              },
            }
          : undefined,
        last_agent_message: 'private-output',
      },
    })
  writeFileSync(
    file,
    line({ type: 'session_meta', payload: { id: 'private-session', cwd: 'private-path' } }) +
      line({ type: 'turn_context', payload: { model: 'gpt-5.4' } }) +
      event(now - 8000, 'task_started'),
  )
  scan()
  assert.equal(main.liveSessions(enabled, now - 8000)[0].state, 'thinking')
  // Project metadata is only exposed to the local Mac dashboard, not the bar.
  assert.equal(main.liveSessions(enabled, now - 8000, true)[0].project, anon('private-path'))
  assert.ok(!('project' in main.liveSessions(enabled, now - 8000)[0]))
  appendFileSync(file, event(now - 6000, 'token_count', 140) + event(now - 5000, 'token_count', 140))
  scan()
  assert.equal(main.snapshot(enabled, now - 5000).length, 1)
  const streaming = main.liveSessions(enabled, now - 5000)[0]
  assert.match(streaming.sessionKey, /^[a-f0-9-]{36}$/)
  assert.deepEqual(streaming, {
    sessionKey: streaming.sessionKey,
    provider: 'Codex',
    model: 'gpt-5.4',
    state: 'streaming',
    tokensPerSecond: 20,
    sessionTokens: 140,
    elapsedSeconds: 2,
    updatedAt: now - 6000,
    activeUntil: now - 2500,
    leaseUntil: now + 357_500,
    until: now - 2500,
  })
  appendFileSync(file, event(now - 3000, 'token_count', 170) + event(now - 1000, 'turn_complete'))
  scan()
  const [done] = main.liveSessions(enabled, now)
  assert.equal(done.state, 'completed')
  // 40 in the first two seconds, then 30 in three. No tokens during the closing delay.
  assert.equal(done.tokensPerSecond, (40 + 30) / (2 + 3))
  assert.equal(done.sessionTokens, 170)
  assert.equal(done.elapsedSeconds, 7)
  assert.deepEqual(main.snapshot(enabled, now), [])
  assert.equal(done.sessionKey, streaming.sessionKey)
  assert.deepEqual(main.liveSessions(enabled, now + 6999), [done])
  assert.deepEqual(main.liveSessions(enabled, now + 7000), [{ ...done, state: 'waiting' }])
  assert.deepEqual(main.liveSessions(enabled, now + 359_000), [])
})

test('Claude stop_reason 和同一消息的后续结束标记，强制重扫不唤醒', (t) => {
  const { now, main, scan, file } = fixture(t, 'claude')
  const row = (at: number, id: string, stop?: string) =>
    line({
      timestamp: at,
      type: 'assistant',
      sessionId: 'private-session',
      requestId: id,
      message: {
        id,
        model: 'claude-opus-4',
        usage: { input_tokens: 100, output_tokens: 16 },
        stop_reason: stop,
        content: 'private-data',
      },
    })
  writeFileSync(file, row(now - 5000, 'private-a', 'tool_use'))
  scan()
  assert.equal(main.liveSessions(enabled, now - 5000)[0].state, 'thinking')
  appendFileSync(file, row(now - 3000, 'private-b'))
  scan()
  assert.equal(main.liveSessions(enabled, now - 3000)[0].state, 'streaming')
  appendFileSync(file, row(now - 1000, 'private-b', 'end_turn'))
  scan()
  const [done] = main.liveSessions(enabled, now)
  assert.equal(done.state, 'completed')
  assert.equal(done.sessionTokens, 232)
  // No clock for the first sample. Request b took four seconds, including its last block.
  assert.equal(done.tokensPerSecond, 16 / 4)
  assert.deepEqual(scan(true), [])
  appendFileSync(file, row(now, 'private-c', 'max_tokens'))
  scan()
  assert.equal(main.liveSessions(enabled, now)[0].state, 'stopped')
})

test('Gemini 旧消息更正按文件修改时间刷新，速度只算输出及思考增量，不改账本时间', (t) => {
  const { now, main, file, scan, store } = fixture(t, 'gemini')
  const initial = now - 150000
  const row = (output: number, thoughts: number) =>
    line({
      id: 'private-id',
      sessionId: 'private-session',
      timestamp: initial,
      type: 'gemini',
      model: 'gemini-pro-agent',
      tokens: { input: 100, output, thoughts, total: 100 + output + thoughts },
      content: 'private-prompt',
    })
  writeFileSync(file, row(3, 2))
  assert.deepEqual(scan(), [])
  appendFileSync(file, row(10, 5))
  const first = new Date(now - 3000)
  utimesSync(file, first, first)
  scan()
  const [start] = main.liveSessions(enabled, now)
  assert.ok(Math.abs(start.updatedAt - first.getTime()) <= 1)
  assert.equal(start.sessionTokens, 115)
  assert.equal(start.model, 'gemini-pro-agent')
  assert.equal(start.tokensPerSecond, null)
  appendFileSync(file, row(26, 9))
  const second = new Date(now - 1000)
  utimesSync(file, second, second)
  scan()
  const [next] = main.liveSessions(enabled, now)
  assert.equal(next.sessionTokens, 135)
  assert.ok(Math.abs(next.tokensPerSecond! - 10) < 0.01)
  assert.equal(store.all()[0].timestamp, initial)
  appendFileSync(file, row(26, 9))
  assert.deepEqual(scan(), [])
  assert.deepEqual(main.liveSessions(enabled, now), [next])
})

test('ZCode 与 OpenCode 使用实际耗时，短采样不显示速度，不重复计算 reasoning', () => {
  const now = Date.now(),
    main = new LocalActivity(now - 10000)
  const zcode = normalize(
    'zcode',
    {
      type: 'model_io',
      sessionId: 'z',
      completedAt: now - 100,
      durationMs: 2000,
      response: { usage: { inputTokens: 20, outputTokens: 30, reasoningTokens: 10, totalTokens: 60 } },
    },
    {},
    'local',
  ).row!
  const open = normalize(
    'opencode',
    {
      role: 'assistant',
      sessionID: 'o',
      created: new Date(now - 2500).toISOString(),
      completed: new Date(now - 500).toISOString(),
      tokens: { input: 20, output: 30, reasoning: 10, total: 60 },
    },
    {},
    'local',
  ).row!
  main.committed(zcode)
  main.committed(open)
  main.committed({ ...open, session: 'other', duration: 199, model: '/private/path' })
  const sessions = main.liveSessions(enabled, now)
  assert.deepEqual(
    sessions.map((s) => [s.model, s.state, s.elapsedSeconds, s.tokensPerSecond]),
    [
      ['', 'completed', 2, 20],
      ['', 'completed', 2, 20],
      ['', 'completed', 0.199, null],
    ],
  )
  assert.equal(main.snapshot(enabled, now).length, 2)
})

test('无用量的会话变动只能刷新状态，停止、超时、关闭和清除均生效', () => {
  const now = Date.now(),
    main = new LocalActivity(now - 10000)
  main.codex(
    'private-session',
    line({ timestamp: now - 1000, type: 'event_msg', payload: { type: 'turn_started' } }),
  )
  main.codex(
    'private-session',
    line({ timestamp: now, type: 'event_msg', payload: { type: 'turn_aborted' } }),
  )
  main.record({ key: 'gemini', session: 'private-session', state: 'thinking', ended: false, at: now - 100 })
  const [codex, gemini] = main.liveSessions(enabled, now)
  assert.equal(codex.state, 'stopped')
  assert.equal(gemini.tokensPerSecond, null)
  assert.equal(gemini.sessionTokens, 0)
  assert.deepEqual(
    main.liveSessions((k) => k !== 'codex', now),
    [gemini],
  )
  const [timeout] = main.liveSessions(enabled, now + 24_900)
  assert.deepEqual(
    [timeout.state, timeout.updatedAt, timeout.elapsedSeconds, timeout.until],
    ['completed', now + 24_900, 25, now + 384_900],
  )
  assert.deepEqual(main.liveSessions(enabled, now + 27_100), [timeout])
  assert.equal(main.snapshot(enabled, now + 27_100).length, 1)
  assert.deepEqual(main.snapshot(enabled, now + 60000), [])
  assert.deepEqual(main.liveSessions(enabled, now + 60000), [{ ...timeout, state: 'waiting' }])
  main.clear('gemini')
  main.record({ key: 'kimi', session: 'private-id', ended: false, at: now })
  main.clear('kimi')
  assert.deepEqual(main.liveSessions(enabled, now), [])
})

test('不传提示词、未知模型别名或原始标识；高频变化和重传不虚增 Token', () => {
  const now = Date.now()
  const worker = new LocalActivity(now - 10000)
  const row = normalize(
    'qwen',
    {
      type: 'assistant',
      id: 'private-request',
      sessionId: 'private-session',
      timestamp: now - 3000,
      model: 'private-prompt',
      tokens: { input: 10, output: 2, total: 12 },
    },
    {},
    'private-device',
  ).row!
  for (const [index, model] of [
    'private-prompt',
    'gpt-private-prompt',
    '/private/path',
    'gemini-3 private prompt',
    'qwen3-coder',
  ].entries()) {
    worker.committed({
      ...row,
      id: 'private-row-' + index,
      session: 'private-session',
      model,
      timestamp: row.timestamp + index * 30,
    })
  }
  const edges = worker.events()
  assert.doesNotMatch(JSON.stringify(edges), /private|prompt|device/)
  const main = new LocalActivity(worker.since)
  for (const edge of edges) main.record(edge)
  const [initial] = main.liveSessions(enabled, now)
  assert.equal(initial.model, 'qwen3-coder')
  assert.equal(initial.sessionTokens, 60)
  assert.equal(initial.tokensPerSecond, null)
  for (const edge of edges) main.record(edge)
  assert.deepEqual(main.liveSessions(enabled, now), [initial])
  main.committed({ ...row, id: 'last', session: 'private-session', timestamp: row.timestamp + 250 })
  assert.equal(main.liveSessions(enabled, now)[0].tokensPerSecond, 40)
})

test('Claude 等待首段输出、同请求增量、原样重传及重扫，账本保持原有一次请求', (t) => {
  const { now, main, scan, file, store } = fixture(t, 'claude')
  const start = line({
    type: 'user',
    timestamp: now - 9000,
    sessionId: 'private-session',
    cwd: 'private-claude-project',
    uuid: 'private-turn',
    message: { role: 'user', content: 'private-prompt' },
  })
  writeFileSync(file, start.slice(0, -5))
  assert.deepEqual(scan(), [])
  appendFileSync(file, start.slice(-5))
  scan()
  const [waiting] = main.liveSessions(enabled, now - 8500)
  assert.equal(main.liveSessions(enabled, now - 8500, true)[0].project, anon('private-claude-project'))
  assert.equal(waiting.project, undefined)
  assert.equal(waiting.state, 'thinking')
  assert.equal(waiting.tokensPerSecond, null)
  assert.equal(waiting.sessionTokens, 0)
  assert.equal(store.all().length, 0)
  const row = (output: number, timestamp: number, stop_reason?: string) =>
    line({
      type: 'assistant',
      timestamp,
      requestId: 'private-request',
      sessionId: 'private-session',
      message: {
        id: 'private-id',
        model: 'claude-sonnet-4',
        usage: { input_tokens: 50, output_tokens: output },
        stop_reason,
        content: 'private-output',
      },
    })
  appendFileSync(file, row(20, now - 7000))
  scan()
  const [first] = main.liveSessions(enabled, now - 7000)
  assert.deepEqual([first.state, first.sessionTokens, first.tokensPerSecond], ['streaming', 70, 10])
  const usage = store.all()
  appendFileSync(file, row(60, now - 5000))
  scan()
  const [second] = main.liveSessions(enabled, now - 5000)
  assert.deepEqual([second.sessionTokens, second.tokensPerSecond], [110, 60 / 4])
  appendFileSync(file, row(60, now - 5000))
  assert.deepEqual(scan(), [])
  assert.deepEqual(main.liveSessions(enabled, now - 1501), [second])
  assert.equal(main.liveSessions(enabled, now)[0].state, 'completed')
  appendFileSync(file, row(60, now - 4000))
  scan()
  assert.equal(main.liveSessions(enabled, now - 4000)[0].tokensPerSecond, 60 / 5)
  appendFileSync(file, row(80, now - 4000))
  const updated = new Date(now - 3000)
  utimesSync(file, updated, updated)
  scan()
  const [third] = main.liveSessions(enabled, now)
  assert.equal(third.sessionTokens, 130)
  assert.ok(Math.abs(third.tokensPerSecond! - 80 / 6) < 0.01)
  appendFileSync(file, row(80, now - 2000, 'end_turn'))
  scan()
  const [done] = main.liveSessions(enabled, now)
  assert.equal(done.state, 'completed')
  assert.equal(done.tokensPerSecond, 80 / 7)
  appendFileSync(file, start)
  assert.deepEqual(scan(), [])
  assert.deepEqual(scan(true), [])
  assert.deepEqual(main.liveSessions(enabled, now), [done])
  assert.deepEqual(store.all(), usage)
  assert.doesNotMatch(
    JSON.stringify(store.db.prepare('SELECT value FROM cursors').all()),
    /private|content|prompt/,
  )
})

test('Gemini 整份 JSON 更新只在新的用户请求开始时触发计时，忽略工具回写', (t) => {
  const { now, main, scan, file, store } = fixture(t, 'gemini')
  const doc = file.slice(0, -1)
  const start = {
    type: 'user',
    id: 'private-id',
    timestamp: now - 9000,
    content: [{ text: 'private-prompt' }],
  }
  const tool = {
    type: 'user',
    timestamp: now - 8500,
    content: [{ functionResponse: { name: 'private-tool' } }],
  }
  const output = {
    type: 'gemini',
    id: 'private-result',
    timestamp: now - 7000,
    model: 'gemini-3',
    tokens: { input: 30, output: 14, thoughts: 6, total: 50 },
  }
  const save = (messages: unknown[]) =>
    writeFileSync(doc, JSON.stringify({ sessionId: 'private-session', messages }))
  save([start])
  scan()
  assert.equal(main.liveSessions(enabled, now - 8500)[0].state, 'thinking')
  save([start, tool, output])
  scan()
  const [streaming] = main.liveSessions(enabled, now - 7000)
  assert.deepEqual(
    [streaming.state, streaming.tokensPerSecond, streaming.sessionTokens],
    ['streaming', 10, 50],
  )
  save([start, tool, output, { type: 'info', timestamp: now - 4000 }])
  assert.deepEqual(scan(), [])
  assert.deepEqual(scan(true), [])
  save([start, tool, output, { ...start, id: 'private-more', timestamp: now - 1000 }])
  scan()
  const [next] = main.liveSessions(enabled, now)
  assert.deepEqual(
    [next.state, next.elapsedSeconds, next.tokensPerSecond, next.sessionTokens],
    ['thinking', 0, null, 0],
  )
  assert.equal(store.all().length, 1)
  assert.doesNotMatch(
    JSON.stringify(store.db.prepare('SELECT value FROM cursors').all()),
    /private|content|prompt/,
  )
})

for (const key of ['gemini', 'claude'] as const) {
  test(key + ' 不把历史、工具响应、未完成行和内部元数据当成用户请求', (t) => {
    const { now, file, main, scan } = fixture(t, key)
    const row = { type: 'user', sessionId: 'private-session', timestamp: now - 300 }
    writeFileSync(
      file,
      [
        { ...row, timestamp: now - 90000 },
        { ...row, timestamp: now + 60000 },
        { ...row, isSidechain: true },
        { ...row, isCompactSummary: true },
        { ...row, isMeta: true },
        { ...row, toolUseResult: 'private-tool' },
        { ...row, message: { role: 'user', content: [{ type: 'tool_result', content: 'private-tool' }] } },
        { ...row, content: [{ functionResponse: { name: 'private-tool' } }] },
        { type: 'tool_result', timestamp: now - 500 },
      ]
        .map(line)
        .join('') + line(row).slice(0, -4),
    )
    assert.deepEqual(scan(), [])
    assert.deepEqual(main.liveSessions(enabled, now), [])
  })
}

test('旧版精简通道保留仅用量激活规则，不追踪 Claude 开始、增量或结束状态', (t) => {
  const { now, main, file, scan, store } = fixture(t, 'claude', false)
  const row = (output: number) =>
    line({
      type: 'assistant',
      timestamp: now - 2000,
      sessionId: 'private-session',
      requestId: 'private-id',
      message: {
        id: 'private-id',
        usage: { input_tokens: 20, output_tokens: output },
        stop_reason: 'end_turn',
      },
    })
  writeFileSync(
    file,
    line({
      type: 'user',
      timestamp: now - 4000,
      sessionId: 'private-session',
      message: { content: 'private-prompt' },
    }),
  )
  assert.deepEqual(scan(), [])
  appendFileSync(file, row(10))
  scan()
  assert.deepEqual(main.snapshot(enabled, now), [{ platform: 'Claude Code', until: now + 58000 }])
  appendFileSync(file, row(20))
  assert.deepEqual(scan(), [])
  assert.doesNotMatch(
    JSON.stringify(store.db.prepare('SELECT value FROM cursors').all()),
    /lastClaudeSample|lastTurn|private/,
  )
  const gemini = fixture(t, 'gemini', false)
  writeFileSync(
    gemini.file,
    line({ type: 'user', timestamp: now - 4000, sessionId: 'private-session', content: 'private-prompt' }),
  )
  assert.deepEqual(gemini.scan(), [])
})

test('会话卡只计本轮新增 Token，不把账本里跨天累计的历史算进来', (t) => {
  const { now, store, scan, main, file } = fixture(t, 'claude')
  const write = (id: string, sessionId: string | undefined, timestamp: number, input = 40) =>
    appendFileSync(
      file,
      line({
        type: 'assistant',
        sessionId,
        timestamp,
        requestId: id,
        message: { id, model: 'claude-sonnet-4-6', usage: { input_tokens: input, output_tokens: 10 } },
      }),
    )
  write('a', 'old-session', now - 90_000, 983_000_000)
  scan()
  assert.equal(main.liveSessions(enabled, now).length, 0)
  write('b', 'old-session', now - 3000)
  scan()
  assert.deepEqual(
    main.liveSessions(enabled, now).map((s) => s.sessionTokens),
    [50],
  )
  // A row without a session shares one platform-wide key. Its history must
  // stay out as well, however many earlier rows fell back to the same key.
  const [row] = store.all()
  store.write({ ...row, id: 'old', source: 'opencode', session: undefined, timestamp: now - 86_400_000 })
  main.committed({ ...row, id: 'new', source: 'opencode', session: undefined, timestamp: now, total: 70 })
  const open = main.liveSessions(enabled, now).find((s) => s.provider === 'OpenCode')
  assert.equal(open?.sessionTokens, 70)
})

test('OpenCode 未完成行只送状态，规划待确认不重复计费，ZCode 进行中不记账', async (t) => {
  const { DatabaseSync } = await import('node:sqlite')
  for (const key of ['opencode', 'zcode'] as const) {
    const root = mkdtempSync(join(tmpdir(), 'argus-session-db-'))
    const store = openStore(join(root, 'meter'))
    const dir = join(root, 'source')
    mkdirSync(join(dir, 'db'), { recursive: true })
    const file = join(dir, key === 'opencode' ? 'opencode.db' : 'db/db.sqlite')
    const db = new DatabaseSync(file)
    t.after(() => {
      db.close()
      store.db.close()
      rmSync(root, { recursive: true, force: true })
    })
    const at = Date.now() - 12_000
    const main = new LocalActivity(at - 100)
    db.exec("create table session(id,directory); insert into session values('private','private')")
    function read(ms: number) {
      const time = new Date(at + ms)
      utimesSync(file, time, time)
      const worker = new LocalActivity(main.since)
      scanSource(store, { key, dir, status: '', enabled: true, exists: true }, false, undefined, worker)
      assert.doesNotMatch(
        JSON.stringify([worker.events(), store.all(), store.db.prepare('select * from cursors').all()]),
        /private|arguments|reply/,
      )
      for (const edge of worker.events()) main.record(edge)
      return main.liveSessions(enabled, at + ms)
    }
    if (key === 'opencode') {
      db.exec('create table message(id,session_id,time_created,time_updated,data)')
      const write = (ms: number, metadata: object) => {
        const d = {
          role: 'assistant',
          modelID: 'gpt-5.4',
          tokens: { input: 10, output: 4 },
          content: 'private-reply',
          ...metadata,
        }
        db.exec('delete from message')
        db.prepare('insert into message values(?,?,?,?,?)').run(
          'private',
          'private',
          at,
          at + ms,
          JSON.stringify(d),
        )
        return read(ms)[0]
      }
      assert.equal(write(0, {}).state, 'thinking')
      assert.equal(write(500, { agent: 'plan' }).state, 'planning')
      assert.equal(write(600, { agent: 'build' }).state, 'thinking')
      assert.equal(write(700, { agent: 'plan', finish: 'tool-calls' }).state, 'executing')
      assert.equal(write(900, { summary: true }).state, 'compacting')
      assert.equal(write(1000, { mode: 'compaction' }).state, 'compacting')
      assert.equal(store.all().length, 0)
      const approval = write(2000, { agent: 'plan', finish: 'stop', time: { completed: at + 2000 } })
      assert.equal(approval.state, 'awaiting')
      assert.equal(approval.sessionTokens, 14)
      assert.equal(approval.elapsedSeconds, 2)
      assert.equal(approval.tokensPerSecond, 2)
      assert.deepEqual(read(10_500), [approval])
    } else {
      db.exec(`create table model_usage(id,session_id,model_id,started_at,completed_at,input_tokens,output_tokens,status);
        insert into model_usage values('private','private','glm',${at},null,10,4,'running')`)
      const start = read(0)[0]
      assert.equal(start.state, 'thinking')
      assert.equal(start.sessionTokens, 0)
      assert.equal(store.all().length, 0)
      db.prepare("update model_usage set status='completed',completed_at=?").run(at + 3000)
      const [done] = read(3000)
      assert.equal(done.state, 'completed')
      assert.equal(done.elapsedSeconds, 3)
      assert.equal(done.sessionTokens, 14)
      assert.equal(done.sessionKey, start.sessionKey)
    }
    read(11_000)
    assert.equal(store.all().length, 1)
    assert.equal(store.all()[0].total, 14)
  }
})

test('通用工具名全匹配，不识别嵌套正文，未知语义用基础状态，客户端时钟与服务端一致', async () => {
  const { callState } = await import('../server/sessionSignals')
  const { logMetadata } = await import('../server/logMetadata')
  const { sessionAt } = await import('../shared/sessions')
  for (const name of [
    'AskUserQuestion',
    'ExitPlanMode',
    'exit_plan_mode',
    'ask_user',
    'ask_user_question',
    'request_user_input',
    'Request_User_Input_ASYNC',
  ])
    assert.equal(callState(name), 'awaiting')
  for (const name of [
    'EnterPlanMode',
    'enter_plan_mode',
    'TodoWrite',
    'todo_write',
    'update_plan',
    'mcp__example__update_plan',
  ])
    assert.equal(callState(name), 'planning')
  for (const name of ['other', 'not_ask_user', 'ask_user_helper', 'update_plan_backup', undefined])
    assert.equal(callState(name), 'executing')
  const marker = 'private-content-"ExitPlanMode"'
  const record = logMetadata(
    Buffer.from(
      JSON.stringify({
        type: 'user',
        prompt: marker,
        message: {
          content: [
            { type: 'text', text: marker },
            { type: 'tool_result', content: [{ type: 'tool_use', name: marker }] },
          ],
        },
        payload: { type: 'function_call', name: 'other', arguments: marker, output: marker },
        code: marker,
      }),
    ),
    true,
  )
  assert.doesNotMatch(JSON.stringify(record), /private|ExitPlanMode|arguments|prompt|tool_use/)
  const at = Date.now()
  const live = new LocalActivity(at)
  live.record({ key: 'gemini', session: 'private', at, ended: false, state: 'future' as never }, at)
  const unknown = live.liveSessions(enabled, at)[0]
  assert.equal(unknown.state, 'thinking')
  const sample = { ...unknown, provider: 'Future CLI', state: 'future' as never }
  assert.equal(sessionAt(sample, at).state, 'thinking')
  assert.equal(sessionAt(sample, at + 25_000).state, 'stopped')
  const stream = { ...sample, state: 'streaming' as const }
  assert.equal(sessionAt(stream, at + 3499).state, 'streaming')
  assert.equal(sessionAt(stream, at + 3500).state, 'thinking')
  const wait = { ...sample, state: 'awaiting' as const, activeUntil: at, leaseUntil: at + 360_000 }
  assert.deepEqual(sessionAt(wait, at + 359_999), wait)
})

test('无生命周期和审批的续写共用同一时钟，不把人等候的时间或重复状态计入', () => {
  const at = Date.now()
  const live = new LocalActivity(at)
  const feed = (ms: number, state: 'thinking' | 'streaming' | 'awaiting' | 'executing', count?: number) => {
    live.record(
      {
        key: 'claude',
        session: 's',
        at: at + ms,
        ended: false,
        state,
        ...(count ? { sample: { id: 'r', generated: count, total: count } } : {}),
      },
      at + ms,
    )
    return live.liveSessions(enabled, at + ms)[0]
  }
  feed(0, 'thinking')
  assert.equal(feed(1000, 'streaming', 50).tokensPerSecond, 50)
  const waiting = feed(2000, 'awaiting')
  assert.equal(waiting.elapsedSeconds, 2)
  assert.deepEqual(feed(100_000, 'awaiting'), waiting)
  const resumed = feed(202_000, 'thinking')
  assert.equal(resumed.elapsedSeconds, 2)
  assert.equal(resumed.sessionKey, waiting.sessionKey)
  const next = feed(203_000, 'streaming', 120)
  assert.equal(next.elapsedSeconds, 3)
  assert.equal(next.tokensPerSecond, 120 / 3)
})

test('本轮输出按请求更正，200 毫秒以下的间隔合并，重复和同毫秒更正不重复计时', () => {
  const at = Date.now()
  const live = new LocalActivity(at)
  const base = { key: 'claude' as const, session: 's', ended: false }
  live.record({ ...base, at, start: true }, at)
  const sample = (ms: number, id: string, output: number) => {
    live.record({ ...base, at: at + ms, sample: { id, generated: output, total: output + 10 } }, at + ms)
    const [s] = live.liveSessions(enabled, at + ms)
    return [s.tokensPerSecond, s.sessionTokens]
  }
  assert.deepEqual(sample(100, 'a', 20), [null, 30])
  assert.deepEqual(sample(199, 'a', 25), [null, 35])
  assert.deepEqual(sample(200, 'a', 30), [150, 40])
  assert.deepEqual(sample(300, 'a', 50), [150, 60])
  assert.deepEqual(sample(500, 'a', 45), [90, 55])
  assert.deepEqual(sample(1500, 'b', 105), [100, 170])
  assert.deepEqual(sample(2500, 'b', 55), [40, 120])
  assert.deepEqual(sample(2500, 'b', 55), [40, 120])
  assert.deepEqual(sample(2500, 'b', 5), [20, 70])
  assert.deepEqual(sample(3500, 'b', 5), [50 / 3.5, 70])
})

test('有明确耗时的客户端采用请求耗时，短间隔合并，订正时替换原耗时', () => {
  const at = Date.now()
  const live = new LocalActivity(at)
  const sample = (ms: number, id: string, output: number, duration: number) => {
    live.record({
      key: 'opencode', session: 's', at: at + ms, ended: false,
      sample: { id, generated: output, total: output + 10, duration },
    }, at + ms)
    return live.liveSessions(enabled, at + ms)[0].tokensPerSecond
  }
  assert.equal(sample(1000, 'a', 10, 100), null)
  assert.equal(sample(2000, 'b', 20, 100), 30 / 0.2)
  assert.equal(sample(6000, 'c', 50, 1800), 80 / 2)
  assert.equal(sample(7000, 'c', 30, 800), 60 / 1)
  assert.equal(sample(8000, 'c', 80, 900), 110_000 / 1100)
})

test('只给已知内部名和公开名保留命名空间、有效日期和强度，拒绝附加路径和任意文本', () => {
  const now = Date.now()
  for (const model of [
    'google/gemini-pro-agent-high',
    'models/gemini-pro-agent',
    'gemini-pro-agent-20261227',
    'gemini-4-hydrogen',
    'gemini-pro-agent-private',
    'google/gemini-pro-agent/extra',
  ]) {
    const activity = new LocalActivity(now - 1000, true)
    activity.record({ key: 'gemini', session: 'sample', state: 'thinking', at: now, ended: false, model })
    const [row] = activity.liveSessions(enabled, now)
    assert.equal(row.model, /private|extra/.test(model) ? '' : model, model)
  }
})
