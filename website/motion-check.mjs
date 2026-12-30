// Run against the local source server or pass a local URL for a production build.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const url = new URL(process.argv[2] || 'http://127.0.0.1:4178/night.html')
assert.ok(['http:', 'https:'].includes(url.protocol) && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
  && !url.username && !url.password, 'Use a local preview URL without credentials')

async function check(browser, { mobile = false, reduced = false, fallback = false } = {}) {
  const viewport = mobile ? { width: 390, height: 844 } : { width: 1440, height: 920 }
  const context = await browser.newContext({
    viewport, isMobile: mobile, hasTouch: mobile, reducedMotion: reduced ? 'reduce' : 'no-preference',
    acceptDownloads: false, serviceWorkers: 'block',
  })
  const errors = []
  try {
    await context.route('**/*', route => {
      if (new URL(route.request().url()).origin === url.origin) return route.continue()
      errors.push('Blocked an external request')
      return route.abort()
    })
    await context.routeWebSocket('**/*', socket => socket.close())
    await context.addInitScript(() => {
      const request = window.requestAnimationFrame.bind(window)
      window.qwFrameCount = 0
      window.requestAnimationFrame = fn => { window.qwFrameCount++; return request(fn) }
    })
    const page = await context.newPage()
    page.setDefaultTimeout(8000)
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(url.href)
    await page.evaluate(() => document.fonts.ready)
    await page.locator('#mascot.lit, #mascot.portrait-only').waitFor()
    assert.deepEqual(await page.evaluate(() => [innerWidth, matchMedia('(prefers-reduced-motion: reduce)').matches]),
      [viewport.width, reduced])
    await mascot(page, { mobile, reduced, fallback })
    if (!fallback) {
      await scroll(page, reduced)
      await reset(page, reduced)
    }
    assert.deepEqual(errors, [])
    console.log(viewport.width, fallback ? 'WebGL disabled' : reduced ? 'reduced motion' : 'full motion', 'OK')
  } finally {
    await context.close()
  }
}

// Inspect actual shader uniforms. A CSS translation of a still image cannot pass this check.
function pose() {
  const gl = document.querySelector('#mascot canvas').getContext('webgl2')
  const program = gl.getParameter(gl.CURRENT_PROGRAM)
  const uniform = name => Array.from(gl.getUniform(program, gl.getUniformLocation(program, name)))
  return { gaze: uniform('gaze')[0], rotation: uniform('modelMatrix').slice(0, 3) }
}

async function mascot(page, { mobile, reduced, fallback }) {
  const button = page.locator('#mascot')
  const available = await page.evaluate(() => !!document.createElement('canvas').getContext('webgl2'))
  assert.equal(available, !fallback, 'Check that Chrome can exercise both WebGL2 and the fallback')
  if (fallback) {
    const image = button.locator('img')
    await image.waitFor()
    assert.ok(await image.evaluate(async img => {
      await img.decode()
      return img.clientWidth > 0 && img.naturalWidth > img.clientWidth * 1.4 && +getComputedStyle(img).opacity > .9
    }), 'Expected a sharp, visible fallback portrait')
    assert.ok(await button.locator('canvas').isHidden())
  } else {
    await page.locator('#mascot.lit canvas').waitFor()
    const { x, y, width, height } = await button.boundingBox()
    const center = x + width / 2, level = y + height / 2
    const start = await page.evaluate(pose)
    const look = async target => {
      await page.mouse.move(target, level)
      await page.waitForTimeout(360)
      return page.evaluate(pose)
    }
    const left = await look(10)
    const right = await look(page.viewportSize().width - 10)
    if (reduced) {
      assert.deepEqual(left, start)
      assert.deepEqual(right, start)
      await idle(page, 'reduced-motion hero')
    } else {
      const rotationChange = (a, b) => Math.hypot(...a.rotation.map((n, i) => n - b.rotation[i]))
      assert.ok(left.gaze < 0 && right.gaze > 0 && rotationChange(left, right) > .1, 'Eyes and case must follow the pointer')
      const before = await look(center)
      await page.mouse.down()
      const during = await look(center + width * .36)
      await page.mouse.up()
      assert.ok(rotationChange(before, during) > .3, 'Horizontal drag must rotate the case')
      assert.equal(await page.locator('#peek').getAttribute('data-state'), 'closed', 'Dragging opened the demo')
    }
  }
  // Use a real click/tap after releasing the drag so suppression cannot leak into the next click.
  if (mobile) await button.tap()
  else await button.click()
  await page.locator('#peek[data-state="open"][data-view="sessions"]').waitFor({ state: 'attached' })
  await page.keyboard.press('Escape')
  await page.locator('#peek[data-state="closed"]').waitFor({ state: 'attached' })
  // The eyes settle back after a short idle delay, even with the pointer still on the case.
  if (!reduced && !fallback) await idle(page, 'closed notch', 3300)
}

async function scroll(page, reduced) {
  const { layers, tilts } = await page.evaluate(async () => {
    const frame = () => new Promise(resolve => requestAnimationFrame(resolve))
    const monitor = document.querySelector('.monitor')
    const positions = () => ['.universe .space', '#mascot', '#drift'].map((selector, i) => {
      const element = document.querySelector(selector)
      const box = element.getBoundingClientRect()
      const key = ['--far-y', '--mid-y', '--near-y'][i]
      return [parseFloat(getComputedStyle(element).getPropertyValue(key)), box.top + box.height / 2 + scrollY]
    })
    const before = positions()
    window.scrollTo({ top: innerHeight * .28, behavior: 'instant' })
    await frame()
    await frame()
    const layers = positions().map((p, i) => p.map((n, j) => n - before[i][j]))
    const top = document.querySelector('.theater').getBoundingClientRect().top + scrollY + monitor.offsetTop
    const end = top - innerHeight * .2
    const tilts = []
    window.scrollTo({ top: end, behavior: 'smooth' })
    const deadline = performance.now() + 4000
    do {
      await frame()
      const transform = getComputedStyle(monitor).transform
      const m = transform === 'none' ? new DOMMatrix() : new DOMMatrix(transform)
      tilts.push(Math.abs(Math.atan2(m.m23, m.m22) * 180 / Math.PI))
    } while (Math.abs(end - scrollY) > 1 && performance.now() < deadline)
    if (Math.abs(end - scrollY) > 1) throw new Error('Scroll did not reach the Mac display')
    return { layers, tilts }
  })
  if (reduced) {
    assert.ok(layers.flat().every(value => Math.abs(value) < 1) && tilts.every(angle => angle < .5),
      'Reduced motion should disable parallax and screen tilt')
    return
  }
  for (const [property, distance] of layers) {
    assert.ok(Math.abs(property) > 4 && Math.abs(property - distance) < 2, 'Layer did not move with its CSS offset')
  }
  const [far, mid, near] = layers.map(([, distance]) => distance)
  assert.ok(far > mid + 4 && mid > near + 4, 'Depth layers moved together')
  assert.ok(tilts[0] > 3 && tilts.at(-1) < .5 && tilts.some(n => n > 1 && n < tilts[0] - 1),
    'Mac display should straighten progressively during scrolling')
  console.log('Layer Δy (px)', [far, mid, near].map(n => n.toFixed(1)), 'Mac tilt (°)', tilts[0].toFixed(1), '→', tilts.at(-1).toFixed(1))
  await page.locator('#watch').click()
  await page.locator('#viewer[open]').waitFor()
  await page.keyboard.press('Escape')
  await page.locator('#viewer').waitFor({ state: 'hidden' })
  await idle(page, 'closed viewer')
}

async function idle(page, label, settle = 300) {
  // Include the embedded notch. Do not poll with requestAnimationFrame while measuring it.
  const counts = () => Promise.all(page.frames().map(f => f.evaluate(() => window.qwFrameCount)))
  await page.waitForTimeout(settle)
  const before = await counts()
  await page.waitForTimeout(550)
  const after = await counts()
  assert.ok(after.every((n, i) => n - before[i] <= 1), label + ' keeps requesting animation frames')
}

async function reset(page, reduced) {
  const demo = page.locator('#reset-demo')
  await demo.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
  await page.locator('#reset-demo[data-visible="true"]').waitFor()
  const sweep = demo.locator('.qw-sweep')
  if (reduced) {
    assert.equal(await demo.getAttribute('data-running'), 'false')
    assert.ok(await sweep.evaluate(el => !el.getAnimations().some(a => a.playState === 'running')))
    await idle(page, 'reduced-motion dial')
    return
  }
  const errors = await sweep.evaluate(el => {
    const animation = el.getAnimations().find(a => a.playState === 'running')
    if (!animation) throw new Error('The second hand is not running')
    const { duration, delay } = animation.effect.getTiming()
    const svg = el.ownerSVGElement
    const box = svg.viewBox.baseVal
    const pin = el.querySelector('circle')
    // Compare rendered coordinates in the common SVG viewport, including every nested transform.
    const time = animation.currentTime
    animation.pause()
    const errors = Array.from({ length: 8 }, (_, i) => {
      animation.currentTime = delay + duration * (1 + i / 8)
      const p = new DOMPoint(pin.cx.baseVal.value, pin.cy.baseVal.value)
        .matrixTransform(pin.getScreenCTM()).matrixTransform(svg.getScreenCTM().inverse())
      const angle = i * Math.PI / 4
      const radius = box.width * 201 / 450
      return Math.hypot(p.x - box.width / 2 - radius * Math.sin(angle), p.y - box.height / 2 + radius * Math.cos(angle))
    })
    animation.currentTime = time
    animation.play()
    return errors
  })
  assert.ok(errors.every(error => error < 3), 'Second hand left its track at one of eight angles')
  console.log('8 sweep positions, maximum error (SVG units)', Math.max(...errors).toFixed(2))
  await page.locator('#simulate').click()
  await page.waitForFunction(() => document.querySelector('#reset-demo input').valueAsNumber > 0)
  // Simulate tab visibility without Chrome throttling timers and masking a frame leak.
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: true })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  assert.equal(await demo.getAttribute('data-running'), 'false')
  await idle(page, 'hidden page')
  await page.evaluate(() => {
    delete document.hidden
    document.dispatchEvent(new Event('visibilitychange'))
  })
  assert.equal(await demo.getAttribute('data-running'), 'true')
  const pause = demo.locator('.qw-toggle')
  await pause.click()
  assert.equal(await demo.getAttribute('data-running'), 'false')
  await idle(page, 'paused reset demo')
  await pause.click()
  assert.equal(await demo.getAttribute('data-running'), 'true')
  await page.evaluate(() => window.scrollTo({ top: document.body.scrollHeight, behavior: 'instant' }))
  await page.locator('#reset-demo[data-visible="false"][data-running="false"]').waitFor({ state: 'attached' })
  await idle(page, 'offscreen demo')
}

for (const fallback of [false, true]) {
  const browser = await chromium.launch({
    channel: 'chrome', args: [fallback ? '--disable-webgl' : '--enable-unsafe-swiftshader'],
  })
  try {
    await check(browser, { fallback })
    if (!fallback) {
      await check(browser, { reduced: true })
      await check(browser, { reduced: true, mobile: true })
    }
  } finally {
    await browser.close()
  }
}
