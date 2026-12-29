import { planAccumulator, suggestedPlan } from '../shared/planValue'
import { paidFor } from '../shared/plans'
import { paidValue } from '../shared/spending'
import { quotaPlatforms, quotaProviders } from '../shared/types'
import type { View } from './core'
import { tr } from './i18n'
import { currentWindows } from './mac/quota'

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
    platform === '全部平台' ? v.state.expenses : v.state.expenses.filter((x) => paidFor(x, platform))
  const value = planAccumulator(payments, v.today, (x) => paidValue(x, v.ctx))
  if (!value) return
  for (const row of v.all) value.add(row, row.day, row.equiv)
  return value.value()
}

export function planSummary(v: View, platform: string, missing?: boolean, filtered = false) {
  // Detail filters hide the KPI caption, but sharing keeps its independent scope.
  const planValue = currentPlanValue(v, platform)
  const planNote = filtered
    ? ''
    : planValue
      ? planValue.multiple >= 1
        ? tr('{0}× 订阅价值 · 省 {1}', +planValue.multiple.toFixed(2), v.ctx.fmt(planValue.saved))
        : tr('回本进度 {0}', Math.floor(planValue.multiple * 100) + '%')
      : !missing && planSuggestions(v).some((x) => platform === '全部平台' || paidFor(x, platform))
        ? tr('按已连套餐测算价值')
        : ''
  const planTooltip = [
    planNote,
    !filtered && planValue?.partial && tr('至少 {0}×', +planValue.multiple.toFixed(2)),
    !filtered && planValue?.excluded && tr('{0} 个订阅暂无等效，未计入', planValue.excluded),
    missing && tr('部分记录缺少汇率，实际支出可能不完整。'),
  ]
    .filter(Boolean)
    .join(' · ')
  return { planValue, planNote, planTooltip }
}
