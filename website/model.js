// Sweep a machined profile around a superellipse. Local-space eye and trim
// coordinates keep the original mark sharp even on very large screens.
import {
  BufferGeometry, BufferAttribute, InterleavedBuffer, InterleavedBufferAttribute,
  DoubleSide, Mesh, PerspectiveCamera, Scene, ShaderMaterial, WebGLRenderer, Vector2,
} from 'three'

const vertex = `
  attribute float band;
  varying vec3 local;
  varying vec3 n;
  varying vec3 point;
  varying float surface;
  void main(){
    point = (modelMatrix*vec4(position,1.)).xyz;
    n = mat3(modelMatrix)*normal;
    local = position;
    surface = band;
    gl_Position = projectionMatrix * viewMatrix * vec4(point,1.);
  }`

const fragment = `
  precision highp float;
  varying vec3 local;
  varying vec3 n;
  varying vec3 point;
  varying float surface;
  uniform vec2 gaze;
  uniform vec2 lid;
  uniform float px;
  uniform float sweep;
  float sat(float v){return clamp(v,0.,1.);}
  float ring(float x,float width){return exp(-x*x/(width*width));}
  float noise(vec2 p){
    vec3 a = fract(vec3(p.xyx)*vec3(.1031,.103,.0973));
    a += dot(a,a.yzx+33.33);
    return fract((a.x+a.y)*a.z);
  }
  vec3 studio(vec3 R, float rough) {
    vec3 key=vec3(.84,.88,1.);
    vec3 gold=vec3(1.,.69,.294);
    float top = R.y+.36*R.x;
    float edge=R.x-.18*R.y;
    float negative=R.y-.38*R.x;
    vec3 col = key*(.05+.15*sat(R.y));
    col+=key*sat(.74-R.x)*ring(top-.51,.18+rough)*.76;
    col+=key*sat(.42-R.x)*ring(top-.63,.033+rough)*1.42;
    col+=key*ring(edge+.63,.054+rough)*(.1+sat(1.2*R.y+.38));
    col+=gold*(.16+sat(1.5*R.x))*ring(top+.18,.048+rough)*1.25;
    col+=gold*sat(R.x+.01)*ring(negative-.55,.09+rough)*1.95;
    col+=gold*sat(-R.x+.02)*ring(top+.78,.08+rough)*1.75;
    col+=gold*ring(edge-.78,.042+rough)*sat(R.y+.55)*1.35;
    return col;
  }
  float eyeShape(vec2 uv,float cut){
    // Rounded flat upper eyelid on the right, set one eighth of a radius above centre.
    float radius=.2415;
    float cap = uv.y-mix(radius+.07,.028,cut);
    float circle=length(uv)-radius;
    float h=max(.044-abs(circle-cap),0.)/.044;
    return max(cap,circle)+h*h*.011;
  }
  void main(){
    vec3 normal=normalize(n);
    vec3 view=normalize(vec3(0.,0.,6.667)-point);
    float facing=sat(dot(normal,view));
    float fres=pow(1.-facing,3.);
    vec3 R=reflect(-view,normal);
    vec3 silver = vec3(.81,.85,.99);
    vec3 gold=vec3(1.,.7,.315);
    float side=sat(normal.x*1.4);
    float top=sat(.5+.5*local.y);
    float grain=noise(local.xy*1900.+local.z*314.);
    float warm=sat(dot(normal,normalize(vec3(.62,.6,-.4))));
    float bounce=sat(dot(normal,normalize(vec3(-.72,-.64,-.35))));
    vec3 spec=studio(R,.02);
    vec3 shell = mix(vec3(.065,.076,.108),vec3(.265,.284,.353),top);
    shell += silver*ring(local.y-.98,.23)*.08;
    shell += silver*ring(local.x+.91,.29)*(.05+.065*top);
    shell += vec3(.065,.035,.016)*ring(local.y+.96,.12);
    shell += spec*(.065+.45*fres);
    shell += (grain-.5)*.039;
    shell += silver*ring((R.y-.36*R.x)-.02-sweep,.08)*.115;
    vec3 col=shell;
    if(surface>.5) {
      // Profile includes a rolled glass lip, a bead-blasted rail, and its narrow inset seam.
      vec3 rail = vec3(.061,.07,.091) + vec3(.11,.123,.146)*sat(normal.y+.22);
      rail += studio(R,.038)*(.22+.28*fres)+gold*(.13*side+.28*warm+.12*bounce);
      rail += .025*(grain-.5)+.022*(noise(vec2(local.z*900.,.9))-.5);
      if(surface<1.5) {
        col=mix(shell,rail,.14)+spec*.10+silver*(.12*top+.035);
      } else if(surface<2.5) {
        col=rail*.83+spec*.48+silver*.105;
      } else if(surface<3.5) {
        col=rail*.088+vec3(.01);
      } else if(surface<4.5) {
        float glint=local.y-.33*local.z;
        col=rail*(.26+.22*top)+gold*(.02*side+.06*warm);
        col+=gold*side*(.21*ring(glint+.45,.175)+.66*ring(glint-.59,.148));
        col+=silver*.08*ring(local.z-.23,.032);
      } else {
        col=rail*.6+spec*.38+gold*(.14+.32*warm);
      }
    }
    float sheen=surface>2.5 && surface<4.5 ? (.12+.2*top+.16*ring(local.y-.48,.29)) : .84;
    col+=sheen*fres*(gold*(1.7*warm+1.12*bounce+.18*side)+silver*(.26+.42*top));
    if(local.z>.3) {
      vec2 p=local.xy;
      float glass=length(vec2(max(abs(p.x)-.371,0.),p.y))-.411;
      if(glass<.045) {
        vec3 inset=vec3(.012,.017,.025)+silver*(.023+.016*top);
        float reflected=p.y-.27*p.x+.23*(R.y-.41*R.x);
        inset+=silver*ring(reflected-.56,.26)*.104;
        inset+=silver*ring(reflected-.56,.27)*smoothstep(.395,.402,reflected)*.044;
        inset+=silver*(.02*ring(glass+.025,.035)+.07*top*ring(glass+.009,.013));
        inset+=gold*(.055*ring(glass+.009,.014))*sat(p.x*1.8);
        inset+=silver*ring(reflected-sweep,.08)*.115;
        vec2 a=p-gaze-vec2(p.x>0.?.345:-.345,0.);
        a.y/=max(.07,lid.x);
        float d=eyeShape(a,p.x>0.?lid.y:0.);
        vec3 yellow=mix(vec3(1.,.70,.155),vec3(1.,.867,.405),sat(.49+a.y*1.7));
        yellow+=vec3(.0,.04,.06)*ring(d+.008,.013);
        inset+=vec3(1.,.57,.07)*(.12*exp(-max(d,0.)*38.)+.052*exp(-max(d,0.)*10.));
        inset=mix(inset,yellow,1.-smoothstep(-px,px,d));
        col*=1.-.54*ring(glass-.012,.014);
        col+=silver*(.15-.24*p.y)*ring(glass-.016,.006);
        col+=gold*.08*ring(glass-.019,.006)*sat(p.x);
        col=mix(col,inset,1.-smoothstep(-px,px,glass));
      }
    }
    gl_FragColor=vec4(col,1.);
  }`

function buildCase() {
  const profile = [
    // Half width, height, normal angle, material of the strip to the next section.
    [.0001,.388,0,0],[.19,.387,1,0],[.41,.384,1.2,0],[.67,.378,1.8,0],[.83,.372,2.6,0],
    [.904,.367,5,0],[.925,.364,10,0],[.941,.360,17,1],[.95,.356,24,1],[.956,.353,29,2],
    [.963,.348,38,2],[.969,.343,46,1],[.976,.334,54,1],[.982,.323,67,2],[.987,.309,76,2],
    [.99,.298,85,3],[.99,.29,90,3],[.99,.273,90,4],[.994,.265,65,2],[.999,.257,83,2],
    [1,.24,90,4],[1,.15,90,4],[1,-.17,90,4],[.999,-.188,94,2],
    [.999,-.195,94,3],[.998,-.212,90,4],[.997,-.223,95,5],[.993,-.245,104,5],
    [.984,-.27,118,5],[.972,-.29,128,5],[.95,-.31,147,4],[.91,-.326,166,4],[.001,-.33,180,4]
  ]
  const vertices=[]
  const count=192
  const tau=Math.PI*2
  for(let i=0;i<=count;i++){
    const rad=i*tau/count, x=Math.cos(rad), y=Math.sin(rad)
    const s=1/Math.pow(x**6+y**6,1/6)
    const scale=Math.hypot(x**5,y**5)
    for(let j=0;j<profile.length;j++){
      const [r,z,deg,band]=profile[j]
      const a=deg*Math.PI/180
      const normal=Math.sin(a)/scale
      const p=[r*x*s,r*y*s,z,x**5*normal,y**5*normal,Math.cos(a)]
      vertices.push(...p,band,...p,j===0?0:profile[j-1][3])
    }
  }
  const indices=[]
  const stride=profile.length*2
  for(let i=0;i<count;i++)for(let j=0;j<profile.length-1;j++){
    const v=i*stride+2*j
    indices.push(v,v+3,v+stride, v+stride,v+3,v+stride+3)
  }
  return [new Float32Array(vertices),new Uint16Array(indices)]
}

function initialize(root) {
  const canvas=root.querySelector('canvas')
  const motion=matchMedia('(prefers-reduced-motion: reduce)')
  const gl=canvas.getContext('webgl2',{alpha:true,antialias:true,powerPreference:'low-power'})
  if (!gl || !window.IntersectionObserver || !window.ResizeObserver) {
    root.classList.add('portrait-only')
    return
  }
  const renderer=new WebGLRenderer({canvas,context:gl,alpha:true,antialias:true})
  renderer.setClearColor(0,0)
  const scene=new Scene()
  const distance=1/.15
  const camera=new PerspectiveCamera(360/Math.PI*Math.atan(1.415/distance),1,1,14)
  camera.position.z=distance

  const [positions,indices]=buildCase()
  const geometry=new BufferGeometry()
  const stride=new InterleavedBuffer(positions,7)
  geometry.setAttribute('position',new InterleavedBufferAttribute(stride,3,0))
  geometry.setAttribute('normal',new InterleavedBufferAttribute(stride,3,3))
  geometry.setAttribute('band',new InterleavedBufferAttribute(stride,1,6))
  geometry.setIndex(new BufferAttribute(indices,1))
  const uniforms={
    gaze:{value:new Vector2()},lid:{value:new Vector2(1,1)},
    px:{value:.001},sweep:{value:4},
  }
  const material=new ShaderMaterial({
    vertexShader:vertex,fragmentShader:fragment,uniforms,side:DoubleSide,
  })
  const wink=new Mesh(geometry,material)
  wink.name='QuotaWink'
  scene.add(wink)
  const eye=uniforms.lid.value
  let x=0,y=0,goalX=0,goalY=0,openness=0,turn=0,depth=0
  let last=0,lastAction=-5000,frame=0,inView=true,over=false,first=true
  let timer=0,broken=false,drag=null,dragged=false
  let size=0
  const requested=()=>Math.min(1536,Math.max(1,Math.round(canvas.clientWidth*Math.min(2.5,devicePixelRatio))))
  function resize(){
    const next=requested()
    if (next!==size) {
      size=next
      renderer.setSize(size,size,false)
      uniforms.px.value=1.48/size
    }
  }
  function fail(){
    broken=true
    root.classList.remove('lit')
    root.classList.add('portrait-only')
  }
  renderer.debug.onShaderError=fail
  function draw(now) {
    frame=0
    if (!inView || document.hidden || broken || gl.isContextLost()) return
    const quiet=motion.matches
    const dt=Math.min(64,Math.max(1,now-last))
    last=now
    const move=1-Math.exp(-dt/110)
    x=quiet?0:x+(goalX-x)*move
    y=quiet?0:y+(goalY-y)*move
    const age=now-lastAction
    const attention=!quiet && age<1100
    const wave=attention ? Math.sin(Math.max(0,age)*.006)*Math.exp(-age*.003) : 0
    const targetOpen=quiet?0:over?1:0
    openness+=(targetOpen-openness)*(1-Math.exp(-dt/76))
    const blink=quiet?0:Math.exp(-(((age-164)/67)**2))
    const targetTurn=quiet||!drag?0:drag.spin
    turn+=(targetTurn-turn)*(1-Math.exp(-dt/(drag?48:147)))
    const p=quiet?0:depth
    wink.rotation.set(.16+y*.21+p*.16,-.38+x*.32+wave*.12+p*.52+turn,.138-y*.052+wave*.09-p*.21,'ZYX')
    uniforms.gaze.value.set(x*.057,-y*.068)
    eye.set(1-blink*.95,1-openness*(1-blink))
    uniforms.sweep.value=attention?age*.0026-1.1:p>0?(p*3.8-1.52):4
    renderer.render(scene,camera)
    if (first&&!broken) {
      root.classList.add('lit')
      root.classList.remove('portrait-only')
      first=false
    }
    const settling=Math.abs(x-goalX)+Math.abs(y-goalY)+Math.abs(openness-targetOpen)+Math.abs(turn-targetTurn)>.002
    if (!quiet && (settling||attention)) request()
  }
  function request(){if(!frame&&inView&&!document.hidden&&!broken)frame=requestAnimationFrame(draw)}
  function rest(){
    goalX=goalY=0
    request()
  }
  function blink(){
    if (motion.matches) return
    lastAction=performance.now()
    request()
  }
  // Drag to look at the edge. Never consume vertical swipes or start a fling.
  root.addEventListener('pointerdown',e=>{
    dragged=false
    if(motion.matches||!e.isPrimary||e.button!==0)return
    drag={id:e.pointerId,start:e.clientX,spin:0,width:root.clientWidth}
    root.setPointerCapture(e.pointerId)
  })
  root.addEventListener('lostpointercapture',()=>{drag=null;request()})
  root.addEventListener('click',e=>{
    if (dragged&&e.detail) { dragged=false;e.stopImmediatePropagation();return }
    blink()
  },true)
  document.addEventListener('pointermove',e=>{
    if(!inView||motion.matches||!e.isPrimary)return
    if(drag && e.pointerId===drag.id){
      const distance=e.clientX-drag.start
      if(Math.abs(distance)>6)dragged=true
      drag.spin=Math.tanh(distance/drag.width*2.7)*1.05
    }else if(e.pointerType==='touch')return
    const r=root.getBoundingClientRect()
    goalX=Math.tanh((e.clientX-r.x-r.width*.5)/r.width*1.25)
    goalY=Math.tanh((e.clientY-r.y-r.height*.5)/r.height*1.16)
    clearTimeout(timer)
    timer=setTimeout(rest,2200)
    request()
  },{passive:true})
  root.addEventListener('pointerenter',()=>{over=true;blink()})
  root.addEventListener('pointerleave',()=>{over=false;request()})
  root.addEventListener('focus',()=>{if(root.matches(':focus-visible')){over=true;blink()}})
  root.addEventListener('blur',()=>{over=false;request()})
  document.addEventListener('visibilitychange',request)
  motion.addEventListener('change',()=>{if(motion.matches){openness=turn=0;rest()}else request()})
  new ResizeObserver(()=>{resize();request()}).observe(root)
  new IntersectionObserver(([entry])=>{inView=entry.isIntersecting;request()}).observe(root)
  canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();root.classList.remove('lit');first=true})
  canvas.addEventListener('webglcontextrestored',request)
  root.addEventListener('qw-depth',event=>{depth=event.detail;request()})
  resize()
  request()
}
function attach(){
  const root=document.getElementById('mascot')
  if(!root)return
  try{initialize(root)}
  catch{root.classList.add('portrait-only')}
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',attach,{once:true})
else attach()
