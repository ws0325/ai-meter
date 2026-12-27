import { useEffect, useRef, useState } from 'react'
import { ArrowRight, ArrowUpRight, Check, Clock3, CalendarClock, X } from 'lucide-react'
import {
  isResetPost,
  resetProviders,
  resetSources,
  type ResetEvent,
  type ResetProvider,
} from '../shared/resetFeed'
import type { View } from './core'
import { tr, locale } from './i18n'
import { Logo } from './ui'

function ResetTime({ post, zone, next }: { post?: ResetEvent; zone: string; next: boolean }) {
  const instant = post?.effectiveAt ?? post?.announcedAt
  const day = instant ?? (post?.announcedOn ? Date.parse(post.announcedOn) : undefined)
  const date = day
    ? new Intl.DateTimeFormat(locale, {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        timeZone: instant ? zone : 'UTC',
      }).format(day)
    : undefined
  const clock = instant
    ? new Intl.DateTimeFormat('en-GB', {
        hourCycle: 'h23',
        hour: '2-digit',
        minute: '2-digit',
        timeZone: zone,
      }).format(instant)
    : undefined
  const time = clock && post?.byTime ? tr('{0} 前', clock) : clock
  return (
    <div className={next ? 'reset-next' : 'reset-previous'}>
      <span className="reset-slot-label">
        {next ? <CalendarClock /> : <Clock3 />}
        {next ? tr('下一次') : tr('上一次')}
      </span>
      <div data-empty={!post} className={'reset-figure' + (time ? '' : ' reset-words')}>
        <strong>{time ?? date ?? (next ? tr('尚未公布') : tr('暂无记录'))}</strong>
      </div>
      <span className="reset-date-note">
        {time ? date : null}
        {post && !post.effectiveAt ? (time ? ' · ' : '') + tr('公告时间') : null}
      </span>
    </div>
  )
}
export function OneReset({ v, close }: { v: View; close: () => void }) {
  const { feeds } = v.state.oneReset!
  const [provider, select] = useState<ResetProvider>(
    () =>
      resetProviders.find((k) => feeds[k].unread) ?? resetProviders.find((k) => feeds[k].enabled) ?? 'codex',
  )
  const [busy, save] = useState(false),
    [error, report] = useState('')
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = dialog.current!
    el.showModal()
    return () => el.close()
  }, [])
  const feed = feeds[provider],
    source = resetSources[provider]
  const post = feed.enabled ? feed.latest : undefined
  const expired = !!post?.expiresAt && post.expiresAt <= v.now
  const zone = v.state.prefs.zone

  const previous =
    feed.enabled &&
    feed.previous?.confirmed &&
    !feed.previous.banked &&
    !feed.previous.byTime &&
    (feed.previous.effectiveAt ?? feed.previous.announcedAt ?? 0) <= v.now
      ? feed.previous
      : undefined
  const next =
    feed.next?.confirmed && !feed.next.banked && feed.next.effectiveAt && feed.next.effectiveAt > v.now
      ? feed.next
      : undefined
  const supplemental = post && post.id !== next?.id && !post.confirmed
  const shown = feed.enabled && !!(post || previous || next)
  const state = !feed.enabled
    ? tr('开启提醒后查看最新公告')
    : feed.failed
      ? tr('公告暂时不可用，将自动重试。')
      : feed.checkedAt
        ? tr('暂无重置消息')
        : tr('等待首次检查')
  async function change(read = false) {
    save(true)
    report('')
    try {
      const ok = read
        ? await v.act('reset-read', { provider, id: post?.id })
        : await v.act('reset-feed', { provider, enabled: !feed.enabled })
      if (!ok) report(tr('未能保存更改，请重试'))
    } finally {
      save(false)
    }
  }
  return (
    <dialog
      className="one-reset"
      ref={dialog}
      aria-label="One Reset"
      data-channel={provider}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === dialog.current) close()
      }}
    >
      <div className="reset-body">
        <div className="reset-heading">
          <h2>One Reset</h2>
          <span>{tr('公开重置公告')}</span>
          <button className="icon" onClick={close} aria-label={tr('关闭')}>
            <X size={18} />
          </button>
        </div>
        <div className="reset-tabs" role="group" aria-label={tr('公开重置公告')}>
          {resetProviders.map((k) => (
            <button
              key={k}
              type="button"
              data-reset-provider={k}
              aria-pressed={k === provider}
              disabled={busy}
              onClick={() => {
                select(k)
                report('')
              }}
            >
              <Logo name={resetSources[k].title} size={21} />
              {resetSources[k].title}
              {feeds[k].unread && <span className="reset-dot" aria-label={tr('未读')} role="img" />}
            </button>
          ))}
        </div>
        <section key={provider} className="reset-stage" aria-live="polite">
          <div className="reset-mast">
            <strong>
              {provider === 'codex'
                ? 'Codex · Tibo'
                : provider === 'gemini'
                  ? 'Gemini · Antigravity'
                  : 'Claude'}
            </strong>
            <span>{shown ? zone : !feed.enabled ? tr('提醒已关闭') : tr('公开重置公告')}</span>
          </div>
          {shown ? (
            <div className="reset-pair">
              <ResetTime post={previous} zone={zone} next={false} />
              <ResetTime post={next} zone={zone} next />
            </div>
          ) : (
            <div className="reset-placeholder">{state}</div>
          )}
        </section>
        {post?.banked && (
          <div className="reset-extra">
            {tr('Claude 重置券')} · <strong>{expired ? tr('已过期') : tr('需手动使用')}</strong>{' '}
            {!expired && tr('在 Claude 的用量设置中查看资格并使用。')}
          </div>
        )}
        {supplemental && <div className="reset-extra">{tr('重置尚未确认')}</div>}
        <div className="reset-links">
          <a href={source.url} target="_blank" rel="noreferrer">
            {source.credit}
            <ArrowUpRight />
          </a>
          {post && isResetPost(post.id, post.url, provider) && (
            <a href={post.url} target="_blank" rel="noreferrer">
              {tr('查看原帖')}
              <ArrowUpRight />
            </a>
          )}
          {previous &&
            post &&
            previous.url !== post.url &&
            isResetPost(previous.id, previous.url, provider) && (
              <a href={previous.url} target="_blank" rel="noreferrer">
                {tr('上次公告')}
                <ArrowUpRight />
              </a>
            )}
          {post && feed.unread && (
            <button className="reset-read" disabled={busy} onClick={() => void change(true)}>
              <Check />
              {tr('标为已读')}
            </button>
          )}
        </div>

        {(error || (shown && feed.failed)) && (
          <div role="alert" className="reset-error">
            {error || tr('公告暂时不可用，将自动重试。')}
          </div>
        )}
        <div className="reset-rule">
          <div>
            <strong>
              {source.title} · {tr('第三方提醒')}
            </strong>
            <p id="reset-network">
              {feed.enabled
                ? tr('每 15 分钟检查一次')
                : tr('默认关闭。开启后会定期查询所选第三方网站，不发送账号或用量。')}
            </p>
          </div>
          <button
            type="button"
            role="switch"
            disabled={busy}
            aria-checked={feed.enabled}
            aria-label={source.title + ' ' + tr('第三方提醒')}
            aria-describedby="reset-network"
            onClick={() => void change()}
          />
        </div>
        <div className="reset-foot">
          <span>{tr('公开公告不代表个人额度已重置。')}</span>
          <button
            className="reset-accounts"
            onClick={() => {
              close()
              v.go(7, 'accounts')
            }}
          >
            {tr('额度与重置')}
            <ArrowRight />
          </button>
        </div>
      </div>
    </dialog>
  )
}
