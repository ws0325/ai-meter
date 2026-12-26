import { existsSync, lstatSync, watch, type FSWatcher } from 'node:fs'
import { liveTools } from './activity'
import { files } from './scan'
import type { Source, Adapter } from '../shared/types'

const checkMetadata = new Set<Adapter>(['codex', 'claude', 'qwen', 'kimi', 'gemini'])
// A process can keep a JSONL file open for hours without emitting a directory
// event on macOS. Probe only file metadata, never the conversations or cursors.
export function logStamp(src: Source) {
  if (!checkMetadata.has(src.key)) return
  try {
    if (!lstatSync(src.dir).isDirectory()) return
    return files(src.key, src.dir)
      .map((path) => {
        const info = lstatSync(path)
        return [info.dev, info.ino, info.size, info.mtimeMs, info.ctimeMs]
      })
      .flat()
      .join(',')
  } catch {
    return
  }
}

// Events never supply a path to the importer. They only mark an already enabled
// source for inspection by the regular bounded, no-symlink scanner.
export function watchSources(
  sources: Source[],
  seconds: number,
  scan: (keys?: Set<Adapter>) => void,
  live = false,
) {
  const active = sources.filter((s) => s.enabled)
  if (!active.length) return () => {}
  const watchers = new Map<Adapter, FSWatcher>()
  const stamps = new Map<Adapter, string | undefined>()
  const dirty = new Set<Adapter>()
  const interval = seconds * 1000
  let lastPass = Date.now()
  // On macOS coalesce file notifications instead of introducing a faster
  // polling loop for the island. The metadata sweep remains the fallback.
  let pending: NodeJS.Timeout | undefined
  let lastPush = 0
  function notify(key: Adapter) {
    dirty.add(key)
    if (!live || !liveTools.has(key) || pending) return
    pending = setTimeout(
      () => {
        pending = undefined
        const ready = new Set([...dirty].filter((key) => liveTools.has(key)))
        if (!ready.size) return
        lastPush = Date.now()
        for (const src of active)
          if (ready.has(src.key)) {
            dirty.delete(src.key)
            if (checkMetadata.has(src.key)) stamps.set(src.key, logStamp(src))
          }
        scan(ready)
      },
      Math.max(400, 3000 - (Date.now() - lastPush)),
    )
  }
  function attach(src: Source) {
    const { key, dir } = src
    try {
      if (!lstatSync(dir).isDirectory()) return
      const w = watch(dir, { recursive: true, persistent: false }, (_, file) => {
        if (watchers.get(key) !== w || file?.endsWith('-shm')) return
        if (file && checkMetadata.has(key) && !/\.jsonl?$/i.test(file)) return
        notify(key)
      })
      watchers.set(key, w)
      w.on('error', () => {
        if (watchers.get(key) !== w) return
        watchers.delete(key)
        w.close()
        dirty.add(key)
      })
    } catch {
      // Missing directories are retried cheaply. Existing but unwatchable
      // directories fall back to the original cadence.
      if (existsSync(dir)) dirty.add(key)
    }
  }
  function detach() {
    for (const w of watchers.values()) w.close()
    watchers.clear()
  }
  for (const src of active) {
    if (checkMetadata.has(src.key)) stamps.set(src.key, logStamp(src))
    if (!checkMetadata.has(src.key) || live) attach(src)
  }
  const timer = setInterval(() => {
    const now = Date.now()
    const sweep = now < lastPass || now - lastPass >= Math.max(300000, interval)
    if (sweep) {
      detach()
      lastPass = now
    }
    for (const src of active) {
      const key = src.key
      if (checkMetadata.has(key)) {
        const stamp = logStamp(src)
        if (stamp !== stamps.get(key)) dirty.add(key)
        stamps.set(key, stamp)
        if (live && !watchers.has(key)) attach(src)
      } else if (!watchers.has(key)) {
        attach(src)
        if (watchers.has(key)) dirty.add(key)
      }
    }
    if (sweep) scan()
    else if (dirty.size) scan(new Set(dirty))
    dirty.clear()
  }, interval)
  return () => {
    clearInterval(timer)
    clearTimeout(pending)
    detach()
  }
}
