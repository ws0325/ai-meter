import childProcess from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { adapters, sessionTiming, type Adapter, type LiveSession, type Usage } from '../shared/types'
import { hash, stamp } from './parse'

export const recentMillis = 60_000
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
  summary?: boolean
  progress?: boolean
  tool?: 'begin' | 'end'
  // The log names this step itself, so token counts need not imply a state.
  step?: boolean
  // The state was only inferred from token counts.
  counted?: boolean
  pid?: number
  model?: string
  project?: string
  sample?: Counters & { id: string; duration?: number }
}
type Session = {
  key: Adapter
  sessionKey: string
  project?: string
  activeUntil: number
  leaseUntil: number
  model: string
  state: State
  at: number
  began: number
  sampledAt: number
  generatedSinceSample: number
  speed: number | null
  tokens: number
  counts: Map<string, Counters>
  tools: number
  called: boolean
  steps: boolean
  heldAt: number
  held: number
  owner?: { pid: number; timer?: NodeJS.Timeout }
}
const finished = (state: State) => state === 'completed' || state === 'stopped'
const byWrites = (key: Adapter) => key === 'gemini' || key === 'kimi' || key === 'qwen'
// These logs mark where a turn starts and ends. Silence inside a turn, however
// long, must not restart its elapsed time or its counters.
const marksTurns = (key: Adapter) => key === 'claude' || key === 'codex'
// Codex logs an answer once it is whole. Silence after it is the next step of
// an open turn. Only a stream of writes can be over because it went quiet.
const streams = (s: Session) => s.state === 'streaming' && !(s.steps && marksTurns(s.key))
function terminal(s: Session) {
  if (s.state === 'completed' || s.state === 'stopped') return s.state
  return byWrites(s.key) || streams(s) ? 'completed' : 'stopped'
}
// Compute both clocks on writes only. Reading the dashboard, cooling down and
// polling the owner's PID must never extend the lease or advance elapsed time.
function renew(s: Session, detailed: boolean) {
  const silence = streams(s) ? sessionTiming.writes : s.tools ? sessionTiming.tool : sessionTiming.thinking
  s.activeUntil = finished(s.state) ? s.at : s.at + silence
  // The non-detailed Windows activity feed keeps its short terminal hint.
  s.leaseUntil = detailed
    ? Math.max(s.at + sessionTiming.minimum, s.activeUntil + sessionTiming[terminal(s)])
    : s.activeUntil + 2_200
}
function retainedUntil(s: Session, detailed: boolean) {
  // The lease can end up to one heartbeat after the final write. Never
  // evict its counters, model or rate in that last gap.
  return detailed ? Math.max(s.at + sessionTiming.completed, s.leaseUntil) : s.at + recentMillis
}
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
function priority(edge: ToolEdge) {
  if (edge.ended) return edge.state === 'stopped' ? 6 : edge.sample ? 4 : 5
  // Usage normally arrives with its step. Bare counts settle a step afterwards.
  return edge.start ? 0 : !edge.sample ? 2 : edge.counted ? 3 : 1
}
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
  private checks = 0
  constructor(
    readonly since: number,
    readonly detailed = true,
    private readonly notify?: () => void,
  ) {}

  requested(
    key: 'claude' | 'gemini' | 'kimi' | 'qwen',
    session: string,
    at: number,
    pid?: number,
    project?: string,
  ) {
    if (!this.detailed) return
    this.record({ key, session, at, ended: false, start: true, state: 'thinking', pid, project })
  }

  // Lifecycle records can include an entire answer. Only use the scanner's
  // bounded prefix to identify lifecycle, tool and ownership metadata.
  codex(session: string | undefined, prefix: string, model?: string, project?: string) {
    if (!session) return
    // Some writers put timestamp between type and payload. Do not skip
    // arbitrary fields or look for lifecycle names inside a message body.
    const match =
      /"type"\s*:\s*"(event_msg|response_item)"\s*,\s*(?:"timestamp"\s*:\s*"?[\dTtZz.+:-]+"?\s*,\s*)?"payload"\s*:\s*\{\s*"type"\s*:\s*"([a-z_]{1,48})"/.exec(
        prefix,
      )
    if (!match) return
    const [, kind, event] = match
    const turn =
      kind === 'event_msg' && /^(?:task|turn)_(started|completed?|aborted|cancell?ed)$/.exec(event)?.[1]
    if (!turn && !this.detailed) return
    const rest = prefix.slice(match.index + match[0].length)
    const tool =
      kind === 'response_item'
        ? /^(?:function|custom_tool)_call(_output)?$/.exec(event)
        : /^exec_command_(begin|end)$/.exec(event)
    // Current versions replace the agent_* events with whole items. Prompts use
    // the same item type, so accept only an assistant role that directly follows
    // the item's own identifiers, never one further on inside its text.
    const step =
      kind === 'response_item' &&
      (event === 'reasoning' ||
        (event === 'message' &&
          /^(?:\s*,\s*"(?:id|status|phase)"\s*:\s*(?:"[\w-]*"|null))*\s*,\s*"role"\s*:\s*"assistant"/.test(
            rest,
          )))
    const answer = (step && event === 'message') || /^agent_message(?:_delta)?$/.test(event)
    const reasoning = kind === 'event_msg' && /^agent_reasoning(?:_delta)?$/.test(event)
    if (!turn && !tool && !step && !reasoning && !(kind === 'event_msg' && answer)) return
    const at = stamp(/"timestamp"\s*:\s*"?([\dTtZz.+:-]+)/.exec(prefix)?.[1])
    if (!at) return
    const state: State = !turn
      ? answer
        ? 'streaming'
        : 'thinking'
      : turn === 'started'
        ? 'thinking'
        : turn.startsWith('complete')
          ? 'completed'
          : 'stopped'
    let pid: number | undefined
    if (turn === 'started' && this.detailed) {
      // A nested process may belong to a command or plugin, not the agent.
      const owner = /^[^\[{}]*?,\s*"cli(?:Pid|_pid)"\s*:\s*(\d+)\s*[,}]/.exec(rest)
      if (owner) pid = Number(owner[1])
    }
    this.record({
      key: 'codex',
      session,
      at,
      model,
      project,
      state,
      pid,
      ended: finished(state),
      start: turn === 'started',
      progress: !turn,
      step,
      tool: !tool ? undefined : tool[1] === '_output' || tool[1] === 'end' ? 'end' : 'begin',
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
    // Reasoning is billed as output too, but it is not visible progress.
    const state =
      options.state ?? (duration != null ? 'completed' : generated > reasoning ? 'streaming' : 'thinking')
    this.record({
      key,
      session: row.session || key,
      at,
      ended: finished(state),
      state,
      model: row.model,
      project: row.project,
      followup: options.followup,
      counted: !options.state,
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
    // Accept only a project digest already produced by the local usage parser.
    if (this.detailed && edge.project && /^[a-f0-9]{24}$/.test(edge.project)) clean.project = edge.project
    if (edge.start) clean.start = true
    if (edge.followup) clean.followup = true
    if (edge.progress) clean.progress = true
    if (edge.step) clean.step = true
    if (edge.counted) clean.counted = true
    if (edge.summary) clean.summary = true
    if (edge.tool === 'begin' || edge.tool === 'end') clean.tool = edge.tool
    if (
      this.detailed &&
      edge.start &&
      (key === 'claude' || key === 'codex') &&
      typeof edge.pid === 'number' &&
      Number.isSafeInteger(edge.pid) &&
      edge.pid > 1 &&
      edge.pid < 100000
    )
      clean.pid = edge.pid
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
  // A large scan may publish the active files before walking cold history.
  // Never replay a tool begin or terminal event when that scan finishes.
  drain() {
    const batch = this.events()
    this.pending = []
    return batch
  }
  clear(key: Adapter) {
    this.pending = this.pending.filter((e) => e.key !== key)
    for (const [id, session] of this.sessions)
      if (session.key === key) {
        this.detach(session)
        this.sessions.delete(id)
      }
  }
  stop() {
    this.pending = []
    for (const session of this.sessions.values()) this.detach(session)
    this.sessions.clear()
  }
  private detach(session: Session) {
    clearTimeout(session.owner?.timer)
    session.owner = undefined
  }
  // Only trust an explicit CLI PID at turn start after verifying its owner and
  // executable. Never inspect arguments or infer ownership from unrelated CLIs.
  private watchOwner(s: Session, pid: number) {
    if (s.owner?.pid === pid) return
    this.detach(s)
    if (!this.notify || process.platform !== 'darwin' || this.checks >= 4 || Date.now() >= s.leaseUntil)
      return
    const owner: NonNullable<Session['owner']> = { pid }
    s.owner = owner
    const check = () => {
      if (s.owner !== owner) return
      const at = Date.now()
      if (at >= s.leaseUntil) return this.detach(s)
      try {
        process.kill(pid, 0) // Existence test only. No signal is delivered.
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ESRCH') {
          // Apply pending usage before closing. A new turn may already belong
          // to another CLI. An old observer must never stop that new owner.
          if (this.pending.length) this.flush(() => true, at)
          if (s.owner !== owner) return
          this.detach(s)
          s.began += Math.max(0, at - s.activeUntil)
          s.at = s.activeUntil = at
          s.state = 'stopped'
          s.tools = 0
          s.leaseUntil = Math.min(s.leaseUntil, at + sessionTiming.exited)
          this.notify?.()
        } else this.detach(s)
        return
      }
      // Keep verified owners through cooling, including a CLI that quits just
      // after an end_turn. Idle probes do not run at the active cadence.
      const delay = !finished(s.state) && at < s.activeUntil ? 150 : 1000
      owner.timer = setTimeout(check, Math.min(delay, s.leaseUntil - at)).unref()
    }
    this.checks++
    childProcess.execFile(
      '/bin/ps',
      ['-p', String(pid), '-o', 'uid=,ucomm='],
      { timeout: 500, maxBuffer: 256 },
      (error, text) => {
        this.checks--
        if (s.owner !== owner) return
        const match = /^\s*(\d+)\s+(codex|claude)\s*$/.exec(text)
        if (error || !match || Number(match[1]) !== process.getuid?.() || match[2] !== s.key)
          return this.detach(s)
        check()
      },
    )
  }
  private apply(edge: ToolEdge) {
    const { key, at, sample } = edge
    const id = key + ':' + edge.session
    let current = this.sessions.get(id)
    // A tool can run for minutes. Its result still belongs to the open turn.
    if (edge.progress && (!current || finished(current.state) || at >= retainedUntil(current, this.detailed)))
      return
    // A stop-hook summary may follow Esc, an API error or a proper end_turn.
    // It must not change the result or extend its brief visibility.
    if (edge.summary && current && finished(current.state)) return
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
    if (
      current &&
      (current.at > at ||
        (current.at === at && finished(current.state) && (!edge.ended || current.state === 'stopped')))
    )
      return
    const began = at - (sample?.duration ?? 0)
    const continuous = current && !finished(current.state) && (at < current.activeUntil || marksTurns(key))
    if (!current || at >= retainedUntil(current, this.detailed)) {
      if (current) this.detach(current)
      current = {
        key,
        sessionKey: randomUUID(),
        activeUntil: at,
        leaseUntil: at,
        at,
        model: '',
        state: 'thinking',
        began,
        sampledAt: began,
        generatedSinceSample: 0,
        speed: null,
        tokens: 0,
        counts: new Map(),
        tools: 0,
        called: false,
        steps: false,
        heldAt: at,
        held: 0,
      }
      this.sessions.set(id, current)
    }
    if (edge.project) current.project = edge.project
    // Token counts only imply a state when nothing better is known. Codex and
    // Kimi settle a step after its tool, long after that text was visible.
    const state =
      edge.counted && !edge.ended && (current.steps || current.called) ? current.state : edge.state!
    const old = sample && current.counts.get(sample.id)
    if (
      sample &&
      old &&
      old.generated === sample.generated &&
      old.total === sample.total &&
      current.state === state
    )
      return
    if (edge.start || (!continuous && !edge.followup && (sample || !edge.ended))) {
      current.tools = 0
      current.called = false
      current.began = current.sampledAt = began
      current.held = 0
      current.generatedSinceSample = 0
      current.speed = null
      // Tokens, elapsed time and speed all describe the same turn. Earlier
      // turns stay in the ledger. The model remains useful until it changes.
      current.tokens = 0
    }
    if (sample) {
      const { total, generated } = sample
      current.tokens += total - (old?.total ?? 0)
      current.counts.set(sample.id, { total, generated })
      if (current.counts.size > 2048) current.counts.delete(current.counts.keys().next().value!)
      const delta = generated - (old?.generated ?? 0)
      const ms = sample.duration ?? at - current.sampledAt - current.held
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
          current.held = 0
          current.heldAt = at
          current.generatedSinceSample = 0
        }
      }
    }
    // Nothing is generated while a tool runs, so leave that time out of tok/s.
    if (edge.tool === 'begin' && !current.tools++) current.heldAt = at
    if (edge.tool === 'end' && current.tools && !--current.tools) current.held += at - current.heldAt
    if (edge.progress) current.called = !!edge.tool
    if (edge.step) current.steps = true
    current.at = at
    current.model = edge.model || current.model
    // An open call outranks any text that surrounds it in the log.
    current.state = current.tools && !edge.ended ? 'thinking' : state
    if (edge.ended) current.tools = 0
    renew(current, this.detailed)
    if (!edge.ended && edge.pid) this.watchOwner(current, edge.pid)
  }
  private flush(enabled: Enabled, now: number) {
    const edges = this.drain()
    // A synthetic user marker stamped with end_turn must not reset the
    // previous turn's start time, even when starts sort before usage.
    const closed = new Set<string>()
    for (const edge of edges) if (edge.ended) closed.add(edge.key + ':' + edge.session + ':' + edge.at)
    for (const edge of edges) {
      if (edge.start && closed.has(edge.key + ':' + edge.session + ':' + edge.at)) continue
      this.apply(edge)
    }
    for (const [id, session] of this.sessions) {
      if (retainedUntil(session, this.detailed) <= now || session.at > now || !enabled(session.key)) {
        this.detach(session)
        this.sessions.delete(id)
      }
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
  liveSessions(enabled: Enabled, now = Date.now(), dashboard = false): LiveSession[] {
    this.flush(enabled, now)
    const result: LiveSession[] = []
    for (const s of this.sessions.values()) {
      const { activeUntil, leaseUntil } = s
      if (leaseUntil <= now) continue
      const running = now < activeUntil
      const updatedAt = running ? s.at : activeUntil
      // An answer only counts as output right after it is written.
      const quiet = s.state === 'streaming' && now >= s.at + sessionTiming.writes
      const state = !running ? terminal(s) : quiet ? 'thinking' : s.state
      result.push({
        sessionKey: s.sessionKey,
        ...(dashboard && s.project ? { project: s.project } : {}),
        provider: adapters[s.key].name,
        model: s.model,
        state: state === 'completed' && now >= activeUntil + sessionTiming.notice ? 'waiting' : state,
        tokensPerSecond: s.speed,
        sessionTokens: s.tokens,
        elapsedSeconds: (updatedAt - s.began) / 1000,
        updatedAt,
        activeUntil,
        leaseUntil,
        until: running ? activeUntil : leaseUntil,
      })
    }
    return result.sort((a, b) => b.updatedAt - a.updatedAt)
  }
}
