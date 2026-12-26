import { syncState } from './deviceSync'
import { visibleWindows } from './accounts'
import type { AccountLinks } from '../shared/types'
import type { Store } from './store'
import { defaults } from './store'
import { builtPrices, builtFX, pricing } from '../shared/pricing'
import type { Usage, WindowInfo } from '../shared/types'
type Value = { platform: string; tokens: number; amount?: number; rows: number; priced: number }
type ModelSlice = Value & { model?: string }
type Rollup = {
  name: string
  from: string
  summary: Value
  groups: Map<string, Value>
  models: Map<string, ModelSlice>
}
const bySpend = (a: Value, b: Value) => (b.amount ?? -1) - (a.amount ?? -1) || b.tokens - a.tokens
function add(v: Value, u: Usage, amount: number | undefined) {
  v.rows++
  v.tokens += u.total
  if (amount != null) {
    v.priced++
    v.amount = (v.amount ?? 0) + amount
  }
}
const blank = (platform: string): Value => ({ platform, tokens: 0, rows: 0, priced: 0 })
// Only aggregate new rows while in the menu bar. Invalidate when the pricing inputs or calendar change.
export function statusProvider(store: Store) {
  let formatter: Intl.DateTimeFormat | undefined
  let zone = ''
  let previousPrices: string | undefined, previousFx: string | undefined
  let fingerprint = '',
    rev = 0,
    periods: Rollup[] = []
  return (now = Date.now()) => {
    store.db.exec('BEGIN')
    try {
      const prefs = store.get('prefs', defaults)
      if (!formatter || zone !== prefs.zone) {
        formatter = new Intl.DateTimeFormat('sv-SE', {
          timeZone: prefs.zone,
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
        })
        zone = prefs.zone
      }
      const fmt = formatter
      const today = fmt.format(now)
      const dow = (new Date(today).getUTCDay() + 6) % 7
      const week = new Date(Date.parse(today) - dow * 864e5).toISOString().slice(0, 10)
      const month = today.slice(0, 8) + '01'
      const version = store.version()
      // Compare the stored strings directly. An idle poll needs neither a full
      // dashboard payload nor a decode/encode cycle for all historical rates.
      const windows = store.get<WindowInfo[]>('windows', [])
      const priceData = store.rawValue('prices')
      const fxData = store.rawValue('fx')
      const stamp = JSON.stringify([store.viewEpoch(), prefs.zone, prefs.currency, today])
      const reset =
        fingerprint !== stamp || version < rev || priceData !== previousPrices || fxData !== previousFx
      if (reset) {
        rev = 0
        periods = [today, week, month].map((from, i) => ({
          name: ['今日', '本周', '本月'][i],
          from,
          summary: blank('全部平台'),
          groups: new Map(),
          models: new Map(),
        }))
        previousPrices = priceData
        previousFx = fxData
        fingerprint = stamp
      }
      if (reset || version > rev) {
        const cost = pricing(
          priceData ? JSON.parse(priceData) : builtPrices,
          fxData ? JSON.parse(fxData) : builtFX,
          prefs.currency,
        )
        const cutoff = Math.min(Date.parse(month), Date.parse(week)) - 864e5
        for (const u of store.visible(rev, cutoff)) {
          const day = u.recordedDay || fmt.format(u.timestamp)
          if (day > today) continue
          const amount = cost.quote(u)?.value
          const key = JSON.stringify([u.platform, u.model])
          for (const p of periods)
            if (day >= p.from) {
              add(p.summary, u, amount)
              if (!p.groups.has(u.platform)) p.groups.set(u.platform, blank(u.platform))
              add(p.groups.get(u.platform)!, u, amount)
              if (!p.models.has(key)) p.models.set(key, { ...blank(u.platform), model: u.model })
              add(p.models.get(key)!, u, amount)
            }
        }
        rev = version
      }
      const links = store.get<AccountLinks>('accounts', {})
      return {
        deviceCount: syncState(store).peers.length + 1,
        quotaDisplay: store.quotaDisplay(),
        accounts: (['claude', 'codex'] as const).map((p) => {
          const a = links[p]
          return {
            platform: p === 'claude' ? 'Claude Code' : 'Codex',
            linked: !!a?.linked,
            checked: a?.checked,
            verified: !!a?.verified,
            message: a?.verified ? undefined : a?.message,
          }
        }),
        accountNotes: (['claude', 'codex'] as const).flatMap((p) => {
          const a = links[p]
          if (!a?.linked) return []
          const label = p === 'claude' ? 'Claude' : 'Codex'
          if (!a.verified) return [label + ' · ' + a.message]
          return a.windows.some((w) => w.reset <= now) ? [label + ' · 已过重置时间，等待账号更新'] : []
        }),
        currency: prefs.currency,
        zone: prefs.zone,
        at: store.get('lastSync', 0),
        lastClaude: store.lastClaude() || undefined,
        claudeEnabled: !!store.get('src:claude', { enabled: false }).enabled,
        threshold: prefs.threshold,
        periods: periods.map((p) => ({
          ...p.summary,
          name: p.name,
          groups: [...p.groups.values()].sort(bySpend),
          models: [...p.models.values()].sort(bySpend),
        })),
        windows: visibleWindows(windows, links)
          .filter((w) => w.reset > now)
          .map(({ platform, percent, reset, minutes, at, origin, name, plan }) => ({
            name,
            plan,
            platform,
            percent,
            reset,
            minutes,
            at,
            origin,
          })),
      }
    } finally {
      store.db.exec('COMMIT')
    }
  }
}
