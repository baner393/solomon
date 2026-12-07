/* Shared water-plane coordinates. Reuses the accepted slow-lake homography,
 * the 22.4896-degree reflection view and its world spans. Depth is positive
 * below the surface; x/z lie in the lake plane. No renderer dependency. */
(function(root){'use strict';
 const elevation=22.4896*Math.PI/180,sine=Math.sin(elevation),cosine=Math.cos(elevation),referenceDepth=1.05;
 const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
 function spans(aspect){return[72*Math.max(1,aspect),72*Math.max(1,1/aspect)/sine]}
 function worldAt(x,y,aspect){const span=spans(aspect),d=1+.60*(y-.5);return{x:(x-.5)*span[0]/d,z:(.5-y)*span[1]/d}}
 function screenAt(x,z,aspect){const s=spans(aspect),v=(z*1.3+.5*s[1])/(s[1]+.60*z),d=1.3-.60*v;return{x:.5+x*d/s[0],y:1-v}}
 function verticalScale(y,aspect){return cosine*(1+.60*(y-.5))/(spans(aspect)[1]*sine)}
 function surfacePoint(p,depth,aspect){return{x:p.x,y:p.y-depth*verticalScale(p.y,aspect)}}
 function routePoint(f,aspect,zoom=.66,arc=1.3){const x=.5+(f.x-.5)*zoom*arc,y=.035+.82*(.5+(f.y-.5)*zoom*arc),s=.86+.20*y;return{x:.5+(x-.5)*s,y}}
 function body(f,aspect,zoom=.66,arc=1.3,fishScale=.53){const p=routePoint(f,aspect,zoom,arc),surface=surfacePoint(p,referenceDepth,aspect),w=worldAt(surface.x,surface.y,aspect),dt=.01,v=f.travelSpeed||0,tip={...f,x:f.x+Math.cos(f.heading)*v*dt/aspect,y:f.y+Math.sin(f.heading)*v*dt},q=routePoint(tip,aspect,zoom,arc),next=surfacePoint(q,referenceDepth,aspect),nw=worldAt(next.x,next.y,aspect),vx=(nw.x-w.x)/dt,vz=(nw.z-w.z)/dt,speed=Math.hypot(vx,vz),tx=speed>1e-7?vx/speed:Math.cos(f.heading),tz=speed>1e-7?vz/speed:-Math.sin(f.heading),range=10/(13.4+(7.7-13.4)*clamp((f.y-.18)/.64,0,1)),scale=fishScale/.53*zoom/.66*range;
  const cached=f.collisionShape,shape=cached&&Math.abs(cached.aspect-aspect)<.002&&cached.zoom===zoom&&cached.arc===arc&&cached.fishScale===fishScale?cached:null,forward=shape?.forward??[1.65,1.15,.75][f.tier]*scale,side=shape?.side??0,offsetX=tx*forward-tz*side,offsetZ=tz*forward+tx*side,axisCos=shape?.axisCos??1,axisSin=shape?.axisSin??0;
  const halfLength=shape?.halfLength??[1.55,1.05,.70][f.tier]*scale,bodyHeight=[.36,.25,.18][f.tier]*fishScale/.53,pitch=f.depthPitch||0,halfHeight=bodyHeight*Math.abs(Math.cos(pitch))+halfLength*Math.abs(Math.sin(pitch));
  return{x:w.x+offsetX,z:w.z+offsetZ,vx,vz,tx:tx*axisCos-tz*axisSin,tz:tz*axisCos+tx*axisSin,halfLength,halfWidth:shape?.halfWidth??[.48,.34,.24][f.tier]*scale,halfHeight,anchorX:w.x,anchorZ:w.z,travelX:tx,travelZ:tz};}
 // The reflection composition can put the near reach at the TOP of the page.
 // Keep native interaction coordinates stable; adapt the existing water field
 // at its boundary, including emitters and wind, rather than moving the artwork.
 function waterProjection(aspect,perspective=.6){
  const span=spans(aspect),a=.6-perspective,identity=a===0;
  function world(x,y){const d=1+perspective*(y-.5);return{x:(x-.5)*span[0]/d,z:(.5-y)*span[1]/d};}
  function screen(x,z){const y=.5-z/(span[1]+perspective*z),d=1+perspective*(y-.5);return{x:.5+x*d/span[0],y};}
  function toPlane(x,z){if(identity)return{x,z};const g=span[1]/Math.max(span[1]*.08,span[1]+a*z);return{x:x*g,z:z*g};}
  function toNative(x,z){if(identity)return{x,z};const g=span[1]/Math.max(span[1]*.08,span[1]-a*z);return{x:x*g,z:z*g};}
  function jacobian(x,z){
   const den=span[1]+a*z,g=span[1]/Math.max(span[1]*.08,den);
   return{xx:g,xz:den>span[1]*.08?-a*x*g*g/span[1]:0,zz:den>span[1]*.08?g*g:g};
  }
  function fish(f){
   if(identity)return f;
   const p=toPlane(f.x,f.z),j=jacobian(f.x,f.z);
   const dx=j.xx*f.tx+j.xz*f.tz,dz=j.zz*f.tz,length=Math.hypot(dx,dz)||1;
   // Retain the actual forward axis: a principal-axis fit could swap head/tail
   // for a nearly sideways fish. Perpendicular width follows the local Jacobian.
   return{...f,x:p.x,z:p.z,tx:dx/length,tz:dz/length,halfLength:f.halfLength*length,
    // Depth, effort and speed still express native physical forcing, not a
    // camera-dependent amount of energy. Only footprint coordinates change.
    halfWidth:f.halfWidth*Math.abs(j.xx*j.zz)/length};
  }
  function light(source){const p=toPlane(source[0],source[2]);return[p.x,source[1],p.z];}
  return{perspective,identity,span,worldAt:world,screenAt:screen,toPlane,toNative,jacobian,fish,light};
 }
 const api={elevation,sine,cosine,referenceDepth,spans,worldAt,screenAt,verticalScale,surfacePoint,routePoint,body,waterProjection};if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.FishLakeSpace=api;
})(globalThis);
