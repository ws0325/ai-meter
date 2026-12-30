// The image is a tilted elliptical ring. Two independently projected sets of
// flecks use the same ellipse, in image coordinates (800 by 500). The nearer
// dust crosses the lip of the machined case, never the controls or the text.
(() => {
  'use strict'
  const $=s=>document.querySelector(s)
  const hero=$('.hero'), scene=$('.universe'), character=$('#mascot')
  const monitor=$('.monitor'), landscape=$('.landscape')
  const theater=$('.theater'), closing=$('.closing')
  const motion=matchMedia('(prefers-reduced-motion: reduce)')
  const mobile=matchMedia('(max-width: 840px)')
  const lowData=navigator.connection?.saveData
  const reduced=()=>motion.matches||lowData
  const clamp=v=>Math.max(0,Math.min(v,1))
  const ramp=v=>{const p=clamp(v);return p*p*(3-2*p)}
  const px=v=>v.toFixed(2)+'px'
  function makeDust(selector,near){
    const node=$(selector)
    const ctx=node.getContext('2d')
    if(!ctx)return ()=>{}
    let seed=near?3313:20093
    const random=()=>((seed=(seed*1664525+1013904223)>>>0)/4294967296)
    const count=near?45:190
    const points=Array.from({length:count},()=>{
      const a=near?.12+random()*2.8:random()*Math.PI*2
      const k=.83+random()*.28
      const b=near?112+random()**2*62:82+(random()-.55)*27
      return {a,k,b,phase:random()*Math.PI*2,r:near?.6+random()**4*5.8:.28+random()**4*.85,
        speed:(.7+.6*random())*(near?.000043:.000021),light:.20+random()*.57}
    })
    const sprite=document.createElement('canvas')
    sprite.width=sprite.height=80
    const pen=sprite.getContext('2d')
    const glow=pen.createRadialGradient(40,40,0,40,40,40)
    glow.addColorStop(0,'#fff0c4')
    glow.addColorStop(.13,'#ffde91')
    glow.addColorStop(.32,'#eaa35d99')
    glow.addColorStop(1,'#f7a04500')
    pen.fillStyle=glow
    pen.fillRect(0,0,80,80)
    let width=0,height=0
    function resize(){
      width=Math.min(1820,Math.round(node.clientWidth*Math.min(devicePixelRatio,2)))
      height=Math.round(width*.625)
      node.width=width;node.height=height
      ctx.setTransform(width/800,0,0,height/500,0,0)
      ctx.globalCompositeOperation='lighter'
    }
    new ResizeObserver(()=>{resize();request()}).observe(node)
    resize()
    return (time,parallax,quiet)=>{
      ctx.clearRect(0,0,800,500)
      if(quiet||width<1)return
      for(const s of points){
        const t=s.a+(time*s.speed+parallax*(near?.43:.18))/s.k
        const x=403*s.k*Math.cos(t),y=s.b*s.k*Math.sin(t)
        if(near&&y<20)continue
        const u=408+.973*x+.229*y
        const v=223-.229*x+.973*y
        const brightness=.5+.5*Math.sin(time*.0028+s.phase)
        const radius=s.r*(near?1.35:2.15)*(.8+.42*brightness)
        const alpha=s.light*(.34+.58*brightness**4)*(near&&s.r>2?.48:1)
        ctx.globalAlpha=alpha*clamp((480-v)/65)
        ctx.drawImage(sprite,u-radius,v-radius,radius*2,radius*2)
      }
    }
  }

  let active=true,scheduled=0,last=0,travel=0,until=0
  let aimX=0,aimY=0,x=0,y=0,dustAt=0,prevP=-1
  const far=makeDust('#stardust',false)
  const near=makeDust('#drift',true)
  function request(){
    if (!scheduled&&!document.hidden)scheduled=requestAnimationFrame(paint)
  }
  function paint(now){
    scheduled=0
    const quiet=reduced(),dt=Math.min(42,now-last)
    last=now
    if(active){
      const sm=mobile.matches
      const distance=clamp(scrollY/Math.max(1,scene.offsetTop+scene.clientHeight*.65))
      const p=quiet?0:distance
      const smooth=1-Math.exp(-dt/195)
      x=quiet?0:x+(aimX-x)*smooth
      y=quiet?0:y+(aimY-y)*smooth
      const amount=Math.min(innerWidth/1440,1.15)*(sm?.83:1)
      const intensity=Math.min(scene.clientHeight,innerHeight)*p
      const level=scene.style
      level.setProperty('--far-x',px((-22*p-12*x)*amount))
      level.setProperty('--far-y',px(intensity*.32-y*10*amount))
      level.setProperty('--mid-x',px((26*p+4*x)*amount))
      level.setProperty('--mid-y',px(intensity*.102+5*y*amount))
      level.setProperty('--near-x',px((86*p+32*x)*amount))
      level.setProperty('--near-y',px(-intensity*.236+23*y*amount))
      level.setProperty('--orbit-turn',(p*5+x*.85).toFixed(2)+'deg')
      if(prevP!==p)character.dispatchEvent(new CustomEvent('qw-depth',{detail:p}))
      const moving=now<until||Math.abs(x-aimX)+Math.abs(y-aimY)>.004
      if(!quiet&&moving)travel+=dt
      if(quiet||now-dustAt>33||prevP!==p){
        far(travel,p,quiet)
        near(travel,p,quiet)
        dustAt=now
      }
      prevP=p
      if(moving&&!quiet)request()
    }
    if(theaterVisible){
      const top=theater.getBoundingClientRect().top+monitor.offsetTop
      const enter=quiet?1:ramp((innerHeight-top)/(innerHeight*.66))
      const exit=quiet?0:ramp(-top/monitor.offsetHeight)
      const tilt=(1-enter)
      monitor.style.transform=quiet?'none':'perspective(1780px) translate3d(0,'+px(26*tilt)+',0) rotateX('+(tilt*16).toFixed(3)+'deg) scale('+(1-tilt*.096).toFixed(4)+')'
      landscape.style.transform='scale('+(1.2+.14*tilt+.06*exit).toFixed(4)+') translateY('+px(-exit*6)+')'
    }
    if(endVisible){
      const top=closing.getBoundingClientRect().top
      closing.style.setProperty('--echo',px(quiet?0:Math.max(0,top)*.13))
    }
  }
  let theaterVisible=true,endVisible=false
  const observer=new IntersectionObserver(entries=>{
    for(const entry of entries){
      if(entry.target===hero)active=entry.isIntersecting
      if(entry.target===theater)theaterVisible=entry.isIntersecting
      if(entry.target===closing)endVisible=entry.isIntersecting
    }
    request()
  },{rootMargin:'90px 0px'})
  ;[hero,theater,closing].forEach(section=>observer.observe(section))
  function play(ms){if(active&&!reduced()){until=performance.now()+ms;request()}}
  if(!reduced())play(2300)
  hero.addEventListener('pointermove',e=>{
    if(reduced()||!active||e.pointerType==='touch')return
    aimX=e.clientX/innerWidth*2-1
    aimY=e.clientY/innerHeight*2-1
    play(800)
  },{passive:true})
  hero.addEventListener('pointerleave',()=>{aimX=aimY=0;play(750)})
  window.addEventListener('scroll',request,{passive:true})
  window.addEventListener('resize',request,{passive:true})
  document.addEventListener('visibilitychange',request)
  motion.addEventListener('change',request)
  new ResizeObserver(request).observe(theater)
  request()

  // The content exists at normal contrast without scripts. Start transitions
  // only as each chapter arrives, and never hide an already focused control.
  const entrance=new IntersectionObserver(entries=>{
    for(const {target,isIntersecting} of entries){
      if(!isIntersecting)continue
      entrance.unobserve(target)
      if(reduced()||target.contains(document.activeElement))continue
      const isScreen=target===monitor
      const frames=isScreen?[{opacity:.28},{opacity:1}]:
        [{opacity:.12,transform:'translateY(24px)'},{opacity:1,transform:'translateY(0)'}]
      const anim=target.animate(frames,{duration:680,easing:'cubic-bezier(.2,.74,.25,1)'})
      const finish=()=>anim.finish()
      target.addEventListener('focusin',finish,{once:true})
      anim.finished.then(()=>target.removeEventListener('focusin',finish),()=>{})
    }
  },{rootMargin:'0px 0px -26px'})
  document.querySelectorAll('[data-enter]').forEach(el=>entrance.observe(el))
})()
