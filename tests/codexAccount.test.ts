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
    tool: (mode: string) => ({ file: process.execPath, args: [cli, mode] }),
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

test('Codex skips an obsolete or broken helper, but never switches clients on a sign-in error', async (t) => {
  const { tool } = fixture(t)
  for (const stale of ['exit', 'version']) {
    const rows = await readCodex([tool(stale), tool('legacy')], 4000)
    assert.equal(rows[0]?.percent, 37)
  }
  await assert.rejects(readCodex([tool('login'), tool('legacy')], 4000), /尚未登录/)
})
test('Claude reauthentication supersedes an in-flight check and never persists private exception text', async (t) => {
  const { store } = fixture(t)
  let resolveFirst!: (rows: WindowInfo[]) => void
  let calls = 0
  const m = accountManager(store, async () => {
    if (++calls === 1)
      return new Promise<WindowInfo[]>((r) => {
        resolveFirst = r
      })
    throw Error('Claude unexpected error: private@example.org')
  })
  const first = m.check('claude')
  const second = m.check('claude', true)
  resolveFirst([])
  await Promise.all([first, second])
  assert.equal(calls, 2)
  assert.doesNotMatch(JSON.stringify(m.links()), /private/)
})

test('Claude Windows 桌面模拟进程支持旧版参数、ANSI、CRLF、时区与明确的错误诊断', async (t) => {
  const { checkClaude, readClaude, claudeLimits } = await import('../server/claude')
  const { loginTool } = await import('../server/desktop')
  const root = mkdtempSync(join(tmpdir(), 'argus Claude Tool '))
  t.after(() => rmSync(root, { force: true, recursive: true }))
  const fake = join(root, 'claude.cjs')
  writeFileSync(
    fake,
    String.raw`
const [mode,verb,...args]=process.argv.slice(2)
if(mode==='timeout') setInterval(()=>{},10000)
else if(mode==='dead')process.exit(1)
else if(verb==='--version')console.log('2.1.330 (Claude Code)')
else if(verb==='auth'){
  if(mode==='old' && args.includes('--json')){
    console.error("unknown option '--json'")
    process.exit(1)
  }
  process.stdin.resume()
  process.stdin.on('end',()=>console.log('\ufeff\x1b[33mnotice\x1b[0m\r\n'+JSON.stringify({
    loggedIn:mode!=='signedout',authMethod:'claude.ai',subscriptionType:'max',email:'private-user@example.org'
  })))
} else {
  if(verb!=='--safe-mode'||args.at(-1)!=='/usage'||!args.includes('--no-session-persistence')||!args.includes('--strict-mcp-config')||!process.cwd().endsWith('Quota'))process.exit(2)
  const error={trust:'Do you trust the files in this folder? private-user',network:'unable to connect to private-user',expired:'HTTP 401 private-user',rate:'HTTP 429 private-user',flag:'unknown option private-user'}[mode]
  if(error){console.error(error);process.exit(1)}
  const tomorrow=new Date(Date.now()+86400000)
  const day=tomorrow.toLocaleDateString('en-US',{month:'short',day:'numeric',timeZone:'UTC'})
  console.error('\x1b[32mCurrent week (all models)\x1b[0m\r\n  █████░░░  47% used\r\n Resets '+day+', 23:59 (UTC)\r\n')
}
`,
  )
  const tool = (mode: string) => ({ file: process.execPath, args: [fake, mode] })
  const candidates = [tool('dead'), tool('old')]
  assert.deepEqual(await loginTool('claude', candidates), tool('old'))
  assert.equal(await loginTool('codex', [tool('old')]), undefined)
  const auth = await checkClaude(root, candidates)
  assert.equal(auth.state, 'signedIn')
  assert.equal(auth.plan, 'max')
  assert.doesNotMatch(JSON.stringify(auth), /private|claude\.cjs/)
  const rows = await readClaude(auth, root)
  assert.deepEqual(
    rows.map((r) => [r.percent, r.minutes, r.plan]),
    [[47, 10080, 'max']],
  )
  const out = await checkClaude(root, [tool('signedout'), tool('old')])
  assert.equal(out.state, 'signedOut')
  const hung = await checkClaude(root, [tool('timeout')], 100)
  assert.equal(hung.state, 'unknown')
  for (const [mode, rx] of Object.entries({
    trust: /确认用量查询目录/,
    network: /网络或代理/,
    expired: /登录已失效/,
    rate: /过于频繁/,
    flag: /不支持额度查询/,
  })) {
    const who = await checkClaude(root, [tool(mode)])
    await assert.rejects(readClaude(who, root), (e) => {
      assert.ok(e instanceof Error)
      assert.match(e.message, rx)
      assert.doesNotMatch(e.message, /private/)
      return true
    })
    assert.equal(who.state, 'signedIn')
  }
  const at = Date.UTC(2026, 11, 25, 3)
  const parse = (date: string, now = at) =>
    claudeLimits('Current session: 27% used · resets ' + date, now)[0]?.reset
  assert.equal(parse('Dec 25, 3:15 PM (Asia/Shanghai)'), Date.UTC(2026, 11, 25, 7, 15))
  assert.equal(parse('Dec 25 at 15:15 (GMT+08:00)'), Date.UTC(2026, 11, 25, 7, 15))
  assert.equal(parse('Nov 1, 1:30am (America/New_York)', Date.UTC(2026, 10, 1)), undefined)
  assert.equal(parse('Mar 8, 2:30am (America/New_York)', Date.UTC(2026, 2, 8)), undefined)
})

test('Unexpected account labels, organization IDs and provider output stay out of quota records', () => {
  const limits = codexLimits({
    rateLimits: {
      limitName: 'private@example.test',
      planType: 'private_name',
      limitId: 'private_id',
      primary: { windowDurationMins: 300, usedPercent: 2, resetsAt: Date.now() + 100000 },
    },
  })
  assert.equal(limits[0]?.name, 'Codex')
  assert.doesNotMatch(JSON.stringify(limits), /private/)
})
