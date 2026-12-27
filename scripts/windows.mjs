import { promisify } from 'node:util'
import { execFile, execFileSync } from 'node:child_process'
import {
  readFileSync,
  existsSync,
  writeFileSync,
  copyFileSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  renameSync,
} from 'node:fs'
import { join, resolve } from 'node:path'
import { embedWindowsIcon } from './windows-icon.mjs'
import { digest, runtime } from './runtimes.mjs'

const win = process.platform === 'win32'
const version = JSON.parse(readFileSync('package.json', 'utf8')).version
const targets = {
  x64: { go: 'amd64', machine: 0x8664 },
  arm64: { go: 'arm64', machine: 0xaa64 },
  x86: { go: '386', machine: 0x014c },
}
const architectures = Object.keys(targets)
const variants = [...architectures, 'Universal']
const requested = process.argv.slice(2)
const outputs = requested.length ? [...new Set(requested)] : variants
for (const v of outputs) if (!variants.includes(v)) throw Error('Expected ' + variants.join(', '))

// makensis itself emits a 32-bit bootstrap. Verify BOTH installed executables,
// not the PE header of the installer, to prevent shipping mixed architectures.
function checkMachine(path, arch) {
  const bytes = readFileSync(path)
  const offset = bytes.readUInt32LE(0x3c)
  if (
    bytes.toString('ascii', 0, 2) !== 'MZ' ||
    bytes.readUInt32LE(offset) !== 0x4550 ||
    bytes.readUInt16LE(offset + 4) !== targets[arch].machine
  )
    throw Error('Wrong machine type: ' + path)
}

mkdirSync('.build', { recursive: true })
mkdirSync('release', { recursive: true })
const stage = mkdtempSync(resolve('.build', 'win-stage-'))
const common = join(stage, 'common')
function go(arch, ...args) {
  const env = { ...process.env, GOOS: 'windows', GOARCH: targets[arch].go, CGO_ENABLED: '0' }
  return execFileSync('go', args, { cwd: 'windows', env, encoding: 'utf8' }).trim()
}
function payload(arch) {
  const dir = join(stage, arch)
  mkdirSync(dir)
  const { base, archive, version: node } = runtime('win-' + arch)
  for (const [src, dest] of [
    ['node.exe', 'node.exe'],
    ['LICENSE', 'Node-LICENSE.txt'],
  ]) {
    const buf = execFileSync(
      win ? 'tar.exe' : 'unzip',
      win ? ['-xOf', archive, base + '/' + src] : ['-p', archive, base + '/' + src],
      { maxBuffer: 160 * 1024 * 1024 },
    )
    writeFileSync(join(dir, dest), buf)
  }
  go(arch, 'vet', './...')
  go(
    arch,
    'build',
    '-mod=readonly',
    '-trimpath',
    '-buildvcs=false',
    '-ldflags=-H windowsgui -s -w -X main.releaseVersion=' + version,
    '-o',
    join(dir, 'Argus AI Usage.exe'),
    '.',
  )
  const desktop = join(dir, 'Argus AI Usage.exe')
  writeFileSync(desktop, embedWindowsIcon(readFileSync(desktop), readFileSync(join(common, 'app.ico'))))
  for (const exe of ['Argus AI Usage.exe', 'node.exe']) checkMachine(join(dir, exe), arch)
  let notices = readFileSync('docs/THIRD_PARTY.md', 'utf8')
    .replace(/macOS 应用内含 Node\.js [\d.]+，/, 'Windows ' + arch + ' 应用内含 Node.js ' + node + '，')
    .replace('Contents/Resources/', '')
  for (const mod of [
    'fyne.io/systray',
    'golang.org/x/sys',
    'github.com/wailsapp/go-webview2',
    'github.com/jchv/go-winloader',
  ]) {
    const moduleDir = go(arch, 'list', '-m', '-f', '{{.Dir}}', mod)
    notices +=
      '\n\n## ' +
      go(arch, 'list', '-m', mod) +
      '\n\n' +
      readFileSync(join(moduleDir, mod.endsWith('/go-winloader') ? 'LICENSE.md' : 'LICENSE'), 'utf8')
    if (mod.endsWith('/go-webview2'))
      notices += '\n\n' + readFileSync(join(moduleDir, 'webviewloader', 'LICENSE'), 'utf8')
  }
  writeFileSync(join(dir, 'THIRD_PARTY.md'), notices)
  console.log('Verified Windows ' + arch + ' tray and Node.js ' + node)
}
try {
  const installer = 'MicrosoftEdgeWebview2Setup.exe'
  const cached = resolve('.build', 'runtimes', installer)
  const sha = '63e5bf691a7ef836950a28ab98dca63a0572bdadabe15a69588e61cf7f1812a1'
  if (!existsSync(cached) || digest(cached) !== sha) {
    mkdirSync('.build/runtimes', { recursive: true })
    execFileSync(win ? 'curl.exe' : 'curl', [
      '--fail',
      '--location',
      '--retry',
      '3',
      '--proto',
      '=https',
      '--proto-redir',
      '=https',
      '-o',
      cached,
      'https://msedge.sf.dl.delivery.mp.microsoft.com/filestreamingservice/files/63f5c9e2-3ccf-47c3-88cc-36a62477a1c5/MicrosoftEdgeWebview2Setup.exe',
    ])
  }
  if (digest(cached) !== sha) throw Error('WebView2 bootstrapper digest mismatch')
  copyFileSync(cached, join(stage, installer))
  cpSync('dist', join(common, 'dist'), { recursive: true })
  copyFileSync('LICENSE', join(common, 'LICENSE.txt'))
  copyFileSync('i18n/catalog.json', join(common, 'catalog.json'))
  copyFileSync('windows/app.ico', join(common, 'app.ico'))
  copyFileSync('windows/setup.nsi', join(stage, 'setup.nsi'))
  go('x64', 'mod', 'download')
  go('x64', 'mod', 'verify')
  for (const arch of outputs.includes('Universal') ? architectures : outputs) payload(arch)
  const flag = win ? '/' : '-'
  await Promise.all(
    outputs.map(async (variant) => {
      await promisify(execFile)(
        process.env.MAKENSIS || 'makensis',
        [
          flag + 'V2',
          ...(process.env.ARGUS_QUICK_PACK === '1' ? [flag + 'DQUICK=1'] : []),
          flag + 'DVERSION=' + version,
          flag + 'DVARIANT=' + variant,
          'setup.nsi',
        ],
        { cwd: stage },
      )
      const out = resolve('release', 'Argus-AI-Usage-' + version + '-Windows-' + variant + '.exe')
      renameSync(join(stage, 'ArgusAIUsage-' + variant + '.exe'), out)
      console.log('Windows ' + variant + ' SHA256', digest(out))
    }),
  )
} finally {
  rmSync(stage, { recursive: true, force: true })
}
