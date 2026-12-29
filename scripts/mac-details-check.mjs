// Called by mac-account-layout with an intercepted Mac bridge and synthetic rows only.
import { checkMeter } from './mac-ledger-check.mjs'
import assert from 'node:assert/strict'

export async function checkDetails(page, state, locale, sizes) {
  const el = (selector) => page.locator(selector)
  const send = (key, value = '') =>
    page.evaluate((detail) => window.dispatchEvent(new CustomEvent('argus-native', { detail })), {
      key,
      value,
    })
  const route = (target) =>
    page.waitForFunction((id) => window.snapshot.route === id, target, { timeout: 3000 })
  const overview = async () => {
    await send('goto', '0')
    await el('main[data-page="0"] .m-usage').waitFor({ timeout: 4000 })
  }
  await overview()
  assert.equal(await el('.m-usage + .m-detail + .m-rhythm').count(), 1, 'Overview must contain usage details')
  assert.equal(await el('.m-pair, .m-recent, .m-shares').count(), 0)
  const tools = el('.m-detail > header .m-tools')
  const groups = tools.locator('.m-seg button')
  assert.equal(await groups.count(), 4)
  assert.equal(await groups.first().getAttribute('aria-pressed'), 'true')
  const icons = tools.locator('.m-btn')
  assert.equal(await icons.count(), 2)
  for (const button of await icons.all()) {
    assert.ok(await button.getAttribute('title'))
    assert.equal(await button.getAttribute('title'), await button.getAttribute('aria-label'))
  }
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height })
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
    const detail = await el('.m-detail').evaluate((card) => {
      const box = (selector) => card.querySelector(selector).getBoundingClientRect()
      const inputs = [...card.querySelector('header .m-tools').children].map((x) => x.getBoundingClientRect())
      return {
        search: [box('.search').width, box('.search').height],
        bar: box('.m-name .bar').height,
        clipped: [...card.querySelectorAll('header, .m-tools, .m-seg, .m-entry, button')].some(
          (x) => x.clientWidth && x.scrollWidth > x.clientWidth + 1,
        ),
        wrap: box('header .m-tools').top >= box('h2').bottom,
        controlRows: new Set(inputs.map((rect) => rect.top)).size,
        overlap: inputs.some((x, i) =>
          inputs
            .slice(i + 1)
            .some((y) => x.left < y.right && x.right > y.left && x.top < y.bottom && x.bottom > y.top),
        ),
      }
    })
    assert.deepEqual(detail.search, [150, 28])
    assert.equal(detail.bar, 2)
    assert.ok(!detail.clipped && !detail.overlap, locale + ' ' + width + ' ' + JSON.stringify(detail))
    if (width <= 540) assert.ok(detail.wrap)
    if (width >= 540) assert.equal(detail.controlRows, 1, locale + ' ' + width + ' filters beside grouping')
    if (locale === 'ja')
      assert.equal(await tools.getByRole('button', { name: 'プラットフォーム', exact: true }).count(), 1)
    if (width >= 1020) assert.ok(!detail.wrap)
  }
  await page.setViewportSize({ width: 1020, height: 900 })
  const cost = el('.m-detail .m-breakdown')
  assert.equal(await cost.getAttribute('aria-expanded'), 'false')
  await cost.click()
  assert.equal(await el('.m-detail .m-cost-part').count(), 4)
  await cost.click()
  const input = tools.locator('input[type=search]')
  const snapshot = () =>
    page.evaluate(() => ({
      numbers: [...document.querySelectorAll('.m-stats .m-amount')].map((x) => x.textContent),
      bars: [...document.querySelectorAll('.m-chart .cols button')].map((x) => x.getAttribute('aria-label')),
      rows: [...document.querySelectorAll('.m-detail .m-entry')].map((x) => x.textContent),
      unaffected: [...document.querySelectorAll('.m-top, .m-rhythm')].map((x) => x.textContent),
    }))
  await checkMeter(page)
  const before = await snapshot()
  assert.equal(before.rows.length, 4)
  assert.ok(before.bars.length > 0 && before.numbers.length === 4)
  // The share image follows the activity grid and never includes detail searches.
  const share = async (compare) => {
    // The GPU can round one channel of a gradient one level differently on
    // repeat reads. Use a CPU-backed surface for this exact PNG comparison
    // only. The meter and the regular share tests use their normal context.
    await page.evaluate(() => {
      const proto = HTMLCanvasElement.prototype
      const get = proto.getContext
      proto.getContext = function (type, options) {
        if (type === '2d' && this.closest('.m-share')) {
          proto.getContext = get
          return get.call(this, type, { ...options, willReadFrequently: true })
        }
        return get.call(this, type, options)
      }
    })
    await el('.m-rhythm button').click()
    await el('.m-share [role=switch]').click()
    // Compare the same settled, money-visible drawing on both sides of the filter.
    await el('.m-share [role=switch][aria-checked=true]').waitFor({ timeout: 2000 })
    await page.evaluate(async () => {
      await document.fonts.ready
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
    })
    const equal = await el('.m-share canvas').evaluate((canvas, compare) => {
      if (!canvas.getContext('2d').getContextAttributes().willReadFrequently)
        throw Error('Expected a readback surface for the PNG comparison')
      const data = canvas.toDataURL()
      if (!compare) window.baseShare = data
      return data === window.baseShare
    }, compare)
    assert.ok(equal, 'Detail search must not change the activity share card')
    await page.keyboard.press('Escape')
  }
  if (locale === 'zh-Hans') await share(false)
  await input.fill('sonnet')
  const after = await snapshot()
  assert.deepEqual(before.unaffected, after.unaffected)
  assert.equal(after.rows.length, 1)
  assert.equal(await el('.m-legend > div').count(), 1, 'A single tool is a readout')
  assert.equal(await el('.m-legend :is(button, s)').count(), 0)
  for (let i = 0; i < 4; i++) assert.notEqual(after.numbers[i], before.numbers[i])
  assert.notDeepEqual(before.bars, after.bars)
  if (locale === 'zh-Hans') await share(true)
  await groups.nth(1).click()
  assert.equal(await input.inputValue(), 'sonnet')
  assert.equal(await el('.m-entry').count(), 1)
  await el('.m-entry').first().click()
  assert.equal(await el('.m-filter-chip').count(), 1, 'Platform detail must be removable on the same page')
  assert.ok((await el('.m-filter-chip').textContent()).includes('Claude Code'))
  assert.deepEqual(after.unaffected, (await snapshot()).unaffected)
  await el('.m-entry').first().click()
  await el('dialog[open]').waitFor({ timeout: 2000 })
  await page.keyboard.press('Escape')
  await groups.nth(3).click()
  assert.equal(await el('.m-detail .m-calendar .m-seg button').count(), 3)
  await el('.m-detail .m-calendar button').last().click()
  assert.equal(await el('.m-entry').count(), 1)
  await groups.first().click()
  await send('back')
  await route('6')
  assert.equal(await el('.m-detail .m-calendar button').last().getAttribute('aria-pressed'), 'true')
  await send('forward')
  await route('2')
  await el('.m-filter-chip').click()
  assert.deepEqual(await snapshot(), before)
  await icons.first().click()
  await el('#usage-filters select').first().selectOption('Claude Code')
  assert.equal(await el('.m-entry').count(), 2)
  if (locale === 'zh-Hans') assert.match(await el('.m-filter-chip').textContent(), /只看：Claude Code/)
  await el('.m-filter-chip').click()
  const other = el('#usage-filters .m-other button').first()
  await other.click()
  await groups.nth(1).click()
  await send('back')
  await route('2')
  assert.equal(await other.getAttribute('aria-pressed'), 'true')
  await send('focusDetails', '2')
  assert.equal(await groups.first().getAttribute('aria-pressed'), 'true')
  await other.click()
  await send('goto', 'accounts')
  await route('accounts')
  await send('goto', '2')
  await route('2')
  assert.equal(await groups.first().getAttribute('aria-pressed'), 'true')
  await icons.first().click()
  assert.deepEqual(await snapshot(), before)
  if (locale === 'zh-Hans') {
    const original = state.events
    state.events = original.map((r, i) => ({ ...r, model: 'synthetic-' + (i % 212) }))
    try {
      await page.reload()
      await overview()
      assert.equal(await el('.m-entry').count(), 8)
      const expand = el('.m-detail .m-show-all')
      assert.match(await expand.textContent(), /显示全部 212 项/)
      await expand.click()
      assert.equal(await el('.m-entry').count(), 212)
      await expand.click()
      assert.equal(await el('.m-entry').count(), 8)
      // Expanding a long session history should reserve the whole list but only
      // instantiate rows near the viewport. Tab and Shift-Tab can cross any page.
      state.events = Array.from({ length: 4480 }, (_, i) => ({
        ...original.at(-1),
        id: 'event-' + i,
        model: 'bulk-' + i,
      }))
      await page.reload()
      await overview()
      assert.match(await expand.textContent(), /显示全部 4,480 项/)
      await expand.focus()
      await page.keyboard.press('Enter')
      assert.ok((await el('.m-entry').count()) < 256, 'Do not mount thousands of rows on the first paint')
      const list = el('.m-detail [role=list]')
      const height = await list.evaluate((root) => root.querySelector('.m-head').offsetHeight + 4480 * 52)
      assert.equal((await list.boundingBox()).height, height, 'Unseen blocks must not add blank lines')
      const row = (index) => el('.m-name').getByText('bulk-' + index, { exact: true })
      const focused = (i) =>
        page.waitForFunction((n) => document.activeElement?.textContent === 'bulk-' + n, i, { timeout: 3000 })
      await focused(8)
      await row(31).locator('..').focus()
      await page.keyboard.press('Tab')
      await focused(32)
      await page.keyboard.press('Shift+Tab')
      await focused(31)
      await list.evaluate((root) => scrollTo(0, root.offsetTop + 2200 * 52))
      await row(2200).waitFor({ timeout: 3000 })
      assert.equal((await list.boundingBox()).height, height)
      assert.ok((await el('.m-entry').count()) < 256)
      await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight))
      await row(4479).waitFor({ timeout: 3000 })
      await expand.focus()
      await page.keyboard.press('Shift+Tab')
      await focused(4479)
      await page.keyboard.press('Enter')
      await el('dialog[open]').waitFor({ timeout: 3000 })
      await page.keyboard.press('Escape')
      await icons.last().click()
      await el('dialog .m-tools button').last().click()
      assert.equal(await page.evaluate(() => JSON.parse(window.report.body).length), 4480)
      await expand.click()
      assert.equal(await el('.m-entry').count(), 8)
    } finally {
      state.events = original
      await page.reload()
      await overview()
    }
  }
}
