// Render the actual site's type, art and official mark. No outside font or live account data.
import { chromium } from 'playwright'
import { existsSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { languages } from './release.mjs'
import { copy } from './pages.mjs'

export async function makeShares(dir) {
  const browser=await chromium.launch(existsSync(chromium.executablePath())?{}:{channel:'chrome'})
  try {
    const page=await browser.newPage({viewport:{width:1200,height:630},reducedMotion:'reduce'})
    await page.route(/^https?:/i,r=>r.abort())
    await page.goto(pathToFileURL(dir+'/island.html').href)
    await page.setContent(`<!doctype html><html><head>
      <meta charset="utf-8"><link rel="stylesheet" href="mineral.css"><link rel="stylesheet" href="base.css">
      <style>
      html,body{height:100%;width:100%;overflow:hidden}
      header{display:flex;align-items:center;gap:16px;font-size:35px;letter-spacing:-.05em;font-weight:620}
      .label{position:absolute;left:82px;top:85px}
      h1{margin:64px 0 40px;font-size:72px;font-weight:680;line-height:1.16;letter-spacing:-.053em}
      h1:lang(ja),h1:lang(ko){font-size:58px}h1:lang(en){font-size:68px}
      h1:lang(zh-CN) span:first-child{font-size:56px}
      h1 span{display:block}h1 span+span{color:var(--color-amber);margin-top:10px}
      p{font-size:24px;line-height:1.4;color:var(--color-ink-2);letter-spacing:-.045em}
      .ring,.wink{position:absolute;max-width:none}
      .ring{width:1230px;left:365px;top:-70px;mask-image:linear-gradient(90deg,transparent,black 28%);mix-blend-mode:screen}
      .wink{width:570px;left:600px;top:29px}
      </style></head><body>
      <img class="ring" src="./assets/orbit.webp"><img class="wink" src="./assets/quota-wink.webp">
      <div class="label"><header><img width="64" height="64" src="./assets/product/icon.svg"> QuotaWink</header>
      <h1><span></span><span></span></h1><p>Claude Code &nbsp;·&nbsp; Codex &nbsp;·&nbsp; Gemini</p></div></body></html>`)
    for (const lang of languages) {
      const {question,response}=copy[lang]
      await page.evaluate(async ({lang,question,response})=>{
        document.documentElement.lang=lang
        const [a,b]=document.querySelectorAll('h1 span')
        a.textContent=question
        b.textContent=response
        await document.fonts.ready
        await Promise.all([...document.images].map(i=>i.decode()))
      },{lang,question,response})
      await page.screenshot({path:dir+'/assets/share-'+lang+'.jpg',type:'jpeg',quality:95})
    }
  } finally { await browser.close() }
}
