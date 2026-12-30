import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { openStore, defaults } from '../server/store'
import { statusProvider } from '../server/status'
import { type Expense, type Usage, type WindowInfo, quotaPlatforms, quotaView } from '../shared/types'
import { LocalActivity } from '../server/activity'
import { mergeBackup } from '../server/import'
test('菜单栏无需 Web 页面，按时区和周一边界增量更新，跨月清零并重算价格', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'meter-status-')),
    s = openStore(dir)
  t.after(() => {
    s.db.close()
    rmSync(dir, { recursive: true, force: true })
  })
  s.set('prefs', { ...defaults, zone: 'Asia/Kuala_Lumpur' })
  const status = statusProvider(s)
  const now = Date.parse('2026-12-24T17:00:00Z')
  const row: Usage = {
    id: 'a',
    timestamp: now,
    client: 'Claude Code',
    platform: 'Claude Code',
    model: 'claude-opus-5-5',
    input: 1000000,
    output: 0,
    total: 1000000,
    read: 0,
    confidence: '记录',
    source: 'claude',
    device: 'test',
  }
  assert.equal(status(now).periods[0].amount, undefined)
  s.write(row)
  s.write(row)
  s.write({ ...row, id: 'b', timestamp: now - 3600000 * 2 })
  s.write({ ...row, id: 'c', timestamp: now - 3600000 * 24 * 10 })
  assert.deepEqual(
    status(now).periods.map((x) => x.amount),
    [4, 8, 12],
  )
  s.write({ ...row, id: 'd', platform: 'new', model: 'unknown' })
  const after = status(now)
  assert.equal(after.periods[0].amount, 4)
  assert.equal(after.periods[0].tokens, 2000000)
  assert.equal(after.periods[0].groups.length, 2)
  s.set('prefs', { ...defaults, zone: 'UTC' })
  assert.equal(status(now).periods[0].amount, 8)
  s.set('prices', [
    {
      id: 'manual',
      model: row.model,
      from: '2026-12-01',
      input: 4.5,
      output: 20,
      read: 0.2,
      currency: 'USD',
      source: 'test',
    },
  ])
  assert.equal(status(now).periods[0].amount, 9)
  // A second connection can change rates while an idle menu stays open.
  const settings = openStore(dir)
  try {
    settings.set('prefs', { ...defaults, zone: 'UTC', currency: 'CNY' })
    for (const CNY of [7, 7.5, 7]) {
      settings.set('fx', [{ id: 'fx', day: '2026-12-24', MYR: 4, CNY, source: 'test' }])
      assert.equal(status(now).periods[0].amount, 9 * CNY)
      assert.equal(status(now).periods[0].tokens, 3000000)
    }
  } finally {
    settings.db.close()
  }
  assert.equal(status(Date.parse('2027-01-02T02:00:00Z')).periods[2].rows, 0)
})
test('已用与剩余互补，保留零、百分百及小数值', () => {
  for (const value of [0, 1, 29, 33.3, 87.25, 100]) {
    assert.equal(quotaView(value).value, value)
    assert.equal(quotaView(value, 'remaining').value, Number((100 - value).toFixed(2)))
    assert.equal(quotaView(value, 'remaining').alternate, quotaView(value, 'used').text)
  }
})
test('额度显示方式在重启后与菜单栏共享，原始快照保持不变', () => {
  const dir = mkdtempSync(join(tmpdir(), 'meter-display-'))
  let s = openStore(dir)
  try {
    const status = statusProvider(s)
    assert.equal(status().quotaDisplay, 'used')
    s.saveWindow({
      id: 'test',
      platform: 'Codex',
      percent: 74,
      minutes: 300,
      reset: Date.now() + 1111111,
      at: Date.now(),
      name: 'Codex',
      origin: '手动',
    })
    const windows = status().windows
    s.set('quotaDisplay', 'remaining')
    assert.equal(status().quotaDisplay, 'remaining')
    assert.deepEqual(status().windows, windows)
    s.db.close()
    s = openStore(dir)
    assert.equal(statusProvider(s)().quotaDisplay, 'remaining')
    assert.deepEqual(statusProvider(s)().windows, windows)
  } finally {
    s.db.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
test('菜单栏分平台模型明细与日周月汇总一致，保留同名跨平台、缺价和未知模型', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'meter-models-')),
    s = openStore(dir)
  t.after(() => {
    s.db.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const now = Date.parse('2026-12-25T04:30:00Z')
  s.set('prefs', { ...defaults, zone: 'UTC' })
  const status = statusProvider(s)
  const c: Usage = {
    id: 'unique',
    timestamp: now,
    platform: 'Claude Code',
    client: 'Claude Code',
    model: 'claude-opus-5-5',
    input: 1000000,
    output: 0,
    total: 1000000,
    confidence: '记录',
    source: 'claude',
    device: 'local',
  }
  s.write(c)
  s.write(c)
  assert.equal(status(now).periods[0].models.length, 1)
  s.write({ ...c, id: 'copy', platform: 'Codex' })
  s.write({ ...c, id: 'unknown', model: undefined })
  s.write({ ...c, id: 'yesterday', timestamp: now - 86400000 })
  s.write({ ...c, id: 'earlier', timestamp: now - 864000000 })
  const p = status(now).periods
  assert.deepEqual(
    p.map((x) => x.models.length),
    [3, 3, 3],
  )
  assert.deepEqual(
    p.map((x) => x.models.find((y) => y.platform === 'Claude Code' && y.model === c.model)?.rows),
    [1, 2, 3],
  )
  for (const x of p) {
    assert.equal(x.models.find((m) => !m.model)?.amount, undefined)
    assert.equal(
      x.models.reduce((n, m) => n + m.tokens, 0),
      x.tokens,
    )
    assert.equal(
      x.models.reduce((n, m) => n + m.rows, 0),
      x.rows,
    )
    assert.equal(
      x.models.reduce((n, m) => n + (m.amount ?? 0), 0),
      x.amount,
    )
    for (const g of x.groups)
      assert.equal(
        x.models.filter((m) => m.platform === g.platform).reduce((n, m) => n + m.rows, 0),
        g.rows,
      )
  }
  assert.deepEqual(status(now).periods, p)
})

const liveAt = Date.parse('2027-02-01T00:10:00+08:00')
const active = (platform: string, until = liveAt + 60000) => ({ platform, until })

function liveStore(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'argus-live-status-'))
  const store = openStore(dir)
  t.after(() => {
    store.db.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const prefs = { ...defaults, zone: 'Asia/Shanghai' }
  store.set('prefs', prefs)
  function add(id: string, platform: string, total: number, timestamp = liveAt, extra: Partial<Usage> = {}) {
    store.write({
      id,
      platform,
      client: platform,
      device: 'private-device',
      timestamp,
      total,
      source: platform === 'Codex' ? 'codex' : 'claude',
      confidence: '记录',
      session: 'private-session-' + id,
      model: 'private-model',
      account: 'private-account',
      project: 'private-project',
      ...extra,
    })
  }
  return { store, prefs, add, status: statusProvider(store, true) }
}

test('灵动岛榜单按统计时区在月初换月，不泄漏模型和账号', (t) => {
  const { store, add, status } = liveStore(t)
  add('previous', 'Qwen Code', 20, liveAt - 86400000, { model: 'deepseek-v4-flash' })
  add('unknown', 'private-alias', 300)
  add('zero', 'Kimi Code', 0)
  add('future', 'Gemini CLI', 100, liveAt + 86400000)
  assert.deepEqual(status(liveAt).usageActivity?.tools, [])
  add('today', 'Qwen Code', 3, liveAt, { model: 'qwen3.7-plus' })
  add('late', 'Qwen Code', 80, liveAt - 86400000, { model: 'deepseek-v4-flash' })
  assert.deepEqual(status(liveAt).usageActivity?.tools, [{ platform: 'Qwen Code', primaryModel: undefined }])
  assert.equal(status(liveAt, []).usageActivity, undefined)
  assert.equal(statusProvider(store, false)(liveAt).usageActivity, undefined)
  store.set('prefs', { ...defaults, zone: 'UTC' })
  const utc = status(liveAt).usageActivity!
  assert.equal(utc.tools.find((x) => x.platform === 'Qwen Code')?.primaryModel, 'DeepSeek')
  assert.doesNotMatch(JSON.stringify(utc), /private-|deepseek-v4/)
})

test('本月各工具全部列出，Gemini 双来源合计一次，三期汇总和原账本相符', (t) => {
  const { store, add, status } = liveStore(t)
  const now = Date.parse('2026-12-29T05:00Z')
  const amounts = [4022000000, 2112000000, 140000000, 60000000, 124000000]
  ;['Codex', 'Claude Code', 'Gemini CLI', 'Gemini · Antigravity', 'OpenCode'].forEach((name, i) =>
    add('t' + i, name, amounts[i], i === 4 ? now - 18 * 86400000 : now, {
      model: 'gemini-3.8-flash',
      input: amounts[i],
      read: 0,
      output: 0,
    }),
  )
  const { periods } = status(now)
  assert.equal(store.all().length, 5)
  assert.equal(periods[2].groups.length, 4)
  for (const [i, p] of periods.entries()) {
    assert.equal(p.tokens, i === 2 ? 6458000000 : 6334000000)
    assert.equal(
      p.groups.reduce((n, x) => n + x.tokens, 0),
      p.tokens,
    )
    assert.equal(
      p.groups.reduce((n, x) => n + x.rows, 0),
      p.rows,
    )
    assert.equal(
      p.groups.reduce((n, x) => n + x.priced, 0),
      p.priced,
    )
    assert.equal(p.groups.reduce((n, x) => n + (x.amount ?? 0), 0).toFixed(2), p.amount?.toFixed(2))
    assert.equal(p.groups.find((x) => x.platform === 'Gemini CLI')?.tokens, 200000000)
  }
  assert.equal(statusProvider(store, false)(now).periods[2].groups.length, 5)
})

test('灵动岛只标注本月占比严格过半的外部模型品牌，合并同厂型号并计入未知模型', (t) => {
  const { add, status } = liveStore(t)
  const now = liveAt + 15 * 86400000
  const read = () => status(now).usageActivity!.tools
  add('flash', 'Qwen Code', 32, liveAt, { model: 'test/deepseek-v4.1-flash' })
  add('pro', 'Qwen Code', 18, liveAt, { model: 'deepseek-v4.1-pro' })
  add('own', 'Qwen Code', 30, liveAt, { model: 'qwen3.7-plus' })
  add('unknown', 'Qwen Code', 20, liveAt, { vendor: 'private-alias' })
  assert.equal(read()[0].primaryModel, undefined)
  add('extra', 'Qwen Code', 1, liveAt, { model: 'deepseek-v4-flash' })
  add('open', 'OpenCode', 20, now, { model: 'anthropic/claude-sonnet-5-6' })
  add('z', 'ZCode', 10, now, { model: 'glm-5.3-flashx' })
  add('claude', 'Claude Code', 50, now, { model: 'claude-opus-5-5' })
  add('gemini', 'Gemini CLI', 20, now, { model: 'gemini-3-pro' })
  add('codex', 'Codex', 25, now, { model: 'gpt-5.4' })
  add('kimi', 'Kimi Code', 10, now, { model: 'kimi-k2' })
  const tools = read()
  assert.deepEqual(Object.fromEntries(tools.map((x) => [x.platform, x.primaryModel])), {
    'Qwen Code': 'DeepSeek',
    OpenCode: 'Claude',
    ZCode: 'GLM',
    'Claude Code': undefined,
    'Gemini CLI': undefined,
    Codex: undefined,
    'Kimi Code': undefined,
  })
  assert.doesNotMatch(JSON.stringify(tools), /private-|anthropic\/|glm-|deepseek-/)
  assert.deepEqual(read(), tools)
})

test('桌面实时栏只按今日 Token 选活跃工具前二，合并多个会话并忽略结束及超时工具', (t) => {
  const { add, status } = liveStore(t)
  const activity = new LocalActivity(liveAt - 60000)
  for (const key of ['codex', 'claude', 'gemini', 'kimi', 'qwen'] as const) {
    activity.record(
      { key, session: 'private-session-' + key, at: liveAt - 2000, ended: key === 'qwen' },
      liveAt,
    )
  }
  activity.record({ key: 'codex', session: 'private-session-other', at: liveAt - 1000, ended: false }, liveAt)
  const snapshot = activity.snapshot(() => true, liveAt)
  assert.equal(snapshot.length, 4)
  add('a', 'Claude Code', 60)
  add('b', 'Codex', 35)
  add('c', 'Codex', 40)
  add('d', 'Kimi Code', 41)
  add('e', 'Gemini CLI', 4)
  add('f', 'Qwen Code', 100000)
  add('g', 'ZCode', 200000)
  add('h', 'Gemini CLI', 300000, liveAt - 86400000)
  assert.equal(status(liveAt).live, undefined)
  assert.equal(status(liveAt, []).live, undefined)
  const live = status(liveAt, [...snapshot, active('ZCode', liveAt)]).live
  assert.ok(live)
  assert.deepEqual(
    live.tools.map(({ platform, tokens, rows, until }) => [platform, tokens, rows, until]),
    [
      ['Codex', 75, 2, liveAt + 59000],
      ['Claude Code', 60, 1, liveAt + 58000],
    ],
  )
  assert.deepEqual(
    status(liveAt + 58000, snapshot).live?.tools.map((x) => x.platform),
    ['Codex'],
  )
  assert.equal(status(liveAt + 59000, snapshot).live, undefined)
  assert.doesNotMatch(JSON.stringify(live), /private-|model|session|account|device|project/)
})

test('桌面实时栏七日按统计时区跨周跨月，空闲、追加、修订和切换时区均刷新且不重复', (t) => {
  const { store, add, status } = liveStore(t)
  const tools = [active('Claude Code')]
  const day = 86400000
  const midnight = liveAt - 10 * 60000
  add('before', 'Claude Code', 500, midnight - 6 * day - 1)
  add('start', 'Claude Code', 3, midnight - 6 * day)
  add('past', 'Claude Code', 4, midnight - day - 3600000, { source: 'orcaClaude', recordedDay: '2027-01-31' })
  add('today', 'Claude Code', 8, midnight)
  const menu = status(liveAt)
  assert.equal(menu.periods[0].tokens, 8)
  assert.equal(status(liveAt, []).live, undefined)
  const read = () => status(liveAt, tools).live!.tools[0]
  const first = read()
  assert.deepEqual(first.series, { tokens: [3, 0, 0, 0, 0, 4, 8], rows: [1, 0, 0, 0, 0, 1, 1] })
  add('today-2', 'Claude Code', 7)
  add('today-2', 'Claude Code', 7)
  assert.deepEqual(read().series, { tokens: [3, 0, 0, 0, 0, 4, 15], rows: [1, 0, 0, 0, 0, 1, 2] })
  assert.equal(first.series.tokens[6], 8)
  const rev = store.version()
  add('past', 'Claude Code', 9, midnight)
  assert.equal(store.version(), rev)
  assert.deepEqual(read().series, { tokens: [3, 0, 0, 0, 0, 0, 24], rows: [1, 0, 0, 0, 0, 0, 3] })
  assert.equal(status(liveAt).live, undefined)
  assert.equal(read().tokens, 24)
  store.set('prefs', { ...defaults, zone: 'UTC' })
  const utc = status(liveAt, tools).live!
  assert.equal(utc.today, '2027-01-31')
  assert.equal(utc.zone, 'UTC')
  assert.deepEqual(utc.tools[0].series.tokens, [503, 0, 0, 0, 0, 0, 24])
  assert.equal(status(liveAt + day, [active('Claude Code', liveAt + day + 1)]).live!.tools[0].tokens, 0)
})

test('桌面实时栏仅使用当前已核实账号的未过期额度，备份、手动窗口、模型和账号字段不透传', (t) => {
  const { store, prefs, status } = liveStore(t)
  const tools = [active('Codex')]
  const window: WindowInfo = {
    id: 'private-limit',
    platform: 'Codex',
    name: 'Codex',
    minutes: 300,
    percent: 37,
    reset: liveAt + 15000,
    origin: '账号',
    at: liveAt - 1000,
    plan: 'private-plan',
    account: 'private-account',
  }
  mergeBackup(store, {
    format: 'argus-ai-usage-v1',
    prefs,
    windows: [window],
    events: [],
    expenses: [],
    prices: [],
    fx: [],
    cloud: [],
    names: {},
  })
  store.saveWindow({ ...window, id: 'manual', origin: '手动' })
  store.saveWindow({ ...window, id: 'log', origin: '日志' })
  store.set('quotaDisplay', 'remaining')
  const read = (now = liveAt) => status(now, tools).live!
  assert.deepEqual(read().tools[0].limits, [])
  const weekly = { ...window, id: 'weekly', minutes: 10080, percent: 51, reset: liveAt + 20000 }
  const bucket = { ...window, id: 'bucket', name: 'private-model', percent: 91 }
  const codex = {
    linked: true,
    verified: true,
    checked: liveAt,
    message: 'private-message',
    windows: [bucket, weekly, window],
  }
  store.set('accounts', { codex: { ...codex, verified: false } })
  assert.deepEqual(read().tools[0].limits, [])
  store.set('accounts', { codex: { ...codex, linked: false } })
  assert.deepEqual(read().tools[0].limits, [])
  store.set('accounts', { codex })
  const data = read()
  assert.equal(data.display, 'remaining')
  assert.deepEqual(data.tools[0].limits, [
    { minutes: 300, percent: 37, reset: window.reset },
    { minutes: 10080, percent: 51, reset: weekly.reset },
  ])
  assert.deepEqual(read(window.reset).tools[0].limits, [{ minutes: 10080, percent: 51, reset: weekly.reset }])
  assert.deepEqual(read(weekly.reset).tools[0].limits, [])
  assert.doesNotMatch(JSON.stringify(data), /private-|model|session|account|plan/)
  // The main menu still receives all verified windows including named buckets.
  assert.equal(status(liveAt).windows.filter((w) => w.origin === '账号').length, 3)
})

test('Gemini on Mac requires a detected plan, Windows retains its recorded subscription', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'argus-plan-'))
  const store = openStore(join(dir, 'db'))
  t.after(() => {
    store.db.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const bill = (id: string, platform: string, day: string, plan?: string, end?: string): Expense => ({
    id,
    kind: '订阅',
    platform,
    plan,
    day,
    end,
    amount: 20,
    currency: 'USD',
  })
  const day = (offset: number) => new Date(Date.now() + offset * 864e5).toISOString().slice(0, 10)
  const window: WindowInfo = {
    id: 'w',
    name: 'Codex',
    platform: 'Codex',
    minutes: 300,
    percent: 20,
    reset: Date.now() + 3600000,
    at: Date.now(),
    origin: '账号',
    plan: 'plus',
  }
  const account = (windows: WindowInfo[], linked = true) => ({
    linked,
    verified: true,
    checked: Date.now(),
    message: '',
    windows,
  })
  const gemini = quotaPlatforms.gemini
  store.set('accounts', {
    codex: account([window]),
    gemini: account([{ ...window, id: 'g', name: gemini, platform: gemini, plan: undefined }]),
  })
  const plans = (mac = true) =>
    Object.fromEntries(statusProvider(store, mac)().accounts.map((a) => [a.platform, a.plan]))
  // Nothing recorded, nothing shown. An official plan needs no second source.
  assert.deepEqual(plans(), { 'Claude Code': undefined, Codex: undefined, [gemini]: undefined })
  store.set('expenses', [
    bill('old', 'Gemini', day(-80), 'AI Plus'),
    { ...bill('new', 'Gemini', day(-20), 'AI Pro'), renew: day(10) },
    bill('ended', 'Gemini', day(-5), 'AI Ultra', day(-1)),
    bill('blank', 'Gemini', day(-2)),
    bill('other', 'Cursor', day(-1), 'Business'),
    { ...bill('usage', 'Gemini', day(-1), 'Metered'), kind: '额度购买' },
    bill('codex', 'ChatGPT', day(-3), 'Private note'),
    bill('claude', 'Claude', day(-3), 'Max'),
  ])
  assert.deepEqual(plans(false), { 'Claude Code': undefined, Codex: undefined, [gemini]: 'AI Pro' })
  assert.equal(plans()[gemini], undefined)
  store.set('accounts', {
    gemini: {
      ...account([{ ...window, name: gemini, platform: gemini, plan: undefined }]),
      manualPlan: 'AI Ultra',
    },
  })
  assert.equal(plans()[gemini], undefined)
  store.set('accounts', { gemini: account([{ ...window, name: gemini, platform: gemini, plan: 'AI Plus' }]) })
  assert.equal(statusProvider(store, true)().windows.find((w) => w.platform === gemini)?.plan, 'AI Plus')
  store.set('accounts', { gemini: account([], false) })
  assert.equal(plans()[gemini], undefined)
})

test('Windows 任务栏按工具合并同轮状态，先显示待确认，腾出空位后再补位，绝不带出身份字段', (t) => {
  const { store, status, add, prefs } = liveStore(t)
  store.set('prefs', { ...prefs, accentColor: 'iris' })
  add('codex', 'Codex', 800)
  add('gemini', 'Gemini CLI', 200)
  add('agy', 'Gemini · Antigravity', 100)
  const window: WindowInfo = {
    id: 'private-key',
    platform: 'Gemini · Antigravity',
    name: 'Gemini · Antigravity',
    minutes: 300,
    percent: 55,
    reset: liveAt + 20000,
    origin: '账号',
    at: liveAt,
  }
  store.set('accounts', {
    gemini: {
      linked: true,
      verified: true,
      checked: liveAt,
      windows: [{ ...window, name: 'private-model', percent: 90 }, window, { ...window, minutes: 120 }],
    },
  })
  const task = (provider: string, state: import('../shared/types').SessionState, at = liveAt) => ({
    provider,
    state,
    model: 'private-model',
    sessionKey: 'private-key',
    project: 'private-path',
    tokensPerSecond: 48.25,
    sessionTokens: 750,
    elapsedSeconds: 2,
    updatedAt: at,
    activeUntil: at + 25000,
    leaseUntil: at + 360000,
    until: at + 25000,
  })
  const g = task('Gemini CLI', 'thinking')
  const c = task('Codex', 'executing')
  const waiting = task('Codex', 'awaiting', liveAt - 60001)
  const read = (sessions: (typeof c)[], now = liveAt) => status(now, [], sessions).live
  assert.equal(read([task('unknown', 'thinking'), task('Claude Code', 'waiting')]), undefined)
  const first = read([g, c, waiting])!
  assert.deepEqual(
    first?.tools.map((t) => [t.platform, t.state, t.rate, t.tokens]),
    [
      ['Codex', 'awaiting', undefined, 800],
      ['Gemini CLI', 'thinking', 48.25, 300],
    ],
  )
  assert.equal(first.accent.primary, '#8B6EFF')
  assert.equal(first.tools[0].until, waiting.leaseUntil)
  assert.deepEqual(first.tools[1].limits, [{ minutes: 300, percent: 55, reset: liveAt + 20000 }])
  assert.equal(first.tools[1].series.tokens[6], 300)
  assert.equal(first.tools[1].rows, 2)
  assert.doesNotMatch(JSON.stringify(first), /private-|sessionKey|model|project|account|device|plan/)
  add('a', 'Claude Code', 2000)
  add('g2', 'Gemini CLI', 4000)
  const a = task('Claude Code', 'planning')
  assert.deepEqual(
    read([g, c, a])?.tools.map((t) => t.platform),
    ['Codex', 'Gemini CLI'],
  )
  assert.deepEqual(
    read([g, a])?.tools.map((t) => t.platform),
    ['Gemini CLI', 'Claude Code'],
  )
  // A newly blocked task must be discoverable even when both slots were occupied.
  assert.deepEqual(
    read([g, a, waiting])?.tools.map((t) => t.platform),
    ['Gemini CLI', 'Codex'],
  )
  // A completion notice must not displace a live task.
  assert.deepEqual(
    read([g, a, task('Codex', 'completed')])?.tools.map((t) => t.platform),
    ['Gemini CLI', 'Claude Code'],
  )
  assert.equal(read([]), undefined)
  assert.equal(read([g])?.tools[0].rate, 48.25)
  assert.equal(read([g], liveAt + 25000), undefined)
})

test('Windows 任务栏只短暂保留刚才在工作的完成项，按真实时间结束，不靠读取续期', (t) => {
  const { status } = liveStore(t)
  const task = {
    provider: 'Codex',
    state: 'executing' as const,
    model: '',
    sessionKey: 'private',
    tokensPerSecond: 15,
    sessionTokens: 150,
    elapsedSeconds: 10,
    updatedAt: liveAt,
    activeUntil: liveAt + 30000,
    leaseUntil: liveAt + 360000,
    until: liveAt + 30000,
  }
  const finished = { ...task, state: 'completed' as const, activeUntil: liveAt }
  assert.equal(status(liveAt, [], [finished]).live, undefined)
  assert.equal(status(liveAt, [], [task]).live?.tools[0].rate, 15)
  const result = status(liveAt + 1, [], [finished]).live!.tools[0]
  assert.equal(result.state, 'completed')
  assert.equal(result.until, liveAt + 8000)
  assert.equal(result.rate, undefined)
  assert.equal(status(liveAt + 8000, [], [finished]).live, undefined)
  assert.equal(status(liveAt + 8001, [], [{ ...task, state: 'stopped' }]).live, undefined)
})
