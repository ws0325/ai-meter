import { parse,serialize } from 'parse5'
import { readFile } from 'node:fs/promises'
import { help } from './help-copy.mjs'
import { languages,names,filename,absolute,release,repo,download,checksums,windowsDownload,windowsChecksums,origin } from './release.mjs'
const copySource=await readFile(new URL('./copy.js',import.meta.url),'utf8')
export const copy=JSON.parse(copySource.slice(copySource.indexOf('{')))
const escape=value=>String(value).replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;').replaceAll('>','&gt;')
const description=(page,lang)=>page==='home'?copy[lang].summary:help[lang].sections[page].intro
const heading=(page,lang)=>page==='home'?copy[lang].title:help[lang][page]+' · QuotaWink'
const guide=lang=>repo+'/blob/main/docs/GUIDE.'+lang+'.md'
// A bare Chinese filename is the language-detecting entry point. Keep
// internal links explicit without changing canonical URLs or saved choices.
const localLink=(page,lang)=>'./'+filename(page,lang)+(lang==='zh-CN'?'?lang=zh-CN':'')
export const topics=['install','privacy','support']

function discovery(page,lang){
  const title=escape(heading(page,lang)), summary=escape(description(page,lang))
  const url=escape(absolute(page,lang)), preview=new URL('assets/share-'+lang+'.jpg',origin).href
  const locale={'zh-CN':'zh_CN',en:'en_US',ja:'ja_JP',ko:'ko_KR'}[lang]
  const tags=[
    '<link rel="canonical" href="'+url+'">',
    ...[...languages,'x-default'].map(l=>'<link rel="alternate" hreflang="'+l+'" href="'+escape(absolute(page,l==='x-default'?'zh-CN':l))+'">'),
    '<meta property="og:site_name" content="QuotaWink">',
    '<meta property="og:type" content="website">',
    '<meta property="og:locale" content="'+locale+'">',
    '<meta property="og:title" content="'+title+'">',
    '<meta property="og:description" content="'+summary+'">',
    '<meta property="og:url" content="'+url+'">',
    '<meta property="og:image" content="'+preview+'">',
    '<meta property="og:image:width" content="1200">',
    '<meta property="og:image:height" content="630">',
    '<meta property="og:image:alt" content="'+escape(copy[lang].title)+'">',
    '<meta name="twitter:card" content="summary_large_image">',
    '<meta name="twitter:title" content="'+title+'">',
    '<meta name="twitter:description" content="'+summary+'">',
    '<meta name="twitter:image" content="'+preview+'">',
  ]
  if(page==='home'){
    const schema={'@context':'https://schema.org','@type':'SoftwareApplication',name:'QuotaWink',
      operatingSystem:'macOS 14+',applicationCategory:'DeveloperApplication',processorRequirements:'Apple silicon',
      softwareVersion:release.mac,downloadUrl:download,url:absolute(page,lang),screenshot:preview,
      description:description(page,lang),inLanguage:lang,license:repo+'/blob/main/LICENSE',
      offers:{'@type':'Offer',price:'0',priceCurrency:'USD'}}
    tags.push('<script type="application/ld+json">'+JSON.stringify(schema).replaceAll('<','\\u003c')+'</script>')
  }
  return tags.join('\n  ')
}
const prop=(n,name)=>n.attrs?.find(a=>a.name===name)?.value
function attribute(n,name,value){
  const attr=n.attrs.find(a=>a.name===name)
  if(attr)attr.value=value
  else n.attrs.push({name,value})
}
const rootText=(n,text)=>{n.childNodes=[{nodeName:'#text',value:text,parentNode:n}]}
export function homepage(template,lang){
  const tree=parse(template.replace('</head>', '  '+discovery('home',lang)+'\n</head>'),{scriptingEnabled:false})
  const word=k=>{
    if(!Object.hasOwn(copy[lang],k))throw Error(lang+' missing '+k)
    return copy[lang][k]
  }
  function localize(n){
    if(n.tagName==='html'){attribute(n,'lang',lang);attribute(n,'data-production','')}
    if(n.tagName==='title')rootText(n,word('title'))
    if(n.tagName==='meta'&&prop(n,'name')==='description')attribute(n,'content',word('summary'))
    if(prop(n,'data-i'))rootText(n,word(prop(n,'data-i')))
    if(prop(n,'data-label'))attribute(n,'aria-label',word(prop(n,'data-label')))
    if(prop(n,'data-title'))attribute(n,'title',word(prop(n,'data-title')))
    if(n.tagName==='button'&&prop(n,'lang'))attribute(n,'aria-pressed',String(prop(n,'lang')===lang))
    if(prop(n,'data-help'))attribute(n,'href',localLink(prop(n,'data-help'),lang))
    if(prop(n,'data-guide')!==undefined)attribute(n,'href',guide(lang))
    const href=prop(n,'href')||''
    if(href.endsWith('.dmg'))attribute(n,'href',download)
    if(href.includes('/SHA256SUMS-'))attribute(n,'href',checksums)
    if(href.includes('/releases/tag/')){
      attribute(n,'href',repo+'/releases/tag/v'+release.mac)
      const text=n.childNodes.find(t=>t.nodeName==='#text'&&t.value.trim().length)
      text.value=(text.value.startsWith('v')?'v':' ')+release.mac
    }
    if(prop(n,'data-windows')!==undefined){
      attribute(n,'href',windowsDownload)
      const text=n.childNodes.find(t=>t.nodeName==='#text'&&t.value.trim().length)
      if(text)text.value=' '+release.windows
    }
    if(n.tagName==='img'&&lang!=='zh-CN'&&/\/(island\.png|quota\.png|reset\.jpg|overview\.jpg)$/.test(prop(n,'src')||'')){
      attribute(n,'src',prop(n,'src').replace('product/','product/'+lang+'/'))
    }
    for(const child of n.childNodes||[])localize(child)
  }
  localize(tree)
  return serialize(tree)
}
function internal(page,lang,label,active){
  return '<a href="'+localLink(page,lang)+'"'+(active?' aria-current="page"':'')+'>'+escape(label)+'</a>'
}
export function support(page,lang){
  const w=help[lang], s=w.sections[page]
  const home=localLink('home',lang)
  const actions=[]
  if(page==='install')actions.push('<a class="button download" href="'+download+'">'+w.download+' · '+release.mac+'</a>',
    '<a class="button" data-windows href="'+windowsDownload+'">Windows x64 · '+release.windows+'</a>',
    '<a class="inline-link" href="'+repo+'/releases/tag/v'+release.mac+'">'+w.release+' ↗</a>')
  if(page==='support')actions.push('<a class="button download" href="'+repo+'/issues">'+w.issue+' ↗</a>')
  actions.push('<a class="inline-link" href="'+guide(lang)+'">'+w.guide+' ↗</a>')
  const hash='<div class="manual"><a href="'+checksums+'">Mac DMG · '+w.check+'</a><button type="button" hidden id="copy-hash" data-copied="'+w.copied+'" aria-live="polite">'+w.copy+'</button><code id="sha256">'+release.sha256+'</code></div>'
  const windowsHash='<div class="manual"><a href="'+windowsChecksums+'">Windows EXE · '+w.check+'</a></div>'
  const sections=s.blocks.map(({title,body,installer})=>'<section><h2>'+escape(title)+'</h2><p>'+escape(body)+'</p>'+
    (installer==='mac'?hash:installer==='windows'?windowsHash:'')+'</section>')
  const links=languages.map((l,i)=>'<a lang="'+l+'" hreflang="'+l+'" href="'+localLink(page,l)+'"'+(l===lang?' aria-current="page"':'')+'>'+names[i]+'</a>')
  return [
    '<!doctype html><html lang="'+lang+'"><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<meta name="theme-color" content="#08090b"><meta name="referrer" content="no-referrer">',
    '<title>'+escape(heading(page,lang))+'</title><meta name="description" content="'+escape(description(page,lang))+'">',
    '<script src="./locale.js" data-topic="'+page+'"></script>',
    discovery(page,lang),'<link rel="icon" href="./assets/product/icon.svg">',
    '<link rel="stylesheet" href="./night.css"><link rel="stylesheet" href="./chapters.css"><link rel="stylesheet" href="./help.css">',
    page==='install'?'<script src="./help.js" defer></script>':'',
    '</head><body><div class="horizon container help-page">',
    '<header><a class="brand" href="'+home+'" aria-label="'+escape(w.home)+'"><img src="./assets/product/icon.svg" width="46" height="46" alt="">QuotaWink</a>',
    '<nav class="guide-nav" aria-label="'+copy[lang].nav+'">'+topics.map(k=>internal(k,lang,w[k],k===page)).join('')+'</nav></header>',
    '<main class="doc"><span class="kicker">'+w[page]+'</span><h1>'+escape(s.headline)+'</h1><p class="intro">'+escape(s.intro)+'</p>',
    '<div class="guide-actions">'+actions.join('')+'</div>',...sections,
    '</main><footer><a href="'+home+'">← '+w.home+'</a><nav aria-label="'+copy[lang].languages+'">'+links.join('')+'</nav></footer>',
    '</div></body></html>',
  ].join('\n')
}
