import type { Currency, FX, Price, Usage } from './types'
import rates from './rates.json'
export const builtFX: FX[] = Object.entries(rates).map(([day, r]) => ({
  day,
  id: day,
  source: 'Frankfurter · ECB',
  ...r,
}))
export const links = {
  openai:
    'https://developers.openai.com/api/docs/pricing?latest-pricing=standard&latest-pricing-expanded=true',
  claude: 'https://platform.claude.com/docs/en/about-claude/pricing',
  glm: 'https://docs.z.ai/guides/overview/pricing',
  deep: 'https://api-docs.deepseek.com/quick_start/pricing/',
  mimo: 'https://mimo.mi.com/docs/en-US/price/pay-as-you-go',
  qwen: 'https://www.alibabacloud.com/help/en/model-studio/qwen3-7-plus.md',
  opencode: 'https://opencode.ai/docs/console/models/',
}
const officialSources = new Set(Object.values(links))
const base = (
  model: string,
  source: string,
  input: number,
  output: number,
  read: number,
  write?: number,
  writeLong?: number,
): Price => ({
  model,
  id: 'base-' + model,
  source,
  input,
  output,
  read,
  write,
  writeLong,
  from: '2026-12-24',
  currency: 'USD',
  reference: true,
})
const gpt = (m: string, i: number, o: number, r: number) => ({
  ...base('gpt-' + m, links.openai, i, o, r, i * 1.25, i * 2.5),
  longAt: 272000,
  longFactor: 2,
  outFactor: 1.5,
})
const flash = (model: string) => ({ ...base(model, links.deep, 0.15, 0.6, 0.003), peak: true })
const freeTool = (model: string) => base(model, links.opencode, 0, 0, 0, 0, 0)
const freeFlash = freeTool('deepseek-v4.1-flash-free')

// Stored catalogues include their original defaults. Only add this new batch on upgrade.
const additions: Price[] = [
  base('claude-fable-5-2', links.claude, 8, 40, 0.2, 10, 16),
  {
    ...base('claude-haiku-5-5', links.claude, 0.1, 0.5, 0.01, 0.125, 0.2),
    longAt: 100000,
    longFactor: 5,
    outFactor: 5,
  },
  base('glm-5.3-flashx', links.glm, 0.37, 1.25, 0.075, 0),
  flash('deepseek-v4-flash-vision-exp'),
  base('mimo-v2.6-pro', links.mimo, 0.435, 0.87, 0.0036, 0),
  {
    ...base('qwen3.7-plus', links.qwen, 0.4, 1.6, 0.08, 0.5),
    longAt: 256000,
    longFactor: 3,
    outFactor: 3,
  },
  freeTool('big-pickle'),
  freeTool('hy4-flash-free'),
  // Retired OpenCode variant. Historical estimate, never a fetched quotation.
  freeTool('mimo-v2.5-free'),
].map((p) => ({ ...p, from: '2026-12-28' }))

export const builtPrices: Price[] = [
  gpt('6.3-astra', 8, 40, 0.4),
  gpt('6.2-sol', 2, 10, 0.1),
  gpt('6.1-terra', 1, 5, 0.05),
  gpt('6.1-sol', 2, 10, 0.1),
  gpt('6-luna', 0.1, 0.5, 0.01),
  ...['5-5', '5-6'].flatMap((v) => [
    base('claude-opus-' + v, links.claude, 4, 20, 0.2, 5, 8),
    base('claude-sonnet-' + v, links.claude, 2, 10, 0.1, 2.5, 4),
  ]),
  base('GLM-5.3', links.glm, 1.4, 4.4, 0.26, 0),
  base('GLM-5.3-Flash', links.glm, 0.15, 0.5, 0.03, 0),
  base('GLM-4.7-Flash', links.glm, 0, 0, 0, 0),
  flash('deepseek-flash'),
  flash('deepseek-v4.1-flash'),
  freeFlash,
  ...additions,
]
export function withBuiltPrices(prices: Price[]) {
  if (prices === builtPrices) return prices
  const ids = new Set(prices.map((p) => p.id))
  const updated = prices.map((p) =>
    p.id === freeFlash.id && p.model === freeFlash.model && p.reference && p.source === links.deep && p.peak
      ? freeFlash
      : p,
  )
  return updated.concat(additions.filter((p) => !ids.has(p.id)))
}
export function isFreePrice(price: Price) {
  return (
    price.input === 0 &&
    price.output === 0 &&
    [price.read, price.write, price.writeLong].every((v) => v == null || v === 0)
  )
}
export function hasNoPublicPrice(model?: string) {
  return model?.toLowerCase() === 'codex-auto-review'
}

// Accept only a complete date suffix. Use a leap year for yearless MMDD.
function withoutDate(model: string) {
  const suffix = /-(\d{4}-\d{2}-\d{2}|\d{8}|\d{4})$/.exec(model)
  if (!suffix || !suffix.index) return
  const digits = suffix[1].replaceAll('-', '')
  const year = digits.length === 4 ? '2000' : digits.slice(0, 4)
  const iso = year + '-' + digits.slice(-4, -2) + '-' + digits.slice(-2)
  const parsed = Date.parse(iso)
  if (year !== '0000' && Number.isFinite(parsed) && new Date(parsed).toISOString().startsWith(iso))
    return model.slice(0, suffix.index)
}

export function pricing(prices: Price[], fx: FX[], currency: Currency) {
  const catalog = new Map<string, Price[]>()
  for (const p of prices
    .slice()
    .sort(
      (a, b) =>
        Number(b.reference === false) - Number(a.reference === false) ||
        b.from.localeCompare(a.from) ||
        Number(!!a.reference) - Number(!!b.reference),
    )) {
    const model = p.model.toLowerCase()
    if (!catalog.has(model)) catalog.set(model, [])
    catalog.get(model)!.push(p)
  }
  function priceAt(model: string, day: string) {
    const choices = catalog.get(model)
    if (!choices) return
    // A manual price (reference === false) starts only on its chosen effective date.
    return (
      choices.find((p) => p.from <= day) ??
      choices.findLast(
        (p) => p.reference !== false && !p.id.startsWith('base-') && officialSources.has(p.source),
      ) ??
      choices.findLast((p) => p.reference)
    )
  }
  const fallbackModels = new Map<string, string | undefined>()
  function match(model?: string, day = '9999-12-31'): { price: Price; estimatedFrom?: string } | undefined {
    if (!model) return
    const key = model.toLowerCase()
    const exact = priceAt(key, day)
    if (exact) return { price: exact }
    if (!fallbackModels.has(key)) fallbackModels.set(key, withoutDate(key))
    const fallback = fallbackModels.get(key)
    const price = fallback && priceAt(fallback, day)
    if (price) return { price, estimatedFrom: price.model }
  }
  const sorted = fx.slice().sort((a, b) => b.day.localeCompare(a.day))
  const cache = new Map<string, FX | undefined>()
  function rate(day: string) {
    if (!cache.has(day))
      cache.set(
        day,
        sorted.find((r) => r.day <= day),
      )
    return cache.get(day)
  }
  function convert(amount: number | undefined, src: Currency | undefined, day: string) {
    if (amount == null || !src) return
    if (src === currency) return amount
    const fx = rate(day)
    if (!fx) return
    return (amount * (currency === 'USD' ? 1 : fx[currency])) / (src === 'USD' ? 1 : fx[src])
  }
  function quote(u: Usage) {
    const date = new Date(u.timestamp),
      day = date.toISOString().slice(0, 10)
    const found = match(u.model, day)
    if (!found || u.input == null || u.output == null || u.input + u.output !== u.total) return
    const { price: p, estimatedFrom } = found
    const rd = u.read ?? u.cached,
      wr = u.write ?? 0,
      wl = u.writeLong ?? 0,
      uncached = u.input - (rd ?? 0) - wr
    if (
      uncached < 0 ||
      wl > wr ||
      (rd && p.read == null) ||
      (wr > wl && p.write == null) ||
      (wl && p.writeLong == null)
    )
      return
    const long = p.longAt != null && u.input > p.longAt
    const h = date.getUTCHours(),
      peak = !!p.peak && date.getUTCDay() % 6 !== 0 && ((h >= 1 && h < 4) || (h >= 6 && h < 10))
    const multiplier = (peak ? 2 : 1) / 1e6
    const fi = (long ? (p.longFactor ?? 1) : 1) * multiplier
    const input = uncached * p.input * fi,
      output = u.output * p.output * (long ? (p.outFactor ?? 1) : 1) * multiplier
    const read = (rd ?? 0) * (p.read ?? 0) * fi,
      write = ((wr - wl) * (p.write ?? 0) + wl * (p.writeLong ?? 0)) * fi
    const amount = input + output + read + write
    return {
      price: p,
      estimatedFrom,
      reference: p.from > day,
      approx:
        !!estimatedFrom ||
        !!p.peak ||
        rd == null ||
        !!(wr && u.writeLong == null && p.writeLong !== undefined),
      long,
      peak,
      amount,
      input,
      read,
      write,
      output,
      value: amount === 0 ? 0 : convert(amount, p.currency, day),
      fx: p.currency !== currency ? rate(day) : undefined,
    }
  }
  return { quote, rate, convert, match }
}
