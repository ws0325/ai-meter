import {
  type View,
  type Row,
  compact,
  full,
  pct,
  sum,
  ranked,
  summarize,
  costKind,
  paidValue,
  dayAdd,
  monday,
} from './core'
import { deviceName } from './devices'
import { windowLabel } from './ui'
import { quotaView, systemText, tr } from './i18n'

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
const item = (id: string, label: string) => ({ id, label })

function limits(v: View, all: Row[], provider: 'codex' | 'claude') {
  const account = v.state.accounts?.[provider]
  const name = provider === 'claude' ? 'Claude Code' : 'Codex'
  const windows = account?.verified
    ? account.windows.filter((w) => w.origin === '账号' && w.reset > v.now)
    : []
  const plan = windows[0]?.plan
  const daily = summarize(all.filter((r) => r.day === v.today && r.platform === name))
  const checking = v.state.checking?.includes(provider)
  return {
    name,
    plan: plan === 'prolite' ? 'Pro Lite' : plan ? plan[0].toUpperCase() + plan.slice(1) : '',
    status: checking
      ? tr('核实中…')
      : windows.length && account?.checked
        ? tr(
            '{0} 核实',
            v.ctx.when(account.checked).slice(v.ctx.day(account.checked) === v.today ? 11 : 5, 16),
          )
        : account?.linked
          ? tr('等待核实')
          : tr('未连接'),
    message: checking
      ? tr('正在核实账号额度…')
      : account?.linked
        ? account.verified
          ? tr('额度窗口已结束，等待刷新')
          : systemText(account.message) || tr('等待核实')
        : tr('连接官方客户端，查看额度和重置时间'),
    today:
      daily.total == null
        ? tr('今日暂未记录 Token')
        : [tr('今日'), compact(daily.total), tr('Token · 等效'), v.ctx.fmt(daily.equiv)].join(' '),
    hasUsage: daily.total != null,
    limits: windows.map((w) => {
      const display = quotaView(w.percent, v.state.quotaDisplay)
      return {
        label: (w.name === w.platform ? '' : w.name + ' · ') + windowLabel(w.minutes),
        value: display.value,
        text: display.value + '%',
        alternate: display.alternate,
        warning: w.percent >= v.state.prefs.threshold,
        reset: tr('{0} 重置', v.ctx.when(w.reset).slice(5, 16).replace('-', '/')),
      }
    }),
  }
}

function delta(now?: number, before?: number) {
  if (now == null || !before) return tr('暂无可比记录')
  if (now === before) return tr('与上期持平')
  return tr('较上期') + ' ' + (now > before ? '+' : '−') + pct(Math.abs(now / before - 1))
}

// At most 90 samples per series cross the bridge, even for multi-year histories.
// Calendar-only import records cannot be assigned to an hour.
function trends(v: View, days: number) {
  const hourly = days === 1
  const slots = hourly ? 24 : days,
    step = Math.ceil(slots / 90),
    count = Math.ceil(slots / step)
  const label = (index: number) =>
    hourly
      ? String(index).padStart(2, '0') + ':00'
      : dayAdd(v.from, index)
          .slice(days > 365 ? 0 : 5)
          .replaceAll('-', '/')
  const ticks = Array.from({ length: count }, (_, i) => {
    const first = label(i * step),
      last = label(Math.min((i + 1) * step, slots) - 1)
    return item(first, first === last ? first : first + ' – ' + last)
  })
  const groups = ranked(hourly ? v.rows.filter((r) => !r.recordedDay) : v.rows, (r) => r.platform)
  const series = (
    groups.length <= 5
      ? groups
      : [...groups.slice(0, 4), { name: tr('其他'), items: groups.slice(4).flatMap((x) => x.items) }]
  ).map(({ name, items }) => {
    const points = Array.from({ length: count }, () => [0, 0, 0])
    const start = Date.parse(v.from)
    for (const row of items) {
      const slot = hourly
        ? Number(v.ctx.clock(row.timestamp).slice(0, 2))
        : (Date.parse(row.day) - start) / 864e5
      const values = points[Math.floor(slot / step)]
      if (!values) continue
      values[0] += row.total ?? 0
      values[1] += row.requests ?? 0
      values[2] += row.equiv ?? 0
    }
    return { name, points }
  })
  return { ticks, series }
}

function missingPrices(v: View) {
  function reason(r: Row) {
    if (!r.model) return tr('缺少型号')
    if (
      r.input == null ||
      r.output == null ||
      r.input + r.output !== r.total ||
      (r.read ?? r.cached ?? 0) + (r.write ?? 0) > r.input ||
      (r.writeLong ?? 0) > (r.write ?? 0)
    )
      return tr('Token 分项不完整')
    if (v.ctx.quote(r)) return tr('缺少汇率')
    const day = new Date(r.timestamp).toISOString().slice(0, 10)
    return v.state.prices.some(
      (p) => p.model.toLowerCase() === r.model?.toLowerCase() && (p.reference || p.from <= day),
    )
      ? tr('缺少缓存单价')
      : tr('缺少适用单价')
  }
  const gaps = v.rows.filter((r) => r.equiv == null && r.total > 0)
  return {
    missing: ranked(gaps, (r) => r.model || tr('未记录型号')).map((g) => ({
      name: g.name,
      total: full(g.total),
      rows: full(g.items.length),
      reason: [...new Set(g.items.map(reason))].join(' · '),
    })),
    gaps: gaps.length
      ? full(gaps.length) + tr(' 条记录共 ') + compact(sum(gaps, (r) => r.total)) + tr(' Token 未计入费用。')
      : '',
  }
}

export function macOverview(
  v: View,
  all: Row[],
  preset: string,
  platform: string,
  available: string[],
  device: string,
  devices: string[],
) {
  const s = summarize(v.rows),
    days = Math.max(1, (Date.parse(v.to) - Date.parse(v.from)) / 864e5 + 1)
  const last = dayAdd(v.from, -days),
    prior = summarize(v.all.filter((r) => r.day >= last && r.day < v.from))
  const ledger = sum(v.expenses.filter(costKind), (x) => paidValue(x, v.ctx))
  const actual = s.paid == null && ledger == null ? undefined : (s.paid ?? 0) + (ledger ?? 0)
  const share = ranked(v.rows, (r) => r.platform),
    models = share.length === 1
  const dist = models ? ranked(v.rows, (r) => r.model || tr('未知型号')) : share
  const coverageLabel = s.coverage == null ? '—' : pct(s.coverage, 2)
  const hint = [
    tr('按匹配的标准 API 价估算，含缓存折价，不扣减订阅费。覆盖 {0} 的 Token。', coverageLabel),
    v.rows.some((x) => x.reference) && tr('早于首份报价的用量按参考价回算。'),
    v.rows.some((x) => x.approx) && tr('部分记录采用近似计价。'),
  ]
    .filter(Boolean)
    .join(' ')
  const sync = v.state.deviceSync
  return {
    accounts: [limits(v, all, 'claude'), limits(v, all, 'codex')],
    quota: v.state.quotaDisplay || 'used',
    currency: v.state.prefs.currency,
    platform,
    platforms: ['全部平台', ...available].map((x) => item(x, tr(x))),
    device,
    devices: sync?.enabled
      ? [item('', tr('全部设备')), ...devices.map((id) => item(id, deviceName(v.state, id)))]
      : [],
    syncNote: sync?.enabled
      ? systemText(sync.error) ||
        (device && v.expenses.length
          ? tr('按设备筛选只影响用量。手动账单未按设备拆分。')
          : sync.peers.length
            ? tr('相同请求只计一次')
            : tr('等待另一台设备'))
      : '',
    period: preset,
    range: v.from + ' – ' + v.to,
    periods: periods.map((p) => {
      const since =
        p === '今天'
          ? v.today
          : p === '本周'
            ? monday(v.today)
            : p === '本月'
              ? v.today.slice(0, 8) + '01'
              : ''
      const total = since
        ? sum(
            v.all.filter((x) => x.day >= since && x.day <= v.today),
            (x) => x.total,
          )
        : undefined
      return item(p, total == null ? tr(p) : tr(p) + '   ·   ' + compact(total) + ' Token')
    }),
    notice:
      !v.all.length && !v.state.firstScan
        ? v.state.busy
          ? tr('正在本机读取已授权的用量记录…')
          : tr('授权本地日志目录，或从文件导入历史账单。')
        : '',
    metrics: [
      {
        title: tr('Token 总量'),
        value: compact(s.total),
        caption: delta(s.total, prior.total),
        hint: full(s.total) + ' Token',
      },
      {
        title: tr('请求次数'),
        value: full(s.count),
        caption: delta(s.count, prior.count),
        hint: tr('按去重用量事件统计。日志未记录的请求不会计入。'),
      },
      { title: tr('API 等效费用'), value: v.ctx.fmt(s.equiv), caption: delta(s.equiv, prior.equiv), hint },
      {
        title: tr('实际支出'),
        value: v.ctx.fmt(actual),
        caption: actual == null ? tr('添加订阅或账单') : tr('查看支出明细'),
        hint: tr('仅统计已录入的订阅、按量付费和额度购买，扣除抵扣。充值单列。'),
      },
    ],
    ...trends(v, days),
    models,
    distribution: dist
      .filter((g) => g.total)
      .map((g) => ({
        name: g.name,
        value: g.total!,
        share: pct(g.total! / (s.total || 1)),
        label: compact(g.total),
      })),
    recent: v.rows.slice(0, 6).map((r) => ({
      id: r.id,
      time: r.recordedDay || v.ctx.when(r.timestamp).slice(5, 16),
      name: r.platform,
      model: r.model || tr('未知型号'),
      tokens: compact(r.total),
      equiv: v.ctx.fmt(r.equiv),
    })),
    coverage: s.coverage ?? 0,
    coverageLabel,
    ...missingPrices(v),
  }
}
