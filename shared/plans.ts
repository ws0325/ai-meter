import { quotaPlatforms, type Expense, type QuotaProvider } from './types'

// Antigravity reports quotas without the plan they belong to. The only other
// honest source is a subscription that the user recorded and that still runs.
const recorded: Record<QuotaProvider, string[]> = {
  claude: ['Claude Code', 'Claude'],
  codex: ['Codex', 'ChatGPT'],
  gemini: [quotaPlatforms.gemini, 'Gemini', 'Gemini CLI', 'Antigravity'],
}
export function recordedPlan(expenses: Expense[], provider: QuotaProvider, today: string) {
  return expenses
    .filter(
      (x) =>
        x.kind === '订阅' &&
        x.plan &&
        recorded[provider].includes(x.platform) &&
        x.day <= today &&
        (!x.end || x.end > today),
    )
    .sort((a, b) => b.day.localeCompare(a.day))[0]?.plan
}

/** The official identifiers are lowercase. A name that is already written out stays as it is. */
export function planName(id?: string) {
  const text = id?.trim() ?? ''
  if (!text || text.toLowerCase() === 'unknown') return ''
  if (text === 'prolite') return 'Pro Lite'
  if (text === 'edu' || text === 'education') return 'Edu'
  return text === text.toLowerCase() ? text[0].toUpperCase() + text.slice(1) : text
}
