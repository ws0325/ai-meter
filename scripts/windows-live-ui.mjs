// Render the same inline document embedded in the Windows corner window.
// Mock only the WebView2 bridge and native placement, never user data.
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync } from 'node:fs'
import { chromium } from 'playwright'

const html = readFileSync('windows/live.html', 'utf8')
const out = '.build/windows-design'
mkdirSync(out, { recursive: true })
const sizes = { compact: [272, 46], preview: [364, 158], expanded: [380, 360] }
const origin = 'https://argus-live.invalid/'
const browser = await chromium.launch({ channel: 'chrome' })
const issues = []
let count = 0
try {
  const page = await browser.newPage({ deviceScaleFactor: 2, reducedMotion: 'reduce' })
  page.setDefaultTimeout(2800)
  page.on('pageerror', (e) => issues.push('page error: ' + e.message))
  await page.route('**/*', (r) =>
    r.request().url() === origin ? r.fulfill({ contentType: 'text/html', body: html }) : r.abort(),
  )
  await page.addInitScript(() => {
    let receive
    const messages = (window.messages = [])
    window.sendFrame = (packet) => receive({ data: JSON.stringify(packet) })
    window.chrome.webview = {
      postMessage(value) {
        messages.push(value)
        receive({ data: value })
      },
      addEventListener(event, fn) {
        if (event === 'message') receive = fn
      },
    }
    // The real host injects this on the root, never individual children.
    window.addEventListener('DOMContentLoaded', () =>
      document.documentElement.addEventListener('pointerenter', () => chrome.webview.postMessage('hover')),
    )
  })
  await page.goto(origin)
  // Preserve each provider's original colored paths and gradients. Action
  // icons remain neutral. OpenCode currently has only a currentColor logo.
  for (const id of ['claude', 'codex', 'gemini', 'kimi', 'qwen', 'zhipu', 'opencode']) {
    const file = id === 'opencode' ? id : id + '-color'
    const original = readFileSync(
      id === 'codex'
        ? 'src/assets/openai-blossom.svg'
        : 'node_modules/@lobehub/icons-static-svg/icons/' + file + '.svg',
      'utf8',
    )
    const same = await page.evaluate(
      ({ id, original }) => {
        const expected = new DOMParser().parseFromString(original, 'image/svg+xml').documentElement
        const actual = document.querySelector('#symbols').content.getElementById(id)
        const paths = (svg) =>
          Array.from(svg.querySelectorAll('path,stop,linearGradient,radialGradient')).map((n) => [
            n.tagName,
            ...Array.from(n.attributes)
              .map((a) => a.name + '=' + a.value)
              .sort(),
          ])
        return JSON.stringify(paths(expected)) === JSON.stringify(paths(actual))
      },
      { id, original },
    )
    assert.ok(same, 'unmodified provider artwork: ' + id)
  }
  const tool = (platform, tokens, index = 0, noQuota = false) => ({
    platform,
    tokens,
    state: index ? 'awaiting' : 'streaming',
    rate: 48,
    cost: 73.7,
    until: Date.now() + 600000,
    rows: 1849 - index * 415,
    series: {
      tokens: [38, 68, 48, 94, 57, 75, 100].map((value) => Math.round((value * tokens) / 100)),
      rows: [110, 1206, 800, 1101, 1840, 473, 1849 - index * 415],
    },
    limits: noQuota
      ? []
      : [
          { minutes: 300, percent: index ? 27 : 43.5, reset: Date.parse('2026-12-27T08:40:00Z') },
          { minutes: 10080, percent: index ? 64 : 71, reset: Date.parse('2027-01-02T20:15:00Z') },
        ],
  })
  const sample = (language = 'zh-Hans', n = 2, huge = false, empty = false) => ({
    language,
    zone: 'Asia/Shanghai',
    currency: 'CNY',
    accent: { primary: '#E07A47', fill: '#C86432', fillOpacity: 0.32, rim: '#F29B6E', rimOpacity: 0.45 },
    today: '2026-12-27',
    display: n === 1 ? 'remaining' : 'used',
    tools: [
      tool('Claude Code', huge ? 8765432109876543 : 182400000, 0, empty),
      tool('Codex', huge ? 6543454545454521 : 74730000, 1, empty),
    ].slice(0, n),
  })
  async function render(mode, data, [width, height] = sizes[mode]) {
    if (mode === 'compact' && data.tools.length === 1) width = Math.min(142, width)
    await page.setViewportSize({ width, height })
    await page.evaluate((frame) => window.sendFrame(frame), { mode, data })
    await page.locator('main[data-mode="' + mode + '"]').waitFor()
    count++
  }
  async function check(label) {
    const errors = await page.evaluate(() => {
      const errors = []
      const main = document.querySelector('main')
      const within = (rect, box) =>
        rect.left >= box.left - 1 &&
        rect.top >= box.top - 1 &&
        rect.right <= box.right + 1 &&
        rect.bottom <= box.bottom + 1
      const bounds = main.getBoundingClientRect()
      for (const parent of main.querySelectorAll('.row,.tabs,.id,.fill,.bars')) {
        const style = getComputedStyle(parent)
        if (!['flex', 'grid'].includes(style.display) || style.flexDirection !== 'row') continue
        let last
        for (const child of parent.children) {
          const rect = child.getBoundingClientRect()
          if (last && rect.left < last.right - 1) errors.push(parent.className + ' overlapping children')
          last = rect
        }
      }
      for (const item of main.querySelectorAll('*:not(path)')) {
        const r = item.getBoundingClientRect()
        if (!within(r, bounds)) errors.push(item.tagName + ' ' + item.className + ' outside viewport')
        if (
          item.matches('svg,button,.id,.tabs,.number,.mini,.limit .row,.big,.row.readout,.day') &&
          item.scrollWidth > item.clientWidth + 1
        )
          errors.push(
            item.tagName + '.' + item.className + ' overflow ' + item.scrollWidth + '/' + item.clientWidth,
          )
        if (
          item.matches('svg:not([id])') &&
          item.querySelector(
            '[fill]:not([fill="currentColor"]):not([fill="none"]),[stroke]:not([stroke="currentColor"])',
          )
        )
          errors.push('non-monochrome svg')
        if (
          item.matches('.fill b,.big, .reading strong, #legend, .limit small') &&
          r.height > parseFloat(getComputedStyle(item).fontSize) * 1.8
        )
          errors.push('wrapped ' + item.textContent)
      }
      for (const icon of main.querySelectorAll('svg:not([id])')) {
        const [r, g, b] = getComputedStyle(icon).color.match(/\d+/g).map(Number)
        if (Math.max(r, g, b) - Math.min(r, g, b) > 30) errors.push('saturated icon color')
      }
      if (Math.abs(bounds.width - innerWidth) > 1 || Math.abs(bounds.height - innerHeight) > 1)
        errors.push('window fit')
      if (main.scrollHeight > main.clientHeight + 1 || main.scrollWidth > main.clientWidth + 1)
        errors.push('document overflow')
      return [...new Set(errors)]
    })
    if (errors.length) issues.push(label + ': ' + errors.join(', '))
  }
  async function screenshot(mode) {
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
    )
    const bytes = await page.screenshot({ path: out + '/live-' + mode + '.png', animations: 'disabled' })
    const bright = await page.evaluate(
      async (bytes) => {
        const image = await createImageBitmap(new Blob([Uint8Array.from(bytes)], { type: 'image/png' }))
        const ctx = new OffscreenCanvas(image.width, image.height).getContext('2d')
        ctx.drawImage(image, 0, 0)
        const { width: w, height: h } = image
        const p = ctx.getImageData(0, 0, w, h).data
        let max = 0
        for (let y = 0; y < h; y++)
          for (let x = 0; x < w; x++) {
            if (x && y && x !== w - 1 && y !== h - 1) continue
            const k = (y * w + x) * 4
            max = Math.max(max, p[k], p[k + 1], p[k + 2])
          }
        return max
      },
      [...bytes],
    )
    if (bright >= 65) issues.push(mode + ' light border: ' + bright)
  }
  const click = (key) => page.locator('[data-do="' + key + '"]').click()
  const last = async (expected) => assert.equal(await page.evaluate(() => messages.at(-1)), expected)
  const standard = sample()
  await render('compact', standard)
  assert.match(await page.locator('main').innerText(), /生成中/)
  assert.match(await page.locator('main').innerText(), /待确认/)
  assert.doesNotMatch(await page.locator('main').innerText(), /tok|亿|万|48/)
  await screenshot('compact')
  await page.mouse.move(120, 30)
  await last('hover')
  await render('preview', standard)
  await screenshot('preview')
  await click('toggle')
  await last('toggle')
  await render('expanded', standard)
  assert.match(await page.locator('main').innerText(), /48 tok.s/)
  assert.match(await page.locator('main').innerText(), /73.70/)
  await click('pin')
  await last('pin')
  await page.evaluate((data) => window.sendFrame({ mode: 'expanded', pinned: true, data }), standard)
  assert.equal(await page.locator('[data-do="pin"]').getAttribute('aria-pressed'), 'true')
  await screenshot('expanded')
  await click('pin')
  await last('pin')
  await page.evaluate((data) => window.sendFrame({ mode: 'expanded', pinned: false, data }), standard)
  await click('rows')
  assert.equal(await page.locator('[data-do="rows"]').getAttribute('aria-pressed'), 'true')
  await page.locator('.day').last().hover()
  assert.match(await page.locator('#legend').innerText(), /12\/27/)
  await click('pick1')
  assert.doesNotMatch(await page.locator('main').innerText(), /tok.s/)
  assert.match(await page.locator('main').innerText(), /待确认/)
  assert.equal(await page.locator('.big').getAttribute('title'), String(standard.tools[1].rows))
  await click('tokens')
  assert.equal(await page.locator('.big').getAttribute('title'), String(standard.tools[1].tokens))
  await click('refresh')
  await last('refresh')
  await render('expanded', { ...standard, busy: true })
  assert.equal(await page.locator('[data-do="refresh"]').isDisabled(), true)
  await click('open')
  await last('open')
  await click('close')
  await last('close')
  const beforeEscape = await page.evaluate(() => messages.length)
  await page.keyboard.press('Escape')
  await last('close')
  assert.equal(await page.evaluate(() => messages.length), beforeEscape + 1)
  await render('compact', standard)
  await click('toggle')
  await last('toggle')
  for (const language of ['zh-Hans', 'en', 'ja', 'ko']) {
    for (const n of [1, 2]) {
      for (const [huge, empty] of [
        [true, false],
        [false, true],
        [false, false],
      ]) {
        const data = sample(language, n, huge, empty)
        for (const mode of Object.keys(sizes)) {
          const label = [language, n, mode, huge ? 'large' : empty ? 'noQuota' : 'regular'].join('/')
          await render(mode, data)
          await check(label)
          assert.equal(await page.evaluate(() => document.documentElement.lang), language)
          if (mode === 'preview') assert.equal(await page.locator('.reading').count(), n)
          if (mode === 'compact') assert.equal(await page.locator('.fill .id').count(), n)
          if (mode === 'expanded') {
            assert.equal(await page.locator('.limit').count(), empty ? 0 : 2)
            await page.locator('.day').last().hover()
            await check(label + '/hover')
          }
        }
      }
    }
  }
  for (const brand of ['Gemini CLI', 'Kimi Code', 'Qwen Code', 'ZCode', 'OpenCode']) {
    const data = sample('ja')
    data.tools[0] = tool('Claude Code', 1234500000000)
    data.tools[1] = tool(brand, 0, 1, true)
    for (const mode of Object.keys(sizes)) {
      await render(mode, data)
      await check(brand + '/' + mode)
      if (mode === 'expanded') {
        await click('pick1')
        assert.equal(await page.locator('.big').getAttribute('title'), '0')
        assert.equal(await page.locator('.limit').count(), 0)
        await check(brand + '/empty')
      }
    }
  }
  for (const language of ['zh-Hans', 'en', 'ja', 'ko']) {
    const data = sample(language)
    for (const mode of Object.keys(sizes)) {
      for (const [width, height] of [[185, 132], [310, 280], sizes[mode]]) {
        const box = [Math.min(width, sizes[mode][0]), Math.min(height, sizes[mode][1])]
        await render(mode, data, box)
        await page.evaluate(
          () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
        )
        await check([language, mode, box.join('x')].join('/'))
        if (mode === 'expanded') {
          await click('pick1')
          await click('pick0')
        }
      }
    }
  }
  for (const language of ['zh-Hans', 'en', 'ja', 'ko']) {
    for (const state of [
      'thinking',
      'executing',
      'streaming',
      'planning',
      'compacting',
      'awaiting',
      'completed',
    ]) {
      const data = sample(language, 2, true)
      for (const tool of data.tools) {
        tool.state = state
        tool.rate = 42312
        tool.cost = 2234090533.2
      }
      data.tools[1].platform = 'Qwen Code'
      for (const mode of Object.keys(sizes)) {
        await render(mode, data)
        await check(language + ' ' + state + ' ' + mode)
        if (mode === 'preview')
          assert.ok(
            await page
              .locator('.reading small')
              .evaluateAll((elements) => elements.every((e) => e.scrollWidth <= e.clientWidth + 1)),
            language + ' preview: ' + state,
          )
        const text = await page.locator('main').innerText()
        if (mode === 'compact' || ['awaiting', 'completed'].includes(state))
          assert.doesNotMatch(text, /tok\/s/)
        else assert.match(text, /tok\/s/)
      }
    }
  }
  for (const [language, label] of Object.entries({ 'zh-Hans': '示例', en: 'Demo', ko: '예시', ja: 'デモ' })) {
    for (const mode of Object.keys(sizes)) {
      await render(mode, { ...sample(language, 1), demo: true })
      await check(language + ' ' + mode + ' demo')
      assert.ok((await page.locator('main').innerText()).includes(label))
      if (mode === 'expanded') assert.equal(await page.locator('[data-do="refresh"]:enabled').count(), 0)
      await render(mode, sample(language, 1))
      assert.ok(!(await page.locator('main').innerText()).includes(label))
    }
  }
  const presets = JSON.parse(readFileSync('shared/accents.json', 'utf8'))
  for (const [id, accent] of Object.entries(presets)) {
    const data = { ...standard, accent }
    await render('expanded', data)
    assert.equal(
      await page.locator('main').evaluate((el) => getComputedStyle(el).getPropertyValue('--accent').trim()),
      accent.primary,
    )
    const original = await page
      .locator('.track i')
      .first()
      .evaluate((el) => getComputedStyle(el).backgroundColor)
    await render('expanded', { ...data, display: 'remaining' })
    assert.equal(
      await page
        .locator('.track i')
        .first()
        .evaluate((el) => getComputedStyle(el).backgroundColor),
      original,
      id,
    )
  }
  assert.equal(await page.evaluate(() => document.getAnimations().length), 0)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  const motion = await page.evaluate((data) => {
    window.sendFrame({ mode: 'expanded', data })
    document.querySelector('[data-do="rows"]').click()
    return document.getAnimations().map((animation) => animation.effect.getTiming().duration)
  }, standard)
  assert.ok(motion.includes(320), 'chart transition did not run')
  await page.evaluate(() => Promise.all(document.getAnimations().map((item) => item.finished)))
  await check('after animation')
  if (issues.length) throw Error(issues.join('\n'))
  console.log(
    'Windows live UI:',
    count,
    'frames, four locales, no overflow, no light borders and all commands passed',
  )
} finally {
  await browser.close()
}
