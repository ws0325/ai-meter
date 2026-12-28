import { covers, cycleEnd, planAccumulator, suggestedPlan } from '../shared/planValue'
import type { Expense, QuotaProvider, WindowInfo } from '../shared/types'
import { quotaPlatforms, quotaProviders, readIssue } from '../shared/types'
import { type View, compact, costKind, full, money, paidValue, pct, sum, summarize } from './core'
import { quotaView, systemText, tr } from './i18n'
import { windowLabel } from './ui'

const geminiLoginHint = '请先在 Antigravity CLI（agy）登录 Google 账号，再回来核实 Gemini 额度和重置时间。'

import { currentWindows } from './mac/quota'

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
  const auth = claude ? state.claudeAuth : undefined
  const a = state.accounts?.[id]
  const checking = !!state.checking?.includes(id)
  const windows = currentWindows(v, id)
  const verified = windows.length > 0
  const signed =
    verified ||
    (auth?.state === 'signedIn' &&
      auth.method === 'claude.ai' &&
      a?.message !== 'Claude 登录已失效，请重新登录')
  const plan = windows[0]?.plan ?? (signed ? auth?.plan : undefined)
  return {
    id,
    name: quotaPlatforms[id],
    plan: plan === 'prolite' ? 'Pro Lite' : plan ? plan[0].toUpperCase() + plan.slice(1) : '',
    linked: !!a?.linked,
    verified,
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
    local: localUsage(v, id),
  }
}

const origins: Record<WindowInfo['origin'], string> = {
  日志: '日志快照',
  手动: '手动记录',
  Orca: 'Orca 账号快照',
  账号: '官方账号快照',
}

// Readings outside the verified accounts: typed in by hand, found in a log or
// left over from an account that has not been checked since.
function snapshots(v: View) {
  const shown = new Set(quotaProviders.flatMap((id) => currentWindows(v, id).map((w) => w.id)))
  return v.state.windows
    .filter((w) => !shown.has(w.id))
    .sort((a, b) => b.at - a.at)

    .map((w) => ({
      id: w.id,
      platform: w.platform,
      name: w.name === w.platform ? '' : w.name,
      window: windowLabel(w.minutes),
      text: quotaView(w.percent, v.state.quotaDisplay).text,
      percent: w.percent,
      expired: w.reset <= v.now,
      reset: v.ctx.when(w.reset).slice(5, 16).replaceAll('-', '/'),
      origin: tr(origins[w.origin]) + ' · ' + v.ctx.when(w.at).slice(5, 16).replaceAll('-', '/'),
      manual: w.origin === '手动',
    }))
}

export function macAccounts(v: View, pane: string) {
  if (pane !== 'accounts') return undefined
  return {
    providers: quotaProviders.map((id) => account(v, id)),
    interval: v.state.quotaMinutes ?? 5,
    zone: v.state.prefs.zone,
    threshold: v.state.prefs.threshold,
    snapshots: snapshots(v),
  }
}

export function planSuggestions(v: View) {
  return quotaProviders.flatMap((id) => {
    if (!v.state.accounts?.[id]?.linked) return []
    const auth =
      id === 'claude' && v.state.claudeAuth?.state === 'signedIn' && v.state.claudeAuth.method === 'claude.ai'
        ? v.state.claudeAuth.plan
        : undefined
    const raw = currentWindows(v, id).find((w) => w.plan)?.plan ?? auth
    const suggestion = suggestedPlan(quotaPlatforms[id], raw, v.today, v.state.expenses)
    return suggestion ? [suggestion] : []
  })
}

export function currentPlanValue(v: View, platform: string) {
  const payments =
    platform === '全部平台'
      ? v.state.expenses
      : v.state.expenses.filter((x) => (x.client || x.platform) === platform)
  const value = planAccumulator(payments, v.today, (x) => paidValue(x, v.ctx))
  if (!value) return
  for (const row of v.all) value.add(row, row.day, row.equiv)
  return value.value()
}

function subscription(v: View, x: Expense) {
  const end = cycleEnd(x)
  const data = summarize(v.all.filter((r) => covers(x, r, r.day, end)))
  const paid = paidValue(x, v.ctx)
  const multiple = paid && data.equiv != null ? data.equiv / paid : undefined
  return {
    id: x.id,
    name: x.platform,
    plan: x.plan || tr('订阅'),
    period:
      x.day.replaceAll('-', '/') +
      ' ' +
      tr('起 ·') +
      ' ' +
      (x.end ? tr('终止 ') + x.end : x.renew ? tr('续费 ') + x.renew : tr('统计至当月月底')).replaceAll(
        '-',
        '/',
      ),
    paid: v.ctx.fmt(paid),
    estimate: v.ctx.fmt(data.equiv),
    multiple: multiple == null ? '—' : +multiple.toFixed(2) + '×',
    ratio: multiple,
    actualAmount: paid,
    estimatedAmount: data.equiv,
    usage:
      compact(data.total) +
      ' Token · ' +
      (data.coverage == null ? tr('无匹配用量') : tr('计价覆盖 ') + pct(data.coverage)),
    due: !!x.renew && x.renew <= v.today && !x.end,
    low: multiple != null && multiple < 1 && end <= v.today,
  }
}

export function macBilling(v: View, page: number) {
  if (page !== 4) return undefined
  const { ctx, expenses } = v
  const data = summarize(v.rows)
  const amount = (x: Expense) => paidValue(x, ctx)
  const ledger = sum(expenses.filter(costKind), amount)
  const paid = ledger == null && data.paid == null ? undefined : (ledger ?? 0) + (data.paid ?? 0)
  const subs = expenses.filter((x) => x.kind === '订阅')
  const topups = expenses.filter((x) => x.kind === '充值')
  const month = v.today.slice(0, 7)
  // Match the latest payment per active subscription. Account aliases and the
  // underlying usage records stay in the web process.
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
  const sorted = expenses.slice().sort((a, b) => b.day.localeCompare(a.day))
  return {
    metrics: [
      {
        title: tr('实际总支出'),
        value: ctx.fmt(paid),
        hint:
          paid != null && data.total
            ? tr('每百万 Token ') + ctx.fmt((paid / data.total) * 1e6, 4)
            : tr('按已录入账单'),
      },
      { title: tr('订阅实付'), value: ctx.fmt(sum(subs, amount)), hint: subs.length + tr(' 笔付款') },
      { title: tr('充值金额'), value: ctx.fmt(sum(topups, amount)), hint: tr('不计入消费') },
      {
        title: tr('API 等效费用'),
        value: ctx.fmt(data.equiv),
        hint: tr('按 {0} Token 估算，不计入支出', compact(data.total)),
      },
    ],
    month:
      tr('本月实付') +
      ' ' +
      ctx.fmt(
        sum(
          v.state.expenses.filter((x) => x.kind === '订阅' && x.day.startsWith(month)),
          amount,
        ),
      ) +
      ' ' +
      tr('· 本月全部等效') +
      ' ' +
      ctx.fmt(
        sum(
          v.all.filter((x) => x.day.startsWith(month)),
          (x) => x.equiv,
        ),
      ),
    missing:
      expenses.some((x) => amount(x) == null) || v.rows.some((r) => r.actual != null && r.paid == null),
    extra:
      data.paid == null
        ? ''
        : tr('另有用量明细中的实际费用') + ' ' + ctx.fmt(data.paid) + ' ' + tr('已纳入总支出。'),
    suggestions: planSuggestions(v),
    plans: plans.map((x) => subscription(v, x)),
    rows: sorted.map((x) => ({
      id: x.id,
      day: x.day.replaceAll('-', '/'),
      name: x.platform,
      plan: x.plan ?? '',
      kind: tr(x.kind),
      original: money(x.amount, x.currency),
      paid: ctx.fmt(amount(x)),
      rate:
        x.currency === v.state.prefs.currency
          ? tr('同币种')
          : (ctx.rate(x.day)?.day.replaceAll('-', '/') ?? tr('缺汇率')),
      included: costKind(x),
    })),
    count: full(sorted.length),
  }
}
