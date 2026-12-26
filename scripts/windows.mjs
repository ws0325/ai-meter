import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  readFileSync,
  writeFileSync,
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
} from 'node:fs'
import { join, resolve } from 'node:path'
const win = process.platform === 'win32'
const version = JSON.parse(readFileSync('package.json', 'utf8')).version
const base = 'node-v24.24.0-win-x64'
const expected = '97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc'
const digest = (path) => createHash('sha256').update(readFileSync(path)).digest('hex')
const cache = resolve('.build/win14'),
  archive = join(cache, 'node.zip')
mkdirSync(cache, { recursive: true })
mkdirSync('release', { recursive: true })
if (!existsSync(archive)) {
  execFileSync(win ? 'curl.exe' : 'curl', [
    '-fsSL',
    'https://nodejs.org/dist/v24.24.0/' + base + '.zip',
    '-o',
    archive,
  ])
}
if (digest(archive) !== expected) throw Error('Windows Node.js 压缩包校验失败')
const stage = mkdtempSync(join(cache, 'stage-')),
  payload = join(stage, 'payload')
const env = { ...process.env, GOOS: 'windows', GOARCH: 'amd64', CGO_ENABLED: '0' }
const go = (...args) => execFileSync('go', args, { cwd: 'windows', env, encoding: 'utf8' }).trim()
try {
  cpSync('dist', join(payload, 'dist'), { recursive: true })
  for (const [source, target] of [
    ['node.exe', 'node.exe'],
    ['LICENSE', 'Node-LICENSE.txt'],
  ]) {
    const buf = execFileSync(
      win ? 'tar.exe' : 'unzip',
      win ? ['-xOf', archive, base + '/' + source] : ['-p', archive, base + '/' + source],
      { maxBuffer: 160 * 1024 * 1024 },
    )
    writeFileSync(join(payload, target), buf)
  }
  copyFileSync('windows/app.ico', join(payload, 'app.ico'))
  copyFileSync('windows/setup.nsi', join(stage, 'setup.nsi'))
  go('mod', 'verify')
  go('vet', './...')
  go(
    'build',
    '-mod=readonly',
    '-trimpath',
    '-buildvcs=false',
    '-ldflags=-H windowsgui -s -w',
    '-o',
    join(payload, 'AI Meter.exe'),
    '.',
  )
  let notices = readFileSync('docs/THIRD_PARTY.md', 'utf8')
    .replace('macOS', 'Windows')
    .replace('Contents/Resources/', '')
  for (const mod of ['fyne.io/systray', 'golang.org/x/sys']) {
    const dir = go('list', '-m', '-f', '{{.Dir}}', mod)
    notices += '\n\n## ' + go('list', '-m', mod) + '\n\n' + readFileSync(join(dir, 'LICENSE'), 'utf8')
  }
  writeFileSync(join(payload, 'THIRD_PARTY.md'), notices)
  const prefix = win ? '/' : '-'
  execFileSync(
    process.env.MAKENSIS || 'makensis',
    [prefix + 'V2', prefix + 'DVERSION=' + version, 'setup.nsi'],
    { cwd: stage, stdio: 'inherit' },
  )
  const out = resolve('release', 'AI-Meter-' + version + '-Windows-x64.exe')
  copyFileSync(join(stage, 'AIMeter-x64.exe'), out)
  console.log('Windows x64', out, 'SHA256', digest(out))
} finally {
  rmSync(stage, { recursive: true, force: true })
}
