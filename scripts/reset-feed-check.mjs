// Exercise the shipped service, its private pipe, scheduler and SQLite state.
// No credentials, real profiles, socket connections or cloud clients are needed.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath, pathToFileURL } from 'node:url'

async function preload() {
  const { isMainThread } = await import('node:worker_threads')
  const { default: net } = await import('node:net')
  const { default: fs } = await import('node:fs')
  const { syncBuiltinESMExports } = await import('node:module')
  const { resolve, relative, isAbsolute } = await import('node:path')
  const exists = fs.existsSync
  fs.existsSync = (file) => {
    const name = relative(process.cwd(), resolve(String(file)))
    return !name.startsWith('..') && !isAbsolute(name) && exists(file)
  }
  syncBuiltinESMExports()
  const block = () => {
    process.exit(91)
  }
  net.Socket.prototype.connect = block
  net.Server.prototype.listen = block
  globalThis.fetch = block
  if (!isMainThread) return
  let clock = Date.UTC(2026, 0, 1, 9),
    requests = 0
  Date.now = () => clock
  const timers = new Map()
  const original = globalThis.setTimeout,
    clear = globalThis.clearTimeout
  globalThis.setTimeout = (fn, ms, ...args) => {
    // Leave storage, workers, the HTTP deadline, and all non-feed timers alone.
    if (!/\bat scheduleFeed\d*\b/.test(new Error().stack)) return original(fn, ms, ...args)
    const handle = original(block, 120_000)
    timers.set(handle, { fn, at: clock + ms })
    return handle
  }
  globalThis.clearTimeout = (handle) => {
    timers.delete(handle)
    clear(handle)
  }
  process.on('message', async ({ advance }) => {
    clock += advance
    for (const [handle, timer] of [...timers]) {
      if (timer.at > clock) continue
      clearTimeout(handle)
      await timer.fn()
    }
    process.send({ requests, timers: timers.size })
  })
  globalThis.fetch = async (url, options) => {
    if (
      url !== 'https://codex-reset.com/api/timeline' ||
      options?.method !== 'GET' ||
      options.credentials !== 'omit' ||
      options.redirect !== 'error' ||
      options.body ||
      Object.keys(options.headers).some((k) => !['Accept', 'User-Agent', 'If-None-Match'].includes(k))
    )
      block()
    requests++
    const post = (id, offset) => ({
      id,
      url: 'https://x.com/thsottiaux/status/' + id,
      group: 'reset',
      type: 'reset',
      preview: false,
      announcement_state: 'announced',
      announced_at: new Date(clock - offset).toISOString(),
      effective_at: null,
      summary: 'synthetic-body-do-not-retain',
    })
    if (requests > 2) {
      if (options.headers['If-None-Match'] !== '"second"') block()
      return new Response(null, { status: 304 })
    }
    return Response.json(
      { events: [post(requests === 1 ? '100' : '200', 60_000)] },
      { headers: { etag: requests === 1 ? '"first"' : '"second"' } },
    )
  }
}

const server = fileURLToPath(new URL('../dist/server.mjs', import.meta.url))
const root = mkdtempSync(join(tmpdir(), 'argus-reset-check-'))
async function run() {
  const hook = join(root, 'clock.mjs')
  writeFileSync(hook, 'await (' + preload.toString() + ')()')
  const child = spawn(process.execPath, ['--import', pathToFileURL(hook).href, server], {
    cwd: root,
    stdio: ['pipe', 'pipe', 'pipe', 'ipc'],
    env: {
      SystemRoot: process.env.SystemRoot || '',
      WINDIR: process.env.WINDIR || '',
      PATH: root,
      HOME: root,
      USERPROFILE: root,
      ProgramFiles: root,
      APPDATA: root,
      LOCALAPPDATA: root,
      TMP: root,
      TEMP: root,
      TMPDIR: root,
      AI_METER_HOME: join(root, 'profile'),
      ARGUS_DESKTOP_PIPE: '1',
      AIMETER_PARENT: String(process.pid),
    },
  })
  child.stderr.resume()
  const closed = once(child, 'close')
  const watchdog = setTimeout(() => child.kill(), 20_000)
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
  async function line() {
    const next = await lines.next()
    assert.ok(!next.done, 'Service stopped. Check the server build or test isolation.')
    return next.value
  }
  let serial = 0
  async function request(op, payload = {}) {
    child.stdin.write(JSON.stringify({ id: ++serial, op, payload }) + '\n')
    for (;;) {
      const text = await line()
      if (!text.startsWith('{')) continue
      const reply = JSON.parse(text)
      assert.equal(reply.id, serial)
      assert.ok(!reply.error, 'Unexpected service error in ' + op)
      return reply.result
    }
  }
  async function tick(advance, requests, timers) {
    const response = once(child, 'message')
    child.send({ advance })
    const reply = await Promise.race([response, closed])
    assert.deepEqual(reply[0], { requests, timers })
  }
  const state = async () => (await request('state')).resetFeed
  const interval = 900_000
  try {
    while ((await line()) !== 'argus-ready') {}
    const before = await request('state')
    assert.equal(before.events.length, 0)
    assert.equal(before.resetFeed.enabled, false)
    await tick(interval, 0, 0)
    await request('reset-feed', { enabled: true })
    await tick(1000, 1, 1)
    const first = await state()
    assert.equal(first.enabled, true)
    assert.equal(first.source, 'https://codex-reset.com/')
    assert.equal(first.latest.id, '100')
    assert.equal(first.unread, false)
    await tick(interval - 1, 1, 1)
    await tick(1, 2, 1)
    const latest = await state()
    assert.equal(latest.latest.id, '200')
    assert.equal(latest.latest.confirmed, true)
    assert.equal(latest.unread, true)
    assert.ok(!JSON.stringify(latest).includes('synthetic-body'))
    await request('reset-read', { id: '100' })
    assert.equal((await state()).unread, true)
    await request('reset-read', { id: '200' })
    assert.equal((await state()).unread, false)
    await tick(interval, 3, 1)
    assert.equal((await state()).unread, false)
    await request('reset-feed', { enabled: false })
    await tick(interval * 4, 3, 0)
    const after = await request('state')
    assert.deepEqual(after.resetFeed, before.resetFeed)
    assert.deepEqual(after.accounts, before.accounts)
    assert.deepEqual(after.windows, before.windows)
    assert.equal(after.events.length, 0)
  } finally {
    child.stdin.end()
    const [code] = await closed
    clearTimeout(watchdog)
    assert.equal(code, 0, 'Isolated service failed (91 = unexpected network access, request or timer)')
  }
}
try {
  await run()
  console.log(
    'Passed: offline reset feed through the packaged service, baseline, timer, read state and opt-out',
  )
} finally {
  rmSync(root, { recursive: true, force: true })
}
