import { isInternalModel } from '../shared/modelNames'
import { sessionAt } from '../shared/sessions'
import childProcess from 'node:child_process'
import { randomUUID } from 'node:crypto'
import {
  adapters,
  directoryKeys,
  sessionRunning,
  sessionTiming,
  type Adapter,
  type LiveSession,
  type Usage,
} from '../shared/types'
import { hash, stamp } from './parse'
import { logMetadata } from './logMetadata'
import { callSignal, type CallState } from './sessionSignals'

export const recentMillis = 60_000
const codexTaskMillis = 600_000
// New local log adapters inherit basic activity even without a lifecycle decoder.
export const liveTools = new Set(
  directoryKeys.filter((key) => !['archive', 'claudeDesktop', 'orcaClaude'].includes(key)),
)
type State = LiveSession['state']
type Enabled = (key: Adapter) => boolean
type Counters = { total: number; generated: number; duration?: number }
export type ToolEdge = {
  key: Adapter
  session: string
  at: number
  ended: boolean
  state?: State
  start?: boolean
  taskStarted?: boolean
  followup?: boolean
  summary?: boolean
  progress?: boolean
  tool?: 'begin' | 'end'
  call?: string
  plan?: boolean
  exitPlan?: boolean
  approval?: 'begin' | 'end'
  compactEnd?: boolean
  // The log names this step itself, so token counts need not imply a state.
  step?: boolean
  // The state was only inferred from token counts.
  counted?: boolean
  pid?: number
  model?: string
  project?: string
  sample?: Counters & { id: string }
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
  rate: TurnRate
  tokens: number
  counts: Map<string, Counters>
  calls: { id?: string; state: CallState; exitPlan?: boolean }[]
  plan: boolean
  planning: boolean
  approvals: (string | undefined)[]
  resumeCompact: boolean
  called: boolean
  steps: boolean
  openTask?: boolean
  heldAt: number
  held: number
  owner?: { pid: number; timer?: NodeJS.Timeout }
}
// Log entries settle whole requests, sometimes in several blocks. Keep the
// two totals in the original units so corrections can subtract from either.
class TurnRate {
  private generated = 0
  private workingMs = 0
  private publishedMs = 0
  value: number | null = null
  add(delta: number, ms: number, correctedDuration: boolean) {
    this.generated = Math.max(0, this.generated + delta)
    this.workingMs += ms
    // Pool short intervals. Replacing an explicit duration is a correction
    // to the whole measurement, even if the difference is under 200 ms.
    const interval = this.workingMs - this.publishedMs
    if (!correctedDuration && interval > 0 && interval < 200) return
    this.publishedMs = this.workingMs
    this.value = this.workingMs >= 200 && this.generated > 0 ? (this.generated * 1000) / this.workingMs : null
  }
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
  if (s.state === 'awaiting') {
    s.activeUntil = s.at
    s.leaseUntil = s.at + sessionTiming.completed
    return
  }
  // A Codex task_started opens an explicit turn. Only real writes can
  // restart its silence allowance, never a successful process check.
  const thought = s.openTask ? codexTaskMillis : sessionTiming.thinking
  const silence =
    s.state === 'compacting'
      ? s.key === 'codex'
        ? thought
        : sessionTiming.compact
      : s.calls.length || s.state === 'executing'
        ? sessionTiming.tool
        : streams(s)
          ? sessionTiming.writes
          : thought
  s.activeUntil = finished(s.state) ? s.at : s.at + silence
  // The non-detailed legacy activity feed keeps its short terminal hint.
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
  if (typeof model !== 'string' || !model || model.length > 128) return ''
  if (isInternalModel(model)) return model
  const name = model.replace(/^(models|openai|anthropic|google|moonshotai|z-ai|deepseek|qwen)\//i, '')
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
    plan?: boolean,
  ) {
    if (!this.detailed) return
    this.record({
      key,
      session,
      at,
      ended: false,
      start: true,
      state: plan ? 'planning' : 'thinking',
      pid,
      project,
      plan,
    })
  }

  // Production callers pass only projected metadata, not log text.
  codex(session: string | undefined, record: any, model?: string, project?: string, plan?: boolean) {
    if (!session) return
    if (typeof record === 'string') {
      try {
        record = logMetadata(Buffer.from(record))
      } catch {
        // Legacy scanners supplied only a 240-byte prefix. Accept an explicit
        // assistant role in the item header, never a nested role or a partial end.
        const header =
          /^\{\s*"timestamp"\s*:\s*"?([\dTtZz.+:-]+)"?\s*,(?:\s*"ordinal"\s*:\s*\d+\s*,)?\s*"type"\s*:\s*"response_item"\s*,\s*"payload"\s*:\s*\{\s*"type"\s*:\s*"message"(?:\s*,\s*"(?:id|status|phase)"\s*:\s*(?:"[\w-]*"|null))*\s*,\s*"role"\s*:\s*"assistant"/.exec(
            record,
          )
        if (!header) return
        record = {
          timestamp: header[1],
          type: 'response_item',
          payload: { type: 'message', role: 'assistant' },
        }
      }
    }
    if (!record) return
    const { type: kind, payload: p } = record
    const at = stamp(record.timestamp)
    if (!at) return
    const common = { key: 'codex' as const, session, at, model, project, ended: false }
    const event = p?.type
    const msg = kind === 'event_msg'
    const item = kind === 'response_item'
    if (msg && /^(?:task|turn)_(started|completed?|aborted|cancell?ed)$/.test(event)) {
      const start = event.endsWith('_started')
      this.record({
        ...common,
        start,
        taskStarted: event === 'task_started',
        ended: !start,
        plan: start ? plan : undefined,
        state: start ? 'thinking' : event.includes('_complete') ? 'completed' : 'stopped',
        pid: start ? (p.cliPid ?? p.cli_pid) : undefined,
      })
      return
    }
    if (!this.detailed) return
    if (kind === 'turn_context') {
      if (typeof p?.collaboration_mode?.mode === 'string')
        this.record({
          ...common,
          model: p.model ?? p.collaboration_mode.settings?.model ?? model,
          plan: p.collaboration_mode.mode === 'plan',
        })
    } else if (
      kind === 'compacted' ||
      (item && event === 'compaction') ||
      (msg && event === 'context_compacted')
    ) {
      this.record({ ...common, state: 'compacting', step: true })
    } else if (
      msg &&
      /^(?:exec_approval_request|apply_patch_approval_request|request_user_input)$/.test(event)
    ) {
      const { call } = callSignal(false, p.call_id)
      this.record({ ...common, state: 'awaiting', call, approval: call ? 'begin' : undefined })
    } else if (
      msg &&
      /^(?:exec_approval_response|apply_patch_approval_response|request_user_input_response)$/.test(event)
    ) {
      const { call } = callSignal(false, p.call_id)
      this.record({ ...common, state: 'thinking', progress: true, call, approval: call ? 'end' : undefined })
    } else if (
      (item && /^(?:function|custom_tool)_call(?:_output)?$/.test(event)) ||
      (msg && /^exec_command_(?:begin|end)$/.test(event))
    ) {
      const begin = !(event.endsWith('_output') || event.endsWith('_end'))
      const signal = callSignal(begin, p.call_id, p.name)
      this.record({
        ...common,
        progress: true,
        ...signal,
        approval: signal.call && event === 'exec_command_begin' ? 'end' : undefined,
      })
    } else if (item && (event === 'reasoning' || (event === 'message' && p.role === 'assistant'))) {
      this.record({
        ...common,
        progress: true,
        step: true,
        state: event === 'message' ? 'streaming' : 'thinking',
      })
    } else if (msg && /^agent_(?:message|reasoning)(?:_delta)?$/.test(event)) {
      this.record({
        ...common,
        progress: true,
        state: event.startsWith('agent_message') ? 'streaming' : 'thinking',
      })
    }
  }
  committed(row: Usage, options: { at?: number; state?: State; followup?: boolean; plan?: boolean } = {}) {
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
      plan: options.plan,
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
      edge.at <= now - (this.detailed && edge.key === 'codex' && edge.ended && !edge.sample
        ? codexTaskMillis : recentMillis) ||
      edge.at > now ||
      !Number.isFinite(edge.at)
    )
      return
    // Construct a fresh allowlisted object at the worker boundary. Neither a
    // usage row nor paths, raw session/request IDs or log text can cross it.
    const { key, at, sample } = edge
    const state: State =
      edge.state === 'awaiting'
        ? 'awaiting'
        : edge.ended
          ? edge.state === 'stopped'
            ? 'stopped'
            : 'completed'
          : edge.state && sessionRunning(edge.state)
            ? edge.state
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
    if (this.detailed && key === 'codex' && edge.start && edge.taskStarted) clean.taskStarted = true
    if (edge.followup) clean.followup = true
    if (edge.progress) clean.progress = true
    if (edge.step) clean.step = true
    if (edge.counted) clean.counted = true
    if (edge.summary) clean.summary = true
    if (edge.tool === 'begin' || edge.tool === 'end') {
      clean.tool = edge.tool
      if (edge.tool === 'begin' && edge.exitPlan) clean.exitPlan = true
    }
    if (edge.approval === 'begin' || edge.approval === 'end') clean.approval = edge.approval
    if ((clean.approval || clean.tool) && typeof edge.call === 'string' && edge.call)
      clean.call = digest(edge.call)
    if (typeof edge.plan === 'boolean') clean.plan = edge.plan
    if (edge.compactEnd) clean.compactEnd = true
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
          s.calls = []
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
    if (
      edge.progress &&
      ((!current && edge.tool !== 'begin') ||
        (current && (finished(current.state) || at >= retainedUntil(current, this.detailed))))
    )
      return
    // A stop-hook summary may follow Esc, an API error or a proper end_turn.
    // It must not change the result or extend its brief visibility.
    if (edge.compactEnd && current?.state !== 'compacting') return
    if (edge.summary && current && (finished(current.state) || current.state === 'awaiting')) return
    if (edge.ended && edge.state !== 'stopped' && current?.state === 'awaiting' && !sample) return
    // Claude may write progress and stop markers for the same request.
    // A correction must never create or resurrect an inactive request.
    if (
      edge.followup &&
      (!sample ||
        !current?.counts.has(sample.id) ||
        (finished(current.state) && current.state !== edge.state) ||
        at >= current.at + recentMillis)
    )
      return
    if (edge.start && current && at === current.at && edge.plan == null && current.state !== 'awaiting')
      return
    if (
      current &&
      (current.at > at ||
        (current.at === at &&
          finished(current.state) &&
          (!edge.ended || (current.state === 'stopped' && !edge.followup))))
    )
      return
    const began = at - (sample?.duration ?? 0)
    const continuous =
      current &&
      !finished(current.state) &&
      (at < current.activeUntil ||
        marksTurns(key) ||
        (current.state === 'awaiting' && at < current.leaseUntil))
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
        rate: new TurnRate(),
        tokens: 0,
        counts: new Map(),
        calls: [],
        planning: false,
        plan: false,
        approvals: [],
        resumeCompact: false,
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
    let state =
      edge.counted &&
      !edge.ended &&
      continuous &&
      (current.steps || current.called || current.state === 'awaiting' || current.state === 'compacting')
        ? current.state
        : edge.state!
    // Late settlement of a token sample cannot restart a quiet output or
    // extend the four-second compaction hint inside a still-open Codex turn.
    if (edge.counted && continuous && key === 'codex' && !edge.ended) {
      if (state === 'streaming' && current.steps && at >= current.at + sessionTiming.writes)
        state = 'thinking'
      if (state === 'compacting' && at >= current.at + sessionTiming.compactNotice) state = 'thinking'
    }
    if (edge.compactEnd) state = current.resumeCompact ? 'thinking' : 'completed'
    const ended = finished(state)
    let old = sample && current.counts.get(sample.id)
    if (
      sample &&
      old &&
      old.generated === sample.generated &&
      old.total === sample.total &&
      old.duration === sample.duration &&
      (at === current.at || sample.duration != null) &&
      current.state === state
    )
      return
    if (edge.start || (!continuous && !edge.followup && (sample || !edge.ended))) {
      current.openTask = edge.taskStarted
      current.calls = []
      // Claude's mode can be announced in a separate frame before the next
      // user turn. A checklist alone never carries over into the next turn.
      if (key !== 'claude' || !continuous) current.plan = false
      current.planning = current.plan
      current.approvals = []
      current.steps = false
      current.called = false
      current.began = current.sampledAt = began
      current.held = 0
      current.rate = new TurnRate()
      current.counts.clear()
      old = undefined
      // Tokens, elapsed time and speed all describe the same turn. Earlier
      // turns stay in the ledger. The model remains useful until it changes.
      current.tokens = 0
    }
    if (edge.plan != null) current.plan = current.planning = edge.plan
    // A tool starts a planning phase. A database snapshot only describes
    // that row and must yield to the next snapshot (e.g. OpenCode build).
    if (edge.tool === 'begin' && edge.state === 'planning') current.planning = true
    const calls = current.calls
    const wasHeld = calls.length > 0 || (!edge.start && current.state === 'awaiting')
    const index = edge.call ? calls.findIndex((c) => c.id === edge.call) : -1
    if (edge.tool === 'begin') {
      // A Codex approval can be followed by exec_command_begin for the
      // original function_call. Resume it without counting the call twice.
      if (index >= 0) {
        if (current.state !== 'awaiting' || calls[index].state !== 'executing') return
      } else
        calls.push({
          id: edge.call,
          state: edge.state === 'planning' || edge.state === 'awaiting' ? edge.state : 'executing',
          exitPlan: edge.exitPlan,
        })
    } else if (edge.tool === 'end') {
      // An unrelated parallel result must never resolve an approval.
      const match = index >= 0 ? index : edge.call ? calls.findIndex((c) => !c.id) : 0
      if (match < 0 || !calls.length) return
      if (calls[match].exitPlan) current.plan = current.planning = false
      calls.splice(match, 1)
    }
    if (edge.approval === 'begin') {
      if (!edge.call || !current.approvals.includes(edge.call)) current.approvals.push(edge.call)
    } else if (edge.approval === 'end' || (key === 'codex' && edge.tool === 'end' && edge.call)) {
      const match = edge.call ? current.approvals.indexOf(edge.call) : 0
      if (match >= 0 && match < current.approvals.length) current.approvals.splice(match, 1)
      else if (!edge.tool) return
    }
    if (edge.state === 'compacting' && current.state !== 'compacting') current.resumeCompact = !!continuous
    if (state === 'completed' && (current.plan || current.state === 'awaiting')) state = 'awaiting'
    if (ended && state !== 'awaiting') {
      current.calls = []
      current.approvals = []
    } else if (current.approvals.length || calls.some((c) => c.state === 'awaiting')) {
      state = 'awaiting'
    } else if (state !== 'awaiting' && state !== 'compacting') {
      if (calls.some((c) => c.state === 'executing')) state = 'executing'
      else if (state === 'thinking' && current.planning) state = 'planning'
    }
    if (current.state === 'awaiting' && !edge.start && continuous) {
      // Waiting is not work. Keep the same turn and subtract the human delay
      // from both elapsed time and the next speed measurement.
      if (state === 'awaiting' && !sample) return
      if (state !== 'awaiting') current.began += at - current.at
    }
    const held = current.calls.length > 0 || state === 'awaiting'
    if (wasHeld && !held && !edge.start && continuous) current.held += at - current.heldAt
    if (sample) {
      const { total, generated, duration } = sample
      current.tokens += total - (old?.total ?? 0)
      current.counts.set(sample.id, { total, generated, duration })
      if (current.counts.size > 2048) current.counts.delete(current.counts.keys().next().value!)
      // Without a turn start or recorded duration the first snapshot is only
      // a baseline. Subsequent blocks add elapsed work even for a zero delta.
      if (duration != null || continuous || edge.followup) {
        const heldMs = current.held + (wasHeld && held ? at - current.heldAt : 0)
        const ms = duration == null
          ? at - current.sampledAt - heldMs
          : duration - (old?.duration ?? 0)
        current.rate.add(generated - (old?.generated ?? 0), ms, duration != null && old?.duration != null)
      }
      current.sampledAt = current.heldAt = at
      current.held = 0
    }
    if (!wasHeld && held) current.heldAt = at
    if (edge.progress) current.called = !!edge.tool
    if (edge.step) current.steps = true
    current.model = edge.model || current.model
    if (
      continuous &&
      !edge.start &&
      current.state === state &&
      (state === 'awaiting' || (state === 'compacting' && edge.counted))
    )
      return
    if (ended) current.openTask = false
    current.at = at
    current.state = state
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
      // A sleep can outlast the statistics window. Pass late terminal frames
      // through the scan worker, but only retire a known, still open task.
      if (edge.key === 'codex' && edge.ended && edge.at <= now - recentMillis &&
        !this.sessions.get('codex:' + edge.session)?.openTask) continue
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
      result.push(
        sessionAt(
          {
            sessionKey: s.sessionKey,
            ...(dashboard && s.project ? { project: s.project } : {}),
            provider: adapters[s.key].name,
            model: s.model,
            state: s.state,
            tokensPerSecond: s.rate.value,
            sessionTokens: s.tokens,
            elapsedSeconds: (s.at - s.began) / 1000,
            updatedAt: s.at,
            activeUntil,
            leaseUntil,
            until: now < activeUntil ? activeUntil : leaseUntil,
          },
          now,
        ),
      )
    }
    return result.sort((a, b) => b.updatedAt - a.updatedAt)
  }
}
