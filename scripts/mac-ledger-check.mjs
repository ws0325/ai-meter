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
      // The overview can still show the previous 53 columns two frames after
      // shrinking. Wait for the new whole-week layout, then check all overflow.
      if (route === '6') {
        await page.waitForFunction(
          () => {
            const figure = document.querySelector('.m-rhythm figure')
            if (!figure) return false
            // Reserve 28px for weekdays. Each column has a 3px gap except the last.
            const available = figure.getBoundingClientRect().width - 28 + 3
            const weeks = Math.min(53, Math.floor(available / (11 + 3)))
            const cell = Math.min(13, Math.max(11, Math.floor(available / 53) - 3))
            return (
              figure.style.getPropertyValue('--weeks') === String(weeks) &&
              figure.style.getPropertyValue('--cell') === cell + 'px'
            )
          },
          null,
          { timeout: 2000 },
        )
      }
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
        await checkStacks(page)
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
  const average = { 'zh-Hans': '平均', en: 'Avg', ja: '平均', ko: '평균' }[locale]
  assert.equal(await el('.m-running').first().getByText(average + ' 48 tok/s', { exact: true }).count(), 1)
  assert.doesNotMatch(await el('.m-running').last().innerText(), /tok\/s|—|·/)
  assert.equal(await el('.m-running').last().locator(':scope > span:empty').count(), 0)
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
  assert.match(await el('.m-stats .m-amount').first().textContent(), /427\.13/)
  assert.match(await el('.m-stats .m-amount').nth(1).textContent(), /142\.40/)
  assert.equal(await el('.m-bills .m-entry').count(), 3)
  assert.equal(await el('.m-earlier').count(), 1)
  assert.match(await el('.m-earlier + .m-entry').innerText(), /Google AI Pro/)
  assert.match(await el('.m-bills .m-entry').last().innerText(), /Claude Pro/)
  await el('.m-bills .m-entry').last().hover()
  await el('.m-bills .m-entry').last().locator('.m-edit button').first().click()
  assert.equal(await el('dialog input[name=platform]').inputValue(), 'Claude Code')
  assert.equal(await el('dialog .expense-platform [role=combobox]').innerText(), 'Claude')
  for (const width of [540, 804]) {
    await page.setViewportSize({ width, height: width === 540 ? 560 : 740 })
    const picker = el('dialog .expense-platform [role=combobox]')
    await picker.click()
    const icons = el('dialog [role=option] img')
    assert.equal(await icons.count(), 9)
    await icons.evaluateAll(async (nodes) => Promise.all(nodes.map((n) => n.decode())))
    const overflow = await el('dialog').evaluate((d) =>
      [d, ...d.querySelectorAll('[role=combobox], [role=listbox], [role=option], .field, .pair')]
        .filter((n) => n.scrollWidth > n.clientWidth + 1)
        .map((n) => n.innerText),
    )
    assert.deepEqual(overflow, [], locale + ' subscription platform menu at ' + width)
    await page.keyboard.press('Escape')
    assert.equal(await picker.getAttribute('aria-expanded'), 'false')
  }
  await page.setViewportSize({ width: 1020, height: 900 })
  await close()
  await el('.m-bills .m-entry').last().hover()
  await el('.m-bills .m-entry').last().locator('.m-edit button').last().click()
  await el('dialog button.danger').waitFor({ timeout: 4000 })
  await close()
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

// Inspect settled pixels, including the separators and the first empty cell.
// Compute the expected allocation independently from the raw sample values.
async function checkStacks(page) {
  await page.mouse.move(1, 1)
  await page.evaluate(() => {
    const plot = document.querySelector('.m-chart')
    const canvas = plot.querySelector('.cells')
    const bars = [...plot.querySelectorAll('.cols button')]
    if (!bars.length || !canvas?.width || !matchMedia('(prefers-reduced-motion: reduce)').matches)
      throw Error('Missing chart or reduced motion')
    const { width, height } = canvas
    const pixels = canvas.getContext('2d').getImageData(0, 0, width, height).data
    const palette = [...document.querySelectorAll('.m-legend > *')]
      .sort((a, b) => a.style.getPropertyValue('--c').localeCompare(b.style.getPropertyValue('--c')))
      .map((n) =>
        getComputedStyle(n)
          .getPropertyValue('--c')
          .trim()
          .slice(1)
          .match(/../g)
          .map((v) => parseInt(v, 16)),
      )
    const samples = bars.map((b) => b.dataset.values.split(',').map(Number))
    const sum = (ns) => ns.reduce((a, b) => a + b, 0)
    const raw = Math.max(1, ...samples.map(sum)) / 3
    const unit = 10 ** Math.floor(Math.log10(raw))
    const top = 3 * Math.ceil(unit * [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((n) => n * unit >= raw))
    if (!samples.some((v) => sum(v) > 0)) throw Error('No nonempty sample')
    for (const [i, values] of samples.entries()) {
      const ideal = values.map((v) => (v / top) * 36)
      const counts = ideal.map((x) => (x > 0 ? Math.max(1, Math.floor(x)) : 0))
      const total = Math.max(Math.round((sum(values) / top) * 36), values.filter(Boolean).length)
      for (const j of ideal.map((_, k) => k).sort((a, b) => (ideal[b] % 1) - (ideal[a] % 1))) {
        if (sum(counts) >= total) break
        counts[j]++
      }
      while (sum(counts) > total) counts[counts.indexOf(Math.max(...counts))]--
      if (bars[i].dataset.cells !== counts.join(',') || counts.length !== palette.length)
        throw Error('Wrong stack ' + i)
      const tools = counts.flatMap((n, k) => Array(n).fill(k))
      const x = Math.floor(((i + 0.5) * width) / samples.length)
      for (let row = 0; row < 36; row++) {
        const pixel = (offset) => 4 * (Math.floor(height - ((row * 6 + offset) * height) / 216) * width + x)
        const p = pixel(2)
        const a = pixels[p + 3]
        if (pixels[pixel(5) + 3]) throw Error('Missing gap ' + i + '/' + row)
        if (row >= total) {
          if (a < 11 || a > 15) throw Error('Expected a dim white cell ' + i + '/' + row + ' got ' + a)
          continue
        }
        const shade = 0.6 + 0.4 * Math.min(1, (row + 1) / (total * 0.78 + 0.01))
        const mix = row === total - 1 ? 0.4 : 0
        const expected = palette[tools[row]].map((n) => n * shade * (1 - mix) + 255 * mix)
        if (a !== 255 || expected.some((v, k) => Math.abs(pixels[p + k] - v) > 2))
          throw Error(
            'Hole or wrong tool at ' +
              i +
              '/' +
              row +
              ' got ' +
              pixels.slice(p, p + 4) +
              ' expected ' +
              expected,
          )
      }
    }
  })
}

export async function checkMeter(page) {
  const bars = page.locator('.m-chart .cols button')
  const tools = page.locator('.m-legend button')
  const totals = () => page.locator('.m-usage .m-amount').allTextContents()
  const details = () => page.locator('.m-detail .m-entry').allTextContents()
  const before = await totals(),
    records = await details()
  const count = await bars.count()
  assert.ok(count > 1 && (await tools.count()) > 1)
  assert.equal(await bars.last().getAttribute('tabindex'), '0')
  assert.equal(await page.locator('.m-chart button[tabindex="0"]').count(), 1)
  await checkStacks(page)
  await page.evaluate(() => {
    for (const amount of document.querySelectorAll('.m-signal .m-amount')) {
      if (amount.textContent.trim().replace(/ /g, '') !== amount.getAttribute('aria-label').replace(/ /g, ''))
        throw Error('Only the real digit belongs in the DOM')
    }
    const swatch = document.querySelector('.m-legend i')
    if (getComputedStyle(swatch).borderRadius !== '0px') throw Error('Legend cells must be square')
    const digit = document.querySelector('.m-amount .digit')
    if (getComputedStyle(digit, '::before').transitionDuration !== '0s')
      throw Error('Reduce Motion must stop rolling')
  })
  const bar = bars.nth(count - 2)
  await bar.hover()
  await page.locator('.m-chart[data-active]').waitFor({ timeout: 2000 })
  assert.equal(
    await page.locator('.m-chart .trace-rule').evaluate((el) => el.getBoundingClientRect().height),
    1,
  )
  assert.equal(
    await page
      .locator('.m-stats button')
      .first()
      .evaluate((el) => getComputedStyle(el, '::after').content),
    'none',
  )
  const day = await totals()
  assert.notDeepEqual(day, before)
  assert.equal(day[3], before[3])
  await bar.click()
  await bars.first().hover()
  assert.deepEqual(await totals(), day)
  await page.evaluate(() => window.dispatchEvent(new Event('meter-data')))
  await page.waitForTimeout(350)
  assert.equal(await bar.getAttribute('aria-pressed'), 'true')
  await page.locator('.m-stats button').nth(1).click()
  assert.equal(await bar.getAttribute('aria-pressed'), 'true')
  await tools.first().hover()
  await page.locator('.m-legend[data-solo]').waitFor({ timeout: 2000 })
  assert.equal(await bar.getAttribute('aria-pressed'), 'true')
  await tools.first().click()
  await page.mouse.move(1, 1)
  assert.equal(await tools.first().getAttribute('aria-pressed'), 'true')
  assert.deepEqual(await details(), records)
  await page.keyboard.press('Escape')
  assert.equal(await bar.getAttribute('aria-pressed'), 'false')
  assert.equal(await tools.first().getAttribute('aria-pressed'), 'true')
  await tools.first().click()
  await page.locator('.m-stats button').first().click()
  await page.mouse.move(1, 1)
  assert.deepEqual(await totals(), before)
  await bars.last().focus()
  for (const [key, i] of [
    ['ArrowLeft', count - 2],
    ['Home', 0],
    ['ArrowRight', 1],
    ['End', count - 1],
  ]) {
    await page.keyboard.press(key)
    assert.ok(await bars.nth(i).evaluate((b) => b.matches(':focus')))
  }
  for (const key of ['Enter', 'Space']) {
    await page.keyboard.press(key)
    assert.equal(await bars.last().getAttribute('aria-pressed'), 'true')
    await page.keyboard.press('Escape')
    assert.equal(await bars.last().getAttribute('aria-pressed'), 'false')
    assert.deepEqual(await totals(), before)
  }
  await checkStacks(page)
}

// Run this last, on the intercepted Mac fixture. A real navigation tests the
// platform filter, which is distinct from a search within the details table.
export async function checkBillingPeriods(page, state) {
  const el = (s) => page.locator(s)
  const action = (key, value) =>
    page.evaluate((detail) => window.dispatchEvent(new CustomEvent('argus-native', { detail })), {
      key,
      value,
    })
  const now = Date.parse('2026-12-29T02:00Z')
  await page.clock.setFixedTime(new Date(now))
  await page.setViewportSize({ width: 804, height: 740 })
  state.prefs.currency = 'CNY'
  state.full = true
  state.events = ['Codex', 'Claude Code'].map((platform, i) => ({
    id: 'example' + i,
    requests: 1,
    client: platform,
    platform,
    device: state.device,
    timestamp: Date.parse('2026-12-20'),
    source: i ? 'claude' : 'codex',
    model: 'demo' + i,
    input: 1000000,
    output: 0,
    read: 0,
    total: 1000000,
    confidence: '记录',
  }))
  state.prices = [12881.18, 6539.85].map((input, i) => ({
    id: 'rate' + i,
    model: 'demo' + i,
    from: '2026-12-01',
    source: 'demo',
    currency: 'CNY',
    input,
    output: 0,
    read: 0,
  }))
  const chat = {
    id: 'g',
    kind: '订阅',
    platform: 'ChatGPT',
    plan: 'Pro 100',
    amount: 622.86,
    day: '2026-12-16',
    renew: '2027-01-16',
    currency: 'CNY',
  }
  const claude = {
    id: 'c',
    kind: '订阅',
    platform: 'Claude Code',
    plan: 'Pro',
    amount: 133.47,
    day: '2026-12-08',
    renew: '2027-01-08',
    currency: 'CNY',
  }
  const older = { ...claude, id: 'old', day: '2026-11-08', renew: '2026-12-08' }
  const start = async (expenses) => {
    state.expenses = expenses
    await page.reload()
    await el('main[data-page="0"]').waitFor({ timeout: 4000 })
  }
  const assertPaid = async (total, cash, rows) => {
    await page
      .waitForFunction(
        ([total, cash, rows]) => {
          const amounts = [...document.querySelectorAll('main[data-page="4"] .m-stats .m-amount')].map(
            (n) => n.textContent,
          )
          return (
            amounts[0] === total &&
            amounts[1] === cash &&
            document.querySelectorAll('.m-bills .m-entry').length === rows
          )
        },
        [total, cash, rows],
        { timeout: 3000 },
      )
      .catch(async () =>
        assert.fail('Expected ' + [total, cash, rows] + ' in bills, got ' + (await el('main').innerText())),
      )
  }
  for (const bill of [chat, { ...chat, client: 'Codex' }]) {
    await start([bill, claude])
    assert.equal(await el('.m-stats .m-amount').last().getAttribute('aria-label'), '¥756.33')
    assert.equal(await el('.m-value-note').getAttribute('title'), '25.68× 订阅价值 · 省 ¥18,664.70')
    await el('.m-value-note').click()
    await assertPaid('¥756.33', '¥622.86', 2)
    assert.match(await el('.m-stats').innerText(), /2 个订阅在用/)
    assert.match(await el('.m-stats').innerText(), /1 笔付款/)
    assert.match(
      await el('.m-bills').innerText(),
      /2026\/12\/16[\s\S]*ChatGPT Pro 100[\s\S]*这个时段以外的付款[\s\S]*2026\/12\/08[\s\S]*Claude Pro/,
    )
    assert.match(await el('.m-plan').first().innerText(), /12,881\.18/)
    assert.match(await el('.m-plan').last().innerText(), /6,539\.85/)
    await action('period', '本月')
    await assertPaid('¥756.33', '¥756.33', 2)
    assert.equal(await el('.m-earlier').count(), 0)
  }
  await start([chat, claude, older, { ...older, id: 'oct', day: '2026-10-08', renew: undefined }])
  await action('goto', '4')
  await assertPaid('¥756.33', '¥622.86', 4)
  assert.equal(await el('.m-plan').count(), 2)
  for (const [platform, total, cash, n] of [
    ['Codex', '¥622.86', '¥622.86', 1],
    ['Claude Code', '¥133.47', '—', 3],
  ]) {
    await action('goto', '0')
    await action('platform', platform)
    await page.waitForFunction(
      (amount) =>
        document.querySelector('.m-stats button:last-child .m-amount')?.getAttribute('aria-label') === amount,
      total,
      { timeout: 3000 },
    )
    await action('goto', '4')
    await assertPaid(total, cash, n)
  }
  const agy = 'Gemini · Antigravity'
  state.accounts.gemini = {
    linked: true,
    verified: true,
    windows: [
      {
        origin: '账号',
        platform: agy,
        name: agy,
        minutes: 300,
        reset: now + 60000,
        plan: 'Google AI Pro',
        percent: 1,
      },
    ],
  }
  await start([chat, claude, ...Array.from({ length: 14 }, (_, i) => ({ ...older, id: 'prior' + i }))])
  await action('goto', '4')
  await assertPaid('¥756.33', '¥622.86', 13)
  await el('main').getByText('显示全部 15 笔').click()
  await assertPaid('¥756.33', '¥622.86', 16)
  await el('.m-suggestion button').click()
  const picker = el('dialog .expense-platform [role=combobox]')
  const choose = async (name) => {
    await picker.click()
    await el('dialog [role=listbox]').getByRole('option', { name, exact: true }).click()
    assert.equal(await picker.innerText(), name)
  }
  const save = async () => {
    const submitted = page.waitForRequest((request) => request.url().endsWith('/api/expense'))
    await el('dialog form button.primary').click()
    await el('dialog[open]').waitFor({ state: 'hidden' })
    return (await submitted).postDataJSON()
  }
  assert.equal(await picker.innerText(), 'Google AI')
  assert.equal(await el('.expense-advanced').evaluate((d) => d.open), false)
  assert.equal(await el('dialog select[name=client]').isVisible(), false)
  assert.equal(await el('dialog input[name=account]').isVisible(), false)
  assert.equal(await el('dialog input[name=plan]').inputValue(), 'AI Pro')
  assert.equal(await el('dialog input[name=amount]').inputValue(), '')
  assert.equal(await el('dialog select[name=client]').inputValue(), agy)
  assert.equal(await el('dialog input[name=day]').evaluate((x) => x.required), true)
  await el('dialog input[name=amount]').fill('12')
  for (const [name, linked, plans] of [
    ['Google AI', 'Antigravity、Gemini CLI', ['Plus', 'Pro', 'Ultra']],
    ['ChatGPT', 'Codex', ['Go', 'Plus', 'Pro 100', 'Pro 200', 'Pro 500', 'Business']],
    ['Claude', 'Claude Code', ['Pro', 'Max 5x', 'Max 20x', 'Team', 'Enterprise']],
    ['GLM Coding Plan', 'ZCode', ['Lite', 'Pro', 'Max']],
    ['Kimi', 'Kimi Code', ['Go', 'Plus', 'Pro', 'Max', 'Ultra']],
    ['阿里云百炼', 'Qwen Code', ['Coding Plan Lite', 'Coding Plan Pro', 'Token Plan']],
    ['OpenCode', 'OpenCode', []],
    ['Cursor', '', ['Pro', 'Pro+', 'Ultra']],
    ['GitHub Copilot', '', []],
  ]) {
    await choose(name)
    assert.equal(await el('dialog input[name=amount]').inputValue(), '12')
    assert.deepEqual(
      await el('dialog #expense-plan-options option').evaluateAll((nodes) => nodes.map((n) => n.value)),
      plans,
    )
    assert.equal(
      await el('.expense-coverage').innerText(),
      linked ? '自动对应 ' + linked + ' 的用量' : '本机没有这个工具的用量，只记录付款',
    )
  }
  await picker.focus()
  await page.keyboard.press('Space')
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  assert.equal(await picker.innerText(), '其他')
  const other = el('dialog input[name=platform]:visible')
  await other.fill('Google Cloud')
  await other.press('Tab')
  assert.equal(await picker.innerText(), '其他')
  await other.fill('chatgpt plus')
  await other.press('Tab')
  assert.equal(await picker.innerText(), 'ChatGPT')
  assert.equal(await el('dialog input[name=plan]').inputValue(), 'Plus')
  assert.equal(await el('.expense-coverage').innerText(), '自动对应 Codex 的用量')
  await choose('Kimi')
  await el('dialog input[name=plan]').fill('Allegretto')
  const saved = await save()
  assert.equal(saved.platform, 'Kimi')
  assert.equal(saved.plan, 'Allegretto')
  assert.equal(saved.client, undefined)
  assert.match(await el('.m-bills').innerText(), /Kimi Allegretto/)

  // Local Kimi records sort before families that appear earlier in the static list.
  state.events.push({
    ...state.events[0],
    id: 'kimi',
    platform: 'Kimi Code',
    client: 'Kimi Code',
    source: 'kimi',
  })
  for (const legacy of [
    { ...chat, platform: 'ChatGPT Plus', plan: undefined },
    { ...chat, plan: 'prolite', client: 'Claude Code', account: 'test-account' },
    { ...claude, plan: 'Max 5x' },
    { ...chat, platform: 'Gemini', plan: 'AI Pro' },
  ]) {
    await start([legacy])
    await action('goto', '4')
    const entry = el('.m-bills .m-entry').first()
    await entry.hover()
    await entry.locator('.m-edit button').first().click()
    assert.equal(
      await picker.innerText(),
      legacy.platform === 'Claude Code' ? 'Claude' : legacy.platform === 'Gemini' ? 'Google AI' : 'ChatGPT',
    )
    assert.equal(
      await el('dialog input[name=plan]').inputValue(),
      legacy.plan === 'prolite' ? 'Pro 100' : legacy.plan || '',
    )
    await picker.click()
    assert.deepEqual((await el('dialog [role=option]').allInnerTexts()).slice(0, 3), [
      'ChatGPT',
      'Claude',
      'Kimi',
    ])
    await page.keyboard.press('Escape')
    if (legacy.client) {
      await el('.expense-advanced summary').click()
      assert.equal(await el('dialog select[name=client]').inputValue(), legacy.client)
      assert.equal(await el('dialog input[name=account]').inputValue(), legacy.account)
    }
    assert.deepEqual(await save(), JSON.parse(JSON.stringify(legacy)))
  }
  console.log(
    'Mac billing periods, payment filters, nine subscription platforms, typed names and legacy edits passed',
  )
}
