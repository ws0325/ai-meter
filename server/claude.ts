import { execFile, type ChildProcess } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { homedir, userInfo } from 'node:os'
import { resolve } from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import { profileError, profileLocation, quotaDirectory, windowIdentity, withEmptyProfile } from './profiles'
import type { ClaudeAuth, WindowInfo } from '../shared/types'

import { cliEnv, cliTool, cliCandidates } from './desktop'
import type { CliTool } from './windowsTools'
const home = homedir()
// Only these fixed diagnostics may be stored or sent to the dashboard.
export const claudeErrors = [
  '查看 Claude 额度需要可用的官方命令行',
  '未安装 Claude Code 客户端',
  '无法确认 Claude Code 登录状态',
  '请用 Claude 订阅账号登录官方客户端',
  'QuotaWink 用量查询目录不可用',
  'Claude 查询过于频繁，请稍后再试',
  'Claude 查询超时，请稍后再试',
  'Claude 查询失败，请检查网络及客户端版本',
  'Claude 未返回有效额度和重置时间，请检查官方用量页',
  'Claude 要求确认用量查询目录，请在官方客户端检查后重试',
  'Claude 登录已失效，请重新登录',
  'Claude 无法连接额度服务，请检查网络或代理后重试',
  'Claude 命令行不支持额度查询，请更新官方客户端',
]
const verifiedTools = new WeakMap<ClaudeAuth, CliTool>()
const cli = () => cliTool('claude')
// macOS Claude Code looks up its own login by USER. Apps launched by Finder may lack that variable.
const env = {
  ...cliEnv,
  USER: userInfo().username,
  TERM: 'dumb',
  NO_COLOR: '1',
  LANG: 'en_US.UTF-8',
  TZ: 'UTC',
  DISABLE_AUTOUPDATER: '1',
  DISABLE_TELEMETRY: '1',
}

// execFile's AbortSignal reports AbortError before the process has exited.
// Kill it ourselves so the normal close callback releases the queue permit.
function closeInput(child: ChildProcess, signal?: AbortSignal) {
  child.stdin?.end()
  if (!signal) return
  const cancel = () => child.kill('SIGKILL')
  if (signal.aborted) cancel()
  else {
    signal.addEventListener('abort', cancel, { once: true })
    child.once('close', () => signal.removeEventListener('abort', cancel))
  }
}

function authCommand(
  tool: CliTool,
  action: 'logout' | 'status' | 'json' | 'probe',
  configDir?: string,
  timeout = 6000,
  signal?: AbortSignal,
) {
  signal?.throwIfAborted()
  if ((action === 'logout' || action === 'probe') && !configDir) throw Error(profileError)
  const slot = configDir !== undefined ? profileLocation('claude', configDir) : undefined
  const args = action === 'json' || action === 'probe' ? ['status', '--json'] : [action]
  return new Promise<{ code?: number | string; out: string; err: string }>((resolve) => {
    const child = execFile(
      tool.file,
      [...tool.args, 'auth', ...args],
      {
        cwd: action === 'probe' ? configDir : slot ? quotaDirectory(slot.root, slot.id) : home,
        env: configDir ? { ...env, CLAUDE_CONFIG_DIR: configDir } : env,
        windowsHide: true,
        timeout: Math.min(timeout, 6000),
        killSignal: 'SIGKILL',
        maxBuffer: 65536,
        encoding: 'utf8',
      },
      (error, out, err) => resolve({ code: error ? error.code : 0, out, err }),
    )
    closeInput(child, signal)
  })
}

// Unlike the general CLI diagnostic, isolation must not fall back to text,
// scrape JSON out of an error or try a different executable. Claude may
// return exit code 1 when explicitly reporting a signed-out account.
async function confirmedSignedOut(tool: CliTool, configDir: string, probe = false) {
  const { code, out, err } = await authCommand(tool, probe ? 'probe' : 'json', configDir)
  if (err.trim() || (code !== 0 && code !== 1)) return false
  try {
    return JSON.parse(out)?.loggedIn === false
  } catch {
    return false
  }
}
export async function canIsolateClaude(tool: CliTool | undefined, configDir: string) {
  if (!tool) return false
  profileLocation('claude', configDir)
  if (readdirSync(configDir).length) return false
  return confirmedSignedOut(tool, configDir, true)
}
export async function logoutClaude(tool: CliTool, configDir: string) {
  // Existing accounts may predate the isolation check. The selected CLI
  // can also have changed since sign-in. Verify this exact client now, in
  // the same queue slot. authCommand revalidates the target after the await.
  const { root } = profileLocation('claude', configDir)
  const isolated = await withEmptyProfile(root, 'claude', (_, dir) => canIsolateClaude(tool, dir))
  if (!isolated) return false
  const { code } = await authCommand(tool, 'logout', configDir)
  return code === 0 && confirmedSignedOut(tool, configDir)
}

export function decodeAuth(stdout: string, dir: string): ClaudeAuth {
  const checked = Date.now()
  try {
    const clean = stripVTControlCharacters(stdout).trim()
    const obj = JSON.parse(clean.slice(clean.indexOf('{'), clean.lastIndexOf('}') + 1))
    if (typeof obj?.loggedIn === 'boolean')
      return {
        checked,
        state: obj.loggedIn ? 'signedIn' : 'signedOut',
        method: obj.loggedIn ? (obj.authMethod === 'claude.ai' ? 'claude.ai' : 'other') : undefined,
        ...(obj.loggedIn &&
        typeof obj.subscriptionType === 'string' &&
        /^(pro|max|team|enterprise|ultra|free)$/i.test(obj.subscriptionType)
          ? { plan: obj.subscriptionType.toLowerCase() }
          : {}),
        differentDir:
          typeof obj.projectsDirectory === 'string' && resolve(obj.projectsDirectory) !== resolve(dir),
      }
  } catch {}
  return { state: 'unknown', checked }
}
export async function checkClaude(
  dir: string,
  tools: Iterable<CliTool> = cliCandidates('claude'),
  timeout = 12000,
  configDir?: string,
  signal?: AbortSignal,
): Promise<ClaudeAuth> {
  const deadline = Date.now() + timeout
  let found = false
  for (const path of tools) {
    found = true
    for (const json of [true, false]) {
      signal?.throwIfAborted()
      const remaining = deadline - Date.now()
      if (remaining <= 0) break
      const { code, out, err } = await authCommand(
        path,
        json ? 'json' : 'status',
        configDir,
        remaining,
        signal,
      )
      signal?.throwIfAborted()
      const auth = decodeAuth(code === 0 || code === 1 ? out : '', dir)
      if (auth.state !== 'unknown') {
        verifiedTools.set(auth, path)
        return auth
      }
      if (!/unknown (?:option|argument)|unrecognized (?:option|argument)|unexpected argument/i.test(err))
        break
    }
  }
  return { state: found ? 'unknown' : 'missing', checked: Date.now() }
}

// Match only explicitly dated wall clocks. IANA names can be returned on
// Windows even with TZ=UTC. Reject ambiguous or impossible DST transitions.
function inZone(wall: number, zone: string) {
  if (/^(?:UTC|Etc\/UTC|GMT)$/i.test(zone)) return wall
  const offset = /^(?:UTC|GMT)([+-])(\d{1,2})(?::?(\d\d))?$/i.exec(zone)
  if (offset && +offset[2] <= 14 && +(offset[3] ?? 0) < 60)
    return wall - (offset[1] === '+' ? 1 : -1) * (+offset[2] * 60 + +(offset[3] ?? 0)) * 60000
  if (!/^[a-z_]+(?:\/[a-z0-9_+\-]+){1,2}$/i.test(zone)) return
  try {
    const fmt = new Intl.DateTimeFormat('en-GB', {
      timeZone: zone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
    })
    const render = (ms: number) => {
      const d = Object.fromEntries(fmt.formatToParts(ms).map((x) => [x.type, Number(x.value)]))
      return Date.UTC(d.year, d.month - 1, d.day, d.hour, d.minute)
    }
    const candidates = new Set<number>()
    for (const t of [wall - 86400000, wall, wall + 86400000]) {
      const utc = wall - (render(t) - t)
      if (render(utc) === wall) candidates.add(utc)
    }
    if (candidates.size === 1) return [...candidates][0]
  } catch {
    /* Unknown time zone. */
  }
}
function reportedReset(value: string, now: number) {
  const m =
    /^([a-z]{3}) (\d{1,2})(?:,? (\d{4}))?(?: at |, | )(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*\(([^()]{1,64})\)$/i.exec(
      value,
    )
  if (!m) return
  const month = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ').indexOf(m[1].toLowerCase())
  const day = +m[2],
    hour = +m[4],
    minute = Number(m[5] || 0)
  if (month < 0 || day < 1 || day > 31 || minute > 59 || (m[6] ? hour < 1 || hour > 12 : !m[5] || hour > 23))
    return
  const h = m[6] ? (hour % 12) + (m[6].toLowerCase() === 'pm' ? 12 : 0) : hour
  const year = new Date(now).getUTCFullYear()
  for (const y of m[3] ? [+m[3]] : [year, year + 1, year - 1]) {
    const wall = Date.UTC(y, month, day, h, minute)
    if (new Date(wall).getUTCMonth() !== month || Math.abs(wall - now) > 10 * 86400000) continue
    const reset = inZone(wall, m[7])
    if (reset && reset > now && reset - now < 9 * 86400000) return reset
  }
}

export function claudeLimits(
  stdout: string,
  at = Date.now(),
  plan?: string,
  slotId = 'default',
): WindowInfo[] {
  const records = new Map<string, WindowInfo>()
  const lines = stripVTControlCharacters(stdout)
    .replace(/\r\n?/g, '\n')
    .replace(
      /^(\s*Current (?:session|week(?: \([^\n)]{1,32}\))?)):?[ \t]*\n[ \t█▓▒░▏▎▍▌▋▊▉]+(?=\d)/gim,
      '$1: ',
    )
    .replace(/(% (?:used|left|remaining))[ \t]*\n[ \t]*(?=resets )/gi, '$1 · ')
    .split('\n')
  for (const raw of lines) {
    const line = raw.trim().replace(/\s+/g, ' ')
    const m =
      /^Current (session|week(?: \((all models|sonnet(?: only)?|opus(?: only)?|fable(?: only)?)\))?): (\d+(?:\.\d+)?)% (used|left|remaining) (?:[·•—–-] )?resets (.+)$/i.exec(
        line,
      )
    if (!m || +m[3] > 100) continue
    const reset = reportedReset(m[5], at)
    if (!reset) continue
    const minutes = m[1].toLowerCase() === 'session' ? 300 : 10080
    const detail = m[2]?.toLowerCase().replace(/ only$/, '')
    const model = detail && detail !== 'all models' ? detail[0].toUpperCase() + detail.slice(1) : undefined
    const identity = windowIdentity(slotId, 'account.claude.cli', minutes, model || 'all')
    const percent = m[4].toLowerCase() === 'used' ? +m[3] : Number((100 - Number(m[3])).toFixed(2))
    records.set(identity.id, {
      ...identity,
      platform: 'Claude Code',
      name: model || 'Claude Code',
      minutes,
      reset,
      percent,
      at,
      plan,
      origin: '账号',
    })
  }
  return [...records.values()]
}

// The official CLI owns the session. No provider credentials or project settings enter the helper.
// This is the CLI's built-in local command, with closed stdin and no interactive fallback.
export async function readClaude(
  auth: ClaudeAuth,
  root: string,
  configDir?: string,
  signal?: AbortSignal,
): Promise<WindowInfo[]> {
  signal?.throwIfAborted()
  const path = verifiedTools.get(auth) ?? cli()
  if (!path || auth.state === 'missing')
    throw Error(
      process.platform === 'win32' ? '查看 Claude 额度需要可用的官方命令行' : '未安装 Claude Code 客户端',
    )
  if (auth.state === 'unknown') throw Error('无法确认 Claude Code 登录状态')
  if (auth.state !== 'signedIn' || auth.method !== 'claude.ai')
    throw Error('请用 Claude 订阅账号登录官方客户端')
  const slotId = configDir ? profileLocation('claude', configDir).id : 'default'
  let cwd: string
  try {
    cwd = quotaDirectory(root, slotId)
  } catch {
    throw Error('QuotaWink 用量查询目录不可用')
  }
  return new Promise((done, fail) => {
    const child = execFile(
      path.file,
      [
        ...path.args,
        '--safe-mode',
        '--no-session-persistence',
        '--strict-mcp-config',
        '--setting-sources',
        '',
        '--settings',
        JSON.stringify({ disableAllHooks: true, remoteControlAtStartup: false }),
        '--tools',
        '',
        '--',
        '/usage',
      ],
      {
        cwd,
        env: configDir ? { ...env, CLAUDE_CONFIG_DIR: configDir } : env,
        windowsHide: true,
        timeout: 22000,
        killSignal: 'SIGKILL',
        maxBuffer: 256 * 1024,
        encoding: 'utf8',
      },
      (error, out, err) => {
        const text = stripVTControlCharacters(out + '\n' + err)
        if (
          /do you trust (?:the files|this (?:folder|directory))|trust (?:this|the) (?:folder|directory|workspace)|workspace trust (?:required|prompt)|quick safety check|yes,? i trust/i.test(
            text,
          )
        )
          return fail(Error('Claude 要求确认用量查询目录，请在官方客户端检查后重试'))
        if (/(?:too many requests|rate limit error|status code 429|\b429\b)/i.test(text))
          return fail(Error('Claude 查询过于频繁，请稍后再试'))
        if (/\b401\b|not logged in|please run \/login|unauthorized|authentication required/i.test(text))
          return fail(Error('Claude 登录已失效，请重新登录'))
        if (
          /unknown (?:option|argument|command)|unrecognized (?:option|argument)|unexpected argument/i.test(
            text,
          )
        )
          return fail(Error('Claude 命令行不支持额度查询，请更新官方客户端'))
        if (
          /ECONN|ETIMEDOUT|ENOTFOUND|TLS|certificate|proxy error|unable to connect|network error/i.test(text)
        )
          return fail(Error('Claude 无法连接额度服务，请检查网络或代理后重试'))
        if (error)
          return fail(
            Error(error.killed ? 'Claude 查询超时，请稍后再试' : 'Claude 查询失败，请检查网络及客户端版本'),
          )
        const windows = claudeLimits(out + '\n' + err, Date.now(), auth.plan, slotId)
        if (!windows.length) return fail(Error('Claude 未返回有效额度和重置时间，请检查官方用量页'))
        done(windows)
      },
    )
    closeInput(child, signal)
  })
}
