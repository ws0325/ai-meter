import { z } from 'zod'
import { anon, hash, label, num, sum } from './parse'
import type { Cloud } from '../shared/types'
import { day } from './import'
export const auth = z.object({
  platform: z.enum(['DeepSeek', 'OpenRouter', 'OpenAI', 'Anthropic']),
  account: z.string().trim().min(1).max(60),
  key: z.string().trim().min(6).max(1024),
  from: day,
  to: day,
})
function amount(v: unknown) {
  if (v == null || v === '' || !Number.isFinite(Number(v))) throw Error('平台返回金额格式异常')
  return Number(v)
}
export async function query(raw: unknown, transport = fetch): Promise<Cloud> {
  const { platform, account, key, from, to } = auth.parse(raw)
  const start = Date.parse(from),
    end = Date.parse(to) + 86400000
  if (
    (platform === 'OpenAI' || platform === 'Anthropic') &&
    (end <= start || end - start > 31 * 86400000 || start > Date.now())
  )
    throw Error('选择最多 31 天的日期范围')
  if (account.includes(key) || /^sk-/.test(account)) throw Error('请使用账户别名')
  const anthropic = platform === 'Anthropic'
  const result: Cloud = {
    id: hash(platform, account),
    platform,
    account,
    at: Date.now(),
    from,
    to,
    balances: [],
    costs: [],
    usage: [],
  }
  const call = async (url: string) => {
    const r = await transport(url, {
      redirect: 'error',
      headers: anthropic
        ? { 'x-api-key': key, 'anthropic-version': '2023-06-01' }
        : { Authorization: 'Bearer ' + key },
      signal: AbortSignal.timeout(25000),
    })
    if (!r.ok) throw Error('平台请求失败 · HTTP ' + r.status + '，请核对密钥、组织权限和日期')
    return r.json() as Promise<any>
  }
  if (platform === 'DeepSeek') {
    const r = await call('https://api.deepseek.com/user/balance')
    for (const x of r.balance_infos)
      result.balances.push({ currency: String(x.currency).slice(0, 6), value: amount(x.total_balance) })
  } else if (platform === 'OpenRouter') {
    const { data } = await call('https://openrouter.ai/api/v1/credits')
    result.balances.push({ currency: 'USD', value: amount(data.total_credits) - amount(data.total_usage) })
  } else {
    for (const costs of [false, true]) {
      const url = new URL(
        anthropic
          ? 'https://api.anthropic.com/v1/organizations/' + (costs ? 'cost_report' : 'usage_report/messages')
          : 'https://api.openai.com/v1/organization/' + (costs ? 'costs' : 'usage/completions'),
      )
      const params = url.searchParams
      if (anthropic) {
        params.set('starting_at', from + 'T00:00:00Z')
        params.set('ending_at', new Date(end).toISOString().slice(0, 10) + 'T00:00:00Z')
      } else {
        params.set('start_time', String(start / 1000))
        params.set('end_time', String(Math.floor(Math.min(end, Date.now()) / 1000)))
      }
      params.set('bucket_width', '1d')
      if (!costs) {
        params.append(anthropic ? 'group_by[]' : 'group_by', 'model')
        params.append(anthropic ? 'group_by[]' : 'group_by', anthropic ? 'workspace_id' : 'project_id')
      }
      for (let i = 0; i < 100; i++) {
        const r = await call(url.href)
        for (const bucket of r.data) {
          const day = new Date(anthropic ? bucket.starting_at : bucket.start_time * 1000)
            .toISOString()
            .slice(0, 10)
          for (const x of bucket.results) {
            if (costs)
              result.costs.push({
                day,
                currency: anthropic ? 'USD' : String(x.amount.currency).toUpperCase(),
                value: anthropic ? amount(x.amount) / 100 : amount(x.amount.value),
              })
            else
              result.usage.push({
                day,
                model: label(x.model),
                project: anon(x.project_id || x.workspace_id),
                input: anthropic
                  ? sum(
                      num(x.uncached_input_tokens),
                      num(x.cache_read_input_tokens),
                      num(x.cache_creation?.ephemeral_5m_input_tokens),
                      num(x.cache_creation?.ephemeral_1h_input_tokens),
                    )
                  : num(x.input_tokens),
                read: num(anthropic ? x.cache_read_input_tokens : x.input_cached_tokens),
                output: num(x.output_tokens),
                requests: num(x.num_model_requests),
              })
          }
        }
        if (!r.has_more) break
        if (!r.next_page || i === 99) throw Error('平台分页不完整，未保存')
        params.set('page', r.next_page)
      }
    }
  }
  return result
}
