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
  let clock = Date.UTC(2026, 0, 1, 9)
  const requests = { mcp: 0, codex: 0, claude: 0, gemini: 0 }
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
      options?.redirect !== 'error' ||
      options.credentials !== 'omit' ||
      options.referrerPolicy !== 'no-referrer'
    )
      block()
    const time = new Date(clock - 60_000).toISOString()
    const post = (id) => ({
      id,
      url: 'https://x.com/thsottiaux/status/' + id,
      group: 'reset',
      type: 'reset',
      preview: false,
      announcement_state: 'announced',
      announced_at: id === '100' ? '2026-01-01T09:14:00Z' : '2026-01-01T09:29:00Z',
      effective_at: null,
      summary: 'synthetic-body-do-not-retain',
    })
    if (url === 'https://codex-reset.com/mcp') {
      if (options.method !== 'POST') block()
      requests.mcp++
      const message = JSON.parse(options.body)
      if (message.method === 'initialize')
        return Response.json({
          jsonrpc: '2.0',
          id: 1,
          result: { protocolVersion: '2025-03-26', capabilities: { tools: {} } },
        })
      if (message.method === 'notifications/initialized') return new Response(null, { status: 202 })
      if (message.method !== 'tools/call' || message.params.name !== 'get_reset_timeline') block()
      const item = post('200')
      delete item.announcement_state
      return Response.json({
        jsonrpc: '2.0',
        id: 2,
        result: { isError: false, content: [{ type: 'text', text: JSON.stringify({ events: [item] }) }] },
      })
    }
    const provider = new Map([
      ['https://codex-reset.com/api/timeline', 'codex'],
      ['https://clauderesets.com/feed.json', 'claude'],
      ['https://agyresets.com/api/v1/status', 'gemini'],
    ]).get(url)
    if (
      !provider ||
      options.method !== 'GET' ||
      options.body ||
      Object.keys(options.headers).some((k) => !['Accept', 'User-Agent', 'If-None-Match'].includes(k))
    )
      block()
    const count = ++requests[provider]
    const previous = options.headers['If-None-Match']
    if (previous !== (count === 1 ? undefined : '"' + provider + '-' + Math.min(2, count - 1) + '"')) block()
    if (count > 2) return new Response(null, { status: 304 })
    const headers = { etag: '"' + provider + '-' + count + '"' }
    const id = count === 1 ? '100' : '200'
    if (provider === 'claude')
      return Response.json(
        {
          home_page_url: 'https://clauderesets.com/',
          items: [
            {
              id: 'https://clauderesets.com/resets/reset-' + id,
              external_url: 'https://x.com/ClaudeDevs/status/' + id,
              tags: ['confirmed', 'usage_reset'],
              date_published: time,
              content_text: 'synthetic-body-do-not-retain',
              _claude_resets: { event_status: 'confirmed', time_precision: 'exact' },
            },
          ],
        },
        { headers },
      )
    if (provider === 'gemini')
      return Response.json(
        {
          data: {
            scheduled_reset: null,
            latest_reset: {
              id,
              announced_at: time,
              kind: 'weekly',
              models: ['gemini'],
              source: { type: 'x_post', author: '_mohansolo', url: 'https://x.com/_mohansolo/status/' + id },
            },
          },
        },
        { headers },
      )
    const events = [post('100')]
    if (count > 1) events.push({ ...post('200'), effective_at: '2026-01-01T10:00:00Z' })
    return Response.json({ events }, { headers })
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
      ARGUS_OFFLINE_PRICES: '1', AI_METER_HOME: join(root, 'profile'),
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
  async function tick(advance, mcp, codex, claude, gemini, timers = 1) {
    const response = once(child, 'message')
    child.send({ advance })
    const reply = await Promise.race([response, closed])
    assert.deepEqual(reply[0], { requests: { mcp, codex, claude, gemini }, timers })
  }
  const state = async () => {
    const oneReset = (await request('status')).oneReset
    assert.deepEqual((await request('state')).oneReset, oneReset)
    assert.doesNotMatch(JSON.stringify(oneReset), /synthetic-body/)
    return oneReset
  }
  const toggle = (provider, enabled) => request('reset-feed', { provider, enabled })
  const read = (provider, id) => request('reset-read', { provider, id })
  const interval = 900_000
  try {
    while ((await line()) !== 'argus-ready') {}
    const before = await request('state')
    assert.equal(before.events.length, 0)
    const initial = await state()
    assert.equal(initial.unread, false)
    const sources = {
      codex: 'https://codex-reset.com/',
      claude: 'https://clauderesets.com/',
      gemini: 'https://agyresets.com/',
    }
    for (const [provider, source] of Object.entries(sources)) {
      assert.deepEqual(initial.feeds[provider], { enabled: false, source, unread: false, failed: false })
    }
    await tick(interval, 0, 0, 0, 0, 0)
    for (const provider of Object.keys(sources)) await toggle(provider, true)
    await tick(1000, 0, 1, 1, 1)
    const first = await state()
    assert.equal(first.unread, false)
    assert.equal(first.feeds.codex.latest.id, '100')
    assert.equal(first.feeds.claude.latest.id, 'reset-100')
    assert.equal(first.feeds.gemini.latest.id, '100')
    for (const feed of Object.values(first.feeds)) {
      assert.equal(feed.previous.id, feed.latest.id)
      assert.equal(feed.next, undefined)
    }
    await tick(interval - 1, 0, 1, 1, 1)
    await tick(1, 3, 1, 2, 2)
    const latest = await state()
    assert.equal(latest.unread, true)
    for (const feed of Object.values(latest.feeds)) assert.equal(feed.unread, true)
    assert.equal(latest.feeds.codex.latest.confirmed, false)
    assert.equal(latest.feeds.codex.previous.id, '100')
    assert.equal(latest.feeds.codex.next, undefined)
    assert.equal(latest.feeds.claude.previous.id, 'reset-200')
    assert.equal(latest.feeds.gemini.previous.id, '200')
    await read('codex', '100')
    assert.equal((await state()).feeds.codex.unread, true)
    await read('codex', '200')
    await read('claude', 'reset-200')
    const partial = await state()
    assert.equal(partial.feeds.codex.unread, false)
    assert.equal(partial.feeds.claude.unread, false)
    assert.equal(partial.feeds.gemini.unread, true)
    assert.equal(partial.unread, true)
    await toggle('claude', false)
    await tick(interval, 3, 2, 2, 3)
    const followUp = await state()
    assert.deepEqual(followUp.feeds.claude, initial.feeds.claude)
    assert.equal(followUp.feeds.codex.latest.confirmed, true)
    assert.equal(followUp.feeds.codex.unread, false)
    assert.equal(followUp.feeds.codex.previous.id, '100')
    assert.equal(followUp.feeds.codex.next.id, '200')
    assert.equal(followUp.feeds.codex.next.effectiveAt, Date.parse('2026-01-01T10:00:00Z'))
    await toggle('codex', false)
    assert.deepEqual((await state()).feeds.codex, initial.feeds.codex)
    await tick(interval, 3, 2, 2, 4)
    assert.equal((await state()).unread, true)
    await read('gemini', '200')
    assert.equal((await state()).unread, false)
    await toggle('gemini', false)
    await tick(interval * 4, 3, 2, 2, 4, 0)
    const after = await request('state')
    assert.deepEqual(await state(), initial)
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
    'Passed: offline One Reset service, three isolated feeds, shared timer, read state and per-source opt-out',
  )
} finally {
  rmSync(root, { recursive: true, force: true })
}
