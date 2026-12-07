/* Presentation only: normal ink hides/reappears through the retained wet-ink
 * shader. A partition handoff may relocate once, only at complete transparency. */
(function(root){'use strict';
 const clamp=x=>Math.max(0,Math.min(1,x)),smooth=x=>{x=clamp(x);return x*x*(3-2*x);};
 const defaults={dissolveSeconds:.5,dropSeconds:.45,hideDelaySeconds:.12,showDelaySeconds:.06,dissolveStrength:.035,dropStrength:.07};
 function choosePartition(points,lookup,current=null){
  const get=id=>lookup instanceof Map?lookup.get(id):lookup(id),portal=points.some(p=>Number.isFinite(get(p.id)?.portalGeneration));
  if(!portal)return{portal:false,key:current,members:points};
  const buckets=new Map();for(const p of points){const key=get(p.id)?.portalGeneration??0;if(!buckets.has(key))buckets.set(key,[]);buckets.get(key).push(p);}
  let key=current,count=buckets.get(key)?.length??0;
  for(const [candidate,members]of buckets)if(members.length>count){key=candidate;count=members.length;}
  return{portal:true,key,members:buckets.get(key)??[]};
 }
 function createTitleVisibility(options={}){
  const cfg={...defaults,...options};let stage='hidden',alpha=0,at=0,from=0,to=0,duration=0,bound,pending=null,requested=false,requestedAt=0,transferSettling=false,muted=false,suppress=false;
  const events=[],history=[];
  function sample(time){if(stage!=='drop'&&stage!=='dissolve')return;const p=duration?clamp((time-at)/duration):1;alpha=from+(to-from)*smooth(p);if(p===1){stage=to?'normal':'hidden';alpha=to;if(to)transferSettling=false;}}
  function transition(next,time){
   const target=next==='drop'?1:0;if(to===target&&stage===next)return;
   const wasHidden=alpha<=1e-6;from=alpha;to=target;at=time;duration=(target?cfg.dropSeconds:cfg.dissolveSeconds)*Math.abs(to-from);stage=next;
   if(!muted&&!suppress&&((next==='dissolve'&&!wasHidden)||(next==='drop'&&wasHidden)))events.push({kind:next,strength:next==='drop'?cfg.dropStrength:cfg.dissolveStrength});
   history.push({time,stage:next,key:pending??bound,alpha});if(history.length>30)history.shift();sample(time);
  }
  function pose(){const fading=stage==='dissolve',dropping=stage==='drop';return{stage:fading?'dissolve':dropping?'drop':stage,progress:fading?1-alpha:alpha,opacity:alpha,surfaceMix:fading||dropping?1-alpha:0,drift:fading?1-alpha:dropping?(1-alpha)*.3:0,interactive:requested&&stage==='normal'&&alpha===1&&pending===null,rendered:alpha>.005,transfer:pending!==null||transferSettling};}
  return{
   update({time,visible,key,reduced=false,opacity=1,suppressWaves=false}){
    sample(time);muted=reduced;suppress=suppressWaves;
    if(bound===undefined)bound=key;
    if(visible!==requested){requested=visible;requestedAt=time;if(!visible&&opacity<alpha){alpha=clamp(opacity);stage=alpha?'normal':'hidden';}}
    const changed=key!==bound;
    if(changed){if(pending!==key&&opacity<alpha){alpha=clamp(opacity);stage=alpha?'normal':'hidden';}pending=key;}
    else if(pending!==null)pending=null;
    if(reduced){alpha=pending!==null?0:visible?1:0;stage=alpha?'normal':'hidden';from=alpha;to=alpha;transferSettling=false;}
    else if(pending!==null){if(alpha>0&&stage!=='dissolve')transition('dissolve',time);}
    else{
     const delay=requested?cfg.showDelaySeconds:cfg.hideDelaySeconds;
     if(time-requestedAt>=delay){if(requested&&alpha<1&&stage!=='drop')transition('drop',time);else if(!requested&&alpha>0&&stage!=='dissolve')transition('dissolve',time);}
    }
    return{pose:pose(),relocate:pending!==null&&alpha===0?{key:pending}:null};
   },
   commit(time,key){if(pending!==key||alpha!==0)return false;bound=key;pending=null;transferSettling=requested;if(muted){alpha=requested?1:0;stage=alpha?'normal':'hidden';transferSettling=false;}else if(requested)transition('drop',time);return true;},
   pose,events(){return events.splice(0);},snapshot:()=>({stage,alpha,bound,pending,requested,transferSettling,history:history.map(r=>({...r}))})
  };
 }
 const api={createTitleVisibility,choosePartition,defaults};if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.SchoolTitleVisibility=api;
})(globalThis);
