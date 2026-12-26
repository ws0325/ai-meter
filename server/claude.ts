import { execFile } from 'node:child_process'
import { lstatSync, mkdirSync, realpathSync } from 'node:fs'
import { userInfo } from 'node:os'
import { join, resolve } from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import { hash } from './parse'
import type { ClaudeAuth, WindowInfo } from '../shared/types'

import { cliEnv, cliTool } from './desktop'
const home = cliEnv.HOME!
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
export function decodeAuth(stdout: string, dir: string): ClaudeAuth {
  const checked = Date.now()
  try {
    const obj = JSON.parse(stdout)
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
export async function checkClaude(dir: string): Promise<ClaudeAuth> {
  const path = cli()
  if (!path) return { state: 'missing', checked: Date.now() }
  return new Promise((done) => {
    execFile(
      path.file,
      [...path.args, 'auth', 'status', '--json'],
      { cwd: home, env, windowsHide: true, timeout: 12000, maxBuffer: 65536, encoding: 'utf8' },
      (_err, out) => done(decodeAuth(out, dir)),
    ) // signed-out status may exit with code 1
  })
}

// Request a UTC rendering and parse only explicit calendar dates. Never extend an expired
// report by the window length. A missing year may cross Dec/Jan, never a full year.
function reportedReset(value: string, now: number) {
  const m =
    /^([a-z]{3}) (\d{1,2})(?:,? (\d{4}))? at (\d{1,2})(?::(\d{2}))?\s*(am|pm) \((?:UTC|Etc\/UTC|GMT)\)$/i.exec(
      value,
    )
  if (!m) return
  const month = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ').indexOf(m[1].toLowerCase())
  const day = +m[2],
    hour = +m[4],
    minute = Number(m[5] || 0)
  if (month < 0 || day < 1 || day > 31 || hour < 1 || hour > 12 || minute > 59) return
  const year = new Date(now).getUTCFullYear()
  for (const y of m[3] ? [+m[3]] : [year, year + 1]) {
    const reset = Date.UTC(y, month, day, (hour % 12) + (m[6].toLowerCase() === 'pm' ? 12 : 0), minute)
    if (new Date(reset).getUTCMonth() === month && reset > now && reset - now < 9 * 86400000) return reset
  }
}

export function claudeLimits(stdout: string, at = Date.now(), plan?: string): WindowInfo[] {
  const records = new Map<string, WindowInfo>()
  const lines = stripVTControlCharacters(stdout).split(/\r?\n/)
  for (const raw of lines) {
    const line = raw.trim().replace(/\s+/g, ' ')
    const m =
      /^Current (session|week(?: \((all models|sonnet(?: only)?|opus(?: only)?|fable(?: only)?)\))?): (\d+(?:\.\d+)?)% (used|left|remaining) [·•-] resets (.+)$/i.exec(
        line,
      )
    if (!m || +m[3] > 100) continue
    const reset = reportedReset(m[5], at)
    if (!reset) continue
    const minutes = m[1].toLowerCase() === 'session' ? 300 : 10080
    const detail = m[2]?.toLowerCase().replace(/ only$/, '')
    const model = detail && detail !== 'all models' ? detail[0].toUpperCase() + detail.slice(1) : undefined
    const id = hash('account.claude.cli', minutes, model || 'all')
    const percent = m[4].toLowerCase() === 'used' ? +m[3] : Number((100 - Number(m[3])).toFixed(2))
    records.set(id, {
      id,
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
export async function readClaude(auth: ClaudeAuth, root: string): Promise<WindowInfo[]> {
  const path = cli()
  if (!path || auth.state === 'missing')
    throw Error(
      process.platform === 'win32' ? 'Claude 额度核实需要可用的官方命令行' : '未安装 Claude Code 客户端',
    )
  if (auth.state === 'unknown') throw Error('无法确认 Claude Code 登录状态')
  if (auth.state !== 'signedIn' || auth.method !== 'claude.ai')
    throw Error('请用 Claude 订阅账号登录官方客户端')
  const cwd = join(root, 'Quota')
  try {
    mkdirSync(cwd, { recursive: true, mode: 0o700 })
    const st = lstatSync(cwd)
    if (
      !st.isDirectory() ||
      (process.platform !== 'win32' && (st.uid !== userInfo().uid || (st.mode & 0o077) !== 0)) ||
      realpathSync(cwd) !== join(realpathSync(root), 'Quota')
    )
      throw Error()
  } catch {
    throw Error('Argus AI Usage 用量查询目录不可用')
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
        env,
        windowsHide: true,
        timeout: 22000,
        killSignal: 'SIGKILL',
        maxBuffer: 256 * 1024,
        encoding: 'utf8',
      },
      (error, out, err) => {
        if (/(?:too many requests|rate limit error|status code 429)/i.test(out + '\n' + err))
          return fail(Error('Claude 查询过于频繁，请稍后再试'))
        if (error)
          return fail(
            Error(error.killed ? 'Claude 查询超时，请稍后再试' : 'Claude 查询失败，请检查网络及客户端版本'),
          )
        const windows = claudeLimits(out, Date.now(), auth.plan)
        if (!windows.length) return fail(Error('Claude 未返回有效额度和重置时间，请检查官方用量页'))
        done(windows)
      },
    )
    child.stdin?.end()
  })
}
