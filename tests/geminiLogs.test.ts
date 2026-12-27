import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { LocalActivity, recentMillis } from '../server/activity'
import { anon } from '../server/parse'
import { files, scanSource } from '../server/scan'
import { openStore } from '../server/store'
import { exportRow, peerUsage } from '../server/syncRows'
import { logStamp } from '../server/watch'

function fixture(t: TestContext) {
  const home = mkdtempSync(join(tmpdir(), 'argus-gemini-'))
  const store = openStore(join(home, 'db'))
  t.after(() => {
    store.db.close()
    rmSync(home, { recursive: true, force: true })
  })
  const dir = join(home, '.gemini', 'tmp')
  const chats = join(dir, 'fixture-project', 'chats')
  const agents = join(chats, 'parent-session')
  mkdirSync(agents, { recursive: true })
  const src = { key: 'gemini' as const, dir, enabled: true, exists: true, status: '' }
  const scan = (live?: LocalActivity, force = false) => scanSource(store, src, force, undefined, live)
  return { store, chats, agents, src, scan }
}

const header = { sessionId: 'session-private', projectHash: 'project-private' }
const message = (id: string, at: number) => ({
  type: 'gemini',
  id,
  timestamp: new Date(at).toISOString(),
  model: 'gemini-2.5-flash',
  tokens: { input: 30, cached: 20, output: 4, thoughts: 2, total: 36 },
  content: 'content-private',
})
const line = (row: unknown) => JSON.stringify(row) + '\r\n'

test('Gemini CLI 主会话 JSON 和 JSONL、子代理记录只统计模型用量，不读其他目录', (t) => {
  const { store, chats, agents, src, scan } = fixture(t)
  const now = Date.now()
  const old = message('old-private', now - 1000)
  const json = join(chats, 'session-old.json')
  const jsonl = join(chats, 'session-new.jsonl')
  const child = join(agents, 'agent.jsonl')
  writeFileSync(
    json,
    '\uFEFF' + JSON.stringify({ ...header, messages: [old, { ...old, id: 'user', type: 'user' }] }),
  )
  writeFileSync(jsonl, '\uFEFF' + line(header) + line(old) + line(message('new-private', now)))
  writeFileSync(
    child,
    line({ ...header, sessionId: 'agent-private' }) +
      line({
        ...message('child-private', now),
        tokens: undefined,
        usageMetadata: {
          promptTokenCount: 90,
          cachedContentTokenCount: 60,
          candidatesTokenCount: 8,
          thoughtsTokenCount: 2,
          totalTokenCount: 100,
        },
      }),
  )
  for (const dir of [src.dir, join(chats, 'node_modules'), join(chats, '.cache'), join(agents, 'nested')]) {
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'miss.jsonl'), line(message('ignore', now)))
  }
  assert.deepEqual(files('gemini', src.dir).sort(), [json, jsonl, child].sort())
  assert.equal(scan().added, 3)
  const rows = store.all()
  assert.equal(rows.length, 3)
  assert.ok(
    rows.every(
      (r) => r.platform === 'Gemini CLI' && r.source === 'gemini' && r.project === anon(header.projectHash),
    ),
  )
  assert.equal(rows.filter((r) => r.session === anon(header.sessionId)).length, 2)
  const agent = rows.find((r) => r.session === anon('agent-private'))!
  assert.deepEqual(
    [agent.input, agent.read, agent.output, agent.reasoning, agent.total],
    [90, 60, 10, 2, 100],
  )
  assert.equal(
    rows.reduce((n, r) => n + r.total, 0),
    172,
  )
  assert.doesNotMatch(JSON.stringify(rows), /private|\.jsonl?/)
  assert.deepEqual(scan(), { added: 0, bytes: 0 })
  assert.equal(scan(undefined, true).added, 0)
})

test('Gemini CLI 追加子代理消息后补全用量才唤醒实时栏，重放或历史扫描不唤醒', (t) => {
  const { store, agents, src, scan } = fixture(t)
  const file = join(agents, 'subagent.jsonl')
  const now = Date.now()
  const live = new LocalActivity(now - 2000)
  const fresh = message('fresh', now - 300)
  writeFileSync(
    file,
    line(header) + line(message('history', now - 5000)) + line({ ...fresh, tokens: undefined }),
  )
  assert.equal(scan(live).added, 1)
  assert.deepEqual(
    live.snapshot(() => true, now),
    [],
  )
  const stamp = logStamp(src)
  const completed = line(fresh)
  appendFileSync(file, completed.slice(0, -4))
  assert.notEqual(logStamp(src), stamp)
  assert.equal(scan(live).added, 0)
  assert.deepEqual(
    live.snapshot(() => true, now),
    [],
  )
  appendFileSync(file, completed.slice(-4) + completed)
  assert.equal(scan(live).added, 1)
  assert.equal(store.all().length, 2)
  assert.deepEqual(
    live.snapshot(() => true, now),
    [{ platform: 'Gemini CLI', until: now - 300 + recentMillis }],
  )
  const replay = new LocalActivity(now - 2000)
  assert.equal(scan(replay, true).added, 0)
  assert.deepEqual(
    replay.snapshot(() => true, now),
    [],
  )
  assert.deepEqual(
    live.snapshot(() => true, now + recentMillis),
    [],
  )
})

test('Gemini CLI 子代理消息 ID 相同的 Token 更正只保留最后一条，重扫不重复计数', (t) => {
  const { store, agents, scan } = fixture(t)
  const file = join(agents, 'agent.jsonl')
  const first = message('message', Date.now() - 1000)
  const corrected = { ...first, tokens: { ...first.tokens, input: 27, total: 33 } }
  writeFileSync(file, line(header) + line(first))
  assert.equal(scan().added, 1)
  const epoch = store.viewEpoch()
  appendFileSync(file, line(corrected) + line(corrected))
  scan()
  assert.deepEqual(
    store.all().map((r) => [r.input, r.total]),
    [[27, 33]],
  )
  assert.notEqual(store.viewEpoch(), epoch)
  const updated = store.viewEpoch()
  scan(undefined, true)
  assert.deepEqual(
    store.all().map((r) => [r.input, r.total]),
    [[27, 33]],
  )
  assert.equal(store.viewEpoch(), updated)
})

test('Gemini CLI 旧日志重扫不会把另一台设备的新更正覆盖为旧值', (t) => {
  const { store, agents, scan } = fixture(t)
  const file = join(agents, 'agent.jsonl')
  const now = Date.now()
  const first = message('message', now - 60_000)
  writeFileSync(file, line(header) + line(first))
  assert.equal(scan().added, 1)
  const local = store.all()[0]
  const remote = exportRow({ ...local, input: 24, total: 30 }, now - 1000)
  store.db
    .prepare('INSERT INTO peer_events(part,id,at,edited,body) VALUES(?,?,?,?,?)')
    .run('remote', remote.id, remote.timestamp, remote.edited, peerUsage(remote, 'peer'))
  appendFileSync(file, line({ ...first, tokens: { ...first.tokens, input: 27, total: 33 } }))
  const oldTime = new Date(now - 30_000)
  utimesSync(file, oldTime, oldTime)
  const epoch = store.viewEpoch()
  scan()
  scan(undefined, true)
  assert.deepEqual(
    [...store.visible()].map((r) => r.total),
    [30],
  )
  assert.equal(store.viewEpoch(), epoch)
})
