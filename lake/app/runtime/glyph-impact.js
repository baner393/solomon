/* Local, critically damped letter response; never translates the title body. */
(function(root){'use strict';
 function nearest(glyphs,point,rect,angle){const c=Math.cos(angle),s=Math.sin(angle),dx=point.x-(rect[0]+rect[2]/2),dy=point.y-(rect[1]+rect[3]/2),x=c*dx+s*dy+rect[2]/2,y=-s*dx+c*dy+rect[3]/2;
  let index=0,d=Infinity;for(const g of glyphs){const q=Math.hypot(x-g.center.x*rect[2],y-g.center.y*rect[3]);if(q<d){d=q;index=g.index;}}return index;
 }
 function offset(age,amplitude,peak=.09){if(age<0||age>.8)return 0;const t=age/peak;return amplitude*t*Math.exp(1-t);}
 function createGlyphImpact(settings){const hits=new Map(),seen=new Map();
  return{update(id,events,time,glyphs,rect,angle,scale=1,reduced=false){
   let letters=hits.get(id);if(!letters){letters=new Map();hits.set(id,letters);}const last=seen.get(id)??new Set();seen.set(id,last);
   for(const e of events.filter(e=>e.id===id)){const key=e.sequence??[e.time,e.fishId,e.glyphIndex,e.point.x,e.point.y].join('|');if(last.has(key))continue;last.add(key);
    const point={x:e.point.x*scale,y:e.point.y*scale},direction=e.direction??{x:e.predictedRest.x-e.point.x,y:e.predictedRest.y-e.point.y},n=Math.hypot(direction.x,direction.y)||1,c=Math.cos(angle),s=Math.sin(angle),index=e.glyphIndex??nearest(glyphs,point,rect,angle);
    letters.set(index,{at:e.time,amplitude:(e.feedbackScale??1)*(e.part==='body'?.35:e.part==='tail'?.45+.55*(e.strength??0):1),x:(c*direction.x+s*direction.y)/n,y:(-s*direction.x+c*direction.y)/n});}
   // Only recent events remain in the motion ring; bound the deduplication set.
   if(last.size>200){const keys=events.filter(e=>e.id===id).map(e=>e.sequence??[e.time,e.fishId,e.glyphIndex,e.point.x,e.point.y].join('|'));seen.set(id,new Set(keys));}
   return glyphs.map(g=>{const hit=letters.get(g.index),a=hit&&!reduced?offset(time-hit.at,Math.min(settings.glyphMaxOffsetPixels,rect[2]*.14)*(hit.amplitude??1),settings.glyphPeakSeconds):0;return{index:g.index,x:hit?hit.x*a:0,y:hit?hit.y*a:0};});

  }};
 }
 const api={nearest,offset,createGlyphImpact};if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.LakeGlyphImpact=api;
})(globalThis);
