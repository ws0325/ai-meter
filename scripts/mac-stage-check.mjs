// Run with node scripts/mac-stage-check.mjs. No profiles or account connections.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { build } from 'vite'

const entry = `
  import { createElement } from 'react'
  import { createRoot } from 'react-dom/client'
  import { flushSync } from 'react-dom'
  import './src/style.css'
  import './src/mac/mac.css'
  import './src/mac/welcome.css'
  import { WelcomeStage } from './src/mac/welcomeStage'
  import { applyLanguage } from './src/i18n'
  const root = createRoot(document.querySelector('main'))
  const now = Date.UTC(2026,1,1)
  const v = { now, ctx:{clock:()=> '19:41:00'}, today:'2026-02-01', state:{expenses:[],accounts:{},prefs:{zone:'UTC'}} }
  const props = {v, hasNotch:true, paused:false, step:0, tools:['claude','codex']}
  applyLanguage('zh-Hans')
  window.paint = change => flushSync(() => root.render(createElement(WelcomeStage, Object.assign(props,change))))
  window.failed = () => {
    v.state.accounts.claude = {linked:true,verified:false,windows:[]}
    window.paint({})
  }
  window.link = (id,platform,percent) => {
    v.state.accounts[id] = {linked:true,verified:true,windows:[
      {name:platform,platform,origin:'账号',percent,minutes:300,reset:now+99999},
      {name:platform,platform,origin:'账号',percent:99,minutes:10080,reset:now-1}]}
    window.paint({})
  }
  window.paint({})
`
const [bundle] = await build({
  logLevel: 'error',
  define: { 'process.env.NODE_ENV': '"production"' },

  plugins: [
    {
      name: 'stage-fixture',
      load(id) {
        if (id.endsWith('/stage-fixture.jsx')) return entry
      },
      resolveId(id) {
        if (id.endsWith('stage-fixture.jsx')) return process.cwd() + '/stage-fixture.jsx'
      },
    },
  ],
  build: {
    write: false,
    rolldownOptions: { output: { codeSplitting: false } },
    lib: { entry: 'stage-fixture.jsx', formats: ['iife'], name: 'Stage' },
  },
})
const files = new Map(bundle.output.map((item) => [item.fileName, item.source ?? item.code]))
const find = (ext) => [...files.keys()].find((f) => f.endsWith(ext))

// Seek actual CSS transitions in the rendered stage. Sampling on the animation
// timeline avoids missing a bad frame on slower CI machines.
async function sampleFrames(stage) {
  return stage.evaluate((el) => {
    const plate = el.querySelector('.m-tour-plate')
    const readings = el.querySelector('.m-tour-readings')
    const icons = [...el.querySelectorAll('.m-tour-wing .logo')]
    const labels = [...el.querySelectorAll('.m-tour-speed, .m-tour-percent')]
    const issues = []
    let frames = 0
    const transitions = () => el.getAnimations({ subtree: true })
    for (const a of transitions()) a.finish()
    for (const phase of ['hover', 'open', 'idle']) {
      el.dataset.phase = phase
      const animations = transitions()
      if (phase === 'idle') {
        const fade = animations.find(
          (a) => a.effect.target === readings && a.transitionProperty === 'opacity',
        )
        if (fade?.effect.getTiming().duration !== 80) issues.push([phase, 'expected 80 ms fade'])
      }
      animations.forEach((a) => a.pause())
      for (let ms = 0; ms <= (phase === 'hover' ? 900 : 450); ms += 50) {
        animations.forEach((a) => {
          a.currentTime = ms
        })
        const shell = plate.getBoundingClientRect()
        const opacity = Number(getComputedStyle(readings).opacity)
        frames++
        if (phase === 'open' && ms >= 400 && opacity !== 1) issues.push([phase, ms, 'panel hidden'])
        if (
          phase === 'hover' &&
          ms >= 450 &&
          labels.some((label) => Number(getComputedStyle(label).opacity) !== 1)
        )
          issues.push([phase, ms, 'wing text hidden'])
        if (opacity > 0) {
          for (const row of readings.children) {
            const box = row.getBoundingClientRect()
            if (
              box.left < shell.left - 0.5 ||
              box.right > shell.right + 0.5 ||
              box.top < shell.top - 0.5 ||
              box.bottom > shell.bottom + 0.5
            )
              issues.push([phase, ms, 'quota outside plate'])
          }
        }
        if (phase === 'idle' && ms >= 100 && opacity > 0) issues.push([phase, ms, 'fade longer than 80 ms'])
        for (const label of labels) {
          if (Number(getComputedStyle(label).opacity) === 0) continue
          const text = document.createRange()
          text.selectNodeContents(label)
          const box = text.getBoundingClientRect()
          for (const icon of icons) {
            if (!Number(getComputedStyle(icon.closest('.m-tour-wing')).opacity)) continue
            const mark = icon.getBoundingClientRect()
            if (
              box.left < mark.right &&
              mark.left < box.right &&
              box.top < mark.bottom &&
              mark.top < box.bottom
            )
              issues.push([phase, ms, 'icon crosses ' + label.textContent])
          }
        }
      }
      for (const a of animations) a.finish()
    }
    return { issues, frames }
  })
}

const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage({ reducedMotion: 'no-preference' })
  page.setDefaultTimeout(5000)
  page.on('pageerror', (error) => console.error(error.message))
  await page.route('**/*', (route) => route.abort())
  const origin = 'http://127.0.0.1:12345/'
  await page.route(origin, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><html data-platform="mac" data-theme="dark"><main style="width:640px"></main></html>',
    }),
  )
  await page.goto(origin)
  await page.addStyleTag({ content: files.get(find('.css')) })
  await page.addScriptTag({ content: files.get(find('.js')), type: 'module' })
  const stage = page.locator('.m-tour-stage')
  const paint = (change) => page.evaluate((change) => window.paint(change), change)
  const phase = (value) => page.locator('.m-tour-stage[data-phase="' + value + '"]').waitFor()
  const checkFrames = async () => {
    const problems = []
    for (const hasNotch of [true, false]) {
      await paint({ step: 2, paused: true, hasNotch })
      const { issues, frames } = await sampleFrames(stage)
      assert.equal(frames, 39)
      if (issues.length) problems.push({ hasNotch, issues })
    }
    assert.deepEqual(problems, [])
    await paint({ step: 1, hasNotch: true, paused: false })
  }
  const island = await page.waitForSelector('.m-tour-island')
  assert.equal((await stage.boundingBox()).height, 196)
  await paint({ step: 1 })
  await phase('open')
  assert.ok(await island.evaluate((el) => el === document.querySelector('.m-tour-island')))
  assert.equal(await page.locator('.m-tour-example').textContent(), '示例')
  await page.evaluate(() => window.failed())
  assert.equal(
    await page.locator('.m-tour-example').count(),
    1,
    'Failure to verify should leave examples visible',
  )
  await checkFrames()
  await page.evaluate(() => window.link('gemini', 'Gemini · Antigravity', 86))
  assert.equal(await page.locator('.m-tour-example').count(), 0)
  const row = page.locator('.m-tour-quota-row')
  assert.equal(await row.count(), 1)
  assert.match(await row.textContent(), /86%/)
  assert.doesNotMatch(await row.textContent(), /99%/)
  await checkFrames()
  await page.evaluate(() => {
    window.link('claude', 'Claude Code', 27)
    window.link('codex', 'Codex', 55)
  })
  assert.equal(await row.count(), 3)
  await checkFrames()
  console.log('234 transition frames at 50 ms intervals: 1, 2 and 3 rows, with and without notch')
  await paint({ step: 2, paused: true })
  await phase('point')
  await page.waitForTimeout(820)
  assert.equal(await stage.getAttribute('data-phase'), 'point')
  await paint({ paused: false })
  const started = performance.now()
  for (let i = 0; i < 2; i++) {
    await phase('hover')
    assert.ok(
      await stage.evaluate((el) => {
        const range = document.createRange()
        range.selectNodeContents(el.querySelector('.m-tour-percent'))
        return (
          el.querySelector('.m-tour-pointer').getBoundingClientRect().top >
          range.getBoundingClientRect().bottom
        )
      }),
      'Pointer overlaps the demo percentage',
    )
    await phase('open')
  }
  await phase('idle')
  assert.ok(performance.now() - started >= 7200, 'The two demos must play in full, including both 1.4s holds')
  await page.waitForTimeout(500)
  await paint({ tools: ['codex', 'claude'] })
  assert.equal(
    await stage.getAttribute('data-phase'),
    'idle',
    'Swapping after both demos must leave the island closed',
  )
  await paint({ tools: ['claude', 'codex'] })
  await page.locator('.m-tour-replay').press('Enter')
  await phase('point')
  await phase('open')
  await paint({ tools: ['codex', 'claude'] })
  assert.equal(
    await stage.getAttribute('data-phase'),
    'hover',
    'Editing tools must show the icons even during an open panel demo',
  )
  assert.equal(
    await stage.evaluate(
      (el) =>
        el
          .getAnimations({ subtree: true })
          .filter(
            (a) => a.effect.target.classList.contains('m-tour-wing') && a.effect.getTiming().duration === 260,
          ).length,
    ),
    2,
    'Both tools must cross the island together',
  )
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await phase('hover')
  await paint({ hasNotch: false, tools: ['codex', 'claude'] })
  assert.equal(await stage.getAttribute('data-notch'), 'false')
  await page.waitForTimeout(980)
  assert.equal(await stage.getAttribute('data-phase'), 'hover')
  assert.equal(await stage.evaluate((el) => el.getAnimations({ subtree: true }).length), 0)
  for (const width of [640, 508, 333, 240]) {
    await page.locator('main').evaluate((el, width) => (el.style.width = width + 'px'), width)
    for (const hasNotch of [true, false]) {
      await paint({ hasNotch })
      assert.ok(
        await stage.evaluate((el) => {
          const items = [
            '[data-side="0"] .logo',
            '.m-tour-speed',
            '.m-tour-percent',
            '[data-side="1"] .logo',
          ].map((sel) => {
            const item = el.querySelector(sel)
            if (item.classList.contains('logo')) return item.getBoundingClientRect()
            const range = document.createRange()
            range.selectNodeContents(item)
            return range.getBoundingClientRect()
          })
          const panel = el.querySelector('.m-tour-plate').getBoundingClientRect()
          return items.every(
            (item, index) =>
              item.left >= panel.left &&
              item.right <= panel.right &&
              (!index || item.left >= items[index - 1].right + 3),
          )
        }),
        'The demo must fit at ' + width + 'pt, notch=' + hasNotch,
      )
      assert.ok(
        await stage.evaluate((el) => {
          const panel = el.querySelector('.m-tour-plate').getBoundingClientRect()
          return [...el.querySelector('.m-tour-menubar').children].every((item) => {
            const bounds = item.getBoundingClientRect()
            return (
              !bounds.width ||
              getComputedStyle(item).visibility === 'hidden' ||
              bounds.left >= panel.right ||
              bounds.right <= panel.left
            )
          })
        }),
        'Menu labels must stay outside the island at ' + width + 'pt',
      )
    }
  }
  console.log(
    'Mac onboarding stage: shared island, sample/real quotas, pause, two cycles, keyboard replay, reduced motion OK',
  )
} finally {
  await browser.close()
}
