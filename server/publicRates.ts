import { type FX, type Price } from '../shared/types'
import { builtFX, links } from '../shared/pricing'
import { day, fx } from './import'
import { hash } from './parse'
import type { Store } from './store'

export async function getPublic(url: string) {
  const res = await fetch(url, { cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(15000) })
  if (!res.ok) throw Error('公开数据请求失败')
  return res.text()
}

const frankfurter = 'https://api.frankfurter.dev/v2/rates?'
const quotes = 'base=USD&quotes=CNY,MYR'

// v2 can return the two currencies out of order, or with different publication
// dates. Never pair yesterday's MYR with today's CNY.
async function frankfurterRates(from?: string) {
  const range = from ? 'from=' + day.parse(from) + '&' : ''
  const rows = JSON.parse(await getPublic(frankfurter + range + quotes))
  if (!Array.isArray(rows)) throw Error('汇率数据无效')
  const pairs = new Map<string, Partial<Pick<FX, 'CNY' | 'MYR'>>>()
  for (const row of rows) {
    if (row?.base !== 'USD' || (row.quote !== 'CNY' && row.quote !== 'MYR')) continue
    const { date, quote, rate } = row
    if (!day.safeParse(date).success || (from && date < from)) continue
    const pair = pairs.get(date) ?? {}
    if (quote === 'CNY') pair.CNY = rate
    else pair.MYR = rate
    pairs.set(date, pair)
  }
  const out: FX[] = []
  const incomplete: string[] = []
  for (const [date, pair] of pairs) {
    const row = fx.safeParse({ id: date, day: date, source: 'Frankfurter', ...pair })
    if (row.success) out.push(row.data)
    else incomplete.push(date)
  }
  if (!out.length) throw Error('汇率数据无效')
  return { rates: out.sort((a, b) => a.day.localeCompare(b.day)), incomplete }
}

export async function fxToday(): Promise<FX> {
  try {
    return (await frankfurterRates()).rates.at(-1)!
  } catch {
    const r = JSON.parse(await getPublic('https://open.er-api.com/v6/latest/USD'))
    if (r?.result !== 'success' || r.base_code !== 'USD') throw Error('汇率数据无效')
    const time = Number.isSafeInteger(r.time_last_update_unix)
      ? r.time_last_update_unix * 1000
      : Date.parse(r.time_last_update_utc)
    const date = new Date(time).toISOString().slice(0, 10)
    return fx.parse({ id: date, day: date, source: 'ExchangeRate-API', CNY: r.rates?.CNY, MYR: r.rates?.MYR })
  }
}

type FxTrigger = 'auto-fx' | 'daily-fx' | 'update-fx'

// One service owns both native triggers and the manual button. An open
// while a download is running must not start another request or race its write.
export function createFxRefresh(store: Store, today: () => string, changed?: () => void) {
  let flight: ReturnType<typeof refreshFx> | undefined
  return (trigger: FxTrigger) =>
    (flight ??= refreshFx(store, today(), trigger)
      .then((result) => {
        if (result.changed) changed?.()
        return result
      })
      .finally(() => {
        flight = undefined
      }))
}

export async function refreshFx(store: Store, today: string, trigger: FxTrigger = 'update-fx') {
  const read = () => store.get('fx', builtFX)
  const latestDay = (rows: FX[]) =>
    rows.reduce((last, r) => (r.day <= today && r.day > last ? r.day : last), '')
  const saved = read()
  const last = latestDay(saved)
  const retry = store.get<string>('fxRetryFrom', '')
  let from = retry && retry < last ? retry : last
  // An imported or manually entered newer quote can hide older gaps. Only
  // check the daily series, not the legacy ECB holiday calendar. A complete
  // range establishes coverage even on dates without a published pair.
  const covered = store.get<string>(
    'fxCoveredThrough',
    builtFX.find((r) => r.source === 'Frankfurter')?.day ?? '',
  )
  const dates = saved
    .map((r) => r.day)
    .filter((d) => d >= covered && d <= from)
    .sort()
  for (let i = 1; i < dates.length; i++) {
    if (Date.parse(dates[i]) - Date.parse(dates[i - 1]) > 86400000) {
      from = dates[i - 1]
      break
    }
  }
  if (
    from === today &&
    (trigger === 'auto-fx' ||
      (trigger === 'daily-fx' && saved.some((r) => r.day === today && r.source === '手动')))
  )
    return { day: today, pending: false, changed: false }
  const backfill = !!from && from < today
  const [latest, history] = await Promise.all([
    fxToday().catch(() => undefined),
    backfill ? frankfurterRates(from).catch(() => undefined) : undefined,
  ])
  const incoming = new Map(history?.rates.filter((row) => row.day <= today).map((row) => [row.day, row]))
  if (latest && latest.day <= today && (latest.source === 'Frankfurter' || !incoming.has(latest.day)))
    incoming.set(latest.day, latest)
  if (!incoming.size) throw Error('未能获取汇率，请稍后重试。')

  // Re-read under the write lock. Manual edits made during either request win.
  return store.tx(() => {
    const current = read()
    const rows = current.filter((row) => row.source === '手动' || !incoming.has(row.day))
    const kept = new Set(rows.map((row) => row.day))
    for (const row of incoming.values()) if (!kept.has(row.day)) rows.push(row)
    const effective = latestDay(rows)
    // A successful latest quote must not strand a failed interval behind it.
    const pending =
      backfill &&
      effective > from &&
      (!history || history.incomplete.some((d) => d < effective && !incoming.has(d) && !kept.has(d)))
    if (pending || retry) store.set('fxRetryFrom', pending ? from : '')
    if (history && !pending && effective > covered) store.set('fxCoveredThrough', effective)
    const changed = JSON.stringify(rows) !== JSON.stringify(current)
    if (changed) store.set('fx', rows)
    return { day: effective, pending, changed }
  })
}

// Only the fixed public documentation URLs below are requested. Local model
// names never become search terms, paths, headers or query parameters.
type Rates = Omit<Price, 'source' | 'currency' | 'id' | 'from'>
function rows(data: string) {
  return data
    .split(/\r?\n/)
    .filter((line) => line.startsWith('|') && line.trimEnd().endsWith('|'))
    .map((line) =>
      line
        .split('|')
        .slice(1, -1)
        .map((s) => s.trim()),
    )
}
function usd(value: string) {
  return Number(value.match(/^\\?\$(\d+(?:\.\d+)?)(?:\s*\/\s*MTok)?(?:<sup>\d+<\/sup>)?$/)?.[1])
}
function valid(values: number[]) {
  return values.every((n) => n > 0 && n < 1000)
}

function openai(data: string): Rates[] {
  if (!data.includes('272,000')) return []
  // Later tables repeat the same model IDs for Fast and Batch.
  const standard = data.split('### Standard pricing data')[1] ?? data
  const out: Rates[] = []
  for (const [model, ...cells] of rows(standard.split(/^### /m)[0])) {
    if (!/^gpt-6(?:\.\d+)?-(astra|sol|terra|luna)$/.test(model) || cells.length !== 10) continue
    const values = cells.map(usd)
    const [input, output, read, write, writeLong, f, g, h, i, j] = values
    if (valid(values) && read * 2 === h && write * 2 === i && writeLong * 2 === j && input * 2 === f)
      out.push({
        model,
        input,
        output,
        read,
        write,
        writeLong,
        longAt: 272000,
        longFactor: 2,
        outFactor: g / output,
      })
  }
  return out
}

// Reject incomplete or inconsistent pairs instead of silently applying the
// short-context price to all requests. Rates are in the same order per tier.
function factors(low: number[], high: number[]) {
  const factor = Number((high[0] / low[0]).toFixed(8))
  if (!valid(low) || !valid(high) || factor <= 1 || !Number.isFinite(factor)) return
  if (low.some((value, i) => Math.abs(value * factor - high[i]) > 1e-9)) return
  return { longFactor: factor, outFactor: factor }
}

function claude(data: string): Rates[] {
  const out: Rates[] = []
  const tiers = new Map<string, { low?: number[]; high?: number[]; threshold: number }>()
  for (const [label, ...cells] of rows(data)) {
    const match = label.match(/^Claude (Opus|Sonnet|Fable|Haiku|Mythos) (\d+(?:\.\d+)?)(?: \((.+)\))?$/i)
    if (!match || cells.length !== 5) continue
    const model = 'claude-' + match[1].toLowerCase() + '-' + match[2].replace('.', '-')
    const values = cells.map(usd)
    const [input, write, writeLong, read, output] = values
    if (!valid(values) || read >= input || write <= input || writeLong < write || output <= writeLong)
      continue
    const note = match[3] ?? ''
    const level = note.match(/^for prompts (up to|over) ([\d,]+) tokens$/i)
    if (level) {
      const threshold = Number(level[2].replaceAll(',', ''))
      if (!Number.isSafeInteger(threshold) || threshold < 1) continue
      const pair = tiers.get(model) ?? { threshold }
      if (pair.threshold !== threshold) continue
      if (level[1].toLowerCase() === 'up to') pair.low = values
      else pair.high = values
      tiers.set(model, pair)
    } else if ((!note || note.includes('limited availability')) && model !== 'claude-haiku-5-5') {
      out.push({ model, input, output, read, write, writeLong })
    }
  }
  for (const [model, { low, high, threshold }] of tiers) {
    if (!low || !high) continue
    const multipliers = factors(low, high)
    if (!multipliers) continue
    const [input, write, writeLong, read, output] = low
    out.push({ model, input, output, read, write, writeLong, longAt: threshold, ...multipliers })
  }
  return out
}

function glm(data: string): Rates[] {
  const out: Rates[] = []
  for (const [label, ...cells] of rows(data)) {
    const model = label.toLowerCase()
    if (
      !/^glm-5\.\d+(-flashx?)?$/.test(model) ||
      cells.length !== 4 ||
      !/^(Limited-time )?Free$/.test(cells[2])
    )
      continue
    const [input, read, , output] = cells.map(usd)
    if (valid([input, read, output]) && read < input && output > input)
      out.push({ model, input, read, output, write: 0 })
  }
  return out
}

function deep(data: string): Rates[] {
  const table = rows(data)
  const models = table.find((r) => r[0] === 'MODEL')
  if (!models) return []
  const versions = table.find((r) => r[0] === 'MODEL VERSION')
  const out: Rates[] = []
  for (const [index, title] of models.entries()) {
    const model = title.replace(/\(\d+\)$/, '')
    if (model !== 'deepseek-flash' && model !== 'deepseek-v4-pro') continue
    const rates = (period: string) =>
      ['INPUT TOKENS / (CACHE MISS)', 'INPUT TOKENS / (CACHE HIT)', 'OUTPUT TOKENS'].map((key) =>
        usd(table.find((r) => r[1] === '1M ' + key && r[2] === period)?.[index] ?? ''),
      )
    const low = rates('OFF-PEAK'),
      high = rates('PEAK')
    const [input, read, output] = low
    if (
      !valid(low) ||
      !valid(high) ||
      read >= input ||
      output <= input ||
      !low.every((v, i) => v * 2 === high[i])
    )
      continue
    const price = { model, input, read, output, peak: true }
    out.push(price)
    if (model !== 'deepseek-flash') continue
    if (/^DeepSeek-V4\.1-Flash-\d{4}$/i.test(versions?.[index] ?? ''))
      out.push({ ...price, model: 'deepseek-v4.1-flash' })
    // These aliases require an explicit billing statement, never just a name prefix.
    const note = data.split('\n').find((line) => line.includes('billed at the Flash price'))
    for (const alias of ['deepseek-v4-flash', 'deepseek-v4-flash-vision-exp'])
      if (note?.includes('`' + alias + '`')) out.push({ ...price, model: alias })
  }
  return out
}

// Both MiMo and Model Studio publish HTML tables inside Markdown. Only read
// rows of text, without loading the document or executing anything in it.
function htmlRows(data: string) {
  return [...data.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map((row) =>
    [...row[1].matchAll(/<t[hd]\b[^>]*>([\s\S]*?)<\/t[hd]>/gi)].map((cell) =>
      cell[1].replace(/<[^>]+>|[`*]/g, '').trim(),
    ),
  )
}
function mimo(data: string): Rates[] {
  const section = data.split('### Overseas Pricing of the Model')[1]?.split('</table>')[0]
  if (!section) return []
  const [head, ...body] = htmlRows(section)
  if (head?.join('|') !== 'Inference Type|Model Name|Input (Cache Hit)|Input (Cache Miss)|Output') return []
  const write = /Cache Write:\s*Limited-time Free/i.test(data) ? 0 : undefined
  const out: Rates[] = []
  let realtime = false
  for (const row of body) {
    if (row.length === 5) realtime = row.shift() === 'Real-time API'
    const [model, ...cells] = row
    if (!realtime || !/^mimo-v\d+\.\d+-(?:pro|flash|pro-ultraspeed)$/.test(model) || cells.length !== 3)
      continue
    const [read, input, output] = cells.map(usd)
    if (valid([input, read, output]) && read < input && output > input)
      out.push({ model, input, read, output, write })
  }
  return out
}

function qwen(data: string): Rates[] {
  if (!/^# qwen3\.7-plus\s*$/m.test(data)) return []
  const section = data.split('Scope: International')[1]?.split(/Scope:|<\/Tab>/)[0]
  if (!section) return []
  function tier(label: string) {
    const table = section?.split('<Accordion title="' + label + '"')[1]?.split('</Accordion>')[0] ?? ''
    const [head, ...body] = htmlRows(table)
    if (head?.join('|') !== 'Billing Item|Price (USD)|Unit') return
    return ['Input', 'Output', 'Input(Implicit Cache)', 'Explicit Cache Creation'].map((key) =>
      Number(body.find(([item, , unit]) => item === key && unit === 'Per 1M tokens')?.[1]),
    )
  }
  const low = tier('Input<=256k'),
    high = tier('256k<Input<=1m')
  if (!low || !high) return []
  const multipliers = factors(low, high)
  if (!multipliers) return []
  const [input, output, read, write] = low
  return [
    { model: 'qwen3.7-plus', input, output, read, write, longAt: 256000, ...multipliers, reference: true },
  ]
}

function opencode(data: string): Rates[] {
  const [models, pricing] = data.split(/^## Pricing\s*$/m)
  if (!pricing) return []
  const ids = new Map(rows(models).map(([name, model]) => [name, model]))
  const out: Rates[] = []
  for (const [name, input, output, read, write] of rows(pricing)) {
    const model = ids.get(name)
    if (!model || !/^(big-pickle|[a-z0-9][a-z0-9.-]+-free)$/.test(model)) continue
    if (input === 'Free' && output === 'Free' && read === 'Free' && (write === '-' || write === 'Free'))
      out.push({ model, input: 0, read: 0, output: 0, write: 0, writeLong: 0 })
  }
  return out
}

// Google publishes per-model Standard, Batch and other tables on one page.
// Read only the paid text column of a Standard table with a documented model ID.
function google(data: string, from: string): Rates[] {
  const out: Rates[] = []
  for (const section of data.split(/^## /m)) {
    const model = section.match(/\[`(gemini-[a-z0-9.-]+)`\]\(\/docs\/models\/\1\)/)?.[1]
    const table = section.match(/^Standard\s*<table>([\s\S]*?)<\/table>/m)?.[1]
    if (!model || !table) continue
    const rows = Array.from(table.matchAll(/<tr>([\s\S]*?)<\/tr>/g), (row) =>
      Array.from(row[1].matchAll(/<t[hd]>([\s\S]*?)<\/t[hd]>/g), (c) => c[1].trim()),
    )
    if (rows[0]?.[2] !== 'Paid Tier, per 1M tokens in USD') continue
    const tier = (key: string) => {
      const cell = rows.find((r) => r[0]?.startsWith(key))?.[2]
      if (!cell) return
      const prices = cell
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line.startsWith('$') && !/storage price|\(audio\)/i.test(line))
      const value = (line: string) => Number(line.match(/^\$(\d+(?:\.\d+)?)(?=\s|,|$)/)?.[1])
      if (prices.length === 1 && !/prompts|through|starting/.test(prices[0])) return [value(prices[0])]
      if (prices.length !== 2) return
      const [a, b] = prices
      if (a.includes('prompts <= 200k') && b.includes('prompts > 200k')) return [value(a), value(b)]
      const ends = a.match(/through ([A-Za-z]+ \d+, \d{4})/)?.[1]
      const starts = b.match(/starting ([A-Za-z]+ \d+, \d{4})/)?.[1]
      if (ends && starts && Date.parse(starts + ' UTC') - Date.parse(ends + ' UTC') === 864e5)
        return [value(Date.parse(from) < Date.parse(starts + ' UTC') ? a : b)]
    }
    const i = tier('Input price'),
      o = tier('Output price'),
      r = tier('Context caching price')
    if (
      !i ||
      !o ||
      !r ||
      i.length !== o.length ||
      i.length !== r.length ||
      ![...i, ...o, ...r].every((n) => Number.isFinite(n) && n > 0)
    )
      continue
    const rate = { model, input: i[0], output: o[0], read: r[0] }
    if (i.length === 1) out.push(rate)
    else {
      const multiplier = factors([i[0], r[0]], [i[1], r[1]])
      if (multiplier && o[1] >= o[0])
        out.push({ ...rate, longAt: 200000, longFactor: multiplier.longFactor, outFactor: o[1] / o[0] })
    }
  }
  return out
}

const sources = {
  google: { name: 'Google', parse: google },
  openai: { name: 'OpenAI', parse: openai },
  claude: { name: 'Claude', parse: claude },
  glm: { name: 'Z.ai', parse: glm },
  deep: { name: 'DeepSeek', parse: deep },
  mimo: { name: 'Xiaomi MiMo', parse: mimo },
  qwen: { name: 'Alibaba Cloud', parse: qwen },
  opencode: { name: 'OpenCode', parse: opencode },
}
type Vendor = keyof typeof sources

export function parseTable(data: string, vendor: Vendor, from: string): Price[] {
  const found = new Map<string, Price>()
  for (const rate of sources[vendor].parse(data, from)) {
    if (found.has(rate.model)) continue
    found.set(rate.model, {
      ...rate,
      id: hash('official', from, rate.model),
      source: links[vendor],
      currency: 'USD',
      from,
    })
  }
  return [...found.values()]
}

export async function official(date = new Date().toISOString().slice(0, 10)) {
  const vendors = Object.keys(sources) as Vendor[]
  const results = await Promise.allSettled(
    vendors.map(async (vendor) => {
      const url = links[vendor].split('?')[0].replace(/\/$/, '')
      return parseTable(await getPublic(url.endsWith('.md') ? url : url + '.md'), vendor, date)
    }),
  )
  const prices: Price[] = [],
    failed: string[] = []
  results.forEach((result, index) => {
    if (result.status === 'fulfilled' && result.value.length) prices.push(...result.value)
    else failed.push(sources[vendors[index]].name)
  })
  return { prices, failed }
}
