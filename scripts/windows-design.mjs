// Synthetic WebView2 pipe, with no application server, real profile or login.
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { now, state, macState, sessionStates } from './fixture.mjs'

const version = JSON.parse(readFileSync('package.json', 'utf8')).version
if (process.argv.includes('--mac-snapshots')) {
  execFileSync('bash', ['scripts/mac-design.sh'], { stdio: 'inherit' })
  process.exit(0)
}
const out = '.build/windows-design'
mkdirSync(out, { recursive: true })
// Match the packaged document's policy. Tests must not make remote calls or
// inadvertently depend on looser browser permissions than the native host.
const policy = readFileSync('windows/dashboard_windows.go', 'utf8').match(
  /Content-Security-Policy: ([^"\\\n]+)/,
)?.[1]
assert.ok(policy?.includes("connect-src 'none'"))

async function checkShareExports(page, canvas) {
  // The test clipboard lives in this page only. Never read or replace the system clipboard.
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        async write([item]) {
          const blob = await item.getType('image/png')
          const reader = new FileReader()
          await new Promise((resolve, reject) => {
            reader.onload = resolve
            reader.onerror = reject
            reader.readAsDataURL(blob)
          })
          window.copiedCard = reader.result
        },
      },
    })
  })
  const preview = await canvas.evaluate((el) => el.toDataURL('image/png'))
  const actions = page.locator('.m-share-actions button')
  await actions.last().click()
  await page.waitForFunction(() => !!window.copiedCard)
  assert.ok(await page.evaluate((png) => window.copiedCard === png, preview), 'clipboard matches preview')
  const [file] = await Promise.all([page.waitForEvent('download'), actions.first().click()])
  assert.equal(file.suggestedFilename(), 'QuotaWink.png')
  assert.ok(
    readFileSync(await file.path()).equals(Buffer.from(preview.split(',')[1], 'base64')),
    'PNG matches preview',
  )
  await file.delete()
}
async function windowsPreviews(browser) {
  await Promise.all(
    [
      [1400, 940, 1, ''],
      [1024, 768, 1, '-1024'],
      [1120, 752, 1.25, '-125'],
      ...['en', 'ja', 'ko'].map((locale) => [1024, 768, 1, '-' + locale, locale]),
    ].map(async ([width, height, deviceScaleFactor, suffix, language = 'zh-Hans']) => {
      const page = await browser.newPage({
        locale: language,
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
        return route.fulfill({
          path: join('dist', url.pathname === '/' ? 'index.html' : url.pathname),
          headers: { 'Content-Security-Policy': policy },
        })
      })
      const crossPlatform = macState(language)
      const publicNews = crossPlatform.oneReset.feeds.codex
      const includeForecast = width !== 1120
      // A personal window ending sooner must never replace the public promise.
      publicNews.unread = false
      publicNews.previous.effectiveAt = now - 6 * 3600000
      publicNews.previous.announcedAt = now - 7 * 3600000
      const shared = includeForecast
        ? {
            accounts: crossPlatform.accounts,
            windows: crossPlatform.windows,
            oneReset: { ...crossPlatform.oneReset, unread: false },
          }
        : {}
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
          state.oneReset ??= { feeds, unread: false }
          const replies = {
            state,
            'windows-live': { ok: true },
            'windows-live-preview': { ok: true },
            'quota-display': { ok: true },
            'windows-tools': { claude: client, codex: client },
            'update-state': { version, automatic: true, available: true },
          }
          window.chrome.webview = {
            addEventListener: (event, cb) => {
              if (event === 'message') receive.add(cb)
            },
            postMessage(text) {
              const { id, op, payload } = JSON.parse(text)
              if (op === 'windows-live') {
                state.windowsLive = payload.enabled
                if (!payload.enabled) delete state.windowsPreviewUntil
              }
              if (op === 'windows-live-preview')
                state.windowsPreviewUntil = payload.enabled ? Date.now() + 30000 : undefined
              if (op === 'quota-display') state.quotaDisplay = payload.display
              if (!(op in replies)) throw Error('Unexpected desktop command ' + op)
              queueMicrotask(() =>
                receive.forEach((f) => f({ data: 'argus:' + JSON.stringify({ id, result: replies[op] }) })),
              )
            },
          }
        },
        {
          state: {
            ...state,
            ...shared,
            language,
            systemLanguage: language,
            liveSessions: sessionStates.map((s) =>
              suffix === '-1024' && s.state === 'streaming' ? { ...s, tokensPerSecond: null } : s,
            ),
          },
          version,
        },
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
      assert.equal(await page.locator('main[data-page="0"] .m-quotas').count(), 1, 'Windows quota rows')
      assert.equal(await page.locator('main[data-page="0"] .m-next').count(), 1, 'One Reset dial')
      assert.equal(await page.locator('main[data-page="0"] .m-usage').count(), 1, 'Combined usage chart')
      if (includeForecast) {
        assert.equal(await page.locator('.m-next .last-reset').count(), 1)
        assert.match(await page.locator('.m-next .what').innerText(), /Codex · Tibo/)
        assert.equal(await page.locator('.m-quotas .m-tool').count(), 3)
        assert.equal(await page.locator('.m-quotas .m-tool').last().locator('.m-gauge').count(), 2)
      } else {
        assert.equal(await page.locator('.m-quotas .m-spare button').count(), 1)
        assert.equal(await page.locator('.m-next .last-reset').count(), 0)
      }
      if (width === 1024) {
        const home = page.locator('main[data-page="0"]')
        for (const [w, h] of [
          [1240, 900],
          [760, 560],
          [1024, 768],
        ]) {
          await page.setViewportSize({ width: w, height: h })
          await home.evaluate((el) => (el.scrollTop = 0))
          await capture('home-' + w)
          const problems = await home.evaluate((main) => {
            const issues = []
            for (const b of main.querySelectorAll('.m-quotas .who b')) {
              const range = document.createRange()
              range.selectNodeContents(b.firstChild)
              if (range.getClientRects().length > 1) issues.push('wrapped ' + b.firstChild.textContent)
            }
            for (const e of main.querySelectorAll(
              '.m-gauge, .m-tool .who, .m-stats, .m-chart, .m-detail, .m-rhythm, .m-detail header, .m-seg button, .m-next, .m-next .when, .section-tools, .m-stats > button, .m-stats > div',
            )) {
              // The soft bloom canvas intentionally extends 40px beyond the data area.
              if (e.matches('.m-chart')) {
                const box = e.closest('.m-usage').getBoundingClientRect()
                const cells = e.querySelector('.cells').getBoundingClientRect()
                if (cells.right > box.right || cells.left < box.left) issues.push('clipped plot')
              } else if (e.clientWidth && e.scrollWidth > e.clientWidth + 2)
                issues.push(e.className + ' ' + e.scrollWidth + '/' + e.clientWidth)
            }
            return issues
          })
          if (problems.length) issues.push([language, w, ...problems])
          await home.locator('.m-rhythm').scrollIntoViewIfNeeded()
          await capture('activity-' + w)
        }
        for (const part of ['.m-quotas', '.m-stats', '.m-detail header']) {
          const buttons = home.locator(part + ' [aria-pressed]')
          for (const i of [1, 0]) {
            await buttons.nth(i).click()
            await home.locator(part + ' [aria-pressed="true"]').waitFor()
            assert.equal(await buttons.nth(i).getAttribute('aria-pressed'), 'true', part)
          }
        }
        await home.locator('.m-rhythm header button').click()
        const canvas = page.locator('dialog .m-share canvas')
        await canvas.waitFor()
        assert.deepEqual(await canvas.evaluate((c) => [c.width, c.height]), [2400, 1350])
        await capture('share')
        assert.ok(
          await page.locator('dialog:has(.m-share)').evaluate((el) => {
            const box = el.getBoundingClientRect()
            return Math.abs(box.top + box.height / 2 - innerHeight / 2) < 2
          }),
          'centered share card',
        )
        await checkShareExports(page, canvas)
        await page.keyboard.press('Escape')
        await canvas.waitFor({ state: 'hidden' })
        await home.locator('.win-more > button').click()
        await page.locator('.win-charts').waitFor()
        await capture('expanded')
        assert.equal(await page.locator('.win-today button').count(), 2)
        const today = home.locator('.win-today button[data-platform="Codex"]')
        await today.click()
        assert.equal(await home.locator('#period-summary select').first().inputValue(), 'Codex')
        assert.equal(await home.locator('.m-quotas .m-tool').count(), 3)
        await home.locator('#period-summary select').first().selectOption({ index: 0 })
        await home.locator('#period-summary .anchor > button').click()
        await home.locator('#period-summary .popover button').nth(4).click()
        await home.locator('.win-more > button').click()
        await home.locator('.m-next').click()
        await page.locator('dialog.one-reset').waitFor()
        await page.keyboard.press('Escape')
        await page.locator('dialog.one-reset').waitFor({ state: 'hidden' })
        await home.evaluate((el) => (el.scrollTop = 0))
      }
      if (language === 'zh-Hans') {
        await capture('overview')
        await page.emulateMedia({ colorScheme: 'dark' })
        await capture('dark')
        await page.emulateMedia({ colorScheme: 'light' })
      }
      await page.locator('aside [aria-keyshortcuts="Control+2"]').click()
      await page.locator('main[data-page="5"] .live-cards').waitFor()
      const prefix = { 'zh-Hans': '平均', en: 'Avg', ja: '平均', ko: '평균' }[language]
      const expected = { thinking: '57', planning: '<0.1', executing: '3.0', compacting: '1,234', streaming: '48' }
      if (suffix === '-1024') delete expected.streaming
      for (const { state } of sessionStates) {
        const row = page.locator('.live-cards [data-state="' + state + '"]')
        const rate = row.locator('.session-speed strong')
        if (expected[state]) {
          assert.equal(await rate.count(), 1, language + ' ' + state)
          assert.equal(await rate.innerText(), prefix + ' ' + expected[state] + ' tok/s')
          assert.ok(await row.evaluate((el) => {
            const name = el.querySelector('.session-name').getBoundingClientRect()
            const tokens = el.querySelector('.session-speed span').getBoundingClientRect()
            const range = document.createRange()
            range.selectNodeContents(el.querySelector('.session-speed strong'))
            const average = range.getBoundingClientRect()
            return range.getClientRects().length === 1 && name.right + 3 < average.left &&
              average.bottom <= tokens.top + 1 && average.right < el.getBoundingClientRect().right
          }), language + ' ' + width + ' ' + state)
        } else {
          assert.equal(await rate.count(), 0)
          assert.doesNotMatch(await row.innerText(), /tok\/s|—/)
        }
        if (language === 'zh-Hans' && state === 'awaiting') {
          assert.match(await row.innerText(), /待确认/)
          assert.match(await row.innerText(), /0:05/)
        }
      }
      await capture('live-sessions')
      if (language !== 'zh-Hans') return page.close()
      const dot = (state) =>
        page
          .locator('.live-cards [data-state="' + state + '"] b')
          .evaluate((el) => getComputedStyle(el, '::before').animationName)
      assert.equal(await dot('streaming'), 'none')
      await page.emulateMedia({ reducedMotion: 'no-preference' })
      assert.equal(await dot('streaming'), 'session-breathe')
      assert.equal(await dot('awaiting'), 'none')
      await page.emulateMedia({ reducedMotion: 'reduce' })
      for (const pane of ['accounts', 'general', 'island', 'budgets']) {
        await page.evaluate(
          (pane) => window.dispatchEvent(new CustomEvent('meter-restore', { detail: { pane } })),
          pane,
        )
        await page.locator('main[data-settings="' + pane + '"]').waitFor()
        await capture(pane)
        if (pane === 'island') {
          const toggle = page.getByRole('switch')
          // The OpenAI mark also contains a span. Only the direct child is the usage strip.
          const strip = page.locator('.taskbar-preview > span')
          const trial = page.locator('[data-taskbar-preview]')
          assert.equal(await trial.count(), 1)
          await trial.click()
          await page.locator('[data-taskbar-preview][aria-pressed="true"]').waitFor()
          await trial.click()
          await page.locator('[data-taskbar-preview][aria-pressed="false"]').waitFor()
          await toggle.click()
          await strip.waitFor({ state: 'detached' })
          assert.equal(await trial.count(), 0)
          await toggle.click()
          await strip.waitFor()
          assert.equal(await strip.locator(':scope > b').count(), 2)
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
  await windowsPreviews(browser)
} finally {
  await browser.close()
}
console.log('Windows preview saved to ' + out + ' at 760×560, 1024×768, 1240×900, 1400×940 and 125% DPI')
assert.deepEqual(issues, [])
