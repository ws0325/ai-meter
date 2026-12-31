(() => {
  'use strict'
  const $ = selector => document.querySelector(selector)
  const all = selector => [...document.querySelectorAll(selector)]
  const copy=window.quotaCopy
  const reduced=matchMedia('(prefers-reduced-motion: reduce)')
  const switchButtons = all('.switcher button');
  const menu = $('#nav');
  const menuToggle = $('#nav-toggle');
  const languageToggle = $('#locale-toggle');
  const languages = $('#languages');
  const viewer = $('#viewer');
  const hints = {island:'islandHint',quota:'quotaHint',usage:'usageHint',sessions:'sessionsHint',overview:'overviewHint',history:'historyHint',reset:'resetHint'};
  const slides = Object.keys(hints);
  let language = 'zh-CN';
  let isPlaying = false;
  let slideIndex = 0;
  let timer;
  let invoker;

  const words = key => copy[language][key];
  const isWindow = key => ['overview','history','reset'].includes(key);
  const src = key => './assets/product/' + (language === 'zh-CN' ? '' : language + '/') +
    key + (isWindow(key) ? '.jpg' : '.png');
  const tools = all('.dock-app')
  const dock = $('#dock'), toolInfo = $('#tool-info')

  function positionTool(){
    const box=dock.getBoundingClientRect()
    const room=box.top-$('.mast').getBoundingClientRect().bottom
    toolInfo.style.setProperty('--dock-height',box.height+'px')
    const desired=toolInfo.hidden?68:toolInfo.offsetHeight+16
    $('.dock-shell').classList.toggle('drop',room<desired&&innerHeight-box.bottom>desired)
  }
  function chooseTool(button) {
    const wasOpen=button?.getAttribute('aria-expanded')==='true'
    tools.forEach(tool=>tool.setAttribute('aria-expanded','false'))
    toolInfo.hidden=true
    if(!button || wasOpen)return
    button.setAttribute('aria-expanded','true')
    const key=button.dataset.tool
    const list=[words('local'),words('live')]
    if(['claude','codex','antigravity-color'].includes(key))list.push(words('cloud'))
    const name=document.createElement('strong')
    name.textContent=button.getAttribute('aria-label')
    toolInfo.replaceChildren(name,...list.map(label=>{
      const span=document.createElement('span')
      span.textContent=label
      return span
    }))
    toolInfo.hidden=false
    positionTool()
  }
  tools.forEach(button=>button.addEventListener('click',()=>chooseTool(button)))
  dock.addEventListener('pointermove',event=>{
    if(event.pointerType!=='mouse'||reduced.matches||innerWidth<841)return
    positionTool()
    const nodes=tools.map(tool=>tool.getBoundingClientRect())
    nodes.forEach((r,i)=>{
      const t=(event.clientX-r.left-r.width/2)/r.width
      const scale=Math.exp(-t*t*.91)
      tools[i].style.setProperty('--grow',1+scale*.39)
      tools[i].style.setProperty('--rise',scale*-13+'px')
    })
  })
  dock.addEventListener('pointerleave',()=>tools.forEach(el=>{
    el.style.removeProperty('--grow')
    el.style.removeProperty('--rise')
  }))
  document.addEventListener('pointerdown',e=>{ if(!toolInfo.hidden&&!e.target.closest('.dock-shell'))chooseTool() })
  $('#try').addEventListener('click',()=>window.QWPeek?.open('quota'))
  $('#mascot').addEventListener('click',()=>window.QWPeek?.open('sessions'))

  const screen=$('#screen')
  const origin=location.protocol==='file:' || location.origin==='null' ? '*' : location.origin
  const mast=$('.mast')
  const navSections=all('#nav a[href^="#"]').map(link=>[link,$(link.hash)])
  const cue=$('#scene-line')
  const cues={sessions:'taskCue',usage:'usageCue',quota:'quotaCue'}
  const tabs=$('.switcher')
  const ledger=$('#ledger-demo')
  const reset=$('#reset-demo')
  let currentDemo='sessions'
  let ready=false
  function positionSwitch(){
    const selected=tabs.querySelector('[aria-pressed=true]')
    if(!selected)return
    tabs.style.setProperty('--wide',selected.offsetWidth+'px')
    tabs.style.setProperty('--offset',selected.offsetLeft+'px')
  }
  function highlight(view){
    if(!Object.hasOwn(cues,view))return
    currentDemo=view
    switchButtons.forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.show===view)))
    cue.textContent=words(cues[view])
    positionSwitch()
  }
  function sendDemo(view){
    if(ready) screen.contentWindow?.postMessage({type:'qw:demo',view,lang:language},origin)
  }
  window.addEventListener('message',e=>{
    if(e.source!==screen.contentWindow || e.origin!==(origin==='*'?'null':origin))return
    if(e.data?.type==='qw:ready'){ ready=true;sendDemo(currentDemo) }
    if(e.data?.type==='qw:scene')highlight(e.data.view)
  })
  screen.addEventListener('load',()=>{ready=true;sendDemo(currentDemo)})
  switchButtons.forEach(b=>b.addEventListener('click',()=>{
    highlight(b.dataset.show)
    sendDemo(b.dataset.show)
  }))
  new ResizeObserver(positionSwitch).observe(tabs)
  new ResizeObserver(positionTool).observe(dock)
  document.fonts.ready.then(()=>{positionSwitch();tabs.classList.add('ready')})

  function showControl(el){
    const rect=el.getBoundingClientRect()
    if(rect.bottom>innerHeight-8||rect.top<50) el.scrollIntoView({block:'center',behavior:reduced.matches?'instant':'smooth'})
  }
  $('#simulate').addEventListener('click',()=>{
    showControl(reset)
    window.QWReset.simulate()
  })
  $('#calculate').addEventListener('click',()=>{
    window.QWLedger.show($('.qwl').dataset.page==='value'?'usage':'value')
    showControl(ledger)
  })
  function updateLedger(){
    $('#calculate span').textContent=words($('.qwl').dataset.page==='value'?'historyChart':'measure')
    $('#calculate use').setAttribute('href',$('.qwl').dataset.page==='value'?'#i-ChartNoAxesColumn':'#i-Calculator')
  }
  ledger.addEventListener('qw-ledger-change',updateLedger)
  $('#dock').addEventListener('keydown',e=>moveFocus(tools,e))
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!toolInfo.hidden)chooseTool()})
  document.addEventListener('focusin',e=>{if(!toolInfo.hidden&&!dock.contains(e.target))chooseTool()})
  function setLanguage(key) {
    if (!Object.hasOwn(copy,key)) key = 'zh-CN'
    const changed=language!==key
    language=key
    if(!viewer.open && slide.getAttribute('src')!==src('island')) slide.src=src('island')
    document.documentElement.lang=key
    document.title=words('title')
    $('meta[name="description"]').content=words('summary')
    all('[data-i]').forEach(el=>{el.textContent=words(el.dataset.i)})
    all('[data-label]').forEach(el=>el.setAttribute('aria-label',words(el.dataset.label)))
    all('[data-title]').forEach(el=>el.setAttribute('title',words(el.dataset.title)))
    all('[data-guide]').forEach(el=>el.href='https://github.com/ws0325/quotawink/blob/main/docs/GUIDE.'+key+'.md')
    all('#languages button').forEach(button=>button.setAttribute('aria-pressed',String(button.lang===key)))
    const guideSuffix=key==='zh-CN'?'.html?lang=zh-CN':'.'+key+'.html'
    all('[data-help]').forEach(el=>el.href='./'+el.dataset.help+guideSuffix)
    if(changed){
      window.QWPeek.setLanguage(key)
      window.QWLedger.setLanguage(key)
      window.QWReset.setLanguage(key)
      chooseTool()
    }
    highlight(currentDemo)
    sendDemo()
    updateLedger()
  }
  let scheduled=false
  function updatePosition(){
    scheduled=false
    mast.classList.toggle('compact',window.scrollY>42)
    if (!toolInfo.hidden || dock.matches(':hover')) positionTool()
    const edge=innerHeight*.36
    for(const [link,section] of navSections) {
      const box=section.getBoundingClientRect()
      if(box.top<=edge&&box.bottom>edge)link.setAttribute('aria-current','location')
      else link.removeAttribute('aria-current')
    }
  }
  window.addEventListener('scroll',()=>{
    if(!scheduled){scheduled=true;requestAnimationFrame(updatePosition)}
  },{passive:true})
  updatePosition()
  function toggleMenu(isOpen, keyboard = false) {
    menuToggle.setAttribute('aria-expanded',String(isOpen));
    menuToggle.querySelector('use').setAttribute('href', isOpen ? '#i-X' : '#i-Menu');
    menu.classList.toggle('open',isOpen);
    if (isOpen && keyboard) menu.querySelector('a').focus({preventScroll:true});
  }
  function toggleLanguages(isOpen) {
    languages.hidden = !isOpen;
    languageToggle.setAttribute('aria-expanded',String(isOpen));
    if (isOpen) languages.querySelector('button').focus({preventScroll:true});
  }
  menuToggle.addEventListener('click', event => {
    toggleLanguages(false);
    toggleMenu(!menu.classList.contains('open'), event.detail === 0);
  });
  languageToggle.addEventListener('click', () => {
    toggleMenu(false);
    toggleLanguages(languages.hidden);
  });
  menu.addEventListener('click',e => {
    const link = e.target.closest('a');
    if (!link || !menu.classList.contains('open')) return;
    toggleMenu(false);
    if (link.hash) {
      const dest = $(link.hash);
      dest.tabIndex = -1;
      dest.focus({preventScroll:true});
    } else menuToggle.focus();
  });
  for (const event of ['click','focusin']) {
    document.addEventListener(event,e => {
      if (!e.target.closest('.locale') && !languages.hidden) toggleLanguages(false);
      if (!e.target.closest('#nav,#nav-toggle') && menu.classList.contains('open')) toggleMenu(false);
    });
  }
  document.addEventListener('keydown',e => {
    if (e.key !== 'Escape' || viewer.open) return;
    if (!languages.hidden) { toggleLanguages(false); languageToggle.focus(); }
    if (menu.classList.contains('open')) { toggleMenu(false); menuToggle.focus(); }
  });
  matchMedia('(max-width:1120px)').addEventListener('change',()=>toggleMenu(false));
  all('#languages button').forEach(button => button.addEventListener('click',() => {
    setLanguage(button.lang);
    const remembered=window.QWLocale?.remember(language)
    toggleLanguages(false);
    languageToggle.focus();
    const url = new URL(location.href);
    if(document.documentElement.hasAttribute('data-production')){
      url.pathname=url.pathname.slice(0,url.pathname.lastIndexOf('/')+1)+(language==='zh-CN'?'index':language)+'.html'
      if(!remembered && language==='zh-CN')url.searchParams.set('lang',language)
      else url.searchParams.delete('lang')
      const match=$('link[hreflang="'+language+'"]')
      if(match)$('link[rel=canonical]').href=match.href
    } else url.searchParams.set('lang',language)
    try { history.replaceState(null,'',url); } catch { /* Local file viewers may disallow URL changes. */ }
  }));
  function moveFocus(items, key, activate = false) {
    const offset = {ArrowLeft:-1,ArrowRight:1,ArrowDown:1,ArrowUp:-1}[key.key];
    if (!offset && !['Home','End'].includes(key.key)) return;
    key.preventDefault();
    const i = items.indexOf(document.activeElement);
    const next = key.key === 'Home' ? 0 : key.key === 'End' ? items.length - 1 : (i + offset + items.length) % items.length;
    items[next].focus({preventScroll:true});
    if (activate) items[next].click();
  }
  $('.switcher').addEventListener('keydown',e => moveFocus(switchButtons,e,true));
  languages.addEventListener('keydown',e => moveFocus(all('#languages button'),e));
  // Warm just the localized first frame. The tour timer runs only while a frame is visible.
  const play = $('#play');
  const slide = $('#slide');
  const projection = $('.projection');
  let slideRequest = 0;
  function schedule() {
    clearTimeout(timer);
    if (!isPlaying || !viewer.open || document.hidden || projection.dataset.image !== 'ready') return;
    timer = setTimeout(() => {
      if (slideIndex === slides.length-1) playback(false);
      else showSlide(slideIndex + 1);
    },5200);
  }
  function playback(playing) {
    isPlaying = playing;
    play.setAttribute('aria-label',words(playing ? 'pause' : 'play'));
    play.querySelector('use').setAttribute('href',playing ? '#i-Pause' : '#i-Play');
    $('.caption').setAttribute('aria-live',playing ? 'off' : 'polite');
    schedule();
  }
  function showSlide(index) {
    slideRequest++;
    clearTimeout(timer);
    slideIndex = (index + slides.length) % slides.length;
    const name = slides[slideIndex];
    projection.dataset.image = 'loading';
    projection.setAttribute('aria-busy','true');
    projection.setAttribute('aria-label',words('zoom'));
    $('.slide-error').textContent = '';
    projection.dataset.view = name;
    projection.classList.toggle('desktop',isWindow(name));
    projection.classList.remove('magnified');
    projection.setAttribute('aria-pressed','false');
    slide.alt = words(name+'Alt');
    $('#slide-title').textContent = name === 'reset' ? 'One Reset' : words(name);
    $('#slide-hint').textContent = words(hints[name]);
    $('.count').textContent = (slideIndex+1)+' / '+slides.length;
    if (slide.getAttribute('src') !== src(name) || (slide.complete && !slide.naturalWidth)) {
      slide.src = src(name);
    } else if (slide.complete) {
      revealSlide();
    }
  }
  // Firefox can reject decode() while it is still switching image requests.
  // Decode after load, including the already-cached first frame on reopen.
  slide.addEventListener('load',revealSlide);
  slide.addEventListener('error',revealSlide);
  async function revealSlide() {
    if (!viewer.open || !slide.complete || projection.dataset.image !== 'loading') return;
    const request = slideRequest;
    // A late decode (or a cancelled request) must never replace the current frame.
    try {
      await slide.decode();
    } catch {
      if (request !== slideRequest || !viewer.open) return;
      projection.dataset.image = 'error';
      projection.setAttribute('aria-busy','false');
      projection.setAttribute('aria-label',words('slideError'));
      $('.slide-error').textContent = words('slideError');
      playback(false);
      return;
    }
    if (request !== slideRequest || !viewer.open) return;
    projection.dataset.image = 'ready';
    projection.setAttribute('aria-busy','false');
    if (!reduced.matches) slide.animate([{opacity:.2,transform:'translateY(4px)'},{opacity:1,transform:'none'}],{duration:280,easing:'ease-out'});
    schedule();
  }
  function openViewer(name,autoplay,button) {
    invoker = button;
    viewer.showModal();
    showSlide(slides.indexOf(name));
    playback(autoplay && !reduced.matches);
  }
  const watch = $('#watch');
  watch.addEventListener('click',() => openViewer('island',true,watch));
  all('[data-zoom]').forEach(b=>b.addEventListener('click',()=>openViewer(b.dataset.zoom,false,b)));
  $('#exit').addEventListener('click',()=>viewer.close());
  viewer.addEventListener('click',e=>{if(e.target===viewer) viewer.close();});
  viewer.addEventListener('close',()=>{playback(false); invoker?.focus({preventScroll:true});});
  function navigate(step) { playback(false); showSlide(slideIndex+step); }
  $('#back').addEventListener('click',()=>navigate(-1));
  $('#next').addEventListener('click',()=>navigate(1));
  play.addEventListener('click',()=>{
    if(!isPlaying && slideIndex===slides.length-1) showSlide(0);
    playback(!isPlaying);
  });
  viewer.addEventListener('keydown',e=>{
    if(projection.classList.contains('magnified') && e.target === projection) return;
    if (e.key==='ArrowRight' || e.key==='ArrowLeft') {
      e.preventDefault();
      navigate(e.key==='ArrowRight'?1:-1);
    }
  });
  let startPoint=null, swiped=false
  projection.addEventListener('pointerdown',e=>{
    swiped=false
    startPoint=e.isPrimary && e.pointerType!=='mouse' && !projection.classList.contains('magnified') ? {x:e.clientX,y:e.clientY} : null
  })
  projection.addEventListener('pointerup',e=>{
    if (!startPoint||!e.isPrimary) return
    const delta=e.clientX-startPoint.x, tilt=e.clientY-startPoint.y
    startPoint=null
    if(Math.abs(delta)>38&&Math.abs(delta)>1.45*Math.abs(tilt)){
      swiped=true
      navigate(delta<0?1:-1)
    }
  })
  projection.addEventListener('pointercancel',()=>{startPoint=null})
  projection.addEventListener('click',event=>{
    if(swiped&&event.detail){swiped=false;return}
    if(projection.dataset.image==='error') return showSlide(slideIndex);
    if(projection.dataset.image!=='ready') return;
    playback(false);
    const on = projection.classList.toggle('magnified');
    projection.setAttribute('aria-pressed',String(on));
    if(on) {
      projection.scrollLeft = (projection.scrollWidth - projection.clientWidth) / 2;
      projection.scrollTop = (projection.scrollHeight - projection.clientHeight) / 2;
    }
  });
  document.addEventListener('visibilitychange',schedule);
  reduced.addEventListener('change',()=>{ if (reduced.matches) playback(false); });
  language=window.QWLocale?.lang ?? document.documentElement.lang
  window.QWPeek.initialize($('#peek'),language)
  window.QWReset.initialize(reset,language)
  window.QWLedger.initialize(ledger,language)
  setLanguage(language)
})()
