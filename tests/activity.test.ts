import test from 'node:test'
import assert from 'node:assert/strict'
import { appendFileSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { LocalActivity } from '../server/activity'
import { openStore } from '../server/store'
import { scanAll } from '../server/scan'
import { watchSources } from '../server/watch'
import { setTimeout as delay } from 'node:timers/promises'
const enabled = () => true
test('活动按本机工具合并，单个 Codex 任务停止不影响其他会话，过期和禁用后移除', () => {
  const now = Date.now(),
    live = new LocalActivity(now - 120000)
  const a = { key: 'codex' as const, session: 'first', at: now - 10000, ended: false }
  live.record(a, now)
  live.record({ ...a, session: 'second', at: now - 3000 }, now)
  live.record({ ...a, key: 'claude', at: now - 1000 }, now)
  live.record({ ...a, key: 'gemini', at: now - 1800 }, now)
  live.record({ ...a, key: 'qwen', at: now - 500 }, now)
  assert.equal(live.snapshot(enabled, now).length, 4)
  assert.deepEqual(live.snapshot(enabled, now)[0], { platform: 'Codex', until: now + 57000 })
  live.record({ ...a, session: 'second', at: now - 500, ended: true }, now)
  assert.equal(live.snapshot(enabled, now)[0].until, now + 50000)
  live.record({ ...a, at: now, ended: true }, now)
  live.record({ ...a, at: now - 1 }, now)
  assert.deepEqual(
    live.snapshot((key) => key !== 'claude', now).map((a) => a.platform),
    ['Gemini CLI', 'Qwen Code'],
  )
  assert.deepEqual(live.snapshot(enabled, now + 60000), [])
  assert.deepEqual(live.events(), [])
})
test('启动补扫、旧记录、导入、归档、其他设备及未来时间都不会唤醒刘海', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'island-')),
    store = openStore(dir)
  t.after(() => {
    store.db.close()
    rmSync(dir, { recursive: true, force: true })
  })
  for (const key of ['codex', 'archive', 'claude']) {
    mkdirSync(join(dir, key))
    store.set('src:' + key, { dir: join(dir, key), enabled: true })
  }
  const now = Date.now(),
    live = new LocalActivity(now - 3000)
  const event = (type: string, age: number) =>
    JSON.stringify({
      timestamp: new Date(now - age).toISOString(),
      type: 'event_msg',
      payload: { type, last_agent_message: 'private' },
    }) + '\n'
  const file = join(dir, 'codex', 'task.jsonl')
  writeFileSync(file, event('task_started', 4000))
  writeFileSync(join(dir, 'archive', 'old.jsonl'), event('task_started', 1000))
  const row = (age: number, id: string) =>
    JSON.stringify({
      type: 'assistant',
      timestamp: new Date(now - age).toISOString(),
      sessionId: 'raw',
      requestId: id,
      message: { id, usage: { input_tokens: 40, output_tokens: 2 } },
    }) + '\n'
  const path = join(dir, 'claude', 'session.jsonl')
  writeFileSync(path, row(10000, 'old') + row(-120000, 'future'))
  scanAll(store, false, undefined, live)
  assert.deepEqual(live.snapshot(enabled), [])
  appendFileSync(file, event('task_started', 2000))
  appendFileSync(path, row(900, 'recent'))
  scanAll(store, false, undefined, live)
  const snap = live.snapshot(enabled)
  assert.equal(snap.length, 2)
  assert.deepEqual(Object.keys(snap[0]), ['platform', 'until'])
  assert.doesNotMatch(JSON.stringify(live.events()), /raw|private|recent|\.jsonl/)
  appendFileSync(file, event('task_complete', 100))
  scanAll(store, false, undefined, live)
  assert.deepEqual(
    live.snapshot(enabled).map((a) => a.platform),
    ['Claude Code'],
  )
  const replay = new LocalActivity(now - 3000)
  scanAll(store, true, undefined, replay)
  for (const key of ['archive', 'import', 'orcaClaude', 'claude-import', 'device']) {
    replay.committed({ ...store.all()[0], source: key, timestamp: now })
  }
  assert.deepEqual(replay.snapshot(enabled), [])
  replay.committed({ ...store.all()[0], source: 'claude', confidence: '导入', timestamp: now })
  assert.deepEqual(replay.snapshot(enabled), [])
})
test('刘海模式监看新增用量，合并文件事件，关闭后取消回调', { timeout: 7000 }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'island-push-'))
  const calls: string[][] = []
  const stop = watchSources(
    [{ key: 'codex', dir, enabled: true, exists: true, status: '' }],
    120,
    (keys) => calls.push([...(keys ?? [])]),
    true,
  )
  t.after(() => {
    stop()
    rmSync(dir, { recursive: true, force: true })
  })
  await delay(120)
  for (let i = 0; i < 5; i++) writeFileSync(join(dir, 'task.jsonl'), String(i))
  for (let i = 0; i < 36 && !calls.length; i++) await delay(100)
  assert.deepEqual(calls, [['codex']])
  appendFileSync(join(dir, 'task.jsonl'), 'a')
  stop()
  await delay(520)
  assert.equal(calls.length, 1)
})
