// This frame is its own small Mac screen. Only demo tabs and locale travel to the parent.
(() => {
  'use strict'
  const notch=document.querySelector('#peek')
  const origin=location.protocol === 'file:' || location.origin === 'null' ? '*' : location.origin
  const notify=()=> {
    if (window.parent!==window) parent.postMessage({
      type:'qw:scene', view:notch.dataset.view, expanded:notch.dataset.state==='open'
    },origin)
  }
  let code='zh-CN'
  QWPeek.initialize(notch,code)
  QWPeek.open('sessions',false)
  new MutationObserver(notify).observe(notch,{attributes:true,attributeFilter:['data-view','data-state']})
  window.addEventListener('message',e=>{
    if(e.source!==parent || e.origin!==(location.protocol==='file:'?'null':location.origin) || e.data?.type!=='qw:demo')return
    const {lang,view}=e.data
    if(code!==lang && ['zh-CN','en','ja','ko'].includes(lang)){
      document.documentElement.lang=code=lang
      QWPeek.setLanguage(code)
    }
    if(['sessions','quota','usage'].includes(view))QWPeek.open(view,false)
  })
  if(window.parent!==window)parent.postMessage({type:'qw:ready'},origin)
})()
