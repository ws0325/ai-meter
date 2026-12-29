import { displayModel } from '../shared/modelNames'
import { covers, cycleEnd } from '../shared/planValue'
import type { pricing } from '../shared/pricing'
import { paidValue } from '../shared/spending'
import { compactTokens } from '../shared/tokenUnits'
import type { Expense, Price, State, Usage } from '../shared/types'
import { locale, tr } from './i18n'

type Row = Usage & { day: string; equiv?: number }
type Context = Pick<ReturnType<typeof pricing>, 'convert' | 'quote'>
export type MissingPrice = Pick<Price, 'model' | 'from'>
type Value = {
  status: 'priced' | 'partial' | 'checking' | 'unpriced' | 'empty' | 'unsplit' | 'payment' | 'fx'
  multiple: string
  note?: string
  tooltip?: string
  price?: MissingPrice
  ratio?: number
}

const tokens = (n: number) => compactTokens(n, 2, locale)

// A known unit price can still lack a cache rate. Conversely, a valid quote
// without a converted value needs an exchange rate, never another unit price.
function missingValue(rows: Row[], total: number, ctx: Context, refresh: State['priceRefresh']): Value {
  const models = new Map<string, MissingPrice & { total: number }>()
  let split = false
  for (const r of rows) {
    if (r.input == null || r.output == null || r.input + r.output !== r.total) continue
    split = true
    if (ctx.quote(r)) continue
    const model = r.model || r.modelLabel || ''
    const key = model.toLowerCase()
    const from = new Date(r.timestamp).toISOString().slice(0, 10)
    const previous = models.get(key)
    if (previous) {
      previous.total += r.total
      if (from < previous.from) previous.from = from
    } else models.set(key, { model, from, total: r.total })
  }
  if (!split)
    return {
      status: 'unsplit',
      multiple: tr('缺少 Token 明细'),
      note: tr('{0} Token', tokens(total)),
    }
  if (!models.size) return missingRate()
  const ordered = [...models.values()].sort((a, b) => b.total - a.total)
  const names = [...new Set(ordered.map(({ model }) => displayModel(model) || tr('未知型号')))]
  const separator = locale === 'ja' || locale === 'zh-Hans' ? '、' : ', '
  const label =
    names.slice(0, 2).join(separator) + (names.length > 2 ? tr('等 {0} 个型号', names.length) : '')
  const checking = refresh?.running || refresh?.due
  const first = ordered.find((item) => item.model)
  return {
    status: checking ? 'checking' : 'unpriced',
    multiple: checking ? tr('正在查价格') : tr('暂无公开价格'),
    note: tr('{0} Token · {1}', tokens(total), label),
    tooltip: ordered
      .slice(0, 2)
      .map(({ model }) => model)
      .filter(Boolean)
      .join(separator),
    price: !checking && first ? { model: first.model, from: first.from } : undefined,
  }
}

function missingRate(): Value {
  return {
    status: 'fx',
    multiple: tr('缺少汇率'),
    note: tr('部分金额缺少汇率，未计入合计。'),
  }
}

/** Match the entire billing cycle, even when the dashboard shows only a few days. */
export function billState(x: Expense, all: Row[], ctx: Context, refresh?: State['priceRefresh']) {
  const end = cycleEnd(x)
  const paid = paidValue(x, ctx)
  let total = 0,
    priced = 0,
    equiv: number | undefined
  const missing: Row[] = []
  for (const r of all) {
    if (!r.total || !covers(x, r, r.day, end)) continue
    total += r.total
    if (r.equiv == null) missing.push(r)
    else {
      priced += r.total
      equiv = (equiv ?? 0) + r.equiv
    }
  }
  const amounts = { total, coverage: total ? priced / total : undefined, paid, equiv }
  let value: Value
  if (equiv != null && paid != null) {
    const ratio = paid > 0 ? equiv / paid : undefined
    const number = ratio == null ? undefined : +ratio.toFixed(2)
    value = {
      status: missing.length ? 'partial' : 'priced',
      multiple: number == null ? tr('免费') : number + '×',
      ratio,
      note: missing.length ? tr('另有 {0} Token 暂无价格', tokens(total - priced)) : undefined,
      tooltip: missing.length && number != null ? tr('至少 {0}×', number) : tr('等效倍数'),
    }
  } else if (!total) {
    // Ignore only the cycle boundary for this check. Preserve manual links,
    // payment-only platforms and the account selected for this subscription.
    const history = all.some((r) => r.total > 0 && covers(x, r, x.day, end))
    value = history
      ? {
          status: 'empty',
          multiple: tr('本期还没有用量'),
          note: tr('从 {0} 开始统计', x.day.replaceAll('-', '/')),
        }
      : { status: 'payment', multiple: tr('只记录付款'), note: tr('本机没有这个工具的用量') }
  } else value = equiv == null ? missingValue(missing, total, ctx, refresh) : missingRate()
  return { ...amounts, ...value }
}
