// Run on the release Mac. Only Sparkle's tools access the private signing key.
import { execFileSync } from 'node:child_process'
import { createPublicKey, verify } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync, copyFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { digest } from './runtimes.mjs'

const version = JSON.parse(readFileSync('package.json', 'utf8')).version
const extract = (key) =>
  execFileSync('plutil', ['-extract', key, 'raw', 'mac/Info.plist'], { encoding: 'utf8' }).trim()
const build = extract('CFBundleVersion')
const key = extract('SUPublicEDKey')
const id = extract('CFBundleIdentifier')
const base = 'https://github.com/ws0325/quotawink/releases/download/v' + version + '/'
const macPrefix = 'QuotaWink-' + version + '-'
// 1.8.x Windows clients construct the installer name themselves.
const windowsPrefix = 'Argus-AI-Usage-' + version + '-'
const account = 'ws0325.argus-ai-usage.mac'
if (
  !/^\d+\.\d+\.\d+$/.test(version) ||
  version !== extract('CFBundleShortVersionString') ||
  !/^\d+$/.test(build) ||
  id !== 'local.aimeter.desktop' ||
  !readFileSync('windows/updates.go', 'utf8').includes('"' + key + '"')
)
  throw Error('Inconsistent update configuration')
const publicKey = createPublicKey({
  key: { kty: 'OKP', crv: 'Ed25519', x: Buffer.from(key, 'base64').toString('base64url') },
  format: 'jwk',
})
const dir = mkdtempSync(join(tmpdir(), 'argus-sign-'))
try {
  execFileSync('bash', ['scripts/sparkle.sh', dir], { stdio: 'inherit' })
  const run = (tool, ...args) =>
    execFileSync(join(dir, 'bin', tool), ['--account', account, ...args], { encoding: 'utf8' }).trim()
  if (run('generate_keys', '-p') !== key) throw Error('Wrong update signing key')
  function sign(path) {
    const signature = run('sign_update', '-p', path)
    if (!verify(null, readFileSync(path), publicKey, Buffer.from(signature, 'base64')))
      throw Error('Signature mismatch for ' + path)
    return signature
  }
  // A Mac-only release carries forward the existing Windows feed unchanged.
  if (!process.argv.includes('--mac-only')) {
    const installer = join('release', windowsPrefix + 'Windows-x64.exe')
    const size = statSync(installer).size
    if (size < 1e6 || size > 256 * 1024 * 1024) throw Error('Invalid installer: ' + installer)
    const files = { x64: { size, sha256: digest(installer) } }
    const data = Buffer.from(JSON.stringify({ product: 'ws0325/argus-ai-usage/windows/v1', version, files }))
    const manifest = join(dir, 'windows.dat')
    writeFileSync(manifest, data)
    const signature = sign(manifest)
    writeFileSync(
      'release/windows.json',
      JSON.stringify({ payload: data.toString('base64'), signature }) + '\n',
    )
    console.log('Signed Windows x64 update metadata')
  }
  const archive = macPrefix + 'macOS-arm64.dmg'
  const file = join('release', archive)
  const mount = join(dir, 'disk')
  mkdirSync(mount)
  execFileSync('hdiutil', ['verify', '-quiet', file])
  execFileSync('hdiutil', [
    'attach',
    '-quiet',
    '-readonly',
    '-nobrowse',
    '-noautoopen',
    '-mountpoint',
    mount,
    file,
  ])
  try {
    const app = join(mount, 'QuotaWink.app')
    const plist = readFileSync(join(app, 'Contents', 'Info.plist'))
    if (!plist.equals(readFileSync('mac/Info.plist'))) throw Error('Wrong Mac application metadata')
    execFileSync('codesign', ['--verify', '--all-architectures', '--deep', '--strict', app])
    for (const binary of ['QuotaWink', 'node']) {
      const machine = execFileSync('lipo', ['-archs', join(app, 'Contents', 'MacOS', binary)], {
        encoding: 'utf8',
      }).trim()
      if (machine !== 'arm64') throw Error('Expected an Apple silicon executable: ' + binary)
    }
  } finally {
    execFileSync('hdiutil', ['detach', '-quiet', mount])
  }
  const xml = join(dir, 'appcast.xml')
  writeFileSync(
    xml,
    `<?xml version="1.0" encoding="utf-8"?>
<rss version="2.0" xmlns:sparkle="http://www.andymatuschak.org/xml-namespaces/sparkle">
  <channel>
    <title>QuotaWink</title>
    <sparkle:bundleIdentifier>${id}</sparkle:bundleIdentifier>
    <item>
      <title>QuotaWink ${version}</title>
      <pubDate>${new Date().toUTCString()}</pubDate>
      <sparkle:version>${build}</sparkle:version>
      <sparkle:shortVersionString>${version}</sparkle:shortVersionString>
      <sparkle:hardwareRequirements>arm64</sparkle:hardwareRequirements>
      <sparkle:minimumSystemVersion>${extract('LSMinimumSystemVersion')}</sparkle:minimumSystemVersion>
      <enclosure url="${base}${archive}" length="${statSync(file).size}" type="application/octet-stream" sparkle:edSignature="${sign(file)}" />
    </item>
  </channel>
</rss>
`,
  )
  run('sign_update', xml)
  run('sign_update', '--verify', xml)
  copyFileSync(xml, 'release/appcast.xml')
  console.log('Signed and verified Apple silicon DMG and appcast for build ' + build)
} finally {
  rmSync(dir, { recursive: true, force: true })
}
