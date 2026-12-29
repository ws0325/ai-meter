import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { createPriceRefresh } from '../server/priceRefresh'
import { statusProvider } from '../server/status'
import { defaults, openStore } from '../server/store'
import { catalogUrl, isCatalogPrice, links, pricing } from '../shared/pricing'
import type { Price, Usage } from '../shared/types'

const now = Date.parse('2026-12-29T10:00:00Z')
const hour = 3600_000
const model = 'gemini-4-carbon'
const catalog = { google: { models: { [model]: { cost: { input: 4, output: 20, cache_read: 0.2 } } } } }
const row = (id: string, name = model): Usage => ({
  id,
  model: name,
  timestamp: Date.parse('2026-12-20T08:00:00Z'),
  input: 100000,
  output: 2000,
  total: 102000,
  read: 50000,
  cached: 50000,
  write: 0,
  platform: 'Gemini · Antigravity',
  client: 'Gemini · Antigravity',
  source: 'antigravity',
  device: 'local-test-only',
  confidence: '记录',
})
const vendor = (name: string, input = 8): Price => ({
  id: 'official-' + name,
  model: name,
  from: '2026-12-29',
  input,
  output: 40,
  read: 0.4,
  currency: 'USD',
  source: links.google,
})
function ledger(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'quotawink-prices-'))
  const store = openStore(dir)
  t.after(() => {
    store.db.close()
    rmSync(dir, { recursive: true, force: true })
  })
  store.set('prefs', { ...defaults, zone: 'UTC', currency: 'USD' })
  return store
}
const available = async () => ({ prices: [vendor('other')], failed: [] as string[] })

test('新型号同时触发扫描、启动、开窗、每日与手动，只下载一次固定公开文件，304 不变，官网随后回算历史', async (t) => {
  const store = ledger(t)
  const usage = { ...row('only', 'private-test-alias'), modelLabel: model }
  store.write(usage)
  store.set('expenses', [
    {
      id: 'sub',
      kind: '订阅',
      platform: 'Google AI Pro',
      day: '2026-12-16',
      amount: 0.1,
      currency: 'USD',
    },
  ])
  const status = statusProvider(store, true)
  assert.equal(status(now).periods[2].amount, undefined)
  assert.equal(status(now).planValue, undefined)
  const requests: unknown[] = []
  const server = createServer((req, res) => {
    const tag = req.headers['if-none-match']
    requests.push([req.method, req.url, tag])
    if (tag === '"v1"') res.writeHead(304).end()
    else res.writeHead(200, { ETag: '"v1"' }).end(JSON.stringify(catalog))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.close()
    server.closeAllConnections()
  })
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  const localFetch = globalThis.fetch
  const calls: [string, RequestInit][] = []
  let published = false
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    calls.push([url, init])
    if (url === catalogUrl) return localFetch('http://127.0.0.1:' + address.port + '/api.json', init)
    if (published && url === links.google + '.md') {
      const table = [
        '## Gemini Carbon',
        '*[`gemini-4-carbon`](/docs/models/gemini-4-carbon)*',
        'Standard',
        '<table><tr><th>Feature</th><th>Free</th><th>Paid Tier, per 1M tokens in USD</th></tr>',
        '<tr><th>Input price</th><td>Free</td><td>$8</td></tr>',
        '<tr><th>Output price</th><td>Free</td><td>$40</td></tr>',
        '<tr><th>Context caching price</th><td>Free</td><td>$0.4</td></tr></table>',
      ]
      return new Response(table.join('\n'))
    }
    return new Response('', { status: 503 })
  })
  const states: { running: boolean; due: boolean }[] = []
  const service = createPriceRefresh(store, { now: () => now, changed: () => states.push(service.state()) })
  const version = store.version()
  const runs = (['scan', 'auto', 'auto', 'auto', 'manual'] as const).map((trigger) =>
    service.refresh(trigger),
  )
  assert.ok(runs.every((p) => p === runs[0]))
  const [result] = await Promise.all(runs)
  assert.equal(result.updated, 1)
  assert.equal(calls.length, Object.keys(links).length + 1)
  assert.equal(calls.at(-1)?.[0], catalogUrl)
  assert.deepEqual(requests, [['GET', '/api.json', undefined]])
  assert.deepEqual(states, [
    { running: true, due: false },
    { running: false, due: false },
  ])
  assert.equal(store.version(), version)
  assert.deepEqual(store.all(), [usage])
  const dashboard = () => pricing(store.data(version).prices, [], 'USD').quote(usage)
  assert.equal(dashboard()?.value, 0.25)
  assert.equal(dashboard()?.approx, true)
  assert.equal(status(now).periods[2].amount, 0.25)
  assert.equal(status(now).planValue?.multiple, 2.5)
  const snapshot = store.rawValue('prices')
  const reopened = createPriceRefresh(store, { now: () => now })
  assert.equal((await reopened.refresh('manual')).updated, 0)
  assert.equal(store.rawValue('prices'), snapshot)
  assert.deepEqual(requests[1], ['GET', '/api.json', '"v1"'])
  published = true
  await reopened.refresh('manual')
  assert.equal(requests.length, 2)
  assert.equal(dashboard()?.value, 0.5)
  assert.equal(status(now).periods[2].amount, 0.5)
  assert.equal(status(now).planValue?.multiple, 5)
  assert.equal(store.version(), version)
  for (const [url, init] of calls) {
    assert.equal(init.body, undefined)
    assert.equal(init.redirect, 'error')
    assert.equal(init.cache, 'no-store')
    assert.ok(init.signal)
    assert.doesNotMatch(JSON.stringify([url, init]), /private-test-alias|local-test-only|gemini-4-carbon/)
    if (url === catalogUrl) {
      assert.equal(init.credentials, 'omit')
      if (init.headers) assert.deepEqual(init.headers, { 'If-None-Match': '"v1"' })
    }
  }
})

test('缓存已删不发旧 ETag，等待 304 期间失效只补一次无条件请求，两次共用 15 秒期限', async (t) => {
  const store = ledger(t)
  store.write(row('one'))
  const drop = () =>
    store.set(
      'prices',
      store.data().prices.filter((p) => !isCatalogPrice(p)),
    )
  const signals: AbortSignal[] = []
  const tags: (string | null)[] = []
  const timeouts: number[] = []
  const timeout = AbortSignal.timeout
  t.mock.method(AbortSignal, 'timeout', (ms: number) => {
    timeouts.push(ms)
    return timeout(ms)
  })
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    const tag = new Headers(init.headers).get('if-none-match')
    tags.push(tag)
    signals.push(init.signal!)
    if (tag) {
      drop()
      return new Response(null, { status: 304 })
    }
    return Response.json(catalog, { headers: { ETag: 'W/"one"' } })
  })
  const service = createPriceRefresh(store, { now: () => now, fetchOfficial: available })
  await service.refresh('manual')
  drop()
  await service.refresh('manual')
  await service.refresh('manual')
  assert.deepEqual(tags, [null, null, 'W/"one"', null])
  assert.deepEqual(timeouts, [15000, 15000, 15000])
  assert.equal(signals[2], signals[3])
  assert.equal(store.data().prices.filter(isCatalogPrice).length, 1)
  assert.equal(pricing(store.data().prices, [], 'USD').quote(row('one'))?.value, 0.25)
})

test('断网、损坏、无效、超大和不完整响应保留旧价格库，官网仍独立更正，下一次触发重试', async (t) => {
  const store = ledger(t)
  store.write(row('one'))
  let price = 1,
    cancelled = false
  const original = () => Response.json(catalog, { headers: { ETag: '"original"' } })
  let respond: () => Response = original
  const tags: (string | null)[] = []
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    tags.push(new Headers(init.headers).get('if-none-match'))
    return respond()
  })
  const service = createPriceRefresh(store, {
    now: () => now,
    fetchOfficial: async () => ({ prices: [vendor('other', price)], failed: [] }),
  })
  await service.refresh('manual')
  const before = store.data().prices.filter(isCatalogPrice)
  assert.equal(before.length, 1)
  const chunk = new Uint8Array(1024 * 1024)
  let sent = 0
  const bad = [
    () => {
      throw Error('offline')
    },
    () => new Response('{broken', { headers: { ETag: '"broken"' } }),
    () => Response.json({ reseller: catalog.google }),
    () => Response.json(catalog, { status: 206 }),
    () => Response.json(catalog, { headers: { 'Content-Length': String(20 * chunk.length + 1) } }),
    () =>
      new Response(
        new ReadableStream({
          pull(controller) {
            if (++sent <= 22) controller.enqueue(chunk)
            else controller.close()
          },
          cancel() {
            cancelled = true
          },
        }),
        { headers: { 'Content-Length': '32' } },
      ),
  ]
  for (const failure of bad) {
    price++
    respond = failure
    const result = await service.refresh('manual')
    assert.deepEqual(result.failed, ['models.dev'])
    assert.deepEqual(store.data().prices.filter(isCatalogPrice), before)
    assert.equal(pricing(store.data().prices, [], 'USD').match('other')?.price.input, price)
    assert.deepEqual(service.state(), { running: false, due: false })
  }
  assert.equal(cancelled, true)
  respond = () => new Response(null, { status: 304 })
  assert.equal((await service.refresh('auto')).updated, 0)
  assert.deepEqual(tags, [null, ...Array(bad.length + 1).fill('"original"')])
  assert.deepEqual(store.data().prices.filter(isCatalogPrice), before)
})

test('成功后 24 小时内启动、开窗、定点均不重复，按钮仍可核对，失败保留并在下次触发重试', async (t) => {
  const store = ledger(t)
  let time = now,
    attempts = 0,
    online = true,
    catalogCalls = 0
  t.mock.method(globalThis, 'fetch', async () => {
    catalogCalls++
    return Response.json(catalog)
  })
  const reopen = () =>
    createPriceRefresh(store, {
      now: () => time,
      fetchOfficial: async () => {
        attempts++
        return online ? available() : { prices: [], failed: ['Google'] }
      },
    })
  const first = reopen()
  await first.refresh('auto')
  await first.refresh('auto')
  time += 24 * hour
  const next = reopen()
  await next.refresh('auto')
  assert.equal(attempts, 1)
  time++
  await next.refresh('auto')
  assert.equal(attempts, 2)
  await next.refresh('manual')
  assert.equal(attempts, 3)
  const before = store.rawValue('prices')
  online = false
  const failed = await next.refresh('manual')
  assert.deepEqual(failed.failed, ['Google'])
  assert.deepEqual(next.state(), { running: false, due: false })
  assert.equal(store.rawValue('prices'), before)
  online = true
  await reopen().refresh('auto')
  await reopen().refresh('auto')
  assert.equal(attempts, 5)
  assert.equal(catalogCalls, 0)
})

test('扫描缺价每小时至多一次，新增型号到时主动重查，同日重启不重复，跨本地午夜可重试', async (t) => {
  const store = ledger(t)
  store.set('prefs', { ...defaults, zone: 'Asia/Kuala_Lumpur' })
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.parse('2026-12-29T13:00:00Z') })
  let requests = 0
  t.mock.method(globalThis, 'fetch', async () => {
    requests++
    return Response.json(catalog)
  })
  const restart = () => createPriceRefresh(store, { fetchOfficial: available })
  const service = restart()
  store.write(row('a', 'private-name'))
  await service.refresh('scan')
  assert.equal(requests, 1)
  assert.doesNotMatch(store.rawValue('priceRefresh')!, /private-name/)
  store.write(row('a2', 'PRIVATE-NAME'))
  await service.refresh('scan')
  assert.deepEqual(service.state(), { running: false, due: false })
  t.mock.timers.tick(30_000)
  store.write(row('b', 'another-name'))
  await service.refresh('scan')
  assert.deepEqual(service.state(), { running: false, due: true })
  t.mock.timers.tick(hour - 30_001)
  assert.equal(requests, 1)
  t.mock.timers.tick(1)
  assert.deepEqual(service.state(), { running: true, due: false })
  await service.refresh('scan')
  assert.equal(requests, 2)
  t.mock.timers.tick(hour)
  store.write(row('a3', 'private-name'))
  await restart().refresh('scan')
  assert.equal(requests, 2)
  t.mock.timers.tick(hour)
  store.write(row('b2', 'another-name'))
  await restart().refresh('scan')
  assert.equal(requests, 3)
})

test('内置、免费、别名、公开标签、手动与刚补的官网价都不需要下载价格库，请求期间编辑优先', async (t) => {
  const store = ledger(t)
  for (const name of ['gemini-pro-agent', 'gemini-3.8-flash', 'big-pickle', 'codex-auto-review'])
    store.write(row(name, name))
  store.write({ ...row('label', 'other-internal'), modelLabel: 'gemini-3.8-flash' })
  let catalogCalls = 0
  t.mock.method(globalThis, 'fetch', async () => {
    catalogCalls++
    return Response.json(catalog)
  })
  let attempts = 0
  const service = createPriceRefresh(store, {
    now: () => now,
    fetchOfficial: async () => {
      attempts++
      return available()
    },
  })
  await service.refresh('scan')
  assert.equal(attempts, 0)
  store.write(row('needs-official', 'other'))
  store.write(row('needs-manual'))
  const checking = service.refresh('scan')
  const manual = { ...vendor(model, 3), id: 'edited', reference: false, from: '2026-12-01' }
  store.set('prices', [manual, ...store.data().prices])
  await checking
  assert.equal(attempts, 1)
  assert.equal(catalogCalls, 0)
  const ctx = pricing(store.data().prices, [], 'USD')
  assert.deepEqual(ctx.match(model, '2026-12-20')?.price, manual)
  assert.equal(ctx.match('other', '2026-12-20')?.price.source, links.google)
})

test('手填价生效前仍可补历史缺口，下载期间新增用量与手动编辑都保留', async (t) => {
  const store = ledger(t)
  const later = { ...vendor(model, 6), id: 'later', reference: false, from: '2026-12-24' }
  store.set('prices', [later, ...store.data().prices])
  store.write({ ...row('new'), timestamp: now })
  const edit = { ...vendor(model, 7), id: 'edit', reference: false, from: '2026-12-25' }
  let calls = 0
  t.mock.method(globalThis, 'fetch', async () => {
    calls++
    store.write(row('extra', 'other-public-name'))
    store.set('prices', [edit, ...store.data().prices])
    return Response.json(catalog)
  })
  const service = createPriceRefresh(store, { now: () => now, fetchOfficial: available })
  await service.refresh('scan')
  assert.equal(calls, 0)
  store.write(row('old'))
  await service.refresh('scan')
  assert.equal(calls, 1)
  const ctx = pricing(store.data().prices, [], 'USD')
  assert.equal(ctx.match(model, '2026-12-20')?.price.input, 4)
  assert.deepEqual(ctx.match(model, '2026-12-24')?.price, later)
  assert.deepEqual(ctx.match(model, '2026-12-25')?.price, edit)
  assert.equal(store.all().length, 3)
  await createPriceRefresh(store, { now: () => now + hour, fetchOfficial: available }).refresh('scan')
  assert.equal(calls, 1)
})

test('首轮官网离线不标记已查，恢复后无需新增记录也能在下次扫描补价，不突破每小时限制', async (t) => {
  const store = ledger(t)
  let at = now,
    requests = 0
  t.mock.method(globalThis, 'fetch', async () => Response.json(catalog))
  const service = createPriceRefresh(store, {
    now: () => at,
    fetchOfficial: async () =>
      ++requests === 1 ? { prices: [], failed: ['google'] } : { prices: [vendor('missed')], failed: [] },
  })
  store.write(row('missing', 'missed'))
  await service.refresh('scan')
  assert.equal(requests, 1)
  at += 1000
  await service.refresh('scan')
  assert.equal(requests, 1)
  at += hour
  await service.refresh('scan')
  assert.equal(requests, 2)
  assert.ok(pricing(store.data().prices, [], 'USD').match('missed'))
})
