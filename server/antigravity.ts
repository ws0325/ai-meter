import { lstatSync, readdirSync, watch, type FSWatcher } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { sessionTiming } from '../shared/types'
import type { LocalActivity } from './activity'
import { keepNewest, listenToFiles } from './openFiles'
import { hash } from './parse'

// One operation saves the conversation and both transcripts together, so
// several files changing at once is a single step. Text is streaming only if
// writes keep arriving, without a tool-sized gap, for longer than that.
const burst = { gap: 2_500, stream: 1_200 } as const
// Merge the files of one operation. While text keeps arriving, a few updates
// a second are plenty to keep the 3.5 s work window open.
const merge = { first: 100, steady: 400 } as const

// The database, its WAL and the matching generated logs have one anonymous
// session identity. The contents of these files are never read here.
function conversationName(file: string) {
  const name = /^([a-z\d][a-z\d_-]{0,127})\.(?:pb|(?:db|sqlite3?)(?:-wal)?)$/i.exec(file)?.[1]
  if (
    !name ||
    /^(?:config|configuration|settings|prefs|preferences|metadata|index|cache|state|global|credentials|auth|account|telemetry|logs?)(?:[-_\d]|$)/i.test(
      name,
    )
  )
    return
  return name
}

const base = ['.gemini', 'antigravity']
type Area = 'conversations' | 'brain'
export function watchAntigravity(home: string, activity: LocalActivity, notify: () => void): () => void {
  const since = Math.max(activity.since, Date.now())
  const latest = new Map<string, { mtime: number; size: number }>()
  const pending = new Map<string, number>()
  const bursts = new Map<string, { since: number; at: number }>()
  const watchers = new Map<string, { id: string; watcher: FSWatcher }>()
  const journaled = new Set<string>()
  const conversations = [...base, 'conversations']
  const files = listenToFiles((path) => {
    const id = watchers.get(dirname(path))?.id
    if (!stopped && id && directory(conversations)?.id === id) heard(dirname(path), basename(path))
  })
  let flushedAt = 0
  let stopped = false
  let delay: NodeJS.Timeout | undefined
  let poll: NodeJS.Timeout | undefined
  let probeAt = Infinity
  let probeBrain = false

  function directory(parts: string[]) {
    let path = home
    let id = ''
    try {
      for (const part of parts) {
        path = join(path, part)
        const info = lstatSync(path, { throwIfNoEntry: false })
        if (!info?.isDirectory() || info.isSymbolicLink()) return
        id = info.dev + ':' + info.ino
      }
      return { path, id }
    } catch {
      /* Absent, redirected or temporarily locked. Retry on the timer. */
    }
  }
  function entries(path: string) {
    try {
      return readdirSync(path)
    } catch {
      return []
    }
  }
  // Returns the time of the last write, whether or not it counts as work.
  function inspect(dir: string, file: string, name: string, initial: boolean, now: number) {
    if (!file || file.startsWith('.') || /[\\/]/.test(file)) return
    try {
      const path = join(dir, file)
      const info = lstatSync(path, { throwIfNoEntry: false })
      if (!info?.isFile() || info.isSymbolicLink()) return
      const at = Math.floor(info.mtimeMs)
      const session = hash('antigravity', name)
      // Every step reaches the write-ahead log first. An empty log only means
      // that a conversation was opened, and a later write to the database only
      // that known steps were copied into it, often long after the task ended.
      const log = file.endsWith('-wal')
      if (log) journaled.add(session)
      if (log ? !info.size : journaled.has(session) && /\.(?:db|sqlite3?)$/i.test(file)) return at
      if (at < since || at <= now - sessionTiming.thinking || at > now) return at
      const id = hash(path)
      const last = latest.get(id)
      if (last && last.mtime === info.mtimeMs && last.size === info.size) return at
      latest.set(id, { mtime: info.mtimeMs, size: info.size })
      if (!initial) pending.set(session, Math.max(at, pending.get(session) ?? 0))
      return at
    } catch {
      /* Concurrent WAL rotation or a transient sharing violation. */
    }
  }
  function inspectAll(dir: string, initial: boolean, now: number) {
    const newest: { at: number; item: string }[] = []
    for (const file of entries(dir)) {
      const name = conversationName(file)
      const at = name && inspect(dir, file, name, initial, now)
      if (at) keepNewest(newest, at, join(dir, file))
    }
    files.follow(newest.map(({ item }) => item))
  }
  // A conversation file was written, created, replaced or removed.
  function heard(dir: string, file: string) {
    const name = conversationName(file)
    if (!name) return
    const now = Date.now()
    const at = inspect(dir, file, name, false, now)
    if (!at || !files.has(join(dir, file))) inspectAll(dir, false, now)
    settle(now)
  }
  function settle(now: number) {
    if (pending.size && !delay)
      delay = setTimeout(flush, Math.max(merge.first, flushedAt + merge.steady - now)).unref()
  }
  function logs(name: string, initial: boolean, now: number, file?: string) {
    if (!conversationName(name + '.pb')) return
    const dir = directory([...base, 'brain', name, '.system_generated', 'logs'])
    if (!dir) return
    if (file) inspect(dir.path, file, name, initial, now)
    else for (const leaf of entries(dir.path)) inspect(dir.path, leaf, name, initial, now)
  }
  function flush() {
    delay = undefined
    if (stopped || !pending.size) return
    flushedAt = Date.now()
    for (const [session, at] of pending) {
      const old = bursts.get(session)
      const since = old && at < old.at + burst.gap ? old.since : at
      bursts.set(session, { since, at: Math.max(at, old?.at ?? 0) })
      activity.record({
        key: 'gemini',
        session,
        at,
        state: at > since + burst.stream ? 'streaming' : 'thinking',
        ended: false,
      })
    }
    pending.clear()
    notify()
  }
  function detach(path: string) {
    watchers.get(path)?.watcher.close()
    watchers.delete(path)
  }
  function attach(parts: string[], area?: Area) {
    const dir = directory(parts)
    if (!dir) {
      detach(join(home, ...parts))
      return
    }
    const { path, id } = dir
    if (watchers.get(path)?.id !== id) {
      if (area === 'brain') probeBrain = true
      detach(path)
      try {
        const watcher = watch(path, { persistent: false, recursive: area === 'brain' }, (_, file) => {
          if (stopped || watchers.get(path)?.watcher !== watcher) return
          if (!area && file && !['antigravity', 'brain', 'conversations'].includes(file)) return
          if (!area || !file || directory(parts)?.id !== id) {
            if (area === 'brain') probeBrain = true
            return schedule(100)
          }
          const now = Date.now()
          if (area === 'brain') {
            const [name, generated, logsDir, leaf, ...rest] = file.split(/[\\/]/)
            if (
              rest.length ||
              (generated && generated !== '.system_generated') ||
              (logsDir && logsDir !== 'logs')
            )
              return
            logs(name, false, now, leaf)
            settle(now)
          } else heard(path, file)
        })
        watchers.set(path, { watcher, id })
        watcher.on('error', () => {
          if (stopped || watchers.get(path)?.watcher !== watcher) return
          detach(path)
          schedule(1000)
        })
      } catch {
        /* Metadata probing remains available without directory notifications. */
      }
    }
    return path
  }
  function probe(initial = false) {
    if (stopped) return
    probeAt = Infinity
    const now = Date.now()
    for (const [id, last] of latest) if (last.mtime <= now - sessionTiming.thinking) latest.delete(id)
    for (const [id, last] of bursts) if (last.at <= now - burst.gap) bursts.delete(id)
    // Watch for newly created sources without ever watching the user's home.
    if (attach(base)) detach(join(home, '.gemini'))
    else attach(['.gemini'])
    const chats = attach(conversations, 'conversations')
    const brain = attach([...base, 'brain'], 'brain')
    if (chats) inspectAll(chats, initial, now)
    else files.close()
    // A generated-logs tree can have thousands of old sessions. Walk it on
    // attachment or recovery, not on every healthy watchdog tick.
    if (brain && (initial || !watchers.has(brain) || probeBrain)) {
      for (const name of entries(brain)) logs(name, initial, now)
    }
    probeBrain = false
    clearTimeout(delay)
    flush()
    const missed = [chats, brain].some((path) => path && !watchers.has(path))
    // Windows already delivers recursive file changes. Do not introduce a
    // background polling loop when enabling its live dashboard.
    if (process.platform !== 'win32') schedule(missed ? 2000 : chats || brain ? 30000 : 10000)
  }
  function schedule(ms: number) {
    if (stopped) return
    const at = Date.now() + ms
    if (at >= probeAt) return
    probeAt = at
    clearTimeout(poll)
    poll = setTimeout(probe, ms).unref()
  }
  probe(true)
  return () => {
    stopped = true
    clearTimeout(delay)
    clearTimeout(poll)
    for (const path of watchers.keys()) detach(path)
    files.close()
    latest.clear()
    pending.clear()
    bursts.clear()
  }
}
