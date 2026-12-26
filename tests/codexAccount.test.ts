import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { accountManager, readCodex, codexLimits } from '../server/accounts'
import { openStore } from '../server/store'
import type { WindowInfo } from '../shared/types'

function fixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'Argus Codex 测试 '))
  const cli = join(dir, 'client.mjs')
  writeFileSync(
    cli,
    String.raw`
import { createInterface } from 'node:readline'
const [mode, verb, ...args] = process.argv.slice(2)
if (verb !== 'app-server' || !args.includes('analytics.enabled=false')) process.exit(1)
if (mode === 'legacy' && args.includes('--stdio')) process.exit(2)
if (mode === 'explicit' && !args.includes('--stdio')) process.exit(2)
if (mode === 'exit') process.exit(1)
const emit = obj => process.stdout.write(JSON.stringify(obj)+'\r\n')
let ready = false
createInterface({input: process.stdin}).on('line', line => {
  if (mode === 'timeout') return
  const { id, method, params } = JSON.parse(line)
  if (method === 'initialize') {
    process.stdout.write('ignored warning\r\n')
    emit({id:1,method:'unexpected/prompt'})
    emit({id,result:{}})
  } else if (method === 'initialized') ready = true
  else if (method === 'account/rateLimits/read' && ready) {
    if (['login','apikey','chatgptAuthTokens'].includes(mode))
      emit({id,error:{code:-32600,message:'codex account authentication required to read rate limits private-user'}})
    else if (mode === 'network') emit({id,error:{message:'error sending request to private.example'}})
    else if (mode === 'version') emit({id,error:{code:-32601,message:'private path'}})
    else if (mode === 'service') emit({id,error:{message:'private internal error'}})
    else if (mode === 'empty') emit({id,result:{rateLimitsByLimitId:{}}})
    else {
      emit({id,result:{accountId:'private-user',rateLimitsByLimitId:{codex:{
        primary:{windowDurationMins:300,usedPercent:37,resetsAt:Date.now()+300000},
        planType:'plus'
      }}}})
      process.stdin.destroy()
    }
  } else if (method === 'getAuthStatus' && params.includeToken === false && params.refreshToken === false) {
    emit({id,result:{authMethod: mode === 'login' ? null : mode}})
  } else process.exit(3)
})
`,
  )
  const store = openStore(join(dir, 'data'))
  t.after(() => {
    store.db.close()
    rmSync(dir, { force: true, recursive: true })
  })
  return {
    store,
    run: (mode: string, timeout = 4000) => readCodex({ file: process.execPath, args: [cli, mode] }, timeout),
  }
}

test('Codex supports default and explicit stdio, ignores unrelated lines and drains the final response', async (t) => {
  const { run } = fixture(t)
  for (const mode of ['legacy', 'explicit']) {
    const rows = await run(mode)
    assert.deepEqual(
      rows.map((w) => [w.minutes, w.percent, w.plan]),
      [[300, 37, 'plus']],
    )
    assert.doesNotMatch(JSON.stringify(rows), /private/)
  }
  assert.deepEqual(await run('empty'), [])
  const primary = { windowDurationMins: 300, usedPercent: 21, resetsAt: Date.now() + 60000 }
  assert.equal(codexLimits({ rateLimitsByLimitId: { other: {} }, rateLimits: { primary } })[0]?.percent, 21)
  assert.equal(
    codexLimits({ rateLimitsByLimitId: { codex: { primary } }, rateLimits: { primary } }).length,
    1,
  )
})
test('Codex distinguishes sign-in, API key, network, version and client failures without leaking output', async (t) => {
  const { run } = fixture(t)
  for (const [mode, expected] of Object.entries({
    login: /尚未登录/,
    apikey: /API 密钥/,
    chatgptAuthTokens: /尚未登录/,
    network: /网络或代理/,
    version: /不支持额度查询/,
    exit: /启动失败/,
    service: /暂不可用/,
    timeout: /超时/,
  })) {
    await assert.rejects(run(mode, mode === 'timeout' ? 100 : 4000), (e) => {
      assert.ok(e instanceof Error)
      assert.match(e.message, expected)
      assert.doesNotMatch(e.message, /private/)
      return true
    })
  }
  await assert.rejects(
    readCodex({ file: join(tmpdir(), 'argus-does-not-exist', 'codex.exe'), args: [] }),
    /启动失败/,
  )
})
test('Codex sign-in rechecks a delayed session and supersedes pre-login requests', async (t) => {
  const { store, run } = fixture(t)
  let attempts = 0,
    finish!: (windows: WindowInfo[]) => void
  const manager = accountManager(store, async () => {
    attempts++
    if (attempts === 1)
      return new Promise<WindowInfo[]>((resolve) => {
        finish = resolve
      })
    return run(attempts === 2 ? 'login' : 'legacy')
  })
  const previous = manager.check('codex')
  const current = manager.check('codex', true)
  assert.equal(manager.check('codex'), current)
  assert.equal((await current).verified, true)
  assert.equal(attempts, 3)
  finish([])
  await previous
  assert.equal(manager.links().codex?.windows[0]?.percent, 37)
})
test('Codex disconnect cancels further sign-in retries', async (t) => {
  const { store } = fixture(t)
  let calls = 0
  const manager = accountManager(store, async () => {
    calls++
    return []
  })
  const check = manager.check('codex', true)
  manager.disconnect('codex')
  await check
  assert.equal(calls, 1)
  assert.equal(manager.links().codex, undefined)
})
