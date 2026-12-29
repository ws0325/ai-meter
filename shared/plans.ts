import official from './officialNames.json'
import { quotaPlatforms, type Expense, type QuotaProvider } from './types'

// A subscription is bought under one name and used through others. This is the
// only table of those names. Matching, filters, suggestions and the form read it.
export const billPlatforms = official.platforms
const usageLabels = new Map(Object.entries(official.usage))
const quotaLabels = new Map(Object.entries(official.quota))
export const usageName = (platform: string) => usageLabels.get(platform) ?? platform
export const quotaName = (platform: string) => quotaLabels.get(platform) ?? platform

// People type "ChatGPT Plus" or "Google One". The maker decides the family.
const makers: [RegExp, string][] = [
  [/chat ?gpt|openai|codex/, 'Codex'],
  [/claude|anthropic/, 'Claude Code'],
  [/gemini|google|antigravity/, 'Gemini'],
  [/智谱|zhipu|z\.ai|zcode|glm/, 'ZCode'],
  [/百炼|通义|qwen|阿里云/, 'Qwen Code'],
  [/kimi|moonshot|月之暗面/, 'Kimi Code'],
  [/open ?code/, 'OpenCode'],
  [/\bcursor\b/, 'Cursor'],
  [/github copilot/, 'GitHub Copilot'],
]
export function familyOf(platform: string) {
  platform = platform.trim()
  const exact = billPlatforms.find((f) => f.bills.includes(platform))
  if (exact) return exact
  const text = platform.toLowerCase()
  const hits = makers.filter(([p]) => p.test(text))
  // Two makers in one name, or a separate API or cloud bill, is not a subscription family.
  if (hits.length !== 1 || /api|cloud|console|vertex|azure|bedrock/.test(text)) return
  return billPlatforms.find((f) => f.bills.includes(hits[0][1]))
}
type Payment = Pick<Expense, 'platform' | 'client'> & Partial<Pick<Expense, 'kind'>>
/** Usage platforms a payment covers. A client outside its own family is an explicit choice and wins. */
export function paidUsage(x: Payment): string[] {
  // Credits and metered expenses keep their explicit platform. Free-text
  // maker recognition only applies to subscription names.
  const usage =
    x.kind && x.kind !== '订阅'
      ? billPlatforms.find((p) => p.bills.includes(x.platform))?.usage
      : familyOf(x.platform)?.usage
  if (x.client && !usage?.includes(x.client)) return [x.client]
  return usage?.length ? usage : [x.platform]
}
export const paidFor = (x: Payment, platform: string) => paidUsage(x).includes(platform)

// The start day is inclusive. A payment without a renewal covers the rest
// of its calendar month, exactly as in the billing detail.
export function cycleEnd(x: Expense) {
  if (x.end || x.renew) return (x.end || x.renew)!
  const first = new Date(x.day)
  first.setUTCDate(1)
  first.setUTCMonth(first.getUTCMonth() + 1)
  return first.toISOString().slice(0, 10)
}

// Used where a ledger fallback is supported. Gemini on Mac only shows
// confirmed status-line readings in Overview and the island.
export function recordedPlan(expenses: Expense[], provider: QuotaProvider, today: string) {
  return expenses
    .filter(
      (x) =>
        x.kind === '订阅' &&
        x.plan &&
        paidFor(x, quotaPlatforms[provider]) &&
        x.day <= today &&
        cycleEnd(x) > today,
    )
    .sort((a, b) => b.day.localeCompare(a.day))[0]?.plan
}

/** The official identifiers are lowercase. A name that is already written out stays as it is. */
export function planName(id?: string, platform?: string) {
  const text = id?.trim() ?? ''
  if (!text || text.toLowerCase() === 'unknown') return ''
  if ((!platform && /^pro[ _-]?lite$/i.test(text)) || familyOf(platform ?? '')?.name === 'ChatGPT') {
    const tier = text.toLowerCase().replace(/[ _-]/g, '')
    if (Object.hasOwn(official.openAI, tier)) return official.openAI[tier as keyof typeof official.openAI]
  }
  if (familyOf(platform ?? '')?.name === 'ChatGPT' && (text === 'edu' || text === 'education')) return 'Edu'
  const known = familyOf(platform ?? '')?.plans.find((plan) => plan.toLowerCase() === text.toLowerCase())
  return known ?? text
}

export function billName(x: Pick<Expense, 'platform' | 'plan'> & Partial<Pick<Expense, 'kind'>>) {
  if (x.kind && x.kind !== '订阅') return x.platform
  const family = familyOf(x.platform)
  const name = family?.name ?? x.platform
  const plan = planName(x.plan, x.platform) || x.plan?.trim()
  if (!plan) {
    if (!family) return x.platform
    const raw = x.platform.trim().toLowerCase()
    if (family.bills.some((b) => b.toLowerCase() === raw)) return name
    const tier = family.plans.find((t) => (name + ' ' + t).toLowerCase() === raw)
    return tier ? name + ' ' + tier : x.platform
  }
  const words = name.split(' ')
  const rest = plan.split(' ')
  for (let i = Math.min(words.length, rest.length); i > 0; i--) {
    if (words.slice(-i).join(' ').toLowerCase() === rest.slice(0, i).join(' ').toLowerCase()) {
      return [...words, ...rest.slice(i)].join(' ')
    }
  }
  return name + ' ' + plan
}
