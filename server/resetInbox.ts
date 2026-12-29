import type { AccountReading } from '../shared/types'
import type { ResetEvent, ResetProvider, ResetRecovery } from '../shared/resetFeed'
import type { Store } from './store'
import { hash } from './parse'

export function needsResetCheck(
  account: AccountReading | undefined,
  last: ResetEvent | undefined,
  now: number,
  includePersonal = true,
) {
  if (!account?.linked) return false
  if (includePersonal && account.windows.some((w) => w.reset > 0 && w.reset <= now)) return true
  const at = last?.effectiveAt ?? last?.observedAt ?? last?.announcedAt
  return !!(last?.confirmed && !last.banked && !last.byTime && at && at <= now && at > account.checked)
}

// Local only. Keep just the most recent unread change per quota window.
// A later verification can change the numbers without replaying a dismissed event.
export function resetInbox(store: Pick<Store, 'get' | 'set'>) {
  type Entry = { key: string; at: number; eventId: string; account?: string; notice?: ResetRecovery }
  const load = () => store.get<Entry[]>('resetInbox-v1', [])
  const save = (items: Entry[]) => store.set('resetInbox-v1', items)
  function observe(
    provider: ResetProvider,
    old: AccountReading | undefined,
    current: AccountReading,
    manual = false,
    previousId = 'default',
    currentId = previousId,
  ) {
    // A change in the dashboard's default account is never a recovery,
    // even for older snapshots whose windows share the same unsalted id.
    if (previousId !== currentId) return
    if (!old?.linked || !current.linked || !current.verified) return
    const items = load()
    let changed = false
    for (const w of current.windows) {
      const prior = old.windows.find(
        (p) => p.id === w.id && p.minutes === w.minutes && p.account === w.account,
      )
      if (
        !prior ||
        prior.origin !== '账号' ||
        w.origin !== '账号' ||
        prior.percent <= 0 ||
        w.reset <= current.checked
      )
        continue
      const advanced = w.reset > prior.reset
      if (!advanced && !(w.reset === prior.reset && prior.percent - w.percent >= 5)) continue
      const key = hash(
        currentId === 'default' ? provider : provider + ':' + currentId,
        w.id,
        String(w.minutes),
      )
      const at = current.checked
      const index = items.findIndex((e) => e.key === key)
      // Retrying a check changes its timestamp, not the observed transition.
      // A second drop in the same window gets a new pre-drop reading.
      const eventId = hash(key, String(w.reset), advanced ? 'cycle' : String(prior.at))
      if (index >= 0 && (items[index].at >= at || items[index].eventId === eventId)) continue
      const notice = {
        provider,
        id: eventId,
        minutes: w.minutes,
        before: prior.percent,
        after: w.percent,
        manual,
      }
      const entry = { key, at, eventId, account: currentId, notice }
      if (index < 0) items.push(entry)
      else items[index] = entry
      changed = true
    }
    if (changed) save(items)
  }
  function list() {
    const pools = store.get<Partial<Record<ResetProvider, { primaryId: string }>>>('accountProfiles', {})
    return load().flatMap((e) =>
      e.notice && (e.account ?? 'default') === (pools[e.notice.provider]?.primaryId ?? 'default')
        ? [e.notice]
        : [],
    )
  }
  function ack(ids: string[]) {
    const items = load()
    for (const e of items) if (e.notice && ids.includes(e.notice.id)) delete e.notice
    save(items)
  }
  return { observe, list, ack }
}
