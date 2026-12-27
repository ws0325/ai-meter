// Data: codex-reset.com (https://codex-reset.com/). Keep the linked credit
// alongside any displayed event. This public timeline is not an account API.
import { z } from 'zod'
import type { Store } from './store'

import {
  endpoints,
  orderTime,
  specialistEvent,
  withdrawnClaudePost,
  tiboDeadline,
  publicTimes,
} from './resetSources'
import {
  isResetPost,
  resetProviders,
  resetSources,
  resetSource as source,
  type OneResetState,
  type ResetProvider,
  type ResetFeedState,
  type ResetEvent,
} from '../shared/resetFeed'
export type { ResetFeedState, ResetEvent } from '../shared/resetFeed'

const userAgent = 'ArgusAIUsage/1.7.0 (+https://github.com/ws0325/argus-ai-usage)'
const interval = 15 * 60_000
const maxBytes = 1_048_576
const etag = /^(?:W\/)?"[\x21\x23-\x7e]{1,160}"$/
const iso = z.iso.datetime({ offset: true })
const millis = z.int().nonnegative()
const marker = z
  .strictObject({
    id: z.string().max(128),
    announcedAt: millis.optional(),
    announcedOn: z.iso.date().optional(),
    banked: z.boolean().optional(),
    expiresAt: millis.optional(),
    effectiveAt: millis.optional(),
    byTime: z.boolean().optional(),
    confirmed: z.boolean(),
    url: z.string(),
  })
  .refine((r) => !!r.announcedAt !== !!r.announcedOn)
const saved = z.strictObject({
  enabled: z.boolean(),
  latest: marker.optional(),
  previous: marker.optional(),
  next: marker.optional(),
  checkedAt: millis.optional(),
  nextCheckAt: millis.optional(),
  unread: z.boolean(),
  pendingConfirmation: z.boolean().optional(),
  failures: z.int().min(0).max(6),
  etag: z.string().regex(etag).optional(),
  useRestNext: z.boolean().optional(),
})
type Saved = z.infer<typeof saved>
type Options = {
  bootstrapHistory?: boolean
  provider?: ResetProvider
  fetch?: typeof fetch
  now?: () => number
  timeoutMs?: number
  transport?: 'auto' | 'rest'
}

function later(a: ResetEvent, b: ResetEvent) {
  const diff = orderTime(a) - orderTime(b)
  if (diff !== 0) return diff > 0
  return /^\d+$/.test(a.id) && /^\d+$/.test(b.id) ? BigInt(a.id) > BigInt(b.id) : a.id > b.id
}

// The two transports can deliver incomplete copies of a post in either
// order. Missing details are not a retraction or a new announcement.
function mergePost(previous: ResetEvent | undefined, incoming: ResetEvent): ResetEvent {
  if (!previous) return incoming
  if (previous.id !== incoming.id) return later(incoming, previous) ? incoming : previous
  if (previous.announcedAt === undefined || incoming.announcedAt === undefined) return incoming
  return {
    ...previous,
    ...incoming,
    announcedAt: Math.max(previous.announcedAt, incoming.announcedAt),
    confirmed: previous.confirmed || incoming.confirmed,
  }
}

// Retain only a strictly identified Tibo reset post. Confirmation describes
// the timeline's classification, never an individual user's subscription.
function latestEvent(value: unknown, now: number, records: ResetEvent[]) {
  if (!value || typeof value !== 'object' || !('events' in value) || !Array.isArray(value.events))
    throw Error()
  let latest: ResetEvent | undefined
  let malformed = false
  for (const e of value.events) {
    if (!e || typeof e.type !== 'string' || typeof e.group !== 'string') {
      malformed = true
      continue
    }
    if (
      e.group !== 'reset' ||
      e.type !== 'reset' ||
      e.preview === true ||
      e.banked_grant === true ||
      e.reset_kind === 'banked' ||
      e.announcement_state === 'prediction'
    )
      continue
    if (
      (e.announcement_state !== 'announced' && e.announcement_state !== 'none') ||
      typeof e.url !== 'string' ||
      typeof e.id !== 'string' ||
      !isResetPost(e.id, e.url) ||
      !iso.safeParse(e.announced_at).success
    ) {
      malformed = true
      continue
    }
    const announcedAt = Date.parse(e.announced_at)
    if (!Number.isFinite(announcedAt) || announcedAt <= 0 || announcedAt > now) continue
    const effectiveAt = iso.safeParse(e.effective_at).success ? Date.parse(e.effective_at) : undefined
    const item: ResetEvent = {
      id: e.id,
      url: e.url,
      announcedAt,
      ...(effectiveAt && effectiveAt > 0 ? { effectiveAt } : {}),
      confirmed: e.announcement_state === 'announced',
    }
    records.push(item)
    if (!item.confirmed && !item.effectiveAt && e.source === 'live' && e.scope === 'global') {
      const upcoming = tiboDeadline(e.summary, item)
      if (upcoming) records.push(upcoming)
    }
    latest = mergePost(latest, item)
  }
  // A broken schema is not an empty baseline. Don't advance checkedAt or
  // cache an ETag when we couldn't validate any of the reset candidates.
  if (malformed && !latest) throw Error()
  return latest
}

async function readBody(response: Response, rpcId?: number) {
  if (Number(response.headers.get('content-length')) > maxBytes || !response.body) throw Error()
  const stream =
    rpcId !== undefined && /^text\/event-stream(?:;|$)/i.test(response.headers.get('content-type') ?? '')
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  const decoder = new TextDecoder()
  let tail = ''
  let lines: string[] = []
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > maxBytes) throw Error()
      if (!stream) {
        chunks.push(value)
        continue
      }
      // An MCP server may stream a reply and keep the connection open.
      // Ignore keepalives and notifications, and stop at our own reply.
      const records = (tail + decoder.decode(value, { stream: true })).split(/\r?\n/)
      tail = records.pop()!
      for (const record of records) {
        if (record.startsWith('data:')) lines.push(record.slice(5).trimStart())
        if (record || !lines.length) continue
        const message = JSON.parse(lines.join('\n'))
        lines = []
        if (message?.id === rpcId) return message
      }
    }
    if (stream) throw Error()
    return JSON.parse(Buffer.concat(chunks, size).toString('utf8'))
  } finally {
    if (stream) void reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}

function retryDelay(header: string | null, now: number) {
  if (!header) return 0
  const delay = /^\d+$/.test(header) ? Number(header) * 1000 : Date.parse(header) - now
  return Number.isSafeInteger(delay) && delay > 0 && Number.isSafeInteger(delay + now) ? delay : 0
}

// Only this fixed, read-only MCP tool can run. Never follow instructions,
// URLs or tool definitions supplied by the remote service. A session header
// lives for one poll only and is never written to the database.
const protocol = '2025-03-26'
const envelope = z.object({ jsonrpc: z.literal('2.0'), id: z.number(), result: z.unknown() })
async function mcpTimeline(
  fetcher: typeof fetch,
  signal: AbortSignal,
  backoff: (header: string | null) => void,
) {
  let session: string | undefined
  async function rpc(method: string, params: object, id?: number) {
    signal.throwIfAborted()
    const response = await fetcher(source + 'mcp', {
      method: 'POST',
      credentials: 'omit',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      cache: 'no-store',
      signal,
      headers: {
        'User-Agent': userAgent,
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        ...(method === 'initialize' ? {} : { 'MCP-Protocol-Version': protocol }),
        ...(session ? { 'Mcp-Session-Id': session } : {}),
      },
      body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
    })
    if (!response.ok) {
      backoff(response.headers.get('retry-after'))
      throw Error()
    }
    if (id === undefined) {
      await response.body?.cancel()
      return
    }
    const message = envelope.parse(await readBody(response, id))
    if (message.id !== id) throw Error()
    if (method === 'initialize') {
      const key = response.headers.get('mcp-session-id')
      if (key !== null && !/^[!-~]{1,256}$/.test(key)) throw Error()
      session = key ?? undefined
      z.object({
        protocolVersion: z.literal(protocol),
        capabilities: z.object({ tools: z.object({}) }),
      }).parse(message.result)
    }
    return message.result
  }
  await rpc(
    'initialize',
    { protocolVersion: protocol, capabilities: {}, clientInfo: { name: 'ArgusAIUsage', version: '1.7.0' } },
    1,
  )
  await rpc('notifications/initialized', {})
  const result = await rpc(
    'tools/call',
    { name: 'get_reset_timeline', arguments: { group: 'reset', limit: 10 } },
    2,
  )
  const tool = z
    .object({
      isError: z.literal(false).optional(),
      content: z.array(z.object({ type: z.literal('text'), text: z.string() })).length(1),
    })
    .parse(result)
  const timeline = z
    .object({ events: z.array(z.record(z.string(), z.unknown())).max(50) })
    .parse(JSON.parse(tool.content[0].text))
  // The verified timeline omits the detailed REST announcement and effective
  // time fields. Don't invent an effective timestamp from the post time.
  return {
    events: timeline.events.map((e) => ({ ...e, announcement_state: e.announcement_state ?? 'none' })),
  }
}

// No timer is installed here. The desktop owner calls refresh on enable,
// startup and at nextCheckAt. Early calls and concurrent requests are coalesced.
export function createResetFeed(store: Pick<Store, 'get' | 'set' | 'tx'>, options: Options = {}) {
  const now = options.now ?? Date.now
  const provider = options.provider ?? 'codex'
  const key = provider === 'codex' ? 'resetFeed-v1' : 'resetFeed-v1-' + provider
  const load = (): Saved => {
    const s = saved.safeParse(store.get(key, null)).data
    if (s && [s.latest, s.previous, s.next].every((p) => !p || isResetPost(p.id, p.url, provider))) return s
    return { enabled: false, unread: false, failures: 0 }
  }
  const save = (record: Saved) => store.set(key, record)
  let active: AbortController | undefined
  let flight: Promise<ResetFeedState> | undefined
  function state(): ResetFeedState {
    const s = load()
    return {
      enabled: s.enabled,
      source: resetSources[provider].url,
      unread: s.enabled && s.unread,
      failed: s.enabled && s.failures > 0,
      ...(s.enabled
        ? {
            latest: s.latest,
            previous: s.previous,
            next: s.next?.effectiveAt && s.next.effectiveAt > now() ? s.next : undefined,
            checkedAt: s.checkedAt,
            nextCheckAt: s.nextCheckAt,
          }
        : {}),
    }
  }
  function stop() {
    active?.abort()
    active = undefined
    flight = undefined
  }
  function setEnabled(enabled: boolean) {
    if (typeof enabled !== 'boolean') throw Error('Invalid reset preference')
    store.tx(() => {
      const s = load()
      if (s.enabled === enabled) return
      stop()
      // Forget the previous baseline when disabled. Keep the rate limit
      // across toggles and restarts, including a server-specified Retry-After.
      save({ enabled, unread: false, failures: 0, nextCheckAt: s.nextCheckAt })
    })
    return state()
  }
  function markRead(id: string) {
    store.tx(() => {
      const s = load()
      if (s.enabled && s.latest?.id === id && s.unread) save({ ...s, unread: false })
    })
    return state()
  }
  // Acknowledging a post is separate from claiming its optional account
  // check. A delayed confirmation after the user read it can still fire once.
  function takeConfirmation() {
    return store.tx(() => {
      const s = load()
      if (!s.enabled || !s.pendingConfirmation || !s.latest?.confirmed || s.failures) return
      save({ ...s, pendingConfirmation: false })
      return s.latest.id
    })
  }
  async function request(s: Saved, controller: AbortController) {
    const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 10_000)
    let retry = 0
    function update(fn: (current: Saved) => Saved) {
      if (active !== controller) return
      store.tx(() => {
        const current = load()
        if (current.enabled && current.nextCheckAt === s.nextCheckAt) save(fn(current))
      })
    }
    // A first-run MCP timeline omits verification fields. Bootstrap the
    // product from the publisher’s detailed history before taking updates.
    const useMCP =
      provider === 'codex' &&
      options.transport !== 'rest' &&
      !s.useRestNext &&
      (!options.bootstrapHistory || s.checkedAt !== undefined || s.failures > 0)
    const records: ResetEvent[] = []
    let previousWithdrawn = false
    try {
      const fetcher = options.fetch ?? fetch
      let withdrawn = false
      let event: ResetEvent | undefined,
        tag: string | null = null
      if (useMCP) {
        const timeline = await mcpTimeline(fetcher, controller.signal, (header) => {
          retry = retryDelay(header, now())
        })
        event = latestEvent(timeline, now(), records)
      } else {
        const response = await fetcher(endpoints[provider], {
          method: 'GET',
          redirect: 'error',
          credentials: 'omit',
          referrerPolicy: 'no-referrer',
          cache: 'no-store',
          signal: controller.signal,
          headers: {
            'User-Agent': userAgent,
            Accept: 'application/json',
            ...(s.etag ? { 'If-None-Match': s.etag } : {}),
          },
        })
        if (response.status === 304 && s.etag && s.checkedAt !== undefined) {
          // The authoritative history has now revalidated any scheduled
          // event. A “by” deadline is never evidence that it happened.
          update((current) => ({
            ...current,
            ...publicTimes(
              [current.previous, current.next].filter((p): p is ResetEvent => !!p),
              now(),
            ),
            useRestNext: false,
            checkedAt: now(),
            failures: 0,
          }))
          return
        }
        if (response.status !== 200) {
          retry = retryDelay(response.headers.get('retry-after'), now())
          throw Error()
        }
        const body = await readBody(response)
        event =
          provider === 'codex'
            ? latestEvent(body, now(), records)
            : specialistEvent(provider, body, now(), records)
        if (provider === 'claude' && s.previous) previousWithdrawn = withdrawnClaudePost(body, s.previous.id)
        if (provider === 'claude' && s.latest) withdrawn = withdrawnClaudePost(body, s.latest.id)
        tag = response.headers.get('etag')
      }
      controller.signal.throwIfAborted()
      update((current) => {
        const old = current.latest
        // A cached, older page must not clear the new unread item or
        // make a previously acknowledged post look new on the next poll.
        const latest = withdrawn
          ? event
          : !event
            ? old
            : provider !== 'codex' && event.id === old?.id
              ? event
              : mergePost(old, event)
        if (
          !previousWithdrawn &&
          current.previous &&
          !records.some((r) => r.id === current.previous?.id && r.confirmed)
        )
          records.push(current.previous)
        if (useMCP && current.next?.effectiveAt && current.next.effectiveAt > now())
          records.push(current.next)
        const times = publicTimes(records, now())
        // Keep an elapsed scheduled instant internally until the publisher
        // revalidates it. state() never presents an elapsed instant as next.
        if (
          useMCP &&
          !times.next &&
          current.next?.effectiveAt &&
          current.next.effectiveAt <= now() &&
          !current.next.byTime
        )
          times.next = current.next
        const changed = latest && latest.id !== old?.id
        const notify =
          !!latest &&
          current.checkedAt !== undefined &&
          (old ? later(latest, old) : orderTime(latest) > current.checkedAt)
        return {
          ...current,
          checkedAt: now(),
          failures: 0,
          useRestNext: useMCP && (!event?.effectiveAt || !event.confirmed),
          etag: useMCP ? s.etag : tag && etag.test(tag) ? tag : undefined,
          latest,
          ...times,
          unread: !latest ? false : changed ? notify : current.unread,
          pendingConfirmation: provider === 'codex' && (changed ? notify : current.pendingConfirmation),
        }
      })
    } catch {
      controller.abort()
      update((current) => {
        const failures = Math.min(6, current.failures + 1)
        return {
          ...current,
          useRestNext: useMCP,
          failures,
          nextCheckAt: now() + Math.max(retry, interval * 2 ** (failures - 1)),
        }
      })
    } finally {
      clearTimeout(timer)
    }
  }
  function refresh(): Promise<ResetFeedState> {
    if (flight) return flight
    const ticket = store.tx(() => {
      const current = load(),
        time = now()
      if (!current.enabled || time < (current.nextCheckAt ?? 0)) return
      const next = { ...current, nextCheckAt: time + interval }
      save(next)
      return next
    })
    if (!ticket) return Promise.resolve(state())
    const controller = new AbortController()
    active = controller
    flight = request(ticket, controller)
      .finally(() => {
        if (active === controller) {
          active = undefined
          flight = undefined
        }
      })
      .then(state)
    return flight
  }
  return { state, setEnabled, markRead, takeConfirmation, refresh, stop }
}

export function createOneReset(
  store: Pick<Store, 'get' | 'set' | 'tx'>,
  options: Omit<Options, 'provider'> = {},
) {
  const feeds = {
    codex: createResetFeed(store, { ...options, provider: 'codex', bootstrapHistory: true }),
    claude: createResetFeed(store, { ...options, provider: 'claude' }),
    gemini: createResetFeed(store, { ...options, provider: 'gemini' }),
  }
  function state(): OneResetState {
    const snapshots = {
      codex: feeds.codex.state(),
      claude: feeds.claude.state(),
      gemini: feeds.gemini.state(),
    }
    return { unread: resetProviders.some((k) => snapshots[k].unread), feeds: snapshots }
  }
  return { feeds, state }
}
