import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { stageDashboard } from '../scripts/windows-assets.ts'

const files = [
  'index-CL5JwIA4.js',
  'rolldown-runtime-Dl_DZoUm.js',
  'ui-runtime-CWB_KPuT.js',
  'translations-DOi4y7jS.js',
  'index-DR1e6z1e.css',
  'antigravity-color-DgAQAdn3.svg',
].sort()

function fixture(t: TestContext) {
  const stage = mkdtempSync(join(tmpdir(), 'windows assets-'))
  t.after(() => rmSync(stage, { recursive: true, force: true }))
  const dist = join(stage, 'dist')
  const assets = join(dist, 'assets')
  mkdirSync(assets, { recursive: true })
  for (const name of files) writeFileSync(join(assets, name), name)
  // The first href is a preload. The SVG is only referenced by JavaScript.
  writeFileSync(
    join(dist, 'index.html'),
    [
      '<script src="/assets/index-CL5JwIA4.js"></script>',
      '<link rel="modulepreload" href="/assets/rolldown-runtime-Dl_DZoUm.js">',
      '<link rel="stylesheet" href="/assets/index-DR1e6z1e.css">',
    ].join('\n'),
  )
  for (const name of ['mark.svg', 'server.mjs', 'unrelated.txt']) writeFileSync(join(dist, name), name)
  return { stage, dist, assets }
}

test('Windows setup, rollback and uninstall use every shipped asset, independent of HTML order', (t) => {
  const { stage, dist } = fixture(t)
  stageDashboard(dist, stage)
  const out = join(stage, 'common', 'dist')
  assert.deepEqual(readdirSync(out).sort(), ['assets', 'assets.list', 'index.html', 'mark.svg', 'server.mjs'])
  assert.deepEqual(readdirSync(join(out, 'assets')).sort(), files)
  assert.deepEqual(
    readFileSync(join(out, 'assets.list'), 'utf8').trim().split(/\r?\n/),
    files.map((name) => '"/assets/' + name + '"'),
  )
  const macro = readFileSync(join(stage, 'assets.nsh'), 'utf8')
  assert.deepEqual(macro.trim().split('\n'), [
    '!macro RemoveBuildAssets DIR',
    ...files.map((name) => '  Delete "${DIR}\\dist\\assets\\' + name + '"'),
    '!macroend',
  ])
  const setup = readFileSync('windows/setup.nsi', 'utf8')
  assert.doesNotMatch(setup, /RMDir\s+\/r\b/i)
  assert.match(setup, /Function \.onInstFailed[^]*?!insertmacro RemoveBuildAssets "\$Staged"/)
  assert.match(setup, /Section "Uninstall"[^]*?!insertmacro RemoveBuildAssets "\$INSTDIR"/)
  // The packaging job has NSIS. Also verify the real expanded commands there.
  if (process.env.MAKENSIS) {
    const flag = process.platform === 'win32' ? '/' : '-'
    copyFileSync('windows/setup.nsi', join(stage, 'setup.nsi'))
    const output = execFileSync(
      process.env.MAKENSIS,
      [flag + 'PPO', flag + 'DVERSION=1.2.3', flag + 'DVARIANT=x64', 'setup.nsi'],
      { cwd: stage },
    )
    const expanded = output.toString(output.includes(0) ? 'utf16le' : 'utf8')
    for (const dir of ['$Staged', '$INSTDIR']) {
      const prefix = 'Delete "' + dir + '\\dist\\assets\\'
      const commands = expanded
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line.startsWith(prefix))
      assert.deepEqual(
        commands,
        files.map((name) => prefix + name + '"'),
      )
    }
  }
})

test('Windows setup refuses unexpected filenames, directories and links in the asset list', (t) => {
  const { stage, dist, assets } = fixture(t)
  for (const bad of ['other.js', 'index-1234567.css', '$INSTDIR-12345678.js', 'index-12345678.exe']) {
    const file = join(assets, bad)
    writeFileSync(file, '')
    assert.throws(() => stageDashboard(dist, stage), /Invalid Windows dashboard asset/)
    rmSync(file)
  }
  const subdir = join(assets, 'nested-12345678.js')
  mkdirSync(subdir)
  assert.throws(() => stageDashboard(dist, stage), /Invalid Windows dashboard asset/)
  rmSync(subdir, { recursive: true })
  if (process.platform !== 'win32') {
    symlinkSync(join(dist, 'unrelated.txt'), subdir)
    assert.throws(() => stageDashboard(dist, stage), /Invalid Windows dashboard asset/)
  }
  assert.deepEqual(readdirSync(stage), ['dist'])
})
