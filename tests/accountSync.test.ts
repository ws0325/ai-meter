import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, mkdirSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { openStore, type Store } from '../server/store'
import {
  configure,
  configureGithub,
  exchangeDesktop,
  googleDriveFolders,
  syncState,
} from '../server/deviceSync'
import { githubAccess, verifyGithub, type GitHubAPI } from '../server/githubSync'
import { importFile } from '../server/import'
const repo = 'team/argus-ai-usage-private'
function fixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'meter-accounts-'))
  const devices = ['Mac', 'Windows', 'Mac'].map((_, i) => openStore(join(dir, 'db' + i)))
  t.after(() => {
    for (const d of devices) d.db.close()
    rmSync(dir, { force: true, recursive: true })
  })
  function add(s: Store, id: string, n: number) {
    return importFile(
      s,
      JSON.stringify({
        type: 'assistant',
        timestamp: new Date().toISOString(),
        requestId: 'private-' + id,
        sessionId: 'secret',
        cwd: '/home/person',
        message: {
          id: 'private-' + id,
          model: 'claude-opus-5-6',
          content: 'conversation',
          usage: { input_tokens: n, output_tokens: 2 },
        },
      }),
      'claude-jsonl',
      true,
    )
  }
  const total = (s: Store) => s.data(0, true).events.reduce((n, u) => n + u.total, 0)
  for (const [i, s] of devices.entries()) {
    add(s, 'common', 30)
    add(s, 'only-' + i, 10 + i)
  }
  return { dir, devices, add, total }
}
function repository() {
  const blobs = new Map<string, Buffer>(),
    files = new Map<string, string>()
  const config = {
    public: false,
    archived: false,
    push: true,
    id: 73,
    offline: false,
    writes: 0,
    corrupt: false,
    calls: 0,
  }
  const as =
    (uid: number): GitHubAPI =>
    async (path, put) => {
      config.calls++
      if (config.offline) throw Error('offline')
      if (path === 'user') return { login: 'test' + uid, id: uid }
      const base = 'repos/' + repo
      if (path === base)
        return {
          id: config.id,
          full_name: repo,
          visibility: config.public ? 'public' : 'private',
          private: !config.public,
          permissions: { push: config.push },
          archived: config.archived,
        }
      if (path === base + '/contents/argus-ai-usage-sync')
        return [...files].map(([name, sha]) => ({ name, sha, type: 'file', size: blobs.get(sha)!.length }))
      if (path.startsWith(base + '/git/blobs/')) {
        const sha = path.split('/').at(-1)!
        return {
          sha,
          encoding: 'base64',
          content: config.corrupt ? 'AA==' : blobs.get(sha)!.toString('base64'),
        }
      }
      assert.ok(put)
      assert.equal(config.public, false)
      assert.match(
        path,
        /^repos\/team\/argus-ai-usage-private\/contents\/argus-ai-usage-sync\/[0-9a-f-]+\.\d+\.aim\.gz$/,
      )
      const name = path.split('/').at(-1)!
      assert.equal(put.sha, files.get(name))
      const bytes = Buffer.from(put.content, 'base64')
      assert.doesNotMatch(
        gunzipSync(bytes).toString(),
        /secret|private|session|account|person|conversation|cwd|content|bill|github|project/,
      )
      const sha = createHash('sha1')
        .update('blob ' + bytes.length + '\0')
        .update(bytes)
        .digest('hex')
      blobs.set(sha, bytes)
      files.set(name, sha)
      config.writes++
      return { content: { sha } }
    }
  return { as, config, files }
}
test('Google Drive 多账号路径需确认，三台 Mac 和 Windows 合并后只计一次', async (t) => {
  const { dir, devices, total } = fixture(t)
  const folders = ['GoogleDrive-A/My Drive', 'GoogleDrive-B/マイドライブ'].map((name) =>
    join(dir, 'Library', 'CloudStorage', name),
  )
  for (const folder of folders) mkdirSync(folder, { recursive: true })
  assert.deepEqual(googleDriveFolders(dir, false).sort(), folders)
  for (const s of devices) configure(s, { service: 'gdrive', enabled: true, folder: folders[0] })
  for (let i = 0; i < 2; i++)
    for (const [k, s] of devices.entries()) await exchangeDesktop(s, true, k === 1 ? 'Windows' : 'Mac')
  assert.equal(existsSync(join(folders[1], 'Argus AI Usage Sync')), false)
  for (const s of devices) {
    assert.equal(total(s), 32 + 12 + 13 + 14)
    assert.equal(syncState(s).peers.length, 2)
  }
})
test('GitHub 三账号通过私人仓库去重、更新、断网保留和续传，停用后只剩本机', async (t) => {
  const { devices, total, add } = fixture(t)
  const { as, config, files } = repository()
  const sync = async () => {
    for (const [i, s] of devices.entries())
      await exchangeDesktop(s, true, i === 1 ? 'Windows' : 'Mac', as(i + 1))
  }
  for (const [i, s] of devices.entries()) configureGithub(s, await githubAccess(repo, as(i + 1)))
  await sync()
  await sync()
  for (const s of devices) {
    assert.equal(total(s), 71)
    assert.equal(syncState(s).error, undefined)
    assert.equal(syncState(s).peers.length, 2)
  }
  assert.equal(files.size, 3)
  assert.equal(config.writes, 3)
  const calls = config.calls
  await exchangeDesktop(devices[0], false, 'Mac', as(1))
  assert.equal(config.calls, calls)
  config.offline = true
  assert.equal(add(devices[0], 'common', 3).updated, 1)
  await sync()
  assert.equal(total(devices[1]), 71)
  assert.ok(syncState(devices[1]).error)
  config.offline = false
  config.corrupt = true
  await sync()
  assert.ok(syncState(devices[1]).error)
  assert.equal(total(devices[1]), 71)
  config.corrupt = false
  await sync()
  for (const d of devices) assert.equal(total(d), 44)
  assert.equal(config.writes, 4)
  for (const d of devices) configure(d, { enabled: false })
  const noCalls = config.calls
  await sync()
  assert.equal(config.calls, noCalls)
  assert.equal(files.size, 3)
  assert.equal(total(devices[0]), 17)
})
test('拒绝公开与只读仓库，账号或仓库切换后停止上传', async (t) => {
  const { devices } = fixture(t)
  const { as, config } = repository()
  const user = as(1)
  for (const path of [
    '../../secret',
    'owner/.',
    'x/..',
    'repo',
    'https://example.com/a/b',
    'owner/app?ref=x',
  ])
    await assert.rejects(githubAccess(path, user))
  assert.equal(config.calls, 0)
  const link = await githubAccess(repo, user)
  configureGithub(devices[0], link)
  await assert.rejects(verifyGithub(link, as(2)))
  for (const patch of [
    { public: true },
    { public: false, push: false },
    { push: true, archived: true },
    { archived: false, id: 84 },
  ]) {
    Object.assign(config, patch)
    await assert.rejects(verifyGithub(link, user))
    await exchangeDesktop(devices[0], true, 'Mac', user)
    assert.ok(syncState(devices[0]).error)
  }
  config.id = 73
  await exchangeDesktop(devices[0], true, 'Mac', as(2))
  assert.equal(config.writes, 0)
  assert.ok(syncState(devices[0]).error)
})

test('停用后，迟到的 GitHub 响应不能写入远端或恢复连接', async (t) => {
  const {
    devices: [s],
  } = fixture(t)
  const { as, config } = repository()
  const request = as(1)
  configureGithub(s, await githubAccess(repo, request))
  await exchangeDesktop(s, true, 'Windows', async (path, put) => {
    const result = await request(path, put)
    if (path.endsWith('/contents/argus-ai-usage-sync')) configure(s, { enabled: false })
    return result
  })
  assert.equal(config.writes, 0)
  assert.deepEqual(syncState(s), { enabled: false, peers: [] })
})
