import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createResetFeed } from '../server/resetFeed'
import { openStore } from '../server/store'

const start = Date.parse('2026-01-01T12:00:00Z')
const interval = 900_000
function post(id: string, patch: Record<string, unknown> = {}) {
  return {
    id,
    url: 'https://x.com/thsottiaux/status/' + id,
    type: 'reset',
    group: 'reset',
    preview: false,
    banked_grant: false,
    announcement_state: 'announced',
    announced_at: '2026-01-01T11:00:00Z',
    effective_at: null,
    summary: 'original post content must never be stored',
    ...patch,
  }
}
const batch = (...events: unknown[]) => Response.json({ events, forecast: { probability: 1 } })
function fixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'argus-reset-'))
  const db = openStore(join(dir, 'test.db'))
  let time = start
  const calls: { url: string; options?: RequestInit }[] = []
  const queue: ((signal?: AbortSignal | null) => Response | Promise<Response>)[] = []
  function next(r: Response) {
    queue.push(() => r)
  }
  const client = (timeoutMs?: number) =>
    createResetFeed(db, {
      now: () => time,
      timeoutMs,
      fetch: async (url, options) => {
        calls.push({ url: String(url), options })
        return queue.shift()!(options?.signal)
      },
    })
  t.after(() => {
    db.db.close()
    rmSync(dir, { force: true, recursive: true })
  })
  return {
    db,
    client,
    calls,
    queue,
    next,
    tick: (delay = interval) => {
      time += delay
    },
  }
}

test('off by default, credentials omitted, fixed origin and no background requests after opting out', async (t) => {
  const { client, db, next, calls, tick } = fixture(t)
  db.set('account', { secret: 'my-private-account' })
  const feed = client()
  assert.deepEqual(await feed.refresh(), {
    enabled: false,
    source: 'https://codex-reset.com/',
    failed: false,
    unread: false,
  })
  assert.equal(calls.length, 0)
  feed.setEnabled(true)
  assert.equal(calls.length, 0)
  next(batch(post('1')))
  const [one, two] = await Promise.all([feed.refresh(), feed.refresh(), client().refresh()])
  assert.deepEqual(one, two)
  assert.equal(one.latest?.id, '1')
  assert.equal(one.unread, false)
  assert.equal(calls.length, 1)
  const [{ url, options }] = calls
  assert.equal(url, 'https://codex-reset.com/api/timeline')
  assert.equal(options?.method, 'GET')
  assert.equal(options?.credentials, 'omit')
  assert.equal(options?.referrerPolicy, 'no-referrer')
  assert.equal(options?.redirect, 'error')
  assert.equal(options?.body, undefined)
  assert.deepEqual(options?.headers, {
    'User-Agent': 'ArgusAIUsage/1.6.0 (+https://github.com/ws0325/argus-ai-usage)',
    Accept: 'application/json',
  })
  assert.equal(JSON.stringify(db.get('resetFeed-v1', null)).includes('original post'), false)
  assert.deepEqual(db.get('account', null), { secret: 'my-private-account' })
  feed.setEnabled(false)
  tick()
  assert.equal((await client().refresh()).latest, undefined)
  assert.equal(calls.length, 1)
})

test('only Tibo reset links are eligible, publication time is distinct from effective time', async (t) => {
  const { client, next, tick } = fixture(t)
  const feed = client()
  feed.setEnabled(true)
  next(
    batch(
      post('1'),
      post('2', { announcement_state: 'none', confirmed: false }),
      post('3', { preview: true }),
      post('4', { banked_grant: true }),
      post('5', { reset_kind: 'banked' }),
      post('6', { type: 'forecast' }),
      post('7', { announcement_state: 'prediction' }),
      post('8', { group: 'boost' }),
      post('9', { announced_at: '2026-01-01T12:10:00Z' }),
      post('10', { announced_at: 'Jan 1' }),
      post('11', { url: post('22').url }),
      ...[
        'http://x.com/thsottiaux/status/12',
        'https://x.com/another/status/12',
        'https://x.com@fake.test/thsottiaux/status/12',
        'https://x.com/thsottiaux/status/12?next=evil',
        'https://x.com/thsottiaux/status/12#section',
      ].map((url) => post('12', { url })),
    ),
  )
  const first = await feed.refresh()
  assert.deepEqual(first.latest, {
    id: '2',
    url: post('2').url,
    announcedAt: start - 3_600_000,
    confirmed: false,
  })
  tick()
  next(
    batch(
      post('23', { effective_at: '2026-01-01T22:00:00+08:00', announced_at: '2026-01-01T12:10:00Z' }),
      post('24', { effective_at: '2026-01-02T11:00:00Z' }),
    ),
  )
  const result = await feed.refresh()
  assert.deepEqual(result.latest, {
    id: '23',
    url: post('23').url,
    announcedAt: start + 600_000,
    effectiveAt: start + 7_200_000,
    confirmed: true,
  })
  assert.equal(result.unread, true)
})

test('ETag, restart, out-of-order and duplicate posts, stale mark-read actions and latest-only storage', async (t) => {
  const { client, next, calls, tick, db } = fixture(t)
  const feed = client()
  feed.setEnabled(true)
  next(Response.json({ events: [post('1')] }, { headers: { etag: 'W/"rev1"' } }))
  await feed.refresh()
  tick(interval - 1)
  await client().refresh()
  assert.equal(calls.length, 1)
  tick(1)
  next(new Response(null, { status: 304 }))
  assert.equal((await client().refresh()).unread, false)
  assert.equal(new Headers(calls[1].options?.headers).get('If-None-Match'), 'W/"rev1"')
  tick()
  next(batch(post('9999999999999999998'), post('9999999999999999999', { announcement_state: 'none' })))
  assert.equal((await feed.refresh()).unread, true)
  assert.equal(client().markRead('1').unread, true)
  assert.equal(client().markRead('9999999999999999999').unread, false)
  tick()
  next(batch(post('2')))
  assert.equal((await feed.refresh()).latest?.id, '9999999999999999999')
  assert.equal(feed.state().unread, false)
  tick()
  next(batch(post('9999999999999999999')))
  assert.equal((await feed.refresh()).latest?.confirmed, true)
  assert.equal(feed.state().unread, false)
  assert.equal(JSON.stringify(db.get('resetFeed-v1', null)).includes(post('1').url), false)
})

test('first successful baseline after errors, server Retry-After and local exponential backoff survive restart', async (t) => {
  const { client, next, calls, tick } = fixture(t)
  const feed = client()
  feed.setEnabled(true)
  next(new Response(null, { status: 429, headers: { 'Retry-After': '3600' } }))
  assert.equal((await feed.refresh()).nextCheckAt, start + 4 * interval)
  tick(interval * 3)
  await client().refresh()
  assert.equal(calls.length, 1)
  tick()
  next(Response.json({ events: 'invalid' }))
  assert.equal((await feed.refresh()).nextCheckAt, start + 6 * interval)
  tick(2 * interval)
  next(batch(post('100')))
  const baseline = await feed.refresh()
  assert.equal(baseline.failed, false)
  assert.equal(baseline.unread, false)
  assert.equal(baseline.latest?.id, '100')
  tick()
  next(batch(post('200')))
  assert.equal((await feed.refresh()).unread, true)
})

test('abort on disable and reject late results even after re-enabling, without bypassing cooldown', async (t) => {
  const { client, queue, next, tick, calls } = fixture(t)
  const feed = client()
  feed.setEnabled(true)
  let complete!: (r: Response) => void
  queue.push(
    () =>
      new Promise<Response>((resolve) => {
        complete = resolve
      }),
  )
  const pending = feed.refresh()
  feed.setEnabled(false)
  assert.equal(calls[0].options?.signal?.aborted, true)
  feed.setEnabled(true)
  await feed.refresh()
  assert.equal(calls.length, 1)
  complete(batch(post('1')))
  assert.equal((await pending).latest, undefined)
  tick()
  next(batch(post('2')))
  assert.equal((await feed.refresh()).unread, false)
})

test('oversized payloads, unexpected 304, HTTP errors and timeouts preserve prior data', async (t) => {
  const { client, queue, next, tick } = fixture(t)
  const feed = client(20)
  feed.setEnabled(true)
  next(batch(post('1')))
  await feed.refresh()
  next(new Response(null, { status: 304 }))
  next(new Response(null, { status: 502 }))
  next(Response.json({ events: [] }, { headers: { 'content-length': '2000000' } }))
  next(Response.json({ events: [post('2')], padding: 'X'.repeat(1_048_576) }))
  queue.push(
    (signal) =>
      new Promise<Response>((_, reject) => signal!.addEventListener('abort', () => reject(Error('timeout')))),
  )
  for (let i = 0; i < 5; i++) {
    tick(interval * 32)
    const result = await feed.refresh()
    assert.equal(result.failed, true)
    assert.equal(result.latest?.id, '1')
    assert.equal(result.checkedAt, start)
  }
})
