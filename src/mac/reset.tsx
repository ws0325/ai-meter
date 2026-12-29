import { windowLabel } from '../ui'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowRight,
  BellRing,
  Bell,
  CalendarClock,
  Check,
  ChevronDown,
  Gauge as GaugeIcon,
  Hourglass,
  RefreshCw,
  RotateCcw,
} from 'lucide-react'
import { resetProviders, resetSources, type ResetEvent, type ResetProvider } from '../../shared/resetFeed'
import { type View, dayAdd } from '../core'
import { locale, quotaView, tr } from '../i18n'
import { publicReset, displayDeadline } from './publicReset'
import type { MacPage } from './app'
import { DisplaySwitch, moment } from './overview'
import {
  BellButton,
  Blank,
  Button,
  Card,
  Countdown,
  Dial,
  Mark,
  Segmented,
  Switch,
  Ticks,
  useNow,
} from './parts'
import { dayName, elapsed, remaining, tone, tools, upcoming, type Quota } from './quota'
import { earlyChoices, reminding, useReminders, windowReminders, type ReminderChange } from './reminders'

type Alarm = ReturnType<typeof useReminders>

/** What the numbers suggest: use what is left, or save it for later. */
function advice(w: Quota) {
  const left = +(100 - w.percent).toFixed(1)
  if (left <= 0) return tr('额度已用完，等重置后再继续。')
  if (w.percent >= 85) return tr('只剩 {0}%，先处理要紧的任务。', left)
  return tr('还剩 {0}%，重置前可以用掉。', left)
}

function AccountHero({ v, next, now, alarm }: { v: View; next: Quota; now: number; alarm: Alarm }) {
  const q = quotaView(next.percent, v.state.quotaDisplay)
  const on = !!alarm.state?.reset && !alarm.state.muted.includes(next.key)
  const checking = v.state.checking?.includes(next.tool)
  return (
    <section className="m-hero">
      <Dial left={1 - elapsed(next, now)} now={now}>
        <small>{tr('距离重置')}</small>
        <Countdown to={next.reset} now={now} />
        <span className="what">{moment(v, next.reset)}</span>
      </Dial>
      <div className="about">
        <small>{tr('下一次重置')}</small>
        <h2>
          <Mark name={next.tool === 'claude' ? 'Claude' : next.name} size={34} />
          {next.name} · {next.label}
        </h2>
        <div className="level">
          <Ticks value={q.value} used={next.percent} label={q.text} />
          <strong data-tone={tone(next.percent)}>{q.text}</strong>
        </div>
        <p>{advice(next)}</p>
        <div className="m-tools">
          <Button
            main={!on}
            aria-pressed={on}
            className="m-remind"
            icon={on ? <BellRing /> : <Bell />}
            disabled={!alarm.state}
            onClick={async () => {
              const ok = await alarm.change(on ? { mute: next.key } : { reset: true, unmute: next.key })
              if (!ok) v.notify(tr('系统没有允许通知，请在系统设置中打开。'))
            }}
          >
            {on ? tr('重置时会提醒你') : tr('重置时提醒我')}
          </Button>
          <Button
            icon={<RefreshCw className={checking ? 'm-turn' : ''} />}
            disabled={checking}
            onClick={() => void v.act('account-check', { provider: next.tool })}
          >
            {checking ? tr('刷新中…') : tr('刷新')}
          </Button>
        </div>
      </div>
    </section>
  )
}

/** Eight days side by side. A chip is one reset, and it points at its row below. */
function Week({ v, list, now, alarm }: { v: View; list: Quota[]; now: number; alarm: Alarm }) {
  const [lit, light] = useState('')
  const today = v.ctx.day(now)
  const days = Array.from({ length: 8 }, (_, i) => dayAdd(today, i))
  const touch = (key: string) => ({
    'data-lit': lit === key || undefined,
    onPointerEnter: () => light(key),
    onPointerLeave: () => light((old) => (old === key ? '' : old)),
  })
  const active = windowReminders(alarm.state)
  return (
    <Card title={tr('接下来的重置')} tools={<DisplaySwitch v={v} />}>
      <ol className="m-week">
        {days.map((day) => {
          const items = list.filter((w) => v.ctx.day(w.reset) === day)
          return (
            <li key={day} data-today={day === today || undefined} data-empty={!items.length || undefined}>
              <span>{dayName(day, today, locale)}</span>
              <b>{+day.slice(8)}</b>
              {items.map((w) => (
                <span key={w.key} className="chip" data-tone={tone(w.percent)} {...touch(w.key)}>
                  <Mark name={w.tool === 'claude' ? 'Claude' : w.name} size={16} />
                  <span>
                    <b>{v.ctx.clock(w.reset).slice(0, 5)}</b>
                    <small>{w.label}</small>
                  </span>
                </span>
              ))}
            </li>
          )
        })}
      </ol>
      <div className="m-windows">
        {list.map((w) => {
          const q = quotaView(w.percent, v.state.quotaDisplay)
          const on = active && !alarm.state!.muted.includes(w.key)
          return (
            <div key={w.key} {...touch(w.key)}>
              <Mark name={w.tool === 'claude' ? 'Claude' : w.name} size={24} />
              <span className="name">
                <b>{w.name}</b>
                <small>{w.label}</small>
              </span>
              <Ticks value={q.value} used={w.percent} label={w.name + ' ' + w.label + ' ' + q.text} />
              <strong data-tone={tone(w.percent)}>{q.text}</strong>
              <span className="time">
                <b>{tr('{0}后重置', remaining(w.reset - now))}</b>
                <small>{moment(v, w.reset)}</small>
              </span>
              <BellButton
                on={on}
                label={tr('提醒 {0}', w.name + ' ' + w.label)}
                title={active ? undefined : tr('先在下方打开一种提醒')}
                disabled={!active}
                toggle={() => void alarm.change(on ? { mute: w.key } : { unmute: w.key })}
              />
            </div>
          )
        })}
      </div>
    </Card>
  )
}

function Rule({
  icon,
  title,
  note,
  children,
}: {
  icon: React.ReactNode
  title: string
  note: string
  children: React.ReactNode
}) {
  return (
    <div className="m-rule">
      {icon}
      <span>
        <b>{title}</b>
        <small>{note}</small>
      </span>
      {children}
    </div>
  )
}

export function ReminderCard({ v, alarm }: { v: View; alarm: Alarm }) {
  const { state } = alarm
  const [threshold, drag] = useState(v.state.prefs.threshold)
  const change = async (edit: ReminderChange) => {
    if (!(await alarm.change(edit))) v.notify(tr('系统没有允许通知，请在系统设置中打开。'))
  }
  const off = !state
  return (
    <Card
      title={tr('提醒我')}
      note={tr('由这台 Mac 发出通知，窗口关着也会响。')}
      tools={
        reminding(state) && (
          <Button
            small
            onClick={async () => {
              if (!(await alarm.test())) v.notify(tr('系统没有允许通知，请在系统设置中打开。'))
            }}
          >
            {tr('试发一条')}
          </Button>
        )
      }
      className="m-rules"
    >
      {state?.permission === 'denied' && (
        <div className="m-warn">
          <span>{tr('系统设置里关闭了 QuotaWink 的通知，提醒不会弹出。')}</span>
          <Button small onClick={alarm.settings}>
            {tr('打开系统设置')}
          </Button>
        </div>
      )}
      <Rule icon={<RotateCcw />} title={tr('额度重置时')} note={tr('每个窗口到时间后提醒一次。')}>
        <Switch
          label={tr('额度重置时')}
          on={!!state?.reset}
          disabled={off}
          set={(reset) => void change({ reset })}
        />
      </Rule>
      <Rule icon={<Hourglass />} title={tr('重置前提醒')} note={tr('还有余量时，提前告诉你可以用掉。')}>
        <label className="m-select">
          <select
            aria-label={tr('重置前提醒')}
            disabled={off}
            value={state?.early ?? 0}
            onChange={(e) => void change({ early: +e.target.value })}
          >
            {earlyChoices.map((n) => (
              <option key={n} value={n}>
                {n ? tr('提前 {0} 分钟', n) : tr('关闭')}
              </option>
            ))}
          </select>
          <ChevronDown />
        </label>
      </Rule>
      <Rule
        icon={<GaugeIcon />}
        title={tr('用量偏高时')}
        note={tr('任一窗口达到 {0} 时提醒，每轮一次。', threshold + '%')}
      >
        <Switch
          label={tr('用量偏高时')}
          on={!!state?.threshold}
          disabled={off}
          set={(value) => void change({ threshold: value })}
        />
      </Rule>
      <input
        type="range"
        className="m-range"
        min={50}
        max={100}
        step={5}
        value={threshold}
        aria-label={tr('额度提醒阈值（%）')}
        style={{ '--p': (threshold - 50) / 50 } as React.CSSProperties}
        onChange={(e) => drag(+e.target.value)}
        onPointerUp={() => save()}
        onKeyUp={() => save()}
      />
    </Card>
  )
  function save() {
    if (threshold !== v.state.prefs.threshold)
      void v.act('prefs', { ...v.state.prefs, threshold }, tr('偏好已更新'))
  }
}

function stamp(v: View, post?: ResetEvent) {
  const raw = post?.effectiveAt ?? post?.observedAt ?? post?.announcedAt
  const at = raw && post?.byTime ? displayDeadline(raw) : raw
  const day = at ?? (post?.announcedOn ? Date.parse(post.announcedOn) : undefined)
  if (!day) return undefined
  const date = new Intl.DateTimeFormat(locale, {
    month: 'short',
    day: 'numeric',
    timeZone: at ? v.state.prefs.zone : 'UTC',
  }).format(day)
  if (!at) return date
  const time = v.ctx.clock(at).slice(0, 5)
  const dateTime = date + ' ' + time
  return post?.byTime ? tr('{0} 前', dateTime) : dateTime
}

function Notice({ v, id, now }: { v: View; id: ResetProvider; now: number }) {
  const feed = v.state.oneReset!.feeds[id]
  const source = resetSources[id]
  const [busy, wait] = useState(false)
  const post = feed.enabled ? feed.latest : undefined
  const before = feed.previous
  const previous =
    feed.enabled &&
    before?.confirmed &&
    !before.banked &&
    !before.byTime &&
    (before.effectiveAt ?? before.announcedAt ?? 0) <= now
      ? before
      : undefined
  const after = feed.next
  const next =
    feed.enabled && after?.confirmed && !after.banked && (after.effectiveAt ?? 0) > now ? after : undefined
  const other =
    post && post.id !== previous?.id && post.id !== next?.id && post.id !== feed.schedule?.id
      ? post
      : undefined
  const save = async (op: string, data: object) => {
    wait(true)
    try {
      await v.act(op, data)
    } finally {
      wait(false)
    }
  }
  return (
    <div className="m-notice" data-on={feed.enabled || undefined}>
      <Mark name={source.title} size={24} />
      <span className="name">
        <b>
          {source.title}
          {feed.unread && post && (
            <Button
              small
              icon={<Check />}
              disabled={busy}
              title={tr('标为已读')}
              onClick={() => void save('reset-read', { provider: id, id: post.id })}
            >
              {tr('标为已读')}
            </Button>
          )}
        </b>
      </span>
      <Switch
        on={feed.enabled}
        disabled={busy}
        label={source.title + ' ' + tr('第三方提醒')}
        set={(enabled) => void save('reset-feed', { provider: id, enabled })}
      />
      {feed.enabled && (
        <dl>
          <div>
            <dt>{tr('上一次')}</dt>
            <dd>{stamp(v, previous) ?? tr('暂无记录')}</dd>
          </div>
          <div>
            <dt>{tr('下一次')}</dt>
            <dd data-soon={!!next || undefined}>{stamp(v, next) ?? tr('尚未公布')}</dd>
          </div>
          {(other || feed.failed) && (
            <p>
              <span>
                {feed.failed
                  ? tr('公告暂时不可用，将自动重试。')
                  : other?.banked
                    ? tr('Claude 重置券') +
                      ' · ' +
                      (other.expiresAt && other.expiresAt <= now ? tr('已过期') : tr('需手动使用'))
                    : other
                      ? tr('重置尚未确认')
                      : ''}
              </span>
            </p>
          )}
        </dl>
      )}
    </div>
  )
}

function difference(delta: number) {
  const seconds = Math.round(Math.abs(delta) / 1000)
  if (!seconds) return tr('准时重置')
  const duration = [
    seconds >= 3600 && tr('{0} 小时', Math.floor(seconds / 3600)),
    Math.floor(seconds / 60) % 60 > 0 && tr('{0} 分钟', Math.floor(seconds / 60) % 60),
    seconds % 60 > 0 && tr('{0} 秒', seconds % 60),
  ]
    .filter(Boolean)
    .join(' ')
  return delta < 0 ? tr('提前 {0}', duration) : tr('延后 {0}', duration)
}

function Hero({ v, now, alarm }: { v: View; now: number; alarm: Alarm }) {
  const feed = v.state.oneReset?.feeds.codex
  const event = publicReset(feed, now)
  const counting = event.phase === 'countdown'
  const done = event.phase === 'confirmed'
  const elapsed = event.phase === 'elapsed'
  const enabled = !!feed?.enabled
  const notify = !!alarm.state?.notices
  const others = v.state.oneReset?.feeds
  const subscribed = enabled || others?.claude.enabled || others?.gemini.enabled
  const date = (at: number) => moment(v, at)
  const at = counting ? event.due : done || elapsed ? event.time : undefined
  const when = counting && event.target.byTime ? stamp(v, event.target) : at && date(at)
  const zone =
    at &&
    new Intl.DateTimeFormat('en', { timeZone: v.state.prefs.zone, timeZoneName: 'shortOffset' })
      .formatToParts(at)
      .find((p) => p.type === 'timeZoneName')?.value
  const changed =
    done && event.delta !== undefined
      ? difference(event.delta)
      : counting && event.target.scheduledAt
        ? difference(event.due - event.target.scheduledAt)
        : undefined
  const original = done ? event.planned : counting ? event.target.scheduledAt : undefined
  const caption = counting
    ? event.target.byTime
      ? tr('距预告截止')
      : tr('距离重置')
    : done || elapsed
      ? tr('公开重置')
      : tr('下一次重置')
  return (
    <section className="m-hero" data-phase={event.phase}>
      <Dial left={counting ? event.left : 0} now={counting ? now : 0}>
        <small>{caption}</small>
        {counting ? (
          <Countdown to={event.due} now={now} />
        ) : (
          <strong className="m-verdict">
            {done || elapsed ? tr('已经重置') : enabled ? tr('尚未公布') : tr('未开启')}
          </strong>
        )}
        {elapsed ? (
          <span className="what">{tr('按预告时间')}</span>
        ) : (
          changed && <span className="what">{when}</span>
        )}
      </Dial>
      <div className="about">
        <small>
          {tr('Tibo 动向')}
          {counting && event.target.announcedAt ? ' · ' + date(event.target.announcedAt) : ''}
        </small>
        <h2>
          <Mark name="Codex" size={34} />
          {tr('Codex 临时重置')}
        </h2>
        <strong className="m-announcement">
          {changed ??
            (elapsed
              ? tr('等待平台确认')
              : (when ?? (enabled ? tr('尚未公布') : tr('关注 Tibo 的重置预告'))))}
          {zone && !changed && !elapsed && <small>{zone}</small>}
        </strong>
        {counting && event.lastResetAt && (
          <span className="last-reset">{tr('{0} 已重置', moment(v, event.lastResetAt))}</span>
        )}
        <p>
          {elapsed
            ? tr('预告时间已到，个人额度以账号为准。')
            : original && changed
              ? [tr('原定 {0}', date(original)), done && event.observed && tr('按观测时间计算')]
                  .filter(Boolean)
                  .join(' · ')
              : feed?.failed
                ? tr('公告暂时不可用，将自动重试。')
                : counting
                  ? tr('公开公告不代表个人额度已重置。')
                  : done
                    ? tr('下一次重置尚未公布。')
                    : enabled
                      ? tr('Tibo 公布时间后开始倒计时。')
                      : tr('仅查询公开公告，不发送账号或用量。')}
        </p>
        <div className="m-tools">
          {!enabled && (
            <Button
              main
              icon={<Bell />}
              disabled={!feed}
              onClick={() => void v.act('reset-feed', { provider: 'codex', enabled: true })}
            >
              {tr('关注 Tibo')}
            </Button>
          )}
          {subscribed &&
            (alarm.state?.permission === 'denied' ? (
              <Button onClick={alarm.settings}>{tr('打开系统设置')}</Button>
            ) : (
              <Button
                main={enabled && !notify}
                icon={notify ? <BellRing /> : <Bell />}
                disabled={!alarm.state}
                aria-pressed={notify}
                onClick={async () => {
                  if (!(await alarm.change({ notices: !notify })))
                    v.notify(tr('系统没有允许通知，请在系统设置中打开。'))
                }}
              >
                {notify ? tr('公告提醒已开启') : tr('开启公告提醒')}
              </Button>
            ))}
        </div>
      </div>
    </section>
  )
}

export function Reset({ v, all, open }: MacPage) {
  const now = useNow(1000)
  const alarm = useReminders()
  const [tab, select] = useState<'public' | 'account'>('public')
  const list = tab === 'account' ? upcoming(tools({ ...v, all }, now), now) : []
  return (
    <>
      <div className="m-title m-reset-title">
        <h1>One Reset</h1>
        <Segmented
          label="One Reset"
          value={tab}
          set={select}
          items={[
            { id: 'public', label: tr('公开重置公告') },
            { id: 'account', label: tr('个人额度') },
          ]}
        />
      </div>
      {tab === 'public' ? (
        <>
          <Hero v={v} now={now} alarm={alarm} />
          {v.state.oneReset && (
            <Card
              title={tr('重置提醒')}
              note={tr('仅查询公开公告，不发送账号或用量。')}
              className="m-notices"
            >
              {resetProviders.map((id) => (
                <Notice key={id} v={v} id={id} now={now} />
              ))}
              <p className="foot">
                {tr('来源')} ·{' '}
                {resetProviders.map((id, i) => {
                  const source = resetSources[id]
                  return (
                    <span key={id}>
                      {i > 0 && ' · '}
                      <a href={source.url} target="_blank" rel="noreferrer" aria-label={source.credit}>
                        {id === 'codex' ? 'Codex Reset' : source.credit}
                      </a>
                    </span>
                  )
                })}
              </p>
            </Card>
          )}
        </>
      ) : (
        <>
          {list.length ? (
            <>
              <AccountHero v={v} next={list[0]} now={now} alarm={alarm} />
              <Week v={v} list={list} now={now} alarm={alarm} />
            </>
          ) : (
            <Card>
              <Blank
                icon={<CalendarClock />}
                title={tr('还没有可倒计时的额度')}
                action={
                  <Button main onClick={() => open('accounts')}>
                    {tr('连接账号')}
                  </Button>
                }
              >
                {tr('连接 Claude Code、Codex 或 Gemini 账号后，这里会显示每项额度的重置倒计时')}
              </Blank>
            </Card>
          )}
          <ReminderCard v={v} alarm={alarm} />
        </>
      )}
    </>
  )
}

function ResetTool({ title, detail }: { title: string; detail: string }) {
  return (
    <div className="reset-tool">
      <Mark name={title} size={24} />
      <b>{title}</b>
      <small>{detail}</small>
    </div>
  )
}

// A single dialog stays mounted as account checks settle. Only acknowledge
// the IDs actually displayed, so a newer event arriving in flight survives.
export function ResetInbox({ v, open, blocked }: Pick<MacPage, 'v' | 'open'> & { blocked: boolean }) {
  const [visible, show] = useState(false)
  const [saving, setSaving] = useState(false)
  const [checking, check] = useState<ResetProvider>()
  const sheet = useRef<HTMLDialogElement>(null)
  const state = v.state.oneReset
  const now = useNow(60000)
  const groups = resetProviders.flatMap((provider) => {
    const feed = state?.feeds[provider]
    const personal = state?.recoveries?.filter((r) => r.provider === provider) ?? []
    const keys = feed?.enabled && feed.unread && feed.latest ? (feed.noticeKeys ?? []) : []
    const done = keys.includes('done:' + feed?.previous?.id) ? feed?.previous : undefined
    const next = feed?.next
    const forecast =
      next?.effectiveAt &&
      next.effectiveAt > now &&
      (personal.length || done || keys.includes('next:' + next.id))
        ? next
        : undefined
    if (!personal.length && !done && !forecast) return []
    const ids = personal.map((r) => r.id)
    if (keys.length && feed?.latest && (done || forecast))
      ids.push(provider + ':' + feed.latest.id, ...keys.map((k) => provider + ':' + k))
    return [{ provider, personal, done, forecast, ids }]
  })
  const ids = groups.flatMap((g) => g.ids)
  const key = ids.join('|')
  const pending = groups.some((g) => v.state.checking?.includes(g.provider))
  useEffect(() => {
    if (!key) {
      show(false)
      return
    }
    if (blocked || visible) return
    let timer: ReturnType<typeof setTimeout>
    const foreground = () => !document.hidden && document.documentElement.dataset.windowKey !== 'false'
    const offer = () => {
      clearTimeout(timer)
      if (foreground())
        timer = setTimeout(
          () => {
            if (foreground() && !document.querySelector('dialog[open]')) show(true)
          },
          pending ? 1800 : 350,
        )
    }
    offer()
    window.addEventListener('argus-window-focus', offer)
    document.addEventListener('visibilitychange', offer)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('argus-window-focus', offer)
      document.removeEventListener('visibilitychange', offer)
    }
  }, [blocked, key, visible, pending])
  useLayoutEffect(() => {
    const dialog = sheet.current
    if (!dialog) return
    dialog.showModal()
    dialog.querySelector('h2')?.focus({ preventScroll: true })
    return () => dialog.close()
  }, [visible])
  if (!visible || !groups.length) return null
  async function acknowledge(view = false) {
    if (saving) return
    setSaving(true)
    const saved = await v.act('reset-ack', { ids })
    setSaving(false)
    if (saved && view) open('reset')
  }
  const verified = groups.some((g) => g.personal.length)
  const manual = groups.some((g) => g.personal.some((r) => r.manual))
  const unverified = groups.some((g) => !g.personal.length)
  return (
    <dialog
      ref={sheet}
      className="m-reset-sheet"
      aria-labelledby="reset-sheet-title"
      aria-describedby="reset-sheet-summary"
      onCancel={(e) => {
        e.preventDefault()
        void acknowledge()
      }}
      onClick={(e) => {
        if (e.target === sheet.current) void acknowledge()
      }}
    >
      <div className="m-reset-inbox">
        <div className="reset-header">
          <h2 id="reset-sheet-title" tabIndex={-1}>
            {verified ? tr('额度已重置') : tr('重置提醒')}
          </h2>
          <p id="reset-sheet-summary">
            {verified
              ? manual
                ? tr('已更新账号余量')
                : tr('已自动更新账号余量')
              : tr('来自已关注的公开重置公告')}
          </p>
        </div>
        <div className="reset-list" aria-live="polite">
          {groups.map(({ provider, personal, done, forecast }) => {
            const title = resetSources[provider].title
            const busy = checking === provider || v.state.checking?.includes(provider)
            const at = done?.effectiveAt ?? done?.observedAt ?? done?.announcedAt
            const when = at && v.ctx.day(at) === v.today ? moment(v, at) : stamp(v, done)
            return (
              <section key={provider} aria-label={title}>
                {personal.map((r) => (
                  <div className="reset-row" key={r.id}>
                    <ResetTool title={title} detail={tr('{0}额度', windowLabel(r.minutes))} />
                    <div className="reset-result">
                      <div
                        className="reset-comparison"
                        role="img"
                        aria-label={tr('已用 {0}% → {1}%', r.before, r.after)}
                      >
                        <span>{r.before}%</span>
                        <ArrowRight size={15} strokeWidth={1.5} aria-hidden="true" />
                        <strong>{r.after}%</strong>
                      </div>
                      <small>{r.manual ? tr('已更新') : tr('已自动更新')}</small>
                    </div>
                  </div>
                ))}
                {!personal.length && (
                  <div className="reset-row">
                    <ResetTool
                      title={title}
                      detail={done ? (when ? tr('{0} 已重置', when) : tr('公开重置')) : tr('下一次重置')}
                    />
                    <Button
                      small
                      disabled={busy || !!checking || saving}
                      onClick={async () => {
                        check(provider)
                        try {
                          await v.act('account-check', { provider })
                        } finally {
                          check(undefined)
                        }
                      }}
                    >
                      {busy ? tr('刷新中…') : tr('刷新')}
                    </Button>
                  </div>
                )}
                {forecast?.effectiveAt && (
                  <time dateTime={new Date(forecast.effectiveAt).toISOString()}>
                    <span>{tr('下一轮 · {0}', stamp(v, forecast)!)}</span>
                    <span>
                      {tr('剩 {0}', remaining(forecast.effectiveAt - now).replace(/(\D)(?=\d)/, '$1 '))}
                    </span>
                  </time>
                )}
              </section>
            )
          })}
        </div>
        {unverified && <p className="reset-note">{tr('公开公告不代表个人额度已重置。')}</p>}
        <footer>
          <Button disabled={saving} onClick={() => void acknowledge(true)}>
            {tr('查看 One Reset')}
          </Button>
          <Button main disabled={saving} onClick={() => void acknowledge()}>
            {tr('知道了')}
          </Button>
        </footer>
      </div>
    </dialog>
  )
}
