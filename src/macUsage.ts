import { displayModel } from '../shared/modelNames'
import { usageName } from '../shared/plans'
import { plotPoints } from './macUsageChart'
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
import {
  detailKeys,
  entryLimit,
  filterLabel,
  filterValue,
  sessionTitle,
  type DetailScope,
  type Details,
} from './macDetails'

export const usageKeys: Record<string, (r: Row) => string> = {
  day: (r) => r.day,
  week: (r) => monday(r.day),
  month: (r) => r.day.slice(0, 7),
  ...detailKeys,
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

// Opened on demand. Options cover the whole ledger, so a filter does not
// disappear because the selected dates happen to be empty.
export function usageFilters(v: View, view: Details) {
  return filterNames.flatMap(([id, label]) => {
    const options = unique(v.all.map((r) => filterValue(id, r, v.state.names)))
    if (options.length < 2 && !view.values[id]) return []
    return [
      {
        id,
        label: tr(label),
        value: view.values[id] ?? '',
        options: options.map((x) => ({
          id: x,
          label: id === 'device' ? deviceName(v.state, x) : filterLabel(id, x),
        })),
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
    return {
      id: first,
      label: first === last ? first : first + ' – ' + last,
      start: hourly ? v.from : dayAdd(v.from, i * step),
      end: hourly ? v.from : dayAdd(v.from, Math.min((i + 1) * step, days) - 1),
      hour: hourly ? i : undefined,
    }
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
    return { name, ...plotPoints(items, v.from, hourly, count, step, v.ctx.clock) }
  })
  return { ticks, series }
}

const defaults: Record<number, string> = { 1: 'platform', 2: 'model', 3: 'project', 6: 'day' }
export const choices: Record<number, [string, string][]> = {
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

export function usageDimension(page: number, view: Details) {
  return choices[page]?.some(([id]) => id === view.by[page]) ? view.by[page] : defaults[page]
}

function renameKeys(v: View, items: Row[], session: boolean) {
  if (session) return items[0]?.session ? ['s:' + items[0].session] : []
  return unique(
    items.map((r) => (r.session && v.state.names['s:' + r.session] ? 's:' + r.session : r.project)),
  )
}

export function macUsage(v: View, page: number, view: Details, scope: DetailScope) {
  const by = usageDimension(page, view)
  const { rows, expenses } = scope
  const calendar = page === 6
  const bills = calendar ? expenses.filter(costKind) : []
  const groups = ranked(rows, usageKeys[by])
  const total = sum(rows, (r) => r.total) ?? 0
  const known = new Map(groups.map((g) => [g.name, g]))
  const period = (day: string) => (by === 'week' ? monday(day) : by === 'month' ? day.slice(0, 7) : day)
  const names = calendar
    ? unique([...groups.map((g) => g.name), ...bills.map((x) => period(x.day))]).reverse()
    : groups.map((g) => g.name)
  // Formatting amounts is much more expensive than ranking. Defer it until
  // the corresponding rows enter the viewport, keeping all groups exportable.
  const entry = (name: string) => {
    const g = known.get(name) ?? { name, items: [] as Row[], ...summarize([]) }
    const paid = sum(
      bills.filter((x) => period(x.day) === name),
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
      name: session && latest ? sessionTitle(latest) : name,
      display: by === 'model' ? displayModel(name, latest && v.ctx.match(latest.model, latest.day, latest.modelLabel)?.price.model)
        : by === 'client' || by === 'platform' ? usageName(name) : session && latest ? sessionTitle(latest) : name,
      detail: tools.slice(0, 3).map(usageName).join(' · '),
      tokens: compact(g.total),
      exact: full(g.total),
      share: total ? (g.total ?? 0) / total : 0,
      equiv: v.ctx.fmt(g.equiv),
      count: full(g.count),
      input: compact(g.input),
      output: compact(g.output),
      cache: base ? pct(sum(reads, (r) => r.read)! / base) : '—',
      speed: timed.length ? (sum(timed, (r) => r.duration)! / timed.length / 1000).toFixed(1) + ' s' : '—',
      sessions: g.sessions ? full(g.sessions) : '—',
      paid: v.ctx.fmt(paid == null ? g.paid : paid + (g.paid ?? 0)),
      coverage: g.coverage == null ? '—' : pct(g.coverage),
      keys: page === 3 ? renameKeys(v, g.items, session) : [],
    }
  }
  return {
    by,
    rows,
    total: names.length,
    names: entryLimit(names, view.allRows),
    entry,
    parts: by === 'model' && view.breakdown ? tokenParts(v, rows) : [],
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
  model: displayModel(r.model, v.ctx.match(r.model, r.day, r.modelLabel)?.price.model) || tr('未知型号'),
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
