import type { Row } from './core'

export const ROWS = 36
export const PITCH = 6
export const HEIGHT = ROWS * PITCH
export type Metric = 0 | 1 | 2
export type Totals = [number | undefined, number | undefined, number | undefined]

export function scale(max: number, whole: boolean) {
  const raw = Math.max(max, whole ? 1 : 1e-6) / 3
  const unit = 10 ** Math.floor(Math.log10(raw))
  const step = ([1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((n) => n * unit >= raw) ?? 10) * unit
  return whole ? Math.ceil(step) : step
}

// Allocate the rounded column, not independently rounded segments. Keep even a
// tiny nonzero tool visible, taking back any excess from the largest segment.
export function cells(values: number[], top: number) {
  const total = values.reduce((a, b) => a + b, 0)
  if (!total || !(top > 0)) return values.map(() => 0)
  const ceiling = Math.max(total, top)
  const raw = values.map((n) => Math.max(0, (n / ceiling) * ROWS))
  const result = raw.map((n) => (n ? Math.max(1, Math.floor(n)) : 0))
  const byRemainder = raw
    .map((n, i) => ({ i, rest: n % 1 }))
    .filter(({ i }) => raw[i] > 0)
    .sort((a, b) => b.rest - a.rest)
  const count = Math.max(byRemainder.length, Math.round((total / ceiling) * ROWS))
  let extra = count - result.reduce((a, b) => a + b, 0)
  for (const { i } of byRemainder) {
    if (extra <= 0) break
    result[i]++
    extra--
  }
  while (extra < 0) {
    result[result.indexOf(Math.max(...result))]--
    extra++
  }
  return result
}

const PRICED = 1,
  MISSING = 2
type Input = Pick<Row, 'timestamp' | 'day' | 'total' | 'requests' | 'equiv' | 'recordedDay'>
export function plotPoints(
  items: Input[],
  from: string,
  hourly: boolean,
  count: number,
  step: number,
  clock: (n: number) => string,
) {
  const points = Array.from({ length: count }, () => [0, 0, 0])
  const pricing = Array<number>(count).fill(0)
  const start = Date.parse(from)
  for (const row of items) {
    if (hourly && row.recordedDay) continue
    const slot = hourly ? Number(clock(row.timestamp).slice(0, 2)) : (Date.parse(row.day) - start) / 864e5
    const i = Math.floor(slot / step)
    if (!points[i]) continue
    points[i][0] += row.total ?? 0
    points[i][1] += row.requests ?? 0
    points[i][2] += row.equiv ?? 0
    pricing[i] |= row.equiv != null ? PRICED : row.total ? MISSING : 0
  }
  return { points, pricing }
}

export function selection(series: ReturnType<typeof plotPoints>[], index?: number) {
  let tokens = 0,
    requests = 0,
    cost = 0,
    pricing = 0
  for (const s of series) {
    const end = index == null ? s.points.length : index + 1
    for (let i = index ?? 0; i < end; i++) {
      const point = s.points[i]
      tokens += point[0]
      requests += point[1]
      cost += point[2]
      pricing |= s.pricing[i]
    }
  }
  const values: Totals = [tokens, requests, pricing === MISSING ? undefined : cost]
  return { values, partial: pricing === (PRICED | MISSING) }
}

export function share(value?: number, total?: number) {
  if (value == null || !total) return '—'
  const percent = (value / total) * 100
  return percent > 0 && percent < 1 ? '<1%' : Math.round(percent) + '%'
}

// Fallback for a sub-thousand currency label that would overrun the gutter.
// compactAmount deliberately preserves decimals below 1000 in other views.
export function smallAmount(prefix: string, x: number) {
  if (x > 0 && x < 0.01) return prefix + '<.01'
  if (x > 0 && x < 1) return prefix + x.toFixed(2).replace(/^0/, '')
  return prefix + Math.round(x)
}

export function currentSlot(from: string, to: string, today: string, hour: number) {
  if (today < from || today > to) return -1
  if (from === to) return hour
  const step = Math.ceil(((Date.parse(to) - Date.parse(from)) / 864e5 + 1) / 90)
  return Math.floor((Date.parse(today) - Date.parse(from)) / 864e5 / step)
}

// Reuse a formatter across the slots of a long range. The recorded day is
// already a calendar date in the user's reporting zone, not a local instant.
const formatters = new Map<string, Intl.DateTimeFormat>()
export function slotDate(start: string, end: string, hour: number | undefined, locale: string) {
  const range = start !== end
  const years = start.slice(0, 4) !== end.slice(0, 4)
  const key = [locale, range, years, hour != null].join('/')
  let fmt = formatters.get(key)
  if (!fmt) {
    fmt = new Intl.DateTimeFormat(locale, {
      timeZone: 'UTC',
      month: range ? 'numeric' : 'short',
      day: 'numeric',
      weekday: range || hour != null ? undefined : 'short',
      year: years ? 'numeric' : undefined,
    })
    formatters.set(key, fmt)
  }
  const first = fmt.format(Date.parse(start))
  if (range) return first + ' – ' + fmt.format(Date.parse(end))
  return hour == null ? first : first + ' ' + String(hour).padStart(2, '0') + ':00'
}
