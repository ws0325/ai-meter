import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { openStore, defaults, type Store } from '../server/store'
import { importFile, mergeBackup, usage } from '../server/import'
import { statusProvider } from '../server/status'
import { configure, exchange, syncState } from '../server/deviceSync'
import { covers } from '../shared/planValue'

const day = '2026-12-01'
const now = Date.parse(day + 'T12:00:00Z')
function setup(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'portable-ledger-'))
  const orig = openStore(join(root, 'orig'))
  const dest = openStore(join(root, 'dest'))
  t.after(() => {
    orig.db.close()
    dest.db.close()
    rmSync(root, { recursive: true, force: true })
  })
  const backup = (s: Store) => ({ ...s.backupData(), prefs: defaults, format: 'argus-ai-usage-v1' })
  return { root, orig, dest, backup }
}

test('更正记录同步估算币种，保留已有实付，旧版无币种估算只丢弃无依据的估值', (t) => {
  const { orig, dest, backup } = setup(t)
  const csv = (row: string) =>
    'timestamp,platform,request_id,input_tokens,output_tokens,actual_cost,estimated_cost,currency\n' +
    day +
    ',Tool,' +
    row
  for (const row of ['one,100,10,,,', 'two,100,10,9,,CNY', 'three,100,10,,12,MYR']) {
    assert.equal(importFile(orig, csv(row), 'csv', true).events, 1)
  }
  for (const id of ['one', 'two', 'three']) {
    const next = csv(id + ',100,11,,11,USD')
    assert.equal(importFile(orig, next, 'csv', false).updated, 1)
    assert.equal(importFile(orig, next, 'csv', true).updated, 1)
  }
  const dump = backup(orig)
  assert.equal(mergeBackup(dest, JSON.parse(JSON.stringify(dump))), 3)
  assert.deepEqual(
    dest.all().map((x) => [x.total, x.actual, x.estimate, x.currency]),
    [
      [111, undefined, 11, 'USD'],
      [111, 9, undefined, 'CNY'],
      [111, undefined, 11, 'USD'],
    ],
  )
  const legacy = { ...dump.events[0], id: 'old', currency: undefined }
  assert.throws(() => usage.parse(legacy))
  assert.equal(mergeBackup(dest, { ...dump, events: [legacy] }), 1)
  assert.equal(dest.all().at(-1)?.estimate, undefined)
  assert.throws(() => mergeBackup(dest, { ...dump, events: [{ ...legacy, actual: 1 }] }))
  assert.throws(() => mergeBackup(dest, { ...dump, events: [{ ...legacy, estimate: -2 }] }))
  assert.equal(dest.all().length, 4)
})

test('纯日期保持来源账期，带偏移时间按时区换算，无效日期不能在预览或落库时自动进位', (t) => {
  const { orig } = setup(t)
  const csv = (date: string) => 'date,platform,total_tokens\n' + date + ',Codex,1200'
  for (const date of ['2026-02-30', '2026-02-29', '2026-11-31T02:00:00Z']) {
    for (const commit of [false, true]) assert.equal(importFile(orig, csv(date), 'csv', commit).invalid, 1)
  }
  assert.equal(orig.all().length, 0)
  for (const date of [day, day + 'T00:00:00Z', '2024-02-29'])
    assert.equal(
      importFile(orig, csv(date).replace('1200', date.includes('T') ? '75' : '1200'), 'csv', true).events,
      1,
    )
  assert.deepEqual(
    orig.all().map((x) => x.recordedDay),
    [day, undefined, '2024-02-29'],
  )
  for (const [zone, count] of [
    ['America/Los_Angeles', 1200],
    ['Asia/Shanghai', 1275],
  ] as const) {
    orig.set('prefs', { ...defaults, zone })
    const { periods } = statusProvider(orig)(now)
    assert.deepEqual([periods[0].tokens, periods[2].tokens], [count, count])
  }
})

test('备份中的账号标识可关联但没有邮箱，恢复后仍能更正同一条请求', (t) => {
  const { orig, dest, backup } = setup(t)
  const add = (s: Store, account: string, count: number) =>
    importFile(
      s,
      'date,platform,request_id,account,total_tokens\n' + day + ',Codex,req,' + account + ',' + count,
      'csv',
      true,
    )
  for (const name of ['alpha', 'beta']) {
    const account = name + '@example.invalid'
    add(orig, account, 1200)
    importFile(
      orig,
      'date,platform,kind,amount,currency,account\n' + day + ',ChatGPT,订阅,20,USD,' + account,
      'csv',
      true,
    )
  }
  const dump = backup(orig)
  assert.doesNotMatch(JSON.stringify(dump), /example\.invalid/)
  assert.equal(mergeBackup(dest, dump), 2)
  const { events, expenses } = dest.data()
  assert.notEqual(events[0].account, events[1].account)
  for (const bill of expenses) assert.equal(events.filter((row) => covers(bill, row, day)).length, 1)
  assert.equal(add(dest, 'alpha@example.invalid', 1100).updated, 1)
  assert.deepEqual(
    dest.all().map((x) => x.total),
    [1100, 1200],
  )
  assert.deepEqual(
    backup(dest).events.map((x) => x.account),
    dump.events.map((x) => x.account),
  )
  const more =
    'date,platform,request_id,account,total_tokens\n' + day + ',Codex,new,alpha@example.invalid,900'
  assert.equal(importFile(dest, more, 'csv', true).events, 1)
  const later = dest.data().events.at(-1)!
  assert.equal(later.account, events[0].account)
  assert.equal(expenses.filter((bill) => covers(bill, later, day)).length, 1)
})

test('模型和平台中的文件路径、邮箱与密钥不进入两种同步格式、备份或状态，合法模型与 Token 保留', (t) => {
  const { orig, root } = setup(t)
  const privateLabels = [
    '/Users/private-model',
    'file:///Users/private-model',
    'local:/Users/private-model',
    'C:\\Users\\private-model',
    'prefix D:/private-model',
    'sk-private-model',
    'private-model@example.invalid',
  ]
  const rows = [
    ...privateLabels.map((model) => ({ model, platform: 'Codex' })),
    ...privateLabels.map((platform) => ({ platform, model: 'vendor/model:free' })),
  ]
  const records = rows.map((r, i) => ({ ...r, timestamp: now, request_id: String(i), total_tokens: 100 }))
  assert.equal(importFile(orig, JSON.stringify(records), 'json', true).events, records.length)
  const check = (payload: unknown) => {
    assert.doesNotMatch(JSON.stringify(payload), /private-model/)
    assert.match(JSON.stringify(payload), /vendor\/model:free/)
  }
  for (const island of [true, false]) {
    const status = statusProvider(orig, island)(now)
    check(status)
    assert.equal(status.periods[0].tokens, records.length * 100)
  }
  check(orig.backupData())
  for (const name of ['Drive', 'OneDrive']) {
    const folder = join(root, name)
    mkdirSync(folder)
    configure(orig, { enabled: true, service: 'custom', folder })
    exchange(orig, true)
    const state = syncState(orig)
    assert.equal(state.error, undefined)
    const dir = state.exchangeFolder!
    const files = readdirSync(dir).filter((n) => n.endsWith('.gz'))
    assert.ok(files.length > 0)
    check(files.map((file) => gunzipSync(readFileSync(join(dir, file))).toString()))
  }
})
