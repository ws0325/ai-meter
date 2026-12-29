import assert from 'node:assert/strict'
import test from 'node:test'
import { official, parseTable } from '../server/publicRates'

const date = '2026-12-28'
const low = '| Claude Haiku 5.5 (for prompts up to 100,000 tokens) | $0.10 | $0.125 | $0.20 | $0.01 | $0.50 |'
const high = '| Claude Haiku 5.5 (for prompts over 100,000 tokens) | $0.50 | $0.625 | $1 | $0.05 | $2.50 |'
const fable =
  '| Claude Fable 5.2 | $8 / MTok | $10 / MTok | $16 / MTok | $0.20 / MTok<sup>1</sup> | $40 / MTok |'

test('Claude 解析 Fable、Mythos 与带括号的 Haiku 双档，不用残缺报价覆盖旧表', () => {
  const mythos = fable.replace('Fable 5.2', 'Mythos 5.2 ([limited availability](https://example.test))')
  const prices = parseTable([fable, mythos, high, low].join('\n'), 'claude', date)
  assert.deepEqual(prices.map((p) => p.model).sort(), [
    'claude-fable-5-2',
    'claude-haiku-5-5',
    'claude-mythos-5-2',
  ])
  for (const p of prices.filter((p) => !p.model.includes('haiku'))) {
    assert.deepEqual([p.input, p.write, p.writeLong, p.read, p.output], [8, 10, 16, 0.2, 40])
  }
  const p = prices.find((x) => x.model === 'claude-haiku-5-5')!
  assert.deepEqual(
    [p.input, p.write, p.writeLong, p.read, p.output, p.longAt, p.longFactor, p.outFactor],
    [0.1, 0.125, 0.2, 0.01, 0.5, 100000, 5, 5],
  )
  for (const data of [
    high,
    low,
    low + '\n' + high.replace('100,000', '200,000'),
    low + '\n' + high.replace('$1 ', '$0.9 '),
  ]) {
    assert.deepEqual(parseTable(data, 'claude', date), [])
  }
})

test('OpenAI 标准价格表缺行时不能把加速模式当作标准报价', () => {
  const other = '| gpt-6.2-sol | $4 | $20 | $0.2 | $5 | $10 | $8 | $30 | $0.4 | $10 | $20 |'
  assert.deepEqual(
    parseTable('272,000\n### Standard pricing data\n### Fast pricing data\n' + other, 'openai', date),
    [],
  )
})

const deep = [
  '| MODEL | MODEL | MODEL | deepseek-v4-pro | deepseek-flash(1) |',
  '| MODEL VERSION | MODEL VERSION | MODEL VERSION | DeepSeek-V4-Pro-0813 | DeepSeek-V4.1-Flash-1214 |',
  ...[
    ['INPUT TOKENS / (CACHE HIT)', 0.003],
    ['INPUT TOKENS / (CACHE MISS)', 0.15],
    ['OUTPUT TOKENS', 0.6],
  ].flatMap(([label, price]) =>
    ['OFF-PEAK', 'PEAK'].map(
      (tier, i) => '| PRICING(2) | 1M ' + label + ' | ' + tier + ' | $9 | $' + Number(price) * (i + 1) + ' |',
    ),
  ),
  'The legacy names `deepseek-v4-flash` and `deepseek-v4-flash-vision-exp` are billed at the Flash price.',
].join('\n')
test('DeepSeek 按精确列名和官网说明匹配旧名，逐项检查峰时倍率', () => {
  const rows = parseTable(deep, 'deep', date)
  const p = rows.find((r) => r.model === 'deepseek-v4-flash-vision-exp')
  assert.ok(p)
  assert.deepEqual([p.input, p.read, p.output, p.peak], [0.15, 0.003, 0.6, true])
  assert.ok(rows.some((r) => r.model === 'deepseek-v4.1-flash'))
  assert.ok(!rows.some((r) => r.model.endsWith('-1017')))
  assert.deepEqual(parseTable(deep.replace('$0.006', '$0.004'), 'deep', date), [])
  assert.ok(
    !parseTable(deep.split('\n').slice(0, -1).join('\n'), 'deep', date).some((r) =>
      r.model.includes('vision'),
    ),
  )
})

const tr = (...cells: string[]) =>
  '<tr>' + cells.map((s) => '<td><span>' + s + '</span></td>').join('') + '</tr>'
const mimo = [
  'Cache Write: Limited-time Free',
  '### Domestic Pricing of the Model',
  tr('Real-time API', 'mimo-v2.6-pro', '¥1', '¥2', '¥3'),
  '### Overseas Pricing of the Model',
  '<table>',
  tr('Inference Type', 'Model Name', 'Input (Cache Hit)', 'Input (Cache Miss)', 'Output'),
  tr('**Real-time API**', '`mimo-v2.6-pro`', '$0.0036', '$0.435', '$0.87'),
  tr('mimo-v2.6-pro-ultraspeed', '$0.036', '$4.35', '$8.7'),
  tr('Batch API', 'mimo-v2.6-pro', '$0.0018', '$0.2175', '$0.435'),
  '</table>',
].join('\n')
test('MiMo 只取海外实时价格，不混入国内、批处理或相似型号', () => {
  const price = (data: string) => parseTable(data, 'mimo', date).find((p) => p.model === 'mimo-v2.6-pro')
  const p = price(mimo)
  assert.ok(p)
  assert.deepEqual([p.input, p.read, p.output, p.write], [0.435, 0.0036, 0.87, 0])
  assert.equal(price(mimo.replace('`mimo-v2.6-pro`', 'mimo-v2.6-flash')), undefined)
  assert.notEqual(price(mimo.replace('Limited-time Free', 'Unknown'))?.write, 0)
})

function tier(label: string, factor: number) {
  return (
    '<Accordion title="' +
    label +
    '"><table>' +
    tr('Billing Item', 'Price (USD)', 'Unit') +
    Object.entries({
      Input: 0.4,
      Output: 1.6,
      'Input(Implicit Cache)': 0.08,
      'Explicit Cache Creation': 0.5,
      'Explicit Cache Read': 0.04,
    })
      .map(([k, v]) => tr(k, String(Number((v * factor).toFixed(2))), 'Per 1M tokens'))
      .join('') +
    '</table></Accordion>'
  )
}
const qwen = [
  '# qwen3.7-plus',
  '## Pricing',
  '<Tab title="China (Beijing)">',
  tier('Input<=256k', 2),
  '</Tab>',
  '<Tab title="Singapore">',
  'Scope: International',
  tier('Input<=256k', 1),
  tier('256k<Input<=1m', 3),
  'Scope: Global',
  tier('Input<=256k', 2),
  '</Tab>',
].join('\n')
test('Qwen 仅取 International 的两档参考价，不混用同一个表签里的 Global', () => {
  const [p] = parseTable(qwen, 'qwen', date)
  assert.equal(p?.model, 'qwen3.7-plus')
  assert.deepEqual(
    [p.input, p.output, p.read, p.write, p.longAt, p.longFactor, p.outFactor, p.reference],
    [0.4, 1.6, 0.08, 0.5, 256000, 3, 3, true],
  )
  assert.deepEqual(parseTable(qwen.replace('Scope: International', 'Scope: Global'), 'qwen', date), [])
  assert.deepEqual(parseTable(qwen.replace('256k<Input', '128k<Input'), 'qwen', date), [])
})

test('OpenCode 对照 API 标识和价目表，仅双向确认免费时计零', () => {
  const source = [
    '| Big Pickle | big-pickle | /api | sdk |',
    '| Hy4.1 flash Free | hy4-flash-free | /api | sdk |',
    '| Hy4 | hy4 | /api | sdk |',
    '| DeepSeek V4.1 Flash 1214 Free | deepseek-v4.1-flash-free | /api | sdk |',
    '## Pricing',
    '| Big Pickle | Free | Free | Free | - |',
    '| Hy4.1 flash Free | Free | Free | Free | - |',
    '| DeepSeek V4.1 Flash 1214 Free | Free | Free | Free | - |',
    '| MiMo-V2.5 Free | Free | Free | Free | - |',
    '| Hy4 | $3 | $5 | $0.5 | - |',
  ].join('\n')
  const rows = parseTable(source, 'opencode', date)
  assert.deepEqual(rows.map((p) => p.model).sort(), [
    'big-pickle',
    'deepseek-v4.1-flash-free',
    'hy4-flash-free',
  ])
  for (const p of rows) assert.deepEqual([p.input, p.output, p.read, p.write, p.writeLong], [0, 0, 0, 0, 0])
  assert.equal(
    parseTable(source.replace('Free | Free | Free |', '$1 | Free | Free |'), 'opencode', date).length,
    2,
  )
})

test('获取官网价格只读固定公开地址，错误页面与网络失败不影响其他来源', async (t) => {
  const targets: string[] = []
  t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    targets.push(url)
    assert.equal(options.redirect, 'error')
    assert.equal(options.body, undefined)
    if (url.startsWith('https://platform.claude.com/')) return new Response(fable)
    if (url.startsWith('https://docs.z.ai/'))
      return new Response('| GLM-5.3-FlashX | $0.37 | $0.075 | Limited-time Free | $1.25 |')
    if (url.startsWith('https://mimo.mi.com/')) throw Error('timeout')
    return new Response('<html>not a pricing table</html>')
  })
  const { prices, failed } = await official()
  assert.deepEqual(prices.map((p) => p.model).sort(), ['claude-fable-5-2', 'glm-5.3-flashx'])
  assert.equal(prices.find((p) => p.model === 'glm-5.3-flashx')?.input, 0.37)
  assert.deepEqual(
    failed.sort(),
    ['OpenAI', 'DeepSeek', 'Xiaomi MiMo', 'Alibaba Cloud', 'OpenCode', 'Google'].sort(),
  )
  assert.deepEqual(
    targets.sort(),
    [
      'https://developers.openai.com/api/docs/pricing.md',
      'https://aistudio.google.com/docs/pricing.md',
      'https://platform.claude.com/docs/en/about-claude/pricing.md',
      'https://docs.z.ai/guides/overview/pricing.md',
      'https://api-docs.deepseek.com/quick_start/pricing.md',
      'https://mimo.mi.com/docs/en-US/price/pay-as-you-go.md',
      'https://www.alibabacloud.com/help/en/model-studio/qwen3-7-plus.md',
      'https://opencode.ai/docs/console/models.md',
    ].sort(),
  )
})

test('八家官网均不可用时只报告失败，不把内置参考价当成更新', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 503 }))
  const { prices, failed } = await official()
  assert.deepEqual(prices, [])
  assert.equal(new Set(failed).size, 8)
})

test('Google Standard text pricing respects dates and tiers and never uses Batch or a similar name', () => {
  const page = (rates: string[]) =>
    [
      '## Gemini Flash',
      '*[`gemini-3.8-flash`](/docs/models/gemini-3.8-flash)*',
      'Standard',
      '<table><tr><th>Feature</th><th>Free Tier</th><th>Paid Tier, per 1M tokens in USD</th></tr>',
      ...['Input price', 'Output price (including thinking tokens)', 'Context caching price'].map(
        (label, i) => '<tr><th>' + label + '</th><td>Free</td><td>' + rates[i] + '</td></tr>',
      ),
      '</table>',
    ].join('\n')
  const data = page(
    ['$0.75', '$3.75', '$0.075'].map(
      (price, i) =>
        price + ' through December 31, 2026.\n$' + [1.5, 7.5, 0.15][i] + ' starting January 1, 2027.',
    ),
  )
  const read = (date: string) =>
    parseTable(data, 'google', date).map((x) => [x.model, x.input, x.output, x.read])
  assert.deepEqual(read('2026-12-31'), [['gemini-3.8-flash', 0.75, 3.75, 0.075]])
  assert.deepEqual(read('2027-01-01'), [['gemini-3.8-flash', 1.5, 7.5, 0.15]])
  assert.deepEqual(parseTable(data.replace('Standard', 'Batch'), 'google', date), [])
  assert.deepEqual(parseTable(data.replace('Context caching price', 'Other'), 'google', date), [])
  const [tier] = parseTable(
    page(
      ['$2', '$12', '$0.2'].map(
        (price, i) => price + ', prompts <= 200k tokens\n$' + [4, 18, 0.4][i] + ', prompts > 200k tokens',
      ),
    ),
    'google',
    date,
  )
  assert.deepEqual([tier.longAt, tier.longFactor, tier.outFactor], [200000, 2, 1.5])
})
