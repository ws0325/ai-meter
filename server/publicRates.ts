import { type Price } from '../shared/types'
import { links } from '../shared/pricing'
import { fx } from './import'
import { hash } from './parse'
export async function getPublic(url: string) {
  const res = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(15000) })
  if (!res.ok) throw Error('公开数据请求失败')
  return res.text()
}
export async function fxToday() {
  const r = JSON.parse(await getPublic('https://api.frankfurter.dev/v1/latest?base=USD&symbols=CNY,MYR'))
  if (r.base !== 'USD') throw Error()
  return fx.parse({
    id: r.date,
    day: r.date,
    source: 'Frankfurter · ECB',
    CNY: r.rates.CNY,
    MYR: r.rates.MYR,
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

const sources = {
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
  for (const rate of sources[vendor].parse(data)) {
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

export async function official() {
  const date = new Date().toISOString().slice(0, 10)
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
