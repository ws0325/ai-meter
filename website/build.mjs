// Static, relocatable pages. Only the allowlisted website files go to the host.
import './compile.mjs'
import { transform } from 'esbuild'
import { fileURLToPath } from 'node:url'
import { resolve,join } from 'node:path'
import { readFile,writeFile,mkdtemp,cp,mkdir,rename,rm,stat,readdir } from 'node:fs/promises'
import { makeShares } from './social.mjs'
import { release,origin,absolute,filename,languages } from './release.mjs'
import { homepage,support,topics } from './pages.mjs'

const root=fileURLToPath(new URL('.',import.meta.url))
const base=resolve(root,'../.build/qw-site')
await mkdir(base,{recursive:true})
const stage=await mkdtemp(join(base,'.incoming-'))
const dest=join(base,'dist')
const write=(file,text)=>writeFile(join(stage,file),text)
const read=file=>readFile(join(root,file),'utf8')
const styles=['base','chapters','mineral','night','no-script','peek','island','ledger-demo','reset-demo','help']
const scripts=['copy','depth','journey','locale','peek','island','ledger-demo','reset-demo','help']
const stamp='QuotaWink static site'
try {
  const template=await read('index.html')
  if (!/^\d+\.\d+\.\d+$/.test(release.mac)||!/^\d+\.\d+\.\d+$/.test(release.windows)||!/^[a-f0-9]{64}$/.test(release.sha256))throw Error('Invalid release settings')
  await cp(join(root,'assets'),join(stage,'assets'),{recursive:true,filter:(path,_)=>!path.split('/').pop().startsWith('.')})
  await cp(join(root,'wink.js'),join(stage,'wink.js'))
  await write('island.html',await read('island.html'))
  await write('LICENSE.txt',await read('../LICENSE'))
  await Promise.all([...styles.map(k=>k+'.css'),...scripts.map(k=>k+'.js')].map(async key=>{
    const loader=key.endsWith('.js')?'js':'css'
    const {code}=await transform(await read(key),{loader,minify:true,target:['safari16','es2022'],legalComments:'none'})
    await write(key,code)
  }))
  const urls=[]
  for (const key of ['home',...topics]) for(const lang of languages){
    const html=key==='home'?homepage(template,lang):support(key,lang)
    await write(filename(key,lang),html)
    const alt=languages.map(l=>'<xhtml:link rel="alternate" hreflang="'+l+'" href="'+absolute(key,l)+'"/>').join('')
    urls.push('<url><loc>'+absolute(key,lang)+'</loc>'+alt+'</url>')
  }
  await write('sitemap.xml','<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n'+urls.join('\n')+'\n</urlset>\n')
  await write('robots.txt','User-agent: *\nAllow: /\nSitemap: '+new URL('sitemap.xml',origin).href+'\n')
  await write('404.html','<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="robots" content="noindex"><meta name="viewport" content="width=device-width,initial-scale=1"><title>404 · QuotaWink</title><style>body{background:#08090b;color:#faf9f6;font:20px system-ui;display:grid;min-height:94svh;place-content:center;text-align:center}a{color:#ffd04f}</style></head><body><main><h1>404</h1><p>Page not found</p><a href="'+origin.pathname+'">← QuotaWink</a></main></body></html>')
  await write('.nojekyll','')
  await write('_headers',[
    '/*',
    "  Content-Security-Policy: default-src 'self'; base-uri 'none'; form-action 'none'; object-src 'none'; frame-src 'self'; frame-ancestors 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'none'",
    '  X-Frame-Options: SAMEORIGIN','  X-Content-Type-Options: nosniff',
    '  Referrer-Policy: no-referrer','  Permissions-Policy: camera=(), microphone=(), geolocation=()',
    '  Cache-Control: public, max-age=0, must-revalidate',
    '/assets/*','  Cache-Control: public, max-age=86400, must-revalidate',''
  ].join('\n'))
  await write('CREDITS.txt',[stamp,'© 2026 ws0325 · AGPL-3.0-only. See LICENSE.txt',
    'Project: https://github.com/ws0325/quotawink',
    'Three.js (MIT). See assets/Three-LICENSE.txt.',
    'Lucide icons (ISC, MIT). See assets/Lucide-LICENSE.txt.',
    'Apple and GitHub marks from Font Awesome Free. Icons licensed under CC BY 4.0. See assets/Font-Awesome-LICENSE.txt.',
    'Provider marks from QuotaWink and LobeHub Icons. See assets/product/LobeHub-MIT.txt. Trademarks belong to their respective owners.',
    'Interactive panels use synthetic data. The orbital and landscape backdrops are generated illustrations.',''].join('\n'))
  await makeShares(stage)
  // Validate all local page URLs before swapping the preview to the new build.
  for (const file of (await readdir(stage)).filter(f=>f.endsWith('.html'))){
    const html=await readFile(join(stage,file),'utf8')
    for (const [,url] of html.matchAll(/\s(?:href|src)="(?!https:|#|\/)([^"]+)"/g)) {
      // Ignore cache keys and fragments only when resolving the on-disk file.
      if(!(await stat(join(stage,url.split(/[?#]/,1)[0]))).isFile())throw Error(file+' has a broken path '+url)
    }
  }
  const previous=await readFile(join(dest,'CREDITS.txt'),'utf8').catch(e=>e.code==='ENOENT'?null:Promise.reject(e))
  if(previous!==null){
    if(!previous.startsWith(stamp))throw Error('The destination does not contain a QuotaWink site.')
    const before=stage+'-previous'
    await rename(dest,before)
    try { await rename(stage,dest) } catch(e){ await rename(before,dest);throw e }
    await rm(before,{recursive:true})
  }else await rename(stage,dest)
  console.log('Built '+urls.length+' pages + 4 social images for '+origin.href+' in '+dest)
} catch(error){
  await rm(stage,{recursive:true,force:true})
  throw error
}
