import assert from 'node:assert/strict'
import test from 'node:test'
import catalog from '../i18n/catalog.json' with { type: 'json' }
import { hasLocalTool, tourLogin, tourTiles } from '../src/mac/tourState'

const local = (source: string) => ({ source, device: 'fixture' })

test('Mac tour groups local scans by tool, ranks records and keeps four tiles', () => {
  const rows = [
    ...['codex', 'archive', 'archive', 'claude', 'claudeDesktop', 'qwen', 'zcode', 'opencode'].map(local),
    ...['gemini', 'gemini', 'gemini', 'gemini'].map((source) => ({ source, device: 'peer' })),
    ...['device-sync', 'gateway', 'import', 'constructor'].map(local),
  ]
  assert.equal(hasLocalTool(rows, 'fixture'), true)
  assert.equal(hasLocalTool([local('import'), { source: 'codex', device: 'peer' }], 'fixture'), false)
  assert.deepEqual(tourTiles(rows, 'fixture'), [
    { id: 'codex', count: 3 },
    { id: 'claude', count: 2 },
    { id: 'qwen', count: 1 },
    { id: 'zcode', count: 1 },
  ])
  const none = tourTiles([local('import'), { source: 'codex', device: 'peer' }], 'fixture')
  assert.equal(none.length, 4)
  assert.ok(none.every((tile) => !tile.count))
  assert.equal(new Set(none.map((tile) => tile.id)).size, 4)
})

test('Mac tour hands off only explicit sign-in failures to the matching official client', () => {
  assert.equal(tourLogin('claude', 'Claude 登录已失效，请重新登录'), 'login')
  assert.equal(tourLogin('codex', 'Codex 尚未登录或登录已过期，请用 ChatGPT 账号登录'), 'codex-login')
  assert.equal(tourLogin('gemini', '请先在 Antigravity CLI 中登录 Google 账号或重新授权'), 'gemini-login')
  for (const id of ['claude', 'codex', 'gemini'] as const) {
    assert.equal(tourLogin(id, '未找到 Antigravity CLI，请安装并登录后重试'), undefined)
    assert.equal(tourLogin(id, '无法刷新账号额度，请检查登录及网络'), undefined)
    assert.equal(tourLogin(id, 'Codex 额度已更新'), undefined)
  }
  assert.equal(tourLogin('claude', 'Codex 尚未登录或登录已过期，请用 ChatGPT 账号登录'), undefined)
})

test('Mac tour reports missing clients in all four languages and never opens their login', () => {
  for (const [id, message] of [
    ['claude', '未安装 Claude Code 客户端'],
    ['codex', '未安装 Codex 命令行'],
    ['gemini', '未找到 Antigravity CLI，请安装并登录后重试'],
  ] as const) {
    assert.equal(tourLogin(id, message), undefined)
    assert.ok(catalog[message].length === 3 && catalog[message].every((text) => text.trim()))
  }
})
