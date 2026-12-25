import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { importFile } from '../server/import'
import { defaults, openStore } from '../server/store'
import { statusProvider } from '../server/status'
import { scanAll } from '../server/scan'
import { compactTokens } from '../shared/tokenUnits'

const at = '2026-12-26T10:00:00Z'
const now = Date.parse(at) + 5000
function log(id: string, input: number, output: number, read = 0, messageId = 'm' + id) {
  return JSON.stringify({
    type: 'assistant',
    timestamp: at,
    requestId: id,
    sessionId: 's1',
    message: {
      model: 'claude-opus-5-6',
      id: messageId,
      usage: { input_tokens: input, output_tokens: output, cache_read_input_tokens: read },
    },
  })
}
function setup(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'meter-reimport-'))
  const s = openStore(dir)
  s.set('prefs', { ...defaults, zone: 'UTC', currency: 'USD' })
  t.after(() => {
    s.db.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const menu = statusProvider(s)
  const run = (text: string, commit = true) => importFile(s, text, 'claude-jsonl', commit)
  return { s, run, periods: () => menu(now).periods }
}
test('跨月重导，新增、替换、重复各自计数，预览只读，原地重算日周月和模型价格', (t) => {
  const { s, run, periods } = setup(t)
  const unchanged = log('a', 1000, 500),
    original = log('b', 2000, 400)
  run([unchanged, original].join('\n'))
  const snapshot = s.all(),
    before = periods(),
    epoch = s.get('epoch', '')
  const next = [unchanged, log('b', 2000, 600), log('c', 100, 200)].join('\n')
  const preview = run(next, false)
  assert.deepEqual([preview.events, preview.updated, preview.duplicates, preview.tokenDelta], [1, 1, 1, 200])
  assert.deepEqual(s.all(), snapshot)
  assert.equal(s.get('epoch', ''), epoch)
  assert.deepEqual(run(next), preview)
  assert.notEqual(s.get('epoch', ''), epoch)
  const after = periods()
  for (let i = 0; i < 3; i++) {
    assert.equal(after[i].rows, 3)
    assert.equal(after[i].tokens, 4400)
    assert.ok(Math.abs(after[i].amount! - before[i].amount! - 0.0084) < 1e-9)
    assert.equal(after[i].models[0].tokens, 4400)
    assert.equal(after[i].groups[0].amount, after[i].amount)
  }
  const afterEpoch = s.get('epoch', '')
  const replay = run(next)
  assert.deepEqual([replay.events, replay.updated, replay.duplicates], [0, 0, 3])
  assert.equal(s.get('epoch', ''), afterEpoch)
  assert.deepEqual(periods(), after)
})
test('总量不变的缓存调整和下调都能更新，同一文件取最后有效行，重放文件结果稳定', (t) => {
  const { s, run, periods } = setup(t)
  run(log('a', 1000000, 1000))
  const before = periods()
  const version = s.version()
  const batch = [log('a', 1000000, 1000), log('a', 100000, 1000, 900000), 'bad json'].join('\n')
  const update = run(batch)
  assert.deepEqual(
    [update.events, update.updated, update.duplicates, update.tokenDelta, update.invalid],
    [0, 1, 1, 0, 1],
  )
  assert.equal(s.version(), version)
  assert.equal(periods()[0].tokens, before[0].tokens)
  assert.ok(Math.abs(before[0].amount! - periods()[0].amount! - 3.42) < 1e-9)
  assert.equal(run(batch).updated, 0)
  assert.equal(run(log('a', 100, 2)).tokenDelta, -1000898)
  assert.equal(periods()[0].tokens, 102)
  assert.equal(periods()[0].rows, 1)
})
test('同一 Claude 请求更换消息标识可修正本地记录，手动复扫旧日志不会回滚或重复记账', (t) => {
  const { s, run, periods } = setup(t)
  s.set('src:claude', { dir: s.dir, enabled: true })
  writeFileSync(join(s.dir, 's1.jsonl'), log('req', 100, 8))
  scanAll(s)
  const first = s.all()[0]
  assert.equal(run(log('req', 100, 9, 0, 'changed-msg')).updated, 1)
  scanAll(s, true)
  assert.equal(s.all().length, 1)
  const current = s.all()[0]
  assert.deepEqual([current.id, current.session, current.source], [first.id, first.session, first.source])
  assert.equal(periods()[0].tokens, 109)
  assert.equal(run(log('different', 100, 9, 0, 'changed-msg')).events, 1)
  assert.equal(periods()[0].rows, 2)
})
test('普通 CSV 导入仅更新相同来源和请求，用量变动不影响实付账单', (t) => {
  const { s } = setup(t)
  const csv = (out: number, provider = 'A') =>
    'timestamp,platform,provider,request_id,model,input_tokens,output_tokens\n' +
    at +
    ',Tool,' +
    provider +
    ',r1,claude-opus-5-6,20,' +
    out
  const expense = 'date,platform,kind,amount,currency,bill_id\n2026-12-01,Claude Code,订阅,20,USD,x'
  importFile(s, expense, 'csv', true)
  const paid = s.data().expenses
  importFile(s, csv(10), 'csv', true)
  assert.equal(importFile(s, csv(2), 'csv', true).updated, 1)
  assert.equal(s.all()[0].total, 22)
  assert.equal(importFile(s, csv(40, 'B'), 'csv', true).events, 1)
  assert.equal(importFile(s, expense.replace(',20,', ',40,'), 'csv', true).duplicates, 1)
  assert.deepEqual(s.data().expenses, paid)
})
test('中文 Token 单位按万、亿、万亿换算，小数与进位', () => {
  for (const [n, label] of [
    [0, '0'],
    [9999, '9,999'],
    [10000, '1万'],
    [5000000, '500万'],
    [99999999, '1亿'],
    [125000000, '1.25亿'],
    [12000000000, '120亿'],
    [1e12, '1万亿'],
  ] as const)
    assert.equal(compactTokens(n), label)
})
