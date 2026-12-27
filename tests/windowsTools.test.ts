import test from 'node:test'
import assert from 'node:assert/strict'
import { win32 as path } from 'node:path'
import { claudeRoots, windowsTool } from '../server/windowsTools.js'

const home = 'C:\\Users\\Test User'
const local = path.join(home, 'AppData', 'Local')
function simulate(...files: string[]) {
  return {
    file: (p: string) => files.some((f) => f.toLowerCase() === p.toLowerCase()),
    entries: (p: string) =>
      files.filter((f) => f.startsWith(p + '\\')).map((f) => path.relative(p, f).split('\\')[0]),
  }
}

test('Codex Store desktop and command line tool have separate states', () => {
  const pkg = 'D:\\Program Files\\WindowsApps\\OpenAI.Codex_1'
  const gui = path.join(pkg, 'app', 'Codex.exe')
  const helper = path.join(pkg, 'app', 'resources', 'codex.exe')
  const env = { ARGUS_CODEX_PACKAGE: pkg, PATH: path.dirname(gui) }
  assert.deepEqual(windowsTool('codex', home, env, simulate(gui)), {
    desktop: true,
    tool: undefined,
    source: 'none',
  })
  assert.equal(windowsTool('codex', home, env, simulate(gui, helper)).tool?.file, helper)
})
test('Claude Code uses the newest installed helper in redirected Store data', () => {
  const cache = path.join(claudeRoots(home, {})[0], 'claude-code')
  const older = path.join(cache, '2.1.9', 'claude.exe')
  const recent = path.join(cache, '2.1.108', 'claude.exe')
  assert.equal(windowsTool('claude', home, {}, simulate(older, recent)).tool?.file, recent)
})
test('WinGet, npm and native user installs work outside the inherited PATH', () => {
  const winget = path.join(
    local,
    'Microsoft',
    'WinGet',
    'Packages',
    'OpenAI.Codex_Microsoft.Winget.Source_x',
    'codex.exe',
  )
  const js = path.join(
    home,
    'AppData',
    'Roaming',
    'npm',
    'node_modules',
    '@openai',
    'codex',
    'bin',
    'codex.js',
  )
  const claude = path.join(home, '.local', 'bin', 'claude.exe')
  assert.equal(windowsTool('codex', home, {}, simulate(winget)).tool?.file, winget)
  assert.deepEqual(windowsTool('codex', home, {}, simulate(js)).tool?.args, [js])
  assert.equal(windowsTool('claude', home, {}, simulate(claude)).tool?.file, claude)
})

test('Windows detects both program directories without invoking the desktop app as a CLI', () => {
  const x64 = 'D:\\Program Files'
  const x86 = 'D:\\Program Files (x86)'
  for (const root of [x64, x86]) {
    const env = {
      ProgramFiles: root === x64 ? x86 : x64,
      ProgramW6432: x64,
      'ProgramFiles(x86)': x86,
      PATH: path.join(root, 'Codex'),
    }
    const desktop = path.join(root, 'Codex', 'Codex.exe')
    const cli = path.join(root, 'Codex', 'resources', 'bin', 'codex.exe')
    const claude = path.join(root, 'Claude Code', 'claude.exe')
    assert.deepEqual(windowsTool('codex', home, env, simulate(desktop)), {
      desktop: true,
      source: 'none',
      tool: undefined,
    })
    assert.equal(windowsTool('codex', home, env, simulate(desktop, cli)).tool?.file, cli)
    assert.equal(windowsTool('claude', home, env, simulate(claude)).tool?.file, claude)
  }
})

test('Claude Desktop Code 识别新旧商店路径与版本号下的哈希目录，优先可用的最新版本', () => {
  const current = path.join(local, 'Claude-Data', 'claude_pzs8sxrjxfjjc', 'claude-code')
  const old = path.join(
    local,
    'Packages',
    'Claude_pzs8sxrjxfjjc',
    'LocalCache',
    'Roaming',
    'Claude',
    'claude-code',
  )
  const stale = path.join(old, '2.1.295', '2471eefa88cb', 'claude.exe')
  const active = path.join(current, '2.1.330', '9424831ad51c', 'claude.exe')
  const pending = path.join(current, '2.1.331', 'f054002c13cc', '.payload')
  const unrelated = path.join(current, '2.1.400', 'other', 'claude.exe')
  const app = path.join(local, 'AnthropicClaude', 'app-3.1623.0', 'Claude.exe')
  const env = { PATH: path.dirname(app) }
  for (const [files, want] of [
    [[stale], stale],
    [[stale, pending, active, unrelated], active],
  ] as const) {
    assert.deepEqual(windowsTool('claude', home, env, simulate(app, ...files)), {
      desktop: true,
      source: 'bundled',
      tool: { file: want, args: [] },
    })
  }
  assert.equal(windowsTool('claude', home, env, simulate(app, pending, unrelated)).source, 'none')
})

test('Codex 桌面已迁移运行时、商店资源及 WindowsApps GUI 别名分离', () => {
  const pkg = 'D:\\Program Files\\WindowsApps\\OpenAI.Codex_26'
  const dir = path.join(local, 'OpenAI', 'Codex', 'bin')
  const old = path.join(dir, 'fd16f3060099', 'codex.exe')
  const active = path.join(dir, '19d5c0940511', 'codex.exe')
  const alias = path.join(local, 'Microsoft', 'WindowsApps', 'codex.exe')
  const env = { ARGUS_CODEX_PACKAGE: pkg, PATH: path.dirname(alias) }
  const fs = { ...simulate(alias, old, active), modified: (p: string) => (p === active ? 60 : 20) }
  assert.deepEqual(windowsTool('codex', home, env, fs), {
    desktop: true,
    source: 'bundled',
    tool: { file: active, args: [] },
  })
  const resources = path.join(pkg, 'resources', 'codex.exe')
  assert.equal(windowsTool('codex', home, env, simulate(resources, alias)).tool?.file, resources)
  assert.equal(windowsTool('codex', home, env, simulate(alias)).source, 'none')
})

test('Codex 支持独立安装与桌面 daemon 版本目录，拒绝非本地重定向', () => {
  const root = 'D:\\AI Data\\Codex'
  for (const f of [
    path.join(root, 'packages', 'standalone', 'current', 'bin', 'codex.exe'),
    path.join(
      root,
      'packages',
      'app-server-daemon',
      'releases',
      '0.163.0-x86_64-pc-windows-msvc',
      'bin',
      'codex.exe',
    ),
    path.join(
      root,
      'packages',
      'app-server-daemon',
      'releases',
      '0.180.0-alpha.1-aarch64-pc-windows-msvc',
      'bin',
      'codex.exe',
    ),
  ])
    assert.equal(windowsTool('codex', home, { CODEX_HOME: root }, simulate(f)).tool?.file, f)
  const explicit = path.join(root, 'custom', 'codex.exe')
  assert.equal(
    windowsTool('codex', home, { CODEX_CLI_PATH: explicit }, simulate(explicit)).tool?.file,
    explicit,
  )
  const unc = '\\\\server\\tools\\codex.exe'
  assert.equal(
    windowsTool('codex', home, { CODEX_CLI_PATH: unc, PATH: path.dirname(unc) }, simulate(unc)).source,
    'none',
  )
})

test('Claude npm 原生包、自定义 npm 前缀及 WinGet 原始架构名无需编辑 PATH', () => {
  const prefix = 'D:\\Node global'
  const binary = path.join(prefix, 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe')
  const js = path.join(prefix, 'node_modules', '@openai', 'codex', 'bin', 'codex.js')
  const env = { NPM_CONFIG_PREFIX: prefix }
  assert.deepEqual(windowsTool('claude', home, env, simulate(binary)).tool, { file: binary, args: [] })
  assert.deepEqual(windowsTool('codex', home, env, simulate(js)).tool, { file: process.execPath, args: [js] })
  for (const arch of ['x86_64', 'aarch64']) {
    const file = path.join(
      'C:\\Program Files',
      'WinGet',
      'Packages',
      'OpenAI.Codex_Microsoft.Winget.Source_x',
      'codex-' + arch + '-pc-windows-msvc.exe',
    )
    assert.deepEqual(windowsTool('codex', home, {}, simulate(file)).tool, { file, args: [] })
  }
})

test('已安装桌面工具优先于 PATH 上旧包，商店别名和主应用进程不可用作命令行', () => {
  const alias = path.join(local, 'Microsoft', 'WindowsApps', 'codex.exe')
  const pkgAlias = path.join(path.dirname(alias), 'OpenAI.Codex_2p2nqsd0c76g0', 'codex.exe')
  const app = path.join(
    'C:\\Program Files',
    'WindowsApps',
    'OpenAI.Codex_26.0.0_x64__2p2nqsd0c76g0',
    'app',
    'Codex.exe',
  )
  const env = { PATH: [alias, pkgAlias, app].map((f) => path.dirname(f)).join(';') }
  assert.equal(windowsTool('codex', home, env, simulate(alias, pkgAlias, app)).source, 'none')
  const standalone = path.join(home, '.local', 'bin', 'codex.exe')
  const embedded = path.join(local, 'OpenAI', 'Codex', 'bin', '0c1e188e608df446', 'codex.exe')
  assert.equal(
    windowsTool('codex', home, env, simulate(alias, app, standalone, embedded)).tool?.file,
    embedded,
  )
})

test('Windows 用量目录与命令行遵从同一个本地配置根目录，忽略相对路径', async () => {
  const { sourceDir } = await import('../server/desktop.js')
  const env = { CODEX_HOME: 'D:\\Argus Test\\Codex', CLAUDE_CONFIG_DIR: 'E:\\My Claude', HOME: 'D:\\Home' }
  assert.equal(sourceDir('claude', 'win32', home, env), path.join(env.CLAUDE_CONFIG_DIR, 'projects'))
  assert.equal(sourceDir('codex', 'win32', home, env), path.join(env.CODEX_HOME, 'sessions'))
  assert.equal(sourceDir('archive', 'win32', home, env), path.join(env.CODEX_HOME, 'archived_sessions'))
  assert.equal(
    sourceDir('codex', 'win32', home, { ...env, CODEX_HOME: 'relative' }),
    path.join(env.HOME, '.codex', 'sessions'),
  )
})

test('失效的内置工具不会遮蔽独立安装，也不会把其他 Electron 安装当命令行', async () => {
  const { windowsCandidates } = await import('../server/windowsTools.js')
  const cache = path.join(local, 'Claude-Data', 'claude_pzs8sxrjxfjjc', 'claude-code')
  const old = path.join(cache, '2.1.302', 'eeb6f6cfb867', 'claude.exe')
  const older = path.join(cache, '2.1.263', 'claude.exe')
  const active = path.join(home, '.local', 'bin', 'claude.exe')
  const files = simulate(old, older, active)
  assert.deepEqual(
    [...windowsCandidates('claude', home, {}, files)].map((x) => x.file),
    [old, active, older],
  )
  const folder = 'D:\\custom Claude'
  const electron = path.join(folder, 'Claude.exe')
  const asar = path.join(folder, 'resources', 'app.asar')
  assert.deepEqual([...windowsCandidates('claude', home, { PATH: folder }, simulate(electron, asar))], [])
})
