import test from 'node:test'
import assert from 'node:assert/strict'
import type { Usage } from '../shared/types'
import { query } from '../server/cloud'
import { launch } from '../server/gateway'
const base = { account: 'local', key: 'mock-private-not-a-key', from: '2024-12-01', to: '2024-12-02' }
const iso = '2024-12-01T00:00:00Z'
function mock(fn: (url: URL, headers: Headers) => any) {
  return (async (url: any, init: RequestInit) => {
    assert.equal(init.redirect, 'error')
    const body = fn(new URL(String(url)), new Headers(init.headers))
    return Response.json(body)
  }) as typeof fetch
}
test('DeepSeek 与 OpenRouter 只用各自的官方余额口径，不合成 Token', async () => {
  const a = await query(
    { ...base, platform: 'DeepSeek' },
    mock((u, h) => {
      assert.equal(u.origin, 'https://api.deepseek.com')
      assert.equal(u.pathname, '/user/balance')
      assert.equal(h.get('authorization'), 'Bearer ' + base.key)
      return { balance_infos: [{ total_balance: '12.34', currency: 'CNY', secret: base.key }] }
    }),
  )
  assert.deepEqual(a.balances, [{ currency: 'CNY', value: 12.34 }])
  assert.equal(a.usage.length, 0)
  assert.ok(!JSON.stringify(a).includes(base.key))
  const b = await query(
    { ...base, platform: 'OpenRouter' },
    mock((u) => {
      assert.equal(u.pathname, '/api/v1/credits')
      return { data: { total_credits: 50, total_usage: 10 } }
    }),
  )
  assert.equal(b.balances[0].value, 40)
})
test('OpenAI 组织分页、费用和缓存归一', async () => {
  const data = await query(
    { ...base, platform: 'OpenAI' },
    mock((u) => {
      const more = u.pathname.includes('usage') && !u.searchParams.get('page')
      return {
        data: [
          {
            start_time: Date.parse(iso) / 1000,
            results: u.pathname.includes('usage')
              ? [
                  {
                    model: 'test',
                    project_id: 'secret-project',
                    input_tokens: 200,
                    input_cached_tokens: 70,
                    output_tokens: 90,
                    num_model_requests: 2,
                  },
                ]
              : [{ amount: { currency: 'usd', value: 3 } }],
          },
        ],
        next_page: more ? 'page2' : null,
        has_more: more,
      }
    }),
  )
  assert.equal(data.usage.length, 2)
  assert.equal(data.usage[0].input, 200)
  assert.equal(data.costs[0].value, 3)
  assert.ok(!JSON.stringify(data).includes('secret-project'))
})
test('Anthropic 组织费用由美分转换；缓存合并到输入', async () => {
  const r = await query(
    { ...base, platform: 'Anthropic' },
    mock((u, h) => {
      assert.equal(h.get('x-api-key'), base.key)
      return {
        data: [
          {
            starting_at: iso,
            results: u.pathname.endsWith('messages')
              ? [
                  {
                    uncached_input_tokens: 2,
                    cache_creation: { ephemeral_1h_input_tokens: 9 },
                    cache_read_input_tokens: 5,
                    output_tokens: 4,
                  },
                ]
              : [{ amount: '10.50', currency: 'USD' }],
          },
        ],
      }
    }),
  )
  assert.equal(r.usage[0].input, 16)
  assert.equal(r.costs[0].value, 0.105)
})
test('组织接口拒绝授权时不泄露返回正文', async () => {
  await assert.rejects(
    query({ ...base, platform: 'DeepSeek' }, async () => new Response('private', { status: 403 })),
    /HTTP 403/,
  )
})
test('本地网关仅处理指定路径，透传普通和 SSE，上游无 usage 时不入库', async (t) => {
  const rows: Usage[] = []
  let calls = 0
  const modelResponse = {
    model: 'deepseek-flash',
    id: 'resp1',
    choices: [{ text: 'response-private' }],
    usage: { prompt_tokens: 100, completion_tokens: 20, total_tokens: 120, prompt_cache_hit_tokens: 45 },
  }
  const transport = (async (url: any, init: RequestInit) => {
    assert.equal(String(url), 'https://api.deepseek.com/v1/chat/completions')
    assert.equal(new Headers(init.headers).get('Authorization'), 'Bearer ' + base.key)
    calls++
    if (calls === 3) return Response.json({ model: 'empty' })
    if (calls === 2)
      return new Response(
        'data: ' + JSON.stringify({ ...modelResponse, id: 'resp2' }) + '\n\ndata: [DONE]\n\n',
        { headers: { 'content-type': 'text/event-stream' } },
      )
    return Response.json(modelResponse)
  }) as typeof fetch
  const g = await launch('DeepSeek', 'dev', (u) => rows.push(u), transport)
  t.after(() => g.stop())
  const url = g.info().url + '/chat/completions',
    opts = {
      method: 'POST',
      body: JSON.stringify({ prompt: 'input-private' }),
      headers: { Authorization: 'Bearer ' + base.key },
    }
  assert.equal((await fetch(url)).status, 403)
  assert.equal((await fetch(url + '/x', opts)).status, 403)
  assert.equal(
    (await fetch(url, { ...opts, headers: { ...opts.headers, Origin: 'https://example.com' } })).status,
    403,
  )
  const r = await fetch(url, opts)
  assert.deepEqual(await r.json(), modelResponse)
  assert.match(await (await fetch(url, opts)).text(), /DONE/)
  await (await fetch(url, opts)).text()
  assert.equal(rows.length, 2)
  assert.equal(rows[0].total, 120)
  assert.equal(rows[1].read, 45)
  assert.doesNotMatch(JSON.stringify(rows), /private|choices|prompt/)
  assert.equal(g.info().active, 0)
})
