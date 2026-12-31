import { accents, resolveAccent } from '../shared/accents'
import { barPriority, barSessions, type BarTool } from './windowsBar'
import { syncState } from './deviceSync'
import { visibleWindows } from './accounts'
import { displayedLinks, localId } from './profiles'
import { publicLabel, withPortableAccount } from './privacy'
import type { Store } from './store'
import { defaults } from './store'
import { planAccumulator } from '../shared/planValue'
import { recordedPlan } from '../shared/plans'
import { builtPrices, builtFX, pricing, withBuiltPrices } from '../shared/pricing'
import {
  adapters,
  quotaPlatforms,
  quotaProviders,
  vendorOf,
  type AccountLinks,
  type Expense,
  type LiveSession,
  type Usage,
  type WindowInfo,
} from '../shared/types'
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

// The island gets only known tool and model-family labels. Imported model IDs,
// vendor aliases and unknown families never become text in the usage list.
const nativeFamily = new Map<string, string>([
  [adapters.claude.name, 'Claude'],
  [adapters.codex.name, 'GPT'],
  [adapters.gemini.name, 'Gemini'],
  [adapters.qwen.name, 'Qwen'],
  [adapters.kimi.name, 'Kimi'],
  [adapters.zcode.name, ''],
  [adapters.opencode.name, ''],
])
const modelFamilies: Record<string, string> = {
  OpenAI: 'GPT',
  Anthropic: 'Claude',
  Google: 'Gemini',
  DeepSeek: 'DeepSeek',
  智谱: 'GLM',
  阿里云: 'Qwen',
  月之暗面: 'Kimi',
  xAI: 'Grok',
  Mistral: 'Mistral',
  小米: 'MiMo',
  MiniMax: 'MiniMax',
  火山引擎: 'Doubao',
  腾讯: 'Hunyuan',
}
type ToolActivity = { total: number; families: Map<string, number> }
const islandPlatform = (name: string) => (name === quotaPlatforms.gemini ? adapters.gemini.name : name)
function addActivity(tools: Map<string, ToolActivity>, u: Usage) {
  const platform = islandPlatform(u.platform)
  if (u.total <= 0 || !nativeFamily.has(platform)) return
  let tool = tools.get(platform)
  if (!tool) {
    tool = { total: 0, families: new Map() }
    tools.set(platform, tool)
  }
  tool.total += u.total
  const vendor = vendorOf(u.model)
  const name = vendor && modelFamilies[vendor]
  if (name && name !== nativeFamily.get(platform))
    tool.families.set(name, (tool.families.get(name) ?? 0) + u.total)
}

// A restored window may carry origin "账号" even on a disconnected device.
// Only the current verified client can supply a live reading. The compact
// surface has no model labels, so prefer the account-wide bucket per period.
function liveLimits(links: AccountLinks, platform: string, now: number) {
  const account =
    platform === 'Codex'
      ? links.codex
      : platform === 'Claude Code'
        ? links.claude
        : platform === adapters.gemini.name
          ? links.gemini
          : undefined
  if (!account?.linked || !account.verified) return []
  const periods = new Map<number, WindowInfo>()
  for (const w of account.windows) {
    if (w.origin !== '账号' || islandPlatform(w.platform) !== platform || w.reset <= now) continue
    // Gemini's model-specific buckets are not an account-wide 5h or weekly allowance.
    if (
      platform === adapters.gemini.name &&
      (w.platform !== quotaPlatforms.gemini || w.name !== w.platform || ![300, 10080].includes(w.minutes))
    )
      continue
    const prev = periods.get(w.minutes)
    const primary = w.name.toLowerCase() === platform.toLowerCase()
    if (!prev || (primary && prev.name.toLowerCase() !== platform.toLowerCase())) periods.set(w.minutes, w)
  }
  return [...periods.values()]
    .sort((a, b) => a.minutes - b.minutes)
    .slice(0, 2)
    .map(({ minutes, percent, reset }) => ({ minutes, percent, reset }))
}

// Only aggregate new rows while in the menu bar. Invalidate when the pricing inputs or calendar change.
export function statusProvider(store: Store, includeIsland = process.platform === 'darwin') {
  let formatter: Intl.DateTimeFormat | undefined
  let zone = ''
  let previousPrices: string | undefined, previousFx: string | undefined
  let previousExpenses: string | undefined
  let subscriptions: ReturnType<typeof planAccumulator>
  let fingerprint = '',
    rev = 0,
    periods: Rollup[] = []
  const history = new Map<string, { tokens: number[]; rows: number[] }>()
  const activity = new Map<string, ToolActivity>()
  let held: string[] = []
  return (now = Date.now(), active?: BarTool[], sessions?: readonly LiveSession[]) => {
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
      const island = includeIsland && active === undefined
      const firstDay = Date.parse(today) - 6 * 864e5
      const version = store.version()
      // Compare the stored strings directly. An idle poll needs neither a full
      // dashboard payload nor a decode/encode cycle for all historical rates.
      const windows = store.get<WindowInfo[]>('windows', [])
      const priceData = store.rawValue('prices')
      const fxData = store.rawValue('fx')
      const expenseData = store.rawValue('expenses')
      const stamp = JSON.stringify([
        store.viewEpoch(),
        prefs.zone,
        prefs.currency,
        today,
        active !== undefined,
      ])
      const reset =
        fingerprint !== stamp ||
        version < rev ||
        priceData !== previousPrices ||
        fxData !== previousFx ||
        expenseData !== previousExpenses
      if (reset) {
        history.clear()
        activity.clear()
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
        previousExpenses = expenseData
        fingerprint = stamp
      }
      if (reset || version > rev) {
        const cost = pricing(
          priceData ? withBuiltPrices(JSON.parse(priceData)) : builtPrices,
          fxData ? JSON.parse(fxData) : builtFX,
          prefs.currency,
        )
        if (reset) {
          const bills: Expense[] = expenseData ? JSON.parse(expenseData) : []
          subscriptions = planAccumulator(bills.map(withPortableAccount), today, (x) =>
            cost.convert(x.amount, x.currency, x.day),
          )
        }
        const cutoff =
          Math.min(
            Date.parse(month),
            Date.parse(week),
            Date.parse(subscriptions?.from ?? today),
            active ? firstDay : Infinity,
          ) - 864e5
        for (const u of store.visible(rev, cutoff)) {
          const day = u.recordedDay || fmt.format(u.timestamp)
          if (day > today) continue
          const tool = publicLabel(u.platform) ?? '其他'
          if (active) {
            const index = (Date.parse(day) - firstDay) / 864e5
            if (Number.isInteger(index) && index >= 0 && index <= 6) {
              const name = islandPlatform(tool)
              let series = history.get(name)
              if (!series) {
                series = { tokens: Array(7).fill(0), rows: Array(7).fill(0) }
                history.set(name, series)
              }
              series.tokens[index] += u.total
              series.rows[index]++
            }
          } else if (island && day >= month) {
            addActivity(activity, u)
          }
          const amount = cost.quote(u)?.value
          subscriptions?.add(withPortableAccount(u), day, amount)
          // Merge only the Mac island rollups. Billing and the ledger keep both sources.
          const platform = island ? islandPlatform(tool) : tool
          const model = publicLabel(u.model)
          const key = JSON.stringify([platform, model])
          for (const p of periods)
            if (day >= p.from) {
              add(p.summary, u, amount)
              if (!p.groups.has(platform)) p.groups.set(platform, blank(platform))
              add(p.groups.get(platform)!, u, amount)
              if (!p.models.has(key)) p.models.set(key, { ...blank(platform), model })
              add(p.models.get(key)!, u, amount)
            }
        }
        rev = version
      }
      const links = displayedLinks(store)
      const current = visibleWindows(windows, links).filter((w) => w.reset > now)
      // The tray receives only the two visible tools. Never send session IDs,
      // model names or account details to the secondary window.
      const candidates = sessions ? barSessions(sessions, held, now) : active
      const seat = (tool: BarTool) => {
        const i = held.indexOf(tool.platform)
        return i < 0 ? 2 : i
      }
      const liveTools = candidates
        ?.filter((x) => x.until > now)
        .map(({ platform, until, state, rate }) => {
          // Keep the main tray's periods in their original grouping.
          const primary = periods[0].groups.get(platform)
          const agy =
            platform === adapters.gemini.name ? periods[0].groups.get(quotaPlatforms.gemini) : undefined
          const rows = (primary?.rows ?? 0) + (agy?.rows ?? 0)
          const priced = (primary?.priced ?? 0) + (agy?.priced ?? 0)
          const cost = priced && priced === rows ? (primary?.amount ?? 0) + (agy?.amount ?? 0) : undefined
          return {
            platform,
            until,
            state,
            rate,
            rows,
            cost,
            tokens: (primary?.tokens ?? 0) + (agy?.tokens ?? 0),
          }
        })
        .sort((a, b) => {
          // A confirmation request may interrupt, a completion notice may not.
          // Within one priority keep the current tools as counts change.
          return (
            (a.state && b.state && barPriority(b.state) - barPriority(a.state)) ||
            (sessions && seat(a) - seat(b)) ||
            b.tokens - a.tokens ||
            b.until - a.until ||
            a.platform.localeCompare(b.platform)
          )
        })
        .slice(0, 2)
        // Resolve seats separately. A state change must never swap the two icons.
        .sort((a, b) => (sessions ? seat(a) - seat(b) : 0))
        .map((tool) => {
          const points = history.get(tool.platform)
          return {
            ...tool,
            series: {
              tokens: points?.tokens.slice() ?? Array(7).fill(0),
              rows: points?.rows.slice() ?? Array(7).fill(0),
            },
            limits: liveLimits(links, tool.platform, now),
          }
        })
      held = sessions && liveTools ? liveTools.map((t) => t.platform) : []
      return {
        live: liveTools?.length
          ? {
              tools: liveTools,
              today,
              zone: prefs.zone,
              display: store.quotaDisplay(),
              accent: accents[resolveAccent(prefs.accentColor)],
              currency: prefs.currency,
            }
          : undefined,
        usageActivity: !island
          ? undefined
          : {
              tools: [...activity].map(([platform, { total, families }]) => ({
                platform,
                primaryModel: [...families].find(([, tokens]) => tokens > total / 2)?.[0],
              })),
            },
        planValue: subscriptions?.value(),
        deviceCount: syncState(store).peers.length + 1,
        quotaDisplay: store.quotaDisplay(),
        accounts: quotaProviders.map((p) => {
          const a = links[p]
          return {
            platform: quotaPlatforms[p],
            linked: !!a?.linked,
            checked: a?.checked,
            verified: !!a?.verified,
            message: a?.verified ? undefined : a?.message,
            plan:
              a?.linked && !(includeIsland && p === 'gemini') && !a.windows.some((w) => w.plan)
                ? publicLabel(recordedPlan(store.get<Expense[]>('expenses', []), p, today))
                : undefined,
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
        windows: current.map(({ platform, percent, reset, minutes, at, origin, name, plan, account }) => ({
          ...(origin === '账号' && account && localId.test(account) ? { account } : {}),
          name: publicLabel(name) ?? publicLabel(platform) ?? '其他',
          plan: publicLabel(plan),
          platform: publicLabel(platform) ?? '其他',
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
