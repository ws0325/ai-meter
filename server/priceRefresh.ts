import { builtPrices, hasNoPublicPrice, isCatalogPrice, pricing, withBuiltPrices } from '../shared/pricing'
import type { Price } from '../shared/types'
import { hash } from './parse'
import { downloadCatalog } from './priceCatalog'
import { mergePrices } from './priceUpdates'
import { official } from './publicRates'
import type { Store } from './store'

const hour = 3600_000
type Schedule = { success?: number; retry?: boolean; scan?: number; day?: string; tried?: string[] }
type Cache = { etag: string; digest: string }
type Trigger = 'auto' | 'scan' | 'manual'
type Options = { now?: () => number; changed?: () => void; fetchOfficial?: typeof official }

function prices(store: Store) {
  return withBuiltPrices(store.get('prices', builtPrices))
}

// Track each spelling and label once. The earliest UTC use matters for a manual
// price with a later start. Rescans and peer corrections change the view epoch.
function modelIndex(store: Store) {
  const models = new Map<string, { name: string; label?: string; at: number }>()
  let version = -1,
    epoch = ''
  function update() {
    const latest = store.version(),
      stamp = store.viewEpoch()
    if (stamp === epoch && latest === version) return false
    if (stamp !== epoch || latest < version) {
      models.clear()
      version = 0
    }
    for (const u of store.visible(Math.max(0, version))) {
      const name = u.model?.trim().toLowerCase() ?? ''
      if ((!name && !u.modelLabel) || !u.total || hasNoPublicPrice(name)) continue
      const key = JSON.stringify([name, u.modelLabel])
      const old = models.get(key)
      if (!old || old.at > u.timestamp) models.set(key, { name, label: u.modelLabel, at: u.timestamp })
    }
    epoch = stamp
    version = latest
    return true
  }
  function missing(rows: Price[]) {
    const ctx = pricing(rows, [], 'USD')
    const gaps: string[] = []
    for (const [key, { name, label, at }] of models) {
      const day = new Date(at).toISOString().slice(0, 10)
      if (!ctx.match(name, day, label)) gaps.push(hash(key))
    }
    return gaps
  }
  return { update, missing }
}

function digest(rows: Price[]) {
  // Include edited records that occupy a catalogue ID. If a user later
  // removes one, a conditional response cannot reproduce the original row.
  const cached = rows.filter((p) => p.id.startsWith('catalog-'))
  return cached.length ? hash(cached) : undefined
}

async function refreshCatalog(store: Store, date: string, current: Price[]) {
  const cache = store.get<Cache | null>('priceCatalog', null)
  const etag = cache && cache.digest === digest(current) ? cache.etag : undefined
  const signal = AbortSignal.timeout(15_000)
  let fresh = await downloadCatalog(date, etag, signal)
  // A deletion, restore or manual edit may invalidate the cached representation
  // while the request is in flight. A 304 cannot recreate missing prices.
  if (!fresh && cache?.digest !== digest(prices(store)))
    fresh = await downloadCatalog(date, undefined, signal)
  if (!fresh) return { prices: [], updated: 0 }
  const { prices: incoming, etag: next } = fresh
  const merged = store.tx(() => {
    const result = mergePrices(prices(store), incoming)
    if (result.updated) store.set('prices', result.prices)
    const saved = digest(result.prices)
    store.set('priceCatalog', next && saved ? { etag: next, digest: saved } : null)
    return result
  })
  return { prices: incoming, updated: merged.updated }
}

export function createPriceRefresh(
  store: Store,
  { now = Date.now, changed, fetchOfficial = official }: Options = {},
) {
  const models = modelIndex(store)
  const today = (at: number) =>
    new Intl.DateTimeFormat('sv-SE', { timeZone: store.get<{ zone?: string }>('prefs', {}).zone }).format(at)
  let flight: ReturnType<typeof run> | undefined
  let pending: NodeJS.Timeout | undefined

  async function run(start: number, schedule: Schedule) {
    const date = new Date(start).toISOString().slice(0, 10)
    const { prices: fetched, failed } = await fetchOfficial(date)
    // Commit the official results before trying the optional second source.
    // Each write sees any manual edits made during its own request.
    const merged = store.tx(() => {
      const result = mergePrices(prices(store), fetched)
      if (result.updated) store.set('prices', result.prices)
      return result
    })
    let updated = merged.updated
    let checkedCatalog = false
    const checked = new Set(fetched.map((p) => p.model.toLowerCase()))
    models.update()
    // A previous catalogue price can be revalidated, but never download the
    // catalogue if official, built-in and manual prices cover the entire ledger.
    if (models.missing(merged.prices.filter((p) => !isCatalogPrice(p))).length) {
      if (updated) changed?.()
      try {
        const catalog = await refreshCatalog(store, date, merged.prices)
        for (const p of catalog.prices) checked.add(p.model.toLowerCase())
        updated += catalog.updated
        checkedCatalog = true
      } catch {
        failed.push('models.dev')
      }
    }

    const end = now(),
      day = today(end)
    const tried = new Set(schedule.day === day ? schedule.tried : [])
    if (checkedCatalog && !failed.length) {
      // Include concurrent scans only if this request also checked the fallback.
      models.update()
      for (const id of models.missing(prices(store))) tried.add(id)
    }
    store.set('priceRefresh', {
      success: failed.length ? schedule.success : end,
      retry: !!failed.length,
      scan: schedule.scan,
      day,
      tried: [...tried],
    } satisfies Schedule)
    return { checked: checked.size, updated, failed }
  }

  const idle = () => Promise.resolve({ checked: 0, updated: 0, failed: [] as string[] })
  function refresh(trigger: Trigger) {
    if (flight) return flight
    const start = now()
    const schedule = store.get<Schedule>('priceRefresh', {})
    if (trigger === 'auto' && !schedule.retry && schedule.success != null) {
      const age = start - schedule.success
      if (age >= 0 && age <= 24 * hour) return idle()
    }
    if (trigger === 'scan') {
      const updated = models.update()
      if (!updated && !pending && (!schedule.retry || start - (schedule.scan ?? -Infinity) < hour))
        return idle()
      const tried = new Set(schedule.day === today(start) ? schedule.tried : [])
      if (!models.missing(prices(store)).some((id) => !tried.has(id))) {
        if (pending) {
          clearTimeout(pending)
          pending = undefined
          changed?.()
        }
        return idle()
      }
      // Do not lose the second new model when no log changes follow it.
      const age = start - (schedule.scan ?? -Infinity)
      if (age >= 0 && age < hour) {
        const queued = !!pending
        clearTimeout(pending)
        pending = setTimeout(() => void refresh('scan').catch(() => {}), hour - age).unref()
        if (!queued) changed?.()
        return idle()
      }
      schedule.scan = start
      store.set('priceRefresh', schedule)
    }
    clearTimeout(pending)
    pending = undefined
    flight = run(start, schedule).finally(() => {
      flight = undefined
      changed?.()
    })
    changed?.()
    return flight
  }
  return { refresh, state: () => ({ running: !!flight, due: !!pending }) }
}
