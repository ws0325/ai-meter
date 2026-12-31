// Opt-in only. From the repository root:
//   node website/verify-links.mjs [static-directory] [--checksums]
import { createHash } from 'node:crypto'
import { lstat, readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { windowsDownload, windowsChecksums, release } from './release.mjs'

const repo = 'https://github.com/ws0325/quotawink'
const guides = ['zh-CN', 'en', 'ja', 'ko'].map(lang => `/blob/main/docs/GUIDE.${lang}.md`)
const pages = ['', '/issues', '/releases', '/blob/main/CHANGELOG.md', '/blob/main/LICENSE', ...guides]
const latest = '/releases/latest'
const mac = /^\/releases\/download\/v(\d+\.\d+\.\d+)\/QuotaWink-\1-macOS-arm64\.dmg$/
const usage = 'node website/verify-links.mjs [static-directory] [--checksums]'

class VerificationError extends Error {}
function check(condition, message) {
  if (!condition) throw new VerificationError(message)
}

async function readHTML(file) {
  return (await readFile(file, 'utf8')).replace(/<!--[\s\S]*?-->|<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, '')
}

async function collect(directory, links) {
  check((await lstat(directory)).isDirectory(), 'Expected a static site directory.')
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const file = join(directory, entry.name)
    if (entry.isDirectory()) await collect(file, links)
    if (!/\.html?$/i.test(entry.name)) continue
    check(entry.isFile(), 'Only regular HTML files are allowed in the build.')
    const html = await readHTML(file)
    // Only links that visitors follow. Canonical, hreflang, resources and inline
    // scripts are not outbound links and deployment origins must never be probed.
    for (const [anchor] of html.matchAll(/<a(?=\s)(?:[^"'>]|"[^"]*"|'[^']*')*>/gi)) {
      const match = /\shref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(anchor)
      if (!match) continue
      const value = (match[1] ?? match[2] ?? match[3]).trim()
      // HTML decodes entities and URL parsers strip tabs/newlines. Reject ambiguous
      // spellings before classifying a URL as local or scheduling any HTTP requests.
      check(!/[\t\r\n\0]|&(?:#|[a-z][a-z0-9]*;)/i.test(value), 'Unexpected encoding in a link.')
      if (!/^(?:[a-z][\w+.-]*:|[/\\]{2})/i.test(value)) continue
      const target = value.split('#', 1)[0]
      check(target === repo || target.startsWith(repo + '/'), 'Refused an external origin or repository.')
      links.add(target.slice(repo.length))
    }
  }
}

function plan(links) {
  const packages = [...links].filter(path => mac.test(path))
  check(packages.length === 1, 'Expected one distinct versioned Apple silicon DMG in the site HTML.')
  const dmg = packages[0]
  const version = mac.exec(dmg)[1]
  const tag = `/releases/tag/v${version}`
  const manifest = `/releases/download/v${version}/SHA256SUMS-${version}.txt`
  const assets = new Set([dmg, manifest])
  const allowed = new Set([...pages, tag, latest])
  const windowsAsset = windowsDownload.slice(repo.length)
  const windowsManifest = '/releases/download/v' + release.windows + '/SHA256SUMS-' + release.windows + '.txt'
  check(windowsDownload.startsWith(repo + '/releases/download/v' + release.windows + '/') &&
    windowsAsset.endsWith('-' + release.windows + '-Windows-x64.exe') && links.has(windowsAsset),
    'Expected the exact published Windows x64 package listed in release.mjs.')
  check(windowsChecksums === repo + windowsManifest && links.has(windowsManifest),
    'The site must link the matching Windows SHA256SUMS file.')
  assets.add(windowsAsset)
  assets.add(windowsManifest)
  for (const path of links) check(allowed.has(path) || assets.has(path), 'Refused a link outside the approved QuotaWink paths.')
  check(links.has(manifest), 'The site must link the matching Mac SHA256SUMS file.')
  check(links.has(tag) || links.has(latest), 'The site must link its Mac release notes.')
  check(guides.some(path => links.has(path)), 'The site is missing a user guide link.')
  // Include dynamic language choices and public support pages as separate probes.
  return { dmg, tag, manifest, windowsAsset, windowsManifest, assets, targets: new Set([...links, ...pages, tag]) }
}

function request(url, method = 'HEAD') {
  return fetch(url, {
    method,
    credentials: 'omit',
    redirect: 'manual',
    referrerPolicy: 'no-referrer',
    signal: AbortSignal.timeout(method === 'GET' ? 180_000 : 20_000),
  })
}

async function releaseAsset(path, method) {
  const first = await request(repo + path, method)
  await first.body?.cancel()
  check(first.status === 302, `Expected a GitHub download redirect, received HTTP ${first.status} for ${path}.`)
  const location = new URL(first.headers.get('location'))
  // Only accept GitHub's release CDN for this immutable numeric repository ID.
  check(location.origin === 'https://release-assets.githubusercontent.com' &&
    !location.username && !location.password && !location.hash &&
    /^\/github-production-release-asset\/1510939687\/[0-9a-f-]{36}$/.test(location.pathname),
    'Refused an unexpected release asset redirect.')
  const response = await request(location, method)
  const filename = path.split('/').at(-1)
  const disposition = response.headers.get('content-disposition') || ''
  const name = disposition.match(/(?:^|;)\s*filename="?([^";]+)"?(?:;|$)/i)?.[1]
  if (response.status !== 200 || name !== filename || !(Number(response.headers.get('content-length')) > 0)) {
    await response.body?.cancel()
    throw new VerificationError(`Unexpected download response for ${path} (HTTP ${response.status}).`)
  }
  return response
}

async function publishedDigest(directory, { dmg, manifest }) {
  const { release, download, checksums, languages, filename } = await import('./release.mjs')
  check(download === repo + dmg && checksums === repo + manifest, 'The build and release.mjs name different releases.')
  check(/^[a-f0-9]{64}$/i.test(release.sha256) && !/^0{64}$/.test(release.sha256), 'Invalid SHA-256 in release.mjs.')
  for (const lang of languages) {
    const name = filename('install', lang)
    const file = join(directory, name)
    check((await lstat(file).catch(() => null))?.isFile(), 'Missing installation page ' + name + '.')
    const html = await readHTML(file)
    const hashes = [...html.matchAll(/<code\b[^>]*\sid\s*=\s*(?:"sha256"|'sha256'|sha256)(?=[\s>])[^>]*>([^<]*)<\/code\s*>/gi)]
    check(hashes.length === 1 && hashes[0][1].trim() === release.sha256,
      'Missing, duplicate or incorrect SHA-256 in ' + name + '.')
  }
  return release.sha256.toLowerCase()
}

async function readChecksums(sums) {
  let text = ''
  for await (const chunk of sums.body) {
    check(text.length + chunk.length <= 65_536, 'Checksum file is too large.')
    text += Buffer.from(chunk).toString('latin1')
  }
  return text
}

// A Mac-only update can leave Windows on a different release. Match each
// installer by its full filename and fetch a shared manifest only once.
export async function verifyInstallers({ dmg, manifest, windowsAsset, windowsManifest }, published, fetchAsset) {
  const verified = []
  const macSums = await readChecksums(await fetchAsset(manifest, 'GET'))
  const windowsSums = windowsManifest === manifest ? macSums : await readChecksums(await fetchAsset(windowsManifest, 'GET'))
  for (const [path, text] of [[dmg, macSums], [windowsAsset, windowsSums]]) {
    const filename = path.split('/').at(-1)
    const expected = checksum(text, filename)
    if (path === dmg) check(expected === published, 'The SHA-256 in release.mjs differs from GitHub SHA256SUMS.')
    const response = await fetchAsset(path, 'GET')
    const hash = createHash('sha256')
    let bytes = 0
    for await (const chunk of response.body) {
      bytes += chunk.length
      hash.update(chunk)
    }
    check(bytes === Number(response.headers.get('content-length')), 'Incomplete download: ' + filename)
    const actual = hash.digest('hex')
    check(actual === expected, 'SHA-256 mismatch: ' + filename)
    verified.push({ filename, bytes, sha256: actual })
  }
  return verified
}

function checksum(text, filename) {
  const matches = text.split(/\r?\n/).map(line => line.match(/^([a-f0-9]{64})\s+\*?(.+)$/i))
    .filter(match => match?.[2] === filename)
  check(matches.length === 1, 'Expected one checksum for ' + filename)
  return matches[0][1].toLowerCase()
}

async function main(args) {
  if (args.includes('--help')) return console.log(usage)
  const dir = args.filter(arg => arg !== '--checksums')
  check(dir.length <= 1 && !dir[0]?.startsWith('-'), usage)
  const links = new Set()
  const directory = dir[0] ?? '.build/qw-site/dist'
  await collect(directory, links)
  const site = plan(links)
  const published = args.includes('--checksums') ? await publishedDigest(directory, site) : null
  const current = await request(repo + latest)
  check(current.status === 302 && current.headers.get('location') === repo + site.tag,
    'GitHub Latest does not point to the Mac release linked by this site.')
  console.log(`Latest → ${site.tag}`)
  for (const path of site.targets) {
    if (path === latest) continue // Its redirect and exact tag are checked separately.
    const response = site.assets.has(path) ? await releaseAsset(path, 'HEAD') : await request(repo + path)
    check(response.status === 200, `HTTP ${response.status} for ${path || '/'}.`)
    console.log(`HTTP 200  ${repo}${path}`)
  }
  if (published) {
    for (const { filename, bytes, sha256 } of await verifyInstallers(site, published, releaseAsset))
      console.log(`SHA-256 OK  ${sha256}  ${filename}  (${bytes} bytes)`)
  }
  console.log(`Verified ${links.size} distinct external links and all four public guide destinations.`)
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main(process.argv.slice(2)).catch(error => {
    // Native errors can contain local paths, credentials or signed redirect URLs.
    console.error(error instanceof VerificationError ? error.message :
      'Could not read the static build or complete the public GitHub request.')
    process.exitCode = 1
  })
}
