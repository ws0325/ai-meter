import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import fs, { mkdirSync, mkdtempSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { EventEmitter } from 'node:events'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { setTimeout as wait } from 'node:timers/promises'
import { LocalActivity } from '../server/activity'
import { watchAntigravity } from '../server/antigravity'

function fixture(t: TestContext) {
  const home = mkdtempSync(join(tmpdir(), 'argus-agy-'))
  const dir = join(home, '.gemini', 'antigravity', 'conversations')
  const live = new LocalActivity(Date.now() - 10000)
  let notices = 0
  let stop = () => {}
  const start = () => {
    stop = watchAntigravity(home, live, () => notices++)
    return stop
  }
  t.after(() => {
    stop()
    rmSync(home, { recursive: true, force: true })
  })
  function write(file: string, at: number) {
    writeFileSync(file, 'private-prompt')
    utimesSync(file, new Date(at), new Date(at))
  }
  return { home, dir, start, live, notices: () => notices, write }
}

test('Antigravity 首次安装、漏通知与 WAL 合并，仅保留匿名会话和文件时间', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() })
  const { home, dir, start, live, notices, write } = fixture(t)
  const stop = start()
  mkdirSync(dir, { recursive: true })
  const at = Date.now() + 9000
  for (const name of [
    'private-session.db',
    'private-session.db-wal',
    'private-session.pb',
    'other.sqlite3-shm',
    'config.db',
    'settings.pb',
    'index.sqlite',
    'private-other.txt',
  ])
    write(join(dir, name), at)
  write(join(home, 'target'), at)
  symlinkSync(join(home, 'target'), join(dir, 'link.pb'))
  t.mock.timers.tick(10000)
  assert.equal(notices(), 1)
  assert.equal(live.events().length, 1)
  assert.doesNotMatch(JSON.stringify(live.events()), /private|session\.db|conversations|\.pb/)
  const [session] = live.liveSessions(() => true)
  assert.deepEqual(
    [session.provider, session.model, session.state, session.tokensPerSecond, session.sessionTokens],
    ['Gemini CLI', '', 'thinking', null, 0],
  )
  assert.ok(Math.abs(session.updatedAt - at) <= 1)
  t.mock.timers.tick(30000)
  assert.equal(notices(), 1)
  write(join(dir, 'private-session.db-wal'), Date.now() + 28000)
  write(join(dir, 'private-sql.sqlite'), Date.now() + 29000)
  t.mock.timers.tick(30000)
  assert.equal(notices(), 2)
  assert.equal(live.liveSessions(() => true).length, 2)
  stop()
  write(join(dir, 'private-session.db-wal'), Date.now() + 2000)
  t.mock.timers.tick(35000)
  assert.equal(notices(), 2)
  assert.equal(live.events().length, 0)
})

test('Antigravity 不跟随上级目录符号链接', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() })
  const { home, start, live, notices, write } = fixture(t)
  const target = join(home, 'external')
  mkdirSync(join(target, 'conversations'), { recursive: true })
  mkdirSync(join(home, '.gemini'))
  symlinkSync(target, join(home, '.gemini', 'antigravity'), 'junction')
  start()
  write(join(target, 'conversations', 'external.pb'), Date.now() + 100)
  t.mock.timers.tick(30000)
  assert.equal(notices(), 0)
  assert.equal(live.events().length, 0)
})

test('Antigravity 实时通知不导入既有文件，停止后不回调', { timeout: 6000 }, async (t) => {
  const { dir, start, live, notices, write } = fixture(t)
  mkdirSync(dir, { recursive: true })
  write(join(dir, 'prior.pb'), Date.now() - 500)
  const stop = start()
  assert.deepEqual(live.events(), [])
  await wait(80)
  write(join(dir, 'private-active.pb'), Date.now() - 10)
  for (let i = 0; i < 40 && !notices(); i++) await wait(100)
  assert.equal(notices(), 1)
  assert.equal(live.liveSessions(() => true).length, 1)
  write(join(dir, 'private-later.pb'), Date.now())
  await wait(50)
  stop()
  await wait(450)
  assert.equal(notices(), 1)
})

// Replaces the directory notifications, so that bursts can be timed exactly.
function timeline(t: TestContext) {
  const listeners = new Map<string, (event: string, file: string) => void>()
  const mock = t.mock.method(
    fs,
    'watch',
    (path: string, _options: unknown, fn: (event: string, file: string) => void) => {
      listeners.set(path, fn)
      return Object.assign(new EventEmitter(), { close: () => listeners.delete(path) })
    },
  )
  // Synchronize module exports only around real timers. Later tests import them.
  syncBuiltinESMExports()
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() })
  t.after(() => {
    t.mock.timers.reset()
    mock.mock.restore()
    syncBuiltinESMExports()
  })
  const f = fixture(t)
  const brain = join(f.home, '.gemini', 'antigravity', 'brain')
  const logs = join('private-session', '.system_generated', 'logs')
  mkdirSync(f.dir, { recursive: true })
  mkdirSync(join(brain, logs), { recursive: true })
  f.start()
  const at = Date.now()
  let size = 0
  function touch(root: string, file: string) {
    const path = join(root, file)
    writeFileSync(path, 'private-prompt'.repeat(++size))
    utimesSync(path, new Date(), new Date())
    listeners.get(root)?.('change', file)
  }
  // One operation updates the conversation and both transcripts together.
  const write = () => {
    touch(f.dir, 'private-session.db-wal')
    touch(brain, join(logs, 'transcript.jsonl'))
    touch(brain, join(logs, 'transcript_full.jsonl'))
  }
  // The conversation stays open while text arrives, and macOS then tells only
  // a listener on the file itself. The folder hears nothing until it is closed.
  function append(ms: number) {
    until(ms)
    const path = join(f.dir, 'private-session.db-wal')
    writeFileSync(path, 'private-prompt'.repeat(++size))
    utimesSync(path, new Date(), new Date())
    listeners.get(path)?.('change', 'private-session.db-wal')
  }
  const until = (ms: number) => t.mock.timers.tick(at + ms - Date.now())
  const sessions = (ms: number) => f.live.liveSessions(() => true, at + ms)
  // Notifications are merged for 100 ms before they reach the island, or for
  // 400 ms while they keep coming.
  function burst(ms: number, merged = 100) {
    until(ms)
    write()
    until(ms + merged)
    return sessions(ms + merged).map((s) => s.state)
  }
  return { at, burst, append, sessions, until, notices: f.notices }
}

test('Antigravity 同一次操作的多个文件只算思考，持续写入超过 1.2 秒才算生成', (t) => {
  const { at, burst, sessions, until } = timeline(t)
  assert.deepEqual(burst(1000), ['thinking'])
  // The same files again 0.1 s later: still one operation, not a stream.
  assert.deepEqual(burst(1100), ['thinking'])
  assert.deepEqual(burst(1700), ['thinking'])
  assert.deepEqual(burst(2100), ['thinking'])
  assert.deepEqual(burst(2300, 400), ['streaming'])
  assert.deepEqual(burst(4700), ['streaming'])
  const [s] = sessions(4800)
  assert.ok(Math.abs(s.activeUntil - (at + 8200)) <= 1)
  assert.equal(sessions(8198)[0].state, 'streaming')
  const [done] = sessions(8201)
  assert.deepEqual([done.state, done.tokensPerSecond, done.sessionTokens], ['completed', null, 0])
  until(8300)
  assert.equal(sessions(16_198)[0].state, 'completed')
  assert.equal(sessions(16_201)[0].state, 'waiting')
  assert.equal(sessions(368_198)[0].state, 'waiting')
  assert.deepEqual(sessions(368_201), [])
})

test('Antigravity 云端思考期无写入仍保持思考 25 秒，工具间隙重新回到思考', (t) => {
  const { burst, sessions } = timeline(t)
  assert.deepEqual(burst(1000), ['thinking'])
  assert.deepEqual(
    sessions(25_998).map((s) => s.state),
    ['thinking'],
  )
  // 18 s without a local write is a long remote step, not the end of the task.
  assert.deepEqual(burst(19_000), ['thinking'])
  assert.deepEqual(burst(20_300), ['streaming'])
  // A pause of 2.5 s or more between writes is a tool, not a stream.
  assert.deepEqual(burst(22_900), ['thinking'])
  assert.equal(sessions(47_898)[0].state, 'thinking')
  assert.equal(sessions(47_901)[0].state, 'completed')
  assert.equal(sessions(55_901)[0].state, 'waiting')
  const [s] = sessions(23_000)
  assert.ok(Math.abs(s.elapsedSeconds - 21.9) < 0.01)
})

// The rhythm of a real task: a few steps, a long remote pause, then text.
test('Antigravity 会话库一直开着时，思考和生成都不会掉成待命，也不会每次写入都推送', (t) => {
  const { append, burst, sessions, until, notices } = timeline(t)
  assert.deepEqual(burst(1000), ['thinking'])
  const seen: string[] = []
  const look = (ms: number) => {
    until(ms)
    seen.push(sessions(ms)[0]?.state ?? 'gone')
  }
  for (const ms of [3900, 4600, 5000, 20_900, 25_100, 29_600]) {
    append(ms)
    look(ms + 400)
  }
  assert.deepEqual([...new Set(seen)], ['thinking'])
  const before = notices()
  seen.length = 0
  for (let ms = 30_600; ms <= 90_600; ms += 200) {
    append(ms)
    if (ms >= 32_600) seen.push(sessions(ms)[0]?.state ?? 'gone')
  }
  assert.deepEqual([...new Set(seen)], ['streaming'])
  // Five writes a second for a minute. The island needs far fewer updates.
  assert.ok(notices() - before <= 155, String(notices() - before))
  until(91_100)
  assert.equal(sessions(94_000)[0].state, 'streaming')
  assert.equal(sessions(94_200)[0].state, 'completed')
  assert.equal(sessions(102_200)[0].state, 'waiting')
})

test('Antigravity 打开旧对话、关闭对话时整理数据库，都不算开始思考', { timeout: 9000 }, async (t) => {
  const { dir, start, live, notices } = fixture(t)
  mkdirSync(dir, { recursive: true })
  const path = join(dir, 'private-session.db')
  const open = () => new DatabaseSync(path)
  let db = open()
  db.exec('PRAGMA journal_mode=WAL; CREATE TABLE steps(v)')
  db.close()
  await wait(60)
  start()
  await wait(300)
  // Reading an old conversation only leaves an empty write-ahead log behind.
  db = open()
  db.prepare('SELECT count(*) FROM steps').get()
  await wait(700)
  assert.equal(notices(), 0)
  const insert = db.prepare('INSERT INTO steps VALUES (?)')
  insert.run('private-prompt')
  for (let i = 0; i < 30 && !notices(); i++) await wait(50)
  assert.equal(live.liveSessions(() => true)[0].state, 'thinking')
  const [{ updatedAt }] = live.liveSessions(() => true)
  await wait(900)
  const before = notices()
  // Closing copies the same content into the database file.
  db.close()
  await wait(900)
  assert.equal(notices(), before)
  assert.equal(live.liveSessions(() => true)[0].updatedAt, updatedAt)
})

test(
  'Antigravity 只根据指定目录内的真实写入识别同一会话，会话库与日志先后更新不算生成',
  { timeout: 7000 },
  async (t) => {
    const { home, dir, start, live, notices, write } = fixture(t)
    const brain = join(home, '.gemini', 'antigravity', 'brain')
    const logDir = join(brain, 'private-session', '.system_generated', 'logs')
    mkdirSync(logDir, { recursive: true })
    mkdirSync(dir)
    const target = join(home, 'outside')
    mkdirSync(target)
    mkdirSync(join(brain, 'malicious', '.system_generated'), { recursive: true })
    symlinkSync(target, join(brain, 'malicious', '.system_generated', 'logs'), 'junction')
    start()
    await wait(60)
    write(join(target, 'other.log'), Date.now() - 10)
    write(join(brain, 'private-session', 'irrelevant.txt'), Date.now() - 10)
    write(join(logDir, 'private-logs.txt'), Date.now() - 10)
    for (let i = 0; i < 40 && !notices(); i++) await wait(50)
    assert.equal(notices(), 1)
    assert.doesNotMatch(JSON.stringify(live.events()), /private|logs|brain/)
    const active = live.liveSessions(() => true)
    assert.equal(active.length, 1)
    assert.equal(active[0].state, 'thinking')
    assert.equal(active[0].until, active[0].updatedAt + 25_000)
    write(join(dir, 'private-session.pb'), Date.now() - 10)
    for (let i = 0; i < 40 && notices() < 2; i++) await wait(50)
    assert.equal(notices(), 2)
    const joined = live.liveSessions(() => true)
    assert.deepEqual(
      joined.map((s) => [s.sessionKey, s.state, s.until - s.updatedAt]),
      [[active[0].sessionKey, 'thinking', 25_000]],
    )
  },
)
