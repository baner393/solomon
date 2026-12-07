/* Pinhole placement of the existing fish mesh along a depth-bearing route.
 * The authored on-screen school route is lifted onto camera rays; its depth
 * varies continuously along the upper/far -> lower/near reach. Model geometry,
 * swimming integration and tier ratios are retained. World units are virtual.
 */
(function(root){'use strict';const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v));
const DEFAULTS=Object.freeze({enabled:true,strength:1,reference:10,far:13.4,near:7.7,focalRatio:42/36,nearPlane:3,farPlane:30});
function state(f,view,settings=DEFAULTS,closeUp=false){const weight=closeUp||!settings.enabled?0:clamp(settings.strength),t=clamp((f.y-.18)/.64),upper=settings.upperDistance??DEFAULTS.far,lower=settings.lowerDistance??DEFAULTS.near,base=upper+(lower-upper)*t,raise=1-.75*(f.height||0)*(-Math.sin(view)),distance=Number.isFinite(f.depth)&&settings.enabled?base+(f.depth-1.05)*Math.sin(22.4896*Math.PI/180):base*raise;return{weight,distance,baseDistance:base,reference:10,focalRatio:42/36,centerScale:(1-weight)+weight*10/distance,sortDistance:10*raise*(1-weight)+distance*weight,depthFraction:t};}
function depth(distance){return clamp((33-180/Math.max(.5,distance))/27,-.98,.98);}
function sample(z,modelToWorld,s){const den=Math.max(.5,s.distance-z*modelToWorld),k=s.weight;return{ratio:(1-k)*2400/(2400-z)+k*s.reference/den,parent:(1-k)+k*s.distance/den,z:den};}
const api={DEFAULTS,state,depth,sample};if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.FishRangePerspective=api;
})(globalThis);
