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
}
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
  ...['deepseek-flash', 'deepseek-v4.1-flash', 'deepseek-v4.1-flash-free'].map((m) => ({
    ...base(m, links.deep, 0.15, 0.6, 0.003),
    peak: true,
  })),
]
export function pricing(prices: Price[], fx: FX[], currency: Currency) {
  const catalog = new Map<string, Price[]>()
  for (const p of prices
    .slice()
    .sort((a, b) => b.from.localeCompare(a.from) || Number(!!a.reference) - Number(!!b.reference))) {
    const model = p.model.toLowerCase()
    if (!catalog.has(model)) catalog.set(model, [])
    catalog.get(model)!.push(p)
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
    const choices = catalog.get(u.model?.toLowerCase() || '') || []
    const p = choices.find((x) => x.from <= day) ?? choices.findLast((x) => x.reference)
    if (!p || u.input == null || u.output == null || u.input + u.output !== u.total) return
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
      reference: p.from > day,
      approx: !!p.peak || rd == null || !!(wr && u.writeLong == null && p.writeLong !== undefined),
      long,
      peak,
      amount,
      input,
      read,
      write,
      output,
      value: convert(amount, p.currency, day),
      fx: p.currency !== currency ? rate(day) : undefined,
    }
  }
  return { quote, rate, convert }
}
