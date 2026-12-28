// Project JSON(L) onto the small set of paths used by normalize() and the live
// scanner. Never decode a prompt/answer, a tool argument/result or a summary.
// In particular a JSON object pasted inside a tool response is not an event.
type Fields = { [key: string]: Shape }
type Shape = Fields | 'scalar' | 'count' | 'present' | 'ids'
function fields(keys: string, kind: Shape = 'scalar'): Fields {
  return Object.fromEntries(keys.split(' ').map((k) => [k, kind]))
}
const tokens: Fields = {
  ...fields(
    'input output total cached thoughts candidates prompt input_tokens output_tokens total_tokens cached_tokens reasoning_tokens cached_input_tokens cache_write_input_tokens reasoning_output_tokens cache_read_input_tokens cache_creation_input_tokens input_cache_read input_cache_creation input_other inputCacheRead inputCacheCreation inputOther inputTokens outputTokens totalTokens cacheReadTokens cacheWriteTokens reasoningTokens promptTokenCount candidatesTokenCount thoughtsTokenCount cachedContentTokenCount totalTokenCount',
    'count',
  ),
  output_tokens_details: fields('thinking_tokens', 'count'),
  cache_creation: fields('ephemeral_1h_input_tokens', 'count'),
}
const call: Fields = {
  ...fields('type name id call_id tool_call_id tool_use_id toolCallId status'),
  function: fields('name'),
  result: 'present',
  response: 'present',
}
const block: Fields = {
  ...call,
  thought: 'present',
  text: 'present',
  functionCall: call,
  functionResponse: call,
}
const message: Fields = {
  ...fields('role type model stop_reason id'),
  parts: block,
  content: block,
  usage: tokens,
  payload: { ...block, ...fields('message_id request_id approval_id'), token_usage: tokens },
  toolCalls: call,
  toolResults: call,
}
const windowFields = fields('resets_at window_minutes used_percent')
const record: Fields = {
  ...fields(
    'type subtype timestamp time created_at id uuid requestId sessionId session_id projectHash cwd stop_reason permissionMode mode cliPid cli_pid isApiErrorMessage isCompactSummary isMeta isSidechain isSynthetic isVisibleInTranscriptOnly agentId parentToolUseID parentToolUseId sourceToolAssistantUUID tool_use_id toolCallId usageScope traceId startedAt completedAt durationMs directory name call_id tool_call_id',
  ),
  toolUseResult: 'present',
  model: fields('modelId providerId'),
  response: { usage: tokens },
  tokens,
  usage: tokens,
  usageMetadata: tokens,
  content: block,
  parts: block,
  toolCalls: call,
  toolResults: call,
  functionCall: call,
  functionResponse: call,
  message,
  payload: {
    ...fields(
      'type role name call_id cliPid cli_pid id session_id cwd model model_provider creator_account_id',
    ),
    collaboration_mode: { mode: 'scalar', settings: fields('model') },
    rate_limits: {
      ...fields('limit_id limit_name plan_type'),
      primary: windowFields,
      secondary: windowFields,
    },
    info: { last_usage_includes_reasoning: 'scalar', total_token_usage: tokens, last_token_usage: tokens },
  },
}
const document: Fields = { ...record, messages: record }
const desktopIndex: Fields = {
  ...fields('cliSessionId lastAssistantCliSessionId lastActivityAt lastTurnEdgeAt'),
  priorCliSessionIds: 'ids',
}
const controls = [
  ['[Request interrupted by user', 'interrupt'],
  ['<command-name>/compact</command-name>', 'compact'],
  ['<command-name>/autocompact</command-name>', 'compact'],
  ['<command-name>', 'local'],
  ['<local-command-', 'local'],
].map(([prefix, kind]) => ({ bytes: Buffer.from(prefix), kind }))

export function logMetadata(bytes: Buffer, claude = false): any {
  return project(bytes, document, claude)
}
export function indexMetadata(bytes: Buffer): any {
  return project(bytes, desktopIndex, false)
}
function project(bytes: Buffer, root: Fields, claude: boolean): any {
  let i = bytes[0] === 239 && bytes[1] === 187 && bytes[2] === 191 ? 3 : 0
  function fail(): never {
    throw new SyntaxError('Incomplete or invalid log record')
  }
  function space() {
    while (bytes[i] === 32 || bytes[i] === 10 || bytes[i] === 13 || bytes[i] === 9) i++
    return bytes[i]
  }
  function quoted() {
    const start = ++i
    for (;;) {
      const end = bytes.indexOf(34, i)
      if (end === -1) fail()
      i = end + 1
      let p = end
      while (bytes[p - 1] === 92) p--
      if ((end - p) % 2 === 0) return start
    }
  }
  function string(start: number) {
    const slice = bytes.subarray(start, i - 1)
    return slice.includes(92) ? JSON.parse(bytes.toString('utf8', start - 1, i)) : slice.toString()
  }
  let firstContent: number | undefined
  function value(shape: Shape | undefined, depth: number, control = false): any {
    if (depth > 128) fail()
    const c = space()
    if (c === 34) {
      const start = quoted()
      if (shape === 'present' || shape === block) {
        if (control && firstContent == null) firstContent = start
        return i > start + 1
      }
      if (shape === 'count') {
        if (i - start > 21 || i === start + 1) return
        let n = 0
        for (let p = start; p < i - 1; p++) {
          const digit = bytes[p] - 48
          if (digit < 0 || digit > 9) return
          n = n * 10 + digit
        }
        return Number.isSafeInteger(n) ? n : undefined
      }
      if ((shape === 'scalar' || shape === record.model) && i - start <= 8193) return string(start)
      return
    }
    if (c === 123 || c === 91) {
      const array = c === 91
      const use = typeof shape === 'object' || (array && shape === 'ids')
      const end = array ? 93 : 125
      const out: any = use ? (array ? [] : Object.create(null)) : undefined
      i++
      if (space() !== end)
        for (;;) {
          if (array) {
            const field = shape === 'ids' ? 'scalar' : use ? shape : undefined
            const child = value(field, depth + 1, use && control && out.length === 0)
            if (use && child != null) out.push(child)
          } else {
            if (space() !== 34) fail()
            const start = quoted()
            const key = use && i - start <= 80 ? string(start) : undefined
            if (space() !== 58) fail()
            i++
            const keep = typeof shape === 'object' && key && Object.hasOwn(shape, key)
            const candidate =
              claude &&
              ((key === 'content' && (shape === document || shape === message)) ||
                (control && shape === block && key === 'text'))
            const child = value(keep ? shape[key] : undefined, depth + 1, candidate)
            if (keep && child !== undefined) out[key] = child
          }
          if (space() === end) break
          if (bytes[i++] !== 44) fail()
        }
      i++
      return shape === 'present' ? true : out
    }
    const start = i
    while (i < bytes.length && bytes[i] > 32 && bytes[i] !== 44 && bytes[i] !== 125 && bytes[i] !== 93) i++
    if (start === i || i - start > 128) fail()
    if (!shape) return
    const token = bytes.toString('ascii', start, i)
    if (token === 'null') return null
    if (token === 'true' || token === 'false') return token === 'true'
    const n = Number(token)
    if (!Number.isFinite(n)) fail()
    return n
  }
  const data = value(root, 0)
  if (space() !== undefined) fail()
  if (claude && data?.type === 'user' && firstContent != null) {
    // Check only the very first user block for the CLI's fixed control prefix.
    const content = data.message?.content ?? data.content
    if (!Array.isArray(content) || content[0]?.type === 'text') {
      let p = firstContent
      while (bytes[p] === 32 || bytes[p] === 9) p++
      if (bytes[p] === 60 || bytes[p] === 91)
        for (const { bytes: prefix, kind } of controls)
          if (bytes.subarray(p, p + prefix.length).equals(prefix)) {
            data.control = kind
            break
          }
    }
  }
  return data
}
