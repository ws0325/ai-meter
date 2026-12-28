// Takes pictures of the Mac window with synthetic data. The pages are built in
// memory and served on a private loopback port together with the fixture.
//   node scripts/mac-preview.mjs <preview binary> <folder> [--language=en] [--shots=file.json] [--backdrop=image]
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdirSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { macState, now } from './fixture.mjs'

const [binary, folder] = process.argv.slice(2)
const option = (name, fallback) =>
  process.argv.find((x) => x.startsWith('--' + name + '='))?.slice(name.length + 3) ?? fallback
const language = option('language', 'zh-Hans')
const shots = JSON.parse(readFileSync(option('shots', 'scripts/mac-shots.json'), 'utf8'))
const backdrop = option('backdrop')

const { build } = await import('vite')
const bundle = await build({ logLevel: 'error', build: { write: false } })
const assets = new Map(bundle.output.map((item) => ['/' + item.fileName, item.code ?? item.source]))
assets.set('/mark.svg', readFileSync('public/mark.svg'))
const types = { html: 'text/html', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml' }
const token = randomBytes(32).toString('hex')
const state = macState(language)
// Exercise the very same announcement view before and after the deadline.
const scenario = option('reset', 'upcoming')
const feed = state.oneReset.feeds.codex
if (['early', 'late', 'elapsed'].includes(scenario)) {
  const due = now - 30 * 60000
  const plan = { ...feed.next, effectiveAt: due }
  feed.next = undefined
  if (scenario === 'elapsed') feed.schedule = plan
  else {
    const at = due + (scenario === 'early' ? -18 : 17) * 60000
    feed.previous = feed.latest = {
      ...plan,
      byTime: false,
      scheduledAt: due,
      effectiveAt: undefined,
      announcedAt: at,
      observedAt: at,
    }
  }
}
const unknown = []
const server = createServer((request, response) => {
  const path = request.url === '/' ? '/index.html' : request.url
  if (request.method === 'POST' && request.headers.authorization === 'Bearer ' + token) {
    let body = ''
    request.on('data', (part) => (body += part))
    request.on('end', () => {
      if (path === '/api/quota-display') state.quotaDisplay = JSON.parse(body).display
      if (path === '/api/prefs') Object.assign(state.prefs, JSON.parse(body))
      response.setHeader('content-type', 'application/json')
      response.end(JSON.stringify(path === '/api/state' ? state : {}))
    })
    return
  }
  const asset = assets.get(path)
  if (request.method !== 'GET' || asset === undefined) {
    if (path !== '/favicon.ico') unknown.push(request.method + ' ' + path)
    response.statusCode = 404
    return response.end()
  }
  response.setHeader('content-type', types[path.split('.').pop()] ?? 'application/octet-stream')
  response.end(asset)
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
mkdirSync(folder, { recursive: true })
const url = 'http://127.0.0.1:' + server.address().port + '/#' + token
const child = spawn(
  binary,
  [url, folder, String(now), language, JSON.stringify(shots), ...(backdrop ? [backdrop] : [])],
  { stdio: 'inherit' },
)
const limit = setTimeout(() => child.kill(), Math.max(90000, shots.length * 5000))
const code = await new Promise((resolve) => child.on('exit', (code) => resolve(code ?? 1)))
clearTimeout(limit)
server.close()
server.closeAllConnections()
if (unknown.length) console.error('Unexpected requests: ' + [...new Set(unknown)].join(', '))
process.exit(code || (unknown.length ? 1 : 0))
