import { createHash } from 'node:crypto'
import { adapters, vendorOf, type Adapter, type Usage, type WindowInfo } from '../shared/types'
export const hash = (...parts: unknown[]) =>
  createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 24)
export const anon = (s: unknown) => (s ? hash(s) : undefined)
export function stamp(v: unknown) {
  const n =
    typeof v === 'number' ? v : typeof v === 'string' && /^\d+(\.\d+)?$/.test(v) ? +v : Date.parse(String(v))
  return Number.isFinite(n) && n > 0 && n < 1e14 ? Math.round(n < 1e11 ? n * 1000 : n) : undefined
}
export const num = (v: any) => (v != null && v !== '' && Number.isSafeInteger(+v) && +v >= 0 ? +v : undefined)
export const label = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 128) : undefined)
export const sum = (...v: (number | undefined)[]) =>
  v.every((x) => x == null) ? undefined : v.reduce<number>((s, x) => s + (x ?? 0), 0)
export type Cursor = {
  previous?: Record<string, number>
  session?: string
  model?: string
  provider?: string
  project?: string
  total?: number
  account?: string
  plan?: boolean
}
export type Result = { row?: Usage; windows?: WindowInfo[]; invalid?: boolean }
export function normalize(key: Adapter, d: any, s: Cursor, device: string): Result {
  const client = adapters[key].name
  let model = s.model,
    provider = s.provider,
    session = s.session,
    account = s.account,
    project = s.project
  let at = stamp(d.timestamp),
    input,
    output,
    read,
    write,
    writeLong,
    reasoning,
    total,
    duration,
    request,
    identity
  let windows: WindowInfo[] | undefined,
    derived = false
  switch (key) {
    case 'archive':
    case 'codex': {
      const p = d.payload
      if (d.type === 'session_meta' && p) {
        s.session = anon(p.id || p.session_id) ?? s.session
        s.project = anon(p.cwd)
        s.provider = label(p.model_provider)
        s.account = anon(p.creator_account_id)
        return {}
      }
      if (d.type === 'turn_context' && p) {
        if (typeof p.collaboration_mode?.mode === 'string') s.plan = p.collaboration_mode.mode === 'plan'
        s.model = label(p.model || p.collaboration_mode?.settings?.model) ?? s.model
        s.project = anon(p.cwd) ?? s.project
        return {}
      }
      if (d.type !== 'event_msg' || p?.type !== 'token_count') return {}
      const l = p.rate_limits
      if (l && at) {
        windows = []
        for (const w of [l.primary, l.secondary]) {
          const reset = stamp(w?.resets_at),
            minutes = num(w?.window_minutes)
          if (
            !minutes ||
            !reset ||
            typeof w.used_percent !== 'number' ||
            w.used_percent < 0 ||
            w.used_percent > 100
          )
            continue
          windows.push({
            id: hash('Codex', account, l.limit_id, minutes),
            platform: 'Codex',
            name: label(l.limit_name || l.limit_id) || 'Codex',
            minutes,
            reset,
            at,
            plan: label(l.plan_type),
            origin: '日志',
            percent: w.used_percent,
            account,
          })
        }
      }
      const all = p.info?.total_token_usage
      let u = p.info?.last_token_usage
      let inferred = false
      const cumulative = num(all?.total_tokens)
      if (cumulative !== undefined && s.total === cumulative) return { windows }
      if (cumulative !== undefined) {
        const fields = [
          'input_tokens',
          'output_tokens',
          'cached_input_tokens',
          'cache_write_input_tokens',
          'reasoning_output_tokens',
          'total_tokens',
        ]
        const counters = Object.fromEntries(
          fields.filter((k) => num(all[k]) != null).map((k) => [k, num(all[k])!]),
        )
        if (!u && s.previous && s.total != null && cumulative > s.total) {
          const prev = s.previous
          u = Object.fromEntries(
            Object.entries(counters)
              .filter(([k, n]) => prev[k] != null && n >= prev[k])
              .map(([k, n]) => [k, n - prev[k]]),
          )
          inferred = true
        } else if (!u && s.total == null) {
          u = counters
          inferred = true
        }
        s.total = cumulative
        s.previous = counters
      }
      if (!u) return { windows }
      input = num(u.input_tokens)
      output = num(u.output_tokens)
      read = num(u.cached_input_tokens)
      write = num(u.cache_write_input_tokens)
      reasoning = num(u.reasoning_output_tokens)
      total = num(u.total_tokens)
      if (total && input === 0 && output === 0) input = output = read = write = reasoning = undefined
      else if (
        reasoning &&
        output != null &&
        input != null &&
        (p.info.last_usage_includes_reasoning === false || total === input + output + reasoning) &&
        total !== input + output
      )
        output += reasoning
      identity = hash(client, session, cumulative ?? at, total)
      derived = inferred
      break
    }
    case 'claude': {
      const m = d.message,
        u = m?.usage
      if (d.type !== 'assistant' || !u || m.model === '<synthetic>') return {}
      model = label(m.model)
      project = anon(d.cwd) ?? project
      session = anon(d.sessionId) ?? session
      request = anon(d.requestId || m.id || d.uuid)
      identity = m.id ? hash(client, m.id, d.requestId) : undefined
      read = num(u.cache_read_input_tokens)
      write = num(u.cache_creation_input_tokens)
      writeLong = num(u.cache_creation?.ephemeral_1h_input_tokens)
      input = num(u.input_tokens) != null ? sum(num(u.input_tokens), read, write) : undefined
      output = num(u.output_tokens)
      reasoning = num(u.output_tokens_details?.thinking_tokens)
      break
    }
    case 'zcode': {
      const u = d.response?.usage
      if (d.type !== 'model_io' || !u) return {}
      model = label(d.model?.modelId)
      provider = label(d.model?.providerId)
      session = anon(d.sessionId)
      request = anon(d.requestId)
      duration = num(d.durationMs)
      const completed = stamp(d.completedAt)
      at = stamp(d.startedAt) ?? (completed && completed - (duration ?? 0))
      if (duration == null && completed && at && completed > at) duration = num(completed - at)
      input = num(u.inputTokens)
      output = num(u.outputTokens)
      read = num(u.cacheReadTokens)
      write = num(u.cacheWriteTokens)
      total = num(u.totalTokens)
      reasoning = num(u.reasoningTokens)
      // Preserve the pre-existing deduplication key on completed-only rows.
      identity = hash(client, session, model, d.traceId || stamp(d.startedAt || d.completedAt), input, output)
      project = anon(d.directory)
      break
    }
    case 'opencode': {
      const u = d.tokens
      if (!u || !stamp(d.completed) || d.role !== 'assistant') return {}
      model = label(d.modelID)
      provider = label(d.providerID)
      project = anon(d.directory)
      session = anon(d.sessionID)
      request = anon(d.id)
      read = num(u.cache?.read)
      write = num(u.cache?.write)
      input = num(u.input) == null ? undefined : sum(num(u.input), read, write)
      reasoning = num(u.reasoning)
      output = num(u.output)
      total = num(u.total)
      if (reasoning && output != null && total !== (input ?? 0) + output) output += reasoning
      const created = stamp(d.created)
      at = stamp(d.completed) ?? created
      duration = created && at && d.completed != null ? num(at - created) : undefined
      break
    }
    case 'gemini':
    case 'qwen': {
      if (d.sessionId || d.session_id) s.session = session = anon(d.sessionId || d.session_id)
      if (d.projectHash) s.project = project = anon(d.projectHash)
      const u = d.tokens ?? d.usageMetadata
      if (!u || !['assistant', 'gemini', 'model'].includes(d.type)) return {}
      request = anon(d.id || d.uuid)
      model = label(d.model)
      at = stamp(d.timestamp ?? d.created_at)
      input = num(u.promptTokenCount ?? u.input ?? u.prompt ?? u.input_tokens)
      output = num(u.candidatesTokenCount ?? u.output ?? u.candidates ?? u.output_tokens)
      reasoning = num(u.thoughtsTokenCount ?? u.thoughts ?? u.reasoning_tokens)
      read = num(u.cachedContentTokenCount ?? u.cached ?? u.cached_tokens)
      total = num(u.totalTokenCount ?? u.total ?? u.total_tokens)
      if (reasoning && output != null && input != null && total !== input + output) output += reasoning
      break
    }
    case 'kimi': {
      const p = d.message?.payload
      const u =
        d.type === 'usage.record' && d.usageScope === 'turn'
          ? d.usage
          : d.message?.type === 'StatusUpdate'
            ? p?.token_usage
            : undefined
      if (!u) return {}
      at = stamp(d.time ?? d.timestamp)
      request = anon(p?.message_id || d.id)
      model = label(d.model)?.replace(/^kimi-code\//, '')
      read = num(u.input_cache_read ?? u.inputCacheRead)
      write = num(u.input_cache_creation ?? u.inputCacheCreation)
      input = sum(num(u.input_other ?? u.inputOther), read, write)
      output = num(u.output)
      total = num(u.total)
      break
    }
  }
  total ??= input != null && output != null ? input + output : undefined
  if (!at || !total || !Number.isSafeInteger(total)) return { windows, invalid: total !== 0 }
  const id =
    identity ?? (request ? hash(client, request) : hash(client, session, at, model, input, output, total))
  return {
    row: {
      id,
      device,
      model,
      platform: client,
      client,
      provider,
      vendor: vendorOf(model),
      session,
      project,
      request,
      timestamp: at,
      input,
      output,
      read,
      write,
      cached: read,
      writeLong,
      reasoning,
      total,
      duration,
      source: key,
      confidence: derived ? '推算' : '记录',
      account,
      requests: derived ? undefined : 1,
    },
    windows,
  }
}
