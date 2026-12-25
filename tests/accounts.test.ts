import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { gzipSync } from 'node:zlib'
import { openStore } from '../server/store'
import { scanOrca, decodeHistory, decodeReadings } from '../server/orca'
import { visibleWindows, codexLimits, orcaLimits } from '../server/accounts'
import { normalize } from '../server/parse'
import { statusProvider } from '../server/status'
const at = Date.parse('2026-12-25T02:12:00Z'),
  reset = at + 123456000
const fixture = () => ({
  schemaVersion: 7,
  sources: [
    {
      path: 'private-name',
      ownedDedupeKeys: ['msg_m:req_a', 'msg_n:req_b'],
      parseResumeState: {
        tokenCodecVersion: 1,
        ownedTokenColumns: [2, [1, 4], [3, 5], 8, 7, 0],
        projections: [
          {
            day: '2026-12-25',
            model: 'claude-opus-5-6',
            sessionId: 'raw-session',
            projectKey: 'private-name',
          },
        ],
      },
      dailyAggregates: [
        {
          day: '2026-12-25',
          model: 'claude-opus-5-6',
          projectKey: 'private-name',
          turnCount: 2,
          inputTokens: 4,
          outputTokens: 5,
          cacheReadTokens: 8,
          cacheWriteTokens: 16,
          cacheWrite1hTokens: 14,
        },
      ],
    },
  ],
})
test('Orca 来源逐列解码，日汇总不符时拒绝写入；不保留原始标识', () => {
  const f = fixture(),
    { rows, skipped } = decodeHistory(f, 'test')
  assert.equal(skipped, 0)
  assert.deepEqual(
    rows.map((u) => [u.total, u.recordedDay, u.read, u.writeLong]),
    [
      [14, '2026-12-25', 3, 7],
      [19, '2026-12-25', 5, 7],
    ],
  )
  assert.doesNotMatch(JSON.stringify(rows), /raw-session|private-name|msg_m|req_b/)
  f.sources[0].dailyAggregates[0].inputTokens = 18
  assert.deepEqual(decodeHistory(f, 'test'), { rows: [], skipped: 1 })
  assert.throws(() => decodeHistory({ ...f, schemaVersion: 8 }, 'test'))
})
test('Orca 先到时保留来源日期，原始日志补到后升级精确时间，重复检查不重计', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'orca-meter-')),
    s = openStore(dir)
  t.after(() => {
    s.db.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const src = { ...s.sources().find((x) => x.key === 'orcaClaude')!, dir, enabled: true }
  writeFileSync(join(dir, 'orca-claude-usage-sources.json'), gzipSync(JSON.stringify(fixture())))
  assert.equal(scanOrca(s, src).added, 2)
  assert.equal(scanOrca(s, src).bytes, 0)
  const old = s.get('epoch', '')
  const event = normalize(
    'claude',
    {
      type: 'assistant',
      timestamp: at,
      requestId: 'req_a',
      message: {
        id: 'msg_m',
        model: 'claude-opus-5-6',
        usage: {
          input_tokens: 2,
          output_tokens: 1,
          cache_read_input_tokens: 3,
          cache_creation_input_tokens: 8,
        },
      },
    },
    {},
    s.device,
  ).row!
  assert.equal(s.write(event), 0)
  assert.notEqual(s.get('epoch', ''), old)
  assert.equal(scanOrca(s, src, true).added, 0)
  assert.equal(s.all().length, 2)
  assert.equal(s.lastClaude(), at)
  assert.equal(statusProvider(s)(at + 1000).periods[0].tokens, 33)
})
test('额度只采信账号时间戳，不按窗口推算；过期、缺失和失败不可当成满额', () => {
  const windows = codexLimits(
    {
      rateLimits: {
        primary: { windowDurationMins: 900, usedPercent: 38, resetsAt: reset / 1000 },
        secondary: { windowDurationMins: 5, usedPercent: 2 },
      },
    },
    at,
  )
  assert.deepEqual(
    windows.map((w) => [w.minutes, w.reset, w.percent]),
    [[900, reset, 38]],
  )
  const c = orcaLimits({
    claude: { activeAccountId: 'private' },
    rateLimits: {
      claude: {
        status: 'ok',
        updatedAt: at,
        session: { windowMinutes: 300, usedPercent: 67, resetsAt: reset },
        weekly: { windowMinutes: 10080, usedPercent: 60, resetsAt: null },
      },
    },
  })
  assert.deepEqual(
    c.map((w) => [w.minutes, w.reset, w.percent]),
    [[300, reset, 67]],
  )
  assert.doesNotMatch(JSON.stringify(c), /private/)
  assert.deepEqual(
    orcaLimits({
      rateLimits: {
        claude: {
          status: 'error',
          updatedAt: at,
          session: { windowMinutes: 300, usedPercent: 67, resetsAt: reset },
        },
      },
    }),
    [],
  )
  assert.deepEqual(
    visibleWindows(c, { claude: { windows: c, linked: true, verified: false, message: '', checked: at } }),
    [],
  )
  const samples = decodeReadings({
    version: 1,
    series: {
      'local|claude|private|weekly': {
        windowMinutes: 10080,
        points: [
          [at / 1000, 65, reset / 1000],
          [(at + 1000) / 1000, 0, null],
        ],
      },
      'local|other|private|session': { windowMinutes: 10, points: [[at, 0, reset]] },
    },
  })
  assert.deepEqual(
    samples.map((w) => [w.percent, w.reset]),
    [[65, reset]],
  )
})
