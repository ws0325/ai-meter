// Exercise each installed service over its private pipe with the same fake
// account-free profile, without launching a browser or contacting any provider.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { basename, isAbsolute, join } from 'node:path'
import { createInterface } from 'node:readline'

const [phase, server, root] = process.argv.slice(2)
assert.ok(phase === 'before' || phase === 'after')
assert.ok(isAbsolute(root) && basename(root).startsWith('migration-'))
const child = spawn(process.execPath, [server], {
  cwd: root,
  env: {
    SystemRoot: process.env.SystemRoot || '',
    WINDIR: process.env.WINDIR || '',
    HOME: root,
    USERPROFILE: root,
    APPDATA: root,
    LOCALAPPDATA: root,
    PATH: root,
    TEMP: root,
    TMP: root,
    ARGUS_DESKTOP_PIPE: '1',
    AIMETER_PARENT: String(process.pid),
  },
  stdio: ['pipe', 'pipe', 'inherit'],
})
const closed = once(child, 'close')
const timer = setTimeout(() => child.kill(), 30000)
const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
async function line() {
  const next = await lines.next()
  assert.ok(!next.done, 'Service stopped before replying')
  return next.value
}
let serial = 0
async function request(op, payload = {}) {
  child.stdin.write(JSON.stringify({ op, id: ++serial, payload }) + '\n')
  for (;;) {
    const text = await line()
    if (!text.startsWith('{')) continue
    const reply = JSON.parse(text)
    assert.equal(reply.id, serial)
    assert.equal(reply.error, undefined)
    return reply.result
  }
}
try {
  while ((await line()) !== 'argus-ready') {}
  if (phase === 'before') {
    assert.equal((await request('state')).events.length, 0)
    await request('prefs', { theme: 'dark', currency: 'USD', zone: 'UTC', interval: 60, threshold: 79 })
    const content = JSON.stringify({
      type: 'assistant',
      timestamp: new Date().toISOString(),
      requestId: 'upgrade-fixture',
      message: { id: 'migration', model: 'claude-opus-5-6', usage: { input_tokens: 37, output_tokens: 12 } },
    })
    await request('import', { format: 'claude-jsonl', content, commit: true })
  }
  const s = await request('state')
  const data = process.platform === 'darwin' ? join(root, 'Library', 'Application Support') : root
  assert.equal(s.storagePath, join(data, 'Argus AI Usage'))
  assert.deepEqual(
    s.events.map((row) => row.total),
    [49],
  )
  assert.equal(s.prefs.theme, 'dark')
  assert.equal(s.prefs.threshold, 79)
  assert.equal(s.prefs.zone, 'UTC')
  assert.equal(s.deviceSync.enabled, false)
} finally {
  child.stdin.end()
  const [code] = await closed
  clearTimeout(timer)
  assert.equal(code, 0)
}
