/* Domain-filtered soft schooling over the existing Garden swimming integrator.
 * Behavioral reference: Craig Reynolds, https://www.red3d.com/cwr/boids/
 * No assigned positions: local alignment, delayed rejoining and soft envelopes.
 */
(function(root){
 'use strict';
 const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
 const mix=(a,b,rate,dt)=>a+(b-a)*(1-Math.exp(-rate*dt));
 function hash(key){let n=2166136261;for(const c of String(key)){n^=c.codePointAt(0);n=Math.imul(n,16777619);}return (n>>>0)/4294967296;}
 function createDomainSchooling(layout,settings,options={}){
  const rows=new Map(layout.filter(r=>r.knowledge?.role==='subject').map(r=>[r.id,r]));
  const states=new Map();let time=0,lastGroups=[],lastAspect=1.6;
  const depthOrder=[...new Set([...rows.values()].map(r=>r.knowledge.groupKey??r.group))].sort((a,b)=>hash(a)-hash(b)||String(a).localeCompare(String(b)));
  function groups(fish){
   const result=new Map();
   for(const f of fish){const row=rows.get(f.id);if(!row)continue;const key=row.knowledge.groupKey??row.group,partition=Number.isInteger(f.portalGeneration)?f.portalGeneration:null;
    // A portal splits one semantic domain into local inlet/outlet populations.
    // Never average their distant positions or steer one population at the other.
    if(!result.has(key))result.set(key,new Map());const local=result.get(key);
    if(!local.has(partition))local.set(partition,{key,partition,members:[]});local.get(partition).members.push(f);}
   return [...result.values()].flatMap(local=>[...local.values()]).sort((a,b)=>String(a.key).localeCompare(String(b.key))||(a.partition??-1)-(b.partition??-1));
  }
  function describe(fish,aspect){
   return groups(fish).map(group=>{
    const members=group.members,n=members.length;
    const x=members.reduce((s,f)=>s+f.x,0)/n,y=members.reduce((s,f)=>s+f.y,0)/n;
    const ax=members.reduce((s,f)=>s+Math.cos(f.heading),0)/n,ay=members.reduce((s,f)=>s+Math.sin(f.heading),0)/n;
    const norm=Math.hypot(ax,ay)||1,fx=ax/norm,fy=ay/norm;
    const points=members.map(f=>{const p=options.project?options.project(f,aspect):f;return {x:p.x*aspect,y:p.y};});
    const sx=points.reduce((s,p)=>s+p.x,0)/n,sy=points.reduce((s,p)=>s+p.y,0)/n;
    const extent=Math.sqrt(points.reduce((s,p)=>s+(p.x-sx)**2+(p.y-sy)**2,0)/n);
    const footprint=Math.max(...members.map(f=>options.footprint?options.footprint(f):settings.bodyRadius*(1+(2-f.tier)*.4)));
    const seed=hash(group.key),phase=seed*Math.PI*2;
    // A wandering cross-current preference, shared by a domain, never a slot.
    const lane=settings.laneSpread*Math.sin(phase+time*settings.laneFrequency)+settings.laneSpread*.35*Math.sin(phase*2.3+time*.027);
    const fraction=(depthOrder.indexOf(group.key)+.5)/Math.max(1,depthOrder.length);
    const depth=settings.depthMin+(settings.depthMax-settings.depthMin)*fraction+settings.depthSwell*Math.sin(time*.045+phase);
    return {...group,x,y,fx,fy,sx,sy,extent,footprint,seed,phase,lane,depth};
   });
  }
  function intentions(fish,aspect,dt=1/60){
   const result=new Map();
   if(!settings.enabled){for(const f of fish)delete f.schoolDepthPreference;return result;}
   time+=dt;lastAspect=aspect;
   const schools=describe(fish,aspect);
   for(const group of schools){
    const {members,x,y,fx,fy}=group,n=members.length;
    let avoidX=0,avoidY=0;
    for(const other of schools){
     if(other.key===group.key)continue;
     const dx=group.sx-other.sx,dy=group.sy-other.sy,d=Math.hypot(dx,dy);
     const comfortable=group.extent+other.extent+group.footprint+other.footprint+settings.groupGap;
     if(d>=comfortable)continue;
     const urgency=clamp((comfortable-d)/comfortable,0,1);
     // Screen envelopes apply across depths. Lateral steering allows a pass.
     const side=dx*(-fy)+dy*fx,sign=Math.abs(side)>1e-5?Math.sign(side):(String(group.key)<String(other.key)?-1:1);
     avoidX+=-fy*sign*urgency;avoidY+=fx*sign*urgency;
    }
    const avoidScale=settings.groupAvoidance/Math.max(1,Math.hypot(avoidX,avoidY));
    avoidX*=avoidScale;avoidY*=avoidScale;
    for(const f of members){
     const seed=hash(rows.get(f.id).knowledge.key),phase=seed*Math.PI*2;
     // Depth is a broad home preference; collision avoidance remains final.
     f.schoolDepthPreference=group.depth+settings.memberDepthSpread*Math.sin(phase+time*.071)+settings.memberDepthSpread*.35*Math.sin(phase*2+time*.113);
     if(n<2)continue;
     const dx=(x-f.x)*aspect,dy=y-f.y,along=dx*fx+dy*fy,cross=dx*(-fy)+dy*fx;
     const comfort=(settings.radius+settings.radiusPerMember*Math.sqrt(n))*(1+settings.breathing*Math.sin(time*.13+group.phase));
     const distance=Math.hypot(along/settings.longitudinalRoom,cross),outside=Math.max(0,distance-comfort);
     let state=states.get(f.id);
     if(!state){state={lag:0,pace:1,returning:false};states.set(f.id,state);}
     const delayed=Math.abs(along)>comfort*.55||outside>comfort*.45;
     state.lag=delayed?state.lag+dt:Math.max(0,state.lag-dt*.65);
     const readiness=clamp((state.lag-settings.followDelay-seed*settings.followDelayVariation)/settings.followRamp,0,1);
     state.returning=readiness>0;
     let ax=0,ay=0,count=0;
     for(const o of members){if(o===f)continue;
      if(Math.hypot((o.x-f.x)*aspect,o.y-f.y)<settings.neighborRadius){ax+=Math.cos(o.heading);ay+=Math.sin(o.heading);count++;}}
     const an=Math.hypot(ax,ay)||1,alignment=settings.alignment*readiness*clamp(outside/comfort,0,1);
     const pull=clamp(outside*settings.cohesion,0,settings.maxPull)*(.3+.7*readiness),d=Math.hypot(dx,dy)||1;
     const paceTarget=clamp(1+readiness*along*settings.paceResponse,settings.minPace,settings.maxPace);
     state.pace=mix(state.pace,paceTarget,settings.paceSmoothing*(.8+seed*.4),dt);
     const exposure=clamp(1-((f.x-x)*aspect*avoidX+(f.y-y)*avoidY)*3,.55,1.35)*(.8+seed*.4);
     result.set(f.id,{x:(count?ax/an*alignment:0)+dx/d*pull+avoidX*exposure,y:(count?ay/an*alignment:0)+dy/d*pull+avoidY*exposure,
      pace:state.pace,currentWeight:settings.currentWeight,wanderScale:settings.wanderScale,laneBias:group.lane,returning:state.returning,followAge:state.lag});
    }
    // One-topic domains occupy space but have no fabricated companions.
    if(n===1)result.set(members[0].id,{x:avoidX,y:avoidY,pace:1,currentWeight:1,wanderScale:1,laneBias:group.lane,returning:false,followAge:0});
   }
   lastGroups=schools;
   return result;
  }
  function reenter(fish,exit,reset){
   if(!settings.enabled)return false;
   const handled=new Set();
   for(const {members}of groups(fish)){
    if(members.length<2)continue;
    members.forEach(f=>handled.add(f.id));
    if(members.every(f=>f.x<exit&&f.y>.42))members.slice().sort((a,b)=>b.x-a.x||a.id-b.id).forEach((f,i)=>{reset(f,i*settings.reentrySpacing);states.delete(f.id);});
   }
   for(const f of fish)if(!handled.has(f.id)&&f.x<exit&&f.y>.42)reset(f);
   return true;
  }
  function didTransfer(f){
   states.delete(f.id);
   // The integrator calls after relocating the same fish and advancing its
   // generation. Keep the public local envelopes consistent on that first frame.
   if(lastGroups.some(g=>g.members.includes(f)))lastGroups=describe(lastGroups.flatMap(g=>g.members),lastAspect);
  }
  function snapshot(){return {time,enabled:settings.enabled,groups:lastGroups.map(g=>({key:g.key,partition:g.partition,ids:g.members.map(f=>f.id),x:g.x,y:g.y,screenX:g.sx,screenY:g.sy,radius:g.extent,footprint:g.footprint,lane:g.lane,depthPreference:g.depth})),members:[...states].map(([id,s])=>({id,...s}))};}
  return {intentions,reenter,didTransfer,snapshot};
 }
 const api={createDomainSchooling};if(typeof module!=='undefined'&&module.exports)module.exports=api;else Object.assign(root,api);
})(globalThis);
