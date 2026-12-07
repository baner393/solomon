/* One deliberate asymmetric stroke layered onto the retained Garden swimmer.
 * Geometry, rendering and contact scheduling share this deterministic envelope. */
(function(root){'use strict';
 const clamp=(x,a,b)=>Math.max(a,Math.min(b,x)),mix=(a,b,t)=>a+(b-a)*t,smooth=t=>t*t*t*(10+t*(-15+6*t));
 function tailStroke(strength,age,sign=1,settings={}){
  strength=clamp(strength,0,1);const durations=settings.durationRange??[.9,.56],angles=settings.angleRange??[.18,.62],duration=mix(...durations,strength),amplitude=mix(...angles,strength),u=age/duration;
  let angle=0,stage='idle';
  if(u>=0&&u<.3){angle=-.4*amplitude*smooth(u/.3);stage='prepare';}
  else if(u<.53&&u>=.3){angle=amplitude*mix(-.4,.85,smooth((u-.3)/.23));stage='strike';}
  else if(u>=.53&&u<1){angle=.85*amplitude*(1-smooth((u-.53)/.47));stage='recover';}
  return{strength,duration,angle:angle*sign,stage,active:u>=0&&u<1};
 }
 function strengthFor(distance,settings={}){const range=settings.distanceRange??[18,175];return clamp((distance-range[0])/(range[1]-range[0]),settings.minStrength??.12,1);}
 function intercept(position,velocity,source,speed,drag=1.8,horizon=1.2){
  let eta=0,point={...position};for(let i=0;i<5;i++){eta=clamp(Math.hypot(point.x-source.x,point.y-source.y)/Math.max(10,speed),0,horizon);const t=drag>1e-6?(1-Math.exp(-drag*eta))/drag:eta;point={x:position.x+velocity.x*t,y:position.y+velocity.y*t};}return{point,eta};
 }
 const api={tailStroke,strengthFor,intercept};if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.FishTitleActions=api;
})(globalThis);
