/* Direction and recovery policy for passive ink. This module only budgets
 * contact impulses and advises fish; it never writes a title position. */
(function(root){'use strict';
 const P=typeof module!=='undefined'&&module.exports?require('./school-title-planning.js'):root.SchoolTitlePlanning;
 const {clamp,dot,sub,length,unit,add}=P;
 function describe(position,velocity,group,plan,settings,wasRescuing=false){
  const cfg=settings.directionRescue,lag=Math.max(0,-plan.along),rescuing=plan.need&&!plan.blocked&&(wasRescuing?plan.along<cfg.exitLead:lag>=cfg.lagStart),t=clamp((lag-cfg.lagStart)/(cfg.fullLag-cfg.lagStart),0,1),level=rescuing?Math.max(.15,t*t*(3-2*t)):0,delta=plan.target?sub(plan.target,position):group.forward,direction=unit(delta,group.forward),drag=settings.frictionAir/(settings.step*(1-settings.frictionAir)),distance=plan.target?length(delta):0;
  return{lag,rescuing,level,hasTarget:!!plan.target,forward:group.forward,direction,distance,drag,remaining:Math.max(0,distance-dot(velocity,direction)/drag),recall:plan.along>plan.lead+cfg.recallLead,reverseCap:rescuing?cfg.rescueReverseSpeed:plan.along<0?cfg.lagReverseSpeed:cfg.reverseSpeed,maxSpeed:rescuing?cfg.maxSpeed:settings.impulseRange[1],cfg};
 }
 function assess(intent,axis){const progress=dot(axis,intent.forward),toward=dot(axis,intent.direction),recall=intent.recall&&toward>.35,reverse=(!recall&&progress<-.08)||toward<-.2;return{progress,toward,recall,reverse,strong:!reverse&&!recall&&progress>=-.08&&toward>=.3};}
 function speed(intent,assessment,requested,part,base,settings){
  if(assessment.reverse)return Math.min(requested*.08,intent.reverseCap);
  if(assessment.recall)return Math.min(requested,intent.cfg.recallSpeed);
  if(intent.hasTarget&&assessment.strong&&assessment.toward>.3){
   const remaining=(intent.distance*intent.drag-dot(base,intent.direction))/assessment.toward;
   const urgent=intent.rescuing?(part==='head'?intent.cfg.minImpulse+(intent.maxSpeed-intent.cfg.minImpulse)*intent.level:part==='body'?requested*(1+2*intent.level):requested):requested;
   return Math.max(0,Math.min(Math.max(requested,urgent),Math.max(0,remaining)));
  }return requested;
 }
 function budget(intent,base,impulse){
  // Limit only contact-added reversal. Legitimate wall rebound and changing
  // school direction can retain their existing negative momentum.
  const old=dot(base,intent.forward),back=dot(impulse,intent.forward),floor=Math.min(old,-(intent.recall?intent.cfg.recallSpeed:intent.reverseCap));let result={...impulse};
  if(old+back<floor)result=add(result,intent.forward,floor-old-back);
  const along=dot(result,intent.direction),available=Math.max(0,intent.distance*intent.drag-dot(base,intent.direction));
  if(intent.hasTarget&&along>available&&along>0)result={x:result.x*available/along,y:result.y*available/along};
  return result;
 }
 const api={describe,assess,speed,budget};if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.SchoolTitleIntent=api;
})(globalThis);
