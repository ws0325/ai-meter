import { sessionLabels } from '../../shared/types'
import { useEffect, useMemo, useState } from 'react'
import { ArrowUpRight, ChevronRight, CircleAlert, Plus, TriangleAlert, X } from 'lucide-react'
import type { QuotaDisplay } from '../../shared/types'
import type { View } from '../core'
import { locale, quotaView, tr } from '../i18n'
import { detailsScope, filterLabel, initialDetails } from '../macDetails'
import { deviceName } from '../devices'
import { Usage } from './usage'
import { Rhythm } from './rhythm'
import { macOverview } from '../macOverview'
import {
  Amount,
  Blank,
  Button,
  Card,
  Change,
  Columns,
  Countdown,
  Dial,
  Legend,
  Mark,
  Num,
  Segmented,
  Ticks,
  count,
  tokens,
  useNow,
  type Metric,
} from './parts'
import { publicReset } from './publicReset'
import { dayName, remaining, tone, tools, upcoming, type Quota, type Tool } from './quota'
import type { MacPage } from './app'

const clock = (v: View, at: number) => v.ctx.clock(at).slice(0, 5)
export const moment = (v: View, at: number) =>
  dayName(v.ctx.day(at), v.ctx.day(Date.now()), locale) + ' ' + clock(v, at)

/** One sentence that answers "how am I doing" before any figure is read. */
function headline(v: View, list: Tool[], now: number) {
  const linked = list.filter((t) => t.linked)
  if (!linked.length) return tr('连接账号后，这里会显示额度和重置时间。')
  const windows = upcoming(list, now)
  if (!windows.length) return tr('额度等待核实。')
  const worst = [...windows].sort((a, b) => b.percent - a.percent)[0]
  const name = worst.name + ' ' + worst.label
  if (worst.percent >= 85) return tr('{0}已用 {1}%，{2} 重置。', name, worst.percent, moment(v, worst.reset))
  if (worst.percent >= 65) return tr('额度够用，用得最多的是 {0}，已用 {1}%。', name, worst.percent)
  return tr('额度都还充足。')
}

export function DisplaySwitch({ v }: { v: View }) {
  const [saving, save] = useState(false)
  return (
    <Segmented<QuotaDisplay>
      label={tr('额度显示')}
      items={[
        { id: 'used', label: tr('已用') },
        { id: 'remaining', label: tr('剩余') },
      ]}
      value={v.state.quotaDisplay ?? 'used'}
      disabled={saving}
      set={async (display) => {
        if (display === v.state.quotaDisplay) return
        save(true)
        try {
          if (await v.act('quota-display', { display }))
            (window as any).webkit?.messageHandlers?.quotaChanged?.postMessage(true)
        } finally {
          save(false)
        }
      }}
    />
  )
}

export function Gauge({ v, w, now }: { v: View; w: Quota; now: number }) {
  const q = quotaView(w.percent, v.state.quotaDisplay)
  const reset = tr('{0}后重置', remaining(w.reset - now))
  return (
    <div className="m-gauge" title={moment(v, w.reset) + ' · ' + q.alternate}>
      <Ticks value={q.value} used={w.percent} label={tr('{0} · {1} 额度', w.name + ' ' + w.label, q.label)} />
      <strong data-tone={tone(w.percent)}>
        <Num text={String(q.value)} />
        <small>%</small>
      </strong>
      <span>
        {w.label}
        {w.percent >= 85 && <CircleAlert aria-label={tr('用量偏高')} />}
      </span>
      <time aria-label={reset}>
        <span>{reset}</span>
        <span>{remaining(w.reset - now, true)}</span>
      </time>
    </div>
  )
}

function Tools({ v, list, open }: { v: View; list: Tool[]; open: MacPage['open'] }) {
  const now = useNow(15000)
  const linked = list.filter((t) => t.linked)
  const spare = list.filter((t) => !t.linked)
  return (
    <section className="m-quotas">
      <header>
        <h2>{tr('额度')}</h2>
        <DisplaySwitch v={v} />
      </header>
      {linked.map((t) => (
        <button key={t.id} type="button" className="m-tool" onClick={() => open('accounts')}>
          <span className="who">
            <Mark name={t.platform} size={30} />
            <span>
              <b>
                {t.name}
                {t.plan && <small>{t.plan}</small>}
              </b>
              {t.state ? (
                <em data-state={t.state}>
                  <i />
                  {tr(sessionLabels[t.state])}
                </em>
              ) : (
                <em>
                  {t.checking
                    ? tr('核实中…')
                    : t.windows.length
                      ? tr('{0} 核实', clock(v, t.checked))
                      : tr('等待核实')}
                </em>
              )}
            </span>
          </span>
          <span className="gauges">
            {t.windows.length ? (
              t.windows.map((w) => <Gauge key={w.key} v={v} w={w} now={now} />)
            ) : (
              <span className="none">{tr('打开账号页查看原因，或重新核实。')}</span>
            )}
          </span>
          <ChevronRight className="go" aria-hidden="true" />
        </button>
      ))}
      {spare.length > 0 && (
        <div className="m-spare">
          {spare.map((t) => (
            <Button key={t.id} small icon={<Plus />} onClick={() => open('accounts')}>
              {tr('连接 {0}', t.name)}
            </Button>
          ))}
        </div>
      )}
    </section>
  )
}

function NextReset({ v, open }: { v: View; open: MacPage['open'] }) {
  const now = useNow(1000)
  const reset = publicReset(v.state.oneReset?.feeds.codex, now)
  const counting = reset.phase === 'countdown'
  const done = reset.phase === 'confirmed' || reset.phase === 'elapsed'
  return (
    <button type="button" className="m-next" onClick={() => open('reset')}>
      <span className="top">
        <b>One Reset</b>
        <ArrowUpRight aria-hidden="true" />
      </span>
      <Dial left={counting ? reset.left : 0} now={counting ? now : 0}>
        <small>
          {counting && reset.target.byTime ? tr('距预告截止') : done ? tr('公开重置') : tr('下一次重置')}
        </small>
        {counting ? (
          <Countdown to={reset.due} now={now} />
        ) : (
          <strong className="m-verdict">
            {done ? tr('已经重置') : reset.phase === 'off' ? tr('未开启') : tr('尚未公布')}
          </strong>
        )}
        <span className="what">
          <Mark name="Codex" size={16} />
          Codex · Tibo
        </span>
      </Dial>
      <span className="when">
        {counting
          ? reset.target.byTime
            ? tr('{0} 前', moment(v, reset.due))
            : moment(v, reset.due)
          : reset.phase === 'elapsed'
            ? tr('按预告时间，等待确认')
            : reset.phase === 'confirmed'
              ? moment(v, reset.time)
              : tr('公开重置公告')}
      </span>
    </button>
  )
}

export function Overview({ v, all, scope, open, page = 0 }: MacPage & { page?: number }) {
  // Quotas, the announcement and activity are independent of the detail controls.
  const list = tools({ ...v, all })
  const [view, set] = useState(v.filters.overview ?? initialDetails)
  useEffect(() => {
    v.filters.overview = view
  }, [view, v.filters])
  useEffect(() => {
    // A direct link from search or a menu requests the primary grouping;
    // Back and Forward instead restore the previous sub-group on that page.
    const focusDetails = (event: Event) => {
      const target = Number((event as CustomEvent).detail) || 2
      set((current) => ({ ...current, by: { ...current.by, [target]: '' }, allRows: false }))
    }
    window.addEventListener('argus-focus-details', focusDetails)
    return () => window.removeEventListener('argus-focus-details', focusDetails)
  }, [])
  const selected = useMemo(() => detailsScope(v, view), [v.rows, v.expenses, view.query, view.values])
  // The overview starts with models. Keep the previous subgroup on route 2
  // intact so that going back still returns to a vendor or client.
  const details = useMemo(() => !page && view.by[2]
    ? { ...view, by: { ...view.by, 2: '' } }
    : view, [page, view])
  const data = useMemo(
    () => macOverview(v, scope.platform, selected),
    [selected, v.all, v.ctx, v.state, v.from, v.to, v.today, scope.platform],
  )
  const match = [
    view.query.trim(),
    ...Object.entries(view.values).map(([id, value]) =>
      id === 'device' && value ? deviceName(v.state, value) : filterLabel(id, value),
    ),
  ]
    .filter(Boolean)
    .join(' · ')
  const [metric, choose] = useState<Metric>(0)
  const money = (n: number) => v.ctx.fmt(n)
  const formats: ((n: number) => string)[] = [tokens, count, money]
  // Tokens, cost, requests and money actually paid. The last has no daily curve.
  const stats: { metric?: Metric; i: number }[] = [
    { metric: 0, i: 0 },
    { metric: 2, i: 1 },
    { metric: 1, i: 2 },
    { i: 3 },
  ]
  return (
    <>
      <div className="m-title">
        <h1>{tr('总览')}</h1>
        <p>{headline(v, list, Date.now())}</p>
      </div>
      <div className="m-top">
        <Tools v={{ ...v, all }} list={list} open={open} />
        <NextReset v={v} open={open} />
      </div>

      <Card className="m-usage">
        {selected.filtered && (
          <Button
            small
            className="m-filter-chip"
            title={tr('清除筛选')}
            aria-label={tr('清除筛选') + ' · ' + match}
            onClick={() => set({ ...view, query: '', values: {} })}
          >
            {tr('只看：{0}', match)}
            <X aria-hidden="true" />
          </Button>
        )}
        <div className="m-stats" role="group" aria-label={tr('用量统计')}>
          {stats.map(({ metric: m, i }) => {
            const x = data.metrics[i]
            return (
              <button
                key={i}
                type="button"
                title={x.hint}
                aria-pressed={m == null ? undefined : m === metric}
                onClick={() => (m == null ? open('billing') : choose(m))}
              >
                <span>
                  {x.title}
                  {i === 1 && <em>{tr('估算')}</em>}
                </span>
                <Amount text={x.value} />
                {m == null ? (
                  <small className={data.planNote ? 'm-value-note' : undefined}>
                    {x.note}
                    <ChevronRight />
                  </small>
                ) : x.change == null ? (
                  <small>{tr('没有上期可比')}</small>
                ) : (
                  <small>
                    {tr('较上期')} <Change value={x.change} />
                  </small>
                )}
              </button>
            )
          })}
        </div>
        {data.series.length ? (
          <>
            <Columns ticks={data.ticks} series={data.series} metric={metric} format={formats[metric]} />
            <Legend names={data.series.map((s) => s.name)} />
          </>
        ) : (
          <Blank title={selected.rows.length ? tr('仅有按日汇总的记录') : tr('所选时段暂无记录')}>
            {data.notice}
          </Blank>
        )}
      </Card>

      <Usage v={v} page={page || 2} view={details} set={set} scope={selected}>
        {data.gaps && (
          <button type="button" className="m-hint" onClick={() => open('prices')}>
            <TriangleAlert />
            <span>{data.gaps}</span>
            <b>
              {tr('补充价格')}
              <ChevronRight />
            </b>
          </button>
        )}
      </Usage>
      <Rhythm v={v} plan={data.planValue} />
    </>
  )
}
