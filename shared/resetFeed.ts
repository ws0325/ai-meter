// Public announcements, never measurements of an account. Keep these names
// and links next to their respective data, including on native surfaces.
export const resetSources = {
  codex: { title: 'Codex', credit: 'Data: codex-reset.com', url: 'https://codex-reset.com/' },
  claude: { title: 'Claude', credit: 'Claude Resets', url: 'https://clauderesets.com/' },
  gemini: { title: 'Gemini', credit: 'AGY Resets', url: 'https://agyresets.com/' },
} as const
export const resetProviders = ['codex', 'claude', 'gemini'] as const
export type ResetProvider = (typeof resetProviders)[number]
export const resetSource = resetSources.codex.url
export type ResetEvent = {
  id: string
  announcedAt?: number
  announcedOn?: string
  effectiveAt?: number
  /** Original public target and publisher observation, never a local poll time. */
  scheduledAt?: number
  observedAt?: number
  byTime?: boolean
  confirmed: boolean
  banked?: boolean
  expiresAt?: number
  url: string
}
export type ResetFeedState = {
  enabled: boolean
  source: (typeof resetSources)[ResetProvider]['url']
  latest?: ResetEvent
  previous?: ResetEvent
  next?: ResetEvent
  schedule?: ResetEvent
  checkedAt?: number
  nextCheckAt?: number
  unread: boolean
  noticeKeys?: string[]
  failed: boolean
}
export type ResetRecovery = {
  id: string
  provider: ResetProvider
  minutes: number
  before: number
  after: number
  manual?: boolean
}
export type OneResetState = {
  recoveries?: ResetRecovery[]
  unread: boolean
  feeds: Record<ResetProvider, ResetFeedState>
}

export function isResetPost(id: string, url: string, provider: ResetProvider = 'codex') {
  if (provider === 'claude')
    return (
      /^[a-z0-9][a-z0-9-]{0,127}$/.test(id) &&
      (/^https:\/\/x\.com\/(ClaudeDevs|lydiahallie|AnthropicAI|claudeai|bcherny)\/status\/[1-9]\d{0,19}$/.test(
        url,
      ) ||
        /^https:\/\/support\.claude\.com\/en\/articles\/[1-9]\d{0,19}$/.test(url))
    )
  const account = provider === 'codex' ? 'thsottiaux' : '_mohansolo'
  return /^[1-9]\d{0,19}$/.test(id) && url === 'https://x.com/' + account + '/status/' + id
}
