import test from 'node:test'
import assert from 'node:assert/strict'
import {
  closeSync,
  openSync,
  writeSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
  utimesSync,
} from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { logStamp, watchSources, probeDelay } from '../server/watch'
import { scanAll } from '../server/scan'
import { openStore } from '../server/store'

test('只扫描有变化的来源，Claude 本地日志与桌面索引一起更新', (t) => {
  const home = mkdtempSync(join(tmpdir(), 'meter-partial-')),
    s = openStore(home)
  t.after(() => {
    s.db.close()
    rmSync(home, { recursive: true, force: true })
  })
  for (const key of ['codex', 'archive', 'claude', 'claudeDesktop']) {
    const dir = join(home, key)
    mkdirSync(dir)
    s.set('src:' + key, { enabled: true, dir })
  }
  assert.deepEqual(
    scanAll(s, false, new Set(['codex'])).map((x) => x.key),
    ['codex'],
  )
  assert.deepEqual(
    scanAll(s, false, new Set(['claudeDesktop'])).map((x) => x.key),
    ['claude', 'claudeDesktop'],
  )
  assert.equal(s.get('sync:archive', null), null)
  assert.equal(scanAll(s, true).length, 4)
})

test('空闲不扫描，合并连续写入，停用后不再接收变化', { timeout: 6000 }, async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'meter-watch-'))
  const dir = join(home, 'on'),
    off = join(home, 'off')
  mkdirSync(dir)
  mkdirSync(off)
  const calls: string[][] = []
  const stop = watchSources(
    [
      { key: 'codex', dir, enabled: true, exists: true, status: '' },
      { key: 'archive', dir: off, enabled: false, exists: true, status: '' },
    ],
    0.65,
    (keys) => calls.push(Array.from(keys ?? [])),
  )
  t.after(() => {
    stop()
    rmSync(home, { recursive: true, force: true })
  })
  writeFileSync(join(off, 'ignored.jsonl'), '{}')
  await delay(830)
  assert.equal(calls.length, 0)
  mkdirSync(join(dir, 'one'))
  for (let i = 0; i < 5; i++) writeFileSync(join(dir, 'one', 'a.jsonl'), String(i))
  for (let i = 0; i < 24 && !calls.length; i++) await delay(100)
  assert.deepEqual(calls, [['codex']])
  stop()
  writeFileSync(join(dir, 'b.jsonl'), '{}')
  await delay(780)
  assert.equal(calls.length, 1)
})

test('持续打开的文件追加写入仍可检测，不需要关闭文件或收到系统通知', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'meter-live-'))
  const file = join(dir, 'ongoing.jsonl')
  const source = { key: 'codex' as const, dir, enabled: true, exists: true, status: '' }
  const fd = openSync(file, 'a')
  t.after(() => {
    closeSync(fd)
    rmSync(dir, { recursive: true, force: true })
  })
  writeSync(fd, '{}\n')
  const before = logStamp(source)
  assert.ok(before)
  writeFileSync(join(dir, 'unrelated.txt'), 'abc')
  assert.equal(logStamp(source), before)
  writeSync(fd, '{"type":"event_msg"}\n')
  assert.notEqual(logStamp(source), before)
})

// Codex holds its log open for the whole session. macOS then stays silent about
// the folder until the file is closed, however often it is written.
test('Mac 长开的日志每次写入都即时侦测，不等定时检查，也不重复监听', { timeout: 9000 }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'argus-open-'))
  const day = join(dir, '2026', '12', '27')
  mkdirSync(day, { recursive: true })
  const open = (name: string) => {
    const fd = openSync(join(day, name), 'a')
    writeSync(fd, '{}\n')
    return fd
  }
  const first = open('first.jsonl')
  const files = [first]
  const calls: number[] = []
  const stop = watchSources(
    [{ key: 'codex', dir, enabled: true, exists: true, status: '' }],
    15,
    () => calls.push(Date.now()),
    true,
    true,
  )
  t.after(() => {
    stop()
    files.forEach((fd) => closeSync(fd))
    rmSync(dir, { recursive: true, force: true })
  })
  await delay(700)
  calls.length = 0
  async function heard(fd: number) {
    const before = calls.length
    writeSync(fd, '{"type":"event_msg"}\n')
    for (let i = 0; i < 20 && calls.length === before; i++) await delay(50)
    return calls.length - before
  }
  assert.equal(await heard(first), 1)
  assert.equal(await heard(first), 1)
  // A session that starts later is followed as well.
  const second = open('second.jsonl')
  files.push(second)
  await delay(700)
  assert.equal(await heard(second), 1)
  assert.equal(await heard(first), 1)
  stop()
  assert.equal(await heard(first), 0)
})

test('Mac 空闲退避只作用于有系统监听的静置目录，持续写入和未监听目录不减速', () => {
  const now = Date.now()
  assert.equal(probeDelay(15000, true, now - 300001, now), 45000)
  assert.equal(probeDelay(15000, false, now - 300001, now), 15000)
  assert.equal(probeDelay(15000, true, now, now), 15000)
  assert.equal(probeDelay(15000, true, now + 1000, now), 15000)
  assert.equal(probeDelay(120000, true, 0, now), 120000)
})

test('Mac 静置不重启扫描线程，长开文件、断连恢复和读取失败重试仍被处理', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'argus-cold-'))
  const file = join(dir, 'cold.jsonl')
  const fd = openSync(file, 'a')
  writeSync(fd, '{}\n')
  utimesSync(file, 1, 1)
  const start = Date.now()
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: start })
  const calls: string[][] = []
  let retry = false
  const stop = watchSources(
    [{ key: 'codex', dir, enabled: true, exists: true, status: '' }],
    15,
    (keys) => calls.push([...(keys ?? [])]),
    true,
    true,
    () => retry,
  )
  t.after(() => {
    stop()
    closeSync(fd)
    rmSync(dir, { recursive: true, force: true })
  })
  // Drive just the fallback timers. No FS event is required to notice appends.
  const tick = (n: number) => {
    for (let i = 0; i < n; i++) t.mock.timers.tick(15000)
  }
  tick(20)
  assert.deepEqual(calls, [])
  writeSync(fd, '{"id":1}\n')
  tick(3)
  assert.deepEqual(calls, [['codex']])
  writeSync(fd, '{"id":2}\n')
  tick(1)
  assert.equal(calls.length, 2)
  retry = true
  tick(16)
  assert.equal(calls.length, 3)
  retry = false
  tick(20)
  assert.equal(calls.length, 3)
  stop()
  writeSync(fd, '{}\n')
  tick(30)
  assert.equal(calls.length, 3)
})

test('Mac 在已静置的来源中即时侦测新会话，忽略无关文件，停用后不回调', { timeout: 7000 }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'argus-events-'))
  const src = { key: 'claude' as const, dir, enabled: true, exists: true, status: '' }
  const changes: string[][] = []
  const stop = watchSources([src], 15, (keys) => changes.push([...(keys ?? [])]), true, true)
  t.after(() => {
    stop()
    rmSync(dir, { recursive: true, force: true })
  })
  await delay(100)
  writeFileSync(join(dir, 'readme.md'), 'ignored')
  await delay(560)
  assert.equal(changes.length, 0)
  writeFileSync(join(dir, 'one.jsonl'), '{}\n')
  for (let i = 0; i < 35 && !changes.length; i++) await delay(100)
  assert.deepEqual(changes, [['claude']])
  stop()
})
