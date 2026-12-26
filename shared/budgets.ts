import type { Budget, FX, Price, Usage } from './types'
import { pricing } from './pricing'

export function monthlyBudgets(
  budgets: Budget[],
  rows: (Usage & { day: string })[],
  today: string,
  prices: Price[],
  fx: FX[],
  threshold: number,
) {
  const sums = new Map(budgets.map((b) => [b.id, { ...b, spent: 0, missing: 0 }]))
  const rates = new Map<string, ReturnType<typeof pricing>>()
  const start = today.slice(0, 8) + '01'
  if (sums.size)
    for (const r of rows) {
      if (!r.project || r.day < start || r.day > today) continue
      const b = sums.get(r.project)
      if (!b) continue
      if (!rates.has(b.currency)) rates.set(b.currency, pricing(prices, fx, b.currency))
      const cost = rates.get(b.currency)!.quote(r)?.value
      if (cost == null) b.missing++
      else b.spent += cost
    }
  return [...sums.values()].map((b) => ({
    ...b,
    ratio: b.spent / b.amount,
    alert: b.spent >= (b.amount * threshold) / 100,
  }))
}
