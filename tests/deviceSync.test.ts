import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import {
  mkdtempSync,
  rmSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
  statSync,
  symlinkSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { importFile } from '../server/import'
import { openStore, type Store } from '../server/store'
import { statusProvider } from '../server/status'
import { displayExchange } from '../shared/syncPath'
import { configure, exchange, syncState, syncMessage } from '../server/deviceSync'
const at = '2026-12-26T12:00:00Z'
function pair(t: TestContext) {
  const path = mkdtempSync(join(tmpdir(), 'sync-'))
  const a = openStore(join(path, 'a')),
    b = openStore(join(path, 'b'))
  const folder = join(path, 'Private Drive'),
    shared = join(folder, 'Argus AI Usage Sync')
  mkdirSync(folder)
  t.after(() => {
    a.db.close()
    b.db.close()
    rmSync(path, { recursive: true, force: true })
  })
  const link = (s: Store) => configure(s, { enabled: true, service: 'custom', folder })
  const sync = () => {
    exchange(a, false, 'Mac')
    exchange(b, false, 'Windows')
    exchange(a, false, 'Mac')
  }
  const add = (s: Store, id: string, n: number) =>
    importFile(
      s,
      JSON.stringify({
        type: 'assistant',
        timestamp: at,
        requestId: 'private-' + id,
        sessionId: 'secret',
        cwd: '/home/person',
        message: {
          id: 'msg' + id,
          model: 'claude-opus-5-6',
          content: 'conversation',
          usage: { input_tokens: n, output_tokens: 3 },
        },
      }),
      'claude-jsonl',
      true,
    )
  return { a, b, folder, shared, link, sync, add }
}
test('两台设备只交换用量，合并同一请求，改小 Token 重算费用，无变化不重写', (t) => {
  const { a, b, folder, link, shared, sync, add } = pair(t)
  add(a, 'same', 100)
  add(a, 'only-a', 10)
  add(b, 'same', 100)
  add(b, 'only-b', 20)
  a.set('expenses', [{ plan: 'secret' }])
  sync()
  assert.equal(readdirSync(folder).length, 0)
  link(a)
  link(b)
  sync()
  const menu = statusProvider(a),
    total = () => menu(Date.parse(at)).periods[0]
  assert.equal(total().tokens, 139)
  assert.equal(total().rows, 3)
  assert.equal(syncState(a).peers[0].os, 'Windows')
  assert.equal(syncState(b).peers[0].os, 'Mac')
  assert.equal(a.data().events.length, 2)
  assert.equal(b.data().events.length, 2)
  assert.equal(b.data(0, true).events.length, 3)
  const files = readdirSync(shared).map((f) => join(shared, f))
  const stamps = files.map((f) => statSync(f).mtimeMs)
  for (const f of files) {
    const body = gunzipSync(readFileSync(f)).toString()
    assert.doesNotMatch(
      body,
      /private|conversation|secret|session|person|account|project|msg|only-a|only-b|actual|currency|provider/,
    )
    assert.equal(JSON.parse(body).rows.length, 2)
  }
  sync()
  assert.deepEqual(
    files.map((f) => statSync(f).mtimeMs),
    stamps,
  )
  const cost = total().amount!
  const old = a.viewEpoch()
  assert.equal(add(b, 'same', 1).updated, 1)
  sync()
  assert.notEqual(a.viewEpoch(), old)
  assert.equal(total().tokens, 40)
  assert.ok(total().amount! < cost)
  assert.equal(statusProvider(b)(Date.parse(at)).periods[0].tokens, 40)
  assert.equal(add(a, 'only-b', 20).duplicates, 1)
  a.write({ ...b.all().find((e) => e.total === 23)!, device: a.device })
  assert.equal(total().tokens, 40)
  configure(a, { enabled: false })
  assert.equal(total().tokens, 139)
  assert.equal(readdirSync(shared).length, 2)
  assert.equal(syncState(a).enabled, false)
})
test('只有远端记录也能显示，文件损坏、乱序到达时保留有效版本，删除来源后可传递空分片', (t) => {
  const { a, b, link, shared, add, sync } = pair(t)
  link(a)
  link(b)
  add(b, 'b', 10)
  sync()
  const menu = statusProvider(a),
    total = () => menu(Date.parse(at)).periods[0].tokens
  assert.equal(total(), 13)
  const path = join(shared, b.device + '.0.aim.gz'),
    prior = readFileSync(path)
  add(b, 'b', 22)
  sync()
  assert.equal(total(), 25)
  writeFileSync(path, 'invalid')
  exchange(a)
  assert.ok(syncState(a).error)
  assert.equal(total(), 25)
  writeFileSync(path, prior)
  exchange(a)
  assert.ok(syncState(a).error)
  assert.equal(total(), 25)
  b.db.exec('DELETE FROM events')
  b.set('epoch', 'after-forget')
  sync()
  assert.equal(total(), 0)
  assert.equal(syncState(a).error, undefined)
})
test('同步目录必须存在，拒绝重定向子目录', (t) => {
  const { a, folder, shared, link } = pair(t)
  assert.throws(() => configure(a, { enabled: true, service: 'custom', folder: join(folder, 'fake') }))
  symlinkSync(a.dir, shared, 'junction')
  assert.throws(() => link(a))
  assert.equal(syncState(a).enabled, false)
})
test('新增记录只改动尾部分片，首段不重复传输', (t) => {
  const { a, b, shared, link, sync } = pair(t)
  link(a)
  link(b)
  const row = {
    device: a.device,
    source: 'codex',
    platform: 'Codex',
    client: 'Codex',
    timestamp: Date.parse(at),
    total: 1,
    confidence: '记录' as const,
  }
  a.tx(() => {
    for (let i = 0; i < 2010; i++) a.write({ ...row, id: String(i) })
  })
  sync()
  const file = join(shared, a.device + '.0.aim.gz'),
    stamp = statSync(file).mtimeMs
  a.write({ ...row, id: 'last' })
  sync()
  assert.equal(statSync(file).mtimeMs, stamp)
  assert.equal(b.data(0, true).events.length, 2011)
})

test('在另一台设备导入已同步的修订版本，仍能替换原值', (t) => {
  const { a, b, link, sync, add } = pair(t)
  add(a, 'a', 120)
  link(a)
  link(b)
  sync()
  assert.equal(add(b, 'a', 120).duplicates, 1)
  assert.equal(add(b, 'a', 11).updated, 1)
  sync()
  for (const s of [a, b])
    assert.deepEqual(
      s.data(0, true).events.map((r) => r.total),
      [14],
    )
  assert.equal(add(a, 'a', 11).duplicates, 1)
})
test('Argus joins an existing AI Meter Sync folder, including pre-upgrade device preferences', (t) => {
  const { a, b, folder, shared, link, sync, add } = pair(t)
  const legacy = join(folder, 'AI Meter Sync')
  mkdirSync(legacy)
  a.set('deviceSync', { enabled: true, service: 'custom', folder, peers: [] })
  add(a, 'same', 70)
  add(b, 'only-b', 50)
  link(b)
  sync()
  assert.equal(syncState(b).syncName, 'AI Meter Sync')
  assert.equal(a.data(0, true).events.length, 2)
  assert.equal(b.data(0, true).events.length, 2)
  assert.equal(readdirSync(folder).includes(basename(shared)), false)
  assert.equal(readdirSync(legacy).length, 2)
})
test('写入同步目录不能当成已收到另一台设备，选中同步目录本身时不再套一层', (t) => {
  const { a, b, shared, link, sync, add } = pair(t)
  add(a, 'mac', 10)
  link(a)
  exchange(a, false, 'Mac')
  const first = syncState(a)
  assert.equal(first.localFiles, 1)
  assert.equal(first.peerFiles, 0)
  assert.match(syncMessage(first), /尚未收到/)
  const before = first.savedAt
  exchange(a, true, 'Mac')
  assert.equal(syncState(a).savedAt, before)
  add(b, 'windows', 20)
  configure(b, { enabled: true, service: 'custom', folder: shared })
  sync()
  assert.equal(syncState(b).exchangeFolder, syncState(a).exchangeFolder)
  assert.equal(syncState(a).peerFiles, 1)
  assert.equal(syncState(b).peerFiles, 1)
  assert.equal(syncMessage(syncState(a)), '本机已合并 2 台设备的记录')
  assert.equal(syncState(b).peers[0].os, 'Mac')
  assert.equal(readdirSync(shared).length, 2)
  const path = 'D:\\iCloudDrive\\Argus AI Usage Sync'
  assert.equal(displayExchange(path, true), path)
  assert.equal(displayExchange('D:\\iCloudDrive', true), path)
})
test('识别旧版的等待状态，同步目录不会再嵌套，保留原文件', (t) => {
  const { a, b, shared, add, link, sync } = pair(t)
  link(a)
  add(a, 'a', 3)
  add(b, 'b', 5)
  const nested = join(shared, 'Argus AI Usage Sync')
  mkdirSync(nested)
  writeFileSync(join(nested, 'unchanged'), 'unchanged')
  b.set('deviceSync', {
    enabled: true,
    service: 'icloud',
    folder: shared,
    syncName: 'Argus AI Usage Sync',
    peers: [],
  })
  sync()
  assert.equal(syncState(a).peers.length, 1)
  assert.equal(syncState(b).peers.length, 1)
  assert.equal(readFileSync(join(nested, 'unchanged'), 'utf8'), 'unchanged')
})
