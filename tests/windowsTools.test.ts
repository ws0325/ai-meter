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
