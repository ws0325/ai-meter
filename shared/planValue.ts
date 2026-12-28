import type { Expense, Usage } from './types'

export type PlanValue = { multiple: number; saved: number }
type Match = Pick<Usage, 'client' | 'account' | 'platform'>

// The start day is inclusive. A payment without a renewal covers the rest
// of its calendar month, exactly as in the billing detail.
export function cycleEnd(x: Expense) {
  if (x.end || x.renew) return (x.end || x.renew)!
  const first = new Date(x.day)
  first.setUTCDate(1)
  first.setUTCMonth(first.getUTCMonth() + 1)
  return first.toISOString().slice(0, 10)
}

export function covers(x: Expense, row: Match, day: string, end = cycleEnd(x)) {
  return (
    x.kind === '订阅' &&
    day >= x.day &&
    day < end &&
    (x.client ? row.client === x.client : row.platform === x.platform) &&
    (!x.account || row.account === x.account)
  )
}

// Reuse the same accumulator in the incremental status reader and the
// dashboard. A row matching both a broad and a specific alias counts once.
export function planAccumulator(
  expenses: Expense[],
  today: string,
  paidValue: (x: Expense) => number | undefined,
) {
  const current = new Map<string, Expense>()
  for (const x of expenses) {
    if (x.kind !== '订阅' || x.day > today || cycleEnd(x) <= today) continue
    const key = JSON.stringify([x.platform, x.client, x.account, x.plan])
    if ((current.get(key)?.day ?? '') <= x.day) current.set(key, x)
  }
  let from = today,
    paid = 0,
    estimate = 0,
    priced = false
  const plans: { x: Expense; end: string }[] = []
  for (const x of current.values()) {
    const amount = paidValue(x)
    if (amount == null || !Number.isFinite(amount)) return
    if (amount <= 0) continue
    if (x.day < from) from = x.day
    paid += amount
    plans.push({ x, end: cycleEnd(x) })
  }
  if (!paid) return
  return {
    from,
    add(row: Match, day: string, equivalent?: number) {
      if (day < from || day > today || equivalent == null || !Number.isFinite(equivalent)) return
      if (plans.some(({ x, end }) => covers(x, row, day, end))) {
        estimate += equivalent
        priced = true
      }
    },
    value(): PlanValue | undefined {
      if (!priced || !Number.isFinite(estimate / paid)) return
      return { multiple: estimate / paid, saved: Math.max(0, estimate - paid) }
    },
  }
}

// Never infer a tier's price from a similarly named plan. These US monthly
// list prices are optional defaults and always require user confirmation.
// https://support.claude.com/en/articles/8325606-what-is-the-pro-plan
// https://help.openai.com/en/articles/6950777-what-is-chatgpt-plus
export function suggestedPlan(platform: string, raw: string | undefined, today: string, expenses: Expense[]) {
  const plan = raw
    ?.trim()
    .replace(/^(?:ChatGPT|Codex|Claude(?: Code)?|Gemini)\s+/i, '')
    .replace(/^pro[ _-]?lite$/i, 'Pro Lite')
  if (!plan || !/^(?:pro|plus|max|ultra|team|business|enterprise|go|premium|paid)(?:\b|_)/i.test(plan)) return
  if (/\b(?:free|trial)\b/i.test(plan)) return
  const names =
    platform === 'Claude Code'
      ? ['Claude Code', 'Claude']
      : platform === 'Codex'
        ? ['Codex', 'ChatGPT']
        : [platform, 'Gemini', 'Gemini CLI', 'Antigravity']
  const day = today.slice(0, 8) + '01'
  if (
    expenses.some(
      (x) =>
        x.kind === '订阅' &&
        (names.includes(x.platform) || names.includes(x.client ?? '')) &&
        (x.day.startsWith(today.slice(0, 7)) || (x.day < day && cycleEnd(x) > today)),
    )
  )
    return
  const known =
    (platform === 'Claude Code' && /^pro$/i.test(plan)) || (platform === 'Codex' && /^plus$/i.test(plan))
  return {
    kind: '订阅' as const,
    platform,
    plan: plan[0].toUpperCase() + plan.slice(1),
    day,
    currency: 'USD' as const,
    amount: known ? 20 : undefined,
  }
}
