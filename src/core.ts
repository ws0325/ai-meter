export { costKind, paidValue, spending } from '../shared/spending'
import { tr } from './i18n'
import { windowsDesktop, windowsRequest } from './windows'
import { sessionShowsRate, type LiveSession, type State, type Usage, type Expense, type Currency } from '../shared/types'
import { pricing } from '../shared/pricing'
import Papa from 'papaparse'
const key = location.hash.slice(1) || sessionStorage.getItem('meter-session') || ''
if (location.hash) {
  history.replaceState(null, '', '/')
  sessionStorage.setItem('meter-session', key)
}
export async function api<T = any>(op: string, data: unknown = {}): Promise<T> {
  if (windowsDesktop) return windowsRequest<T>(op, data)
  const res = await fetch('/api/' + op, {
    method: 'POST',
    body: JSON.stringify(data),
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
  })
  if (res.status === 403) throw Error(tr('本次访问已失效，请从 QuotaWink 重新打开'))
  const json = await res.json()
  if (!res.ok) throw Error(json.error)
  return json
}
export const paymentCount = (n: number) => (n === 1 ? tr('1 笔付款') : n + tr(' 笔付款'))
export const full = (v?: number) =>
  v == null ? '—' : v.toLocaleString('en-US', { maximumFractionDigits: 4 })
export function sessionRate({ state, tokensPerSecond: rate }: LiveSession) {
  if (!sessionShowsRate(state) || rate == null || !Number.isFinite(rate) || rate <= 0) return null
  const digits = rate < 10 ? 1 : 0
  const value =
    rate < 0.1
      ? '<0.1'
      : rate.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })
  return tr('平均 {0} tok/s', value)
}
import { compactTokens } from '../shared/tokenUnits'
import { locale } from './i18n'
export const compact = (n?: number, precision = 2) => compactTokens(n, precision, locale)
export function compactAmount(v?: number, d = 2) {
  if (v == null) return '—'
  const n = Math.abs(v),
    k = n >= 1e9 ? 3 : n >= 1e6 ? 2 : n >= 1e3 ? 1 : 0
  return k ? +(v / 1000 ** k).toFixed(d) + ['', 'K', 'M', 'B'][k] : full(v)
}
export const money = (n: number | undefined, c: Currency, digits = 2) =>
  n == null
    ? '—'
    : (n < 0 ? '−' : '') +
      { USD: '$', CNY: '¥', MYR: 'RM ' }[c] +
      Math.abs(n).toLocaleString('en-US', {
        minimumFractionDigits: digits,
        maximumFractionDigits: n !== 0 && Math.abs(n) < 0.01 ? 6 : digits,
      })
export const pct = (v: number, d = 1) => (v > 0 && v < 0.001 ? '<0.1%' : (v * 100).toFixed(d) + '%')
export const dayAdd = (d: string, n: number) => new Date(Date.parse(d) + 864e5 * n).toISOString().slice(0, 10)
export const monday = (d: string) => dayAdd(d, -((new Date(d).getUTCDay() + 6) % 7))
export const dateRange = (preset: string, today: string, from: string, to: string) => {
  switch (preset) {
    case '今天':
      return [today, today]
    case '昨天':
      return [dayAdd(today, -1), dayAdd(today, -1)]
    case '本月':
      return [today.slice(0, 8) + '01', today]
    case '本周':
      return [monday(today), today]
    case '自定义':
      return [from, to]
    default:
      return [dayAdd(today, 1 - Number(preset.match(/\d+/)?.[0] || 14)), today]
  }
}
export function dates(a: string, b: string) {
  const count = (Date.parse(b) - Date.parse(a)) / 864e5 + 1
  return Array.from({ length: Math.min(count, 3660) }, (_, i) => dayAdd(a, i))
}
export function calendar(zone: string) {
  const date = new Intl.DateTimeFormat('sv-SE', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
  const time = new Intl.DateTimeFormat('en-GB', {
    timeZone: zone,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  })
  return {
    day: (ms: number) => date.format(ms),
    clock: (ms: number) => time.format(ms),
    when: (ms: number) => date.format(ms) + ' ' + time.format(ms),
  }
}
export function countdown(ms: number) {
  if (ms <= 0) return tr('已过期')
  return [
    ms >= 864e5 ? tr('{0} 天', Math.floor(ms / 864e5)) : '',
    ms >= 36e5 ? tr('{0} 小时', Math.floor(ms / 36e5) % 24) : '',
    tr('{0} 分', Math.floor(ms / 6e4) % 60),
    ms < 36e5 ? tr('{0} 秒', Math.floor(ms / 1000) % 60) : '',
  ]
    .filter(Boolean)
    .join(' ')
}
export function group<T>(rows: T[], key: (x: T) => string) {
  const map = new Map<string, T[]>()
  for (const row of rows) {
    const k = key(row)
    if (!map.has(k)) map.set(k, [])
    map.get(k)!.push(row)
  }
  return [...map]
}
export function sum<T>(rows: T[], value: (x: T) => number | undefined) {
  let n: number | undefined
  for (const x of rows) {
    const v = value(x)
    if (v != null) n = (n ?? 0) + v
  }
  return n
}
export function projectName(u: Usage, names: State['names']) {
  const id = u.project
  return names['s:' + u.session] || (id ? names[id] || tr('项目 ') + id.slice(0, 6) : tr('未归类'))
}
export function enrich(u: Usage, ctx: ReturnType<typeof context>) {
  const day = u.recordedDay || ctx.day(u.timestamp),
    q = ctx.quote(u)
  return {
    ...u,
    day,
    projectName: projectName(u, ctx.names),
    equiv: q?.value,
    paid: ctx.convert(
      u.actual,
      u.currency,
      u.timestamp ? new Date(u.timestamp).toISOString().slice(0, 10) : day,
    ),
    reference: q?.reference,
    approx: q?.approx,
  }
}
export function context(s: State) {
  const { prefs } = s
  return {
    ...calendar(prefs.zone),
    ...pricing(s.prices, s.fx, prefs.currency),
    names: s.names,
    fmt: (n?: number, d?: number) => money(n, prefs.currency, d),
  }
}
export type Row = ReturnType<typeof enrich>
export function summarize(rows: Row[]) {
  const total = sum(rows, (x) => x.total),
    priced = sum(rows, (x) => (x.equiv == null ? undefined : x.total))
  return {
    total,
    input: sum(rows, (x) => x.input),
    output: sum(rows, (x) => x.output),
    read: sum(rows, (x) => x.read),
    write: sum(rows, (x) => x.write),
    reasoning: sum(rows, (x) => x.reasoning),
    count: sum(rows, (x) => x.requests),
    equiv: sum(rows, (x) => x.equiv),
    paid: sum(rows, (x) => x.paid),
    coverage: total ? (priced ?? 0) / total : undefined,
    sessions: new Set(rows.map((x) => x.session).filter(Boolean)).size,
    coverageRows: rows.filter((x) => x.equiv != null).length,
  }
}
export const ranked = (rows: Row[], get: (x: Row) => string) =>
  group(rows, get)
    .map(([name, items]) => ({ name, items, ...summarize(items) }))
    .sort((a, b) => (b.total ?? 0) - (a.total ?? 0))
export const unique = (xs: (string | undefined)[]) => [...new Set(xs.filter(Boolean) as string[])].sort()
export function download(filename: string, body: string) {
  const bridge = (window as any).webkit?.messageHandlers?.download
  if (bridge) {
    bridge.postMessage({ filename, body })
    return
  }
  const a = document.createElement('a')
  a.download = filename
  a.href = URL.createObjectURL(
    new Blob([body], { type: filename.endsWith('json') ? 'application/json' : 'text/csv;charset=utf-8;' }),
  )
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 15000)
}
export function exportRows(file: string, rows: object[], format: string) {
  const fields = unique(rows.flatMap((x) => Object.keys(x)))
  download(
    file + '.' + format,
    format === 'csv'
      ? '\ufeff' + Papa.unparse(rows, { columns: fields, escapeFormulae: true })
      : JSON.stringify(rows, null, 2),
  )
}
import type { Pane } from './navigation'
export type View = {
  state: State
  accent: ReturnType<typeof import('./accent').useAccent>
  // Only in this Dashboard instance. Never persist searches or form contents.
  filters: Partial<
    Record<'models' | 'projects', { values: Record<string, string>; query: string; expanded: boolean }>
  > & { overview?: import('./macDetails').Details }
  ctx: ReturnType<typeof context>
  all: Row[]
  rows: Row[]
  platform?: string
  expenses: Expense[]
  today: string
  from: string
  to: string
  now: number
  go: (id: number, pane?: Pane) => void
  showPlatform: (name: string) => void
  notify: (message: string) => void
  act: (op: string, data?: any, message?: string) => Promise<boolean>
  refresh: () => Promise<void>
  detail: (r: Row) => void
}
