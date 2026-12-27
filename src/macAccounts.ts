import type { Expense, QuotaProvider } from '../shared/types'
import { quotaPlatforms, quotaProviders, readIssue } from '../shared/types'
import { type View, compact, costKind, full, money, paidValue, pct, sum, summarize } from './core'
import { quotaView, systemText, tr } from './i18n'
import { windowLabel } from './ui'

const periods = [
  '今天',
  '昨天',
  '本周',
  '最近 7 天',
  '最近 14 天',
  '最近 30 天',
  '本月',
  '全部历史',
  '自定义',
]

export const geminiLoginHint =
  '请先在 Antigravity CLI（agy）登录 Google 账号，再回来核实 Gemini 额度和重置时间。'

// Keep the native account page and overview on the same verified, unexpired readings.
export function macLimits(v: View, id: QuotaProvider) {
  const a = v.state.accounts?.[id]
  const windows =
    a?.linked && a.verified
      ? a.windows.filter(
          (w) =>
            w.platform === quotaPlatforms[id] &&
            w.origin === '账号' &&
            w.reset > v.now &&
            (id !== 'gemini' || (w.name === w.platform && (w.minutes === 300 || w.minutes === 10080))),
        )
      : []
  if (id === 'gemini') windows.sort((x, y) => x.minutes - y.minutes)
  return {
    plan: windows[0]?.plan,
    limits: windows.map((w) => {
      const q = quotaView(w.percent, v.state.quotaDisplay)
      return {
        label: (w.name === w.platform ? '' : w.name + ' · ') + windowLabel(w.minutes),
        value: q.value,
        usedPercent: w.percent,
        text: q.text,
        alternate: q.alternate,
        warning: w.percent >= v.state.prefs.threshold,
        reset: tr('{0} 重置', v.ctx.when(w.reset).slice(5, 16).replace('-', '/')),
      }
    }),
  }
}

function localUsage(v: View, id: QuotaProvider) {
  // Gemini CLI usage logs do not describe the account signed into Antigravity.
  if (id === 'gemini') return ''
  const { state } = v
  const sources = id === 'claude' ? ['claude', 'claudeDesktop'] : ['codex', 'archive']
  const logs = state.sources.filter((s) => sources.includes(s.key))
  const tokens = sum(state.events, (r) =>
    r.device === state.device && sources.includes(r.source) && r.total > 0 ? r.total : undefined,
  )
  const local = logs.some(readIssue)
    ? tr('部分日志读取失败')
    : logs.some((s) => s.enabled && s.exists)
      ? tokens
        ? ''
        : tr('已找到目录，暂无用量记录')
      : logs.some((s) => s.exists)
        ? tr('已发现用量目录，尚未启用')
        : tr('暂未发现本机用量日志')
  return [tokens != null ? compact(tokens) + ' Token' : '', local].filter(Boolean).join(' · ')
}

function account(v: View, id: QuotaProvider) {
  const { state, ctx } = v
  const claude = id === 'claude'
  const name = quotaPlatforms[id]
  const auth = claude ? state.claudeAuth : undefined
  const a = state.accounts?.[id]
  const checking = !!state.checking?.includes(id)
  const { limits, plan: verifiedPlan } = macLimits(v, id)
  const verified = limits.length > 0
  const signed =
    verified ||
    (auth?.state === 'signedIn' &&
      auth.method === 'claude.ai' &&
      a?.message !== 'Claude 登录已失效，请重新登录')
  const plan = verifiedPlan ?? (signed ? auth?.plan : undefined)
  return {
    id,
    name,
    plan: plan === 'prolite' ? 'Pro Lite' : plan ? plan[0].toUpperCase() + plan.slice(1) : '',
    linked: !!a?.linked,
    checking,
    signed,
    missing: auth?.state === 'missing',
    status: checking
      ? tr('核实中…')
      : verified
        ? tr('额度已核实')
        : signed
          ? tr('已登录 · 等待核实')
          : a?.linked
            ? tr('等待核实')
            : tr('未连接'),
    checked: verified && a?.checked ? tr('{0} 核实', ctx.when(a.checked)) : '',
    message: verified
      ? ''
      : checking
        ? tr('正在核实账号额度…')
        : a?.linked
          ? a.verified
            ? tr('上次额度已到重置时间，请重新核实。')
            : systemText(a.message) || tr('等待核实')
          : id === 'gemini'
            ? tr(geminiLoginHint)
            : claude
              ? tr('使用 Claude Code 的订阅账号，核实 5 小时和每周限额。')
              : tr('使用 Codex 当前登录的账号，读取可用的额度窗口。'),
    limits,
    local: localUsage(v, id),
  }
}

function subscription(v: View, x: Expense) {
  const first = new Date(x.day)
  first.setUTCDate(1)
  first.setUTCMonth(first.getUTCMonth() + 1)
  const end = x.end || x.renew || first.toISOString().slice(0, 10)
  const data = summarize(
    v.all.filter(
      (r) =>
        r.day >= x.day &&
        r.day < end &&
        (x.client ? r.client === x.client : r.platform === x.platform) &&
        (!x.account || r.account === x.account),
    ),
  )
  const paid = paidValue(x, v.ctx)
  return {
    name: x.platform,
    plan: x.plan || tr('订阅'),
    period:
      x.day +
      ' ' +
      tr('起 ·') +
      ' ' +
      (x.end ? tr('终止 ') + x.end : x.renew ? tr('续费 ') + x.renew : tr('统计至当月月底')),
    paid: v.ctx.fmt(paid),
    estimate: v.ctx.fmt(data.equiv),
    coverage: data.coverage == null ? tr('无匹配用量') : tr('计价覆盖 ') + pct(data.coverage, 2),
  }
}

function billing(v: View, preset: string) {
  const { ctx, expenses } = v
  const data = summarize(v.rows)
  const amount = (x: Expense) => paidValue(x, ctx)
  const ledger = sum(expenses.filter(costKind), amount)
  const paid = ledger == null && data.paid == null ? undefined : (ledger ?? 0) + (data.paid ?? 0)
  const subs = expenses.filter((x) => x.kind === '订阅')
  const sorted = expenses.slice().sort((a, b) => b.day.localeCompare(a.day))
  // Match the latest payment per active subscription like Billing. Identifiers,
  // account aliases and the underlying usage records never cross the bridge.
  const seen = new Set<string>()
  const plans = v.state.expenses
    .filter(
      (x) =>
        x.kind === '订阅' && x.day <= v.to && (!x.renew || x.renew > v.from) && (!x.end || x.end > v.from),
    )
    .sort((a, b) => b.day.localeCompare(a.day))
    .filter((x) => {
      const key = JSON.stringify([x.platform, x.client, x.account, x.plan])
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
  return {
    period: preset,
    periods,
    range: v.from === v.to ? v.from : v.from + ' – ' + v.to,
    currency: v.state.prefs.currency,
    total: ctx.fmt(paid),
    subscriptions: ctx.fmt(sum(subs, amount)),
    topups: ctx.fmt(
      sum(
        expenses.filter((x) => x.kind === '充值'),
        amount,
      ),
    ),
    missing:
      expenses.some((x) => amount(x) == null) || v.rows.some((r) => r.actual != null && r.paid == null),
    estimate: ctx.fmt(data.equiv),
    hint: tr('按 {0} Token 估算，不计入支出', compact(data.total)),
    coverage: data.coverage == null ? '' : tr('计价覆盖 ') + pct(data.coverage, 2),
    plans: plans.slice(0, 4).map((x) => subscription(v, x)),
    planCount: full(plans.length),
    rows: sorted.slice(0, 12).map((x) => ({
      name: x.platform,
      day: x.day,
      kind: tr(x.kind),
      original: x.currency === v.state.prefs.currency ? '' : money(x.amount, x.currency),
      paid: ctx.fmt(amount(x)),
      included: costKind(x),
    })),
    rowCount: full(sorted.length),
  }
}

export function macAccounts(v: View, page: number, pane: string, preset: string) {
  if (page === 7 && pane === 'accounts')
    return {
      providers: quotaProviders.map((id) => account(v, id)),
      quota: v.state.quotaDisplay || 'used',
      interval: String(v.state.quotaMinutes ?? 5),
      zone: v.state.prefs.zone,
    }
  if (page === 4) return { billing: billing(v, preset) }
  return undefined
}
