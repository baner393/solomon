/* A tower-bank light shared by the lake, native fish and shed pigment.
 * Base colour / light / emission separation follows glTF PBR principles;
 * the sRGB transfer functions follow the three.js colour-management workflow.
 * This is an original lightweight shader, not an imported rendering engine. */
(function(root){'use strict';
 const normalize=v=>{const n=Math.hypot(...v)||1;return v.map(x=>x/n);};
 function cameraMatrix(view,roll=0){
  const c=Math.cos(view),s=Math.sin(view),cr=Math.cos(roll),sr=Math.sin(roll);
  // World x/z lie in the lake; world y is up. Camera y is screen-down.
  return new Float32Array([cr,sr,0,sr*c,-cr*c,-s,-sr*s,cr*s,-c]);
 }
 function transform(m,v){return[m[0]*v[0]+m[3]*v[1]+m[6]*v[2],m[1]*v[0]+m[4]*v[1]+m[7]*v[2],m[2]*v[0]+m[5]*v[1]+m[8]*v[2]];}
 function refractedKey(air,front=0){
  const eta=1/1.333,wet=[air[0]*eta,Math.sqrt(Math.max(0,1-(air[0]*air[0]+air[2]*air[2])*eta*eta)),air[2]*eta];
  return normalize(wet.map((v,i)=>v+(air[i]-v)*front));
 }
 function create(settings,space,enabled=true){
  const config=JSON.parse(JSON.stringify(settings)),active=enabled&&config.enabled;
  let frame=null,revision=0;const cache=new WeakMap(),rows=new Map();
  function setFrame(aspect,view,roll=0){
   if(frame&&frame.aspect===aspect&&frame.view===view&&frame.roll===roll&&frame.revision===revision)return frame;
   const p=space.worldAt(...config.source.shoreUV,aspect);
   frame={aspect,view,roll,revision,source:new Float32Array([p.x,config.source.height,p.z]),
    span:new Float32Array(space.spans(aspect)),camera:cameraMatrix(view,roll)};
   return frame;
  }
  function sample(f,zoom=.66,arc=1.3){
   const front=Math.max(0,Math.min(1,f.experiencePresentation?.front||0)),depth=Number.isFinite(f.depth)?f.depth:space.referenceDepth;
   const old=cache.get(f);
   if(old&&old.frame===frame&&old.x===f.x&&old.y===f.y&&old.depth===depth&&old.front===front&&old.zoom===zoom&&old.arc===arc)return old;
   const p=space.routePoint(f,frame.aspect,zoom,arc),surface=space.surfacePoint(p,space.referenceDepth,frame.aspect),world=space.worldAt(surface.x,surface.y,frame.aspect);
   // Depth remains spatial metadata; all fish share the accepted reference
   // irradiance instead of losing colour and emission as they dive.
   const toSource=[frame.source[0]-world.x,frame.source[1],frame.source[2]-world.z],distance=Math.hypot(toSource[0],toSource[1]+space.referenceDepth,toSource[2]);
   const air=normalize(toSource),wet=refractedKey(air,front),key=new Float32Array(normalize(transform(frame.camera,wet)));
   const attenuation=1/(1+(distance/config.source.falloffDistance)**2);
   const result={frame,x:f.x,y:f.y,depth,front,zoom,arc,world:[world.x,-depth,world.z],air,worldKey:wet,key,attenuation};
   cache.set(f,result);rows.set(f.id,{id:f.id,world:result.world,worldKey:wet,key:Array.from(key),attenuation});return result;
  }
  const uniformNames=['lakeLightEnabled','lakeLightColor','lakeAmbientColor','lakePhotometry','lakeHighlight','lakeSource','lakeSpan','lakeCamera','lakeFalloffDistance'];
  function uniforms(gl,program){return Object.fromEntries(uniformNames.map(n=>[n,gl.getUniformLocation(program,n)]));}
  function bind(gl,u,tuning={},at=null){
   const strength=tuning.lightEnabled===false?0:1-Math.exp(-Math.max(0,tuning.lighting??1)),gain=at?.attenuation??1;
   gl.uniform1f(u.lakeLightEnabled,Number(active));
   gl.uniform3fv(u.lakeLightColor,config.source.color);gl.uniform3fv(u.lakeAmbientColor,config.ambient.color);
   gl.uniform4f(u.lakePhotometry,config.ambient.strength,config.directStrength*gain,config.specularStrength*gain,strength);
   gl.uniform2f(u.lakeHighlight,config.highlight.knee,config.highlight.ceiling);
   if(u.lakeSource)gl.uniform3fv(u.lakeSource,frame.source);
   if(u.lakeSpan)gl.uniform2fv(u.lakeSpan,frame.span);
   if(u.lakeCamera)gl.uniformMatrix3fv(u.lakeCamera,false,frame.camera);
   if(u.lakeFalloffDistance)gl.uniform1f(u.lakeFalloffDistance,config.source.falloffDistance);
  }
  function bindFish(gl,u,keyLocation,f,tuning,zoom,arc){
   const at=sample(f,zoom,arc);gl.uniform3fv(keyLocation,at.key);
   const s=tuning.lightEnabled===false?0:1-Math.exp(-Math.max(0,tuning.lighting??1));
   gl.uniform4f(u.lakePhotometry,config.ambient.strength,config.directStrength*at.attenuation,config.specularStrength*at.attenuation,s);
   return at;
  }
  function setSource(change){
   if(change.height!=null&&(!Number.isFinite(change.height)||change.height<=0))throw Error('Light height must be above the lake');
   if(change.shoreUV&&(change.shoreUV.length!==2||!change.shoreUV.every(Number.isFinite)))throw Error('Invalid light shore anchor');
   if(change.height!=null)config.source.height=change.height;
   if(change.shoreUV)config.source.shoreUV=[...change.shoreUV];
   revision++;frame=null;
  }
  return{enabled:active,config,setFrame,sample,uniforms,bind,bindFish,setSource,
   get frame(){return frame;},get revision(){return revision;},
   snapshot:()=>({enabled:active,config:JSON.parse(JSON.stringify(config)),frame:frame?{aspect:frame.aspect,view:frame.view,source:Array.from(frame.source),camera:Array.from(frame.camera)}:null,fish:[...rows.values()]})};
 }
 const glsl=`
uniform highp float lakeLightEnabled;
uniform highp vec3 lakeLightColor,lakeAmbientColor;
uniform highp vec4 lakePhotometry;
uniform highp vec2 lakeHighlight;
vec3 lakeLinear(vec3 c){c=max(c,vec3(0.));return mix(c/12.92,pow((c+.055)/1.055,vec3(2.4)),step(vec3(.04045),c));}
vec3 lakeDisplay(vec3 c){c=max(c,vec3(0.));return mix(c*12.92,1.055*pow(c,vec3(1./2.4))-.055,step(vec3(.0031308),c));}
vec3 lakeShoulder(vec3 c){
 float peak=max(c.r,max(c.g,c.b)),knee=lakeHighlight.x,ceiling=lakeHighlight.y;
 if(peak>knee){float mapped=knee+(ceiling-knee)*(1.-exp(-(peak-knee)/max(.001,ceiling-knee)));c*=mapped/max(.00001,peak);}
 return c;
}
vec3 lakeShade(vec3 paint,vec3 normal,vec3 key,float body,float attenuation){
 vec3 n=normalize(normal);float facing=dot(n,key);
 float diffuse=mix(max(facing,0.)+.22*max(-facing,0.),max(facing,0.),body);
 vec3 halfVector=normalize(key+vec3(0.,0.,1.));
 // A broad wet-surface sheen survives the lake overview; radiance retains
 // headroom until translucent grains are composed and the existing final pass maps it.
 float specular=pow(max(dot(n,halfVector),0.),12.);
 vec3 base=lakeLinear(paint);
 vec3 lit=base*(lakeAmbientColor*lakePhotometry.x+lakeLightColor*lakePhotometry.y*diffuse*attenuation);
 lit+=lakeLightColor*lakePhotometry.z*specular*attenuation;
 return mix(paint,lakeDisplay(lakeShoulder(lit)),lakePhotometry.w);
}`;
 const tailVertex=`
uniform highp float lakeLightEnabled;
uniform highp vec3 lakeSource;
uniform highp vec2 lakeSpan;
uniform highp mat3 lakeCamera;
uniform highp float lakeFalloffDistance;
varying highp vec4 lakeParticleLight;
void lakeTailLight(vec2 screenPoint){
 if(lakeLightEnabled<.5){lakeParticleLight=vec4(0.,0.,1.,1.);return;}
 float d=1.+.60*(screenPoint.y-.5);
 vec2 world=vec2((screenPoint.x-.5)*lakeSpan.x,(.5-screenPoint.y)*lakeSpan.y)/d;
 vec3 delta=lakeSource-vec3(world.x,0.,world.y),air=normalize(delta);
 vec3 wet=vec3(air.x/1.333,sqrt(max(0.,1.-dot(air.xz,air.xz)/(1.333*1.333))),air.z/1.333);
 float falloff=1./(1.+dot(delta,delta)/(lakeFalloffDistance*lakeFalloffDistance));
 lakeParticleLight=vec4(normalize(lakeCamera*wet),falloff);
}`;
 const api={create,cameraMatrix,transform,refractedKey,glsl,tailVertex};
 if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.LakeLight=api;
})(globalThis);
