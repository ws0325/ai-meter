import { type Row, type View, compact, costKind, dayAdd, full, paidValue, pct, sum, summarize } from './core'
import type { DetailScope } from './macDetails'
import { tr } from './i18n'
import { currentPlanValue, planSuggestions } from './macAccounts'
import { hasNoPublicPrice } from '../shared/pricing'
import { trends } from './macUsage'

// A ratio the native card can turn into an arrow and a sentence.
function change(now?: number, before?: number) {
  return now == null || !before ? undefined : now / before - 1
}

function missingPrices(rows: Row[], ctx: View['ctx']) {
  const gaps = rows.filter(
    (r) =>
      r.equiv == null &&
      r.total > 0 &&
      r.model &&
      !hasNoPublicPrice(r.model) &&
      !ctx.match(r.model, new Date(r.timestamp).toISOString().slice(0, 10)),
  )
  if (!gaps.length) return ''
  const tokens = compact(sum(gaps, (r) => r.total))
  return gaps.length === 1
    ? tr('1 条记录共 {0} Token 未计入费用。', tokens)
    : tr('{0} 条记录共 {1} Token 未计入费用。', full(gaps.length), tokens)
}

export function macOverview(v: View, platform: string, scope: DetailScope) {
  const { rows, expenses, filtered, match } = scope
  const s = summarize(rows),
    days = Math.max(1, (Date.parse(v.to) - Date.parse(v.from)) / 864e5 + 1)
  const last = dayAdd(v.from, -days),
    prior = summarize(match(v.all.filter((r) => r.day >= last && r.day < v.from)))
  const ledger = sum(expenses.filter(costKind), (x) => paidValue(x, v.ctx))
  const actual = s.paid == null && ledger == null ? undefined : (s.paid ?? 0) + (ledger ?? 0)
  const planValue = currentPlanValue(v, platform)
  const planNote = filtered
    ? ''
    : planValue
      ? planValue.multiple >= 1
        ? tr('{0}× 订阅价值 · 省 {1}', +planValue.multiple.toFixed(2), v.ctx.fmt(planValue.saved))
        : tr('回本进度 {0}', Math.floor(planValue.multiple * 100) + '%')
      : planSuggestions(v).some((x) => platform === '全部平台' || x.platform === platform)
        ? tr('按已连套餐测算价值')
        : ''
  const coverage = s.coverage == null ? '—' : pct(s.coverage, 2)
  const hint = [
    tr('按匹配的标准 API 价估算，含缓存折价，不扣减订阅费。覆盖 {0} 的 Token。', coverage),
    rows.some((x) => x.reference) && tr('早于首份报价的用量按参考价回算。'),
    rows.some((x) => x.approx) && tr('部分记录采用近似计价。'),
  ]
    .filter(Boolean)
    .join(' ')
  return {
    planValue,
    planNote,
    notice:
      !v.all.length && !v.state.firstScan
        ? v.state.busy
          ? tr('正在本机读取已授权的用量记录…')
          : tr('授权本地日志目录，或从文件导入历史账单。')
        : '',
    metrics: [
      {
        title: tr('Token 总量'),
        value: compact(s.total),
        change: change(s.total, prior.total),
        note: '',
        hint: full(s.total) + ' Token',
      },
      {
        title: tr('API 等效费用'),
        value: v.ctx.fmt(s.equiv),
        change: change(s.equiv, prior.equiv),
        note: '',
        hint,
      },
      {
        title: tr('请求次数'),
        value: full(s.count),
        change: change(s.count, prior.count),
        note: '',
        hint: tr('按去重用量事件统计。日志未记录的请求不会计入。'),
      },
      {
        title: tr('实际支出'),
        value: v.ctx.fmt(actual),
        change: undefined,
        note: filtered
          ? tr('仅计入匹配记录的实付金额')
          : planNote || (actual == null ? tr('添加订阅或账单') : tr('查看支出明细')),
        hint: filtered
          ? tr('仅计入匹配记录的实付金额')
          : tr('仅统计已录入的订阅、按量付费和额度购买，扣除抵扣。充值单列。'),
      },
    ],
    ...trends(v, rows, (r) => r.platform),
    gaps: missingPrices(v.rows, v.ctx),
  }
}
