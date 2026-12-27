import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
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

test(
  'Antigravity 只根据指定目录内的真实写入识别同一会话，3.2 秒静默后完成，8 秒后待命，6 分钟后收起',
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
    assert.equal(active[0].until, active[0].updatedAt + 3200)
    write(join(dir, 'private-session.pb'), Date.now() - 10)
    for (let i = 0; i < 40 && notices() < 2; i++) await wait(50)
    assert.equal(notices(), 2)
    const streaming = live.liveSessions(() => true)
    assert.equal(streaming.length, 1)
    const [s] = streaming
    assert.equal(s.state, 'streaming')
    assert.equal(s.until, s.updatedAt + 3200)
    assert.deepEqual(
      live.liveSessions(() => true, s.until - 1),
      [s],
    )
    const [done] = live.liveSessions(() => true, s.until)
    assert.deepEqual(
      [done.state, done.updatedAt, done.until, done.tokensPerSecond, done.sessionTokens],
      ['completed', s.until, s.until + 360_000, null, 0],
    )
    assert.deepEqual(
      live.liveSessions(() => true, s.until + 7999),
      [done],
    )
    assert.deepEqual(
      live.liveSessions(() => true, s.until + 8000),
      [{ ...done, state: 'waiting' }],
    )
    assert.deepEqual(
      live.liveSessions(() => true, s.until + 360_000),
      [],
    )
  },
)
