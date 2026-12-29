import { writeFileSync } from 'node:fs'
// Runs only in mac-account-layout's intercepted renderer. No system clipboard,
// download directory or user profile is touched.
import assert from 'node:assert/strict'
import presets from '../shared/accents.json' with { type: 'json' }
export async function checkShare(page, state, writes, locale, sizes) {
  const el = (selector) => page.locator(selector)
  const native = (key, value) =>
    page.evaluate(
      ([key, value]) => window.dispatchEvent(new CustomEvent('argus-native', { detail: { key, value } })),
      [key, value],
    )
  assert.ok((await page.evaluate(() => window.snapshot.terms['0'])).includes('Share Card'))
  const ready = () =>
    page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
    )
  await page.setViewportSize({ width: 1020, height: 900 })
  await ready()
  const days = el('.m-heatmap span')
  await page.waitForFunction(() => document.querySelectorAll('.m-heatmap span').length === 53 * 7, null, {
    timeout: 3500,
  })
  // The fixture ends on Sunday, so the current column is complete.
  assert.equal(await days.count(), 53 * 7)
  assert.equal(await days.last().getAttribute('data-day'), '2026-12-27')
  assert.equal(await days.first().getAttribute('data-day'), '2025-12-22')
  if (locale === 'zh-Hans') {
    for (const [name, { primary }] of Object.entries(presets)) {
      await native('goto', 'general')
      await el('input[name=accentColor][value="' + name + '"]').evaluate((input) => input.click())
      await page.waitForFunction((id) => window.snapshot.accentColor === id, name, { timeout: 4000 })
      await native('goto', '0')
      await el('.m-heatmap').waitFor()
      const pixels = await el('.m-heatmap').evaluate((grid, primary) => {
        const canvas = document.createElement('canvas')
        canvas.width = 1
        canvas.height = 1
        const context = canvas.getContext('2d')
        const pixel = (color) => {
          context.clearRect(0, 0, 1, 1)
          context.fillStyle = color
          context.fillRect(0, 0, 1, 1)
          return [...context.getImageData(0, 0, 1, 1).data]
        }
        return [0.07, 0.22, 0.44, 0.68, 0.94].map((alpha, level) => {
          const element = grid.querySelector('[data-level="' + level + '"]')
          const expected = pixel(level === 0 ? 'white' : primary)
          const actual = pixel(getComputedStyle(element).backgroundColor)
          return (
            Math.abs(actual[3] - 255 * alpha) < 2 &&
            expected.slice(0, 3).every((v, i) => Math.abs(actual[i] - v) < 5)
          )
        })
      }, primary)
      assert.ok(pixels.every(Boolean), 'Incorrect heatmap accent/opacity for ' + name)
    }
  }
  const heat = () =>
    el('.m-heatmap span').evaluateAll((cells) => cells.map((c) => c.getAttribute('aria-label')))
  const full = await heat()
  await native('period', '今天')
  await page.waitForFunction(() => window.snapshot.period.id === '今天')
  assert.deepEqual(await heat(), full)
  await native('platform', 'Codex')
  await page.waitForFunction(
    () => !document.querySelector('.m-heatmap').innerHTML.includes('Claude Code'),
    null,
    { timeout: 3000 },
  )
  assert.notDeepEqual(await heat(), full)
  await native('platform', '全部平台')
  await native('period', '本月')
  await page.waitForFunction(() => window.snapshot.period.id === '本月')
  const top = days.last()
  const card = el('.m-rhythm')
  const heightBefore = (await card.boundingBox()).height
  await top.hover()
  const tip = el('.m-rhythm [role=tooltip]')
  assert.equal(await tip.textContent(), await top.getAttribute('aria-label'))
  if (locale === 'zh-Hans') {
    assert.equal(await card.locator('h2').innerText(), '使用记录')
    assert.match(await tip.innerText(), /^12月27日 周日 · .+ Token · .+ · 主要用 /)
  }
  assert.equal((await card.boundingBox()).height, heightBefore)
  const tipBox = await tip.boundingBox()
  assert.ok(tipBox.y + tipBox.height < (await top.boundingBox()).y)
  await top.focus()
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('ArrowUp')
  const previous = el('.m-heatmap span:focus')
  assert.equal(await previous.getAttribute('data-day'), '2026-12-19')
  assert.equal(await tip.textContent(), await previous.getAttribute('aria-label'))
  await page.keyboard.press('Tab')
  for (const [width, height] of [[1020, 900], ...sizes]) {
    await page.setViewportSize({ width, height })
    await ready()
    assert.ok(
      await el('.m-heatmap').evaluate((grid) => {
        const cells = Array.from(grid.children, (cell) => cell.getBoundingClientRect())
        const card = grid.closest('.m-rhythm')
        const bounds = card.getBoundingClientRect()
        const available = grid.closest('figure').getBoundingClientRect().width
        const columns = Math.min(53, Math.floor((available - 25) / 14))
        const size = Math.max(11, Math.min(13, Math.floor((available - 25) / 53) - 3))
        const legend = [...card.querySelectorAll('.m-year-key i')]
        const facts = [...card.querySelectorAll('dl > div')].map((el) => el.getBoundingClientRect())
        const lines = new Set(facts.map((r) => r.top)).size
        const wide = bounds.width - 40 >= 1000
        return (
          bounds.height <= 260 &&
          card.scrollWidth <= card.clientWidth &&
          facts.length === 3 &&
          (lines === 1 || lines === 3) &&
          (wide
            ? facts[0].left > grid.getBoundingClientRect().right && facts[0].width === 232
            : facts[0].top > grid.getBoundingClientRect().bottom) &&
          facts.every(
            (r, i) =>
              r.right <= bounds.right &&
              (!i || (lines === 1 ? r.left > facts[i - 1].right : r.top >= facts[i - 1].bottom)),
          ) &&
          [...card.querySelectorAll('dl > div, dd, dt')].every((e) => e.scrollWidth <= e.clientWidth + 1) &&
          legend.length === 5 &&
          legend.every((el) => el.getBoundingClientRect().width === size) &&
          cells.length === columns * 7 &&
          new Set(cells.map((c) => c.top)).size === 7 &&
          new Set(cells.map((c) => c.left)).size === columns &&
          cells[7].left - cells[0].right === 3 &&
          cells[1].top - cells[0].bottom === 3 &&
          cells.every(
            (c) => c.width === size && c.height === size && c.right <= grid.getBoundingClientRect().right + 1,
          )
        )
      }),
      locale + ' ' + width + ' grid',
    )
  }
  await page.evaluate(() => {
    const ctx = CanvasRenderingContext2D.prototype
    const original = ctx.fillText,
      reset = ctx.scale
    ctx.scale = function (...args) {
      window.drawn = []
      return reset.apply(this, args)
    }
    ctx.fillText = function (...args) {
      window.drawn.push(args[0])
      return original.apply(this, args)
    }
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        async write(items) {
          if (window.deny) throw new Error('blocked')
          window.clipboardBytes = (await items[0].getType('image/png')).size
        },
      },
    })
    window.webkit.messageHandlers.shareImage = {
      postMessage: async ({ op, png }) => {
        window.exported = { op, prefix: png.slice(0, 11), length: png.length }
        return true
      },
    }
  })
  await el('.m-rhythm button').click()
  await el('dialog .m-share canvas').waitFor()
  const drawn = () => page.evaluate(() => window.drawn.join('|'))
  assert.ok((await drawn()).includes(await card.locator('h2').innerText()))
  assert.ok((await drawn()).includes(await card.locator('dt').first().innerText()))
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height })
    assert.deepEqual(
      await el('dialog, .m-share, .m-share button, .m-share-options, .m-share-actions').evaluateAll((nodes) =>
        nodes.filter((n) => n.clientWidth && n.scrollWidth > n.clientWidth + 1).map((n) => n.className),
      ),
      [],
      locale + ' ' + width + ' share',
    )
  }
  assert.match(await drawn(), /QuotaWink/)
  const canvas = el('.m-share canvas')
  const eyes = await canvas.evaluate((c) => {
    const context = c.getContext('2d')
    return [335, 689].map((x) => [...context.getImageData(Math.round(116 + (x * 96) / 1024), 142, 1, 1).data])
  })
  assert.deepEqual(eyes, [
    [255, 208, 79, 255],
    [255, 208, 79, 255],
  ])
  if (process.env.ARGUS_RESET_PREVIEWS) {
    const encoded = await canvas.evaluate((c) => c.toDataURL().split(',')[1])
    writeFileSync(
      process.env.ARGUS_RESET_PREVIEWS + '/' + locale + '-share.png',
      Buffer.from(encoded, 'base64'),
    )
  }
  assert.deepEqual(await el('.m-share canvas').evaluate((c) => [c.width, c.height]), [2400, 1350])
  for (let i = 0; i < 3; i++) {
    await el('.m-share .m-seg button').nth(i).click()
    assert.match(await drawn(), new RegExp(['2026-12-21', '2026-12-01', '2026-11-28'][i]))
    assert.doesNotMatch(await drawn(), /¥|\$|RM |×|Compass|Atlas|Studio|ab103fe|Users/)
  }
  const show = el('.m-share [role=switch]')
  await show.click()
  assert.match(await drawn(), /¥/)
  assert.match(await drawn(), /×/)
  await show.click()
  assert.doesNotMatch(await drawn(), /¥|\$|RM |×/)
  const copy = el('.m-share-actions button').last()
  await copy.click()
  await page.waitForFunction(() => window.clipboardBytes > 1000)
  await el('.m-share [role=status]').waitFor()
  await page.evaluate(() => {
    window.deny = true
  })
  await copy.click()
  await page.waitForFunction(() => window.exported?.op === 'copy')
  assert.equal(await page.evaluate(() => window.exported.prefix), 'iVBORw0KGgo')
  await el('.m-share-actions button').first().click()
  await page.waitForFunction(() => window.exported.op === 'save')
  await page.keyboard.press('Escape')
  await el('.m-value-note').click()
  await el('main[data-page="4"]').waitFor()
  assert.equal(await el('.m-suggestion').count(), 0)
  // A metered payment never suppresses a subscription suggestion.
  state.expenses = [{ ...state.expenses[0], kind: 'API 消费' }]
  state.accounts.codex.windows = state.accounts.codex.windows.map((w) => ({ ...w, plan: 'prolite' }))
  await page.reload()
  await el('.m-value-note').first().waitFor({ timeout: 4000 })
  await el('.m-value-note').click()
  const suggestions = el('.m-suggestion')
  await suggestions.first().waitFor()
  assert.equal(await suggestions.count(), 2)
  const lite = suggestions.filter({ hasText: 'ChatGPT Pro 100' })
  assert.equal(await lite.locator('button').count(), 1)
  await lite.locator('button').click()
  assert.equal(await el('dialog input[name=platform]').inputValue(), 'Codex')
  assert.equal(await el('dialog .expense-platform [role=combobox]').innerText(), 'ChatGPT')
  assert.equal(await el('dialog input[name=plan]').inputValue(), 'Pro 100')
  assert.equal(await el('dialog input[name=amount]').inputValue(), '')
  await page.keyboard.press('Escape')
  const pro = suggestions.filter({ hasText: 'Claude Pro' })
  const before = writes.length
  await pro.locator('button').click()
  const amount = el('dialog input[name=amount]')
  assert.equal(await amount.inputValue(), '')
  assert.equal(await amount.evaluate((input) => input.validity.valueMissing), true)
  assert.equal(writes.slice(before).filter(([op]) => op === '/api/expense').length, 0)
  await el('dialog select[name=currency]').selectOption('USD')
  await amount.fill('20')
  await el('dialog form button.primary').click()
  await pro.waitFor({ state: 'hidden', timeout: 5000 })
  assert.deepEqual(
    writes
      .slice(before)
      .filter(([op]) => op === '/api/expense')
      .map(([, r]) => r),
    [
      {
        kind: '订阅',
        platform: 'Claude Code',
        client: 'Claude Code',
        plan: 'Pro',
        currency: 'USD',
        day: '2026-12-01',
        amount: 20,
      },
    ],
  )
}
