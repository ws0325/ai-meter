import { existsSync, readdirSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { win32 as path } from 'node:path'

type Provider = 'codex' | 'claude'
type FileSystem = { file: (f: string) => boolean; entries: (f: string) => string[] }
const disk: FileSystem = {
  file(f) {
    try {
      return existsSync(f) && statSync(f).isFile()
    } catch {
      return false
    }
  },
  entries(f) {
    try {
      return readdirSync(f)
    } catch {
      return []
    }
  },
}

export function claudeRoots(home = homedir(), env = process.env) {
  const local = env.LOCALAPPDATA || path.join(home, 'AppData', 'Local')
  return [
    path.join(local, 'Packages', 'Claude_pzs8sxrjxfjjc', 'LocalCache', 'Roaming', 'Claude'),
    path.join(env.APPDATA || path.join(home, 'AppData', 'Roaming'), 'Claude'),
  ]
}

// Desktop GUI applications and the command-line helpers they may ship are
// separate. Never run the desktop executable with CLI switches.
export function windowsTool(provider: Provider, home = homedir(), env = process.env, fs: FileSystem = disk) {
  const local = env.LOCALAPPDATA || path.join(home, 'AppData', 'Local')
  const roaming = env.APPDATA || path.join(home, 'AppData', 'Roaming')
  // A 32-bit host on a 64-bit OS sees a redirected ProgramFiles directory.
  const programs = [
    ...new Set(
      [env.ProgramW6432, env.ProgramFiles || 'C:\\Program Files', env['ProgramFiles(x86)']].filter(
        (p): p is string => !!p && /^[a-z]:[\\/]/i.test(p),
      ),
    ),
  ]
  const claude = provider === 'claude'
  const name = claude ? 'Claude' : 'Codex'
  const pkg = claude ? env.ARGUS_CLAUDE_PACKAGE : env.ARGUS_CODEX_PACKAGE
  const appRoots = [
    path.join(local, 'Programs', name),
    path.join(local, name),
    ...programs.map((root) => path.join(root, name)),
  ]
  if (pkg) appRoots.unshift(path.join(pkg, 'app'))
  const versions = (root: string, rx: RegExp) =>
    fs
      .entries(root)
      .filter((n) => rx.test(n))
      .sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))
      .slice(0, 5)
  const gui = appRoots.flatMap((root) => [
    root,
    ...versions(root, /^app-\d+(?:\.\d+){1,4}$/).map((n) => path.join(root, n)),
  ])
  const roots = claudeRoots(home, env)
  const bundled = claude
    ? roots.flatMap((root) => {
        const cache = path.join(root, 'claude-code')
        return versions(cache, /^\d+(?:\.\d+){1,4}$/).map((n) => path.join(cache, n, 'claude.exe'))
      })
    : []
  const desktop = !!pkg || gui.some((p) => fs.file(path.join(p, name + '.exe'))) || bundled.some(fs.file)
  const exe = provider + '.exe'
  const cliDirs = [
    path.join(home, '.local', 'bin'),
    path.join(home, '.cargo', 'bin'),
    path.join(home, '.' + provider, 'bin'),
    path.join(local, 'Microsoft', 'WinGet', 'Links'),
    path.join(local, 'Microsoft', 'WindowsApps'),
    path.join(local, 'Programs', name, 'bin'),
    path.join(local, 'OpenAI', 'Codex', 'bin'),
    path.join(local, 'Programs', name + (claude ? ' Code' : ' CLI')),
    ...programs.flatMap((root) => [
      path.join(root, name, 'bin'),
      path.join(root, name + (claude ? ' Code' : ' CLI')),
    ]),
    ...(env.PATH || '')
      .split(';')
      .map((s) => s.trim().replace(/^"|"$/g, ''))
      .filter((dir) => /^[A-Za-z]:[\\/]/.test(dir)),
  ]
  const packages = path.join(local, 'Microsoft', 'WinGet', 'Packages')
  const winget = versions(packages, claude ? /^Anthropic\.ClaudeCode_[\w.-]+$/i : /^OpenAI\.Codex_[\w.-]+$/i)
  const blocked = new Set(gui.map((p) => path.join(p, exe).toLowerCase()))
  const standalones = [
    ...cliDirs.map((p) => path.join(p, exe)),
    ...winget.map((p) => path.join(packages, p, exe)),
  ]
  const file = standalones.find((f) => !blocked.has(f.toLowerCase()) && fs.file(f))
  if (file) return { desktop, tool: { file, args: [] as string[] }, source: 'cli' }
  const js = path.join(
    roaming,
    'npm',
    'node_modules',
    claude ? '@anthropic-ai/claude-code/cli.js' : '@openai/codex/bin/codex.js',
  )
  if (fs.file(js)) return { desktop, tool: { file: process.execPath, args: [js] }, source: 'npm' }
  for (const dir of gui)
    bundled.push(path.join(dir, 'resources', exe), path.join(dir, 'resources', 'bin', exe))
  const helper = bundled.find(fs.file)
  return helper
    ? { desktop: true, tool: { file: helper, args: [] as string[] }, source: 'bundled' }
    : { desktop, tool: undefined, source: 'none' }
}
