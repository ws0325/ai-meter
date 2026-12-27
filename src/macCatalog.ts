import { full, group, sum, type View } from './core'
import { tr } from './i18n'

const apiOptions = [
  ['DeepSeek', '余额查询 · 普通 API Key'],
  ['OpenAI', '组织用量和费用 · Admin API Key'],
  ['Anthropic', '组织用量和费用 · Console Admin Key'],
  ['OpenRouter', '总购入积分减累计使用 · 需要 credits 权限'],
]

function snapshots(v: View) {
  return {
    providers: apiOptions.map(([name, hint]) => ({ name, hint: tr(hint) })),
    snapshots: v.state.cloud
      .slice()
      .sort((a, b) => b.at - a.at)
      .map((x) => {
        const balances = x.balances.map((b) => tr('余额') + ' ' + full(b.value) + ' ' + b.currency)
        const costs = group(x.costs, (c) => c.currency).map(
          ([currency, items]) => tr('费用 ') + full(sum(items, (c) => c.value)) + ' ' + currency,
        )
        return {
          id: x.id,
          name: x.platform,
          alias: x.account,
          checked: v.ctx.when(x.at),
          range: x.from + ' – ' + x.to + ' UTC',
          values: [...balances, ...costs],
        }
      }),
  }
}

// Only aggregate non-priced rows. A missing model price, a missing exchange
// rate and incomplete token fields require different remedies.
function unpriced(v: View) {
  const earliest = new Map<string, string>()
  for (const p of v.state.prices) {
    const name = p.model.toLowerCase()
    const from = p.reference ? '' : p.from
    if (!earliest.has(name) || earliest.get(name)! > from) earliest.set(name, from)
  }
  const models = new Set<string>()
  let incomplete = false,
    missingRate = false,
    cache = false
  for (const r of v.all) {
    if (r.equiv != null || !r.total) continue
    if (!r.model) {
      incomplete = true
      continue
    }
    const first = earliest.get(r.model.toLowerCase())
    if (first == null || (first && new Date(r.timestamp).toISOString().slice(0, 10) < first)) {
      models.add(r.model)
      continue
    }
    if (
      r.input == null ||
      r.output == null ||
      r.input + r.output !== r.total ||
      (r.read ?? r.cached ?? 0) + (r.write ?? 0) > r.input ||
      (r.writeLong ?? 0) > (r.write ?? 0)
    ) {
      incomplete = true
      continue
    }
    if (v.ctx.quote(r)) missingRate = true
    else cache = true
  }
  return {
    missing: Array.from(models).sort(),
    issues: [incomplete && tr('Token 分项不完整'), missingRate && tr('缺少汇率'), cache && tr('缺少缓存单价')]
      .filter(Boolean)
      .join(' · '),
    missingRate,
  }
}

function prices(v: View) {
  return {
    ...unpriced(v),
    items: v.state.prices.map((p) => ({
      id: p.id,
      name: p.model,
      date: p.from,
      currency: p.currency,
      source: p.source,
      reference: !!p.reference,
      input: String(p.input),
      output: String(p.output),
      read: String(p.read ?? '—'),
      write: String(p.write ?? '—') + ' / ' + String(p.writeLong ?? '—'),
      rule: [
        p.longAt &&
          '> ' +
            full(p.longAt) +
            ' ' +
            tr('输入 ×') +
            (p.longFactor ?? 1) +
            ' ' +
            tr('/ 输出 ×') +
            (p.outFactor ?? 1),
        p.peak && tr('工作日高峰 ×2（近似）'),
      ]
        .filter(Boolean)
        .join(' · '),
    })),
  }
}

export function macCatalog(v: View, pane: string) {
  switch (pane) {
    case 'api':
      return { pane, api: snapshots(v) }
    case 'prices':
      return { pane, prices: prices(v) }
    case 'rates': {
      const active = v.ctx.rate(v.today)
      return {
        pane,
        rates: {
          today: v.today,
          applies: active?.day ?? '',
          items: v.state.fx
            .slice()
            .sort((a, b) => b.day.localeCompare(a.day))
            .map((r) => ({
              id: r.id,
              date: r.day,
              cny: String(r.CNY),
              myr: String(r.MYR),
              source: r.source,
            })),
        },
      }
    }
    case 'gateway': {
      // The short-lived client URL contains a session secret. It remains
      // exclusively in the existing, user-opened gateway editor.
      const g = v.state.gateway
      return { pane, gateway: { running: !!g, target: g ? tr(g.target) : '', active: g?.active ?? 0 } }
    }
    default:
      return undefined
  }
}
