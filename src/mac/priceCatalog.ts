import { hasNoPublicPrice, pricing } from '../../shared/pricing'
import type { Price, Usage } from '../../shared/types'

export type CatalogRow = { history?: Price[] } & (
  | { kind: 'missing' | 'unpublished'; model: string; from: string }
  | { kind: 'estimate' | 'version'; model: string; price: Price }
)

type RecordSummary = Pick<Usage, 'model' | 'timestamp'> & Partial<Pick<Usage, 'total'>>

// Missing token splits or FX can prevent a quote even when the model has a
// rate. Look up today's effective model price, independently of cost coverage.
export function priceCatalog(
  events: RecordSummary[],
  prices: Price[],
  today = new Date().toISOString().slice(0, 10),
) {
  const usage = new Map<string, { model: string; at: number; total: number }>()
  for (const { model, timestamp, total = 0 } of events) {
    if (!model) continue
    const key = model.toLowerCase()
    const old = usage.get(key)
    if (old) {
      old.at = Math.min(old.at, timestamp)
      old.total += total
    } else usage.set(key, { model, at: timestamp, total })
  }
  const versions = new Map<string, Price[]>()
  for (const price of prices) {
    const key = price.model.toLowerCase()
    const group = versions.get(key)
    if (group) group.push(price)
    else versions.set(key, [price])
  }
  const { match } = pricing(prices, [], 'USD')
  function row(key: string, model: string, from: string): CatalogRow {
    const found = match(model, today)
    const current: CatalogRow = found
      ? { kind: found.estimatedFrom ? 'estimate' : 'version', model, price: found.price }
      : { kind: hasNoPublicPrice(model) ? 'unpublished' : 'missing', model, from }
    const history = versions.get(key)?.filter((p) => p !== found?.price)
    if (history?.length) current.history = history.sort((a, b) => b.from.localeCompare(a.from))
    return current
  }
  const missing: CatalogRow[] = []
  const used: CatalogRow[] = []
  let priced = 0
  for (const [key, { model, at }] of [...usage].sort((a, b) => b[1].total - a[1].total)) {
    const current = row(key, model, new Date(at).toISOString().slice(0, 10))
    if (current.kind === 'missing') missing.push(current)
    else {
      if ('price' in current) priced++
      used.push(current)
    }
  }
  const unused: CatalogRow[] = []
  for (const [key, group] of versions) {
    if (!usage.has(key)) unused.push(row(key, group[0].model, today))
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
    includes(row.model) || ('price' in row && matches(row.price)) || row.history?.some(matches)
  // Return entire groups so searches never change the effective version.
  return { ...catalog, rows: catalog.rows.filter(keep), unused: catalog.unused.filter(keep) }
}
