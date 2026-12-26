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
const packed = process.argv[3] === 'onedrive'
assert.ok(['publish', 'relay', 'return'].includes(step))
const windows = step === 'relay'
assert.equal(process.platform, windows ? 'win32' : 'darwin')
const temp = realpathSync(mkdtempSync(join(tmpdir(), 'argus-exchange-')))
process.env.HOME = temp
process.env.USERPROFILE = temp
process.env.OneDriveConsumer = process.env.OneDrive = join(temp, 'OneDrive')
const base = packed ? presets().onedrive : windows ? join(temp, 'iCloudDrive') : presets().icloud
assert.equal(
  base,
  join(temp, packed ? 'OneDrive' : windows ? 'iCloudDrive' : 'Library/Mobile Documents/com~apple~CloudDocs'),
)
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
    if (packed)
      s.tx(() => {
        for (let i = 0; i < 23084; i++)
          s.write({
            id: 'fixture-' + id + '-' + i,
            device: id,
            source: 'codex',
            platform: 'Codex',
            client: 'Codex',
            timestamp: Date.UTC(2026, 0, 1),
            total: 1,
            confidence: '记录',
          })
      })
    const suffixes = packed ? ['.0.aim2.gz', '.live.aim2.gz'] : ['.0.aim.gz']
    configure(s, {
      enabled: true,
      service: packed ? 'onedrive' : 'icloud',
      folder: windows && !packed ? leaf : undefined,
    })
    exchange(s, true)
    assert.equal(syncState(s).peers.length, 0)
    assert.match(syncMessage(syncState(s)), /尚未收到/)
    assert.equal(syncState(s).exchangeFolder, leaf)
    if (step !== 'publish') {
      const peer = windows ? '11111111-111' : '22222222-222'
      for (const suffix of suffixes.toReversed()) {
        const file = peer + suffix
        copyFileSync(resolve('incoming', file), join(leaf, file))
        if (suffix.includes('live')) {
          exchange(s, true)
          assert.equal(syncState(s).peers.length, 0)
          assert.ok(syncState(s).error)
        }
      }
      for (let loop = 0; loop < 2; loop++) exchange(s, true)
      const cfg = syncState(s)
      assert.equal(cfg.error, undefined)
      assert.equal(cfg.peers.length, 1)
      assert.equal(cfg.peers[0].os, windows ? 'Mac' : 'Windows')
      assert.equal(
        s.data(0, true).events.reduce((n, e) => n + e.total, 0),
        packed ? 46202 : 34,
      )
      assert.equal(readdirSync(leaf).length, 2 * suffixes.length)
      console.log(
        'Verified delayed delivery from',
        cfg.peers[0].os,
        packed ? 'OneDrive 46,170 records and out-of-order delivery' : 'and repeat import: 34 tokens',
      )
    }
    if (step !== 'return') {
      mkdirSync('outgoing', { recursive: true })
      for (const suffix of suffixes) {
        const file = id + suffix
        copyFileSync(join(leaf, file), resolve('outgoing', file))
      }
      console.log('Published synthetic usage from', process.platform)
    }
  } finally {
    s.db.close()
  }
} finally {
  rmSync(temp, { recursive: true, force: true })
}
