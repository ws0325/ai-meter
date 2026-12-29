import { chromium } from 'playwright'
import { DatabaseSync, backup } from 'node:sqlite'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir, homedir } from 'node:os'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
const dir = mkdtempSync(join(tmpdir(), 'argus-ai-usage-preview-'))
const db = new DatabaseSync(
  ['Argus AI Usage', 'AI Meter']
    .map((name) => join(homedir(), 'Library/Application Support', name, 'usage.sqlite'))
    .find((file) => existsSync(file)) || '',
  {
    readOnly: true,
  },
)
await backup(db, join(dir, 'usage.sqlite'))
db.close()
const clone = new DatabaseSync(join(dir, 'usage.sqlite'))
clone.exec("DELETE FROM kv WHERE k LIKE 'src:%' OR k='deviceSync'")
clone.exec("INSERT OR REPLACE INTO kv(k,v) VALUES ('quotaMinutes','0')")
clone.close()
const child = spawn(process.execPath, ['dist/server.mjs'], {
  env: { ...process.env, ARGUS_OFFLINE_PRICES: '1', AI_METER_HOME: dir },
  stdio: ['ignore', 'pipe', 'inherit'],
})
const url = String((await once(child.stdout, 'data'))[0]).trim()
let browser
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true })
  const page = await browser.newPage()
  page.on('pageerror', (e) => console.log('error', e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') console.log(m.text().slice(0, 130))
  })
  await page.goto(url)
  await page.locator('.content').waitFor({ timeout: 8000 })
  for (const pageID of (process.argv[2] || '0').split(',')) {
    await page.setViewportSize({ width: 1400, height: 940 })
    if (pageID === 'claude') {
      await page.keyboard.press('Control+1')
      await page.getByLabel('筛选平台').selectOption('Claude Code')
      await page.locator('.anchor button').first().click()
      await page.locator('.popover').getByText('本月', { exact: true }).click()
      console.log('Claude monthly equivalent', await page.locator('.kpi.equivalent .kvalue').innerText())
    } else if (pageID.startsWith('dark')) {
      await page.locator('html[data-theme="dark"]').waitFor()
    } else if (/^[0-7]$/.test(pageID)) {
      // Script arguments use the original page ids. Shortcuts now select sections.
      const key = [1, 4, 4, 4, 5, 2, 4, 8][Number(pageID)]
      await page.keyboard.press('Control+' + key)
      if (key === 4) await page.locator('.page-choice[data-page="' + pageID + '"]').click()
      await page.locator('main[data-page="' + pageID + '"]').waitFor()
    } else {
      await page.evaluate(
        (pane) => window.dispatchEvent(new CustomEvent('meter-restore', { detail: { pane } })),
        pageID,
      )
      await page.locator('main[data-settings="' + pageID + '"]').waitFor()
    }
    for (const w of (process.argv[3] || '1400').split(',')) {
      await page.setViewportSize({ width: +w, height: w === '1400' ? 960 : 900 })
      await page.waitForTimeout(350)
      console.log(
        pageID,
        w,
        await page.evaluate(() => ({
          overflow: document.querySelector('main').scrollWidth - document.querySelector('main').clientWidth,
          logos: document.images.length,
        })),
      )
      await page.screenshot({ path: '.build/p' + pageID + '-' + w + '.png' })
    }
  }
} finally {
  child.kill()
  await browser?.close()
  rmSync(dir, { recursive: true, force: true })
}
