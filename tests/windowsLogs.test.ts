import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, utimesSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { firstScan } from '../server/desktop'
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
        cfg.enabled === false || !!cfg.dir,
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

test('Automatic discovery follows a changed CODEX_HOME after restart without counting older logs twice', (t) => {
  const { s, env } = profile(t)
  file(join(env.CODEX_HOME, 'sessions', 'a.jsonl'), codex)
  s.set('setup-v1', false)
  assert.equal(firstScan(s), true)
  assert.deepEqual(s.get('src:codex', {}), { enabled: true })
  scanAll(s)
  env.CODEX_HOME = join(env.CODEX_HOME, 'new profile')
  file(join(env.CODEX_HOME, 'sessions', 'a.jsonl'), codex)
  file(join(env.CODEX_HOME, 'sessions', 'b.jsonl'), codex)
  scanAll(s)
  assert.equal(s.all().length, 2)
})
test('Codex session identity survives long metadata, archive renames and case variations', (t) => {
  const { s, env } = profile(t)
  const padding = 'x'.repeat(280)
  const lines =
    [
      { padding, type: 'session_meta', payload: { id: 'one-session' } },
      { padding, type: 'turn_context', payload: { model: 'gpt-example' } },
      codex,
    ]
      .map((x) => JSON.stringify(x))
      .join('\r\n') + '\r\n'
  for (const [folder, name] of [
    ['sessions', 'a.jsonl'],
    ['archived_sessions', 'b.jsonl'],
  ]) {
    const path = join(env.CODEX_HOME, folder, name)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, lines)
  }
  file(join(env.CLAUDE_CONFIG_DIR, 'projects', 'session.JSONL'), claude('other'))
  scanAll(s)
  assert.equal(s.all().filter((x) => x.platform === 'Codex').length, 1)
  assert.equal(s.all().find((x) => x.platform === 'Codex')?.model, 'gpt-example')
  assert.equal(s.all().filter((x) => x.platform === 'Claude Code').length, 1)
})
test('A Windows writer replacing equal-length JSONL and restoring mtime triggers a new read', async (t) => {
  const { s, env } = profile(t)
  const path = join(env.CODEX_HOME, 'sessions', 'a.jsonl')
  file(path, { ...codex, timestamp: '2026-01-02T00:00:00Z' })
  utimesSync(path, 1000, 1000)
  scanAll(s)
  await new Promise((resolve) => setTimeout(resolve, 20))
  file(path, codex)
  utimesSync(path, 1000, 1000)
  scanAll(s)
  assert.equal(s.all().length, 2)
})
test('Claude Desktop matches actual usage in a nested subagent transcript and ignores duplicate migrated indexes', (t) => {
  const { s, env, home } = profile(t)
  const index = 'claude-code-sessions/org/account/local_123.json'
  for (const root of [
    join(env.LOCALAPPDATA, 'Claude-Data', 'claude_pzs8sxrjxfjjc'),
    join(home, 'AppData', 'Roaming', 'Claude'),
  ]) {
    file(join(root, index), { cliSessionId: 'session-1', lastActivityAt: timestamp })
  }
  const root = join(home, '.claude', 'projects', 'encoded-folder')
  file(join(root, 'session-1.jsonl'), { type: 'user', timestamp })
  scanAll(s)
  const info = () => s.get<Partial<Source>>('sync:claudeDesktop', {})
  assert.equal(info().matches, 0)
  assert.equal(info().indexSize, 1)
  assert.equal(s.all().length, 0)
  file(join(root, 'session-1', 'subagents', 'agent-a.jsonl'), { ...claude('r'), sessionId: 'session-1' })
  for (let i = 0; i < 2; i++) {
    scanAll(s)
    assert.equal(info().matches, 1)
    assert.equal(s.all().length, 1)
  }
})

test('Windows optional log guesses may be missing or occupied by non-directory files without an error', (t) => {
  const { s, env, home } = profile(t)
  s.set('src:codex', { enabled: true })
  const status = () => s.get<Partial<Source>>('sync:codex', {}).status
  scanAll(s)
  assert.equal(status(), '未找到目录')
  const invalid = join(home, '.codex', 'sessions')
  file(invalid, { notALog: true })
  file(join(env.CODEX_HOME, 'sessions', 'a.jsonl'), codex)
  scanAll(s)
  assert.equal(s.all().length, 1)
  assert.equal(status(), '已检查')
  s.set('src:codex', { enabled: true, dir: join(home, 'custom-file') })
  file(join(home, 'custom-file'), { notALog: true })
  scanAll(s)
  assert.equal(status(), '无法读取目录')
})
test('Windows losing the first log root during a scan does not mask its other valid roots', (t) => {
  const { s, env, home } = profile(t)
  s.set('src:codex', { enabled: true })
  const first = join(env.CODEX_HOME, 'sessions')
  file(join(first, 'original.jsonl'), codex)
  file(join(home, '.codex', 'sessions', 'alternate.jsonl'), codex)
  const selected = s.sources()
  assert.equal(selected[0].dir, first)
  rmSync(first, { recursive: true })
  scanAll({ ...s, sources: () => selected })
  assert.equal(s.all().length, 1)
  assert.equal(s.get<Partial<Source>>('sync:codex', {}).status, '已检查')
})
test('Windows retries a released log lock even when file metadata did not change, then returns to idle', (t) => {
  const { s, env } = profile(t)
  file(join(env.CODEX_HOME, 'sessions', 'locked.jsonl'), codex)
  s.set('src:codex', { enabled: true })
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() })
  let locked = true
  const calls: string[][] = []
  const stop = watchSources(
    s.sources(),
    15,
    (keys) => {
      calls.push([...(keys ?? [])])
    },
    false,
    false,
    (key) => key === 'codex' && locked,
  )
  t.after(stop)
  const tick = () => t.mock.timers.tick(15000)
  tick()
  assert.deepEqual(calls, [['codex']])
  tick()
  assert.equal(calls.length, 1)
  tick()
  assert.equal(calls.length, 2)
  locked = false
  for (let i = 0; i < 10; i++) tick()
  assert.equal(calls.length, 2)
})
