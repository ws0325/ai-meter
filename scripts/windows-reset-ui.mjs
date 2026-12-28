// Render the packaged React dialog with an isolated, in-memory WebView2 host.
// No service process, account, live feed, update check or external page is used.
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync } from 'node:fs'
import { build } from 'esbuild'
import { chromium } from 'playwright'
import { resetSources } from '../shared/resetFeed.ts'
import { compileLayout } from './dashboardLayout.ts'

const directory = '.build/windows-reset'
const icons = Object.fromEntries(
  ['gemini-color', 'claude-color'].map((name) => {
    const path = 'node_modules/@lobehub/icons-static-svg/icons/' + name + '.svg'
    return [path, 'data:image/svg+xml;base64,' + readFileSync(path, 'base64')]
  }),
)
const now = Date.parse('2026-10-16T16:00:00Z')
// Direct resets and announcement updates are deliberately different. None
// of the timestamps, IDs or links are fetched from a real account or feed.
const previous = {
  codex: {
    id: '122',
    url: 'https://x.com/thsottiaux/status/122',
    announcedAt: Date.parse('2026-10-15T14:00:00Z'),
    effectiveAt: Date.parse('2026-10-15T15:00:00Z'),
    confirmed: true,
  },
  claude: {
    id: 'direct-2026',
    url: 'https://x.com/ClaudeDevs/status/222',
    announcedOn: '2026-10-14',
    confirmed: true,
  },
  gemini: {
    id: '320',
    url: 'https://x.com/_mohansolo/status/320',
    announcedAt: Date.parse('2026-10-15T12:45:00Z'),
    confirmed: true,
  },
}
const events = {
  codex: {
    id: '123',
    url: 'https://x.com/thsottiaux/status/123',
    announcedAt: now - 1800000,
    effectiveAt: Date.parse('2026-10-16T18:30:00Z'),
    confirmed: true,
    byTime: true,
  },
  claude: {
    id: 'bonus-2026',
    url: 'https://support.claude.com/en/articles/123',
    announcedAt: Date.parse('2026-10-15T20:31:00Z'),
    expiresAt: Date.parse('2026-10-17T17:43:00Z'),
    confirmed: true,
    banked: true,
  },
  gemini: previous.gemini,
}
const unconfirmed = {
  id: '321',
  url: 'https://x.com/_mohansolo/status/321',
  announcedAt: now - 5400000,
  confirmed: false,
}
const initial = Object.fromEntries(
  Object.entries(resetSources).map(([provider, s]) => [
    provider,
    { enabled: false, unread: false, failed: false, source: s.url },
  ]),
)
const bundle = await build({
  bundle: true,
  loader: { '.svg': 'dataurl' },
  write: false,
  jsx: 'automatic',
  define: { 'import.meta.glob': 'testIcons' },
  banner: { js: `const testIcons=()=> (${JSON.stringify(icons)});` },
  plugins: [
    {
      name: 'dashboard',
      setup(b) {
        b.onLoad({ filter: /\.oui$/ }, ({ path }) => ({
          contents: JSON.stringify(compileLayout(readFileSync(path, 'utf8'))),
          loader: 'json',
        }))
      },
    },
  ],
  stdin: {
    loader: 'tsx',
    resolveDir: process.cwd(),
    contents: `
      import {createRoot} from 'react-dom/client'
      import {OneReset} from './src/oneReset'
      import {windowsRequest} from './src/windows'
      import {calendar} from './src/core'
      import {applyLanguage,tr} from './src/i18n'
      const root=createRoot(document.getElementById('root'))
      const now=${now}
      const zone='America/Los_Angeles'
      let language='zh-Hans', theme='light'
      const feeds=${JSON.stringify(initial)}
      const ctx=calendar(zone)
      window.label=tr
      window.navigate=[]
      window.resetCloseCount=0
      window.renderReset=({provider, patch, lang, appearance}={})=>{
        if(provider) Object.assign(feeds[provider],patch)
        language=lang??language
        theme=appearance??theme
        applyLanguage(language)
        // Older profiles can still contain a light preference.
        document.documentElement.dataset.theme='dark'
        const oneReset={feeds:structuredClone(feeds),unread:Object.values(feeds).some(f=>f.unread)}
        const v={now,ctx,state:{language,os:'Windows',prefs:{theme,zone},oneReset},
          go:(...args)=>window.navigate.push(args),
          act:async(op,data)=>{
            await windowsRequest(op,data)
            if(window.rejectChange) return false
            const patch=op==='reset-read'?{unread:false}:{enabled:data.enabled,unread:false,latest:undefined,previous:undefined,next:undefined}
            window.renderReset({provider:data.provider,patch})
            return true
          }}
        root.render(<OneReset v={v} close={()=>{window.resetCloseCount++;root.render(null)}}/>)
      }
      window.renderReset()
    `,
  },
})
mkdirSync(directory, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const context = await browser.newContext({
    viewport: { width: 980, height: 800 },
    locale: 'zh-CN',
    timezoneId: 'America/Los_Angeles',
    serviceWorkers: 'block',
    reducedMotion: 'reduce',
  })
  const errors = []
  const origin = 'https://argus.invalid/'
  await context.route('**/*', (route) => {
    if (route.request().url() === origin)
      return route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><html data-platform="windows"><body><div id="root"></div></body></html>',
      })
    errors.push('Unexpected external request')
    return route.abort()
  })
  const page = await context.newPage()
  page.on('pageerror', (error) => errors.push(error.message))
  page.setDefaultTimeout(3000)
  await page.goto(origin)
  await page.clock.setFixedTime(now)
  await page.evaluate(() => {
    let receive
    window.ops = []
    window.chrome.webview = {
      addEventListener: (_, callback) => {
        receive = callback
      },
      postMessage: (text) => {
        const { id, op, payload } = JSON.parse(text)
        window.ops.push([op, payload])
        receive({ data: 'argus:' + JSON.stringify({ id, result: { ok: true } }) })
      },
    }
  })
  for (const name of ['style', 'preferences', 'dashboard', 'desktop', 'windows-accounts', 'oneReset']) {
    await page.addStyleTag({ content: readFileSync('src/' + name + '.css', 'utf8') })
  }
  await page.addScriptTag({ content: bundle.outputFiles[0].text })
  const dialog = page.locator('dialog.one-reset')
  const stage = dialog.locator('.reset-stage')
  const past = stage.locator('.reset-previous')
  const upcoming = stage.locator('.reset-next')
  const toggle = dialog.getByRole('switch')
  const read = dialog.locator('.reset-read')
  const tab = (p) => dialog.locator('[data-reset-provider="' + p + '"]')
  const link = (url) => dialog.locator('a[href="' + url + '"]')
  const ops = () => page.evaluate(() => window.ops.splice(0))
  const settle = () =>
    page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
  const render = async (options) => {
    await page.evaluate((o) => window.renderReset(o), options)
    await settle()
  }
  const choose = async (p) => {
    await tab(p).click()
    await settle()
    assert.equal(await tab(p).getAttribute('aria-pressed'), 'true')
  }
  // The base button style centers its contents. Adding a switch thumb
  // translation on top of that can send the knob outside the track.
  const checkThumb = async () => {
    const fits = await toggle.evaluate((el) => {
      const track = getComputedStyle(el)
      const thumb = getComputedStyle(el, '::before')
      const dx = thumb.transform === 'none' ? 0 : new DOMMatrix(thumb.transform).m41
      const width = parseFloat(thumb.width)
      const x =
        dx +
        (track.justifyContent === 'center' ? (el.clientWidth - width) / 2 : parseFloat(track.paddingLeft))
      const on = el.getAttribute('aria-checked') === 'true'
      return x >= 0 && x + width <= el.clientWidth && x + width / 2 > el.clientWidth / 2 === on
    })
    assert.ok(fits, 'The switch thumb must stay inside the correct half of its track')
  }
  const capture = async (name) => {
    await dialog.evaluate((el) => (el.scrollTop = 0))
    await page.screenshot({ path: directory + '/' + name + '.png', animations: 'disabled' })
  }
  const hasLabel = async (key) => {
    const label = await page.evaluate((k) => window.label(k), key)
    return (await dialog.innerText()).includes(label)
  }
  await dialog.waitFor()
  await capture('disabled-zh')
  for (const p of Object.keys(resetSources)) {
    await choose(p)
    assert.equal(await toggle.isChecked(), false, p + ' should default to off')
    await checkThumb()
    assert.equal(await read.count(), 0)
  }
  assert.deepEqual(await ops(), [], 'Viewing providers must not enable alerts or mark notices read')
  await page.evaluate(() => (window.rejectChange = true))
  await toggle.click()
  await dialog.locator('[role="alert"]').waitFor()
  assert.equal(await toggle.isChecked(), false)
  assert.ok(await hasLabel('未能保存更改，请重试'))
  assert.deepEqual(await ops(), [['reset-feed', { provider: 'gemini', enabled: true }]])
  await page.evaluate(() => (window.rejectChange = false))
  for (const p of Object.keys(resetSources)) {
    await choose(p)
    await toggle.click()
    await settle()
    assert.equal(await toggle.isChecked(), true)
    await checkThumb()
    assert.deepEqual(await ops(), [['reset-feed', { provider: p, enabled: true }]])
    await render({
      provider: p,
      patch: {
        checkedAt: now - 120000,
        latest: events[p],
        previous: previous[p],
        next: p === 'codex' ? events[p] : undefined,
        unread: true,
      },
    })
  }
  for (const [p, source] of Object.entries(resetSources)) {
    await choose(p)
    assert.equal(await toggle.isChecked(), true)
    assert.equal(await read.count(), 1)
    assert.equal(await tab(p).locator('.reset-dot').count(), 1)
    assert.deepEqual(await ops(), [], 'Switching tabs must not mark this notice read')
    assert.ok((await dialog.innerText()).includes(source.credit))
    await link(source.url).click()
    await link(events[p].url).click()
    assert.deepEqual(await ops(), [
      ['external-link', { url: source.url }],
      ['external-link', { url: events[p].url }],
    ])
    if (previous[p].url !== events[p].url) {
      await link(previous[p].url).click()
      assert.deepEqual(await ops(), [['external-link', { url: previous[p].url }]])
    }
    const last = await past.innerText()
    const next = await upcoming.innerText()
    const [a, b] = await Promise.all([past.boundingBox(), upcoming.boundingBox()])
    assert.ok(
      a && b && a.x + a.width <= b.x + 1 && Math.abs(a.y - b.y) < 3,
      'Previous and next must be side by side',
    )
    assert.equal(await stage.locator('svg.reset-dial').count(), 0)
    await capture(p + '-zh')
    if (p === 'codex') {
      assert.match(last, /08:00/)
      assert.doesNotMatch(last, /07:00/)
      assert.match(next, /11:30/)
      assert.match(next, /前/, 'A by-time is a deadline, not an exact reset time')
      assert.doesNotMatch(next, /08:30/)
      // A stale next event, even one expiring exactly now, is never a forecast.
      for (const overrides of [
        { effectiveAt: now - 1 },
        { effectiveAt: now },
        { effectiveAt: undefined },
        { confirmed: false },
        { banked: true },
      ]) {
        await render({ provider: p, patch: { next: { ...events[p], ...overrides } } })
        assert.match(await upcoming.innerText(), /尚未公布/)
        assert.doesNotMatch(await upcoming.innerText(), /\d{1,2}:\d{2}/)
        assert.equal(await past.innerText(), last)
      }
      await render({ provider: p, patch: { next: { ...events[p], byTime: false } } })
      assert.doesNotMatch(await upcoming.innerText(), /前/)
      await render({ provider: p, patch: { next: events[p] } })
    }
    if (p === 'claude') {
      // Calendar dates have no offset. Turning this date into midnight UTC
      // would silently move the announcement to the 13th in Los Angeles.
      assert.match(last, /10(?:月|[-/])14/)
      assert.doesNotMatch(last, /\d{1,2}:\d{2}/)
      assert.match(next, /尚未公布/)
      assert.doesNotMatch(await dialog.innerText(), /13:31|10:43/, 'Do not turn a manual bonus into a reset')
      assert.ok(await hasLabel('需手动使用'))
      await render({ provider: p, patch: { latest: { ...events[p], expiresAt: now - 1 } } })
      assert.equal(await past.innerText(), last)
      assert.equal(await upcoming.innerText(), next)
      assert.ok(await hasLabel('已过期'))
      assert.equal(await hasLabel('需手动使用'), false)
    }
    if (p === 'gemini') {
      assert.match(last, /05:45/)
      assert.match(next, /尚未公布/)
      await render({ provider: p, patch: { latest: unconfirmed } })
      assert.equal(await past.innerText(), last)
      assert.equal(await upcoming.innerText(), next)
      assert.ok(await hasLabel('重置尚未确认'))
      assert.doesNotMatch(await dialog.innerText(), /07:30/, 'The unconfirmed post is not a reset time')
      await render({ provider: p, patch: { latest: events[p] } })
    }
    await read.click()
    await settle()
    assert.deepEqual(await ops(), [['reset-read', { provider: p, id: events[p].id }]])
    assert.equal(await read.count(), 0)
    assert.equal(await tab(p).locator('.reset-dot').count(), 0)
  }
  await render({ provider: 'gemini', lang: 'ko', appearance: 'dark', patch: { failed: true } })
  assert.ok(await hasLabel('公告暂时不可用，将自动重试。'))
  await capture('gemini-error-ko-dark')
  await render({ provider: 'gemini', patch: { latest: undefined, previous: undefined } })
  assert.ok(await hasLabel('公告暂时不可用，将自动重试。'))
  await render({
    provider: 'gemini',
    patch: { failed: false, latest: { ...events.gemini, url: events.codex.url } },
  })
  assert.equal(
    await link(events.codex.url).count(),
    0,
    'A mismatched announcement author must not be clickable',
  )
  await render({ provider: 'gemini', patch: { latest: events.gemini, previous: previous.gemini } })
  await choose('claude')
  await render({ lang: 'en', appearance: 'dark' })
  await capture('claude-expired-en-dark')
  for (const lang of ['zh-Hans', 'en', 'ja', 'ko']) {
    for (const appearance of ['light', 'dark']) {
      await page.setViewportSize({ width: 366, height: 700 })
      await page.emulateMedia({ colorScheme: appearance })
      await render({ lang, appearance })
      assert.equal(await dialog.evaluate((el) => getComputedStyle(el).colorScheme), 'dark')
      assert.equal(await dialog.evaluate((el) => getComputedStyle(el).backgroundColor), 'rgb(22, 23, 26)')
      for (const p of Object.keys(resetSources)) {
        await choose(p)
        const fits = await dialog.evaluate((el) => {
          const r = el.getBoundingClientRect()
          return (
            r.left >= 0 &&
            r.right <= innerWidth + 1 &&
            r.top >= 0 &&
            r.bottom <= innerHeight + 1 &&
            el.scrollWidth <= el.clientWidth + 1 &&
            [...el.querySelectorAll('.reset-previous, .reset-next')].every(
              (slot) => slot.scrollWidth <= slot.clientWidth + 1,
            )
          )
        })
        assert.ok(fits, [lang, appearance, p, 'dialog overflow'].join(' '))
      }
      await capture('narrow-' + lang + '-system-' + appearance)
    }
  }
  await toggle.click()
  await settle()
  assert.equal(await toggle.isChecked(), false)
  assert.deepEqual(await ops(), [['reset-feed', { provider: 'gemini', enabled: false }]])
  await choose('codex')
  assert.equal(await toggle.isChecked(), true)
  await dialog.locator('.reset-accounts').click()
  await dialog.waitFor({ state: 'detached' })
  assert.deepEqual(await page.evaluate(() => window.navigate), [[7, 'accounts']])
  await render({ provider: 'claude', patch: { unread: true } })
  await dialog.waitFor()
  assert.equal(await tab('claude').getAttribute('aria-pressed'), 'true', 'Open directly on an unread source')
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'detached' })
  assert.equal(await page.evaluate(() => window.resetCloseCount), 2)
  assert.deepEqual(await ops(), [])
  assert.equal(context.pages().length, 1)
  assert.deepEqual(errors, [])
  console.log(
    'Windows One Reset UI ✓ previous/next, deadlines, manual and unconfirmed notices, expiry, opt-in, read, links, retry, dark in four languages under both system appearances',
  )
  console.log('Synthetic previews:', directory)
} finally {
  await browser.close()
}
