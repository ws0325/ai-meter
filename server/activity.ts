import { adapters, type Adapter, type LiveSession, type Usage } from '../shared/types'
import { hash, stamp } from './parse'
import type { Store } from './store'

export const recentMillis = 60_000
const finishedMillis = 6_000
export const liveTools = new Set<Adapter>(['codex', 'claude', 'gemini', 'kimi', 'qwen', 'zcode', 'opencode'])
type State = LiveSession['state']
type Enabled = (key: Adapter) => boolean
type Counters = { total: number; generated: number }
export type ToolEdge = {
  key: Adapter
  session: string
  at: number
  ended: boolean
  state?: State
  start?: boolean
  followup?: boolean
  model?: string
  sample?: Counters & { id: string; duration?: number }
}
type Session = {
  key: Adapter
  model: string
  state: State
  at: number
  began: number
  sampledAt: number
  generatedSinceSample: number
  speed: number | null
  tokens: number
  correction: number
  session: string
  counts: Map<string, Counters>
}
const finished = (state: State) => state === 'completed' || state === 'stopped'
const digest = (id: string) => (/^[a-f0-9]{24}$/.test(id) ? id : hash(id))
const modelFamily =
  /^(?:gpt|o[1-9]|codex|claude|gemini|gemma|qwen|kimi|glm|deepseek|llama|mistral|grok|minimax|moonshot|doubao|sonnet|opus|haiku)\d*$/i
const modelPart =
  /^(?:[kvmar]?\d{1,8}[obmk]?|opus|sonnet|haiku|pro|plus|max|nano|mini|codex|spark|astra|sol|terra|luna|flash|lite|free|thinking|reasoning|instruct|code|coder|chat|turbo|latest|preview|exp|fast|high|low|medium|large|small|auto)$/i
// Model labels are untrusted. Drop provider paths, free text and unknown
// aliases rather than transferring them as display labels to another process.
function modelId(model?: string) {
  if (!model || model.length > 128) return ''
  const name = model.replace(/^(openai|anthropic|google|moonshotai|z-ai|deepseek|qwen)\//i, '')
  const [family, ...parts] = name.split(/[._:-]/)
  return modelFamily.test(family) && parts.every((part) => modelPart.test(part)) ? name : ''
}
const priority = (edge: ToolEdge) => (edge.start ? 0 : edge.sample ? 1 : edge.ended ? 3 : 2)
export function claudeState(reason: unknown): State | undefined {
  switch (reason) {
    case 'tool_use':
    case 'pause_turn':
      return 'thinking'
    case 'end_turn':
    case 'stop':
    case 'completed':
    case 'stop_sequence':
      return 'completed'
    case 'max_tokens':
    case 'model_context_window_exceeded':
    case 'refusal':
    case 'aborted':
    case 'cancelled':
    case 'canceled':
      return 'stopped'
    default:
      return undefined
  }
}

export class LocalActivity {
  private sessions = new Map<string, Session>()
  private pending: ToolEdge[] = []
  constructor(
    readonly since: number,
    readonly detailed = true,
  ) {}

  requested(key: 'claude' | 'gemini', session: string, at: number) {
    if (!this.detailed) return
    this.record({ key, session, at, ended: false, start: true, state: 'thinking' })
  }

  // Lifecycle records can include an entire answer. Inspect the bounded prefix
  // from the scanner and transfer only a timestamp and an enumerated state.
  codex(session: string | undefined, prefix: string, model?: string) {
    if (!session || !prefix.includes('event_msg')) return
    const event =
      /"type"\s*:\s*"event_msg"\s*,\s*"payload"\s*:\s*\{\s*"type"\s*:\s*"(?:task|turn)_(started|completed?|aborted|cancell?ed)"/.exec(
        prefix,
      )?.[1]
    if (!event) return
    const at = stamp(/"timestamp"\s*:\s*"?([\dTtZz.+:-]+)/.exec(prefix)?.[1])
    const state = event === 'started' ? 'thinking' : event.startsWith('complete') ? 'completed' : 'stopped'
    if (at)
      this.record({
        key: 'codex',
        session,
        at,
        ended: finished(state),
        start: state === 'thinking',
        state,
        model,
      })
  }
  committed(row: Usage, options: { at?: number; state?: State; followup?: boolean } = {}) {
    const key = row.source as Adapter
    if (!liveTools.has(key) || row.recordedDay || row.confidence === '导入') return
    const duration = key === 'zcode' || key === 'opencode' ? row.duration : undefined
    const at = options.at ?? row.timestamp + (key === 'zcode' ? (duration ?? 0) : 0)
    if (!this.detailed && key === 'claude') {
      if (!options.followup) this.record({ key, session: row.session || key, at, ended: false })
      return
    }
    // Most normalized outputs already include reasoning. Add it separately
    // only if the recorded total has room for it, or if it is all we know.
    const output = row.output ?? 0,
      reasoning = row.reasoning ?? 0
    const generated = !output
      ? reasoning
      : row.input != null && row.total >= row.input + output + reasoning
        ? output + reasoning
        : output
    const state = options.state ?? (duration != null ? 'completed' : generated ? 'streaming' : 'thinking')
    this.record({
      key,
      session: row.session || key,
      at,
      ended: finished(state),
      state,
      model: row.model,
      followup: options.followup,
      sample: {
        id: key === 'claude' ? (row.request ?? row.id) : row.id,
        generated,
        total: row.total,
        duration,
      },
    })
  }
  record(edge: ToolEdge, now = Date.now()) {
    if (
      !liveTools.has(edge.key) ||
      edge.at < this.since ||
      edge.at <= now - recentMillis ||
      edge.at > now ||
      !Number.isFinite(edge.at)
    )
      return
    // Construct a fresh allowlisted object at the worker boundary. Neither a
    // usage row nor paths, raw session/request IDs or log text can cross it.
    const { key, at, sample } = edge
    const state: State = edge.ended
      ? edge.state === 'stopped'
        ? 'stopped'
        : 'completed'
      : edge.state === 'streaming'
        ? 'streaming'
        : 'thinking'
    const clean: ToolEdge = {
      key,
      session: digest(edge.session),
      at,
      ended: finished(state),
      state,
      model: modelId(edge.model),
    }
    if (edge.start) clean.start = true
    if (edge.followup) clean.followup = true
    if (sample) {
      const { total, generated, duration } = sample
      if (!Number.isSafeInteger(total) || total < 0 || !Number.isSafeInteger(generated) || generated < 0)
        return
      clean.sample = { id: digest(sample.id), total, generated }
      if (duration != null && Number.isSafeInteger(duration) && duration >= 0 && duration <= at)
        clean.sample.duration = duration
    }
    if (this.pending.length >= 4096) this.pending.splice(0, 1024)
    this.pending.push(clean)
  }
  events() {
    // Starts/stops are parsed before usage commits, even if they surround
    // those commits in the file. Keep every delta, ordered across the batch.
    return [...this.pending].sort((a, b) => a.at - b.at || priority(a) - priority(b))
  }
  clear(key: Adapter) {
    this.pending = this.pending.filter((e) => e.key !== key)
    for (const [id, session] of this.sessions) if (session.key === key) this.sessions.delete(id)
  }
  private apply(edge: ToolEdge) {
    const { key, at, sample } = edge
    const id = key + ':' + edge.session
    let current = this.sessions.get(id)
    // Claude may write progress and stop markers for the same request.
    // A correction must never create or resurrect an inactive request.
    if (
      edge.followup &&
      (!sample ||
        !current?.counts.has(sample.id) ||
        finished(current.state) ||
        at >= current.at + recentMillis)
    )
      return
    if (edge.start && current && at === current.at) return
    if (current && (current.at > at || (current.at === at && finished(current.state) && !edge.ended))) return
    const began = at - (sample?.duration ?? 0)
    if (!current || at >= current.at + recentMillis) {
      current = {
        key,
        at,
        model: '',
        state: 'thinking',
        began,
        sampledAt: began,
        generatedSinceSample: 0,
        speed: null,
        tokens: 0,
        correction: 0,
        session: edge.session,
        counts: new Map(),
      }
      this.sessions.set(id, current)
    }
    const old = sample && current.counts.get(sample.id)
    if (
      sample &&
      old &&
      old.generated === sample.generated &&
      old.total === sample.total &&
      (!edge.followup || !edge.ended)
    )
      return
    if (edge.start || (finished(current.state) && (sample || !edge.ended))) {
      current.began = current.sampledAt = began
      current.generatedSinceSample = 0
      current.speed = null
      if (key !== 'codex') current.model = ''
    }
    if (sample) {
      const { total, generated } = sample
      current.tokens += total - (old?.total ?? 0)
      // The ledger deduplicates Claude request IDs. New partials can raise
      // the displayed live count without changing the historical bill.
      if (edge.followup && old) current.correction += total - old.total
      current.counts.set(sample.id, { total, generated })
      if (current.counts.size > 2048) current.counts.delete(current.counts.keys().next().value!)
      const delta = generated - (old?.generated ?? 0)
      const ms = sample.duration ?? at - current.sampledAt
      // The first snapshot has no preceding interval. Combine subsequent
      // rapid updates until the timing baseline is long enough to measure.
      if (sample.duration != null || at > current.sampledAt || current.generatedSinceSample) {
        current.generatedSinceSample = Math.max(0, current.generatedSinceSample + delta)
        if (ms >= 200 || sample.duration != null) {
          if (ms >= 200 && current.generatedSinceSample > 0) {
            const rate = (current.generatedSinceSample * 1000) / ms
            current.speed = current.speed == null ? rate : 0.65 * current.speed + 0.35 * rate
          }
          current.sampledAt = at
          current.generatedSinceSample = 0
        }
      }
    }
    current.at = at
    current.model = edge.model || current.model
    current.state = edge.state!
  }
  private flush(enabled: Enabled, now: number) {
    for (const edge of this.events()) this.apply(edge)
    this.pending = []
    for (const [id, session] of this.sessions) {
      if (session.at + recentMillis + finishedMillis <= now || session.at > now || !enabled(session.key))
        this.sessions.delete(id)
    }
  }
  snapshot(enabled: Enabled, now = Date.now()) {
    this.flush(enabled, now)
    const live = new Map<Adapter, number>()
    for (const { key, at, state } of this.sessions.values()) {
      // A completed model call in ZCode/OpenCode need not end the agent.
      if (at + recentMillis > now && (!finished(state) || key === 'zcode' || key === 'opencode'))
        live.set(key, Math.max(at + recentMillis, live.get(key) ?? 0))
    }
    return [...live].map(([key, until]) => ({ platform: adapters[key].name, until }))
  }
  liveSessions(enabled: Enabled, now = Date.now(), total?: SessionTotal): LiveSession[] {
    this.flush(enabled, now)
    const result: LiveSession[] = []
    for (const s of this.sessions.values()) {
      const timedOut = !finished(s.state) && s.at + recentMillis <= now
      const updatedAt = timedOut ? s.at + recentMillis : s.at
      const state = timedOut ? 'stopped' : s.state
      const until = updatedAt + (finished(state) ? finishedMillis : recentMillis)
      if (until <= now) continue
      const ledger = total?.(s.key, s.session)
      result.push({
        provider: adapters[s.key].name,
        model: s.model,
        state,
        tokensPerSecond: s.speed,
        sessionTokens: ledger == null ? s.tokens : Math.max(0, ledger + s.correction),
        elapsedSeconds: (updatedAt - s.began) / 1000,
        updatedAt,
        until,
      })
    }
    return result.sort((a, b) => b.updatedAt - a.updatedAt)
  }
}

type SessionTotal = (key: Adapter, session: string) => number | undefined

// Look up only the requested local session, including turns from before this launch.
// No remote events or archived copies. The index contains source and anonymous ID only.
export function localSessionTotals(store: Store): SessionTotal {
  store.db.exec(`CREATE INDEX IF NOT EXISTS byLocalSession ON events(source,json_extract(body,'$.session'))`)
  const query = store.db.prepare(`SELECT sum(json_extract(body,'$.total')) AS tokens FROM events
    WHERE source=? AND json_extract(body,'$.session')=? AND json_extract(body,'$.device')=?`)
  return (key, session) => {
    const tokens = query.get(key, session, store.device)?.tokens
    return tokens == null ? undefined : Number(tokens)
  }
}
