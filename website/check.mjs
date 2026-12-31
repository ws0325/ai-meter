// Test the same files a static host receives. No OS clipboard, remote pages or app data.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import * as pw from 'playwright'
import { preview } from './serve.mjs'
import { languages,filename } from './release.mjs'

const site=await preview()
const engines=process.env.QW_BROWSERS?.split(',')||['chromium']
const widths=[
  [320,568],[375,667],[390,844],[430,910],[520,844],[650,880],[651,880],
  [768,1024],[769,900],[840,840],[841,740],[941,700],[1024,768],[1121,790],
  [1231,800],[1280,800],[1440,900],[1600,900],[1920,1080],
]
const errors=[]
const checkPage=page=>{
  page.setDefaultTimeout(5200)
  page.on('pageerror',error=>errors.push(error.message))
  page.on('requestfailed',r=>{if(!/aborted|cancelled|cancelado/i.test(r.failure()?.errorText||''))errors.push(r.url())})
  page.on('response',r=>{if(r.status()>=400) errors.push([r.status(),r.url()])})
  return page.route('**/*',route=>{
    const address=route.request().url()
    if(address.startsWith(site.url))return route.continue()
    errors.push('Outside request '+address)
    return route.abort()
  })
}
async function layouts(browser,engine){
  const page=await browser.newPage({locale:'zh-CN',reducedMotion:'reduce',acceptDownloads:false})
  await checkPage(page)
  for(const lang of languages){
    await page.goto(site.url+filename('home',lang))
    await page.locator('#peek .qw-trigger').waitFor()
    assert.equal(await page.locator('html').getAttribute('lang'),lang)
    for(const [width,height] of widths){
      await page.setViewportSize({width,height})
      const actual=await page.evaluate(async()=>{
        await document.fonts.ready
        await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done())))
        const q=s=>document.querySelector(s),rect=el=>el.getBoundingClientRect(),r=s=>rect(q(s))
        const hits=(a,b)=>a.width>0&&b.width>0&&Math.min(a.right,b.right)-Math.max(a.left,b.left)>1&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1
        const errors=[]
        if(document.documentElement.scrollWidth>innerWidth+1)errors.push('horizontal overflow')
        const ids=[...document.querySelectorAll('[id]')].map(n=>n.id)
        if(new Set(ids).size!==ids.length)errors.push('duplicate id')
        for(const el of document.querySelectorAll('a, .button, #headline span, .kicker, h2, .qw-trigger, summary, button[data-show], .dock-app,.qwl, .qw-timeline, #scene-line, [data-i]')){
          const b=rect(el)
          if(!b.width||!b.height)continue
          const name=el.dataset.i||el.className||el.tagName
          if(b.left< -1||b.right>innerWidth+1)errors.push(name+' outside')
          if(!el.classList.contains('dock-app')&&el.clientWidth>1&&el.scrollWidth>el.clientWidth+3)errors.push(name+' overflow')
          if(!el.textContent.trim()&&el.hasAttribute('data-i'))errors.push(name+' missing')
          if(el.closest('.mast')&&hits(b,r('#peek')))errors.push(name+' overlaps notch')
          if(el.closest('.prologue')&&hits(b,r('#mascot')))errors.push(name+' overlaps mascot')
          if(el.parentElement?.id==='headline'&&b.height>parseFloat(getComputedStyle(el).lineHeight)*1.3)errors.push(name+' wraps')
        }
        if(innerWidth>=841&&r('.dock-shell p').bottom>innerHeight-3)errors.push('dock cut off')
        if(r('.brand').left<0)errors.push('brand')
        return errors
      })
      assert.deepEqual(actual,[],[engine,lang,width+'×'+height,actual].join(' '))
    }
    console.log(engine,lang,widths.length,'viewport layouts OK')
  }
  await page.close()
}

async function steps(browser,engine,mobile){
  const page=await browser.newPage({viewport:mobile?{width:375,height:720}:{width:1366,height:900},hasTouch:mobile,
    reducedMotion:'reduce',acceptDownloads:false,serviceWorkers:'block'})
  await checkPage(page)
  const q=s=>page.locator(s).first(),click=async el=>mobile?el.tap():el.click()
  await page.goto(site.url)
  if(mobile) {
    await click(q('#nav-toggle'))
    await q('#nav.open').waitFor()
    await page.keyboard.press('Escape')
    await q('#nav').waitFor({state:'hidden'})
  }
  for(const lang of ['ja','ko','en','zh-CN']){
    await click(q('#locale-toggle'))
    await click(q('#languages button[lang="'+lang+'"]'))
    assert.equal(await q('html').getAttribute('lang'),lang)
    assert.equal(new URL(page.url()).pathname,'/'+filename('home',lang))
    assert.equal(await q('[data-help="install"]').getAttribute('href'),
      './'+filename('install',lang)+(lang==='zh-CN'?'?lang=zh-CN':''))
  }
  await page.reload()
  await q('#dock').evaluate(el=>window.scrollTo({top:scrollY+el.getBoundingClientRect().top-95,behavior:'instant'}))
  await click(q('[data-tool=claude].dock-app'))
  const open=await q('#tool-info').evaluate(el=>{
    const box=el.getBoundingClientRect()
    const mast=document.querySelector('.mast').getBoundingClientRect()
    const topmost=document.elementFromPoint(box.x+box.width/2,box.bottom-10)
    return box.top>=mast.bottom&&box.bottom<=innerHeight&&el.contains(topmost)
  })
  assert.ok(open,'The dock popover is not hidden behind the sticky navigation or cut off')
  await page.keyboard.press('Escape')
  await click(q('#try'))
  await q('#peek[data-state="open"]').waitFor()
  await click(q('#peek [data-mode=left]'))
  await click(q('#peek [data-chart=ring]'))
  await q('#peek[data-chart=ring]').waitFor()
  await click(q('#peek [data-action=pin]'))
  await page.mouse.click(4,innerHeightOf(page)-2)
  await q('#peek[data-state=open]').waitFor()
  await click(q('#peek [data-action=close]'))
  const frame=page.frameLocator('#screen')
  await q('#screen').evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}))
  await frame.locator('#peek[data-view=sessions]').waitFor()
  await click(frame.locator('[data-view=usage][role=tab]'))
  await frame.locator('#peek[data-view=usage]').waitFor()
  await q('[data-show=usage][aria-pressed=true]').waitFor()
  await click(q('[data-show=quota]'))
  await frame.locator('#peek[data-view=quota]').waitFor()
  await click(frame.locator('button[data-chart=bar]'))
  await click(q('#watch'))
  for(let i=0;i<7;i++){
    const image=q('#slide')
    await image.evaluate(el=>el.decode())
    await q('.projection[data-image=ready] #slide').waitFor()
    assert.ok((await image.getAttribute('alt')).trim().length)
    await page.keyboard.press('ArrowRight')
  }
  await page.keyboard.press('Escape')
  await q('#viewer').waitFor({state:'hidden'})
  await click(q('[data-zoom=overview]'))
  await q('#slide').evaluate(img=>img.decode())
  await q('.projection[data-image=ready] #slide').waitFor()
  await q('.projection').press('Enter')
  const centered=await q('.projection').evaluate(e=>e.scrollWidth>e.clientWidth&&
    Math.abs(e.scrollLeft-(e.scrollWidth-e.clientWidth)/2)<2&&Math.abs(e.scrollTop-(e.scrollHeight-e.clientHeight)/2)<2)
  assert.ok(centered,'The zoomed image must stay centered')
  await click(q('#exit'))
  await click(q('#simulate'))
  await q('#reset-demo[data-phase=refreshed]').waitFor({timeout:11000})
  await q('.qw-timeline input').press('Home')
  await q('#reset-demo[data-phase=announced]').waitFor()
  await q('.qw-timeline input').press('End')
  await q('#reset-demo[data-phase=refreshed]').waitFor()
  await click(q('#ledger-demo [data-days="7"]'))
  assert.equal(await page.locator('.qwl-bar').count(),7)
  await click(q('#ledger-demo [data-tool]'))
  assert.ok(await q('.qwl').getAttribute('data-solo'))
  await click(q('#calculate'))
  assert.equal((await q('#multiple').innerText()).replace(/\s/g,''),'3×')
  await q('#equivalent').press('Home')
  assert.match(await q('#multiple').innerText(),/^0/)
  await click(q('.qwl-reset'))
  assert.equal((await q('#multiple').innerText()).replace(/\s/g,''),'3×')
  await click(q('#calculate'))
  await q('.qwl[data-page=usage]').waitFor()
  for(const summary of await page.locator('.answers summary').all()) await click(summary)
  assert.equal(await page.locator('.answers details[open]').count(),6)
  await page.close()
  console.log(engine,mobile?'touch':'pointer','menus, languages, dock, pinned notch, first iframe tap, gallery, timers, ledger and FAQ OK')
}
const innerHeightOf=p=>p.viewportSize().height
try{
 for(const engine of engines){
   const browser=await pw[engine].launch(engine==='chromium'&&!existsSync(pw.chromium.executablePath())?{channel:'chrome'}:{})
   try{await layouts(browser,engine);await steps(browser,engine,false);await steps(browser,engine,true)}finally{await browser.close()}
 }
 assert.deepEqual(errors,[])
}finally{site.stop()}
