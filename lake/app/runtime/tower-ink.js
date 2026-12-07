/* Selected-reference ink renderer, CPU/cached output.
 * Sketchy Shader: seeded bowed multi-density hatching (MIT, vendor/).
 * Wet Edge: addValueNoise/addFibers/blur3 paper-field core (MIT, vendor/).
 * Spite Sketch: normalized octave weighting/rotated mark organisation;
 * its separately credited libretro halftone function is NOT copied.
 * Source geometry retains Shan Shui variable-width ink stroke (MIT).
 */
(function(root){
 'use strict';
 const clamp=(n,a=0,b=1)=>Math.max(a,Math.min(b,n));
 const DEFAULTS=Object.freeze({yaw:14,eyeHeight:-.2,distance:10,focalLength:42,roll:-.7,targetHeight:3.94,inkStrength:1,lineStrength:1,seed:1203});
 function cameraSettings(o={}){
  const s={...DEFAULTS,...o};for(const k of Object.keys(DEFAULTS))if(!Number.isFinite(s[k]))throw new TypeError('Invalid '+k);
  if(s.eyeHeight<-.8||s.eyeHeight>8||s.distance<6||s.distance>80||s.focalLength<20||s.focalLength>120||Math.abs(s.roll)>8||s.inkStrength<.3||s.inkStrength>1.8||s.lineStrength<.3||s.lineStrength>2)throw new RangeError('Camera/material range');
  return {...s,framing:'physical',verticalFov:2*Math.atan(36/(2*s.focalLength))*180/Math.PI};
 }
 // Sketchy Shader makeRandom, with independent per-render seed.
 function randomFor(seed){let a=seed>>>0;return ()=>{a=(a+0x6d2b79f5)>>>0;let t=Math.imul(a^(a>>>15),1|a);t=(t+Math.imul(t^(t>>>7),61|t))^t;return ((t^(t>>>14))>>>0)/4294967296;};}
 // Wet Edge addValueNoise: same smooth-grid accumulation, fixed small paper map.
 function addValueNoise(h,W,H,scale,amp,rand){
  const gw=Math.ceil(W/scale)+2,gh=Math.ceil(H/scale)+2,grid=new Float32Array(gw*gh);for(let i=0;i<grid.length;i++)grid[i]=rand();
  for(let y=0;y<H;y++){const fy=y/scale,iy=Math.floor(fy);let ty=fy-iy;ty=ty*ty*(3-2*ty);
   for(let x=0;x<W;x++){const fx=x/scale,ix=Math.floor(fx);let tx=fx-ix;tx=tx*tx*(3-2*tx);const a=grid[iy*gw+ix],b=grid[iy*gw+ix+1],c=grid[(iy+1)*gw+ix],d=grid[(iy+1)*gw+ix+1];h[y*W+x]+=amp*((a*(1-tx)+b*tx)*(1-ty)+(c*(1-tx)+d*tx)*ty);}}
 }
 // Wet Edge wandering fibre deposition, used only as pigment substrate.
 function addFibers(h,W,H,rand){
  const count=Math.floor(W*H/1000);
  for(let f=0;f<count;f++){let x=rand()*W,y=rand()*H,ang=rand()*Math.PI*2;const len=3+rand()*10,s0=.05*(.5+rand());
   for(let s=0;s<len;s++){ang+=(rand()-.5)*.4;x+=Math.cos(ang);y+=Math.sin(ang);const xi=Math.round(x),yi=Math.round(y);if(xi<1||yi<1||xi>=W-1||yi>=H-1)break;h[yi*W+xi]+=s0;h[yi*W+xi+1]+=s0*.4;h[(yi+1)*W+xi]+=s0*.4;}}
 }
 function blur3(a,W,H){const out=new Float32Array(a.length);for(let y=0;y<H;y++)for(let x=0;x<W;x++){let acc=0,n=0;for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){const xx=x+dx,yy=y+dy;if(xx>=0&&yy>=0&&xx<W&&yy<H){acc+=a[yy*W+xx];n++;}}out[y*W+x]=acc/n;}return out;}
 const cache=new Map(),SIZE=192;
 function textures(seed){
  if(cache.has(seed))return cache.get(seed);const random=randomFor(seed),paper=new Float32Array(SIZE*SIZE);
  for(const [scale,amp] of [[42,.20],[12,.12],[3,.10]])addValueNoise(paper,SIZE,SIZE,scale,amp,random);addFibers(paper,SIZE,SIZE,random);
  // Sketchy Shader's three tone recipes and quadratic bowed stroke shape,
  // rasterised locally rather than importing its WebGPU texture container.
  const specs=[{count:420,angles:[-42],alpha:[.18,.36]},{count:780,angles:[-42,44],alpha:[.22,.44]},{count:1480,angles:[-42,44,90],alpha:[.28,.54]}];
  const sheets=specs.map(spec=>{
   const sheet=new Float32Array(SIZE*SIZE);sheet.fill(1);
   for(let i=0;i<spec.count;i++){
    const x=random()*SIZE,y=random()*SIZE,angle=(spec.angles[i%spec.angles.length]+(random()-.5)*9)*Math.PI/180,length=SIZE*(.05+.14*random()),dx=Math.cos(angle)*length,dy=Math.sin(angle)*length,bow=(random()-.5)*length*.09,cx=dx*.5-Math.sin(angle)*bow,cy=dy*.5+Math.cos(angle)*bow,a=spec.alpha[0]+random()*(spec.alpha[1]-spec.alpha[0]);
    const steps=Math.ceil(length*1.6);for(let j=0;j<=steps;j++){const t=j/steps,s=1-t,px=((Math.round(x+2*s*t*cx+t*t*dx)%SIZE)+SIZE)%SIZE,py=((Math.round(y+2*s*t*cy+t*t*dy)%SIZE)+SIZE)%SIZE;sheet[py*SIZE+px]*=1-a*.48;}
   }return sheet;
  });
  const result={paper,sheets};if(cache.size>3)cache.clear();cache.set(seed,result);return result;
 }
 function stylize(rgba,w,h,settings={}){
  if(!Number.isInteger(w)||!Number.isInteger(h)||w<8||h<8||rgba.length!==w*h*4)throw new RangeError('RGBA dimensions');
  const s=cameraSettings(settings),n=w*h,mask=new Float32Array(n),tone=new Float32Array(n),texture=textures(s.seed);
  for(let i=0;i<n;i++){const a=rgba[i*4+3]/255;mask[i]=a;tone[i]=(1-(rgba[i*4]*.24+rgba[i*4+1]*.60+rgba[i*4+2]*.16)/255)*a;}
  const soft=blur3(tone,w,h),alpha=blur3(mask,w,h),wash=new Float32Array(n),marks=new Float32Array(n);
  const at=(a,x,y)=>a[clamp(y,0,h-1)*w+clamp(x,0,w-1)];
  // Body washes and structural ink are separate: increasing contour strength
  // must not turn the pale plaster into a uniformly dark block.
  const radius=Math.max(1,Math.round(w/600));
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
   const i=y*w+x,a=mask[i];if(a<.001&&alpha[i]<.001)continue;
   const u=x%SIZE,v=y%SIZE,k=v*SIZE+u,paper=texture.paper[k];
   const fbm=(paper+texture.paper[((v*2)%SIZE)*SIZE+(u*2)%SIZE]*.5+texture.paper[((v*4)%SIZE)*SIZE+(u*4)%SIZE]*.25)/1.75;
   const raw=tone[i]/Math.max(a,.04),t=soft[i]/Math.max(alpha[i],.04);
   const weight=clamp((t-.20)*1.8),band=weight<.35?0:weight<.7?1:2;
   const hatch=(1-texture.sheets[band][k])*weight*.10;
   // A light wash stays on the planes. Dark source strokes/windows survive
   // the wash transform, rather than being diluted into pale pencil hatching.
   const shade=raw<.17?.035+raw*.20:Math.min(.58,.08+(raw-.17)*.77);
   wash[i]=(shade*(.90+fbm*.35)+hatch)*a;
   const core=clamp((raw-.62)/.24)*a*.94;
   const gx=at(soft,x+1,y)-at(soft,x-1,y),gy=at(soft,x,y+1)-at(soft,x,y-1);
   const feature=clamp((Math.hypot(gx,gy)-.045)*1.65,0,.72)*a*(raw<.45?.15:1);
   let minimum=a;
   for(const [dx,dy] of [[radius,0],[-radius,0],[0,radius],[0,-radius],[radius,radius],[-radius,-radius],[radius,-radius],[-radius,radius]])minimum=Math.min(minimum,at(mask,x+dx,y+dy));
   // Inward silhouette stroke: its two-pixel width never expands the framing.
   const silhouette=clamp((a-minimum)*1.2)*.94;
   marks[i]=Math.max(core,feature,silhouette)*(.97+fbm*.10);
  }
  const diffuse=blur3(wash,w,h),softMarks=blur3(marks,w,h);
  const out=new Uint8ClampedArray(n*4),bounds={minX:w,minY:h,maxX:-1,maxY:-1};let visible=0,maxAlpha=0,darkPixels=0,lightPixels=0;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
   const i=y*w+x,j=i*4,p=texture.paper[(y%SIZE)*SIZE+x%SIZE];
   const body=clamp((wash[i]*.94+diffuse[i]*.06)*(1.04-p*.18)*s.inkStrength);
   const line=clamp((marks[i]*.96+softMarks[i]*.04)*s.lineStrength,0,.97);
   const a=clamp(1-(1-body)*(1-line),0,.985)*Math.max(mask[i],alpha[i]*.12);if(a<.004)continue;
   out[j]=28;out[j+1]=34;out[j+2]=30;out[j+3]=Math.round(a*255);maxAlpha=Math.max(maxAlpha,out[j+3]);
   if(a>.75)darkPixels++;if(a>.025&&a<.22)lightPixels++;
   if(out[j+3]>4){visible++;bounds.minX=Math.min(bounds.minX,x);bounds.maxX=Math.max(bounds.maxX,x);bounds.minY=Math.min(bounds.minY,y);bounds.maxY=Math.max(bounds.maxY,y);}
  }
  let sum=0,count=0;for(let y=bounds.minY;y<=Math.min(h-1,bounds.minY+4);y++)for(let x=0;x<w;x++)if(out[(y*w+x)*4+3]>4){sum+=x;count++;}
  return {data:out,width:w,height:h,metadata:{...s,bounds,tip:{x:count?sum/count:w/2,y:bounds.minY},visiblePixels:visible,darkPixels,lightPixels,maxAlpha,method:'depth-sorted architectural strokes, strong silhouette, preserved dark windows/eaves, pale fibre washes and sparse bowed hatching'}};
 }

 const api={DEFAULTS,cameraSettings,stylize,randomFor,addValueNoise,addFibers,blur3};if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.SelectedTowerInk=api;
})(globalThis);
