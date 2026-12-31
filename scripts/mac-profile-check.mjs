// Used only by mac-account-layout, behind its in-memory service and native bridge.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { macProfiles, now } from './fixture.mjs'

const catalog = JSON.parse(readFileSync('i18n/catalog.json', 'utf8'))
export async function checkProfiles(page, state, locale, audit) {
  const index = ['en', 'ja', 'ko'].indexOf(locale)
  const tr = (key) => (index < 0 ? key : catalog[key][index])
  const original = {
    accounts: state.accounts,
    windows: state.windows,
    islandPreferences: state.islandPreferences,
  }
  const pools = (state.accountProfiles = macProfiles(locale))
  const mirror = () => {
    state.accounts = Object.fromEntries(
      Object.entries(pools).map(([id, pool]) => [id, pool.slots.find((s) => s.primary).reading]),
    )
    state.windows = Object.values(state.accounts).flatMap((a) => a.windows)
  }
  mirror()
  const checks = []
  const added = []
  let failSignIn = true
  let unsupported = false
  const logout = Promise.withResolvers()
  const started = Promise.withResolvers()
  let signOuts = 0
  const loginChecks = []
  const delayedCheck = Promise.withResolvers()
  const route = '**/api/account-slot-*'
  const mock = async (request) => {
    const op = request.request().url().split('account-slot-')[1]
    const args = request.request().postDataJSON()
    const { provider, slotId, label, afterLogin } = args
    const pool = pools[provider]
    const slot = pool.slots.find((s) => s.id === slotId)
    if (op === 'login-check') {
      loginChecks.push(args)
      if (loginChecks.length === 2) await delayedCheck.promise
      return request.fulfill({ json: { multiAccountSupported: loginChecks.length !== 1 } })
    }
    if (op === 'add') {
      added.push(args)
      if (unsupported) {
        pool.multiAccountSupported = false
        return request.fulfill({ json: { provider, multiAccountSupported: false } })
      }
      const id = 'e1b2c3d4e5f6'
      pool.slots.push({
        id,
        label,
        primary: false,
        createdAt: now,
        reading: { checked: 0, message: '', windows: [], linked: false, verified: false },
      })
      return request.fulfill({ json: { provider, slotId: id } })
    }
    if (op === 'primary') {
      pool.slots.forEach((s) => (s.primary = s === slot))
      pool.primaryId = slotId
    } else if (op === 'rename') slot.label = label
    else if (op === 'remove') {
      if (provider === 'claude' && !slot.isSystem) {
        signOuts++
        started.resolve()
        await logout.promise
        if (signOuts === 1) return request.fulfill({ status: 400, json: { error: '未能退出该账号，请重试' } })
        if (signOuts === 2)
          return request.fulfill({ status: 400, json: { error: '请先安装 Claude Code，再移除账号' } })
      }
      if (slot.isSystem)
        slot.reading = { checked: 0, message: '', windows: [], linked: false, verified: false }
      else pool.slots = pool.slots.filter((s) => s !== slot)
      if (slot.primary) {
        pool.slots[0].primary = true
        pool.primaryId = pool.slots[0].id
      }
    } else if (op === 'plan') slot.reading.manualPlan = args.plan
    else if (op === 'check') {
      checks.push(args)
      if (afterLogin && !slot.reading.verified) {
        if (failSignIn) slot.reading.message = '登录已过期，请重新登录'
        else slot.reading = structuredClone(original.accounts[provider])
      }
    } else assert.fail(op)
    mirror()
    return request.fulfill({ json: {} })
  }
  await page.route(route, mock)
  const refresh = async () => {
    const response = page.waitForResponse((r) => r.url().endsWith('/api/state'))
    await page.evaluate(() => window.argus.retry())
    await response
  }
  const visit = async (value) => {
    await page.evaluate(
      (value) => window.dispatchEvent(new CustomEvent('argus-native', { detail: { key: 'goto', value } })),
      value,
    )
    await page.waitForFunction((value) => window.snapshot.route === value, value, { timeout: 4000 })
  }
  const profile = (provider) => page.locator('.m-slots[data-provider="' + provider + '"]')
  const card = (name) => page.locator('.m-account').filter({ hasText: name })
  const button = (scope, key) => scope.getByRole('button', { name: tr(key), exact: true })
  const menu = page.locator('.m-menu:popover-open')
  const open = async (row) => {
    await row.locator('.m-more').click()
    await menu.waitFor({ timeout: 2000 })
    await page.waitForFunction(() => document.activeElement?.closest('.m-menu:popover-open') != null, null, {
      timeout: 800,
    })
  }
  const dialog = page.locator('dialog.m-add[open]')
  const stage = (value) => dialog.locator('[data-step="' + value + '"]').waitFor({ timeout: 2500 })
  const logins = () => page.evaluate(() => window.logins)
  // Returning from login schedules a check and a state refresh. Do not open a
  // second popover on a row that the refresh is still replacing or moving.
  const wake = async (target) => {
    const checked = page.waitForResponse((response) => {
      if (!response.url().endsWith('/api/account-slot-check')) return false
      const args = response.request().postDataJSON()
      return args.afterLogin && args.provider === target.provider && args.slotId === target.slotId
    })
    const refreshed = checked.then(() => page.waitForResponse('**/api/state'))
    await page.evaluate(() => window.dispatchEvent(new Event('meter-active')))
    assert.ok((await checked).ok())
    assert.equal(await (await refreshed).finished(), null)
  }
  await page.evaluate(() => {
    window.logins = []
    window.webkit.messageHandlers.accountLogin = { postMessage: (detail) => window.logins.push(detail) }
  })
  await visit('general')
  await refresh()
  await visit('accounts')
  const codex = profile('codex')
  const work = codex.locator('.m-slot').nth(1)
  const rows = page.locator('.m-slot')
  await work.waitFor({ timeout: 3000 })
  assert.equal(await rows.count(), 6)
  assert.equal(await page.locator('.m-account').count(), 3)
  assert.ok(await button(card('Codex'), '已达上限').isDisabled())
  await audit('seven accounts')
  assert.deepEqual(checks.map((b) => b.provider).sort(), ['codex', 'gemini'])
  assert.ok(checks.every((b) => !b.slotId))
  if (locale === 'zh-Hans') {
    assert.match(await page.locator('.m-title').innerText(), /共 7 个账号，额度均已更新/)
    assert.match(await card('Codex').innerText(), /3 个账号，2 个可用/)
    assert.match(await card('Claude Code').innerText(), /2小时16分后重置/)
  }
  await open(work)
  await page.keyboard.press('ArrowDown')
  assert.equal(await page.evaluate(() => document.activeElement.innerText), tr('修改备注'))
  await page.keyboard.press('Enter')
  const field = work.locator('input')
  await field.fill('unused')
  await page.keyboard.press('Escape')
  assert.equal(await work.locator('b span').innerText(), pools.codex.slots[1].label)
  await open(work)
  await menu.getByText(tr('修改备注')).click()
  const privateLabel = 'NoNamesOutsideThisCard24'
  await field.fill(privateLabel)
  await page.keyboard.press('Enter')
  await work.getByText(privateLabel).waitFor()
  await audit('long account name')
  await open(work)
  await menu.getByText(tr('刷新'), { exact: true }).click()
  await button(card('Codex'), '全部刷新').click()
  await open(work)
  await menu.getByText(tr('重新登录')).click()
  const target = { provider: 'codex', slotId: 'a1b2c3d4e5f6' }
  assert.deepEqual(await logins(), [target])
  await wake(target)
  await open(work)
  await menu.getByText(tr('设为默认')).click()
  await codex.locator('.m-slot').first().getByText(privateLabel).waitFor()
  assert.deepEqual(checks.slice(2), [target, { provider: 'codex' }, { ...target, afterLogin: true }])
  const primary = codex.locator('.m-slot').first()
  assert.ok(await primary.getByText(tr('默认')).isVisible())
  await open(work)
  assert.equal(await menu.locator('[data-danger]').innerText(), tr('断开连接'))
  await page.keyboard.press('Escape')
  await open(primary)
  await menu.locator('[data-danger]').click()
  await menu.locator('.ask').waitFor()
  assert.ok((await menu.innerText()).includes(privateLabel))
  await audit('remove confirmation')
  await button(menu, '取消').click()
  assert.equal(await codex.locator('.m-slot').count(), 3)
  const studio = pools.gemini.slots[1]
  studio.reading.windows.forEach((window) => delete window.plan)
  await refresh()
  const plan = profile('gemini').locator('.m-slot').nth(1).locator('select')
  await plan.selectOption('AI Ultra')
  await page.waitForFunction(
    () => document.querySelector('.m-slots[data-provider=gemini] select')?.value === 'AI Ultra',
  )
  assert.equal(studio.reading.manualPlan, 'AI Ultra')
  assert.ok(!pools.gemini.slots[0].reading.manualPlan)
  studio.reading.verified = false
  studio.reading.message = '登录已过期，请重新登录'
  await refresh()
  await profile('gemini').getByText(tr(studio.reading.message)).waitFor()
  assert.equal(await plan.count(), 0)
  assert.ok((await page.locator('.m-title').innerText()).includes('Gemini ' + studio.label))
  if (locale === 'zh-Hans') assert.match(await page.locator('.m-title').innerText(), /未更新：Gemini 工作室/)
  await audit('expired account')
  await visit('0')
  assert.equal(await page.locator('.m-tool').count(), 3)
  assert.match(await page.locator('.m-tool').filter({ hasText: 'Codex' }).textContent(), /91/)
  for (const value of ['0', 'reset', '4']) {
    await visit(value)
    assert.ok(!(await page.locator('main').innerText()).includes(privateLabel))
    assert.ok(!(await page.evaluate(() => JSON.stringify(window.snapshot))).includes(privateLabel))
  }
  await visit('accounts')
  await open(primary)
  await menu.locator('[data-danger]').click()
  await button(menu, '移除').click()
  await page.getByText(privateLabel, { exact: true }).waitFor({ state: 'detached' })
  assert.equal(await codex.locator('.m-slot').count(), 2)

  await button(card('Claude Code'), '添加账号').click()
  await dialog.waitFor()
  const next = dialog.locator('button[type=submit]')
  assert.equal(await dialog.locator('.ideas button').count(), 3)
  for (const value of ['    ', pools.claude.slots[0].label, 'no@example.test', '../name', 'sk-demo']) {
    await dialog.locator('input[required]').fill(value)
    assert.ok(await next.isDisabled())
  }
  await audit('invalid account label')
  await dialog.locator('.name input').fill('')
  await button(dialog, '工作').click()
  await audit('add account')
  await next.click()
  await stage('waiting')
  const newID = { provider: 'claude', slotId: 'e1b2c3d4e5f6' }
  assert.deepEqual((await logins()).at(-1), newID)
  await audit('waiting for login')
  await button(dialog, '我已完成登录').click()
  await stage('failed')
  assert.deepEqual(checks.at(-1), { ...newID, afterLogin: true })
  await audit('login failed')
  failSignIn = false
  await button(dialog, '重试').click()
  await stage('done')
  assert.equal(await dialog.locator('.m-gauge').count(), 2)
  assert.deepEqual(added, [{ provider: 'claude', label: tr('工作') }])
  await audit('account added')
  await button(dialog, '完成').click()

  // An island click must never open the legacy system-login sheet when
  // the quota displayed there may belong to a different account.
  await visit('0')
  await page.evaluate(() =>
    window.dispatchEvent(new CustomEvent('argus-native', { detail: { key: 'claude', value: '' } })),
  )
  await page.waitForFunction(() => window.snapshot.route === 'accounts', null, { timeout: 3000 })
  assert.equal(await page.locator('dialog[open]').count(), 0)

  const relogin = async () => {
    await open(profile('claude').locator('.m-slot').last())
    await menu.getByText(tr('重新登录')).click()
  }
  const initial = await logins()
  assert.equal(loginChecks.length, 0)
  await relogin()
  await page.waitForFunction(
    ([text, n]) => window.snapshot.toast === text || window.logins.length > n,
    [tr('暂不支持多账号'), initial.length],
    { timeout: 2500 },
  )
  assert.deepEqual(await logins(), initial, 'A shared client must not receive a new login')
  const checking = page.waitForRequest('**/api/account-slot-login-check', { timeout: 3000 })
  await relogin()
  await checking
  await visit('general')
  delayedCheck.resolve()
  await visit('accounts')
  await relogin()
  await page.waitForFunction((n) => window.logins.length > n, initial.length, { timeout: 3000 })
  assert.deepEqual(loginChecks, [newID, newID, newID])
  assert.deepEqual(await logins(), [...initial, newID])
  await wake(newID)
  await open(profile('claude').locator('.m-slot').last())
  await menu.locator('[data-danger]').click()
  await button(menu, '移除').click()
  try {
    const busy = button(menu, '移除中…')
    await busy.waitFor({ timeout: 2000 })
    await started.promise
    assert.ok(await busy.isDisabled())
    await busy.evaluate((b) => b.click())
    assert.equal(signOuts, 1)
  } finally {
    logout.resolve()
  }
  for (const reason of ['未能退出该账号，请重试', '请先安装 Claude Code，再移除账号']) {
    await page.waitForFunction((value) => window.snapshot.toast === value, tr(reason), { timeout: 3000 })
    assert.ok(pools.claude.slots.some((s) => s.id === newID.slotId))
    await button(menu, '移除').click()
  }
  await menu.waitFor({ state: 'hidden', timeout: 3000 })
  assert.equal(signOuts, 3)
  assert.ok(!pools.claude.slots.some((s) => s.id === newID.slotId))

  await button(card('Codex'), '添加账号').click()
  await dialog.locator('.name input').fill('Later')
  await next.click()
  await stage('waiting')
  const later = { ...newID, provider: 'codex' }
  await page.evaluate(
    (detail) => window.dispatchEvent(new CustomEvent('argus-login-failed', { detail })),
    later,
  )
  await stage('failed')
  await button(dialog, '重试').click()
  await stage('waiting')
  assert.deepEqual((await logins()).slice(-2), [later, later])
  await page.keyboard.press('Escape')
  await codex.getByText('Later', { exact: true }).waitFor()
  await open(profile('gemini').locator('.m-slot').nth(1))
  await menu.locator('[data-danger]').click()
  await button(menu, '移除').click()
  const more = button(card('Gemini'), '添加账号')
  await more.waitFor()
  unsupported = true
  const before = await logins()
  await more.click()
  await dialog.locator('.name input').fill('Isolated')
  await next.click()
  await stage('unsupported')
  const refusal = (name) =>
    tr('当前版本的 {0} 只能保存一个登录，可以手动记录其他账号的额度').replace('{0}', name)
  assert.ok((await dialog.innerText()).includes(refusal('Gemini')))
  await audit('unsupported')
  assert.deepEqual(await logins(), before)
  await button(dialog, '手动记录').click()
  await page.locator('dialog[open]:not(.m-add)').waitFor()
  await page.keyboard.press('Escape')
  await button(card('Claude Code'), '添加账号').click()
  await dialog.locator('.name input').fill('Separate')
  await next.click()
  await stage('unsupported')
  assert.ok((await dialog.innerText()).includes(refusal('Claude Code')))
  assert.deepEqual(await logins(), before)
  await page.keyboard.press('Escape')
  await page.unroute(route, mock)
  delete state.accountProfiles
  Object.assign(state, original)
  await page.reload()
  await page.locator('main.m-page').waitFor()
}

export async function checkScreens(page, state, locale, audit) {
  const index = ['en', 'ja', 'ko'].indexOf(locale)
  const tr = (key) => (index < 0 ? key : catalog[key][index])
  const group = (key) => page.getByRole('group', { name: tr(key), exact: true })
  const path = '**/api/island-preferences'
  const click = async (locator) => {
    const [saved] = await Promise.all([page.waitForResponse(path, { timeout: 3000 }), locator.click()])
    assert.ok(saved.ok())
    await saved.finished()
    await page.locator('.m-shapes input:enabled').first().waitFor({ state: 'attached', timeout: 3000 })
  }
  const button = (label, index) => group(label).locator('button').nth(index)
  const screens = async (count, hasFlat) => {
    await page.evaluate(
      (value) => {
        window.__argusScreens = value
        window.dispatchEvent(new Event('meter-screens'))
      },
      { count, hasFlat },
    )
    await page.waitForFunction(
      (n) => document.querySelectorAll('main .m-seg').length === n,
      2 + (count > 1 ? 1 : 0) + Number(hasFlat),
      { timeout: 2000 },
    )
    assert.equal(await group('显示器').count(), Number(count >= 2))
    assert.equal(await group('无刘海屏幕').count(), Number(hasFlat))
  }
  const choice = state.islandPreferences
  // A pre-upgrade preference has no style or display fields.
  state.islandPreferences = {
    islandSlotCount: 2,
    islandMode: 'smart',
    islandPinnedProviders: ['claude', 'codex'],
  }
  await page.reload()
  await page.locator('main.m-page').waitFor()
  await page.evaluate(() =>
    window.dispatchEvent(new CustomEvent('argus-native', { detail: { key: 'goto', value: 'island' } })),
  )
  await page.locator('.m-shapes').waitFor()
  assert.equal(await page.locator('.m-lights li').count(), 8)
  assert.ok(await page.locator('.m-shapes input').first().isChecked())
  assert.equal(await page.locator('main select').count(), 1)
  await screens(1, false)
  await screens(1, true)
  await screens(2, false)
  await screens(2, true)
  for (const key of ['显示器', '无刘海屏幕'])
    assert.equal(await button(key, 0).getAttribute('aria-pressed'), 'true')
  await audit('island with two screens')
  const defaults = page.getByRole('combobox', { name: tr('默认工具') })
  await Promise.all([page.waitForResponse(path, { timeout: 3000 }), defaults.selectOption('codex')])
  await page.waitForFunction(() => document.querySelector('main select:enabled')?.value === 'codex', null, {
    timeout: 2000,
  })
  assert.deepEqual(state.islandPreferences, {
    islandSlotCount: 2,
    islandMode: 'smart',
    islandPinnedProviders: ['codex', 'claude'],
    islandStyle: 'status',
    islandNoNotchPosition: 'center',
    islandDisplayTarget: 'auto',
  })
  // Keep the first write in flight while clicking all three styles. A slow
  // response must not disable the choices or replace the latest selection.
  const styles = page.locator('.m-shapes label')
  const selected = () => page.locator('.m-shapes input:checked + .m-mini').getAttribute('data-style')
  const first = Promise.withResolvers()
  const last = Promise.withResolvers()
  const failure = Promise.withResolvers()
  const posted = []
  let reads = 0
  let active = 0
  let peak = 0
  const countReads = (request) => {
    if (request.url().endsWith('/api/state')) reads++
  }
  const complete = (response) => {
    if (response.request().method() === 'POST' && response.url().endsWith('/api/island-preferences')) active--
  }
  const hold = async (route) => {
    if (route.request().method() !== 'POST') return route.fallback()
    posted.push(route.request().postDataJSON().islandStyle)
    peak = Math.max(peak, ++active)
    if (posted.length === 1) await first.promise
    else if (posted.length === 2) await last.promise
    else {
      await failure.promise
      return route.fulfill({ status: 400, json: { error: 'test failure' } })
    }
    return route.fallback()
  }
  page.on('request', countReads)
  page.on('response', complete)
  await page.route(path, hold)
  try {
    await Promise.all([page.waitForRequest(path, { timeout: 3000 }), styles.nth(1).click()])
    assert.equal(await selected(), 'icon')
    // Hover should never hide the selected outline. With Reduce Motion it is immediate.
    const outline = await styles.nth(1).evaluate((label) => {
      const ring = getComputedStyle(label, '::after')
      return [label.matches(':hover'), ring.opacity, ring.transitionDuration, ring.pointerEvents]
    })
    assert.deepEqual(outline, [true, '1', '0s', 'none'])
    assert.equal(await page.locator('.m-shapes input:disabled').count(), 0)
    await styles.nth(0).click()
    assert.equal(await selected(), 'status')
    await styles.nth(2).click()
    assert.equal(await selected(), 'pure')
    assert.equal(await page.locator('.m-shapes input:disabled').count(), 0)
    assert.deepEqual(posted, ['icon'])
    const queued = page.waitForRequest(path, { timeout: 3000 })
    first.resolve()
    await queued
    assert.equal(state.islandPreferences.islandStyle, 'icon')
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
    assert.equal(await selected(), 'pure')
    assert.equal(await page.locator('.m-shapes input:disabled').count(), 0)
    const saved = page.waitForResponse(path, { timeout: 3000 })
    last.resolve()
    await (await saved).finished()
    assert.equal(state.islandPreferences.islandStyle, 'pure')
    assert.deepEqual(posted, ['icon', 'pure'])
    // A failed write restores the last successful choice, including after a
    // burst. Neither successful nor failed style changes reload the dashboard.
    await Promise.all([page.waitForRequest(path, { timeout: 3000 }), styles.nth(0).click()])
    assert.equal(await selected(), 'status')
    failure.resolve()
    await page.getByText(tr('未能保存更改，请重试'), { exact: true }).waitFor({ timeout: 3000 })
    assert.equal(await selected(), 'pure')
    assert.equal(state.islandPreferences.islandStyle, 'pure')
    assert.deepEqual(posted, ['icon', 'pure', 'status'])
    assert.equal(peak, 1)
    assert.equal(active, 0)
    assert.equal(reads, 0)
  } finally {
    first.resolve()
    last.resolve()
    failure.resolve()
    page.off('request', countReads)
    page.off('response', complete)
    await page.unroute(path, hold)
  }
  await click(button('显示器', 1))
  await click(button('无刘海屏幕', 1))
  await click(button('显示时机', 1))
  assert.equal(await page.locator('main select').count(), 0)
  await click(button('显示时机', 2))
  assert.equal(await page.locator('main select').count(), 2)
  assert.equal(await page.getByRole('combobox', { name: tr('左侧') }).inputValue(), 'codex')
  assert.equal(await page.getByRole('combobox', { name: tr('右侧') }).inputValue(), 'claude')
  await audit('pinned tools')
  await click(page.getByRole('button', { name: tr('交换左右位置') }))
  assert.deepEqual(state.islandPreferences.islandPinnedProviders, ['claude', 'codex'])
  await screens(1, false)
  await click(button('同时显示', 0))
  assert.equal(await page.locator('main select').count(), 1)
  assert.deepEqual(state.islandPreferences, {
    islandSlotCount: 1,
    islandMode: 'pinned',
    islandPinnedProviders: ['claude'],
    islandStyle: 'pure',
    islandNoNotchPosition: 'menuBar',
    islandDisplayTarget: 'main',
  })
  await screens(2, true)
  for (const key of ['显示器', '无刘海屏幕'])
    assert.equal(await button(key, 1).getAttribute('aria-pressed'), 'true')
  state.islandPreferences = choice
  await page.reload()
  await page.locator('main.m-page').waitFor()
}
