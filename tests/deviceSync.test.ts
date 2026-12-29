import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import {
  mkdtempSync,
  rmSync,
  mkdirSync,
  readdirSync,
  renameSync,
  utimesSync,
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
import { configure, exchange, syncState, syncMessage, presets } from '../server/deviceSync'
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
test('QuotaWink sees the same folder and totals as a peer configured with the 1.8.3 name', (t) => {
  const { a, b, folder, shared, link, sync, add } = pair(t)
  mkdirSync(shared)
  configure(b, { enabled: true, service: 'custom', folder: shared })
  add(b, 'windows', 45)
  exchange(b, false, 'Windows')
  link(a)
  add(a, 'mac', 50)
  sync()
  assert.deepEqual(readdirSync(folder), ['Argus AI Usage Sync'])
  assert.ok(!readdirSync(shared).includes('QuotaWink Sync'))
  for (const store of [a, b]) {
    const today = statusProvider(store)(Date.parse(at)).periods[0]
    assert.equal(today.tokens, 101)
    assert.equal(today.rows, 2)
  }
})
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
test('QuotaWink joins an existing AI Meter Sync folder, including pre-upgrade device preferences', (t) => {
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

test('5,001 records pack into three files despite large revision gaps, corrections only replace one file', (t) => {
  const { a, b, link, sync, shared } = pair(t)
  link(a)
  link(b)
  a.tx(() => {
    for (let i = 0; i < 5001; i++) {
      if (i % 20 === 0) a.db.exec("UPDATE sqlite_sequence SET seq=seq+10000 WHERE name='events'")
      a.write({
        id: 'row' + i,
        device: a.device,
        source: 'codex',
        platform: 'Codex',
        client: 'Codex',
        timestamp: Date.parse(at),
        total: 2,
        confidence: '记录',
      })
    }
  })
  sync()
  assert.equal(syncState(a).localFiles, 3)
  assert.equal(syncState(b).peerFiles, 3)
  const get = () =>
    readdirSync(shared)
      .filter((x) => x.startsWith(a.device))
      .map((x) => readFileSync(join(shared, x)))
  const files = get()
  assert.deepEqual(
    files.map((x) => JSON.parse(gunzipSync(x).toString()).rows.length),
    [2000, 2000, 1001],
  )
  a.db.exec("UPDATE events SET body=json_set(body,'$.total',5) WHERE id='row2010'")
  a.set('epoch', 'new')
  sync()
  assert.equal(get().filter((b, i) => !b.equals(files[i])).length, 1)
  assert.equal(
    b.data(0, true).events.reduce((n, u) => n + u.total, 0),
    10005,
  )
})

test('Windows 在网盘读取中关闭同步，旧任务不能恢复开关或写回其他设备记录', (t) => {
  const { a, b, link, shared, add, sync } = pair(t)
  link(a)
  link(b)
  add(a, 'mac', 10)
  add(b, 'win', 20)
  sync()
  const files = readdirSync(shared)
  add(a, 'later', 30)
  exchange(a, true, 'Mac')
  const main = openStore(b.dir)
  try {
    let interrupted = false
    const worker = {
      ...b,
      tx<T>(fn: () => T) {
        if (!interrupted) {
          interrupted = true
          configure(main, { enabled: false })
        }
        return b.tx(fn)
      },
    }
    exchange(worker, true, 'Windows')
    assert.ok(interrupted)
    assert.deepEqual(syncState(main), { enabled: false, peers: [] })
    assert.deepEqual(
      main.data(0, true).events.map((e) => e.total),
      [23],
    )
    assert.deepEqual(readdirSync(shared), files)
  } finally {
    main.db.close()
  }
  const reopened = openStore(b.dir)
  try {
    exchange(reopened, true, 'Windows')
    assert.equal(syncState(reopened).enabled, false)
  } finally {
    reopened.db.close()
  }
})

test('OneDrive 23,085 条历史只发两份文件，追加只写增量，乱序、损坏、修订、旧格式兼容', (t) => {
  const { a, b, shared, link, add, sync } = pair(t)
  link(a)
  link(b)
  add(a, 'first', 10)
  sync()
  const v1 = join(shared, a.device + '.0.aim.gz')
  const v1Bytes = readFileSync(v1)
  for (const s of [a, b]) s.set('deviceSync', { ...syncState(s), service: 'onedrive' })
  const addMany = (start: number, end: number) =>
    a.tx(() => {
      for (let i = start; i < end; i++) {
        if (i % 50 === 0) a.db.exec("UPDATE sqlite_sequence SET seq=seq+100000 WHERE name='events'")
        a.write({
          id: 'row' + i,
          device: a.device,
          source: 'codex',
          platform: 'Codex',
          client: 'Codex',
          timestamp: Date.parse(at),
          total: 2,
          confidence: '记录',
        })
      }
    })
  addMany(1, 23085)
  sync()
  assert.equal(syncState(a).error, undefined)
  assert.equal(syncState(b).error, undefined)
  assert.equal(syncState(a).localFiles, 2)
  assert.equal(syncState(b).peerFiles, 2)
  const count = () => Number(b.db.prepare('SELECT COUNT(*) n FROM peer_events').get()?.n)
  assert.equal(count(), 23085)
  const base = join(shared, a.device + '.0.aim2.gz'),
    live = join(shared, a.device + '.live.aim2.gz')
  const bytes = readFileSync(base),
    prior = readFileSync(live),
    stamp = statSync(base).mtimeMs
  console.log('OneDrive 23085 records', bytes.length + prior.length, 'bytes')
  assert.doesNotMatch(gunzipSync(bytes).toString(), /private-|secret|conversation|home\/person/)
  sync()
  assert.deepEqual(readFileSync(live), prior)
  addMany(23085, 23086)
  sync()
  assert.equal(statSync(base).mtimeMs, stamp)
  assert.equal(count(), 23086)
  assert.equal(JSON.parse(gunzipSync(readFileSync(live)).toString()).rows.length, 1)
  assert.equal(add(a, 'first', 2).updated, 1)
  exchange(a, true, 'Mac')
  const correction = readFileSync(base)
  writeFileSync(base, bytes)
  exchange(b, true, 'Windows')
  assert.ok(syncState(b).error)
  assert.equal(count(), 23086)
  writeFileSync(base, correction)
  exchange(b, true, 'Windows')
  assert.equal(syncState(b).error, undefined)
  assert.equal(
    b.data(0, true).events.reduce((n, u) => n + u.total, 0),
    23085 * 2 + 5,
  )
  writeFileSync(live, prior)
  exchange(b, true, 'Windows')
  assert.ok(syncState(b).error)
  assert.equal(count(), 23086)
  exchange(a, true, 'Mac')
  exchange(b, true, 'Windows')
  assert.equal(syncState(b).error, undefined)
  addMany(23086, 50001)
  sync()
  assert.equal(count(), 50001)
  assert.equal(syncState(a).localFiles, 4)
  const sealed = statSync(base).mtimeMs
  const current = readFileSync(base)
  addMany(50001, 52002)
  sync()
  assert.equal(count(), 52002)
  assert.equal(statSync(base).mtimeMs, sealed)
  assert.equal(syncState(a).localFiles, 4)
  // A late OneDrive replay of the original page must heal without a button press.
  writeFileSync(base, bytes)
  utimesSync(base, 1, 1)
  sync()
  assert.deepEqual(readFileSync(base), current)
  assert.equal(syncState(b).error, undefined)
  assert.equal(count(), 52002)
  assert.deepEqual(readFileSync(v1), v1Bytes)
  a.db.exec('DELETE FROM events')
  a.set('epoch', 'cleared')
  sync()
  assert.equal(count(), 0)
  assert.equal(syncState(b).peerFiles, 1)
  assert.equal(syncState(b).error, undefined)
})

test('手动重选 OneDrive 的别名路径保持同一层目录，更新不会再被旧的 v2 文件遮蔽', (t) => {
  const { a, b, shared, folder, link, add, sync } = pair(t)
  link(a)
  link(b)
  for (const s of [a, b]) s.set('deviceSync', { ...syncState(s), service: 'onedrive' })
  add(a, 'first', 10)
  add(b, 'peer', 20)
  sync()
  const live = join(shared, a.device + '.live.aim2.gz')
  const original = readFileSync(live)
  configure(a, { enabled: false })
  const alias = join(folder, '..', 'cloud-alias')
  symlinkSync(folder, alias, 'junction')
  configure(a, { enabled: true, service: 'custom', folder: join(alias, basename(shared)) })
  add(a, 'second', 5)
  sync()
  assert.equal(syncState(a).exchangeFolder, syncState(b).exchangeFolder)
  assert.equal(syncState(a).error, undefined)
  assert.equal(readdirSync(shared).length, 2)
  assert.deepEqual(
    b
      .data(0, true)
      .events.map((x) => x.total)
      .sort((x, y) => x - y),
    [8, 13, 23],
  )
  writeFileSync(live, original)
  utimesSync(live, 1, 1)
  exchange(b, false, 'Windows')
  assert.ok(syncState(b).error)
  assert.equal(b.data(0, true).events.length, 3)
  sync()
  assert.equal(syncState(b).error, undefined)
  assert.equal(b.data(0, true).events.length, 3)
  const healed = readFileSync(live)
  sync()
  assert.deepEqual(readFileSync(live), healed)
})

test('手动选择 OneDrive 企业目录，离线再上线保留同伴与历史包格式', (t) => {
  const { a, b, folder, add, sync } = pair(t)
  const root = join(folder, 'OneDrive - Studio')
  const offline = join(folder, 'offline')
  mkdirSync(root)
  for (const s of [a, b]) configure(s, { enabled: true, service: 'custom', folder: root })
  add(a, 'alpha', 2)
  add(b, 'beta', 4)
  sync()
  const exchangeDir = join(root, 'Argus AI Usage Sync')
  assert.deepEqual(
    readdirSync(exchangeDir).sort(),
    [a.device, b.device].map((d) => d + '.live.aim2.gz').sort(),
  )
  renameSync(root, offline)
  add(a, 'gamma', 6)
  sync()
  assert.ok(syncState(b).error)
  assert.equal(b.data(0, true).events.length, 2)
  renameSync(offline, root)
  sync()
  assert.equal(syncState(b).error, undefined)
  assert.equal(b.data(0, true).events.length, 3)
  assert.equal(a.data(0, true).events.length, 3)
})

test('新设备先收到历史包清单时，不导入已过期的旧版记录，页面到达后自动恢复', (t) => {
  const { a, b, shared, link, add } = pair(t)
  link(a)
  link(b)
  add(a, 'old', 50)
  exchange(a, false, 'Mac')
  const legacy = join(shared, a.device + '.0.aim.gz')
  const prior = readFileSync(legacy)
  a.set('deviceSync', { ...syncState(a), service: 'onedrive' })
  assert.equal(add(a, 'old', 1).updated, 1)
  a.tx(() => {
    for (let i = 0; i < 2000; i++)
      a.write({
        id: 'log' + i,
        device: a.device,
        source: 'codex',
        platform: 'Codex',
        client: 'Codex',
        timestamp: Date.parse(at),
        total: 1,
        confidence: '记录',
      })
  })
  exchange(a, false, 'Mac')
  const page = join(shared, a.device + '.0.aim2.gz')
  utimesSync(page, 1, 1)
  configure(a, { enabled: false })
  configure(a, { enabled: true, service: 'custom', folder: shared })
  exchange(a, false, 'Mac')
  assert.equal(syncState(a).error, undefined)
  assert.equal(statSync(page).mtimeMs, 1000)
  renameSync(page, page + '.paused')
  exchange(b, false, 'Windows')
  assert.ok(syncState(b).error)
  assert.equal(syncState(b).peers.length, 0)
  assert.equal(b.data(0, true).events.length, 0)
  const live = join(shared, a.device + '.live.aim2.gz')
  renameSync(live, live + '.paused')
  renameSync(page + '.paused', page)
  exchange(b, false, 'Windows')
  assert.ok(syncState(b).error)
  assert.equal(b.data(0, true).events.length, 0)
  renameSync(live + '.paused', live)
  exchange(b, false, 'Windows')
  assert.equal(syncState(b).error, undefined)
  assert.equal(
    b.data(0, true).events.reduce((n, r) => n + r.total, 0),
    2004,
  )
  assert.deepEqual(readFileSync(legacy), prior)
})

test('恢复旧本机账本不能覆盖同设备较新的云端历史包和增量', (t) => {
  const { a, shared, link, add } = pair(t)
  link(a)
  a.set('deviceSync', { ...syncState(a), service: 'onedrive' })
  add(a, 'before', 1)
  exchange(a, false, 'Windows')
  const prior = a.get('drivePack', null)
  const seq = a.get('deviceSequence', 0)
  add(a, 'after', 7)
  exchange(a, false, 'Windows')
  const live = join(shared, a.device + '.live.aim2.gz')
  const newer = readFileSync(live)
  a.set('drivePack', prior)
  a.set('deviceSequence', seq)
  add(a, 'local', 9)
  utimesSync(live, 1, 1)
  for (const force of [false, true]) {
    exchange(a, force, 'Windows')
    assert.match(syncState(a).error ?? '', /已暂停写入/)
    assert.deepEqual(readFileSync(live), newer)
  }
  const blockedAt = Date.now() - 3000
  a.set('driveConflictAt', blockedAt)
  exchange(a, false, 'Windows')
  assert.equal(a.get('driveConflictAt', 0), blockedAt)
  exchange(a, true, 'Windows')
  assert.ok(a.get('driveConflictAt', 0) > blockedAt)
  configure(a, { enabled: false })
  configure(a, { enabled: true, service: 'custom', folder: shared })
  exchange(a, false, 'Windows')
  assert.ok(syncState(a).error)
  assert.deepEqual(readFileSync(live), newer)
})

test('Windows 企业版 OneDrive 独立根目录和个人账号优先顺序', () => {
  const business = 'D:\\Studio'
  const home = 'C:\\Users\\Test'
  assert.equal(presets(home, true, { OneDriveCommercial: business }).onedrive, business)
  assert.equal(
    presets(home, true, { OneDriveConsumer: 'E:\\Personal', OneDriveCommercial: business }).onedrive,
    'E:\\Personal',
  )
})

test('Windows 本机 OneDrive 增量未就绪时仍能接收其他设备，恢复后补发本机用量', (t) => {
  const { a, b, shared, link, add, sync } = pair(t)
  link(a)
  link(b)
  for (const s of [a, b]) s.set('deviceSync', { ...syncState(s), service: 'onedrive' })
  add(a, 'one', 1)
  add(b, 'two', 2)
  sync()
  const live = join(shared, b.device + '.live.aim2.gz')
  const original = readFileSync(live)
  // An unavailable local placeholder must not be overwritten or stop reads.
  writeFileSync(live, '')
  add(a, 'mac', 3)
  add(b, 'windows', 4)
  exchange(a, false, 'Mac')
  exchange(b, false, 'Windows')
  assert.ok(syncState(b).error)
  assert.equal(statSync(live).size, 0)
  assert.equal(b.data(0, true).events.length, 4)
  writeFileSync(live, original)
  sync()
  for (const s of [a, b]) {
    assert.equal(syncState(s).error, undefined)
    assert.equal(s.data(0, true).events.length, 4)
  }
})

test('补上 Antigravity 显示标签前后，实际同步文件和对端读回的原名相同', (t) => {
  for (const modelLabel of [undefined, 'gemini-4-hydrogen']) {
    const { a, b, folder, link, sync } = pair(t)
    a.write({
      id: 'test-reply',
      request: 'test-reply',
      timestamp: Date.parse(at),
      source: 'antigravity',
      device: a.device,
      platform: 'Gemini · Antigravity',
      client: 'Gemini · Antigravity',
      model: 'gemini-pro-agent',
      modelLabel,
      confidence: '记录',
      total: 102000,
      input: 100000,
      output: 2000,
      read: 50000,
    })
    link(a)
    link(b)
    sync()
    const dir = join(folder, readdirSync(folder)[0])
    const records = readdirSync(dir).flatMap(
      (file) => JSON.parse(gunzipSync(readFileSync(join(dir, file))).toString()).rows,
    )
    assert.equal(records.length, 1)
    const peer = b.data(0, true).events
    assert.equal(peer.length, 1)
    for (const row of [records[0], peer[0]]) {
      assert.equal(row.platform, 'Gemini · Antigravity')
      assert.equal(row.model, 'gemini-pro-agent')
      assert.equal('modelLabel' in row, false)
    }
  }
})
