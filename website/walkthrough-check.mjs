// Exercise the built site with a cold image cache, simulated time and real touch events.
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {chromium} from 'playwright'
import {filename,languages} from './release.mjs'
import {preview} from './serve.mjs'

const site=await preview()
const browser=await chromium.launch(existsSync(chromium.executablePath())?{}:{channel:'chrome'})
const failures=[]
const accountCopy={
  'zh-CN':/3 个账号的额度.*原有客户端的登录保持不变/,
  en:/quotas for up to 3 accounts.*existing client sign-in/,
  ja:/ログインを維持.*3 アカウントの使用枠/,
  ko:/로그인을 유지.*3개 계정의 한도/,
}
function check(ok,name){if(!ok)failures.push(name)}
try {
  const page=await browser.newPage({locale:'zh-CN',viewport:{width:769,height:900},hasTouch:true,reducedMotion:'reduce'})
  page.setDefaultTimeout(5000)
  const toggle=page.locator('#nav-toggle')
  for(const lang of languages){
    await page.goto(site.url+filename('home',lang))
    const q=selector=>page.locator(selector)
    const glass=await q('#dock .tile').evaluateAll(tiles=>tiles.map(el=>getComputedStyle(el).background))
    check(glass.length===8 && new Set(glass).size===1 && !glass[0].startsWith('rgb(255, 255, 255)'),lang+' dock')
    const hero=await q('.prologue').innerText()
    if(lang==='zh-CN'){
      check((await q('#headline span').allTextContents()).join('|')==='AI 在忙，还是在等你？|抬眼就知道','Chinese headline')
      check(hero.includes('开源免费 · 不保存代码或对话正文'),'privacy line')
      check((await q('#one-reset').innerText()).includes('OpenAI 的 Tibo 一公布 Codex 临时重置期限'),'Tibo context')
    }
    if(lang==='en')check((await q('#one-reset').innerText()).includes("When OpenAI's Codex lead (Tibo) announces a Codex reset deadline"),'Tibo English')
    check(await q('.prologue [data-i="trust"]').isVisible(),lang+' download reassurance')
    check(accountCopy[lang].test(await q('#features .lead').textContent()),lang+' quotas and existing sign-in')
    check((await q('#slide').getAttribute('src'))==='./assets/product/'+(lang==='zh-CN'?'':lang+'/')+'island.png',lang+' initial slide')
    await toggle.tap()
    await toggle.tap()
    check(await toggle.evaluate(el=>getComputedStyle(el).outlineStyle==='none'),lang+' sticky touch focus')
    for(const id of ['island','one-reset','features','faq']){
      await toggle.tap()
      await q('#nav a[href="#'+id+'"]').tap()
      await page.waitForURL(url=>url.hash==='#'+id)
      check(await q('#'+id).evaluate(el=>{
        const top=document.querySelector('.mast').getBoundingClientRect().bottom
        return el.getBoundingClientRect().top>=103 && el.querySelector('h2').getBoundingClientRect().top>=top+16
      }),lang+' anchor '+id)
    }
    const frame=page.frameLocator('#screen')
    await frame.locator('#peek[lang="'+lang+'"]').waitFor({state:'attached'})
    const stamp=await q('.desktop-bar b:last-child').textContent()
    check(stamp==='9:41' && (await frame.locator('.qw-update').textContent()).endsWith(stamp),lang+' clock')
    if(lang==='en'){
      await q('[data-show=usage]').tap()
      await frame.locator('.qw-summary').waitFor()
      check(/\bTokens\b/.test(await frame.locator('.qw-summary').textContent()),'English token plural')
    }
    for(const f of page.frames()){
      check(await f.evaluate(()=>[...document.images].every(i=>i.getAttribute('src')?.trim() && (!i.complete || i.naturalWidth>0))
        && !document.querySelector('#peek [hidden] img[alt=""]')),lang+' empty or redundant image '+f.url())
    }
  }
  await page.keyboard.press('Tab')
  await toggle.focus()
  check(await toggle.evaluate(el=>el.matches(':focus-visible') && getComputedStyle(el).outlineStyle!=='none'),'keyboard focus')
  await page.close()

  const demo=await browser.newPage({locale:'zh-CN',viewport:{width:1280,height:800},reducedMotion:'reduce'})
  await demo.clock.install()
  await demo.goto(site.url)
  const codex=demo.locator('.qw-wing[data-tool=codex] .qw-status')
  await demo.clock.fastForward(7000)
  check(await codex.textContent()==='待确认' && await codex.evaluate(el=>getComputedStyle(el).color==='rgb(255, 208, 79)'),'amber confirmation')
  await demo.locator('#locale-toggle').evaluate(el=>el.click())
  await demo.locator('#languages [lang=en]').evaluate(el=>el.click())
  check(await codex.textContent()==='Confirm','Confirm')
  await demo.setViewportSize({width:320,height:640})
  check(await codex.evaluate(el=>{
    const [left,right]=document.querySelectorAll('.qw-wing .qw-halo')
    const box=el.getBoundingClientRect()
    return box.width>0 && box.left>=left.getBoundingClientRect().right+3 && box.right<=right.getBoundingClientRect().left-3
  }),'mobile confirmation between the icons')
  await demo.locator('#try').evaluate(el=>el.click())
  await demo.locator('#qw-tab-sessions').evaluate(el=>el.click())
  const row=demo.locator('.qw-session[data-tool=codex]')
  const waiting=await row.innerText()
  await demo.clock.fastForward(2000)
  check(!waiting.includes('tok/s') && waiting===await row.innerText(),'pending confirmation keeps counters still')
  await demo.clock.fastForward(4000)
  check(await codex.textContent()==='Writing','resume writing')
  check((await row.innerText()).includes('tok/s'),'resume speed')
  await demo.close()

  const gallery=await browser.newPage({locale:'zh-CN',reducedMotion:'reduce'})
  const gate=Promise.withResolvers()
  await gallery.route('**/product/island.png',async route=>{await gate.promise;await route.continue()})
  await gallery.goto(site.url,{waitUntil:'domcontentloaded'})
  await gallery.locator('#watch').click()
  const slide=gallery.locator('#slide')
  check(!await slide.isVisible() && await gallery.locator('.projection').getAttribute('aria-busy')==='true','undecoded first frame')
  await gallery.locator('#next').click()
  await slide.evaluate(el=>el.decode())
  gate.resolve()
  await gallery.waitForLoadState('load')
  await slide.waitFor()
  check(await slide.evaluate(el=>el.currentSrc.endsWith('/quota.png') && el.naturalWidth>0),'late first frame after Next')
  await gallery.locator('#back').click()
  await slide.waitFor()
  check(await slide.evaluate(el=>el.currentSrc.endsWith('/island.png') && el.naturalWidth>0),'back to the first frame')
  await gallery.route('**/product/reset.jpg',route=>route.fulfill({status:404}),{times:1})
  await gallery.locator('#back').click()
  await gallery.locator('.slide-error').waitFor({timeout:3500})
  check(!await slide.isVisible(),'no broken image on failure')
  await gallery.locator('.projection').click()
  await slide.waitFor({timeout:3500})
  check(await slide.evaluate(el=>el.currentSrc.endsWith('/reset.jpg') && el.naturalWidth>0),'gallery retry')
  assert.deepEqual(failures,[])
  console.log('Four locales, 769px anchors, touch and keyboard focus, status cycle and delayed gallery OK')
}finally{
  await browser.close()
  site.stop()
}
