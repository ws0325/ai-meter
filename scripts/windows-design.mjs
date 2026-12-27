// Render Windows through a synthetic WebView2 pipe or capture WKWebView
// dashboard messages with --mac-snapshots. Add --guide-only to test the Mac
// sheet bridge without writing snapshots. All requests are intercepted.
// No application server, real profile or login.
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { tsImport } from 'tsx/esm/api'

const { builtPrices } = await tsImport('../shared/pricing.ts', import.meta.url)
const version = JSON.parse(readFileSync('package.json', 'utf8')).version
const mac = process.argv.includes('--mac-snapshots')
const guideOnly = mac && process.argv.includes('--guide-only')
const out = mac ? '.build/mac-design' : '.build/windows-design'
if (!guideOnly) mkdirSync(out, { recursive: true })
const now = Date.parse('2026-12-27T16:48:00+08:00')
const checked = now - 123000
const device = 'ab103fe7-301'
const home = 'C:\\Users\\Demo'
const account = (platform, plan, short, long, reset, weekly) => ({
  linked: true,
  verified: true,
  checked,
  windows: [
    [300, short, reset],
    [10080, long, weekly],
  ].map(([minutes, percent, remaining]) => ({
    platform,
    plan,
    minutes,
    percent,
    id: platform + minutes,
    name: platform,
    at: checked,
    origin: '账号',
    reset: now + remaining * 60000,
  })),
})
const accounts = {
  claude: account('Claude Code', 'pro', 38, 78, 136, 3252),
  codex: account('Codex', 'plus', 87, 24, 81, 6122),
}
const events = []
const volumes = [
  29, 35, 44, 26, 37, 53, 38, 33, 48, 39, 56, 50, 31, 45, 54, 41, 68, 59, 82, 47, 33, 52, 78, 66, 99, 79, 112,
  88,
]
for (const [i, count] of volumes.entries()) {
  for (let n = 0; n < count; n++) {
    const claude = (n * 13 + i * 5) % 17 < 7 + (i % 5)
    const platform = claude ? 'Claude Code' : 'Codex'
    const model = claude
      ? n % 4
        ? 'claude-sonnet-5-6'
        : 'claude-opus-5-6'
      : n % 3
        ? 'gpt-6.2-sol'
        : 'gpt-6.3-astra'
    const input = 18321 + ((n * 8117 + i * 17393) % 92719)
    const output = 725 + ((i * 1847 + n * 691) % 3201)
    const timestamp = now - (27 - i) * 86400000 - (count - n) * 251000
    events.push({
      id: 'record-' + i + '-' + n,
      device,
      platform,
      client: platform,
      requests: 1,
      source: claude ? 'claude' : 'codex',
      model,
      input,
      output,
      total: input + output,
      read: Math.round(input * (0.6 + (n % 8) * 0.038)),
      confidence: '记录',
      project: 'p' + (n % 3),
      session: 's' + (n % 6),
      timestamp,
    })
  }
}
const state = {
  full: true,
  version: events.length,
  epoch: 'preview',
  os: 'Windows',
  device,
  language: 'zh-Hans',
  systemLanguage: 'zh-Hans',
  prefs: { theme: 'auto', zone: 'Asia/Shanghai', currency: 'CNY', interval: 15, threshold: 85 },
  lastSync: now - 27000,
  checking: [],
  busy: false,
  scanFailed: false,
  windowsLive: true,
  quotaDisplay: 'used',
  quotaMinutes: 5,
  accounts,
  windows: Object.values(accounts).flatMap((a) => a.windows),
  previousClaude: [],
  claudeAuth: { state: 'signedIn', method: 'claude.ai', plan: 'pro', checked },
  sources: ['claude', 'codex', 'archive', 'claudeDesktop'].map((key, i) => ({
    key,
    dir:
      home +
      [
        '\\.claude\\projects',
        '\\.codex\\sessions',
        '\\.codex\\archived_sessions',
        '\\AppData\\Roaming\\Claude\\claude-code-sessions',
      ][i],
    installed: true,
    enabled: true,
    exists: true,
    status: '已检查',
    checked,
    latest: now - 251000,
    files: [127, 141, 21, 39][i],
    ...(i === 3 ? { matches: 39, indexSize: 39, desktopIds: ['s0', 's1', 's2'] } : {}),
  })),
  welcome: false,
  storagePath: home + '\\AppData\\Local\\Argus AI Usage',
  deviceSync: { enabled: false, peers: [] },
  deviceFolders: { onedrive: home + '\\OneDrive', icloud: home + '\\iCloudDrive' },
  events,
  prices: builtPrices,
  fx: [{ id: 'sample', day: '2026-11-01', CNY: 7.12, MYR: 4.31, source: 'Demo' }],
  expenses: [
    {
      id: 'pro',
      kind: '订阅',
      platform: 'Claude Code',
      plan: 'Pro',
      day: '2026-12-18',
      amount: 20,
      currency: 'USD',
    },
    {
      id: 'plus',
      kind: '订阅',
      platform: 'Codex',
      plan: 'Plus',
      day: '2026-12-22',
      amount: 20,
      currency: 'USD',
    },
  ],
  cloud: [],
  budgets: [],
  names: { p0: 'Compass', p1: 'Atlas', p2: 'Studio' },
}
async function checkNativeGuide(page, profile, writes) {
  const send = (event, key, value = '') =>
    page.evaluate((detail) => window.dispatchEvent(new CustomEvent(detail.event, { detail })), {
      event,
      key,
      value,
    })
  const presented = async (route, language, failed = false) => {
    await page.waitForFunction(
      ({ route, language, failed }) => {
        const sheet = window.guideMessages.at(-1)
        return (
          sheet?.open === true &&
          sheet.busy === false &&
          sheet.language === language &&
          !!sheet.message === failed &&
          window.snapshot?.route === route &&
          window.snapshot.language === language
        )
      },
      { route, language, failed },
    )
    assert.equal(await page.locator('dialog.welcome').count(), 0)
    assert.equal(await page.evaluate(() => window.snapshot.modal), false)
  }
  const closedAt = (route) =>
    page.waitForFunction(
      (route) => window.guideMessages.at(-1)?.open === false && window.snapshot?.route === route,
      route,
    )

  // Replaying the tour from Settings must not write first-run preferences.
  await send('argus-native', 'goto', 'general')
  await page.waitForFunction(() => window.snapshot?.route === 'general')
  await send('argus-native', 'guide')
  await presented('general', profile.language)
  const next = { 'zh-Hans': 'en', en: 'ja', ja: 'ko', ko: 'zh-Hans' }[profile.language]
  await send('argus-guide', 'language', next)
  await presented('general', next)
  await send('argus-guide', 'finish', 'overview')
  await closedAt('general')
  await send('meter-guide')
  await presented('general', next)
  await send('argus-guide', 'finish', 'accounts')
  await closedAt('accounts')
  assert.deepEqual(writes, [['language', { language: next }]])

  // The first save fails. Only an explicit retry may dismiss and navigate.
  profile.welcome = true
  await page.reload()
  await presented('0', next)
  await send('argus-guide', 'finish', 'sync')
  await presented('0', next, true)
  assert.equal(profile.welcome, true)
  const messages = await page.evaluate(() => window.guideMessages)
  assert.ok(messages.some((m) => m.busy))
  assert.ok(messages.every((m) => m.open))
  await send('argus-guide', 'finish', 'sync')
  await closedAt('sync')
  assert.equal(profile.welcome, false)
  await page.reload()
  await page.waitForFunction((language) => window.snapshot?.language === language, next)
  assert.deepEqual(await page.evaluate(() => window.guideMessages), [])
  assert.equal(await page.locator('dialog.welcome').count(), 0)
  assert.deepEqual(writes.slice(1), [
    ['dismiss-welcome', {}],
    ['dismiss-welcome', {}],
  ])
}

async function macSnapshots(browser) {
  // Compile the current bridge in memory without touching the Windows build
  // in dist. No server listens on the synthetic WKWebView origin.
  const { build } = await import('vite')
  const bundle = await build({ logLevel: 'error', build: { write: false } })
  const assets = new Map(bundle.output.map((item) => ['/' + item.fileName, item.code ?? item.source]))
  assets.set('/mark.svg', readFileSync('public/mark.svg'))
  const origin = 'http://127.0.0.1:12345'
  const token = 'a'.repeat(64)
  const routes = [
    '0',
    '1',
    '2',
    '3',
    '4',
    '5',
    '6',
    'general',
    'accounts',
    'sources',
    'sync',
    'backup',
    'prices',
    'api',
    'rates',
    'island',
    'privacy',
    'budgets',
  ]
  const root = '/Users/Demo'
  const folders = [
    '.claude/projects',
    '.codex/sessions',
    '.codex/archived_sessions',
    'Library/Application Support/Claude/claude-code-sessions',
  ]
  for (const language of ['zh-Hans', 'en', 'ja', 'ko']) {
    const dir = language === 'zh-Hans' ? out : join(out, language)
    if (!guideOnly) mkdirSync(dir, { recursive: true })
    const writes = []
    let failDismiss = true
    const profile = {
      ...state,
      language,
      systemLanguage: language,
      quotaDisplay: language === 'en' ? 'remaining' : 'used',
      os: 'Mac',
      windowsLive: false,
      liveSessions: [
        {
          sessionKey: 'fixture-claude',
          provider: 'Claude Code',
          model: 'claude-opus-4-6',
          state: 'streaming',
          tokensPerSecond: 48,
          sessionTokens: 21140,
          elapsedSeconds: 36,
          updatedAt: now,
          activeUntil: now + 3500,
          leaseUntil: now + 363500,
          until: now + 3500,
        },
        {
          sessionKey: 'fixture-gemini',
          provider: 'Gemini CLI',
          model: 'gemini-3-pro',
          state: 'thinking',
          tokensPerSecond: null,
          sessionTokens: 1280,
          elapsedSeconds: 4,
          updatedAt: now,
          activeUntil: now + 25000,
          leaseUntil: now + 385000,
          until: now + 25000,
        },
      ],
      sources: state.sources.map((s, i) => ({ ...s, dir: root + '/' + folders[i] })),
      storagePath: root + '/Library/Application Support/Argus AI Usage',
      deviceFolders: {
        onedrive: root + '/Library/CloudStorage/OneDrive-Personal',
        icloud: root + '/Library/Mobile Documents/com~apple~CloudDocs',
      },
    }
    const page = await browser.newPage({
      locale: language,
      timezoneId: 'Asia/Shanghai',
      viewport: { width: 1400, height: 940 },
      reducedMotion: 'reduce',
      serviceWorkers: 'block',
    })
    page.on('pageerror', (e) => issues.push(language + ': ' + e.message))
    page.setDefaultTimeout(8000)
    await page.clock.setFixedTime(new Date(now))
    await page.context().route('**/*', (route) => {
      const request = route.request()
      const url = new URL(request.url())
      const path = url.pathname === '/' ? '/index.html' : url.pathname
      if (url.origin === origin) {
        if (request.method() === 'POST' && request.headers().authorization === 'Bearer ' + token) {
          if (path === '/api/state') return route.fulfill({ json: profile })
          if (path === '/api/language' || path === '/api/dismiss-welcome') {
            const body = request.postDataJSON()
            writes.push([path.slice(5), body])
            if (path === '/api/language') profile.language = body.language
            else if (failDismiss) {
              failDismiss = false
              return route.fulfill({ status: 500, json: { error: 'Simulated save failure' } })
            } else profile.welcome = false
            return route.fulfill({ json: {} })
          }
        }
        if (request.method() === 'GET' && assets.has(path)) {
          const type = { html: 'text/html', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml' }[
            path.split('.').pop()
          ]
          return route.fulfill({ contentType: type ?? 'application/octet-stream', body: assets.get(path) })
        }
      }
      issues.push('Blocked unexpected request ' + url.origin + path)
      return route.abort()
    })
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'platform', { value: 'MacIntel' })
      const noop = { postMessage() {} }
      window.guideMessages = []
      window.webkit = {
        messageHandlers: {
          dashboardReady: noop,
          locateMeter: noop,
          claudeCLI: noop,
          download: noop,
          nativeGuide: {
            postMessage(state) {
              window.guideMessages.push(state)
            },
          },
          nativeDashboard: {
            postMessage(text) {
              if (typeof text !== 'string') throw Error('Expected a serialized dashboard message')
              window.snapshot = JSON.parse(text)
            },
          },
        },
      }
    })
    await page.goto(origin + '/#' + token)
    await page.waitForFunction(() => window.snapshot?.route === '0')
    for (const route of guideOnly ? [] : routes) {
      if (route !== '0')
        await page.evaluate((value) => {
          window.dispatchEvent(new CustomEvent('argus-native', { detail: { key: 'goto', value } }))
        }, route)
      await page.waitForFunction((value) => window.snapshot?.route === value, route)
      const snapshot = await page.evaluate(() => window.snapshot)
      assert.equal(snapshot.language, language)
      assert.equal(snapshot.route, route)
      assert.equal(snapshot.theme, 'dark')
      assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'dark')
      assert.deepEqual(
        snapshot.sections.map((section) => section.id),
        ['overview', 'live', 'accounts', 'platforms', 'billing', 'island', 'sources'],
      )
      if (route === 'general') assert.ok(snapshot.settings.general && snapshot.settings.monitoring)
      if (route === '0' || route === 'accounts') {
        const cards = route === '0' ? snapshot.overview.accounts : snapshot.accounts.providers
        const codex = cards.find((item) => item.name === 'Codex')
        assert.equal(codex.limits[0].usedPercent, 87)
        assert.equal(codex.limits[0].value, profile.quotaDisplay === 'remaining' ? 13 : 87)
      }
      if (route === 'budgets') assert.ok(snapshot.analysis.budgets)
      if (route === '5') assert.equal(snapshot.liveSessions.length, 2)
      assert.equal(snapshot.modal, false)
      writeFileSync(join(dir, route + '.json'), JSON.stringify(snapshot, null, 2) + '\n')
    }
    if (!guideOnly) console.log(language + ': saved ' + routes.length + ' dashboard snapshots to ' + dir)
    await checkNativeGuide(page, profile, writes)
    console.log(language + ': verified native guide, language, dismissal, account and sync navigation, retry')
    await page.close()
  }
}

async function windowsPreviews(browser) {
  await Promise.all(
    [
      [1400, 940, 1, ''],
      [1024, 768, 1, '-1024'],
      [1120, 752, 1.25, '-125'],
    ].map(async ([width, height, deviceScaleFactor, suffix]) => {
      const page = await browser.newPage({
        locale: 'zh-CN',
        colorScheme: 'light',
        viewport: { width, height },
        deviceScaleFactor,
        timezoneId: 'Asia/Shanghai',
        reducedMotion: 'reduce',
        serviceWorkers: 'block',
      })
      page.on('pageerror', (e) => issues.push(e.message))
      page.setDefaultTimeout(8000)
      await page.clock.setFixedTime(new Date(now))
      await page.route('**/*', (route) => {
        const url = new URL(route.request().url())
        if (
          url.origin !== 'https://argus.invalid' ||
          !/^\/(?:assets\/[\w.-]+|mark\.svg)?$/.test(url.pathname)
        )
          return route.abort()
        return route.fulfill({ path: join('dist', url.pathname === '/' ? 'index.html' : url.pathname) })
      })
      await page.addInitScript(
        ({ state, version }) => {
          Object.defineProperty(navigator, 'platform', { value: 'Win32' })
          document.addEventListener('DOMContentLoaded', () => {
            document.documentElement.dataset.platform = 'windows'
          })
          const receive = new Set()
          const client = { desktop: true, source: 'bundled' }
          const feeds = Object.fromEntries(
            ['codex', 'claude', 'gemini'].map((id) => [id, { enabled: false, unread: false }]),
          )
          state.oneReset = { feeds, unread: false }
          const replies = {
            state,
            'windows-live': { ok: true },
            'windows-tools': { claude: client, codex: client },
            'update-state': { version, automatic: true, available: true },
          }
          window.chrome.webview = {
            addEventListener: (event, cb) => {
              if (event === 'message') receive.add(cb)
            },
            postMessage(text) {
              const { id, op, payload } = JSON.parse(text)
              if (op === 'windows-live') state.windowsLive = payload.enabled
              if (!(op in replies)) throw Error('Unexpected desktop command ' + op)
              queueMicrotask(() =>
                receive.forEach((f) => f({ data: 'argus:' + JSON.stringify({ id, result: replies[op] }) })),
              )
            },
          }
        },
        { state, version },
      )
      async function capture(name) {
        await page.evaluate(async () => {
          await document.fonts.ready
          await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
        })
        const overflow = await page.evaluate(() =>
          [document.documentElement, document.body, document.querySelector('main')]
            .filter((e) => e.scrollWidth > e.clientWidth + 2)
            .map((e) => e.tagName + ' ' + e.scrollWidth + '/' + e.clientWidth),
        )
        if (overflow.length) issues.push(name + suffix + ': ' + overflow.join(', '))
        await page.screenshot({ path: join(out, name + suffix + '.png'), animations: 'disabled' })
      }
      await page.goto('https://argus.invalid/')
      await page.locator('main[data-page="0"]').waitFor()
      assert.equal(await page.locator('html').evaluate((el) => getComputedStyle(el).colorScheme), 'dark')
      assert.equal(await page.locator('aside [data-section]').count(), 7)
      await capture('overview')
      await page.emulateMedia({ colorScheme: 'dark' })
      await capture('dark')
      await page.emulateMedia({ colorScheme: 'light' })
      for (const pane of ['accounts', 'general', 'island', 'budgets']) {
        await page.evaluate(
          (pane) => window.dispatchEvent(new CustomEvent('meter-restore', { detail: { pane } })),
          pane,
        )
        await page.locator('main[data-settings="' + pane + '"]').waitFor()
        await capture(pane)
        if (pane === 'island') {
          const toggle = page.getByRole('switch')
          await toggle.click()
          await page.locator('.taskbar-preview span').waitFor({ state: 'detached' })
          await toggle.click()
          await page.locator('.taskbar-preview span').waitFor()
        } else if (pane === 'accounts') {
          await page.locator('.reset-shortcut').click()
          await page.locator('dialog.one-reset').waitFor()
          await page.keyboard.press('Escape')
          await page.locator('dialog.one-reset').waitFor({ state: 'hidden' })
        }
      }
      await page.close()
    }),
  )
}

const browser = await chromium.launch({ channel: 'chrome' })
const issues = []
try {
  if (mac) await macSnapshots(browser)
  else await windowsPreviews(browser)
} finally {
  await browser.close()
}
if (!mac) console.log('Windows preview saved to ' + out + ' at 1400×940, 1024×768 and 125% DPI')
assert.deepEqual(issues, [])
