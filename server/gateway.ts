import { randomUUID, randomBytes } from 'node:crypto'
import http from 'node:http'
import { once } from 'node:events'
import { vendorOf, type Usage } from '../shared/types'
import { anon, hash, label, num } from './parse'
const targets = {
  OpenAI: 'https://api.openai.com/v1',
  DeepSeek: 'https://api.deepseek.com/v1',
  OpenRouter: 'https://openrouter.ai/api/v1',
  SiliconFlow: 'https://api.siliconflow.cn/v1',
  百炼: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
  Kimi: 'https://api.moonshot.cn/v1',
}
export async function readBody(req: http.IncomingMessage, max = 40 * 1024 * 1024) {
  const chunks: Buffer[] = []
  let size = 0
  for await (const buf of req) {
    if ((size += buf.length) > max) throw Error('文件超出大小限制')
    chunks.push(buf)
  }
  return Buffer.concat(chunks).toString()
}
export function fromResponse(
  raw: any,
  provider: string,
  start: number,
  device: string,
  model?: string,
): Usage | undefined {
  const d = raw?.response || raw,
    u = d?.usage
  if (!u) return
  const input = num(u.prompt_tokens ?? u.input_tokens),
    output = num(u.completion_tokens ?? u.output_tokens)
  const total = num(u.total_tokens) ?? (input != null && output != null ? input + output : undefined)
  if (!total) return
  const read = num(
    u.prompt_tokens_details?.cached_tokens ??
      u.input_tokens_details?.cached_tokens ??
      u.prompt_cache_hit_tokens,
  )
  model = label(d.model) || model
  return {
    id: hash('gateway', provider, d.id || randomUUID()),
    request: anon(d.id),
    model,
    provider,
    platform: provider,
    vendor: vendorOf(model),
    client: 'Gateway',
    source: 'gateway',
    timestamp: start,
    device,
    duration: Date.now() - start,
    input,
    output,
    total,
    read,
    cached: read,
    reasoning: num(
      u.completion_tokens_details?.reasoning_tokens ?? u.output_tokens_details?.reasoning_tokens,
    ),
    requests: 1,
    confidence: '记录',
    ...(provider === 'OpenRouter' && typeof u.cost === 'number' && u.cost >= 0
      ? { estimate: u.cost, currency: 'USD' as const }
      : {}),
  }
}
export async function launch(target: string, device: string, save: (u: Usage) => void, transport = fetch) {
  if (!Object.hasOwn(targets, target)) throw Error('未支持的网关目标')
  const prefix = '/' + randomBytes(24).toString('hex') + '/v1'
  let active = 0,
    host = ''
  const server = http.createServer(async (req, res) => {
    const route = req.url?.slice(prefix.length),
      auth = req.headers.authorization
    if (
      req.headers.host !== host ||
      req.headers.origin ||
      req.method !== 'POST' ||
      !req.url?.startsWith(prefix) ||
      !['/chat/completions', '/responses'].includes(route!) ||
      !auth?.startsWith('Bearer ')
    ) {
      res.writeHead(403)
      res.end()
      return
    }
    active++
    const ctrl = new AbortController(),
      start = Date.now()
    res.on('close', () => ctrl.abort())
    try {
      const body = await readBody(req, 16 * 1024 * 1024),
        model = label(JSON.parse(body).model)
      const r = await transport(targets[target as keyof typeof targets] + route, {
        method: 'POST',
        body,
        signal: AbortSignal.any([ctrl.signal, AbortSignal.timeout(600000)]),
        redirect: 'error',
        headers: { Authorization: auth, 'Content-Type': 'application/json' },
      })
      const type = r.headers.get('content-type') || 'application/json',
        stream = type.includes('event-stream')
      res.writeHead(r.status, {
        'Content-Type': type,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      })
      let buffer = '',
        found: Usage | undefined
      const inspect = (s: string) => {
        try {
          const row = fromResponse(JSON.parse(s), target, start, device, model)
          if (row) found = row
        } catch {}
      }
      const decoder = new TextDecoder()
      if (r.body)
        for await (const bytes of r.body) {
          if (!res.write(bytes)) await once(res, 'drain', { signal: ctrl.signal })
          if (r.ok && buffer.length < 16 * 1024 * 1024) {
            buffer += decoder.decode(bytes, { stream: true })
            if (stream) {
              const lines = buffer.split('\n')
              buffer = lines.pop()!
              for (const line of lines) if (line.startsWith('data:')) inspect(line.slice(5))
            }
          }
        }
      if (r.ok) inspect(stream ? buffer.replace(/^data:/, '') : buffer)
      if (found) save(found)
      res.end()
    } catch {
      if (!res.headersSent) res.writeHead(502)
      res.end()
    } finally {
      active--
    }
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const addr = server.address() as { port: number }
  host = '127.0.0.1:' + addr.port
  return {
    info: () => ({ url: 'http://' + host + prefix, target, active }),
    stop: () => {
      server.close()
      server.closeAllConnections()
    },
  }
}
