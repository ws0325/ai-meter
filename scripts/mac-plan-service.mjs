// Exercise the *packaged* Node, paths containing spaces and its status line
// callback. A synthetic home shadows agy. Optional flag checks public sites.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { tsImport } from 'tsx/esm/api'

assert.equal(process.platform, 'darwin')
const bundle = resolve(process.argv[2])
const binary = join(bundle, 'Contents/MacOS/node')
const service = join(bundle, 'Contents/Resources/dist/server.mjs')
assert.ok(existsSync(binary) && existsSync(service))
const home = mkdtempSync('/private/tmp/argus-price-check-')
process.umask(0o077)
process.env.HOME = process.env.AI_METER_HOME = home
const { openStore } = await tsImport('../server/store.ts', import.meta.url)
const dir = join(home, '.local/bin')
let child
try {
  mkdirSync(dir, { recursive: true })
  const db = openStore(home)
  db.set('setup-v1', true)
  db.set('quotaMinutes', 0)
  db.set('accountSchema', 2)
  db.set('prices', [])
  db.db.close()
  const settings = join(home, 'settings.json')
  writeFileSync(settings, '{}')
  const fake = join(dir, 'agy')
  const install = (flags) =>
    writeFileSync(
      fake,
      `#!/bin/sh
exec "${binary}" "$HOME/tool.cjs" "${flags}" "$@"
`,
      { mode: 0o700 },
    )
  writeFileSync(
    join(home, 'tool.cjs'),
    `
const fs = require("node:fs")
const [flags, ...args] = process.argv.slice(2)
if(fs.readdirSync('.').length)process.exit(1)
if(args[0]==='--help') {
  console.log('  usage   Show account quota usage')
  if (flags==='supported') console.log('  --no-server\\n  --settings')
} else if(args.join(' ')==='usage --json') {
  const reset_time = new Date(Date.now()+3600000).toISOString()
  const buckets = ['gemini-5h','gemini-weekly'].map(id=>({id,remaining_fraction:0.65,reset_time}))
  console.log(JSON.stringify({command:{data:{groups:[{buckets}]}}}))
} else if(args[0]==='--no-server' && args[1]==='--settings' && process.stdin.isTTY) {
  fs.writeFileSync(process.env.HOME+'/started',JSON.stringify({pid:process.pid,cwd:process.cwd()}))
  const command = JSON.parse(args[2]).statusLine.command
  for (const plan_tier of ['', 'Google AI Pro']) {
    require('node:child_process').execSync(command, {
      input:JSON.stringify({plan_tier,extra:'discard-this-synthetic-field'}),timeout:3000
    })
  }
  setInterval(()=>{},1000)
} else process.exit(1)
`,
  )
  install('unsupported')
  child = spawn(binary, [service], {
    env: {
      PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
      HOME: home,
      ARGUS_OFFLINE_PRICES: '1', AI_METER_HOME: home,
      AIMETER_DESKTOP: '1',
      AIMETER_PARENT: String(process.pid),
      ARGUS_DESKTOP_PIPE: '1',
    },
    stdio: ['pipe', 'pipe', 'ignore'],
  })
  const timeout = setTimeout(() => child.kill(), 60000)
  child.once('close', () => clearTimeout(timeout))
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
  assert.equal((await lines.next()).value, 'argus-ready')
  let id = 0
  const request = async (op, payload = {}) => {
    child.stdin.write(JSON.stringify({ op, id: ++id, payload }) + '\n')
    for (;;) {
      const line = (await lines.next()).value
      assert.ok(line)
      if (!line.startsWith('{')) continue
      const response = JSON.parse(line)
      assert.equal(response.id, id)
      assert.equal(response.error, undefined)
      return response.result
    }
  }
  const check = () => request('account-check', { provider: 'gemini' })
  await check()
  await request('gemini-plan', { plan: 'AI Plus' })
  assert.equal((await request('state')).accounts.gemini.manualPlan, 'AI Plus')
  install('supported')
  await check()
  const state = await request('state')
  const summary = await request('status')
  assert.equal(state.accounts.gemini.manualPlan, undefined)
  assert.deepEqual(
    state.accounts.gemini.windows.map((w) => w.plan),
    ['AI Pro', 'AI Pro'],
  )
  assert.deepEqual(
    summary.windows.map((w) => w.plan),
    ['AI Pro', 'AI Pro'],
  )
  assert.equal(JSON.stringify([state, summary]).includes('discard-this-synthetic-field'), false)
  assert.equal(readFileSync(settings, 'utf8'), '{}')
  const { pid, cwd } = JSON.parse(readFileSync(join(home, 'started'), 'utf8'))
  assert.ok(!existsSync(cwd))
  assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' })
  assert.ok(state.prices.some((p) => p.model === 'claude-haiku-5-5'))
  if (process.argv.includes('--public')) {
    const item = {
      model: 'claude-haiku-5-5',
      from: new Date().toISOString().slice(0, 10),
      currency: 'USD',
      input: 1,
      output: 2,
      source: 'fixture',
    }
    await request('price', item)
    const first = await request('update-prices')
    const next = await request('update-prices')
    const prices = (await request('state')).prices
    assert.ok(prices.some((p) => p.model === item.model && p.input === item.input && p.reference === false))
    assert.deepEqual(first.failed, [])
    assert.ok(first.updated > 0)
    assert.equal(first.checked, first.updated)
    assert.deepEqual(next.failed, [])
    assert.equal(next.checked, first.checked)
    assert.equal(next.updated, 0)
    console.log('Official rates', first, 'repeat', next)
  }
  console.log('Packaged service OK: manual fallback, automatic tier, two quota windows, cleanup')
} finally {
  if (child && child.exitCode === null && child.signalCode === null) {
    child.stdin.end()
    await once(child, 'close')
  }
  rmSync(home, { recursive: true, force: true })
}
