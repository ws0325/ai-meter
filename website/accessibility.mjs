import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { chromium } from 'playwright'
import { preview } from './serve.mjs'
import { createRequire } from 'node:module'
const axe=createRequire(import.meta.url).resolve('axe-core/axe.min.js')
const site=await preview()
const browser=await chromium.launch(existsSync(chromium.executablePath())?{}:{channel:'chrome'})
try{
  const results=[]
  for(const [file,open] of [['',''],['','#try'],['','#watch'],['','#calculate'],['install.html',''],['support.en.html',''],['privacy.ko.html','']]){
    const page=await browser.newPage({locale:'zh-CN',viewport:{width:1280,height:880},reducedMotion:'reduce',acceptDownloads:false,bypassCSP:true})
    await page.route('**/*',r=>r.request().url().startsWith(site.url)?r.continue():r.abort())
    await page.goto(site.url+file)
    if(open)await page.locator(open).first().click()
    await page.addScriptTag({path:axe})
    const flags=await page.evaluate(async()=> (await axe.run(document,{
      runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa']},
    })).violations.map(({id,nodes})=>[id,nodes.map(n=>n.target.join(':'))]))
    if(flags.length)results.push([file,open,flags])
    await page.close()
  }
  assert.deepEqual(results,[])
  console.log('Automated accessibility rules: 7 screens OK')
}finally{await browser.close();site.stop()}
