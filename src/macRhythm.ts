import { usageName } from '../shared/plans'
import type { Row } from './core'
import { builtPrices } from '../shared/pricing'
import type { PlanValue } from '../shared/planValue'

export type RhythmRow = Pick<
  Row,
  | 'day'
  | 'timestamp'
  | 'recordedDay'
  | 'platform'
  | 'device'
  | 'client'
  | 'session'
  | 'total'
  | 'requests'
  | 'model'
  | 'equiv'
>
export const heatOpacities = [0.05, 0.22, 0.44, 0.68, 0.94] as const
const weeksInView = 53
const shift = (day: string, n: number) => new Date(Date.parse(day) + n * 864e5).toISOString().slice(0, 10)

// Keep the last (possibly partial) week visible. Give each column a full
// square; the final gap isn't needed at the trailing edge.
export function heatLayout(width: number) {
  const label = 28,
    gap = 3,
    smallest = 11
  const available = width - label + gap
  const weeks = Math.max(1, Math.min(weeksInView, Math.floor(available / (smallest + gap))))
  const cell = Math.min(13, Math.max(smallest, Math.floor(available / weeksInView) - gap))
  return { weeks, cell }
}

function levels(values: number[]) {
  const nonzero = values.filter((n) => n > 0).sort((a, b) => a - b)
  const cuts = [0.25, 0.5, 0.75].map((q) => nonzero[Math.ceil(q * nonzero.length) - 1])
  return values.map((n) => (n === 0 ? 0 : n === nonzero.at(-1) ? 4 : 1 + cuts.filter((c) => n > c).length))
}

// Use calendar dates in the user's time zone, independent of the selected
// dashboard range and the number of columns that fit on the screen.
export function rhythm(rows: RhythmRow[], today: string) {
  const weekday = (new Date(today).getUTCDay() + 6) % 7
  const length = (weeksInView - 1) * 7 + weekday + 1
  const start = shift(today, 1 - length)
  const totals = Array.from({ length }, (_, i) => ({
    day: shift(start, i),
    tokens: 0,
    amount: undefined as number | undefined,
    platforms: new Map<string, number>(),
  }))
  const byDay = new Map(totals.map((t) => [t.day, t]))
  const minutes = new Map<number, Set<string>>()
  let parallel = 0
  for (const r of rows) {
    const t = byDay.get(r.day)
    if (!t || r.total <= 0) continue
    t.tokens += r.total
    if (r.equiv != null) t.amount = (t.amount ?? 0) + r.equiv
    t.platforms.set(r.platform, (t.platforms.get(r.platform) ?? 0) + r.total)
    // Day-only imports have no evidence of simultaneous activity.
    if (!r.timestamp || r.recordedDay) continue
    const minute = Math.floor(r.timestamp / 60000)
    let clients = minutes.get(minute)
    if (!clients) minutes.set(minute, (clients = new Set()))
    clients.add(JSON.stringify([r.device, r.client || r.platform, r.session]))
    parallel = Math.max(parallel, clients.size)
  }
  let current = 0,
    best = 0
  const shades = levels(totals.map((t) => t.tokens))
  const days = totals.map(({ day, tokens, amount, platforms }, i) => {
    current = tokens ? current + 1 : 0
    best = Math.max(current, best)
    const main = [...platforms].sort((a, b) => b[1] - a[1])[0]?.[0]
    return { day, tokens, amount, main: main && usageName(main), level: shades[i] }
  })
  const peak = days.reduce((a, b) => (a.tokens >= b.tokens ? a : b))
  return { days, current, best, parallel, peak }
}

export type ReportRange = 'week' | 'month' | '30d'
// Only built-in model names or fixed family labels leave this allowlist.
const publicModels = new Map(
  builtPrices.map(({ model }) => [
    model.toLowerCase(),
    model
      .replace(/^gpt-/, 'GPT-')
      .replace(
        /^claude-(opus|sonnet)-(\d+)-(\d+)$/,
        (_, name, major, minor) =>
          'Claude ' + (name === 'opus' ? 'Opus' : 'Sonnet') + ' ' + major + '.' + minor,
      ),
  ]),
)
// A custom model can itself contain
// project paths, usernames, or a proxy URL.
function family(model = '') {
  const name = model.toLowerCase()
  const official = publicModels.get(name)
  if (official) return official
  if (name.includes('claude')) {
    if (name.includes('opus')) return 'Claude Opus'
    if (name.includes('sonnet')) return 'Claude Sonnet'
    if (name.includes('haiku')) return 'Claude Haiku'
    return 'Claude'
  }
  if (name.includes('codex')) return 'Codex'
  if (name.includes('gpt-6')) return 'GPT-6'
  if (name.includes('gpt-5')) return 'GPT-5'
  if (name.includes('gpt-4')) return 'GPT-4'
  if (name.includes('gemini')) return 'Gemini'
  if (name.includes('qwen')) return 'Qwen'
  if (name.includes('kimi')) return 'Kimi'
  if (name.includes('deepseek')) return 'DeepSeek'
  return 'other'
}

// The renderer takes this projection only, never a View, source row, label
// from the ledger, filename or raw model ID. Hidden figures are omitted.
export function shareData(
  rows: RhythmRow[],
  today: string,
  range: ReportRange,
  financials?: { plan?: PlanValue },
) {
  const start =
    range === 'week'
      ? shift(today, -((new Date(today).getUTCDay() + 6) % 7))
      : range === 'month'
        ? today.slice(0, 8) + '01'
        : shift(today, -29)
  const span = Math.round((Date.parse(today) - Date.parse(start)) / 864e5) + 1
  const daily = Array<number>(span).fill(0)
  const models = new Map<string, number>()
  let tokens = 0,
    requests: number | undefined,
    amount: number | undefined
  for (const r of rows) {
    if (r.day < start || r.day > today) continue
    if (r.requests != null) requests = (requests ?? 0) + r.requests
    if (financials && r.equiv != null) amount = (amount ?? 0) + r.equiv
    if (r.total <= 0) continue
    daily[Math.round((Date.parse(r.day) - Date.parse(start)) / 864e5)] += r.total
    tokens += r.total
    const key = family(r.model)
    models.set(key, (models.get(key) ?? 0) + r.total)
  }
  const sorted = [...models].filter(([key]) => key !== 'other').sort((a, b) => b[1] - a[1])
  const top = sorted.slice(0, sorted.length === 4 && !models.has('other') ? 4 : 3)
  const rest = tokens - top.reduce((n, [, v]) => n + v, 0)
  if (rest) top.push(['other', rest])
  const streak = daily.reduce((run, n) => (n > 0 ? run + 1 : 0), 0)
  return {
    start,
    today,
    tokens,
    requests,
    streak,
    levels: levels(daily),
    models: top.map(([name, n]) => ({ name, share: n / tokens })),
    ...(financials ? { money: { amount, multiple: financials.plan?.multiple } } : {}),
  }
}
export type ShareData = ReturnType<typeof shareData>
