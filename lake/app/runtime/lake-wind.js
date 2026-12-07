/* One seeded, continuous breeze for the existing lake and Shan Shui willows.
 * Random targets are eased over 14-26 seconds, not re-randomised each frame.
 * Fixed-step phase integration makes branch/leaf frequency follow actual wind.
 */
(function(root){'use strict';const clamp=(x,a,b)=>Math.max(a,Math.min(b,x)),smooth=u=>u*u*u*(u*(u*6-15)+10);
 function createLakeWind(options={}){
  const query=options instanceof URLSearchParams?options:null;let seed=Number(query?.get('windSeed')??options.seed);if(!Number.isFinite(seed)||seed===0)seed=typeof crypto!=='undefined'&&crypto.getRandomValues?crypto.getRandomValues(new Uint32Array(1))[0]:Math.floor(Math.random()*0xFFFFFFFF);seed>>>=0;const initialSeed=seed;
  const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296),enabled=query?query.get('wind')!=='0':options.enabled!==false,requested=Number(query?.get('windStrength')??options.strength??1),strength=Number.isFinite(requested)?clamp(requested,0,1.6):1;
  const settings={enabled,strength};let time=0,accumulator=0,lastNow=null,manual=false,phaseBranch=0,phaseLeaf=0,maxNodeSpeed=0,transition={at:0,from:enabled?strength:0,to:enabled?strength:0};const keys=[],nodes=new Map();const frontSpeed=6;
  let last={time:0,speed:1.08+random()*.25,direction:-.12+random()*.24};
  function ensure(t){while(!keys.length||keys.at(-1).end<t){const duration=14+random()*12,nextSpeed=.55+random()*1.95,nextAngle=-.35+random()*.70,k={start:last.time,end:last.time+duration,s0:last.speed,s1:nextSpeed,a0:last.direction,a1:nextAngle,gust:.10+random()*.45};keys.push(k);last={time:k.end,speed:nextSpeed,direction:nextAngle};}}
  function gainAt(t){const u=clamp((t-transition.at)/3,0,1);return transition.from+(transition.to-transition.from)*smooth(u)}
  function rawAt(t){t=Math.max(0,80+t);ensure(t);let lo=0,hi=keys.length-1;while(lo<hi){const m=(lo+hi)>>1;if(keys[m].end<t)lo=m+1;else hi=m;}const k=keys[lo],u=clamp((t-k.start)/(k.end-k.start),0,1),e=smooth(u);return{rawSpeed:k.s0+(k.s1-k.s0)*e+k.gust*Math.sin(Math.PI*u)**2,direction:k.a0+(k.a1-k.a0)*e};}
  let center=null,centerTime,centerTransition;
  function centerAt(t){
   if(center&&Object.is(centerTime,t)&&centerTransition===transition)return center;
   const raw=rawAt(t),gain=gainAt(t);
   center={time:t,...raw,speed:raw.rawSpeed*gain,x:Math.cos(raw.direction),z:Math.sin(raw.direction),gain};
   centerTime=t;centerTransition=transition;return center;
  }
  // Keep the shared center private: callers may mutate any public sample.
  function at(t){return{...centerAt(t),enabled:settings.enabled,seed:initialSeed};}
  // Advect a gust front through x/z. Height tilts its arrival and adds shear.
  // The world scale is inherited from the authored lake, so 6 m/s is a visual
  // gust-front transport scale, not a weather reconstruction of the scene.
  function sampleAt(x,z,height=0,t=time){const center=centerAt(t),delay=(x*center.x+z*center.z)/frontSpeed-height*.22,raw=rawAt(t-delay),shear=1+.12*Math.log1p(Math.max(0,height));return{time:t,delay,direction:raw.direction,x:Math.cos(raw.direction),z:Math.sin(raw.direction),speed:Math.min(4.8,raw.rawSpeed*center.gain*shear),rawSpeed:raw.rawSpeed,height};}
  function node(id,position,kind='leaf'){let n=nodes.get(id);if(!n){const s=sampleAt(position.x,position.z,position.height);n={id,...position,kind,speed:s.speed,phaseBranch,phaseLeaf,delay:s.delay};nodes.set(id,n)}else Object.assign(n,position);return n;}
  function step(){const s=centerAt(time+1/120);phaseBranch+=(.30+.22*s.speed)/60;phaseLeaf+=(1.2+1.55*s.speed)/60;maxNodeSpeed=0;for(const n of nodes.values()){const target=sampleAt(n.x,n.z,n.height,time+1/120),response=n.kind==='branch'?2.2:n.kind==='twig'?.85:.28;n.speed+=(target.speed-n.speed)*(1-Math.exp(-1/(60*response)));n.phaseBranch+=(.30+.22*n.speed)/60;n.phaseLeaf+=(1.2+1.55*n.speed)/60;n.delay=target.delay;n.targetSpeed=target.speed;maxNodeSpeed=Math.max(maxNodeSpeed,n.speed);}time+=1/60;}
  function advance(dt){accumulator+=Math.max(0,dt);while(accumulator+1e-9>=1/60){step();accumulator=Math.max(0,accumulator-1/60)}}
  function frame(now){if(manual)return;const dt=lastNow===null?0:clamp((now-lastNow)/1000,0,.1);lastNow=now;advance(dt)}
  function change(){transition={at:time,from:gainAt(time),to:settings.enabled?settings.strength:0}}
  if(typeof document!=='undefined')document.addEventListener('visibilitychange',()=>{lastNow=null;accumulator=0});
  const api={settings,frame,advance,at,sampleAt,node,nodesSnapshot:()=>[...nodes.values()].map(n=>({...n})),snapshot:()=>({...at(time),phaseBranch,phaseLeaf,frontSpeed,nodeCount:nodes.size,maxNodeSpeed}),setEnabled:v=>{settings.enabled=!!v;change()},setStrength:v=>{settings.strength=clamp(Number(v)||0,0,1.6);change()},manual:v=>{manual=!!v;lastNow=null;accumulator=0},get time(){return time}};return api;
 }
 const api={createLakeWind};if(typeof module!=='undefined'&&module.exports)module.exports=api;else Object.assign(root,api);
})(globalThis);
