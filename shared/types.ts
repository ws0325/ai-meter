import type { OneResetState } from './resetFeed'
import type { Language } from './locale'
import type { AccentColor } from './accents'
export const currencies = ['USD', 'CNY', 'MYR'] as const
export type Currency = (typeof currencies)[number]
export const adapters = {
  codex: { name: 'Codex', path: '.codex/sessions', format: 'JSONL' },
  archive: { name: 'Codex', path: '.codex/archived_sessions', format: 'JSONL · 归档' },
  claude: { name: 'Claude Code', path: '.claude/projects', format: 'JSONL' },
  claudeDesktop: {
    name: 'Claude 桌面版',
    path: 'Library/Application Support/Claude/claude-code-sessions',
    format: 'Code · 本机会话索引',
  },
  orcaClaude: { name: 'Orca', path: 'Library/Application Support/orca', format: 'Claude · 历史补录' },
  antigravity: { name: 'Gemini · Antigravity', path: '.gemini/antigravity/conversations', format: 'SQLite' },
  gemini: { name: 'Gemini CLI', path: '.gemini/tmp', format: 'JSON / JSONL' },
  qwen: { name: 'Qwen Code', path: '.qwen/projects', format: 'JSONL' },
  kimi: { name: 'Kimi Code', path: '.kimi/sessions', format: 'wire.jsonl' },
  zcode: { name: 'ZCode', path: '.zcode/cli', format: 'SQLite + JSONL' },
  opencode: { name: 'OpenCode', path: '.local/share/opencode', format: 'SQLite' },
} as const
export type Adapter = keyof typeof adapters
export const directoryKeys = Object.keys(adapters) as Adapter[]
export type Source = {
  key: Adapter
  dir: string
  enabled: boolean
  installed?: boolean
  exists: boolean
  status: string
  checked?: number
  files?: number
  skipped?: number
  added?: number
  latest?: number
  matches?: number
  indexSize?: number
  desktopIds?: string[]
}
// A missing optional tool is reported on its own row, not as a read failure.
export const readIssue = (s: Pick<Source, 'enabled' | 'status'>) => s.enabled && /无法|失败/.test(s.status)
export type ClaudeAuth = {
  state: 'signedIn' | 'signedOut' | 'missing' | 'unknown'
  method?: 'claude.ai' | 'other'
  plan?: string
  checked: number
  differentDir?: boolean
}
export const islandProviders = ['claude', 'codex', 'gemini', 'qwen', 'kimi', 'zcode', 'opencode'] as const
export type IslandStyle = 'icon' | 'status' | 'pure'
export type IslandNoNotchPosition = 'center' | 'menuBar'
export type IslandDisplayTarget = 'auto' | 'main'
export type IslandPreferences = {
  islandSlotCount: 1 | 2
  islandMode: 'smart' | 'live' | 'pinned'
  islandPinnedProviders: (typeof islandProviders)[number][]
  islandStyle?: IslandStyle
  islandNoNotchPosition?: IslandNoNotchPosition
  islandDisplayTarget?: IslandDisplayTarget
}
// All intervals are milliseconds. These values describe local display policy,
// independent of the rolling minute used by traffic and usage statistics.
export const sessionTiming = {
  // Visible output keeps writing. Reasoning can stay remote, with no local write.
  writes: 3_500,
  thinking: 25_000,
  compact: 45_000,
  compactNotice: 4_000,
  // A logged tool call that has not returned. Ten minutes is the longest
  // command Claude Code allows, and it bounds a CLI that was killed mid-call.
  tool: 600_000,
  notice: 8_000,
  completed: 360_000,
  stopped: 180_000,
  exited: 12_000,
  minimum: 45_000,
} as const
export const sessionLabels = {
  thinking: '思考中',
  planning: '规划中',
  executing: '执行中',
  streaming: '生成中',
  compacting: '压缩中',
  awaiting: '待确认',
  completed: '已完成',
  waiting: '待命中',
  stopped: '已暂停',
} as const
export type SessionState = keyof typeof sessionLabels
export const sessionRunning = (state: SessionState) =>
  state === 'thinking' ||
  state === 'planning' ||
  state === 'executing' ||
  state === 'streaming' ||
  state === 'compacting'
export const sessionPriority = (state: SessionState) =>
  sessionRunning(state) || state === 'awaiting' ? 2 : 1
// The stored turn average survives completion, but is only shown during work.
export const sessionShowsRate = sessionRunning
export type LiveSession = {
  // Ephemeral display identity. Never a provider session id or a file path.
  sessionKey: string
  project?: string // Anonymous ledger key on the local Mac dashboard only.
  provider: string
  model: string
  state: SessionState
  tokensPerSecond: number | null
  sessionTokens: number
  elapsedSeconds: number
  updatedAt: number
  activeUntil: number
  leaseUntil: number
  // Compatibility for clients that only understand the current phase.
  until: number
}
export type Usage = {
  id: string
  timestamp: number
  recordedDay?: string
  platform: string
  provider?: string
  client: string
  model?: string
  /** Normalised, validated public model identifier from local tool metadata. */
  modelLabel?: string
  vendor?: string
  account?: string
  device: string
  project?: string
  session?: string
  request?: string
  source: string
  input?: number
  output?: number
  cached?: number
  read?: number
  write?: number
  writeLong?: number
  reasoning?: number
  total: number
  duration?: number
  actual?: number
  currency?: Currency
  estimate?: number
  confidence: '记录' | '导入' | '推算'
  requests?: number
}
export type Price = {
  id: string
  model: string
  from: string
  currency: Currency
  source: string
  input: number
  output: number
  read?: number
  write?: number
  writeLong?: number
  longAt?: number
  longFactor?: number
  outFactor?: number
  peak?: boolean
  reference?: boolean
}
export type FX = { id: string; day: string; CNY: number; MYR: number; source: string }
export const kinds = ['订阅', 'API 消费', '额度购买', '充值', '抵扣', '赠送'] as const
export type Expense = {
  id: string
  platform: string
  day: string
  currency: Currency
  amount: number
  kind: (typeof kinds)[number]
  plan?: string
  renew?: string
  account?: string
  client?: string
  end?: string
}
export type QuotaDisplay = 'used' | 'remaining'
// Account reports and alert thresholds always use the original percentage consumed.
export function quotaView(percent: number, display: QuotaDisplay = 'used') {
  const remaining = display === 'remaining'
  const left = Number((100 - percent).toFixed(2))
  const value = remaining ? left : percent
  const other = remaining ? percent : left
  const label = remaining ? '剩余' : '已用'
  return {
    label,
    value,
    other,
    text: label + ' ' + value + '%',
    alternate: (remaining ? '已用' : '剩余') + ' ' + other + '%',
  }
}
export type WindowInfo = {
  id: string
  platform: string
  name: string
  percent: number
  minutes: number
  reset: number
  at: number
  plan?: string
  origin: '日志' | '手动' | 'Orca' | '账号'
  account?: string
  capacity?: number
  previous?: { percent: number; at: number }
}
export type Cloud = {
  id: string
  platform: string
  account: string
  at: number
  from: string
  to: string
  balances: { currency: string; value: number }[]
  costs: { currency: string; value: number; day: string }[]
  usage: {
    day: string
    model?: string
    input?: number
    output?: number
    read?: number
    requests?: number
    project?: string
  }[]
}
export type Prefs = {
  theme: 'light' | 'dark' | 'auto'
  accentColor?: AccentColor
  currency: Currency
  zone: string
  interval: number
  threshold: number
}
export type Budget = { id: string; currency: Currency; amount: number }
export type Data = {
  budgets: Budget[]
  events: Usage[]
  expenses: Expense[]
  prices: Price[]
  fx: FX[]
  windows: WindowInfo[]
  names: Record<string, string>
  cloud: Cloud[]
}
export type GitHubIdentity = { repository: string; repoId: number; user: string; userId: number }
export type DeviceSync = {
  enabled: boolean
  service?: 'onedrive' | 'icloud' | 'gdrive' | 'github' | 'custom'
  github?: GitHubIdentity
  folder?: string
  syncName?: 'AI Meter Sync' | 'Argus AI Usage Sync'
  // Actual exchange directory, including the leaf only once.
  exchangeFolder?: string
  localFiles?: number
  peerFiles?: number
  savedAt?: number
  checked?: number
  error?: string
  peers: { device: string; os: string; updated: number }[]
}
export type State = Data & {
  priceRefresh?: { running: boolean; due: boolean }
  islandPreferences?: IslandPreferences
  liveSessions?: LiveSession[]
  language?: Language
  storagePath?: string
  systemLanguage?: string
  welcome?: boolean
  deviceSync?: DeviceSync
  rawRecords?: number
  deviceFolders?: { onedrive: string; icloud: string; gdrive?: string }
  os?: string
  firstScan?: { count: number } | null
  sources: Source[]
  prefs: Prefs
  version: number
  epoch: string
  busy: boolean
  scanFailed?: boolean
  device: string
  gateway?: { url: string; target: string; active: number }
  lastSync?: number
  claudeAuth?: ClaudeAuth
  /** Local CLI diagnostics for cloud handoff only, independent of the default plan. */
  claudeLocalAuth?: Omit<ClaudeAuth, 'plan'>
  accounts?: AccountLinks
  oneReset?: OneResetState
  previousClaude?: WindowInfo[]
  quotaMinutes?: number
  windowsLive?: boolean
  windowsPreviewUntil?: number
  quotaDisplay: QuotaDisplay
  accountProfiles?: AccountProfilePools
  checkingSlots?: string[]
  checking?: QuotaProvider[]
  full: boolean
}
export function vendorOf(model = '') {
  const m = model.split('/').at(-1)!.toLowerCase()
  return [
    /^(gpt-|o[134]-|chatgpt)/,
    /^claude/,
    /^gemini/,
    /^deepseek/,
    /^glm-/,
    /^qwen/,
    /^kimi/,
    /^grok/,
    /^mistral/,
    /^mimo/,
    /^minimax/,
    /^doubao/,
    /^hy[0-9]|^hunyuan/,
  ]
    .map((r, i) =>
      r.test(m)
        ? [
            'OpenAI',
            'Anthropic',
            'Google',
            'DeepSeek',
            '智谱',
            '阿里云',
            '月之暗面',
            'xAI',
            'Mistral',
            '小米',
            'MiniMax',
            '火山引擎',
            '腾讯',
          ][i]
        : undefined,
    )
    .find(Boolean)
}

export const quotaPlatforms = {
  claude: 'Claude Code',
  codex: 'Codex',
  gemini: 'Gemini · Antigravity',
} as const
export const quotaProviders = Object.keys(quotaPlatforms) as (keyof typeof quotaPlatforms)[]
export type QuotaProvider = keyof typeof quotaPlatforms
export const geminiPlans = ['', 'Free', 'AI Plus', 'AI Pro', 'AI Ultra'] as const
export type AccountReading = {
  /** An optional local label shown only on the Mac account card. */
  manualPlan?: string
  checked: number
  message: string
  windows: WindowInfo[]
  linked: boolean
  verified: boolean
}
export type AccountLinks = Partial<Record<QuotaProvider, AccountReading>>

export const MAX_ACCOUNTS_PER_PROVIDER = 3
// Labels may be shown on the Accounts page. Keep identifying details out of storage.
export const unsafeAccountLabel = (s: string) =>
  /[\\/@\p{Cc}]/u.test(s) || /^(?:sk-|Bearer |www\.)/i.test(s.trim())
export type AccountSlot = {
  id: string
  label: string
  isSystem?: boolean
  // A failed refresh must not make a previously linked Claude account disposable.
  everConnected?: boolean
  primary: boolean
  createdAt: number
  reading: AccountReading
}
export type ProviderPoolSummary = {
  totalCount: number
  verifiedCount: number
  availableCount: number
  exhaustedCount: number
  bestSlotId?: string
}
export type ProviderProfilePool = {
  primaryId: string
  slots: AccountSlot[]
  summary: ProviderPoolSummary
  multiAccountSupported: boolean
}
export type AccountProfilePools = Partial<Record<QuotaProvider, ProviderProfilePool>>
