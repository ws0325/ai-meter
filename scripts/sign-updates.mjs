// Run on the release Mac. Only Sparkle's tools access the private signing key.
import { execFileSync } from 'node:child_process'
import { createPublicKey, verify } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync, copyFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { digest } from './runtimes.mjs'

const version = JSON.parse(readFileSync('package.json', 'utf8')).version
const extract = (key) =>
  execFileSync('plutil', ['-extract', key, 'raw', 'mac/Info.plist'], { encoding: 'utf8' }).trim()
const build = extract('CFBundleVersion')
const key = extract('SUPublicEDKey')
const id = extract('CFBundleIdentifier')
const base = 'https://github.com/ws0325/argus-ai-usage/releases/download/v' + version + '/'
const prefix = 'Argus-AI-Usage-' + version + '-'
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
  const files = {}
  for (const variant of ['Universal', 'x64', 'arm64', 'x86']) {
    const file = join('release', prefix + 'Windows-' + variant + '.exe')
    const size = statSync(file).size
    if (size < 1e6 || size > 256 * 1024 * 1024) throw Error('Invalid installer: ' + file)
    files[variant] = { size, sha256: digest(file) }
  }
  const data = Buffer.from(JSON.stringify({ product: 'ws0325/argus-ai-usage/windows/v1', version, files }))
  const manifest = join(dir, 'windows.dat')
  writeFileSync(manifest, data)
  const signature = sign(manifest)
  writeFileSync(
    'release/windows.json',
    JSON.stringify({ payload: data.toString('base64'), signature }) + '\n',
  )
  console.log('Signed Windows metadata for all four installers')
  const archive = prefix + 'macOS-Universal.zip'
  const file = join('release', archive)
  const plist = execFileSync('unzip', ['-p', file, 'Argus AI Usage.app/Contents/Info.plist'])
  if (!plist.equals(readFileSync('mac/Info.plist'))) throw Error('Wrong Mac application metadata')
  const xml = join(dir, 'appcast.xml')
  writeFileSync(
    xml,
    `<?xml version="1.0" encoding="utf-8"?>
<rss version="2.0" xmlns:sparkle="http://www.andymatuschak.org/xml-namespaces/sparkle">
  <channel>
    <title>Argus AI Usage</title>
    <sparkle:bundleIdentifier>${id}</sparkle:bundleIdentifier>
    <item>
      <title>Argus AI Usage ${version}</title>
      <pubDate>${new Date().toUTCString()}</pubDate>
      <sparkle:version>${build}</sparkle:version>
      <sparkle:shortVersionString>${version}</sparkle:shortVersionString>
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
  console.log('Signed and verified macOS archive and appcast for build ' + build)
} finally {
  rmSync(dir, { recursive: true, force: true })
}
