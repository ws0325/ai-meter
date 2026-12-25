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
export function parseTable(data: string, vendor: 'openai' | 'claude' | 'glm', from: string) {
  const found = new Map<string, Price>()
  for (const row of data.split('\n')) {
    if (!row.startsWith('|')) continue
    const [label, ...cells] = row
      .split('|')
      .slice(1, -1)
      .map((v) => v.trim())
    const model = label
      .toLowerCase()
      .replaceAll(' ', '-')
      .replace(/^(claude-\w+-\d+)\./, '$1-')
    if (!model || found.has(model)) continue
    const [a, b, c, d, e, f, g, h, i, j] = cells.map((s) => Number(s.match(/\$([0-9]+(?:\.[0-9]+)?)/)?.[1]))
    const p = {
      model,
      id: hash('official', from, model),
      currency: 'USD' as const,
      source: links[vendor],
      from,
      input: a,
    }
    if (
      vendor === 'openai' &&
      /^gpt-6[.\d]*-(astra|sol|terra|luna)$/.test(model) &&
      cells.length === 10 &&
      data.includes('272,000') &&
      [a, b, c, d, e, f, g, h, i, j].every((x) => x > 0 && x < 1000) &&
      c * 2 === h &&
      d * 2 === i &&
      e * 2 === j &&
      a * 2 === f
    )
      found.set(model, {
        ...p,
        output: b,
        read: c,
        write: d,
        writeLong: e,
        longAt: 272000,
        longFactor: 2,
        outFactor: g / b,
      })
    if (
      vendor === 'claude' &&
      /^claude-(opus|sonnet)-5(-\d+)?$/.test(model) &&
      cells.length === 5 &&
      [a, b, c, d, e].every((x) => x > 0 && x < 1000) &&
      d < a &&
      b > a &&
      e > c
    )
      found.set(model, { ...p, output: e, read: d, write: b, writeLong: c })
    if (
      vendor === 'glm' &&
      /^glm-5\.\d+(-flashx?)?$/.test(model) &&
      cells.length === 4 &&
      cells[2].includes('Free') &&
      [a, b, d].every((x) => x > 0 && x < 1000) &&
      b < a &&
      d > a
    )
      found.set(model, { ...p, output: d, read: b, write: 0 })
  }
  return [...found.values()]
}
export async function official() {
  const date = new Date().toISOString().slice(0, 10)
  const results = await Promise.allSettled(
    (['openai', 'claude', 'glm'] as const).map(async (k) =>
      parseTable(await getPublic(links[k].split('?')[0] + '.md'), k, date),
    ),
  )
  const prices = results.flatMap((x) => (x.status === 'fulfilled' ? x.value : []))
  if (!prices.length) throw Error('未能验证公开价目表，保留了本地价格')
  return prices
}
