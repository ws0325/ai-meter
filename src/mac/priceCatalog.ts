import { hasNoPublicPrice, pricing } from '../../shared/pricing'
import { displayModel } from '../../shared/modelNames'
import type { Price, Usage } from '../../shared/types'

export type CatalogRow = { history?: Price[] } & (
  | { kind: 'missing' | 'unpublished'; model: string; from: string }
  | { kind: 'estimate' | 'translated' | 'version'; model: string; price: Price }
)

type RecordSummary = Pick<Usage, 'model' | 'modelLabel' | 'timestamp'> & Partial<Pick<Usage, 'total'>>

// Missing token splits or FX can prevent a quote even when the model has a
// rate. Look up today's effective model price, independently of cost coverage.
export function priceCatalog(
  events: RecordSummary[],
  prices: Price[],
  today = new Date().toISOString().slice(0, 10),
) {
  const { match } = pricing(prices, [], 'USD')
  type Match = ReturnType<typeof match>
  const resolved = new Map<string, Match>()
  const usage = new Map<string, { model: string; at: number; total: number; found: Match }>()
  const usedNames = new Set<string>()
  for (const { model: recorded, modelLabel, timestamp, total = 0 } of events) {
    const model = recorded || modelLabel
    if (!model) continue
    // One internal ID may represent multiple public models over time. Never
    // let one reply's label price a different reply that has no label.
    const name = model.toLowerCase()
    usedNames.add(name)
    const lookup = (recorded?.toLowerCase() ?? '') + '\0' + (modelLabel ?? '')
    if (!resolved.has(lookup)) resolved.set(lookup, match(recorded, today, modelLabel))
    const found = resolved.get(lookup)
    const key = name + '\0' + (found?.price.id ?? '')
    const old = usage.get(key)
    if (old) {
      old.at = Math.min(old.at, timestamp)
      old.total += total
    } else usage.set(key, { model, at: timestamp, total, found })
  }
  const versions = new Map<string, Price[]>()
  for (const price of prices) {
    const key = price.model.toLowerCase()
    const group = versions.get(key)
    if (group) group.push(price)
    else versions.set(key, [price])
  }
  function row(model: string, from: string, found: Match): CatalogRow {
    const kind = found?.translated ? 'translated' : found?.estimatedFrom ? 'estimate' : 'version'
    const current: CatalogRow = found
      ? { kind, model, price: found.price }
      : { kind: hasNoPublicPrice(model) ? 'unpublished' : 'missing', model, from }
    const key = model.toLowerCase()
    const history = versions.get(key)?.filter((p) => p !== found?.price) ?? []
    // If an alias was the only way this price was used, keep the public
    // price history with it instead of labelling the whole group unused.
    const applied = found?.price.model.toLowerCase()
    if (applied && applied !== key && !usedNames.has(applied)) {
      usedNames.add(applied)
      history.push(...(versions.get(applied) ?? []).filter((p) => p !== found?.price))
    }
    if (history.length) current.history = history.sort((a, b) => b.from.localeCompare(a.from))
    return current
  }
  const missing: CatalogRow[] = []
  const used: CatalogRow[] = []
  let priced = 0
  for (const { model, at, found } of [...usage.values()].sort((a, b) => b.total - a.total)) {
    const current = row(model, new Date(at).toISOString().slice(0, 10), found)
    if (current.kind === 'missing') missing.push(current)
    else {
      if ('price' in current) priced++
      used.push(current)
    }
  }
  const unused: CatalogRow[] = []
  for (const [key, group] of versions) {
    if (!usedNames.has(key)) unused.push(row(group[0].model, today, match(group[0].model, today)))
  }
  return { rows: [...missing, ...used], unused, missing: missing.length, priced }
}

export function searchCatalog(catalog: ReturnType<typeof priceCatalog>, search: string) {
  const term = search.trim().toLowerCase()
  if (!term) return catalog
  const includes = (value: string) => value.toLowerCase().includes(term)
  const matches = (p: Price) =>
    includes(p.model) ||
    includes(p.from) ||
    includes(p.source) ||
    includes(p.currency) ||
    [p.input, p.output, p.read, p.write, p.writeLong, p.longAt, p.longFactor, p.outFactor].some(
      (v) => v != null && String(v).includes(term),
    )
  const keep = (row: CatalogRow) =>
    includes(row.model) ||
    includes(displayModel(row.model)) ||
    ('price' in row && matches(row.price)) ||
    row.history?.some(matches)
  // Return entire groups so searches never change the effective version.
  return { ...catalog, rows: catalog.rows.filter(keep), unused: catalog.unused.filter(keep) }
}
