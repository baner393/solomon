/* Eject a stray title toward its owner while helpers stay in their own school.
 * Local visibility routing reuses SchoolTitlePlanning's group envelopes and
 * segment clearance. It advises fish and never moves or reassigns ink. */
(function(root){'use strict';
 const P=typeof module!=='undefined'&&module.exports?require('./school-title-planning.js'):root.SchoolTitlePlanning;
 const {add,sub,dot,length,unit,clamp,support}=P;
 function signedClearance(p,g,padding=0){const d=sub(p,g.center),x=Math.abs(dot(d,g.forward)-(g.front-g.back)/2)-(g.front+g.back)/2,y=Math.abs(dot(d,g.side))-g.halfWidth;return Math.hypot(Math.max(0,x),Math.max(0,y))+Math.min(0,Math.max(x,y))-padding;}
 function safeSegment(from,to,owner,groups,padding,ejectHosts=[]){
  const obstacles=groups.filter(g=>!ejectHosts.includes(g.id)||signedClearance(from,g)>0);
  if(!P.safeSegment(from,to,owner,obstacles,padding))return false;
  for(const g of obstacles){if(g.id===owner)continue;let last=signedClearance(from,g,padding);if(last>=0)continue;for(let i=1;i<=16;i++){const next=signedClearance(add(from,sub(to,from),i/16),g,padding);if(next<last-.25)return false;last=next;}}
  return true;
 }
 function goal(l,g,settings){const lead=settings.frontGap+clamp(g.speed*settings.leadSeconds,0,settings.maxLead);return add(g.center,g.forward,g.front+support(l,g.forward)+lead);}
 function sameObstacles(before,groups){return before?.length===groups.length&&groups.every(g=>{const old=before.find(x=>x.id===g.id);return old&&length(sub(old.center,g.center))<14&&dot(old.forward,g.forward)>.985&&Math.abs(old.front-g.front)<14&&Math.abs(old.back-g.back)<14&&Math.abs(old.halfWidth-g.halfWidth)<14;});}
 function plan(l,position,g,groups,base,settings,aspect,previous){
  const cfg=settings.crossSchoolHelp;if(!cfg?.enabled)return null;const others=groups.filter(x=>x.id!==l.id&&x.members.length),destination=P.fitTarget(goal(l,g,settings),l,aspect,settings,g.forward.x<-.1)??goal(l,g,settings),distance=length(sub(destination,position));
  const intruders=others.filter(x=>Math.abs(x.depth-l.depth)<settings.depthTolerance&&signedClearance(position,x)<=cfg.intrusionPadding);
  if(!previous&&(!intruders.length||distance<cfg.minReturnDistance))return null;
  if(previous&&distance<cfg.handoffDistance&&others.every(x=>signedClearance(position,x)>cfg.releasePadding))return null;
  const hostIds=[...new Set([...(previous?.hostIds??[]),...intruders.map(x=>x.id)])].filter(id=>others.some(x=>x.id===id));if(!hostIds.length)return null;
  const padding=base.padding,edge=(settings.edgeBounceInsetPixels??14)*1000/(settings.viewHeight??1000),fits=p=>p.x>=-180&&p.x<=aspect*1000-edge-l.width/2-l.height*.06&&p.y>=edge+l.height/2&&p.y<=1000-edge-l.height/2;
  let route=previous?.route?.filter(p=>length(sub(position,p))>cfg.waypointRadius),stage=previous?.stage??'return';
  if(!route?.length||length(sub(previous.goal,destination))>14||!sameObstacles(previous.obstacles,others)||!safeSegment(position,route[0],l.id,groups,padding,hostIds)){
   const nodes=[position],goals=[],localExits=[];
   for(const k of [0,.45,-.45,.85,-.85]){const p=add(destination,g.side,k*Math.min(g.halfWidth,l.height*.55));if(fits(p)){goals.push(nodes.length);nodes.push(p);}}
   for(const other of others){const pad=padding+cfg.routeMargin,rel=sub(position,other.center),along=clamp(dot(rel,other.forward),-other.back,other.front),cross=clamp(dot(rel,other.side),-other.halfWidth,other.halfWidth);
    const points=[add(add(other.center,other.forward,other.front+pad),other.side,cross),add(add(other.center,other.forward,-other.back-pad),other.side,cross),add(add(other.center,other.forward,along),other.side,other.halfWidth+pad),add(add(other.center,other.forward,along),other.side,-other.halfWidth-pad)];
    for(const a of [-other.back-pad,other.front+pad])for(const b of [-other.halfWidth-pad,other.halfWidth+pad])points.push(add(add(other.center,other.forward,a),other.side,b));
    for(const p of points)if(fits(p)){const index=nodes.length;nodes.push(p);if(hostIds.includes(other.id))localExits.push(index);}
   }
   const dist=nodes.map(()=>Infinity),prev=nodes.map(()=>-1),done=new Set();dist[0]=0;let end=-1;
   while(done.size<nodes.length){let at=-1;for(let i=0;i<nodes.length;i++)if(!done.has(i)&&(at<0||dist[i]<dist[at]))at=i;if(at<0||!Number.isFinite(dist[at]))break;done.add(at);if(goals.includes(at)){end=at;break;}for(let i=1;i<nodes.length;i++){if(done.has(i)||!safeSegment(nodes[at],nodes[i],l.id,groups,padding,hostIds))continue;const cost=dist[at]+length(sub(nodes[at],nodes[i]));if(cost<dist[i]){dist[i]=cost;prev[i]=at;}}}
   if(end<0){end=localExits.filter(i=>Number.isFinite(dist[i])).sort((a,b)=>(dist[a]+length(sub(nodes[a],destination)))-(dist[b]+length(sub(nodes[b],destination))))[0]??-1;stage='escape-wait';}
   route=[];for(let i=end;i>0;i=prev[i]){route.unshift(nodes[i]);if(prev[i]<0)break;}
  }
  if(!route.length)return{hostIds,route,goal:destination,target:null,stage:'blocked',padding,obstacles:others.map(x=>({...x}))};
  return{hostIds,route,goal:destination,target:route[0],stage,padding,obstacles:others.map(x=>({...x}))};
 }
 function homeEnvelope(f,g,fish,settings){
  const peers=fish.filter(o=>o.id!==f.id&&g.members.includes(o.id)),points=(peers.length?peers:[f]).flatMap(o=>[o.head,o.back]),along=points.map(p=>dot(sub(p,g.center),g.forward)),cross=points.map(p=>dot(sub(p,g.center),g.side)),pad=settings.crossSchoolHelp.memberPadding,minA=Math.min(...along)-pad,maxA=Math.max(...along)+pad,minB=Math.min(...cross)-pad,maxB=Math.max(...cross)+pad;
  return{...g,center:add(add(g.center,g.forward,(minA+maxA)/2),g.side,(minB+maxB)/2),front:(maxA-minA)/2,back:(maxA-minA)/2,halfWidth:(maxB-minB)/2};
 }
 function helperSchool(f,l,position,groups,mission,settings,fish){
  if(!mission||l.members.includes(f.id)||Math.abs(f.depth-l.depth)>=settings.depthTolerance)return null;
  const cfg=settings.crossSchoolHelp;if(length(sub(f.head,position))>cfg.contactRadius)return null;
  return groups.filter(g=>g.id!==l.id&&mission.hostIds.includes(g.id)&&g.members.includes(f.id)&&signedClearance(position,g)<=cfg.intrusionPadding&&signedClearance(f.center??f.head,homeEnvelope(f,g,fish,settings))<=0).sort((a,b)=>signedClearance(position,a)-signedClearance(position,b)||a.id.localeCompare(b.id))[0]?.id??null;
 }

 const api={signedClearance,safeSegment,goal,plan,helperSchool,homeEnvelope};if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.SchoolTitleAssist=api;
})(globalThis);
