// Isolated round trip with fabricated records on two different platforms.
// The transport between runners is a CI artifact, not an iCloud login.
import assert from 'node:assert/strict'
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { openStore } from '../server/store'
import { configure, exchange, syncState, syncMessage, presets } from '../server/deviceSync'
import { importFile } from '../server/import'

const step = process.argv[2]
assert.ok(['publish', 'relay', 'return'].includes(step))
const windows = step === 'relay'
assert.equal(process.platform, windows ? 'win32' : 'darwin')
const temp = realpathSync(mkdtempSync(join(tmpdir(), 'argus-exchange-')))
process.env.HOME = temp
process.env.USERPROFILE = temp
const base = windows ? join(temp, 'iCloudDrive') : presets().icloud
assert.equal(base, join(temp, windows ? 'iCloudDrive' : 'Library/Mobile Documents/com~apple~CloudDocs'))
const leaf = join(base, 'Argus AI Usage Sync')
mkdirSync(leaf, { recursive: true })
const store = openStore(join(temp, 'store'))
try {
  const id = windows ? '22222222-222' : '11111111-111'
  store.set('device', id)
  store.db.close()
  const s = openStore(join(temp, 'store'))
  try {
    importFile(
      s,
      JSON.stringify({
        type: 'assistant',
        timestamp: '2026-01-01T12:00:00Z',
        requestId: 'fixture-' + step,
        message: {
          id: 'row-' + step,
          model: 'claude-opus-4',
          usage: { input_tokens: windows ? 20 : 10, output_tokens: 2 },
        },
      }),
      'claude-jsonl',
      true,
    )
    configure(s, { enabled: true, service: 'icloud', folder: windows ? leaf : undefined })
    exchange(s, true)
    assert.equal(syncState(s).peers.length, 0)
    assert.match(syncMessage(syncState(s)), /尚未收到/)
    assert.equal(syncState(s).exchangeFolder, leaf)
    if (step !== 'publish') {
      const peer = windows ? '11111111-111' : '22222222-222'
      const file = peer + '.0.aim.gz'
      copyFileSync(resolve('incoming', file), join(leaf, file))
      for (let loop = 0; loop < 2; loop++) exchange(s, true)
      const cfg = syncState(s)
      assert.equal(cfg.error, undefined)
      assert.equal(cfg.peers.length, 1)
      assert.equal(cfg.peers[0].os, windows ? 'Mac' : 'Windows')
      assert.equal(
        s.data(0, true).events.reduce((n, e) => n + e.total, 0),
        34,
      )
      assert.equal(readdirSync(leaf).length, 2)
      console.log('Verified delayed delivery from', cfg.peers[0].os, 'and repeat import: 34 tokens')
    }
    if (step !== 'return') {
      mkdirSync('outgoing', { recursive: true })
      const file = id + '.0.aim.gz'
      copyFileSync(join(leaf, file), resolve('outgoing', file))
      console.log('Published synthetic usage from', process.platform)
    }
  } finally {
    s.db.close()
  }
} finally {
  rmSync(temp, { recursive: true, force: true })
}
