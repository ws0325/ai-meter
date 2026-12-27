import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { watchExchange } from '../server/driveWatch'
import { openStore } from '../server/store'

test('手动同步完成后，待执行的定时器不会把下一次 OneDrive 发布推迟 15 秒', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() })
  const dir = mkdtempSync(join(tmpdir(), 'argus-drive-watch-'))
  const store = openStore(dir)
  store.set('deviceSync', { enabled: true, service: 'onedrive', peers: [] })
  let runs = 0
  const watcher = watchExchange(store, async () => {
    runs++
  })!
  t.after(() => {
    watcher.stop()
    store.db.close()
    rmSync(dir, { recursive: true, force: true })
  })

  // A manual refresh publishes an edit before the pending local timer fires.
  store.set('epoch', 'first-edit')
  watcher.changed()
  store.set('drivePack', { version: store.version(), epoch: 'first-edit' })
  t.mock.timers.tick(1500)
  assert.equal(runs, 0)

  store.set('epoch', 'second-edit')
  watcher.changed()
  t.mock.timers.tick(1499)
  assert.equal(runs, 0)
  t.mock.timers.tick(1)
  assert.equal(runs, 1)
})
