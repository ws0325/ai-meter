// Takes pictures of the Mac window with synthetic data. The pages are built in
// memory and served on a private loopback port together with the fixture.
//   node scripts/mac-preview.mjs <preview binary> <folder> [--language=en] [--shots=file.json] [--backdrop=image] [--profiles]
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { macProfiles, macState, now } from './fixture.mjs'

const [binary, folder] = process.argv.slice(2)
const option = (name, fallback) =>
  process.argv.find((x) => x.startsWith('--' + name + '='))?.slice(name.length + 3) ?? fallback
const language = option('language', 'zh-Hans')
let shots = JSON.parse(readFileSync(option('shots', 'scripts/mac-shots.json'), 'utf8'))
const backdrop = option('backdrop', 'text-page')
const scanning = process.argv.includes('--scanning')
const reviewSizes = [{ width: 1240, height: 900 }, { width: 760, height: 560 }]
if (scanning) {
  // Separate app and fixture so a pending scan cannot change the populated tour.
  shots = reviewSizes.flatMap((size) =>
    shots.filter((s) => s.tourStep).map((s) => ({ ...s, ...size, name: 'scan-' + size.width + '-' + s.name })),
  )
} else if (process.argv.includes('--glass-matrix')) {
  const tour = shots.filter((shot) => shot.tourStep)
  const regular = shots.filter((s) => s.width === 1380 && !s.script)
  const medium = regular.map((s) => ({
    ...s, width: 1240, height: 900, name: 'medium-' + s.name,
  }))
  shots.splice(shots.findIndex((s) => s.name === 'compact'), 0, ...medium)
  const tops = shots.filter((shot) => ['0', 'medium-0', 'compact', 'minimum'].includes(shot.name))
  const bottoms = tops.map((shot) => ({ ...shot, name: 'bottom-' + shot.name, scroll: 1e6 }))
  const pricesAndAccounts = shots.filter((shot) => ['prices', 'accounts'].includes(shot.route) && !shot.script)
  const targets = [...tops, ...bottoms, ...pricesAndAccounts]
  // System thumbnails and our own synthetic document. Never read the user's wallpaper.
  const additions = []
  for (const [name, title] of Object.entries({
    mountains: 'Big Sur Mountains',
    silver: 'Hello Metallic Silver',
    graphic: 'Big Sur Graphic',
  })) {
    const wallpaper = '/System/Library/Desktop Pictures/.thumbnails/' + title + '.heic'
    if (!existsSync(wallpaper)) {
      console.warn('Wallpaper unavailable, skipped:', title)
      continue
    }
    for (const target of targets) {
      additions.push({
        ...target,
        wallpaper,
        name: name + '-' + target.name,
        checkContrast: name === 'silver',
      })
    }
  }
  // Use black-on-white text even on the small previews. Keep the same
  // foreground, placement and scroll offsets for the wallpaper comparisons.
  for (const shot of targets) {
    shot.wallpaper = 'text-page'
    shot.checkContrast = true
  }
  if (backdrop === 'text-page') {
    for (const shot of shots) {
      if (!shot.tourStep && !shot.script && !shot.updateVersion && !shot.bare) shot.checkContrast = true
    }
  }
  shots.splice(shots.findIndex((s) => s.name === 'rhythm'), 0, ...bottoms)
  // Keep the three steps together. Each set opens the guide from Overview,
  // advances with its real buttons, then dismisses it before changing size.
  const matrix = [...tops, ...additions.filter((s) => !s.name.includes('bottom-') && s.route === '0')]
  const tourShots = matrix.flatMap(({ name, wallpaper, width, height }) =>
    tour.map((step) => ({
      ...step, width, height, wallpaper,
      name: name === 'compact' ? step.name : name + '-' + step.name,
    })),
  )
  if (tour.length) shots.splice(shots.indexOf(tour[0]), tour.length, ...tourShots)
  shots.unshift(...additions)
  // The same WebView keeps open rows across resizes. Request a state instead
  // of blindly toggling the previous size's disclosure a second time.
  for (const size of reviewSizes) {
    const prices = { ...size, route: 'prices', checkContrast: true, wallpaper: 'text-page' }
    shots.push(
      { ...prices, name: 'price-note-' + size.width, scroll: 1e6 },
      {
        ...prices, name: 'price-history-' + size.width,
        script: `const button = document.querySelector('tr:not(.m-unused-prices) td:first-child .m-price-disclosure')
          if (!button) return window.problems.push('Missing price history')
          if (button.getAttribute('aria-expanded') !== 'true') button.click()
          await new Promise(r => setTimeout(r, 100))
          if (!button.closest('tr').nextElementSibling?.matches('.m-prior-price'))
            window.problems.push('Expected an expanded prior price')
          button.scrollIntoView({block:'center'})`,
      },
      {
        ...prices, name: 'price-unused-' + size.width,
        script: `const button = document.querySelector('.m-unused-prices button')
          if (!button) return window.problems.push('Missing unused models')
          if (button.getAttribute('aria-expanded') !== 'true') button.click()
          await new Promise(r => setTimeout(r, 100))
          if (!button.closest('tr').nextElementSibling || button.getAttribute('aria-expanded') !== 'true')
            window.problems.push('Expected expanded unused models')
          button.scrollIntoView({block:'center'})`,
      },
    )
  }
  if (language === 'zh-Hans') {
    const picker = shots.findIndex((shot) => shot.name === 'accent-cobalt')
    const palettes = Object.keys(JSON.parse(readFileSync('shared/accents.json', 'utf8')))
    const checks = palettes.flatMap((accent) => [
      {
        ...shots[picker],
        name: 'accent-' + accent,
        accent,
        script: `document.querySelector('input[name=accentColor][value=${accent}]').click()`,
      },
      { ...targets[0], name: 'overview-' + accent },
    ])
    shots.splice(picker, 1, ...checks)
  }
}

const { build } = await import('vite')
const bundle = await build({ logLevel: 'error', build: { write: false } })
const assets = new Map(bundle.output.map((item) => ['/' + item.fileName, item.code ?? item.source]))
assets.set('/mark.svg', readFileSync('public/mark.svg'))
const types = { html: 'text/html', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml' }
const token = randomBytes(32).toString('hex')
const state = macState(language)
const samplePrice = state.prices[0]
state.prices = [...state.prices, { ...samplePrice, id: 'older', from: '2025-12-01', input: 5 }]
for (const w of state.accounts.gemini.windows) w.plan = 'AI Pro'
if (process.argv.includes('--profiles') && !scanning) {
  state.accountProfiles = macProfiles(language)
  if (process.argv.includes('--expired')) {
    const { reading } = state.accountProfiles.gemini.slots[1]
    reading.verified = false
    reading.message = '登录已过期，请重新登录'
    state.accountProfiles.gemini.summary.verifiedCount--
  }
  for (const [id, pool] of Object.entries(state.accountProfiles)) state.accounts[id] = pool.slots[0].reading
  state.windows = Object.values(state.accounts).flatMap((account) => account.windows)
}
// Exercise each non-standard price row without changing this week's totals.
for (const model of ['demo-unlisted', 'codex-auto-review', 'deepseek-v4.1-flash-1017']) {
  state.events.unshift({ ...state.events[0], id: 'catalog-' + model, model, timestamp: now - 370 * 86400000 })
}
// Give the sample ledger a sparse history beyond the recent comparison
// periods so that previews exercise both empty days and all four quartiles.
for (let i = 31; i < 215; i++) {
  if ((i * 29) % 17 < 4) continue
  const sample = state.events[i]
  const input = 30000 + ((i * 1174393) % 6500000)
  state.events.unshift({
    ...sample, id: 'history-' + i, timestamp: now - i * 86400000,
    input, read: Math.round(input / 2), total: input + sample.output,
  })
}
// Exercise the very same announcement view before and after the deadline.
const scenario = option('reset', 'upcoming')
const feed = state.oneReset.feeds.codex
// Standalone One Reset review scenes. All times use the synthetic clock.
if (['dual', 'recovered', 'announcement', 'combined'].includes(scenario)) {
  feed.previous.announcedAt = feed.previous.effectiveAt = now - 556 * 60000
  feed.next.effectiveAt = now + 1392 * 60000 - 1
  feed.latest = feed.next
  if (scenario !== 'dual') feed.noticeKeys = ['next:' + feed.next.id]
  if (scenario === 'recovered' || scenario === 'combined') {
    state.oneReset.recoveries = [{ provider: 'codex', id: 'sample', minutes: 10080, before: 72, after: 0 }]
  }
  if (scenario === 'combined') {
    const claude = state.oneReset.feeds.claude
    claude.previous.effectiveAt = now - 60 * 60000
    claude.unread = true
    claude.noticeKeys = ['done:' + claude.previous.id]
  }
}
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
if (scanning) {
  state.busy = true
  state.events = []
  state.liveSessions = []
  state.accounts = {}
  state.windows = []
  state.islandPreferences = { islandPinnedProviders: ['claude', 'qwen'], islandMode: 'smart', islandSlotCount: 2 }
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
