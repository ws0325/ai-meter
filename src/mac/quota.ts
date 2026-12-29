import {
  sessionRunning,
  quotaPlatforms,
  quotaProviders,
  type AccountReading,
  type LiveSession,
  type QuotaProvider,
  type WindowInfo,
} from '../../shared/types'
import { planName, quotaName, recordedPlan } from '../../shared/plans'
import { sessionAt } from '../../shared/sessions'
import type { View } from '../core'
import { tr } from '../i18n'
import { windowLabel } from '../ui'
import { reminderKey } from './reminders'

/** One quota window of a verified account. */
export type Quota = {
  // Names the window whichever cycle it is in. The reminders use the same key.
  key: string
  tool: QuotaProvider
  name: string
  label: string
  minutes: number
  percent: number
  reset: number
}
export type Tool = {
  id: QuotaProvider
  name: string
  platform: string
  plan: string
  linked: boolean
  checking: boolean
  checked: number
  state?: LiveSession['state']
  windows: Quota[]
}

// The same verified, unexpired readings that the menu bar and island show.
export function currentWindows(v: View, id: QuotaProvider, now = v.now): WindowInfo[] {
  return readingWindows(v.state.accounts?.[id], id, now)
}

export function readingWindows(a: AccountReading | undefined, id: QuotaProvider, now: number) {
  if (!a?.linked || !a.verified) return []
  return a.windows.filter(
    (w) =>
      w.platform === quotaPlatforms[id] &&
      w.origin === '账号' &&
      w.reset > now &&
      (id !== 'gemini' || (w.name === w.platform && (w.minutes === 300 || w.minutes === 10080))),
  )
}

export function gauges(windows: WindowInfo[], id: QuotaProvider): Quota[] {
  const name = quotaName(quotaPlatforms[id])
  return windows
    .map((w) => ({
      key: reminderKey(w),
      tool: id,
      name,
      label: w.minutes
        ? (w.name === w.platform ? '' : quotaName(w.name) + ' · ') + windowLabel(w.minutes)
        : quotaName(w.name),
      minutes: w.minutes,
      percent: w.percent,
      reset: w.reset,
    }))
    .sort((a, b) => a.minutes - b.minutes)
}

const owner = (provider: string): QuotaProvider | undefined =>
  /claude/i.test(provider)
    ? 'claude'
    : /codex/i.test(provider)
      ? 'codex'
      : /gemini|antigravity/i.test(provider)
        ? 'gemini'
        : undefined

export const liveSessions = (v: View, now: number): LiveSession[] =>
  (v.state.liveSessions ?? []).filter((s) => (s.leaseUntil ?? s.until) > now).map((s) => sessionAt(s, now))

export function tools(v: View, now = v.now): Tool[] {
  const sessions = liveSessions(v, now)
  return quotaProviders.map((id) => {
    const a = v.state.accounts?.[id]
    const windows = currentWindows(v, id, now)
    const name = quotaName(quotaPlatforms[id])
    const reported = windows.find((w) => w.plan)?.plan
    const auth = id === 'claude' && v.state.claudeAuth?.state === 'signedIn' ? v.state.claudeAuth.plan : ''
    const states = sessions.filter((s) => owner(s.provider) === id).map((s) => s.state)
    return {
      id,
      name,
      platform: quotaPlatforms[id],
      plan: planName(
        reported || (id === 'gemini' ? undefined : auth || recordedPlan(v.state.expenses, id, v.today)),
        quotaPlatforms[id],
      ),
      linked: !!a?.linked,
      checking: !!v.state.checking?.includes(id),
      checked: a?.checked ?? 0,
      state: states.includes('awaiting') ? 'awaiting' : states.find(sessionRunning),
      windows: gauges(windows, id),
    }
  })
}

/** Every open window, the next reset first. */
export const upcoming = (list: Tool[], now: number) =>
  list
    .flatMap((t) => t.windows)
    .filter((w) => w.reset > now)
    .sort((a, b) => a.reset - b.reset || a.minutes - b.minutes)

/** How far the window has come, from its last reset to the next one. */
export const elapsed = (w: Quota, now: number) =>
  w.minutes ? Math.min(1, Math.max(0, 1 - (w.reset - now) / (w.minutes * 60000))) : 0

export const tone = (used: number) => (used >= 85 ? 'bad' : used >= 65 ? 'warn' : 'good')

/** Two units at most: "2小时16分", "3天4小时". */
export function remaining(ms: number, compact = false) {
  const m = Math.max(0, Math.ceil(ms / 60000))
  const minutes = (n: number) => (compact ? n + 'm' : tr('{0}分', n))
  const hours = (n: number) => (compact ? n + 'h' : tr('{0}小时', n))
  if (m < 60) return minutes(m)
  if (m < 1440) return hours(Math.floor(m / 60)) + (m % 60 ? minutes(m % 60) : '')
  const h = Math.floor(m / 60) % 24
  const d = Math.floor(m / 1440)
  return (compact ? d + 'd' : tr('{0}天', d)) + (h ? hours(h) : '')
}

/** "今天", "明天" or a weekday, in the time zone the user chose. */
export function dayName(day: string, today: string, locale: string) {
  const distance = (Date.parse(day) - Date.parse(today)) / 864e5
  if (distance === 0) return tr('今天')
  if (distance === 1) return tr('明天')
  return new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' }).format(Date.parse(day))
}
