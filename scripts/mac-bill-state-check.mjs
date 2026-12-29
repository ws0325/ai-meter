// Reuse the isolated bridge in mac-account-layout. No account or price service is contacted.
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import catalog from '../i18n/catalog.json' with { type: 'json' }

export async function checkBillStates(page, state) {
  const language = state.language
  const index = ['en', 'ja', 'ko'].indexOf(language)
  const tr = (key, ...args) =>
    (index < 0 ? key : catalog[key][index]).replace(/\{(\d+)\}/g, (_, i) => args[i])
  const el = (selector) => page.locator(selector)
  const commit = () => page.evaluate(() => window.dispatchEvent(new Event('meter-data')))
  const day = '2026-12-16'
  const bill = (platform, plan, amount = 600, currency = 'CNY') => ({
    kind: '订阅',
    id: platform,
    platform,
    plan,
    amount,
    day,
    currency,
    renew: '2027-01-16',
  })
  const usage = (platform, model = 'demo', total = 1e6, date = '2026-12-20') => ({
    id: [platform, model, date].join('-'),
    client: platform,
    platform,
    source: 'demo',
    device: state.device,
    requests: 1,
    timestamp: Date.parse(date),
    model,
    input: total,
    output: 0,
    read: 0,
    total,
    confidence: '记录',
  })
  const price = {
    id: 'demo',
    model: 'demo',
    currency: 'CNY',
    source: 'fixture',
    from: '2026-12-01',
    input: 1200,
    output: 0,
  }
  const first = bill('ChatGPT', 'prolite')
  const last = bill('Gemini', 'AI Pro', 150)
  const future = 'Gemini · Antigravity'
  const cases = [
    [first, 'ChatGPT Pro 100', 'priced', '2×'],
    [bill('Claude Code', 'Max 5x'), 'Claude Max 5x', 'partial', '2×', tr('另有 {0} Token 暂无价格', 100)],
    [last, 'Google AI Pro', 'unpriced', tr('暂无公开价格')],
    [
      bill('智谱', 'Lite'),
      'GLM Coding Plan Lite',
      'empty',
      tr('本期还没有用量'),
      tr('从 {0} 开始统计', '2026/12/16'),
    ],
    [bill('Kimi', 'Allegretto'), 'Kimi Allegretto', 'unsplit', tr('缺少 Token 明细'), tr('{0} Token', 10)],
    [bill('Cursor', 'Pro'), 'Cursor Pro', 'payment', tr('只记录付款'), tr('本机没有这个工具的用量')],
    [bill('OpenCode', '', 20, 'USD'), 'OpenCode', 'fx', tr('缺少汇率'), tr('部分金额缺少汇率，未计入合计。')],
  ]
  const original = { ...state }
  const output = process.env.BILL_SCREENSHOTS
  if (output) mkdirSync(output, { recursive: true })
  try {
    await page.clock.setFixedTime(new Date('2026-12-29T02:00Z'))
    Object.assign(state, {
      full: true,
      prefs: { ...state.prefs, currency: 'CNY', zone: 'Asia/Shanghai' },
      expenses: [first, last],
      prices: [price],
      fx: [],
      accounts: {},
      windows: [],
      liveSessions: [],
      events: [usage('Codex'), usage(future, 'gemini-pro-agent', 300)],
      priceRefresh: { running: false, due: true },
    })
    await page.reload()
    const note = el('.m-value-note')
    await note.waitFor({ timeout: 4000 })
    assert.equal(await el('.m-stats .m-amount').last().getAttribute('aria-label'), '¥750.00')
    assert.equal(
      await note.getAttribute('title'),
      tr('{0}× 订阅价值 · 省 {1}', 2, '¥600.00') + ' · ' + tr('{0} 个订阅暂无等效，未计入', 1),
    )
    state.events.push(usage('Codex', 'demo-other', 100))
    await commit()
    await el('.m-value-note[title*="' + tr('至少 {0}×', 2) + '"]').waitFor({ timeout: 4000 })
    assert.ok((await note.getAttribute('title')).includes(tr('{0} 个订阅暂无等效，未计入', 1)))
    await note.click()
    const checking = el('.m-plan-state[data-state="checking"]')
    await checking.waitFor({ timeout: 4000 })
    assert.equal(await checking.locator('strong').textContent(), tr('正在查价格'))
    assert.equal(
      await checking.locator('small').textContent(),
      tr('{0} Token · {1}', 300, 'gemini-3.1-pro-preview'),
    )
    assert.equal(await checking.locator('button').count(), 0)
    state.events = [
      usage('Codex'),
      usage('Claude Code'),
      usage('Claude Code', 'demo-other', 100),
      usage(future, 'gemini-pro-agent', 300),
      usage(future, 'gemini-pro-agent', 150, '2026-12-17T02:00:00+08:00'),
      usage('Gemini CLI', 'gemini-unknown-preview', 70),
      usage(future, 'third-model', 10),
      usage('ZCode', 'demo', 100, '2026-12-15'),
      { ...usage('Kimi Code', 'demo', 10), input: undefined },
      usage('OpenCode'),
    ]
    state.expenses = cases.map(([expense]) => expense)
    state.priceRefresh = { running: true, due: false }
    await commit()
    await el('.m-plan-state[data-state="fx"]').waitFor({ timeout: 4000 })
    assert.equal(await checking.count(), 1)
    state.priceRefresh = { running: false, due: false }
    await commit()
    const unpriced = el('.m-plan-state[data-state="unpriced"]')
    await unpriced.waitFor({ timeout: 4000 })
    assert.equal(await el('.m-plan').count(), cases.length)
    assert.deepEqual(
      await el('.m-bills .m-entry > b:first-of-type').allTextContents(),
      cases.map(([, name]) => name),
    )
    for (const [, name, status, title, detail] of cases) {
      const plan = el('.m-plan').filter({ has: page.getByText(name, { exact: true }) })
      const result = plan.locator('.m-plan-state')
      assert.equal(await result.getAttribute('data-state'), status)
      assert.equal(await result.locator('strong').textContent(), title)
      if (detail) assert.equal(await result.locator('small').textContent(), detail)
    }
    const line = await unpriced.locator('small').textContent()
    assert.match(line, /530.*gemini-3\.1-pro-preview.*gemini-unknown-preview/)
    assert.ok(line.endsWith(tr('等 {0} 个型号', 3)))
    assert.doesNotMatch(line, /third-model|gemini-pro-agent/)
    assert.match(await unpriced.getAttribute('title'), /gemini-pro-agent/)
    for (const [width, height] of [
      [540, 560],
      [804, 740],
    ]) {
      await page.setViewportSize({ width, height })
      const issues = await page.evaluate(async () => {
        await document.fonts.ready
        // Closing the price form returns focus to a button below the fold.
        // Reset before each full-page shot so the fixed toolbar stays at the top.
        window.scrollTo({ top: 0, behavior: 'instant' })
        await new Promise((resolve) => requestAnimationFrame(resolve))
        const issues = []
        if (scrollY !== 0 || document.querySelector('dialog[open]')) issues.push('bill page obscured')
        if (document.documentElement.scrollWidth > innerWidth) issues.push('page overflow')
        for (const el of document.querySelectorAll(
          '.m-plan,.m-plan-state,.m-plan strong,.m-plan small,.m-plan button,.m-plan .m-btn span,.m-prices,.m-bills .m-entry',
        )) {
          if (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1)
            issues.push(el.innerText)
          if (
            el.matches('strong,.m-btn span') &&
            el.clientHeight > parseFloat(getComputedStyle(el).lineHeight) + 1
          )
            issues.push('wrapped status ' + el.innerText)
          if (
            el.matches('.m-plan-state small') &&
            el.clientHeight > 2 * parseFloat(getComputedStyle(el).lineHeight) + 1
          )
            issues.push('wrapped explanation ' + el.innerText)
        }
        return issues
      })
      assert.deepEqual(issues, [], language + ' ' + width + ' ' + issues.join(', '))
      if (output)
        await page.screenshot({
          path: join(output, 'bills-' + language + '-' + width + '.png'),
          fullPage: true,
        })
      await unpriced.getByRole('button', { name: tr('填写单价') }).click()
      assert.equal(await el('dialog input[name=model]').inputValue(), 'gemini-pro-agent')
      assert.equal(await el('dialog input[name=from]').inputValue(), '2026-12-16')
      await page.keyboard.press('Escape')
      await el('dialog[open]').waitFor({ state: 'hidden' })
    }
    // A normal price notification should update the displayed cycle in-place.
    state.prices.push({ ...price, id: 'published', model: 'gemini-3.1-pro-preview', input: 1e6 })
    await commit()
    const updated = el('.m-plan')
      .filter({ hasText: 'Google AI Pro' })
      .locator('.m-plan-state[data-state="partial"]')
    await updated.waitFor({ timeout: 4000 })
    assert.equal(await updated.locator('strong').textContent(), '3×')
    assert.equal(await updated.locator('small').textContent(), tr('另有 {0} Token 暂无价格', 80))
    assert.equal(await updated.locator('button').count(), 0)
    console.log(language, 'all eight billing states passed, 540 and 804')
  } finally {
    Object.assign(state, original)
    if (!Object.hasOwn(original, 'priceRefresh')) delete state.priceRefresh
  }
}
