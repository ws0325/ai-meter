import { displayModel } from '../../shared/modelNames'
import { usageName } from '../../shared/plans'
import { sessionLabels, sessionRunning, sessionPriority } from '../../shared/types'
import { useLayoutEffect, useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { compact, sessionRate, unique, type Row } from '../core'
import { tr } from '../i18n'
import { macLive, recordRow } from '../macUsage'
import { Select } from '../ui'
import type { MacPage } from './app'
import { Amount, Blank, Button, Card, Mark } from './parts'
import { liveSessions } from './quota'

export function Live({ v, open, focus }: MacPage & { focus?: { provider: string } }) {
  const [paused, pause] = useState<Row[]>()
  const [client, choose] = useState('全部客户端')
  const [page, jump] = useState(0)
  const sessions = liveSessions(v, v.now)
    .filter((s) => sessionPriority(s.state) === 2)
    .sort(
      (a, b) =>
        a.updatedAt - a.elapsedSeconds * 1000 - (b.updatedAt - b.elapsedSeconds * 1000) ||
        a.sessionKey.localeCompare(b.sessionKey),
    )
  const state = (s: (typeof sessions)[number]) => tr(sessionLabels[s.state])
  const running = sessions.filter((s) => sessionRunning(s.state)).length
  const awaiting = sessions.length - running
  const summary = sessions
    .slice(0, 2)
    .map((s) => usageName(s.provider) + ' ' + state(s))
    .join(' · ')
  const clients = useMemo(() => unique([focus?.provider, ...v.all.map((r) => r.client)]), [v.all, focus])
  useLayoutEffect(() => {
    if (!focus) return
    choose(focus.provider)
    jump(0)
    pause(undefined)
    const frame = requestAnimationFrame(() => {
      const active = Array.from(document.querySelectorAll<HTMLElement>('main .m-running')).find(
        (node) => node.dataset.provider === focus.provider,
      )
      // A completed turn may already have left the live rows. Show that
      // client's latest requests then, even when it has no account quota.
      const target = active ?? document.querySelector<HTMLElement>('main .m-recent')
      target?.focus({ preventScroll: true })
      target?.scrollIntoView({ block: 'center' })
    })
    return () => cancelAnimationFrame(frame)
  }, [focus])
  const history = paused ?? v.all
  // Only the request list can be frozen. Session clocks and rates stay live.
  const rows = useMemo(
    () => (client === '全部客户端' ? history : history.filter((r) => r.client === client)),
    [history, client],
  )
  const pages = Math.max(1, Math.ceil(rows.length / 12))
  const current = Math.min(pages - 1, page)
  const recent = rows.slice(current * 12, current * 12 + 12)
  const data = macLive(v, 5)!
  const peak = Math.max(1, ...data.points)
  return (
    <>
      <div className="m-title">
        <h1>{tr('实时会话')}</h1>
        <p>
          {awaiting
            ? tr('{0} 运行中 · {1} 待确认', running, awaiting)
            : running
              ? tr('{0} 个会话正在工作，{1}。', running, summary)
              : tr('现在没有会话在工作。')}
        </p>
      </div>
      {sessions.length > 0 && (
        <Card title={awaiting ? tr('实时会话') : tr('正在工作')}>
          {sessions.map((s) => {
            const rate = sessionRate(s)
            const seconds = Math.floor(
              s.elapsedSeconds + (sessionRunning(s.state) ? Math.max(0, v.now - s.updatedAt) / 1000 : 0),
            )
            const name =
              (s.project && v.state.names[s.project]) || displayModel(s.model) || usageName(s.provider)
            return (
              <div key={s.sessionKey} className="m-tool m-running" tabIndex={-1} data-provider={s.provider}>
                <div className="who">
                  <Mark name={s.provider} />
                  <span>
                    <b title={usageName(s.provider) + ' · ' + s.model}>{name}</b>
                    <em data-state={s.state}>
                      <i />
                      {state(s)}
                    </em>
                  </span>
                </div>
                <span>
                  {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
                </span>
                {rate && <span className="m-session-rate">{rate}</span>}
                <strong>{compact(s.sessionTokens)} Token</strong>
              </div>
            )
          })}
        </Card>
      )}
      <Card
        title={tr('最近 60 秒')}
        tools={
          <Select
            items={['USD', 'CNY', 'MYR']}
            value={v.state.prefs.currency}
            label={tr('显示币种')}
            set={(currency) => void v.act('prefs', { ...v.state.prefs, currency }, tr('偏好已更新'))}
          />
        }
      >
        <div className="m-minute">
          <div>
            <small>{data.metrics[0].hint}</small>
            <Amount text={data.metrics[0].value} />
          </div>
          <div>
            <small>{data.metrics[1].title}</small>
            <Amount text={data.metrics[1].value} />
          </div>
          {v.state.gateway && (
            <div>
              <small>{tr('转发中')}</small>
              <Amount text={data.metrics[3].value} />
            </div>
          )}
          <figure>
            <div>
              {data.points.map((n, i) => (
                <i key={i} title={compact(n) + ' Token'} style={{ height: (n / peak) * 100 + '%' }} />
              ))}
            </div>
            <figcaption>
              <span>{tr('60 秒前')}</span>
              <span>{tr('现在')}</span>
            </figcaption>
          </figure>
        </div>
      </Card>
      <Card
        title={tr('最近请求')}
        tools={
          <>
            <Select
              items={['全部客户端', ...clients]}
              label={tr('选择客户端')}
              value={client}
              set={(next) => {
                choose(next)
                jump(0)
              }}
            />
            <Button
              small
              onClick={() => {
                pause(paused ? undefined : v.all)
                jump(0)
              }}
            >
              {paused ? tr('继续更新') : tr('暂停列表')}
            </Button>
          </>
        }
      >
        {!data.watching && (
          <Button small onClick={() => open('sources')}>
            {tr('管理数据源')}
          </Button>
        )}
        <div className="m-recent" tabIndex={-1}>
          {recent.map((row, i) => {
            const r = !paused && !current && rows === v.all ? data.records[i] : recordRow(v, row)
            return (
              <button key={r.id} type="button" onClick={() => v.detail(row)}>
                <Mark name={r.name} size={20} />
                <span>
                  <b title={row.model}>{r.model}</b>
                  <small>
                    {r.time} · {r.project}
                  </small>
                </span>
                <span>
                  <b>{r.tokens}</b>
                  <small>{r.equiv}</small>
                </span>
              </button>
            )
          })}
          {!recent.length && <Blank title={tr('暂无记录')} />}
        </div>
        {pages > 1 && (
          <div className="m-tools m-paging">
            <Button
              small
              icon={<ChevronLeft />}
              aria-label={tr('上一页')}
              disabled={!current}
              onClick={() => jump(current - 1)}
            />
            <small>
              {current + 1} / {pages}
            </small>
            <Button
              small
              icon={<ChevronRight />}
              aria-label={tr('下一页')}
              disabled={current === pages - 1}
              onClick={() => jump(current + 1)}
            />
          </div>
        )}
      </Card>
    </>
  )
}
