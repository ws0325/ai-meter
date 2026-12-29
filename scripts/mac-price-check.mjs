import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const catalog = JSON.parse(readFileSync('i18n/catalog.json', 'utf8'))

// The same account has a ledger subscription but no detected plan. It must
// stay blank until agy sends a plan, even after a manual choice on Accounts.
export async function checkPricesAndPlans(page, state, visit, locale) {
  const lang = ['en', 'ja', 'ko'].indexOf(locale)
  const label = (key) => (lang < 0 ? key : catalog[key][lang])
  const { events, prices } = state
  const hydrogen = 'gemini-4-hydrogen'
  state.prices = [
    ...prices,
    {
      id: 'catalog-' + hydrogen,
      model: hydrogen,
      from: '2026-12-27',
      input: 1.5,
      output: 7.5,
      read: 0.075,
      source: 'https://models.dev/api.json',
      currency: 'USD',
      reference: true,
    },
  ]
  state.events = [
    ...events,
    ...['no-price', 'codex-auto-review', 'deepseek-v4.1-flash-1017', 'gemini-pro-agent', 'internal-new'].map(
      (model) => ({
        ...events.at(-1),
        model,
        modelLabel: model === 'internal-new' ? hydrogen : undefined,
        id: 'demo-' + model,
      }),
    ),
  ]
  const gemini = state.accounts.gemini
  const windows = gemini.windows
  gemini.windows = windows.map((w) => ({ ...w, plan: undefined }))
  await page.reload()
  await page.locator('main.m-page').waitFor()
  await visit('accounts')
  const row = page.locator('.m-account').nth(2)
  assert.equal(await row.locator('header small').count(), 0)
  const select = row.locator('select')
  await select.waitFor({ timeout: 3000 })
  assert.equal(await select.inputValue(), '')
  await select.selectOption('AI Ultra')
  await page.waitForFunction(() => document.querySelector('.m-account select')?.value === 'AI Ultra')
  assert.equal(gemini.manualPlan, 'AI Ultra')
  const overview = async () => {
    await page.evaluate(() =>
      window.dispatchEvent(new CustomEvent('argus-native', { detail: { key: 'goto', value: '0' } })),
    )
    const tool = page.locator('.m-tool').filter({ hasText: 'Gemini' })
    await tool.waitFor()
    return tool.locator('.who b').innerText()
  }
  assert.doesNotMatch(await overview(), /AI Pro|AI Ultra/)
  gemini.windows = windows.map((w) => ({ ...w, plan: 'AI Pro' }))
  await page.reload()
  await page.locator('main.m-page').waitFor()
  assert.match(await overview(), /AI Pro/)
  await visit('accounts')
  assert.match(await row.locator('header').innerText(), /AI Pro/)
  assert.equal(await select.count(), 0)
  // Failed quota checks retain the last verified label on Accounts only.
  gemini.verified = false
  await page.reload()
  await page.locator('main.m-page').waitFor()
  assert.doesNotMatch(await overview(), /AI Pro|AI Ultra/)
  await visit('accounts')
  assert.equal(await select.count(), 0)
  assert.match(await row.locator('header small').innerText(), /AI Pro/)
  gemini.verified = true
  await visit('prices')
  const rows = page.locator('main tbody tr')
  assert.match(await rows.first().innerText(), /no-price/)
  for (const [raw, shown] of [
    ['gemini-pro-agent', 'gemini-3.1-pro-preview'],
    ['internal-new', hydrogen],
  ]) {
    const row = rows.filter({ has: page.locator('td[title="' + raw + '"]') })
    assert.equal(await row.locator('.brand').innerText(), shown)
    assert.ok((await row.innerText()).includes(label('按 {0} 计价').replace('{0}', shown)))
    if (shown === hydrogen) assert.equal((await row.locator('a').innerText()).trim(), label('公开价格库'))
  }
  assert.ok((await rows.filter({ hasText: 'codex-auto-review' }).innerText()).includes(label('没有公开价格')))
  await page.locator('.m-unused-prices button').click()
  assert.ok((await rows.filter({ hasText: 'big-pickle' }).innerText()).includes(label('免费')))
  assert.ok(
    (await rows.filter({ hasText: 'deepseek-v4.1-flash-1017' }).innerText()).includes(
      label('按 {0} 估算').replace('{0}', 'deepseek-v4.1-flash'),
    ),
  )
  for (const [width, height] of [
    [1160, 992],
    [1020, 900],
    [804, 740],
    [540, 560],
  ]) {
    await page.setViewportSize({ width, height })
    const clipped = await page.evaluate(() =>
      [...document.querySelectorAll('main,main .scroll,main button,main td,main .brand')]
        .filter((el) => el.clientWidth && el.scrollWidth > el.clientWidth + 1)
        .map((el) => [el.className, el.scrollWidth, el.clientWidth, el.textContent.slice(0, 25)]),
    )
    assert.deepEqual(clipped, [], locale + ' prices ' + width)
  }
  await rows
    .first()
    .getByRole('button', { name: label('补上价格') })
    .click()
  assert.equal(await page.locator('dialog input[name="model"]').inputValue(), 'no-price')
  assert.equal(
    await page.locator('dialog input[name="from"]').inputValue(),
    new Date(events.at(-1).timestamp).toISOString().slice(0, 10),
  )
  await page.keyboard.press('Escape')
  await page.locator('main input[type=search]').fill('deepseek-v4.1-flash-1017')
  assert.equal(await rows.count(), 1)
  await page.locator('main .m-title .main').click()
  await page.waitForFunction(() => /5.*DeepSeek.*OpenCode/.test(window.snapshot.toast), null, {
    timeout: 3500,
  })
  await page.locator('main .m-title .main').click()
  const unchanged = label('已核对 {0} 个型号，价格没有变化。').replace('{0}', '52')
  await page.waitForFunction(
    (text) => window.snapshot.toast.includes(text) && /DeepSeek.*OpenCode/.test(window.snapshot.toast),
    unchanged,
    { timeout: 3500 },
  )
  await checkRateRefresh(page, state, visit, label)
  state.events = events
  state.prices = prices
  gemini.windows = windows
  delete gemini.manualPlan
}

// Compare the real page container (window minus sidebar and page insets), not
// the monitor width. Keep all failures so a title regression can't hide a row issue.
export async function checkSpendingReview(page, state, locale) {
  const index = ['en', 'ja', 'ko'].indexOf(locale)
  const tr = (key) => (index < 0 ? key : catalog[key][index])
  const issues = []
  const check = (ok, msg) => {
    if (!ok) issues.push(msg)
  }
  const go = async (value) => {
    await page.evaluate(
      (value) => window.dispatchEvent(new CustomEvent('argus-native', { detail: { key: 'goto', value } })),
      value,
    )
    await page
      .locator('main[data-' + (/^\d$/.test(value) ? 'page' : 'settings') + '="' + value + '"]')
      .waitFor({ timeout: 3500 })
  }
  const { prices, events } = state
  const rate = prices[0]
  const model = 'sample-live'
  state.events = [
    ...events,
    ...[model, 'codex-auto-review', 'sample-missing'].map((model, i) => ({
      ...events.at(-1),
      model,
      id: 'rule' + i,
    })),
  ]
  state.prices = [
    ...prices,
    ...['2022-02-03', '2022-02-06'].map((from, i) => ({
      ...rate,
      model,
      from,
      source: 'mock-' + i,
      id: 'mock-' + i,
      input: i + 1,
    })),
  ]
  await page.reload()
  await page.locator('main.m-page').waitFor()
  await page.setViewportSize({ width: 1020, height: 900 })
  await go('4')
  check((await page.locator('main h1').innerText()) === tr('账单'), '4: billing title')
  const titleY = (await page.locator('main h1').boundingBox()).y
  for (const target of ['rates', 'prices']) {
    await go(target)
    const layout = await page.evaluate(() => {
      const q = (s) => document.querySelector(s).getBoundingClientRect()
      return [
        q('main h1').y,
        q('.m-price-tabs').top >= q('.m-title p').bottom,
        Math.abs(q('.m-price-tabs .m-seg').left - q('main h1').left) < 1,
      ]
    })
    check(layout[0] === titleY && layout[1] && layout[2], '2: ' + target + ' heading and tabs ' + layout)
  }
  const rows = page.locator('main tbody tr')
  const entry = rows.filter({ hasText: model })
  check(
    (await entry.count()) === 1 && (await entry.first().locator('[aria-expanded=false]').count()) === 1,
    '13: one row per model and history disclosure',
  )
  check((await rows.filter({ hasText: 'big-pickle' }).count()) === 0, '13: unused collapsed')
  check((await page.locator('main .m-card > small:last-child').count()) === 1, '14: price note inside card')
  for (const width of [1020, 836, 835, 540]) {
    await page.setViewportSize({ width, height: width === 540 ? 560 : 900 })
    const layout = await page.evaluate(() => {
      const tr = document.querySelector('main tbody tr')
      const cells = [...document.querySelectorAll('main tbody td')]
      const body = document.querySelector('main tbody')
      const editors = [...body.querySelectorAll('td:last-child button.icon:first-child')].map(
        (el) => el.getBoundingClientRect().x,
      )
      return {
        table:
          getComputedStyle(tr).display === 'table-row' &&
          document.querySelector('main thead').offsetWidth > 2,
        clipped: [
          ...document.querySelectorAll(
            'main, main .scroll,main th,main td,main button,main .brand,main .ell',
          ),
        ]
          .filter((n) => n.clientWidth && n.scrollWidth > n.clientWidth + 1)
          .map((n) => n.className + ' ' + n.textContent.slice(0, 18)),
        padded: cells.every((n) =>
          ['paddingTop', 'paddingBottom'].every(
            (p) =>
              parseFloat(getComputedStyle(n)[p]) >= 8 ||
              parseFloat(getComputedStyle(n.parentElement)[p]) >= 8,
          ),
        ),
        aligned: editors.length > 1 && Math.max(...editors) - Math.min(...editors) <= 1,
      }
    })
    check(
      layout.table === width >= 836 && !layout.clipped.length,
      '1: width ' + width + ' ' + JSON.stringify(layout),
    )
    check(layout.padded && layout.aligned, '13: padding or editor alignment ' + width)
  }
  await entry.first().getByRole('button', { expanded: false }).click({ timeout: 2000 })
  check((await entry.count()) === 2, '13: expand history')
  await entry.first().getByRole('button', { expanded: true }).click({ timeout: 2000 })
  check((await entry.count()) === 1, '13: collapse history')
  const search = page.locator('main input[type=search]')
  await search.fill('mock-0')
  check((await rows.filter({ hasText: '2022-02-03' }).count()) === 1, '13: search prior version')
  await search.fill('big-pickle')
  check((await rows.filter({ hasText: 'big-pickle' }).count()) === 1, '13: search unused')
  await search.fill('')
  for (const [width, height] of [
    [1160, 992],
    [1020, 900],
    [804, 740],
    [540, 560],
  ]) {
    await page.setViewportSize({ width, height })
    for (const id of [
      '0',
      'reset',
      '5',
      '4',
      'budgets',
      'api',
      'prices',
      'rates',
      'accounts',
      'sources',
      'sync',
      'backup',
      'general',
      'island',
      'privacy',
    ]) {
      await go(id)
      const loose = await page.evaluate(() => {
        window.scrollTo(0, document.body.scrollHeight)
        const found = []
        const walker = document.createTreeWalker(document.querySelector('main'), NodeFilter.SHOW_TEXT)
        for (let n; (n = walker.nextNode());) {
          const p = n.parentElement,
            r = p.getBoundingClientRect()
          if (
            !n.textContent.trim() ||
            !r.width ||
            r.bottom < innerHeight * 0.72 ||
            r.top > innerHeight ||
            parseFloat(getComputedStyle(p).fontSize) > 14 ||
            p.closest('.m-card,.pref-list,.panel,.quota-account,.claude-tools,.quota-controls,dialog,svg')
          )
            continue
          found.push([p.className, n.textContent.trim().slice(0, 25)])
        }
        return found
      })
      check(!loose.length, '14: ' + width + ' ' + id + ' uncovered footer ' + JSON.stringify(loose))
    }
  }
  state.prices = prices
  state.events = events
  await page.reload()
  await page.locator('main.m-page').waitFor()
  assert.deepEqual(issues, [], locale + ' Spending review: ' + JSON.stringify(issues))
}

// Hold the request open to check disabled state, then revise the same date
// twice. A form keyed only by date would still show the first quote.
export async function checkRateRefresh(page, state, visit, label) {
  const before = state.fx
  const date = '2026-12-26'
  const path = '**/api/update-fx'
  await visit('rates')
  const button = page.locator('main .m-title button')
  try {
    for (const CNY of [6.72, 6.73]) {
      let release
      const pending = new Promise((resolve) => {
        release = resolve
      })
      await page.route(
        path,
        async (route) => {
          await pending
          state.fx = [...before, { id: date, day: date, CNY, MYR: 4.12, source: 'Frankfurter' }]
          await route.fulfill({ json: { day: date, pending: false } })
        },
        { times: 1 },
      )
      const started = page.waitForRequest(path, { timeout: 3500 })
      try {
        await button.click()
        await started
        assert.ok(await button.isDisabled(), 'Disable the rates button during fetch')
        assert.equal(await button.getAttribute('aria-busy'), 'true')
        assert.equal(await page.locator('main .m-title .spin svg').count(), 1)
      } finally {
        release()
      }
      await page.waitForFunction(
        ([text, expected]) =>
          window.snapshot.toast.includes(text) &&
          document.querySelector('main input[name=CNY]').value === expected,
        [label('已更新至 {0}').replace('{0}', date), String(CNY)],
        { timeout: 3500 },
      )
      assert.ok(await button.isEnabled())
      assert.equal(await button.getAttribute('aria-busy'), 'false')
      assert.equal(await button.innerText(), label('获取最新汇率'))
    }
  } finally {
    await page.unroute(path)
    state.fx = before
  }
}
