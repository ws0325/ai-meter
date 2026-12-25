import test from 'node:test'
import assert from 'node:assert/strict'
import { closeSync, openSync, writeSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { logStamp, watchSources } from '../server/watch'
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
