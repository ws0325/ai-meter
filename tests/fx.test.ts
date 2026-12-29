import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import * as rates from '../server/publicRates'
import { openStore } from '../server/store'
import { builtFX, pricing } from '../shared/pricing'
import type { FX } from '../shared/types'

const base = 'https://api.frankfurter.dev/v2/rates?'
const latest = base + 'base=USD&quotes=CNY,MYR'
const range = base + 'from=2026-12-24&base=USD&quotes=CNY,MYR'
const backup = 'https://open.er-api.com/v6/latest/USD'
const start = '2026-12-24',
  middle = '2026-12-28',
  today = '2026-12-29'
const pair = (date: string, rate: number) => [
  { date, base: 'USD', quote: 'MYR', rate: 4 },
  { date, base: 'USD', quote: 'CNY', rate },
]
function entry(day: string, CNY: number, source = 'Frankfurter'): FX {
  return { id: day, day, CNY, MYR: 4, source }
}
function mock(t: TestContext, respond: (url: string) => unknown) {
  const calls: string[] = []
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    calls.push(url)
    assert.equal(init.redirect, 'error')
    assert.equal(init.cache, 'no-store')
    assert.equal(init.body, undefined)
    const data = await respond(url)
    return data ? Response.json(data) : new Response('', { status: 503 })
  })
  return calls
}
function ledger(t: TestContext, rows: FX[]) {
  const dir = mkdtempSync(join(tmpdir(), 'quotawink-fx-'))
  const store = openStore(dir)
  t.after(() => {
    store.db.close()
    rmSync(dir, { recursive: true, force: true })
  })
  store.set('fx', rows)
  return store
}

test('fxToday 读取 Frankfurter v2 乱序数组，只返回同一天的两个 USD 报价，不用缓存', async (t) => {
  const calls = mock(t, () => [
    pair(today, 6.68)[1],
    ...pair(middle, 6.7),
    pair(today, 6.68)[0],
    { ...pair(today, 8)[1], base: 'EUR' },
    { ...pair(today, 9)[1], quote: 'EUR' },
  ])
  assert.deepEqual(await rates.fxToday(), entry(today, 6.68))
  assert.deepEqual(calls, [latest])
})

test('不混用不同日期或无效数值，备用源只取 UTC 更新日和人民币、马币', async (t) => {
  const calls = mock(t, (url) =>
    url === backup
      ? {
          base_code: 'USD',
          result: 'success',
          time_last_update_unix: Date.parse(middle + 'T23:59:59Z') / 1000,
          rates: { CNY: 6.81, MYR: 4, EUR: 0.92 },
        }
      : [pair(today, 7)[1], pair(middle, 6)[0], pair(middle, 0)[1], ...pair('2026-02-30', 3)],
  )
  assert.deepEqual(await rates.fxToday(), entry(middle, 6.81, 'ExchangeRate-API'))
  assert.deepEqual(calls, [latest, backup])
})

test('区间含起点且只写完整报价，同日更正、手动优先、按日期回算并幂等', async (t) => {
  const store = ledger(t, [entry(start, 7), entry('2026-12-20', 6)])
  const calls = mock(t, (url) => {
    if (url === latest) return pair(today, 6.68)
    if (url === range)
      return [
        ...pair('2026-12-20', 8),
        ...pair(start, 6.69),
        ...pair('2026-12-27', 6.61),
        ...pair(middle, 6.66),
        ...pair(today, 6.8),
      ]
  })
  const pending = rates.refreshFx(store, today)
  // A manual edit from another window lands before either request completes.
  const edited = entry('2026-12-27', 7.9, '手动')
  store.set('fx', [edited, ...store.data().fx])
  const result = await pending
  assert.equal(result.day, today)
  assert.deepEqual(calls.sort(), [latest, range].sort())
  const rows = store.data().fx
  assert.deepEqual(
    rows.slice().sort((a, b) => a.day.localeCompare(b.day)),
    [entry('2026-12-20', 6), entry(start, 6.69), edited, entry(middle, 6.66), entry(today, 6.68)],
  )
  const ctx = pricing([], rows, 'CNY')
  assert.equal(ctx.convert(1, 'USD', '2026-12-26'), 6.69)
  assert.equal(ctx.convert(1, 'USD', middle), 6.66)
  await rates.refreshFx(store, today)
  assert.equal(calls.length, 3)
  assert.equal(calls[2], latest)
  assert.deepEqual(store.data().fx, rows)
})

test('保留手动起点和当天手填值，旧接口日期不得冒充今天', async (t) => {
  const manual = entry(start, 7.7, '手动')
  const store = ledger(t, [manual])
  let latestDay = start
  mock(t, (url) => (url === range ? [...pair(start, 6.1), ...pair(middle, 6.6)] : pair(latestDay, 6.1)))
  assert.equal((await rates.refreshFx(store, today)).day, middle)
  assert.deepEqual(
    store.data().fx.find((r) => r.day === start),
    manual,
  )
  latestDay = today
  const own = entry(today, 7.2, '手动')
  store.set('fx', [own])
  await rates.refreshFx(store, today)
  assert.deepEqual(
    store.data().fx.find((r) => r.day === today),
    own,
  )
})

test('区间暂时失败仍可使用最新报价，下次重试原缺口，全部请求失败保留账本', async (t) => {
  const store = ledger(t, [entry(start, 7)])
  let attempt = 1
  const calls = mock(t, (url) => {
    if (attempt === 3) return
    if (url === latest) return pair(today, 6.8)
    if (url === range && attempt === 2)
      return [...pair(start, 6.6), ...pair(middle, 6.7), ...pair(today, 6.8)]
  })
  assert.equal((await rates.refreshFx(store, today)).pending, true)
  assert.equal(store.data().fx.length, 2)
  attempt++
  assert.equal((await rates.refreshFx(store, today)).pending, false)
  assert.equal(calls.filter((url) => url === range).length, 2)
  assert.equal(store.data().fx.length, 3)
  attempt++
  const before = store.data().fx
  await assert.rejects(rates.refreshFx(store, today))
  assert.deepEqual(store.data().fx, before)
})

test('内置汇率保留 ECB 历史，并带有 v2 的最新基准报价', () => {
  assert.equal(builtFX.find((r) => r.day === '2026-12-23')?.source, 'Frankfurter · ECB')
  for (const day of [start, middle, today]) {
    const row = builtFX.find((r) => r.day === day)
    assert.ok(row && row.CNY > 0 && row.MYR > 0 && row.source === 'Frankfurter')
  }
})

test('某天只返回一种货币时先跳过，下次再补，保留其他完整日期', async (t) => {
  const store = ledger(t, [entry(start, 7)])
  let complete = false
  mock(t, (url) =>
    url === latest
      ? pair(today, 6.7)
      : url === range
        ? [...pair(start, 6.8), ...pair(middle, 6.71).slice(complete ? 0 : 1), ...pair(today, 6.7)]
        : undefined,
  )
  assert.equal((await rates.refreshFx(store, today)).pending, true)
  assert.deepEqual(store.data().fx, [entry(start, 6.8), entry(today, 6.7)])
  complete = true
  assert.equal((await rates.refreshFx(store, today)).pending, false)
  assert.deepEqual(
    store.data().fx.find((x) => x.day === middle),
    entry(middle, 6.71),
  )
})

test('最新端点不可用时，同日优先用区间里的 Frankfurter 报价', async (t) => {
  const store = ledger(t, [entry(start, 7)])
  mock(t, (url) =>
    url === backup
      ? {
          result: 'success',
          base_code: 'USD',
          time_last_update_utc: 'Tue, 29 Dec 2026 00:02:31 +0000',
          rates: { CNY: 6.99, MYR: 4 },
        }
      : url === range
        ? [...pair(start, 6.5), ...pair(today, 6.7)]
        : undefined,
  )
  await rates.refreshFx(store, today)
  assert.deepEqual(
    store.data().fx.find((x) => x.day === today),
    entry(today, 6.7),
  )
})

test('启动检查缺口、手动刷新和定点任务共用一次请求，齐全后重开不联网', async (t) => {
  const store = ledger(t, [entry(start, 6.61), entry(today, 7.77, '手动')])
  const calls = mock(t, (url) =>
    url === range ? [...pair(start, 6.6), ...pair(middle, 6.65), ...pair(today, 6.7)] : pair(today, 6.7),
  )
  const run = rates.createFxRefresh(store, () => today)
  const [a, b, c] = await Promise.all([run('auto-fx'), run('daily-fx'), run('update-fx')])
  assert.equal(a.day, today)
  assert.deepEqual(a, b)
  assert.deepEqual(a, c)
  assert.equal(calls.length, 2)
  assert.ok(calls.includes(range))
  assert.equal(store.data().fx.find((r) => r.day === middle)?.CNY, 6.65)
  assert.equal(store.data().fx.find((r) => r.day === today)?.CNY, 7.77)
  await rates.createFxRefresh(store, () => today)('auto-fx')
  assert.equal(calls.length, 2)
})

test('同日重开只查本地，定点复核自动报价，跨日离线不影响手动重试', async (t) => {
  const store = ledger(t, [entry(middle, 6.6)])
  let online = true
  let now = middle
  const calls = mock(t, (url) => (online && url === latest ? pair(now, 6.78) : undefined))
  const run = rates.createFxRefresh(store, () => now)
  await run('auto-fx')
  assert.equal(calls.length, 0)
  await run('daily-fx')
  assert.equal(store.data().fx[0].CNY, 6.78)
  assert.equal(calls.length, 1)
  now = today
  online = false
  await assert.rejects(run('auto-fx'))
  assert.equal(store.data().fx[0].day, middle)
  online = true
  assert.equal((await run('update-fx')).day, today)
})
