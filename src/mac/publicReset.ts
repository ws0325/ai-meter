import { isResetPost, type ResetEvent, type ResetFeedState } from '../../shared/resetFeed'

// The publisher encodes an inclusive end of day as 23:59:59.999.
// Display the boundary as “before 00:00” without moving the actual deadline.
export function displayDeadline(at: number) {
  return at % 60000 === 59999 ? at + 1 : at
}

/** The Mac clock follows public Tibo posts only. It never updates quota or grants credit. */
export function publicReset(feed: ResetFeedState | undefined, now: number) {
  const valid = (post?: ResetEvent) =>
    post?.confirmed && !post.banked && isResetPost(post.id, post.url) ? post : undefined
  if (!feed?.enabled) return { phase: 'off' } as const
  const prior = valid(feed.previous)
  const previous = prior && !prior.byTime ? prior : undefined
  const time = previous?.effectiveAt ?? previous?.observedAt ?? previous?.announcedAt
  const target = valid(feed.next) ?? valid(feed.schedule)
  const due = target?.effectiveAt
  const done = !!previous && !!time && time <= now
  const superseded =
    done &&
    (previous.id === target?.id ||
      (target?.byTime && (previous.announcedAt ?? 0) > (target.announcedAt ?? 0)))
  if (target && due && !superseded) {
    if (due > now) {
      const duration = due - (target.announcedAt ?? due)
      return {
        phase: 'countdown',
        target,
        due,
        lastResetAt: done && now - time < 86400000 ? time : undefined,
        left: duration > 0 ? (due - now) / duration : 0,
      } as const
    }
    // The clock can reach zero between checks. Never turn a deadline into a verified event.
    if (now - due < 86400000) return { phase: 'elapsed', target, time: due } as const
  }
  if (
    done &&
    now - time < 86400000 &&
    !(
      feed.latest &&
      !feed.latest.confirmed &&
      feed.latest.id !== previous.id &&
      (feed.latest.announcedAt ?? 0) > time
    )
  ) {
    const actual = previous.effectiveAt ?? previous.observedAt
    const planned = previous.scheduledAt ?? (superseded ? due : undefined)
    return {
      phase: 'confirmed',
      time,
      planned,
      observed: !previous.effectiveAt && !!previous.observedAt,
      delta: actual && planned ? actual - planned : undefined,
    } as const
  }
  return { phase: 'unknown' } as const
}
