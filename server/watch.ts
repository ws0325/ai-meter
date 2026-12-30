import { existsSync, lstatSync, realpathSync, watch, type FSWatcher, type Stats } from 'node:fs'
import { liveTools, recentMillis } from './activity'
import { safeConversationDir, discoversLogs, logRoots } from './windowsLogs'
import { keepNewest, listenToFiles } from './openFiles'
import { files, liveScanBatch } from './scan'
import { insideProfiles, sourceLedger } from './profiles'
import { join, relative, sep } from 'node:path'
import type { Source, Adapter } from '../shared/types'

const checkMetadata = new Set<Adapter>(['antigravity', 'codex', 'claude', 'qwen', 'kimi', 'gemini'])
const quietAfter = 5 * 60_000
type Reading = { stamp: string; latest: number; hot?: number[]; newest?: string[] }
function signature(info: Stats) {
  return [info.dev, info.ino, info.size, info.mtimeMs, info.ctimeMs].join(',')
}
// Read metadata only. A writer can hold a file open without sending a
// directory notification. Also cover the SQLite write-ahead log on Mac.
function reading(src: Source, prioritizeAt?: number): Reading {
  if (!discoversLogs(src)) return readRoot(src, prioritizeAt)
  const readings = logRoots(src).map((dir) => readRoot({ ...src, dir }, undefined, sourceLedger.get(src)))
  return { stamp: readings.map((r) => r.stamp).join('|'), latest: Math.max(...readings.map((r) => r.latest)) }
}
function readRoot(src: Source, prioritizeAt?: number, ledger = sourceLedger.get(src)): Reading {
  try {
    if (src.key === 'antigravity' && !safeConversationDir(src.dir)) return { stamp: 'missing', latest: 0 }
    const root = lstatSync(src.dir, { throwIfNoEntry: false })
    if (!root?.isDirectory()) return { stamp: 'missing', latest: 0 }
    let latest = 0
    const parts = [root.dev + ',' + root.ino]
    let inaccessible = 0
    const list = files(
      src.key,
      src.dir,
      () => {
        inaccessible++
      },
      ledger,
    )
    const prioritize =
      prioritizeAt !== undefined &&
      list.length >= liveScanBatch.minimumFiles &&
      (src.key === 'claude' || src.key === 'codex')
    // A bounded list of positions, never paths from watcher notifications.
    const hot: { at: number; item: number }[] = []
    const newest: { at: number; item: string }[] = []
    for (let index = 0; index < list.length; index++) {
      const path = list[index]
      let info
      try {
        info = lstatSync(path)
      } catch {
        inaccessible++
        continue
      }
      latest = Math.max(latest, info.mtimeMs)
      if (info.isFile()) {
        keepNewest(newest, info.mtimeMs, path)
        if (prioritize && info.mtimeMs >= prioritizeAt - recentMillis && info.mtimeMs < prioritizeAt + 1000)
          keepNewest(hot, info.mtimeMs, index, liveScanBatch.limit)
      }
      parts.push(signature(info))
      if (/\.(db|sqlite)$/.test(path)) {
        const wal = lstatSync(path + '-wal', { throwIfNoEntry: false })
        if (wal?.isFile()) parts.push('wal:' + signature(wal))
      }
    }
    if (inaccessible) parts.push('unreadable:' + inaccessible)
    return {
      stamp: parts.join(';'),
      latest,
      hot: hot.length ? hot.map(({ item }) => item) : undefined,
      newest: newest.map(({ item }) => item),
    }
  } catch {
    return { stamp: 'unreadable', latest: 0 }
  }
}
export function logStamp(src: Source) {
  if (checkMetadata.has(src.key)) return reading(src).stamp
}

// Only slow the backup probe on Mac when a working watcher is present and
// no recent writes have occurred. Stay under the 60 s island recency window
// at the default cadence. Watch notifications always bypass the quiet delay.
export function probeDelay(interval: number, watched: boolean, recent: number, now: number) {
  if (!watched || recent > now || now - recent < quietAfter) return interval
  return Math.max(interval, 45_000)
}

// Notifications never supply a path to the importer. They can only mark an
// already enabled source for the regular bounded, no-symlink scanner.
export function watchSources(
  sources: Source[],
  seconds: number,
  scan: (keys?: Set<Adapter>, hot?: Map<Adapter, number[]>) => void,
  live = false,
  mac = false,
  needsRetry: (key: Adapter) => boolean = () => false,
  onWake?: () => void,
) {
  const active = sources.filter((s) => s.enabled || discoversLogs(s))
  if (!active.length) return () => {}
  const watchers = new Map<Adapter, FSWatcher>()
  const stamps = new Map<Adapter, Reading>()
  const openFiles = new Map<Adapter, ReturnType<typeof listenToFiles>>()
  const dirty = new Set<Adapter>()
  // File sharing violations can clear without touching mtime, size or inode.
  // Retry those sources at the next poll, backing off on persistent errors.
  const retries = new Map<Adapter, { due: number; delay: number }>()
  const interval = seconds * 1000
  const sweepEvery = Math.max(quietAfter, interval)
  const discovered = new Set(active.filter(discoversLogs).map((s) => s.key))
  const tracked = (key: Adapter) =>
    discovered.has(key) || checkMetadata.has(key) || (mac && key !== 'orcaClaude')
  const listen = (key: Adapter) => mac || live || !tracked(key)
  let lastPass = Date.now()
  let pending: NodeJS.Timeout | undefined,
    timer: NodeJS.Timeout | undefined,
    preflight: NodeJS.Timeout | undefined
  const prepared = new Map<Adapter, boolean>()
  let lastPush = 0
  let stopped = false

  function probe(src: Source, now: number, prioritize = false) {
    const next = reading(src, prioritize ? now : undefined)
    const old = stamps.get(src.key)
    if (old && old.stamp !== next.stamp) next.latest = now
    else if (old) next.latest = Math.max(old.latest > now ? 0 : old.latest, next.latest)
    stamps.set(src.key, next)
    if (mac && live && liveTools.has(src.key) && checkMetadata.has(src.key)) follow(src.key, next.newest)
    return !!old && old.stamp !== next.stamp
  }

  function follow(key: Adapter, newest: string[] = []) {
    let listeners = openFiles.get(key)
    if (!listeners) {
      listeners = listenToFiles(() => {
        if (!stopped) notify(key)
      })
      openFiles.set(key, listeners)
    }
    listeners.follow(newest)
  }

  function consumeProbe(src: Source, now: number) {
    const result = prepared.get(src.key)
    prepared.delete(src.key)
    return result ?? probe(src, now, mac && live && liveTools.has(src.key))
  }

  function dispatch(ready: Set<Adapter>) {
    if (!ready.size) return
    // The periodic probe may observe a change just before the OS notification,
    // or between the early probe and the push. Keep the same fast path either way.
    let hot: Map<Adapter, number[]> | undefined
    for (const key of ready) {
      const indices = stamps.get(key)?.hot
      if (indices?.length) (hot ??= new Map()).set(key, indices)
    }
    scan(ready, hot)
  }

  function notify(key: Adapter) {
    dirty.add(key)
    // A write after a negative preflight needs a fresh probe. A positive
    // one queues a full cursor scan, which reads through the last write.
    if (prepared.get(key) === false) prepared.delete(key)
    // Never lengthen the configured delay for direct notifications, even
    // for a disabled island or an archive/index that does not drive it.
    if (!live || !liveTools.has(key)) {
      if (mac) {
        const now = Date.now()
        due.set(key, Math.min(due.get(key) ?? Infinity, now + interval))
        schedule(now)
      }
      return
    }
    if (pending) return
    if (mac) onWake?.()
    const delay = mac
      ? Math.max(80, 180 - (Date.now() - lastPush))
      : // The Windows bar needs the end frame even for a sub-second task.
        // Keep bursts bounded to one rescan per 450ms, and idle time at zero.
        Math.max(110, 450 - (Date.now() - lastPush))
    // Use the end of the Mac coalescing window for the existing metadata
    // walk. Large trees then need not delay dispatch or bypass validation.
    if (mac)
      preflight = setTimeout(() => {
        if (stopped) return
        const now = Date.now()
        for (const src of active)
          if (liveTools.has(src.key) && dirty.has(src.key)) prepared.set(src.key, probe(src, now, true))
      }, delay - 32)
    pending = setTimeout(
      () => {
        clearTimeout(preflight)
        pending = undefined
        if (stopped) return
        const now = Date.now()
        const ready = new Set<Adapter>()
        for (const src of active) {
          if (!liveTools.has(src.key) || !dirty.delete(src.key)) continue
          const modified = !tracked(src.key) || consumeProbe(src, now)
          if (modified || needsRetry(src.key)) ready.add(src.key)
        }
        if (ready.size) {
          lastPush = now
          dispatch(ready)
          // A formerly quiet source now needs the normal open-file fallback.
          if (mac) schedule(now)
        }
      },
      // Coalesce streaming writes without adding a multi-second delay to a desktop
      // turn start/stop. This timer exists only while there are dirty sources.
      delay,
    )
  }
  function attach(src: Source) {
    const { key, dir } = src
    const ledger = sourceLedger.get(src)
    try {
      if (key === 'antigravity' && !safeConversationDir(dir)) return
      if (!lstatSync(dir).isDirectory()) return
      if (ledger && insideProfiles(ledger, dir)) return
      // Compare the event name as text only. Never open a path provided
      // by a filesystem notification.
      const excluded =
        ledger && relative(realpathSync(dir), join(realpathSync(ledger), 'profiles')).toLowerCase()
      const pattern = key === 'antigravity' ? /\.db(?:-wal)?$/i : /\.jsonl?$/i
      const w = watch(dir, { recursive: key !== 'antigravity', persistent: false }, (_, file) => {
        if (watchers.get(key) !== w || file?.endsWith('-shm')) return
        if (file && checkMetadata.has(key) && !pattern.test(file)) return
        if (
          file &&
          excluded &&
          (file.toLowerCase() === excluded || file.toLowerCase().startsWith(excluded + sep))
        )
          return
        notify(key)
      })
      watchers.set(key, w)
      w.on('error', () => {
        if (watchers.get(key) !== w) return
        watchers.delete(key)
        w.close()
        dirty.add(key)
        if (mac) schedule(Date.now())
      })
    } catch {
      if (existsSync(dir)) dirty.add(key)
    }
  }
  function detach() {
    for (const w of watchers.values()) w.close()
    watchers.clear()
  }

  // Share a single wake-up across sources. A hot source must not cause a
  // second walk of every dormant tree on the same timer tick.
  const due = new Map<Adapter, number>()
  function schedule(now: number) {
    if (stopped) return
    clearTimeout(timer)
    let deadline = lastPass + sweepEvery
    for (const { key } of active) {
      const delay = probeDelay(interval, mac && watchers.has(key), stamps.get(key)?.latest ?? 0, now)
      const previous = due.get(key)
      const next = Math.min(previous ?? Infinity, now + delay)
      due.set(key, next)
      deadline = Math.min(deadline, next)
    }
    timer = setTimeout(poll, Math.max(1, deadline - Date.now()))
  }
  function poll() {
    if (stopped) return
    const now = Date.now()
    const sweep = now < lastPass || now - lastPass >= sweepEvery
    if (sweep) {
      detach()
      due.clear()
      lastPass = now
    }
    const ready = new Set<Adapter>()
    for (const src of active) {
      const key = src.key
      if (!sweep && !dirty.has(key) && now < (due.get(key) ?? 0)) continue
      if (listen(key) && !watchers.has(key)) {
        attach(src)
        if (!tracked(key) && watchers.has(key)) dirty.add(key)
      }
      const changed = tracked(key) ? consumeProbe(src, now) : dirty.has(key)
      let retry = false
      if (!mac) {
        if (changed || !needsRetry(key)) retries.delete(key)
        else {
          const last = retries.get(key)
          if (!last || now >= last.due || sweep) {
            retry = true
            const delay = Math.min(sweepEvery, Math.max(interval, last?.delay ?? interval) * 2)
            retries.set(key, { due: now + delay, delay })
          }
        }
      }
      if (
        changed ||
        retry ||
        (sweep && (needsRetry(key) || !tracked(key) || stamps.get(key)?.stamp.includes('unreadable')))
      )
        ready.add(key)
      dirty.delete(key)
      due.delete(key)
    }
    if (sweep && !mac) scan()
    else dispatch(ready)
    schedule(now)
  }

  for (const src of active) {
    if (listen(src.key)) attach(src)
    if (tracked(src.key)) probe(src, lastPass)
  }
  schedule(lastPass)
  return () => {
    stopped = true
    clearTimeout(timer)
    clearTimeout(pending)
    clearTimeout(preflight)
    detach()
    for (const listeners of openFiles.values()) listeners.close()
  }
}
