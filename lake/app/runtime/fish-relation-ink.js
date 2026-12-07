/* Project real material links in the fish's existing frame; the graph never moves its vertices. */
(function(root){
 'use strict';
 const ns='http://www.w3.org/2000/svg';
 let instance=0;
 const clamp=(v,lo=0,hi=1)=>Math.max(lo,Math.min(hi,v));
 const smooth=t=>{t=clamp(t);return t*t*(3-2*t);};
 const lerp=(a,b,t)=>a+(b-a)*t;
 const near=depth=>.5+.5*depth/(125+Math.abs(depth));
 function atSegment(x,y,e){
  const t=clamp(((x-e.x1)*e.dx+(y-e.y1)*e.dy)/(e.length2||1));
  return {t,distance:Math.hypot(x-e.x1-t*e.dx,y-e.y1-t*e.dy)};
 }
 function crossing(a,b){
  if(a.from===b.from||a.from===b.to||a.to===b.from||a.to===b.to)return;
  const det=a.dx*b.dy-a.dy*b.dx;
  if(Math.abs(det)<.01)return;
  const x=b.x1-a.x1,y=b.y1-a.y1,t=(x*b.dy-y*b.dx)/det,u=(x*a.dy-y*a.dx)/det;
  if(t>.04&&t<.96&&u>.04&&u<.96)return {t,u};
 }
 function chooseOverview(edges,pointCount,bodyLength){
  const budget=Math.min(8,Math.max(3,Math.round(1.25*Math.sqrt(pointCount))));
  const chosen=[],degrees=new Map(),pool=edges.filter(e=>e.valid&&e.length2>4);
  // Choose once per subject. Each successive real link should add legible space.
  while(chosen.length<budget){
   let best=null,bestCost=Infinity;
   for(const e of pool){
    const a=degrees.get(e.from)||0,b=degrees.get(e.to)||0;
    if(e.overview||a>=2||b>=2)continue;
    let cost=Math.hypot(Math.sqrt(e.length2)/bodyLength,(e.z2-e.z1)/1500)+.23*(a+b);
    for(const other of chosen){
     if(crossing(e,other))cost+=.72;
     const midDistance=Math.hypot(e.x1+.5*e.dx-other.x1-.5*other.dx,e.y1+.5*e.dy-other.y1-.5*other.dy)/bodyLength;
     cost+=.32*(1-smooth(midDistance/.12));
    }
    if(cost<bestCost){best=e;bestCost=cost;}
   }
   if(!best)break;
   best.overview=true;chosen.push(best);
   degrees.set(best.from,(degrees.get(best.from)||0)+1);degrees.set(best.to,(degrees.get(best.to)||0)+1);
  }
  return chosen.length>0;
 }
 function recess(e,t,strength,radius){
  if(strength<=e.recess||t<=.03||t>=.97)return;
  e.recess=strength;e.recessAt=t;e.recessWidth=Math.min(.23,radius/Math.max(1,Math.sqrt(e.length2)));
 }
 const waterFar=[91,119,139],waterNear=[193,216,215],litFar=[150,140,124],litNear=[255,225,165];
 function channel(i,depth,light){
  return Math.round(lerp(lerp(waterFar[i],waterNear[i],depth),lerp(litFar[i],litNear[i],depth),light));
 }
 function shade(e){
  const light=e.emphasis;
  const t=e.recessAt,w=e.recessWidth,offsets=[0,Math.max(0,t-w),t,Math.min(1,t+w),1];
  for(let i=0;i<5;i++){
   const stop=e.stops[i],d=near(lerp(e.z1,e.z2,offsets[i]));
   const offset=Math.round(offsets[i]*8192)/8192;
   const r=channel(0,d,light),g=channel(1,d,light),b=channel(2,d,light),rgb=(r<<16)|(g<<8)|b;
   const intensity=lerp(.50+.42*d,.72+.27*d,light);
   const opacity=Math.round(1000*intensity*(i===2?1-e.recess:1))/1000;
   // Gradients invalidate their referencing line whenever a stop mutates.
   // Keep full coordinates on the line itself and publish only visible paint changes.
   if(stop.offset!==offset){stop.offset=offset;stop.element.setAttribute('offset',offset);}
   if(stop.rgb!==rgb){stop.rgb=rgb;stop.element.setAttribute('stop-color','rgb('+r+','+g+','+b+')');}
   if(stop.opacity!==opacity){stop.opacity=opacity;stop.element.setAttribute('stop-opacity',opacity);}
  }
  const avg=near((e.z1+e.z2)*.5);
  const width=lerp(e.baseWidth+.42*avg,1.55+.55*avg,light).toFixed(2);
  if(e.width!==width){e.width=width;e.element.style.strokeWidth=width+'px';}
 }
 function createFishRelationInk(svg,onEdgeHover){
  const defs=document.createElementNS(ns,'defs'),prefix='fish-link-ink-'+(++instance)+'-';
  let edges=[],hovered=null,overviewReady=false;
  function setHover(e){
   if(hovered!==e){hovered=e;onEdgeHover?.(e?.relation??null);}
   return e?.relation??null;
  }
  function rebuild(relations){
   setHover(null);overviewReady=false;defs.replaceChildren();svg.prepend(defs);
   edges=relations.map((r,i)=>{
    const gradient=document.createElementNS(ns,'linearGradient'),stops=[];
    gradient.id=prefix+i;gradient.setAttribute('gradientUnits','userSpaceOnUse');
    for(let j=0;j<5;j++){
     const element=document.createElementNS(ns,'stop');gradient.append(element);stops.push({element});
    }
    defs.append(gradient);r.element.style.stroke='url(#'+gradient.id+')';
    r.element.setAttribute('vector-effect','non-scaling-stroke');r.element.style.pointerEvents='none';r.element.style.strokeLinecap='round';
    return {relation:r,from:r.from,to:r.to,element:r.element,gradient,stops,overview:false,emphasis:0};
   });
  }
  function update(positions,{width,height,bodyLengthPx,dense,active,picked,edge:linkedEdge,fade,dt,enabled=true}){
   if(!positions||!enabled){
    for(const e of edges){e.visible=false;e.element.style.visibility='hidden';}
    setHover(null);return;
   }
   const bodyLength=Math.max(1,bodyLengthPx),focused=active??picked;
   for(const e of edges){
    const a=positions.get(e.from),b=positions.get(e.to);
    e.valid=!!a&&!!b;e.visible=false;e.element.style.visibility=e.valid?'visible':'hidden';
    if(!e.valid)continue;
    e.x1=a.x*width;e.y1=a.y*height;e.x2=b.x*width;e.y2=b.y*height;
    e.z1=a.depth??0;e.z2=b.depth??0;e.dx=e.x2-e.x1;e.dy=e.y2-e.y1;e.length2=e.dx*e.dx+e.dy*e.dy;
    e.weight=Math.min(a.weight??1,b.weight??1);
    for(const k of ['x1','y1','x2','y2'])e.element.setAttribute(k,e[k]);
    e.element.dataset.depthFrom=e.z1.toFixed(1);e.element.dataset.depthTo=e.z2.toFixed(1);
   }
   if(dense&&!overviewReady)overviewReady=chooseOverview(edges,positions.size,bodyLength);
   const visible=[],prominent=[];
   const response=1-Math.exp(-12*dt);
   for(const e of edges){
    if(!e.valid)continue;
    e.hovered=e===hovered||e.relation===linkedEdge||!!linkedEdge&&(
     e.from===linkedEdge.from&&e.to===linkedEdge.to||e.from===linkedEdge.to&&e.to===linkedEdge.from);
    e.incident=e.from===focused||e.to===focused;
    e.visible=true;
    e.element.dataset.overview=String(!!(dense&&e.overview));e.element.classList.toggle('is-edge-hover',e.hovered);
    e.element.classList.toggle('highlight',e.hovered||e.incident);
    const target=e.hovered||e.incident?1:0;
    e.emphasis=lerp(e.emphasis,target,response);
    const baseStroke=dense ? (e.overview ? .72 : .53) : .79;
    e.baseWidth=dense&&!e.overview ? .53 : .64;
    const separation=smooth((Math.sqrt(e.length2)/bodyLength-fade.near)/(fade.far-fade.near));
    // Keep long background strands visible in a dense fish. Wrap weight still
    // belongs to the original grain and can take a strand fully out of view.
    const floor=lerp(dense?Math.max(.36,fade.minimum):fade.minimum,fade.focusedMinimum,e.emphasis);
    e.opacity=e.weight*lerp(1,floor,separation);
    e.element.style.opacity=e.opacity;
    const stroke=lerp(baseStroke,1,e.emphasis).toFixed(3);
    if(e.stroke!==stroke){e.stroke=stroke;e.element.style.strokeOpacity=stroke;}
    for(const k of ['x1','y1','x2','y2'])e.gradient.setAttribute(k,e[k]);
    e.recess=0;e.recessAt=.5;e.recessWidth=.18;visible.push(e);
    if(!dense||e.overview||target||e.emphasis>.08)prominent.push(e);
   }
   // Depth cue only: covered links taper under a nearer projected grain or crossing.
   const radius=clamp(bodyLength*.028,7,16);
   for(let i=0;i<visible.length;i++){
    const e=visible[i];
    for(const [id,p] of positions){
     if(id===e.from||id===e.to||(p.weight??1)<.3)continue;
     const hit=atSegment(p.x*width,p.y*height,e),delta=(p.depth??0)-lerp(e.z1,e.z2,hit.t);
     recess(e,hit.t,.83*smooth(delta/90)*(1-smooth(hit.distance/radius)),radius*1.45);
    }
   }
   // Keep depth cues around the leading strands without comparing every
   // faint background strand with every other one in a dense catalogue.
   for(const e of prominent){
    for(const b of visible){
     const hit=crossing(e,b);if(!hit)continue;
     const delta=lerp(e.z1,e.z2,hit.t)-lerp(b.z1,b.z2,hit.u);
     if(delta>0)recess(b,hit.u,.84*smooth(delta/90),6);
     else recess(e,hit.t,.84*smooth(-delta/90),6);
    }
   }
   for(const e of visible)shade(e);
  }
  // Pointer is observed by the scene. A stationary cursor cannot be stolen by a drifting link.
  function move(x,y){
   let best=null,bestCost=Infinity;
   for(const e of edges){
    if(!e.visible||e.opacity<.045)continue;
    const {distance,t}=atSegment(x,y,e),length=Math.sqrt(e.length2);
    if(Math.min(t,1-t)*length<8||distance>(hovered===e?9:5.5))continue;
    const cost=distance-(hovered===e?2.5:0)-near(lerp(e.z1,e.z2,t));
    if(cost<bestCost){best=e;bestCost=cost;}
   }
   return setHover(best);
  }
  return {rebuild,update,move,clearHover:()=>setHover(null)};
 }
 root.createFishRelationInk=createFishRelationInk;
})(globalThis);
