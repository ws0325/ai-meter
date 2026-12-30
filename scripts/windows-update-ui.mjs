// Exercise the real React dialog and WebView2 message bridge without downloading or launching an installer.
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { readFileSync } from 'node:fs'
import { compileLayout } from './dashboardLayout.ts'
import { chromium } from 'playwright'
const geminiIcon =
  'data:image/svg+xml;base64,' +
  readFileSync('node_modules/@lobehub/icons-static-svg/icons/gemini-color.svg', 'base64')
const bundle = await build({
  bundle: true,
  // Shared components import CSS. Give both outputs names even with write:false.
  outdir: '.build/windows-update-ui',
  loader: { '.svg': 'dataurl' },
  plugins: [
    {
      name: 'dashboard',
      setup(b) {
        b.onLoad({ filter: /\.oui$/ }, ({ path }) => ({
          contents: JSON.stringify(compileLayout(readFileSync(path, 'utf8'))),
          loader: 'json',
        }))
      },
    },
  ],
  write: false,
  jsx: 'automatic',
  define: { 'import.meta.glob': 'testIcons' },
  banner: { js: `const testIcons = () => ({'icons/gemini-color.svg':${JSON.stringify(geminiIcon)}});` },
  stdin: {
    loader: 'tsx',
    resolveDir: process.cwd(),
    contents: `
      import { createRoot } from 'react-dom/client'
      import { WindowsUpdate } from './src/windowsUpdate'
      import { WindowsQuit } from './src/sidebar'
      import { AccountSlot, AccountSettings, AccountOverview } from './src/accounts'
      import { onOneReset, windowsRequest } from './src/windows'
      window.onOneReset = onOneReset
      import { applyLanguage } from './src/i18n'
      window.updateLocale = applyLanguage
      import { Logo, windowLabel } from './src/ui'
      import { General } from './src/preferences'
      import { useAccent } from './src/accent'
      const v = {state:{prefs:{theme:'light',zone:'UTC'}, language:'zh-Hans',os:'Windows'}}
      const root = createRoot(document.querySelector('main'))
      const now = Date.now()
      const view = state => ({
        ...v, now, act: windowsRequest, refresh: async()=>{}, notify:console.warn, go: (...where)=>window.openedPage=where,
        ctx:{when:ms=>new Date(ms).toISOString().replace('T',' ')},
        state: {...v.state, prefs:{...v.state.prefs,threshold:85},quotaDisplay:'used',device:'this',
          events:[{source:'claude',device:'this',total:135},{source:'claude',device:'elsewhere',total:200}],
          sources:[{key:'claude',enabled:true,exists:true}],windows:[],...state}
      })
      window.openClient = (provider, state) => root.render(<AccountSlot key={provider} provider={provider} v={view(state)} />)
      window.openGemini = (mode, language='en', quotaDisplay='used') => {
        applyLanguage(language)
        const name='Gemini · Antigravity'
        const at=Date.UTC(2026,1,12,8)
        const common={platform:name,name,origin:'账号',at}
        const windows=[
          {...common,id:'gemini-weekly',minutes:10080,percent:73,reset:at+89*3600000},
          {...common,id:'gemini-5h',minutes:300,percent:45,reset:mode==='expired'?at:at+2*3600000},
          {...common,id:'old-model',platform:'Gemini CLI',name:'old-model',minutes:0,percent:99,reset:at+7200000},
        ]
        window.expectedLabels=[windowLabel(300),windowLabel(10080)]
        const gemini={linked:true, verified:mode!=='unverified', checked:at, windows, message:'test unavailable'}
        const v = view({quotaDisplay,accounts:mode==='off'?{}:{gemini},
          sources:[{key:'gemini',enabled:true,exists:true}],
          events:[{source:'gemini',device:'this',total:321},{source:'gemini',device:'other',total:987}]})
        v.now=at
        v.today=new Date(at).toISOString().slice(0,10)
        v.all=[{platform:'Gemini CLI',day:v.today,total:321}]
        v.ctx.clock=ms=>new Date(ms).toISOString().slice(11,16)
        root.render(<>
          <section className="current-quotas">
            <AccountOverview v={v} open={()=>v.go(7,'accounts')} today={()=>{}}/>
          </section>
          <div className="account-panel"><div className="quota-grid"><AccountSlot v={v} provider="gemini"/></div></div>
        </>)
      }
      window.openAccounts = (language='zh-Hans')=>{
        applyLanguage(language)
        root.render(<AccountSettings v={view({
          claudeAuth:{state:'signedIn',method:'claude.ai',plan:'max'},
          accounts:{
            claude:{linked:true,verified:false,windows:[],message:'Claude 无法连接额度服务，请检查网络或代理后重试'},
            codex:{linked:true,verified:true,checked:now,windows:[{id:'one',name:'Codex',plan:'plus',platform:'Codex',origin:'账号',percent:27,minutes:300,at:now,reset:now+7200000}]}
          }
        })}/>)
      }
      window.profileTest=(multi,provider='codex')=>{
        applyLanguage('zh-Hans')
        const reading={linked:true,verified:true,checked:now,windows:[{id:'m1',name:'Codex',platform:'Codex',origin:'账号',minutes:300,at:now,percent:15,reset:now+7200000}]}
        const slots=[{id:'default',isSystem:true,label:'默认账号',primary:true,reading}]
        if(multi) slots.push({id:'abcdef123456',label:'模拟工作',reading:{...reading,
          message:'Codex 额度已更新', windows:[{...reading.windows[0],reset:now-1}]}})
        root.render(<AccountSettings key={provider+multi} v={view({accounts:{[provider]:reading}, accountProfiles:{[provider]:{slots,summary:{availableCount:slots.length}}}})}/>)
      }
      function Settings() {
        const accent = useAccent(v.state.prefs.accentColor, async () => {}, console.error)
        return <General v={{ ...v, accent }} />
      }
      root.render(<><WindowsUpdate /><Settings/><WindowsQuit notify={console.error}/>
        <div hidden id="brand-check">{['ChatGPT','Codex','OpenAI','gpt-5.4'].map(name=><Logo key={name} name={name}/>)}</div>
      </>)
    `,
  },
})
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage({ locale: 'zh-CN' })
  page.setDefaultTimeout(3500)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route('**/*', (route) => route.fulfill({ contentType: 'text/html', body: '<main></main>' }))
  await page.goto('https://argus.invalid/')
  await page.evaluate(() => {
    let receive
    window.historyOps = []
    window.sendHostMessage = (data) => receive({ data })
    window.sendUpdate = (u) => receive({ data: 'argus:update:' + JSON.stringify(u) })
    window.chrome.webview = {
      addEventListener: (_, callback) => {
        receive = callback
      },
      postMessage: (text) => {
        const { id, op, payload } = JSON.parse(text)
        window.historyOps.push([op, payload])
        const result = { version: '1.5.4', available: true, automatic: true }
        if (op === 'windows-tools') {
          result.claude = { desktop: true, source: window.clientReady ? 'bundled' : 'none' }
          result.codex = { desktop: true, source: 'bundled' }
        }
        if (op === 'account-slot-add')
          Object.assign(result, { provider: payload.provider, slotId: 'abcdef123456' })
        if (op === 'account-slot-remove' && payload.provider === 'claude') {
          window.finishRemoval = () => receive({ data: 'argus:' + JSON.stringify({ id, result }) })
          return
        }
        if (op === 'windows-rescan') window.clientReady = true
        if (op === 'update-check') result.checking = true
        if (op === 'update-toggle') result.automatic = payload.automatic
        if (op === 'update-download')
          Object.assign(result, { next: payload.version, downloading: true, progress: 32 })
        receive({ data: 'argus:' + JSON.stringify({ id, result }) })
      },
    }
  })
  for (const file of bundle.outputFiles.filter((file) => file.path.endsWith('.css')))
    await page.addStyleTag({ content: file.text })
  await page.addScriptTag({ content: bundle.outputFiles.find((file) => file.path.endsWith('.js')).text })
  const navigations = await page.evaluate(() => {
    const clicks = []
    const send = () => window.sendHostMessage('argus:one-reset')
    send()
    send()
    const stop = window.onOneReset(() => clicks.push('first'))
    window.sendHostMessage('argus:one-reset:invalid')
    send()
    stop()
    send()
    const stopNext = window.onOneReset(() => clicks.push('next'))
    const stopLast = window.onOneReset(() => clicks.push('last'))
    stopNext()
    send()
    stopLast()
    return clicks
  })
  assert.deepEqual(navigations, ['first', 'first', 'next', 'last'])
  console.log('One Reset bridge ✓ pending clicks, immediate navigation, cleanup and remount')
  const click = (name) => page.getByRole('button', { name, exact: true }).click()
  const status = (state) =>
    page.evaluate(
      (u) => window.sendUpdate({ version: '1.5.4', available: true, automatic: true, ...u }),
      state,
    )
  const check = (t) => page.getByText(t, { exact: true }).waitFor()
  const next = '1.5.5'
  await page.waitForFunction(() => window.historyOps.length === 1)
  assert.equal(await page.locator('input[name=accentColor]').count(), 6)
  const marks = await page.locator('#brand-check .logo.blossom img').evaluateAll((items) =>
    Promise.all(
      items.map(async (item) => {
        await item.decode()
        if (item.naturalWidth !== 716 || item.naturalHeight !== 716) throw Error('Invalid Blossom artboard')
        return item.src
      }),
    ),
  )
  assert.equal(marks.length, 4)
  assert.equal(new Set(marks).size, 1)
  assert.match(marks[0], /data:image\/svg\+xml/)
  for (const file of ['style', 'preferences', 'dashboard', 'windows-accounts']) {
    await page.addStyleTag({ content: readFileSync('src/' + file + '.css', 'utf8') })
  }
  await page.evaluate(() => {
    document.documentElement.dataset.platform = 'windows'
    document.querySelector('button').focus()
  })
  const card = page.locator('.update-notice')
  await status({ checked: true })
  assert.equal(await card.count(), 0)
  await status({ next, checkedAt: 123 })
  await check('发现新版本 1.5.5')
  assert.equal(await page.locator('dialog[open]').count(), 0)
  assert.ok(await page.evaluate(() => document.activeElement === document.querySelector('button')))
  for (const [index, lang] of ['en', 'ja', 'ko', 'zh-Hans'].entries()) {
    const width = [1080, 760, 420, 360][index]
    await page.setViewportSize({ width, height: 640 })
    await page.evaluate((language) => window.updateLocale(language), lang)
    await status({ next, checkedAt: 123 })
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
    const box = await card.boundingBox()
    assert.ok(
      box && Math.abs(width - box.x - box.width - 20) <= 1 && Math.abs(640 - box.y - box.height - 20) <= 1,
    )
    assert.equal(await card.evaluate((el) => el.scrollWidth > el.clientWidth + 1), false)
    if (process.env.ARGUS_UPDATE_SHOTS)
      await page.screenshot({ path: process.env.ARGUS_UPDATE_SHOTS + '/windows-' + lang + '.png' })
  }
  await page.setViewportSize({ width: 1280, height: 840 })
  await click('关闭更新提醒')
  await status({ next, checkedAt: 123 })
  assert.equal(await card.count(), 0)
  await status({ next, checkedAt: 86400123 })
  await check('发现新版本 1.5.5')
  assert.equal(await page.locator('[data-update-install]').count(), 0)
  assert.equal(await page.evaluate(() => window.historyOps.length), 1)
  await click('立即更新')
  await check('32%')
  await status({ next, failed: true })
  await check('下载失败，请重试')
  await click('立即更新')
  await click('后台下载')
  await status({ next, ready: true })
  await check('版本 1.5.5 已下载并通过校验')
  await page.evaluate(() => (document.querySelector('main').dataset.draft = '1'))
  await click('立即重启')
  await check('有未保存的编辑，立即重启会丢失这些更改。')
  await click('稍后')
  await click('退出 QuotaWink')
  await check('退出会丢失未保存的更改。')
  await click('继续编辑')
  assert.equal(await page.evaluate(() => window.historyOps.some(([op]) => op === 'app-quit')), false)
  await click('退出 QuotaWink')
  await click('放弃更改并退出')
  await status({ checked: true })
  await page.locator('button.pref-jump').filter({ hasText: '软件更新' }).click()
  await check('正在检查更新…')
  await status({ checked: true })
  await check('已是最新版本')
  await page.getByLabel('自动检查更新').uncheck()
  await status({ next, ready: true, open: true })
  await click('立即重启')
  await click('放弃更改并重启')
  await check('正在安装，完成后将自动重新打开。')
  assert.deepEqual(await page.evaluate(() => window.historyOps), [
    ['update-state', {}],
    ['update-download', { version: next }],
    ['update-download', { version: next }],
    ['app-quit', {}],
    ['update-check', {}],
    ['update-toggle', { automatic: false }],
    ['update-install', { version: next }],
  ])
  await page.evaluate(() => {
    document.documentElement.dataset.platform = 'windows'
    document.querySelector('main').className = 'app in-settings'
    document.querySelector('main').style.cssText =
      'display:block; padding:16px; width:100%; min-width:0; height:auto;'
    window.historyOps = []
    window.openClient('claude')
  })
  await check('已检测到桌面应用 · 暂未找到额度查询工具')
  await check('135 Token · 1 条记录')
  await page.getByTitle('管理数据源').click()
  assert.deepEqual(await page.evaluate(() => window.openedPage), [7, 'sources'])
  assert.equal(await page.getByRole('link', { name: '安装官方命令行' }).count(), 0)
  await click('重新检测')
  await check('已找到桌面版内置工具')
  await page.evaluate(() =>
    window.openClient('claude', { events: [], claudeAuth: { state: 'signedIn', method: 'claude.ai' } }),
  )
  await check('已找到目录，暂无用量记录')
  await check('已登录 · 未更新')
  assert.equal(await page.getByText('本机用量已接入', { exact: false }).count(), 0)
  await click('刷新')
  await page.evaluate(() => window.openClient('codex'))
  await click('登录 Codex')
  await check('我已完成登录')
  await page.evaluate(() => window.dispatchEvent(new Event('meter-active')))
  await page.waitForFunction(() =>
    window.historyOps.some(([op, p]) => op === 'account-check' && p.provider === 'codex'),
  )
  assert.deepEqual(await page.evaluate(() => window.historyOps.filter(([op]) => op !== 'windows-tools')), [
    ['windows-rescan', { provider: 'claude' }],
    ['account-check', { provider: 'claude', disconnect: false }],
    ['windows-login', { provider: 'codex' }],
    ['account-check', { provider: 'codex', disconnect: false, afterLogin: true }],
  ])
  await page.evaluate(() => window.openAccounts())
  await check('已更新')
  await check('已登录 · 未更新')
  await check('Claude 无法连接额度服务，请检查网络或代理后重试')
  assert.equal(await page.getByRole('meter').count(), 1)
  assert.equal(await page.getByRole('meter').getAttribute('aria-valuenow'), '27')
  for (const [width, theme, language] of [
    [1120, 'light', 'zh-Hans'],
    [890, 'dark', 'en'],
    [660, 'light', 'ja'],
    [370, 'dark', 'ko'],
  ]) {
    await page.setViewportSize({ width, height: 850 })
    await page.evaluate(
      ([theme, language]) => {
        document.documentElement.dataset.theme = theme
        window.openAccounts(language)
      },
      [theme, language],
    )
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
    assert.equal(await page.locator('.win-account').count(), 2)
    assert.equal(
      await page
        .locator('.win-account')
        .evaluateAll((cards) => cards.some((c) => c.scrollWidth > c.clientWidth + 1)),
      false,
      'Overflow in ' + language,
    )
  }
  await page.evaluate(() => window.profileTest(false))
  await click('添加账号')
  await page.getByLabel('账号备注', { exact: true }).fill('模拟工作')
  await page.getByRole('dialog', {name:'添加账号'}).getByRole('button',{name:'前往登录'}).click()
  await page.waitForFunction(() => window.historyOps.some(([op, p]) => op === 'windows-login' && p.slotId))
  assert.deepEqual(
    await page.evaluate(() => window.historyOps.filter(([op, p]) => op === 'windows-login' && p.slotId)),
    [['windows-login', { provider: 'codex', slotId: 'abcdef123456' }]],
  )
  await page.evaluate(() => window.profileTest(true))
  await check('模拟工作')
  await check('已到重置时间，请刷新')
  assert.equal(await page.locator('.wa-profile').last().locator('small').count(), 0)
  await click('设为默认')
  await page.waitForFunction(() =>
    window.historyOps.some(([op, p]) => op === 'account-slot-primary' && p.slotId === 'abcdef123456'),
  )
  assert.equal(await page.locator('.account-panel').evaluate((c) => c.scrollWidth > c.clientWidth + 1), false)
  await page.evaluate(() => window.profileTest(true, 'claude'))
  await page.waitForFunction(() => document.querySelector('.account-panel')?.innerText.includes('Claude'))
  const claudeProfile = page.locator('.wa-profile').last()
  const remove = claudeProfile.getByRole('button', { name: '移除账号', exact: true })
  await remove.click()
  await remove.click()
  await page.waitForFunction(() => !!window.finishRemoval)
  const busy = claudeProfile.getByRole('button', { name: '移除中…', exact: true })
  assert.ok(await busy.isDisabled())
  await busy.evaluate((b) => b.click())
  assert.deepEqual(
    await page.evaluate(() => window.historyOps.filter(([op]) => op === 'account-slot-remove')),
    [['account-slot-remove', { provider: 'claude', slotId: 'abcdef123456' }]],
  )
  await page.evaluate(() => window.finishRemoval())
  await page.evaluate(() => window.openClient('claude', { os: 'Mac' }))
  await page.locator('.quota-account[data-provider=claude]').waitFor()
  assert.equal(await page.locator('.win-account').count(), 0)
  console.log('Windows desktop-only UI ✓ local usage, recheck, hidden optional CLI install, sign-in handoff')

  // The real components use the in-memory WebView bridge above. No account,
  // desktop client, browser sign-in or network access is required.
  await page.addStyleTag({ content: readFileSync('src/desktop.css', 'utf8') })
  await page.evaluate(() => {
    window.historyOps = []
    window.openGemini('off')
  })
  const gemini = page.locator('.gemini-account')
  const overview = page.locator('.overview-account[data-provider="gemini"]')
  const windows = gemini.locator('.gemini-quota')
  const guide = 'https://antigravity.google/docs/cli/commands/usage/'
  await gemini.waitFor()
  assert.equal(await gemini.getByRole('meter').count(), 0)
  for (const card of [gemini, overview]) {
    assert.match(await card.innerText(), /Antigravity/)
    assert.doesNotMatch(await card.innerText(), /Gemini CLI|321|987/)
    assert.equal(await card.locator('img.logo').getAttribute('src'), geminiIcon)
  }
  await gemini.locator('a[href="' + guide + '"]').click()
  await gemini.locator('.tools .primary').click()
  await page.evaluate(() => window.openGemini('active'))
  await windows.first().waitFor()
  assert.equal(await windows.count(), 2)
  const labels = await page.evaluate(() => window.expectedLabels)
  assert.deepEqual(await windows.locator('strong').allTextContents(), labels)
  assert.deepEqual(await overview.locator('.dial-copy strong').allTextContents(), labels)
  assert.match(await windows.nth(0).innerText(), /02\/12 10:00/)
  assert.match(await windows.nth(1).innerText(), /02\/16 01:00/)
  const meterValues = (card) =>
    card.getByRole('meter').evaluateAll((items) => items.map((i) => i.getAttribute('aria-valuenow')))
  for (const card of [gemini, overview]) assert.deepEqual(await meterValues(card), ['45', '73'])
  await gemini.locator('.tools .btn').click()
  await gemini.locator('.disconnect').click()
  assert.deepEqual(await page.evaluate(() => window.historyOps), [
    ['external-link', { url: guide }],
    ['account-check', { provider: 'gemini', disconnect: false }],
    ['account-check', { provider: 'gemini', disconnect: false }],
    ['account-check', { provider: 'gemini', disconnect: true }],
  ])
  for (const width of [1440, 1100, 800, 366]) {
    await page.setViewportSize({ width, height: 850 })
    for (const language of ['zh-Hans', 'en', 'ja', 'ko']) {
      await page.evaluate((lang) => window.openGemini('active', lang, 'remaining'), language)
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
      for (const card of [gemini, overview]) assert.deepEqual(await meterValues(card), ['55', '27'])
      const overflow = await page
        .locator('.gemini-account, .gemini-quota, .overview-account[data-provider="gemini"]')
        .evaluateAll((rows) => rows.some((r) => r.scrollWidth > r.clientWidth + 1))
      assert.equal(overflow, false, 'Gemini overflow at ' + width + ' in ' + language)
    }
  }
  await page.evaluate(() => window.openGemini('expired'))
  await windows.nth(1).waitFor({ state: 'detached' })
  for (const card of [gemini, overview]) assert.deepEqual(await meterValues(card), ['73'])
  await page.evaluate(() => window.openGemini('unverified'))
  await windows.first().waitFor({ state: 'detached' })
  assert.equal(
    await overview.getByRole('meter').count(),
    0,
    'unverified cached quotas must not appear current',
  )
  console.log(
    'Antigravity UI ✓ guide, check, refresh, disconnect, 5h and weekly Gemini limits, 4 languages and 4 widths',
  )
  assert.deepEqual(errors, [])
  console.log(
    'Windows UI ✓ automatic offer, download, progress, retry, background completion, settings, draft guard, restart',
  )
} finally {
  await browser.close()
}
