import {
  readdirSync,
  lstatSync,
  openSync,
  readSync,
  closeSync,
  existsSync,
  readFileSync,
  constants,
} from 'node:fs'
import { join, relative, basename } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import { type Adapter, type Source, type Usage, type WindowInfo, type LiveSession } from '../shared/types'
import { callSignal, calls } from './sessionSignals'
import { indexMetadata, logMetadata } from './logMetadata'
import { claudeState, recentMillis, type LocalActivity, type ToolEdge } from './activity'
import { antigravityReaderVersion, readAntigravity, databaseStamp } from './antigravityUsage'
import { quotaPlatforms, vendorOf } from '../shared/types'
import { safeConversationDir, discoversLogs, logRoots, logRootState } from './windowsLogs'
import { scanOrca } from './orca'
import { type Store } from './store'
import { insideProfiles } from './profiles'
import { hash, normalize, anon, stamp, type Cursor } from './parse'

export const liveScanBatch = { minimumFiles: 128, limit: 8 } as const

type Checkpoint = {
  offset: number
  mtime: number
  ctime?: number
  loggedSession?: string | null
  inode: number
  state: Cursor
  signature: string
  readerVersion?: number
  inferred?: Record<string, string>
  skipped: number
  until?: number
  lastTurn?: number
  lastTurnId?: string
  compactStarted?: boolean
  lastFrame?: number
  lastTools?: { at: number; signature: string }
  lastClaudeSample?: { request: string; at: number; signature: string }
}
// The log reader supplies only presence flags, never the text itself.
function answers(content: unknown): boolean {
  return (
    content === true ||
    (Array.isArray(content) &&
      content.some((part) => (part?.type ?? 'text') === 'text' && !!part?.text && !part.thought))
  )
}
// The state a record names by itself, or undefined if it only has token counts.
function stateOf(key: Adapter, d: any): LiveSession['state'] | undefined {
  if (key === 'kimi') {
    if (d.message?.type === 'ContentPart' && answers([d.message.payload])) return 'streaming'
    return kimiSteps.has(d.message?.type) ? 'thinking' : undefined
  }
  if (!['gemini', 'model', 'assistant'].includes(d.type)) return
  const content = d.message?.content ?? d.message?.parts ?? d.content ?? d.parts
  if (key === 'claude') {
    // A subagent finishing its own answer leaves the calling session at work.
    if (d.isSidechain || d.agentId) return 'thinking'
    const reason = claudeState(d.message?.stop_reason ?? d.stop_reason)
    return reason ?? (answers(content) ? 'streaming' : 'thinking')
  }
  return content == null ? undefined : answers(content) ? 'streaming' : 'thinking'
}
const kimiSteps = new Set(['StepBegin', 'ContentPart', 'ThinkPart'])

// Check the allowlist on raw bytes so historical, unrelated and large tool
// records can skip JSON decoding. In particular, system end frames have no usage.
const claudeSignals = [
  '"user"',
  '"assistant"',
  '"turn_duration"',
  '"stop_hook_summary"',
  '"isApiErrorMessage"',
  '"stop_reason"',
  '"tool_use"',
  '"tool_result"',
  '"compact_boundary"',
  '"isCompactSummary"',
  '/compact',
  '/autocompact',
  '"permissionMode"',
  '"mode"',
  '"EnterPlanMode"',
  '"ExitPlanMode"',
  '"AskUserQuestion"',
  '"TodoWrite"',
  '"update_plan"',
].map((value) => Buffer.from(value))
function needsClaudeRecord(line: Buffer, turns: boolean) {
  return line.includes('"usage"') || (turns && claudeSignals.some((signal) => line.includes(signal)))
}

// Several clients label tool responses as "user". Check event flags and
// block discriminators only. Never examine text, arguments or tool results.
function userTurn(d: any) {
  if (
    d.type !== 'user' ||
    d.isMeta ||
    d.isCompactSummary ||
    d.isSidechain ||
    d.isSynthetic ||
    d.isVisibleInTranscriptOnly ||
    d.agentId ||
    d.parentToolUseID ||
    d.parentToolUseId ||
    d.sourceToolAssistantUUID ||
    d.toolUseResult != null ||
    d.tool_use_id ||
    d.toolCallId ||
    d.toolCalls?.length ||
    d.toolResults?.length ||
    (d.message?.role && d.message.role !== 'user') ||
    d.control === 'local' ||
    d.control === 'compact'
  )
    return false
  const blocks = d.message?.content ?? d.content
  return (
    !Array.isArray(blocks) ||
    !blocks.some(
      (block) =>
        block &&
        typeof block === 'object' &&
        (block.type === 'tool_result' ||
          block.type === 'tool_use' ||
          'functionResponse' in block ||
          'functionCall' in block ||
          'tool_use_id' in block),
    )
  )
}
export function files(key: Adapter, dir: string, unavailable?: (error: unknown) => void, ledger?: string) {
  if (ledger && insideProfiles(ledger, dir)) return []
  if (key === 'antigravity') {
    if (!safeConversationDir(dir)) return []
    return readdirSync(dir, { withFileTypes: true })
      .filter((f) => f.isFile() && !f.name.startsWith('.') && f.name.endsWith('.db'))
      .map((f) => join(dir, f.name))
  }
  const found: string[] = []
  const walk = (p: string, depth: number) => {
    if (depth > (key === 'claudeDesktop' ? 2 : 14)) return
    let entries
    try {
      entries = readdirSync(p, { withFileTypes: true })
    } catch (error) {
      if (!unavailable) throw error
      unavailable(error)
      return
    }
    for (const f of entries) {
      if (f.name.startsWith('.') || f.isSymbolicLink()) continue
      const path = join(p, f.name)
      if (f.isDirectory()) {
        if (ledger && f.name.toLowerCase() === 'profiles' && insideProfiles(ledger, path)) continue
        if (!['node_modules', '.git'].includes(f.name)) walk(path, depth + 1)
        continue
      }
      if (!f.isFile()) continue
      const portable = path.replaceAll('\\', '/')
      const match =
        key === 'claudeDesktop'
          ? /^local_[a-zA-Z0-9_-]+\.json$/.test(f.name)
          : key === 'gemini'
            ? /\/chats\/(?:[^/]+\/)?[^/]+\.jsonl?$/.test(portable)
            : key === 'qwen'
              ? /\/chats\/(archive\/)?[^/]+\.jsonl$/.test(portable)
              : key === 'kimi'
                ? f.name === 'wire.jsonl'
                : /\.jsonl$/i.test(f.name)
      if (match) found.push(path)
    }
  }
  if (key === 'zcode') {
    const db = join(dir, 'db/db.sqlite'),
      roll = join(dir, 'rollout')
    if (existsSync(db) && lstatSync(db).isFile() && !lstatSync(join(dir, 'db')).isSymbolicLink())
      found.push(db)
    if (existsSync(roll) && lstatSync(roll).isDirectory())
      for (const name of readdirSync(roll))
        if (/^model-io-.+\.jsonl$/.test(name) && lstatSync(join(roll, name)).isFile())
          found.push(join(roll, name))
  } else if (key === 'opencode') {
    const db = join(dir, 'opencode.db')
    if (existsSync(db) && lstatSync(db).isFile()) found.push(db)
  } else walk(dir, 0)
  return found
}
function signature(fd: number, offset: number) {
  const buf = Buffer.alloc(Math.min(offset, 256))
  readSync(fd, buf, 0, buf.length, offset - buf.length)
  return hash(buf.toString('base64'))
}
function scanDatabase(
  file: string,
  key: Adapter,
  from: number,
  emit: (d: any) => void,
  activity?: LocalActivity,
) {
  const db = new DatabaseSync(file, { readOnly: true })
  let until = from
  try {
    db.exec('pragma query_only=on; pragma trusted_schema=off; pragma busy_timeout=2000')
    const earliest = activity?.detailed ? Math.max(activity.since, Date.now() - recentMillis) : Infinity
    if (key === 'opencode') {
      const q =
        db.prepare(`select m.id,m.session_id as sessionID,s.directory,m.time_created as created,m.time_updated as updated,
    json_extract(m.data,'$.modelID') as modelID,json_extract(m.data,'$.providerID') as providerID,
    json_extract(m.data,'$.tokens') as tokens,json_extract(m.data,'$.time.completed') as completed,
    json_extract(m.data,'$.agent')='plan' as plan,json_extract(m.data,'$.finish') as finish,
    json_extract(m.data,'$.mode')='compaction' or json_extract(m.data,'$.summary')=1 as compact
    from message m left join session s on s.id=m.session_id where m.time_updated>=? and json_extract(m.data,'$.role')='assistant'`)
      for (const r of q.iterate(Math.max(0, from - 60000))) {
        const at = stamp(r.updated)
        const session = anon(r.sessionID)
        const awaiting = r.plan && r.finish === 'stop'
        if (r.tokens && r.completed) {
          emit({ ...r, role: 'assistant', tokens: JSON.parse(String(r.tokens)), awaiting })
        } else if (at && at >= earliest && session && (!r.completed || awaiting)) {
          activity?.record({
            key,
            session,
            at,
            ended: false,
            model: String(r.modelID ?? ''),
            project: anon(r.directory),
            state: awaiting
              ? 'awaiting'
              : r.compact
                ? 'compacting'
                : r.finish === 'tool-calls'
                  ? 'executing'
                  : r.plan
                    ? 'planning'
                    : 'thinking',
          })
        }
        until = Math.max(until, Number(r.updated))
      }
    } else {
      const cols = db
        .prepare('pragma table_info(model_usage)')
        .all()
        .map((r) => r.name)
      const fields = [
        'provider_id',
        'duration_ms',
        'cache_read_input_tokens',
        'cache_creation_input_tokens',
        'reasoning_tokens',
        'computed_total_tokens',
        'trace_id',
      ]
        .filter((k) => cols.includes(k))
        .map((k) => 'm.' + k)
      const date = cols.includes('completed_at') ? 'coalesce(m.completed_at,m.started_at)' : 'm.started_at'
      const q =
        db.prepare(`select m.id,m.session_id,s.directory,m.model_id,m.started_at,m.status,m.input_tokens,m.output_tokens,${date} as updated ${fields.length ? ',' + fields.join(',') : ''}
   from model_usage m left join session s on m.session_id=s.id where (m.status='completed' and ${date}>=?) or (m.status in ('running','started','pending','in_progress','streaming','processing') and m.started_at>=?)`)
      for (const r of q.iterate(Math.max(0, from - 60000), earliest)) {
        if (r.status !== 'completed') {
          const at = stamp(r.started_at),
            session = anon(r.session_id)
          if (session && at && at >= earliest)
            activity?.record({
              key,
              session,
              at,
              ended: false,
              state: 'thinking',
              model: String(r.model_id ?? ''),
              project: anon(r.directory),
            })
          continue
        }
        emit({
          type: 'model_io',
          requestId: r.id,
          traceId: r.trace_id,
          directory: r.directory,
          model: { modelId: r.model_id, providerId: r.provider_id },
          startedAt: r.started_at,
          completedAt: r.updated,
          durationMs: r.duration_ms,
          sessionId: r.session_id,
          response: {
            usage: {
              inputTokens: r.input_tokens,
              outputTokens: r.output_tokens,
              cacheReadTokens: r.cache_read_input_tokens,
              cacheWriteTokens: r.cache_creation_input_tokens,
              reasoningTokens: r.reasoning_tokens,
              totalTokens: r.computed_total_tokens,
            },
          },
        })
        until = Math.max(until, Number(r.updated))
      }
    }
  } finally {
    db.close()
  }
  return until
}
// The desktop index has activity and session identifiers only. Never infer tokens from it.
type IndexMeta = { ids: string[]; latest: number }
const indexCache = new WeakMap<Store, Map<string, IndexMeta>>()
function readIndex(path: string): IndexMeta {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW)
  try {
    const d = indexMetadata(readFileSync(fd))
    const ids = [
      d.cliSessionId,
      d.lastAssistantCliSessionId,
      ...(Array.isArray(d.priorCliSessionIds) ? d.priorCliSessionIds : []),
    ]
      .filter((x) => typeof x === 'string' && x)
      .map((id) => hash(id))
    return { ids, latest: Math.max(stamp(d.lastActivityAt) || 0, stamp(d.lastTurnEdgeAt) || 0) }
  } finally {
    closeSync(fd)
  }
}
function desktopIndex(store: Store, list: string[], sessions?: Set<string>, force = false) {
  // Retain only hashed identifiers and timestamps, even for a cached hit.
  const prior = force ? undefined : indexCache.get(store)
  const next = new Map<string, IndexMeta>()
  const desktopIds = new Set<string>()
  const indexed = new Set<string>(),
    matched = new Set<string>()
  let latest = 0,
    errors = 0
  for (const path of list) {
    try {
      const stat = lstatSync(path)
      if (!stat.isFile() || stat.size > 16 * 1024 * 1024) throw Error()
      const key = hash(path, stat.dev, stat.ino, stat.size, stat.mtimeMs, stat.ctimeMs)
      const entry = prior?.get(key) ?? readIndex(path)
      next.set(key, entry)
      if (!entry.ids.length) continue
      // The same Desktop index may remain in both the old and migrated roots.
      const registration = hash(basename(path).toLowerCase())
      indexed.add(registration)
      for (const id of entry.ids) desktopIds.add(id)
      if (entry.ids.some((id) => sessions?.has(id))) matched.add(registration)
      latest = Math.max(latest, entry.latest)
    } catch {
      errors++
    }
  }
  indexCache.set(store, next)
  return {
    desktopIds: Array.from(desktopIds),
    matches: sessions ? matched.size : undefined,
    indexSize: indexed.size,
    latest: latest || undefined,
    errors,
  }
}
export function scanSource(
  store: Store,
  src: Source,
  force = false,
  sessions?: Set<string>,
  activity?: LocalActivity,
  hot?: number[],
  flush?: () => void,
) {
  const { key, dir } = src
  let added = 0,
    skipped = 0,
    errors = 0,
    count = 0,
    bytes = 0
  const get = store.db.prepare('SELECT value FROM cursors WHERE file=?'),
    save = store.db.prepare('INSERT OR REPLACE INTO cursors VALUES(?,?)')
  const report = (status: string, details: Partial<Source> = {}) =>
    store.set('sync:' + key, { status, checked: Date.now(), files: count, skipped, added, ...details })
  const automatic = discoversLogs(src)
  function unavailable(error: unknown) {
    // A rename during enumeration is routine (Codex sessions → archive).
    // Other failures remain visible and will be retried without a new write.
    if ((error as NodeJS.ErrnoException)?.code !== 'ENOENT') errors++
  }
  try {
    const list: string[] = []
    let available = false
    for (const root of logRoots(src)) {
      if (key === 'antigravity' && !safeConversationDir(root)) continue
      const state = logRootState(root)
      if (state !== 'directory') {
        if (state === 'missing' || (automatic && state === 'invalid')) continue
        // A protected optional Store cache is not an error on another,
        // accessible installation. A selected root must still report it.
        if (!automatic || root === dir) errors++
        continue
      }
      available = true
      if (key === 'orcaClaude') {
        if (insideProfiles(store.dir, root)) continue
        return scanOrca(store, src, force)
      }
      try {
        for (const file of files(key, root, unavailable, store.dir)) list.push(file)
      } catch (error) {
        unavailable(error)
      }
    }
    if (!available) {
      report(errors ? '无法读取目录' : '未找到目录')
      return { added, bytes }
    }
    count = list.length
    if (key === 'claudeDesktop') {
      const { errors: invalid, ...info } = desktopIndex(store, list, sessions, force)
      skipped = invalid + errors
      report(skipped ? '部分索引无法读取' : count ? '已检查' : '暂无会话', info)
      return { added, bytes }
    }
    // Hints are positions only. A rename or concurrent insertion may change
    // their meaning, but cannot add a path or skip any file in this scan.
    const first = new Set<number>()
    if (
      !force &&
      activity?.detailed &&
      hot &&
      count >= liveScanBatch.minimumFiles &&
      (key === 'claude' || key === 'codex')
    ) {
      for (const i of hot.slice(0, liveScanBatch.limit))
        if (Number.isInteger(i) && i >= 0 && i < count) first.add(i)
    }
    const ordered = first.size
      ? [...Array.from(first, (i) => list[i]), ...list.filter((_, i) => !first.has(i))]
      : list
    let remaining = first.size
    for (const file of ordered)
      try {
        const stat = lstatSync(file)
        if (!stat.isFile()) continue
        const db = /\.(db|sqlite)$/.test(file),
          doc = file.endsWith('.json')
        const cid = hash(key, file),
          raw = force && key !== 'antigravity' ? undefined : get.get(cid)
        const prev: Checkpoint | undefined = raw ? JSON.parse(String(raw.value)) : undefined
        if (key === 'antigravity') {
          const stamp = databaseStamp(file)
          if (!stamp) continue
          const readerVersion = antigravityReaderVersion
          if (prev?.readerVersion === readerVersion && prev.signature === stamp.signature) {
            skipped += prev.skipped
            continue
          }
          const oldReader = prev?.signature === stamp.signature ? (prev.readerVersion ?? 1) : undefined
          const { calls, invalid } = readAntigravity(file, oldReader)
          bytes += stamp.size
          skipped += invalid
          added += store.tx(() => {
            let count = 0,
              corrected = false
            // Remember only inferred IDs in this file's checkpoint. A later
            // generation can make a previously unique code ambiguous.
            const guesses: Record<string, string> = {}
            for (const { at, inferred, legacyModel, ...call } of calls) {
              const u: Usage = {
                ...call,
                timestamp: at,
                source: key,
                device: store.device,
                platform: quotaPlatforms.gemini,
                client: quotaPlatforms.gemini,
                request: call.id,
                requests: 1,
                cached: call.read,
                session: hash('antigravity', basename(file, '.db')),
                vendor: vendorOf(call.model),
                confidence: '记录',
              }
              const previous = prev?.inferred?.[call.id] ?? legacyModel
              const inserted = store.write(u)
              const changed = !inserted && store.correctGemini(u, stamp.mtime, { previous, inferred })
              count += inserted
              if (changed) corrected = true
              if (inferred && call.model && (inserted || changed || previous === call.model))
                guesses[call.id] = call.model
            }
            if (corrected) store.set('epoch', randomUUID())
            save.run(
              cid,
              JSON.stringify({
                readerVersion,
                signature: stamp.signature,
                skipped: invalid,
                inferred: guesses,
              }),
            )
            return count
          })
          // The metadata watcher alone signals activity. Replays are not live turns.
          continue
        }
        const mtime = stat.mtimeMs + (db && existsSync(file + '-wal') ? lstatSync(file + '-wal').mtimeMs : 0)
        const same = prev && prev.inode === stat.ino
        // Restoring a file can preserve both length and mtime. Match the
        // watcher metadata so its change signal survives the cursor check.
        if (
          same &&
          mtime === prev.mtime &&
          stat.size === prev.offset &&
          (prev.ctime === undefined || stat.ctimeMs === prev.ctime)
        ) {
          skipped += prev.skipped
          if (key === 'claude' && prev.loggedSession !== null) {
            const session = prev.loggedSession ?? prev.state.session
            if (session) sessions?.add(session)
          }
          continue
        }
        const parts = relative(dir, file).split(/[\\/]/)
        const detailed = activity?.detailed && key !== 'archive'
        // Keep the normal fast path for historical files and the Windows bar.
        const recent = detailed && mtime >= Math.max(activity.since, Date.now() - recentMillis) - 1000
        const turns =
          recent &&
          (key === 'gemini' || key === 'qwen' ? parts.at(-2) === 'chats' : !parts.includes('subagents'))
        // A manual verification rebuilds usage from byte zero. It may race a
        // live write, so retain the prior timeline watermark independently.
        const old = force && turns ? get.get(cid) : undefined
        const timeline: Checkpoint | undefined = old ? JSON.parse(String(old.value)) : prev
        const cp: Checkpoint = {
          offset: 0,
          mtime,
          ctime: discoversLogs(src) ? stat.ctimeMs : undefined,
          loggedSession: key === 'claude' ? null : undefined,
          lastTurn: turns ? (timeline?.lastTurn ?? 0) : undefined,
          lastTurnId: turns ? timeline?.lastTurnId : undefined,
          compactStarted: turns ? timeline?.compactStarted : undefined,
          lastFrame: turns ? (timeline?.lastFrame ?? 0) : undefined,
          inode: stat.ino,
          signature: '',
          skipped: 0,
          state: {
            session: anon(
              key === 'kimi'
                ? parts[1]
                : key === 'claude'
                  ? basename(file).replace(/\.jsonl$/i, '')
                  : basename(file),
            ),
            project: ['gemini', 'qwen', 'kimi'].includes(key) ? anon(parts[0]) : undefined,
          },
        }
        const rows: Usage[] = [],
          gemini = key === 'gemini' ? new Map<string, Usage>() : undefined,
          states = detailed ? new WeakMap<Usage, LiveSession['state']>() : undefined,
          claude = detailed && key === 'claude' ? new Map<string, Usage>() : undefined,
          claudeEnds = claude ? new WeakMap<Usage, ToolEdge>() : undefined,
          limits = new Map<string, WindowInfo>()
        let appended = !prev && !force,
          toolStarted = false
        function emit(d: any) {
          if (!d || typeof d !== 'object') {
            cp.skipped++
            return
          }
          if (key === 'gemini' && Array.isArray(d.messages)) {
            cp.state.session = anon(d.sessionId) ?? cp.state.session
            cp.state.project = anon(d.projectHash) ?? cp.state.project
            for (const m of d.messages) emit(m)
            return
          }
          const { row, windows, invalid } = normalize(key, d, cp.state, store.device)
          const abort =
            turns && key === 'claude' && (d.isApiErrorMessage === true || d.control === 'interrupt')
          const state = abort
            ? 'stopped'
            : !detailed
              ? undefined
              : key === 'opencode'
                ? d.awaiting
                  ? 'awaiting'
                  : 'completed'
                : key === 'zcode' && d.completedAt
                  ? 'completed'
                  : stateOf(key, d)
          if (turns && !db && key !== 'codex' && !d.isSidechain && !d.agentId) {
            const at = stamp(key === 'kimi' ? (d.time ?? d.timestamp) : (d.timestamp ?? d.created_at))
            const session =
              key === 'claude' ? (anon(d.sessionId || d.session_id) ?? cp.state.session) : cp.state.session
            // A terminal system frame can omit sessionId. Carry only the digest.
            if (key === 'claude' && session) cp.state.session = session
            const valid = at && at <= Date.now()
            // Rewritten Gemini documents and atomic file replacements carry
            // previous frames. Compare their event times, not the filesystem clock.
            const fresh =
              valid &&
              at >= activity.since &&
              (appended || (timeline && at > (timeline.lastFrame ?? timeline.mtime)))
            if (valid && at > (cp.lastFrame ?? 0)) cp.lastFrame = at
            const selectedMode = d.permissionMode ?? (d.type === 'mode' ? d.mode : undefined)
            const plan =
              key === 'claude' && typeof selectedMode === 'string' ? selectedMode === 'plan' : undefined
            const signals = key === 'kimi' ? [] : calls(d)
            // Gemini can settle a tool in place, without changing either
            // timestamp or token counters. Keep only a digest of its signals.
            let changedTools = false
            if (doc && valid && signals.length && at === cp.lastFrame) {
              const signature = hash(session, d.id, signals)
              const previous = timeline?.lastTools
              changedTools = at >= activity.since && previous?.at === at && previous.signature !== signature
              cp.lastTools = { at, signature }
            }
            const start =
              !abort && !signals.length && (key === 'kimi' ? d.message?.type === 'TurnBegin' : userTurn(d))
            if (valid && (fresh || changedTools) && session) {
              const base = {
                key,
                session,
                at,
                ended: false,
                model: d.message?.model ?? (typeof d.model === 'string' ? d.model : undefined),
              }
              const summary =
                key === 'claude' &&
                d.type === 'system' &&
                (d.subtype === 'turn_duration' || d.subtype === 'stop_hook_summary')
              const close =
                abort ||
                (key === 'claude' && d.type === 'assistant' && (state === 'completed' || state === 'stopped'))
              const compactEnd =
                key === 'claude' &&
                (d.isCompactSummary === true || (d.type === 'system' && d.subtype === 'compact_boundary'))
              if (summary || close) {
                // A separate mode event would start a new turn before a late
                // block can correct the request that just finished.
                const previous = row && claude?.get(row.request ?? row.id)
                const end: ToolEdge = {
                  ...base,
                  ended: true,
                  state: summary ? 'completed' : state,
                  summary,
                  // Only the first block may declare the request's mode.
                  plan: plan ?? (previous && claudeEnds?.get(previous)?.plan),
                }
                if (summary || !row) activity.record(end)
                // Every block repeats the request's stop reason. Verification
                // must wait for its final usage before emitting an end.
                else claudeEnds?.set(row, end)
              } else if (compactEnd) {
                if (cp.compactStarted) activity.record({ ...base, compactEnd: true, progress: true })
                cp.compactStarted = undefined
              } else if (key === 'claude' && d.control === 'compact') {
                cp.compactStarted = true
                activity.record({ ...base, state: 'compacting' })
              } else if (key === 'kimi') {
                const kind = d.message?.type,
                  p = d.message?.payload
                if (kind === 'ToolCall' || kind === 'ToolResult')
                  activity.record({
                    ...base,
                    step: true,
                    progress: true,
                    ...callSignal(
                      kind === 'ToolCall',
                      p?.tool_call_id ?? p?.id,
                      p?.function?.name ?? p?.name,
                    ),
                  })
                else if (kind === 'ApprovalRequest' || kind === 'ApprovalResponse') {
                  const begin = kind === 'ApprovalRequest'
                  const id = p?.request_id ?? p?.approval_id ?? p?.id
                  activity.record({
                    ...base,
                    step: true,
                    approval: begin ? 'begin' : 'end',
                    call: anon(id),
                    state: begin ? 'awaiting' : 'thinking',
                  })
                } else if (kind === 'CompactionBegin' || kind === 'CompactionEnd')
                  activity.record({
                    ...base,
                    step: true,
                    compactEnd: kind === 'CompactionEnd',
                    state: kind === 'CompactionBegin' ? 'compacting' : 'thinking',
                  })
                else if (kind === 'TurnEnd' || kind === 'TurnAbort')
                  activity.record({
                    ...base,
                    ended: true,
                    state: kind === 'TurnEnd' ? 'completed' : 'stopped',
                  })
                else if (state && !row) activity.record({ ...base, state, step: true })
              } else {
                const inTurn =
                  (cp.lastTurn ?? 0) >= activity.since || !!cp.lastClaudeSample || rows.length > 0
                if (plan != null && !start) activity.record({ ...base, plan })
                for (const signal of signals) {
                  if (signal.tool === 'begin') toolStarted = true
                  if (signal.tool === 'end' && !toolStarted && !inTurn && !timeline?.lastFrame) continue
                  activity.record({
                    ...base,
                    ...signal,
                    at: changedTools ? Math.floor(mtime) : at,
                    progress: true,
                  })
                }
                if (!row && !signals.length && (state || ['gemini', 'model', 'assistant'].includes(d.type)))
                  activity.record({ ...base, state: state ?? 'thinking' })
              }
            }
            if (start && valid && at > (cp.lastTurn ?? 0)) {
              // Whole-file Gemini rewrites include all previous turns. Keep
              // just the latest timestamp, including on verification scans.
              cp.lastTurn = at
              const id = anon(d.uuid || d.id)
              const newRecord = fresh || (!force && timeline?.lastTurn != null)
              if (newRecord && (!id || id !== cp.lastTurnId)) {
                const pid = key === 'claude' ? (d.cliPid ?? d.cli_pid) : undefined
                if (session) {
                  const project = key === 'claude' ? anon(d.cwd) : cp.state.project
                  if (key === 'claude' || key === 'gemini' || key === 'qwen' || key === 'kimi')
                    activity.requested(key, session, at, pid, project, plan)
                }
              }
              cp.lastTurnId = id
            }
          }
          if (row) {
            if (gemini) gemini.set(row.id, row)
            else rows.push(row)
            if (state) states?.set(row, state)
            if (key === 'claude') {
              if (row.session) cp.loggedSession = row.session
              claude?.set(row.request ?? row.id, row)
            }
          }
          if (invalid) cp.skipped++
          if (windows)
            for (const w of windows) {
              const old = limits.get(w.id)
              if (!old || w.at > old.at) {
                if (old && old.reset === w.reset && old.percent <= w.percent)
                  w.previous = old.percent === w.percent ? old.previous : { at: old.at, percent: old.percent }
                limits.set(w.id, w)
              }
            }
        }
        if (db) {
          cp.until = scanDatabase(file, key, same ? (prev.until ?? 0) : 0, emit, force ? undefined : activity)
          cp.offset = stat.size
        } else if (doc) {
          if (stat.size > 256 * 1024 * 1024) throw Error()
          const d = logMetadata(readFileSync(file))
          if (Array.isArray(d)) d.forEach(emit)
          else emit(d)
          bytes += stat.size
          cp.offset = stat.size
        } else {
          const fd = openSync(file, constants.O_RDONLY | (constants.O_NOFOLLOW || 0))
          try {
            if (same && stat.size > prev.offset && prev.signature === signature(fd, prev.offset)) {
              appended = true
              cp.offset = prev.offset
              cp.state = prev.state
              cp.loggedSession = prev.loggedSession
              if (claude) cp.lastClaudeSample = prev.lastClaudeSample
              cp.skipped = prev.skipped
            }
            // Verification reads from byte zero. Only a verified matching prefix
            // lets us recognize a same-millisecond append without replaying it.
            const boundary =
              force &&
              turns &&
              timeline?.inode === stat.ino &&
              timeline.offset < stat.size &&
              timeline.signature === signature(fd, timeline.offset)
                ? timeline.offset
                : undefined
            let position = cp.offset,
              lineOffset = cp.offset,
              tail: Buffer = Buffer.alloc(0)
            const parse = (line: Buffer, partial = false) => {
              if (boundary != null) appended = lineOffset >= boundary
              lineOffset += line.length + 1
              if (!line.length) return true
              // UTF-8 BOM and CRLF are common in Windows-generated logs.
              if (line[0] === 0xef && line[1] === 0xbb && line[2] === 0xbf) line = line.subarray(3)
              const codex = key === 'codex' || key === 'archive'
              const activeCodex =
                key === 'codex' &&
                (!force || appended) &&
                activity &&
                mtime >= activity.since - 1000 &&
                activity
              if (
                !partial &&
                ((codex &&
                  !activeCodex &&
                  !line.includes('"token_count"') &&
                  !line.includes('"session_meta"') &&
                  !line.includes('"turn_context"')) ||
                  (key === 'claude' && !needsClaudeRecord(line, !!turns)))
              )
                return true
              try {
                const record = logMetadata(line, key === 'claude' && !!turns)
                // Do not emit an event until the entire record has landed.
                if (activeCodex && record) {
                  const at = stamp(record.timestamp)
                  if (at && at <= Date.now()) {
                    if (appended || at > (timeline?.lastFrame ?? timeline?.mtime ?? 0))
                      activeCodex.codex(
                        cp.state.session,
                        record,
                        cp.state.model,
                        cp.state.project,
                        cp.state.plan,
                      )
                    cp.lastFrame = Math.max(cp.lastFrame ?? 0, at)
                  }
                }
                if (codex && record?.type === 'event_msg' && /^(?:turn|task)_/.test(record.payload?.type))
                  cp.state.plan = undefined
                emit(record)
                return true
              } catch {
                if (!partial) cp.skipped++
                return !partial
              }
            }
            while (position < stat.size) {
              const chunk = Buffer.allocUnsafe(Math.min(2 ** 20, stat.size - position))
              const n = readSync(fd, chunk, 0, chunk.length, position)
              if (n === 0) break
              bytes += n
              position += n
              const block: Buffer = tail.length
                ? Buffer.concat([tail, chunk.subarray(0, n)])
                : chunk.subarray(0, n)
              let start = 0,
                end
              while ((end = block.indexOf(10, start)) !== -1) {
                parse(block.subarray(start, end))
                start = end + 1
              }
              tail = block.subarray(start)
              if (tail.length > 64 * 1024 * 1024) {
                cp.skipped++
                tail = Buffer.alloc(0)
                lineOffset = position
              }
            }
            cp.offset = position - (tail.length && !parse(tail, true) ? tail.length : 0)
            cp.signature = signature(fd, cp.offset)
          } finally {
            closeSync(fd)
          }
        }
        skipped += cp.skipped
        store.tx(() => {
          // Keep only the final complete snapshot per message before
          // comparing with the ledger, including on a full replay.
          let corrected = false
          const sent = new Set<string>()
          for (const u of gemini?.values() ?? rows) {
            const n = store.write(u)
            added += n
            if (activity) {
              const request = u.request ?? u.id
              // Claude logs a line per block, all with the final usage and stop
              // reason. The request itself only ends with the last of them.
              const last = claude?.get(request) ?? u
              const state = states?.get(last)
              const end = claudeEnds?.get(last)
              if (n) {
                activity.committed(last, { state, plan: end?.plan })
                sent.add(request)
              }
              if (claude && u === last && u.timestamp >= activity.since) {
                // On verification cp also sees the old prefix. Compare an
                // appended block with the sample published before the scan.
                const prevSample = force ? timeline?.lastClaudeSample : cp.lastClaudeSample
                const signature = hash(request, u.total, u.output, u.reasoning, state)
                if (
                  !sent.has(request) &&
                  appended &&
                  prevSample?.request === request &&
                  (u.timestamp > prevSample.at ||
                    (u.timestamp === prevSample.at && prevSample.signature !== signature))
                ) {
                  // Live increments can share one timestamp. A terminal
                  // correction must keep the actual end time, or its later
                  // write time could sort after the start of the next turn.
                  const terminal = state === 'completed' || state === 'stopped'
                  const at = !terminal && u.timestamp === prevSample.at ? Math.floor(mtime) : u.timestamp
                  activity.committed(u, { at, state, plan: end?.plan, followup: true })
                } else if (force && !sent.has(request)) {
                  // Already in the ledger, but a newly observed terminal frame
                  // still has to stop the live turn if no sample carried it.
                  if (end) activity.record(end)
                }
                cp.lastClaudeSample = { request, at: u.timestamp, signature }
              }
            }
            if (gemini && !n && store.correctGemini(u, mtime)) {
              corrected = true
              // Gemini rewrites a single request while preserving its original
              // timestamp. Only a genuine ledger change can renew activity.
              activity?.committed(u, { at: Math.floor(mtime), state: states?.get(u) })
            }
          }
          if (corrected) store.set('epoch', randomUUID())
          for (const w of limits.values()) store.saveWindow(w)
          save.run(cid, JSON.stringify(cp))
        })
        if (cp.loggedSession) sessions?.add(cp.loggedSession)
      } catch (error) {
        unavailable(error)
      } finally {
        if (remaining && --remaining === 0) flush?.()
      }
    report(
      errors ? '部分读取失败 · ' + errors : count ? '已检查' : '暂无日志',
      key === 'claude' ? { latest: store.lastClaude() || undefined } : {},
    )
  } catch {
    report('无法读取目录')
  }
  return { added, bytes }
}
export function scanAll(
  store: Store,
  verifyClaude = false,
  keys?: Set<Adapter>,
  activity?: LocalActivity,
  hot?: Map<Adapter, number[]>,
  flush?: () => void,
) {
  // Desktop index coverage depends on the session IDs from the local Claude scan.
  if (keys?.has('claude') || keys?.has('claudeDesktop')) {
    keys.add('claude')
    keys.add('claudeDesktop')
  }
  const results = [],
    sources = store.sources().filter((src) => {
      if (keys && !keys.has(src.key)) return false
      if (src.enabled) return true
      if (!discoversLogs(src) || !src.exists || !store.get('setup-v1', false)) return false
      // A first request can create its log directory long after initial setup.
      // A concurrent explicit opt-out always wins, even between worker reads.
      const row = store.db
        .prepare('INSERT OR IGNORE INTO kv(k,v) VALUES(?,?)')
        .run('src:' + src.key, JSON.stringify({ enabled: true }))
      return !!row.changes
    })
  const sessions = sources.some((s) => s.key === 'claude') ? new Set<string>() : undefined
  for (const src of sources)
    results.push({
      key: src.key,
      ...scanSource(
        store,
        src,
        verifyClaude && (src.key === 'claude' || src.key === 'claudeDesktop' || src.key === 'orcaClaude'),
        sessions,
        activity,
        verifyClaude ? undefined : hot?.get(src.key),
        flush,
      ),
    })
  store.set('lastSync', Date.now())
  return results
}
