/* Geometry for purposeful fish contacts. Targets are advice to fish, never
 * positional constraints on ink. Group gap reuses LAKE_SCHOOLING.groupGap. */
(function(root){'use strict';
 const clamp=(v,a,b)=>Math.max(a,Math.min(b,v)),dot=(a,b)=>a.x*b.x+a.y*b.y;
 const sub=(a,b)=>({x:a.x-b.x,y:a.y-b.y}),add=(a,b,k=1)=>({x:a.x+b.x*k,y:a.y+b.y*k});
 const length=a=>Math.hypot(a.x,a.y),unit=(a,fallback={x:1,y:0})=>length(a)>1e-6?{x:a.x/length(a),y:a.y/length(a)}:{...fallback};
 const median=a=>{a=[...a].sort((x,y)=>x-y);return a.length%2?a[a.length>>1]:(a[a.length/2-1]+a[a.length/2])/2;};
 const support=(l,d)=>Math.abs(d.x)*l.width/2+Math.abs(d.y)*l.height/2;
 function describe(labels,fish,previous,dt,settings){
  return labels.map(l=>{const members=fish.filter(f=>l.members.includes(f.id)),old=previous.get(l.id);
   if(!members.length)return{id:l.id,center:{x:l.x,y:l.y},forward:old?.forward??{x:1,y:0},side:old?.side??{x:0,y:1},front:0,back:0,halfWidth:20,speed:0,depth:l.depth,core:[],members:[]};
   const centerOf=f=>f.center??{x:(f.head.x+f.back.x)/2,y:(f.head.y+f.back.y)/2};
   const middle={x:median(members.map(f=>centerOf(f).x)),y:median(members.map(f=>centerOf(f).y))};
   const core=[...members].sort((a,b)=>length(sub(centerOf(a),middle))-length(sub(centerOf(b),middle))).slice(0,Math.max(2,Math.ceil(members.length*.75)));
   let center={x:median(core.map(f=>centerOf(f).x)),y:median(core.map(f=>centerOf(f).y))};
   const a=1-Math.exp(-dt/0.35);if(old&&dt>0)center=add(old.center,sub(center,old.center),a);
   const ordinary=core.filter(f=>!f.interacting),axes=(ordinary.length>=2?ordinary:core).map(f=>unit(f.nativeForward??sub(f.head,f.back))),mean=unit({x:median(axes.map(v=>v.x)),y:median(axes.map(v=>v.y))},old?.forward);
   const desired=old?unit(add(old.forward,sub(mean,old.forward),1-Math.exp(-dt/.65)),mean):mean,side={x:-desired.y,y:desired.x};
   const observed=old&&dt>0?clamp(dot(sub(center,old.center),desired)/dt,0,150):median(core.map(f=>Math.max(0,f.speed||0)*800));
   const speed=old?old.speed+(observed-old.speed)*(1-Math.exp(-dt/.7)):observed;
   const all=core.flatMap(f=>[f.head,f.back]),along=all.map(p=>dot(sub(p,center),desired)),across=all.map(p=>Math.abs(dot(sub(p,center),side)));
   return{id:l.id,center,forward:desired,side,front:Math.max(15,...along),back:Math.max(15,...along.map(x=>-x)),halfWidth:Math.max(15,...across)+12,speed,depth:median(core.map(f=>f.depth)),core:core.map(f=>f.id),members:members.map(f=>f.id)};
  });
 }
 function clearance(point,g,padding=0){const d=sub(point,g.center),along=dot(d,g.forward),side=dot(d,g.side),half=(g.front+g.back)/2,mid=(g.front-g.back)/2;
  // Distance outside the body envelope; long veils never close the whole gap.
  const x=Math.max(0,Math.abs(along-mid)-half),y=Math.max(0,Math.abs(side)-g.halfWidth);return Math.hypot(x,y)-padding;
 }
 function safeSegment(from,to,owner,groups,padding){
  for(const other of groups){if(other.id===owner)continue;const initial=clearance(from,other,padding);let last=initial;
   for(let i=1;i<=12;i++){const q=add(from,sub(to,from),i/12),c=clearance(q,other,padding);
    if(c<0&&(initial>=0||c<last-.1))return false;last=c;}
  }return true;
 }
 // Goal bounds reserve the complete rotated lettering, local glyph movement
 // and retained water-refraction margin BEFORE the three physical walls.
 // They advise fish/spawn placement; no body is clamped into these bounds.
 function titleBounds(l,aspect,settings={}){
  const scale=1000/(settings.viewHeight??1000),inset=(settings.edgeBounceInsetPixels??14)*scale,angle=clamp(Math.abs(settings.maxAngleDegrees??6),0,89)*Math.PI/180;
  const margin=((settings.glyphMaxOffsetPixels??3.2)+(settings.refractionMarginPixels??4))*scale;
  const halfWidth=l.width/2+l.height/2*Math.sin(angle)+margin,halfHeight=l.height/2+l.width/2*Math.sin(angle)+margin;
  const minX=halfWidth,maxX=aspect*1000-inset-halfWidth,minY=inset+halfHeight,maxY=1000-inset-halfHeight;
  return{minX,maxX,minY,maxY,halfWidth,halfHeight,inset,margin,openLeft:true,fits:[minX,maxX,minY,maxY].every(Number.isFinite)&&l.width>0&&l.height>0&&minX<=maxX&&minY<=maxY};
 }
 function fitTarget(p,l,aspect,settings={},allowLeftExit=false){
  const b=titleBounds(l,aspect,settings);if(!b.fits||!Number.isFinite(p.x)||!Number.isFinite(p.y))return null;
  return{x:allowLeftExit?Math.min(p.x,b.maxX):clamp(p.x,b.minX,b.maxX),y:clamp(p.y,b.minY,b.maxY)};
 }
 function inView(p,l,aspect,settings={},from=null){
  const b=titleBounds(l,aspect,settings);if(!b.fits||!Number.isFinite(p.x)||!Number.isFinite(p.y))return false;
  // Left is deliberately absent: it remains the school's exit. Existing ink
  // outside a goal bound may still move inward instead of having that contact
  // swallowed; a target/spawn must use fitTarget's fully visible placement.
  const outside=q=>[Math.max(0,q.x-b.maxX),Math.max(0,b.minY-q.y),Math.max(0,q.y-b.maxY)],after=outside(p),violation=after.reduce((sum,x)=>sum+x,0);
  if(violation<1e-7)return true;if(!from)return false;const before=outside(from);
  return after.every((x,i)=>x<=before[i]+1e-7)&&violation<before.reduce((sum,x)=>sum+x,0)-1e-7;
 }
 function plan(l,position,g,groups,settings,aspect){
  const padding=settings.groupGap+Math.min(l.width,l.height)*.5;
  const lead=settings.frontGap+clamp(g.speed*settings.leadSeconds,0,settings.maxLead);
  const distance=g.front+support(l,g.forward)+lead,front=add(g.center,g.forward,distance),bounds=titleBounds(l,aspect,settings);
  const along=dot(sub(position,g.center),g.forward)-g.front-support(l,g.forward),lateral=Math.abs(dot(sub(position,g.center),g.side));
  if(!bounds.fits)return{target:null,need:true,along,lateral,lead,padding,blocked:true,boundaryAdjusted:false,idealTarget:front};
  const allowLeftExit=g.forward.x<-.1&&front.x<bounds.minX;
  const boundaryAdjusted=front.x>bounds.maxX||front.y<bounds.minY||front.y>bounds.maxY||(!allowLeftExit&&front.x<bounds.minX);
  const offsets=[0,.45,-.45,.85,-.85],raw=offsets.map(k=>add(front,g.side,k*Math.min(g.halfWidth,l.height*.55))),candidates=[];
  const offer=p=>{const q=fitTarget(p,l,aspect,settings,allowLeftExit);if(q&&!candidates.some(x=>length(sub(x,q))<.1))candidates.push(q);};
  for(const p of raw)offer(p);
  if(boundaryAdjusted){
   // A wall may remove the desired front. Try reachable tangential points
   // near that front, while retaining the same foreign-school gap checks.
   const q=fitTarget(front,l,aspect,settings,allowLeftExit),step=Math.max(24,g.halfWidth,l.height*.5);
   if(front.x>bounds.maxX||(!allowLeftExit&&front.x<bounds.minX))for(const sign of [-1,1])offer({x:q.x,y:q.y+sign*step});
   if(front.y<bounds.minY||front.y>bounds.maxY)for(const sign of [-1,1])offer({x:q.x+sign*step,y:q.y});
  }
  const target=candidates.find(p=>inView(p,l,aspect,settings)&&safeSegment(position,p,l.id,groups,padding));
  const need=boundaryAdjusted&&target?length(sub(target,position))>settings.minGlide:along<settings.frontGap+g.speed*2.5||lateral>g.halfWidth*.8;
  return{target:target??null,need,along,lateral,lead,padding,blocked:!target,boundaryAdjusted,idealTarget:front};
 }

 const api={clamp,dot,sub,add,length,unit,support,describe,clearance,safeSegment,titleBounds,fitTarget,inView,plan};
 if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.SchoolTitlePlanning=api;
})(globalThis);
