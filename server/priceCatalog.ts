import { catalogUrl } from '../shared/pricing'
import type { Price } from '../shared/types'

// Only read the manufacturers' own entries. Resellers can quote different rates.
const makers = [
  'openai',
  'anthropic',
  'google',
  'zai',
  'alibaba',
  'moonshotai',
  'deepseek',
  'xai',
  'mistral',
  'minimax',
  'xiaomi',
]
const rate = (x: unknown) =>
  typeof x === 'number' && Number.isFinite(x) && x >= 0 && x < 10000 ? x : undefined
function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
}

export function parseCatalog(data: unknown, from: string): Price[] {
  const out = new Map<string, Price>()
  const providers = record(data)
  for (const maker of makers) {
    const models = record(record(providers[maker]).models)
    for (const [id, entry] of Object.entries(models)) {
      const model = id.toLowerCase()
      // Keep both the ID and the model within the backup schema's 180 characters.
      if (!/^[a-z0-9][a-z0-9._:-]{0,171}$/.test(model) || out.has(model)) continue
      const cost = record(record(entry).cost)
      const input = rate(cost.input),
        output = rate(cost.output)
      // A listed zero may mean unknown. Only an official page may say free.
      if (!input || !output) continue
      const price: Price = {
        id: 'catalog-' + model,
        model,
        from,
        currency: 'USD',
        source: catalogUrl,
        input,
        output,
        reference: true,
        read: rate(cost.cache_read),
        write: rate(cost.cache_write),
      }
      if (cost.tiers != null) {
        if (!Array.isArray(cost.tiers)) continue
        const tiers = cost.tiers.filter((t) => t?.tier?.type === 'context')
        // The pricing engine can represent one context threshold, with input
        // and its cache rates sharing the same multiplier.
        if (tiers.length > 1) continue
        const tier = tiers[0]
        if (tier) {
          const size = tier.tier.size,
            high = rate(tier.input),
            highOut = rate(tier.output)
          if (!Number.isSafeInteger(size) || size <= 0 || !high || !highOut) continue
          const factor = high / input,
            outFactor = highOut / output
          if (!(factor > 0 && factor <= 1e12 && outFactor > 0 && outFactor <= 1e12)) continue
          const consistent = (base: number | undefined, next: unknown) =>
            next == null ||
            (base != null && rate(next) != null && Math.abs(base * factor - Number(next)) < 1e-9)
          if (!consistent(price.read, tier.cache_read) || !consistent(price.write, tier.cache_write)) continue
          Object.assign(price, { longAt: size, longFactor: factor, outFactor })
        }
      }
      out.set(model, price)
    }
  }
  return [...out.values()]
}

const limit = 20 * 1024 * 1024

/** Count decoded bytes too. A compressed or chunked body can exceed its Content-Length. */
async function readCatalog(res: Response) {
  if (!res.body) throw Error('Empty catalogue')
  const reader = res.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  if (Number(res.headers.get('content-length')) <= limit) {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) return JSON.parse(Buffer.concat(chunks, size).toString('utf8'))
      size += value.byteLength
      if (size > limit) break
      chunks.push(value)
    }
  }
  await reader.cancel()
  throw Error('Oversized catalogue')
}

// The URL is constant. The only conditional header comes from this file's ETag.
// The caller shares one time limit with an unconditional retry after an invalid 304.
export async function downloadCatalog(from: string, etag: string | undefined, signal: AbortSignal) {
  const res = await fetch(catalogUrl, {
    cache: 'no-store',
    credentials: 'omit',
    redirect: 'error',
    headers: etag ? { 'If-None-Match': etag } : undefined,
    signal,
  })
  if (res.status === 304 && etag) return
  if (res.status !== 200) {
    await res.body?.cancel()
    throw Error('Catalogue unavailable')
  }
  const prices = parseCatalog(await readCatalog(res), from)
  if (!prices.length) throw Error('Invalid catalogue')
  return { prices, etag: res.headers.get('etag') }
}
