import { activePlans } from './planValue'
import { paidFor } from './plans'
import type { Expense } from './types'
import type { pricing } from './pricing'

type Context = Pick<ReturnType<typeof pricing>, 'convert'>
type Period = { state: { expenses: Expense[] }; ctx: Context; from: string; to: string; platform?: string }
export const costKind = (x: Expense) => !['充值', '赠送'].includes(x.kind)
export const paidValue = (x: Expense, ctx: Context) => {
  const v = ctx.convert(x.amount, x.currency, x.day)
  return v === undefined ? undefined : v * (x.kind === '抵扣' ? -1 : 1)
}
// Period cash follows the payment date. Spending also carries the latest
// payment for each active subscription with no payment inside the period.
export function spending(v: Period, data: { paid?: number }, platform = v.platform ?? '全部平台') {
  const bills = v.state.expenses
    .filter((x) => platform === '全部平台' || paidFor(x, platform))
    .sort((a, b) => b.day.localeCompare(a.day))
  const inside = bills.filter((x) => x.day >= v.from && x.day <= v.to)
  const outside = bills.filter((x) => x.day < v.from || x.day > v.to)
  const plans = activePlans(bills, v.from, v.to)
  const earlier = plans.filter((x) => x.day < v.from)
  const amount = (x: Expense) => paidValue(x, v.ctx)
  const costs = inside.filter(costKind)
  const add = (payments: Expense[]) => {
    let total = data.paid
    for (const bill of payments) {
      const value = amount(bill)
      if (value != null) total = (total ?? 0) + value
    }
    return total
  }
  return {
    inside,
    outside,
    plans,
    cash: add(costs),
    total: add([...costs, ...earlier]),
    missing: [...inside, ...earlier].some((x) => amount(x) == null),
  }
}
