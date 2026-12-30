/** Headless checks for the interactive landing page, with no account or network access. */
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { chromium } from 'playwright'

const browser = await chromium.launch(existsSync(chromium.executablePath()) ? {} : {channel: 'chrome'})
const errors = []
try {
  const page = await browser.newPage({viewport: {width: 1440, height: 940}, acceptDownloads: false})
  page.on('pageerror', error => errors.push(error.message))
  await page.route(/^https?:/, route => {
    errors.push('Unexpected network request ' + route.request().url())
    return route.abort()
  })
  await page.goto(new URL('index.html', import.meta.url).href)
  assert.ok(await page.locator('#peek .qw-trigger').count(), 'The notch must be a live control, not a screenshot')
  assert.ok(await page.locator('#mascot canvas').count(), 'A responsive brand character must be present')
  const trigger = page.locator('#peek .qw-trigger')
  await trigger.hover()
  await page.waitForSelector('#peek[data-state="preview"]')
  await trigger.click()
  await page.waitForSelector('#peek[data-state="open"]')
  for (const tab of ['usage','sessions','quota']) {
    await page.locator('#peek button[data-view="'+tab+'"]').click()
    assert.equal(await page.locator('#peek').getAttribute('data-view'),tab)
  }
  await page.keyboard.press('Escape')
  await page.waitForSelector('#peek[data-state="closed"]',{state:'attached'})
  await page.locator('#try').click()
  await page.waitForSelector('#peek[data-state="open"]')
  await page.keyboard.press('Escape')
  for (const id of ['reset-demo','ledger-demo']) {
    assert.ok(await page.locator('#'+id+' button').count(),id+' needs live controls')
  }
  assert.deepEqual(errors, [])
  console.log('Notch, mascot, preview → open → tabs → Escape, interactive reset and ledger OK')
} finally { await browser.close() }
