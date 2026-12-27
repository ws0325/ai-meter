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
import { claudeState, recentMillis, type LocalActivity } from './activity'
import { discoversLogs, logRoots, logRootState } from './windowsLogs'
import { scanOrca } from './orca'
import { type Store } from './store'
import { hash, normalize, anon, stamp, type Cursor } from './parse'
type Checkpoint = {
  offset: number
  mtime: number
  ctime?: number
  loggedSession?: string | null
  inode: number
  state: Cursor
  signature: string
  skipped: number
  until?: number
  lastTurn?: number
  lastTurnId?: string
  lastClaudeSample?: { request: string; at: number; signature: string }
}
// Both clients can label tool responses as "user". Check event flags and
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
    (d.message?.role && d.message.role !== 'user')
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
export function files(key: Adapter, dir: string, unavailable?: (error: unknown) => void) {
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
function scanDatabase(file: string, key: Adapter, from: number, emit: (d: any) => void) {
  const db = new DatabaseSync(file, { readOnly: true })
  let until = from
  try {
    db.exec('pragma query_only=on; pragma trusted_schema=off; pragma busy_timeout=2000')
    if (key === 'opencode') {
      const q =
        db.prepare(`select m.id,m.session_id as sessionID,s.directory,m.time_created as created,m.time_updated as updated,
    json_extract(m.data,'$.modelID') as modelID,json_extract(m.data,'$.providerID') as providerID,
    json_extract(m.data,'$.tokens') as tokens,json_extract(m.data,'$.time.completed') as completed
    from message m left join session s on s.id=m.session_id where m.time_updated>=? and json_extract(m.data,'$.role')='assistant'`)
      for (const r of q.iterate(Math.max(0, from - 60000))) {
        if (r.tokens && r.completed) emit({ ...r, role: 'assistant', tokens: JSON.parse(String(r.tokens)) })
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
        db.prepare(`select m.id,m.session_id,s.directory,m.model_id,m.started_at,m.input_tokens,m.output_tokens,${date} as updated ${fields.length ? ',' + fields.join(',') : ''}
   from model_usage m left join session s on m.session_id=s.id where m.status='completed' and ${date}>=?`)
      for (const r of q.iterate(Math.max(0, from - 60000))) {
        emit({
          type: 'model_io',
          requestId: r.id,
          traceId: r.trace_id,
          directory: r.directory,
          model: { modelId: r.model_id, providerId: r.provider_id },
          startedAt: r.started_at,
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
    const d = JSON.parse(readFileSync(fd, 'utf8').replace(/^\uFEFF/, ''))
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
      const state = logRootState(root)
      if (state !== 'directory') {
        if (state === 'missing' || (automatic && state === 'invalid')) continue
        // A protected optional Store cache is not an error on another,
        // accessible installation. A selected root must still report it.
        if (!automatic || root === dir) errors++
        continue
      }
      available = true
      if (key === 'orcaClaude') return scanOrca(store, src, force)
      try {
        for (const file of files(key, root, unavailable)) list.push(file)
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
    for (const file of list)
      try {
        const stat = lstatSync(file)
        if (!stat.isFile()) continue
        const db = /\.(db|sqlite)$/.test(file),
          doc = file.endsWith('.json')
        const cid = hash(key, file),
          raw = force ? undefined : get.get(cid)
        const prev: Checkpoint | undefined = raw ? JSON.parse(String(raw.value)) : undefined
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
        const detailed = activity?.detailed && (key === 'claude' || key === 'gemini')
        // Keep the normal fast path for historical files and the Windows bar.
        const recent = detailed && mtime >= Math.max(activity.since, Date.now() - recentMillis) - 1000
        const turns =
          recent &&
          (key === 'gemini' ? parts.at(-2) === 'chats' : key === 'claude' && !parts.includes('subagents'))
        const cp: Checkpoint = {
          offset: 0,
          mtime,
          ctime: discoversLogs(src) ? stat.ctimeMs : undefined,
          loggedSession: key === 'claude' ? null : undefined,
          lastTurn: turns ? (prev?.lastTurn ?? 0) : undefined,
          lastTurnId: turns ? prev?.lastTurnId : undefined,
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
          claude = detailed && key === 'claude' ? new WeakMap<Usage, LiveSession['state']>() : undefined,
          limits = new Map<string, WindowInfo>()
        let appended = !prev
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
          if (turns && (key === 'claude' || key === 'gemini') && userTurn(d)) {
            const at = stamp(d.timestamp ?? d.created_at)
            if (at && at > (cp.lastTurn ?? 0) && at <= Date.now()) {
              // Whole-file Gemini rewrites include all previous turns. Keep
              // just the latest timestamp, including on verification scans.
              cp.lastTurn = at
              const id = anon(d.uuid || d.id)
              const newRecord = appended || prev?.lastTurn != null || at > (prev?.mtime ?? 0)
              if (!force && newRecord && (!id || id !== cp.lastTurnId)) {
                const session = anon(d.sessionId || d.session_id) ?? cp.state.session
                if (session) activity.requested(key, session, at)
              }
              cp.lastTurnId = id
            }
          }
          const { row, windows, invalid } = normalize(key, d, cp.state, store.device)
          if (row) {
            if (gemini) gemini.set(row.id, row)
            else rows.push(row)
            if (key === 'claude') {
              if (row.session) cp.loggedSession = row.session
              if (claude && activity && row.timestamp >= activity.since) {
                const state = claudeState(d.message?.stop_reason ?? d.stop_reason)
                if (state) claude.set(row, state)
              }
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
          cp.until = scanDatabase(file, key, same ? (prev.until ?? 0) : 0, emit)
          cp.offset = stat.size
        } else if (doc) {
          if (stat.size > 256 * 1024 * 1024) throw Error()
          const d = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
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
            let position = cp.offset,
              tail: Buffer = Buffer.alloc(0)
            const parse = (line: Buffer, partial = false) => {
              if (!line.length) return true
              // UTF-8 BOM and CRLF are common in Windows-generated logs.
              if (line[0] === 0xef && line[1] === 0xbb && line[2] === 0xbf) line = line.subarray(3)
              const prefix = line.subarray(0, 240).toString()
              if (activity && key === 'codex') activity.codex(cp.state.session, prefix, cp.state.model)
              if (
                !partial &&
                (((key === 'codex' || key === 'archive') &&
                  !/token_count|session_meta|turn_context/.test(prefix) &&
                  !(
                    line.length > 240 &&
                    (line.includes('"token_count"') ||
                      line.includes('"session_meta"') ||
                      line.includes('"turn_context"'))
                  )) ||
                  (key === 'claude' && !line.includes('"usage"') && !(turns && line.includes('"user"'))))
              )
                return true
              try {
                emit(JSON.parse(line.toString()))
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
          for (const u of gemini?.values() ?? rows) {
            const n = store.write(u)
            added += n
            if (activity) {
              const state = claude?.get(u)
              if (n) activity.committed(u, { state })
              if (claude && u.timestamp >= activity.since) {
                const prevSample = cp.lastClaudeSample
                const request = u.request ?? u.id
                const signature = hash(request, u.total, u.output, u.reasoning, state)
                if (
                  !n &&
                  !force &&
                  appended &&
                  prevSample?.request === request &&
                  prevSample.signature !== signature &&
                  u.timestamp >= prevSample.at
                ) {
                  // Some streaming clients keep the initial timestamp on all
                  // partials. Only a changed sample may use the append time.
                  const at = u.timestamp === prevSample.at ? Math.floor(mtime) : u.timestamp
                  activity.committed(u, { at, state, followup: true })
                }
                cp.lastClaudeSample = { request, at: u.timestamp, signature }
              }
            }
            if (gemini && !n && store.correctGemini(u, mtime)) {
              corrected = true
              // Gemini rewrites a single request while preserving its original
              // timestamp. Only a genuine ledger change can renew activity.
              activity?.committed(u, { at: Math.floor(mtime) })
            }
          }
          if (corrected) store.set('epoch', randomUUID())
          for (const w of limits.values()) store.saveWindow(w)
          save.run(cid, JSON.stringify(cp))
        })
        if (cp.loggedSession) sessions?.add(cp.loggedSession)
      } catch (error) {
        unavailable(error)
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
export function scanAll(store: Store, verifyClaude = false, keys?: Set<Adapter>, activity?: LocalActivity) {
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
      ),
    })
  store.set('lastSync', Date.now())
  return results
}
