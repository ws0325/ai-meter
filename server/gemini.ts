// Antigravity owns sign-in and quota retrieval. No prompts, package imports
// or credential files. Only the two documented Gemini windows leave here.
import { execFile } from 'node:child_process'
import { constants } from 'node:fs'
import { access, mkdtemp, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, isAbsolute, join } from 'node:path'
import { z } from 'zod'
import { quotaPlatforms, type WindowInfo } from '../shared/types'
import { cliEnv } from './desktop'
import { hash } from './parse'

export const geminiErrors = {
  missing: '未找到 Antigravity CLI，请安装并登录后重试',
  version: '此版本的 Antigravity CLI 不支持额度查询，请更新客户端',
  login: '请先在 Antigravity CLI 中登录 Google 账号或重新授权',
  network: '无法连接 Google 额度服务，请检查网络或代理后重试',
  timeout: 'Antigravity CLI 额度查询超时，请稍后重试',
  limit: 'Google 暂时限制了额度查询，请稍后重试',
  empty: '未返回有效的 Gemini 额度和重置时间',
  format: 'Antigravity CLI 返回的数据格式异常，请更新客户端后重试',
}

const periods = { 'gemini-5h': 300, 'gemini-weekly': 10080 } as const
const bucket = z.object({
  id: z.enum(['gemini-5h', 'gemini-weekly']),
  remaining_fraction: z.number().min(0).max(1),
  reset_time: z.iso.datetime({ offset: true }),
})
const response = z.object({
  command: z.object({ data: z.object({ groups: z.array(z.unknown()).max(64) }) }),
})

export function geminiLimits(value: unknown, at = Date.now()): WindowInfo[] {
  const result = response.safeParse(value)
  if (!result.success) return []
  const platform = quotaPlatforms.gemini
  const windows = new Map<string, WindowInfo>()
  for (const group of result.data.command.data.groups) {
    if (!group || typeof group !== 'object' || !('buckets' in group) || !Array.isArray(group.buckets))
      continue
    for (const entry of group.buckets) {
      const parsed = bucket.safeParse(entry)
      if (!parsed.success) continue
      const { id, remaining_fraction, reset_time } = parsed.data
      const reset = Date.parse(reset_time)
      if (!Number.isFinite(reset) || reset <= at) continue
      windows.set(id, {
        id: hash('account.gemini', id),
        name: platform,
        platform,
        origin: '账号',
        minutes: periods[id],
        percent: Math.round((1 - remaining_fraction) * 10000) / 100,
        reset,
        at,
      })
    }
  }
  return [...windows.values()].sort((a, b) => a.minutes - b.minutes)
}

type Client = { file: string; args?: string[] }
export async function findGemini(env: NodeJS.ProcessEnv = cliEnv): Promise<Client> {
  const win = process.platform === 'win32'
  const dirs = new Set<string>()
  if (win && env.LOCALAPPDATA) dirs.add(join(env.LOCALAPPDATA, 'agy', 'bin'))
  if (!win && env.HOME) dirs.add(join(env.HOME, '.local', 'bin'))
  for (const path of [env.PATH, env === cliEnv ? process.env.PATH : undefined])
    for (const dir of (path || '').split(delimiter)) dirs.add(dir)
  for (const dir of dirs) {
    if (win ? !/^[A-Za-z]:[\\/]/.test(dir) : !isAbsolute(dir)) continue
    const file = join(dir, win ? 'agy.exe' : 'agy')
    try {
      if (!(await stat(file)).isFile()) continue
      await access(file, constants.X_OK)
      return { file }
    } catch {
      // Continue with the next absolute PATH entry.
    }
  }
  throw Error(geminiErrors.missing)
}

// Never surface a command line, a profile or the client's raw response.
function diagnostic(text: string, fallback: string) {
  if (/\b429\b|too many requests|rate.?limit|resource.exhausted/i.test(text)) return geminiErrors.limit
  if (
    /\b401\b|unauthenticated|not (?:logged|signed) in|log[ -]?in|sign[ -]?in|auth(?:entication)? required|invalid_grant/i.test(
      text,
    )
  )
    return geminiErrors.login
  if (/unknown (?:command|flag)|unrecognized (?:argument|option)|flag provided but not defined/i.test(text))
    return geminiErrors.version
  if (/network|connection|ECONN|ENOTFOUND|unavailable|proxy|\b50[0234]\b/i.test(text))
    return geminiErrors.network
  return fallback
}

let supported: string | undefined
export async function readGemini(
  client?: Client,
  timeout = 20000,
  env: NodeJS.ProcessEnv = cliEnv,
): Promise<WindowInfo[]> {
  const tool = client ?? (await findGemini(env))
  const cwd = await mkdtemp(join(tmpdir(), 'argus-agy-'))
  const deadline = Date.now() + timeout
  try {
    const isolated: NodeJS.ProcessEnv = { NO_BROWSER: 'true', NO_COLOR: '1' }
    for (const name of [
      'HOME',
      'USERPROFILE',
      'APPDATA',
      'LOCALAPPDATA',
      'SystemRoot',
      'TEMP',
      'TMP',
      'WINDIR',
      'PATH',
      'HTTPS_PROXY',
      'HTTP_PROXY',
      'ALL_PROXY',
      'NO_PROXY',
    ]) {
      if (env[name]) isolated[name] = env[name]
    }
    const run = (help: boolean) =>
      new Promise<{ out: string; err: string }>((resolve, reject) => {
        const remaining = deadline - Date.now()
        if (remaining <= 0) return reject(Error(geminiErrors.timeout))
        const child = execFile(
          tool.file,
          [...(tool.args ?? []), ...(help ? ['--help'] : ['usage', '--json'])],
          {
            cwd,
            env: isolated,
            shell: false,
            windowsHide: true,
            timeout: remaining,
            killSignal: 'SIGKILL',
            encoding: 'utf8',
            maxBuffer: 256 * 1024,
          },
          (error, out, err) => {
            if (!error) return resolve({ out, err })
            if (error.code === 'ENOENT') return reject(Error(geminiErrors.missing))
            if (error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') return reject(Error(geminiErrors.format))
            if (error.killed) return reject(Error(geminiErrors.timeout))
            reject(Error(diagnostic(err + '\n' + out, help ? geminiErrors.version : geminiErrors.format)))
          },
        )
        child.stdin?.end()
      })
    // Older clients might interpret "usage" as a prompt. Verify the exact
    // subcommand in help (printed on stderr), and re-check after upgrades.
    const fingerprint = async () => {
      const s = await stat(tool.file).catch(() => undefined)
      if (!s?.isFile()) throw Error(geminiErrors.missing)
      return JSON.stringify([tool.file, tool.args, s.dev, s.ino, s.size, s.mtimeMs, s.ctimeMs])
    }
    const identity = await fingerprint()
    if (supported !== identity || tool.args?.length) {
      const { out, err } = await run(true)
      if (
        !/^[ \t]*usage[ \t]+Show account quota usage\b/im.test(out + '\n' + err) ||
        (await fingerprint()) !== identity
      )
        throw Error(geminiErrors.version)
      supported = identity
    }
    const { out, err } = await run(false)
    let value: unknown
    try {
      value = JSON.parse(out.trim())
    } catch {
      throw Error(diagnostic(err || out, geminiErrors.format))
    }
    const windows = geminiLimits(value)
    if (!windows.length) {
      if (response.safeParse(value).success) throw Error(geminiErrors.empty)
      throw Error(diagnostic(err || out, geminiErrors.format))
    }
    return windows
  } finally {
    await rm(cwd, { recursive: true, force: true }).catch(() => {})
  }
}
