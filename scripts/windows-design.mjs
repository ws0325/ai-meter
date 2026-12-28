// Synthetic WebView2 pipe, with no application server, real profile or login.
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { now, state, sessionStates } from './fixture.mjs'

const version = JSON.parse(readFileSync('package.json', 'utf8')).version
if (process.argv.includes('--mac-snapshots')) {
  execFileSync('bash', ['scripts/mac-design.sh'], { stdio: 'inherit' })
  process.exit(0)
}
const out = '.build/windows-design'
mkdirSync(out, { recursive: true })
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
        { state: { ...state, liveSessions: sessionStates }, version },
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
      await page.locator('aside [aria-keyshortcuts="Control+2"]').click()
      await page.locator('main[data-page="5"] .live-cards').waitFor()
      for (const { state } of sessionStates) {
        const row = page.locator('.live-cards [data-state="' + state + '"]')
        assert.equal(
          (await row.innerText()).includes('tok/s'),
          ['streaming', 'completed', 'waiting', 'stopped'].includes(state),
        )
        if (state === 'awaiting') {
          assert.match(await row.innerText(), /待确认/)
          assert.match(await row.innerText(), /0:05/)
        }
      }
      await capture('live-sessions')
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
  await windowsPreviews(browser)
} finally {
  await browser.close()
}
console.log('Windows preview saved to ' + out + ' at 1400×940, 1024×768 and 125% DPI')
assert.deepEqual(issues, [])
