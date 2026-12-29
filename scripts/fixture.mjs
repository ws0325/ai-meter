// Synthetic accounts, usage and bills for previews and layout tests. Nothing
// here comes from a real profile.
import { tsImport } from 'tsx/esm/api'

const { builtPrices } = await tsImport('../shared/pricing.ts', import.meta.url)
export const now = Date.parse('2026-12-27T16:48:00+08:00')
const checked = now - 123000
const device = 'ab103fe7-301'
const home = 'C:\\Users\\Demo'
const account = (platform, plan, short, long, reset, weekly) => ({
  linked: true,
  verified: true,
  checked,
  windows: [
    [300, short, reset],
    [10080, long, weekly],
  ].map(([minutes, percent, remaining]) => ({
    platform,
    plan,
    minutes,
    percent,
    id: platform + minutes,
    name: platform,
    at: checked,
    origin: '账号',
    reset: now + remaining * 60000,
  })),
})
const accounts = {
  claude: account('Claude Code', 'pro', 38, 78, 136, 3252),
  codex: account('Codex', 'plus', 87, 24, 81, 6122),
}
const events = []
const volumes = [
  29, 35, 44, 26, 37, 53, 38, 33, 48, 39, 56, 50, 31, 45, 54, 41, 68, 59, 82, 47, 33, 52, 78, 66, 99, 79, 112,
  88,
]
for (const [i, count] of volumes.entries()) {
  for (let n = 0; n < count; n++) {
    const claude = (n * 13 + i * 5) % 17 < 7 + (i % 5)
    const platform = claude ? 'Claude Code' : 'Codex'
    const model = claude
      ? n % 4
        ? 'claude-sonnet-5-6'
        : 'claude-opus-5-6'
      : n % 3
        ? 'gpt-6.2-sol'
        : 'gpt-6.3-astra'
    const input = 18321 + ((n * 8117 + i * 17393) % 92719)
    const output = 725 + ((i * 1847 + n * 691) % 3201)
    const timestamp = now - (27 - i) * 86400000 - (count - n) * 251000
    events.push({
      id: 'record-' + i + '-' + n,
      device,
      platform,
      client: platform,
      requests: 1,
      source: claude ? 'claude' : 'codex',
      model,
      input,
      output,
      total: input + output,
      read: Math.round(input * (0.6 + (n % 8) * 0.038)),
      confidence: '记录',
      project: 'p' + (n % 3),
      session: 's' + (n % 6),
      timestamp,
    })
  }
}
export const state = {
  full: true,
  version: events.length,
  epoch: 'preview',
  os: 'Windows',
  device,
  language: 'zh-Hans',
  systemLanguage: 'zh-Hans',
  prefs: { theme: 'auto', zone: 'Asia/Shanghai', currency: 'CNY', interval: 15, threshold: 85 },
  lastSync: now - 27000,
  checking: [],
  busy: false,
  scanFailed: false,
  windowsLive: true,
  quotaDisplay: 'used',
  quotaMinutes: 5,
  accounts,
  windows: Object.values(accounts).flatMap((a) => a.windows),
  previousClaude: [],
  claudeAuth: { state: 'signedIn', method: 'claude.ai', plan: 'pro', checked },
  sources: ['claude', 'codex', 'archive', 'claudeDesktop'].map((key, i) => ({
    key,
    dir:
      home +
      [
        '\\.claude\\projects',
        '\\.codex\\sessions',
        '\\.codex\\archived_sessions',
        '\\AppData\\Roaming\\Claude\\claude-code-sessions',
      ][i],
    installed: true,
    enabled: true,
    exists: true,
    status: '已检查',
    checked,
    latest: now - 251000,
    files: [127, 141, 21, 39][i],
    ...(i === 3 ? { matches: 39, indexSize: 39, desktopIds: ['s0', 's1', 's2'] } : {}),
  })),
  welcome: false,
  storagePath: home + '\\AppData\\Local\\Argus AI Usage',
  deviceSync: { enabled: false, peers: [] },
  deviceFolders: { onedrive: home + '\\OneDrive', icloud: home + '\\iCloudDrive' },
  events,
  prices: builtPrices,
  fx: [{ id: 'sample', day: '2026-11-01', CNY: 7.12, MYR: 4.31, source: 'Demo' }],
  expenses: [
    {
      id: 'pro',
      kind: '订阅',
      platform: 'Claude Code',
      plan: 'Pro',
      day: '2026-12-08',
      renew: '2027-01-08',
      amount: 20,
      currency: 'USD',
    },
    {
      id: 'plus',
      kind: '订阅',
      platform: 'ChatGPT',
      plan: 'Plus',
      day: '2026-12-22',
      amount: 20,
      currency: 'USD',
    },
  ],
  cloud: [],
  budgets: [],
  names: { p0: 'Compass', p1: 'Atlas', p2: 'Studio' },
}

// The same data as a Mac sees it, with a third account, live sessions and
// public notices in each of their states.
const root = '/Users/Demo'
const folders = [
  '.claude/projects',
  '.codex/sessions',
  '.codex/archived_sessions',
  'Library/Application Support/Claude/claude-code-sessions',
]
const hour = 3600000
const session = (sessionKey, provider, model, kind, more) => ({
  sessionKey,
  provider,
  model,
  state: kind,
  updatedAt: now,
  ...more,
})
// Include tiny, decimal and grouped values, and leave a stale rate on every
// inactive sample. Waiting has already exceeded the eight-second notice.
export const sessionStates = [
  'awaiting',
  'planning',
  'executing',
  'compacting',
  'thinking',
  'streaming',
  'completed',
  'waiting',
  'stopped',
].map((state, i) => {
  const active = !['awaiting', 'completed', 'waiting', 'stopped'].includes(state)
  const updatedAt =
    now - (state === 'streaming' || state === 'compacting' || state === 'completed' ? 500 : 10000)
  return session(
    'phase-' + i,
    i % 2 ? 'Codex' : 'Claude Code',
    i % 2 ? 'gpt-5.4' : 'claude-opus-4-6',
    state,
    {
      updatedAt,
      activeUntil: active ? now + 15000 : updatedAt,
      leaseUntil: now + 350000,
      until: now + 350000,
      elapsedSeconds: 5,
      sessionTokens: 1280,
      tokensPerSecond: { planning: 0.03, executing: 3, compacting: 1234, streaming: 47.9 }[state] ?? 57,
    },
  )
})
export const macState = (language = 'zh-Hans') => {
  const gemini = account('Gemini · Antigravity', undefined, 12, 41, 214, 7830)
  const all = { ...accounts, gemini }
  return {
    ...state,
    // A color chosen in one preview must not become the next locale's default.
    prefs: { ...state.prefs },
    language,
    systemLanguage: language,
    os: 'Mac',
    windowsLive: false,
    cloud: [
      {
        id: 'sample-deepseek',
        platform: 'DeepSeek',
        account: 'Studio',
        at: now - 600000,
        from: '2026-12-14',
        to: '2026-12-27',
        balances: [{ value: 78.5, currency: 'CNY' }],
        costs: [],
        usage: [],
      },
    ],
    events: state.events.map((row, i) =>
      i < state.events.length - 24
        ? row
        : {
            ...row,
            timestamp: now - (state.events.length - i) * 2350,
            duration: 4000 + (i % 7) * 1200,
          },
    ),
    accounts: all,
    windows: Object.values(all).flatMap((a) => a.windows),
    liveSessions: [
      session('fixture-claude', 'Claude Code', 'claude-opus-5-6', 'streaming', {
        project: 'p0',
        tokensPerSecond: 48,
        sessionTokens: 21140,
        elapsedSeconds: 36,
        activeUntil: now + hour,
        leaseUntil: now + 2 * hour,
        until: now + hour,
      }),
      session('fixture-codex', 'Codex', 'gpt-6.2-sol', 'thinking', {
        project: 'p1',
        tokensPerSecond: null,
        sessionTokens: 1280,
        elapsedSeconds: 4,
        activeUntil: now + hour,
        leaseUntil: now + 2 * hour,
        until: now + hour,
      }),
    ],
    oneReset: {
      unread: true,
      feeds: {
        codex: {
          enabled: true,
          source: 'https://codex-reset.com/',
          unread: true,
          failed: false,
          checkedAt: now - 420000,
          latest: {
            id: '1872345678901234567',
            announcedAt: now - 3 * hour,
            confirmed: false,
            url: 'https://x.com/thsottiaux/status/1872345678901234567',
          },
          previous: {
            id: '1870345678901234567',
            announcedAt: now - 151 * hour,
            effectiveAt: now - 150 * hour,
            confirmed: true,
            url: 'https://x.com/thsottiaux/status/1870345678901234567',
          },
          next: {
            id: '1872345678901234567',
            announcedAt: now - 3 * hour,
            effectiveAt: now + 912 * 60_000,
            byTime: true,
            confirmed: true,
            url: 'https://x.com/thsottiaux/status/1872345678901234567',
          },
        },
        claude: {
          enabled: true,
          source: 'https://clauderesets.com/',
          unread: false,
          failed: false,
          checkedAt: now - 420000,
          latest: {
            id: 'claude-weekly',
            announcedAt: now - 78 * hour,
            effectiveAt: now - 77 * hour,
            confirmed: true,
            url: 'https://x.com/ClaudeDevs/status/1871345678901234567',
          },
          previous: {
            id: 'claude-weekly',
            announcedAt: now - 78 * hour,
            effectiveAt: now - 77 * hour,
            confirmed: true,
            url: 'https://x.com/ClaudeDevs/status/1871345678901234567',
          },
        },
        gemini: { enabled: false, source: 'https://agyresets.com/', unread: false, failed: false },
      },
    },
    sources: state.sources.map((s, i) => ({ ...s, dir: root + '/' + folders[i] })),
    storagePath: root + '/Library/Application Support/Argus AI Usage',
    deviceFolders: {
      onedrive: root + '/Library/CloudStorage/OneDrive-Personal',
      icloud: root + '/Library/Mobile Documents/com~apple~CloudDocs',
    },
    expenses: [
      ...state.expenses,
      {
        id: 'google',
        kind: '订阅',
        platform: 'Gemini',
        plan: 'AI Pro',
        day: '2026-12-09',
        renew: '2027-01-09',
        amount: 19.99,
        currency: 'USD',
      },
    ],
    budgets: [
      { id: 'p0', currency: 'CNY', amount: 600 },
      { id: 'p1', currency: 'CNY', amount: 260 },
    ],
  }
}

// One full Codex and Gemini card, plus a single Claude account, using only
// the same synthetic windows as the regular Mac fixture.
export function macProfiles(locale) {
  const { accounts } = macState(locale)
  const names = {
    'zh-Hans': ['主号', '工作', '备用', '个人', '工作室', '家庭共享'],
    en: ['Main', 'Work', 'Backup', 'Personal', 'Studio', 'Family shared'],
    ja: ['メイン', '仕事', '予備', '個人', 'スタジオ', '家族で共有'],
    ko: ['메인', '업무', '예비', '개인', '스튜디오', '가족 공유'],
  }[locale]
  const pool = (provider, rows) => ({
    slots: rows.map(([id, label, short, week, minutes, weekly], i) => {
      const primary = !i
      const reading = structuredClone(accounts[provider])
      reading.message = ''
      reading.checked = now - 240000
      reading.windows.forEach((w, index) => {
        w.id += id
        if (!primary) w.account = id
        w.percent = index ? week : short
        w.reset = now + (index ? weekly : minutes) * 60000
        if (provider === 'gemini') w.plan = 'AI Pro'
      })
      return { id, label, primary, isSystem: primary, createdAt: now - 1000000 + i, reading }
    }),
    primaryId: 'default',
    multiAccountSupported: true,
    summary: {
      totalCount: rows.length,
      verifiedCount: rows.length,
      availableCount: rows.length > 1 ? 2 : 1,
      exhaustedCount: provider === 'codex' ? 1 : 0,
      bestSlotId: rows.at(-1)[0],
    },
  })
  return {
    claude: pool('claude', [['default', names[0], 38, 78, 136, 3252]]),
    codex: pool('codex', [
      ['default', names[0], 42, 24, 81, 6122],
      ['a1b2c3d4e5f6', names[1], 91, 67, 46, 4480],
      ['b1b2c3d4e5f6', names[2], 6, 12, 290, 8890],
    ]),
    gemini: pool('gemini', [
      ['default', names[3], 12, 41, 214, 7830],
      ['c1b2c3d4e5f6', names[4], 68, 88, 122, 2210],
      ['d1b2c3d4e5f6', names[5], 3, 9, 268, 9010],
    ]),
  }
}
