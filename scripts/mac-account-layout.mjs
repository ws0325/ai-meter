// node scripts/mac-account-layout.mjs
// Synthetic WebKit bridge and accounts. No app profile or service is opened.
import { checkPricesAndPlans, checkSpendingReview } from './mac-price-check.mjs'
import { checkProfiles, checkScreens } from './mac-profile-check.mjs'
import { typeAudit } from './mac-type-check.mjs'
import { checkShare } from './mac-share-check.mjs'
import { checkMacNavigation } from './mac-navigation-check.mjs'
import { checkDetails } from './mac-details-check.mjs'
import { checkBillStates } from './mac-bill-state-check.mjs'
import { checkLedger, checkBillingPeriods } from './mac-ledger-check.mjs'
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
        if (path === '/api/reset-ack') {
          const { feeds, recoveries } = state.oneReset
          state.oneReset.recoveries = (recoveries ?? []).filter((item) => !body.ids.includes(item.id))
          for (const [provider, feed] of Object.entries(feeds)) {
            if (feed.latest && body.ids.includes(provider + ':' + feed.latest.id)) feed.unread = false
          }
          state.oneReset.unread = Object.values(feeds).some((feed) => feed.unread)
        }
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
    const type = typeAudit(page, locale, sizes.slice(0, 3))
    await type.visit()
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
    const feed = state.oneReset.feeds.codex
    const snapshot = structuredClone(state.oneReset)
    feed.previous.announcedAt = feed.previous.effectiveAt = now - 4 * 3600000
    feed.noticeKeys = ['done:' + feed.previous.id, 'next:' + feed.next.id]
    state.oneReset.recoveries = [{ provider: 'codex', id: 'sample', minutes: 10080, before: 72, after: 0 }]
    const commit = () => page.evaluate(() => window.dispatchEvent(new Event('meter-data')))
    const foreground = (active) =>
      page.evaluate((value) => {
        document.documentElement.dataset.windowKey = String(value)
        window.dispatchEvent(new Event('argus-window-focus'))
      }, active)
    await foreground(false)
    await commit()
    const notice = page.locator('dialog[open] .m-reset-inbox')
    await hero.locator('.last-reset').waitFor({ timeout: 3000 })
    await page.waitForTimeout(500)
    assert.equal(await notice.count(), 0, 'Do not open the reset dialog over another app')
    await foreground(true)
    await notice.waitFor({ timeout: 3000 })
    const sheet = page.locator('dialog[open]')
    assert.equal(await sheet.locator('.panelhead').count(), 0, 'The reset sheet has its own header')
    assert.equal(await hero.locator('.m-announcement + .last-reset:not(:has(svg)) + p').count(), 1)
    assert.equal(await sheet.locator('.reset-note').count(), 0)
    assert.match(await notice.locator('.reset-comparison').textContent(), /72%.*0%/)
    const checkSheet = async (width, height, cards, name, bright) => {
      await page.setViewportSize({ width, height })
      const layout = await sheet.evaluate((el) => {
        const box = el.getBoundingClientRect()
        const sections = Array.from(el.querySelectorAll('section'), (s) => s.getBoundingClientRect())
        const [view, ok] = Array.from(el.querySelectorAll('footer button'), (b) => b.getBoundingClientRect())
        const summary = el.querySelector('#reset-sheet-summary').getBoundingClientRect()
        const list = el.querySelector('.reset-list')
        const note = el.querySelector('.reset-note')
        const leftEdges = [
          ...el.querySelectorAll('h2, #reset-sheet-summary, section, .reset-note, footer button:first-child span'),
        ]
        return {
          centered:
            Math.abs(box.x * 2 + box.width - innerWidth) <= 1 &&
            Math.abs(box.y * 2 + box.height - innerHeight) <= 1,
          width: box.width,
          radius: getComputedStyle(el).borderRadius,
          cards: sections.length,
          headerClear: !el.querySelector('.reset-header button') && sections[0].top - summary.bottom >= 16,
          aligned:
            leftEdges.every((item) => Math.abs(item.getBoundingClientRect().left - box.left - 24) < 1) &&
            (!note || getComputedStyle(note).textAlign === 'left'),
          stacked: [...el.querySelectorAll('.reset-row')].every((row) => {
            const mark = row.querySelector('.m-mark').getBoundingClientRect()
            const name = row.querySelector('b')?.getBoundingClientRect()
            const detail = row.querySelector('.reset-tool small')?.getBoundingClientRect()
            return mark.width === 24 && mark.height === 24 && !!name && !!detail &&
              name.bottom <= detail.top && Math.abs(detail.left - name.left) < 1
          }),
          noClipping:
            (innerHeight < 560 && sections.length > 1) || list.scrollHeight <= list.clientHeight + 1,
          smoke:
            getComputedStyle(el).backgroundImage === 'none' &&
            getComputedStyle(el).backgroundColor === 'rgba(14, 15, 18, 0.94)' &&
            getComputedStyle(el, '::before').backgroundImage.includes('linear-gradient') &&
            !el.querySelector('.reset-badge') &&
            [...el.querySelectorAll('.reset-comparison, time')].every((item) =>
              getComputedStyle(item).backgroundColor === 'rgba(0, 0, 0, 0)' &&
              getComputedStyle(item).borderRadius === '0px'),
          neutral: [...el.querySelectorAll('section')].every((item) =>
            getComputedStyle(item).borderRadius === '14px' && getComputedStyle(item).backgroundColor === 'rgba(255, 255, 255, 0.07)'),
          spacing: sections.slice(1).every((s, i) => Math.abs(s.top - sections[i].bottom - 10) < 1),
          actions:
            view.height === 34 && ok.height === 34 && ok.width >= 88 && ok.left > view.right &&
            view.y === ok.y && Math.abs(ok.right - sections[0].right) < 1,
          noOverflow: [el, ...el.querySelectorAll('section, button, time, .reset-row, .reset-list')].every(
            (item) => item.scrollWidth <= item.clientWidth + 1,
          ),
        }
      })
      assert.deepEqual(
        layout,
        {
          centered: true,
          width: Math.min(width - 48, 420),
          radius: '28px',
          cards,
          headerClear: true,
          aligned: true,
          stacked: true,
          spacing: true,
          actions: true,
          noOverflow: true,
          noClipping: true,
          smoke: true,
          neutral: true,
        },
        locale + ' ' + name,
      )
      if (!process.env.ARGUS_RESET_PREVIEWS) return
      await page.evaluate((light) => {
        const paper = document.createElement('div')
        paper.id = 'synthetic-page'
        paper.style.cssText =
          'position:fixed;inset:0;z-index:999;overflow:hidden;font:15px/1.5 system-ui;' +
          (light ? 'background:white;color:black' : 'background:#101317;color:white')
        paper.textContent = 'Synthetic article · The quick brown fox jumps over the lazy dog. '.repeat(320)
        document.body.append(paper)
      }, bright)
      await page.screenshot({ path: process.env.ARGUS_RESET_PREVIEWS + '/' + locale + '-' + name + '.png' })
      await page.locator('#synthetic-page').evaluate((el) => el.remove())
    }
    await checkSheet(365, 400, 1, 'small', true)
    await checkSheet(560, 440, 1, 'personal', false)
    if (locale === 'zh-Hans') assert.equal(await notice.locator('.reset-tool small').innerText(), '每周额度')
    assert.equal(await notice.locator('time').count(), 1)
    assert.equal(
      await notice
        .locator('time span, .reset-comparison > *')
        .evaluateAll((items) =>
          items.every((e) => e.clientHeight <= parseFloat(getComputedStyle(e).lineHeight) + 1),
        ),
      true,
    )
    assert.equal(await hero.locator('.last-reset').count(), 1)
    assert.equal(await notice.evaluate((e) => e.scrollWidth <= e.clientWidth + 1), true)
    await notice.locator('button.main').click()
    await notice.waitFor({ state: 'detached' })
    assert.ok(
      writes.some(
        ([path, b]) =>
          path === '/api/reset-ack' &&
          b.ids.includes('sample') &&
          b.ids.includes('codex:next:' + feed.next.id),
      ),
    )
    await commit()
    await page.waitForFunction(() => !window.snapshot.unread)
    assert.equal(await page.locator('dialog[open]').count(), 0)
    feed.unread = state.oneReset.unread = true
    feed.noticeKeys = ['next:' + feed.next.id]
    await commit()
    await notice.waitFor({ timeout: 3000 })
    assert.equal(await notice.locator('strong').count(), 0)
    assert.equal(await notice.locator('time').count(), 1)
    await checkSheet(560, 440, 1, 'forecast', true)
    assert.equal(await notice.locator('.reset-note').count(), 1)
    await notice.locator('section button').click()
    await page.waitForFunction(() => !!document.querySelector('.m-reset-inbox section button:enabled'))
    assert.ok(writes.some(([path, b]) => path === '/api/account-check' && b.provider === 'codex'))
    const claude = state.oneReset.feeds.claude
    claude.unread = true
    claude.noticeKeys = ['done:' + claude.previous.id]
    claude.previous.effectiveAt = now - 60 * 60000
    state.oneReset.recoveries = [
      { provider: 'gemini', id: 'another', minutes: 300, before: 89.75, after: 1.25 },
    ]
    await commit()
    await notice.locator('section').nth(2).waitFor()
    await type.audit('reset inbox')
    await checkSheet(540, 560, 3, 'multiple', false)
    await checkSheet(365, 400, 3, 'compact', true)
    // At very short heights only the list scrolls. The last tool remains reachable.
    assert.ok(await notice.locator('.reset-list').evaluate((list) => {
      list.scrollTop = list.scrollHeight
      const last = list.lastElementChild.getBoundingClientRect()
      const bounds = list.getBoundingClientRect()
      return last.top >= bounds.top - 1 && last.bottom <= bounds.bottom + 1
    }))
    assert.equal(await notice.locator('.reset-note').count(), 1)
    assert.equal(await notice.locator('section .reset-row button').count(), 2)
    const viewReset = notice.locator('footer button').first()
    await page.mouse.move(5, 5)
    assert.equal(
      await viewReset.evaluate((button) => getComputedStyle(button, '::before').backgroundColor),
      'rgba(0, 0, 0, 0)',
    )
    await viewReset.hover()
    await page.waitForFunction(() => {
      const inbox = document.querySelector('.m-reset-inbox')
      const hover = getComputedStyle(inbox.querySelector('footer button'), '::before').backgroundColor
      return hover === getComputedStyle(inbox.querySelector('section')).backgroundColor
    }, null, { timeout: 1500 })
    await viewReset.click()
    await notice.waitFor({ state: 'detached' })
    assert.equal(state.oneReset.unread, false)
    for (const via of ['Escape', 'backdrop']) {
      state.oneReset.recoveries = [{ provider: 'claude', id: via, minutes: 300, before: 80, after: 2 }]
      await commit()
      await notice.waitFor({ timeout: 3000 })
      if (via === 'Escape') await page.keyboard.press('Escape')
      else await page.mouse.click(5, 5)
      await notice.waitFor({ state: 'detached' })
      assert.deepEqual(state.oneReset.recoveries, [])
    }
    await page.evaluate(() =>
      window.dispatchEvent(new CustomEvent('argus-native', { detail: { key: 'goto', value: '0' } })),
    )
    await page.locator('.m-next .when .last-reset').waitFor({ timeout: 3000 })
    assert.equal(await page.locator('.m-next .what').innerText(), 'Codex · Tibo')
    assert.equal(await page.locator('.m-next .what .m-mark').count(), 1)
    await page.locator('.m-next').click()
    await hero.waitFor()
    state.oneReset = snapshot
    await commit()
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
      await type.audit('tour ' + step)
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
    await checkScreens(page, state, locale, type.audit)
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
    assert.doesNotMatch(await awaiting.innerText(), /tok\/s|—|·/)
    assert.equal(await page.locator('.m-running').filter({ hasText: 'tok/s' }).count(), 5)
    const prefix = { 'zh-Hans': '平均', en: 'Avg', ja: '平均', ko: '평균' }[locale]
    const values = { thinking: '57', planning: '<0.1', executing: '3.0', streaming: '48', compacting: '1,234' }
    for (const [state, value] of Object.entries(values)) {
      const row = page.locator('.m-running:has([data-state="' + state + '"])')
      assert.equal(await row.getByText(prefix + ' ' + value + ' tok/s', { exact: true }).count(), 1)
    }
    for (const [width, height] of sizes.slice(0, 3)) {
      await page.setViewportSize({ width, height })
      assert.ok(
        await page
          .locator('.m-running')
          .evaluateAll((rows) => rows.every((el) => {
            if (el.scrollWidth > el.clientWidth + 1) return false
            const cells = [...el.querySelectorAll('em, :scope > span, :scope > strong')]
            const boxes = cells.map((cell) => {
              const range = document.createRange()
              range.selectNodeContents(cell)
              return range.getBoundingClientRect()
            })
            return cells.every((cell, i) =>
              cell.scrollWidth <= cell.clientWidth + 1 &&
              boxes[i].height < 25 &&
              (i === 0 || boxes[i - 1].right + 3 <= boxes[i].left),
            )
          })),
        locale + ' ' + width + ' live session cell clipped, wrapped or overlapping',
      )
    }
    await go('0')
    for (const value of ['Claude Code', 'Codex', 'Gemini CLI', 'Gemini · Antigravity', 'Qwen Code', 'Kimi Code', 'ZCode', 'OpenCode']) {
      await page.evaluate(value => window.dispatchEvent(new CustomEvent('argus-native',
        { detail: { key: 'focusSession', value } })), value)
      await page.waitForFunction(value => {
        const selected = document.querySelector('main[data-page="5"] .m-recent')?.closest('section')?.querySelector('select')
        const focused = document.activeElement
        return selected?.value === value && (focused?.matches('.m-recent') || focused?.getAttribute('data-provider')===value)
      }, value, {timeout:4000})
      assert.equal(await page.locator('dialog[open]').count(), 0)
    }
    await go('0')
    await page.locator('main[data-page="0"] .m-tool [data-state="awaiting"]').waitFor({ timeout: 4000 })
    await checkShare(page, state, writes, locale, sizes.slice(0, 3))
    await checkSpendingReview(page, state, locale)
    await checkPricesAndPlans(page, state, visit, locale)
    await checkProfiles(page, state, locale, type.audit)
    type.finish()
    await checkBillStates(page, state)
    if (locale === 'zh-Hans') await checkBillingPeriods(page, state)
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
