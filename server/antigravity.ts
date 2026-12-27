import { lstatSync, readdirSync, watch, type FSWatcher } from 'node:fs'
import { join } from 'node:path'
import { recentMillis, type LocalActivity } from './activity'
import { hash } from './parse'

// Files only, never the contents of the conversation database. The WAL and
// its database identify the same conversation. No filenames survive a probe.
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

export function watchAntigravity(home: string, activity: LocalActivity, notify: () => void): () => void {
  const roots = [
    join(home, '.gemini'),
    join(home, '.gemini', 'antigravity'),
    join(home, '.gemini', 'antigravity', 'conversations'),
  ]
  const dir = roots[2]
  const since = Math.max(activity.since, Date.now())
  const latest = new Map<string, number>()
  const pending = new Map<string, number>()
  let watcher: FSWatcher | undefined
  let directory = ''
  let stopped = false
  let delay: NodeJS.Timeout | undefined
  let poll: NodeJS.Timeout | undefined

  function identity() {
    try {
      // lstat the entire application-owned suffix, including each parent.
      for (const path of roots) {
        const info = lstatSync(path, { throwIfNoEntry: false })
        if (!info?.isDirectory() || info.isSymbolicLink()) return ''
        if (path === dir) return info.dev + ':' + info.ino
      }
    } catch {
      /* Absent, redirected or temporarily locked. Retry on the timer. */
    }
    return ''
  }
  function inspect(file: string, initial: boolean, now: number, name = conversationName(file)) {
    if (!name) return
    try {
      const info = lstatSync(join(dir, file), { throwIfNoEntry: false })
      if (!info?.isFile() || info.isSymbolicLink()) return
      const at = Math.floor(info.mtimeMs)
      if (at < since || at <= now - recentMillis || at > now) return
      const session = hash('antigravity', name)
      if (at <= (latest.get(session) ?? 0)) return
      latest.set(session, at)
      if (!initial) pending.set(session, at)
    } catch {
      /* Concurrent WAL rotation or a transient sharing violation. */
    }
  }
  function flush() {
    delay = undefined
    if (stopped || !pending.size) return
    for (const [session, at] of pending)
      activity.record({ key: 'gemini', session, at, state: 'thinking', ended: false })
    pending.clear()
    notify()
  }
  function detach() {
    watcher?.close()
    watcher = undefined
  }
  function probe(initial = false) {
    if (stopped) return
    clearTimeout(poll)
    const now = Date.now()
    const id = identity()
    if (directory !== id) detach()
    directory = id
    for (const [session, at] of latest) if (at <= now - recentMillis) latest.delete(session)
    if (id) {
      try {
        if (!watcher) {
          const current = watch(dir, { persistent: false }, (_, file) => {
            if (stopped || watcher !== current) return
            const name = file ? conversationName(file) : undefined
            if (file && !name) return
            if (!file || identity() !== directory) {
              schedule(500)
              return
            }
            inspect(file, false, Date.now(), name)
            if (pending.size && !delay) delay = setTimeout(flush, 350).unref()
          })
          watcher = current
          current.on('error', () => {
            if (stopped || watcher !== current) return
            detach()
            schedule(5000)
          })
        }
      } catch {
        /* Probe remains active without directory notifications. */
      }
      try {
        for (const file of readdirSync(dir)) inspect(file, initial, now)
      } catch {
        /* The directory may disappear between lstat and readdir. */
      }
    }
    clearTimeout(delay)
    flush()
    // Recover missed notifications inside the 60-second activity window.
    // When absent, only check the directory; do not watch the user's home.
    schedule(watcher ? 30000 : 10000)
  }
  function schedule(ms: number) {
    if (stopped) return
    clearTimeout(poll)
    poll = setTimeout(probe, ms).unref()
  }
  probe(true)
  return () => {
    stopped = true
    clearTimeout(delay)
    clearTimeout(poll)
    detach()
    latest.clear()
    pending.clear()
  }
}
