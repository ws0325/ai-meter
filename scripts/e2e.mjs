import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync, appendFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const home = mkdtempSync(join(tmpdir(), 'argus-ai-usage-e2e-'))
// Even a failed login test must never query the developer's actual accounts.
const tools = join(home, '.local', 'bin')
mkdirSync(tools, { recursive: true })
writeFileSync(
  join(tools, 'claude'),
  `#!/bin/sh
if [ "$1" = auth ]; then
 echo '{"loggedIn":true,"authMethod":"claude.ai","subscriptionType":"pro"}'
 exit 0
fi
test "$TZ" = "UTC" && test "$USER" != "" && test "$1" = "--safe-mode" && test "$PWD" -ef "$HOME/Quota" || exit 1
for arg; do last="$arg"; done
test "$last" = "/usage" || exit 1
echo "Current session: 71% used · resets $(/bin/date -u -v+1d '+%b %d') at 12pm (UTC)"
`,
  { mode: 0o700 },
)
const child = spawn(process.execPath, ['dist/server.mjs'], {
  env: { ...process.env, HOME: home, ARGUS_OFFLINE_PRICES: '1', AI_METER_HOME: home },
  stdio: ['ignore', 'pipe', 'inherit'],
})
const url = String((await once(child.stdout, 'data'))[0]).trim(),
  root = new URL(url).origin
const auth = { Authorization: 'Bearer ' + new URL(url).hash.slice(1) }
const post = async (op, b = {}) => {
  const r = await fetch(root + '/api/' + op, { method: 'POST', headers: auth, body: JSON.stringify(b) })
  const val = await r.json()
  if (!r.ok) throw Error(JSON.stringify(val))
  return val
}
let browser, page
const errors = []
try {
  assert.equal((await fetch(root + '/api/state', { method: 'POST' })).status, 403)
  assert.equal(
    (
      await fetch(root + '/api/state', {
        method: 'POST',
        headers: { ...auth, Origin: 'https://example.com' },
      })
    ).status,
    403,
  )
  assert.equal((await fetch(root + '/server.mjs')).status, 404)
  assert.equal((await post('state')).events.length, 0)
  await post('language', { language: 'zh-Hans' })
  console.log('✓ loopback auth, no cross-origin, fresh database empty')
  browser = await chromium.launch({ channel: 'chrome' })
  page = await browser.newPage({ viewport: { width: 1410, height: 960 } })
  page.setDefaultTimeout(6500)
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 200))
  })
  const sections = {
    overview: [0],
    live: [5],
    accounts: ['accounts'],
    platforms: [1, 2, 3, 6],
    billing: [4, 'budgets', 'api', 'prices', 'rates'],
    island: ['island'],
    sources: ['sources', 'sync', 'backup', 'general', 'privacy'],
  }
  const choice = (id) =>
    page.locator('main .page-choice[data-' + (typeof id === 'string' ? 'pane' : 'page') + '="' + id + '"]')
  const nav = async (target) => {
    const id = target === 7 ? 'general' : target
    const [section, items] = Object.entries(sections).find(([, items]) => items.includes(id))
    const item = page.locator('aside [data-section="' + section + '"]')
    if (!(await item.isVisible())) await click('切换侧栏')
    await item.click()
    if (await modal().isVisible()) return
    assert.equal(await item.getAttribute('aria-current'), 'page')
    assert.equal(await page.locator('main .page-choice').count(), items.length === 1 ? 0 : items.length)
    if (items.length > 1 && (await choice(id).getAttribute('aria-pressed')) !== 'true')
      await choice(id).click()
    if (!(await modal().isVisible())) {
      assert.equal(
        await page.locator('main').getAttribute(typeof id === 'string' ? 'data-settings' : 'data-page'),
        String(id),
      )
      if (items.length > 1) assert.equal(await choice(id).getAttribute('aria-pressed'), 'true')
    }
  }
  const click = async (name) => page.getByRole('button', { name, exact: true }).last().click()
  const modal = () => page.locator('dialog[open]')
  const close = () => modal().getByLabel('关闭', { exact: true }).click()
  const field = (name) => modal().locator('[name="' + name + '"]')
  const wait = async (s) => page.getByText(s, { exact: true }).first().waitFor()
  const file = async (f, body) =>
    page
      .locator('input[type=file]')
      .last()
      .setInputFiles({
        name: f,
        mimeType: f.endsWith('csv') ? 'text/csv' : 'application/json',
        buffer: Buffer.from(body),
      })
  const download = async (name) => {
    const promise = page.waitForEvent('download')
    await click(name)
    const download = await promise
    return readFileSync(await (await download).path(), 'utf8')
  }
  await page.goto(url)
  await page.locator('.content').waitFor()
  assert.equal(await page.locator('.kpi.actual .kvalue').innerText(), '—')
  const side = page.locator('aside')
  const search = side.getByRole('combobox')
  const selectFeature = async (term) => {
    await page.keyboard.press('Meta+f')
    await search.fill(term)
    await side.getByRole('option').first().waitFor()
    await page.keyboard.press('Enter')
  }
  assert.deepEqual(
    await side.locator('.nav').evaluateAll((nodes) => nodes.map((n) => n.dataset.section)),
    Object.keys(sections),
  )
  assert.equal(await side.locator('[data-pane], [data-page]').count(), 0)
  assert.equal(await page.locator('main .page-choice').count(), 0)
  assert.equal(await choice('prices').count(), 0)
  assert.equal(await side.locator('.nav-heading').count(), 2)
  await page.emulateMedia({ colorScheme: 'light' })
  assert.equal(await page.locator('html').evaluate((el) => getComputedStyle(el).colorScheme), 'dark')
  for (const [i, section] of Object.keys(sections).entries()) {
    await page.keyboard.press('Meta+' + (i + 1))
    await side.locator('[data-section="' + section + '"][aria-current="page"]').waitFor()
  }
  await page.keyboard.press('Meta+8')
  await page.locator('main[data-settings=general] #monitoring').waitFor()
  assert.equal(await page.getByText('外观', { exact: true }).count(), 0)
  const savedBefore = (await post('state')).prefs
  assert.equal(savedBefore.accentColor, 'amber')
  await assert.rejects(post('prefs', { accentColor: '#ff0000' }))
  const swatches = page.getByRole('radiogroup', { name: '界面强调色' })
  assert.equal(await swatches.getByRole('radio').count(), 6)
  const saveColor = page.waitForResponse((r) => r.url() === root + '/api/prefs')
  await swatches.getByRole('radio', { name: '钴蓝' }).check()
  assert.ok((await saveColor).ok())
  assert.deepEqual((await post('state')).prefs, { ...savedBefore, accentColor: 'cobalt' })
  await page.reload()
  await page.locator('html[data-accent=cobalt] main').waitFor()
  await nav(7)
  assert.ok(await swatches.getByRole('radio', { name: '钴蓝' }).isChecked())
  const keyboardSave = page.waitForResponse((r) => r.url() === root + '/api/prefs')
  await swatches.getByRole('radio', { name: '钴蓝' }).press('ArrowRight')
  assert.ok((await keyboardSave).ok())
  assert.ok(await swatches.getByRole('radio', { name: '星云鸢尾紫' }).isChecked())
  // A different settings form or older client can save without the new key.
  const legacyForm = { ...savedBefore }
  delete legacyForm.accentColor
  await post('prefs', legacyForm)
  assert.deepEqual((await post('state')).prefs, { ...savedBefore, accentColor: 'iris' })
  console.log(
    '✓ accent saved across reload, arrow keys and legacy settings writes, other preferences preserved',
  )
  if (process.platform === 'darwin') {
    await nav('island')
    const mode = (id) => page.locator('.island-modes button[data-mode="' + id + '"]')
    const preview = page.locator('.intro-cutout')
    assert.equal(await mode('smart').getAttribute('aria-pressed'), 'true')
    await click('一个工具')
    assert.deepEqual(
      await preview.locator('.intro-wing').evaluateAll((nodes) => nodes.map((n) => n.dataset.provider)),
      ['gemini'],
    )
    assert.deepEqual(await preview.locator('.intro-reading').allTextContents(), ['生成中'])
    await click('1 个')
    await page.locator('.intro-island select:enabled').selectOption('gemini')
    assert.equal(await preview.getAttribute('data-count'), '0')
    await click('一个工具')
    await preview.locator('[data-provider=codex]').waitFor()
    await click('空闲')
    assert.equal(await preview.getAttribute('data-count'), '0')
    await mode('live').click()
    assert.equal(await page.locator('.intro-island select').count(), 0)
    await click('2 个')
    assert.equal(await preview.getAttribute('data-count'), '2')
    assert.deepEqual(await preview.locator('.intro-reading').allTextContents(), ['生成中', '生成中'])
    await click('1 个')
    await mode('pinned').click()
    await click('2 个')
    await preview.locator('[data-provider=gemini]').waitFor()
    assert.equal(
      await page.locator('.intro-island select').last().locator('option[value=gemini]').isDisabled(),
      true,
    )
    await mode('smart').click()
    await page.locator('.island-modes button[data-mode=smart]:enabled').waitFor()
    assert.equal((await post('state')).islandPreferences.islandMode, 'smart')
  }
  await nav(1)
  await choice(1).focus()
  await page.keyboard.press('ArrowRight')
  await page.locator('main[data-page="2"]').waitFor()
  assert.ok(await choice(2).evaluate((button) => button === document.activeElement))
  await page.keyboard.press('ArrowLeft')
  await page.locator('main[data-page="1"]').waitFor()
  await page.keyboard.press('Meta+1')
  await page.locator('main[data-page="0"]').waitFor()
  await selectFeature('价格')
  await page.locator('main[data-settings=prices]').waitFor()
  assert.equal(await choice('prices').getAttribute('aria-pressed'), 'true')
  assert.equal(await side.locator('[aria-current=page]').getAttribute('data-section'), 'billing')
  await page.keyboard.press('Meta+[')
  await page.locator('main[data-page="0"]').waitFor()
  await page.keyboard.press('Meta+]')
  await page.locator('main[data-settings=prices]').waitFor()
  await page.locator('main').evaluate((el) => (el.scrollTop = 285))
  const top = await page.locator('main').evaluate((el) => el.scrollTop)
  assert.ok(top > 0)
  await selectFeature('预算')
  await page.locator('main[data-settings=budgets]').waitFor()
  await click('返回')
  assert.equal(await page.locator('main').evaluate((el) => el.scrollTop), top)
  await selectFeature('iCloud')
  await page.locator('main[data-settings=sync]').waitFor()
  assert.equal((await post('state')).deviceSync.enabled, false)
  await page.keyboard.press('Meta+k')
  await search.fill('Claude')
  assert.equal(await side.getByRole('option').count(), 2)
  assert.match(await side.getByRole('option').first().innerText(), /额度与重置/)
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await page.locator('main[data-settings=sources]').waitFor()
  assert.equal(await side.locator('button.nav').count(), 7)
  await side.getByRole('button', { name: '费用与预算', exact: true }).click()
  await page.locator('main[data-settings=prices]').waitFor()
  await side.getByRole('button', { name: '用量分析', exact: true }).click()
  await page.locator('main[data-page="1"]').waitFor()
  await selectFeature('登录')
  await page.locator('main[data-settings=accounts]').waitFor()
  await page.locator('.reset-shortcut').click()
  await page.locator('dialog.one-reset').waitFor()
  await page.keyboard.press('Escape')
  await modal().waitFor({ state: 'hidden' })
  await selectFeature('网关')
  await page.locator('main[data-settings=sources] #gateway').waitFor()
  assert.equal(await side.locator('[aria-current=page]').getAttribute('data-section'), 'sources')
  await page.locator('main[data-settings=sources]').waitFor()
  await selectFeature('隐私')
  await page.locator('main[data-settings=privacy]').waitFor()
  await page.keyboard.press('Meta+f')
  await search.fill('zzz-no-such-page')
  await side.locator('.search-empty').waitFor()
  await page.keyboard.press('Escape')
  assert.equal(await search.inputValue(), '')
  await click('切换侧栏')
  assert.equal(await search.isVisible(), false)
  await page.keyboard.press('Meta+f')
  await search.waitFor()
  assert.equal(await search.evaluate((el) => el === document.activeElement), true)
  await selectFeature('扫描与提醒')
  await page.getByLabel('扫描间隔（秒）', { exact: true }).fill('90')
  await nav(0)
  await modal().getByRole('button', { name: '继续编辑' }).click()
  assert.equal(await page.getByLabel('扫描间隔（秒）', { exact: true }).inputValue(), '90')
  await nav(0)
  await click('放弃更改并离开')
  await page.locator('main[data-page="0"]').waitFor()
  assert.notEqual((await post('state')).prefs.interval, 90)
  await page.keyboard.press('Meta+,')
  await page.locator('main[data-settings=general] #monitoring').waitFor()
  await nav(0)
  await nav(7)
  await page.locator('main[data-settings=general]').waitFor()
  await page.evaluate(() => window.dispatchEvent(new Event('meter-models')))
  await page.locator('main[data-page="2"]').waitFor()
  await page.evaluate(() => window.dispatchEvent(new Event('meter-accounts')))
  await page.locator('main[data-settings=accounts]').waitFor()
  await page.evaluate(() => window.dispatchEvent(new Event('meter-settings')))
  await page.locator('main[data-settings=general]').waitFor()
  await nav(0)
  console.log(
    '✓ shared sidebar, full search, keyboard, sections, restoration, edit protection, native dashboard entry',
  )
  const today = new Intl.DateTimeFormat('sv-SE').format(Date.now())
  const stamp = new Date().toISOString()
  await nav('api')
  for (const platform of ['OpenAI', 'Anthropic', 'DeepSeek', 'OpenRouter']) {
    await page.locator('main .pref-row').filter({ hasText: platform }).click()
    assert.equal(await field('platform').inputValue(), platform)
    await close()
  }
  assert.equal((await post('state')).cloud.length, 0)
  await nav('backup')
  await click('导入文件')
  const csv =
    'timestamp,model,platform,client,request_id,input_tokens,output_tokens,cache_read_tokens,project,currency\n' +
    stamp +
    ',claude-opus-5-5,Claude Code,Claude Code,r1,5000000,21500000,0,p1,USD'
  await file('use.csv', csv)
  await click('导入有效记录')
  await modal().waitFor({ state: 'hidden' })
  await nav(0)
  await wait('$450.00')
  await wait('2650万')
  const chart = page.locator('.trend .plot svg')
  await chart.focus()
  await page.keyboard.press('ArrowRight')
  await page.locator('.trend .tooltip').waitFor()
  for (const name of ['请求次数', '等效费用', 'Token']) {
    const btn = page.locator('.trend').getByRole('button', { name, exact: true })
    await btn.click()
    assert.equal(await btn.getAttribute('aria-pressed'), 'true')
    assert.ok((await chart.getAttribute('aria-label')).includes(name))
  }
  await nav(1)
  await click('查看 Claude Code 的用量')
  assert.equal(await page.getByLabel('筛选平台').inputValue(), 'Claude Code')
  await wait('$450.00')
  await page.locator('.click').first().click()
  await wait('用量详情')
  await close()
  await click('最近 14 天')
  await click('自定义')
  await field('a').fill(today)
  await field('b').fill(today)
  await click('应用日期')
  await wait('$450.00')
  await page.getByLabel('显示币种').selectOption('MYR')
  await page.getByText(/^RM /).first().waitFor()
  await page.getByLabel('显示币种').selectOption('USD')
  await wait('$450.00')
  await nav(4)
  assert.equal(await page.getByRole('button', { name: '添加账单', exact: true }).count(), 1)
  await click('添加账单')
  assert.equal(await field('kind').inputValue(), '订阅')
  await page.locator('dialog .expense-platform [role=combobox]').click()
  await page.locator('dialog [role=listbox]').getByRole('option', { name: 'Claude', exact: true }).click()
  assert.equal(await field('platform').inputValue(), 'Claude')
  await field('amount').fill('20')
  await field('plan').fill('Pro')
  await click('保存账单')
  await wait('22.5×')
  assert.equal(await page.locator('.kpi.equivalent .kvalue').innerText(), '$450.00')
  assert.equal(await page.locator('.kpi.paid .kvalue').innerText(), '$20.00')
  await click('添加账单')
  await field('kind').selectOption('API 消费')
  assert.equal(await field('plan').count(), 0)
  await field('kind').selectOption('充值')
  await field('platform').fill('DeepSeek')
  await field('amount').fill('100')
  await click('保存账单')
  // 这笔充值属于另一个平台，先解除之前从 Claude Code 下钻带来的筛选。
  await modal().waitFor({ state: 'hidden' })
  await nav(0)
  await page.getByLabel('筛选平台').selectOption('全部平台')
  await nav(4)
  await wait('$100.00')
  assert.equal(await page.locator('.kpi.paid .kvalue').innerText(), '$20.00')
  await click('额度与重置')
  await click('记录额度')
  await field('platform').fill('Claude Code')
  await field('name').fill('手动')
  await field('percent').fill('90')
  const tomorrow = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10)
  await field('reset').fill(tomorrow + 'T03:30')
  await click('保存快照')
  await wait('已用 90%')
  await click('提醒')
  await wait('用量与续费提醒')
  await close()
  console.log('✓ CSV, dates, currencies, $450 equivalent / $20 paid = 22.5×, top-up excluded, limits')
  await nav(2)
  await click('筛选')
  await page.getByLabel('全部客户端').selectOption('Claude Code')
  await page.locator('tr.click').first().click()
  await close()
  await page.getByLabel('搜索模型、项目或会话').fill('opus')
  await nav(3)
  await page.keyboard.press('Meta+[')
  await page.locator('main[data-page="2"]').waitFor()
  assert.equal(await page.getByLabel('搜索模型、项目或会话').inputValue(), 'opus')
  assert.equal(await page.getByLabel('全部客户端').inputValue(), 'Claude Code')
  await page.keyboard.press('Meta+]')
  await page.locator('main[data-page="3"]').waitFor()
  await click('归类')
  await field('name').fill('QA project')
  await click('保存归类')
  await wait('QA project')
  await nav('budgets')
  await click('设置预算')
  await field('id').selectOption({ index: 1 })
  await field('amount').fill('500')
  await click('保存预算')
  await wait('编辑预算')
  await click('提醒')
  await wait('查看项目预算')
  await close()
  await click('编辑预算')
  await click('移除预算')
  await wait('已移除预算')
  assert.deepEqual((await post('state')).budgets, [])
  console.log('✓ monthly project budget and threshold reminder')
  await nav(5)
  await click('暂停列表')
  await click('继续更新')
  await nav(6)
  await page.getByLabel('报告维度').selectOption('用量明细')
  const json = await download('JSON'),
    outcsv = await download('CSV')
  assert.equal(JSON.parse(json)[0].apiEquivalent, 450)
  assert.match(outcsv, /apiEquivalent/)
  for (const [format, content] of [
    ['json', json],
    ['csv', outcsv],
  ]) {
    const check = await post('import', { format, content, commit: false })
    assert.equal(check.invalid, 0)
    assert.equal(check.duplicates, 1)
  }
  await page.getByLabel('报告维度').selectOption('账单明细')
  for (const [format, btn] of [
    ['json', 'JSON'],
    ['csv', 'CSV'],
  ]) {
    const check = await post('import', { format, content: await download(btn), commit: false })
    assert.equal(check.invalid, 0)
    assert.equal(check.duplicates, 2)
  }
  console.log('✓ usage and invoice CSV/JSON re-import preserve stable IDs')
  await nav(7)
  await nav('prices')
  await click('新增版本')
  await field('model').fill('custom-model')
  await field('input').fill('1')
  await field('output').fill('2')
  await click('保存版本')
  await wait('custom-model')
  await nav('backup')
  const backup = await download('导出备份')
  const b = JSON.parse(backup)
  assert.equal(b.events.length, 1)
  assert.equal(b.expenses.length, 2)
  assert.equal(b.format, 'argus-ai-usage-v1')
  assert.doesNotMatch(backup, /Bearer|sessions\/|\.codex\//)
  await file('backup.json', backup)
  await click('确认合并')
  await modal().waitFor({ state: 'hidden' })
  assert.equal((await post('state')).events.length, 1)
  await nav('sources')
  await page.locator('#gateway').waitFor()
  await page.locator('.check input').check()
  await click('启用本次转发')
  await click('停止转发')
  await wait('已关闭')
  console.log(
    '✓ drilldowns, project rename, monitor pause, JSON/CSV, backup restore, price version, opt-in gateway',
  )
  const dir = join(home, 'logs')
  mkdirSync(dir)
  const filename = join(dir, 'data.jsonl')
  const msg = (id) =>
    JSON.stringify({
      type: 'assistant',
      timestamp: new Date().toISOString(),
      requestId: id,
      sessionId: 'session',
      message: { id, model: 'claude-sonnet-5-5', usage: { input_tokens: 23, output_tokens: 32 } },
    }) + '\n'
  writeFileSync(filename, msg('a'))
  await nav('sources')
  await page.locator('[data-source="claude"]').click()
  await field('dir').fill(dir)
  await click('授权读取并导入历史')
  await post('prefs', { ...b.prefs, interval: 5 })
  await page.waitForTimeout(450)
  assert.equal((await post('state')).events.length, 2)
  appendFileSync(filename, msg('b') + msg('a'))
  await page.waitForTimeout(5500)
  assert.equal((await post('state')).events.length, 3)
  console.log('✓ automatic incremental scan, duplicate replay')
  await post('prefs', { ...b.prefs, interval: 3600 })
  await post('source', { key: 'qwen', dir: join(home, 'tool-not-installed'), enabled: true })
  appendFileSync(filename, msg('c') + msg('c'))
  const forced = await post('sync')
  assert.equal(forced.claudeAdded, 1)
  assert.equal(forced.issues, 0)
  assert.equal((await post('state')).events.length, 4)
  assert.equal((await post('sync')).claudeAdded, 0)
  const [one, two] = await Promise.all([post('sync'), post('sync')])
  assert.equal(one.added + two.added, 0)
  await nav(0)
  await nav(7)
  await click('额度与重置')
  assert.equal(await page.locator('.account-panel').getByRole('button', { name: '连接账号' }).count(), 2)
  await nav(0)
  await click('登录 Claude Code')
  await page.locator('main[data-settings="accounts"]').waitFor()
  await click('Claude Code 历史用量与云端会话')
  assert.equal(await modal().locator('.quota-account,.quota-switch').count(), 0)
  assert.equal(
    await modal().getByRole('link', { name: '登录 Claude 云端' }).getAttribute('href'),
    'https://claude.ai/code',
  )
  await modal()
    .locator('input[type=file]')
    .setInputFiles({
      name: 'usage.jsonl',
      mimeType: 'application/json',
      buffer: Buffer.from(msg('c') + msg('d')),
    })
  await wait('新增 1 条 · 重复 1 条 · 无效 0 条')
  await click('确认导入用量')
  await wait('已添加 1 条用量，跳过 1 条重复记录')
  await click('粘贴 JSONL')
  await modal()
    .getByLabel('云端用量 JSONL')
    .fill(msg('d') + msg('c'))
  await click('预览用量')
  await wait('新增 0 条 · 重复 2 条 · 无效 0 条')
  assert.equal(await modal().getByRole('button', { name: '确认导入用量' }).isDisabled(), true)
  console.log('✓ cloud JSONL paste deduplicated against both log and file')
  const previous = await post('state')
  const previousDay = (await post('status')).periods[0]
  const corrected = JSON.parse(msg('d'))
  corrected.message.usage.output_tokens += 1000000
  await click('粘贴 JSONL')
  await modal().getByLabel('云端用量 JSONL').fill(JSON.stringify(corrected))
  await click('预览用量')
  await wait('新增 0 条 · 更新 1 条 · 重复 0 条 · 无效 0 条')
  assert.equal((await post('state')).epoch, previous.epoch)
  await click('确认导入用量')
  await wait('已添加 0 条用量，更新 1 条并重新计价，跳过 0 条重复记录')
  const correctedState = await post('state', { epoch: previous.epoch, version: previous.version })
  assert.equal(correctedState.full, true)
  assert.equal(correctedState.events.length, 5)
  assert.ok(correctedState.events.some((item) => item.output === 1000032))
  const updatedDay = (await post('status')).periods[0]
  assert.equal(updatedDay.tokens, previousDay.tokens + 1000000)
  assert.ok(updatedDay.amount > previousDay.amount)
  console.log('✓ token-only correction updates menu and dashboard totals without adding requests')
  await close()
  await nav(0)
  await page.locator('button.claude-note').click()
  assert.equal(await page.getByLabel('筛选平台').inputValue(), 'Claude Code')
  assert.equal((await post('state')).events.length, 5)
  await page.evaluate(() => {
    window.__fakeActions = []
    window.webkit = {
      messageHandlers: {
        locateMeter: { postMessage: () => window.__fakeActions.push('locate') },
        claudeDesktop: { postMessage: () => window.__fakeActions.push('desktop') },
        claudeCLI: { postMessage: (op) => window.__fakeActions.push(op) },
      },
    }
  })
  await nav('island')
  await click('定位菜单栏图标')
  await click('额度与重置')
  await page.evaluate(() => window.dispatchEvent(new Event('meter-claude')))
  await modal().locator('.quota-account').waitFor()
  await click('打开 Claude 桌面版')
  await click('登录 Claude Code')
  await click('接回云端会话…')
  assert.equal(await modal().getByRole('button', { name: '选择仓库并打开终端' }).count(), 0)
  assert.deepEqual(await page.evaluate(() => window.__fakeActions), ['locate', 'desktop', 'login'])
  await page.evaluate(() => window.dispatchEvent(new Event('meter-active')))
  const quotaMeter = () =>
    page
      .locator(
        'dialog[open] [data-provider="claude"] [role="meter"], main .account-panel [data-provider="claude"] [role="meter"]',
      )
      .last()
  await quotaMeter().waitFor()
  assert.equal(await quotaMeter().getAttribute('aria-valuenow'), '71')
  assert.equal((await post('status')).quotaDisplay, 'used')
  const before = (await post('state')).accounts.claude
  await click('剩余')
  await modal().locator('button[aria-pressed="true"]').filter({ hasText: '剩余' }).waitFor()
  assert.equal(await quotaMeter().getAttribute('aria-valuenow'), '29')
  assert.equal(
    await quotaMeter()
      .locator('i')
      .evaluate((x) => x.style.width),
    '29%',
  )
  assert.equal((await post('status')).quotaDisplay, 'remaining')
  assert.deepEqual((await post('state')).accounts.claude, before)
  await assert.rejects(post('quota-display', { display: 'invalid' }))
  assert.equal((await post('state')).quotaDisplay, 'remaining')
  assert.equal((await post('state')).accounts.claude.windows[0].origin, '账号')
  await close()
  await page.locator('main[data-settings="accounts"]').waitFor()
  assert.equal(
    await page
      .locator('.account-panel [data-provider="claude"] [role="meter"]')
      .first()
      .getAttribute('aria-valuenow'),
    '29',
  )
  await click('已用')
  await page.locator('.account-panel button[aria-pressed="true"]').filter({ hasText: '已用' }).waitFor()
  assert.equal(await quotaMeter().getAttribute('aria-valuenow'), '71')
  assert.equal((await post('status')).quotaDisplay, 'used')
  console.log('✓ account view and menu bar share used/remaining mode, no quota data mutation')
  await page.locator('.account-panel').getByLabel('后台刷新').selectOption('0')
  await page.waitForFunction(() => document.querySelector('.account-panel select').value === '0')
  await wait('账号已改为手动刷新')
  assert.equal((await post('state')).quotaMinutes, 0)
  await click('登录 Codex')
  assert.deepEqual(await page.evaluate(() => window.__fakeActions), [
    'locate',
    'desktop',
    'login',
    'codex-login',
  ])
  await click('断开')
  await wait('已停止刷新，不会退出原账号')
  assert.equal((await post('state')).accounts.claude, undefined)
  await nav(0)
  console.log('✓ login return, native Codex command, authenticated CLI reading, manual cadence, disconnect')
  console.log(
    '✓ Claude metadata-only import, native commands via test doubles, completed sync, concurrent refresh, duplicate replay',
  )
  await post('import', {
    format: 'csv',
    content:
      'timestamp,model,platform,client,request_id,input_tokens,output_tokens\n' +
      stamp +
      ',missing-test-price,Test,Test,r-free,1,2',
    commit: true,
  })
  await page.reload()
  await click('查看未计价模型')
  await wait('缺少适用单价')
  await close()
  await nav(7)
  await nav('sync')
  assert.equal((await post('state')).deviceSync.enabled, false)
  await page.getByLabel('同步位置').selectOption('icloud')
  await nav(0)
  await nav('sync')
  assert.equal(await page.getByLabel('同步位置').inputValue(), 'icloud')
  assert.equal((await post('state')).deviceSync.enabled, false)
  await page.reload()
  await page.locator('.content').waitFor()
  await page.evaluate(() =>
    window.dispatchEvent(new CustomEvent('meter-restore', { detail: { pane: 'sync', service: 'icloud' } })),
  )
  await page.locator('main[data-settings="sync"]').waitFor()
  assert.equal(await page.getByLabel('同步位置').inputValue(), 'icloud')
  assert.equal((await post('state')).deviceSync.enabled, false)
  const folder = join(home, 'Test Drive')
  mkdirSync(folder)
  await page.getByLabel('同步位置').selectOption('custom')
  await page.getByLabel('文件夹路径').fill(folder)
  await nav(1)
  await click('继续编辑')
  assert.equal(await page.getByLabel('文件夹路径').inputValue(), folder)
  await click('开启设备同步')
  await wait('关闭同步')
  const linked = await post('state')
  assert.equal(linked.deviceSync.enabled, true)
  assert.ok(linked.deviceSync.checked)
  await click('关闭同步')
  await wait('开启设备同步')
  assert.equal((await post('state')).deviceSync.enabled, false)
  console.log('✓ device sync off by default, explicit custom folder, disconnect')
  // Test only in the isolated HOME. Simulate a File Provider failure after a
  // successful local write, then completion without any peer delivery.
  if (process.platform === 'darwin') {
    mkdirSync(join(home, 'Library/Mobile Documents/com~apple~CloudDocs'), { recursive: true })
    await page.evaluate(() => {
      window.webkit = {
        messageHandlers: {
          icloudStatus: {
            postMessage: async () => ({ total: 1, uploaded: 0, pending: 0, issue: 'offline', code: 4355 }),
          },
        },
      }
    })
    await page.getByLabel('同步位置').selectOption('icloud')
    await click('开启设备同步')
    await wait('无法连接 iCloud（4355）。请检查网络和 Mac 的 iCloud 设置。')
    await wait('尚未收到其他设备的用量文件')
    const cfg = (await post('state')).deviceSync
    assert.equal(cfg.peers.length, 0)
    assert.ok(cfg.localFiles > 0)
    assert.match((await post('device-refresh')).message, /尚未收到/)
    await page.evaluate((n) => {
      window.webkit.messageHandlers.icloudStatus.postMessage = async () => ({
        total: n,
        uploaded: n,
        pending: 0,
        issue: '',
      })
    }, cfg.localFiles)
    await click('立即同步设备')
    await wait('系统已确认 ' + cfg.localFiles + ' 个文件上传完成')
    await wait('尚未收到其他设备的用量文件')
    await click('关闭同步')
    await wait('开启设备同步')
    await page.evaluate(() => {
      delete window.webkit
    })
    console.log('✓ iCloud 4355, local writes, system confirmation, no false peer delivery')
  }
  for (const size of [1440, 1100, 860, 390]) {
    await page.setViewportSize({ width: size, height: 880 })
    for (const i of Object.values(sections).flat()) {
      await nav(i)
      const diff = await page.locator('main').evaluate((el) => el.scrollWidth - el.clientWidth)
      assert.ok(diff <= 2, 'page ' + i + ' overflow at ' + size + ' by ' + diff)
    }
  }
  await page.emulateMedia({ contrast: 'more', reducedMotion: 'reduce', colorScheme: 'dark' })
  await page.setViewportSize({ width: 380, height: 400 })
  await click('切换侧栏')
  await nav(0)
  await page.getByRole('button', { name: '提醒', exact: true }).focus()
  await page.keyboard.press('Enter')
  await page.getByRole('dialog', { name: '用量与续费提醒' }).waitFor()
  await page.keyboard.press('Escape')
  await modal().waitFor({ state: 'hidden' })
  assert.ok(await page.locator('main').evaluate((el) => el.scrollWidth <= el.clientWidth + 2))
  console.log('✓ narrow high-contrast layout, reduced motion and keyboard dialog')
  assert.deepEqual(errors, [])
  console.log('✓ Windows/web layout · 7 sidebar sections, 18 destinations × 4 widths, no page errors')
} catch (e) {
  console.error('UI errors', errors)
  if (page) await page.screenshot({ path: '.build/failed.png' })
  throw e
} finally {
  await browser?.close()
  child.kill()
  rmSync(home, { recursive: true, force: true })
}

// Exercise the separate Mac shell with a synthetic bridge and intercepted requests.
await import('./mac-account-layout.mjs')
