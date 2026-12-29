import { z } from 'zod'
import { isResetPost, resetSources, type ResetEvent, type ResetProvider } from '../shared/resetFeed'

// Distinct publishers, each with its own resource. Never direct a failed
// request at a different vendor, or forward identifiers between publishers.
export const endpoints = {
  codex: resetSources.codex.url + 'api/timeline',
  claude: resetSources.claude.url + 'feed.json',
  gemini: resetSources.gemini.url + 'api/v1/status',
}
const iso = z.iso.datetime({ offset: true })
const antigravity = z.object({
  id: z.string(),
  announced_at: iso,
  kind: z.enum(['weekly', 'rate_limit', 'unspecified']),
  models: z.array(z.string()),
  source: z.object({ type: z.literal('x_post'), author: z.literal('_mohansolo'), url: z.string() }),
})
const claude = z.object({
  id: z.string().startsWith(resetSources.claude.url + 'resets/'),
  tags: z.array(z.string()),
  external_url: z.string(),
  date_published: iso,
  content_text: z.string().optional(),
  _claude_resets: z.object({
    event_status: z.string(),
    time_precision: z.enum(['exact', 'date']),
    announced_on: z.iso.date().nullish(),
    effective_at: iso.nullish(),
  }),
})
function agyEvent(raw: unknown): ResetEvent | undefined {
  const e = antigravity.parse(raw)
  if (!e.models.some((m) => m === 'gemini' || m === 'all')) return
  if (!isResetPost(e.id, e.source.url, 'gemini')) throw Error()
  return { id: e.id, url: e.source.url, confirmed: true, announcedAt: Date.parse(e.announced_at) }
}
function claudeEvent(raw: unknown): ResetEvent | undefined {
  const e = claude.parse(raw)
  const meta = e._claude_resets
  const banked = e.tags.includes('credit')
  if (
    meta.event_status !== 'confirmed' ||
    !e.tags.includes('confirmed') ||
    (!banked && !e.tags.includes('usage_reset'))
  )
    return
  const id = e.id.slice((resetSources.claude.url + 'resets/').length)
  // Claude Help Center articles may include a slug. Only allow the canonical
  // numeric article URL or a verified original public post.
  const url = e.external_url.replace(/^(https:\/\/support\.claude\.com\/en\/articles\/\d+)-[a-z0-9-]+$/, '$1')
  if (!isResetPost(id, url, 'claude')) throw Error()
  const event: ResetEvent = { id, url, confirmed: true }
  if (meta.time_precision === 'date') event.announcedOn = z.iso.date().parse(meta.announced_on)
  else event.announcedAt = Date.parse(e.date_published)
  if (!banked && meta.effective_at) event.effectiveAt = Date.parse(meta.effective_at)
  if (banked) {
    event.banked = true
    // The JSON feed carries explicit UTC deadlines in its standard expiry
    // line. Do not interpret prose, "by Friday" or ambiguous local dates.
    const exact = e.content_text?.match(
      /\bStated expiry: \d{4}-\d{2}-\d{2} \(exactly (\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z)\)\./,
    )?.[1]
    if (iso.safeParse(exact).success) event.expiresAt = Date.parse(exact!)
  }
  return event
}

// Date-only records use their calendar day solely for ordering. Never expose
// a synthetic clock time in the UI or use one to reschedule an account.
export function orderTime(e: ResetEvent) {
  return e.announcedAt ?? Date.parse(e.announcedOn!)
}
// The AGY status resource separates a scheduled post from the heuristic
// watch. A promise without an explicit timestamp never sets a countdown.
function agyStatus(value: unknown, now: number) {
  const { data } = z
    .object({
      data: z.object({
        latest_reset: antigravity.nullable(),
        scheduled_reset: z
          .object({
            status: z.literal('scheduled'),
            id: z.string(),
            announced_at: iso,
            source: antigravity.shape.source,
            effective_at: iso.nullish(),
            text: z.string().optional(),
          })
          .nullish(),
      }),
    })
    .parse(value)
  const items = data.latest_reset ? [agyEvent(data.latest_reset)] : []
  const scheduled = data.scheduled_reset
  if (!scheduled) return items
  if (!isResetPost(scheduled.id, scheduled.source.url, 'gemini')) throw Error()
  const explicit =
    scheduled.effective_at ??
    scheduled.text?.match(
      /\b(?:reset|resets|resetting) (?:at|on) (\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z)\b/i,
    )?.[1]
  if (explicit && iso.safeParse(explicit).success && Date.parse(explicit) > now)
    items.push({
      id: scheduled.id,
      url: scheduled.source.url,
      announcedAt: Date.parse(scheduled.announced_at),
      effectiveAt: Date.parse(explicit),
      confirmed: true,
    })
  return items
}
export function specialistEvent(
  provider: Exclude<ResetProvider, 'codex'>,
  value: unknown,
  now: number,
  records: ResetEvent[] = [],
) {
  const entries =
    provider === 'claude'
      ? z
          .object({ home_page_url: z.literal(resetSources.claude.url), items: z.array(z.unknown()).max(512) })
          .parse(value)
          .items.map(claudeEvent)
      : agyStatus(value, now)
  let latest: ResetEvent | undefined
  for (const event of entries) {
    if (!event || orderTime(event) > now || orderTime(event) <= 0) continue
    records.push(event)
    if (!latest || orderTime(event) > orderTime(latest)) latest = event
  }
  return latest
}

// Retractions must be explicit. A stale CDN page or a short empty feed is
// insufficient evidence that an announced reset has been withdrawn.
export function withdrawnClaudePost(value: unknown, id: string) {
  if (!value || typeof value !== 'object' || !('items' in value) || !Array.isArray(value.items)) return false
  return value.items.some(
    (item) =>
      item?.id === resetSources.claude.url + 'resets/' + id &&
      ['retracted', 'cancelled'].includes(item?._claude_resets?.event_status),
  )
}

// A "by" time is a deadline, not proof of a reset. Only accept an explicit
// next-day commitment with its own Pacific offset, never a statistical
// forecast, an estimated cadence, the device's time zone, or an open hint.
export function tiboDeadline(summary: unknown, post: ResetEvent): ResetEvent | undefined {
  if (typeof summary !== 'string' || !post.announcedAt || summary.length > 1200) return
  const match =
    /(?:^|[.!]\s+)Tomorrow (?:there is|there will be) another (?:one|reset)(?: to celebrate [a-z0-9 -]{1,48})?\.\s+Lands by (1[0-2]|[1-9])(?::([0-5]\d))?\s*(am|pm) (PST|PDT)\.(?:\s+https:\/\/t\.co\/[a-z0-9]+)?\s*$/i.exec(
      summary,
    )
  if (!match) return
  const offset = (match[4].toUpperCase() === 'PST' ? 8 : 7) * 3600000
  const hour = (Number(match[1]) % 12) + (match[3].toLowerCase() === 'pm' ? 12 : 0)
  const day = Math.floor((post.announcedAt - offset) / 86400000) + 1
  const effectiveAt = day * 86400000 + offset + hour * 3600000 + Number(match[2] || 0) * 60000
  return { ...post, effectiveAt, byTime: true, confirmed: true }
}

export function publicTimes(items: ResetEvent[], now: number) {
  let previous: ResetEvent | undefined, next: ResetEvent | undefined
  const time = (item: ResetEvent) => item.effectiveAt ?? orderTime(item)
  const resets = items.filter((item) => item.confirmed && !item.banked)
  for (const item of resets) {
    if (item.byTime || time(item) > now) continue
    if (!previous || time(item) > time(previous)) previous = item
  }
  // Resolve the last reset first so superseded deadlines never compete with valid future times.
  for (const item of resets) {
    if (!item.effectiveAt || item.effectiveAt <= now) continue
    if (item.byTime && previous && orderTime(previous) >= orderTime(item)) continue
    if (!next || item.effectiveAt < time(next)) next = item
  }
  return { previous, next }
}

// Accept only an official window. Statistical forecast timestamps never enter here.
export function officialDeadline(window: unknown, announcedAt: number, mcp = false) {
  if (!window || typeof window !== 'object') return
  const w = window as Record<string, unknown>
  const target =
    mcp &&
    (w.target_kind == null || ['deadline', 'exact', 'time', 'instant'].some((kind) => kind === w.target_kind))
  for (const value of [target ? w.target_at : undefined, w.end_at]) {
    const parsed = iso.safeParse(value)
    if (parsed.success && Date.parse(parsed.data) > announcedAt) return Date.parse(parsed.data)
  }
}
