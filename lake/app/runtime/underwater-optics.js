/* Underwater presentation for the existing particle fish.
 * Snell refraction and refracted-light area change: Evan Wallace, WebGL Water
 * (2011, MIT). Schlick reflection/refraction mixing: three.js Water2 (MIT).
 * See README.md and vendor notices. Same lake height field; no animated overlay.
 */
(function(root){'use strict';
 function createFishOpticsMap(){
  const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');canvas.dataset.layerRole='fish-optical-depth';let updates=0,count=0;
  function update(fish,width,height){
   const scale=512/Math.max(width,height),w=Math.max(64,Math.round(width*scale)),h=Math.max(64,Math.round(height*scale));
   if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}else ctx.clearRect(0,0,w,h);
   count=0;
   // Depth is a projected body proxy, not another colour rendering of millions
   // of particles. Only actual fish RGBA receives optical shading downstream.
   for(const f of [...fish].sort((a,b)=>b.depth-a.depth)){
    const p=f.optics;if(!p)continue;count++;const value=Math.round(Math.max(0,Math.min(6,f.depth))/6*255),color=`${value},0,0`;
    const thickness=Math.max(3,Math.hypot((p.side.x-p.center.x)*w,(p.side.y-p.center.y)*h)*5.5);
    function ellipse(a,b,widthScale){const ax=a.x*w,ay=a.y*h,bx=b.x*w,by=b.y*h,dx=bx-ax,dy=by-ay,rx=Math.max(thickness,Math.hypot(dx,dy)*.90)+7,ry=thickness*widthScale+7;
     ctx.save();ctx.translate((ax+bx)*.5,(ay+by)*.5);ctx.rotate(Math.atan2(dy,dx));ctx.scale(rx,ry);const g=ctx.createRadialGradient(0,0,0,0,0,1);g.addColorStop(0,`rgba(${color},1)`);g.addColorStop(.82,`rgba(${color},1)`);g.addColorStop(1,`rgba(${color},0)`);ctx.fillStyle=g;ctx.fillRect(-1,-1,2,2);ctx.restore();}
    if(p.bounds){
     const b=p.bounds,fit=1.1,cx=(b.minX+b.maxX)*.5*w,cy=(b.minY+b.maxY)*.5*h,rx=Math.max(8,(b.maxX-b.minX)*w*fit)+12,ry=Math.max(8,(b.maxY-b.minY)*h*fit)+12;
     ctx.save();ctx.translate(cx,cy);ctx.scale(rx,ry);const g=ctx.createRadialGradient(0,0,0,0,0,1);g.addColorStop(0,`rgba(${color},1)`);g.addColorStop(.85,`rgba(${color},1)`);g.addColorStop(1,`rgba(${color},0)`);ctx.fillStyle=g;ctx.fillRect(-1,-1,2,2);ctx.restore();
    }else{ellipse(p.back,p.tail,.9);ellipse(p.head,p.back,1);}
   }
   updates++;
  }
  return{canvas,update,snapshot:()=>({updates,count,size:[canvas.width,canvas.height],depthRange:6,method:'projected-body-proxy'})};
 }
 const glsl=`
 uniform sampler2D fishDepthMap;
 uniform float underwaterStrength,fishAppearanceDepth;
 uniform float lakeLightEnabled;uniform vec3 lakeLightPosition;
 const float WATER_IOR=1.333;
 vec2 waterSlope(vec2 p,vec2 stepSize){
  return vec2((wave(p+vec2(stepSize.x,0)).r-wave(p-vec2(stepSize.x,0)).r)/(2.*stepSize.x*extent.x),
  (wave(p+vec2(0,stepSize.y)).r-wave(p-vec2(0,stepSize.y)).r)/(2.*stepSize.y*extent.y));
 }
 float layerOpticalDepth(sampler2D depthTexture,vec2 v){vec4 m=texture(depthTexture,safe(v));float depth=m.a>.01?clamp(m.r/m.a*6.,.12,5.):1.05;return mix(1.05,depth,smoothstep(.02,.85,m.a));}
 float opticalDepth(vec2 v){return layerOpticalDepth(fishDepthMap,v);}
 vec3 transmitted(vec3 incoming,vec2 slope,float gain){return refract(incoming,normalize(vec3(-slope.x*gain,1.,-slope.y*gain)),1./WATER_IOR);}
 vec2 rayTravel(vec3 ray){return ray.xz/max(.22,-ray.y);}
 // Local area ratio of refracted light, adapted from Wallace's old/new light
 // footprints. Finite differences replace his projected caustic mesh pass.
 float fishCaustic(vec2 w,float depth){
  vec3 light=lakeLightEnabled>.5?normalize(vec3(w.x-lakeLightPosition.x,-lakeLightPosition.y,w.y-lakeLightPosition.z)):normalize(vec3(.24,-1.,.19));
  vec3 flatRay=refract(light,vec3(0,1,0),1./WATER_IOR);
  vec2 site=w-depth*rayTravel(flatRay),p=(site-origin)/extent,e=texel*1.6;
  vec2 sx=vec2(e.x,0),sy=vec2(0,e.y);
  vec2 dx=(rayTravel(transmitted(light,waterSlope(p+sx,e),18.))-rayTravel(transmitted(light,waterSlope(p-sx,e),18.)))/(2.*e.x*extent.x);
  vec2 dy=(rayTravel(transmitted(light,waterSlope(p+sy,e),18.))-rayTravel(transmitted(light,waterSlope(p-sy,e),18.)))/(2.*e.y*extent.y);
  float area=(1.+depth*dx.x)*(1.+depth*dy.y)-depth*depth*dx.y*dy.x;
  return mix(1.,clamp(1./max(.35,abs(area)),.65,1.6),.45*exp(-depth*.12));
 }
 vec4 underwaterLayer(sampler2D layerMap,sampler2D layerDepthMap,vec2 legacyUV,out float sampledDepth,float appearanceDepth){
  sampledDepth=layerOpticalDepth(layerDepthMap,legacyUV);
  vec4 meta=texture(layerDepthMap,safe(uv));
  if(underwaterStrength<=0.)return texture(layerMap,safe(legacyUV));
  // Loose pigment and fine veil tips can leave the body-depth proxy. They
  // retain the lake's reference optical depth instead of popping above water.
  // Fish keep a shared reference appearance; actual depth still bends the ray.
  if(meta.a<.005&&texture(layerMap,safe(uv)).a<.001)return texture(layerMap,safe(legacyUV));
  float strength=min(1.6,underwaterStrength),depth=layerOpticalDepth(layerDepthMap,uv);
  // A submerged point and its pressure footprint do not share a screen row.
  // Match FishLakeSpace.surfacePoint: y here is bottom-up texture space.
  float verticalScale=.923976*(1.+.60*(.5-uv.y))/(span.y*.3825157);
  vec2 surfaceUV=uv+vec2(0,depth*verticalScale),w=worldAt(surfaceUV),p=(w-origin)/extent;
  vec2 slope=waterSlope(p,texel*1.6);
  vec3 incoming=vec3(0,-.3825157,.923976),flatRay=refract(incoming,vec3(0,1,0),1./WATER_IOR);
  vec3 bent=transmitted(incoming,slope,24.);
  vec2 opticalShift=(rayTravel(bent)-rayTravel(flatRay))*depth;
  opticalShift+=texture(flowMap,p).xy*.014*depth;
  vec2 offset=(screenAt(w+opticalShift)-screenAt(w))*strength*amount;
  float limit=max(1.2,min(screen.x,screen.y)*.004),pixels=length(offset*screen);
  offset*=limit/sqrt(limit*limit+pixels*pixels);
  vec2 sampleUV=uv+offset;
  vec4 fish=texture(layerMap,safe(sampleUV));
  sampledDepth=layerOpticalDepth(layerDepthMap,sampleUV);
  if(fish.a<.001)return fish;
  bool fixedAppearance=appearanceDepth>=0.;
  depth=fixedAppearance?appearanceDepth:sampledDepth;
  float path=depth/max(.3,-flatRay.y);
  // Fish use one reference water tint at every depth. Titles keep their own.
  // Premultiplied alpha stays intact; no halo is painted outside the fish.
  fish.rgb*=exp(-vec3(.16,.065,.035)*path*strength);
  float veil=(1.-exp(-depth*.30))*.085*strength;
  fish.rgb=mix(fish.rgb,vec3(.025,.075,.105)*fish.a,veil);
  vec2 lightSite=fixedAppearance?worldAt(uv+vec2(0,depth*verticalScale)):w;
  float focus=fishCaustic(lightSite,depth);
  fish.rgb*=mix(1.,focus,min(1.,strength))*amount+(1.-amount);
  // Fresnel keeps a thin share of the surface reflection IN FRONT of fish.
  vec3 normal=fixedAppearance?vec3(0,1,0):normalize(vec3(-slope.x*18.,1.,-slope.y*18.));
  float theta=clamp(dot(-incoming,normal),0.,1.);
  float reflectance=clamp(.02+.98*pow(1.-theta,5.),.035,.38);
  float transmission=1.-reflectance*min(1.,strength);
  return fish*transmission;
 }
 vec4 underwaterLayer(sampler2D layerMap,sampler2D layerDepthMap,vec2 legacyUV,out float sampledDepth){return underwaterLayer(layerMap,layerDepthMap,legacyUV,sampledDepth,-1.);}
 vec4 underwaterLayer(sampler2D layerMap,sampler2D layerDepthMap,vec2 legacyUV){float depth;return underwaterLayer(layerMap,layerDepthMap,legacyUV,depth);}
 vec4 underwaterFish(vec2 legacyUV){float depth;return underwaterLayer(fishMap,fishDepthMap,legacyUV,depth,fishAppearanceDepth);}
 `;
 root.createFishOpticsMap=createFishOpticsMap;root.FishUnderwaterGLSL=glsl;
})(globalThis);
