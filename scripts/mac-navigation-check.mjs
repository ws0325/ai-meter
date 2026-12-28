// Runs inside the isolated Mac bridge fixture, never with the installed profile.
import assert from 'node:assert/strict'

export async function checkMacNavigation(page, locale) {
  const send = (key, value = '') =>
    page.evaluate((detail) => window.dispatchEvent(new CustomEvent('argus-native', { detail })), {
      key,
      value,
    })
  const wait = (route) => page.waitForFunction((id) => window.snapshot.route === id, route, { timeout: 3500 })
  const go = async (id) => {
    await send('goto', id)
    await wait(id)
  }
  await page.setViewportSize({ width: 540, height: 560 })
  await go('prices')
  const control = page.locator('.m-price-tabs .m-seg button')
  assert.equal(await control.count(), 2, 'Both price tabs must be accessible inside Spending')
  assert.equal(await control.first().getAttribute('aria-pressed'), 'true')
  await control.last().click()
  await wait('rates')
  assert.equal(await control.last().getAttribute('aria-pressed'), 'true')
  await send('back')
  await wait('prices')
  await send('forward')
  await wait('rates')
  await go('0')
  assert.equal(
    await page.locator('.m-usage + .m-detail + .m-rhythm').count(),
    1,
    'One overview, details, activity',
  )
  await send('focusActivity')
  await page.waitForFunction(() => document.activeElement?.closest('.m-rhythm') != null, null, {
    timeout: 2000,
  })
  assert.ok(
    await page
      .locator('.m-rhythm button')
      .first()
      .evaluate((el) => el.getBoundingClientRect().bottom <= innerHeight),
  )
  const scroll = (y) =>
    page.evaluate((value) => {
      window.scrollTo(0, value)
      return scrollY
    }, y)
  const checkScroll = async (route, position) => {
    await wait(route)
    await page.waitForFunction((y) => Math.abs(scrollY - y) <= 1, position, { timeout: 3000 })
  }
  const y = await scroll(240)
  assert.equal(y, 240)
  await go('1')
  assert.ok(await page.locator('.m-detail').evaluate((node) => node.getBoundingClientRect().top <= 64))
  await scroll(0)
  await send('focusDetails', '1')
  assert.ok(await page.locator('.m-detail').evaluate((node) => node.getBoundingClientRect().top <= 64))
  const detailsY = await scroll(420)
  await go('sync')
  await send('back')
  await checkScroll('1', detailsY)
  await send('back')
  await checkScroll('0', y)
  await send('forward')
  await checkScroll('1', detailsY)
  for (const id of ['2', '3', '6']) {
    await go(id)
    assert.equal(await page.locator('.m-usage + .m-detail + .m-rhythm').count(), 1, locale + ' ' + id)
  }
  await go('0')
  assert.equal(await page.evaluate(() => scrollY), 0)
  await page.locator('.m-detail .m-tools .m-btn').first().click()
  const vendor = page.locator('#usage-filters .m-other button').first()
  await vendor.click()
  await wait('2')
  await go('0')
  assert.equal(
    await page.locator('.m-detail .m-tools .m-seg button').first().getAttribute('aria-pressed'),
    'true',
    'Opening Overview starts with models even after visiting a vendor grouping',
  )
  await send('back')
  await wait('2')
  assert.equal(await vendor.getAttribute('aria-pressed'), 'true', 'Back restores the vendor grouping')
  await page.locator('.m-detail .m-tools .m-btn').first().click()
  await go('prices')
  assert.ok(
    await page
      .locator('main .scroll')
      .first()
      .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    locale + ' compact pricing must expose the last column without horizontal scrolling',
  )
}
