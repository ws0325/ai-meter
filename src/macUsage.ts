import { monthlyBudgets } from '../shared/budgets'
import {
  type Row,
  type View,
  compact,
  costKind,
  dayAdd,
  full,
  money,
  monday,
  paidValue,
  pct,
  ranked,
  sum,
  summarize,
  unique,
} from './core'
import { deviceName } from './devices'
import { tr } from './i18n'
import { observations } from './report'

// Native tables stay bounded. A longer list is still complete in the export.
const limit = 200

export type UsageView = { by: string; query: string; values: Record<string, string> }
export const emptyUsage: UsageView = { by: '', query: '', values: {} }

export const usageKeys: Record<string, (r: Row) => string> = {
  day: (r) => r.day,
  week: (r) => monday(r.day),
  month: (r) => r.day.slice(0, 7),
  platform: (r) => r.platform,
  model: (r) => r.model || tr('未知型号'),
  vendor: (r) => r.vendor || tr('未知厂商'),
  provider: (r) => r.provider || tr('未知服务商'),
  client: (r) => r.client,
  project: (r) => r.projectName,
  session: (r) => r.session || tr('未标明会话'),
  device: (r) => r.device,
  account: (r) => r.account ?? tr('未标明账户'),
}
const filterNames: [string, string][] = [
  ['platform', '平台'],
  ['model', '模型'],
  ['vendor', '厂商'],
  ['provider', '服务商'],
  ['client', '客户端'],
  ['project', '项目'],
  ['device', '设备'],
  ['account', '账户'],
]

export function usageRows(rows: Row[], view: UsageView) {
  const active = Object.entries(view.values).filter(([, value]) => value)
  const needle = view.query.trim().toLowerCase()
  if (!active.length && !needle) return rows
  return rows.filter(
    (r) =>
      active.every(([id, value]) => usageKeys[id]?.(r) === value) &&
      (!needle ||
        [r.platform, r.model, r.projectName, r.session, r.client, r.provider, r.vendor].some((x) =>
          x?.toLowerCase().includes(needle),
        )),
  )
}

// Opened on demand. Options cover the whole ledger, so a filter does not
// disappear because the selected dates happen to be empty.
export function usageFilters(v: View, view: UsageView) {
  return filterNames.flatMap(([id, label]) => {
    const options = unique(v.all.map(usageKeys[id]))
    if (options.length < 2 && !view.values[id]) return []
    return [
      {
        id,
        label: tr(label),
        value: view.values[id] ?? '',
        options: options.map((x) => ({ id: x, label: id === 'device' ? deviceName(v.state, x) : x })),
      },
    ]
  })
}

// At most 90 columns cross the bridge, even for multi-year histories.
// Calendar-only import records cannot be assigned to an hour.
export function trends(v: View, rows: Row[], key: (r: Row) => string, top = 5) {
  const days = Math.max(1, (Date.parse(v.to) - Date.parse(v.from)) / 864e5 + 1)
  const hourly = days === 1
  const slots = hourly ? 24 : days,
    step = Math.ceil(slots / 90),
    count = Math.ceil(slots / step)
  const label = (index: number) =>
    hourly
      ? String(index).padStart(2, '0') + ':00'
      : dayAdd(v.from, index)
          .slice(days > 365 ? 0 : 5)
          .replaceAll('-', '/')
  const ticks = Array.from({ length: count }, (_, i) => {
    const first = label(i * step),
      last = label(Math.min((i + 1) * step, slots) - 1)
    return { id: first, label: first === last ? first : first + ' – ' + last }
  })
  const groups = ranked(hourly ? rows.filter((r) => !r.recordedDay) : rows, key)
  const series = (
    groups.length <= top
      ? groups
      : [
          ...groups.slice(0, top - 1),
          { name: tr('其他'), items: groups.slice(top - 1).flatMap((x) => x.items) },
        ]
  ).map(({ name, items }) => {
    const points = Array.from({ length: count }, () => [0, 0, 0])
    const start = Date.parse(v.from)
    for (const row of items) {
      const slot = hourly
        ? Number(v.ctx.clock(row.timestamp).slice(0, 2))
        : (Date.parse(row.day) - start) / 864e5
      const values = points[Math.floor(slot / step)]
      if (!values) continue
      values[0] += row.total ?? 0
      values[1] += row.requests ?? 0
      values[2] += row.equiv ?? 0
    }
    return { name, points }
  })
  return { ticks, series }
}

const defaults: Record<number, string> = { 1: 'platform', 2: 'model', 3: 'project', 6: 'day' }
const choices: Record<number, [string, string][]> = {
  2: [
    ['model', '模型'],
    ['vendor', '厂商'],
    ['provider', '服务商'],
    ['client', '客户端'],
  ],
  3: [
    ['project', '项目'],
    ['session', '会话'],
  ],
  6: [
    ['day', '每日'],
    ['week', '每周'],
    ['month', '每月'],
  ],
}

export function usageDimension(page: number, view: UsageView) {
  return choices[page]?.some(([id]) => id === view.by) ? view.by : defaults[page]
}

function renameKeys(v: View, items: Row[], session: boolean) {
  if (session) return items[0]?.session ? ['s:' + items[0].session] : []
  return unique(
    items.map((r) => (r.session && v.state.names['s:' + r.session] ? 's:' + r.session : r.project)),
  )
}

export function macUsage(v: View, page: number, view: UsageView) {
  if (![1, 2, 3, 6].includes(page)) return undefined
  const by = usageDimension(page, view)
  const key = usageKeys[by]
  const rows = usageRows(v.rows, view)
  const filtered = rows !== v.rows
  const calendar = page === 6
  const s = summarize(rows)
  const last = dayAdd(v.from, -Math.max(1, (Date.parse(v.to) - Date.parse(v.from)) / 864e5 + 1))
  const prior = summarize(
    usageRows(
      v.all.filter((r) => r.day >= last && r.day < v.from),
      view,
    ),
  )
  const delta = (now?: number, before?: number) => (now == null || !before ? undefined : now / before - 1)
  // Payments carry no model, project or session. They only join the totals of
  // an unfiltered calendar or platform table, never a filtered one.
  const bills = filtered ? [] : v.expenses.filter(costKind)
  const ledger = sum(bills, (x) => paidValue(x, v.ctx))
  const actual = ledger == null ? s.paid : ledger + (s.paid ?? 0)
  const groups = ranked(rows, key)
  const total = s.total ?? 0
  const known = new Map(groups.map((g) => [g.name, g]))
  const period = (day: string) => (by === 'week' ? monday(day) : by === 'month' ? day.slice(0, 7) : day)
  const names = calendar
    ? unique([...groups.map((g) => g.name), ...bills.map((x) => period(x.day))]).reverse()
    : groups.map((g) => g.name)
  const entries = names.slice(0, limit).map((name) => {
    const g = known.get(name) ?? { name, items: [] as Row[], ...summarize([]) }
    const paid = sum(
      bills.filter((x) => (calendar ? period(x.day) === name : by === 'platform' && x.platform === name)),
      (x) => paidValue(x, v.ctx),
    )
    const reads = g.items.filter((r) => r.read != null && r.input != null)
    const base = sum(reads, (r) => r.input)
    const timed = g.items.filter((r) => r.duration != null)
    const latest = g.items[0]
    const tools = unique(g.items.map((r) => r.client))
    const session = by === 'session'
    return {
      id: name,
      name: session && latest ? latest.projectName + ' · ' + name.slice(0, 8) : name,
      detail:
        by === 'platform'
          ? latest
            ? tr('最近记录') +
              ' ' +
              (latest.recordedDay || v.ctx.when(latest.timestamp).slice(5, 16)).replaceAll('-', '/')
            : ''
          : page === 3
            ? tools.slice(0, 3).join(' · ')
            : by === 'model'
              ? (latest?.vendor ?? '')
              : '',
      total: g.total ?? 0,
      tokens: compact(g.total),
      exact: full(g.total),
      share: total ? (g.total ?? 0) / total : 0,
      cost: g.equiv,
      equiv: v.ctx.fmt(g.equiv),
      requests: g.count ?? 0,
      count: full(g.count),
      input: compact(g.input),
      output: compact(g.output),
      cache: base ? pct(sum(reads, (r) => r.read)! / base) : '—',
      each: g.total && g.count && g.items.every((r) => r.requests != null) ? compact(g.total / g.count) : '—',
      speed: timed.length ? (sum(timed, (r) => r.duration)! / timed.length / 1000).toFixed(1) + ' s' : '—',
      sessions: g.sessions ? full(g.sessions) : '—',
      paid: v.ctx.fmt(paid == null ? g.paid : paid + (g.paid ?? 0)),
      coverage: g.coverage == null ? '—' : pct(g.coverage),
      keys: page === 3 ? renameKeys(v, g.items, session) : [],
    }
  })
  const metric = (title: string, value: string, hint = '') => ({ title: tr(title), value, hint })
  return {
    by,
    choices: (choices[page] ?? []).map(([id, label]) => ({ id, label: tr(label) })),
    filters: Object.values(view.values).filter(Boolean).length,
    query: view.query,
    rows,
    changes: [delta(s.total, prior.total), delta(s.count, prior.count), delta(s.equiv, prior.equiv)],
    count: full(rows.length),
    total: names.length,
    metrics: [
      metric('Token 总量', compact(s.total), full(s.total) + ' Token'),
      metric('请求次数', full(s.count)),
      metric('API 等效费用', v.ctx.fmt(s.equiv)),
      page === 3
        ? metric('会话数', rows.length ? full(s.sessions) : '—')
        : (page === 6 || page === 1) && !filtered
          ? metric('实际支出', v.ctx.fmt(actual))
          : metric('计价覆盖率', s.coverage == null ? '—' : pct(s.coverage, 2)),
    ],
    entries,
    ...trends(v, rows, calendar ? usageKeys.platform : key),
    notes: page === 6 && !filtered ? observations(v) : [],
    parts: page === 2 ? tokenParts(v, rows) : [],
  }
}

function tokenParts(v: View, rows: Row[]) {
  const quotes = rows.flatMap((r) => v.ctx.quote(r) ?? [])
  const cost = (k: 'input' | 'output' | 'write' | 'read') =>
    sum(quotes, (x) => (x.value == null ? undefined : x.amount === 0 ? 0 : (x[k] * x.value) / x.amount))
  const fresh = sum(rows, (r) =>
    r.input == null ? undefined : Math.max(0, r.input - (r.read ?? 0) - (r.write ?? 0)),
  )
  const s = summarize(rows)
  return (
    [
      ['输入（不含缓存）', fresh, 'input'],
      ['缓存读取', s.read, 'read'],
      ['缓存写入', s.write, 'write'],
      ['输出（含推理）', s.output, 'output'],
    ] as const
  ).map(([name, value, k]) => {
    const amount = cost(k)
    return {
      name: tr(name),
      value: value ?? 0,
      label: compact(value),
      cost: amount,
      equiv: v.ctx.fmt(amount),
    }
  })
}

export const recordRow = (v: View, r: Row) => ({
  id: r.id,
  time: (r.recordedDay || v.ctx.when(r.timestamp).slice(5)).replaceAll('-', '/'),
  name: r.platform,
  model: r.model || tr('未知型号'),
  project: r.projectName,
  tokens: compact(r.total),
  equiv: v.ctx.fmt(r.equiv),
})

export function macLive(v: View, page: number) {
  if (page !== 5) return undefined
  const recent: Row[] = []
  const start = v.now - 60000
  const points = Array.from({ length: 30 }, () => 0)
  // main.tsx keeps all in descending timestamp order. Avoid walking the full history every five seconds.
  for (const r of v.all) {
    if (r.timestamp < start) break
    if (r.recordedDay || r.timestamp > v.now) continue
    recent.push(r)
    points[Math.min(29, Math.floor((r.timestamp - start) / 2000))] += r.total
  }
  const s = summarize(recent),
    active = v.state.gateway?.active
  return {
    points,
    watching: v.state.sources.some((x) => x.enabled),
    records: v.all.slice(0, 12).map((r) => recordRow(v, r)),
    metrics: [
      { title: tr('最近 60 秒'), value: compact(s.total ?? 0), hint: tr('Token / 分钟') },
      { title: tr('分钟等效费用'), value: v.ctx.fmt(s.equiv ?? 0, 4), hint: '' },
      { title: tr('有活动的会话'), value: full(s.sessions), hint: tr('最近 60 秒') },
      {
        title: tr('网关进行中'),
        value: active == null ? '—' : full(active),
        hint: active == null ? tr('网关未启用') : tr('当前转发请求'),
      },
    ],
  }
}

export const projectLabel = (v: View, id: string) =>
  v.state.names[id] ? v.state.names[id] + ' · ' + id.slice(0, 6) : tr('项目 ') + id.slice(0, 6)

export function macBudgets(v: View, pane: string) {
  if (pane !== 'budgets') return undefined
  const budgets = v.state.budgets ?? []
  const ids = unique([...v.all.map((r) => r.project), ...budgets.map((b) => b.id)])
  return {
    threshold: v.state.prefs.threshold,
    available: ids.some((id) => !budgets.some((b) => b.id === id)),
    known: ids.length > 0,
    items: monthlyBudgets(budgets, v.all, v.today, v.state.prices, v.state.fx, v.state.prefs.threshold)
      .sort((a, b) => b.ratio - a.ratio)
      .map((b) => ({
        id: b.id,
        name: projectLabel(v, b.id),
        spent: money(b.spent, b.currency),
        amount: money(b.amount, b.currency),
        fraction: b.ratio,
        label: pct(b.ratio),
        warning: b.alert,
        missing: b.missing ? full(b.missing) + ' ' + tr('条尚未计价') : '',
      })),
  }
}
