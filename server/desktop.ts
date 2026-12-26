import { existsSync, lstatSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, join, win32 } from 'node:path'
import { adapters, type Adapter } from '../shared/types'
import type { Store } from './store'

export function sourceDir(key: Adapter, platform = process.platform, home = homedir(), env = process.env) {
  if (platform === 'win32') {
    const root = env.APPDATA || win32.join(home, 'AppData', 'Roaming')
    if (key === 'claudeDesktop') return win32.join(root, 'Claude', 'claude-code-sessions')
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
    'COMSPEC',
    'PATHEXT',
  ])
    if (process.env[k]) cliEnv[k] = process.env[k]
export function cliTool(name: 'codex' | 'claude') {
  const binary = dirs.map((dir) => join(dir, win ? name + '.exe' : name)).find((f) => existsSync(f))
  if (binary) return { file: binary, args: [] as string[] }
  if (win) {
    const entry = name === 'codex' ? '@openai/codex/bin/codex.js' : '@anthropic-ai/claude-code/cli.js'
    const path = join(process.env.APPDATA || join(home, 'AppData', 'Roaming'), 'npm/node_modules', entry)
    if (existsSync(path)) return { file: process.execPath, args: [path] }
  }
}
