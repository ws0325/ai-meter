import { displayModel } from '../shared/modelNames'
import { billName, paidUsage, usageName } from '../shared/plans'
import { tr } from './i18n'
import {
  type Row,
  type View,
  compact,
  costKind,
  exportRows,
  group,
  monday,
  paidValue,
  pct,
  ranked,
  sum,
  summarize,
  unique,
} from './core'

// The Web report page and the native Mac pages build tables, exports and
// observations from the same functions, so their figures cannot drift apart.
export const reportModes = [
  '每日',
  '每周',
  '每月',
  '平台',
  '模型',
  '项目',
  '会话',
  '用量明细',
  '账单明细',
] as const
export type ReportMode = (typeof reportModes)[number]

const model = (r: Row) => r.model || tr('未知型号')

export function reportRows(v: View, mode: string, groupBy?: (r: Row) => string) {
  const time = mode === '每日' || mode === '每周' || mode === '每月'
  const period = (day: string) => (mode === '每周' ? monday(day) : mode === '每月' ? day.slice(0, 7) : day)
  const pick = (r: Row) =>
    time
      ? period(r.day)
      : mode === '平台'
        ? r.platform
        : mode === '模型'
          ? model(r)
          : mode === '项目'
            ? r.projectName
            : (r.session ?? tr('未标明会话'))
  const data = ranked(v.rows, groupBy ?? pick)
  const lookup = new Map(data.map((x) => [x.name, x]))
  // A subscription can cover multiple tools, but a payment belongs to just
  // one report row. Honour the selected scope and explicit billing link.
  const payments = new Map<string, View['expenses']>()
  if (time || mode === '平台') {
    for (const bill of v.expenses) {
      let name: string
      if (time) name = period(bill.day)
      else {
        const covered = paidUsage(bill)
        name =
          (v.platform && covered.includes(v.platform) && v.platform) ||
          (bill.client && lookup.has(bill.client) && bill.client) ||
          covered.find((id) => lookup.has(id)) ||
          bill.client ||
          covered[0]
      }
      if (!payments.has(name)) payments.set(name, [])
      payments.get(name)!.push(bill)
    }
  }
  const keys = time
    ? unique([...lookup.keys(), ...payments.keys()]).reverse()
    : [...new Set([...lookup.keys(), ...payments.keys()])]
  return keys.map((name) => {
    const s = lookup.get(name) ?? summarize([])
    const ex = payments.get(name) ?? []
    const ledger = sum(ex.filter(costKind), (x) => paidValue(x, v.ctx))
    return {
      group: name,
      dimension: mode,
      currency: v.state.prefs.currency,
      total: s.total,
      input: s.input,
      output: s.output,
      cacheRead: s.read,
      cacheWrite: s.write,
      reasoning: s.reasoning,
      requests: s.count,
      apiEquivalent: s.equiv,
      actual: ledger == null ? s.paid : ledger + (s.paid ?? 0),
      topUp: sum(
        ex.filter((x) => x.kind === '充值'),
        (x) => paidValue(x, v.ctx),
      ),
      coverage: s.coverage,
    }
  })
}

export function exportReport(v: View, mode: string, format: string, report = reportRows) {
  const records =
    mode === '账单明细'
      ? v.expenses.map((x) => ({
          ...x,
          displayCurrency: v.state.prefs.currency,
          converted: paidValue(x, v.ctx),
          fxDate: v.ctx.rate(x.day)?.day,
        }))
      : mode === '用量明细'
        ? v.rows.map((r) => {
            const q = v.ctx.quote(r)
            const {modelLabel: _label, ...record} = r
            return {
              ...record,
              timestamp: r.recordedDay || new Date(r.timestamp).toISOString(),
              displayCurrency: v.state.prefs.currency,
              apiEquivalent: r.equiv,
              priceFrom: q?.price.from,
              priceSource: q?.price.source,
              originalEquivalent: q?.amount,
              priceCurrency: q?.price.currency,
              fxDate: q?.fx?.day,
              fxCNY: q?.fx?.CNY,
              fxMYR: q?.fx?.MYR,
            }
          })
        : report(v, mode).map(({ actual, ...row }) => ({ ...row, [tr('本期付款')]: actual }))
  exportRows('QuotaWink-' + tr(mode) + '-' + v.from + '_' + v.to, records, format)
  return records.length
}

export function observations(v: View) {
  const a: string[] = []
  const high = ranked(v.rows, model)
    .filter((x) => x.equiv != null)
    .sort((a, b) => b.equiv! - a.equiv!)[0]
  if (high) a.push(tr('{0} 的 API 等效费用最高，为 {1}。', displayModel(high.name), v.ctx.fmt(high.equiv)))
  const session = ranked(
    v.rows.filter((x) => x.session != null),
    (r) => r.session!,
  )[0]
  if (session)
    a.push(
      tr(
        '{0} 的会话 {1} 累计用量最高，达到 {2} Token。',
        session.items[0].projectName,
        session.name.slice(0, 8),
        compact(session.total),
      ),
    )
  const project = ranked(v.rows, (r) => r.projectName)
  if (project.length >= 3 && project[0].total! > 3 * project[Math.floor(project.length / 2)].total!)
    a.push(tr('{0} 的用量超过项目中位数的 3 倍。', project[0].name))
  for (const x of ranked(
    v.rows.filter((r) => r.input != null && r.read != null),
    (r) => r.client,
  ))
    if (x.input && x.read != null && x.read / x.input < 0.3)
      a.push(tr('{0} 的缓存读取占输入 {1}，低于 30%。', usageName(x.name), pct(x.read / x.input)))
  const duplicate = group(
    v.expenses.filter((e) => e.kind === '订阅'),
    (x) => [x.platform, x.account, x.day.slice(0, 7)].join('|'),
  ).find(([, rs]) => rs.length > 1)
  if (duplicate) a.push(tr('{0} 同月有多笔订阅付款，请核对是否重复。', billName(duplicate[1][0])))
  return a
}
