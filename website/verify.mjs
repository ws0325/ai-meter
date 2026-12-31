import {spawn} from 'node:child_process'
import {preview} from './serve.mjs'
import {fileURLToPath} from 'node:url'

const root=fileURLToPath(new URL('.',import.meta.url))
function run(file,args=[]){
  return new Promise((ok,fail)=>{
    const task=spawn(process.execPath,[file,...args],{cwd:root,stdio:'inherit'})
    task.on('error',fail)
    task.on('exit',(code,signal)=>code===0?ok():fail(Error(file+' failed ('+(signal||code)+')')))
  })
}

await run('build.mjs')
const site=await preview()
try{
  await run('interaction-check.mjs')
  await run('language-check.mjs')
  await run('walkthrough-check.mjs')
  await run('motion-check.mjs',[site.url])
  await run('touch-check.mjs',[site.url])
  await run('support-check.mjs')
  await run('accessibility.mjs')
  await run('check.mjs')
}finally{site.stop()}
