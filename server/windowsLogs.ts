import { lstatSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, join, normalize } from 'node:path'
import { claudeRoots, drivePath } from './windowsTools'
import type { Source } from '../shared/types'

// Keep candidates out of the dashboard payload. Only fixed log locations are
// probed, never a recursive search of AppData, package installs or the profile.
const locations = new WeakMap<Source, string[]>()
export const logRoots = (src: Source) => locations.get(src) ?? [src.dir]
export const discoversLogs = (src: Source) => locations.has(src)
const local = (p?: string): p is string =>
  !!p && isAbsolute(p) && (process.platform === 'win32' ? drivePath(p) : !p.startsWith('//'))
const canonical = (p: string) =>
  normalize(p)
    .replace(/[/\\]+$/, '')
    .toLowerCase()
// Keep missing paths distinct from access errors. Dormant, optional
// installation paths can be ordinary files or junctions. Never follow them.
export function logRootState(p: string) {
  try {
    const info = lstatSync(p, { throwIfNoEntry: false })
    return !info ? 'missing' : info.isDirectory() ? 'directory' : 'invalid'
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    return code === 'ENOENT' || code === 'ENOTDIR' ? 'missing' : 'unreadable'
  }
}
// Like Store installs, these three clients share one switch. A custom
// directory is exclusive. A disabled source must not be auto-connected.
export function antigravitySource(src: Source, disabled: boolean, home = homedir()) {
  const roots = ['antigravity', 'antigravity-cli', 'antigravity-ide'].map((client) =>
    join(home, '.gemini', client, 'conversations'),
  )
  if (!roots.includes(src.dir)) return src
  const found = roots.find((root) => safeConversationDir(root) && logRootState(root) === 'directory')
  if (found) src.dir = found
  src.exists = !!found
  if (!disabled) locations.set(src, roots)
  return src
}

export function safeConversationDir(dir: string) {
  // Include parent components. Checking just conversations/ follows a linked .gemini.
  for (let p = dir; ; p = join(p, '..')) {
    if (logRootState(p) === 'invalid') return false
    if (join(p, '..') === p) return true
  }
}

export function windowsLogSource(src: Source, configured: boolean, home = homedir(), env = process.env) {
  if (configured && !src.enabled) return src
  const key = src.key
  if (!['codex', 'archive', 'claude', 'claudeDesktop'].includes(key)) return src
  const claude = key === 'claude' || key === 'claudeDesktop'
  const name = claude ? '.claude' : '.codex'
  const base = env.LOCALAPPDATA || join(home, 'AppData', 'Local')
  const pkg = join(base, 'Packages', 'OpenAI.Codex_2p2nqsd0c76g0')
  const roaming = env.APPDATA || join(home, 'AppData', 'Roaming')
  const appData = claude
    ? claudeRoots(home, env).map((p) => normalize(p.replaceAll('\\', '/')))
    : [
        join(roaming, 'Codex'),
        join(pkg, 'LocalCache', 'Roaming', 'Codex'),
        join(pkg, 'LocalCache', 'Local', 'Codex'),
        join(pkg, 'LocalState'),
      ]
  const leaf = claude ? 'projects' : key === 'archive' ? 'archived_sessions' : 'sessions'
  const roots =
    key === 'claudeDesktop'
      ? appData.map((p) => join(p, 'claude-code-sessions'))
      : [
          claude ? env.CLAUDE_CONFIG_DIR : env.CODEX_HOME,
          ...(local(env.HOME) ? [join(env.HOME, name)] : []),
          join(home, name),
          ...appData.map((p) => join(p, name)),
          ...appData,
        ]
          .filter(local)
          .map((p) => join(p, leaf))
  const unique = [...new Map(roots.filter(local).map((p) => [canonical(p), p])).values()]
  // Explicit custom folders remain exclusive. Older automatic connections
  // persisted their original default directory, even when a new one appeared.
  if (configured && !unique.some((p) => canonical(p) === canonical(src.dir))) return src
  const found = unique.find((p) => logRootState(p) === 'directory')
  if (found) src.dir = found
  src.exists = !!found
  locations.set(src, unique)
  return src
}
