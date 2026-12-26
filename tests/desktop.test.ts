import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { firstScan, sourceDir } from '../server/desktop'
import { openStore } from '../server/store'
import { scanAll } from '../server/scan'
import type { Source } from '../shared/types'

test('Windows 按用户目录和漫游目录定位日志', () => {
  const home = 'C:\\Users\\Tester'
  assert.equal(sourceDir('archive', 'win32', home, {}), home + '\\.codex\\archived_sessions')
  assert.equal(
    sourceDir('claudeDesktop', 'win32', home, { APPDATA: 'D:\\Data' }),
    'D:\\Data\\Claude\\claude-code-sessions',
  )
})
test('首次启动补扫旧记录，跳过第三方缓存，升级或用户停用后不重新连接', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'meter-first-'))
  const s = openStore(dir),
    old = openStore(join(dir, 'old'))
  t.after(() => {
    s.db.close()
    old.db.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const path = join(dir, 'history')
  mkdirSync(path)
  writeFileSync(
    join(path, 'old.jsonl'),
    JSON.stringify({
      type: 'assistant',
      timestamp: '2021-11-01T12:00:00Z',
      requestId: 'r',
      message: { model: 'claude', id: 'm', usage: { input_tokens: 8, output_tokens: 2 } },
    }),
  )
  const sources = (): Source[] => [
    { key: 'claude', dir: path, exists: true, enabled: false, status: '' },
    { key: 'orcaClaude', dir: path, exists: true, enabled: false, status: '' },
  ]
  assert.equal(firstScan(s, sources), true)
  assert.equal(s.get('welcome', false), true)
  s.set('welcome', false)
  assert.deepEqual(s.get('firstScan', {}), { count: 1 })
  assert.equal(s.get('src:orcaClaude', null), null)
  assert.equal(scanAll(s)[0].added, 1)
  assert.equal(scanAll(s)[0].added, 0)
  assert.equal(s.all()[0].total, 10)
  for (const profile of [old, s]) {
    profile.set('src:claude', { enabled: false })
    assert.equal(firstScan(profile, sources), false)
    assert.equal(profile.get('welcome', false), false)
    assert.deepEqual(profile.get('src:claude', {}), { enabled: false })
  }
})
