/* A seam in the retained U-shaped current, not a new swimming path.
 * One existing fish crosses at a time; its native rhythm and depth survive. */
(function(root){'use strict';
 function createLeftPortal(settings,options){
  const events=[];let sequence=0;
  const gap=(a,b,aspect)=>Math.hypot(Math.max(0,a.minX-b.maxX,b.minX-a.maxX)*aspect,Math.max(0,a.minY-b.maxY,b.minY-a.maxY));
  function step(f,fish,aspect,time){
   if(!settings.enabled||f.experienceDetached)return false;
   const p=options.project(f,aspect);if(p.y<settings.exitHalf||p.x>.15||Math.cos(f.heading)>=0)return false;
   const old=options.bounds(f,aspect);if(old.maxX>0)return false;
   const peers=fish.filter(o=>o!==f&&!o.experienceDetached&&options.project(o,aspect).y<.5).map(o=>({f:o,b:options.bounds(o,aspect)}));
   const candidates=[],entryHistory=f.history?.map(p=>({...p,heading:p.heading-f.heading}));
   for(const shift of [0,.05,-.05,.10,-.10,.16,-.16,.22,-.22]){
    const initial={...f,x:0,y:.18+f.lane+shift,heading:0,turnRate:0,history:entryHistory};
    // Horizontal projection is affine on each reach. Fit the actual geometry's
    // first visible tip to the inlet instead of spawning far outside the lake.
    const a=options.bounds(initial,aspect),b=options.bounds({...initial,x:.01},aspect),scale=(b.maxX-a.maxX)/.01;
    if(!Number.isFinite(scale)||Math.abs(scale)<1e-6)continue;
    for(const peek of [settings.entryPeek,.045,.09,.15]){
     const q={...f,x:0,y:.18+f.lane+shift,heading:0,turnRate:0,history:entryHistory};
     q.x+=(peek-a.maxX)/scale;const rect=options.bounds(q,aspect),at=options.project(q,aspect);
     if(at.y<.08||at.y>.46||rect.maxY>.50||rect.minY<0)continue;
     let clearance=Infinity,penalty=0;
     for(const peer of peers){const required=peer.f.group===f.group?settings.memberGap:settings.groupGap,d=gap(rect,peer.b,aspect);clearance=Math.min(clearance,d-required);penalty+=Math.max(0,required-d);}
     candidates.push({x:q.x,y:q.y,rect,clearance,penalty,cost:Math.abs(shift)+peek*.35});
    }
   }
   const safe=candidates.filter(c=>c.clearance>=-1e-6).sort((a,b)=>a.cost-b.cost),best=safe[0]??candidates.sort((a,b)=>a.penalty-b.penalty||b.clearance-a.clearance||a.cost-b.cost)[0];
   if(!best)return false;
   const from={x:f.x,y:f.y},before={speed:f.speed,travelSpeed:f.travelSpeed,phase:f.phase,depth:f.depth};
   f.x=best.x;f.y=best.y;f.heading=0;f.turnRate=0;f.laps++;f.portalGeneration=(f.portalGeneration??0)+1;
   const event={sequence:++sequence,time,id:f.id,group:f.group,generation:f.portalGeneration,from,to:{x:f.x,y:f.y},exit:{...old},entry:{...best.rect},clearance:best.clearance,congested:!safe.length,before,after:{speed:f.speed,travelSpeed:f.travelSpeed,phase:f.phase,depth:f.depth}};
   events.push(event);if(events.length>120)events.shift();options.transferred?.(f,event,aspect);return true;
  }
  return{enabled:settings.enabled,step,snapshot:()=>({enabled:settings.enabled,transfers:sequence,events:events.map(e=>({...e}))})};
 }
 const api={createLeftPortal};if(typeof module!=='undefined'&&module.exports)module.exports=api;else Object.assign(root,api);
})(globalThis);
