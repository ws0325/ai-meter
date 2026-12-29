import type { Expense, Usage } from './types'
import { cycleEnd, paidUsage, planName, familyOf } from './plans'

export type PlanValue = { multiple: number; saved: number; excluded?: number; partial?: boolean }
type Match = Pick<Usage, 'client' | 'account' | 'platform'> & { total?: number }

export { cycleEnd } from './plans'

export function covers(x: Expense, row: Match, day: string, end = cycleEnd(x)) {
  return (
    x.kind === '订阅' &&
    (x.client || familyOf(x.platform)?.usage.length !== 0) &&
    day >= x.day &&
    day < end &&
    paidUsage(x).includes(x.client ? row.client : row.platform) &&
    (!x.account || row.account === x.account)
  )
}

const subscriptionKey = (x: Expense) => JSON.stringify([paidUsage(x), x.account || '', x.plan || ''])

/** The latest payment of each subscription that is in use at some point between two days, inclusive. */
export function activePlans(expenses: Expense[], from: string, to: string) {
  const byPlan = new Map<string, Map<string, Expense>>()
  for (const x of expenses) {
    if (x.kind !== '订阅' || x.day > to || cycleEnd(x) <= from) continue
    const key = subscriptionKey(x)
    if (!byPlan.has(key)) byPlan.set(key, new Map())
    byPlan.get(key)!.set(x.id, x)
  }
  const active: Expense[] = []
  for (const group of byPlan.values()) {
    // Match one renewal to one earlier bill. Concurrent subscriptions may
    // have exactly the same plan, price and renewal date.
    const current: Expense[] = []
    for (const x of [...group.values()].sort((a, b) => a.day.localeCompare(b.day))) {
      const cutoff = Date.parse(x.day) + 7 * 86_400_000
      const i = current.findIndex((p) => p.day < x.day && Date.parse(cycleEnd(p)) <= cutoff)
      if (i >= 0) current.splice(i, 1)
      current.push(x)
      current.sort((a, b) => cycleEnd(a).localeCompare(cycleEnd(b)))
    }
    active.push(...current)
  }
  return active.sort((a, b) => b.day.localeCompare(a.day))
}

// Reuse the same accumulator in the incremental status reader and the
// dashboard. A row matching both a broad and a specific alias counts once.
export function planAccumulator(
  expenses: Expense[],
  today: string,
  paidValue: (x: Expense) => number | undefined,
) {
  const active = activePlans(expenses, today, today)
  const plans = active.flatMap((x) => {
    const amount = paidValue(x)
    if (amount == null || !Number.isFinite(amount) || amount <= 0) return []
    return [{ x, end: cycleEnd(x), amount, priced: false, partial: false }]
  })
  if (!plans.length) return
  const from = plans.reduce((day, { x }) => (x.day < day ? x.day : day), today)
  let estimate = 0
  return {
    from,
    add(row: Match, day: string, equivalent?: number) {
      if (row.total === 0 || day < from || day > today) return
      let counted = false
      for (const plan of plans) {
        if (!covers(plan.x, row, day, plan.end)) continue
        if (equivalent == null || !Number.isFinite(equivalent)) {
          if (row.total) plan.partial = true
          continue
        }
        plan.priced = true
        if (!counted) estimate += equivalent
        counted = true
      }
    },
    value(): PlanValue | undefined {
      const valued = plans.filter((p) => p.priced)
      const paid = valued.reduce((sum, p) => sum + p.amount, 0)
      if (!paid || !Number.isFinite(estimate / paid)) return
      const excluded = active.length - valued.length
      return {
        multiple: estimate / paid,
        saved: Math.max(0, estimate - paid),
        ...(excluded ? { excluded } : {}),
        ...(valued.some((p) => p.partial) ? { partial: true } : {}),
      }
    },
  }
}

// Official clients report only a tier. The user must enter the actual charge.
export function suggestedPlan(platform: string, raw: string | undefined, today: string, expenses: Expense[]) {
  const plan = planName(
    raw
      ?.trim()
      .replace(/^(?:ChatGPT|Codex|Claude(?: Code)?|Gemini|Google)\s+/i, '')
      .replace(/^AI (pro|plus|ultra)$/i, (_, tier: string) => 'AI ' + planName(tier, platform)),
    platform,
  )
  if (!plan || /\b(?:free|trial)\b/i.test(plan)) return
  const day = today.slice(0, 8) + '01'
  if (
    expenses.some(
      (x) =>
        x.kind === '订阅' &&
        paidUsage(x).some((name) => paidUsage({ platform }).includes(name)) &&
        x.day <= today &&
        cycleEnd(x) > today,
    )
  )
    return
  return {
    kind: '订阅' as const,
    platform,
    client: paidUsage({ platform })[0],
    plan,
    day,
    amount: undefined,
  }
}
