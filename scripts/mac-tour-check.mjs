// node scripts/mac-tour-check.mjs
// Build in memory. All requests (including login and folder selection) stay in the fixture.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { chromium } from 'playwright'
import { build } from 'vite'
import { macState, now } from './fixture.mjs'

const origin = 'http://127.0.0.1:12345'
const bundle = await build({ logLevel: 'error', build: { write: false } })
const assets = new Map(bundle.output.map((item) => ['/' + item.fileName, item.code ?? item.source]))
assets.set('/mark.svg', readFileSync('public/mark.svg'))
const types = { html: 'text/html', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml' }
const catalog = JSON.parse(readFileSync('i18n/catalog.json', 'utf8'))
const locales = ['zh-Hans', 'en', 'ja', 'ko']
const labels = ['找到了你在用的 AI 工具', '连接账号，看还剩多少额度', '用量就在刘海两边']
const folder = '/Users/Demo/Logs'
const networkError = 'Codex 无法连接额度服务，请检查网络或代理后重试'
const browser = await chromium.launch({ channel: 'chrome' })

async function launch({ locale = 'zh-Hans', hasNotch = true, reducedMotion = 'reduce' } = {}) {
  const page = await browser.newPage({ locale, reducedMotion, serviceWorkers: 'block' })
  page.setDefaultTimeout(5000)
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.clock.setFixedTime(new Date(now))
  const state = { ...macState(locale), language: 'auto', welcome: true }
  const writes = []
  await page.route('**/*', (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.origin !== origin) return route.abort()
    const path = url.pathname === '/' ? '/index.html' : url.pathname
    if (request.method() === 'POST') {
      if (path === '/api/state') return route.fulfill({ json: state })
      const body = request.postDataJSON()
      writes.push([path, body])
      if (path === '/api/dismiss-welcome') state.welcome = false
      if (path === '/api/language') state.language = body.language
      if (path === '/api/island-preferences') state.islandPreferences = body
      return route.fulfill({ json: {} })
    }
    if (request.method() !== 'GET' || !assets.has(path)) return route.abort()
    return route.fulfill({ body: assets.get(path), contentType: types[path.split('.').pop()] })
  })
  await page.addInitScript(
    ({ hasNotch, folder }) => {
      document.addEventListener('DOMContentLoaded', () => {
        document.documentElement.dataset.hasNotch = String(hasNotch)
      })
      window.logins = []
      window.webkit = {
        messageHandlers: {
          dashboardReady: { postMessage() {} },
          accountLogin: { postMessage: (target) => window.logins.push(target) },
          nativeDashboard: {
            postMessage: (data) => {
              window.snapshot = JSON.parse(data)
            },
          },
          dashboardPreferences: {
            async postMessage() {
              return { islandEnabled: true, menuOnly: true }
            },
          },
          tourFolder: {
            async postMessage() {
              return folder
            },
          },
        },
      }
    },
    { hasNotch, folder },
  )
  const dialog = page.locator('dialog.m-tour[open]')
  const stage = dialog.locator('.m-tour-stage')
  const tr = (key) => (locale === 'zh-Hans' ? key : catalog[key][locales.indexOf(locale) - 1])
  const button = (key) => dialog.getByRole('button', { name: tr(key), exact: true })
  const open = () => page.goto(origin + '/#' + 'a'.repeat(64))
  const close = async () => {
    assert.deepEqual(errors, [])
    await page.close()
  }
  return { page, open, state, writes, dialog, stage, button, close, tr }
}

// Chromium sees the detail pane only. Keep the 220 pt sidebar out of its viewport.
async function checkLayout(locale) {
  const { page, open, state, dialog, stage, button, close, tr } = await launch({ locale })
  await open()
  const title = page.locator('#welcome-title')
  assert.equal(await title.innerText(), tr(labels[0]))
  await page.waitForFunction(() => window.snapshot.modal && window.snapshot.tour)
  assert.equal(await dialog.getAttribute('aria-labelledby'), 'welcome-title')
  assert.equal(await dialog.getAttribute('aria-describedby'), 'welcome-sentence')
  assert.equal(await dialog.locator('select:visible').inputValue(), 'auto')
  const island = await stage.locator('.m-tour-island').elementHandle()
  const layouts = new Map()
  for (const [index, key] of labels.entries()) {
    await dialog.getByRole('heading', { name: tr(key), exact: true }).waitFor()
    assert.equal(await stage.locator('.m-tour-speed').textContent(), tr('生成中'))
    assert.doesNotMatch(await stage.textContent(), /tok\/s/)
    await page.waitForFunction(() => document.activeElement?.id === 'welcome-title')
    assert.ok(await island.evaluate((el) => el.isConnected), 'the stage must not restart between pages')
    for (const [frameWidth, height] of [
      [1380, 992],
      [1240, 900],
      [1024, 740],
      [760, 560],
    ]) {
      const width = frameWidth - 220
      await page.setViewportSize({ width, height })
      const stamp = [locale, index + 1, frameWidth].join(' ')
      const { frame, footer, clipped, motion, dots, text } = await dialog.evaluate(async (el) => {
        const animations = el.getAnimations({ subtree: true })
        const motion = animations
          .filter((a) => a.effect.getComputedTiming().endTime > 151)
          .map((a) => [
            a.effect.target.className,
            a.effect.pseudoElement,
            a.effect.getComputedTiming().endTime,
          ])
        if (!motion.length) await Promise.allSettled(animations.map((a) => a.finished))
        const { width, height, x, y } = el.getBoundingClientRect()
        const actions = el.querySelector('.m-tour-footer')
        const box = actions.getBoundingClientRect()
        const clipped = []
        for (const child of el.querySelectorAll(
          'h2,p,button,select,b,strong,.tour-tiles > *, .tour-links > *',
        )) {
          if (!child.clientWidth || child.closest('.m-tour-stage')) continue
          const rect = child.getBoundingClientRect()
          if (
            child.scrollWidth > child.clientWidth + 1 ||
            child.scrollHeight > child.clientHeight + 1 ||
            rect.left < x - 1 ||
            rect.right > x + width + 1 ||
            (!actions.contains(child) && rect.bottom > box.top + 1)
          )
            clipped.push(child.innerText.slice(0, 40))
        }
        const primary = actions.querySelector('button:last-child').getBoundingClientRect()
        return {
          frame: [
            x,
            y,
            width,
            height,
            getComputedStyle(el).borderRadius,
            el.querySelector('.m-tour-stage').offsetHeight,
          ],
          footer: [box.top, primary.x, primary.y, primary.height],
          clipped,
          motion,
          dots: [...el.querySelectorAll('.m-tour-dots i')].map((e) => e.offsetWidth),
          text: ['#welcome-title', '#welcome-sentence'].map(
            (id) => getComputedStyle(el.querySelector(id)).fontSize,
          ),
        }
      })
      const w = Math.min(640, width - 32)
      assert.deepEqual(frame, [(width - w) / 2, (height - 520) / 2, w, 520, '28px', 196], stamp)
      assert.deepEqual(clipped, [], stamp)
      assert.deepEqual(motion, [], 'reduce motion ' + stamp)
      assert.deepEqual(dots, [6, 6, 6].with(index, 18), stamp)
      assert.deepEqual(text, ['22px', '12px'], stamp)
      if (!index) layouts.set(width, footer)
      else assert.deepEqual(footer, layouts.get(width), 'buttons moved ' + stamp)
    }
    if (index === 1) {
      // Long localized diagnostics at minimum width must not wrap the tool name.
      const message = '未找到 Antigravity CLI，请安装并登录后重试'
      state.accounts.gemini = { linked: true, verified: false, checked: now, windows: [], message }
      state.windows = Object.values(state.accounts).flatMap((a) => a.windows)
      await page.evaluate(() => window.argus.retry())
      const row = dialog.locator('.tour-links [data-provider="gemini"]')
      await row.getByText(tr(message)).waitFor()
      assert.ok(
        await row.locator('b').evaluate((el) => {
          const range = document.createRange()
          range.selectNodeContents(el)
          return range.getClientRects().length === 1 && el.scrollWidth <= el.clientWidth + 1
        }),
        'Gemini wrapped or clipped ' + locale,
      )
      assert.ok(await row.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    }
    await button(index === 2 ? '开始使用' : '继续').click()
  }
  await dialog.waitFor({ state: 'hidden' })
  await page.waitForFunction(
    () => window.snapshot.route === '0' && !window.snapshot.modal && !window.snapshot.tour,
  )
  await close()
}

// Every action needs a keyboard route. Use real Tab navigation rather than moving focus in JS.
async function press(page, button) {
  for (let i = 0; i < 14; i++) {
    if (await button.evaluate((el) => document.activeElement === el)) return page.keyboard.press('Enter')
    await page.keyboard.press('Tab')
  }
  assert.fail('cannot reach ' + (await button.innerText()) + ' by keyboard')
}

async function checkFirstRun() {
  const { page, open, state, writes, dialog, stage, button, close } = await launch({ hasNotch: false })
  state.accounts = {}
  state.claudeAuth = undefined
  state.windows = []
  await open()
  const picker = dialog.locator('select:visible')
  await picker.selectOption('ko')
  await dialog.getByRole('heading', { name: catalog[labels[0]][2] }).waitFor()
  await picker.selectOption('auto')
  await dialog.getByRole('heading', { name: labels[0] }).waitFor()
  await button('跳过').click()
  await dialog.waitFor({ state: 'hidden' })
  assert.equal(state.welcome, false)
  await page.reload()
  await page.locator('main.m-page').waitFor()
  assert.equal(await dialog.count(), 0)
  assert.equal(await page.evaluate(() => window.snapshot.tour), false)
  await page.evaluate(() =>
    window.dispatchEvent(new CustomEvent('argus-native', { detail: { key: 'goto', value: 'general' } })),
  )
  await page.locator('.m-rule').filter({ hasText: '使用引导' }).getByRole('button', { name: '打开' }).click()
  await dialog.getByRole('heading', { name: labels[0] }).waitFor()
  await press(page, button('继续'))
  await dialog.getByRole('heading', { name: labels[1] }).waitFor()
  assert.equal(await dialog.getByRole('button', { name: /^连接 / }).count(), 3)
  await stage.getByText('示例', { exact: true }).waitFor()
  await press(page, button('继续'))
  await dialog.getByRole('heading', { name: '用量就在菜单栏里' }).waitFor()
  assert.equal(await stage.getAttribute('data-notch'), 'false')
  assert.doesNotMatch(await dialog.innerText(), /显示模式|槽位数量|智能混合|设备同步/)
  const slots = dialog.locator('select:visible')
  assert.equal(await slots.count(), 2)
  const values = () => slots.evaluateAll((nodes) => nodes.map((el) => el.value))
  const initial = await values()
  assert.deepEqual(initial, ['claude', 'codex'])
  await press(page, button('交换左右位置'))
  assert.deepEqual(await values(), initial.reverse())
  await slots.first().selectOption('gemini')
  assert.deepEqual(await values(), ['gemini', 'claude'])
  await page.route(
    origin + '/api/island-preferences',
    (route) => route.fulfill({ status: 400, json: { error: 'test failure' } }),
    { times: 1 },
  )
  await press(page, button('开始使用'))
  await dialog.getByText('未能保存更改，请重试').waitFor()
  assert.deepEqual(await values(), ['gemini', 'claude'])
  await press(page, button('开始使用'))
  await dialog.waitFor({ state: 'hidden' })
  assert.deepEqual(state.islandPreferences?.islandPinnedProviders, ['gemini', 'claude'])
  assert.equal(writes.filter(([path]) => path === '/api/dismiss-welcome').length, 1)
  await page.waitForFunction(
    () => window.snapshot.route === '0' && !window.snapshot.modal && !window.snapshot.tour,
  )
  await page.evaluate(() =>
    window.dispatchEvent(new CustomEvent('argus-native', { detail: { key: 'guide', value: '' } })),
  )
  await dialog.getByRole('heading', { name: labels[0] }).waitFor()
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  assert.equal(writes.filter(([path]) => path === '/api/island-preferences').length, 1)
  await close()
}

async function checkScan() {
  const { page, open, state, writes, dialog, button, close } = await launch()
  state.events = []
  state.busy = true
  await open()
  await dialog.getByText('正在查找').first().waitFor()
  await page.setViewportSize({ width: 365, height: 400 })
  state.busy = false
  await page.evaluate(() => window.argus.retry())
  await dialog.getByRole('heading', { name: '还没找到用量记录' }).waitFor()
  const box = await dialog.boundingBox()
  assert.deepEqual(box, { x: 16, y: 16, width: 333, height: 368 })
  const footer = dialog.locator('.m-tour-footer')
  const original = await footer.boundingBox()
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/source')),
    button('选择文件夹').click(),
  ])
  assert.deepEqual(await footer.boundingBox(), original)
  assert.ok(await dialog.locator('.m-tour-content').evaluate((el) => el.scrollTop > 0))
  assert.ok(writes.some(([path, data]) => path === '/api/source' && data.enabled && data.dir === folder))
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  assert.equal(state.welcome, false)
  await close()
}

async function checkScanHeading(locale) {
  const { page, open, state, dialog, close, tr } = await launch({ locale })
  const events = state.events
  state.events = []
  state.busy = true
  await page.setViewportSize({ width: 540, height: 560 })
  await open()
  await dialog.locator('.tour-tiles .spin').first().waitFor()
  const heading = dialog.locator('#welcome-title')
  const frame = await dialog.boundingBox()
  const footer = await dialog.locator('footer').boundingBox()
  assert.equal(await heading.innerText(), tr('正在找你在用的 AI 工具'), 'scan in progress ' + locale)
  for (const found of [false, true]) {
    state.busy = false
    state.events = found ? events : []
    await page.evaluate(() => window.argus.retry())
    await dialog.getByRole('heading', { name: tr(found ? labels[0] : '还没找到用量记录') }).waitFor()
    assert.deepEqual(await dialog.boundingBox(), frame)
    assert.deepEqual(await dialog.locator('footer').boundingBox(), footer)
  }
  await close()
}

async function checkDemoQuotas(sample, remaining) {
  const { open, state, dialog, stage, button, close } = await launch()
  state.quotaDisplay = remaining ? 'remaining' : 'used'
  if (sample) {
    state.accounts = {}
    state.windows = []
  } else {
    // A weekly-only account must not contribute its weekly percentage to the wing.
    state.accounts.claude = { ...state.accounts.claude, windows: state.accounts.claude.windows.slice(1) }
  }
  await open()
  await button('继续').click()
  await button('继续').click()
  const select = dialog.locator('.m-tour-sides select').last()
  assert.equal(await dialog.locator('.m-tour-sides select').first().getAttribute('aria-label'), '默认工具')
  assert.equal(await select.getAttribute('aria-label'), '右侧 · 示例')
  const verify = async (expected) => {
    const id = await select.inputValue()
    const wing = await stage.locator('.m-tour-percent').allTextContents()
    const quota = stage.locator(`.m-tour-quota-row[data-tool="${id}"] strong`).first()
    const value = expected == null ? '' : (remaining ? 100 - expected : expected) + '%'
    assert.equal(wing.join(''), value, `${id} sample=${sample}, remaining=${remaining}`)
    if (value) assert.equal(await quota.innerText(), value)
  }
  await verify(sample ? 21 : 87)
  await button('交换左右位置').click()
  await verify(sample ? 38 : undefined)
  await select.selectOption('gemini')
  await verify(sample ? undefined : 12)
  await select.selectOption('qwen')
  await verify(undefined)
  await close()
}

async function checkTileContrast() {
  const { dialog, stage, open, button, close } = await launch()
  await open()
  const tiles = dialog.locator('.tour-tiles > [data-off="true"]')
  await tiles.first().waitFor()
  const values = await tiles.evaluateAll(async (tiles) => {
    const rgb = (color) => color.match(/[\d.]+/g).map(Number)
    const blend = (fg, bg) => bg.map((c, i) => c + (fg[i] - c) * (fg[3] ?? 1))
    const luma = (rgb) =>
      rgb.reduce((sum, c, i) => {
        const level = c / 255
        return (
          sum +
          [0.2126, 0.7152, 0.0722][i] * (level < 0.04045 ? level / 12.92 : ((level + 0.055) / 1.055) ** 2.4)
        )
      }, 0)
    const dialog = tiles[0].closest('dialog')
    await Promise.allSettled(dialog.getAnimations({ subtree: true }).map((a) => a.finished))
    // Worst case: white behind the entire dialog, ignoring the extra dimming from ::backdrop.
    const backdrop = blend(rgb(getComputedStyle(dialog).backgroundColor), [255, 255, 255])
    return tiles.map((tile) => {
      const css = getComputedStyle(tile)
      const base = blend(rgb(css.backgroundColor), backdrop)
      const ratios = ['b', 'small'].map((selector) => {
        const text = getComputedStyle(tile.querySelector(selector))
        const color = rgb(text.color)
        color[3] = (color[3] ?? 1) * Number(css.opacity) * Number(text.opacity)
        return (luma(blend(color, base)) + 0.05) / (luma(base) + 0.05)
      })
      return { tile: css.opacity, icon: getComputedStyle(tile.querySelector('.logo')).opacity, ratios }
    })
  })
  for (const { tile, icon, ratios } of values) {
    assert.ok(
      ratios.every((n) => n >= 4.5),
      'empty tile text contrast ' + ratios,
    )
    assert.equal(tile, '1')
    assert.equal(icon, '0.55')
  }
  console.log(
    'No-record tile contrast, title and detail',
    values[0].ratios.map((n) => n.toFixed(2)),
  )
  const checkBacking = async (locator) => {
    const backing = await locator.evaluate((el) =>
      [el, el.parentElement].some((node) => {
        const style = getComputedStyle(node)
        return style.backgroundColor === 'rgba(255, 255, 255, 0.18)' && style.borderRadius === '5px'
      }),
    )
    assert.ok(backing, 'missing Qwen icon backing')
  }
  await checkBacking(dialog.locator('.tour-tiles [data-tool="qwen"] .logo'))
  await button('继续').click()
  await button('继续').click()
  await dialog.locator('.m-tour-sides select').last().selectOption('qwen')
  await checkBacking(dialog.locator('.m-tour-sides label').last().locator('.logo'))
  await checkBacking(stage.locator('[data-side="1"] .logo'))
  await close()
}

async function checkAccounts() {
  const { page, open, state, dialog, stage, button, close } = await launch()
  const { accounts } = state
  state.accounts = {}
  state.windows = []
  state.claudeAuth = undefined
  const requests = []
  const failures = new Map([
    ['codex', networkError],
    ['gemini', '请先在 Antigravity CLI 中登录 Google 账号或重新授权'],
    ['claude', 'Claude 登录已失效，请重新登录'],
  ])
  const block = Promise.withResolvers()
  const extra = { provider: 'gemini', slotId: 'abc123def456' }
  const system = { provider: 'claude', slotId: 'default' }
  state.accountProfiles = { gemini: { primaryId: extra.slotId, slots: [] } }
  const checks = []
  await page.route(origin + '/api/account-slot-check', async (route) => {
    const target = route.request().postDataJSON()
    checks.push(target)
    const { provider } = target
    requests.push(provider)
    if (requests.length === 1) await block.promise
    const message = failures.get(provider) ?? ''
    failures.delete(provider)
    state.accounts[provider] = message
      ? { linked: true, verified: false, checked: now, windows: [], message }
      : accounts[provider]
    state.windows = Object.values(state.accounts).flatMap((a) => a.windows)
    await route.fulfill({ json: { message } })
  })
  await page.setViewportSize({ width: 540, height: 560 })
  await open()
  await button('继续').click()
  const row = (id) => dialog.locator('.tour-links > [data-provider="' + id + '"]')
  const codex = row('codex')
  await codex.getByRole('button', { name: '连接' }).click()
  await codex.getByRole('status').waitFor()
  block.resolve()
  await codex.getByText(networkError).waitFor()
  assert.deepEqual(await page.evaluate(() => window.logins), [])
  await codex.getByRole('button', { name: '重试' }).click()
  await codex.getByText('已连接 · Plus').waitFor()
  assert.equal(await stage.locator('.m-tour-example').count(), 0)
  assert.match(await stage.locator('.m-tour-quota-row[data-tool="codex"]').innerText(), /87%/)
  await row('gemini').getByRole('button', { name: '连接' }).click()
  await row('gemini').getByRole('status').filter({ hasText: '完成登录' }).waitFor()
  assert.deepEqual(await page.evaluate(() => window.logins), [extra])
  // A concurrent default change must never redirect a login already in flight.
  state.accountProfiles.gemini.primaryId = 'default'
  await button('继续').click()
  await dialog.getByRole('heading', { name: labels[2] }).waitFor()
  await page.evaluate(() => window.dispatchEvent(new Event('meter-active')))
  await row('gemini').locator('.tour-ok').waitFor({ state: 'attached' })
  await button('上一步').click()
  await row('gemini').locator('.tour-ok').waitFor()
  const claude = row('claude')
  await claude.getByRole('button', { name: '连接' }).click()
  await claude.getByRole('status').filter({ hasText: '完成登录' }).waitFor()
  const fail = (detail) =>
    page.evaluate((op) => window.dispatchEvent(new CustomEvent('argus-login-failed', { detail: op })), detail)
  await fail({ ...system, slotId: extra.slotId })
  await claude.getByRole('status').waitFor()
  await fail(system)
  await claude.getByText('未能打开终端，请检查客户端安装。').waitFor()
  await claude.getByRole('button', { name: '重试' }).click()
  await claude.getByText('已连接 · Pro').waitFor()
  assert.deepEqual(await page.evaluate(() => window.logins), [extra, system])
  assert.deepEqual(checks.slice(2), [extra, { ...extra, afterLogin: true }, system, system])
  assert.deepEqual(requests, ['codex', 'codex', 'gemini', 'gemini', 'claude', 'claude'])
  await button('上一步').click()
  await dialog.getByRole('heading', { name: labels[0] }).waitFor()
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  await close()
}

async function checkMotion() {
  const { page, open, dialog, stage, button, close, state } = await launch({ reducedMotion: 'no-preference' })
  await open()
  const tiles = dialog.locator('.tour-tiles > [data-tool]')
  await tiles.first().waitFor()
  const counts = ['claude', 'codex']
    .map((id) => state.events.filter((e) => e.source === id).length)
    .sort((a, b) => b - a)
  assert.deepEqual(await tiles.evaluateAll((nodes) => nodes.map((n) => Number(n.dataset.count))), [
    ...counts,
    0,
    0,
  ])
  await tiles
    .first()
    .getByText(counts[0].toLocaleString('en-US') + ' 条记录')
    .waitFor()
  await dialog.getByText('没有找到记录').first().waitFor()
  await button('继续').click()
  await dialog.getByRole('heading', { name: labels[1] }).waitFor()
  await stage.evaluate((el) => {
    window.phases = []
    new MutationObserver(() => window.phases.push(el.dataset.phase)).observe(el, {
      attributeFilter: ['data-phase'],
    })
  })
  await button('继续').click()
  await dialog.getByRole('heading', { name: labels[2] }).waitFor()
  const pause = (hidden) =>
    page.evaluate((value) => {
      document.documentElement.dataset.windowVisible = String(!value)
      window.dispatchEvent(new Event('argus-tour-environment'))
    }, hidden)
  await pause(true)
  await page.waitForFunction(() => document.querySelector('.m-tour-stage').dataset.paused === 'true')
  const frozen = await stage.getAttribute('data-phase')
  await page.waitForTimeout(800)
  assert.equal(await stage.getAttribute('data-phase'), frozen)
  await pause(false)
  await page.waitForFunction(() => window.phases.length >= 8, null, { timeout: 11000 })
  await page.waitForTimeout(700) // Sustained idle beyond the 420 ms close, never a third cycle.
  const cycle = ['point', 'hover', 'open', 'idle']
  assert.deepEqual(await page.evaluate(() => window.phases), [...cycle, ...cycle])
  await stage.locator('.m-tour-replay').click()
  assert.equal(await stage.getAttribute('data-phase'), 'point')
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  assert.equal(state.welcome, false)
  await close()
}

try {
  for (const locale of locales) await checkScanHeading(locale)
  for (const sample of [false, true]) {
    for (const remaining of [false, true]) await checkDemoQuotas(sample, remaining)
  }
  await checkTileContrast()
  for (const locale of locales) await checkLayout(locale)
  await checkFirstRun()
  await checkScan()
  await checkAccounts()
  await checkMotion()
  console.log('Mac tour OK · 4 languages × 4 sizes × 3 steps, keyboard, relaunch, scan, connect, animation')
} finally {
  await browser.close()
}
