import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { accountManager } from '../server/accounts'
import { readGemini } from '../server/gemini'
import { openStore } from '../server/store'

// A pretend agy, with no access to credentials. The synthetic status payload
// deliberately carries fields that must never be copied into a quota window.
function fixture(t: TestContext) {
  const home = mkdtempSync(join(tmpdir(), 'argus plan-'))
  const store = openStore(join(home, 'db'))
  t.after(() => {
    store.db.close()
    rmSync(home, { force: true, recursive: true })
  })
  const fixturePath = join(home, 'fake agy.cjs')
  const tool =
    process.platform === 'win32' ? { file: process.execPath, args: [fixturePath] } : { file: fixturePath }
  const env = {
    HOME: home,
    SystemRoot: process.env.SystemRoot,
    PATH: [dirname(process.execPath), '/usr/bin', '/bin'].join(delimiter),
  }
  const log = join(home, 'test.log')
  const probes = () =>
    existsSync(log)
      ? readFileSync(log, 'utf8')
          .trim()
          .split('\n')
          .map((line) => JSON.parse(line))
      : []
  const mode = (value: string) => writeFileSync(join(home, 'mode'), value)
  function help(flags: string) {
    writeFileSync(
      fixturePath,
      `#!/usr/bin/env node
const { execSync } = require('node:child_process')
const fs = require('node:fs')
const args = process.argv.slice(2)
const home = process.env.HOME
if (home !== ${JSON.stringify(home)} || fs.readdirSync('.').length || !process.env.NO_BROWSER) process.exit(30)
if (args[0] === '--help') {
  console.error('  usage   Show account quota usage')
  console.error(${JSON.stringify(flags)})
} else if (args.join(' ') === 'usage --json') {
  const reset_time = new Date(Date.now()+3600000).toISOString()
  const buckets = ['gemini-5h','gemini-weekly'].map(id=>({id, remaining_fraction:0.75, reset_time}))
  console.log(JSON.stringify({command:{data:{groups:[{buckets}]}}}))
} else if (args.length===3 && args[0]==='--no-server' && args[1]==='--settings') {
  if (!process.stdin.isTTY || !process.stdout.isTTY || process.stdout.columns < 80) process.exit(31)
  const config=JSON.parse(args[2])
  if (Object.keys(config).join()!=='statusLine' || config.statusLine.type!=='command') process.exit(32)
  process.stdin.setRawMode(true)
  process.stdin.on('data',()=>fs.writeFileSync(home+'/unexpected-input','1'))
  const mode = fs.readFileSync(home+'/mode','utf8')
  process.on('SIGTERM',()=>{
    if (mode==='hang') {
      fs.writeFileSync(home+'/term-time', String(Date.now()))
      return
    }
    // Exit can require the parent to keep draining a substantial last frame.
    process.stdout.write('x'.repeat(256*1024),()=>process.exit(0))
  })
  const worker=mode==='hang' ? require('node:child_process').spawn(process.execPath,['-e','process.on("SIGTERM",()=>{});setInterval(()=>{},500)']) : null
  fs.appendFileSync(home+'/test.log',JSON.stringify({cwd:process.cwd(),pid:process.pid,child:worker?.pid})+'\\n')
  if (mode==='hang') setInterval(()=>process.stdout.write('x'.repeat(8000)),20)
  else if (mode==='abort') setInterval(()=>{},1000)
  else {
    for (const plan_tier of [null, '', mode]) {
      const input=JSON.stringify({plan_tier, email:'private@example.invalid', session:'synthetic secret'})
      execSync(config.statusLine.command,{input,stdio:['pipe','ignore','ignore'],timeout:2000})
    }
    setInterval(()=>{},1000)
  }
} else process.exit(33)
`,
      { mode: 0o700 },
    )
  }
  const flags = '  --settings   session only\n  --no-server   do not reuse the server'
  help(flags)
  mode('Google AI Pro')
  const make = () =>
    accountManager(store, (provider, request) => {
      assert.equal(provider, 'gemini')
      return readGemini(tool, 5000, env, request)
    })
  const background = async (m: ReturnType<typeof make>) => {
    // Age both sides of the v3 default-account mirror.
    const pools = m.pools()
    const system = pools.gemini!.slots[0]
    system.reading.checked = 0
    store.set('accountProfiles', pools)
    store.set('accounts', { gemini: system.reading })
    return (await m.refresh(true))[0]
  }
  const cleaned = () => {
    assert.ok(!existsSync(join(home, 'unexpected-input')))
    for (const { cwd, pid, child } of probes()) {
      assert.equal(existsSync(dirname(cwd)), false)
      assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' })
      if (child) assert.throws(() => process.kill(child, 0), { code: 'ESRCH' })
    }
  }
  return { make, mode, help, flags, probes, store, cleaned, background, env }
}

const macOnly = { skip: process.platform !== 'darwin' }
test(
  'Gemini 套餐只取 plan_tier，首次、手动、过期和客户端更换时读取，后台刷新复用上次结果',
  macOnly,
  async (t) => {
    const { make, mode, help, flags, probes, store, cleaned, background } = fixture(t)
    let manager = make()
    const first = await manager.check('gemini')
    assert.deepEqual(
      first.windows.map((w) => w.plan),
      ['AI Pro', 'AI Pro'],
    )
    assert.doesNotMatch(JSON.stringify(manager.links()), /private|synthetic|secret|email|session/)
    assert.equal(manager.setManualPlan('AI Ultra'), false)
    mode('New Tier 2')
    manager = make()
    assert.equal((await background(manager)).windows[0].plan, 'AI Pro')
    assert.equal(probes().length, 1)
    assert.equal((await manager.check('gemini')).windows[0].plan, 'New Tier 2')
    mode('Google AI Ultra')
    help(flags + '\n  --added')
    assert.equal((await background(manager)).windows[0].plan, 'AI Ultra')
    const stamp = store.get('geminiPlanCheck', {})
    store.set('geminiPlanCheck', { ...stamp, checked: Date.now() - 86400_001 })
    mode('Google AI Pro')
    assert.equal((await background(manager)).windows[0].plan, 'AI Pro')
    assert.equal(probes().length, 4)
    help('  --settings-path\n  --no-server')
    assert.equal((await background(manager)).windows[0].plan, 'AI Pro')
    assert.equal(probes().length, 4)
    manager.disconnect('gemini')
    assert.equal((await manager.check('gemini')).windows[0].plan, undefined)
    cleaned()
  },
)

test('Gemini 无完整参数时不启动交互模式，手选不污染核实值，成功自动识别后移除手选', async (t) => {
  const { make, help, flags, probes, background, cleaned } = fixture(t)
  const manager = make()
  help('  --settings\n  --no-server-extra')
  assert.equal((await manager.check('gemini')).verified, true)
  assert.equal(manager.setManualPlan('AI Ultra'), true)
  assert.equal((await background(manager)).manualPlan, 'AI Ultra')
  assert.equal(manager.links().gemini?.windows[0].plan, undefined)
  assert.equal(probes().length, 0)
  help(flags)
  const item = await manager.check('gemini')
  if (process.platform === 'darwin') {
    assert.equal(item.windows[0].plan, 'AI Pro')
    assert.equal(item.manualPlan, undefined)
  } else {
    assert.equal(probes().length, 0)
  }
  manager.disconnect('gemini')
  assert.equal(manager.setManualPlan('AI Pro'), false)
  assert.deepEqual(manager.links(), {})
  cleaned()
})

test('Gemini 断开时取消正在读取的套餐，不让旧会话的结果恢复账号', macOnly, async (t) => {
  const { make, mode, probes, cleaned } = fixture(t)
  mode('abort')
  const manager = make()
  const active = manager.check('gemini')
  const deadline = Date.now() + 3000
  while (!probes().length && Date.now() < deadline) await wait(30)
  assert.equal(probes().length, 1)
  manager.disconnect('gemini')
  await active
  assert.deepEqual(manager.links(), {})
  cleaned()
})

test(
  'Gemini 套餐超时后继续排空 PTY，2 秒后强停本次拒绝退出的客户端，保留额度和上次套餐',
  macOnly,
  async (t) => {
    const { make, mode, probes, cleaned, env } = fixture(t)
    const manager = make()
    await manager.check('gemini')
    mode('hang')
    const started = Date.now()
    const result = await manager.check('gemini')
    const elapsed = Date.now() - started
    assert.equal(result.verified, true)
    assert.equal(result.windows[0].plan, 'AI Pro')
    assert.equal(result.windows[0].percent, 25)
    assert.equal(probes().length, 2)
    const terminated = Number(readFileSync(join(env.HOME, 'term-time'), 'utf8'))
    assert.ok(terminated - started >= 7900, 'Do not cut short the status callback window')
    assert.ok(
      started + elapsed - terminated >= 1900,
      'Keep draining the terminal for the entire exit grace period',
    )
    assert.ok(elapsed >= 9500 && elapsed < 15000, '8 seconds for status and 2 seconds to terminate')
    cleaned()
  },
)
