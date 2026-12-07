/* Matter.js 0.20.0 integrates PASSIVE ink. Moving group targets only steer
 * fish: no anchor translation, attraction, return spring or position clamp.
 * Translation gains momentum only from fish-head/body/tail or three-sided edge contacts. */
(function(root){'use strict';
 const P=typeof module!=='undefined'&&module.exports?require('./school-title-planning.js'):root.SchoolTitlePlanning;
 const A=typeof module!=='undefined'&&module.exports?require('./fish-title-actions.js'):root.FishTitleActions;
 const I=typeof module!=='undefined'&&module.exports?require('./school-title-intent.js'):root.SchoolTitleIntent;
 const R=typeof module!=='undefined'&&module.exports?require('./school-title-assist.js'):root.SchoolTitleAssist;
 const T=typeof module!=='undefined'&&module.exports?require('./school-title-retoss.js'):root.SchoolTitleRetoss;
 const {clamp,dot,sub,add,length,unit,support,safeSegment,inView}=P,wrap=a=>Math.atan2(Math.sin(a),Math.cos(a));
 const hash=text=>{let h=2166136261;for(const c of String(text)){h^=c.codePointAt(0);h=Math.imul(h,16777619);}return(h>>>0)/4294967296;};
 function createSchoolTitleMotion(settings,Matter){
  const {Engine,Bodies,Body,Composite}=Matter,engine=Engine.create({gravity:{x:0,y:0,scale:0},positionIterations:10,velocityIterations:8}),states=new Map(),groupsBefore=new Map(),partitionsBefore=new Map(),brakes=new Map(),lastHit=new Map(),events=[],contacts=new Map(),waited=new Map(),failedUntil=new Map();
  let accumulator=0,aspect=null,gapRejections=0,lastGroups=[],walls=[],edgeKey="",edgeState=null;const previousHeads=new Map(),previousParts=new Map(),tailActions=new Map(),lastTail=new Map(),manifolds=new Map();let eventSequence=0;
  function updateEdges(viewAspect,viewHeight){
   const inset=(settings.edgeBounceInsetPixels??14)*1000/viewHeight,key=[viewAspect,inset].join('|');if(key===edgeKey)return;edgeKey=key;
   for(const wall of walls)Composite.remove(engine.world,wall);
   const W=viewAspect*1000,T=160,options={isStatic:true,restitution:settings.edgeRestitution??.38,friction:0,frictionStatic:0,collisionFilter:{category:2,mask:1}};
   walls=[Bodies.rectangle(W-inset+T/2,500,T,1000+2*T,{...options,label:'title-edge-right'}),Bodies.rectangle((W+T)/2,inset-T/2,W+T,T,{...options,label:'title-edge-top'}),Bodies.rectangle((W+T)/2,1000-inset+T/2,W+T,T,{...options,label:'title-edge-bottom'})];
   Composite.add(engine.world,walls);edgeState={inset,width:W,restitution:options.restitution,reflecting:['top','right','bottom'],open:['left']};
  }
  function remove(id){const s=states.get(id);if(s)Composite.remove(engine.world,s.body);states.delete(id);groupsBefore.delete(id);partitionsBefore.delete(id);for(const [key,value]of manifolds)if(value.titleId===id)manifolds.delete(key);}
  // Glyph cells use the same raster bounds, local offsets and body rotation as
  // the submerged renderer. The whole body remains only the passive wall proxy.
  function glyphContact(b,l,f,source=f.head,old=previousHeads.get(f.id),radius=5,maxSweep=60){
   const c=Math.cos(b.angle),s=Math.sin(b.angle),local=p=>{const d=sub(p,b.position);return{x:c*d.x+s*d.y,y:-s*d.x+c*d.y};},world=p=>({x:b.position.x+c*p.x-s*p.y,y:b.position.y+s*p.x+c*p.y});
   const head=local(source),a=old&&length(sub(source,old))<=maxSweep?local(old):head,d=sub(head,a);
   const cells=l.glyphs?.length?l.glyphs:[{index:0,bounds:{x0:0,x1:1,y0:0,y1:1}}];let first=null;
   for(const g of cells){const o=l.glyphOffsets?.find(o=>o.index===g.index)??{x:0,y:0},r=g.bounds??{x0:g.center.x-.35,x1:g.center.x+.35,y0:g.y0,y1:g.y1},box={x0:(r.x0-.5)*l.width+o.x,x1:(r.x1-.5)*l.width+o.x,y0:(r.y0-.5)*l.height+o.y,y1:(r.y1-.5)*l.height+o.y};let lo=0,hi=1,valid=true;
    for(const k of ['x','y']){const min=box[k+'0']-radius,max=box[k+'1']+radius;if(Math.abs(d[k])<1e-8){if(a[k]<min||a[k]>max){valid=false;break;}}else{let t0=(min-a[k])/d[k],t1=(max-a[k])/d[k];if(t0>t1)[t0,t1]=[t1,t0];lo=Math.max(lo,t0);hi=Math.min(hi,t1);if(lo>hi){valid=false;break;}}}
    if(!valid)continue;const q=add(a,d,lo),point=world({x:clamp(q.x,box.x0,box.x1),y:clamp(q.y,box.y0,box.y1)}),normal=unit(sub(point,world(a)),unit(f.nativeForward??sub(f.head,f.back)));
    if(!first||lo<first.t)first={glyphIndex:g.index,point,normal,t:lo};
   }return first;
  }
  function mayApproach(f,l,s,time){return (l.members.includes(f.id)||s.foreignHelpers?.has(f.id))&&Math.abs(f.depth-s.depth)<settings.depthTolerance&&!f.depthAvoiding&&f.actionDrive<.2&&time>=(failedUntil.get(f.id)??-100)&&time-(lastHit.get(f.id)??-100)>(s.rescuing?settings.directionRescue.recruitCooldownSeconds:settings.fishCooldownSeconds);}
  function route(s,f,plan){const b=s.body,prediction=A.intercept(b.position,{x:b.velocity.x*60,y:b.velocity.y*60},f.head,f.screenSpeed??f.speed*800,settings.frictionAir/settings.step),center=prediction.point,d=unit(sub(plan.target,center)),side={x:-d.y,y:d.x},r=support({width:b.titleWidth,height:b.titleHeight},d),w=support({width:b.titleWidth,height:b.titleHeight},side),rel=sub(f.head,center),along=dot(rel,d),cross=dot(rel,side);
   const approach=(point,phase)=>({phase,direction:d,point,eta:length(sub(point,f.head))/Math.max(10,f.screenSpeed??f.speed*800)});
   // A flank already beside ink can make contact sooner than a full detour
   // to the head-strike position. Steer the body station, not just the nose.
   if(dot(unit(f.nativeForward??sub(f.head,f.back)),d)>.25)for(const p of f.bodyContacts??[]){const near=glyphContact(b,s.label,f,p,null,(p.radius??4)+22);if(near){const desired=add(near.point,d,-(p.radius??4)+1);return approach(add(f.head,sub(desired,p)),'side-push');}}
   if(along<-r+18&&Math.abs(cross)<w+6)return approach(add(add(center,d,-r+2),side,clamp(cross,-w*.72,w*.72)),'strike');
   const sign=Math.abs(cross)>3?Math.sign(cross):f.id%2?1:-1;
   const point=along>-r-12?add(add(center,d,-r-38),side,sign*(w+28)):add(center,d,-r-38);
   return approach(point,'lineup');
  }
  function localKick(s,f,groups,fish,time){
   const host=groups.find(g=>g.id===s.crossSchools.get(f.id));if(!host)return null;const cfg=settings.crossSchoolHelp,home=R.homeEnvelope(f,host,fish,settings),axis=unit(f.nativeForward??sub(f.head,f.back)),distance=Math.max(0,f.screenSpeed??f.speed*800)*cfg.headLookaheadSeconds*cfg.headBurstScale,end=add(f.head,axis,distance),nextCenter=add(f.center??f.head,axis,distance);
   if(I.assess(s.intent,axis).strong&&R.signedClearance(nextCenter,home)<=0&&safeSegment(f.head,end,s.label.id,groups.filter(g=>g.id!==host.id),settings.groupGap*.5)&&glyphContact(s.body,s.label,f,end,f.head,5))return{phase:'home-kick',direction:s.intent.direction,point:f.head,eta:cfg.headLookaheadSeconds,home};
   if(time-(lastTail.get(f.id)??-100)>=settings.tailStroke.cooldownSeconds&&time-(lastHit.get(f.id)??-100)>=settings.brakeSeconds+settings.recoverSeconds&&f.tailReach&&glyphContact(s.body,s.label,f,f.tailReach.positive,f.tailReach.negative,5,250))return{phase:'home-tail',direction:s.intent.direction,point:f.head,eta:.3,home};
   if(I.assess(s.intent,axis).strong&&R.signedClearance(nextCenter,home)<=0&&(f.bodyContacts??[]).some(p=>glyphContact(s.body,s.label,f,p,null,p.radius??4)))return{phase:'home-body',direction:s.intent.direction,point:f.head,eta:0,home};
   return null;
  }
  function landing(l,g,groups,fish,viewAspect,viewHeight){
   const cfg=settings.retoss,opts={...settings,viewHeight},ahead=Math.min(70,g.speed*cfg.dropSeconds),predicted={...g,center:add(g.center,g.forward,ahead)},ideal=R.goal(l,predicted,settings),candidates=[],sized={...l,height:l.height+16*1000/viewHeight};
   // Reuse the complete rotated ink extents (including glyph/refraction drift).
   // Separation on any rectangle axis is a conservative lower bound on the
   // real gap; the thin title's short side alone cannot reserve vertical room.
   const bounds=P.titleBounds(sized,viewAspect,opts),clearOf=(p,other,gap)=>{
    const center=add(other.center,other.forward,(other.front-other.back)/2),delta=sub(p,center),half=(other.front+other.back)/2;
    return[{x:1,y:0},{x:0,y:1},other.forward,other.side].some(axis=>Math.abs(dot(delta,axis))-(Math.abs(axis.x)*bounds.halfWidth+Math.abs(axis.y)*bounds.halfHeight)-(Math.abs(dot(axis,other.forward))*half+Math.abs(dot(axis,other.side))*other.halfWidth)>=gap);
   };
   const lateral=Math.max(g.halfWidth*.65,l.height*.4),push=(a,b)=>{const p=P.fitTarget(add(add(ideal,g.forward,a),g.side,b),sized,viewAspect,opts);if(p&&!candidates.some(q=>length(sub(q,p))<1))candidates.push(p);};
   for(const a of [0,20,-20])for(const b of [0,lateral,-lateral,lateral*1.7,-lateral*1.7])push(a,b);
   const members=fish.filter(f=>l.members.includes(f.id)&&Math.abs(f.depth-l.depth)<settings.depthTolerance&&!f.depthAvoiding&&f.actionDrive<.2);
   return candidates.filter(p=>groups.every(other=>other.id===l.id||!other.members.length||clearOf(p,other,settings.groupGap))&&clearOf(p,g,cfg.landingGap)).sort((a,b)=>length(sub(a,ideal))-length(sub(b,ideal))).find(p=>{
    const faces=[add(p,g.forward,-support(l,g.forward)-18),add(p,g.side,support(l,g.side)+18),add(p,g.side,-support(l,g.side)-18)];
    return members.some(f=>length(sub(f.head,p))<cfg.landingReach&&faces.some(q=>q.x>6&&q.x<viewAspect*1000-6&&q.y>14&&q.y<986&&safeSegment(f.head,q,l.id,groups,settings.groupGap*.5+10)));
   })??null;
  }
  function update({labels,fish,dt,time,viewAspect=1.6,viewHeight=1000,reduced=false,projectWorld,unprojectWorld}){
   contacts.clear();const steering=new Map(),claims=new Map(),seenPairs=new Set(),ripples=[];const effectiveSettings={...settings,viewHeight},activeIds=new Set(fish.map(f=>f.id));
   for(const map of [previousHeads,previousParts,brakes,failedUntil])for(const id of map.keys())if(!activeIds.has(id))map.delete(id);
   for(const f of fish){const old=previousParts.get(f.id);if(!old||old.laps===f.laps)continue;previousHeads.delete(f.id);previousParts.delete(f.id);brakes.delete(f.id);tailActions.delete(f.id);waited.delete(f.id);for(const [key,value]of manifolds)if(value.fishId===f.id)manifolds.delete(key);for(const s of states.values()){if(s.active?.id===f.id)s.active=null;if(s.helpers)s.helpers=s.helpers.filter(id=>id!==f.id);}}
   updateEdges(viewAspect,viewHeight);dt=clamp(dt,0,.1);const resized=aspect!==null&&Math.abs(viewAspect-aspect)>.001;aspect=viewAspect;
   for(const l of labels){const s=states.get(l.id);if(s&&!l.handoff&&l.epoch!==undefined&&s.epoch!==l.epoch)remove(l.id);if(l.partitionKey!==undefined&&partitionsBefore.get(l.id)!==l.partitionKey){groupsBefore.delete(l.id);partitionsBefore.set(l.id,l.partitionKey);}}
   const busy=new Set([...states.values()].flatMap(s=>s.helpers??[s.active?.id]).filter(id=>id!==undefined));for(const id of brakes.keys())busy.add(id);
   const groups=P.describe(labels,fish.map(f=>({...f,interacting:busy.has(f.id)})),groupsBefore,dt,settings);lastGroups=groups;for(const g of groups)groupsBefore.set(g.id,g);
   if(!labels.length){for(const s of states.values()){s.active=null;Body.setVelocity(s.body,{x:0,y:0});Body.setAngularVelocity(s.body,0);}brakes.clear();manifolds.clear();previousHeads.clear();previousParts.clear();tailActions.clear();accumulator=0;return{poses:new Map(),contacts};}
   for(const l of labels){const g=groups.find(g=>g.id===l.id);let s=states.get(l.id);
    if(!s){const guess=add(g.center,g.forward,g.front+support(l,g.forward)+settings.frontGap),initialPlan=P.plan(l,guess,g,groups,effectiveSettings,aspect),q=initialPlan.target??guess;
     const x=clamp(q.x,l.width/2+22,aspect*1000-l.width/2-22),y=clamp(q.y,Math.max(l.height/2+22,l.topMargin??85),1000-l.height/2-22);
     const b=Bodies.rectangle(x,y,Math.max(12,l.width*.94),l.height*.98,{frictionAir:settings.frictionAir,restitution:settings.edgeRestitution??.38,friction:0,frictionStatic:0,collisionFilter:{category:1,mask:2}});b.titleWidth=Math.max(12,l.width*.94);b.titleHeight=l.height*.98;Composite.add(engine.world,b);
     s={body:b,depth:l.depth,epoch:l.epoch,restAngle:(hash(l.id)>.5?1:-1)*(.8+hash(l.id+'tilt')*(settings.restAngleDegrees-.8))*Math.PI/180,lastImpact:-100,nextTry:time+.3+hash(l.id),active:null,status:'waiting',world:null,retossController:T.createTitleRetoss(settings.retoss),handoffKey:l.handoff?.key??null,handoffs:0};Body.setAngle(b,s.restAngle);states.set(l.id,s);
    }
    const b=s.body,w=Math.max(12,l.width*.94),h=l.height*.98;
    // Camera remapping is not lake motion. Group position never enters here.
    if(resized&&s.world&&projectWorld){const q=projectWorld(s.world,s.depth);Body.setPosition(b,q);Body.setVelocity(b,{x:0,y:0});s.active=null;}
    if(Math.abs(w-b.titleWidth)>.1||Math.abs(h-b.titleHeight)>.1){Body.scale(b,w/b.titleWidth,h/b.titleHeight);b.titleWidth=w;b.titleHeight=h;}
    // The presentation controller alone authorizes this one transparent move.
    // No lifecycle rebuild, re-toss timer or cooldown is involved.
    s.handoffPending=!!l.handoff?.pending;s.handoffFrozen=!!l.handoff?.freeze||s.handoffPending;
    if(l.handoff?.commit&&s.handoffKey!==l.handoff.key&&g.members.length){const q=landing({...l,depth:s.depth},g,groups,fish,aspect,viewHeight);if(q){Body.setPosition(b,q);Body.setVelocity(b,{x:0,y:0});Body.setAngularVelocity(b,0);s.handoffKey=l.handoff.key;s.epoch=l.epoch;s.handoffs++;s.assist=null;s.active=null;s.helpers=[];s.world=unprojectWorld?unprojectWorld(q,s.depth):null;for(const [id,action]of tailActions)if(action.titleId===l.id)tailActions.delete(id);for(const [key,value]of manifolds)if(value.titleId===l.id)manifolds.delete(key);}}
    s.label=l;const base=P.plan(l,b.position,g,groups,effectiveSettings,aspect);if(!g.members.length){base.target=null;base.need=false;base.blocked=true;}s.assist=g.members.length?R.plan({...l,depth:s.depth},b.position,g,groups,base,effectiveSettings,aspect,s.assist):null;const plan=s.assist?{...base,target:s.assist.target,need:true,blocked:!s.assist.target}:base;s.plan=plan;
    s.crossSchools=new Map();for(const f of fish){const school=R.helperSchool(f,{...l,depth:s.depth},b.position,groups,s.assist,settings,fish);if(school)s.crossSchools.set(f.id,school);}s.foreignHelpers=new Set();
    let intent=I.describe(b.position,{x:b.velocity.x*60,y:b.velocity.y*60},g,plan,settings,s.rescuing);if(s.assist&&plan.target){const cfg=settings.crossSchoolHelp,dir=unit(sub(plan.target,b.position),g.forward);intent={...intent,forward:dir,direction:dir,recall:false,rescuing:true,level:clamp(length(sub(s.assist.goal,b.position))/300,.15,1),maxSpeed:cfg.maxSpeed,reverseCap:settings.directionRescue.rescueReverseSpeed,cfg:{...intent.cfg,minImpulse:cfg.minImpulse,recallSpeed:cfg.maxSpeed}};}const enteringRescue=intent.rescuing&&!s.rescuing;s.intent=intent;s.rescuing=intent.rescuing;if(enteringRescue)s.nextTry=Math.min(s.nextTry,time);
    const urgent=plan.along<-settings.readingRescueLag;s.reading=(l.reading&&!urgent)||reduced;s.gentle=!!l.reading;
    const visibleMembers=g.core.some(id=>{const f=fish.find(f=>f.id===id),p=f?.center??f?.head;return p&&p.x>0&&p.x<aspect*1000&&p.y>80&&p.y<940;}),rawHome=R.goal(l,g,settings),home=P.fitTarget(rawHome,l,aspect,effectiveSettings)??g.center,error=length(sub(b.position,home)),threshold=clamp((g.front+g.back)*settings.retoss.groupDistanceScale,settings.retoss.minDistance,settings.retoss.maxDistance),leaving=g.forward.x<-.1&&rawHome.x<0;
    const outcome=s.retossController.update({time,position:b.position,error,threshold,eligible:g.members.length>0&&visibleMembers&&!leaving,reading:!!l.reading,reduced:reduced||s.handoffPending||s.handoffFrozen,reserve:()=>landing({...l,depth:s.depth},g,groups,fish,aspect,viewHeight)});s.retoss=outcome.pose;
    for(const wave of outcome.waves)ripples.push({id:l.id,kind:wave.kind,x:wave.point.x,y:wave.point.y,depth:0,strength:wave.strength});
    if(outcome.started||outcome.move){s.active=null;s.helpers=[];for(const [id,action]of tailActions)if(action.titleId===l.id)tailActions.delete(id);for(const [key,value]of manifolds)if(value.titleId===l.id)manifolds.delete(key);}
    if(outcome.move){Body.setPosition(b,outcome.move);Body.setVelocity(b,{x:0,y:0});Body.setAngularVelocity(b,0);s.assist=null;s.world=unprojectWorld?unprojectWorld(b.position,s.depth):null;}
    if(!outcome.pose.interactive||s.handoffFrozen){Body.setVelocity(b,{x:0,y:0});Body.setAngularVelocity(b,0);s.active=null;s.helpers=[];s.crossSchools.clear();s.foreignHelpers.clear();s.status=s.handoffFrozen?'title-handoff':'retoss-'+outcome.pose.stage;}
    if(outcome.completed){const speed=Math.min(settings.retoss.dropSpeed,g.speed*.25);Body.setVelocity(b,{x:g.forward.x*speed/60,y:g.forward.y*speed/60});s.nextTry=time+.15;}

   }
   // Claims govern voluntary steering only. Ordinary compatible contacts keep
   // responding even if a different task has the best steering claim.
   const offers=[];
   for(const l of labels){const s=states.get(l.id);if(s.reading||s.plan.blocked||(!s.retoss.interactive||s.handoffFrozen))continue;for(const [id,schoolId]of s.crossSchools){const f=fish.find(f=>f.id===id);if(!f||f.depthAvoiding||f.actionDrive>=.2||brakes.has(id)||tailActions.has(id))continue;const own=labels.find(x=>x.id===schoolId),ownState=own&&states.get(own.id);if(ownState?.rescuing&&!ownState.assist&&ownState.intent.level>.6)continue;const r=localKick(s,f,groups,fish,time);if(!r)continue;offers.push({id,titleId:l.id,schoolId,cost:r.eta+Math.abs(wrap(Math.atan2(r.point.y-f.head.y,r.point.x-f.head.x)-Math.atan2(f.nativeForward?.y??0,f.nativeForward?.x??1)))*.3});}}
   offers.sort((a,b)=>a.cost-b.cost||a.titleId.localeCompare(b.titleId)||a.id-b.id);const assigned=new Map();for(const o of offers){if(claims.has(o.id)||(assigned.get(o.titleId)??0)>=settings.crossSchoolHelp.maxForeignGuides)continue;claims.set(o.id,o);states.get(o.titleId).foreignHelpers.add(o.id);assigned.set(o.titleId,(assigned.get(o.titleId)??0)+1);}
   const response=(id,value)=>{const old=contacts.get(id);if(old?.braking&&!value.braking){contacts.set(id,{...value,...old,speedScale:Math.min(old.speedScale??1,value.speedScale??1)});return;}contacts.set(id,{...old,...value,speedScale:Math.min(old?.speedScale??1,value.speedScale??1)});};
   for(const l of labels){const s=states.get(l.id),b=s.body,plan=s.plan,intent=s.intent,g=groups.find(g=>g.id===l.id);
    if((!s.retoss.interactive||s.handoffFrozen))continue;
    if(s.active&&claims.has(s.active.id)&&claims.get(s.active.id).titleId!==l.id)s.active=null;
    if(s.reading||reduced||plan.blocked||!plan.need){s.active=null;s.status=s.reading?'reading':plan.blocked?'gap-yield':'ahead';}
    if(s.active){const f=fish.find(f=>f.id===s.active.id);if(!f||!mayApproach(f,l,s,time)||time-s.active.started>settings.approachSeconds){if(f)failedUntil.set(f.id,time+(time-s.active.started>settings.approachSeconds?3:.5));s.active=null;s.nextTry=time+.35;s.status='retry';}}
    if(!s.reading&&!reduced&&plan.need&&plan.target&&!s.active&&time>s.nextTry){
     const candidates=fish.filter(f=>l.members.includes(f.id)&&mayApproach(f,l,s,time)&&(!claims.has(f.id)||claims.get(f.id).titleId===l.id)).map(f=>{const r=s.crossSchools.has(f.id)?localKick(s,f,groups,fish,time):route(s,f,plan),d=length(sub(r.point,f.head)),axis=unit(f.nativeForward??sub(f.head,f.back)),alignment=dot(axis,unit(sub(r.point,f.head)));return{f,r,d,cost:r.eta+(1-alignment)*.6+(f.id===s.lastFish&&!s.rescuing?.4:0)};}).filter(c=>c.d<settings.approachRadius&&(s.assist?R.safeSegment:safeSegment)(c.f.head,c.r.point,l.id,groups,settings.groupGap*.5+10)).sort((a,b)=>a.cost-b.cost);
     if(candidates.length)s.active={id:candidates[0].f.id,started:time};else{s.status='no-safe-fish';s.nextTry=time+.25;}
    }
    // Leading individuals briefly wait for the main body during a recovery.
    // Staggered releases and a per-fish rest prevent a permanently paced school.
    if(plan.need&&plan.along<-70&&!s.reading){
     const leaders=fish.filter(f=>l.members.includes(f.id)&&f.id!==s.active?.id&&f.actionDrive<.1&&dot(sub(f.head,g.center),g.forward)>Math.max(12,g.front*.4)).sort((a,b)=>dot(sub(b.head,g.center),g.forward)-dot(sub(a.head,g.center),g.forward)).slice(0,plan.along<-100?2:1);
     for(const f of leaders){let e=waited.get(f.id);if(!e||time>e.until+1){e={until:time+3+hash(l.id+f.id)};waited.set(f.id,e);}if(time<e.until&&!claims.has(f.id))steering.set(f.id,{speedScale:.3+hash(f.id)*.2,role:'wait-for-school'});}
    }
    s.helpers=[];
    const eligible=!s.reading&&!reduced&&plan.target?fish.filter(f=>mayApproach(f,l,s,time)&&(!claims.has(f.id)||claims.get(f.id).titleId===l.id)):[];
    const available=plan.need?eligible:[];
    // Recruit a nearby tail only when its ACTUAL projected rear-spine arc can
    // reach ink. Scheduling a stroke never applies a force on its own.
    const tailSettings=settings.tailStroke??{};
    if(tailSettings.enabled&&!s.reading&&!plan.blocked&&plan.need){for(const f of fish){
     if((!l.members.includes(f.id)&&!s.foreignHelpers.has(f.id))||(claims.has(f.id)&&claims.get(f.id).titleId!==l.id)||Math.abs(f.depth-s.depth)>=settings.depthTolerance||f.depthAvoiding||f.actionDrive>=.2||!f.tailReach||tailActions.has(f.id)||time-(lastTail.get(f.id)??-100)<tailSettings.cooldownSeconds||time-(lastHit.get(f.id)??-100)<settings.brakeSeconds+settings.recoverSeconds)continue;
     const reach=f.tailReach,axis=unit(sub(reach.positive,reach.negative)),desired=unit(sub(plan.target,b.position));if(Math.abs(dot(axis,desired))<.3)continue;
     const strength=Math.max(A.strengthFor(intent.remaining,tailSettings),intent.rescuing?.65+.35*intent.level:0),sign=dot(axis,desired)>=0?1:-1,duration=A.tailStroke(strength,0,sign,tailSettings).duration,span=reach.angle??.53,at=angle=>add(reach.negative,sub(reach.positive,reach.negative),clamp((angle+span)/(2*span),0,1)),start=at(A.tailStroke(strength,duration*.3,sign,tailSettings).angle),end=at(A.tailStroke(strength,duration*.53,sign,tailSettings).angle);
     const plannedDirection=unit(sub(end,start));if(!I.assess(intent,plannedDirection).strong||intent.remaining<settings.minGlide*.5)continue;
     if(!glyphContact(b,l,f,end,start,5,250)||!safeSegment(start,end,l.id,groups.filter(g=>g.id!==s.crossSchools.get(f.id)),settings.groupGap*.5))continue;
     const action={titleId:l.id,fishId:f.id,started:time,strength,sign,heading:f.heading,direction:plannedDirection,helperSchoolId:s.crossSchools.get(f.id)??null,hit:false};tailActions.set(f.id,action);lastTail.set(f.id,time);
    }}
    // All compatible fish remain eligible for ordinary geometry, independent
    // of proactive tasks. Body stations are sampled from the rendered spine.
    const touching=[];
    for(const f of fish.filter(f=>(l.members.includes(f.id)||s.crossSchools.has(f.id))&&Math.abs(f.depth-s.depth)<settings.depthTolerance)){
     const axis=unit(f.nativeForward??sub(f.head,f.back)),head=glyphContact(b,l,f);if(head)touching.push({...head,f,axis,part:'head'});
     const stored=previousParts.get(f.id),old=stored?.laps===f.laps?stored:null;
     if(!head)for(const [i,p]of (f.bodyContacts??[]).entries()){const before=old?.body?.[i],velocity=before&&dt>0?sub(p,before):axis,hit=glyphContact(b,l,{...f,nativeForward:unit(velocity,axis)},p,before,p.radius??4);if(hit){touching.push({...hit,f,axis:unit(velocity,axis),surfaceSpeed:before&&dt>0?length(velocity)/dt:(f.screenSpeed??f.speed*800),part:'body'});break;}}
     const action=tailActions.get(f.id),pose=f.tailPose;
     if(action&&action.titleId===l.id&&!action.hit&&pose?.actionId===action.started&&pose.stage==='strike')for(const [i,p]of (f.tailContacts??[]).entries()){const before=old?.tail?.[i];if(!before||!dt)continue;const velocity=sub(p,before);if(length(velocity)/dt<2)continue;const hit=glyphContact(b,l,{...f,nativeForward:unit(velocity)},p,before,p.radius??3);if(hit){touching.push({...hit,f,axis:unit(velocity),surfaceSpeed:length(velocity)/dt,part:'tail',strength:action.strength,action});break;}}
    }
    const guides=available.map(f=>({f,r:s.crossSchools.has(f.id)?localKick(s,f,groups,fish,time):route(s,f,plan)})).filter(c=>c.r&&length(sub(c.r.point,c.f.head))<settings.approachRadius&&(s.assist?R.safeSegment:safeSegment)(c.f.head,c.r.point,l.id,groups,settings.groupGap*.5+10)).sort((a,b)=>(a.r.eta+Math.abs(wrap(Math.atan2(a.r.point.y-a.f.head.y,a.r.point.x-a.f.head.x)-Math.atan2(a.f.nativeForward?.y??0,a.f.nativeForward?.x??1)))*.3)-(b.r.eta+Math.abs(wrap(Math.atan2(b.r.point.y-b.f.head.y,b.r.point.x-b.f.head.x)-Math.atan2(b.f.nativeForward?.y??0,b.f.nativeForward?.x??1)))*.3)).slice(0,2);
    for(const {f,r}of guides){const axis=unit(f.nativeForward??sub(f.head,f.back));if(s.crossSchools.has(f.id)){if(r.phase==='home-tail'&&!tailActions.has(f.id))continue;steering.set(f.id,{targetTitleId:l.id,helperSchoolId:s.crossSchools.get(f.id),homeSchoolId:s.crossSchools.get(f.id),heading:f.heading,speedScale:r.phase==='home-kick'?settings.crossSchoolHelp.headBurstScale:r.phase==='home-body'?1:0,effort:1,turnScale:1,role:r.phase});s.helpers.push(f.id);continue;}const delta=sub(r.point,f.head),basis=f.steeringBasis,det=basis?basis.x.x*basis.y.y-basis.x.y*basis.y.x:0;
     const desired=basis&&Math.abs(det)>1e-12?Math.atan2((basis.x.x*delta.y-basis.x.y*delta.x)/det,(delta.x*basis.y.y-delta.y*basis.y.x)/det):f.heading+Math.atan2(delta.y,delta.x)-Math.atan2(axis.y,axis.x),strike=r.phase==='strike'&&dot(axis,r.direction)>.5&&I.assess(intent,axis).strong;
     steering.set(f.id,{targetTitleId:l.id,helperSchoolId:s.crossSchools.get(f.id)??null,heading:f.heading+clamp(wrap(desired-f.heading),-1.1,1.1),speedScale:r.phase==='side-push'?(s.rescuing?1.15:.8):strike&&dot(axis,r.direction)>.88?(s.rescuing?settings.directionRescue.approachSpeed:1.9):clamp(length(delta)/85,.12,1.15),effort:r.phase==='side-push'?.5:strike?(s.rescuing?1:.95):.3,turnScale:s.rescuing?2.8:2.2,role:r.phase});s.helpers.push(f.id);
    }
    const fresh=[],forces=[];
    for(const hit of touching){hit.assessment=I.assess(intent,hit.axis);const {f,glyphIndex,normal}=hit,key=l.id+'|'+f.id+'|'+glyphIndex+'|'+hit.part;const previous=manifolds.get(key);if(!previous&&dot(hit.axis,normal)<-.05)continue;seenPairs.add(key);const episode=previous??[...manifolds.values()].find(v=>v.titleId===l.id&&v.fishId===f.id&&(hit.part!=='head'||v.part==='head')&&time-v.time<=(settings.contactReleaseSeconds??.1));manifolds.set(key,{time,started:episode?.started??time,fishId:f.id,titleId:l.id,part:hit.part});
     if(!previous&&(hit.part==='head'?f.speed>.0001:hit.surfaceSpeed>1)&&dot(hit.axis,normal)>-.05){fresh.push(hit);forces.push(hit);if(hit.part==='head'&&!episode)brakes.set(f.id,time);if(hit.action)hit.action.hit=true;}
     if(hit.part==='body'){if(previous&&hit.surfaceSpeed>1&&dot(hit.axis,normal)>0)forces.push({...hit,continuous:true});response(f.id,{...contacts.get(f.id),targetTitleId:l.id,helperSchoolId:s.crossSchools.get(f.id)??null,effort:s.crossSchools.has(f.id)?1:undefined,speedScale:hit.assessment.reverse?.2:.68,heading:s.crossSchools.has(f.id)?undefined:hit.assessment.reverse?f.heading+(f.id%2?1:-1)*.8:contacts.get(f.id)?.heading,role:hit.assessment.reverse?'reverse-yield':'body-push'});continue;}
     if(hit.part==='tail')continue;
     // Contact remains a fish response even when a safe long glide is impossible.
     // After the brief stop, turn out along a side rather than tunnelling through.
     const age=time-(episode?.started??time),turn=(f.id%2?1:-1)*.8;
     response(f.id,{targetTitleId:l.id,helperSchoolId:s.crossSchools.get(f.id)??null,effort:s.crossSchools.has(f.id)?1:undefined,heading:s.crossSchools.has(f.id)?undefined:f.heading+(age>settings.brakeSeconds?turn:0),speedScale:age>settings.brakeSeconds?.45:.025,turnScale:2.2,braking:true,role:'glyph-contact'});
    }
    if(!forces.length)continue;
    const drag=intent.drag,base={x:b.velocity.x*60,y:b.velocity.y*60};let impulse={x:0,y:0},torque=0;
    for(const hit of forces){const assessment=hit.assessment??I.assess(intent,hit.axis),wanted=plan.target?Math.max(settings.minGlide,dot(sub(plan.target,b.position),hit.axis)):settings.minGlide,requested=hit.part==='body'?(hit.continuous?(settings.bodyPush?.forcePerSecond??62)*dt:(settings.bodyPush?.entrySpeed??32)):hit.part==='tail'?(settings.tailStroke.impulseRange[0]+(settings.tailStroke.impulseRange[1]-settings.tailStroke.impulseRange[0])*hit.strength):clamp(wanted*drag,...settings.impulseRange),velocity=I.speed(intent,assessment,s.crossSchools.has(hit.f.id)&&assessment.strong&&!hit.continuous?Math.max(requested,settings.crossSchoolHelp.minImpulse+(settings.crossSchoolHelp.maxSpeed-settings.crossSchoolHelp.minImpulse)*intent.level)-Math.min(0,dot(base,hit.axis)):requested,hit.part,base,settings);hit.contactImpulse=velocity;hit.reverseLimited=assessment.reverse;hit.feedbackScale=assessment.reverse?.28:1;
     impulse=add(impulse,hit.axis,velocity);const lever=((hit.point.x-b.position.x)*hit.axis.y-(hit.point.y-b.position.y)*hit.axis.x)/Math.max(10,l.height/2);torque+=clamp(lever,-1,1)*.65*(assessment.reverse?.08:1)*(hit.continuous?dt:hit.part==='body'?.3:hit.part==='tail'?.4+.6*hit.strength:1);}
    impulse=I.budget(intent,base,impulse);let velocity=add(base,impulse);const homeKick=forces.some(h=>s.crossSchools.has(h.f.id)&&!h.continuous&&h.assessment.strong),speedLimit=homeKick?Math.max(length(base),settings.crossSchoolHelp.maxSpeed):forces.every(h=>h.part==='body')?Math.max(length(base),(settings.bodyPush?.maxSpeed??120)*(1+intent.level)):Math.max(length(base),intent.maxSpeed);if(length(velocity)>speedLimit)velocity=add({x:0,y:0},unit(velocity),speedLimit);
    if(s.reading||reduced)velocity={x:0,y:0};
    let rest=add(b.position,velocity,1/drag),rejected=false;
    while(length(velocity)>1&&(!inView(rest,l,aspect,effectiveSettings,b.position)||!(s.assist?R.safeSegment:safeSegment)(b.position,rest,l.id,groups,plan.padding,s.assist?.hostIds))){velocity={x:velocity.x*.65,y:velocity.y*.65};rest=add(b.position,velocity,1/drag);rejected=true;}
    if(length(velocity)<=1){velocity={x:0,y:0};rest={...b.position};}if(rejected)gapRejections++;
    Body.setVelocity(b,{x:velocity.x/60,y:velocity.y/60});Body.setAngularVelocity(b,s.gentle||reduced?0:clamp(b.angularVelocity+torque/60,-.65/60,.65/60));
    if(fresh.length)s.lastImpact=time;s.lastFish=forces.at(-1).f.id;s.active=null;s.status=rejected?'contact-yield':s.reading?'reading':'coasting';s.nextTry=time+.3;
    for(const {f,axis,point,glyphIndex,part,strength,contactImpulse,reverseLimited,feedbackScale}of fresh){lastHit.set(f.id,time);events.push({sequence:++eventSequence,time,id:l.id,fishId:f.id,glyphIndex,part,strength:strength??null,ownerSchoolId:l.id,helperSchoolId:s.crossSchools.get(f.id)??null,returnStage:s.assist?.stage??null,directionReference:s.assist?'owner-return':'school-forward',contactImpulse,reverseLimited,feedbackScale,rescueLevel:intent.level,forwardAlignment:dot(axis,intent.forward),targetAlignment:dot(axis,intent.direction),targetDistance:intent.distance,recallContact:I.assess(intent,axis).recall,depthDifference:Math.abs(f.depth-s.depth),point:{...point},speed:length(velocity),angle:b.angle,target:{...(plan.target??b.position)},predictedRest:{...rest},frontAlong:plan.along,source:'active-fish-contact',direction:{...axis},gapChecked:true,gapLimited:rejected});if(events.length>100)events.shift();}

   }
   for(const [id,value]of steering)if(!contacts.has(id))contacts.set(id,value);
   for(const [key,value]of manifolds)if(!seenPairs.has(key)&&time-value.time>(settings.contactReleaseSeconds??.1))manifolds.delete(key);
   for(const [id,at]of brakes){const age=time-at,total=settings.brakeSeconds+settings.recoverSeconds;if(age>total){brakes.delete(id);continue;}const t=clamp((age-settings.brakeSeconds)/settings.recoverSeconds,0,1);const contact=contacts.get(id);contacts.set(id,{...contact,speedScale:Math.min(contact?.braking?contact.speedScale:1,.025+.975*t*t*(3-2*t)),braking:true,role:contact?.role==='glyph-contact'?'glyph-contact':'recover'});}
   for(const [id,action]of tailActions){const f=fish.find(f=>f.id===id),s=states.get(action.titleId),stroke=A.tailStroke(action.strength,time-action.started,action.sign,settings.tailStroke);if(!f||!s||s.reading||(!s.retoss.interactive||s.handoffFrozen)||s.plan.blocked||(action.helperSchoolId&&(!groups.some(g=>g.id===action.helperSchoolId)||R.signedClearance(f.center??f.head,R.homeEnvelope(f,groups.find(g=>g.id===action.helperSchoolId),fish,settings))>0))||f.depthAvoiding||f.actionDrive>=.2||!stroke.active||(!action.hit&&(!I.assess(s.intent,action.direction).strong||(action.helperSchoolId&&!s.crossSchools.has(id))))){tailActions.delete(id);continue;}const existing=contacts.get(id);contacts.set(id,{...existing,tailStroke:action,targetTitleId:action.titleId,helperSchoolId:action.helperSchoolId,homeSchoolId:action.helperSchoolId,heading:action.heading,turnScale:1.4,speedScale:action.helperSchoolId?0:Math.min(existing?.speedScale??1,.35),effort:Math.max(existing?.effort??0,.35+action.strength*.65),role:'tail-'+stroke.stage});}
   for(const [id,command]of contacts){if(!command.helperSchoolId)continue;const f=fish.find(f=>f.id===id),homeGroup=groups.find(g=>g.id===command.helperSchoolId);if(!f||!homeGroup)continue;const home=R.homeEnvelope(f,homeGroup,fish,settings),axis=unit(f.nativeForward??sub(f.head,f.back)),next=add(f.center??f.head,axis,(f.screenSpeed??f.speed*800)*(command.speedScale??1)*settings.crossSchoolHelp.headLookaheadSeconds);if(command.tailStroke||R.signedClearance(next,home)>0)command.speedScale=0;command.homeSchoolId=homeGroup.id;command.homeBounded=true;}
   accumulator+=dt;while(accumulator+1e-9>=settings.step){
    for(const l of labels){const s=states.get(l.id),b=s.body;if((!s.retoss.interactive||s.handoffFrozen)){Body.setVelocity(b,{x:0,y:0});Body.setAngularVelocity(b,0);continue;}b.frictionAir=s.reading ? .24 : settings.frictionAir;
     if(s.reading){Body.setVelocity(b,{x:b.velocity.x*.55,y:b.velocity.y*.55});Body.setAngularVelocity(b,b.angularVelocity*.45);}else{const omega=b.angularVelocity*60,acc=-18*(b.angle-s.restAngle)-6*omega;Body.setAngularVelocity(b,(omega+acc*settings.step)/60);}}
    Engine.update(engine,settings.step*1000);accumulator-=settings.step;
    for(const l of labels){const s=states.get(l.id),b=s.body,limit=settings.maxAngleDegrees*Math.PI/180;if(Math.abs(b.angle)>limit){Body.setAngle(b,clamp(b.angle,-limit,limit));Body.setAngularVelocity(b,0);}}
   }
   const poses=new Map(labels.map(l=>{const s=states.get(l.id),b=s.body;if(unprojectWorld)s.world=unprojectWorld(b.position,s.depth);return[l.id,{x:b.position.x,y:b.position.y,depth:s.depth,angle:b.angle,reading:s.reading,speed:length(b.velocity)*60,activeFish:s.active?.id??null,handoffKey:s.handoffKey,handoffs:s.handoffs,handoffFrozen:s.handoffFrozen,retoss:s.retoss,participatingFish:s.helpers??[],foreignHelpers:[...s.foreignHelpers??[]],returningTitle:!!s.assist,returnStage:s.assist?.stage??null,returnGoal:s.assist?.goal??null,returnHosts:s.assist?.hostIds??[],rescuing:s.rescuing,rescueLevel:s.intent.level,lag:s.intent.lag,lastImpact:s.lastImpact,status:s.status,frontAlong:s.plan.along,target:s.plan.target,world:s.world,visible:groups.find(g=>g.id===l.id).core.some(id=>{const f=fish.find(f=>f.id===id);return f&&f.center&&f.center.x>0&&f.center.x<aspect*1000&&f.center.y>0&&f.center.y<1000;})||!fish.some(f=>f.center)}];}));
   for(const f of fish){previousHeads.set(f.id,{...f.head});previousParts.set(f.id,{laps:f.laps,body:f.bodyContacts?.map(p=>({...p})),tail:f.tailContacts?.map(p=>({...p}))});}
   return{poses,contacts,ripples};
  }
  return{update,events:()=>events,snapshot:()=>({engine:'Matter.js '+Matter.version,passiveTranslation:true,tailActions:[...tailActions.values()].map(a=>({...a})),commands:[...contacts].map(([id,c])=>({id,...c})),edges:edgeState,gapRejections,groups:lastGroups,events:events.map(e=>({...e})),states:[...states].map(([id,s])=>({id,retossState:s.retossController.snapshot(),position:{...s.body.position},velocity:{...s.body.velocity},angle:s.body.angle,reading:s.reading,activeFish:s.active?.id??null,handoffKey:s.handoffKey,handoffs:s.handoffs,handoffFrozen:s.handoffFrozen,retoss:s.retoss,participatingFish:s.helpers??[],foreignHelpers:[...s.foreignHelpers??[]],returningTitle:!!s.assist,returnStage:s.assist?.stage??null,returnGoal:s.assist?.goal??null,returnHosts:s.assist?.hostIds??[],rescuing:s.rescuing,rescueLevel:s.intent?.level,lag:s.intent?.lag,lastImpact:s.lastImpact,lastFish:s.lastFish,status:s.status,frontAlong:s.plan?.along,target:s.plan?.target,depth:s.depth,epoch:s.epoch})),brakingFish:[...brakes.keys()]}),clear(){states.clear();groupsBefore.clear();partitionsBefore.clear();previousHeads.clear();previousParts.clear();tailActions.clear();lastTail.clear();manifolds.clear();brakes.clear();lastHit.clear();events.length=0;Composite.clear(engine.world,false);walls=[];edgeKey="";Engine.clear(engine);accumulator=0;}};
 }
 if(typeof module!=='undefined'&&module.exports)module.exports={createSchoolTitleMotion};else root.createSchoolTitleMotion=createSchoolTitleMotion;
})(globalThis);
