// node website/touch-check.mjs [http://127.0.0.1:4188/]
// With no URL, use a temporary loopback server for the existing static build.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { chromium } from 'playwright'
import { preview } from './serve.mjs'

const site = process.argv[2] ? null : await preview()
const url = new URL(process.argv[2] || site.url)
assert.ok(['http:', 'https:'].includes(url.protocol) && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
  && !url.username && !url.password, 'Use a loopback URL without credentials')

async function center(locator) {
  await locator.evaluate(el => el.scrollIntoView({block: 'center', behavior: 'instant'}))
  await locator.evaluate(async el => {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    const enter = el.closest('[data-enter]')
    if (enter) await Promise.all(enter.getAnimations().map(a => a.finished))
  })
  return locator.boundingBox()
}

// Send actual touch input. Synthetic DOM events skip scrolling, pointercancel
// and the browser's early input event on a native range.
async function swipe(page, client, x, y, dx, dy) {
  const before = await page.evaluate(() => scrollY)
  const send = (type, fraction) => client.send('Input.dispatchTouchEvent', {
    type, touchPoints: type === 'touchEnd' ? [] : [{x: x + dx * fraction, y: y + dy * fraction, id: 1}],
  })
  await send('touchStart', 0)
  for (let i = 1; i <= 8; i++) {
    await send('touchMove', i / 8)
    await page.waitForTimeout(16)
  }
  await page.waitForTimeout(100) // Lift at rest, without a fling.
  await send('touchEnd')
  return await page.evaluate(() => scrollY) - before
}

async function dock(page) {
  const tool = page.locator('.dock-app[data-tool="claude"]')
  await tool.evaluate(el => scrollTo({top: scrollY + el.getBoundingClientRect().top - 88, behavior: 'instant'}))
  await tool.tap()
  const info = page.locator('#tool-info')
  await info.waitFor()
  const visible = await info.evaluate(el => {
    const r = el.getBoundingClientRect()
    return r.top >= document.querySelector('.mast').getBoundingClientRect().bottom && r.bottom <= innerHeight
      && [.1, .5, .9].every(y => el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + y * r.height)))
  })
  assert.ok(visible, 'The entire tool description must clear the header and the next chapter')
  await page.keyboard.press('Escape')
}

async function island(page, client) {
  const screen = page.locator('#screen')
  await center(screen)
  const frame = page.frameLocator('#screen')
  const usage = frame.locator('#qw-tab-usage')
  await usage.tap()
  assert.equal(await usage.getAttribute('aria-selected'), 'true', 'The first touch must switch tabs')
  const panel = await frame.locator('.qw-panel').boundingBox()
  const x = panel.x + panel.width / 2, y = panel.y + panel.height / 2
  assert.ok(await swipe(page, client, x, y, 0, -175) > 100, 'An upward swipe on the island must scroll the page')
  await center(screen)
  await page.mouse.move(x, y)
  const before = await page.evaluate(() => scrollY)
  await page.mouse.wheel(0, 166)
  await page.waitForFunction(start => scrollY > start + 100, before)
}

async function reset(page, client) {
  const range = page.locator('#reset-demo input[type="range"]')
  const state = () => range.evaluate(el => {
    const root = el.closest('#reset-demo')
    return [el.valueAsNumber, root.dataset.phase, root.querySelector('.qw-toggle').dataset.action]
  })
  async function scrollAcross(fraction) {
    const b = await center(range)
    const before = await state()
    const phases = await range.evaluateHandle(el => {
      const root = el.closest('#reset-demo'), seen = []
      const watch = new MutationObserver(() => seen.push(root.dataset.phase))
      watch.observe(root, {attributes: true, attributeFilter: ['data-phase']})
      return () => { watch.disconnect(); return seen }
    })
    const amount = await swipe(page, client, b.x + b.width * fraction, b.y + b.height / 2, 0, -180)
    assert.ok(amount > 100, 'Vertical scrolling must work across the reset timeline')
    assert.deepEqual(await phases.evaluate(stop => stop()), [], 'Scrolling must never announce a reset')
    await phases.dispose()
    assert.deepEqual(await state(), before, 'Scrolling must preserve time, phase and playback')
  }
  await scrollAcross(.815)
  const b = await center(range)
  const x = b.x + b.width * .38, y = b.y + b.height / 2
  await page.touchscreen.tap(x, y)
  const [tapped] = await state()
  assert.ok(tapped > 310 && tapped < 450, 'Tapping the timeline should seek')
  assert.ok(Math.abs(await swipe(page, client, x, y, b.width * .42, 2)) < 2, 'Dragging must not scroll')
  const [dragged, phase, action] = await state()
  assert.ok(dragged > 740 && dragged < 900 && phase === 'confirmed' && action === 'play', 'Drag to a paused point')
  await scrollAcross(.02)
}

let browser
try {
  browser = await chromium.launch(existsSync(chromium.executablePath()) ? {} : {channel: 'chrome'})
  for (const [width, height] of [[320, 568], [375, 667], [768, 1024], [1024, 768]]) {
    const context = await browser.newContext({
      viewport: {width, height}, hasTouch: true, isMobile: true, reducedMotion: 'no-preference',
      locale: 'zh-CN', serviceWorkers: 'block', acceptDownloads: false,
    })
    try {
      const errors = []
      await context.route('**/*', route => {
        if (new URL(route.request().url()).origin === url.origin) return route.continue()
        errors.push('Blocked an external request')
        return route.abort()
      })
      await context.routeWebSocket('**/*', socket => socket.close())
      const page = await context.newPage()
      const client = await context.newCDPSession(page)
      page.setDefaultTimeout(6000)
      page.on('pageerror', error => errors.push(error.message))
      await page.goto(url.href)
      await page.evaluate(() => document.fonts.ready)
      await dock(page)
      await island(page, client)
      await reset(page, client)
      assert.deepEqual(errors, [])
      console.log(`${width}×${height} dock, island taps, touch scroll, wheel, timeline seek and cancel OK`)
    } finally { await context.close() }
  }
} finally {
  await browser?.close()
  site?.stop()
}
