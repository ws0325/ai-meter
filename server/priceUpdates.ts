import { randomUUID } from 'node:crypto'
import type { Price } from '../shared/types'

// Missing cache rates are different from free cache rates. An omitted peak
// flag, on the other hand, means exactly the same thing as peak: false.
function sameRate(a: Price, b: Price) {
  return (
    a.currency === b.currency &&
    a.source === b.source &&
    a.input === b.input &&
    a.output === b.output &&
    a.read === b.read &&
    a.write === b.write &&
    a.writeLong === b.writeLong &&
    a.longAt === b.longAt &&
    a.longFactor === b.longFactor &&
    a.outFactor === b.outFactor &&
    !!a.peak === !!b.peak
  )
}

export function mergePrices(old: Price[], fresh: Price[]) {
  const byID = new Map(old.map((p) => [p.id, p]))
  const newest = new Map<string, Price>()
  for (const p of old) {
    // Only compare fetched versions. The international Qwen quote is a
    // reference too, but unlike built-ins it was fetched from the vendor.
    if (p.reference === false || p.id.startsWith('base-')) continue
    const key = p.model.toLowerCase()
    const latest = newest.get(key)
    // Same-day corrections are prepended. The first tie wins, as in pricing().
    if (!latest || p.from > latest.from) newest.set(key, p)
  }
  const checked = new Map(fresh.map((p) => [p.model.toLowerCase(), p]))
  const updates: Price[] = []
  for (const [key, price] of checked) {
    const latest = newest.get(key)
    if (latest && sameRate(latest, price)) continue
    // Public IDs contain only model and day. Keep earlier versions even if
    // the vendor corrects the price twice on the same day.
    const existing = byID.get(price.id)
    if (existing?.reference === false) continue
    updates.push(existing ? { ...price, id: randomUUID() } : price)
  }
  return {
    checked: checked.size,
    updated: updates.length,
    prices: updates.length ? [...updates, ...old] : old,
  }
}
