// Generate the manifest only for the current release and only when both installers are present.
import { readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { digest } from './runtimes.mjs'

const version = JSON.parse(readFileSync('package.json', 'utf8')).version
const files = ['Windows-x64.exe', 'macOS-arm64.dmg'].map((name) => 'Argus-AI-Usage-' + version + '-' + name)
const lines = files.map((name) => {
  const path = join('release', name)
  if (!statSync(path).size) throw Error('Empty package: ' + name)
  return digest(path) + '  ' + name + '\n'
})
const manifest = join('release', 'SHA256SUMS-' + version + '.txt')
writeFileSync(manifest, lines.join(''))
console.log('Verified presence of ' + files.length + ' packages. Wrote ' + manifest)
