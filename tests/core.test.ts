import test from 'node:test'
import assert from 'node:assert/strict'
import {
  mkdtempSync,
  rmSync,
  writeFileSync,
  appendFileSync,
  mkdirSync,
  renameSync,
  symlinkSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { openStore, defaults, storageRoot } from '../server/store'
import { normalize, type Cursor } from '../server/parse'
import { scanSource } from '../server/scan'
import { builtPrices, builtFX, pricing } from '../shared/pricing'
import type { Usage, Source, Adapter } from '../shared/types'
import { mergeBackup, importFile } from '../server/import'
import { parseTable } from '../server/publicRates'
const iso = '2026-12-20T09:45:10.321Z',
  at = Date.parse(iso)
const base: Usage = {
  id: 'test',
  timestamp: at,
  model: 'claude-opus-5-5',
  total: 150,
  input: 100,
  output: 50,
  read: 50,
  write: 10,
  writeLong: 5,
  device: 'dev',
  client: 'Claude Code',
  platform: 'Claude Code',
  confidence: '记录',
  source: 'claude',
}
const usd = pricing(builtPrices, builtFX, 'USD')
function close(a: number, b: number) {
  assert.ok(Math.abs(a - b) < 1e-9, a + ' ≠ ' + b)
}
const usage = (key: Adapter, d: any, state: Cursor = {}) =>
  normalize(key, { timestamp: iso, ...d }, state, 'dev').row!
function claude(id = 'id') {
  return {
    type: 'assistant',
    timestamp: iso,
    sessionId: 'session',
    cwd: '/private/test',
    requestId: id,
    message: {
      model: 'claude-opus-5-5',
      id,
      content: 'secret-text',
      usage: {
        input_tokens: 40,
        cache_read_input_tokens: 50,
        cache_creation_input_tokens: 10,
        cache_creation: { ephemeral_1h_input_tokens: 5 },
        output_tokens: 50,
        output_tokens_details: { thinking_tokens: 20 },
      },
    },
  }
}
function codex(total: number, amount = 120) {
  return {
    type: 'event_msg',
    timestamp: iso,
    payload: {
      type: 'token_count',
      info: {
        total_token_usage: { total_tokens: total },
        last_token_usage: {
          input_tokens: 100,
          cached_input_tokens: 65,
          output_tokens: 20,
          reasoning_output_tokens: 5,
          total_tokens: amount,
        },
      },
      rate_limits: {
        limit_id: 'codex',
        primary: { used_percent: 40, window_minutes: 300, resets_at: at / 1000 + 500 },
      },
    },
  }
}
function fixture(t: any, key: Adapter = 'claude') {
  const root = mkdtempSync(join(tmpdir(), 'meter-test-')),
    dir = join(root, 'logs')
  mkdirSync(dir)
  const store = openStore(root)
  t.after(() => {
    store.db.close()
    rmSync(root, { recursive: true, force: true })
  })
  const src: Source = { key, dir, enabled: true, exists: true, status: 'ready' }
  const scan = () => scanSource(store, src)
  return { root, dir, store, scan, file: join(dir, 'session.jsonl') }
}
test('Claude Code 独立缓存合并入输入，推理不重加；匿名化存储', () => {
  const r = usage('claude', claude())
  assert.deepEqual(
    [r.input, r.read, r.write, r.writeLong, r.output, r.reasoning, r.total],
    [100, 50, 10, 5, 50, 20, 150],
  )
  assert.doesNotMatch(JSON.stringify(r), /secret-text|private|test/)
  assert.equal(r.provider, undefined)
  const q = usd.quote(r)!
  close(q.amount, (40 * 4 + 50 * 0.2 + 5 * 5 + 5 * 8 + 50 * 20) / 1e6)
  assert.equal(q.reference, true)
})
test('Codex 使用本次消耗，跳过累计快照、保留额度更新', () => {
  const s: Cursor = {}
  usage('codex', { type: 'session_meta', payload: { id: 'a', cwd: '/private', model_provider: 'openai' } }, s)
  usage('codex', { type: 'turn_context', payload: { model: 'gpt-6.2-sol' } }, s)
  const x = usage('codex', codex(983220), s)
  assert.equal(x.total, 120)
  assert.equal(x.input, 100)
  assert.equal(x.model, 'gpt-6.2-sol')
  const second = normalize('codex', codex(983220), s, 'dev')
  assert.equal(second.row, undefined)
  assert.equal(second.windows?.[0].percent, 40)
  const y = usage('codex', codex(983340), s)
  assert.notEqual(x.id, y.id)
  assert.notEqual(x.id, usage('codex', codex(983220), { session: 'other' }).id)
})
test('Codex 只有总量时不填零、不计价', () => {
  const x = codex(500)
  Object.assign(x.payload.info.last_token_usage, { input_tokens: 0, output_tokens: 0, total_tokens: 500 })
  const r = usage('codex', x)
  assert.equal(r.input, undefined)
  assert.equal(r.output, undefined)
  assert.equal(r.total, 500)
  assert.equal(usd.quote(r), undefined)
})
test('Gemini、Qwen 处理单列推理和缓存，按声明总量去重', () => {
  for (const [key, d] of [
    ['gemini', { type: 'gemini', tokens: { total: 36, input: 30, cached: 20, output: 4, thoughts: 2 } }],
    [
      'qwen',
      {
        type: 'assistant',
        usageMetadata: {
          promptTokenCount: 30,
          cachedContentTokenCount: 20,
          candidatesTokenCount: 4,
          thoughtsTokenCount: 2,
          totalTokenCount: 36,
        },
      },
    ],
  ] as const) {
    const r = usage(key, d)
    assert.deepEqual([r.total, r.input, r.read, r.output, r.reasoning], [36, 30, 20, 6, 2])
  }
})
test('Kimi 过滤 session 汇总并解析两种 wire 结构', () => {
  const r = {
    type: 'usage.record',
    usageScope: 'turn',
    time: at,
    usage: { inputOther: 20, inputCacheRead: 5, inputCacheCreation: 3, output: 7 },
  }
  assert.equal(usage('kimi', r).total, 35)
  assert.equal(usage('kimi', { ...r, usageScope: 'session' }), undefined)
  assert.equal(
    usage('kimi', {
      message: {
        type: 'StatusUpdate',
        payload: { token_usage: { input_other: 30, input_cache_read: 8, output: 11 } },
      },
    }).total,
    49,
  )
})
test('OpenCode reasoning 独立计入输出，不应重复计入原始 total', () => {
  const r = usage('opencode', {
    role: 'assistant',
    id: 'id',
    created: at,
    completed: at + 300,
    tokens: { input: 10, output: 2, reasoning: 5, cache: { read: 5, write: 1 }, total: 23 },
  })
  assert.deepEqual([r.input, r.output, r.total, r.duration], [16, 7, 23, 300])
})
test('长上下文阈值含缓存，超过 272k 后所有输入输出切换计价', () => {
  const input = 272000,
    x = {
      ...base,
      input,
      model: 'gpt-6.3-astra',
      output: 100,
      total: input + 100,
      write: 0,
      writeLong: 0,
      read: 200000,
    }
  const q = usd.quote(x)!
  assert.equal(q.long, false)
  close(q.amount, (72000 * 8 + 200000 * 0.4 + 100 * 40) / 1e6)
  const long = usd.quote({ ...x, input: input + 1, total: input + 101 })!
  assert.equal(long.long, true)
  close(long.amount, (72001 * 16 + 200000 * 0.8 + 100 * 60) / 1e6)
})
test('官方等效费用独立于实付 $20 和未知字段，跨版本计价', () => {
  const x = { ...base, input: 5000000, read: 0, write: 0, writeLong: 0, output: 21500000, total: 26500000 }
  assert.equal(usd.quote(x)?.amount, 450)
  assert.equal(usd.quote({ ...x, actual: 20, currency: 'USD' })?.amount, 450)
  assert.equal(usd.quote({ ...base, model: 'custom' }), undefined)
  const user = {
    ...builtPrices.find((x) => x.model === base.model)!,
    from: '2026-12-19',
    input: 1,
    reference: false,
  }
  const prices = pricing([...builtPrices, user], builtFX, 'USD')
  assert.equal(prices.quote(x)?.amount, 435)
  assert.equal(prices.quote({ ...x, timestamp: Date.parse('2026-12-18') })?.amount, 450)
})
test('历史汇率沿用此前报价，新增未来汇率不影响过去，缺汇率不臆造', () => {
  const q = pricing(
    [],
    ['2026-01-01', '2026-02-01'].map((day, i) => ({ id: day, source: 'test', CNY: 7 + i, MYR: 4 + i, day })),
    'MYR',
  )
  assert.equal(q.convert(70, 'CNY', '2026-01-03'), 40)
  assert.equal(q.convert(5, 'USD', '2025-12-01'), undefined)
  assert.equal(q.convert(2, 'MYR', '2025-12-01'), 2)
})
test('目录增量、残行、重复记录、跨进程重启、轮换与匿名元数据', (t) => {
  const { store, file, root, dir, scan } = fixture(t)
  const record = JSON.stringify(claude()) + '\n'
  writeFileSync(file, record + record + 'bad\n' + JSON.stringify(claude('2')).slice(0, 40))
  assert.equal(scan().added, 1)
  assert.equal(scan().added, 0)
  appendFileSync(file, JSON.stringify(claude('2')).slice(40) + '\n')
  assert.equal(scan().added, 1)
  assert.equal(scan().bytes, 0)
  renameSync(file, join(dir, 'archived.jsonl'))
  writeFileSync(file, JSON.stringify(claude('3')))
  assert.equal(scan().added, 1)
  assert.equal(scan().added, 0)
  const other = openStore(root)
  assert.equal(other.all().length, 3)
  other.db.close()
  assert.doesNotMatch(
    JSON.stringify(store.db.prepare('SELECT * FROM cursors').all()),
    /secret-text|private|session.jsonl/,
  )
  writeFileSync(join(root, 'external.jsonl'), JSON.stringify(claude('4')))
  symlinkSync(join(root, 'external.jsonl'), join(dir, 'escape.jsonl'))
  assert.equal(scan().added, 0)
})
test('ZCode 数据库和 rollout 同一 trace 只计一次，独立日志保留', (t) => {
  const { dir, scan, store } = fixture(t, 'zcode')
  mkdirSync(join(dir, 'db'))
  mkdirSync(join(dir, 'rollout'))
  const db = new DatabaseSync(join(dir, 'db/db.sqlite'))
  db.exec(
    `create table session(id,directory);create table model_usage(id,session_id,model_id,started_at,input_tokens,output_tokens,status,trace_id);insert into session values('s','/path');insert into model_usage values('id','s','glm',${at},9,1,'completed','trace');`,
  )
  db.close()
  writeFileSync(
    join(dir, 'rollout/model-io-1.jsonl'),
    ['trace', 'other']
      .map((traceId) =>
        JSON.stringify({
          type: 'model_io',
          model: { modelId: 'glm' },
          startedAt: at + 7,
          sessionId: 's',
          traceId,
          response: { usage: { inputTokens: 9, outputTokens: 1 } },
        }),
      )
      .join('\n'),
  )
  assert.equal(scan().added, 2)
  assert.equal(store.all().length, 2)
})
test('不存在的目录与空目录正常处理', (t) => {
  const { scan, dir, store } = fixture(t)
  scan()
  assert.equal(store.sources().find((x) => x.key === 'claude')?.status, '暂无日志')
  rmSync(dir, { recursive: true })
  scan()
  assert.equal(store.sources().find((x) => x.key === 'claude')?.status, '未找到目录')
})
test('CSV 导入预览、幂等、账单拆分、损坏数据与备份合并', (t) => {
  const { store: s } = fixture(t)
  const csv =
    'date,platform,kind,amount,currency,bill_id\n2026-12-01,Claude Code,订阅,20,USD,1\n2026-12-02,Claude Code,充值,50,USD,2'
  assert.equal(importFile(s, csv, 'csv', false).expenses, 2)
  assert.equal(s.data().expenses.length, 0)
  assert.equal(importFile(s, csv, 'csv', true).expenses, 2)
  assert.equal(importFile(s, csv, 'csv', true).duplicates, 2)
  const text =
    JSON.stringify({
      timestamp: iso,
      platform: 'X',
      input_tokens: 100,
      output_tokens: 50,
      cache_read_tokens: 90,
      request_id: '123',
      prompt: 'secret',
    }) + '\nbroken'
  assert.equal(importFile(s, text, 'jsonl', true).invalid, 1)
  assert.equal(s.all()[0].total, 150)
  assert.equal(s.all()[0].actual, undefined)
  assert.equal(importFile(s, JSON.stringify(s.all()), 'json', true).duplicates, 1)
  const b = { ...s.data(), prefs: defaults, format: 'argus-ai-usage-v1' }
  assert.equal(mergeBackup(s, b), 0)
  assert.equal(mergeBackup(s, { ...b, format: 'ai-meter-v1' }), 0)
  assert.doesNotMatch(JSON.stringify(b), /secret/)
  assert.throws(() => mergeBackup(s, { ...b, events: [{ ...base, total: -1 }] }))
})
test('网关和导入平台独立；不同服务使用同一模型分开归类', (t) => {
  const { store: s } = fixture(t)
  const records = ['OpenRouter', 'DeepSeek'].map((provider) => ({
    platform: provider,
    client: 'Tool',
    timestamp: iso,
    provider,
    model: 'deepseek-flash',
    total_tokens: 100,
    request_id: 1,
  }))
  assert.equal(importFile(s, JSON.stringify(records), 'json', true).events, 2)
  assert.deepEqual(
    s.all().map((r) => r.vendor),
    ['DeepSeek', 'DeepSeek'],
  )
  assert.equal(usd.quote(s.all()[0]), undefined)
})
test('公开报价解析拒绝失去阈值或列数错误的表', () => {
  const line = '| gpt-6.2-sol | $2 | $10 | $0.10 | $2.50 | $5 | $4 | $15 | $0.20 | $5 | $10 |'
  assert.equal(parseTable(line, 'openai', iso).length, 0)
  assert.equal(parseTable('272,000\n' + line, 'openai', iso)[0].outFactor, 1.5)
  assert.equal(parseTable('| Claude Opus 5.6 | $2 |', 'claude', iso).length, 0)
})
test('Cursor Included 行仅保留用量；OpenAI 金额与抵扣分账', (t) => {
  const { store: s } = fixture(t)
  const csv =
    'Date,Kind,Model,Input Tokens (w/ Cache Write),Cache Read,Output Tokens,Total Tokens,Cost\n2026-11-01T14:30:00Z,Included,claude-opus-5-5,20,50,30,100,Included'
  assert.equal(importFile(s, csv, 'csv', true).events, 1)
  const r = s.all()[0]
  assert.equal(r.input, 70)
  assert.equal(r.actual, undefined)
  assert.equal(r.total, 100)
  const costs =
    'start_time_iso,amount_value,amount_currency,line_item,project_id\n2026-11-01T00:00:00Z,15,usd,api,p1\n2026-11-01T00:00:00Z,-2,usd,grant,p1'
  assert.equal(importFile(s, costs, 'csv', true).expenses, 2)
  assert.deepEqual(
    s.data().expenses.map((x) => [x.kind, x.amount]),
    [
      ['API 消费', 15],
      ['抵扣', 2],
    ],
  )
  assert.equal(importFile(s, costs, 'csv', true).duplicates, 2)
})
test('用量导出回读 ISO 文本和 CSV 数字，保留跨设备主键', (t) => {
  const { store: s } = fixture(t)
  const row = { ...base, timestamp: iso }
  assert.equal(importFile(s, JSON.stringify([row]), 'json', true).events, 1)
  const csv = Object.keys(row).join(',') + '\n' + Object.values(row).join(',')
  assert.equal(importFile(s, csv, 'csv', true).duplicates, 1)
  assert.equal(s.all()[0].timestamp, at)
})
test('仅累计值的 Codex 日志使用计数器差分，不虚构请求次数', () => {
  const state: Cursor = {}
  const snap = (n: number) => ({
    type: 'event_msg',
    payload: {
      type: 'token_count',
      info: { total_token_usage: { input_tokens: n, output_tokens: 10, total_tokens: n + 10 } },
    },
  })
  const first = usage('codex', snap(300), state)
  assert.equal(first.total, 310)
  const next = usage('codex', snap(502), state)
  assert.equal(next.total, 202)
  assert.equal(next.output, 0)
  assert.equal(next.requests, undefined)
  assert.equal(usage('codex', snap(502), state), undefined)
})
test('QuotaWink reopens both generations of desktop ledger without moving either', (t) => {
  const { root } = fixture(t)
  for (const platform of ['darwin', 'win32', 'linux'] as const) {
    const local = join(root, 'Local')
    const current = storageRoot(root, platform, local)
    assert.match(current, /Argus AI Usage|\.argus-ai-usage/)
    const old = current.replace('Argus AI Usage', 'AI Meter').replace('.argus-ai-usage', '.ai-meter')
    const previous = openStore(old)
    const id = previous.device
    previous.db.close()
    const reopened = openStore(storageRoot(root, platform, local))
    assert.equal(reopened.device, id)
    reopened.db.close()
    const published = openStore(current)
    const publishedId = published.device
    published.db.close()
    assert.equal(storageRoot(root, platform, local), current)
    const again = openStore(storageRoot(root, platform, local))
    assert.equal(again.device, publishedId)
    assert.notEqual(again.device, id)
    again.db.close()
  }
})
test('Four language billing labels resolve to the same entries and preserve unrecognized rows as invalid', (t) => {
  const { store: s } = fixture(t)
  const importCharges = (categories: string[]) =>
    importFile(
      s,
      'date,platform,kind,amount,currency\n' +
        categories.map((kind, i) => '2026-12-01,Example,' + kind + ',' + (i + 1) + ',USD').join('\n'),
      'csv',
      true,
    )
  assert.equal(
    importCharges(['Subscription', 'API spend', 'Quota purchase', 'Top-up', 'Credit', 'Grant']).expenses,
    6,
  )
  for (const kinds of [
    ['订阅', 'API 消费', '额度购买', '充值', '抵扣', '赠送'],
    ['サブスクリプション', 'API 利用料', '使用枠の購入', 'チャージ', '割引', '付与'],
    ['구독', 'API 지출', '한도 구매', '충전', '차감', '지급'],
    ['subscription', 'api', 'quota', 'topup', 'credit', 'grant'],
  ])
    assert.equal(importCharges(kinds).duplicates, 6)
  assert.equal(importCharges(['not-a-billing-type']).invalid, 1)
  assert.equal(s.data().expenses.length, 6)
})
