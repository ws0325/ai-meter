// Data: codex-reset.com (https://codex-reset.com/). Keep the linked credit
// alongside any displayed event. This public timeline is not an account API.
import { z } from 'zod'
import type { Store } from './store'

import { isResetPost, resetSource as source, type ResetFeedState, type ResetEvent } from '../shared/resetFeed'
export type { ResetFeedState, ResetEvent } from '../shared/resetFeed'

const endpoint = source + 'api/timeline'
const userAgent = 'ArgusAIUsage/1.6.0 (+https://github.com/ws0325/argus-ai-usage)'
const key = 'resetFeed-v1'
const interval = 15 * 60_000
const maxBytes = 1_048_576
const etag = /^(?:W\/)?"[\x21\x23-\x7e]{1,160}"$/
const iso = z.iso.datetime({ offset: true })
const millis = z.int().nonnegative()
const marker = z
  .strictObject({
    id: z.string().regex(/^[1-9]\d{0,19}$/),
    announcedAt: millis,
    effectiveAt: millis.optional(),
    confirmed: z.boolean(),
    url: z.string(),
  })
  .refine((r) => isResetPost(r.id, r.url))
const saved = z.strictObject({
  enabled: z.boolean(),
  latest: marker.optional(),
  checkedAt: millis.optional(),
  nextCheckAt: millis.optional(),
  unread: z.boolean(),
  failures: z.int().min(0).max(6),
  etag: z.string().regex(etag).optional(),
})
type Saved = z.infer<typeof saved>
type Options = { fetch?: typeof fetch; now?: () => number; timeoutMs?: number }

function later(a: ResetEvent, b: ResetEvent) {
  return a.announcedAt > b.announcedAt || (a.announcedAt === b.announcedAt && BigInt(a.id) > BigInt(b.id))
}

// Retain only a strictly identified Tibo reset post. Confirmation describes
// the timeline's classification, never an individual user's subscription.
function latestEvent(value: unknown, now: number) {
  if (!value || typeof value !== 'object' || !('events' in value) || !Array.isArray(value.events))
    throw Error()
  let latest: ResetEvent | undefined
  for (const e of value.events) {
    if (
      !e ||
      e.group !== 'reset' ||
      e.type !== 'reset' ||
      e.preview === true ||
      e.banked_grant === true ||
      e.reset_kind === 'banked'
    )
      continue
    if (e.announcement_state !== 'announced' && e.announcement_state !== 'none') continue
    if (typeof e.url !== 'string' || typeof e.id !== 'string' || !isResetPost(e.id, e.url)) continue
    if (!iso.safeParse(e.announced_at).success) continue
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
    if (!latest || later(item, latest) || (item.id === latest.id && item.confirmed)) latest = item
  }
  return latest
}

async function readBody(response: Response) {
  if (Number(response.headers.get('content-length')) > maxBytes || !response.body) throw Error()
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > maxBytes) throw Error()
      chunks.push(value)
    }
    return JSON.parse(Buffer.concat(chunks, size).toString('utf8'))
  } finally {
    reader.releaseLock()
  }
}

function retryDelay(header: string | null, now: number) {
  if (!header) return 0
  const delay = /^\d+$/.test(header) ? Number(header) * 1000 : Date.parse(header) - now
  return Number.isSafeInteger(delay) && delay > 0 && Number.isSafeInteger(delay + now) ? delay : 0
}

// No timer is installed here. The desktop owner calls refresh on enable,
// startup and at nextCheckAt. Early calls and concurrent requests are coalesced.
export function createResetFeed(store: Pick<Store, 'get' | 'set' | 'tx'>, options: Options = {}) {
  const now = options.now ?? Date.now
  const load = (): Saved =>
    saved.safeParse(store.get(key, null)).data ?? { enabled: false, unread: false, failures: 0 }
  const save = (record: Saved) => store.set(key, record)
  let active: AbortController | undefined
  let flight: Promise<ResetFeedState> | undefined
  function state(): ResetFeedState {
    const s = load()
    return {
      enabled: s.enabled,
      source,
      unread: s.enabled && s.unread,
      failed: s.enabled && s.failures > 0,
      ...(s.enabled ? { latest: s.latest, checkedAt: s.checkedAt, nextCheckAt: s.nextCheckAt } : {}),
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
    try {
      const response = await (options.fetch ?? fetch)(endpoint, {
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
        update((current) => ({ ...current, checkedAt: now(), failures: 0 }))
        return
      }
      if (response.status !== 200) {
        retry = retryDelay(response.headers.get('retry-after'), now())
        throw Error()
      }
      const event = latestEvent(await readBody(response), now())
      controller.signal.throwIfAborted()
      const tag = response.headers.get('etag')
      update((current) => {
        const old = current.latest
        const newer = event && (!old || later(event, old))
        const same = old && event?.id === old.id
        return {
          ...current,
          checkedAt: now(),
          failures: 0,
          etag: tag && etag.test(tag) ? tag : undefined,
          latest: newer || same ? event : old,
          unread: newer && !same ? current.checkedAt !== undefined : current.unread,
        }
      })
    } catch {
      controller.abort()
      update((current) => {
        const failures = Math.min(6, current.failures + 1)
        return { ...current, failures, nextCheckAt: now() + Math.max(retry, interval * 2 ** (failures - 1)) }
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
  return { state, setEnabled, markRead, refresh, stop }
}
