// Run via mac-account-layout.mjs, with all network requests intercepted.
// Assert the geometry of the actual bars, not just their presence in the DOM.
import assert from 'node:assert/strict'

export async function checkLedger(page, locale, sizes) {
  const el = (selector) => page.locator(selector)
  const visit = async (value) => {
    await page.evaluate(
      (value) => window.dispatchEvent(new CustomEvent('argus-native', { detail: { key: 'goto', value } })),
      value,
    )
    await el('main[data-' + (isNaN(+value) ? 'settings' : 'page') + '="' + value + '"] .m-title h1').waitFor({
      timeout: 5000,
    })
  }
  const close = async () => {
    await el('dialog[open]').waitFor({ timeout: 4000 })
    await page.keyboard.press('Escape')
    await el('dialog[open]').waitFor({ state: 'hidden', timeout: 4000 })
  }
  const failures = []
  const analysis = ['6', '1', '2', '3']
  for (const route of ['5', ...analysis, '4', 'budgets', 'api']) {
    await visit(route)
    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height })
      // The heatmap and the selected pill follow their ResizeObservers. Check
      // the first settled layout, not the previous width before paint.
      await page.evaluate(
        () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
      )
      const issues = await page.evaluate(() => {
        const nodes = [
          ...document.querySelectorAll(
            'main, .m-title, .m-entry, .m-stats > *, .m-amount, .m-plan, .m-running, .m-tools, main button, .m-seg, main b, main strong',
          ),
        ]
        return nodes
          .filter((n) => n.clientWidth && n.scrollWidth > n.clientWidth + 1)
          .map((n) => [n.className, n.innerText.slice(0, 30), n.clientWidth, n.scrollWidth])
      })
      if (issues.length) failures.push({ route, locale, width, issues })
      if (analysis.includes(route)) {
        const columns = await el('.m-analysis .m-head span:visible').count()
        assert.equal(columns, width - 56 < 780 ? 3 : route === '2' ? 6 : 5)
        const ok = await el('.m-chart .cols button').evaluateAll(
          (bars) =>
            bars.length > 0 &&
            bars.every((b) => {
              const stack = b.firstElementChild
              const blocks = [...stack.children].map((n) => n.getBoundingClientRect())
              return blocks.every(
                (block, i) =>
                  Math.abs(
                    (i === 0 ? stack.getBoundingClientRect().bottom : blocks[i - 1].top - 2) - block.bottom,
                  ) < 1,
              )
            }),
        )
        assert.ok(ok, route + ' chart must stack upwards from zero')
        assert.equal(await el('.m-stats button[aria-pressed]').count(), 3)
        assert.equal(await el('.m-stats button').count(), 4)
        assert.equal(await el('.m-detail header .m-seg button').count(), 4)
        assert.equal(await el('.m-calendar button').count(), route === '6' ? 3 : 0)
        const left = await el('.m-name button:first-of-type b').evaluateAll((names) =>
          names.map((n) => Math.round(n.getBoundingClientRect().left)),
        )
        assert.equal(new Set(left).size, 1, 'Left-align row names')
      }
    }
  }
  console.log(locale + ' layout issues ' + JSON.stringify(failures))
  await page.setViewportSize({ width: 1020, height: 900 })
  await visit('5')
  assert.equal(await el('.m-running').count(), 2)
  assert.match(await el('.m-running').first().innerText(), /Compass/)
  assert.equal(await el('.m-running').first().getByText('48 tok/s').count(), 1)
  assert.doesNotMatch(await el('.m-running').last().innerText(), /tok\/s/)
  assert.equal(await el('.m-minute i').count(), 30)
  assert.equal(await el('.m-recent button').count(), 12)
  await el('.m-recent button').first().click()
  await close()
  await el('.m-paging button').last().click()
  assert.match(await el('.m-paging').innerText(), /2 \//)
  await el('.m-card header button').last().click()
  await el('.m-card header select').last().selectOption('Codex')
  assert.equal(await el('.m-recent button').count(), 12)
  await visit('2')
  await el('.m-stats button[aria-pressed]').last().click()
  assert.equal(await el('.m-stats button[aria-pressed]').last().getAttribute('aria-pressed'), 'true')
  await el('input[type=search]').fill('sonnet')
  assert.equal(await el('.m-entry').count(), 1)
  await el('.m-detail header button[aria-expanded]').click()
  await el('#usage-filters select').first().selectOption('Claude Code')
  await el('.m-detail header button').last().click()
  await el('dialog .m-tools button').last().click()
  const exported = await page.evaluate(() => window.report)
  assert.ok(exported.filename.endsWith('.json'))
  const result = JSON.parse(exported.body)
  assert.equal(result.length, 1)
  assert.match(result[0].group, /sonnet/)
  await el('#usage-filters .m-btn').click()
  const extra = el('#usage-filters .m-other .m-seg button')
  assert.equal(await extra.count(), 4)
  await extra.nth(2).click()
  assert.equal(await el('.m-entry').count(), 2)
  await el('.m-entry').first().click()
  await close()
  await visit('3')
  await el('.m-entry').first().hover()
  await el('.m-name .m-edit').first().click()
  await el('dialog input[name=name]').waitFor({ timeout: 4000 })
  await close()
  await extra.last().click()
  await el('.m-detail header button[aria-expanded]').click()
  assert.equal(await el('.m-entry').count(), 6)
  await visit('4')
  assert.equal(await el('.m-stats button').count(), 0)
  assert.equal(await el('.m-stats .m-amount').count(), 4)
  assert.match(await el('.m-stats .m-amount').first().textContent(), /284\.80/)
  assert.match(await el('.m-stats .m-amount').last().textContent(), /700\.10/)
  await el('.m-title button').click()
  await close()
  await el('.m-bills .m-entry').first().hover()
  await el('.m-bills .m-edit button').first().click()
  await close()
  await el('.m-bills .m-entry').first().hover()
  await el('.m-bills .m-edit button').nth(1).click()
  await el('dialog button.danger').waitFor({ timeout: 4000 })
  await close()
  await visit('budgets')
  await el('.m-budget').first().click()
  await close()
  await el('.m-title button').click()
  await close()
  await visit('api')
  assert.equal(await el('.m-card').first().locator('.m-rule').count(), 4)
  for (const name of ['OpenAI', 'Anthropic', 'DeepSeek', 'OpenRouter']) {
    await el('.m-card').first().locator('.m-rule').filter({ hasText: name }).locator('button').click()
    assert.equal(await el('dialog select[name=platform]').inputValue(), name)
    await close()
  }
  await el('.m-snapshot button').first().click()
  await close()
  return failures
}
