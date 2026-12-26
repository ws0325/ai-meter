import { existsSync, lstatSync } from 'node:fs'
import { claudeRoots, drivePath, windowsTool } from './windowsTools'
import { homedir } from 'node:os'
import { delimiter, join, win32 } from 'node:path'
import { adapters, type Adapter } from '../shared/types'
import type { Store } from './store'

export function sourceDir(key: Adapter, platform = process.platform, home = homedir(), env = process.env) {
  if (platform === 'win32') {
    const root = env.APPDATA || win32.join(home, 'AppData', 'Roaming')
    const user = drivePath(env.HOME) ? env.HOME : home
    if (key === 'codex' || key === 'archive') {
      const codex = drivePath(env.CODEX_HOME) ? env.CODEX_HOME : win32.join(user, '.codex')
      return win32.join(codex, key === 'archive' ? 'archived_sessions' : 'sessions')
    }
    if (key === 'claude')
      return win32.join(
        drivePath(env.CLAUDE_CONFIG_DIR) ? env.CLAUDE_CONFIG_DIR : win32.join(user, '.claude'),
        'projects',
      )
    if (key === 'claudeDesktop') {
      const choices = claudeRoots(home, env).map((p) => win32.join(p, 'claude-code-sessions'))
      return choices.find((p) => existsSync(p)) ?? win32.join(root, 'Claude', 'claude-code-sessions')
    }
    if (key === 'orcaClaude') return win32.join(root, 'orca')
    return win32.join(home, adapters[key].path)
  }
  return join(home, adapters[key].path)
}

export const systemName =
  process.platform === 'win32' ? 'Windows' : process.platform === 'darwin' ? 'Mac' : 'Linux'
export function firstScan(s: Store, candidates = () => s.sources()) {
  // Only a pristine desktop profile opts into discovery. Never reconnect
  // something the user disabled on a previous install.
  return s.tx(() => {
    if (s.get('setup-v1', false)) return false
    s.set('setup-v1', true)
    if (s.version() || s.db.prepare("SELECT 1 FROM kv WHERE k LIKE 'src:%' LIMIT 1").get()) return false
    let count = 0
    for (const src of candidates()) {
      if (src.key === 'orcaClaude' || !src.exists) continue
      try {
        if (!lstatSync(src.dir).isDirectory()) continue
        s.set('src:' + src.key, { enabled: true, dir: src.dir })
        count++
      } catch {
        /* Unavailable directories can be connected later. */
      }
    }
    s.set('welcome', true)
    s.set('firstScan', { count })
    return true
  })
}

const home = homedir()
const win = process.platform === 'win32'
const dirs = win
  ? [
      join(home, '.local', 'bin'),
      join(home, '.cargo', 'bin'),
      join(process.env.LOCALAPPDATA || join(home, 'AppData', 'Local'), 'Programs', 'Claude'),
      ...(process.env.PATH || '').split(delimiter).filter((p) => /^[A-Za-z]:[\\/]/.test(p)),
    ]
  : [
      join(home, '.local/bin'),
      '/opt/homebrew/bin',
      '/usr/local/bin',
      '/usr/bin',
      '/bin',
      '/usr/sbin',
      '/sbin',
    ]
export const cliEnv: NodeJS.ProcessEnv = { HOME: home, PATH: dirs.join(delimiter) }
if (win)
  for (const k of [
    'SystemRoot',
    'WINDIR',
    'USERPROFILE',
    'LOCALAPPDATA',
    'APPDATA',
    'TEMP',
    'TMP',
    'USERNAME',
    'ProgramFiles',
    'ProgramFiles(x86)',
    'ProgramW6432',
    'HTTPS_PROXY',
    'HTTP_PROXY',
    'ALL_PROXY',
    'NO_PROXY',
    'COMSPEC',
    'PATHEXT',
  ])
    if (process.env[k]) cliEnv[k] = process.env[k]
if (win)
  for (const k of ['HOME', 'CODEX_HOME', 'CLAUDE_CONFIG_DIR']) {
    const value = process.env[k]
    if (drivePath(value)) cliEnv[k] = value
  }
// A single dashboard read requests Codex twice (active and archived logs).
// Coalesce only that synchronous pass so a manual rescan is always fresh.
const currentTools = new Map<string, ReturnType<typeof windowsTool>['tool']>()
export function cliTool(name: 'codex' | 'claude') {
  if (win) {
    if (!currentTools.has(name)) {
      currentTools.set(name, windowsTool(name).tool)
      queueMicrotask(() => currentTools.delete(name))
    }
    return currentTools.get(name)
  }
  const binary = dirs.map((dir) => join(dir, name)).find((f) => existsSync(f))
  if (binary) return { file: binary, args: [] as string[] }
}
