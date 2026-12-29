import { planSuggestions } from './planSummary'
export { planSuggestions, currentPlanValue } from './planSummary'
import { billName, paidFor, planName, quotaName } from '../shared/plans'
import type { Expense, QuotaProvider, WindowInfo } from '../shared/types'
import { quotaPlatforms, quotaProviders, readIssue } from '../shared/types'
import {
  type View,
  paymentCount,
  compact,
  costKind,
  spending,
  full,
  money,
  paidValue,
  pct,
  sum,
  summarize,
} from './core'
import { quotaView, systemText, tr } from './i18n'
import { billState } from './billState'
import { windowLabel } from './ui'

const geminiLoginHint = '登录 Google 账号后，即可查看 Gemini 额度和重置时间'

import { currentWindows } from './mac/quota'

function localUsage(v: View, id: QuotaProvider) {
  // Gemini CLI usage logs do not describe the account signed into Antigravity.
  const { state } = v
  const sources =
    id === 'gemini' ? ['antigravity'] : id === 'claude' ? ['claude', 'claudeDesktop'] : ['codex', 'archive']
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
    name: quotaName(quotaPlatforms[id]),
    plan: planName(plan, quotaPlatforms[id]),
    linked: !!a?.linked,
    verified,
    checking,
    signed,
    missing: auth?.state === 'missing',
    status: checking
      ? tr('刷新中…')
      : verified
        ? tr('已更新')
        : signed
          ? tr('已登录 · 未更新')
          : a?.linked
            ? tr('未更新')
            : tr('未连接'),
    checked: verified && a?.checked ? tr('{0} 更新', ctx.when(a.checked)) : '',
    message: verified
      ? ''
      : checking
        ? tr('刷新中…')
        : a?.linked
          ? a.verified
            ? tr('已到重置时间，请刷新')
            : systemText(a.message) || tr('未更新')
          : id === 'gemini'
            ? tr(geminiLoginHint)
            : claude
              ? tr('连接 Claude Code 订阅账号，查看 5 小时和每周限额')
              : tr('连接当前 Codex 账号，查看额度和重置时间'),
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
      platform: quotaName(w.platform),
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

function subscription(v: View, x: Expense) {
  const data = billState(x, v.all, v.ctx, v.state.priceRefresh)
  return {
    ...data,
    id: x.id,
    name: billName(x),
    period:
      x.day.replaceAll('-', '/') +
      ' ' +
      tr('起 ·') +
      ' ' +
      (x.end ? tr('终止 ') + x.end : x.renew ? tr('续费 ') + x.renew : tr('统计至当月月底')).replaceAll(
        '-',
        '/',
      ),
    paid: v.ctx.fmt(data.paid),
    estimate: v.ctx.fmt(data.equiv),
    actualAmount: data.paid,
    estimatedAmount: data.equiv,
    usage:
      compact(data.total) +
      ' Token · ' +
      (data.coverage == null ? tr('无匹配用量') : tr('计价覆盖 ') + pct(data.coverage)),
    due: !!x.renew && x.renew <= v.today && !x.end,
  }
}

export function macBilling(v: View, page: number, platform = '全部平台') {
  if (page !== 4) return undefined
  const { ctx, expenses } = v
  const data = summarize(v.rows)
  const amount = (x: Expense) => paidValue(x, ctx)
  const { plans, total, cash, missing, outside, inside } = spending(v, data, platform)
  const topups = expenses.filter((x) => x.kind === '充值')
  const month = v.today.slice(0, 7)
  return {
    metrics: [
      {
        title: tr('实际支出'),
        value: ctx.fmt(total),
        tooltip:
          total != null && data.total
            ? tr('每百万 Token ') + ctx.fmt((total / data.total) * 1e6, 4)
            : undefined,
        hint: plans.length ? tr('{0} 个订阅在用', plans.length) : tr('按已录入账单'),
      },
      { title: tr('本期付款'), value: ctx.fmt(cash), hint: paymentCount(inside.filter(costKind).length) },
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
    missing: missing || v.rows.some((r) => r.actual != null && r.paid == null),
    extra:
      data.paid == null
        ? ''
        : tr('另有用量明细中的实际费用') + ' ' + ctx.fmt(data.paid) + ' ' + tr('已纳入总支出。'),
    suggestions: planSuggestions(v).filter((x) => platform === '全部平台' || paidFor(x, platform)),
    plans: plans.map((x) => subscription(v, x)),
    outsideCount: outside.length,
    rows: [...inside, ...outside].map((x, i) => ({
      id: x.id,
      day: x.day.replaceAll('-', '/'),
      name: billName(x),
      kind: tr(x.kind),
      original: money(x.amount, x.currency),
      paid: ctx.fmt(amount(x)),
      rate:
        x.currency === v.state.prefs.currency
          ? tr('同币种')
          : (ctx.rate(x.day)?.day.replaceAll('-', '/') ?? tr('缺汇率')),
      included: costKind(x),
      inside: i < inside.length,
    })),
    count: full(inside.length + outside.length),
  }
}
