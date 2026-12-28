// node scripts/mac-account-layout.mjs
// Synthetic WebKit bridge and accounts. No app profile or service is opened.
import { checkPricesAndPlans, checkSpendingReview } from './mac-price-check.mjs'
import { checkShare } from './mac-share-check.mjs'
import { checkMacNavigation } from './mac-navigation-check.mjs'
import { checkDetails } from './mac-details-check.mjs'
import { checkLedger } from './mac-ledger-check.mjs'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { chromium } from 'playwright'
import { build } from 'vite'
import { macState, now, sessionStates } from './fixture.mjs'

const origin = 'http://127.0.0.1:12345'
const bundle = await build({ logLevel: 'error', build: { write: false } })
const assets = new Map(bundle.output.map((item) => ['/' + item.fileName, item.code ?? item.source]))
assets.set('/mark.svg', readFileSync('public/mark.svg'))
const types = { html: 'text/html', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml' }
// Detail pane only, excluding the 220pt native sidebar. Also exercise enlarged text.
const sizes = [
  [1160, 992],
  [804, 740],
  [540, 560],
  [365, 400],
]
const failures = []
const browser = await chromium.launch({ channel: 'chrome' })
try {
  for (const locale of ['zh-Hans', 'en', 'ja', 'ko']) {
    const page = await browser.newPage({ locale, reducedMotion: 'reduce', serviceWorkers: 'block' })
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    await page.clock.setFixedTime(new Date(now))
    const state = macState(locale)
    const writes = []
    let fetched = false
    let rejectColor = false
    await page.route('**/*', (route) => {
      const request = route.request()
      const url = new URL(request.url())
      if (url.origin !== origin) return route.abort()
      const path = url.pathname === '/' ? '/index.html' : url.pathname
      if (request.method() === 'POST' && path === '/api/state') return route.fulfill({ json: state })
      if (request.method() === 'POST') {
        const body = request.postDataJSON()
        writes.push([path, body])
        if (path === '/api/prefs' && body.accentColor) {
          if (rejectColor) return route.fulfill({ status: 400, json: { error: 'test failure' } })
          Object.assign(state.prefs, body)
        }
        if (path === '/api/gemini-plan') state.accounts.gemini.manualPlan = body.plan
        if (path === '/api/update-prices') {
          assert.deepEqual(body, {})
          const updated = fetched ? 0 : 5
          fetched = true
          return route.fulfill({ json: { checked: 52, updated, failed: ['DeepSeek', 'OpenCode'] } })
        }
        if (path === '/api/expense') state.expenses.push({ ...body, id: 'demo-confirmed' })
        if (path === '/api/island-preferences') state.islandPreferences = body
        if (path === '/api/device-configure' && !body.enabled)
          state.deviceSync = { enabled: false, peers: [] }
        return route.fulfill({ json: {} })
      }
      if (request.method() !== 'GET' || !assets.has(path)) return route.abort()
      return route.fulfill({ body: assets.get(path), contentType: types[path.split('.').pop()] })
    })
    await page.addInitScript(() => {
      const noop = { postMessage() {} }
      window.webkit = {
        messageHandlers: {
          dashboardReady: noop,
          nativeDashboard: {
            postMessage(message) {
              window.snapshot = JSON.parse(message)
            },
          },
          dashboardPreferences: {
            async postMessage(request) {
              window.requests ??= []
              window.requests.push(request)
              return { islandEnabled: true, menuOnly: request.value ?? true }
            },
          },
          claudeCLI: noop,
          download: {
            postMessage(data) {
              window.report = data
            },
          },
        },
      }
    })
    await page.goto(origin + '/#' + 'a'.repeat(64))
    await page.locator('main.m-page').waitFor()
    await checkMacNavigation(page, locale)
    await page.evaluate(() =>
      window.dispatchEvent(new CustomEvent('argus-native', { detail: { key: 'goto', value: 'accounts' } })),
    )
    const controls = page.locator('main[data-settings="accounts"] .m-account').first()
    await controls.waitFor()
    const identity = () =>
      page.evaluate(() => ({
        quota: [...document.querySelectorAll('.m-ticks i[data-on]:first-child')].map(
          (el) => getComputedStyle(el).backgroundColor,
        ),
        marks: [...document.querySelectorAll('.m-mark .logo')].map(
          (el) => el.src || el.querySelector('img').src,
        ),
      }))
    const original = await identity()
    assert.ok(new Set(original.quota).size === 3 && original.marks.length >= 3)
    assert.ok(await page.locator('.m-mark .blossom').count())
    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height })
      const result = await controls.evaluate((row) => {
        window.scrollTo(0, document.documentElement.scrollHeight)
        const footer = document.querySelector('#snapshots')
        const bottom = innerHeight - footer.getBoundingClientRect().bottom
        row.scrollIntoView({ block: 'start' })
        const box = row.getBoundingClientRect()
        const items = Array.from(row.children).map((el) => el.getBoundingClientRect())
        return {
          insets: items.every(
            (el) =>
              el.left >= box.left + 19 &&
              el.right <= box.right - 19 &&
              el.top >= box.top + 9 &&
              el.bottom <= box.bottom - 9,
          ),
          toolbarClear: box.top >= 61,
          footerClear: bottom >= 43,
          fits: document.documentElement.scrollWidth <= innerWidth && row.scrollWidth <= row.clientWidth,
        }
      })
      assert.deepEqual(
        result,
        { insets: true, toolbarClear: true, footerClear: true, fits: true },
        locale + ' ' + width,
      )
    }
    await page.evaluate(() =>
      window.dispatchEvent(new CustomEvent('argus-native', { detail: { key: 'goto', value: 'reset' } })),
    )
    const hero = page.locator('.m-hero[data-phase=countdown]')
    await hero.waitFor()
    assert.match((await hero.innerText()).replaceAll('\n', ''), /15:12:00/)
    assert.match(await hero.innerText(), /Tibo/)
    assert.doesNotMatch(await hero.innerText(), /Gemini|Claude/)
    assert.doesNotMatch(await page.locator('.m-notices').innerText(), /https?:|codex-reset\.com|↗/)
    assert.equal(await page.locator('.m-notice [role=switch]').count(), 3)
    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height })
      const overflow = await page.evaluate(() =>
        [...document.querySelectorAll('main,.m-hero,.m-notice,main button,main strong,.m-dial .center')]
          .filter((el) => el.scrollWidth > el.clientWidth + 1)
          .map((el) => el.className),
      )
      assert.deepEqual(overflow, [], locale + ' ' + width)
    }
    await page.locator('.m-reset-title button').last().click()
    await page.locator('.m-week').waitFor()
    assert.equal(await page.locator('.m-windows > div').count(), 6)
    await page.locator('.m-reset-title button').first().click()
    await hero.waitFor()
    await checkDetails(page, state, locale, [...sizes, [1020, 900]])
    failures.push(...(await checkLedger(page, locale, [...sizes.slice(0, 3), [1020, 900]])))
    const visit = async (value) => {
      await page.evaluate(
        (value) => window.dispatchEvent(new CustomEvent('argus-native', { detail: { key: 'goto', value } })),
        value,
      )
      await page.locator('main[data-settings="' + value + '"] .m-title').waitFor({ timeout: 4000 })
    }
    for (const destination of [
      'prices',
      'rates',
      'sources',
      'sync',
      'backup',
      'island',
      'privacy',
      'general',
    ]) {
      await visit(destination)
      for (const [width, height] of sizes.slice(0, 3)) {
        await page.setViewportSize({ width, height })
        const issues = await page.evaluate(() =>
          [...document.querySelectorAll('main,main button,.m-rule,.m-seg,.m-title,.m-tools')]
            .filter((el) => el.clientWidth && el.scrollWidth > el.clientWidth + 1)
            .map((el) => [el.className, el.scrollWidth, el.clientWidth]),
        )
        if (issues.length) failures.push({ locale, destination, width, issues })
      }
    }
    const swatches = page.locator('input[name=accentColor]')
    assert.equal(await swatches.count(), 6)
    const waitForColor = (id) =>
      page.waitForFunction(
        (id) =>
          window.snapshot.accentColor === id &&
          document.documentElement.dataset.accent === id &&
          document.querySelector('input[name=accentColor]:checked')?.value === id,
        id,
        { timeout: 3000 },
      )
    await waitForColor('amber')
    // Click faster than the first save can complete.
    const savedColor = page.waitForResponse(
      (r) => r.url().endsWith('/api/state') && state.prefs.accentColor === 'titanium',
      { timeout: 3000 },
    )
    await swatches.evaluateAll((items) => {
      for (const item of items.slice(1)) item.click()
    })
    await waitForColor('titanium')
    await savedColor
    rejectColor = true
    const failedSave = page.waitForResponse((r) => r.url().endsWith('/api/prefs') && r.status() === 400)
    await page.locator('input[name=accentColor][value=iris]').evaluate((item) => item.click())
    await failedSave
    await waitForColor('titanium')
    rejectColor = false
    await visit('accounts')
    assert.deepEqual(await identity(), original, 'accent must not recolor brand or quota data')
    await visit('general')
    await page.evaluate(() => window.dispatchEvent(new Event('meter-guide')))
    const next = page.locator('dialog.m-tour[open] .m-tour-footer button:last-child')
    for (let step = 1; step <= 3; step++) {
      assert.equal(await page.locator('dialog.m-tour').getAttribute('data-step'), String(step))
      const box = await next.boundingBox()
      assert.ok(box && box.y + box.height <= 560 && box.y >= 52)
      if (step < 3) await next.click()
    }
    await page.keyboard.press('Escape')
    await page.locator('dialog[open]').waitFor({ state: 'hidden', timeout: 4000 })
    await visit('island')
    await page.locator('main [role=switch]').last().click()
    assert.ok(
      await page.evaluate(() => window.requests.some((r) => r.op === 'menuOnly' && r.value === false)),
    )
    await page
      .locator('main [role=group]')
      .filter({ has: page.locator('button[aria-pressed]') })
      .last()
      .locator('button')
      .first()
      .click()
    await page.waitForFunction(() => document.querySelectorAll('main select').length === 1, null, {
      timeout: 4000,
    })
    assert.ok(writes.some(([path, data]) => path === '/api/island-preferences' && data.islandSlotCount === 1))
    state.deviceSync = {
      enabled: true,
      service: 'onedrive',
      peers: [],
      localFiles: 1,
      savedAt: now,
      checked: now,
    }
    await page.reload()
    await page.locator('main.m-page').waitFor()
    await visit('sync')
    assert.equal(await page.locator('main .sync-progress > div').count(), 3)
    assert.equal(await page.locator('main select').count(), 0)
    if (locale === 'zh-Hans')
      assert.match(await page.locator('.m-title').innerText(), /已写入本机，等待另一台设备/)
    await page.locator('main .m-title button').last().click()
    await page.locator('main select[data-device-preview]').waitFor({ timeout: 4000 })
    assert.ok(writes.some(([path, data]) => path === '/api/device-configure' && data.enabled === false))
    state.liveSessions = sessionStates
    await page.reload()
    await page.locator('main.m-page').waitFor()
    const go = (value) =>
      page.evaluate(
        (value) => window.dispatchEvent(new CustomEvent('argus-native', { detail: { key: 'goto', value } })),
        value,
      )
    await go('5')
    const awaiting = page.locator('.m-running:has([data-state="awaiting"])')
    await awaiting.waitFor({ timeout: 4000 })
    assert.match(await awaiting.innerText(), /0:05/)
    assert.equal(
      await awaiting.locator('em').innerText(),
      { 'zh-Hans': '待确认', en: 'Confirm', ja: '確認待ち', ko: '확인 대기' }[locale],
    )
    assert.equal(await awaiting.locator('em i').evaluate((el) => getComputedStyle(el).animationName), 'none')
    assert.equal(await page.locator('.m-running').count(), 6)
    assert.equal(await page.locator('.m-running').filter({ hasText: 'tok/s' }).count(), 1)
    for (const [width, height] of sizes.slice(0, 3)) {
      await page.setViewportSize({ width, height })
      assert.ok(
        await page
          .locator('.m-running')
          .evaluateAll((rows) => rows.every((el) => el.scrollWidth <= el.clientWidth + 1)),
      )
    }
    await go('0')
    await page.locator('main[data-page="0"] .m-tool [data-state="awaiting"]').waitFor({ timeout: 4000 })
    await checkShare(page, state, writes, locale, sizes.slice(0, 3))
    await checkSpendingReview(page, state, locale)
    await checkPricesAndPlans(page, state, visit, locale)
    assert.deepEqual(errors, [])
    await page.close()
  }
  assert.deepEqual(failures, [])
  console.log(
    'Four languages passed. Share card, subscription value, ledger and live sessions covered three pane sizes, accounts and One Reset covered four.',
  )
} finally {
  await browser.close()
}
