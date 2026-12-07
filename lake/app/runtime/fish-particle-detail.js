/* Screen-size detail uses nested native grains in their original blend order.
 * Screen coverage and stable transitions follow the LOD approaches documented
 * by Babylon.js and Three.js; no engine source is incorporated. */
(function(root){'use strict';
 const bodyParts=new Set([0,3,5,8,9,11]);
 const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
 const smooth=v=>v*v*(3-2*v);
 function detailSamples(data,count,block,options){
  count=Math.max(0,Math.min(Math.floor(count),data.length/21));
  const ranked=Array.from({length:count},(_,index)=>{
   const offset=index*21,edge=Math.abs(data[offset+7]),grain=data[offset+9];
   const protectedGrain=!block.volumeCore&&!block.inner&&(edge>=options.protectedEdge||grain>=options.protectedGrain);
   // Sampling has a private, stateless seed: it never consumes swimming or emission RNG.
   let hash=(Math.imul(index+1,0x45d9f3b)^Math.imul(block.part+1,0x119de1f3))>>>0;
   hash=Math.imul(hash^(hash>>>16),0x45d9f3b)>>>0;
   return{index,protectedGrain,priority:protectedGrain?-1:hash/4294967296};
  }).sort((a,b)=>a.priority-b.priority||a.index-b.index);
  const ranks=new Float32Array(count),protectedCount=ranked.filter(p=>p.protectedGrain).length;
  for(let i=0;i<count;i++)ranks[ranked[i].index]=ranked[i].protectedGrain?-1:(i+1)/Math.max(1,count);
  const levels=options.fractions.map(fraction=>{
   const selected=[];
   // The same Float32 boundary reaches the shader uniform; a rounded rank
   // must not be absent from the coarse level yet fully opaque in the next.
   const threshold=Math.fround(fraction);
   for(let i=0;i<count;i++)if(ranks[i]<0||ranks[i]<=threshold)selected.push(i);
   const vertices=new Float32Array(selected.length*22);
   selected.forEach((index,i)=>{vertices.set(data.subarray(index*21,index*21+21),i*22);vertices[i*22+21]=ranks[index];});
   return{fraction,indices:selected,data:vertices,count:selected.length};
  });
  return{count,protectedCount,levels};
 }
 function detailTransition(ratio,fractions){
  ratio=clamp(ratio,fractions[0],1);
  for(let i=0;i<fractions.length;i++){
   if(ratio<=fractions[i]+1e-6){
    const upper=fractions[i],lower=i?fractions[i-1]:upper;
    const blend=upper===lower?1:smooth(clamp((ratio-lower)/(upper-lower),0,1));
    return{ratio,upper,lower,blend,coverage:lower+(upper-lower)*blend};
   }
  }
  return{ratio:1,upper:1,lower:1,blend:1,coverage:1};
 }
 function createFishParticleDetail(gl,options){
  const records=new Map(),states=new Map(),rows=new Map(),batch=root.createRibbonBatch(gl,{strideFloats:22,multiDraw:options.multiDraw});
  const eligible=block=>options.enabled&&options.tiers.includes(block.tier)&&(block.volumeCore||bodyParts.has(block.part));
  function register(block,data,count){
   if(!eligible(block)||count<4)return;
   const samples=detailSamples(data,count,block,options),levels=new Map();
   for(const level of samples.levels){const token={};batch.register(token,level.data);levels.set(level.fraction,{token,count:level.count});}
   records.set(block.b,{baseCount:count,protectedCount:samples.protectedCount,levels});
  }
  function begin(f,{pixels,front,time,density,enabled=true}){
   let ratio=1;
   if(options.enabled&&enabled&&options.tiers.includes(f.tier)&&density===options.density){
    const size=smooth(clamp((pixels-options.smallBodyPixels)/(options.fullBodyPixels-options.smallBodyPixels),0,1));
    const approach=smooth(clamp(front/options.restoreFront,0,1));
    const target=options.fractions[0]+(1-options.fractions[0])*Math.max(size,approach);
    let state=states.get(f.id);
    if(!state){state={time,ratio:target};states.set(f.id,state);}
    const dt=Math.max(0,Math.min(.1,time-state.time));
    state.ratio+= (target-state.ratio)*(1-Math.exp(-options.response*dt));state.time=time;
    if(Math.abs(state.ratio-target)<.0005)state.ratio=target;
    // Restore native buffers before the material-particle probe becomes visible.
    ratio=front>=options.restoreFront?1:Math.max(state.ratio,target);
   }
   const transition=detailTransition(ratio,options.fractions),row={id:f.id,tier:f.tier,pixels,ratio,basePoints:0,submittedPoints:0};
   rows.set(f.id,row);return{...transition,row,active:ratio<.999999};
  }
  function select(block,count,state,native=false){
   state.row.basePoints+=count;
   const record=records.get(block.b),level=!native&&state.active&&record?.baseCount===count?record.levels.get(state.upper):null;
   const binding=level&&batch.binding(level.token);
   const selected=binding?{binding,count:level.count}:null;
   state.row.submittedPoints+=selected?.count??count;return selected;
  }
  return{register,seal:()=>batch.seal(),begin,select,draw:run=>batch.draw(run),get buffer(){return batch.buffer;},
   snapshot:()=>({enabled:options.enabled,density:options.density,eligibleBuffers:records.size,packedBytes:batch.stats.packedBytes,fish:[...rows.values()].map(row=>({...row}))})};
 }
 const api={detailSamples,detailTransition,createFishParticleDetail};
 if(typeof module!=='undefined'&&module.exports)module.exports=api;else Object.assign(root,api);
})(globalThis);
