import manifest from '../package.json' with { type: 'json' }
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
  officialDeadline,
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

const userAgent = `ArgusAIUsage/${manifest.version} (+https://github.com/ws0325/quotawink)`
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
    scheduledAt: millis.optional(),
    observedAt: millis.optional(),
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
  schedule: marker.optional(),
  checkedAt: millis.optional(),
  nextCheckAt: millis.optional(),
  unread: z.boolean(),
  pendingConfirmation: z.boolean().optional(),
  confirmationId: z.string().max(128).optional(),
  noticeKeys: z.array(z.string()).optional(),
  readKeys: z.array(z.string()).optional(),
  failures: z.int().min(0).max(6),
  etag: z.string().regex(etag).optional(),
  useRestNext: z.boolean().optional(),
})
type Saved = z.infer<typeof saved>
type Options = {
  bootstrapHistory?: boolean
  alignCodexResets?: boolean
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
      e.banked_grant ||
      e.reset_kind === 'banked' ||
      e.announcement_state === 'prediction'
    )
      continue
    const hint = e.preview === true || e.announcement_state === 'hinted'
    const live = e.source === 'live' && e.scope === 'global'
    if (hint && !live) continue
    if (
      (!hint && e.announcement_state !== 'announced' && e.announcement_state !== 'none') ||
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
    if (live && (hint || e.official_window != null) && e.observation_result !== 'reset_observed') {
      const base = { id: e.id, url: e.url, announcedAt, confirmed: false }
      const deadline = officialDeadline(e.official_window, announcedAt)
      const target = deadline
        ? { ...base, effectiveAt: deadline, confirmed: true, byTime: true }
        : e.official_window == null
          ? tiboDeadline(e.summary, base)
          : undefined
      if (target) {
        records.push(target)
        latest = mergePost(latest, target)
        continue
      }
      if (hint || e.announcement_state !== 'announced') continue
    }
    if (hint && !(e.announcement_state === 'announced' && e.observation_result === 'reset_observed')) continue
    const effectiveAt = iso.safeParse(e.effective_at).success ? Date.parse(e.effective_at) : undefined
    const observedAt =
      e.announcement_state === 'announced' &&
      e.observation_result === 'reset_observed' &&
      iso.safeParse(e.observed_at).success
        ? Date.parse(e.observed_at)
        : undefined
    const item: ResetEvent = {
      id: e.id,
      url: e.url,
      announcedAt,
      ...(observedAt && observedAt > 0 && observedAt <= now ? { observedAt } : {}),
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

// Only two fixed, read-only MCP tools can run. Never follow instructions,
// URLs or tool definitions supplied by the remote service. A session header
// lives for one poll only and is never written to the database.
const protocol = '2025-03-26'
const envelope = z.object({ jsonrpc: z.literal('2.0'), id: z.number(), result: z.unknown() })
async function mcpTimeline(
  fetcher: typeof fetch,
  signal: AbortSignal,
  backoff: (header: string | null) => void,
  withSignal: boolean,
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
    { protocolVersion: protocol, capabilities: {}, clientInfo: { name: 'ArgusAIUsage', version: manifest.version } },
    1,
  )
  await rpc('notifications/initialized', {})
  async function read(name: 'get_reset_timeline' | 'get_reset_forecast', args: object, id: number) {
    const result = await rpc('tools/call', { name, arguments: args }, id)
    const tool = z
      .object({
        isError: z.literal(false).optional(),
        content: z.array(z.object({ type: z.literal('text'), text: z.string() })).length(1),
      })
      .parse(result)
    return JSON.parse(tool.content[0].text) as unknown
  }
  const timeline = z
    .object({ events: z.array(z.record(z.string(), z.unknown())).max(50) })
    .parse(await read('get_reset_timeline', { group: 'reset', limit: 10 }, 2))
  // The compact timeline drops both active promises and the verification flag.
  // Use exactly two facts from the companion tool. Never use forecast probabilities.
  const details = withSignal
    ? z
        .object({
          last_reset_at: iso.nullish(),
          official_signal: z.record(z.string(), z.unknown()).nullish(),
        })
        .parse(await read('get_reset_forecast', {}, 3))
    : undefined
  const stamp = details?.last_reset_at
  const last = stamp ? Date.parse(stamp) : undefined
  const events: Record<string, unknown>[] = timeline.events.map((e) => {
    const verified =
      last && [e.announced_at, e.effective_at].some((at) => typeof at === 'string' && Date.parse(at) === last)
    return {
      ...e,
      announcement_state: verified ? 'announced' : (e.announcement_state ?? 'none'),
      ...(verified ? { observation_result: 'reset_observed', observed_at: stamp } : {}),
    }
  })
  const promise = details?.official_signal
  if (
    (promise?.signal_type === 'promise' || promise?.signal_type === 'dated_commitment') &&
    promise.kind === 'signal' &&
    typeof promise.tweet_id === 'string' &&
    typeof promise.url === 'string' &&
    isResetPost(promise.tweet_id, promise.url) &&
    iso.safeParse(promise.at).success
  ) {
    const deadline = officialDeadline(promise.window, Date.parse(String(promise.at)), true)
    events.push({
      ...(promise.window != null
        ? { official_window: { end_at: deadline && new Date(deadline).toISOString() } }
        : {}),
      type: 'reset',
      group: 'reset',
      source: 'live',
      scope: 'global',
      announcement_state: 'none',
      id: promise.tweet_id,
      announced_at: promise.at,
      url: promise.url,
      summary: promise.summary,
    })
  }
  return { events, last }
}

// Keep one original target while its announcement is active. A by-time promise
// is commonly followed by a *different* Tibo post. Don't pair it with a later
// day's reset, an older event, a claimable credit or a polling timestamp.
function withSchedule(current: Saved, times: ReturnType<typeof publicTimes>, now: number) {
  let { next, previous } = times
  const plan = current.schedule ?? current.next
  const due = plan?.effectiveAt
  if (previous && previous.id === current.previous?.id) previous = { ...current.previous, ...previous }
  const observed = previous?.effectiveAt ?? previous?.observedAt
  if (
    plan &&
    due &&
    previous &&
    (previous.id === plan.id ||
      (plan.byTime &&
        previous.id !== current.previous?.id &&
        orderTime(previous) > orderTime(plan) &&
        (observed ?? orderTime(previous)) >= orderTime(plan) &&
        (observed ?? orderTime(previous)) < due + 86400000))
  ) {
    previous = { ...previous, scheduledAt: plan.scheduledAt ?? due }
    if (next?.id === plan.id) next = undefined
    return { previous, next, schedule: next }
  }
  if (next && next.id === plan?.id && due && next.effectiveAt !== due)
    next = { ...next, scheduledAt: plan.scheduledAt ?? due }
  const schedule = next ?? (due && due <= now && now < due + 86400000 ? plan : undefined)
  return { previous, next, schedule }
}

// No timer is installed here. The desktop owner calls refresh on enable,
// startup and at nextCheckAt. Early calls and concurrent requests are coalesced.
export function createResetFeed(store: Pick<Store, 'get' | 'set' | 'tx'>, options: Options = {}) {
  const now = options.now ?? Date.now
  const provider = options.provider ?? 'codex'
  const align = provider === 'codex' && options.alignCodexResets
  // Reuse a regular poll when taking it now would put the reset inside the
  // next cooldown. Never move a persisted check or a Retry-After earlier.
  function pollTime(s: Saved, earliest: number) {
    const target = s.next?.effectiveAt
    return align && target && target > earliest && target < earliest + interval ? target : earliest
  }
  const key = provider === 'codex' ? 'resetFeed-v1' : 'resetFeed-v1-' + provider
  const load = (): Saved => {
    const s = saved.safeParse(store.get(key, null)).data
    if (
      s &&
      [s.latest, s.previous, s.next, s.schedule].every((p) => !p || isResetPost(p.id, p.url, provider))
    )
      return s
    return { enabled: false, unread: false, failures: 0 }
  }
  const save = (record: Saved) => store.set(key, record)
  let active: AbortController | undefined
  let flight: Promise<ResetFeedState> | undefined
  // Upgrade unread data from clients which stored only the latest post.
  function pendingKeys(s: Saved) {
    if (!s.unread) return []
    if (s.noticeKeys) return s.noticeKeys
    const id = s.latest?.id
    return id && s.next?.id === id ? ['next:' + id] : id && s.previous?.id === id ? ['done:' + id] : []
  }
  function state(): ResetFeedState {
    const s = load()
    return {
      enabled: s.enabled,
      source: resetSources[provider].url,
      unread: s.enabled && s.unread,
      ...(s.enabled && s.unread ? { noticeKeys: pendingKeys(s) } : {}),
      failed: s.enabled && s.failures > 0,
      ...(s.enabled
        ? {
            latest: s.latest,
            previous: s.previous,
            ...(align ? { schedule: s.schedule ?? s.next } : {}),
            next: s.next?.effectiveAt && s.next.effectiveAt > now() ? s.next : undefined,
            checkedAt: s.checkedAt,
            nextCheckAt: s.nextCheckAt,
          }
        : {}),
    }
  }
  function publicState(current: Saved, records: ResetEvent[]) {
    const at = now()
    const times = publicTimes(records, at)
    return align ? withSchedule(current, times, at) : { ...times, schedule: undefined }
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
      save({ enabled, unread: false, failures: 0, nextCheckAt: s.nextCheckAt, readKeys: s.readKeys })
    })
    return state()
  }
  function markRead(id: string) {
    store.tx(() => {
      const s = load()
      if (s.enabled && s.latest?.id === id && s.unread) {
        const readKeys = [...new Set([...(s.readKeys ?? []), ...pendingKeys(s)])].slice(-32)
        save({ ...s, unread: false, readKeys, noticeKeys: [] })
      }
    })
    return state()
  }
  // Acknowledging a post is separate from claiming its optional account
  // check. A delayed confirmation after the user read it can still fire once.
  function takeConfirmation() {
    return store.tx(() => {
      const s = load()
      if (!s.enabled || !s.pendingConfirmation || !s.previous?.confirmed || s.failures) return
      const id = s.confirmationId ?? s.latest?.id
      if (id !== s.previous.id) return
      save({ ...s, pendingConfirmation: false })
      return id
    })
  }
  async function request(s: Saved, controller: AbortController) {
    const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 10_000)
    let retry = 0
    function update(fn: (current: Saved) => Saved) {
      if (active !== controller) return
      store.tx(() => {
        const current = load()
        if (!current.enabled || current.nextCheckAt !== s.nextCheckAt) return
        const result = fn(current)
        // A revalidated scheduled instant may become effective even on HTTP 304.
        if (
          !result.failures &&
          result.previous &&
          result.previous.id === current.next?.id &&
          !current.next.byTime &&
          result.previous.id !== current.previous?.id
        ) {
          result.pendingConfirmation = true
          result.confirmationId = result.previous.id
        }
        if (!result.failures && result.nextCheckAt) result.nextCheckAt = pollTime(result, result.nextCheckAt)
        save(result)
      })
    }
    // A first-run MCP timeline omits verification fields. Bootstrap the
    // product from the publisher’s detailed history before taking updates.
    // A scheduled effective time needs the detailed history for revalidation.
    // At a by-time deadline, ask the MCP for the latest confirmed timestamp.
    const due = align && !s.next?.byTime && s.next?.effectiveAt && s.next.effectiveAt <= now()
    const useMCP =
      provider === 'codex' &&
      options.transport !== 'rest' &&
      !due &&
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
        const timeline = await mcpTimeline(
          fetcher,
          controller.signal,
          (header) => {
            retry = retryDelay(header, now())
          },
          !!align,
        )
        event = latestEvent(timeline, now(), records)
        // The confirmed timestamp can advance before its public post arrives.
        const plan = s.schedule ?? s.next
        const last = timeline.last
        if (
          align &&
          plan?.effectiveAt &&
          last &&
          last <= now() &&
          last > orderTime(plan) &&
          last < plan.effectiveAt + 86400000 &&
          last > (s.previous?.observedAt ?? s.previous?.effectiveAt ?? s.previous?.announcedAt ?? 0) &&
          !records.some(
            (r) => r.confirmed && !r.byTime && (r.effectiveAt ?? r.observedAt ?? r.announcedAt) === last,
          )
        ) {
          const confirmed: ResetEvent = {
            id: plan.id,
            url: plan.url,
            announcedAt: plan.announcedAt,
            observedAt: last,
            confirmed: true,
          }
          records.push(confirmed)
          event = mergePost(event, confirmed)
        }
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
            ...publicState(
              current,
              [current.previous, current.next].filter((p): p is ResetEvent => !!p),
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
        if (
          useMCP &&
          current.next?.effectiveAt &&
          current.next.effectiveAt > now() &&
          !records.some((r) => r.id === current.next?.id && r.confirmed)
        )
          records.push(current.next)
        const times = publicState(current, records)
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
        const previous = times.previous
        // The newest post may already be about tomorrow while today's reset
        // lands in the same reply. Process both transitions independently.
        const landed =
          previous &&
          previous.id !== current.previous?.id &&
          current.checkedAt !== undefined &&
          (current.previous
            ? later(previous, current.previous)
            : orderTime(previous) > current.checkedAt ||
              (current.pendingConfirmation && old?.id === previous.id))
        const announced =
          times.next &&
          times.next.id !== current.next?.id &&
          current.checkedAt !== undefined &&
          (notify || (times.next.byTime && times.next.id === old?.id && !current.schedule))
        const noticeKeys = [
          ...pendingKeys(current),
          ...(landed && (current.unread || old?.id !== previous.id || current.schedule?.id === previous.id)
            ? ['done:' + previous.id]
            : []),
          ...(announced ? ['next:' + times.next!.id] : []),
        ].filter(
          (key) =>
            !current.readKeys?.includes(key) &&
            (key === 'done:' + previous?.id || key === 'next:' + times.next?.id),
        )
        return {
          ...current,
          checkedAt: now(),
          failures: 0,
          useRestNext: useMCP && (!event?.effectiveAt || !event.confirmed) && !times.schedule?.byTime,
          etag: useMCP ? s.etag : tag && etag.test(tag) ? tag : undefined,
          latest,
          ...times,
          unread: !!latest && (noticeKeys.length > 0 || (changed ? notify : current.unread)),
          noticeKeys: [...new Set(noticeKeys)],
          confirmationId: landed
            ? previous.id
            : notify && !latest?.confirmed
              ? latest?.id
              : current.confirmationId,
          pendingConfirmation: !!landed || !!current.pendingConfirmation || !!(notify && !latest?.confirmed),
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
      // Waking from sleep can put an overdue poll just before a reset.
      const at = pollTime(current, time)
      if (at > time) {
        save({ ...current, nextCheckAt: at })
        return
      }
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
