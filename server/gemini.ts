// Antigravity owns sign-in and quota retrieval. No prompts, package imports
// or credential files. Only Gemini windows and their optional tier leave here.
import { execFile } from 'node:child_process'
import { constants, lstatSync, realpathSync } from 'node:fs'
import { access, mkdtemp, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, isAbsolute, join } from 'node:path'
import { z } from 'zod'
import { quotaPlatforms, unsafeAccountLabel, type WindowInfo } from '../shared/types'
import { cliEnv } from './desktop'
import { probeGeminiPlan } from './geminiPlan'
import { clientFingerprint, profileLocation, windowIdentity } from './profiles'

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

export function geminiLimits(value: unknown, at = Date.now(), slotId = 'default'): WindowInfo[] {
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
        ...windowIdentity(slotId, 'account.gemini', id),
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

// A sign-in suggestion in a general error is not evidence of isolation.
// Only an explicit signed-out response from a failed usage command qualifies.
class SignedOut extends Error {}
function signedOut(out: string, err: string) {
  // Accept one line on one stream, with at most its terminal line ending.
  // Trimming both streams would hide additional (even empty) lines.
  if (out && err) return false
  const line = (err || out).replace(/\r?\n$/, '')
  if (line === 'not signed in') return true
  if (/keychain|credential[ _-]*store|network|proxy|version/i.test(line)) return false
  const command = /^(?:Error: )?not signed in; run '([^'\s]{1,128}) login' to sign in$/.exec(line)?.[1]
  // Accept an executable or a path (including a Windows drive), never a flag or URL.
  return !!command && /^(?!-)(?:[A-Za-z]:[\\/])?[\p{L}\p{M}\p{N}_./\\+~-]*agy$/u.test(command)
}

// Never surface a command line, a profile or the client's raw response.
function diagnostic(text: string, fallback: string) {
  if (/\b429\b|too many requests|rate.?limit|resource.exhausted/i.test(text)) return geminiErrors.limit
  if (/unknown (?:command|flag)|unrecognized (?:argument|option)|flag provided but not defined/i.test(text))
    return geminiErrors.version
  if (/network|connection|ECONN|ENOTFOUND|unavailable|proxy|\b50[0234]\b/i.test(text))
    return geminiErrors.network
  if (/keychain|credential store/i.test(text)) return fallback
  if (
    /\b401\b|unauthenticated|not (?:logged|signed) in|log[ -]?in|sign[ -]?in|auth(?:entication)? required|invalid_grant/i.test(
      text,
    )
  )
    return geminiErrors.login
  return fallback
}

export type PlanCheck = { checked: number; version: string }
export type PlanRequest = {
  previous?: PlanCheck
  manual: boolean
  signal: AbortSignal
  remember: (stamp: PlanCheck) => void
}
async function fingerprint(tool: Client) {
  const version = await clientFingerprint(tool)
  if (!version) throw Error(geminiErrors.missing)
  return version
}
export async function geminiVersion(env = cliEnv) {
  try {
    // The previous rule rejected the CLI's own sign-in hint. Re-enable the
    // Add action once on upgrade, even for an unchanged executable.
    return '2:' + (await fingerprint(await findGemini(env)))
  } catch {
    return ''
  }
}
let supported: { identity: string; plan: boolean; isolated: boolean } | undefined
export async function readGemini(
  client?: Client,
  timeout = 20000,
  env: NodeJS.ProcessEnv = cliEnv,
  request?: PlanRequest,
  profileHome?: string,
  signal = request?.signal,
): Promise<WindowInfo[]> {
  signal?.throwIfAborted()
  const slotId = profileHome ? profileLocation('gemini', profileHome).id : 'default'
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
    if (profileHome) {
      isolated.HOME = isolated.USERPROFILE = profileHome
      isolated.APPDATA = join(profileHome, 'AppData', 'Roaming')
      isolated.LOCALAPPDATA = join(profileHome, 'AppData', 'Local')
    }
    const run = (help: boolean) =>
      new Promise<{ out: string; err: string }>((resolve, reject) => {
        signal?.throwIfAborted()
        if (profileHome) profileLocation('gemini', profileHome)
        const remaining = deadline - Date.now()
        if (remaining <= 0) return reject(Error(geminiErrors.timeout))
        const child = execFile(
          tool.file,
          [
            ...(tool.args ?? []),
            ...(help ? ['--help'] : [...(profileHome ? ['--no-server'] : []), 'usage', '--json']),
          ],
          {
            cwd,
            env: isolated,
            shell: false,
            signal,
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
            if (help) return reject(Error(geminiErrors.version))
            if (typeof error.code === 'number' && error.code > 0 && signedOut(out, err))
              return reject(new SignedOut(geminiErrors.login))
            reject(Error(diagnostic((err + '\n' + out).trim(), geminiErrors.format)))
          },
        )
        child.stdin?.end()
      })
    // Older clients might interpret "usage" as a prompt. Verify the exact
    // subcommand in help (printed on stderr), and re-check after upgrades.
    const identity = await fingerprint(tool)
    if (supported?.identity !== identity || tool.args?.length) {
      const { out, err } = await run(true)
      const help = out + '\n' + err
      if (
        !/^[ \t]*usage[ \t]+Show account quota usage\b/im.test(help) ||
        (await fingerprint(tool)) !== identity
      )
        throw Error(geminiErrors.version)
      const hasIsolation = /^[ \t]*--no-server(?:\s|$)/m.test(help)
      supported = {
        identity,
        isolated: hasIsolation,
        plan: /^[ \t]*--settings(?:\s|=|$)/m.test(help) && hasIsolation,
      }
    }
    const capabilities = supported
    if (profileHome && !capabilities.isolated) throw Error(geminiErrors.version)
    const { out, err } = await run(false)
    let value: unknown
    try {
      value = JSON.parse(out.trim())
    } catch {
      throw Error(diagnostic(err || out, geminiErrors.format))
    }
    const windows = geminiLimits(value, Date.now(), slotId)
    if (!windows.length) {
      if (response.safeParse(value).success) throw Error(geminiErrors.empty)
      throw Error(diagnostic(err || out, geminiErrors.format))
    }
    if (process.platform === 'darwin' && capabilities.plan && request && !request.signal.aborted) {
      // Key by the same binary fingerprint as the help gate. No executable
      // path is written to the ledger, and no extra CLI is run per refresh.
      const version = identity
      const last = request.previous
      const now = Date.now()
      if (
        request.manual ||
        last?.version !== version ||
        now < last.checked ||
        now - last.checked > 86400_000
      ) {
        try {
          if ((await fingerprint(tool)) !== identity || (profileHome && !hasGeminiLogin(profileHome)))
            return windows
          const plan = await probeGeminiPlan(tool, isolated, request.signal)
          if (plan && !unsafeAccountLabel(plan) && /^[\p{L}\p{N} ._+-]{1,40}$/u.test(plan))
            for (const window of windows) window.plan = plan
        } catch {
          // Unavailable PTY, unsupported app or missed status callbacks must
          // never invalidate the verified Gemini limits.
        }
        if (!request.signal.aborted) request.remember({ version, checked: Date.now() })
      }
    }
    return windows
  } finally {
    await rm(cwd, { recursive: true, force: true }).catch(() => {})
  }
}

// An empty HOME must look signed out. A shared keychain, missing flag,
// unexpected output or a hidden prompt timing out all fail closed. In
// particular a successful quota response here belongs to someone else.
export async function canIsolateGemini(
  profileHome: string,
  client?: Client,
  env = cliEnv,
  timeout = 5000,
  signal?: AbortSignal,
) {
  try {
    await readGemini(client, timeout, env, undefined, profileHome, signal)
  } catch (error) {
    return error instanceof SignedOut && !signal?.aborted
  }
  return false
}

// Check only metadata at known login locations. Never open an auth file,
// enumerate a user's HOME or follow a link to a different account.
export function hasGeminiLogin(profileHome: string) {
  profileLocation('gemini', profileHome)
  const root = realpathSync(profileHome)
  const directories = [
    '',
    '.gemini',
    '.gemini/antigravity',
    '.gemini/antigravity-cli',
    '.config/agy',
    'AppData/Roaming/agy',
    'AppData/Local/agy',
  ]
  for (const folder of directories) {
    let path = profileHome
    let safe = true
    for (const part of folder.split('/').filter(Boolean)) {
      path = join(path, part)
      if (!lstatSync(path, { throwIfNoEntry: false })?.isDirectory()) {
        safe = false
        break
      }
    }
    if (!safe || realpathSync(path) !== join(root, folder)) continue
    for (const name of ['oauth_creds.json', 'credentials.json', 'auth.json', 'oauth.json', 'token.json']) {
      const stat = lstatSync(join(path, name), { throwIfNoEntry: false })
      if (stat?.isFile() && stat.nlink === 1 && stat.size > 0) return true
    }
  }
  return false
}
