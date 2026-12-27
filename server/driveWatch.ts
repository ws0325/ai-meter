import { watch, type FSWatcher } from 'node:fs'
import type { Store } from './store'
import { syncState } from './deviceSync'

// A notification only requests the regular validated exchange. Never open a
// path supplied by fs.watch. A fixed deadline also covers missing notifications,
// replaced directories and resumed laptops.
export function watchExchange(s: Store, exchange: () => Promise<unknown>) {
  const cfg = syncState(s)
  if (!cfg.enabled) return
  const github = cfg.service === 'github'
  const publication = () => {
    type Revision = { version: number; epoch: string }
    const packed =
      (cfg.service === 'onedrive' || cfg.service === 'custom') && s.get<Revision | null>('drivePack', null)
    return packed || s.get<Revision | null>('exported', null)
  }
  let watcher: FSWatcher | undefined, folder: string | undefined
  let stopped = false,
    queued = false,
    again = false
  let local: NodeJS.Timeout | undefined, remote: NodeJS.Timeout | undefined
  let lastLocal = 0,
    lastRemote = 0
  const run = () => {
    if (stopped) return
    if (queued) {
      again = true
      return
    }
    queued = true
    void exchange().finally(() => {
      queued = false
      if (!stopped && !github) attach()
      if (again) {
        again = false
        run()
      }
    })
  }
  function attach() {
    const path = syncState(s).exchangeFolder
    if (path === folder && watcher) return
    watcher?.close()
    watcher = undefined
    if (!path) return
    try {
      const w = watch(path, { persistent: false }, (_, name) => {
        if (stopped || watcher !== w || remote) return
        if (
          name &&
          (!/^[a-f0-9]{8}-[a-f0-9]{3}\.(live|0|[1-9]\d{0,7})\.aim2?\.gz$/.test(name) ||
            name.startsWith(s.device + '.'))
        )
          return
        remote = setTimeout(
          () => {
            remote = undefined
            lastRemote = Date.now()
            run()
          },
          Math.max(650, 3000 - Math.abs(Date.now() - lastRemote)),
        ).unref()
      })
      folder = path
      watcher = w
      w.on('error', () => {
        if (watcher === w) watcher = undefined
        w.close()
      })
    } catch {
      /* Cloud root offline. The next pass retries. */
    }
  }
  if (!github) attach()
  const timer = setInterval(run, github ? 45_000 : 60_000).unref()
  let lastEpoch = s.get('epoch', ''),
    lastVersion = s.version()
  return {
    changed() {
      if (stopped) return
      const epoch = s.get('epoch', ''),
        version = s.version()
      if (epoch === lastEpoch && version === lastVersion) return
      lastEpoch = epoch
      lastVersion = version
      if (local) return
      const published = publication()
      if (published?.version === version && published.epoch === epoch) return
      // Batch sustained activity. Don't restart the timer on every event.
      const wait = github
        ? 45_000 - Math.abs(Date.now() - s.get('githubAttempt', 0))
        : 15_000 - Math.abs(Date.now() - lastLocal)
      local = setTimeout(
        () => {
          local = undefined
          const saved = publication()
          // A manual or peer exchange may have already published this revision.
          // Only throttle the next edit if this timer actually requests work.
          if (saved?.version !== s.version() || saved.epoch !== s.get('epoch', '')) {
            lastLocal = Date.now()
            run()
          }
        },
        Math.max(1500, wait),
      ).unref()
    },
    stop() {
      stopped = true
      watcher?.close()
      clearInterval(timer)
      clearTimeout(local)
      clearTimeout(remote)
    },
  }
}
