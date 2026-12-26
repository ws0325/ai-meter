import { execFile } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, lstatSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { z } from 'zod'
import type { GitHubIdentity } from '../shared/types'

// The desktop app delegates browser sign-in and authentication to the official
// gh client. Never read its token, execute a repository checkout, or follow URLs
// supplied by a repository. All API paths and write targets are fixed here.
export function githubCLI() {
  const binaries =
    process.platform === 'win32'
      ? [
          join(process.env.ProgramFiles || 'C:\\Program Files', 'GitHub CLI', 'gh.exe'),
          join(process.env.ProgramW6432 || 'C:\\Program Files', 'GitHub CLI', 'gh.exe'),
          join(process.env.LOCALAPPDATA || homedir(), 'Microsoft', 'WinGet', 'Links', 'gh.exe'),
        ]
      : ['/opt/homebrew/bin/gh', '/usr/local/bin/gh', '/usr/bin/gh', join(homedir(), '.local', 'bin', 'gh')]
  return binaries.find((x) => existsSync(x))
}
const slug = z
  .string()
  .trim()
  .max(140)
  .regex(/^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9_.-]{1,100}$/)
  .refine((v) => !['.', '..'].includes(v.split('/')[1]))
export const identity = z.object({
  repository: slug,
  repoId: z.int().positive(),
  user: z.string().min(1).max(100),
  userId: z.int().positive(),
})
const remotePath = 'argus-ai-usage-sync'
export type GitHubAPI = (
  path: string,
  put?: { message: string; content: string; sha?: string },
) => Promise<unknown>
export class SyncIssue extends Error {}
const api: GitHubAPI = (path, put) =>
  new Promise((resolve, reject) => {
    const bin = githubCLI()
    if (!bin) return reject(new SyncIssue('请先安装 GitHub CLI，然后登录 GitHub'))
    const args = ['api', '--hostname', 'github.com', path]
    if (put) args.push('--method', 'PUT', '--input', '-')
    const env: NodeJS.ProcessEnv = { GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1', NO_COLOR: '1' }
    for (const key of [
      'HOME',
      'PATH',
      'USERPROFILE',
      'LOCALAPPDATA',
      'APPDATA',
      'SystemRoot',
      'ProgramData',
      'TEMP',
      'TMP',
      'HTTPS_PROXY',
      'HTTP_PROXY',
      'NO_PROXY',
    ])
      if (process.env[key]) env[key] = process.env[key]
    const child = execFile(
      bin,
      args,
      { env, windowsHide: true, timeout: 20000, maxBuffer: 10 * 1024 * 1024, encoding: 'utf8' },
      (err, out, stderr) => {
        if (err) {
          if (!put && path.endsWith('/contents/' + remotePath) && /HTTP 404/.test(stderr)) return resolve([])
          return reject(new SyncIssue('GitHub 连接失败，请检查登录、网络和仓库权限后重试'))
        }
        try {
          resolve(JSON.parse(out))
        } catch {
          reject(new SyncIssue('无法验证 GitHub 返回的数据'))
        }
      },
    )
    child.stdin?.on('error', () => {})
    child.stdin?.end(put ? JSON.stringify(put) : undefined)
  })
const repoShape = z.object({
  id: z.int().positive(),
  full_name: slug,
  visibility: z.string(),
  private: z.boolean(),
  archived: z.boolean(),
  disabled: z.boolean().optional(),
  permissions: z.object({ push: z.boolean() }).optional(),
})
const userShape = z.object({ id: z.int().positive(), login: z.string().min(1).max(100) })
export async function githubAccess(repository: unknown, request: GitHubAPI = api): Promise<GitHubIdentity> {
  const name = slug.safeParse(repository)
  if (!name.success) throw new SyncIssue('请填写 GitHub 所有者名和仓库名，例如 owner/argus-ai-usage-private')
  const [user, repo] = await Promise.all([
    request('user').then((v) => userShape.parse(v)),
    request('repos/' + name.data).then((v) => repoShape.parse(v)),
  ])
  if (!repo.private || repo.visibility !== 'private') throw new SyncIssue('只允许私人仓库，已拒绝同步')
  if (repo.archived || repo.disabled || !repo.permissions?.push)
    throw new SyncIssue('此账号需要该私人仓库的读写权限')
  if (repo.full_name.toLowerCase() !== name.data.toLowerCase())
    throw new SyncIssue('仓库地址已改变，请重新核实')
  return { repository: repo.full_name, repoId: repo.id, user: user.login, userId: user.id }
}
export async function verifyGithub(input: unknown, request: GitHubAPI = api) {
  const expected = identity.parse(input)
  const target = await githubAccess(expected.repository, request)
  if (expected.repoId !== target.repoId || expected.userId !== target.userId)
    throw new SyncIssue('GitHub 账号或仓库已改变，已暂停同步，请重新连接')
  return target
}

const sha = z.string().regex(/^[0-9a-f]{40}$/)
const listing = z.array(z.object({ name: z.string(), sha, type: z.string(), size: z.int().nonnegative() }))
const maxFile = 4 * 1024 * 1024
const blobSHA = (content: Buffer) =>
  createHash('sha1')
    .update('blob ' + content.length + '\0')
    .update(content)
    .digest('hex')
function readLocal(path: string) {
  if (!existsSync(path)) return
  const info = lstatSync(path)
  if (!info.isFile() || info.size > maxFile) throw new SyncIssue('同步缓存异常，请重新连接')
  return readFileSync(path)
}
export async function transferGithub(
  account: GitHubIdentity,
  dir: string,
  device: string,
  ownFiles: string[],
  namePattern: RegExp,
  request: GitHubAPI = api,
  check = () => {},
) {
  const target = await verifyGithub(account, request)
  check()
  const prefix = 'repos/' + target.repository
  const files = listing.parse(await request(prefix + '/contents/' + remotePath))
  if (files.length >= 1000) throw new SyncIssue('仓库同步文件过多，请改用网盘目录')
  const remote = new Map<string, string>()
  const received: string[] = []
  for (const item of files) {
    check()
    const match = namePattern.exec(item.name)
    if (!match) continue
    if (item.type !== 'file' || item.size > maxFile) throw new SyncIssue('仓库包含无效的同步文件')
    remote.set(item.name, item.sha)
    if (match[1] === device) continue
    const path = join(dir, item.name)
    const old = readLocal(path)
    if (!old || blobSHA(old) !== item.sha) {
      const blob = z
        .object({ sha, encoding: z.literal('base64'), content: z.string() })
        .parse(await request(prefix + '/git/blobs/' + item.sha))
      check()
      const bytes = Buffer.from(blob.content, 'base64')
      if (blob.sha !== item.sha || bytes.length !== item.size || blobSHA(bytes) !== item.sha)
        throw new SyncIssue('GitHub 文件校验失败，已保留旧记录')
      const temp = path + '.' + randomUUID() + '.tmp'
      writeFileSync(temp, bytes, { flag: 'wx', mode: 0o600 })
      try {
        renameSync(temp, path)
      } finally {
        rmSync(temp, { force: true })
      }
    }
    received.push(item.name)
  }
  // Use compare-and-swap on each device's own shards only. Never force-push,
  // replace someone else's files, or move the reference after a failed write.
  let changes = 0
  for (const name of ownFiles) {
    check()
    if (namePattern.exec(name)?.[1] !== device) throw new SyncIssue('无效设备文件')
    const bytes = readLocal(join(dir, name))
    if (!bytes) throw new SyncIssue('同步缓存异常，请重新连接')
    const old = remote.get(name)
    if (old === blobSHA(bytes)) continue
    if (++changes > 36) throw new SyncIssue('已分批上传部分文件，下次同步将继续')
    await verifyGithub(target, request)
    check()
    const saved = z.object({ content: z.object({ sha }) }).parse(
      await request(prefix + '/contents/' + remotePath + '/' + name, {
        message: 'Sync Argus AI Usage records [skip ci]',
        content: bytes.toString('base64'),
        ...(old ? { sha: old } : {}),
      }),
    )
    if (saved.content.sha !== blobSHA(bytes)) throw new SyncIssue('未能核实上传结果，请重试')
  }
  return received
}
