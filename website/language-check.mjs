// Verify the initial locale on the same static pages that are shipped to visitors.
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import * as pw from 'playwright'
import {copy} from './pages.mjs'
import {filename} from './release.mjs'
import {preview} from './serve.mjs'

const site=await preview()
const savedLanguage=page=>page.evaluate(()=>localStorage.getItem('quotawink.language'))
async function selectLanguage(page,lang){
  await page.locator('#locale-toggle').click()
  await page.locator('#languages [lang="'+lang+'"]').click()
  assert.equal(await page.locator('html').getAttribute('lang'),lang)
}
// Follow the actual links. The Chinese files also handle automatic language
// selection, so checking the translated homepage alone misses a redirect.
async function followChineseLinks(page){
  for (const [link,destination] of [
    ['footer a[data-help=install]','install'],
    ['.guide-nav a[href^="./privacy"]','privacy'],
    ['.guide-nav a[href^="./support"]','support'],
    ['footer > a','home'],
  ]){
    await page.locator(link).click()
    await page.locator(destination==='home'?'#peek .qw-trigger':'main.doc h1').waitFor({timeout:5000})
    assert.equal(await page.locator('html').getAttribute('lang'),'zh-CN',page.url())
    assert.equal(new URL(page.url()).pathname,'/'+filename(destination,'zh-CN'))
  }
}
async function open(page,path,lang){
  await page.goto(site.url+path,{waitUntil:'domcontentloaded'})
  await page.locator('#peek .qw-trigger').waitFor({timeout:5000})
  const words=copy[lang]
  assert.equal(await page.locator('html').getAttribute('lang'),lang,path||'homepage')
  assert.equal(await page.title(),words.title)
  assert.deepEqual(await page.locator('#headline span').allTextContents(),[words.question,words.response])
  assert.equal(await page.locator('#languages [aria-pressed=true]').getAttribute('lang'),lang)
  assert.equal(await page.locator('[data-help=install]').first().getAttribute('href'),
    './'+filename('install',lang)+(lang==='zh-CN'?'?lang=zh-CN':''))
  assert.equal(await page.locator('#slide').getAttribute('src'),'./assets/product/'+(lang==='zh-CN'?'':lang+'/')+'island.png')
}

async function check(browser){
  const options={locale:'en-GB',reducedMotion:'reduce'}
  const page=await browser.newPage(options)
  await open(page,'?lang=zh-CN','zh-CN')
  await followChineseLinks(page)
  assert.equal(await savedLanguage(page),null)
  await open(page,'?ref=docs#faq','en')
  assert.equal(new URL(page.url()).searchParams.get('ref'),'docs')
  assert.equal(new URL(page.url()).hash,'#faq')
  await selectLanguage(page,'zh-CN')
  assert.equal(await savedLanguage(page),'zh-CN')
  assert.deepEqual(await page.evaluate(()=>Object.keys(localStorage)),['quotawink.language'])
  await open(page,'','zh-CN')
  await open(page,'ko.html','ko')
  await open(page,'?lang=ja','ja')
  await open(page,'index.html','zh-CN')
  await page.goto(site.url+'install.en.html')
  await page.locator('footer a[hreflang=ko]').click()
  await page.waitForURL('**/install.ko.html')
  assert.equal(await savedLanguage(page),'ko')
  await open(page,'ja.html?lang=zh-CN','zh-CN')
  await followChineseLinks(page)
  assert.equal(await savedLanguage(page),'ko')
  await open(page,'','ko')
  await page.close()

  const blocked=await browser.newPage(options)
  await blocked.addInitScript(()=>{
    Object.defineProperty(window,'localStorage',{get(){throw new DOMException('Blocked','SecurityError')}})
  })
  await open(blocked,'','en')
  await selectLanguage(blocked,'zh-CN')
  await blocked.reload()
  await followChineseLinks(blocked)
  await blocked.goto(site.url+'privacy.en.html')
  await blocked.locator('footer a[hreflang=zh-CN]').click()
  await blocked.locator('header .brand').click()
  await followChineseLinks(blocked)
  await open(blocked,'','en')
  await blocked.close()

  const guide=await browser.newPage({locale:'ja-JP'})
  await guide.goto(site.url+'privacy.html?ref=guide#top',{waitUntil:'commit'})
  await guide.waitForURL('**/privacy.ja.html?ref=guide#top',{timeout:5000})
  assert.equal(await guide.locator('html').getAttribute('lang'),'ja')
  await guide.close()

  for(const [languages,expected,blocked=false] of [
    [['fr-CA','ja-JP','en-US'],'ja'],[['zh-Hant-TW','en-US'],'zh-CN'],
    [['es-MX','de-DE'],'zh-CN'],[[],'en'],[['ko-KR'],'ko',true],
  ]){
    const visitor=await browser.newPage(options)
    await visitor.addInitScript(({languages,blocked})=>{
      Object.defineProperty(navigator,'languages',{get:()=>languages})
      if(languages.length)Object.defineProperty(navigator,'language',{get:()=>languages[0]})
      if(blocked)Object.defineProperty(window,'localStorage',{get(){throw new DOMException('Blocked','SecurityError')}})
    },{languages,blocked})
    await open(visitor,'index.html',expected)
    if(blocked){
      await visitor.locator('#locale-toggle').click()
      await visitor.locator('#languages [lang=ja]').click()
      assert.equal(await visitor.title(),copy.ja.title)
    }
    await visitor.close()
  }
}

try{
  for(const engine of process.env.QW_BROWSERS?.split(',')||['chromium']){
    const browser=await pw[engine].launch(engine==='chromium'&&!existsSync(pw.chromium.executablePath())?{channel:'chrome'}:{})
    try{await check(browser)}finally{await browser.close()}
    console.log(engine,'language selection OK')
  }
}finally{site.stop()}
