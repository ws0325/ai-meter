import { lstatSync, readdirSync, watch, type FSWatcher } from 'node:fs'
import { join } from 'node:path'
import { writeMillis, type LocalActivity } from './activity'
import { hash } from './parse'

// The database, its WAL and the matching generated logs have one anonymous
// session identity. Neither conversation nor log files are ever opened here.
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
  const pending = new Map<string, { at: number; streaming: boolean }>()
  const watchers = new Map<string, { id: string; watcher: FSWatcher }>()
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
  function inspect(dir: string, file: string, name: string, initial: boolean, now: number) {
    if (!file || file.startsWith('.') || /[\\/]/.test(file)) return
    try {
      const path = join(dir, file)
      const info = lstatSync(path, { throwIfNoEntry: false })
      if (!info?.isFile() || info.isSymbolicLink()) return
      const at = Math.floor(info.mtimeMs)
      if (at < since || at <= now - writeMillis || at > now) return
      const id = hash(path)
      const last = latest.get(id)
      if (last && last.mtime === info.mtimeMs && last.size === info.size) return
      latest.set(id, { mtime: info.mtimeMs, size: info.size })
      if (initial) return
      const session = hash('antigravity', name)
      const old = pending.get(session)
      pending.set(session, {
        at: Math.max(at, old?.at ?? 0),
        streaming: !!old && (old.streaming || at !== old.at || !!last),
      })
    } catch {
      /* Concurrent WAL rotation or a transient sharing violation. */
    }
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
    for (const [session, { at, streaming }] of pending)
      activity.record({
        key: 'gemini',
        session,
        at,
        state: streaming ? 'streaming' : 'thinking',
        ended: false,
      })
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
          } else {
            const name = conversationName(file)
            if (name) inspect(path, file, name, false, now)
          }
          if (pending.size && !delay) delay = setTimeout(flush, 100).unref()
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
    for (const [id, last] of latest) if (last.mtime <= now - writeMillis) latest.delete(id)
    // Watch for newly created sources without ever watching the user's home.
    if (attach(base)) detach(join(home, '.gemini'))
    else attach(['.gemini'])
    const conversations = attach([...base, 'conversations'], 'conversations')
    const brain = attach([...base, 'brain'], 'brain')
    if (conversations) {
      for (const file of entries(conversations)) {
        const name = conversationName(file)
        if (name) inspect(conversations, file, name, initial, now)
      }
    }
    // A generated-logs tree can have thousands of old sessions. Walk it on
    // attachment or recovery, not on every healthy watchdog tick.
    if (brain && (initial || !watchers.has(brain) || probeBrain)) {
      for (const name of entries(brain)) logs(name, initial, now)
    }
    probeBrain = false
    clearTimeout(delay)
    flush()
    const missed = [conversations, brain].some((path) => path && !watchers.has(path))
    schedule(missed ? 2000 : conversations || brain ? 30000 : 10000)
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
    latest.clear()
    pending.clear()
  }
}
