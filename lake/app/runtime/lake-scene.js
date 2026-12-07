/* Whole-lake composition study. Source-generated tower04 and approved Shan
 * Shui tree04 SVG are cached as independent reflection layers. Fish are never
 * read, baked, or redrawn by this module. Layout and wash scaffold reuse the
 * existing lake-scene-layout / lake-reflection-scene modules.
 * Tree attribution: Lingdong Huang (2018), MIT; studies/vendor/shan-shui-LICENSE.txt.
 * Tower sources and four reference notices: ../assets/tower/README.md.
 */
(function(root){
 'use strict';
 const DEFAULTS=Object.freeze({towerScale:1.32,towerInk:.92,treeInk:.78,cloudInk:.82,showTower:true,showTrees:true,showClouds:true});
 const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
 function createCodeLakeSurface(fishCanvas){
  const canvas=document.createElement('canvas');canvas.className='still-lake-surface';canvas.setAttribute('aria-hidden','true');canvas.dataset.status='loading';fishCanvas.before(canvas);
  const treeCanvas=document.createElement('canvas');treeCanvas.className='still-lake-surface lake-tree-reflection';treeCanvas.setAttribute('aria-hidden','true');fishCanvas.before(treeCanvas);
  const treeCache=document.createElement('canvas'),tc=treeCache.getContext('2d'),treeView=treeCanvas.getContext('2d');
  const cloudCache=document.createElement('canvas'),cloudContext=cloudCache.getContext('2d'),towerCache=document.createElement('canvas'),towerContext=towerCache.getContext('2d'),occlusionCache=document.createElement('canvas'),occlusionContext=occlusionCache.getContext('2d',{willReadFrequently:true});
  cloudCache.dataset.layerRole='depth-composited-clouds';occlusionCache.dataset.layerRole='foreground-geometry-mask';treeCache.dataset.layerRole='unmasked-trees';
  const reflectionBase=document.createElement('canvas'),reflectionContext=reflectionBase.getContext('2d');reflectionBase.dataset.layerRole='water-without-clouds';
  const targetMask=document.createElement('canvas'),smoothMask=document.createElement('canvas'),mt=targetMask.getContext('2d'),ms=smoothMask.getContext('2d');
  let yieldEnabled=true,lastTime=null,maskFrames=0,windFrames=0,lastWindBucket=-1,windMode='still',windEnvelope=new URLSearchParams(location.search).get('wind')!=='0';const windPlacements=[],windTree=createWillowWind();
  windTree.ready().then(()=>{revision++;schedule()}).catch(e=>console.error('柳影分层素材：',e));
  const ctx=canvas.getContext('2d'),settings={...DEFAULTS},assets={};let pending=false,lastKey='',revision=0,renders=0,disposed=false,treesDirty=false,treeFlushQueued=false,lastWindTime=null;
  const image=url=>new Promise((resolve,reject)=>{const im=new Image();im.onload=()=>resolve(im);im.onerror=()=>reject(new Error('素材加载失败：'+url));im.src=url;});
  function makeCanvas(w,h){const c=document.createElement('canvas');c.width=w;c.height=h;return c;}
  async function load(){
   try{
    const [ink,source,manifest,leftTree,rightTree,treeMetadata]=await Promise.all([
     image('../assets/tower/tower-ink.png'),image('../assets/tower/tower-source.png'),
     fetch('../assets/tower/manifest.json').then(r=>{if(!r.ok)throw new Error('塔参数加载失败');return r.json();}),
     image('../assets/willows/left.png'),image('../assets/willows/right.png'),
     fetch('../assets/willows/manifest.json').then(r=>{if(!r.ok)throw new Error('树视角参数加载失败');return r.json();})
    ]);
    // Independent left/right trees were projected offline with the tower camera.
    const white=makeCanvas(source.naturalWidth,source.naturalHeight),vc=white.getContext('2d');vc.drawImage(source,0,0);
    const pixels=vc.getImageData(0,0,white.width,white.height),p=pixels.data,W=white.width,H=white.height;
    const luma=new Float32Array(W*H),mask=new Float32Array(W*H);
    for(let i=0;i<luma.length;i++){const k=i*4;luma[i]=(p[k]*.24+p[k+1]*.60+p[k+2]*.16)/255;mask[i]=p[k+3]/255;}
    const pigment=makeCanvas(W,H),pc=pigment.getContext('2d');pc.drawImage(ink,0,0);const oldInk=pc.getImageData(0,0,W,H).data;
    // White plane washes, dark openings and white structural strokes. A global
    // inversion would fill every window with white; local contrast preserves
    // the window void and concentrates white ink at frames and eave edges.
    for(let y=0;y<H;y++)for(let x=0;x<W;x++){
     const i=y*W+x,j=i*4,a=mask[i];if(a<.005){p[j+3]=0;continue;}
     let hi=luma[i],lo=hi,minMask=a;
     for(const [dx,dy] of [[-2,0],[2,0],[0,-2],[0,2],[-1,-1],[1,1]]){
      const q=clamp(y+dy,0,H-1)*W+clamp(x+dx,0,W-1);minMask=Math.min(minMask,mask[q]);if(mask[q]>.7){hi=Math.max(hi,luma[q]);lo=Math.min(lo,luma[q]);}
     }
     const edge=Math.max(clamp((hi-lo-.13)*1.1,0,.60),clamp(a-minMask,0,1)*.82);
     const body=luma[i]<.25?.012:.07+.42*Math.pow(clamp((luma[i]-.23)/.70,0,1),.85);
     const stroke=edge*(.78+.22*oldInk[j+3]/255);
     p[j]=220;p[j+1]=230;p[j+2]=235;p[j+3]=Math.round(clamp(1-(1-body)*(1-stroke),0,.9)*a*255);
    }
    vc.putImageData(pixels,0,0);
    await WhiteInkClouds.ready();Object.assign(assets,{ink:white,towerMask:source,trees:{left:leftTree,right:rightTree},treeMetadata,metadata:manifest.material});revision++;schedule();
   }catch(error){canvas.dataset.status='asset-error';canvas.dataset.error=error.message;console.error(error);}
  }
  function wash(b,x,y,rx,ry,rgb,alpha){
   b.save();b.translate(x,y);b.scale(rx,ry);const g=b.createRadialGradient(0,0,0,0,0,1);g.addColorStop(0,`rgba(${rgb},${alpha})`);g.addColorStop(.55,`rgba(${rgb},${alpha*.6})`);g.addColorStop(1,`rgba(${rgb},0)`);b.fillStyle=g;b.fillRect(-1,-1,2,2);b.restore();
  }
  function paint(w,h){
   lastTime=null;updateFish.wallTime=undefined;windPlacements.length=0;lastWindBucket=-1;windMode='still';
   treeCache.width=treeCanvas.width=w;treeCache.height=treeCanvas.height=h;
   for(const layer of [cloudCache,towerCache,occlusionCache,reflectionBase]){layer.width=w;layer.height=h;}
   targetMask.width=smoothMask.width=Math.max(1,Math.round(w*.4));targetMask.height=smoothMask.height=Math.max(1,Math.round(h*.4));
   const layout=lakeComposition(w,h),unit=Math.min(w,h)/900,fit=lakeSceneryFit(w,h);
   canvas.dataset.sceneryFit=treeCanvas.dataset.sceneryFit=JSON.stringify(fit);
   layout.treeModels=assets.treeMetadata?.models;
   let seed=164;const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
   const base=ctx.createLinearGradient(0,0,w*.2,h);base.addColorStop(0,'#020611');base.addColorStop(.58,'#040c18');base.addColorStop(1,'#071322');ctx.fillStyle=base;ctx.fillRect(0,0,w,h);
   wash(ctx,w*.59,h*.66,w*.72,h*.64,'104,133,158',.012);
   if(settings.showClouds)WhiteInkClouds.paintClouds(cloudContext,w,h,layout,settings.cloudInk);
   if(assets.ink){
    if(settings.showTower){
     const {bounds,tip}=assets.metadata,scale=layout.towerHeight*settings.towerScale*(1-.15*layout.portrait)/(bounds.maxY-bounds.minY+1);
     const x=layout.tipX-tip.x*scale,y=layout.tipY-tip.y*scale,dw=assets.ink.width*scale,dh=assets.ink.height*scale;
     towerContext.save();towerContext.globalAlpha=settings.towerInk;towerContext.drawImage(assets.ink,x,y,dw,dh);towerContext.restore();
     occlusionContext.drawImage(assets.towerMask,x,y,dw,dh);
     canvas.dataset.towerTip=JSON.stringify({x:layout.tipX/w,y:layout.tipY/h});
    }
    if(settings.showTrees){
     const drawTree=(id,side,rootY,width,opacity)=>{
      const meta=assets.treeMetadata.models.find(m=>m.id===id),im=assets.trees[id];
      // Keep the latest restrained footprint. The second tree is genuinely
      // right-facing geometry, so it is neither mirrored nor tilted in 2D.
      const scale=Math.min(width/meta.width,(width/1.75)/meta.height),rootX=side===1?-w*fit.treeOutset:w*(1+fit.treeOutset);
      windPlacements.push({id,rootX,rootY,scale,alpha:settings.treeInk*opacity*fit.treeAlpha});
      tc.save();tc.globalAlpha=settings.treeInk*opacity*fit.treeAlpha;tc.drawImage(im,rootX-meta.anchor.x*scale,rootY-meta.anchor.y*scale,meta.width*scale,meta.height*scale);tc.restore();
      if(windEnvelope){occlusionContext.save();occlusionContext.filter='blur('+8*Math.min(1.5,devicePixelRatio||1)+'px)';occlusionContext.drawImage(im,rootX-meta.anchor.x*scale,rootY-meta.anchor.y*scale,meta.width*scale,meta.height*scale);occlusionContext.restore();}
      occlusionContext.drawImage(im,rootX-meta.anchor.x*scale,rootY-meta.anchor.y*scale,meta.width*scale,meta.height*scale);
      return {id,width:meta.width*scale,height:meta.height*scale,scale,mirrored:false};
     };
     const leftWidth=Math.min(w*fit.leftFraction,h*.93),rightWidth=Math.min(w*fit.rightFraction,h*.72);
     const left=drawTree('left',1,layout.leftY+h*fit.leftDrop,leftWidth,1),right=drawTree('right',-1,layout.rightY+h*fit.rightDrop,rightWidth,.78);
     treeCanvas.dataset.treeLayout=JSON.stringify({left,right,alpha:settings.treeInk*fit.treeAlpha,outset:fit.treeOutset});
    }
   }
   // Cloud is behind scenery, rather than another white wash added through it.
   // Use tower geometry (including dark windows) and un-yielded tree coverage;
   // moving fish cannot make the background cloud flash through a fading tree.
   if(settings.showClouds&&assets.ink){
    const matte=occlusionContext.getImageData(0,0,w,h),data=matte.data;
    for(let i=0;i<data.length;i+=4){const a=data[i+3]/255;data[i]=data[i+1]=data[i+2]=255;data[i+3]=Math.round((1-Math.exp(-a*12))*255);}
    occlusionContext.putImageData(matte,0,0);
    cloudContext.save();cloudContext.globalCompositeOperation='destination-out';cloudContext.filter='blur('+Math.min(1.5,devicePixelRatio||1)+'px)';cloudContext.drawImage(occlusionCache,0,0);cloudContext.filter='none';cloudContext.drawImage(occlusionCache,0,0);cloudContext.restore();
   }
   // Preserve the native complete image for water-off fallback. The water
   // compositor receives the cloud separately so its distant reflection can
   // respond to small surface slopes without increasing fish/tree distortion.
   reflectionContext.drawImage(canvas,0,0);reflectionContext.drawImage(towerCache,0,0);
   ctx.drawImage(cloudCache,0,0);ctx.drawImage(towerCache,0,0);
   canvas.dataset.cloudDepth='behind-tower-and-trees';
   // Very faint stationary pigment/tooth, outside the fish render loop.
   for(let i=0;i<Math.min(4200,w*h/320);i++){
    const x=random()*w,y=random()*h,end=x+(2+random()*11)*unit;
    for(const c of [ctx,reflectionContext]){c.strokeStyle=i%4?'rgba(188,212,232,.010)':'rgba(0,0,7,.025)';c.lineWidth=Math.max(.4,unit*.55);c.beginPath();c.moveTo(x,y);c.lineTo(end,y);c.stroke();}
   }
   invalidateTrees();canvas.dataset.status=assets.ink?'ready':'loading';canvas.dataset.format=layout.portrait>.5?'portrait':'wide';canvas.dataset.renders=String(++renders);canvas.dataset.settings=JSON.stringify(settings);
  }
  // Wind and fish yielding update the same final layer in one task. The
  // water consumer flushes it before upload; the microtask covers water-off,
  // missing-WebGL and standalone/control paths before the browser paints.
  function invalidateTrees(){
   treesDirty=true;if(treeFlushQueued)return;treeFlushQueued=true;
   queueMicrotask(()=>{treeFlushQueued=false;flushTrees();});
  }
  function flushTrees(){if(disposed||!treesDirty)return false;treesDirty=false;compositeTrees();return true;}
  function compositeTrees(){
   treeView.clearRect(0,0,treeCanvas.width,treeCanvas.height);treeView.drawImage(treeCache,0,0);
   if(yieldEnabled&&fishCanvas.style.visibility!=='hidden'){
    treeView.save();treeView.globalCompositeOperation='destination-out';treeView.drawImage(smoothMask,0,0,treeCanvas.width,treeCanvas.height);treeView.restore();
   }
   treeCanvas.dataset.yieldEnabled=String(yieldEnabled);treeCanvas.dataset.maskFrames=String(maskFrames);
   if(lastWindTime!==null){treeCanvas.dataset.windFrame=String(windFrames);treeCanvas.dataset.windTime=String(lastWindTime);}
  }
  function updateFish(fish,time){
   if(!assets.ink)return;const now=performance.now();
   if(time===lastTime&&now-(updateFish.changedAt||0)>1600)return;
   if(time!==lastTime)updateFish.changedAt=now;
   const dt=updateFish.wallTime===undefined?1/30:clamp((now-updateFish.wallTime)/1000,0,.1);updateFish.wallTime=now;lastTime=time;
   if(!dt)return;
   const W=targetMask.width,H=targetMask.height;mt.clearRect(0,0,W,H);
   function brush(x,y,rx,ry,angle,strength){
    mt.save();mt.translate(x,y);mt.rotate(angle);mt.scale(Math.max(1,rx),Math.max(1,ry));
    const g=mt.createRadialGradient(0,0,0,0,0,1);g.addColorStop(0,'rgba(0,0,0,'+strength+')');g.addColorStop(.32,'rgba(0,0,0,'+strength*.92+')');g.addColorStop(.70,'rgba(0,0,0,'+strength*.37+')');g.addColorStop(1,'rgba(0,0,0,0)');mt.fillStyle=g;mt.fillRect(-1,-1,2,2);mt.restore();
   }
   for(const f of fish){
    const dx=(f.head.x-f.back.x)*W,dy=(f.head.y-f.back.y)*H,angle=Math.atan2(dy,dx);
    const rx=Math.max(3,Math.hypot(dx,dy)*.69),ry=Math.max(2,Math.hypot((f.side.x-f.center.x)*W,(f.side.y-f.center.y)*H)*1.65);
    brush(f.tail.x*W,f.tail.y*H,rx*1.35,ry*1.25,angle,.14);
    brush(f.center.x*W,f.center.y*H,rx,ry,angle,.45);
   }
   // Exact premultiplied alpha lerp: fade old mask, then add weighted target.
   const k=1-Math.exp(-dt/.22);ms.save();ms.globalCompositeOperation='destination-out';ms.fillStyle='rgba(0,0,0,'+k+')';ms.fillRect(0,0,W,H);ms.globalCompositeOperation='lighter';ms.globalAlpha=k;ms.drawImage(targetMask,0,0);ms.restore();
   maskFrames++;treeCanvas.dataset.fishCount=String(fish.length);invalidateTrees();
  }

  function animateWind(wind){if(disposed||!assets.ink||!windTree.loaded)return;const state=wind.snapshot(),envelope=state.gain>.001||state.maxNodeSpeed>.02;if(envelope!==windEnvelope){windEnvelope=envelope;revision++;schedule();}const active=envelope&&settings.showTrees,bucket=Math.floor(state.time*24);if(active&&bucket===lastWindBucket)return;if(!active&&windMode==='still')return;lastWindBucket=bucket;
   if(active){windTree.paint(tc,treeCache.width,treeCache.height,windPlacements,wind);windMode='moving';}else{tc.clearRect(0,0,treeCache.width,treeCache.height);for(const p of windPlacements){const m=assets.treeMetadata.models.find(m=>m.id===p.id);tc.save();tc.globalAlpha=p.alpha;tc.drawImage(assets.trees[p.id],p.rootX-m.anchor.x*p.scale,p.rootY-m.anchor.y*p.scale,m.width*p.scale,m.height*p.scale);tc.restore();}windMode='still';}
   windFrames++;lastWindTime=state.time;invalidateTrees();
  }
  function redraw(){
   pending=false;if(disposed)return;const bounds=fishCanvas.getBoundingClientRect(),dpr=Math.min(1.5,devicePixelRatio||1),w=Math.max(1,Math.round(bounds.width*dpr)),h=Math.max(1,Math.round(bounds.height*dpr)),key=[w,h,revision,JSON.stringify(settings)].join(':');
   if(key===lastKey)return;lastKey=key;canvas.width=w;canvas.height=h;paint(w,h);
  }
  function schedule(){if(!pending&&!disposed){pending=true;requestAnimationFrame(redraw);}}
  const observer=new ResizeObserver(schedule);observer.observe(fishCanvas);redraw();load();
  function controls(){
   const header=document.querySelector('main>header'),nav=header.querySelector('.motion-controls')||header;
   const button=document.createElement('button');button.textContent='景物';button.setAttribute('aria-expanded','false');button.setAttribute('aria-controls','code-scene-controls');nav.append(button);
   const panel=document.createElement('div');panel.id='code-scene-controls';panel.hidden=true;panel.className='code-scene-controls';
   const title=document.createElement('strong');title.textContent='全景关系';panel.append(title);
   for(const [key,label,min,max] of [['towerScale','塔影大小',.65,1.6],['towerInk','塔影浓淡',.25,1],['treeInk','树影浓淡',.2,1],['cloudInk','云影浓淡',0,1.5]]){
    const row=document.createElement('label'),span=document.createElement('span'),output=document.createElement('output'),range=document.createElement('input');span.textContent=label;output.textContent=Math.round(settings[key]*100)+'%';range.type='range';range.min=min;range.max=max;range.step='.01';range.value=settings[key];range.setAttribute('aria-label',label);range.dataset.sceneKey=key;
    range.oninput=()=>{settings[key]=+range.value;output.textContent=Math.round(settings[key]*100)+'%';revision++;schedule();};row.append(span,output,range);panel.append(row);
   }
   for(const [key,label] of [['showTower','塔影'],['showTrees','树影'],['showClouds','云影']]){
    const row=document.createElement('label'),input=document.createElement('input');row.className='scene-toggle';input.type='checkbox';input.checked=true;input.setAttribute('aria-label','显示'+label);input.onchange=()=>{settings[key]=input.checked;revision++;schedule();};row.append(input,label);panel.append(row);
   }
   const isolate=document.createElement('button');isolate.textContent='只看景物';isolate.setAttribute('aria-pressed','false');isolate.onclick=()=>{const hidden=fishCanvas.style.visibility!=='hidden';fishCanvas.style.visibility=hidden?'hidden':'visible';invalidateTrees();isolate.textContent=hidden?'显示鱼群':'只看景物';isolate.setAttribute('aria-pressed',String(hidden));};panel.append(isolate);
   const reset=document.createElement('button');reset.textContent='恢复全景';reset.onclick=()=>{Object.assign(settings,DEFAULTS);yieldEnabled=true;for(const input of panel.querySelectorAll('input[data-scene-key]')){input.value=settings[input.dataset.sceneKey];input.previousElementSibling.textContent=Math.round(+input.value*100)+'%';}for(const input of panel.querySelectorAll('input[type=checkbox]'))input.checked=true;revision++;schedule();};panel.append(reset);
   const yieldRow=document.createElement('label'),yieldInput=document.createElement('input');yieldRow.className='scene-toggle';yieldInput.type='checkbox';yieldInput.checked=true;yieldInput.setAttribute('aria-label','鱼经过时树影让位');yieldInput.onchange=()=>{yieldEnabled=yieldInput.checked;invalidateTrees();};yieldRow.append(yieldInput,'鱼经过时树影让位');panel.append(yieldRow);
   const note=document.createElement('small');note.textContent='先看塔、树与鱼群的比例；云影由湿画笔叠染生成。';panel.append(note);document.querySelector('main').append(panel);
   button.onclick=()=>{panel.hidden=!panel.hidden;button.setAttribute('aria-expanded',String(!panel.hidden));};
   const old=document.createElement('a');old.textContent='上一版';old.href='visual.html'+location.search;nav.append(old);
   document.querySelector('h1').textContent='知识湖 · 深蓝墨白';
  }
  queueMicrotask(controls);
  return {canvas,treeCanvas,reflectionBase,cloudCanvas:cloudCache,occlusionCanvas:occlusionCache,updateFish,animateWind,flushTrees,windSnapshot:()=>({mode:windMode,...windTree.snapshot()}),redraw:schedule,setBrightness:value=>{canvas.style.filter=treeCanvas.style.filter='brightness('+clamp(Number(value)||1,.4,1.5)+')';},dispose(){disposed=true;observer.disconnect();canvas.remove();treeCanvas.remove();}};
 }
 root.createCodeLakeSurface=createCodeLakeSurface;
})(globalThis);
