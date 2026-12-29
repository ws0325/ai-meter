import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createOneReset } from '../server/resetFeed'
import { endpoints, publicTimes, specialistEvent } from '../server/resetSources'
import { openStore } from '../server/store'
import { resetProviders, resetSources } from '../shared/resetFeed'

const now = Date.parse('2026-10-14T14:00:00Z')
const interval = 900000
const exact = '2026-10-14T12:00:00Z'
const claude = (id = 'october-reset', patch: Record<string, unknown> = {}) => ({
  id: 'https://clauderesets.com/resets/' + id,
  external_url: 'https://x.com/AnthropicAI/status/123',
  tags: ['confirmed', 'usage_reset'],
  date_published: exact,
  _claude_resets: { event_status: 'confirmed', time_precision: 'exact' },
  ...patch,
})
const claudeData = (...items: unknown[]) => ({ home_page_url: 'https://clauderesets.com/', items })
const gemini = (id = '123', patch: Record<string, unknown> = {}) => ({
  id,
  models: ['gemini'],
  kind: 'weekly',
  announced_at: exact,
  source: { type: 'x_post', author: '_mohansolo', url: 'https://x.com/_mohansolo/status/' + id },
  ...patch,
})
const geminiData = (latest_reset: unknown, scheduled_reset: unknown = null) => ({
  data: { latest_reset, scheduled_reset },
})

test('Claude keeps date-only credits distinct from an exact reset and parses only an explicit UTC expiry', () => {
  const data = (content_text: string) =>
    claudeData(
      claude('credit-1', {
        external_url: 'https://support.claude.com/en/articles/123456-using-a-credit',
        tags: ['credit', 'confirmed'],
        _claude_resets: { event_status: 'confirmed', time_precision: 'date', announced_on: '2026-10-13' },
        content_text,
      }),
    )
  const credit = specialistEvent(
    'claude',
    data('Stated expiry: 2026-10-15 (exactly 2026-10-15T05:00:00Z).'),
    now,
  )
  assert.deepEqual(credit, {
    id: 'credit-1',
    confirmed: true,
    banked: true,
    announcedOn: '2026-10-13',
    expiresAt: Date.parse('2026-10-15T05:00:00Z'),
    url: 'https://support.claude.com/en/articles/123456',
  })
  for (const text of [
    'by Friday',
    'Stated expiry: 2026-10-15',
    'Stated expiry: 2026-10-15 (exactly 2026-10-15T05:00:00).',
  ]) {
    const partial = specialistEvent('claude', data(text), now)
    assert.equal(partial?.banked, true)
    assert.equal(partial?.announcedAt, undefined)
    assert.equal(partial?.expiresAt, undefined)
  }
  const reset = specialistEvent(
    'claude',
    claudeData(
      claude(),
      claude('draft', { tags: ['usage_reset'] }),
      claude('future', { date_published: '2027-01-01T10:00:00Z' }),
    ),
    now,
  )
  assert.equal(reset?.id, 'october-reset')
  assert.equal(reset?.announcedAt, Date.parse(exact))
  assert.equal(reset?.announcedOn, undefined)
  assert.equal(reset?.banked, undefined)
  assert.equal(reset?.expiresAt, undefined)
})

test('AGY accepts Gemini and shared resets, omitting other models, future entries and account data', () => {
  for (const kind of ['weekly', 'rate_limit', 'unspecified']) {
    const event = specialistEvent(
      'gemini',
      geminiData(
        gemini('124', { kind, models: ['all'], announced_at: '2026-10-14T13:00:00Z', private: 'never-save' }),
      ),
      now,
    )
    assert.deepEqual(event, {
      id: '124',
      confirmed: true,
      announcedAt: Date.parse('2026-10-14T13:00:00Z'),
      url: 'https://x.com/_mohansolo/status/124',
    })
  }
  assert.equal(
    specialistEvent('gemini', geminiData(gemini('126', { announced_at: '2027-12-01T00:00:00Z' })), now),
    undefined,
  )
  assert.equal(specialistEvent('gemini', geminiData(gemini('1', { models: ['claude'] })), now), undefined)
})

test('Claude and AGY reject forged publishers, cross-provider posts, wrong IDs and redirects', () => {
  for (const external_url of [
    'https://x.com/thsottiaux/status/123',
    'https://x.com/AnthropicAI/status/123?redirect=evil',
    'https://support.claude.com@example.invalid/en/articles/123',
    'https://support.claude.com/en/articles/123#details',
    'file:///private',
  ])
    assert.throws(() => specialistEvent('claude', claudeData(claude('id', { external_url })), now))
  assert.throws(() =>
    specialistEvent('claude', { ...claudeData(claude()), home_page_url: resetSources.codex.url }, now),
  )
  assert.throws(() => specialistEvent('claude', claudeData(claude('../foreign')), now))
  for (const source of [
    { url: 'https://x.com/_mohansolo/status/124' },
    { url: 'https://x.com/_mohansolo/status/123?share' },
    { url: 'https://x.com/thsottiaux/status/123' },
    { author: 'ClaudeDevs' },
    { type: 'forecast' },
  ])
    assert.throws(() =>
      specialistEvent(
        'gemini',
        geminiData(gemini('123', { source: { ...gemini().source, ...source } })),
        now,
      ),
    )
})

function fixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'argus-one-reset-'))
  const store = openStore(dir)
  t.after(() => {
    store.db.close()
    rmSync(dir, { force: true, recursive: true })
  })
  let clock = now
  const calls: { url: string; options?: RequestInit }[] = []
  const responses = new Map<string, () => Response | Promise<Response>>()
  const client = () =>
    createOneReset(store, {
      now: () => clock,
      fetch: async (url, options) => {
        calls.push({ url: String(url), options })
        const reply = responses.get(String(url))
        if (!reply) throw Error('Unexpected publisher')
        return reply()
      },
    })
  return {
    store,
    client,
    calls,
    responses,
    tick: (ms = interval) => {
      clock += ms
    },
  }
}

test('One Reset keeps source opt-in, cooldown, retries, caches and reads separate across restarts', async (t) => {
  const { client, calls, responses, tick, store } = fixture(t)
  const { feeds, state } = client()
  const refresh = () => Promise.all(resetProviders.map((k) => feeds[k].refresh()))
  await refresh()
  assert.equal(calls.length, 0)
  feeds.claude.setEnabled(true)
  feeds.gemini.setEnabled(true)
  responses.set(endpoints.claude, () =>
    Response.json(claudeData(claude()), { headers: { etag: '"claude"' } }),
  )
  responses.set(endpoints.gemini, () => Response.json(geminiData(gemini()), { headers: { etag: '"agy"' } }))
  await refresh()
  assert.equal(state().unread, false)
  assert.equal(state().feeds.codex.enabled, false)
  assert.deepEqual(
    calls.map((c) => c.url),
    ['https://clauderesets.com/feed.json', 'https://agyresets.com/api/v1/status'],
  )
  tick()
  responses.set(
    endpoints.claude,
    () => new Response(null, { status: 429, headers: { 'Retry-After': '1800' } }),
  )
  responses.set(endpoints.gemini, () =>
    Response.json(geminiData(gemini('456', { announced_at: '2026-10-14T14:10:00Z' }))),
  )
  await refresh()
  assert.equal(new Headers(calls[2].options?.headers).get('if-none-match'), '"claude"')
  assert.equal(new Headers(calls[3].options?.headers).get('if-none-match'), '"agy"')
  assert.equal(state().feeds.claude.failed, true)
  assert.equal(state().feeds.claude.latest?.id, 'october-reset')
  assert.equal(state().feeds.gemini.unread, true)
  assert.equal(feeds.gemini.takeConfirmation(), '456')
  assert.equal(feeds.gemini.takeConfirmation(), undefined)
  assert.equal(client().state().unread, true)
  tick()
  await refresh()
  assert.equal(calls.length, 5)
  assert.equal(calls[4].url, endpoints.gemini)
  tick()
  responses.set(endpoints.claude, () =>
    Response.json(
      claudeData(
        claude('credit-2', {
          tags: ['confirmed', 'credit'],
          content_text: 'never-save. Stated expiry: 2026-12-01 (exactly 2026-12-01T12:00:00Z).',
          date_published: '2026-10-14T14:30:00Z',
        }),
      ),
    ),
  )
  await refresh()
  assert.equal(state().feeds.claude.failed, false)
  assert.equal(state().feeds.claude.unread, true)
  assert.equal(feeds.claude.takeConfirmation(), undefined)
  assert.equal(client().state().feeds.claude.latest?.expiresAt, Date.parse('2026-12-01T12:00:00Z'))
  assert.doesNotMatch(JSON.stringify(store.get('resetFeed-v1-claude', {})), /never-save|content_text/)
  feeds.gemini.markRead('456')
  feeds.claude.markRead('october-reset')
  assert.equal(state().unread, true)
  feeds.claude.markRead('credit-2')
  assert.equal(client().state().unread, false)
  for (const { url, options } of calls) {
    assert.ok(url === endpoints.claude || url === endpoints.gemini)
    assert.equal(options?.method, 'GET')
    assert.equal(options?.credentials, 'omit')
    assert.equal(options?.redirect, 'error')
    assert.equal(options?.body, undefined)
  }
})

test('a malformed specialist response preserves the previous snapshot and retry never changes publisher', async (t) => {
  const { client, calls, responses, tick } = fixture(t)
  const feed = client().feeds.gemini
  feed.setEnabled(true)
  responses.set(endpoints.gemini, () => Response.json(geminiData(gemini())))
  const baseline = await feed.refresh()
  tick()
  responses.set(endpoints.gemini, () => Response.json(claudeData(claude())))
  const failed = await feed.refresh()
  assert.equal(failed.failed, true)
  assert.deepEqual(failed.latest, baseline.latest)
  assert.equal(failed.checkedAt, baseline.checkedAt)
  tick()
  responses.set(endpoints.gemini, () =>
    Response.json(geminiData(gemini('456', { announced_at: '2026-10-14T14:01:00Z' }))),
  )
  assert.equal((await feed.refresh()).unread, true)
  assert.deepEqual(
    calls.map((c) => c.url),
    Array(3).fill(endpoints.gemini),
  )
})

test('disabling one source aborts only its pending read and discards a late result', async (t) => {
  const { client, calls, responses } = fixture(t)
  const { feeds, state } = client()
  let complete!: (reply: Response) => void
  responses.set(
    endpoints.claude,
    () =>
      new Promise<Response>((resolve) => {
        complete = resolve
      }),
  )
  responses.set(endpoints.gemini, () => Response.json(geminiData(gemini())))
  feeds.claude.setEnabled(true)
  feeds.gemini.setEnabled(true)
  const pending = feeds.claude.refresh()
  await feeds.gemini.refresh()
  feeds.claude.setEnabled(false)
  assert.equal(calls[0].options?.signal?.aborted, true)
  assert.equal(calls[1].options?.signal?.aborted, false)
  complete(Response.json(claudeData(claude())))
  await pending
  assert.equal(state().feeds.claude.latest, undefined)
  assert.equal(state().feeds.gemini.latest?.id, '123')
  assert.deepEqual(client().state(), state())
})

test('Claude and AGY do not replay unread notifications after A → B (read) → stale A → B', async (t) => {
  const { client, responses, tick } = fixture(t)
  const providers = ['claude', 'gemini'] as const
  const poll = async (newer: boolean) => {
    const stamp = newer ? '2026-10-14T14:10:00Z' : exact
    responses.set(endpoints.claude, () =>
      Response.json(claudeData(claude(newer ? 'reset-b' : 'reset-a', { date_published: stamp }))),
    )
    responses.set(endpoints.gemini, () =>
      Response.json(geminiData(gemini(newer ? '456' : '123', { announced_at: stamp }))),
    )
    const { feeds } = client()
    await Promise.all(providers.map((provider) => feeds[provider].refresh()))
    tick()
    return client().state()
  }
  for (const provider of providers) client().feeds[provider].setEnabled(true)
  assert.equal((await poll(false)).unread, false)
  const current = await poll(true)
  for (const provider of providers) {
    const feed = current.feeds[provider]
    assert.equal(feed.unread, true)
    client().feeds[provider].markRead(feed.latest!.id)
  }
  assert.equal(client().state().unread, false)
  const stale = await poll(false)
  for (const provider of providers) {
    assert.deepEqual(stale.feeds[provider].latest, current.feeds[provider].latest)
    assert.equal(stale.feeds[provider].unread, false)
  }
  const replay = await poll(true)
  assert.equal(replay.feeds.claude.unread, false)
  assert.equal(replay.feeds.gemini.unread, false)
  assert.equal(replay.unread, false)
})

test('Claude retains an unread post on an empty response but honors an explicit retraction', async (t) => {
  const { client, responses, tick } = fixture(t)
  const feed = client().feeds.claude
  feed.setEnabled(true)
  async function poll(...items: unknown[]) {
    responses.set(endpoints.claude, () => Response.json(claudeData(...items)))
    const state = await feed.refresh()
    tick()
    return state
  }
  await poll(claude('a'))
  await poll(claude('b', { date_published: '2026-10-14T14:05:00Z' }))
  const empty = await poll()
  assert.equal(empty.unread, true)
  assert.equal(empty.latest?.id, 'b')
  const withdrawn = await poll(
    claude('b', { _claude_resets: { event_status: 'retracted', time_precision: 'exact' } }),
    claude('a'),
  )
  assert.equal(withdrawn.unread, false)
  assert.equal(withdrawn.latest?.id, 'a')
})

const codex = (id: string, announced_at: string, effective_at: string | null = null) => ({
  id,
  url: 'https://x.com/thsottiaux/status/' + id,
  type: 'reset',
  group: 'reset',
  preview: false,
  announcement_state: 'announced',
  announced_at,
  effective_at,
})
const mcp = 'https://codex-reset.com/mcp'
function partialTimeline(post: ReturnType<typeof codex>) {
  const replies = [
    Response.json({
      jsonrpc: '2.0',
      id: 1,
      result: { protocolVersion: '2025-03-26', capabilities: { tools: {} } },
    }),
    new Response(null, { status: 202 }),
    Response.json({
      jsonrpc: '2.0',
      id: 2,
      result: {
        content: [
          {
            type: 'text',
            text: JSON.stringify({
              events: [{ ...post, announcement_state: undefined, effective_at: undefined }],
            }),
          },
        ],
      },
    }),
  ]
  return () => replies.shift()!
}

test('One Reset starts Codex with REST, keeps the last verified reset during MCP, then fills an explicit next time via REST', async (t) => {
  const { client, calls, responses, tick } = fixture(t)
  const feed = client().feeds.codex
  feed.setEnabled(true)
  const last = codex('101', exact, '2026-10-14T13:50:00Z')
  const upcoming = codex('202', '2026-10-14T14:10:00Z', '2026-10-14T15:00:00Z')
  responses.set(endpoints.codex, () => Response.json({ events: [last] }))
  const first = await feed.refresh()
  assert.deepEqual(
    calls.map((c) => c.url),
    [endpoints.codex],
  )
  assert.equal(first.unread, false)
  assert.equal(first.previous?.id, last.id)
  assert.equal(first.previous?.effectiveAt, Date.parse(last.effective_at!))
  assert.equal(first.next, undefined)
  responses.set(mcp, partialTimeline(upcoming))
  tick()
  const second = await client().feeds.codex.refresh()
  assert.equal(second.latest?.id, upcoming.id)
  assert.equal(second.latest?.confirmed, false)
  assert.equal(second.unread, true)
  assert.deepEqual(second.previous, first.previous)
  assert.equal(second.next, undefined)
  feed.markRead(upcoming.id)
  responses.set(endpoints.codex, () => Response.json({ events: [upcoming, last] }))
  tick()
  const third = await feed.refresh()
  assert.deepEqual(
    calls.map((c) => c.url),
    [endpoints.codex, mcp, mcp, mcp, endpoints.codex],
  )
  assert.equal(third.unread, false)
  assert.equal(third.next?.id, upcoming.id)
  assert.equal(third.next?.effectiveAt, Date.parse(upcoming.effective_at!))
  assert.deepEqual(third.previous, first.previous)
  assert.deepEqual(client().state().feeds.codex.next, third.next)
  assert.equal(client().state().feeds.gemini.next, undefined)
  feed.setEnabled(false)
  assert.equal(client().state().feeds.codex.previous, undefined)
  assert.equal(client().state().feeds.codex.next, undefined)
})

test('One Reset chooses the closest verified effective times, never a forecast, unconfirmed or banked grant', async (t) => {
  const { client, responses } = fixture(t)
  const feed = client().feeds.codex
  feed.setEnabled(true)
  const events = [
    codex('21', '2026-10-14T12:00:00Z', '2026-10-14T13:55:00Z'),
    codex('22', '2026-10-14T12:05:00Z', '2026-10-14T13:40:00Z'),
    codex('23', '2026-10-14T12:10:00Z', '2026-10-14T16:00:00Z'),
    codex('24', '2026-10-14T12:15:00Z', '2026-10-14T17:00:00Z'),
    { ...codex('25', '2026-10-14T13:01:00Z', '2026-10-14T14:10:00Z'), announcement_state: 'none' },
    { ...codex('26', '2026-10-14T13:02:00Z', '2026-10-14T14:05:00Z'), banked_grant: true },
    { ...codex('27', '2026-10-14T13:03:00Z', '2026-10-14T14:04:00Z'), type: 'forecast' },
  ]
  responses.set(endpoints.codex, () => Response.json({ events }))
  const result = await feed.refresh()
  assert.equal(result.previous?.id, '21')
  assert.equal(result.next?.id, '23')
})

test('a superseded deadline cannot hide the next exact reset, regardless of feed order', () => {
  const post = (announcedAt: number, effectiveAt: number) => ({
    id: String(announcedAt),
    url: 'https://x.com/thsottiaux/status/' + announcedAt,
    confirmed: true,
    announcedAt,
    effectiveAt,
  })
  const previous = post(200, 220)
  const stale = { ...post(110, 400), byTime: true }
  const next = post(250, 500)
  for (const items of [
    [stale, previous, next],
    [next, stale, previous],
    [previous, next, stale],
  ]) {
    assert.deepEqual(publicTimes(items, 300), { previous, next })
  }
  assert.deepEqual(publicTimes([stale, previous], 300), { previous, next: undefined })
  const upcoming = { ...post(240, 450), byTime: true }
  assert.deepEqual(publicTimes([stale, upcoming, next, previous], 300), { previous, next: upcoming })
})

test('Claude keeps date-only direct resets separate from newer manual credits, and AGY weekly events do not predict a next date', async (t) => {
  const { client, responses } = fixture(t)
  const { feeds } = client()
  feeds.claude.setEnabled(true)
  feeds.gemini.setEnabled(true)
  const last = claude('last-direct', {
    date_published: '2026-10-12T00:00:00Z',
    _claude_resets: { event_status: 'confirmed', time_precision: 'date', announced_on: '2026-10-12' },
  })
  const credit = claude('new-credit', {
    tags: ['credit', 'confirmed'],
    content_text: 'Stated expiry: 2026-10-18 (exactly 2026-10-18T12:00:00Z).',
  })
  responses.set(endpoints.claude, () => Response.json(claudeData(credit, last)))
  responses.set(endpoints.gemini, () => Response.json(geminiData(gemini())))
  await Promise.all([feeds.claude.refresh(), feeds.gemini.refresh()])
  const state = client().state().feeds
  assert.equal(state.claude.latest?.id, 'new-credit')
  assert.equal(state.claude.latest?.banked, true)
  assert.equal(state.claude.previous?.id, 'last-direct')
  assert.equal(state.claude.previous?.announcedOn, '2026-10-12')
  assert.equal(state.claude.previous?.announcedAt, undefined)
  assert.equal(state.claude.previous?.effectiveAt, undefined)
  assert.equal(state.claude.next, undefined)
  assert.equal(state.gemini.previous?.id, '123')
  assert.equal(state.gemini.previous?.announcedAt, Date.parse(exact))
  assert.equal(state.gemini.previous?.effectiveAt, undefined)
  assert.equal(state.gemini.next, undefined)
  feeds.claude.setEnabled(false)
  assert.equal(client().state().feeds.claude.previous, undefined)
  assert.deepEqual(client().state().feeds.gemini.previous, state.gemini.previous)
})

for (const deadline of [false, true]) {
  test(`REST 304 after an expired ${deadline ? 'by-time promise preserves' : 'confirmed effective time advances'} the previous reset`, async (t) => {
    const { client, responses, tick, calls } = fixture(t)
    const feed = client().feeds.codex
    feed.setEnabled(true)
    const past = codex('101', exact)
    const future = codex('202', '2026-10-14T13:00:00Z', deadline ? null : '2026-10-14T14:10:00Z')
    const event = deadline
      ? {
          ...future,
          announcement_state: 'none',
          source: 'live',
          scope: 'global',
          summary: 'Tomorrow there is another reset. Lands by 9am PDT.',
        }
      : future
    responses.set(endpoints.codex, () =>
      Response.json({ events: [past, event] }, { headers: { etag: '"known"' } }),
    )
    const first = await feed.refresh()
    assert.equal(first.previous?.id, past.id)
    assert.equal(first.next?.id, future.id)
    assert.equal(!!first.next?.byTime, deadline)
    const due = first.next!.effectiveAt!
    tick(Math.max(interval, due - now))
    // Passing the deadline alone is never proof. MCP's partial copy is
    // not a new verification of the REST-only effective time either.
    assert.equal(feed.state().next, undefined)
    assert.equal(feed.state().previous?.id, past.id)
    responses.set(mcp, partialTimeline(future))
    const middle = await feed.refresh()
    assert.equal(middle.failed, false)
    assert.equal(middle.previous?.id, past.id)
    assert.equal(middle.next, undefined)
    tick()
    responses.set(endpoints.codex, () => new Response(null, { status: 304 }))
    const confirmed = await client().feeds.codex.refresh()
    assert.equal(calls.at(-1)?.url, endpoints.codex)
    assert.equal(new Headers(calls.at(-1)?.options?.headers).get('if-none-match'), '"known"')
    assert.equal(confirmed.failed, false)
    assert.equal(confirmed.next, undefined)
    assert.equal(confirmed.previous?.id, deadline ? past.id : future.id)
    assert.equal(confirmed.previous?.effectiveAt, deadline ? undefined : due)
    assert.equal(confirmed.unread, false)
  })
}

test('AGY schedule requires a future target, not a promise timestamp or a prediction', async (t) => {
  const { client, responses, tick } = fixture(t)
  const feed = client().feeds.gemini
  feed.setEnabled(true)
  const scheduled = { ...gemini('451', { announced_at: '2026-10-14T13:45:00Z' }), status: 'scheduled' }
  for (const [text, hasTime] of [
    ['Soon', false],
    ['Gemini resets at 2026-10-14T21:00:00Z', true],
  ] as const) {
    responses.set(endpoints.gemini, () => Response.json(geminiData(gemini('101'), { ...scheduled, text })))
    const state = await feed.refresh()
    assert.equal(state.previous?.id, '101')
    assert.equal(state.next?.effectiveAt, hasTime ? Date.parse('2026-10-14T21:00:00Z') : undefined)
    tick()
  }
})

test('verified recovery is acknowledged once across restarts and replays', async (t) => {
  const { resetInbox, needsResetCheck } = await import('../server/resetInbox')
  const dir = mkdtempSync(join(tmpdir(), 'reset-inbox-'))
  const db = openStore(join(dir, 'db'))
  t.after(() => {
    db.db.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const read = (percent: number, reset = now + 100000) => ({
    linked: true,
    verified: true,
    checked: now,
    message: '',
    windows: [
      {
        id: 'weekly',
        minutes: 10080,
        platform: 'Codex',
        name: 'weekly',
        origin: '账号' as const,
        at: now,
        reset,
        percent,
      },
    ],
  })
  const queue = resetInbox(db)
  queue.observe('codex', read(72), read(68))
  queue.observe('codex', read(72), { ...read(0), verified: false })
  assert.deepEqual(queue.list(), [])
  queue.observe('codex', read(72), read(0))
  const [event] = resetInbox(db).list()
  assert.equal(event.before, 72)
  assert.equal(event.after, 0)
  queue.ack([event.id])
  resetInbox(db).observe('codex', read(72), read(0))
  resetInbox(db).observe('codex', read(72), { ...read(0), checked: now + 500 })
  assert.deepEqual(resetInbox(db).list(), [])
  queue.observe('claude', read(5), read(6, now + 200000))
  assert.equal(queue.list().length, 1)
  assert.equal(needsResetCheck(read(1, now), undefined, now), true)
  assert.equal(needsResetCheck(read(5), undefined, now), false)
  assert.equal(
    needsResetCheck(
      read(5),
      { ...gemini(), url: gemini().source.url, confirmed: true, announcedAt: now + 1 },
      now + 5,
    ),
    true,
  )
})

test('a confirmed Claude reset is claimed just once, independent of its read state', async (t) => {
  const { client, responses, tick } = fixture(t)
  const f = client().feeds.claude
  f.setEnabled(true)
  responses.set(endpoints.claude, () => Response.json(claudeData(claude())))
  await f.refresh()
  tick()
  responses.set(endpoints.claude, () =>
    Response.json(claudeData(claude('new', { date_published: '2026-10-14T14:02:00Z' }))),
  )
  const fresh = await f.refresh()
  assert.deepEqual(fresh.noticeKeys, ['done:new'])
  f.markRead('new')
  assert.equal(client().feeds.claude.takeConfirmation(), 'new')
  assert.equal(f.takeConfirmation(), undefined)
})

test('refresh-linked checks expired or superseded accounts even when background polling is off', async (t) => {
  const { store } = fixture(t)
  const { accountManager } = await import('../server/accounts')
  const { resetInbox, needsResetCheck } = await import('../server/resetInbox')
  const inbox = resetInbox(store)
  const time = Date.now()
  store.set('quotaMinutes', 0)
  const seen: string[] = []
  const reading = (id: string, reset: number) => ({
    checked: time - 5000,
    linked: true,
    verified: true,
    message: '',
    windows: [
      {
        id,
        minutes: 300,
        name: id,
        platform: id,
        origin: '账号' as const,
        percent: 72,
        at: time - 5000,
        reset,
      },
    ],
  })
  const links = {
    codex: reading('codex', time - 1000),
    claude: reading('claude', time + 50000),
    gemini: reading('gemini', time + 30000),
  }
  store.set('accounts', links)
  const accounts = accountManager(
    store,
    async (p) => {
      seen.push(p)
      return [{ ...links[p].windows[0], at: time, percent: 0, reset: time + 60000 }]
    },
    inbox.observe,
  )
  const event = { id: 'test', url: '', announcedAt: time - 500, confirmed: true }
  const refresh = () =>
    accounts.refresh(true, (p) =>
      needsResetCheck(accounts.links()[p], p === 'claude' ? event : { ...event, byTime: true }, Date.now()),
    )
  await Promise.all([refresh(), refresh()])
  assert.deepEqual(seen.sort(), ['claude', 'codex'])
  assert.equal(inbox.list().length, 2)
  await refresh()
  assert.equal(seen.length, 2)
})
