/* Slow lake surface. Adaptations (originals and notices are in vendor/):
 * Evan Wallace WebGL Water, MIT, Copyright 2011 Evan Wallace: ping-pong
 * height/velocity field, cosine drop, neighbour Laplacian and normal gradients.
 * OGL Flowmap, Nathan Gordon, Unlicense: velocity stamp, ping-pong decay.
 * Three.js Water2, MIT three.js authors: separate reflection/refraction samples.
 * Shan Shui, MIT Lingdong Huang 2018: offline water()/stroke() brush atlas.
 * Changes: depth-dependent Snell refraction, Fresnel transmission and local
 * refracted-light footprint Jacobian (Wallace renderer.js); metres/seconds,
 * fixed step, broad slow packets, absorbing margins,
 * perspective plane mapping, cached 2D reflection + live fish composition.
 */
(function(root){'use strict';
 // Reflection camera elevation from ../assets/clouds/camera.json and
 // the selected pagoda camera: the water plane foreshortens by sin(elevation).
 const clamp=(x,a,b)=>Math.max(a,Math.min(b,x)),STEP=1/60,FORESHORTEN=Math.sin(22.4896*Math.PI/180);
 const VERT=`#version 300 es
 in vec2 position;out vec2 uv;void main(){uv=position*.5+.5;gl_Position=vec4(position,0,1);}`;
 const HEAD=`#version 300 es
 precision highp float;in vec2 uv;out vec4 color;`;
 // Evan's height/velocity update, expressed in world metres and fixed seconds.
 const WAVE=HEAD+`
 uniform sampler2D field;uniform vec2 texel,cell;uniform float dt,speed;
uniform sampler2D windMap;uniform vec2 origin,extent;uniform float fieldTime;
 vec3 windAir(vec2 p){vec4 a=texture(windMap,p);return vec3(a.r*5.,normalize(a.gb*2.-1.));}
 float windCarrier(vec2 w,vec2 d,float speed,float t){vec2 side=vec2(-d.y,d.x),d2=normalize(d+side*.21),d3=normalize(d-side*.17);float cross=dot(w,side);float a=.42+.58*pow(.5+.5*cos(cross*.085+sin(w.x*.029)),2.);float b=.4+.6*pow(.5+.5*sin(cross*.062+w.x*.018),2.);return .64*a*sin(dot(w,d)*.62-speed*.62*t)+.24*b*sin(dot(w,d2)*1.02-speed*1.02*t+1.7)+.12*sin(dot(w,d3)*.31-speed*.31*t+2.8);}

 void main(){vec4 q=texture(field,uv);float h=q.r;
 float lap=(texture(field,uv-vec2(texel.x,0)).r+texture(field,uv+vec2(texel.x,0)).r-2.*h)/(cell.x*cell.x)
 +(texture(field,uv-vec2(0,texel.y)).r+texture(field,uv+vec2(0,texel.y)).r-2.*h)/(cell.y*cell.y);
 float edge=min(min(uv.x,1.-uv.x),min(uv.y,1.-uv.y));
 float absorb=1.-smoothstep(0.,.10,edge);
 vec3 air=windAir(uv);float pressure=.00012*pow(air.x,1.7)*windCarrier(origin+uv*extent,air.yz,speed,fieldTime);
 q.g=(q.g+dt*(speed*speed*lap+pressure))*exp(-dt*(.055+absorb*2.8));
 q.r=(h+dt*q.g)*exp(-dt*absorb*1.4);color=vec4(q.rg,0,1);}`;
 // Cosine depression; no artificial autonomous rain or perpetual ring source.
 const DROP=HEAD+`
 uniform sampler2D field;uniform vec2 center,extent;uniform float radius,strength;
 void main(){vec4 q=texture(field,uv);float d=length((uv-center)*extent);
 float drop=max(0.,1.-d/radius);drop=.5-.5*cos(drop*3.14159265359);
 color=vec4(q.r+drop*strength,q.g,0,1);}`;
 // Adapted OGL stamp; velocities are world units / second, decay is time based.
 const FLOW=HEAD+`
 uniform sampler2D field;uniform vec2 center,velocity,extent;uniform float radius,dt,alpha;
 void main(){vec4 q=texture(field,uv)*exp(-dt/2.2);
 float falloff=1.-smoothstep(0.,radius,length((uv-center)*extent));
 vec3 stamp=vec3(velocity,clamp(length(velocity)/18.,0.,1.));
 q.rgb=mix(q.rgb,stamp,vec3(falloff*alpha));color=vec4(q.rgb,1);}`;
 const COMPOSE=HEAD+`
 uniform sampler2D baseMap,cloudMap,geometryMap,treeMap,fishMap,waveMap,flowMap,brushMap,windMap,schoolInkMap,schoolInkDepthMap;uniform float schoolInkEnabled;
 uniform vec2 extent,origin,span,texel,cell,screen;uniform float time,amount,ink,breeze,brightness,fishVisible,enabled,waterPerspective;
 vec2 worldAt(vec2 p){float d=1.+waterPerspective*(.5-p.y);return (p-.5)*span/d;}
 vec2 screenAt(vec2 w){float y=(w.y*(1.+.5*waterPerspective)+.5*span.y)/(span.y+waterPerspective*w.y);float d=1.+waterPerspective*(.5-y);return vec2(.5+w.x*d/span.x,y);}
 vec2 safe(vec2 p){return clamp(p,.5/screen,1.-.5/screen);}
 // Manual bilinear sampling also works without float-linear extensions.
 vec4 wave(vec2 p){vec2 a=p/texel-.5,b=floor(a),f=fract(a);vec2 q=(b+.5)*texel;
 return mix(mix(texture(waveMap,q),texture(waveMap,q+vec2(texel.x,0)),f.x),mix(texture(waveMap,q+vec2(0,texel.y)),texture(waveMap,q+texel),f.x),f.y);}
 vec4 reflectAt(vec2 p,vec2 cloudUV){
  vec4 a=texture(baseMap,safe(p)),b=texture(treeMap,safe(p));
  vec4 still=texture(cloudMap,safe(p)),moving=texture(cloudMap,safe(cloudUV));
  // Retain the approved static matte; prevent displaced sky from entering
  // foreground geometry even when fish locally make the willow yield.
  float coverage=texture(geometryMap,safe(p)).a;
  vec4 c=mix(moving,still,coverage);
  return vec4((b.rgb+(c.rgb+a.rgb*(1.-c.a))*(1.-b.a))*brightness,1);
 }
 ${FishUnderwaterGLSL}
 void main(){vec2 w=worldAt(uv),p=(w-origin)/extent;vec4 q=wave(p),flow=texture(flowMap,p);
 vec2 slope=vec2((wave(p+vec2(texel.x,0)).r-wave(p-vec2(texel.x,0)).r)/(2.*cell.x),(wave(p+vec2(0,texel.y)).r-wave(p-vec2(0,texel.y)).r)/(2.*cell.y));
 // Wide, almost still swell: less than a pixel of displacement, no grain noise.
 vec2 air=vec2(cos(w.x*.075+w.y*.038-time*.065),sin(w.y*.055-w.x*.027-time*.052))*.00032*breeze;
 vec2 displacement=(slope*24.+flow.xy*.022+air)*amount*enabled;
 // Shared surface, separate optical responses (Water2 reflection/refraction idea).
 vec2 reflectUV=screenAt(w+displacement),fishOffset=screenAt(w-displacement*.24)-uv,refractUV=uv+clamp(fishOffset,-vec2(3.)/screen,vec2(3.)/screen);
 // Distant sky has a longer optical lever arm than nearby scenery. Use
 // the SAME simulated normal; no extra time oscillator or noise is added.
 // Soft limit keeps an isolated sharp ripple from tearing the ink silhouette.
 vec2 skyOffset=screenAt(w+(slope*720.+flow.xy*.022+air)*amount*enabled)-uv;
 float skyPixels=length(skyOffset*screen),limit=max(5.,min(screen.x,screen.y)*.018);
 skyOffset*=limit/sqrt(limit*limit+skyPixels*skyPixels);
 float fishDepth;vec4 reflection=reflectAt(reflectUV,uv+skyOffset),fish=underwaterLayer(fishMap,fishDepthMap,refractUV,fishDepth,fishAppearanceDepth)*fishVisible;
 vec4 submerged=fish;
 if(schoolInkEnabled>.5){
  float inkDepth;vec4 letters=underwaterLayer(schoolInkMap,schoolInkDepthMap,refractUV,inkDepth);
  submerged=fishDepth<inkDepth?fish+letters*(1.-fish.a):letters+fish*(1.-letters.a);
 }
 vec3 rgb=submerged.rgb+reflection.rgb*(1.-submerged.a);
 // Ink lies on real field crests, with gaps sampled from actual Shan Shui marks.
 float activity=smoothstep(.0006,.006,abs(q.r))*smoothstep(.0003,.006,length(slope));
 float band=pow(max(0.,1.-abs(q.g)*10.),2.)*activity;
 float brush=texture(brushMap,fract(vec2(w.x*.048+w.y*.017,w.y*.031+w.x*.009))).a;
 float windSpeed=texture(windMap,p).r*5.,windAmp=max(.00005,.0025*pow(windSpeed/1.2,1.2));
 float windRidge=smoothstep(windAmp*.35,windAmp*.72,q.r)*(1.-smoothstep(windAmp*1.4,windAmp*2.2,abs(q.r)));
 float windMark=windRidge*.10*ink*(.12+.88*brush)*min(windSpeed,1.5)*step(.02,windSpeed);
 float mark=(band*(.12+.88*brush)*ink*.24+windMark)*amount*enabled;
 rgb=mix(rgb,vec3(.69,.79,.84),mark*(1.-fish.a*.85));
 color=vec4(rgb,1);}`;
 function createSlowLakeWater(fishCanvas,surface,windController){
  const query=new URLSearchParams(location.search),figure=fishCanvas.parentElement,canvas=document.createElement('canvas');
  const reflectedView=query.get('prototype')==='experience'&&query.get('study')!=='pigments'&&query.get('waterPerspective')!=='legacy';
  const waterPerspective=reflectedView?(globalThis.LAKE_EXPERIENCE_PROTOTYPE?.camera.waterPerspective??-.6):.6;
  let projection=null;const windLookup=new Float64Array(24*32*5);
  canvas.className='lake-water-output';canvas.setAttribute('aria-label','湖面，点击起涟漪，按住拖动划水');canvas.tabIndex=0;
  const gl=canvas.getContext('webgl2',{alpha:false,antialias:false,preserveDrawingBuffer:true,depth:false});
  if(!gl||!gl.getExtension('EXT_color_buffer_float'))return null;
  const options={enabled:query.get('water')!=='0',speed:.65,amount:1,ink:.42,fishWakes:query.get('fishWakes')!=='0',underwater:query.get('underwater')!=='0',underwaterStrength:query.has('underwaterStrength')?clamp(Number(query.get('underwaterStrength'))||0,0,1.6):1,breeze:matchMedia('(prefers-reduced-motion: reduce)').matches?0:.45};
  const requested=Number(query.get('waterSpeed'));if(query.has('waterSpeed')&&Number.isFinite(requested))options.speed=clamp(requested,.3,1.2);
  const style=document.createElement('style');style.textContent='.size-study main>section>figure>.lake-water-output{z-index:1;cursor:default;outline-offset:-4px}.lake-water-active>.still-lake-surface,.lake-water-active>canvas[aria-label="代码绘制的矿物颜料鱼"]{opacity:0;pointer-events:none}.lake-water-output[hidden]{display:none!important}.lake-water-panel{top:92px;max-height:calc(100svh - 110px);overflow-y:auto}.lake-water-panel p{font-size:12px;line-height:1.6;color:#adbfce;margin:12px 0 4px}@media(max-width:700px){.lake-water-panel{top:120px;max-height:calc(100svh - 132px)}}';document.head.append(style);figure.append(canvas);
  const programs=[],textures=[],targets=[],logs=[],textureSizes=new WeakMap();
  function program(fragment,vertex=VERT){const p=gl.createProgram();for(const [kind,source]of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]){const s=gl.createShader(kind);gl.shaderSource(s,source);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));gl.attachShader(p,s);gl.deleteShader(s);}gl.linkProgram(p);if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(p));logs.push(gl.getProgramInfoLog(p));programs.push(p);return{p,uniforms:new Map()};}
  let waveProgram,dropProgram,flowProgram,composeProgram,windInitialProgram;
  try{waveProgram=program(WAVE);dropProgram=program(DROP);flowProgram=program(FLOW);composeProgram=program(COMPOSE);windInitialProgram=program("#version 300 es\n precision highp float;in vec2 uv;out vec4 color;uniform float speed;uniform sampler2D windMap;uniform vec2 origin,extent;uniform float fieldTime;\n vec3 windAir(vec2 p){vec4 a=texture(windMap,p);return vec3(a.r*5.,normalize(a.gb*2.-1.));}\n float windCarrier(vec2 w,vec2 d,float speed,float t){vec2 side=vec2(-d.y,d.x),d2=normalize(d+side*.21),d3=normalize(d-side*.17);float cross=dot(w,side);float a=.42+.58*pow(.5+.5*cos(cross*.085+sin(w.x*.029)),2.);float b=.4+.6*pow(.5+.5*sin(cross*.062+w.x*.018),2.);return .64*a*sin(dot(w,d)*.62-speed*.62*t)+.24*b*sin(dot(w,d2)*1.02-speed*1.02*t+1.7)+.12*sin(dot(w,d3)*.31-speed*.31*t+2.8);}\n\n void main(){vec3 a=windAir(uv);vec2 w=origin+uv*extent;float amp=.0025*pow(a.x/1.2,1.2),h=amp*windCarrier(w,a.yz,speed,fieldTime),epsilon=.01,v=amp*(windCarrier(w,a.yz,speed,fieldTime+epsilon)-windCarrier(w,a.yz,speed,fieldTime-epsilon))/(2.*epsilon);color=vec4(h,v,0,1);}");}catch(e){canvas.remove();console.error('水面程序：',e);return null;}
  const additiveWake=!!gl.getExtension('EXT_float_blend'),wakeModel=createFishWakeModel(),wakeProgram=additiveWake?program("#version 300 es\nprecision highp float;in vec2 local;flat in vec2 impulse;out vec4 color;\nvoid main(){float r=length(local);if(r>1.)discard;float kernel=impulse.y<.5?exp(-pow(r*1.5,6.)):(.5+.5*cos(r*3.14159265359));color=vec4(impulse.x*kernel,0,0,0);}","#version 300 es\nlayout(location=0)in vec2 corner;layout(location=1)in vec4 ellipse;layout(location=2)in vec4 axisForce;\nuniform vec2 origin,extent;out vec2 local;flat out vec2 impulse;\nvoid main(){vec2 axis=axisForce.xy,side=vec2(-axis.y,axis.x);vec2 w=ellipse.xy+axis*corner.x*ellipse.z+side*corner.y*ellipse.w;gl_Position=vec4((w-origin)/extent*2.-1.,0,1);local=corner;impulse=axisForce.zw;}"):program("#version 300 es\nprecision highp float;in vec2 uv;out vec4 color;uniform sampler2D field;uniform vec2 origin,extent;uniform vec4 ellipses[72],forces[72];uniform int count;\nvoid main(){vec4 q=texture(field,uv);vec2 w=origin+uv*extent;float sum=0.;for(int i=0;i<72;i++){if(i>=count)break;vec2 p=w-ellipses[i].xy,a=forces[i].xy;vec2 local=vec2(dot(p,a)/ellipses[i].z,dot(p,vec2(-a.y,a.x))/ellipses[i].w);float r=length(local);if(r>1.)continue;float kernel=forces[i].w<.5?exp(-pow(r*1.5,6.)):(.5+.5*cos(r*3.14159265359));sum+=forces[i].z*kernel;}color=q+vec4(sum,0,0,0);}");
  const buffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW);
  const vao=gl.createVertexArray();gl.bindVertexArray(vao);for(const a of programs){const at=gl.getAttribLocation(a,'position');if(at>=0){gl.enableVertexAttribArray(at);gl.vertexAttribPointer(at,2,gl.FLOAT,false,0,0);}}gl.disable(gl.DEPTH_TEST);gl.disable(gl.BLEND);
  function uniform(p,name,value){let u=p.uniforms.get(name);if(u===undefined){u=gl.getUniformLocation(p.p,name);p.uniforms.set(name,u);}if(Array.isArray(value))gl['uniform'+value.length+'fv'](u,value);else gl.uniform1f(u,value);}
  function texture(p,name,t,unit){gl.activeTexture(gl.TEXTURE0+unit);gl.bindTexture(gl.TEXTURE_2D,t);let u=p.uniforms.get(name);if(u===undefined){u=gl.getUniformLocation(p.p,name);p.uniforms.set(name,u);}gl.uniform1i(u,unit);}
  function newTexture(){const t=gl.createTexture();textures.push(t);gl.bindTexture(gl.TEXTURE_2D,t);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array([0,0,0,0]));textureSizes.set(t,{width:1,height:1});return t;}
  const wakeVAO=gl.createVertexArray(),wakeQuad=gl.createBuffer(),wakeInstances=gl.createBuffer();
  if(additiveWake){gl.bindVertexArray(wakeVAO);gl.bindBuffer(gl.ARRAY_BUFFER,wakeQuad);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,-1,1,1,-1,1,1]),gl.STATIC_DRAW);gl.enableVertexAttribArray(0);gl.vertexAttribPointer(0,2,gl.FLOAT,false,0,0);gl.bindBuffer(gl.ARRAY_BUFFER,wakeInstances);gl.bufferData(gl.ARRAY_BUFFER,72*8*4,gl.DYNAMIC_DRAW);for(const i of [1,2]){gl.enableVertexAttribArray(i);gl.vertexAttribPointer(i,4,gl.FLOAT,false,32,(i-1)*16);gl.vertexAttribDivisor(i,1)}gl.bindVertexArray(vao);}
  let wakeDrawCalls=0,lastWakeStampCount=0,lastWakeBatchCount=0;
  const opticsMap=createFishOpticsMap();
  const fishDepthMap=newTexture(),baseMap=newTexture(),cloudMap=newTexture(),geometryMap=newTexture(),treeMap=newTexture(),fishMap=newTexture(),brushMap=newTexture(),windMap=newTexture(),windMapData=new Uint8Array(24*32*4);let brushReady=false,brushFailed=false,paintedWater=false,windMapBucket=-1,windMapUpdates=0,lastWindStatus=-1;
  const schoolInk=createSubmergedInkLayer(gl,{program,newTexture,texture,uniform});
  const brush=new Image();brush.onload=()=>{upload(brushMap,brush);brushReady=true};brush.onerror=()=>{brushFailed=true;};brush.src='../assets/water/brush-atlas.png';
  let W=0,H=0,NX=0,NY=0,extent,origin,span,cell,texel,waves,flows,lastNow=null,accumulator=0,time=0,baseRevision='',treeRevision='',fishReady=false,disposed=false,renderCount=0,stepCount=0,dropCount=0,pointer=null,lastStamp=0,pendingDrops=[],pendingFlow=null,manual=false,fishPrevious=[],fishCurrent=[],fishPlaying=false,fishTime=null;
  function target(){const t=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,t);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA32F,NX,NY,0,gl.RGBA,gl.FLOAT,null);const f=gl.createFramebuffer();gl.bindFramebuffer(gl.FRAMEBUFFER,f);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,t,0);if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw Error('水面浮点缓存不可用');gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);targets.push({t,f});return{t,f};}
  function releaseTargets(){for(const {t,f}of targets){gl.deleteTexture(t);gl.deleteFramebuffer(f)}targets.length=0;}
  function resize(){const rect=fishCanvas.getBoundingClientRect(),d=Math.min(1.5,devicePixelRatio||1,2000/rect.width),w=Math.max(1,Math.round(rect.width*d)),h=Math.max(1,Math.round(rect.height*d));if(W===w&&H===h)return;W=canvas.width=w;H=canvas.height=h;const aspect=W/H;projection=FishLakeSpace.waterProjection(aspect,waterPerspective);span=projection.span;extent=[span[0]*1.70,span[1]*1.45];origin=[-span[0]*.85,-span[1]*(waterPerspective<0?.85:.60)];
   for(let y=0;y<32;y++)for(let x=0;x<24;x++){const w=projection.toNative(origin[0]+(x+.5)/24*extent[0],origin[1]+(y+.5)/32*extent[1]),j=projection.jacobian(w.x,w.z);windLookup.set([w.x,w.z,j.xx,j.xz,j.zz],(y*24+x)*5);}const longest=Math.max(...extent),resolution=Math.min(1024,Math.max(512,Math.ceil(longest/.5))),unit=longest/resolution;NX=Math.max(96,Math.round(extent[0]/unit));NY=Math.max(96,Math.round(extent[1]/unit));cell=[extent[0]/NX,extent[1]/NY];texel=[1/NX,1/NY];releaseTargets();waves=[target(),target()];flows=[target(),target()];baseRevision=treeRevision='';pendingDrops=[];pendingFlow=null;accumulator=0;canvas.dataset.grid=NX+'×'+NY;wakeModel.reset();fishPrevious=fishCurrent;windMapBucket=-1;seedWind();}
  function upload(t,source){gl.bindTexture(gl.TEXTURE_2D,t);gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,true);gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true);const width=source.naturalWidth??source.width,height=source.naturalHeight??source.height,size=textureSizes.get(t);if(size?.width===width&&size.height===height)gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,gl.RGBA,gl.UNSIGNED_BYTE,source);else{gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,source);textureSizes.set(t,{width,height});}gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,false);}
  function pass(p,pair,values){gl.useProgram(p.p);gl.bindFramebuffer(gl.FRAMEBUFFER,pair[1].f);gl.viewport(0,0,NX,NY);texture(p,'field',pair[0].t,0);if(p===waveProgram){texture(p,'windMap',windMap,1);uniform(p,'origin',origin);uniform(p,'extent',extent);uniform(p,'fieldTime',time);}for(const [k,v]of Object.entries(values))uniform(p,k,v);gl.drawArrays(gl.TRIANGLES,0,3);pair.reverse();}
  function worldAt(x,y){const p=projection.worldAt(x,y);return[p.x,p.z]}
  function enqueue(x,y,radius=1.8,strength=-.14){if(!options.enabled||!span)return;const w=worldAt(x,y);pendingDrops.push({center:[(w[0]-origin[0])/extent[0],(w[1]-origin[1])/extent[1]],radius,strength});if(pendingDrops.length>24)pendingDrops.shift();dropCount++;}
  function updateWindMap(){const bucket=Math.floor((time+1e-8)*8);if(bucket===windMapBucket)return;windMapBucket=bucket;const nx=24,ny=32,data=windMapData,sampleTime=bucket/8;for(let y=0;y<ny;y++)for(let x=0;x<nx;x++){const lookup=(y*nx+x)*5,a=windController.sampleAt(windLookup[lookup],windLookup[lookup+1],0,sampleTime),i=(y*nx+x)*4;let dx=a.x,dz=a.z;if(!projection.identity){dx=windLookup[lookup+2]*a.x+windLookup[lookup+3]*a.z;dz=windLookup[lookup+4]*a.z;const length=Math.hypot(dx,dz)||1;dx/=length;dz/=length;}data[i]=Math.round(a.speed/5*255);data[i+1]=Math.round((dx*.5+.5)*255);data[i+2]=Math.round((dz*.5+.5)*255);data[i+3]=255;}gl.bindTexture(gl.TEXTURE_2D,windMap);const size=textureSizes.get(windMap);if(size?.width===nx&&size.height===ny)gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,nx,ny,gl.RGBA,gl.UNSIGNED_BYTE,data);else{gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,nx,ny,0,gl.RGBA,gl.UNSIGNED_BYTE,data);textureSizes.set(windMap,{width:nx,height:ny});}windMapUpdates++;}
  function seedWind(){updateWindMap();gl.bindVertexArray(vao);const p=windInitialProgram;gl.useProgram(p.p);gl.bindFramebuffer(gl.FRAMEBUFFER,waves[0].f);gl.viewport(0,0,NX,NY);texture(p,'windMap',windMap,0);for(const [k,v]of Object.entries({origin,extent,fieldTime:time,speed:2.4*options.speed}))uniform(p,k,v);gl.drawArrays(gl.TRIANGLES,0,3);}
  function setFish(samples,at,playing=true){if(at!==fishTime){fishPrevious=fishCurrent;fishCurrent=samples;fishTime=at;}fishPlaying=playing;}
  function fishWaves(dt,alpha){if(!fishPlaying||!options.fishWakes){wakeModel.reset();return;}const previous=new Map(fishPrevious.map(f=>[f.id,f])),samples=fishCurrent.map(f=>{const p=previous.get(f.id);if(!p||p.laps!==f.laps)return projection.fish(f);const sample={...f};for(const key of ['x','z','tx','tz','depth','pitch','roll','phase','speed','effort','halfLength','halfWidth'])sample[key]=p[key]+(f[key]-p[key])*alpha;const length=Math.hypot(sample.tx,sample.tz)||1;sample.tx/=length;sample.tz/=length;return projection.fish(sample)}),stamps=wakeModel.step(samples,dt,Math.max(...cell));if(!stamps.length)return;
   // A real catalog can exceed the old 18-fish fixture. Submit ALL impulses
   // in bounded batches, including on devices without float blending.
   lastWakeStampCount=stamps.length;lastWakeBatchCount=0;
   for(let start=0;start<stamps.length;start+=72){
   const batch=stamps.slice(start,start+72),n=batch.length,packed=new Float32Array(n*8);batch.forEach((s,i)=>packed.set([s.x,s.z,s.halfLength,s.halfWidth,s.tx,s.tz,s.strength,s.kind],i*8));
   gl.useProgram(wakeProgram.p);gl.viewport(0,0,NX,NY);uniform(wakeProgram,'origin',origin);uniform(wakeProgram,'extent',extent);
   if(additiveWake){gl.bindFramebuffer(gl.FRAMEBUFFER,waves[0].f);gl.bindVertexArray(wakeVAO);gl.bindBuffer(gl.ARRAY_BUFFER,wakeInstances);gl.bufferSubData(gl.ARRAY_BUFFER,0,packed);gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE);gl.drawArraysInstanced(gl.TRIANGLES,0,6,n);gl.disable(gl.BLEND);gl.bindVertexArray(vao);}else{const ellipses=new Float32Array(72*4),forces=new Float32Array(72*4);for(let i=0;i<n;i++){ellipses.set(packed.subarray(i*8,i*8+4),i*4);forces.set(packed.subarray(i*8+4,i*8+8),i*4)}gl.bindFramebuffer(gl.FRAMEBUFFER,waves[1].f);texture(wakeProgram,'field',waves[0].t,0);gl.uniform4fv(gl.getUniformLocation(wakeProgram.p,'ellipses[0]'),ellipses);gl.uniform4fv(gl.getUniformLocation(wakeProgram.p,'forces[0]'),forces);gl.uniform1i(gl.getUniformLocation(wakeProgram.p,'count'),n);gl.drawArrays(gl.TRIANGLES,0,3);waves.reverse();}
   wakeDrawCalls++;lastWakeBatchCount++;
   }
  }
  function tick(dt,alpha=1){if(!options.enabled){time+=dt;stepCount++;wakeModel.reset();return;}updateWindMap();fishWaves(dt,alpha);while(pendingDrops.length){const d=pendingDrops.shift();pass(dropProgram,waves,{...d,extent})}pass(waveProgram,waves,{dt,speed:2.4*options.speed,texel,cell});const f=pendingFlow;pass(flowProgram,flows,{dt,center:f?.center||[-10,-10],velocity:f?.velocity||[0,0],radius:3.6,alpha:f?.alpha||0,extent});pendingFlow=null;time+=dt;stepCount++;}
  function show(){const active=options.enabled&&fishReady&&surface.canvas.dataset.status==='ready';figure.classList.toggle('lake-water-active',active);canvas.hidden=!active;canvas.dataset.enabled=String(options.enabled);}
  function render(now,newFish=false){surface.flushTrees?.();if(disposed||gl.isContextLost())return;resize();gl.bindVertexArray(vao);if(newFish){upload(fishMap,fishCanvas);opticsMap.update(fishCurrent,W,H);upload(fishDepthMap,opticsMap.canvas);fishReady=true;}const key=surface.canvas.dataset.renders;if(baseRevision!==key){upload(baseMap,surface.reflectionBase);upload(cloudMap,surface.cloudCanvas);upload(geometryMap,surface.occlusionCanvas);baseRevision=key}const treeKey=surface.treeCanvas.dataset.maskFrames+'|'+surface.treeCanvas.dataset.yieldEnabled+'|'+key+'|'+fishCanvas.style.visibility+'|'+surface.treeCanvas.dataset.windFrame;if(treeRevision!==treeKey){upload(treeMap,surface.treeCanvas);treeRevision=treeKey}const elapsed=lastNow===null?0:Math.min(.10,Math.max(0,(now-lastNow)/1000));lastNow=now;if(!manual&&!document.hidden){accumulator+=elapsed;const steps=Math.floor((accumulator+1e-9)/STEP);let stepIndex=0;while(accumulator+1e-9>=STEP){tick(STEP,++stepIndex/Math.max(1,steps));accumulator=Math.max(0,accumulator-STEP);}}show();if(Math.floor(time*2)!==lastWindStatus){lastWindStatus=Math.floor(time*2);const status=document.querySelector('#lake-wind-status');if(status)status.textContent='湖心风速 '+windController.at(time).speed.toFixed(1)+' m/s · 阵风依位置先后经过';}if(!options.enabled||!fishReady)return;schoolInk.render(W,H);gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.viewport(0,0,W,H);const p=composeProgram;gl.useProgram(p.p);for(const [i,[name,t]]of [['fishDepthMap',fishDepthMap],['baseMap',baseMap],['cloudMap',cloudMap],['geometryMap',geometryMap],['treeMap',treeMap],['fishMap',fishMap],['waveMap',waves[0].t],['flowMap',flows[0].t],['brushMap',brushMap],['windMap',windMap],['schoolInkMap',schoolInk.color],['schoolInkDepthMap',schoolInk.depth]].entries())texture(p,name,t,i);const brightness=Number(surface.canvas.style.filter.match(/brightness\(([^)]+)/)?.[1]||1);for(const [k,v]of Object.entries({extent,origin,span,texel,cell,screen:[W,H],time,waterPerspective,fishAppearanceDepth:FishLakeSpace.referenceDepth,lakeLightEnabled:Number(!!globalThis.LakeSceneLight?.enabled),lakeLightPosition:projection.light(globalThis.LakeSceneLight?.frame?.source||[0,48,0]),schoolInkEnabled:Number(schoolInk.count>0),underwaterStrength:options.underwater&&(opticsMap.snapshot().count>0||schoolInk.count>0)?options.underwaterStrength:0,amount:options.amount,ink:brushReady?options.ink:0,breeze:options.breeze,brightness,fishVisible:fishCanvas.style.visibility==='hidden'?0:1,enabled:1}))uniform(p,k,v);gl.drawArrays(gl.TRIANGLES,0,3);canvas.dataset.status='ready';canvas.dataset.steps=String(stepCount);canvas.dataset.drops=String(dropCount);renderCount++;if(brushReady||brushFailed)paintedWater=true;}
  function point(e){const r=canvas.getBoundingClientRect();return{x:clamp((e.clientX-r.left)/r.width,0,1),y:clamp((e.clientY-r.top)/r.height,0,1),at:performance.now()}}
  canvas.addEventListener('pointerdown',e=>{if(e.button!==0)return;e.preventDefault();canvas.setPointerCapture(e.pointerId);pointer={...point(e),id:e.pointerId};enqueue(pointer.x,pointer.y);lastStamp=pointer.at;});
  canvas.addEventListener('pointermove',e=>{if(!pointer||pointer.id!==e.pointerId)return;const p=point(e),a=worldAt(pointer.x,pointer.y),b=worldAt(p.x,p.y),dt=Math.max(.016,(p.at-pointer.at)/1000),distance=Math.hypot(b[0]-a[0],b[1]-a[1]);if(distance>.12){pendingFlow={center:[(b[0]-origin[0])/extent[0],(b[1]-origin[1])/extent[1]],velocity:[clamp((b[0]-a[0])/dt,-25,25),clamp((b[1]-a[1])/dt,-25,25)],alpha:.42};if(p.at-lastStamp>150&&distance>.3){enqueue(p.x,p.y,1.45,-.055);lastStamp=p.at;}pointer={...p,id:e.pointerId};}});
  for(const event of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(event,()=>{pointer=null});
  canvas.addEventListener('keydown',e=>{if(e.key===' '||e.key==='Enter'){e.preventDefault();enqueue(.5,.56)}});
  function clear(){wakeModel.reset();pendingDrops=[];pendingFlow=null;for(const target of targets){gl.bindFramebuffer(gl.FRAMEBUFFER,target.f);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT)}accumulator=0;}
  function controls(){const nav=document.querySelector('.motion-controls');if(!nav)return;const button=document.createElement('button');button.textContent='水面';button.setAttribute('aria-expanded','false');button.setAttribute('aria-controls','lake-water-panel');nav.append(button);const panel=document.createElement('div');panel.className='code-scene-controls lake-water-panel';panel.id='lake-water-panel';panel.hidden=true;const title=document.createElement('strong');title.textContent='缓水 · 涟漪';panel.append(title);const toggle=document.createElement('label'),check=document.createElement('input');toggle.className='scene-toggle';check.type='checkbox';check.checked=options.enabled;check.setAttribute('aria-label','启用水面');toggle.append(check,'启用水面');panel.append(toggle);check.onchange=()=>{options.enabled=check.checked;wakeModel.reset();show();save()};const fishLabel=document.createElement('label'),fishCheck=document.createElement('input');fishLabel.className='scene-toggle';fishCheck.type='checkbox';fishCheck.checked=options.fishWakes;fishCheck.setAttribute('aria-label','鱼游带起水纹');fishLabel.append(fishCheck,'鱼游带起水纹');panel.append(fishLabel);fishCheck.onchange=()=>{options.fishWakes=fishCheck.checked;wakeModel.reset();save()};const opticalLabel=document.createElement('label'),opticalCheck=document.createElement('input');opticalLabel.className='scene-toggle';opticalCheck.type='checkbox';opticalCheck.checked=options.underwater;opticalCheck.setAttribute('aria-label','鱼的水下折射与透光');opticalLabel.append(opticalCheck,'鱼的水下折射与透光');panel.append(opticalLabel);opticalCheck.onchange=()=>{options.underwater=opticalCheck.checked;save()};for(const [key,label,min,max]of [['underwaterStrength','水下质感',0,1.6],['speed','水波速度',.3,1.2],['amount','扰动强度',0,1.8],['ink','水纹笔墨',0,1]]){const row=document.createElement('label'),text=document.createElement('span'),output=document.createElement('output'),range=document.createElement('input');text.textContent=label;range.type='range';range.min=min;range.max=max;range.step='.01';range.value=options[key];range.setAttribute('aria-label',label);output.textContent=Math.round(options[key]*100)+'%';range.oninput=()=>{options[key]=Number(range.value);output.textContent=Math.round(options[key]*100)+'%';save()};row.append(text,output,range);panel.append(row)}const windLabel=document.createElement('label'),windCheck=document.createElement('input');windLabel.className='scene-toggle';windCheck.type='checkbox';windCheck.checked=windController.settings.enabled;windCheck.setAttribute('aria-label','随机微风');windLabel.append(windCheck,'随机微风');panel.append(windLabel);windCheck.onchange=()=>{windController.setEnabled(windCheck.checked);save()};
  const windRow=document.createElement('label'),windText=document.createElement('span'),windOutput=document.createElement('output'),windSlider=document.createElement('input');windText.textContent='风力强度';windSlider.type='range';windSlider.min=0;windSlider.max=1.6;windSlider.step='.01';windSlider.value=windController.settings.strength;windSlider.setAttribute('aria-label','风力强度');windOutput.textContent=Math.round(+windSlider.value*100)+'%';windSlider.oninput=()=>{windController.setStrength(+windSlider.value);windOutput.textContent=Math.round(+windSlider.value*100)+'%';save()};windRow.append(windText,windOutput,windSlider);panel.append(windRow);const status=document.createElement('p');status.id='lake-wind-status';panel.append(status);
  const demo=document.createElement('button');demo.textContent='试一圈涟漪';demo.onclick=()=>enqueue(.48,.63,2.0,-.16);const reset=document.createElement('button');reset.textContent='平息水面';reset.onclick=clear;panel.append(demo,reset);const note=document.createElement('p');note.textContent='点击起涟漪，按住拖动划水。鱼贴近水面时带起尾波，深游时减弱；水纹相遇后交叠，逐渐平息。';panel.append(note);document.querySelector('main').append(panel);button.onclick=()=>{panel.hidden=!panel.hidden;button.setAttribute('aria-expanded',String(!panel.hidden));for(const other of document.querySelectorAll('.code-scene-controls'))if(other!==panel)other.hidden=true;};const old=[...nav.querySelectorAll('a')].find(a=>a.textContent==='上一版');if(old){const previous=new URL('visual.html',location.href);previous.search=location.search;previous.searchParams.set('count','18');previous.searchParams.delete('catalog');old.href=previous.href;}}
  function save(){const u=new URL(location.href);u.searchParams.set('water',options.enabled?'1':'0');u.searchParams.set('waterSpeed',options.speed);u.searchParams.set('fishWakes',options.fishWakes?'1':'0');u.searchParams.set('underwater',options.underwater?'1':'0');u.searchParams.set('underwaterStrength',options.underwaterStrength);u.searchParams.set('wind',windController.settings.enabled?'1':'0');u.searchParams.set('windStrength',windController.settings.strength);u.searchParams.set('windSeed',windController.snapshot().seed);history.replaceState(null,'',u)}
  canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();figure.classList.remove('lake-water-active');canvas.hidden=true;canvas.dataset.status='context-lost'});
  document.addEventListener('visibilitychange',()=>{lastNow=null;accumulator=0;pointer=null;wakeModel.reset()});queueMicrotask(controls);
  const review={snapshot:()=>({waterPerspective,options:{...options},time,steps:stepCount,drops:dropCount,grid:[NX,NY],span,extent,cell,step:STEP,foreshortening:FORESHORTEN,worldSpeed:2.4*options.speed,cfl:2.4*options.speed*STEP*Math.sqrt(1/cell[0]**2+1/cell[1]**2),logs,renderCount,brushReady,windMapUpdates,wind:windController.snapshot(),fishWakes:wakeModel.snapshot(),additiveWake,wakeDrawCalls,lastWakeStampCount,lastWakeBatchCount,optics:opticsMap.snapshot(),schoolInk:schoolInk.snapshot()}),drop:enqueue,clear,manual:value=>{manual=value;accumulator=0;lastNow=null},advance:seconds=>{for(let i=0,n=Math.round(seconds/STEP);i<n;i++)tick(STEP)},read:(kind='wave')=>{const pixels=new Float32Array(NX*NY*4);gl.bindFramebuffer(gl.FRAMEBUFFER,(kind==='flow'?flows:waves)[0].f);gl.readPixels(0,0,NX,NY,gl.RGBA,gl.FLOAT,pixels);return{pixels,width:NX,height:NY,origin,extent,error:gl.getError()}},frame:render,setSubmergedLabels:schoolInk.set,submergedAvailable:()=>options.enabled&&!disposed&&!gl.isContextLost(),setFish,worldAt,opticsMap,gl};
  review.entryReady=()=>!review.submergedAvailable()||paintedWater;
  root.lakeWaterReview=review;
  return{canvas,render,setFish,dispose(){disposed=true;schoolInk.dispose();releaseTargets();for(const p of programs)gl.deleteProgram(p);for(const t of textures)gl.deleteTexture(t);gl.deleteBuffer(buffer);gl.deleteBuffer(wakeQuad);gl.deleteBuffer(wakeInstances);gl.deleteVertexArray(wakeVAO);gl.deleteVertexArray(vao);figure.classList.remove('lake-water-active');canvas.remove();style.remove()}};
 }
 root.createSlowLakeWater=createSlowLakeWater;
})(globalThis);
