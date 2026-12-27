import { monthlyBudgets } from '../shared/budgets'
import { adapters } from '../shared/types'
import {
  type View,
  type Row,
  compact,
  full,
  pct,
  sum,
  ranked,
  summarize,
  money,
  costKind,
  paidValue,
  group,
  dayAdd,
} from './core'
import { tr } from './i18n'

// The native page is a bounded preview. The complete table, saved filters,
// edits and exports remain available through the same advanced action.
const limit = 32
const byModel = (row: Row) => row.model || tr('未知型号')
const metric = (title: string, value: string) => ({ title: tr(title), value })
const sections = {
  1: ['平台用量占比', '平台', '其他平台'],
  2: ['模型排名', '模型', '筛选'],
  3: ['项目排名', '项目', '筛选'],
  5: ['最近用量记录', '平台 / 模型', '选择客户端'],
  6: ['用量和费用', '日期', '导出'],
} as const

function visible(v: View, page: number) {
  if (page !== 2 && page !== 3) return v.rows
  const saved = v.filters?.[page === 2 ? 'models' : 'projects']
  if (!saved || (!saved.query && !Object.values(saved.values).some(Boolean))) return v.rows
  const search = saved.query.toLowerCase()
  const match = (key: string, value: string) => !saved.values[key] || saved.values[key] === value
  return v.rows.filter(
    (r) =>
      match('全部厂商', r.vendor || tr('未知厂商')) &&
      match('全部服务商', r.provider || tr('未知服务商')) &&
      match('全部客户端', r.client) &&
      (page === 3 || match('全部项目', r.projectName)) &&
      match('全部设备', r.device) &&
      match('全部账户', r.account ?? tr('未标明账户')) &&
      [r.model, r.projectName, r.session, r.client, r.provider, r.vendor].some((x) =>
        x?.toLowerCase().includes(search),
      ),
  )
}

function totals(v: View, rows: Row[], page: number) {
  const s = summarize(rows)
  const ledger = page === 6 ? sum(v.expenses.filter(costKind), (x) => paidValue(x, v.ctx)) : undefined
  const actual = ledger == null ? s.paid : ledger + (s.paid ?? 0)
  return [
    metric('Token 总量', compact(s.total)),
    metric('请求次数', full(s.count)),
    metric('API 等效费用', v.ctx.fmt(s.equiv)),
    page === 6
      ? metric('实际支出', v.ctx.fmt(actual))
      : page === 3
        ? metric('会话数', rows.length ? full(s.sessions) : '—')
        : metric('计价覆盖率', s.coverage == null ? '—' : pct(s.coverage, 2)),
  ]
}

function usage(v: View, page: number) {
  const rows = visible(v, page)
  const groups = ranked(rows, page === 1 ? (r) => r.platform : page === 2 ? byModel : (r) => r.projectName)
  const total = sum(groups, (x) => x.total) ?? 0
  const entries = groups.slice(0, limit).map((g) => {
    const latest = g.items[0]
    const ratio = total ? (g.total ?? 0) / total : 0
    let subtitle = ''
    if (page === 1) {
      const plan = v.state.expenses.find(
        (e) =>
          e.kind === '订阅' &&
          (e.platform === g.name || e.client === g.name) &&
          e.day <= v.today &&
          (!e.renew || e.renew > v.today) &&
          (!e.end || e.end > v.today),
      )
      const account =
        plan?.plan ||
        plan?.kind ||
        v.state.windows.find((w) => w.platform === g.name && w.reset > v.now)?.plan
      const linked = v.state.sources.some((x) => x.enabled && adapters[x.key]?.name === g.name)
      subtitle = [
        account || tr('未登记订阅'),
        linked ? tr('已授权') : tr('已有历史'),
        latest.recordedDay || v.ctx.when(latest.timestamp).slice(5, 16),
      ].join(' · ')
    } else if (page === 2) {
      subtitle = tr('输入 / 输出') + '   ' + compact(g.input) + ' / ' + compact(g.output)
    } else {
      subtitle =
        [...new Set(g.items.map((x) => x.client))].slice(0, 3).join(' · ') +
        '   ·   ' +
        tr('会话数') +
        ' ' +
        full(g.sessions)
    }
    return {
      name: g.name,
      subtitle,
      tokens: compact(g.total),
      amount: v.ctx.fmt(g.equiv),
      extra: full(g.count),
      fraction: ratio,
      detail: g.coverage == null ? '—' : pct(g.coverage, 2),
      id: g.name,
    }
  })
  const budgets =
    page === 3
      ? monthlyBudgets(
          v.state.budgets ?? [],
          v.all,
          v.today,
          v.state.prices,
          v.state.fx,
          v.state.prefs.threshold,
        )
          .sort((a, b) => b.ratio - a.ratio)
          .slice(0, 5)
          .map((b) => ({
            name: (v.state.names[b.id] || tr('项目')) + ' · ' + b.id.slice(0, 6),
            value: money(b.spent, b.currency) + ' / ' + money(b.amount, b.currency),
            fraction: b.ratio,
            label: pct(b.ratio),
            warning: b.alert,
            missing: b.missing ? full(b.missing) + ' ' + tr('条尚未计价') : '',
          }))
      : []
  const parts =
    page === 2
      ? ['输入（不含缓存）', '缓存读取', '缓存写入', '输出（含推理）'].map((name, i) => {
          const n = sum(rows, (r) =>
            i === 0
              ? r.input == null
                ? undefined
                : Math.max(0, r.input - (r.read ?? 0) - (r.write ?? 0))
              : i === 1
                ? r.read
                : i === 2
                  ? r.write
                  : r.output,
          )
          return { name: tr(name), value: n ?? 0, label: compact(n) }
        })
      : []
  return { entries, metrics: totals(v, rows, page), total: groups.length, budgets, parts }
}

function live(v: View) {
  const recent: Row[] = []
  const start = v.now - 60000
  const points = Array.from({ length: 12 }, (_, i) => ({ label: v.ctx.clock(start + i * 5000), value: 0 }))
  // main.tsx keeps all in descending timestamp order. Avoid walking the full history every five seconds.
  for (const r of v.all) {
    if (r.timestamp < start) break
    if (r.recordedDay || r.timestamp > v.now) continue
    recent.push(r)
    points[Math.min(11, Math.floor((r.timestamp - start) / 5000))].value += r.total
  }
  const s = summarize(recent),
    active = v.state.gateway?.active
  const entries = v.all
    .slice(0, limit)
    .map((r) => ({
      id: r.id,
      name: r.platform,
      subtitle: byModel(r),
      tokens: compact(r.total),
      amount: v.ctx.fmt(r.equiv),
      extra: r.recordedDay || v.ctx.when(r.timestamp).slice(5),
      detail: '',
      fraction: 0,
    }))
  const watching = v.state.sources.some((s) => s.enabled)
  return {
    entries,
    points,
    watching,
    total: v.all.length,
    metrics: [
      metric('Token / 分钟', compact(s.total)),
      metric('分钟等效费用', v.ctx.fmt(s.equiv, 4)),
      metric('有活动的会话', s.sessions ? full(s.sessions) : '—'),
      metric('网关进行中', active == null ? '—' : full(active)),
    ],
  }
}

function report(v: View) {
  const days = new Map(group(v.rows, (r) => r.day)),
    expenses = new Map(group(v.expenses, (e) => e.day))
  const dates = [...new Set([...days.keys(), ...expenses.keys()])].sort().reverse()
  const entries = dates.slice(0, limit).map((day) => {
    const s = summarize(days.get(day) ?? [])
    const paid = sum((expenses.get(day) ?? []).filter(costKind), (x) => paidValue(x, v.ctx))
    return {
      id: day,
      name: day,
      subtitle: '',
      tokens: compact(s.total),
      amount: v.ctx.fmt(s.equiv),
      extra: v.ctx.fmt(paid == null ? s.paid : paid + (s.paid ?? 0)),
      fraction: 0,
      detail: full(s.count),
    }
  })
  const n = Math.max(1, 1 + (Date.parse(v.to) - Date.parse(v.from)) / 864e5)
  const step = Math.ceil(n / 60)
  const points = Array.from({ length: Math.ceil(n / step) }, (_, i) => ({
    label: dayAdd(v.from, i * step).slice(n > 365 ? 0 : 5),
    value: 0,
  }))
  for (const [day, items] of days) {
    const bucket = Math.floor((Date.parse(day) - Date.parse(v.from)) / (864e5 * step))
    if (points[bucket]) points[bucket].value += sum(items, (r) => r.total) ?? 0
  }
  const insights: string[] = []
  const highest = ranked(v.rows, byModel)
    .filter((g) => g.equiv != null)
    .sort((a, b) => b.equiv! - a.equiv!)[0]
  if (highest) insights.push(tr('{0} 的 API 等效费用最高，为 {1}。', highest.name, v.ctx.fmt(highest.equiv)))
  const duplicate = group(
    v.expenses.filter((e) => e.kind === '订阅'),
    (e) => [e.platform, e.account, e.day.slice(0, 7)].join('|'),
  ).find(([, rs]) => rs.length > 1)
  if (duplicate) insights.push(tr('{0} 同月有多笔订阅付款，请核对是否重复。', duplicate[1][0].platform))
  const projects = ranked(v.rows, (r) => r.projectName)
  if (projects.length >= 3 && projects[0].total! > 3 * projects[Math.floor(projects.length / 2)].total!)
    insights.push(tr('{0} 的用量超过项目中位数的 3 倍。', projects[0].name))
  return {
    metrics: totals(v, v.rows, 6),
    entries,
    points: days.size ? points : [],
    total: dates.length,
    insights,
  }
}

export function macAnalysis(v: View, page: number, preset: string) {
  if (page !== 1 && page !== 2 && page !== 3 && page !== 5 && page !== 6) return undefined
  const [title, column, advanced] = sections[page]
  const data = page === 5 ? live(v) : page === 6 ? report(v) : usage(v, page)
  const saved = page === 2 || page === 3 ? v.filters?.[page === 2 ? 'models' : 'projects'] : undefined
  return {
    page,
    preset,
    range: v.from + ' – ' + v.to,
    currency: v.state.prefs.currency,
    budgetThreshold: String(v.state.prefs.threshold),
    title: tr(title),
    column: tr(column),
    advanced: tr(advanced),
    filtered: !!(saved?.query || Object.values(saved?.values ?? {}).some(Boolean)),
    ...data,
  }
}
