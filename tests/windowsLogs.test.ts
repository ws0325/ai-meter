import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { openStore } from '../server/store'
import { scanAll } from '../server/scan'
import { watchSources } from '../server/watch'
import { windowsLogSource } from '../server/windowsLogs'
import type { Adapter, Source } from '../shared/types'

const timestamp = '2026-01-01T00:00:00Z'
const claude = (id: string) => ({
  type: 'assistant',
  timestamp,
  requestId: id,
  message: { id, model: 'claude', usage: { input_tokens: 3, output_tokens: 4 } },
})
const codex = {
  type: 'event_msg',
  timestamp,
  payload: {
    type: 'token_count',
    info: { last_token_usage: { input_tokens: 5, output_tokens: 2, total_tokens: 7 } },
  },
}
function file(path: string, value: unknown) {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, JSON.stringify(value) + '\r\n')
}
function profile(t: TestContext) {
  const home = mkdtempSync(join(tmpdir(), 'argus-logs-'))
  const env = {
    HOME: join(home, 'Unix Home'),
    LOCALAPPDATA: join(home, 'Local'),
    CODEX_HOME: join(home, 'Tools', 'Codex'),
    CLAUDE_CONFIG_DIR: join(home, 'Tools', 'Claude'),
  }
  const s = openStore(join(home, 'db'))
  t.after(() => {
    s.db.close()
    rmSync(home, { recursive: true, force: true })
  })
  s.set('setup-v1', true)
  const keys: Adapter[] = ['codex', 'archive', 'claude', 'claudeDesktop']
  s.sources = () =>
    keys.map((key) => {
      const cfg = s.get<Partial<Source>>('src:' + key, {})
      return windowsLogSource(
        { key, dir: join(home, 'missing'), enabled: false, exists: false, status: '', ...cfg },
        cfg.enabled !== undefined,
        home,
        env,
      )
    })
  return { s, home, env }
}
test('Windows discovers redirected logs after startup and retains prior history without double counting', (t) => {
  const { s, home, env } = profile(t)
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() })
  const stop = watchSources(s.sources(), 15, (keys) => {
    scanAll(s, false, keys)
  })
  t.after(stop)
  assert.deepEqual(scanAll(s), [])
  file(join(home, '.codex', 'sessions', 'rollout-a.jsonl'), codex)
  t.mock.timers.tick(15000)
  assert.equal(s.all().length, 1)
  file(join(env.CODEX_HOME, 'sessions', 'rollout-a.jsonl'), codex)
  file(join(env.CODEX_HOME, 'archived_sessions', 'rollout-b.jsonl'), codex)
  file(join(env.CLAUDE_CONFIG_DIR, 'projects', 'x', 'a.jsonl'), claude('a'))
  file(join(env.HOME, '.claude', 'projects', 'x', 'b.jsonl'), claude('b'))
  t.mock.timers.tick(15000)
  assert.equal(s.all().length, 4)
  assert.equal(
    s.all().reduce((n, r) => n + r.total, 0),
    28,
  )
  assert.equal(s.sources().find((s) => s.key === 'codex')?.dir, join(env.CODEX_HOME, 'sessions'))
  assert.ok(scanAll(s).every((r) => !r.added && !r.bytes))
})
test('Windows desktop package logs and new Claude-Data index use session metadata only', (t) => {
  const { s, env } = profile(t)
  file(
    join(
      env.LOCALAPPDATA,
      'Packages',
      'OpenAI.Codex_2p2nqsd0c76g0',
      'LocalState',
      '.codex',
      'sessions',
      'rollout-c.jsonl',
    ),
    codex,
  )
  const data = join(env.LOCALAPPDATA, 'Claude-Data', 'claude_pzs8sxrjxfjjc')
  file(join(data, '.claude', 'projects', 'example', 'c.jsonl'), claude('c'))
  file(join(data, 'claude-code-sessions', 'org', 'user', 'local_c.json'), {
    cliSessionId: 'c',
    lastActivityAt: timestamp,
  })
  scanAll(s)
  assert.equal(s.all().length, 2)
  assert.equal(s.get<Partial<Source>>('sync:claudeDesktop', {}).matches, 1)
})
test('Windows preserves explicit disable, custom location and disable racing discovery', (t) => {
  const { s, env, home } = profile(t)
  file(join(env.CODEX_HOME, 'sessions', 'a.jsonl'), codex)
  file(join(env.CLAUDE_CONFIG_DIR, 'projects', 'a.jsonl'), claude('a'))
  const dir = join(home, 'my-logs')
  file(join(dir, 'b.jsonl'), claude('b'))
  s.set('src:claude', { dir, enabled: true })
  const stale = s.sources()
  s.set('src:codex', { enabled: false })
  assert.deepEqual(
    scanAll({ ...s, sources: () => stale }).map((r) => r.key),
    ['claude'],
  )
  assert.deepEqual(
    scanAll(s).map((r) => r.key),
    ['claude'],
  )
  assert.equal(s.all().length, 1)
  assert.deepEqual(s.get('src:codex', {}), { enabled: false })
})
test('Windows accepts a UTF-8 BOM, CRLF and late token_count in a Codex payload', (t) => {
  const { s, home, env } = profile(t)
  const path = join(home, '.codex', 'sessions', 'example.jsonl')
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(
    path,
    '\uFEFF' +
      JSON.stringify({ ...codex, payload: { metadata: 'x'.repeat(300), ...codex.payload } }) +
      '\r\n',
  )
  const folder = join(env.LOCALAPPDATA, 'Claude-Data', 'anthropicpbc.claude_fnn82j28hfe8t', 'projects')
  mkdirSync(folder, { recursive: true })
  writeFileSync(join(folder, 'example.jsonl'), '\uFEFF' + JSON.stringify(claude('example')) + '\r\n')
  scanAll(s)
  assert.equal(s.all().length, 2)
})
