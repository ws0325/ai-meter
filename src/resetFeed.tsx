import { useState } from 'react'
import { isResetPost, resetSource, type ResetFeedState } from '../shared/resetFeed'
import type { View } from './core'
import { tr } from './i18n'

function Credit() {
  return (
    <a className="reset-source" href={resetSource} target="_blank" rel="noreferrer">
      Data: codex-reset.com
    </a>
  )
}

function FeedStatus({ feed, v }: { feed: ResetFeedState; v: View }) {
  const message = feed.failed
    ? tr('公告暂时不可用，将自动重试。')
    : feed.checkedAt
      ? tr('上次检查') + ' · ' + v.ctx.when(feed.checkedAt)
      : feed.nextCheckAt && feed.nextCheckAt > v.now
        ? tr('等待首次检查')
        : tr('正在检查公告…')
  return (
    <span role="status" className={feed.failed ? 'reset-warning' : undefined}>
      {message}
    </span>
  )
}

export function ResetSetting({ v }: { v: View }) {
  const [busy, wait] = useState(false)
  const feed = v.state.resetFeed
  return (
    <section className="pref-section">
      <div className="pref-list">
        <label className="pref-row">
          <span className="pref-label">
            {tr('Codex 临时重置提醒')}
            <small>{tr('关注 Tibo 的公开消息，仅提醒开启后新发布的重置消息。')}</small>
          </span>
          <input
            type="checkbox"
            role="switch"
            aria-label={tr('Codex 临时重置提醒')}
            checked={!!feed?.enabled}
            disabled={busy}
            onChange={async (e) => {
              wait(true)
              try {
                await v.act('reset-feed', { enabled: e.target.checked })
              } finally {
                wait(false)
              }
            }}
          />
        </label>
      </div>
      <p className="pref-note">
        {tr('仅在本机生效。开启后每 15 分钟最多查询一次第三方公告，不发送账号或用量。')}
      </p>
      <div className="pref-note reset-meta">
        <Credit />
        {feed?.enabled && <FeedStatus feed={feed} v={v} />}
      </div>
    </section>
  )
}

export function ResetNotice({ v, close }: { v: View; close?: () => void }) {
  const feed = v.state.resetFeed
  const [busy, wait] = useState(false)
  if (!feed?.enabled) return null
  const item = feed.latest
  return (
    <section className="reset-notice">
      <div className="reset-heading">
        <strong>{tr('Codex 临时重置提醒')}</strong>
        {item && (
          <span className={item.confirmed ? 'reset-confirmed' : 'reset-warning'}>
            {item.confirmed ? tr('重置已公告') : tr('重置尚未确认')}
          </span>
        )}
      </div>
      {item ? (
        <>
          <dl>
            <div>
              <dt>{tr('Tibo 发帖时间')}</dt>
              <dd>{v.ctx.when(item.announcedAt)}</dd>
            </div>
            <div>
              <dt>{tr('生效时间')}</dt>
              <dd>{item.effectiveAt ? v.ctx.when(item.effectiveAt) : tr('尚未公布')}</dd>
            </div>
          </dl>
          <p>{tr('公开消息不代表你的额度已重置。请在「账号与额度」核实。')}</p>
          <div className="reset-actions">
            <button
              type="button"
              className="btn"
              onClick={() => {
                close?.()
                v.go(7, 'accounts')
              }}
            >
              {tr('账号与额度')}
            </button>
            {feed.unread && (
              <button
                type="button"
                className="btn"
                disabled={busy}
                onClick={async () => {
                  wait(true)
                  try {
                    await v.act('reset-read', { id: item.id })
                  } finally {
                    wait(false)
                  }
                }}
              >
                {tr('标为已读')}
              </button>
            )}
            {isResetPost(item.id, item.url) && (
              <a href={item.url} target="_blank" rel="noreferrer">
                {tr('查看 Tibo 原帖')}
              </a>
            )}
          </div>
        </>
      ) : (
        feed.checkedAt && <p>{tr('暂无重置消息')}</p>
      )}
      <div className="reset-meta">
        <Credit />
        <FeedStatus feed={feed} v={v} />
      </div>
    </section>
  )
}
