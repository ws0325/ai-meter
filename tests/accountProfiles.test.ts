import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import {
  existsSync,
  chmodSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { setTimeout as wait } from 'node:timers/promises'
import { gunzipSync } from 'node:zlib'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import {
  quotaPlatforms,
  quotaProviders,
  type AccountReading,
  type AccountSlot,
  type QuotaProvider,
} from '../shared/types'
import { accountManager, codexLimits, migrateAccounts, readCodex, visibleWindows } from '../server/accounts'
import { checkClaude, claudeLimits, readClaude } from '../server/claude'
import { canIsolateGemini, geminiErrors, geminiLimits, hasGeminiLogin, readGemini } from '../server/gemini'
import { localId, poolSummary, profileDirectory, slotSchema, windowIdentity } from '../server/profiles'
import { configure, configureGithub, exchange, exchangeDesktop, syncState } from '../server/deviceSync'
import { statusProvider } from '../server/status'
import { hash } from '../server/parse'
import { needsResetCheck, resetInbox } from '../server/resetInbox'
import { openStore } from '../server/store'

function setup(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'qw-profiles-'))
  const store = openStore(dir)
  t.after(() => {
    store.db.close()
    rmSync(dir, { recursive: true, force: true })
  })
  return store
}
function read(percent: number, at = Date.now()): AccountReading {
  return {
    linked: true,
    verified: true,
    checked: at,
    message: '',
    windows: [
      {
        id: 'shared',
        origin: '账号',
        name: 'Codex',
        platform: 'Codex',
        minutes: 300,
        percent,
        at,
        reset: at + 3600000,
      },
    ],
  }
}

test('切换默认账号从 91% 到 6% 不触发重置或写入历史，即使旧窗口标识相同', (t) => {
  const store = setup(t)
  const inbox = resetInbox(store)
  const before = read(91)
  const after = read(6, before.checked)
  inbox.observe('codex', before, after, false, 'default', 'abcdef123456')
  assert.deepEqual(inbox.list(), [])
  assert.equal(store.rawValue('resetInbox-v1'), undefined)
  inbox.observe('codex', before, after, false, 'default', 'default')
  assert.equal(inbox.list().length, 1)
})

type Manager = ReturnType<typeof accountManager>
async function add(manager: Manager, provider: QuotaProvider, label = '工作') {
  const result = await manager.add(provider, label)
  assert.equal(result.provider, provider)
  assert.ok(result.slotId && localId.test(result.slotId))
  return result.slotId
}
function sample(provider: QuotaProvider, slotId: string, percent = 23) {
  const [w] = read(percent).windows
  return [
    {
      ...w,
      ...windowIdentity(slotId, provider, 'short'),
      platform: quotaPlatforms[provider],
      name: quotaPlatforms[provider],
    },
  ]
}

test('v2 升级保留已连接的系统账号、原窗口及手选套餐，重开不覆盖新增账号', async (t) => {
  const store = setup(t)
  const old = {
    codex: read(91),
    gemini: { ...read(52), manualPlan: 'AI Ultra' },
    claude: { ...read(1), linked: false },
  }
  store.set('accountSchema', 2)
  store.set('accounts', old)
  migrateAccounts(store)
  assert.equal(store.get('accountSchema', 0), 3)
  const manager = accountManager(store)
  const pools = manager.pools()
  assert.equal(pools.claude, undefined)
  for (const provider of ['codex', 'gemini'] as const) {
    const pool = pools[provider]!
    assert.equal(pool.primaryId, 'default')
    assert.equal(pool.slots.length, 1)
    assert.equal(pool.slots[0].label, '默认账号')
    assert.equal(pool.slots[0].primary, true)
    assert.equal(pool.slots[0].isSystem, true)
    assert.deepEqual(pool.slots[0].reading, old[provider])
  }
  await add(manager, 'codex')
  const before = store.rawValue('accountProfiles')
  migrateAccounts(store)
  assert.equal(store.rawValue('accountProfiles'), before)
})

test('新账号初始未连接，最多三个，重命名校验长度、重复、邮箱、路径和链接', async (t) => {
  const store = setup(t)
  let calls = 0
  const m = accountManager(store, async () => {
    calls++
    return []
  })
  for (const label of [
    ' ',
    'a'.repeat(25),
    'name@example.invalid',
    'https://example.test/a',
    '/tmp/private',
    'C:\\private',
    'sk-secret',
  ])
    await assert.rejects(m.add('codex', label))
  assert.equal(existsSync(join(store.dir, 'profiles')), false)
  const work = await add(m, 'codex', ' 工作 ')
  assert.equal(m.pools().codex?.slots[1].label, '工作')
  await assert.rejects(m.add('codex', '工作'), /该备注已存在/)
  const other = await add(m, 'codex', 'a'.repeat(24))
  assert.notEqual(work, other)
  assert.equal(m.pools().codex?.slots[2].reading.linked, false)
  assert.equal(m.pools().codex?.summary.totalCount, 3)
  await assert.rejects(m.add('codex', '第四个'), /每个平台最多添加 3 个账号/)
  assert.equal(readdirSync(join(store.dir, 'profiles', 'codex')).length, 2)
  m.rename('codex', work, '团队')
  assert.throws(() => m.rename('codex', other, ' 团队 '), /该备注已存在/)
  assert.deepEqual(await m.refresh(), [])
  assert.equal(calls, 0)
})

test('统计只看已连接、已更新、未到期窗口。85% 不可用，90% 算耗尽，最高占用相同时看五小时', () => {
  const now = Date.now()
  const slot = (id: string, short: number, weekly: number): AccountSlot => {
    const reading = read(short, now)
    reading.windows.push({ ...reading.windows[0], minutes: 10080, percent: weekly })
    return { id, label: id, reading, primary: id === 'default', createdAt: now }
  }
  const slots = [slot('default', 84.99, 33), slot('work', 11, 85), slot('other', 90, 1)]
  assert.deepEqual(poolSummary(slots, now), {
    totalCount: 3,
    verifiedCount: 3,
    availableCount: 1,
    exhaustedCount: 1,
    bestSlotId: 'default',
  })
  slots[1].reading.windows[1].percent = 84.99
  assert.equal(poolSummary(slots, now).bestSlotId, 'work')
  slots[2].reading.windows[0].reset = now
  assert.equal(poolSummary(slots, now).bestSlotId, 'other')
  slots[0].reading.linked = false
  slots[1].reading.verified = false
  assert.equal(poolSummary(slots, now).verifiedCount, 1)
  assert.equal(poolSummary(slots, now + 3600000).bestSlotId, undefined)
})

test('三个客户端延用系统窗口 ID，同平台同一时段的三个账号仍可区分', () => {
  const at = Date.UTC(2026, 11, 25, 2)
  const codex = {
    rateLimitsByLimitId: { broken: {} },
    rateLimits: { primary: { usedPercent: 55, windowDurationMins: 300, resetsAt: at + 10000 } },
  }
  const gemini = {
    command: {
      data: {
        groups: [
          {
            buckets: [
              { id: 'gemini-5h', remaining_fraction: 0.45, reset_time: new Date(at + 10000).toISOString() },
            ],
          },
        ],
      },
    },
  }
  const sources = {
    codex: (id?: string) => codexLimits(codex, at, id),
    claude: (id?: string) =>
      claudeLimits('Current session: 55% used · resets Dec 25 at 6:50am (UTC)', at, undefined, id),
    gemini: (id?: string) => geminiLimits(gemini, at, id),
  }
  const expected = {
    codex: hash('account.codex', 'Codex', 'primary'),
    claude: hash('account.claude.cli', 300, 'all'),
    gemini: hash('account.gemini', 'gemini-5h'),
  }
  for (const p of quotaProviders) {
    const read = sources[p]
    const windows = [read()[0], read('abc123abc123')[0], read('abc123abc124')[0]]
    assert.deepEqual(windows[0], read('default')[0])
    assert.equal(windows[0].id, expected[p])
    assert.equal(new Set(windows.map((w) => w.id)).size, 3)
    assert.deepEqual(
      windows.map((w) => w.account),
      [undefined, 'abc123abc123', 'abc123abc124'],
    )
  }
})

test('切换默认账号只换镜像。只有同一个默认账号的真实下降会通知，移除后回退到系统账号', async (t) => {
  const store = setup(t)
  const inbox = resetInbox(store)
  let primary = 91,
    other = 6
  const m = accountManager(
    store,
    async (p, _, { slotId }) => sample(p, slotId, slotId === 'default' ? primary : other),
    inbox.observe,
  )
  await m.check('codex')
  const id = await add(m, 'codex')
  await m.checkSlot('codex', id, true)
  m.primary('codex', id)
  const snapshot = m.pools().codex!
  assert.deepEqual(
    snapshot.slots.map((s) => s.primary),
    [false, true],
  )
  assert.deepEqual(m.links().codex, snapshot.slots[1].reading)
  assert.deepEqual(
    visibleWindows([], m.links()).map((w) => w.percent),
    [6],
  )
  assert.deepEqual(
    statusProvider(store)().windows.map((w) => [w.percent, w.account]),
    [[6, id]],
  )
  assert.deepEqual(inbox.list(), [])
  assert.equal(store.rawValue('resetInbox-v1'), undefined)
  primary = 1
  await m.checkSlot('codex', 'default')
  assert.equal(store.rawValue('resetInbox-v1'), undefined)
  other = 0
  await m.check('codex')
  assert.deepEqual(
    inbox.list().map((e) => [e.before, e.after]),
    [[6, 0]],
  )
  assert.doesNotMatch(JSON.stringify(inbox.list()), /工作|slotLabel|slotId/)
  const directory = m.home('codex', id)!
  m.remove('codex', id)
  assert.equal(existsSync(directory), false)
  assert.deepEqual(inbox.list(), [])
  assert.equal(m.links().codex?.windows[0].percent, 1)
  assert.equal(m.primaryId('codex'), 'default')
  m.disconnect('codex')
  assert.deepEqual(m.links(), {})
  await m.checkSlot('codex', 'default', true)
  assert.equal(m.links().codex?.verified, true)
})

test('安全目录只允许已登记的账号，逐级拒绝符号链接和宽松权限', async (t) => {
  const store = setup(t)
  let calls = 0
  const m = accountManager(store, async () => {
    calls++
    return []
  })
  const id = await add(m, 'codex')
  const dir = m.home('codex', id)!
  assert.throws(() => m.home('claude', id), /账号不存在/)
  assert.equal(m.home('codex', 'default'), undefined)
  assert.equal(slotSchema.safeParse({ provider: 'codex', slotId: id, path: dir }).success, false)
  for (const unsafe of ['../', 'x'.repeat(12), id + '/..', 'default/', 'ab'.repeat(5), 'AA'.repeat(6), '']) {
    assert.equal(slotSchema.safeParse({ provider: 'codex', slotId: unsafe }).success, false)
    assert.throws(() => m.home('codex', unsafe))
    assert.throws(() => profileDirectory(store.dir, 'codex', unsafe))
  }
  const elsewhere = join(store.dir, 'other')
  mkdirSync(elsewhere, { mode: 0o700 })
  const marker = join(elsewhere, 'safe')
  writeFileSync(marker, 'untouched')
  for (const path of [dir, dirname(dir), dirname(dirname(dir))]) {
    if (process.platform !== 'win32') {
      assert.equal(lstatSync(path).mode & 0o777, 0o700)
      chmodSync(path, 0o755)
      assert.throws(() => m.home('codex', id), /账号目录不可用/)
      chmodSync(path, 0o700)
    }
    const real = path + '-saved'
    renameSync(path, real)
    symlinkSync(elsewhere, path, process.platform === 'win32' ? 'junction' : 'dir')
    assert.throws(() => m.home('codex', id), /账号目录不可用/)
    assert.throws(() => m.remove('codex', id), /账号目录不可用/)
    assert.equal((await m.checkSlot('codex', id)).verified, false)
    assert.equal(readFileSync(marker, 'utf8'), 'untouched')
    rmSync(path, { force: true })
    renameSync(real, path)
  }
  assert.equal(calls, 0)
})

// Pretend Claude keeps each sign-in outside its configuration directory.
// Only the fake client's logout can delete it. Record the actual directory,
// arguments and process lifetime, never a credential or an inherited secret.
function fakeClaude(root: string) {
  const script = join(root, 'mock claude.cjs')
  const log = join(root, 'claude-calls')
  const mode = (value: string, target?: string) =>
    writeFileSync(join(root, 'mode'), JSON.stringify({ value, target }))
  const signIn = (id: string) => writeFileSync(join(root, 'signed-in-' + id), 'fixture')
  const signedIn = (id: string) => existsSync(join(root, 'signed-in-' + id))
  const calls = () =>
    readFileSync(log, 'utf8')
      .trim()
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line) as { dir: string; command: string; pid: number })
  writeFileSync(log, '')
  signIn('default')
  mode('')
  writeFileSync(
    script,
    String.raw`
const fs = require('node:fs')
const {basename, join} = require('node:path')
const dir = process.env.CLAUDE_CONFIG_DIR || ''
const id = dir ? basename(dir) : 'default'
const command = process.argv.at(-1) === '/usage' ? '/usage' : process.argv.slice(2).join(' ')
const {value, target} = JSON.parse(fs.readFileSync(join(__dirname, 'mode'), 'utf8'))
const mode = !target || target === id ? value : ''
const entry = join(__dirname, 'signed-in-' + (mode === 'shared' ? 'default' : id))
fs.appendFileSync(join(__dirname, 'claude-calls'), JSON.stringify({dir, command, pid: process.pid}) + '\n')
if (!dir || !fs.lstatSync(dir).isDirectory() || !process.env.NO_COLOR ||
    !process.env.DISABLE_TELEMETRY || process.env.ANTHROPIC_API_KEY) process.exit(10)
process.stdin.on('data', () => process.exit(11))
process.stdin.on('end', () => {
  if (command === 'auth status --json') {
    if (mode === 'text') return console.log('{"loggedIn":"false"}')
    if (mode === 'bad') return console.log('error: {"loggedIn":false}')
    if (mode === 'unknown') return console.log('{}')
    if (mode === 'mixed') console.error('credential store unavailable')
    const loggedIn = fs.existsSync(entry)
    console.log(JSON.stringify({loggedIn, authMethod:'claude.ai'}))
    process.exitCode = mode === 'error' ? 2 : loggedIn ? 0 : 1
  } else if (command === 'auth logout') {
    if (mode === 'fail') {console.error('private@example.invalid'); process.exit(2)}
    if (mode === 'hang') return setInterval(()=>{}, 1000)
    if (mode === 'wait') return setTimeout(()=>fs.rmSync(entry, {force: true}), 300)
    if (mode !== 'still-in') fs.rmSync(entry, {force:true})
  } else if (command === '/usage') {
    if (mode === 'usage-failed') process.exit(2)
    if (mode === 'checking') return setInterval(()=>{}, 1000)
    const day = new Date(Date.now()+86400000).toLocaleDateString('en-US',{month:'short',day:'numeric',timeZone:'UTC'})
    console.log('Current session: 26% used · resets '+day+', 23:59 (UTC)')
  } else process.exit(12)
})
`,
  )
  const tools = () => [{ file: process.execPath, args: [script] }]
  return { script, tools, mode, calls, signIn, signedIn }
}

test('Claude 新增只探测一次空目录，不接受共享登录或无法确认为未登录的响应', async (t) => {
  const store = setup(t)
  const f = fakeClaude(store.dir)
  for (const mode of ['shared', 'text', 'bad', 'unknown', 'error', 'mixed']) {
    const m = accountManager(store, undefined, undefined, undefined, f.tools)
    f.mode(mode)
    const before = f.calls().length
    assert.deepEqual(await m.add('claude', '工作'), { provider: 'claude', multiAccountSupported: false })
    assert.equal(m.pools().claude?.slots.length, 1)
    assert.equal(m.pools().claude?.multiAccountSupported, false)
    assert.deepEqual(readdirSync(join(store.dir, 'profiles', 'claude')), [])
    assert.equal(existsSync(join(store.dir, 'Quota', basename(f.calls().at(-1)!.dir))), false)
    assert.deepEqual(
      f
        .calls()
        .slice(before)
        .map((c) => c.command),
      ['auth status --json'],
    )
    assert.equal(f.signedIn('default'), true)
  }
})

test('Claude 缺少客户端或版本变化后可再次添加，重启仅检测文件，不执行登录探测', async (t) => {
  const store = setup(t)
  const f = fakeClaude(store.dir)
  let installed = false
  const create = () =>
    accountManager(store, undefined, undefined, undefined, () => (installed ? f.tools() : []))
  const m = create()
  assert.equal((await m.add('claude', '工作')).multiAccountSupported, false)
  assert.equal(await create().retryAfterUpgrade(), false)
  installed = true
  assert.equal(await create().retryAfterUpgrade(), true)
  assert.equal(await create().retryAfterUpgrade(), false)
  assert.equal(m.pools().claude?.multiAccountSupported, true)
  assert.deepEqual(f.calls(), [])
  f.mode('shared')
  assert.equal((await m.add('claude', '工作')).multiAccountSupported, false)
  assert.equal(await create().retryAfterUpgrade(), false)
  assert.equal(f.calls().length, 1)
  assert.equal(f.signedIn('default'), true)
})

test('旧 Claude 账号或客户端改为共用登录时，移除前拒绝退出系统账号', async (t) => {
  const store = setup(t)
  const f = fakeClaude(store.dir)
  const m = accountManager(store, undefined, undefined, undefined, f.tools)
  const id = await add(m, 'claude')
  f.signIn(id)
  const dir = m.home('claude', id)!
  // A previous successful preflight cannot establish isolation at logout.
  f.mode('shared')
  const restarted = accountManager(store, undefined, undefined, undefined, f.tools)
  const result = await Promise.allSettled([restarted.remove('claude', id)])
  assert.ok(f.signedIn('default'), '共用登录的客户端不能退出系统账号')
  assert.equal(f.calls().filter((c) => c.command === 'auth logout').length, 0)
  assert.equal(result[0].status, 'rejected')
  if (result[0].status === 'rejected') assert.equal(result[0].reason.message, '未能退出该账号，请重试')
  assert.equal(restarted.home('claude', id), dir)
  assert.ok(f.signedIn(id))
  assert.deepEqual(readdirSync(join(store.dir, 'profiles', 'claude')), [id])
})

test('旧 Claude 账号重新登录前，检查实际选中的客户端，系统账号不运行探测', async (t) => {
  const store = setup(t)
  const local = fakeClaude(store.dir)
  const other = join(store.dir, 'alternative')
  mkdirSync(other)
  const selected = fakeClaude(other)
  const m = accountManager(store, undefined, undefined, undefined, local.tools)
  const id = await add(m, 'claude')
  const dir = m.home('claude', id)!
  local.signIn(id)
  selected.mode('shared')
  const before = m.pools()
  assert.equal(await m.claudeLoginCheck(id, selected.tools()[0]), false)
  assert.equal(local.calls().length, 1)
  assert.equal(selected.calls().length, 1)
  selected.mode('')
  assert.equal(await m.claudeLoginCheck(id, selected.tools()[0]), true)
  assert.equal(await m.claudeLoginCheck('default'), false)
  assert.equal(local.calls().length, 1)
  assert.ok(
    selected.calls().every((c) => c.command === 'auth status --json' && c.dir !== dir && !existsSync(c.dir)),
  )
  assert.ok(selected.signedIn('default') && local.signedIn('default') && local.signedIn(id))
  assert.deepEqual(m.pools(), before)
  assert.deepEqual(readdirSync(join(store.dir, 'profiles', 'claude')), [id])
})

test('Claude 移除两次只退出指定账号一次，等同目录确认未登录再删，断开系统账号不退出', async (t) => {
  const store = setup(t)
  const f = fakeClaude(store.dir)
  const m = accountManager(
    store,
    async (p, _, { slotId }) => sample(p, slotId),
    undefined,
    undefined,
    f.tools,
  )
  const work = await add(m, 'claude')
  const other = await add(m, 'claude', '备用')
  const dir = m.home('claude', work)!
  f.signIn(work)
  f.signIn(other)
  m.primary('claude', work)
  m.disconnect('claude')
  f.mode('wait')
  const first = m.remove('claude', work)
  assert.ok(existsSync(dir))
  const second = m.remove('claude', work)
  m.rename('claude', other, '团队')
  m.primary('claude', other)
  await Promise.all([first, second])
  assert.equal(existsSync(dir), false)
  assert.equal(f.signedIn(work), false)
  assert.equal(f.signedIn(other), true)
  assert.equal(f.signedIn('default'), true)
  assert.equal(m.pools().claude?.slots[1].label, '团队')
  assert.equal(m.primaryId('claude'), other)
  const calls = f.calls()
  assert.deepEqual(
    calls.map((c) => c.command),
    ['auth status --json', 'auth status --json', 'auth status --json', 'auth logout', 'auth status --json'],
  )
  assert.ok(calls.slice(0, 3).every((c) => c.dir && c.dir !== dir && !existsSync(c.dir)))
  assert.ok(calls.slice(3).every((c) => c.dir === dir))
})

test('Claude 退出失败、超时、仍登录或确认不可靠时，保留目录、账号、默认选择和旧额度', async (t) => {
  const store = setup(t)
  const f = fakeClaude(store.dir)
  const m = accountManager(
    store,
    async (p, _, { slotId }) => sample(p, slotId),
    undefined,
    undefined,
    f.tools,
  )
  const id = await add(m, 'claude')
  const dir = m.home('claude', id)!
  await m.checkSlot('claude', id)
  m.primary('claude', id)
  const before = m.pools()
  for (const mode of ['fail', 'hang', 'still-in', 'unknown', 'text', 'bad', 'error', 'mixed']) {
    // Let the empty-directory probe succeed. Fail only at the target's logout
    // or its follow-up confirmation, and verify that both stages were reached.
    const start = f.calls().length
    f.mode(mode, id)
    f.signIn(id)
    await assert.rejects(async () => m.remove('claude', id), { message: '未能退出该账号，请重试' })
    const [probe, ...commands] = f.calls().slice(start)
    assert.equal(probe.command, 'auth status --json')
    assert.ok(probe.dir && probe.dir !== dir && !existsSync(probe.dir))
    assert.ok(commands.every((call) => call.dir === dir))
    assert.deepEqual(
      commands.map((call) => call.command),
      mode === 'fail' || mode === 'hang' ? ['auth logout'] : ['auth logout', 'auth status --json'],
    )
    assert.equal(existsSync(dir), true)
    assert.equal(f.signedIn('default'), true)
    assert.deepEqual(m.pools(), before)
  }
  f.mode('')
  await m.remove('claude', id)
  assert.equal(existsSync(dir), false)
  assert.equal(f.signedIn('default'), true)
})

test('移除中的 Claude 账号不计入手动、定时或公开重置刷新，失败后恢复原调度', async (t) => {
  const store = setup(t)
  const f = fakeClaude(store.dir)
  const m = accountManager(
    store,
    async (p, _, { slotId }) => sample(p, slotId),
    undefined,
    undefined,
    f.tools,
  )
  const id = await add(m, 'claude')
  f.signIn(id)
  await m.checkSlot('claude', id)
  const original = m.nextAt()
  assert.ok(Number.isFinite(original))
  f.mode('fail')
  const failed = assert.rejects(async () => m.remove('claude', id), /未能退出该账号，请重试/)
  const deadline = m.nextAt()
  const requests = await Promise.all([
    m.refresh(),
    m.refresh(true, () => true),
    m.refreshProvider('claude', false),
  ])
  await failed
  assert.equal(deadline, Infinity)
  assert.deepEqual(requests, [[], [], []])
  assert.equal(m.nextAt(), original)
  assert.equal((await m.refreshProvider('claude', false)).length, 1)
  assert.ok(f.signedIn('default') && f.signedIn(id))
})

test('旧 Claude 账号已有检查时间却丢失登录记录时，缺少客户端不能按空账号删除', async (t) => {
  const store = setup(t)
  const f = fakeClaude(store.dir)
  let online = true
  const m = accountManager(
    store,
    async (p, _, { slotId }) => {
      if (!online) throw Error('offline')
      return sample(p, slotId)
    },
    undefined,
    undefined,
    f.tools,
  )
  const id = await add(m, 'claude')
  f.signIn(id)
  await m.checkSlot('claude', id)
  online = false
  await m.checkSlot('claude', id, true)
  const pools = m.pools()
  const old = pools.claude!.slots[1]
  delete old.everConnected
  assert.ok(
    old.reading.checked > 0 && !old.reading.linked && !old.reading.verified && !old.reading.windows.length,
  )
  store.set('accountProfiles', pools)
  const restarted = accountManager(store, undefined, undefined, undefined, () => [])
  await assert.rejects(async () => restarted.remove('claude', id), {
    message: '请先安装 Claude Code，再移除账号',
  })
  assert.ok(existsSync(restarted.home('claude', id)!))
  assert.ok(f.signedIn(id) && f.signedIn('default'))
})

test('Claude 从未连接的空账号可在客户端缺失时移除，曾连接的重登失败或重启后仍须先安装', async (t) => {
  const store = setup(t)
  const f = fakeClaude(store.dir)
  let online = true
  const m = accountManager(
    store,
    async (p, _, { slotId }) => {
      if (!online) throw Error('offline')
      return sample(p, slotId)
    },
    undefined,
    undefined,
    f.tools,
  )
  const empty = await add(m, 'claude')
  assert.equal(m.pools().claude?.slots[1].everConnected, false)
  const used = await add(m, 'claude', '备用')
  f.signIn(used)
  await m.checkSlot('claude', used)
  online = false
  await m.checkSlot('claude', empty, true)
  assert.equal((await m.checkSlot('claude', used, true)).linked, false)
  const restarted = accountManager(store, undefined, undefined, undefined, () => [])
  await restarted.remove('claude', empty)
  await assert.rejects(async () => restarted.remove('claude', used), {
    message: '请先安装 Claude Code，再移除账号',
  })
  assert.ok(existsSync(restarted.home('claude', used)!))
  assert.ok(f.signedIn(used) && f.signedIn('default'))
  assert.equal(
    f.calls().some((c) => c.command === 'auth logout'),
    false,
  )
})

test('Claude 移除时等查询进程结束，阻止同时重新登录或刷新，不会重新创建账号', async (t) => {
  const store = setup(t)
  const f = fakeClaude(store.dir)
  const m = accountManager(
    store,
    async (_, __, { directory, signal }) => {
      const auth = await checkClaude(store.dir, f.tools(), 4000, directory, signal)
      return readClaude(auth, store.dir, directory, signal)
    },
    undefined,
    undefined,
    f.tools,
  )
  const id = await add(m, 'claude')
  f.signIn(id)
  f.mode('checking')
  const check = m.checkSlot('claude', id)
  for (let i = 0; i < 500 && f.calls().at(-1)?.command !== '/usage'; i++) await wait(20)
  const last = f.calls().at(-1)!
  assert.equal(last.command, '/usage')
  f.mode('wait')
  const removing = m.remove('claude', id)
  assert.equal((await check).verified, false)
  assert.throws(() => process.kill(last.pid, 0), { code: 'ESRCH' })
  assert.throws(() => m.home('claude', id))
  await assert.rejects(m.claudeLoginCheck(id), /移除中/)
  assert.equal((await m.checkSlot('claude', id, true)).verified, false)
  await removing
  assert.equal(m.pools().claude?.slots.length, 1)
  assert.equal(f.signedIn(id), false)
  assert.equal(f.signedIn('default'), true)
  assert.deepEqual(
    f
      .calls()
      .slice(-2)
      .map((c) => c.command),
    ['auth logout', 'auth status --json'],
  )
})

test('Claude 等待队列时目录被换成链接，拒绝启动退出命令', async (t) => {
  const store = setup(t)
  const f = fakeClaude(store.dir)
  let release!: () => void
  const m = accountManager(
    store,
    async () => {
      await new Promise<void>((resolve) => {
        release = resolve
      })
      return []
    },
    undefined,
    undefined,
    f.tools,
  )
  const id = await add(m, 'claude')
  const dir = m.home('claude', id)!
  f.signIn(id)
  const check = m.checkSlot('claude', id)
  for (let i = 0; i < 500 && !release; i++) await wait(20)
  assert.equal(typeof release, 'function')
  const removing = m.remove('claude', id)
  try {
    assert.ok(existsSync(dir))
    renameSync(dir, dir + '-old')
    symlinkSync(store.dir, dir, process.platform === 'win32' ? 'junction' : 'dir')
  } finally {
    release()
  }
  await check
  await assert.rejects(async () => removing, /账号目录不可用/)
  assert.equal(
    f.calls().some((c) => c.command === 'auth logout'),
    false,
  )
  assert.ok(f.signedIn('default') && f.signedIn(id))
})

test('Codex 与 Claude 子进程的变量、查询目录和返回窗口各自独立', async (t) => {
  const store = setup(t)
  const m = accountManager(store, undefined, undefined, undefined, fakeClaude(store.dir).tools)
  const codex = await add(m, 'codex')
  const claude = await add(m, 'claude')
  const cli = join(store.dir, 'fake client.cjs')
  writeFileSync(
    cli,
    [
      "const { join,basename } = require('node:path')",
      "const fs = require('node:fs')",
      'const [home,verb,...args] = process.argv.slice(2)',
      "if(verb==='app-server') {",
      ' if(process.env.CODEX_HOME !== home) process.exit(7)',
      " if(!args.some((a,i)=>a==='-c' && args[i+1]==='cli_auth_credentials_store=\"file\"')) process.exit(6)",
      " require('node:readline').createInterface({input:process.stdin}).on('line',line=>{",
      '  const {id,method} = JSON.parse(line)',
      '  if(id===1) console.log(JSON.stringify({id,result:{}}))',
      "  if(method==='account/rateLimits/read') console.log(JSON.stringify({id,result:{rateLimits:{primary:{usedPercent:73,resetsAt:Date.now()+600000,windowDurationMins:300}}}}))",
      ' })',
      '} else {',
      " if(process.env.CLAUDE_CONFIG_DIR!==home || process.cwd()!==fs.realpathSync(join(__dirname,'Quota',basename(home))))process.exit(8)",
      " if(verb==='auth')console.log(JSON.stringify({loggedIn:true,authMethod:'claude.ai',email:'secret@example.invalid',subscriptionType:'max'}))",
      " else if(args.at(-1)==='/usage'){",
      "  const day=new Date(Date.now()+86400000).toLocaleDateString('en-US',{month:'short',day:'numeric',timeZone:'UTC'})",
      "  console.log('Current session: 26% used · resets '+day+', 23:59 (UTC)')",
      ' } else process.exit(9)',
      '}',
    ].join('\n'),
  )
  const tool = (dir: string) => ({ file: process.execPath, args: [cli, dir] })
  const first = m.home('codex', codex)!
  const second = m.home('claude', claude)!
  const a = await readCodex(tool(first), 4000, first)
  const auth = await checkClaude(store.dir, [tool(second)], 4000, second)
  const b = await readClaude(auth, store.dir, second)
  assert.doesNotMatch(JSON.stringify([auth, a, b]), /secret|example|profiles|CLAUDE_CONFIG_DIR/)
  assert.deepEqual(
    [...a, ...b].map((w) => [w.account, w.percent]),
    [
      [codex, 73],
      [claude, 26],
    ],
  )
  const quota = join(store.dir, 'Quota', claude)
  if (process.platform !== 'win32') {
    assert.equal(lstatSync(quota).mode & 0o777, 0o700)
    chmodSync(quota, 0o755)
    await assert.rejects(readClaude(auth, store.dir, second), /查询目录不可用/)
  }
})

test('Gemini 隔离检查只接受明确未登录，提及登录的钥匙串、网络、版本和含糊错误一律拒绝', async (t) => {
  const store = setup(t)
  const home = profileDirectory(store.dir, 'gemini', 'abcdef123456', true)
  const cli = join(store.dir, 'mock-agy.cjs')
  writeFileSync(
    cli,
    [
      'const [message,extra,code,...args] = process.argv.slice(2)',
      "if (args.join(' ') === '--help') console.error('  usage  Show account quota usage\\n  --no-server')",
      "else if (args.join(' ') === '--no-server usage --json') {",
      '  console.error(message)',
      '  if (extra) console.log(extra)',
      '  process.exitCode = Number(code)',
      '} else process.exit(7)',
    ].join('\n'),
  )
  const check = (message: string, extra = '', code = 1) =>
    canIsolateGemini(
      home,
      { file: process.execPath, args: [cli, message, extra, String(code)] },
      {
        HOME: store.dir,
        SystemRoot: process.env.SystemRoot,
      },
    )
  const hint = "not signed in; run 'agy login' to sign in"
  const answers = [
    'not signed in',
    hint,
    'Error: ' + hint,
    hint.replace('agy', '/usr/local/bin/agy'),
    hint.replace('agy', '/Users/示例/bin/agy'),
    hint.replace('agy', 'C:\\bin\\agy'),
  ]
  assert.deepEqual(
    await Promise.all(answers.map((message) => check(message))),
    answers.map(() => true),
  )
  const accepted: string[] = []
  for (const message of [
    'failed to unlock login keychain',
    'login service unavailable: network connection failed',
    'unknown flag --no-server; please use agy login',
    'please run agy login',
    '401',
    'invalid_grant',
    '401 not signed in',
    'Error: not logged in.',
    'Error: not signed in',
    "not signed in (enterprise); launch 'login' to complete enterprise sign-in, or run agy login",
    'not signed in\n',
    '\nnot signed in',
    hint + '\nnetwork error',
    'keychain: ' + hint,
    hint.replace('agy', 'agy --foo'),
    hint.replace('agy', '--agy'),
    hint.replace('agy', 'https://example.invalid/agy'),
    hint.replace('agy', '/tmp/agy;bad'),
    hint.replace('agy', '/tmp/proxy/agy'),
    hint.replace('agy', '/tmp/credential_store/agy'),
    hint.replace('agy', '/tmp/version/agy'),
    hint.replace('agy', 'other'),
    hint.replace('agy', 'x'.repeat(300) + 'agy'),
    hint.replaceAll("'", '"'),
  ]) {
    if (await check(message)) accepted.push(message)
  }
  assert.deepEqual(accepted, [])
  assert.equal(await check(hint, 'failed to open keychain'), false)
  assert.equal(await check('not signed in', 'credential store'), false)
  assert.equal(await check(hint, '', 0), false)
  assert.equal(await check(hint, '', 2), true)
})

test('Gemini 隐式检查只接受未登录的空 HOME，拒绝共享登录、旧版与超时，登录后只看认证文件元数据', async (t) => {
  const store = setup(t)
  const cli = join(store.dir, 'fake agy.cjs')
  writeFileSync(
    cli,
    [
      "const {join} = require('node:path')",
      'const [home,mode,...args]=process.argv.slice(2)',
      'const e=process.env',
      "if(e.HOME!==home || e.USERPROFILE!==home || e.APPDATA!==join(home,'AppData','Roaming') || e.LOCALAPPDATA!==join(home,'AppData','Local') || e.GEMINI_API_KEY || !e.NO_BROWSER)process.exit(8)",
      "if(args.join(' ')==='--help'){",
      " console.error('  usage   Show account quota usage')",
      " if(mode!=='old')console.error('  --no-server   start isolated')",
      "} else if(args.join(' ')==='--no-server usage --json'){",
      " if(mode==='timeout')setInterval(()=>{},1000)",
      " else if(mode==='empty'){console.error(\"Error: not signed in; run 'agy login' to sign in\");process.exitCode=1}",
      " else console.log(JSON.stringify({command:{data:{groups:[{buckets:[{id:'gemini-5h',remaining_fraction:0.95,reset_time:new Date(Date.now()+600000).toISOString()}]}]}}}))",
      '} else process.exit(7)',
    ].join('\n'),
  )
  const env = { HOME: 'not-the-account', GEMINI_API_KEY: 'secret', SystemRoot: process.env.SystemRoot }
  const tool = (home: string, mode: string) => ({ file: process.execPath, args: [cli, home, mode] })
  let mode = 'shared'
  const m = accountManager(
    store,
    async (_, plan, { directory }) => readGemini(tool(directory!, 'signed-in'), 4000, env, plan, directory),
    undefined,
    (home) => canIsolateGemini(home, tool(home, mode), env, mode === 'timeout' ? 500 : 4000),
  )
  for (mode of ['shared', 'old', 'timeout']) {
    assert.deepEqual(await m.add('gemini', '工作'), { provider: 'gemini', multiAccountSupported: false })
    assert.equal(m.pools().gemini!.multiAccountSupported, false)
    assert.deepEqual(readdirSync(join(store.dir, 'profiles', 'gemini')), [])
  }
  mode = 'empty'
  const id = await add(m, 'gemini')
  const dir = m.home('gemini', id)!
  assert.equal(hasGeminiLogin(dir), false)
  assert.equal((await m.checkSlot('gemini', id, true)).verified, false)
  assert.equal(existsSync(dir), false)
  assert.equal(m.pools().gemini!.multiAccountSupported, false)
  const other = await add(m, 'gemini', '个人')
  const home = m.home('gemini', other)!
  mkdirSync(join(home, '.gemini'))
  writeFileSync(join(home, '.gemini', 'oauth_creds.json'), 'synthetic-private-data', { mode: 0o000 })
  assert.equal(hasGeminiLogin(home), true)
  const fresh = await m.checkSlot('gemini', other, true)
  assert.deepEqual(
    fresh.windows.map((w) => [w.account, w.percent]),
    [[other, 5]],
  )
  assert.doesNotMatch(JSON.stringify(m.pools()), /private-data|profiles|not-the-account/)
})

test('Gemini 取消登录可以重试，手选套餐只影响该账号，主账号登出冲突会移除无效目录', async (t) => {
  const store = setup(t)
  let done = false
  let conflict = false
  const m = accountManager(
    store,
    async (p, _, { slotId }) => {
      if (slotId === 'default' ? conflict : !done) throw Error(geminiErrors.login)
      return sample(p, slotId, slotId === 'default' ? 30 : 51)
    },
    undefined,
    async () => true,
  )
  await m.check('gemini')
  const other = await add(m, 'gemini')
  const dir = m.home('gemini', other)!
  assert.equal((await m.checkSlot('gemini', other, true)).linked, false)
  assert.equal(existsSync(dir), true)
  assert.equal((await m.refresh()).length, 1)
  done = true
  writeFileSync(join(dir, 'auth.json'), 'synthetic')
  await m.checkSlot('gemini', other, true)
  assert.equal(m.setManualPlan('AI Pro', other), true)
  assert.equal(m.setManualPlan('AI Ultra', 'default'), true)
  assert.equal(m.links().gemini?.manualPlan, 'AI Ultra')
  m.primary('gemini', other)
  assert.equal(m.links().gemini?.manualPlan, 'AI Pro')
  const next = await add(m, 'gemini', '备用')
  const path = m.home('gemini', next)!
  writeFileSync(join(path, 'auth.json'), 'synthetic')
  conflict = true
  assert.equal((await m.checkSlot('gemini', next, true)).verified, false)
  assert.equal(m.pools().gemini?.multiAccountSupported, false)
  assert.equal(existsSync(path), false)
  assert.equal(m.pools().gemini?.slots.length, 2)
  assert.equal(existsSync(dir), true)
})

test('三个平台分别限流，重复刷新合并，Claude 前一个结束到下一个开始间隔至少 1.5 秒', async (t) => {
  const store = setup(t)
  const jobs: Promise<unknown>[] = []
  const m = accountManager(
    store,
    async (p, _, { slotId }) => {
      const stats = activity[p]
      stats.began.push(Date.now())
      stats.peak = Math.max(stats.peak, stats.began.length - stats.ended.length)
      await wait(40)
      stats.ended.push(Date.now())
      return sample(p, slotId)
    },
    undefined,
    async () => true,
    fakeClaude(store.dir).tools,
  )
  const entries = () => ({ peak: 0, began: [] as number[], ended: [] as number[] })
  const activity = { codex: entries(), gemini: entries(), claude: entries() }
  for (const p of quotaProviders) {
    await add(m, p)
    await add(m, p, '个人')
  }
  const pools = m.pools()
  for (const p of quotaProviders) {
    for (const slot of pools[p]!.slots) slot.reading.linked = true
  }
  store.set('accountProfiles', pools)
  jobs.push(m.refresh(), m.refresh(true))
  assert.equal(m.busySlots().length, 9)
  for (const p of quotaProviders) assert.equal(m.check(p), m.check(p))
  await Promise.all(jobs)
  assert.equal(m.busySlots().length, 0)
  assert.equal(activity.codex.peak, 2)
  assert.equal(activity.gemini.peak, 2)
  assert.equal(activity.claude.peak, 1)
  for (const p of quotaProviders) assert.equal(activity[p].began.length, 3)
  for (let i = 1; i < 3; i++) assert.ok(activity.claude.began[i] - activity.claude.ended[i - 1] >= 1499)
})

test('后台刷新遵守默认间隔，非默认最短 30 分钟。手动、打开账号页及确认公开重置时可刷新所有已连接账号', async (t) => {
  const store = setup(t)
  const calls: string[] = []
  const m = accountManager(store, async (p, _, { slotId }) => {
    calls.push(slotId)
    return sample(p, slotId)
  })
  await m.check('codex')
  const other = await add(m, 'codex')
  await m.checkSlot('codex', other)
  const now = Date.now()
  const pools = m.pools()
  const [a, b] = pools.codex!.slots
  a.reading.checked = now - 5 * 60000
  b.reading.checked = now - 29 * 60000
  b.reading.windows[0].reset = now - 5000
  store.set('accounts', { codex: a.reading })
  store.set('accountProfiles', pools)
  calls.length = 0
  assert.equal(m.nextAt(now), now)
  await m.refresh(
    true,
    (p, slot) => p === 'codex' && needsResetCheck(slot.reading, undefined, now, slot.primary),
  )
  assert.deepEqual(calls, ['default'])
  assert.equal(m.nextAt(), now + 60000)
  m.primary('codex', other)
  assert.ok(m.nextAt(now) <= now)
  calls.length = 0
  await m.refresh(true)
  assert.deepEqual(calls, [other])
  store.set('quotaMinutes', 0)
  assert.equal(m.nextAt(), Infinity)
  assert.deepEqual(await m.refresh(true), [])
  assert.equal((await m.refreshProvider('codex')).length, 2)
  assert.equal((await m.refreshProvider('codex', false)).length, 2)
})

test('查询期间改名、切换默认、断开重连和移除互不覆盖。迟到的结果不能复活或触发通知', async (t) => {
  const store = setup(t)
  const inbox = resetInbox(store)
  const pending = new Map<string, { resolve: () => void; signal: AbortSignal }>()
  let slow = false
  const m = accountManager(
    store,
    async (p, _, { slotId, signal }) => {
      if (!slow) return sample(p, slotId, 90)
      await new Promise<void>((resolve) => pending.set(slotId, { resolve, signal }))
      return sample(p, slotId, 5)
    },
    inbox.observe,
  )
  await m.check('codex')
  const id = await add(m, 'codex')
  await m.checkSlot('codex', id)
  slow = true
  const old = m.refresh()
  m.rename('codex', id, '团队')
  m.primary('codex', id)
  pending.get('default')!.resolve()
  pending.get(id)!.resolve()
  await old
  assert.equal(m.pools().codex!.slots[1].label, '团队')
  assert.equal(m.links().codex!.windows[0].percent, 5)
  assert.equal(store.rawValue('resetInbox-v1'), undefined)
  const stale = m.refresh()
  m.remove('codex', id)
  m.disconnect('codex')
  assert.equal(m.busySlots().length, 0)
  assert.equal(pending.get('default')!.signal.aborted, true)
  assert.equal(pending.get(id)!.signal.aborted, true)
  slow = false
  const reconnect = m.check('codex')
  for (const item of pending.values()) item.resolve()
  await Promise.all([stale, reconnect])
  assert.equal(m.pools().codex!.slots.length, 1)
  assert.equal(m.links().codex!.windows[0].percent, 90)
  assert.deepEqual(inbox.list(), [])
})

test('默认账号的匿名提醒标识仅用于状态。备份、设备交换、网盘压缩包与模拟 GitHub 只含可导出的账本字段', async (t) => {
  const store = setup(t)
  const m = accountManager(store, async (p, _, { slotId }) => sample(p, slotId))
  const id = await add(m, 'codex', '敏感备注')
  const path = m.home('codex', id)!
  writeFileSync(join(path, 'auth.json'), 'fake@example.invalid')
  await m.checkSlot('codex', id)
  m.primary('codex', id)
  const serialized = JSON.stringify(statusProvider(store)())
  const secrets = /accountProfiles|profiles|@example\.invalid|敏感备注|slotLabel|poolSummaries|accountSlots/
  assert.doesNotMatch(serialized, secrets)
  assert.equal(statusProvider(store)().windows[0].account, id)
  store.set('windows', m.links().codex!.windows)
  const portable = (content: string) => {
    assert.doesNotMatch(content, secrets)
    assert.ok(!content.includes(id))
  }
  portable(JSON.stringify(store.backupData()))
  assert.throws(() => configure(store, { enabled: true, service: 'custom', folder: path }), /单独的同步目录/)
  for (const folder of ['Private Drive', 'OneDrive']) {
    const root = join(store.dir, folder)
    mkdirSync(root)
    configure(store, { enabled: true, service: 'custom', folder: root })
    exchange(store, true)
    const shared = syncState(store).exchangeFolder!
    const [file] = readdirSync(shared)
    assert.ok(file.endsWith(folder === 'OneDrive' ? '.aim2.gz' : '.aim.gz'))
    portable(gunzipSync(readFileSync(join(shared, file))).toString())
  }
  let sent = ''
  const repository = 'sample/private'
  configureGithub(store, { repository, user: 'mock', userId: 1, repoId: 2 })
  await exchangeDesktop(store, true, 'Mac', async (url, put) => {
    if (url === 'user') return { id: 1, login: 'mock' }
    if (url === 'repos/' + repository)
      return {
        id: 2,
        full_name: repository,
        private: true,
        visibility: 'private',
        archived: false,
        permissions: { push: true },
      }
    if (!put) return []
    const bytes = Buffer.from(put.content, 'base64')
    sent = gunzipSync(bytes).toString()
    return {
      content: {
        sha: createHash('sha1')
          .update('blob ' + bytes.length + '\0')
          .update(bytes)
          .digest('hex'),
      },
    }
  })
  assert.equal(syncState(store).error, undefined)
  assert.ok(sent.length > 0)
  portable(sent)
})

// Use a freshly bundled helper and only loopback HTTP. Its fake clients
// live in an empty HOME, with external fetch blocked in both worker threads.
test(
  '隔离服务验证六个 HTTP 接口、认证、默认账号切换、隐藏目录与诊断输出',
  {
    skip: process.platform === 'win32',
    timeout: 30000,
  },
  async (t) => {
    const { build } = await import('esbuild')
    const { spawn } = await import('node:child_process')
    const { once } = await import('node:events')
    const { createInterface } = await import('node:readline')
    const home = mkdtempSync(join(tmpdir(), 'qw isolated '))
    const binary = join(home, 'server.mjs')
    const app = join(home, 'data')
    const bin = join(home, '.local', 'bin')
    mkdirSync(bin, { recursive: true })
    const ledger = openStore(app)
    ledger.set('setup-v1', true)
    ledger.set('quotaMinutes', 0)
    ledger.set('accountSchema', 2)
    ledger.set('claudeAuth', { state: 'signedIn', method: 'claude.ai', plan: 'max', checked: Date.now() })
    ledger.db.close()
    await build({
      entryPoints: ['server/index.ts'],
      bundle: true,
      platform: 'node',
      format: 'esm',
      outfile: binary,
      banner: { js: 'globalThis.fetch = async () => { throw Error("offline fixture") }' },
    })
    writeFileSync(
      join(bin, 'codex'),
      ['#!/bin/sh', 'exec "' + process.execPath + '" "' + join(home, 'cli.cjs') + '" "$@"'].join('\n'),
      { mode: 0o700 },
    )
    writeFileSync(
      join(home, 'cli.cjs'),
      [
        'const home=process.env.CODEX_HOME',
        'if (Boolean(home) !== process.argv.includes(\'cli_auth_credentials_store="file"\')) process.exit(9)',
        "require('node:fs').appendFileSync(__dirname+'/calls', 'quota\\n')",
        "require('node:readline').createInterface({input:process.stdin}).on('line',line=>{",
        ' const {id,method}=JSON.parse(line)',
        ' if(id===1) console.log(JSON.stringify({id,result:{}}))',
        " if(method==='account/rateLimits/read')console.log(JSON.stringify({id,result:{accountId:'private@example.invalid',rateLimits:{primary:{usedPercent:home?6:91,resetsAt:Date.now()+300000,windowDurationMins:300}}}}))",
        '})',
      ].join('\n'),
    )
    writeFileSync(
      join(bin, 'agy'),
      [
        '#!/bin/sh',
        'if [ "$1" = "--help" ]; then echo "  usage  Show account quota usage"; echo "  --no-server"; else echo "not signed in" >&2; exit 1; fi',
      ].join('\n'),
      { mode: 0o700 },
    )
    const fixture = fakeClaude(home)
    writeFileSync(
      join(bin, 'claude'),
      ['#!/bin/sh', 'exec "' + process.execPath + '" "' + fixture.script + '" "$@"'].join('\n'),
      { mode: 0o700 },
    )
    const child = spawn(process.execPath, [binary], {
      cwd: home,
      env: {
        PATH: '/usr/bin:/bin',
        HOME: home,
        AI_METER_HOME: app,
        AIMETER_DESKTOP: '1',
        ARGUS_OFFLINE_PRICES: '1',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    t.after(async () => {
      if (child.exitCode === null && child.signalCode === null) {
        const exit = once(child, 'close')
        child.kill('SIGKILL')
        await exit
      }
      rmSync(home, { force: true, recursive: true })
    })
    const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
    let diagnostics = ''
    child.stderr.on('data', (chunk) => {
      diagnostics += chunk
    })
    const initial = (await lines.next()).value
    assert.ok(initial && /^http:\/\/127\.0\.0\.1:\d+\/#[a-f0-9]+$/.test(initial))
    const address = new URL(initial)
    const post = async (op: string, payload: object, status = 200) => {
      const response = await fetch(address.origin + '/api/' + op, {
        method: 'POST',
        body: JSON.stringify(payload),
        headers: { authorization: status === 403 ? '' : 'Bearer ' + address.hash.slice(1) },
        signal: AbortSignal.timeout(8000),
      })
      assert.equal(response.status, status)
      if (status === 403) return
      return response.json()
    }
    const provider = 'codex'
    const system = { provider, slotId: 'default' }
    await post('account-slot-add', { provider, label: '测试' }, 403)
    await post('account-slot-add', { provider, label: '测试', path: app }, 400)
    await post('account-slot-check', { ...system, afterLogin: 'true' }, 400)
    await post('account-slot-remove', { provider, slotId: '../' }, 400)
    await post('account-slot-add', { provider, label: '   ' }, 400)
    await post('account-slot-add', { provider, label: 'private@example.invalid' }, 400)
    const work = await post('account-slot-add', { provider, label: '私有备注' })
    assert.deepEqual(Object.keys(work).sort(), ['provider', 'slotId'])
    assert.ok(localId.test(work.slotId))
    assert.equal(existsSync(join(home, 'calls')), false)
    await post('account-slot-rename', { ...work, label: '私有改名' })
    await post('account-slot-primary', { ...work, provider: 'claude' }, 400)
    await post('account-slot-check', { ...work, dir: app }, 400)
    await post('account-slot-check', system)
    await post('account-slot-check', { ...work, afterLogin: true })
    await post('account-slot-primary', work)
    const state = await post('state', {})
    assert.equal(state.accountProfiles.codex.slots[1].label, '私有改名')
    assert.equal(state.accounts.codex.windows[0].percent, 6)
    assert.equal(state.oneReset.recoveries?.length ?? 0, 0)
    assert.doesNotMatch(JSON.stringify(state.accountProfiles), /profiles|private@example|\/Users\//)
    assert.equal((await post('account-slot-check', { provider })).updated, 2)
    const status = await post('status', {})
    assert.deepEqual(
      status.windows.map((w: { percent: number }) => w.percent),
      [6],
    )
    const another = await post('account-slot-add', { provider, label: '第三个' })
    const fourth = await post('account-slot-add', { provider, label: '第四个' }, 400)
    assert.equal(fourth.error, '每个平台最多添加 3 个账号')
    const path = join(app, 'profiles', provider, work.slotId)
    await post('source', { key: 'codex', dir: path, enabled: true }, 400)
    await post('device-configure', { service: 'custom', folder: path, enabled: true }, 400)
    const backup = await post('backup', {})
    assert.doesNotMatch(JSON.stringify([status, backup]), /accountProfiles|profiles|私有|private@example/)
    assert.ok(!JSON.stringify(backup).includes(work.slotId))
    await post('account-slot-remove', work)
    assert.equal(existsSync(path), false)
    assert.equal((await post('state', {})).accounts.codex.windows[0].percent, 91)
    await post('account-slot-remove', another)
    const gemini = await post('account-slot-add', { provider: 'gemini', label: '家庭' })
    assert.ok(localId.test(gemini.slotId))
    await post('account-slot-plan', { ...gemini, plan: 'unknown' }, 400)
    await post('account-slot-plan', { ...gemini, plan: 'Free' }, 400)
    await post('account-slot-check', { provider: 'gemini', slotId: 'default' })
    await post('account-slot-plan', { provider: 'gemini', slotId: 'default', plan: 'AI Plus' })
    assert.equal((await post('state', {})).accounts.gemini.manualPlan, 'AI Plus')
    await post('account-slot-remove', gemini)
    const team = await post('account-slot-add', { provider: 'claude', label: '团队' })
    await post('account-slot-login-check', { ...team, path: app }, 400)
    await post('account-slot-login-check', { ...team, provider: 'codex' }, 400)
    await post('account-slot-login-check', { ...team, slotId: 'default' }, 400)
    assert.equal(fixture.calls().length, 1)
    fixture.mode('shared')
    assert.deepEqual(await post('account-slot-login-check', team), { multiAccountSupported: false })
    fixture.mode('')
    assert.deepEqual(await post('account-slot-login-check', team), { multiAccountSupported: true })
    assert.equal(fixture.calls().length, 3)
    assert.ok(fixture.calls().every((c) => c.command === 'auth status --json' && !existsSync(c.dir)))
    assert.ok(fixture.signedIn('default'))
    await post('account-slot-primary', team)
    const selected = await post('state', {})
    assert.equal(selected.claudeAuth, undefined)
    assert.equal(selected.claudeLocalAuth.state, 'signedIn')
    assert.equal(selected.claudeLocalAuth.plan, undefined)
    fixture.signIn(team.slotId)
    fixture.mode('usage-failed')
    await post('account-slot-check', { ...team, afterLogin: true })
    const failedUsage = (await post('state', {})).accountProfiles.claude.slots[1]
    assert.equal(failedUsage.reading.verified, false)
    assert.equal(failedUsage.everConnected, true)
    fixture.mode('fail')
    assert.deepEqual(await post('account-slot-remove', team, 400), { error: '未能退出该账号，请重试' })
    assert.equal((await post('state', {})).accountProfiles.claude.primaryId, team.slotId)
    fixture.mode('')
    await post('account-slot-remove', team)
    assert.equal(fixture.signedIn(team.slotId), false)
    assert.equal(fixture.signedIn('default'), true)
    assert.equal((await post('state', {})).claudeAuth.plan, 'max')
    assert.doesNotMatch(diagnostics, /profiles|私有|private@example/)
  },
)

test('旧版提示只在状态和账号页改用新说法，迁移、展示和改备注均不改写保存的原值', (t) => {
  const store = setup(t)
  const old = { ...read(17), verified: false, message: '无法核实账号额度，请检查登录及网络' }
  store.set('accountSchema', 2)
  store.set('accounts', { codex: old })
  migrateAccounts(store)
  const m = accountManager(store)
  const expected = '无法刷新账号额度，请检查登录及网络'
  assert.equal(m.pools().codex?.slots[0].reading.message, expected)
  assert.equal(m.links().codex?.message, expected)
  const status = statusProvider(store)()
  assert.equal(status.accounts.find((a) => a.platform === 'Codex')?.message, expected)
  assert.doesNotMatch(JSON.stringify(status), /核实/)
  m.rename('codex', 'default', '家用')
  assert.match(store.rawValue('accounts')!, /无法核实账号额度/)
  assert.match(store.rawValue('accountProfiles')!, /无法核实账号额度/)
})

test('账本与日志共用目录时，扫描和监听只排除本应用的账号子树，手选别名也进不去', async (t) => {
  const { scanAll } = await import('../server/scan')
  const { logStamp } = await import('../server/watch')
  const store = setup(t)
  const m = accountManager(store, undefined, undefined, undefined, fakeClaude(store.dir).tools)
  const id = await add(m, 'claude')
  const home = m.home('claude', id)!
  const synthetic = (id: string) =>
    JSON.stringify({
      type: 'assistant',
      timestamp: '2026-12-23T00:00:00Z',
      requestId: id,
      sessionId: 'sample',
      message: { id: 'msg-' + id, model: 'claude-opus-5-6', usage: { input_tokens: 4, output_tokens: 10 } },
    })
  store.set('src:claude', { dir: store.dir, enabled: true })
  const source = () => store.sources().find((s) => s.key === 'claude')!
  const before = logStamp(source())
  writeFileSync(join(home, 'skip.jsonl'), synthetic('skip'))
  assert.equal(logStamp(source()), before)
  assert.equal(scanAll(store)[0].added, 0)
  const unrelated = join(store.dir, 'sample', 'profiles')
  mkdirSync(unrelated, { recursive: true })
  writeFileSync(join(unrelated, 'public.jsonl'), synthetic('keep'))
  assert.notEqual(logStamp(source()), before)
  assert.equal(scanAll(store)[0].added, 1)
  const alias = join(store.dir, 'alias')
  symlinkSync(home, alias, process.platform === 'win32' ? 'junction' : 'dir')
  store.set('src:claude', { dir: alias, enabled: true })
  assert.equal(source().enabled, false)
  assert.throws(() => configure(store, { enabled: true, service: 'custom', folder: alias }), /单独的同步目录/)
  assert.equal(store.all().length, 1)
})

test('Gemini 首次登录后再次验证空 HOME，发现共用登录时拒绝并清理账号，升级后允许重新探测', async (t) => {
  const store = setup(t)
  let attempts = 0
  const m = accountManager(
    store,
    async (p, _, { slotId }) => sample(p, slotId),
    undefined,
    async () => ++attempts === 1,
  )
  const id = await add(m, 'gemini')
  const directory = m.home('gemini', id)!
  writeFileSync(join(directory, 'auth.json'), 'demo')
  await m.checkSlot('gemini', id, true)
  assert.equal(attempts, 2)
  assert.equal(m.pools().gemini?.multiAccountSupported, false)
  assert.deepEqual(readdirSync(join(store.dir, 'profiles', 'gemini')), [])
  const bin = join(store.dir, 'bin')
  const tool = join(bin, process.platform === 'win32' ? 'agy.exe' : 'agy')
  mkdirSync(bin)
  writeFileSync(tool, 'first synthetic version', { mode: 0o700 })
  const env = { HOME: store.dir, PATH: bin }
  const { geminiVersion } = await import('../server/gemini')
  // The previous release disabled this very executable upon seeing the real
  // signed-out message. A new recognition rule must reopen the probe once.
  const s = lstatSync(tool)
  store.set(
    'geminiIsolationClient',
    hash(JSON.stringify([tool, undefined, s.dev, s.ino, s.size, s.mtimeMs, s.ctimeMs])),
  )
  assert.equal(await m.retryAfterUpgrade(env), true)
  assert.equal(await m.retryAfterUpgrade(env), false)
  assert.equal(m.pools().gemini?.multiAccountSupported, true)
  assert.equal(attempts, 2)
  const blocked = m.pools()
  blocked.gemini!.multiAccountSupported = false
  store.set('accountProfiles', blocked)
  store.set('geminiIsolationClient', await geminiVersion(env))
  assert.equal(await m.retryAfterUpgrade(env), false)
  writeFileSync(tool, 'replacement synthetic version')
  assert.equal(await m.retryAfterUpgrade(env), true)
  assert.equal(m.pools().gemini?.multiAccountSupported, true)
  assert.equal(attempts, 2)
})

test('移除排队中的账号立即结束等待，前两个账号仍能完成', async (t) => {
  const store = setup(t)
  const release: (() => void)[] = []
  const m = accountManager(store, async (p, _, { slotId }) => {
    await new Promise<void>((resolve) => release.push(resolve))
    return sample(p, slotId)
  })
  const first = await add(m, 'codex')
  const second = await add(m, 'codex', '个人')
  const running = [m.check('codex'), m.checkSlot('codex', first)]
  const queued = m.checkSlot('codex', second)
  assert.equal(release.length, 2)
  m.remove('codex', second)
  assert.equal((await queued).linked, false)
  for (const resolve of release) resolve()
  assert.ok((await Promise.all(running)).every((w) => w.verified))
  assert.equal(release.length, 2)
})
