import { planSummary } from './planSummary'
import { usageName } from '../shared/plans'
import { displayModel } from '../shared/modelNames'
import { Board } from './board'
import { tr } from './i18n'
import { useState, useRef, useEffect, useMemo, type ReactNode } from 'react'
import {
  Coins,
  Layers,
  ArrowUpRight,
  ArrowDownRight,
  Activity as Pulse,
  Wallet,
  Info,
  ShieldCheck,
} from 'lucide-react'
import {
  type View,
  compact,
  compactAmount,
  dates,
  dayAdd,
  ranked,
  group,
  sum,
  pct,
  full,
  summarize,
  spending,
} from './core'
import { Panel, Empty, Activity, Arrow, Tabs, Logo, Modal, Table } from './ui'
export const palette = [
  'var(--series-1)',
  'var(--series-2)',
  'var(--series-3)',
  'var(--series-4)',
  'var(--series-5)',
  'var(--series-6)',
]
function seriesColor(name: string, index: number) {
  if (name === 'Claude Code') return 'var(--claude, var(--series-1))'
  if (name === 'Codex') return 'var(--codex, var(--series-2))'
  return palette[index % palette.length]
}
export function points(
  values: number[],
  width: number,
  height: number,
  margin = 3,
  max = Math.max(...values, 1),
) {
  const pts = values.map((v, i) => [
    margin + (width - 2 * margin) * (i / Math.max(1, values.length - 1)),
    height - margin - (v / max) * (height - 2 * margin),
  ])
  let path = ''
  pts.forEach(([x, y], i) => {
    if (!i) path = 'M' + x + ',' + y
    else {
      const [a, b] = pts[i - 1],
        k = (x - a) * 0.38
      path += ' C' + (a + k) + ',' + b + ' ' + (x - k) + ',' + y + ' ' + x + ',' + y
    }
  })
  return { pts, path, fill: path + ' L' + (width - margin) + ',' + (height - margin) + ' H' + margin + 'Z' }
}
export function Spark({ values, color, id }: { values: number[]; color: string; id: string }) {
  if (values.length < 2 || values.every((x) => x === values[0])) return null
  const p = points(values, 94, 36, 2)
  return (
    <svg className="spark" viewBox="0 0 94 36" aria-hidden>
      <defs>
        <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
          <stop stopColor={color} stopOpacity=".22" />
          <stop offset="1" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={p.fill} fill={'url(#' + id + ')'} />
      <path d={p.path} fill="none" strokeWidth="1.8" stroke={color} strokeLinecap="round" />
    </svg>
  )
}
export function KPI({
  title,
  value,
  color,
  icon,
  caption,
  values,
  id,
  hint,
}: {
  title: string
  value: ReactNode
  color: string
  icon: ReactNode
  caption: ReactNode
  values?: number[]
  id: string
  hint?: string
}) {
  return (
    <section className={'panel kpi ' + id}>
      <div className="khead">
        <span className="kicon" style={{ color }}>
          {icon}
        </span>
        {title}
        {hint && (
          <span className="hint" title={hint} aria-label={hint} tabIndex={0}>
            <Info size={14} />
          </span>
        )}
      </div>
      <div className="kvalue">{value}</div>
      <div className="cap">{caption}</div>
      {values && <Spark id={id} color={color} values={values} />}
    </section>
  )
}
function Trend({ v }: { v: View }) {
  const [metric, set] = useState('Token'),
    [focus, hover] = useState<number>(),
    [width, resize] = useState(540)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const obs = new ResizeObserver(([e]) => resize(Math.max(240, e.contentRect.width)))
    obs.observe(ref.current!)
    return () => obs.disconnect()
  }, [])
  const single = v.from === v.to
  const isCost = metric === '等效费用'
  const isRequests = metric === '请求次数'
  const days = single ? Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0')) : dates(v.from, v.to)
  const step = Math.ceil(days.length / 90)
  const labels = days.filter((_, i) => i % step === 0)
  const groups = ranked(single ? v.rows.filter((r) => !r.recordedDay) : v.rows, (x) => x.platform)
  const series = (
    groups.length <= 5
      ? groups
      : [...groups.slice(0, 4), { name: tr('其他'), items: groups.slice(4).flatMap((x) => x.items) }]
  ).map(({ name, items }, i) => {
    const lookup = new Map(group(items, (r) => (single ? v.ctx.clock(r.timestamp).slice(0, 2) : r.day)))
    const vals = labels.map((l, j) =>
      sum(
        step === 1
          ? lookup.get(l) || []
          : days.slice(j * step, (j + 1) * step).flatMap((x) => lookup.get(x) || []),
        (r) => (isCost ? r.equiv : isRequests ? r.requests : r.total),
      ),
    )
    return { name, values: vals, color: seriesColor(name, i) }
  })
  const max = Math.max(isCost ? 0.000001 : 1, ...series.flatMap((s) => s.values.map((x) => x ?? 0)))
  const factor = 10 ** Math.floor(Math.log10(max / 4)),
    stepSize = ([1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((n) => n * factor * 4 >= max) ?? 10) * factor,
    tick = isCost ? stepSize : Math.ceil(stepSize)
  const height = 196,
    left = 54,
    right = 16,
    h = height - 18,
    w = Math.max(width - left - right, 100),
    axis = Array.from({ length: 5 }, (_, i) => i * tick)
  const lines = series.map((s) => ({
    ...s,
    ...points(
      s.values.map((n) => n ?? 0),
      w,
      h,
      0,
      4 * tick,
    ),
  }))
  const rangeTitle = (i: number) =>
    single
      ? v.from + ' ' + labels[i] + ':00'
      : step === 1
        ? labels[i]
        : labels[i] + ' – ' + days[Math.min(days.length - 1, (i + 1) * step - 1)]
  const label = (s: string) => (single ? s + ':00' : s.slice(5).replace('-', '/'))
  const index = focus !== undefined && focus < labels.length ? focus : undefined
  const x = index == null ? 0 : left + (index * w) / (labels.length - 1)
  const every = Math.ceil(labels.length / Math.max(3, Math.floor(w / 55)))
  return (
    <Panel
      cls="trend"
      title={
        <>
          {tr('用量趋势')}
          {single && v.rows.some((r) => r.recordedDay) && <small> {tr('· 按日记录仅计入总量')}</small>}
          {step > 1 && (
            <small>
              {' '}
              {tr('· 每')} {step} {tr('天')}
            </small>
          )}
        </>
      }
      tools={<Tabs items={['Token', '请求次数', '等效费用']} value={metric} set={set} />}
    >
      <div className="legend">
        {series.map((s) => (
          <span key={s.name}>
            <i style={{ background: s.color }} />
            {usageName(s.name)}
          </span>
        ))}
      </div>
      <div className="plot" ref={ref}>
        {!series.length || !series.some((s) => s.values.some((v) => v != null)) ? (
          <Empty>{tr('暂无可用的{0}数据', tr(metric))}</Empty>
        ) : (
          <svg
            width="100%"
            height={height + 32}
            role="img"
            tabIndex={0}
            aria-label={tr('{0}趋势，{1} 至 {2}。使用左右方向键查看数值。', tr(metric), v.from, v.to)}
            onFocus={() => hover(0)}
            onBlur={() => hover(undefined)}
            onKeyDown={(e) => {
              if (['ArrowLeft', 'ArrowRight'].includes(e.key)) {
                e.preventDefault()
                hover(
                  Math.max(0, Math.min(labels.length - 1, (index ?? 0) + (e.key === 'ArrowRight' ? 1 : -1))),
                )
              }
            }}
            onMouseMove={(e) =>
              hover(
                Math.max(
                  0,
                  Math.min(
                    labels.length - 1,
                    Math.round(
                      ((e.clientX - e.currentTarget.getBoundingClientRect().left - left) / w) *
                        (labels.length - 1),
                    ),
                  ),
                ),
              )
            }
            onMouseLeave={() => hover(undefined)}
          >
            <defs>
              {lines.map(({ color }, i) => (
                <linearGradient id={'grad' + i} key={i} x1="0" x2="0" y1="0" y2="1">
                  <stop stopColor={color} stopOpacity=".19" />
                  <stop offset="1" stopColor={color} stopOpacity=".012" />
                </linearGradient>
              ))}
            </defs>
            {axis.map((v0, i) => (
              <g key={i} transform={'translate(0 ' + (height - (i * h) / 4) + ')'}>
                <text x={left - 12} y="4" textAnchor="end">
                  {!isCost
                    ? compact(v0, 1)
                    : { USD: '$', CNY: '¥', MYR: 'RM' }[v.state.prefs.currency] +
                      compactAmount(+v0.toFixed(4), 1)}
                </text>
                <line x1={left} x2={width - right} stroke="var(--border)" strokeDasharray={i ? '4 4' : ''} />
              </g>
            ))}
            {labels.map((s, i) =>
              (i % every === 0 && i < labels.length - 1 - every * 0.6) || i === labels.length - 1 ? (
                <text key={s} x={left + (w * i) / (labels.length - 1)} y={height + 25} textAnchor="middle">
                  {label(s)}
                </text>
              ) : null,
            )}
            <g transform={'translate(' + left + ' 18)'}>
              {lines.map(({ path, fill, color, pts, values }, i) => (
                <g key={i}>
                  <path d={fill} fill={'url(#grad' + i + ')'} />
                  <path d={path} stroke={color} fill="none" strokeWidth="2.55" strokeLinejoin="round" />
                  {pts.map(([cx, cy], j) =>
                    values[j] != null && (index === j || labels.length <= 16) ? (
                      <circle
                        key={j}
                        cx={cx}
                        cy={cy}
                        r={index === j ? 5 : 3.3}
                        stroke="var(--panel)"
                        strokeWidth="1.7"
                        fill={color}
                      />
                    ) : null,
                  )}
                </g>
              ))}
            </g>
            {index != null && (
              <line x1={x} x2={x} y1={14} y2={height} stroke="var(--dim)" strokeDasharray="4 4" />
            )}
          </svg>
        )}
        {index != null && (
          <div
            role="status"
            aria-live="polite"
            className="tooltip"
            style={x > width / 2 ? { right: width - x + 8 } : { left: x + 8 }}
          >
            <strong>{rangeTitle(index)}</strong>
            {series.map((s) => (
              <div key={s.name}>
                <i style={{ background: s.color }} />
                {usageName(s.name)}
                <b>{isCost ? v.ctx.fmt(s.values[index]) : full(s.values[index])}</b>
              </div>
            ))}
          </div>
        )}
      </div>
    </Panel>
  )
}
function Donut({ v }: { v: View }) {
  const platforms = ranked(v.rows, (x) => x.platform)
  const models = platforms.length === 1
  const groups = models ? ranked(v.rows, (x) => x.model || tr('未知型号')) : platforms,
    total = sum(v.rows, (x) => x.total) ?? 0
  const [active, set] = useState<number>()
  let offset = 0
  const current = active != null ? groups[active] : null
  return (
    <Panel
      cls="share"
      title={models ? tr('模型用量占比') : tr('平台用量占比')}
      tools={<span className="sub">Token</span>}
    >
      {total ? (
        <>
          <div className="donut">
            <svg viewBox="0 0 130 130">
              {groups.map((g, i) => {
                const percent = ((g.total ?? 0) / total) * 100,
                  start = offset
                offset += percent
                const gap = groups.length > 1 ? Math.min(percent * 0.12, 0.8) : 0
                return (
                  <circle
                    key={g.name}
                    cx="65"
                    cy="65"
                    r="53"
                    fill="none"
                    stroke={seriesColor(g.name, i)}
                    strokeWidth={i === active ? 18 : 15}
                    transform="rotate(-90 65 65)"
                    pathLength={100}
                    strokeDasharray={percent - gap + ' ' + (100 - percent + gap)}
                    strokeDashoffset={-start}
                    onMouseEnter={() => set(i)}
                    onMouseLeave={() => set(undefined)}
                  />
                )
              })}
            </svg>
            <div>
              <strong>{current ? pct((current.total ?? 0) / total) : groups.length}</strong>
              <small title={current?.name}>{current ? models ? displayModel(current.name) : usageName(current.name) : models ? tr('活跃模型') : tr('活跃平台')}</small>
            </div>
          </div>
          <div className="breakdown">
            {groups.map((g, i) => (
              <div
                key={g.name}
                onMouseEnter={() => set(i)}
                onMouseLeave={() => set(undefined)}
                tabIndex={0}
                onFocus={() => set(i)}
                onBlur={() => set(undefined)}
              >
                <i style={{ background: seriesColor(g.name, i) }} />
                <Logo name={g.name} size={18} />
                <span title={g.name}>{models ? displayModel(g.name) : usageName(g.name)}</span>
                <span title={full(g.total)}>{compact(g.total)}</span>
                <strong>{pct((g.total ?? 0) / total)}</strong>
              </div>
            ))}
          </div>
        </>
      ) : (
        <Empty />
      )}
    </Panel>
  )
}
function Delta({ curr, prev }: { curr?: number; prev?: number }) {
  if (curr == null || !prev) return <span>{tr('暂无可比记录')}</span>
  if (curr === prev) return <span>{tr('与上期持平')}</span>
  return (
    <>
      <span className={curr >= prev ? 'up' : 'down'}>
        {curr >= prev ? <ArrowUpRight /> : <ArrowDownRight />}
        {pct(Math.abs(curr / prev - 1))}
      </span>
      {tr('较上期')}
    </>
  )
}
function PriceCoverage({ v }: { v: View }) {
  const [open, show] = useState(false)
  const gaps = v.rows.filter((r) => r.equiv == null && r.total > 0)
  const priced = summarize(v.rows)
  const missing = ranked(gaps, (r) => r.model || tr('未记录型号'))
  function reason(r: View['rows'][number]) {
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
    return v.ctx.match(r.model, day, r.modelLabel)
      ? tr('缺少缓存单价')
      : tr('缺少适用单价')
  }
  const reasons = ranked(gaps, reason)
  return (
    <Panel
      title={tr('计价覆盖率')}
      tools={
        missing.length > 0 ? (
          <button className="link" onClick={() => show(true)}>
            {tr('查看未计价模型')}
          </button>
        ) : undefined
      }
    >
      <div className="pad stack price-coverage">
        <strong>{priced.coverage == null ? '—' : pct(priced.coverage, 2)}</strong>
        <div className="meter">
          <i style={{ width: (priced.coverage ?? 0) * 100 + '%', background: 'var(--signal)' }} />
        </div>
        <p>
          {!priced.total
            ? tr('当前时段暂无 Token。')
            : missing.length
              ? full(gaps.length) +
                tr(' 条记录共 ') +
                compact(sum(gaps, (r) => r.total)) +
                tr(' Token 未计入费用。')
              : tr('所选时段的 Token 已全部按 API 价格计算。')}
        </p>
        {reasons.map((group) => (
          <div className="between" key={group.name}>
            <span>{group.name}</span>
            <b>{compact(group.total)} Token</b>
          </div>
        ))}
      </div>
      {open && (
        <Modal title={tr('未计入 API 等效费用')} close={() => show(false)} wide>
          <Table cols={[tr('模型'), tr('未计价 Token'), tr('记录数'), tr('原因')]}>
            {missing.map((g) => (
              <tr key={g.name}>
                <td title={g.name}>{displayModel(g.name)}</td>
                <td>{full(g.total)}</td>
                <td>{full(g.items.length)}</td>
                <td>{[...new Set(g.items.map(reason))].join('、')}</td>
              </tr>
            ))}
          </Table>
          <p className="pad">
            {tr('缺少型号或 Token 分项时，请导入更完整的日志。')}
            <button className="link" onClick={() => v.go(7, 'prices')}>
              {tr('模型价格')}
            </button>
            <button className="link" onClick={() => v.go(7, 'rates')}>
              {tr('汇率')}
            </button>
          </p>
        </Modal>
      )}
    </Panel>
  )
}
export function Overview({ v }: { v: View }) {
  const s = summarize(v.rows),
    ds = dates(v.from, v.to)
  const last = dayAdd(v.from, -ds.length),
    prior = summarize(v.all.filter((r) => r.day >= last && r.day < v.from))
  const days = new Map(group(v.rows, (x) => x.day))
  const data = ds.map((d) => summarize(days.get(d) ?? []))
  const { total: actual, missing } = spending(v, s)
  const {planNote, planTooltip} = planSummary(v, v.platform ?? '全部平台', missing)
  const map = (k: 'total' | 'count' | 'equiv') => data.map((d) => d[k] || 0)
  const hint = tr(
    '按匹配的标准 API 价估算，含缓存折价，不扣减订阅费。覆盖 {0} 的 Token。',
    s.coverage == null ? '—' : pct(s.coverage, 2),
  )
  return (
    <>
      {!v.all.length && !v.state.firstScan && (
        <div className="notice">
          <ShieldCheck />
          <span>
            {v.state.busy
              ? tr('正在本机读取已授权的用量记录…')
              : tr('授权本地日志目录，或从文件导入历史账单。')}
          </span>
          <Arrow label={tr('管理数据源')} onClick={() => v.go(7, 'sources')} />
        </div>
      )}
      <Board
        page="overview"
        cells={{
          totals: (
            <div className="kpis summary-band">
              <KPI
                id="total"
                title={tr('Token 总量')}
                icon={<Layers />}
                color={palette[0]}
                value={<span title={full(s.total)}>{compact(s.total)}</span>}
                values={map('total')}
                caption={<Delta prev={prior.total} curr={s.total} />}
              />
              <KPI
                id="calls"
                title={tr('请求次数')}
                hint={tr('按去重用量事件统计。日志未记录的请求不会计入。')}
                icon={<Pulse />}
                color={palette[1]}
                value={full(s.count)}
                values={map('count')}
                caption={<Delta prev={prior.count} curr={s.count} />}
              />
              <KPI
                id="equivalent"
                title={tr('API 等效费用')}
                hint={hint}
                icon={<Coins />}
                color={palette[2]}
                value={v.ctx.fmt(s.equiv)}
                values={map('equiv')}
                caption={<Delta prev={prior.equiv} curr={s.equiv} />}
              />
              <KPI
                id="actual"
                title={tr('实际支出')}
                hint={tr('仅统计已录入的订阅、按量付费和额度购买，扣除抵扣。充值单列。')}
                icon={<Wallet />}
                color={palette[3]}
                value={v.ctx.fmt(actual)}
                caption={
                  <button className="link" title={planTooltip} onClick={() => v.go(4)}>
                    {planNote || (missing
                      ? tr('部分记录缺少汇率，实际支出可能不完整。')
                      : actual == null
                        ? tr('添加订阅或账单')
                        : tr('查看支出明细'))}
                    <ArrowUpRight size={14} />
                  </button>
                }
              />
            </div>
          ),
          trend: <Trend v={v} />,
          share: <Donut v={v} />,
          activity: (
            <Panel title={tr('最新活动')} tools={<Arrow onClick={() => v.go(5)} />}>
              <Activity v={v} rows={v.rows.slice(0, 6)} small />
            </Panel>
          ),
          coverage: <PriceCoverage v={v} />,
        }}
      />
      <div className="note">
        <Info size={14} />
        {hint} {v.rows.some((x) => x.reference) && tr('早于首份报价的用量按参考价回算。')}{' '}
        {v.rows.some((x) => x.approx) && tr('部分记录采用近似计价。')}
      </div>
    </>
  )
}

// Preserve the Windows trend, distribution, individual events and pricing
// diagnostics without rendering a second copy of the four overview totals.
export function MoreCharts({ v, all, today }: { v: View; all: View['all']; today: (name: string) => void }) {
  const [open, setOpen] = useState(false)
  const daily = useMemo(() => {
    if (!open) return []
    return ranked(
      all.filter((r) => r.day === v.today),
      (r) => r.platform,
    ).filter((r) => r.total != null)
  }, [open, all, v.today])
  return (
    <section className="win-more">
      <button type="button" className="btn" aria-expanded={open} onClick={() => setOpen(!open)}>
        {tr('趋势、分布与计价覆盖率')}
        {open ? <ArrowDownRight size={16} /> : <ArrowUpRight size={16} />}
      </button>
      {open && (
        <div className="win-charts">
          {!!daily.length && (
            <div className="win-today">
              <strong>{tr('今日')}</strong>
              {daily.map(({ name, total, equiv, coverage }) => (
                <button
                  className="btn"
                  key={name}
                  type="button"
                  data-platform={name}
                  onClick={() => today(name)}
                  title={tr('今日已记录 ') + full(total) + ' Token'}
                >
                  <Logo name={name} size={16} />
                  {usageName(name)} · {compact(total)} Token
                  {coverage === 1 && equiv != null && (
                    <small>
                      {tr('API 等效')} {v.ctx.fmt(equiv)}
                    </small>
                  )}
                </button>
              ))}
            </div>
          )}
          <Trend v={v} />
          <Donut v={v} />
          <Panel title={tr('最新活动')} tools={<Arrow onClick={() => v.go(5)} />}>
            <Activity v={v} rows={v.rows.slice(0, 6)} small />
          </Panel>
          <PriceCoverage v={v} />
        </div>
      )}
    </section>
  )
}
