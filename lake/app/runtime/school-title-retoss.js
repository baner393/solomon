/* Rare, explicit lake-water recovery. Normal ink remains contact-driven.
 * Cooldown applies only to re-tossing, never to ordinary fish collisions. */
(function(root){'use strict';
 const clamp=x=>Math.max(0,Math.min(1,x)),smooth=x=>{x=clamp(x);return x*x*(3-2*x);};
 function createTitleRetoss(settings){
  let stage='normal',at=0,farSince=null,best=Infinity,lastProgress=0,cooldownUntil=-Infinity,nextReserve=0,reserved=null,count=0,lastReason=null,observationStarted=null,warmupBest=Infinity;
  const history=[],recentErrors=[];
  function observe(time,error){
   if(error<settings.prolongedDistance){recentErrors.length=0;observationStarted=null;warmupBest=Infinity;best=error;lastProgress=time;return;}
   if(observationStarted===null){observationStarted=time;warmupBest=error;}
   recentErrors.push({time,error});while(recentErrors.length>1&&(time-recentErrors[0].time>settings.stallSeconds||recentErrors.length>1024))recentErrors.shift();
   // Confirm raw low-point progress while the first window fills. Its fixed
   // start cannot roll forward and keep an oscillating episode in warmup.
   if(time-observationStarted<=settings.stallSeconds&&error<warmupBest-settings.progressDistance){warmupBest=error;lastProgress=time;}
   // A temporary low during repeated back-and-forth motion is not recovery.
   // The short window's upper envelope must improve before refreshing progress.
   const progressError=Math.max(...recentErrors.map(sample=>sample.error));
   if(!Number.isFinite(best)||progressError<best-settings.progressDistance){best=progressError;lastProgress=time;}else if(progressError>best+settings.progressDistance)best=progressError;
  }
  function reset(time,error){farSince=null;best=error;lastProgress=time;recentErrors.length=0;observationStarted=null;warmupBest=Infinity;}
  function pose(time){if(stage==='normal')return{stage:'normal',progress:0,opacity:1,surfaceMix:0,drift:0,interactive:true};const dropping=stage==='drop'||stage==='restore',p=clamp((time-at)/(dropping?settings.dropSeconds:settings.dissolveSeconds)),k=smooth(p);return{stage:dropping?'drop':'dissolve',progress:p,opacity:dropping?k:1-k,surfaceMix:dropping?1-k:k,drift:dropping?(1-k)*.3:k,interactive:false};}
  return{update({time,position,error,threshold,eligible=true,reading=false,reduced=false,reserve}){
   let move=null,started=false,completed=false,aborted=false;const waves=[];
   if(!settings.enabled||reduced){stage='normal';reset(time,error);return{pose:pose(time),move,waves,started,completed,aborted};}
   if(stage==='normal'){
    if(!eligible||reading){reset(time,error);return{pose:pose(time),move,waves,started,completed,aborted};}
    observe(time,error);if(error>threshold){farSince??=time;}else farSince=null;
    const stalledFor=time-lastProgress,farFor=farSince===null?0:time-farSince,reason=farFor>=settings.farSeconds&&stalledFor>=settings.stallSeconds?'far-stalled':error>=settings.prolongedDistance&&stalledFor>=settings.prolongedSeconds?'prolonged-stall':null;
    if(reason&&!reading&&time>=cooldownUntil&&time>=nextReserve){reserved=reserve();if(reserved){stage='dissolve';at=time;started=true;lastReason=reason;waves.push({kind:'dissolve',point:{...position},strength:settings.dissolveStrength});history.push({time,kind:'start',reason,position:{...position},reserved:{...reserved}});}else{lastReason='no-safe-landing';nextReserve=time+settings.retrySeconds;}}
   }else if(stage==='dissolve'&&time-at>=settings.dissolveSeconds){
    // Revalidate at the only relocation instant; a moving school can invalidate
    // a previously safe spot. Failed reservation restores ink at the old spot.
    const current=eligible?reserve():null;at=time;if(current){reserved=current;stage='drop';move={...current};count++;waves.push({kind:'drop',point:{...current},strength:settings.dropStrength});history.push({time,kind:'relocate',point:{...current}});}else{stage='restore';aborted=true;cooldownUntil=time+settings.retrySeconds;history.push({time,kind:'aborted'});}
   }else if((stage==='drop'||stage==='restore')&&time-at>=settings.dropSeconds){const wasDrop=stage==='drop';stage='normal';completed=wasDrop;cooldownUntil=time+(wasDrop?settings.cooldownSeconds:settings.retrySeconds);reset(time,error);history.push({time,kind:wasDrop?'settled':'restored'});}
   if(history.length>30)history.splice(0,history.length-30);
   return{pose:pose(time),move,waves,started,completed,aborted};
  },snapshot:()=>({stage,count,cooldownUntil,farSince,lastProgress,bestError:best,progressSamples:recentErrors.length,lastReason,reserved:reserved?{...reserved}:null,history:history.map(e=>({...e}))})};
 }
 const api={createTitleRetoss};if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.SchoolTitleRetoss=api;
})(globalThis);
