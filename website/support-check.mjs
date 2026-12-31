// Run after the site build. Only the loopback preview can receive requests.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { chromium } from 'playwright'
import {
  absolute,
  checksums,
  download,
  filename,
  languages,
  windowsDownload,
  windowsChecksums,
  origin,
  release,
  repo,
} from './release.mjs'
import { preview } from './serve.mjs'
import { verifyInstallers } from './verify-links.mjs'

assert.deepEqual([...languages].sort(), ['en', 'ja', 'ko', 'zh-CN'])
assert.match(release.sha256, /^[a-f0-9]{64}$/i)
const sections = ['install', 'privacy', 'support']
const languagePrivacy = {
  'zh-CN': /本机保存你手动选择的语言.*禁用本地存储/,
  en: /browser saves only the language.*block local storage/,
  ja: /この端末に保存.*手動で選んだ言語.*ローカルストレージを無効/,
  ko: /직접 선택한 언어만 이 기기에 저장.*로컬 저장소를 차단/,
}
const pages = languages.flatMap((lang) => ['home', ...sections].map((key) => ({ key, lang })))
const variants = (key) => Object.fromEntries(languages.map((lang) => [lang, absolute(key, lang)]))
const cards = new Map()
const errors = []
const site = await preview()
const local = (path) => new URL(path, site.url).href
const localPage = (key, lang) => local(filename(key, lang) + (lang === 'zh-CN' ? '?lang=zh-CN' : ''))

async function openContext(browser, width, javaScriptEnabled) {
  const context = await browser.newContext({
    locale: 'zh-CN',
    viewport: { width, height: width === 320 ? 640 : 900 },
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
    acceptDownloads: false,
    javaScriptEnabled,
  })
  await context.route('**/*', (route) => {
    const url = route.request().url()
    if (url.startsWith(site.url)) return route.continue()
    errors.push('Blocked external request ' + url)
    return route.abort()
  })
  await context.routeWebSocket('**/*', (socket) => socket.close())
  // Mock both copy paths in the page. Never grant browser clipboard permissions.
  if (javaScriptEnabled)
    await context.addInitScript(() => {
      window.copies = []
      const stub = {
        writeText: async (text) => {
          window.copies.push(text)
        },
      }
      Object.defineProperty(navigator, 'clipboard', { value: stub })
      document.execCommand = () => false
      window.hasMock = () => navigator.clipboard === stub
    })
  const page = await context.newPage()
  page.setDefaultTimeout(6000)
  page.on('pageerror', (error) => errors.push(page.url() + ' ' + error.message))
  page.on('download', () => errors.push('Unexpected download'))
  return page
}

async function checkMeta(page, key, lang) {
  const meta = await page.evaluate(() => ({
    lang: document.documentElement.lang,
    canonical: [...document.querySelectorAll('link[rel=canonical]')].map((e) => e.href),
    links: [...document.querySelectorAll('link[rel=alternate][hreflang]')].map((e) => [e.hreflang, e.href]),
    product: document.querySelector('script[type="application/ld+json"]')?.textContent,
    tags: Object.fromEntries(
      [...document.querySelectorAll('meta[content]')].map((e) => [
        e.getAttribute('property') || e.name,
        e.content,
      ]),
    ),
  }))
  assert.equal(meta.lang, lang)
  assert.deepEqual(meta.canonical, [absolute(key, lang)])
  assert.equal(meta.links.length, languages.length + 1)
  assert.deepEqual(Object.fromEntries(meta.links), { ...variants(key), 'x-default': absolute(key, 'zh-CN') })
  const tags = meta.tags
  assert.equal(tags['og:url'], absolute(key, lang))
  const url = tags['og:image']
  assert.equal(tags['twitter:image'], url)
  assert.ok(tags['og:image:alt']?.trim())
  assert.ok(
    ['png', 'jpg', 'jpeg'].some((ext) => url === new URL('assets/share-' + lang + '.' + ext, origin).href),
    url,
  )
  if (key === 'home') {
    const product = JSON.parse(meta.product)
    assert.equal(product.downloadUrl, download)
    assert.equal(product.softwareVersion, release.mac)
    assert.equal(product.inLanguage, lang)
    assert.equal(product.url, absolute(key, lang))
    assert.equal(product.screenshot, url)
  }
  if (!cards.has(url)) {
    const src = local(url.slice(origin.href.length))
    const size = await page.evaluate(async (path) => {
      const image = new Image()
      image.src = path
      await image.decode()
      return [image.naturalWidth, image.naturalHeight]
    }, src)
    assert.deepEqual(size, [1200, 630], src)
    cards.set(url, size)
  }
  assert.deepEqual([+tags['og:image:width'], +tags['og:image:height']], cards.get(url))
}

async function checkLinks(page, key, lang) {
  const links = await page.locator('a[href]').evaluateAll((nodes) =>
    nodes.map((a) => ({
      href: a.href,
      download: a.classList.contains('download'),
      visible: a.checkVisibility({ opacityProperty: true, visibilityProperty: true }),
    })),
  )
  const requireLink = (href) =>
    assert.ok(
      links.some((a) => a.visible && a.href === href),
      'Missing visible link ' + href,
    )
  for (const section of sections) requireLink(localPage(section, lang))
  requireLink(repo + '/blob/main/docs/GUIDE.' + lang + '.md')
  if (key === 'home' || key === 'install') {
    requireLink(download)
    requireLink(windowsDownload)
    const windows = page.locator('a[data-windows]')
    assert.equal(await windows.count(), key === 'home' ? 2 : 1)
    for (const link of await windows.all()) {
      assert.ok(await link.isVisible())
      assert.equal(await link.getAttribute('href'), windowsDownload)
      assert.match(await link.innerText(), /Windows x64/)
    }
    assert.ok((await windows.last().innerText()).includes(release.windows))
    if (key === 'install') {
      requireLink(windowsChecksums)
      assert.equal(await page.locator('.manual a', { hasText: 'Windows EXE' }).getAttribute('href'), windowsChecksums)
      assert.equal(await page.locator('.manual a', { hasText: 'Mac DMG' }).getAttribute('href'), checksums)
    }
    requireLink(repo + '/releases/tag/v' + release.mac)
    for (const link of links.filter((a) => a.download)) assert.equal(link.href, download)
    assert.ok(
      links.some((a) => a.href === checksums),
      'Missing release checksum link',
    )
  }
  if (key !== 'home') {
    requireLink(localPage('home', lang))
    for (const other of languages) requireLink(localPage(key, other))
  }
  if (key === 'support') requireLink(repo + '/issues')
  for (const { href } of links) {
    if (href.includes('/releases/download/') || /\.(dmg|exe)$/i.test(href))
      assert.ok([download, windowsDownload, checksums, windowsChecksums].includes(href), href)
    if (href.includes('/releases/tag/')) assert.equal(href, repo + '/releases/tag/v' + release.mac)
  }
}

async function checkLayout(page, width) {
  const issues = await page.evaluate(async (width) => {
    await document.fonts.ready
    const bad = []
    if (innerWidth !== width) bad.push('viewport ' + innerWidth)
    for (const el of document.querySelectorAll(
      'html,body,.help-page :is(h1,h2,p,code,a,button),.resources a,.download,noscript img',
    )) {
      const rect = el.getBoundingClientRect()
      if (!rect.width || !rect.height) continue
      if (rect.left < -1 || rect.right > width + 1 || (el.clientWidth && el.scrollWidth > el.clientWidth + 1))
        bad.push([
          el.id || el.className || el.tagName,
          el.textContent.trim().slice(0, 26),
          rect.left,
          rect.right,
          el.scrollWidth,
        ])
    }
    return bad
  }, width)
  assert.deepEqual(issues, [])
}

async function checkCopy(page, enabled) {
  const hash = page.locator('#sha256')
  assert.ok(await hash.isVisible())
  assert.equal(await hash.textContent(), release.sha256)
  const button = page.locator('#copy-hash')
  assert.equal(await button.isVisible(), enabled)
  if (!enabled) return
  assert.ok(await page.evaluate(() => window.hasMock()))
  const message = await button.getAttribute('data-copied')
  assert.ok(message && message !== (await button.textContent()))
  await button.click()
  assert.deepEqual(await page.evaluate(() => window.copies), [release.sha256])
  assert.equal(await button.textContent(), message)
}

async function checkFallback(page, lang) {
  const images = await page.locator('noscript img').evaluateAll(async (nodes) =>
    Promise.all(
      nodes.map(async (img) => {
        img.loading = 'eager'
        await img.decode()
        if (
          !img.checkVisibility({ opacityProperty: true, visibilityProperty: true }) ||
          !img.naturalWidth ||
          !img.alt
        )
          throw Error(img.src)
        return img.src
      }),
    ),
  )
  const dir = 'assets/product/' + (lang === 'zh-CN' ? '' : lang + '/')
  for (const name of ['quota.png', 'reset.jpg', 'overview.jpg'])
    assert.ok(images.includes(local(dir + name)), name)
}

async function checkSiteFiles(page) {
  const get = async (name) => {
    const response = await fetch(local(name), { redirect: 'error' })
    assert.equal(response.status, 200, name)
    return response.text()
  }
  const robots = await get('robots.txt')
  assert.match(robots, /^User-agent:\s*\*\s*$/im)
  assert.match(robots, /^Allow:\s*\/\s*$/im)
  assert.doesNotMatch(robots, /^Disallow:\s*\/\s*$/im)
  assert.ok(robots.includes('Sitemap: ' + new URL('sitemap.xml', origin).href))
  const urls = await page.evaluate(
    (text) => {
      const xml = new DOMParser().parseFromString(text, 'application/xml')
      if (xml.querySelector('parsererror') || xml.documentElement.localName !== 'urlset')
        throw Error('Invalid sitemap')
      return [...xml.querySelectorAll('url')].map((node) => ({
        loc: node.querySelector('loc').textContent,
        links: [...node.getElementsByTagNameNS('http://www.w3.org/1999/xhtml', 'link')].map((e) => [
          e.getAttribute('hreflang'),
          e.getAttribute('href'),
        ]),
      }))
    },
    await get('sitemap.xml'),
  )
  assert.deepEqual(urls.map((u) => u.loc).sort(), pages.map(({ key, lang }) => absolute(key, lang)).sort())
  for (const { key, lang } of pages) {
    const { links } = urls.find((u) => u.loc === absolute(key, lang))
    assert.equal(links.length, languages.length)
    assert.deepEqual(Object.fromEntries(links), variants(key))
  }
  const missing = await page.goto(local('missing/unknown.html'))
  assert.equal(missing.status(), 404)
  assert.equal(await page.locator('h1').textContent(), '404')
  assert.equal(await page.locator('meta[name=robots]').getAttribute('content'), 'noindex')
  const back = await page.locator('main a').getAttribute('href')
  assert.equal(new URL(back, new URL('missing/unknown.html', origin)).href, origin.href)
}

// These are in-memory fixtures. Only verify:links reads real release files.
async function checkInstallerVerification() {
  const digest = text => createHash('sha256').update(text).digest('hex')
  const files = { dmg: 'mac.dmg', windowsAsset: 'windows.exe', manifest: 'sums', windowsManifest: 'sums' }
  const mac = digest('mac') + '  mac.dmg\n'
  const windows = digest('windows') + ' *windows.exe\r\n'
  const payloads = { 'mac.dmg': 'mac', 'windows.exe': 'windows', sums: windows + mac }
  const requests = []
  function read(path, method) {
    assert.equal(method, 'GET')
    requests.push(path)
    const data = payloads[path]
    return new Response(data, { headers: { 'content-length': String(Buffer.byteLength(data)) } })
  }
  const verify = () => verifyInstallers(files, digest('mac'), read)
  assert.equal((await verify()).length, 2)
  assert.deepEqual(requests, ['sums', 'mac.dmg', 'windows.exe'])
  payloads.sums = mac
  await assert.rejects(verify, /one checksum for windows\.exe/)
  files.windowsManifest = 'older-sums'
  payloads['older-sums'] = windows
  assert.equal((await verify()).length, 2)
  payloads['windows.exe'] = 'changed'
  await assert.rejects(verify, /SHA-256 mismatch: windows\.exe/)
  payloads['older-sums'] = windows + windows
  await assert.rejects(verify, /one checksum for windows\.exe/)
}

let browser
try {
  await checkInstallerVerification()
  console.log('Mock Mac and Windows installer checksums, shared and separate releases OK')
  browser = await chromium.launch({
    ...(existsSync(chromium.executablePath()) ? {} : { channel: 'chrome' }),
    args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
  })
  for (const [width, enabled] of [
    [320, true],
    [1440, true],
    [320, false],
  ]) {
    const page = await openContext(browser, width, enabled)
    const label = width + 'px ' + (enabled ? 'JS' : 'no JS')
    try {
      for (const { key, lang } of pages) {
        try {
          const path = key === 'home' && lang === 'zh-CN' && width === 320 ? site.url : local(filename(key, lang))
          const response = await page.goto(path)
          assert.equal(response.status(), 200)
          await checkMeta(page, key, lang)
          await checkLinks(page, key, lang)
          if (key === 'privacy') assert.match(await page.locator('main').textContent(), languagePrivacy[lang])
          if (key === 'home' && !enabled) await checkFallback(page, lang)
          if (key === 'install') await checkCopy(page, enabled)
          await checkLayout(page, width)
        } catch (error) {
          errors.push([label, key, lang, error.message].join(' '))
        }
      }
      if (!enabled) await checkSiteFiles(page)
      console.log(label, pages.length, 'pages checked')
    } finally {
      await page.context().close()
    }
  }
  assert.deepEqual(errors, [], errors.join('\n'))
  assert.equal(cards.size, languages.length)
  console.log(
    'Metadata, share images, links, layout, mock clipboard, no-script images, sitemap, robots and 404 OK',
  )
} finally {
  site.stop()
  await browser?.close()
}
