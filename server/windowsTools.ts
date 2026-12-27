import { readdirSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { win32 as path } from 'node:path'

type Provider = 'codex' | 'claude'
type FileSystem = {
  file: (f: string) => boolean
  entries: (f: string) => string[]
  modified?: (f: string) => number
}
const disk: FileSystem = {
  file(f) {
    try {
      const entry = statSync(f)
      return entry.isFile() && entry.size > 0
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
  modified(f) {
    try {
      return statSync(f).mtimeMs
    } catch {
      return 0
    }
  },
}

export function drivePath(p?: string): p is string {
  return !!p && /^[a-z]:[\\/]/i.test(p)
}
export function claudeRoots(home = homedir(), env = process.env) {
  const local = env.LOCALAPPDATA || path.join(home, 'AppData', 'Local')
  const families = ['Claude_pzs8sxrjxfjjc', 'AnthropicPBC.Claude_fnn82j28hfe8t']
  // Desktop 3.x moved its runtime and session indexes out of the MSIX cache.
  return [
    ...families.map((id) => path.join(local, 'Claude-Data', id.toLowerCase())),
    path.join(local, 'Claude-Data'),
    ...families.map((id) => path.join(local, 'Packages', id, 'LocalCache', 'Roaming', 'Claude')),
    path.join(env.APPDATA || path.join(home, 'AppData', 'Roaming'), 'Claude'),
  ]
}

// Desktop GUI applications and the command-line helpers they may ship are
// separate. Never run the desktop executable with CLI switches.
export function windowsTool(
  provider: Provider,
  home = homedir(),
  env = process.env,
  fs: FileSystem = disk,
  preferStandalone = false,
) {
  const local = env.LOCALAPPDATA || path.join(home, 'AppData', 'Local')
  const roaming = env.APPDATA || path.join(home, 'AppData', 'Roaming')
  const programs = [
    ...new Set(
      [env.ProgramW6432, env.ProgramFiles || 'C:\\Program Files', env['ProgramFiles(x86)']].filter(drivePath),
    ),
  ]
  const claude = provider === 'claude'
  const name = claude ? 'Claude' : 'Codex'
  const pkg = claude ? env.ARGUS_CLAUDE_PACKAGE : env.ARGUS_CODEX_PACKAGE
  const appRoots = [
    path.join(local, 'Programs', name),
    path.join(local, name),
    claude ? path.join(local, 'AnthropicClaude') : path.join(local, 'OpenAI', 'Codex'),
    ...programs.map((root) => path.join(root, name)),
  ]
  if (drivePath(pkg)) appRoots.unshift(path.join(pkg, 'app'), pkg)
  const versions = (root: string, rx: RegExp) =>
    [...new Set(fs.entries(root).filter((n) => rx.test(n)))]
      .sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))
      .slice(0, 5)
  const gui = appRoots.flatMap((root) => [
    root,
    ...versions(root, /^app-\d+(?:\.\d+){1,4}$/).map((n) => path.join(root, n)),
  ])
  const exe = provider + '.exe'
  const helper = (file: string) => ({ file, args: [] as string[] })
  const desktop = !!pkg || gui.some((p) => fs.file(path.join(p, name + '.exe')))
  const toolHome = drivePath(env.HOME) ? env.HOME : home
  const codex = drivePath(env.CODEX_HOME) ? env.CODEX_HOME : path.join(toolHome, '.codex')
  const packages = path.join(codex, 'packages')
  const winApps = path.join(local, 'Microsoft', 'WindowsApps')
  const cliDirs = [
    ...[...new Set([home, toolHome])].flatMap((p) => [
      path.join(p, '.local', 'bin'),
      path.join(p, '.cargo', 'bin'),
      path.join(p, '.' + provider, 'bin'),
    ]),
    ...(claude ? [] : [path.join(codex, 'bin'), path.join(packages, 'standalone', 'current', 'bin')]),
    path.join(local, 'Microsoft', 'WinGet', 'Links'),
    path.join(local, 'Programs', name, 'bin'),
    path.join(local, 'Programs', name + (claude ? ' Code' : ' CLI')),
    ...programs.flatMap((root) => [
      path.join(root, name, 'bin'),
      path.join(root, name + (claude ? ' Code' : ' CLI')),
    ]),
    ...(env.PATH || '')
      .split(';')
      .map((s) => s.trim().replace(/^"|"$/g, ''))
      .filter(drivePath),
  ]
  // App execution aliases can open the Electron GUI instead of a login
  // command, even when MSIX discovery did not return a package root.
  const blocked = new Set(gui.map((p) => path.join(p, exe).toLowerCase()))
  const allowed = (f: string) =>
    !blocked.has(f.toLowerCase()) &&
    !/\\app-\d+(?:\.\d+){1,4}\\(?:codex|claude)\.exe$/i.test(f) &&
    !f.toLowerCase().startsWith(winApps.toLowerCase() + '\\') &&
    !/\\WindowsApps\\(?:OpenAI\.Codex|Claude|AnthropicPBC\.Claude)_[^\\]+\\(?:app\\)?(?:codex|claude)\.exe$/i.test(
      f,
    )
  if (!claude && drivePath(env.CODEX_CLI_PATH) && path.basename(env.CODEX_CLI_PATH).toLowerCase() === exe) {
    const explicit = path.normalize(env.CODEX_CLI_PATH)
    if (
      allowed(explicit) &&
      fs.file(explicit) &&
      !fs.file(path.join(path.dirname(explicit), 'resources', 'app.asar'))
    )
      return { desktop, tool: helper(explicit), source: 'cli' }
  }
  // Current desktop versions use content-addressed binary directories. Probe
  // only the documented shapes, never recurse through user data or run a GUI.
  const hashed = (root: string) =>
    fs
      .entries(root)
      .filter((n) => /^[a-f0-9]{8,64}$/i.test(n))
      .slice(0, 64)
      .map((n) => path.join(root, n, exe))
      .filter(fs.file)
      .map((file) => ({ file, mtime: fs.modified?.(file) ?? 0 }))
      .sort((a, b) => b.mtime - a.mtime)[0]?.file
  let bundled: string | undefined
  if (claude) {
    const caches = claudeRoots(home, env).map((p) => path.join(p, 'claude-code'))
    const builds = caches
      .flatMap((root) => versions(root, /^\d+(?:\.\d+){1,4}$/).map((version) => ({ root, version })))
      .sort((a, b) => b.version.localeCompare(a.version, 'en', { numeric: true }))
    for (const { root, version } of builds) {
      const dir = path.join(root, version)
      bundled = hashed(dir) ?? [path.join(dir, exe)].find(fs.file)
      if (bundled) break
    }
  } else {
    const bin = path.join(local, 'OpenAI', 'Codex', 'bin')
    bundled = hashed(bin) ?? [path.join(bin, exe)].find(fs.file)
  }
  bundled ??= gui
    .flatMap((p) => [path.join(p, 'resources', exe), path.join(p, 'resources', 'bin', exe)])
    .find(fs.file)
  if (bundled && !preferStandalone) return { desktop: true, tool: helper(bundled), source: 'bundled' }
  if (!claude) {
    const daemon = path.join(packages, 'app-server-daemon')
    const releases = path.join(daemon, 'releases')
    const dirs = [
      path.join(daemon, 'current'),
      ...versions(releases, /^\d+\.\d+\.\d+(?:-[\w.]+)*-(?:x86_64|aarch64)-pc-windows-msvc$/i).map((n) =>
        path.join(releases, n),
      ),
    ]
    const runtime = dirs.map((p) => path.join(p, 'bin', exe)).find(fs.file)
    if (runtime && !preferStandalone) return { desktop, tool: helper(runtime), source: 'bundled' }
    bundled ??= runtime
  }

  const standalones = [...new Set(cliDirs.map((p) => path.join(p, exe)))]
  const wingetRoots = [
    path.join(local, 'Microsoft', 'WinGet', 'Packages'),
    ...programs.map((p) => path.join(p, 'WinGet', 'Packages')),
  ]
  for (const root of wingetRoots) {
    for (const p of versions(
      root,
      claude ? /^Anthropic\.ClaudeCode_[\w.-]+$/i : /^OpenAI\.Codex_[\w.-]+$/i,
    )) {
      standalones.push(path.join(root, p, exe))
      if (!claude)
        for (const arch of ['x86_64', 'aarch64'])
          standalones.push(path.join(root, p, 'codex-' + arch + '-pc-windows-msvc.exe'))
    }
  }
  const file = standalones.find(
    (f) => allowed(f) && fs.file(f) && !fs.file(path.join(path.dirname(f), 'resources', 'app.asar')),
  )
  if (file) return { desktop, tool: helper(file), source: 'cli' }

  // New Claude npm releases install a native executable. Retain the JS
  // launcher for legacy versions and Codex without invoking a shell shim.
  const prefixes = [
    ...new Set(
      [
        env.NPM_CONFIG_PREFIX,
        path.join(roaming, 'npm'),
        ...programs.map((root) => path.join(root, 'nodejs')),
      ].filter(drivePath),
    ),
  ]
  for (const prefix of prefixes) {
    const npm = path.join(prefix, 'node_modules', claude ? '@anthropic-ai/claude-code' : '@openai/codex')
    const native = path.join(npm, 'bin', exe)
    if (claude && fs.file(native)) return { desktop, tool: helper(native), source: 'npm' }
    const js = path.join(npm, claude ? 'cli.js' : 'bin/codex.js')
    if (fs.file(js)) return { desktop, tool: { file: process.execPath, args: [js] }, source: 'npm' }
  }

  if (bundled) return { desktop: true, tool: helper(bundled), source: 'bundled' }
  return { desktop, tool: undefined, source: 'none' }
}

export type CliTool = { file: string; args: string[] }
// Only look for fallbacks after the selected installation cannot run. Prefer
// a separate installation over iterating an entire cache of obsolete builds.
export function* windowsCandidates(
  provider: Provider,
  home = homedir(),
  env = process.env,
  fs: FileSystem = disk,
): Generator<CliTool> {
  const failed = new Set<string>()
  for (let attempt = 0; attempt < 4; attempt++) {
    const result = windowsTool(
      provider,
      home,
      env,
      {
        ...fs,
        file: (f) => !failed.has(f.toLowerCase()) && fs.file(f),
      },
      attempt === 1,
    )
    const current = result.tool
    if (!current) return
    failed.add((current.args[0] ?? current.file).toLowerCase())
    yield current
  }
}
