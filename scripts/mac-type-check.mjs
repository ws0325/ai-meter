// Inspect actual text runs, including rows below the fold, inside the existing
// synthetic Mac bridge. The miniature Mac in the tour is a drawing at its own scale.
import assert from 'node:assert/strict'

async function measureText() {
  await document.fonts.ready
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  // A top-layer menu intentionally covers the page behind it, like a dialog.
  const root = document.querySelector('dialog[open], .m-menu:popover-open') ?? document.querySelector('main')
  const sizes = new Set(),
    weights = new Set(),
    issues = new Set()
  const boxes = []
  const name = (el) => [el.parentElement.className, el.tagName, el.className].join(' ').trim()
  const styles = new Map()
  const css = (el) => {
    if (!styles.has(el)) styles.set(el, getComputedStyle(el))
    return styles.get(el)
  }
  function check(el) {
    const style = css(el)
    const size = parseFloat(style.fontSize)
    const weight = Number(style.fontWeight)
    const shrunk = el.closest('.m-signal .m-amount[data-fit]') && size >= 15 && size < 22
    if (!shrunk) {
      sizes.add(size)
      if (![11, 12, 13, 15, 22, 32].includes(size)) issues.add(name(el) + ' size ' + size)
    }
    if (size === 32 && !el.closest('.m-hero .m-countdown')) issues.add(name(el) + ' unexpected hero')
    weights.add(weight)
    if (![400, 500, 600].includes(weight)) issues.add(name(el) + ' weight ' + weight)
    if (size <= 13 && parseFloat(style.letterSpacing) < 0) issues.add(name(el) + ' tracking')
  }
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  for (let n; (n = walker.nextNode());) {
    const el = n.parentElement
    if (
      !n.textContent.trim() ||
      el.closest('.m-tour-stage,option,svg,script,style') ||
      !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })
    )
      continue
    const range = document.createRange()
    range.selectNodeContents(n)
    const rects = [...range.getClientRects()].filter((r) => r.width && r.height)
    if (!rects.length) continue
    const parents = []
    let hidden = false
    for (let p = el; p; p = p.parentElement) {
      const style = css(p)
      if (style.clipPath === 'inset(50%)') {
        hidden = true
        break
      }
      if (style.overflowX !== 'visible' || style.overflowY !== 'visible') parents.push(p)
      if (p === root) break
    }
    if (hidden) continue
    check(el)
    for (const r of rects) {
      // Ranges measure the glyph box, without element padding. A line's
      // ascent/descent may extend slightly into the leading of the next line.
      const label = name(el) + ' ' + n.textContent.trim().slice(0, 22)
      if (r.left < -1 || r.right > innerWidth + 1) issues.add(label + ' outside window')
      for (const parent of parents) {
        const clip = parent.getBoundingClientRect()
        if (r.left < clip.left - 1 || r.right > clip.right + 1)
          issues.add(label + ' clipped by ' + name(parent))
        if (
          ['hidden', 'clip'].includes(css(parent).overflowY) &&
          (r.top < clip.top - 2 || r.bottom > clip.bottom + 2)
        )
          issues.add(label + ' vertically clipped by ' + name(parent))
      }
      for (const [other, a] of boxes) {
        if (
          Math.min(r.right, a.right) - Math.max(r.left, a.left) > 1.5 &&
          Math.min(r.bottom, a.bottom) - Math.max(r.top, a.top) > 3
        )
          issues.add(label + ' overlaps ' + other)
      }
      boxes.push([label, r])
    }
  }
  for (const el of root.querySelectorAll(
    'select, textarea, input:not([type=checkbox],[type=radio],[type=range],[type=file])',
  )) {
    if (
      el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
      !el.closest('.m-tour-stage')
    )
      check(el)
  }
  if (document.documentElement.scrollWidth > innerWidth + 1) issues.add('window scrolls horizontally')
  for (const el of [root, ...root.querySelectorAll('*')]) {
    if (
      el.clientWidth &&
      el.scrollWidth > el.clientWidth + 1 &&
      ['scroll', 'auto'].includes(css(el).overflowX)
    )
      issues.add(name(el) + ' horizontal scroll')
  }
  for (const [selector, size] of [
    ['.m-title h1,.m-amount:not([data-fit]),.m-next .m-countdown,.m-hero h2', 22],
    ['.m-title p,.m-stats > * > span:first-child,.m-legend > *', 12],
    ['.m-card > header h2,.m-quotas h2,.m-gauge > strong,.panelhead h2', 15],
    ['.m-hero .m-countdown', 32],
    ['.m-gauge > time', 11],
  ])
    for (const el of root.querySelectorAll(selector)) {
      if (el.clientWidth && parseFloat(css(el).fontSize) !== size) issues.add(name(el) + ' expected ' + size)
    }
  for (const cell of root.querySelectorAll('td[data-label],td[data-price]')) {
    const label = getComputedStyle(cell, '::before')
    if (label.content !== 'none' && label.display !== 'none') {
      if (label.fontSize !== '11px') issues.add(name(cell) + ' column label ' + label.fontSize)
      if (![400, 500, 600].includes(Number(label.fontWeight)))
        issues.add(name(cell) + ' column label weight ' + label.fontWeight)
    }
  }
  for (const button of root.querySelectorAll('.m-usage .m-stats button')) {
    if (button.offsetHeight !== 84 || css(button).paddingBlock !== '10px')
      issues.add('total height or padding ' + button.offsetHeight)
    const amount = button.querySelector('.m-amount')
    if (amount && amount.offsetHeight !== 28) issues.add('rolling amount height')
    if (amount && amount.getBoundingClientRect().right > button.getBoundingClientRect().right + 1)
      issues.add('amount outside total')
    for (const digit of button.querySelectorAll('.digit')) {
      if (digit.offsetHeight !== 28 || css(digit).lineHeight !== '28px') issues.add('rolling digit step')
    }
  }
  for (const button of root.querySelectorAll('button:not([role=switch], .m-switch)')) {
    if (button.offsetHeight && button.offsetHeight < 28 && !button.closest('.m-tour-stage'))
      issues.add(name(button) + ' small target ' + button.offsetHeight)
  }
  for (const label of root.querySelectorAll('.m-gauge > span:has(svg)')) {
    if (
      label.scrollWidth > label.clientWidth + 1 ||
      label.querySelector('svg').getBoundingClientRect().width < 12
    )
      issues.add('quota warning does not fit')
  }
  for (const el of root.querySelectorAll('.m-platform-short')) {
    // Japanese uses a shorter visible name. The full label remains available to VoiceOver.
    const full = el.previousElementSibling
    if (
      !el.title ||
      full.textContent !== el.title ||
      (css(el).display === 'none') === (css(full).clipPath === 'inset(50%)')
    )
      issues.add('Japanese tool label')
    const visible = css(el).display === 'none' ? full : el
    const b = visible.closest('button').getBoundingClientRect(),
      r = visible.getBoundingClientRect()
    if (!r.width || r.left < b.left - 1 || r.right > b.right + 1) issues.add('Japanese tool label clipped')
  }
  for (const el of root.querySelectorAll('.m-quotas header, .m-card > header')) {
    const h = el.querySelector('h2')
    if (!h || !h.offsetHeight) continue
    if (parseFloat(css(h).lineHeight) !== 28) issues.add(name(h) + ' heading line')
    const seg = el.querySelector('.m-seg')
    if (
      seg &&
      el.closest('.m-quotas') &&
      Math.abs(h.getBoundingClientRect().top - seg.getBoundingClientRect().top) > 1
    )
      issues.add('gauge heading alignment')
  }
  return { sizes: [...sizes], weights: [...weights], issues: [...issues], count: boxes.length }
}

export function typeAudit(page, locale, sizes) {
  const seen = new Set(),
    weights = new Set(),
    failures = new Set()
  async function audit(name) {
    const original = page.viewportSize()
    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height })
      const result = await page.evaluate(measureText)
      assert.ok(result.count, locale + ' ' + name + ' no visible text')
      for (const n of result.sizes) seen.add(n)
      for (const n of result.weights) weights.add(n)
      for (const issue of result.issues) failures.add([locale, width, name, issue].join(' '))
    }
    await page.setViewportSize(original)
  }
  const send = (value, key = 'goto') =>
    page.evaluate((detail) => window.dispatchEvent(new CustomEvent('argus-native', { detail })), {
      key,
      value,
    })
  const go = async (id) => {
    await send(id)
    await page
      .locator('main[data-' + (isNaN(+id) ? 'settings' : 'page') + '="' + id + '"] .m-title')
      .waitFor({ timeout: 4000 })
    await audit(id)
  }
  const dialog = async (name, action) => {
    if (typeof action === 'string') await page.locator(action).first().click({ timeout: 3000 })
    else await action()
    await page.locator('dialog[open]').waitFor({ timeout: 3000 })
    await audit(name)
    await page.keyboard.press('Escape')
    await page.locator('dialog[open]').waitFor({ state: 'hidden', timeout: 3000 })
  }
  const file = (selector, name, body) => () =>
    page
      .locator(selector)
      .setInputFiles({ name, mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(body)) })
  async function visit() {
    await go('0')
    // Deliberately constrain one total, then give it its normal width back.
    // Its CSS size must win again, even after hitting the lower fit limit.
    const fit = await page
      .locator('.m-signal .m-amount')
      .first()
      .evaluate(async (label) => {
        const button = label.parentElement
        const width = button.style.width
        const read = async (value) => {
          button.style.width = value
          await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
          return [getComputedStyle(label).fontSize, label.style.fontSize, label.hasAttribute('data-fit')]
        }
        try {
          return [await read('30px'), await read(width)]
        } finally {
          button.style.width = width
        }
      })
    assert.deepEqual(
      fit,
      [
        ['15px', '15px', true],
        ['22px', '', false],
      ],
      locale + ' amount should return to CSS',
    )
    await dialog('share', '.m-rhythm header button')
    await dialog('export', '.m-detail header .m-tools > button:last-child')
    await dialog('details', '.m-detail .m-entry')
    const filters = page.locator('.m-detail button[aria-controls="usage-filters"]')
    const search = page.locator('.m-detail .search input')
    await filters.click()
    await page.locator('#usage-filters').waitFor()
    await audit('filters')
    await filters.click()
    await search.fill('no-match')
    await page.locator('.m-detail .m-blank').waitFor()
    await audit('empty usage')
    await search.clear()
    await page.locator('.m-detail .m-entry').first().waitFor()
    await go('3')
    await page.locator('.m-entry').first().hover()
    await dialog('rename', '.m-name .m-edit')
    for (const id of ['1', '2', '6', 'reset']) await go(id)
    await page.locator('.m-reset-title button').last().click()
    await audit('personal reminders')
    await go('5')
    await dialog('request', '.m-recent button')
    await go('4')
    await dialog('add bill', '.m-title button')
    for (const [name, index] of [
      ['edit bill', 0],
      ['delete bill', 1],
    ]) {
      await page.locator('.m-bills .m-entry').first().hover()
      await dialog(name, () => page.locator('.m-bills .m-edit button').nth(index).click())
    }
    await go('budgets')
    await dialog('budget', '.m-budget')
    await go('api')
    await dialog('API', '.m-card .m-rule button')
    await dialog('balance', '.m-snapshot button')
    await go('accounts')
    await dialog('quota', '#snapshots header button')
    await dialog('Claude history', '.m-rule .m-btn')
    await dialog('Claude login', () => send('', 'claude'))
    await go('prices')
    await dialog('price', '.m-title button')
    await go('rates')
    await go('sources')
    await dialog('source', '.m-source')
    await dialog('gateway', '#gateway button')
    const interval = page.locator('main input[name=interval]')
    const original = await interval.inputValue()
    await interval.fill(original === '17' ? '18' : '17')
    await dialog('discard changes', () => send('general'))
    await interval.fill(original)
    await go('sync')
    await go('backup')
    await dialog('import', file('.m-drop input', 'usage.json', []))
    await dialog(
      'merge',
      file('input[accept=".json"]', 'backup.json', { format: 'argus-ai-usage-v1', events: [] }),
    )
    for (const id of ['island', 'privacy', 'general']) await go(id)
    await page.reload()
    await page.locator('main.m-page').waitFor()
  }
  function finish() {
    const sorted = (values) => [...values].sort((a, b) => a - b)
    console.log(locale, 'type sizes', sorted(seen), 'weights', sorted(weights))
    assert.equal(failures.size, 0, [...failures].join('\n'))
    assert.deepEqual(sorted(seen), [11, 12, 13, 15, 22, 32])
    assert.deepEqual(sorted(weights), [400, 500, 600])
  }
  return { audit, visit, finish }
}
