import { lstatSync, watch, type FSWatcher } from 'node:fs'

// On macOS a folder's listener hears about a write only when the writer closes
// the file. Codex and Antigravity keep theirs open for the whole session, so
// listen to the newest files themselves. Contents are never read here, and a
// quiet file costs nothing. Everything else still has the periodic check.
const limit = 16

/** The newest few of many files, without sorting all of them. */
export function keepNewest<T>(list: { at: number; item: T }[], at: number, item: T, size = limit) {
  let position = list.length
  while (position && list[position - 1].at < at) position--
  if (position >= size) return
  list.splice(position, 0, { at, item })
  if (list.length > size) list.pop()
}

export function listenToFiles(changed: (path: string) => void) {
  const open = new Map<string, { id: string; watcher: FSWatcher }>()
  function drop(path: string) {
    open.get(path)?.watcher.close()
    open.delete(path)
  }
  function identity(path: string) {
    try {
      const info = lstatSync(path, { throwIfNoEntry: false })
      if (info?.isFile()) return info.dev + ':' + info.ino
    } catch {
      /* Locked or replaced while looking. */
    }
  }
  return {
    has: (path: string) => open.has(path),
    // A file that was replaced under the same name needs a new listener.
    follow(paths: string[]) {
      const next = new Map(paths.map((path) => [path, identity(path)]))
      for (const [path, { id }] of open) if (next.get(path) !== id) drop(path)
      for (const [path, id] of next) {
        if (!id || open.has(path)) continue
        try {
          const watcher = watch(path, { persistent: false }, () => {
            if (open.get(path)?.watcher === watcher) changed(path)
          })
          open.set(path, { id, watcher })
          watcher.on('error', () => {
            if (open.get(path)?.watcher === watcher) drop(path)
          })
        } catch {
          /* Out of descriptors or already gone. The periodic check remains. */
        }
      }
    },
    close() {
      for (const path of [...open.keys()]) drop(path)
    },
  }
}
