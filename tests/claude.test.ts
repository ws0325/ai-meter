import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
  utimesSync,
  appendFileSync,
  symlinkSync,
} from 'node:fs'
import { decodeAuth } from '../server/claude'
import { openStore } from '../server/store'
import { scanAll } from '../server/scan'
import { importFile } from '../server/import'
import { claudeMetadata } from '../shared/claudeImport'
import { statusProvider } from '../server/status'
import { anon } from '../server/parse'
const at = Date.parse('2026-12-25T02:33:10Z')
const row = (id: string, time = at) =>
  JSON.stringify({
    type: 'assistant',
    requestId: id,
    sessionId: 'raw-session',
    timestamp: new Date(time).toISOString(),
    cwd: 'private data',
    message: {
      id,
      model: 'claude-opus-5-6',
      content: 'private data',
      usage: {
        input_tokens: 10,
        output_tokens: 2,
        cache_read_input_tokens: 4,
        cache_creation_input_tokens: 5,
        cache_creation: { ephemeral_1h_input_tokens: 2 },
        extra: 'private data',
      },
    },
  }) + '\n'
function setup(t: any) {
  const root = mkdtempSync(join(tmpdir(), 'aimeter-claude-'))
  const logs = join(root, 'logs'),
    index = join(root, 'index'),
    store = openStore(root)
  mkdirSync(logs)
  mkdirSync(index)
  store.set('src:claude', { enabled: true, dir: logs })
  store.set('src:claudeDesktop', { enabled: true, dir: index })
  t.after(() => {
    store.db.close()
    rmSync(root, { recursive: true, force: true })
  })
  return { store, index, file: join(logs, 'raw-session.jsonl') }
}
test('桌面版 Code 只匹配已授权的索引与日志，活动时间不当作 Token', (t) => {
  const { store, index, file } = setup(t)
  writeFileSync(file, row('a'))
  writeFileSync(
    join(index, 'local_a.json'),
    JSON.stringify({
      cliSessionId: 'raw-session',
      lastActivityAt: at + 1000,
      promptAppendSnapshot: 'private data',
    }),
  )
  writeFileSync(
    join(index, 'local_b.json'),
    JSON.stringify({ cliSessionId: 'missing', lastActivityAt: at + 2000 }),
  )
  writeFileSync(
    join(index, 'meta.json'),
    JSON.stringify({ cliSessionId: 'raw-session', lastActivityAt: at + 9000 }),
  )
  symlinkSync(join(index, 'local_a.json'), join(index, 'local_c.json'))
  scanAll(store)
  const info = store.sources().find((s) => s.key === 'claudeDesktop')!
  assert.deepEqual(
    [info.files, info.indexSize, info.matches, info.latest, store.lastClaude()],
    [2, 2, 1, at + 2000, at],
  )
  assert.ok(info.desktopIds?.includes(anon('raw-session')!))
  assert.doesNotMatch(JSON.stringify(info), /raw-session|private data/)
  assert.equal(store.all().length, 1)
  appendFileSync(file, row('b', at + 3000))
  const status = statusProvider(store)
  assert.equal(status(at + 4000).lastClaude, at)
  assert.equal(scanAll(store)[0].added, 1)
  assert.equal(status(at + 4000).lastClaude, at + 3000)
  assert.equal(status(at + 4000).periods[0].tokens, 42)
  assert.equal(scanAll(store, true)[0].added, 0)
})
test('手动核对可找回同大小、相同修改时间的替换，重复扫描不重复计价', (t) => {
  const { store, file } = setup(t)
  writeFileSync(file, row('a'))
  utimesSync(file, at / 1000, at / 1000)
  assert.equal(scanAll(store)[0].added, 1)
  writeFileSync(file, row('b', at + 5000))
  utimesSync(file, at / 1000, at / 1000)
  assert.equal(scanAll(store)[0].added, 0)
  assert.equal(scanAll(store, true)[0].added, 1)
  assert.equal(scanAll(store, true)[0].added, 0)
  assert.equal(store.lastClaude(), at + 5000)
})
test('Claude JSONL 在选择器内去除正文，导入与日志共用请求标识', async (t) => {
  const { store, file } = setup(t)
  writeFileSync(file, row('a'))
  scanAll(store)
  const { content } = await claudeMetadata(
    new Blob(['{"type":"user","content":"private data"}\n', row('a'), row('b'), row('b')]),
  )
  assert.doesNotMatch(content, /private data|content|cwd/)
  const result = importFile(store, content, 'claude-jsonl', false)
  assert.deepEqual([result.events, result.duplicates, store.all().length], [1, 2, 1])
  importFile(store, content, 'claude-jsonl', true)
  appendFileSync(file, row('b'))
  assert.equal(scanAll(store)[0].added, 0)
  assert.equal(store.all().length, 2)
  assert.doesNotMatch(JSON.stringify(store.all()), /raw-session|private data/)
  await assert.rejects(claudeMetadata(new Blob(['{"type":"user","usage":{}}'])), /没有找到/)
})
test('终端登录状态丢弃账号标识和无关字段，区分登录失败与未登录', () => {
  const { checked, ...result } = decodeAuth(
    JSON.stringify({
      loggedIn: true,
      authMethod: 'claude.ai',
      email: 'private',
      orgId: 'private',
      projectsDirectory: '/test',
    }),
    '/else',
  )
  assert.deepEqual(result, { state: 'signedIn', method: 'claude.ai', differentDir: true })
  assert.equal(decodeAuth('{"loggedIn":false}', '/test').state, 'signedOut')
  assert.equal(decodeAuth('invalid', '/test').state, 'unknown')
})

test('复用桌面版索引仍会匹配新增日志，索引被替换或删除后失效', (t) => {
  const { store, index, file } = setup(t)
  const path = join(index, 'local_a.json')
  const check = () => {
    scanAll(store)
    return store.sources().find((s) => s.key === 'claudeDesktop')!
  }
  writeFileSync(path, JSON.stringify({ cliSessionId: 'raw-session', lastActivityAt: at }))
  assert.equal(check().matches, 0)
  writeFileSync(file, row('a'))
  assert.equal(check().matches, 1)
  writeFileSync(path, JSON.stringify({ cliSessionId: 'unrelated', lastActivityAt: at + 1000 }))
  assert.equal(check().matches, 0)
  assert.equal(check().latest, at + 1000)
  rmSync(path)
  assert.deepEqual(check().desktopIds, [])
})
