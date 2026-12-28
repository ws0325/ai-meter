import { sessionLabels } from '../../shared/types'
import { useMemo, useState } from 'react'
import { ArrowUpRight, ChevronRight, CircleAlert, Plus, TriangleAlert } from 'lucide-react'
import type { QuotaDisplay } from '../../shared/types'
import type { View } from '../core'
import { locale, quotaView, tr } from '../i18n'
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
      <time>{tr('{0}后重置', remaining(w.reset - now))}</time>
    </div>
  )
}

function Tools({ v, list, open }: { v: View; list: Tool[]; open: MacPage['open'] }) {
  const now = useNow(15000)
  const linked = list.filter((t) => t.linked)
  const spare = list.filter((t) => !t.linked)
  return (
    <Card title={tr('额度')} tools={<DisplaySwitch v={v} />} className="m-quotas">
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
    </Card>
  )
}

function NextReset({ v, open }: { v: View; open: MacPage['open'] }) {
  const now = useNow(1000)
  const reset = publicReset(v.state.oneReset?.feeds.codex, now)
  const counting = reset.phase === 'countdown'
  const done = reset.phase === 'confirmed' || reset.phase === 'elapsed'
  return (
    <button type="button" className="m-card m-next" onClick={() => open('reset')}>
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

const sides = ['platform', 'model', 'project'] as const
export function Overview({ v, all, scope, open }: MacPage) {
  // Quotas belong to the account, whatever the usage filters say.
  const list = tools({ ...v, all })
  const data = useMemo(
    () => macOverview(v, scope.platform, scope.available, scope.device, scope.devices),
    [v.rows, v.expenses, v.all, v.state, v.from, v.to, scope.platform, scope.device],
  )
  const [metric, choose] = useState<Metric>(0)
  const [side, look] = useState<(typeof sides)[number]>('model')
  const shares = { platform: data.platformShares, model: data.modelShares, project: data.projectShares }[side]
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
                  <small>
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
          <Blank title={tr('所选时段暂无记录')}>{data.notice}</Blank>
        )}
      </Card>

      <div className="m-pair">
        <Card
          title={tr('用在哪里')}
          tools={
            <Segmented
              label={tr('用在哪里')}
              items={[
                { id: 'model', label: tr('模型') },
                { id: 'platform', label: tr('平台') },
                { id: 'project', label: tr('项目') },
              ]}
              value={side}
              set={look}
            />
          }
        >
          <div className="m-shares" key={side}>
            {shares.map((x, i) => (
              <button
                key={x.name}
                type="button"
                onClick={() => open('usage', side === 'platform' ? '1' : side === 'model' ? '2' : '3')}
                style={{ '--i': i } as React.CSSProperties}
              >
                {side === 'project' ? <span className="m-dot" /> : <Mark name={x.name} size={20} />}
                <b>{x.name}</b>
                <span className="amount">
                  {x.label} · {x.equiv}
                </span>
                <strong>{x.share}</strong>
                <span className="bar">
                  <i style={{ width: x.share }} />
                </span>
              </button>
            ))}
            {!shares.length && <Blank title={tr('所选时段暂无记录')} />}
          </div>
        </Card>
        <Card
          title={tr('最近记录')}
          tools={
            <Button small onClick={() => open('live')}>
              {tr('全部')}
            </Button>
          }
        >
          <div className="m-recent">
            {v.rows.slice(0, 6).map((r, i) => (
              <button key={r.id} type="button" onClick={() => v.detail(r)}>
                <Mark name={r.platform} size={20} />
                <span>
                  <b>{r.model || tr('未知型号')}</b>
                  <small>
                    {data.recent[i].time} · {r.projectName}
                  </small>
                </span>
                <span>
                  <b>{data.recent[i].tokens}</b>
                  <small>{data.recent[i].equiv}</small>
                </span>
              </button>
            ))}
            {!v.rows.length && <Blank title={tr('所选时段暂无记录')} />}
          </div>
        </Card>
      </div>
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
    </>
  )
}
