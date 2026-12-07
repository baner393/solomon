/* Moving displaced-volume dipole adapted from Evan Wallace Water.moveSphere
 * (MIT, Copyright 2011 Evan Wallace; accepted water vendor/evan/water.js).
 * Fish-specific ellipse, depth attenuation and alternating tail forcing are
 * new. Stamps add to the existing height field; they are not drawn ring sprites.
 */
(function(root){'use strict';const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
 function createFishWakeModel(){const memory=new Map();let sources=0,energy=0,last=[];
  function volume(f,cell){const depth=Math.max(0,f.depth-(f.halfHeight||.2)),speed=Math.max(0,f.speed||0),coupling=Math.exp(-depth/(.50+.07*Math.min(speed,4))),broad=1+Math.min(3,depth)*.42,halfLength=Math.max(cell*1.7,(f.halfLength||1)*(.78+.15*Math.abs(Math.sin(f.pitch||0))))*broad,halfWidth=Math.max(cell*1.3,(f.halfWidth||.35)*.95)*broad*(1+.25*Math.abs(Math.sin(f.roll||0)));
   return{x:f.x,z:f.z,tx:f.tx,tz:f.tz,halfLength,halfWidth,amplitude:.028*coupling*(.85+.15*Math.min(speed,5)**1.3)*[1,.72,.48][f.tier],coupling,depth,phase:f.phase||0,roll:f.roll||0,pitch:f.pitch||0,turn:f.turnRate||0,speed};}
  function step(fish,dt,cell=.5){const stamps=[],seen=new Set();for(const f of fish){seen.add(f.id);const q=volume(f,cell),old=memory.get(f.id);memory.set(f.id,{...q,laps:f.laps});if(!old||old.laps!==f.laps||Math.hypot(q.x-old.x,q.z-old.z)>15)continue;
    const moved=Math.hypot(q.x-old.x,q.z-old.z),changed=Math.abs(q.amplitude-old.amplitude);if(moved>1e-7||changed>1e-7){stamps.push({...old,strength:old.amplitude,kind:0,id:f.id},{...q,strength:-q.amplitude,kind:0,id:f.id});}
    const tail=Math.sin(q.phase)*(1+.35*Math.abs(q.roll)),power=.006*q.coupling*Math.min(5,q.speed)**1.55*(.3+.7*(f.effort||0))*dt,turn=clamp(q.turn,-1,1),tailX=q.x-q.tx*q.halfLength*.85,tailZ=q.z-q.tz*q.halfLength*.85;
    if(power>1e-7)for(const sign of [-1,1]){const side=q.halfWidth*(.7+.18*Math.abs(q.roll));stamps.push({x:tailX-q.tz*side*sign,z:tailZ+q.tx*side*sign,tx:q.tx*Math.cos(turn*.18)-q.tz*Math.sin(turn*.18),tz:q.tx*Math.sin(turn*.18)+q.tz*Math.cos(turn*.18),halfLength:q.halfLength*.70,halfWidth:Math.max(cell*1.1,q.halfWidth*.70),strength:sign*tail*power,kind:1,id:f.id});}
   }for(const id of memory.keys())if(!seen.has(id))memory.delete(id);sources+=stamps.length;energy=stamps.reduce((sum,s)=>sum+Math.abs(s.strength),0);last=fish.map(f=>{const v=volume(f,cell);return{id:f.id,depth:f.depth,speed:f.speed,coupling:v.coupling,width:v.halfWidth,length:v.halfLength,roll:f.roll,pitch:f.pitch}});return stamps;
  }
  return{step,reset:()=>{memory.clear();sources=0;energy=0;last=[]},snapshot:()=>({sources,lastImpulse:energy,fish:last}),volume};
 }
 const api={createFishWakeModel};if(typeof module!=='undefined'&&module.exports)module.exports=api;else Object.assign(root,api);
})(globalThis);
