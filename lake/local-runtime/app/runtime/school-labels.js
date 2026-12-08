/* School inscriptions live in the shared lake world, not the screen UI.
 * Variable candidate anchors / collision scoring follow the MapLibre label
 * placement pattern; school median, hysteresis and slow following are local.
 * Only the separate prototype contact map carries temporary steering/braking;
 * native fish state remains owned by its original fixed-step integrator. */
(function(root){'use strict';
 let space=typeof module!=='undefined'&&module.exports?require('./lake-space.js'):root.FishLakeSpace;
 const V=typeof module!=='undefined'&&module.exports?require('./school-title-visibility.js'):root.SchoolTitleVisibility;
 const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
 const median=values=>{const a=[...values].sort((x,y)=>x-y),m=a.length>>1;return a.length%2?a[m]:(a[m-1]+a[m])/2;};
 function project(world,depth,aspect){const p=space.screenAt(world.x,world.z,aspect),k=space.cosine/(space.spans(aspect)[1]*space.sine);return{x:p.x,y:(p.y+.7*k*depth)/(1-.6*k*depth)};}
 function unproject(p,depth,aspect){const q=space.surfacePoint(p,depth,aspect);return space.worldAt(q.x,q.y,aspect);}
 const anchors=[[0,0],[-1,0],[1,0],[0,-1],[0,1],[-.8,-.7],[.8,-.7],[-.8,.7],[.8,.7]];
 const overlap=(a,b)=>Math.max(0,Math.min(a[0]+a[2],b[0]+b[2])-Math.max(a[0],b[0]))*Math.max(0,Math.min(a[1]+a[3],b[1]+b[3])-Math.max(a[1],b[1]));
 function choose(scores,current,age,settings){const best=scores.indexOf(Math.min(...scores));return current===undefined||age>=settings.anchorHoldSeconds&&scores[best]<scores[current]*(1-settings.switchImprovement)?best:current;}
 function follow(previous,target,dt,tau){const a=1-Math.exp(-Math.max(0,dt)/tau);return previous+(target-previous)*a;}
 function createSchoolLabels({buttons,domains,layout,bridge}){
  space=root.FishLakeSpace;
  const query=new URLSearchParams(location.search),inkEnabled=query.get('inkType')!=='flat',motionEnabled=root.LAKE_SCHOOL_LABELS.motion.enabled&&query.get('titleMotion')!=='0',reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
  const motion=root.createSchoolTitleMotion({...root.LAKE_SCHOOL_LABELS.motion,groupGap:(root.LAKE_SCHOOLING?.groupGap??.065)*1000},root.Matter);
  const glyphImpact=root.LakeGlyphImpact.createGlyphImpact(root.LAKE_SCHOOL_LABELS);
  let pointer=null,lastPoses=new Map();window.addEventListener('pointermove',e=>{pointer={x:e.clientX,y:e.clientY};bridge.requestFrame();},{passive:true});window.addEventListener('blur',()=>{pointer=null;});document.addEventListener('pointerleave',()=>{pointer=null;bridge.requestFrame();});window.addEventListener('focusin',bridge.requestFrame);window.addEventListener('focusout',bridge.requestFrame);
  const waitForInk=typeof root.LakeRuntimeRevision==='string';
  const settings=root.LAKE_SCHOOL_LABELS,states=new Map(),membership=new Map(domains.map(d=>[d.id,new Set()])),fish=new Map(bridge.fish.map(f=>[f.id,f]));
  for(const {id,knowledge} of layout){
   if(knowledge.role==='subject')membership.get(knowledge.groupKey??knowledge.domainIds[0])?.add(id);
  }
  domains=domains.filter(d=>membership.get(d.id).size>0);
  let lastTime=null,placements=[],lastSamples=[];
  const swatches=new Map();
  for(const [id,button] of buttons){
   if(!membership.get(id)?.size){button.hidden=true;button.inert=true;button.setAttribute('aria-hidden','true');continue;}
   button.dataset.waterLabel='pending';
   const rgb=root.LakeSchoolPigment?.forDomain(id)?.rgb;
   if(!rgb)continue;
   swatches.set(id,rgb);button.dataset.schoolColor='';
   button.style.setProperty('--xp-school-color',`rgb(${rgb.map(channel=>Math.round(channel*255)).join(' ')})`);
  }
  // Rendering can disappear during close inspection; physical school ink cannot.
  // Keep semantic buttons measurable for the cached glyph raster, while inert
  // and visibility:hidden remove every hidden title from pointer/keyboard input.
  function present(button,shown,interactive=shown){
   button.hidden=false;button.style.visibility=shown?'':'hidden';button.inert=!interactive;
   button.setAttribute('aria-hidden',String(!interactive));button.style.pointerEvents=interactive?'':'none';
  }
  function update(points,visible,excludedIds=[]){
   const excluded=new Set(excludedIds);points=points.filter(p=>fish.has(p.id)&&!excluded.has(p.id));
   const time=bridge.time(),dt=lastTime===null?0:clamp(time-lastTime,0,.1);lastTime=time;
   const aspect=innerWidth/innerHeight,water=bridge.water(),active=!!water?.submergedAvailable()&&inkEnabled,entries=[],occupied=[],specs=[],visibilityFrames=new Map(),impactsBefore=motion.events();placements=[];
   // Keep first-font fallbacks measurable, then read all dimensions before any
   // title positioning writes. Cached raster dimensions need no layout read.
   for(const domain of domains){const button=buttons.get(domain.id);if(button.hidden)button.hidden=false;}
   const measurements=new Map(domains.map(domain=>{const span=buttons.get(domain.id).firstElementChild,raster=root.lakeInkTypeReview?.rasterFor(span);return[domain.id,{raster,bounds:raster??span.getBoundingClientRect()}];}));
   const bodies=points.map(p=>{const cx=(p.head.x+p.back.x)/2*innerWidth,cy=(p.head.y+p.back.y)/2*innerHeight,r=clamp(Math.hypot((p.head.x-p.back.x)*innerWidth,(p.head.y-p.back.y)*innerHeight)*.35,10,65);return[cx-r,cy-r,r*2,r*2];});
   for(const domain of domains){
    const button=buttons.get(domain.id),school=membership.get(domain.id),{raster,bounds}=measurements.get(domain.id);
    let state=states.get(domain.id);const all=points.filter(p=>school.has(p.id)),partition=V.choosePartition(all,fish,state?.partitionKey??null),portal=partition.portal||!!state?.portal&&all.length===0;
    const available=partition.portal?partition.members:all,onscreen=available.filter(p=>p.center.x>0&&p.center.x<1&&p.center.y>.08&&p.center.y<.94);
    const members=onscreen.length?onscreen:available,shown=visible&&!!onscreen.length,last=lastPoses.get(domain.id);
    present(button,shown&&!!state?.visibility.pose().interactive&&last?.retoss?.interactive!==false);
    // With no active members retain the previous anchor/epoch. In particular,
    // selecting a singleton must not manufacture a new lifecycle from Infinity.
    const seeds=members.length?members:state?[]:[...school].map(id=>({id,center:bridge.screen(fish.get(id))}));
    const depth=seeds.length?median(seeds.map(p=>fish.get(p.id).depth)):state.depth;
    const worlds=seeds.map(p=>unproject(p.center,fish.get(p.id).depth,aspect));
    const center=seeds.length?{x:median(worlds.map(w=>w.x)),z:median(worlds.map(w=>w.z))}:state.groupWorld;
    const screen=project(center,depth,aspect),scale=seeds.length?clamp(median(seeds.map(p=>bridge.range(fish.get(p.id)).centerScale)),...settings.scaleRange):state.scale;
    const width=(raster?.width||bounds.width)*scale,height=(raster?.height||bounds.height)*scale;
    const bodyWidth=members.length?median(members.map(p=>Math.hypot((p.head.x-p.back.x)*innerWidth,(p.head.y-p.back.y)*innerHeight))):state?.bodyWidth??35;
    const offsets=[Math.max(35,bodyWidth*.65)+width*.7,Math.max(30,bodyWidth*.45)+height*.4];
    const edge=settings.edgePixels,rects=anchors.map(([x,y])=>[clamp(screen.x*innerWidth+x*offsets[0],edge+width/2,innerWidth-edge-width/2)-width/2,clamp(screen.y*innerHeight+y*offsets[1],80+height/2,innerHeight-edge-height/2)-height/2,width,height]);
    const scores=rects.map((r,i)=>1+i*.12+bodies.reduce((sum,b)=>sum+overlap(r,b)/(width*height)*12,0)+occupied.reduce((sum,b)=>sum+overlap(r,b)/(width*height)*45,0));
    const near=last?{x:last.x/1000*innerHeight,y:last.y/1000*innerHeight}:null;
    const reading=shown&&!!state?.visibility.pose().interactive&&last?.retoss?.interactive!==false&&(button.matches(':focus-visible')||!!(pointer&&near&&Math.abs(pointer.x-near.x)<width/2+settings.motion.hoverPadding&&Math.abs(pointer.y-near.y)<height/2+settings.motion.hoverPadding));
    const anchor=(reading||!members.length)&&state?state.anchor:choose(scores,state?.anchor,time-(state?.changed??time),settings);
    const rect=rects[anchor],target=unproject({x:(rect[0]+width/2)/innerWidth,y:(rect[1]+height/2)/innerHeight},depth,aspect);
    if(!state){state={...target,depth,scale,anchor,changed:time,groupWorld:center,bodyWidth,epoch:0,groupDepth:depth,visibility:V.createTitleVisibility(settings.visibility),partitionKey:partition.key,portal,maxGeneration:partition.key};states.set(domain.id,state);}
    state.latestTarget=target;if(anchor!==state.anchor){state.anchor=anchor;state.changed=time;}
    if(available.length){
     const key=available.map(p=>p.id).sort((a,b)=>a-b).join(','),lap=Math.min(...available.map(p=>fish.get(p.id).laps));
     if(portal){if(partition.key>(state.maxGeneration??partition.key))state.epoch++;state.maxGeneration=Math.max(state.maxGeneration??partition.key,partition.key);}
     else{if(key===state.memberKey&&lap>(state.completedLap??lap))state.epoch++;state.completedLap=Math.max(state.completedLap??lap,lap);}
     state.memberKey=key;
     state.groupDepth=median(available.map(p=>fish.get(p.id).schoolDepthPreference??fish.get(p.id).depth));state.groupWorld=center;state.bodyWidth=bodyWidth;
    }else state.memberKey=null;
    if(available.length){state.partitionKey=partition.key;state.portal=portal;}
    if(!reading&&members.length){state.x=follow(state.x,target.x,dt,settings.followSeconds);state.z=follow(state.z,target.z,dt,settings.followSeconds);state.depth=follow(state.depth,depth,dt,settings.followSeconds);state.scale=follow(state.scale,scale,dt,settings.followSeconds);}
    const p=project(state,state.depth,aspect),w=(raster?.width||bounds.width)*state.scale,h=(raster?.height||bounds.height)*state.scale,actual=[p.x*innerWidth-w/2,p.y*innerHeight-h/2,w,h];occupied.push(actual);
    button.style.left=p.x*innerWidth+'px';button.style.top=p.y*innerHeight+'px';button.style.width=w+settings.hitPaddingPixels*2+'px';button.style.height=h+settings.hitPaddingPixels*2+'px';
    const submerged=active&&!!raster,token=portal?'portal:'+state.partitionKey:'legacy:'+state.epoch;
    const appearance=state.visibility.update({time,visible:shown&&(submerged||!active),key:token,reduced:reduced||!motionEnabled,opacity:last?.retoss?.stage!=='normal'?(last?.retoss?.opacity??1):1,suppressWaves:last?.retoss?.stage!=='normal'&&!!last?.retoss});visibilityFrames.set(domain.id,appearance);
    button.dataset.waterLabel=submerged?'submerged':active?'pending':'fallback';
    if(submerged)entries.push({id:domain.id,mask:raster.canvas,glyphs:raster.glyphs,swatch:swatches.get(domain.id),swatchStart:raster.swatchStart,rect:[actual[0]/innerWidth,actual[1]/innerHeight,w/innerWidth,h/innerHeight],depth:state.depth,world:{x:state.x,z:state.z}});
    if(submerged&&motionEnabled)specs.push({id:domain.id,x:p.x*1000*aspect,y:p.y*1000,width:w/innerHeight*1000,height:h/innerHeight*1000,depth:state.groupDepth,glyphs:raster.glyphs,glyphOffsets:glyphImpact.update(domain.id,impactsBefore,time,raster.glyphs,[...actual.slice(0,2),w,h],last?.angle??0,innerHeight/1000,reduced).map(o=>({...o,x:o.x/innerHeight*1000,y:o.y/innerHeight*1000})),members:available.map(p=>p.id),epoch:state.epoch,partitionKey:token,handoff:{key:token,pending:state.visibility.snapshot().pending!==null,commit:!!appearance.relocate,freeze:!!appearance.relocate||appearance.pose.transfer&&state.visibility.snapshot().pending===null},reading,topMargin:(80+h/2)/innerHeight*1000});
    placements.push({id:domain.id,anchor:state.anchor,depth:state.depth,targetDepth:depth,world:{x:state.x,z:state.z},groupWorld:center,screen:p,scale:state.scale,rect:actual,members:available.map(p=>p.id),visibleMembers:onscreen.map(p=>p.id),shown,submerged,partitionKey:state.partitionKey,portal,partitionMembers:available.map(p=>p.id),epoch:state.epoch});
   }
   const samples=points.map(p=>{const f=fish.get(p.id),a=bridge.screen(f),b=bridge.screen({...f,x:f.x+Math.cos(f.heading)*.001/aspect,y:f.y+Math.sin(f.heading)*.001}),X=bridge.screen({...f,x:f.x+.001/aspect}),Y=bridge.screen({...f,y:f.y+.001});return{id:p.id,steeringBasis:{x:{x:(X.x-a.x)*aspect,y:X.y-a.y},y:{x:(Y.x-a.x)*aspect,y:Y.y-a.y}},nativeForward:{x:(b.x-a.x)*aspect,y:b.y-a.y},screenSpeed:Math.hypot((b.x-a.x)*aspect,b.y-a.y)*f.travelSpeed*1e6,bodyContacts:p.bodyContacts?.map(q=>({x:q.x*1000*aspect,y:q.y*1000,radius:q.radius*1000})),tailContacts:p.tailContacts?.map(q=>({x:q.x*1000*aspect,y:q.y*1000,radius:q.radius*1000})),tail:p.tail?{x:p.tail.x*1000*aspect,y:p.tail.y*1000}:null,tailReach:p.tailReach?{angle:p.tailReach.angle,positive:{x:p.tailReach.positive.x*1000*aspect,y:p.tailReach.positive.y*1000},negative:{x:p.tailReach.negative.x*1000*aspect,y:p.tailReach.negative.y*1000}}:null,tailPose:f.titleTailPose,center:{x:p.center.x*1000*aspect,y:p.center.y*1000},head:{x:p.head.x*1000*aspect,y:p.head.y*1000},back:{x:p.back.x*1000*aspect,y:p.back.y*1000},depth:f.depth,heading:f.heading,speed:f.travelSpeed,depthAvoiding:f.depthAvoiding,actionDrive:f.actionDrive,laps:f.laps};});
   lastSamples=samples;
   const result=motion.update({labels:specs,fish:samples,dt,time,viewAspect:aspect,viewHeight:innerHeight,reduced,projectWorld:(world,depth)=>{const q=project(world,depth,aspect);return{x:q.x*1000*aspect,y:q.y*1000};},unprojectWorld:(p,depth)=>unproject({x:p.x/(1000*aspect),y:p.y/1000},depth,aspect)});lastPoses=result.poses;
   bridge.contacts.clear();for(const [id,contact]of result.contacts)if(!excluded.has(id))bridge.contacts.set(id,contact);
   // A ripple is an emitted event, never something replayed when labels return.
   for(const ripple of result.ripples??[]){const q=space.surfacePoint({x:ripple.x/(1000*aspect),y:ripple.y/1000},ripple.depth,aspect);water?.drop(q.x,q.y,ripple.kind==='drop'?1.5:1.1,-Math.abs(ripple.strength));}
   for(const placement of placements){const pose=result.poses.get(placement.id),button=buttons.get(placement.id);button.style.transform=`translate(-50%,-50%) rotate(${pose?.angle??0}rad)`;
    const state=states.get(placement.id),frame=visibilityFrames.get(placement.id);
    if(frame?.relocate&&(!placement.submerged||!motionEnabled||pose?.handoffKey===frame.relocate.key)){
     if(!pose){state.x=state.latestTarget.x;state.z=state.latestTarget.z;const p=project(state,state.depth,aspect);placement.screen=p;placement.world={x:state.x,z:state.z};placement.rect[0]=p.x*innerWidth-placement.rect[2]/2;placement.rect[1]=p.y*innerHeight-placement.rect[3]/2;button.style.left=p.x*innerWidth+'px';button.style.top=p.y*innerHeight+'px';}
     state.visibility.commit(time,frame.relocate.key);
    }
    const appearance=state.visibility.pose(),physical=pose?.retoss??{stage:'normal',opacity:1,interactive:true},effect=physical.opacity<appearance.opacity?physical:appearance;
    const inkEffect={...effect,opacity:Math.min(appearance.opacity,physical.opacity),interactive:appearance.interactive&&physical.interactive},shown=inkEffect.opacity>.005;
    present(button,shown,inkEffect.interactive);button.style.opacity=placement.submerged?'1':String(inkEffect.opacity);button.style.transition='color .45s';
    for(const wave of state.visibility.events()){if(physical.stage!=='normal')continue;const position=pose??{x:placement.screen.x*1000*aspect,y:placement.screen.y*1000},q=space.surfacePoint({x:position.x/(1000*aspect),y:position.y/1000},0,aspect);water?.drop(q.x,q.y,wave.kind==='drop'?1.5:1.1,-Math.abs(wave.strength));}
    Object.assign(placement,{shown,appearance:inkEffect,visibility:state.visibility.snapshot()});if(pose)pose.appearance=inkEffect;
    if(!pose){const entry=entries.find(e=>e.id===placement.id);if(entry){entry.retoss=inkEffect;entry.rect=[placement.rect[0]/innerWidth,placement.rect[1]/innerHeight,placement.rect[2]/innerWidth,placement.rect[3]/innerHeight];entry.world=placement.world;}continue;}
    const screen={x:pose.x/(1000*aspect),y:pose.y/1000},world=unproject(screen,pose.depth,aspect),rect=placement.rect;
    rect[0]=screen.x*innerWidth-rect[2]/2;rect[1]=screen.y*innerHeight-rect[3]/2;
    Object.assign(placement,{shown,screen,world,depth:pose.depth,status:pose.status,frontAlong:pose.frontAlong,target:pose.target,angle:pose.angle,reading:pose.reading,titleSpeed:pose.speed,rescuing:pose.rescuing,rescueLevel:pose.rescueLevel,lag:pose.lag,activeFish:pose.activeFish,lastImpact:pose.lastImpact,retoss:pose.retoss});
    button.style.left=screen.x*innerWidth+'px';button.style.top=screen.y*innerHeight+'px';
    const entry=entries.find(e=>e.id===placement.id);if(entry)Object.assign(entry,{rect:[rect[0]/innerWidth,rect[1]/innerHeight,rect[2]/innerWidth,rect[3]/innerHeight],world,depth:pose.depth,angle:pose.angle,retoss:inkEffect});
   }
   const impacts=motion.events();for(const entry of entries){
    const rect=[entry.rect[0]*innerWidth,entry.rect[1]*innerHeight,entry.rect[2]*innerWidth,entry.rect[3]*innerHeight];
    const response=glyphImpact.update(entry.id,impacts,time,entry.glyphs??[],rect,entry.angle||0,innerHeight/1000,reduced);
    const offsets=entry.retoss?.interactive===false?response.map(o=>({...o,x:0,y:0})):response;
    entry.glyphOffsets=offsets.map(o=>({x:o.x/innerWidth,y:o.y/innerHeight}));const placement=placements.find(p=>p.id===entry.id);placement.glyphOffsets=offsets;
   }
   const shownEntries=entries.filter(e=>placements.find(p=>p.id===e.id)?.shown);
   // Read live transition/hover colors only after all presentation writes. Ink
   // that is fully hidden still simulates above, but needs no computed style.
   for(const entry of shownEntries){
    const color=getComputedStyle(buttons.get(entry.id)).color.match(/[\d.]+/g).map(Number),placement=placements.find(p=>p.id===entry.id);
    entry.color=color.slice(0,3).map(n=>n/255);entry.opacity=settings.opacity*(color[3]??1)*placement.appearance.opacity;
   }
   water?.setSubmergedLabels(shownEntries);
   // Do not hold up an open reader or a view with no domains on screen.
   // For the overview, let the first real ink make it into the draw pass.
   const startup=document.documentElement.dataset;
   if(waitForInk&&startup.lakeTitlesReady!=='yes'&&(!active||
    (domains.every(d=>measurements.get(d.id).raster)&&
    (!visible||!placements.some(p=>p.visibleMembers.length)||shownEntries.length)))){
    startup.lakeTitlesReady='yes';
   }
  }
  root.lakeSchoolTextReview={snapshot:()=>({time:bridge.time(),method:'school-world-depth-and-shared-water-optics',settings,placements,fish:lastSamples,motion:motion.snapshot()})};
  return{update};
 }
 const api={project,unproject,median,choose,follow};if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.createSchoolLabels=createSchoolLabels;
})(globalThis);
