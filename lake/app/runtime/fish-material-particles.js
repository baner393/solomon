/* Material handles address vertices in the original fish particle buffers. */
(function(root){
 function createFishMaterialParticles(gl,U,bindBlock,countFor){
  const clocks=new Map(),bindings=new Map(),bodyParts=new Set([0,3,5,8,9,11]);
  let target=null,texture=null,capacity=0,bytes=null;
  function clockFor(f,lakeClock,time,frontRatio){
   let state=clocks.get(f.id);
   if(!state&&!f.experiencePresentation)return lakeClock;
   if(!state){state={lakeClock,time,offset:0,ratio:1};clocks.set(f.id,state);}
   const dt=Math.max(0,time-state.time);
   if(dt>0){
    const front=f.experiencePresentation?.front||0,target=1-(1-frontRatio)*front*front*(3-2*front);
    const next=target+(state.ratio-target)*Math.exp(-dt*7);
    state.offset+=(lakeClock-state.lakeClock)*((state.ratio+next)*.5-1);
    state.ratio=Math.abs(next-target)<.0001?target:next;
    state.time=time;state.lakeClock=lakeClock;
   }
   return lakeClock+state.offset;
  }
  // Two texels per address carry screen position, wrap fade and signed camera-space depth.
  function probe(samples,mode,w,h){
   const previous=gl.getParameter(gl.FRAMEBUFFER_BINDING);
   if(!target)target=gl.createFramebuffer();
   gl.bindFramebuffer(gl.FRAMEBUFFER,target);
   if(capacity<samples.length){
    capacity=2**Math.ceil(Math.log2(samples.length));
    // RGBA8 is guaranteed for an unsigned byte texture in WebGL 1.
    if(texture)gl.deleteTexture(texture);
    texture=gl.createTexture();gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,texture);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,capacity*2,1,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
    gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,texture,0);gl.bindTexture(gl.TEXTURE_2D,null);
    bytes=new Uint8Array(capacity*8);
   }
   gl.viewport(0,0,capacity*2,1);gl.disable(gl.DEPTH_TEST);gl.disable(gl.BLEND);gl.disable(gl.DITHER);
   gl.clear(gl.COLOR_BUFFER_BIT);gl.uniform1f(U.semanticPass,mode);
   let last=null;
   for(let i=0;i<samples.length;i++){
    const s=samples[i];
    if(s.block!==last){bindBlock(s.block);last=s.block;}
    gl.uniform1f(U.semanticSlot,2*(i+.5)/capacity-1);gl.drawArrays(gl.POINTS,s.index,1);
   }
   gl.readPixels(0,0,samples.length*2,1,gl.RGBA,gl.UNSIGNED_BYTE,bytes);
   gl.bindFramebuffer(gl.FRAMEBUFFER,previous);gl.viewport(0,0,w,h);
   gl.enable(gl.DITHER);gl.enable(gl.BLEND);gl.enable(gl.DEPTH_TEST);gl.uniform1f(U.semanticPass,0);
   return samples.map((s,i)=>{
    const o=i*8,px=256*bytes[o]+bytes[o+1],py=256*bytes[o+2]+bytes[o+3];
    const depth=((256*bytes[o+5]+bytes[o+6])/65535-.5)*4096;
    return px||py?{x:px/65535*3-1,y:py/65535*3-1,depth,weight:bytes[o+4]/255,particleId:s.key}:null;
   });
  }
  function choose(f,materials,blocks,w,h,clock,flowClockSpeed){
   const {ids,relations}=materials;
   // Sample the submitted prefixes only. Skip fins, short-lived wake pigment and head-volume fill.
   const candidates=[];
   for(let i=0;i<blocks.length;i++){
    const block=blocks[i];
    if(!bodyParts.has(block.part)||block.volumeCore||block.variant==='triple')continue;
    const submitted=Math.min(block.count,countFor(block)),n=Math.min(submitted,Math.max(2,Math.min(8,ids.length)));
    for(let j=0;j<n;j++){
     const index=Math.floor(j*submitted/n);
     candidates.push({block,index,key:f.tier+'/'+i+'/'+index});
    }
   }
   if(!candidates.length)return [];
   const points=probe(candidates,3,w,h),used=new Set(),result=[];
   // Spread the initial choices over the projected silhouette; retain these vertex identities.
   const aspect=w/h,dist=(a,b)=>((a.x-b.x)*aspect)**2+(a.y-b.y)**2;
   const center=points.filter(Boolean).reduce((s,p)=>({x:s.x+p.x,y:s.y+p.y,n:s.n+1}),{x:0,y:0,n:0});
   center.x/=center.n||1;center.y/=center.n||1;
   let scores=points.map(p=>p?-dist(p,center):-Infinity);
   for(const id of ids){
    let best=-1;
    for(let i=0;i<points.length;i++)if(points[i]&&!used.has(i)&&(best<0||scores[i]>scores[best]))best=i;
    if(best<0)break;
    used.add(best);result.push({...candidates[best],id});
    scores=points.map((p,i)=>p?Math.min(result.length===1?Infinity:scores[i],dist(p,points[best])):-Infinity);
   }
   if(!relations?.length||result.length<3||result.length!==ids.length)return result;
   // The same spread of native vertices remains visible. Only document identities can trade slots.
   const frames=[[...used].map(i=>points[i])];
   if(flowClockSpeed>0){
    // Sample real shader transport with a fixed pose; restore the live clock before drawing.
    try{
     for(const seconds of [2,5]){
      gl.uniform1f(U.flowClock,clock+seconds*flowClockSpeed);
      frames.push(probe(result,3,w,h));
     }
    }finally{gl.uniform1f(U.flowClock,clock);}
   }
   const slots=root.LakeFishMaterialLayout.assign(ids,relations,frames,aspect);
   return ids.map((id,i)=>({...result[slots[i]],id}));
  }
  function prepare(f,blocks,w,h,lakeClock,clock,settings){
   const m=f.experienceMaterials,state=clocks.get(f.id);
   f.experienceParticleStats={lakeClock,clock,ratio:state?.ratio??1,visibleVertices:0,grainScale:1.9*settings.size};
   const positions=new Map();f.experienceParticlePositions=positions;
   if(!m?.visible||!m.ids.length||!settings.size||!settings.opacity||!settings.density)return;
   // About 450 ms on each side of the physical transport seam, at the current rate.
   gl.uniform1f(U.semanticFadeMass,Math.min(.10,settings.massSpeed*(state?.ratio??1)*.45));
   const key=[f.id,f.tier,m.bindingKey,settings.density,settings.mode,settings.dense].join(':');
   let record=bindings.get(f.id);
   if(record?.key!==key){
    const samples=choose(f,m,blocks,w,h,clock,settings.flowClockSpeed),byBuffer=new Map();
    for(const sample of samples){
     const buffer=sample.block.b;
     if(!byBuffer.has(buffer))byBuffer.set(buffer,[]);
     byBuffer.get(buffer).push(sample);
    }
    for(const group of byBuffer.values())group.sort((a,b)=>a.index-b.index);
    record={key,samples,byBuffer};bindings.set(f.id,record);
   }
   // On a later visit these shared buffers still identify the same vertices.
   const samples=record.samples;if(!samples.length)return;
   const points=probe(samples,1,w,h);
   gl.uniform1f(U.semanticPixelRatio,w/Math.max(1,gl.canvas.clientWidth));
   const ordinary=m.dense&&m.active!=null ? .58 : .84;
   samples.forEach((s,i)=>{
    if(points[i])positions.set(s.id,points[i]);
    s.accent=s.id===m.active||m.edgeEnds?.has(s.id) ? 1.30 : (m.related?.has(s.id)?1:ordinary);
   });
   return record.byBuffer;
  }
  // Submit the original prefix in its original blending order, shading each addressed grain once.
  function drawMarkedRange(count,marks){
   let first=0;
   for(const s of marks){
    if(s.index>=count)break;
    if(s.index>first)gl.drawArrays(gl.POINTS,first,s.index-first);
    gl.uniform1f(U.materialAccent,s.accent);
    gl.drawArrays(gl.POINTS,s.index,1);
    gl.uniform1f(U.materialAccent,0);
    first=s.index+1;
   }
   if(first<count)gl.drawArrays(gl.POINTS,first,count-first);
  }
  return {clockFor,prepare,drawMarkedRange};
 }
 root.createFishMaterialParticles=createFishMaterialParticles;
})(globalThis);
