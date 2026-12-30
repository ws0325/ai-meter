// Exercise the actual private desktop pipe. Only the OneDrive directory read is
// delayed so the disconnect arrives deterministically while a worker is busy.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = mkdtempSync(join(tmpdir(), 'argus-pipe-'))
const drive = join(root, 'OneDrive')
const folder = join(drive, 'Argus AI Usage Sync')
const block = join(root, 'block')
const entered = join(root, 'entered')
const hook = join(root, 'slow-drive.mjs')
const server = fileURLToPath(new URL('../dist/server.mjs', import.meta.url))

async function until(condition, label) {
  const end = Date.now() + 15000
  while (!(await condition())) {
    if (Date.now() > end) throw Error('Timed out waiting for ' + label)
    await delay(25)
  }
}

async function session(test) {
  const child = spawn(process.execPath, ['--import', pathToFileURL(hook).href, server], {
    cwd: root,
    env: {
      SystemRoot: process.env.SystemRoot || '',
      WINDIR: process.env.WINDIR || '',
      PATH: root,
      HOME: root,
      USERPROFILE: root,
      ProgramFiles: root,
      APPDATA: root,
      LOCALAPPDATA: root,
      TEMP: root,
      TMP: root,
      OneDrive: drive,
      OneDriveConsumer: drive,
      AIMETER_PARENT: String(process.pid),
      ARGUS_OFFLINE_PRICES: '1', AI_METER_HOME: join(root, 'ledger'),
      ARGUS_DESKTOP_PIPE: '1',
    },
    stdio: ['pipe', 'pipe', 'inherit'],
  })
  const closed = once(child, 'close')
  const pending = new Map()
  let id = 0,
    ready = false
  createInterface({ input: child.stdout }).on('line', (line) => {
    if (line === 'argus-ready') ready = true
    if (!line.startsWith('{')) return
    const reply = JSON.parse(line)
    pending.get(reply.id)?.(reply)
    pending.delete(reply.id)
  })
  async function request(op, payload = {}) {
    const requestId = ++id
    let timeout
    try {
      const response = await new Promise((resolve, reject) => {
        pending.set(requestId, resolve)
        timeout = setTimeout(() => reject(Error('No pipe reply for ' + op)), 10000)
        child.stdin.write(JSON.stringify({ id: requestId, op, payload }) + '\n')
      })
      assert.equal(response.error, undefined, op + ': ' + response.error)
      return response.result
    } finally {
      clearTimeout(timeout)
      pending.delete(requestId)
    }
  }
  try {
    await until(() => ready, 'service startup')
    await until(async () => !(await request('status')).busy, 'startup scan')
    await test(request)
  } finally {
    rmSync(block, { force: true })
    child.stdin.end()
    const kill = setTimeout(() => child.kill(), 5000)
    const [code] = await closed
    clearTimeout(kill)
    assert.equal(code, 0)
  }
}

function snapshot() {
  return readdirSync(folder)
    .sort()
    .map((name) => [name, readFileSync(join(folder, name))])
}
async function verifyOff(request) {
  const state = await request('state')
  assert.deepEqual(state.deviceSync, { enabled: false, peers: [] })
  assert.equal(state.events.length, 1)
  assert.equal(state.events[0].total, 12)
  assert.equal((await request('status')).deviceCount, 1)
}

try {
  mkdirSync(drive)
  writeFileSync(
    hook,
    `
    import fs from 'node:fs'
    import {syncBuiltinESMExports} from 'node:module'
    import {isMainThread} from 'node:worker_threads'
    import {basename} from 'node:path'
    if (!isMainThread) {
      const read = fs.readdirSync
      fs.readdirSync = (dir, ...args) => {
        if (basename(dir) === 'Argus AI Usage Sync' && fs.existsSync('block')) {
          fs.writeFileSync('entered', '')
          const stop = Date.now() + 20000
          const lock = new Int32Array(new SharedArrayBuffer(4))
          while (fs.existsSync('block') && Date.now() < stop) Atomics.wait(lock, 0, 0, 20)
        }
        return read(dir, ...args)
      }
      syncBuiltinESMExports()
    }
  `,
  )
  let initial
  await session(async (request) => {
    await request('import', {
      format: 'claude-jsonl',
      commit: true,
      content: JSON.stringify({
        type: 'assistant',
        timestamp: new Date().toISOString(),
        requestId: 'synthetic',
        message: { id: 'test', model: 'claude', usage: { input_tokens: 7, output_tokens: 5 } },
      }),
    })
    await request('device-configure', { enabled: true, service: 'onedrive' })
    assert.equal((await request('state')).deviceSync.enabled, true)
    initial = snapshot()
    assert.ok(initial.length)
    writeFileSync(block, '')
    const refresh = request('device-refresh')
    await until(() => existsSync(entered), 'worker entering the simulated offline folder')
    assert.equal((await request('status')).busy, true)
    const queued = request('device-refresh')
    const disable = request('device-configure', { enabled: false })
    try {
      await Promise.race([
        disable,
        delay(3500, null, { ref: false }).then(() => {
          throw Error('Disconnect waited on the blocked drive')
        }),
      ])
      assert.equal((await request('status')).busy, true)
      await verifyOff(request)
    } finally {
      rmSync(block, { force: true })
      await Promise.allSettled([refresh, queued, disable])
    }
    await Promise.all([refresh, queued])
    await verifyOff(request)
    assert.deepEqual(snapshot(), initial)
  })
  await session(async (request) => {
    await request('device-refresh')
    await verifyOff(request)
    assert.deepEqual(snapshot(), initial)
  })
  console.log(
    'Private IPC: disconnected during blocked refresh, stayed off after delayed replies and restart. Ledger and drive files preserved.',
  )
} finally {
  rmSync(root, { force: true, recursive: true, maxRetries: 5 })
}
