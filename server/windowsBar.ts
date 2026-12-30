import { accents, resolveAccent } from '../shared/accents'
import {
  type Prefs,
  type QuotaDisplay,
  adapters,
  sessionRunning,
  sessionTiming,
  type LiveSession,
  type SessionState,
} from '../shared/types'

// This is the entire session projection allowed across the secondary WebView
// boundary. No session, model, account, project, device or source identifiers.
export type BarTool = { platform: string; until: number; state?: SessionState; rate?: number }

const tools = new Set<string>([
  adapters.codex.name,
  adapters.claude.name,
  adapters.gemini.name,
  adapters.kimi.name,
  adapters.qwen.name,
  adapters.opencode.name,
  adapters.zcode.name,
])
export const barPriority = (s: SessionState) => (s === 'awaiting' ? 3 : sessionRunning(s) ? 2 : 1)

export function barSessions(sessions: readonly LiveSession[], previous: string[], now: number): BarTool[] {
  const winners = new Map<string, LiveSession>()
  for (const raw of sessions) {
    const s = raw.provider === adapters.antigravity.name ? { ...raw, provider: adapters.gemini.name } : raw
    if (!tools.has(s.provider) || s.updatedAt > now || s.leaseUntil <= now) continue
    if (s.state === 'completed') {
      // Keep a visible tool briefly, but opening the app must never resurrect old tasks.
      if (!previous.includes(s.provider) || s.updatedAt + sessionTiming.notice <= now) continue
    } else if (s.state !== 'awaiting' && (!sessionRunning(s.state) || s.activeUntil <= now)) continue
    const other = winners.get(s.provider)
    if (
      !other ||
      barPriority(s.state) > barPriority(other.state) ||
      (barPriority(s.state) === barPriority(other.state) && s.updatedAt > other.updatedAt)
    ) {
      winners.set(s.provider, s)
    }
  }
  return Array.from(winners.values(), (s) => {
    let until = s.activeUntil
    if (s.state === 'awaiting') until = s.leaseUntil
    if (s.state === 'completed') until = s.updatedAt + sessionTiming.notice
    // Codex can settle back into thinking without another file write.
    const quiet = s.updatedAt + (s.state === 'streaming' ? sessionTiming.writes : sessionTiming.compactNotice)
    if ((s.state === 'streaming' || (s.state === 'compacting' && s.provider === 'Codex')) && quiet > now)
      until = Math.min(until, quiet)
    const rate = s.tokensPerSecond
    return {
      platform: s.provider,
      state: s.state,
      until: Math.min(s.leaseUntil, until),
      ...(sessionRunning(s.state) && rate != null && rate > 0 && Number.isFinite(rate) ? { rate } : {}),
    }
  })
}

// A one-shot preview exists only in the private status reply. It is never a
// LocalActivity, a quota reading or a ledger item, even for a single frame.
export function barPreview(until: number, prefs: Prefs, display: QuotaDisplay) {
  const start = until - 30_000
  return {
    demo: true,
    today: new Intl.DateTimeFormat('sv-SE', { timeZone: prefs.zone }).format(start),
    zone: prefs.zone,
    display,
    accent: accents[resolveAccent(prefs.accentColor)],
    currency: prefs.currency,
    tools: [
      {
        platform: adapters.claude.name,
        until,
        state: 'streaming',
        rate: 48,
        rows: 92,
        tokens: 3_820_000,
        series: {
          tokens: [1280000, 2300000, 1780000, 4610000, 2570000, 3220000, 3820000],
          rows: [38, 63, 51, 110, 65, 73, 92],
        },
        limits: [
          { minutes: 300, percent: 38, reset: start + 6_600_000 },
          { minutes: 10080, percent: 71, reset: start + 212_400_000 },
        ],
      },
    ],
  }
}
