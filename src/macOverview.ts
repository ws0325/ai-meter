import {
  type Row,
  type View,
  compact,
  costKind,
  dayAdd,
  full,
  paidValue,
  pct,
  ranked,
  sum,
  summarize,
} from './core'
import { deviceName } from './devices'
import { systemText, tr } from './i18n'
import { recordRow, trends } from './macUsage'

const item = (id: string, label: string) => ({ id, label })

// A ratio the native card can turn into an arrow and a sentence.
function change(now?: number, before?: number) {
  return now == null || !before ? undefined : now / before - 1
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
  const coverage = s.coverage == null ? '—' : pct(s.coverage, 2)
  const hint = [
    tr('按匹配的标准 API 价估算，含缓存折价，不扣减订阅费。覆盖 {0} 的 Token。', coverage),
    v.rows.some((x) => x.reference) && tr('早于首份报价的用量按参考价回算。'),
    v.rows.some((x) => x.approx) && tr('部分记录采用近似计价。'),
  ]
    .filter(Boolean)
    .join(' ')
  const sync = v.state.deviceSync
  const shares = (key: (r: Row) => string) =>
    ranked(v.rows, key)
      .filter((g) => g.total)
      .slice(0, 6)
      .map((g) => ({
        name: g.name,
        value: g.total!,
        share: pct(g.total! / (s.total || 1)),
        label: compact(g.total),
        equiv: v.ctx.fmt(g.equiv),
      }))
  return {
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
        change: change(s.total, prior.total),
        note: '',
        hint: full(s.total) + ' Token',
      },
      {
        title: tr('API 等效费用'),
        value: v.ctx.fmt(s.equiv),
        change: change(s.equiv, prior.equiv),
        note: '',
        hint,
      },
      {
        title: tr('请求次数'),
        value: full(s.count),
        change: change(s.count, prior.count),
        note: '',
        hint: tr('按去重用量事件统计。日志未记录的请求不会计入。'),
      },
      {
        title: tr('实际支出'),
        value: v.ctx.fmt(actual),
        change: undefined,
        note: actual == null ? tr('添加订阅或账单') : tr('查看支出明细'),
        hint: tr('仅统计已录入的订阅、按量付费和额度购买，扣除抵扣。充值单列。'),
      },
    ],
    ...trends(v, v.rows, (r) => r.platform),
    platformShares: shares((r) => r.platform),
    modelShares: shares((r) => r.model || tr('未知型号')),
    projectShares: shares((r) => r.projectName),
    recent: v.rows.slice(0, 6).map((r) => recordRow(v, r)),
    coverage: s.coverage ?? 0,
    coverageLabel: coverage,
    ...missingPrices(v),
  }
}
